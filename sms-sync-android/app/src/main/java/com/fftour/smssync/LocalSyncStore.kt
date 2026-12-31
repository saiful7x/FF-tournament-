package com.fftour.smssync

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class SyncEntryStatus {
    SYNCED,
    QUEUED,
    DUPLICATE,
    FAILED
}

data class SyncHistoryItem(
    val trxKey: String,
    val method: String,
    val amount: Int,
    val senderNumber: String,
    val status: SyncEntryStatus,
    val note: String,
    val timestampMs: Long
)

data class SyncSettings(
    val syncEnabled: Boolean = true,
    val allowBkash: Boolean = true,
    val allowNagad: Boolean = true,
    val allowRocket: Boolean = true,
    val totalSyncedCount: Int = 0,
    val cachedUsername: String = "",
    val wizardCompleted: Boolean = false,
    val lastSyncedSmsTimestampMs: Long = 0L,
    val lastCatchUpAtMs: Long = 0L,
    val lastCatchUpNote: String = ""
)

object LocalSyncStore {
    private const val PREFS_NAME = "fftour_sms_sync_prefs"
    private const val KEY_SYNC_ENABLED = "sync_enabled"
    private const val KEY_BKASH = "allow_bkash"
    private const val KEY_NAGAD = "allow_nagad"
    private const val KEY_ROCKET = "allow_rocket"
    private const val KEY_TOTAL_COUNT = "total_synced_count"
    private const val KEY_USERNAME = "cached_username"
    private const val KEY_WIZARD_DONE = "wizard_completed"
    private const val KEY_LAST_SMS_TS = "last_synced_sms_ts"
    private const val KEY_LAST_CATCHUP_AT = "last_catchup_at"
    private const val KEY_LAST_CATCHUP_NOTE = "last_catchup_note"
    private const val KEY_PROCESSED_TRX = "processed_trx_keys_json"
    private const val KEY_HISTORY = "sync_history_json"
    private const val KEY_QUEUE = "offline_queue_json"
    private const val MAX_HISTORY = 80
    private const val MAX_PROCESSED_TRX = 250

    private val _historyFlow = MutableStateFlow<List<SyncHistoryItem>>(emptyList())
    val historyFlow: StateFlow<List<SyncHistoryItem>> = _historyFlow.asStateFlow()

    private val _settingsFlow = MutableStateFlow(SyncSettings())
    val settingsFlow: StateFlow<SyncSettings> = _settingsFlow.asStateFlow()

    private val _queueCountFlow = MutableStateFlow(0)
    val queueCountFlow: StateFlow<Int> = _queueCountFlow.asStateFlow()

    private val processedTrxOrder = LinkedHashSet<String>()

    @Volatile
    private var loaded = false

    fun ensureLoaded(context: Context) {
        if (loaded) return
        synchronized(this) {
            if (loaded) return
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            _settingsFlow.value = SyncSettings(
                syncEnabled = prefs.getBoolean(KEY_SYNC_ENABLED, true),
                allowBkash = prefs.getBoolean(KEY_BKASH, true),
                allowNagad = prefs.getBoolean(KEY_NAGAD, true),
                allowRocket = prefs.getBoolean(KEY_ROCKET, true),
                totalSyncedCount = prefs.getInt(KEY_TOTAL_COUNT, 0),
                cachedUsername = prefs.getString(KEY_USERNAME, "") ?: "",
                wizardCompleted = prefs.getBoolean(KEY_WIZARD_DONE, false),
                lastSyncedSmsTimestampMs = prefs.getLong(KEY_LAST_SMS_TS, 0L),
                lastCatchUpAtMs = prefs.getLong(KEY_LAST_CATCHUP_AT, 0L),
                lastCatchUpNote = prefs.getString(KEY_LAST_CATCHUP_NOTE, "") ?: ""
            )
            processedTrxOrder.clear()
            processedTrxOrder.addAll(decodeStringList(prefs.getString(KEY_PROCESSED_TRX, "[]") ?: "[]"))
            _historyFlow.value = decodeHistory(prefs.getString(KEY_HISTORY, "[]") ?: "[]")
            _queueCountFlow.value = decodeQueue(prefs.getString(KEY_QUEUE, "[]") ?: "[]").size
            loaded = true
        }
    }

    fun getSettings(context: Context): SyncSettings {
        ensureLoaded(context)
        return _settingsFlow.value
    }

    fun updateSettings(context: Context, transform: (SyncSettings) -> SyncSettings) {
        ensureLoaded(context)
        val next = transform(_settingsFlow.value)
        _settingsFlow.value = next
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_SYNC_ENABLED, next.syncEnabled)
            .putBoolean(KEY_BKASH, next.allowBkash)
            .putBoolean(KEY_NAGAD, next.allowNagad)
            .putBoolean(KEY_ROCKET, next.allowRocket)
            .putInt(KEY_TOTAL_COUNT, next.totalSyncedCount)
            .putString(KEY_USERNAME, next.cachedUsername)
            .putBoolean(KEY_WIZARD_DONE, next.wizardCompleted)
            .putLong(KEY_LAST_SMS_TS, next.lastSyncedSmsTimestampMs)
            .putLong(KEY_LAST_CATCHUP_AT, next.lastCatchUpAtMs)
            .putString(KEY_LAST_CATCHUP_NOTE, next.lastCatchUpNote)
            .apply()
    }

    fun getLastSyncedSmsTimestamp(context: Context): Long {
        ensureLoaded(context)
        return _settingsFlow.value.lastSyncedSmsTimestampMs
    }

    fun advanceLastSyncedSmsTimestamp(context: Context, smsTimestampMs: Long) {
        if (smsTimestampMs <= 0L) return
        ensureLoaded(context)
        val current = _settingsFlow.value.lastSyncedSmsTimestampMs
        if (smsTimestampMs > current) {
            updateSettings(context) { it.copy(lastSyncedSmsTimestampMs = smsTimestampMs) }
        }
    }

    fun recordCatchUpStatus(context: Context, note: String) {
        updateSettings(context) {
            it.copy(
                lastCatchUpAtMs = System.currentTimeMillis(),
                lastCatchUpNote = note.take(120)
            )
        }
    }

    fun isProcessed(context: Context, trxKey: String): Boolean {
        ensureLoaded(context)
        return synchronized(this) { trxKey in processedTrxOrder }
    }

    fun markProcessed(context: Context, trxKey: String) {
        if (trxKey.isBlank()) return
        ensureLoaded(context)
        val snapshot = synchronized(this) {
            processedTrxOrder.remove(trxKey)
            processedTrxOrder.add(trxKey)
            while (processedTrxOrder.size > MAX_PROCESSED_TRX) {
                val it = processedTrxOrder.iterator()
                if (it.hasNext()) {
                    it.next()
                    it.remove()
                }
            }
            processedTrxOrder.toList()
        }
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_PROCESSED_TRX, encodeStringList(snapshot)).apply()
    }

    fun isMethodAllowed(context: Context, method: String): Boolean {
        val s = getSettings(context)
        if (!s.syncEnabled) return false
        return when (method.lowercase(Locale.US)) {
            "bkash" -> s.allowBkash
            "nagad" -> s.allowNagad
            "rocket" -> s.allowRocket
            else -> true
        }
    }

    fun recordHistory(context: Context, item: SyncHistoryItem) {
        ensureLoaded(context)
        val updated = listOf(item) + _historyFlow.value.filterNot {
            it.trxKey == item.trxKey && it.status == SyncEntryStatus.QUEUED
        }
        val capped = updated.take(MAX_HISTORY)
        _historyFlow.value = capped
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_HISTORY, encodeHistory(capped)).apply()
    }

    fun clearHistory(context: Context) {
        ensureLoaded(context)
        _historyFlow.value = emptyList()
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_HISTORY, "[]").apply()
    }

    fun enqueue(context: Context, payment: ParsedPayment) {
        ensureLoaded(context)
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val current = decodeQueue(prefs.getString(KEY_QUEUE, "[]") ?: "[]").toMutableList()
        if (current.none { it.trxKey == payment.trxKey }) {
            current.add(payment)
            prefs.edit().putString(KEY_QUEUE, encodeQueue(current)).apply()
            _queueCountFlow.value = current.size
        }
    }

    fun dequeue(context: Context, trxKey: String) {
        ensureLoaded(context)
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val current = decodeQueue(prefs.getString(KEY_QUEUE, "[]") ?: "[]")
            .filterNot { it.trxKey == trxKey }
        prefs.edit().putString(KEY_QUEUE, encodeQueue(current)).apply()
        _queueCountFlow.value = current.size
    }

    fun getQueue(context: Context): List<ParsedPayment> {
        ensureLoaded(context)
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return decodeQueue(prefs.getString(KEY_QUEUE, "[]") ?: "[]")
    }

    fun countSyncedToday(items: List<SyncHistoryItem>): Int {
        val dayFmt = SimpleDateFormat("yyyyMMdd", Locale.US)
        val today = dayFmt.format(Date())
        return items.count {
            (it.status == SyncEntryStatus.SYNCED || it.status == SyncEntryStatus.DUPLICATE) &&
                dayFmt.format(Date(it.timestampMs)) == today
        }
    }

    private fun encodeStringList(items: List<String>): String {
        val arr = JSONArray()
        items.forEach { arr.put(it) }
        return arr.toString()
    }

    private fun decodeStringList(raw: String): List<String> {
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                arr.optString(idx).takeIf { it.isNotBlank() }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun encodeHistory(items: List<SyncHistoryItem>): String {
        val arr = JSONArray()
        items.forEach { i ->
            arr.put(
                JSONObject()
                    .put("trxKey", i.trxKey)
                    .put("method", i.method)
                    .put("amount", i.amount)
                    .put("senderNumber", i.senderNumber)
                    .put("status", i.status.name)
                    .put("note", i.note)
                    .put("timestampMs", i.timestampMs)
            )
        }
        return arr.toString()
    }

    private fun decodeHistory(raw: String): List<SyncHistoryItem> {
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                val obj = arr.optJSONObject(idx) ?: return@mapNotNull null
                val status = runCatching {
                    SyncEntryStatus.valueOf(obj.optString("status", SyncEntryStatus.SYNCED.name))
                }.getOrDefault(SyncEntryStatus.SYNCED)
                SyncHistoryItem(
                    trxKey = obj.optString("trxKey"),
                    method = obj.optString("method", "bkash"),
                    amount = obj.optInt("amount", 0),
                    senderNumber = obj.optString("senderNumber"),
                    status = status,
                    note = obj.optString("note"),
                    timestampMs = obj.optLong("timestampMs", System.currentTimeMillis())
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun encodeQueue(items: List<ParsedPayment>): String {
        val arr = JSONArray()
        items.forEach { p ->
            arr.put(
                JSONObject()
                    .put("method", p.method)
                    .put("amount", p.amount)
                    .put("trxKey", p.trxKey)
                    .put("senderNumber", p.senderNumber)
                    .put("rawMessage", p.rawMessage)
                    .put("smsTimestampMs", p.smsTimestampMs)
            )
        }
        return arr.toString()
    }

    private fun decodeQueue(raw: String): List<ParsedPayment> {
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                val obj = arr.optJSONObject(idx) ?: return@mapNotNull null
                ParsedPayment(
                    method = obj.optString("method", "bkash"),
                    amount = obj.optInt("amount", 0),
                    trxKey = obj.optString("trxKey"),
                    senderNumber = obj.optString("senderNumber"),
                    rawMessage = obj.optString("rawMessage"),
                    smsTimestampMs = obj.optLong("smsTimestampMs", System.currentTimeMillis())
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }
}
