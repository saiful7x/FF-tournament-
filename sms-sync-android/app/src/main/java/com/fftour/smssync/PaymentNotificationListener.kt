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
    private val allowedPackages = setOf(
        "com.bKash.customerapp",
        "com.konasl.nagad",
        "com.dbbl.nexus.pay",
        "com.dbbl.mbs.apps.main",
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.samsung.android.messaging"
    )

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        val extras = sbn.notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()

        val looksRelevant = pkg in allowedPackages ||
            title.contains("bkash", true) ||
            title.contains("nagad", true) ||
            title.contains("rocket", true)
        if (!looksRelevant || text.isBlank()) return

        val parsed = PaymentSmsParser.parse("$title\n$text", title)
        if (parsed !is ParseResult.Success) return
        if (!LocalSyncStore.isMethodAllowed(applicationContext, parsed.payment.method)) return

        CoroutineScope(Dispatchers.IO).launch {
            FirestoreSyncRepository.pushPayment(applicationContext, parsed.payment)
        }
    }
}
