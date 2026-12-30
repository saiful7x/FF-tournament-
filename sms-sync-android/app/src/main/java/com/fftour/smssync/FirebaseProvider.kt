package com.fftour.smssync

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore

/**
 * Direct Firebase client initialization targeting the exact FF TOUR project & named database.
 * Uses only public Firebase client identifiers (no admin keys or hardcoded passwords).
 */
object FirebaseProvider {
    private const val APP_NAME = "fftour_sms_sync"
    private const val PROJECT_ID = "pera-bot-e70bd"
    private const val DATABASE_ID = "ai-studio-950cd8ba-1f63-4288-ac53-3faff723ca8c"
    private const val APP_ID = "1:955164337198:web:7eb7cffd1ed06c70022bbf"
    private const val API_KEY = "AIzaSyBDBxcePb6P5urxLl7OtJBsBhcB6oDp_kU"
    private const val STORAGE_BUCKET = "pera-bot-e70bd.firebasestorage.app"
    private const val SENDER_ID = "955164337198"

    const val USERNAME_EMAIL_DOMAIN = "smssync.fftour.local"

    @Volatile
    private var appInstance: FirebaseApp? = null

    fun ensureInitialized(context: Context): FirebaseApp {
        appInstance?.let { return it }
        synchronized(this) {
            appInstance?.let { return it }
            val existing = FirebaseApp.getApps(context.applicationContext)
                .firstOrNull { it.name == APP_NAME }
            if (existing != null) {
                appInstance = existing
                return existing
            }
            val options = FirebaseOptions.Builder()
                .setProjectId(PROJECT_ID)
                .setApplicationId(APP_ID)
                .setApiKey(API_KEY)
                .setStorageBucket(STORAGE_BUCKET)
                .setGcmSenderId(SENDER_ID)
                .build()
            val created = FirebaseApp.initializeApp(context.applicationContext, options, APP_NAME)
            appInstance = created
            return created
        }
    }

    fun auth(context: Context): FirebaseAuth =
        FirebaseAuth.getInstance(ensureInitialized(context))

    fun firestore(context: Context): FirebaseFirestore =
        FirebaseFirestore.getInstance(ensureInitialized(context), DATABASE_ID)

    fun mapUsernameToEmail(rawUsername: String): String {
        val trimmed = rawUsername.trim().lowercase()
        if (trimmed.contains("@")) return trimmed
        val clean = trimmed.replace(Regex("[^a-z0-9._-]"), "")
        return "$clean@$USERNAME_EMAIL_DOMAIN"
    }
}
