package com.fftour.smssync

import java.util.Locale

data class ParsedPayment(
    val method: String,
    val amount: Int,
    val trxKey: String,
    val senderNumber: String,
    val rawMessage: String
)

sealed class ParseResult {
    data class Success(val payment: ParsedPayment) : ParseResult()
    data class Ignored(val reason: String) : ParseResult()
}

/**
 * Matches FF TOUR's server/web smsParser.ts rules for bKash, Nagad, and Rocket incoming SMS.
 */
object PaymentSmsParser {
    private val OUTGOING_OR_NON_PAYMENT = Regex(
        """\b(you have sent|sent tk|cash\s*out|send money successful|payment\s+(?:of\s+)?tk|payment\s+successful|bill\s*pay|mobile\s*recharge|recharge\s+tk|purchase|withdraw(?:al)?|otp|one[- ]time password|verification code|secret code|your pin|do not share)\b""",
        RegexOption.IGNORE_CASE
    )

    private val INCOMING = Regex(
        """\b(you have received|money received|received\s+(?:tk|bdt|৳)|cash\s*in(?:\s+received|\s+tk|\s+of|\s+from)?|tk\.?\s*[\d,]+(?:\.\d{1,2})?\s+received|credited|deposited)\b""",
        RegexOption.IGNORE_CASE
    )

    private val TRX_ID = Regex(
        """\b(?:trx\s*id|txn\s*id|trxn\s*id|transaction\s*id)\b[:\s#-]*([A-Z0-9_-]{4,40})""",
        RegexOption.IGNORE_CASE
    )

    private val AMOUNT_PATTERNS = listOf(
        Regex("""(?:received|cash\s*in|credited|amount)\s*[:\s]*(?:tk\.?|bdt|৳|inr|rs\.?|usdt)?\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:tk\.?|bdt|৳)\s*([\d,]+(?:\.\d{1,2})?)\s+received""", RegexOption.IGNORE_CASE),
        Regex("""(?:tk\.?|bdt|৳|inr|rs\.?|usdt)\s*([\d,]+(?:\.\d{1,2})?)""", RegexOption.IGNORE_CASE)
    )

    private val SENDER_NUMBER = Regex(
        """\b(?:from\s+(?:a/c\s*[:\s]*)?|sender\s*[:\s]+|uddokta\s*[:\s]+)(\+?\d{6,15})""",
        RegexOption.IGNORE_CASE
    )

    fun normalizeTrxKey(raw: String): String =
        raw.trim()
            .uppercase(Locale.US)
            .replace(Regex("[^A-Z0-9_-]"), "")
            .take(40)

    private fun detectMethod(rawMessage: String, rawSender: String): String {
        val senderLower = rawSender.lowercase(Locale.US)
        val bodyLower = rawMessage.lowercase(Locale.US)

        if (senderLower.contains("nagad") || senderLower.contains("16167")) return "nagad"
        if (senderLower.contains("rocket") || senderLower.contains("dbbl") || senderLower.contains("16216")) return "rocket"
        if (senderLower.contains("bkash") || senderLower.contains("16247")) return "bkash"

        if (bodyLower.contains("nagad")) return "nagad"
        if (bodyLower.contains("rocket") || bodyLower.contains("dbbl")) return "rocket"
        if (bodyLower.contains("binance") || bodyLower.contains("usdt")) return "binance"
        if (bodyLower.contains("upi")) return "upi"
        if (bodyLower.contains("bkash")) return "bkash"

        if (bodyLower.contains("txnid:") && (bodyLower.contains("money received") || bodyLower.contains("uddokta"))) {
            return "nagad"
        }
        if (bodyLower.contains("txnid") && bodyLower.contains("a/c")) {
            return "rocket"
        }
        return "bkash"
    }

    fun parse(rawMessage: String, rawSender: String = ""): ParseResult {
        val text = rawMessage.trim()
        if (text.isEmpty()) return ParseResult.Ignored("SMS text is empty.")
        if (text.length > 1000) return ParseResult.Ignored("SMS text is too long.")

        if (OUTGOING_OR_NON_PAYMENT.containsMatchIn(text)) {
            return ParseResult.Ignored("Ignored outgoing, OTP, or non-payment SMS.")
        }

        val trxMatch = TRX_ID.find(text) ?: return ParseResult.Ignored("No valid TrxID found.")
        if (!INCOMING.containsMatchIn(text)) {
            return ParseResult.Ignored("SMS is not an incoming payment message.")
        }

        val trxKey = normalizeTrxKey(trxMatch.groupValues[1])
        if (trxKey.length < 4 || trxKey.length > 40) {
            return ParseResult.Ignored("Invalid TrxID format.")
        }

        val amtMatch = AMOUNT_PATTERNS.firstNotNullOfOrNull { it.find(text) }
            ?: return ParseResult.Ignored("No payment amount found.")

        val parsedAmt = amtMatch.groupValues[1].replace(",", "").toDoubleOrNull()
            ?: return ParseResult.Ignored("Could not parse amount.")
        val amount = kotlin.math.round(parsedAmt).toInt()
        if (amount < 10 || amount > 100000) {
            return ParseResult.Ignored("Amount out of range (৳10–৳100,000).")
        }

        val senderMatch = SENDER_NUMBER.find(text)
        val senderNumber = (senderMatch?.groupValues?.get(1) ?: rawSender)
            .trim()
            .take(40)
        val method = detectMethod(text, rawSender)

        return ParseResult.Success(
            ParsedPayment(
                method = method,
                amount = amount,
                trxKey = trxKey,
                senderNumber = senderNumber,
                rawMessage = text.take(240)
            )
        )
    }
}
