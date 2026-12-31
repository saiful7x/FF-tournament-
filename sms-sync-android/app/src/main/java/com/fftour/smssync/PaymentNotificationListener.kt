package com.fftour.smssync

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Backup listener for bKash / Nagad / Rocket / Messages notifications in case an OEM
 * phone suppresses background SMS broadcasts.
 */
class PaymentNotificationListener : NotificationListenerService() {
    // Official wallet apps verified by Android package identity
    private val officialWalletPackages = mapOf(
        "com.bKash.customerapp" to "bKash",
        "com.konasl.nagad" to "NAGAD",
        "com.dbbl.nexus.pay" to "Rocket",
        "com.dbbl.mbs.apps.main" to "Rocket"
    )

    // System SMS apps: ONLY trusted when notification title is an EXACT official sender ID
    private val smsAppPackages = setOf(
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.samsung.android.messaging",
        "com.android.messaging",
        "com.xiaomi.mms",
        "com.miui.mms"
    )

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        val extras = sbn.notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty().trim()
        val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        if (text.isBlank()) return

        val verifiedSender = when {
            pkg in officialWalletPackages -> officialWalletPackages[pkg]!!
            pkg in smsAppPackages && PaymentSmsParser.isOfficialSender(title) -> title
            else -> return
        }

        val postTs = sbn.postTime.takeIf { it > 0L } ?: System.currentTimeMillis()
        val parsed = PaymentSmsParser.parse(
            rawMessage = text,
            rawSender = verifiedSender,
            smsTimestampMs = postTs,
            requireOfficialSender = true
        )
        if (parsed !is ParseResult.Success) return
        if (!LocalSyncStore.isMethodAllowed(applicationContext, parsed.payment.method)) return

        CoroutineScope(Dispatchers.IO).launch {
            FirestoreSyncRepository.pushPayment(applicationContext, parsed.payment)
        }
    }
}
