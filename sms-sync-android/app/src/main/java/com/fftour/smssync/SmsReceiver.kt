package com.fftour.smssync

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Instantly intercepts incoming bKash/Nagad/Rocket SMS and pushes directly to Firestore.
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isEmpty()) return

        val sender = messages.firstOrNull()?.originatingAddress ?: ""
        val smsTs = messages.firstOrNull()?.timestampMillis?.takeIf { it > 0L } ?: System.currentTimeMillis()
        val fullBody = messages.joinToString(separator = "") { it.messageBody ?: "" }
        val result = PaymentSmsParser.parse(
            rawMessage = fullBody,
            rawSender = sender,
            smsTimestampMs = smsTs,
            requireOfficialSender = true
        )
        if (result !is ParseResult.Success) return
        if (!LocalSyncStore.isMethodAllowed(context, result.payment.method)) return

        val pendingResult = goAsync()
        val appContext = context.applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            try {
                FirestoreSyncRepository.pushPayment(appContext, result.payment)
                FirestoreSyncRepository.flushQueue(appContext)
                SmsInboxScanner.scanAndSyncMissedSms(appContext)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
