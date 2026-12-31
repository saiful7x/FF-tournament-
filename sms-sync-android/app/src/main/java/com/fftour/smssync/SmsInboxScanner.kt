package com.fftour.smssync

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class CatchUpResult(
    val scanned: Int,
    val syncedNew: Int,
    val queued: Int,
    val skippedFakeOrOther: Int,
    val checkpointUsedMs: Long
)

/**
 * Recovers any official bKash / Nagad / Rocket payment SMS that arrived while the phone
 * was offline, switched off, or had its background broadcast killed by OEM battery savers.
 *
 * Strategy:
 * 1. Compares local lastSyncedSmsTimestampMs with Firebase's latest gatewayReceipts createdAt.
 * 2. Scans content://sms/inbox from (checkpoint - 10 min safety overlap) sorted oldest-first.
 * 3. Strictly verifies official sender IDs via PaymentSmsParser (personal numbers rejected).
 * 4. Deduplicates via processedTrxKeys & Firestore doc existence, and only advances the
 *    checkpoint after confirmed sync/duplicate (never skipping offline queued payments).
 */
object SmsInboxScanner {
    private const val DEFAULT_INITIAL_LOOKBACK_MS = 24L * 60L * 60L * 1000L // 24 hours on fresh install
    private const val SAFETY_OVERLAP_MS = 10L * 60L * 1000L // 10 minutes clock-skew safety overlap
    private const val MAX_MESSAGES_PER_SCAN = 200

    private val scanMutex = Mutex()

    suspend fun scanAndSyncMissedSms(context: Context): CatchUpResult = scanMutex.withLock {
        val appContext = context.applicationContext
        val hasReadSms = ContextCompat.checkSelfPermission(
            appContext,
            Manifest.permission.READ_SMS
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasReadSms) {
            return@withLock CatchUpResult(0, 0, 0, 0, 0L)
        }
        if (!LocalSyncStore.getSettings(appContext).syncEnabled) {
            return@withLock CatchUpResult(0, 0, 0, 0, 0L)
        }

        // First flush anything already sitting in the offline queue
        val flushedFromQueue = FirestoreSyncRepository.flushQueue(appContext)

        val now = System.currentTimeMillis()
        val localCheckpoint = LocalSyncStore.getLastSyncedSmsTimestamp(appContext)
        val remoteCheckpoint = FirestoreSyncRepository.fetchLatestReceiptTimestampMs(appContext) ?: 0L

        val baseCheckpoint = when {
            localCheckpoint > 0L && remoteCheckpoint > 0L -> minOf(localCheckpoint, remoteCheckpoint)
            localCheckpoint > 0L -> localCheckpoint
            remoteCheckpoint > 0L -> remoteCheckpoint
            else -> now - DEFAULT_INITIAL_LOOKBACK_MS
        }
        val querySinceMs = (baseCheckpoint - SAFETY_OVERLAP_MS).coerceAtLeast(0L)

        val candidates = mutableListOf<ParsedPayment>()
        var scanned = 0
        var skippedFakeOrOther = 0

        val projection = arrayOf(
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE
        )
        val selection = "${Telephony.Sms.DATE} >= ?"
        val selectionArgs = arrayOf(querySinceMs.toString())
        val sortOrder = "${Telephony.Sms.DATE} ASC"

        runCatching {
            appContext.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                projection,
                selection,
                selectionArgs,
                sortOrder
            )?.use { cursor ->
                val addrIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
                val bodyIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
                val dateIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)

                while (cursor.moveToNext() && scanned < MAX_MESSAGES_PER_SCAN) {
                    scanned += 1
                    val sender = cursor.getString(addrIdx) ?: ""
                    val body = cursor.getString(bodyIdx) ?: ""
                    val smsDateMs = cursor.getLong(dateIdx)

                    val parsed = PaymentSmsParser.parse(
                        rawMessage = body,
                        rawSender = sender,
                        smsTimestampMs = smsDateMs,
                        requireOfficialSender = true
                    )
                    if (parsed !is ParseResult.Success) {
                        skippedFakeOrOther += 1
                        continue
                    }
                    if (!LocalSyncStore.isMethodAllowed(appContext, parsed.payment.method)) {
                        continue
                    }
                    if (LocalSyncStore.isProcessed(appContext, parsed.payment.trxKey)) {
                        continue
                    }
                    candidates.add(parsed.payment)
                }
            }
        }

        var syncedNew = flushedFromQueue
        var queued = 0
        var hitQueueFailure = false

        for (payment in candidates) {
            val outcome = FirestoreSyncRepository.pushPayment(
                context = appContext,
                payment = payment,
                // Stop advancing the checkpoint once an offline/network failure happens
                // so the missed SMS stays guaranteed to be retried on the next reconnect.
                advanceCheckpoint = !hitQueueFailure
            )
            when (outcome) {
                is PushOutcome.Synced -> syncedNew += 1
                is PushOutcome.Duplicate -> Unit
                is PushOutcome.Queued -> {
                    queued += 1
                    hitQueueFailure = true
                }
            }
        }

        val note = when {
            syncedNew > 0 && queued > 0 -> "ক্যাচ-আপ: $syncedNew টি সিঙ্ক, $queued টি কিউতে অপেক্ষমাণ"
            syncedNew > 0 -> "ক্যাচ-আপ: $syncedNew টি মিসড পেমেন্ট অটো সিঙ্ক হয়েছে"
            queued > 0 -> "অফলাইন: $queued টি পেমেন্ট কিউতে সেভ আছে (নেট এলেই সিঙ্ক হবে)"
            else -> "সব অফিসিয়াল SMS আপ-টু-ডেট আছে"
        }
        LocalSyncStore.recordCatchUpStatus(appContext, note)

        CatchUpResult(
            scanned = scanned,
            syncedNew = syncedNew,
            queued = queued,
            skippedFakeOrOther = skippedFakeOrOther,
            checkpointUsedMs = baseCheckpoint
        )
    }
}
