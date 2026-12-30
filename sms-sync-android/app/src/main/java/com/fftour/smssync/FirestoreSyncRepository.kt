package com.fftour.smssync

import android.content.Context
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestoreException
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
            val msg = when {
                e.message?.contains("INVALID_LOGIN_CREDENTIALS", true) == true ||
                    e.message?.contains("wrong-password", true) == true ||
                    e.message?.contains("invalid-credential", true) == true ->
                    "Username বা Password ভুল হয়েছে।"
                e.message?.contains("user-not-found", true) == true ->
                    "এই Username-এ কোনো অ্যাকাউন্ট পাওয়া যায়নি।"
                e.message?.contains("network", true) == true ->
                    "ইন্টারনেট সংযোগ চেক করুন।"
                else -> e.localizedMessage ?: "লগইন ব্যর্থ হয়েছে।"
            }
            SignInOutcome.Failure(msg)
        }
    }

    fun signOut(context: Context) {
        FirebaseProvider.auth(context).signOut()
    }

    suspend fun pushPayment(context: Context, payment: ParsedPayment): PushOutcome {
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
            val out = pushPayment(context, payment)
            if (out is PushOutcome.Synced) syncedCount += 1
        }
        return syncedCount
    }
}
