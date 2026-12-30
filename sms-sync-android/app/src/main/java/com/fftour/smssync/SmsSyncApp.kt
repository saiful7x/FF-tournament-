package com.fftour.smssync

import android.app.Application

class SmsSyncApp : Application() {
    override fun onCreate() {
        super.onCreate()
        FirebaseProvider.ensureInitialized(this)
        LocalSyncStore.ensureLoaded(this)
    }
}
