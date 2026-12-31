package com.fftour.smssync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Lightweight keep-alive foreground service ensuring uninterrupted 24/7 SMS sync on OEM phones.
 * Automatically flushes offline queued payments and scans the SMS inbox for missed official
 * bKash/Nagad/Rocket messages whenever internet reconnects and periodically every 2 minutes.
 */
class SyncForegroundService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var periodicJob: Job? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        registerNetworkCallback()
        startPeriodicCatchUp()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(NOTIFICATION_ID, buildNotification())
        // Run an immediate catch-up pass whenever the service starts or restarts
        triggerCatchUp("startup")
        return START_STICKY
    }

    override fun onDestroy() {
        periodicJob?.cancel()
        networkCallback?.let { cb ->
            runCatching {
                val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
                cm.unregisterNetworkCallback(cb)
            }
        }
        networkCallback = null
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun registerNetworkCallback() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                triggerCatchUp("reconnect")
            }
        }
        runCatching {
            cm.registerNetworkCallback(request, cb)
            networkCallback = cb
        }
    }

    private fun startPeriodicCatchUp() {
        periodicJob?.cancel()
        periodicJob = serviceScope.launch {
            // Short initial settle delay before periodic loop
            delay(15_000L)
            while (isActive) {
                runCatching {
                    SmsInboxScanner.scanAndSyncMissedSms(applicationContext)
                }
                delay(CATCHUP_INTERVAL_MS)
            }
        }
    }

    private fun triggerCatchUp(reason: String) {
        serviceScope.launch {
            if (reason == "reconnect") {
                delay(2_500L) // Let DNS/TLS settle after network switch
            }
            runCatching {
                SmsInboxScanner.scanAndSyncMissedSms(applicationContext)
            }
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "FF TOUR SMS Sync Active",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps automatic payment SMS syncing active in the background."
                setShowBadge(false)
            }
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("FF TOUR SMS Sync · Live")
            .setContentText("Official bKash/Nagad/Rocket + Auto offline catch-up active")
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setOngoing(true)
            .setContentIntent(pending)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "fftour_sms_sync_channel"
        private const val NOTIFICATION_ID = 7001
        private const val CATCHUP_INTERVAL_MS = 120_000L // Every 2 minutes

        fun start(context: Context) {
            val intent = Intent(context, SyncForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, SyncForegroundService::class.java))
        }
    }
}
