package com.fftour.smssync

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val user = FirebaseProvider.auth(context).currentUser
        if (user != null && LocalSyncStore.getSettings(context).syncEnabled) {
            runCatching { SyncForegroundService.start(context) }
        }
    }
}
