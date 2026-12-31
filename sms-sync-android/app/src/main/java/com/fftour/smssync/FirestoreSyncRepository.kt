package com.fftour.smssync

import android.content.Context
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import kotlinx.coroutines.tasks.await

sealed class SignInOutcome {
    data class Success(val user: FirebaseUser, val username: String) : SignInOutcome()
    data class Failure(val message: String) : SignInOutcome()
}

sealed class PushOutcome {
    data class Synced(val trxKey: String) : PushOutcome()
    data class Duplicate(val trxKey: String) : PushOutcome()
    data class Queued(val trxKey: String, val reason: String) : PushOutcome()
}

/**
 * Handles Firebase Auth sign-in (verified against /smsSyncAgents/{uid} least-privilege role)
 * and direct Firestore gatewayReceipts sync + agent heartbeat updates.
 */
object FirestoreSyncRepository {

    suspend fun signInWithUsername(
        context: Context,
        rawUsername: String,
        password: String
    ): SignInOutcome {
        val cleanUser = rawUsername.trim().lowercase()
        if (cleanUser.length < 3 || password.length < 6) {
            return SignInOutcome.Failure("সঠিক Username ও কমপক্ষে ৬ অক্ষরের Password দিন।")
        }

        val email = FirebaseProvider.mapUsernameToEmail(cleanUser)
        val auth = FirebaseProvider.auth(context)
        val db = FirebaseProvider.firestore(context)

        return try {
            val result = auth.signInWithEmailAndPassword(email, password).await()
            val user = result.user ?: return SignInOutcome.Failure("লগইন সম্পন্ন হয়নি।")

            // Verify this user holds an active SMS Sync Agent record (or full Admin role)
            val agentSnap = db.collection("smsSyncAgents").document(user.uid).get().await()
            val isActiveAgent = agentSnap.exists() && agentSnap.getBoolean("enabled") == true
            val isAdmin = if (!isActiveAgent) {
                val adminSnap = runCatching {
                    db.collection("admins").document(user.uid).get().await()
                }.getOrNull()
                adminSnap?.exists() == true || (user.email.equals("sksaifulvip4@gmail.com", ignoreCase = true) && user.isEmailVerified)
            } else {
                false
            }

            if (!isActiveAgent && !isAdmin) {
                auth.signOut()
                return SignInOutcome.Failure("এই অ্যাকাউন্টে SMS Sync পারমিশন নেই অথবা এটি ডিজেবল করা হয়েছে।")
            }

            val displayUsername = if (isActiveAgent) {
                agentSnap.getString("username") ?: cleanUser
            } else {
                user.email ?: cleanUser
            }

            LocalSyncStore.updateSettings(context) { it.copy(cachedUsername = displayUsername) }
            SignInOutcome.Success(user, displayUsername)
        } catch (e: Exception) {
            val rawMsg = (e.message ?: "").lowercase()
            val className = e.javaClass.simpleName
            val msg = when {
                className.contains("InvalidUser") ||
                    rawMsg.contains("user-not-found") ||
                    rawMsg.contains("no user record") ->
                    "এই Username ($cleanUser) এখনো তৈরি করা হয়নি। FF TOUR Admin Panel → Payment Gateway → SMS Sync App Accounts থেকে আগে অ্যাকাউন্ট তৈরি করুন।"
                className.contains("InvalidCredentials") ||
                    rawMsg.contains("invalid_login_credentials") ||
                    rawMsg.contains("invalid-credential") ||
                    rawMsg.contains("malformed or has expired") ||
                    rawMsg.contains("wrong-password") ->
                    "Username ($cleanUser) বা Password সঠিক নয়। নিশ্চিত করুন Admin Panel → Payment Gateway থেকে এই অ্যাকাউন্টটি তৈরি করা হয়েছে এবং পাসওয়ার্ডটি হুবহু মিলছে (অথবা আপনার Admin Gmail ও পাসওয়ার্ড দিয়ে লগইন করুন)।"
                rawMsg.contains("too-many-requests") ->
                    "অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।"
                rawMsg.contains("operation-not-allowed") ->
                    "Firebase Console-এ Email/Password Sign-in চালু নেই।"
                rawMsg.contains("network") || rawMsg.contains("unable to resolve host") ->
                    "ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন।"
                else -> e.localizedMessage ?: "লগইন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।"
            }
            SignInOutcome.Failure(msg)
        }
    }

    fun signOut(context: Context) {
        FirebaseProvider.auth(context).signOut()
    }

    /**
     * Reads the latest gatewayReceipts document timestamp from Firestore (1 read unit)
     * so even after reinstalling or clearing data, the app knows where to resume catching up.
     */
    suspend fun fetchLatestReceiptTimestampMs(context: Context): Long? {
        val user = FirebaseProvider.auth(context).currentUser ?: return null
        return runCatching {
            val snap = FirebaseProvider.firestore(context)
                .collection("gatewayReceipts")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(1)
                .get()
                .await()
            val doc = snap.documents.firstOrNull() ?: return@runCatching null
            doc.getTimestamp("createdAt")?.toDate()?.time
        }.getOrNull()
    }

    suspend fun pushPayment(
        context: Context,
        payment: ParsedPayment,
        advanceCheckpoint: Boolean = true
    ): PushOutcome {
        val now = System.currentTimeMillis()
        val auth = FirebaseProvider.auth(context)
        val user = auth.currentUser
        if (user == null) {
            LocalSyncStore.enqueue(context, payment)
            LocalSyncStore.recordHistory(
                context,
                SyncHistoryItem(
                    trxKey = payment.trxKey,
                    method = payment.method,
                    amount = payment.amount,
                    senderNumber = payment.senderNumber,
                    status = SyncEntryStatus.QUEUED,
                    note = "লগইন করা নেই — কিউতে সেভ হয়েছে",
                    timestampMs = now
                )
            )
            return PushOutcome.Queued(payment.trxKey, "Not signed in")
        }

        val db = FirebaseProvider.firestore(context)
        val receiptRef = db.collection("gatewayReceipts").document(payment.trxKey)

        return try {
            val existing = receiptRef.get().await()
            if (existing.exists()) {
                LocalSyncStore.dequeue(context, payment.trxKey)
                LocalSyncStore.markProcessed(context, payment.trxKey)
                if (advanceCheckpoint) {
                    LocalSyncStore.advanceLastSyncedSmsTimestamp(context, payment.smsTimestampMs)
                }
                LocalSyncStore.recordHistory(
                    context,
                    SyncHistoryItem(
                        trxKey = payment.trxKey,
                        method = payment.method,
                        amount = payment.amount,
                        senderNumber = payment.senderNumber,
                        status = SyncEntryStatus.DUPLICATE,
                        note = "আগেই সিঙ্ক করা আছে",
                        timestampMs = now
                    )
                )
                return PushOutcome.Duplicate(payment.trxKey)
            }

            val payload = hashMapOf<String, Any>(
                "trxKey" to payment.trxKey,
                "method" to payment.method,
                "amount" to payment.amount,
                "senderNumber" to payment.senderNumber.take(40),
                "claimed" to false,
                "createdAt" to FieldValue.serverTimestamp()
            )
            receiptRef.set(payload).await()

            // Best-effort heartbeat update on the agent's own record for Admin Panel visibility
            runCatching {
                val agentRef = db.collection("smsSyncAgents").document(user.uid)
                val agentSnap = agentRef.get().await()
                if (agentSnap.exists() && agentSnap.getBoolean("enabled") == true) {
                    val prevCount = agentSnap.getLong("syncCount") ?: 0L
                    agentRef.update(
                        mapOf(
                            "syncCount" to (prevCount + 1L),
                            "lastTrxKey" to payment.trxKey,
                            "lastSyncAt" to FieldValue.serverTimestamp(),
                            "updatedAt" to FieldValue.serverTimestamp()
                        )
                    ).await()
                }
            }

            LocalSyncStore.dequeue(context, payment.trxKey)
            LocalSyncStore.markProcessed(context, payment.trxKey)
            if (advanceCheckpoint) {
                LocalSyncStore.advanceLastSyncedSmsTimestamp(context, payment.smsTimestampMs)
            }
            LocalSyncStore.updateSettings(context) { it.copy(totalSyncedCount = it.totalSyncedCount + 1) }
            LocalSyncStore.recordHistory(
                context,
                SyncHistoryItem(
                    trxKey = payment.trxKey,
                    method = payment.method,
                    amount = payment.amount,
                    senderNumber = payment.senderNumber,
                    status = SyncEntryStatus.SYNCED,
                    note = "Firestore-এ অটো-ভেরিফাইয়ের জন্য রেডি",
                    timestampMs = now
                )
            )
            PushOutcome.Synced(payment.trxKey)
        } catch (e: Exception) {
            if (e is FirebaseFirestoreException && e.code == FirebaseFirestoreException.Code.ALREADY_EXISTS) {
                LocalSyncStore.dequeue(context, payment.trxKey)
                LocalSyncStore.markProcessed(context, payment.trxKey)
                if (advanceCheckpoint) {
                    LocalSyncStore.advanceLastSyncedSmsTimestamp(context, payment.smsTimestampMs)
                }
                return PushOutcome.Duplicate(payment.trxKey)
            }
            LocalSyncStore.enqueue(context, payment)
            val reason = e.localizedMessage?.take(60) ?: "নেটওয়ার্ক সমস্যা"
            LocalSyncStore.recordHistory(
                context,
                SyncHistoryItem(
                    trxKey = payment.trxKey,
                    method = payment.method,
                    amount = payment.amount,
                    senderNumber = payment.senderNumber,
                    status = SyncEntryStatus.QUEUED,
                    note = "কিউতে রাখা হয়েছে ($reason)",
                    timestampMs = now
                )
            )
            PushOutcome.Queued(payment.trxKey, reason)
        }
    }

    suspend fun flushQueue(context: Context): Int {
        val pending = LocalSyncStore.getQueue(context)
        var syncedCount = 0
        for (payment in pending) {
            val out = pushPayment(context, payment, advanceCheckpoint = true)
            if (out is PushOutcome.Synced) syncedCount += 1
        }
        return syncedCount
    }
}
