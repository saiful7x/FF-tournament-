export type ParsedPaymentMethod = 'bkash' | 'nagad' | 'rocket' | 'binance' | 'upi';

export interface ParsedPaymentSms {
  method: ParsedPaymentMethod;
  amount: number;
  trxKey: string;
  senderNumber: string;
}

export type ParseSmsResult =
  | { ok: true; data: ParsedPaymentSms }
  | { ok: false; reason: string };

const OUTGOING_OR_NON_PAYMENT_RE =
  /\b(you have sent|sent tk|cash\s*out|send money successful|payment\s+(?:of\s+)?tk|payment\s+successful|bill\s*pay|mobile\s*recharge|recharge\s+tk|purchase|withdraw(?:al)?|otp|one[- ]time password|verification code|secret code|your pin|do not share)\b/i;

const INCOMING_RE =
  /\b(you have received|money received|received\s+(?:tk|bdt|৳)|cash\s*in(?:\s+received|\s+tk|\s+of|\s+from)?|tk\.?\s*[\d,]+(?:\.\d{1,2})?\s+received|credited|deposited)\b/i;

export function normalizeTrxKeyServer(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
}

export function detectPaymentMethod(rawMessage: string, rawSender = ''): ParsedPaymentMethod {
  const senderLower = String(rawSender || '').toLowerCase();
  const bodyLower = String(rawMessage || '').toLowerCase();

  if (senderLower.includes('nagad') || senderLower.includes('16167')) return 'nagad';
  if (senderLower.includes('rocket') || senderLower.includes('dbbl') || senderLower.includes('16216')) {
    return 'rocket';
  }
  if (senderLower.includes('bkash') || senderLower.includes('16247')) return 'bkash';

  if (bodyLower.includes('nagad')) return 'nagad';
  if (bodyLower.includes('rocket') || bodyLower.includes('dbbl')) return 'rocket';
  if (bodyLower.includes('binance') || bodyLower.includes('usdt')) return 'binance';
  if (bodyLower.includes('upi')) return 'upi';
  if (bodyLower.includes('bkash')) return 'bkash';

  // Standard Nagad incoming SMS often says "Money Received" / "Uddokta" + "TxnID:"
  if (bodyLower.includes('txnid:') && (bodyLower.includes('money received') || bodyLower.includes('uddokta'))) {
    return 'nagad';
  }
  // Standard Rocket incoming SMS often mentions "A/C:" + "TxnId:"
  if (bodyLower.includes('txnid') && bodyLower.includes('a/c')) {
    return 'rocket';
  }

  return 'bkash';
}

export function parsePaymentSms(rawMessage: string, rawSender = ''): ParseSmsResult {
  const text = String(rawMessage || '').trim();
  if (!text) {
    return { ok: false, reason: 'SMS text is empty.' };
  }
  if (text.length > 1000) {
    return { ok: false, reason: 'SMS text is too long.' };
  }

  if (OUTGOING_OR_NON_PAYMENT_RE.test(text)) {
    return { ok: false, reason: 'Ignored outgoing, OTP, or non-payment SMS.' };
  }

  const hasIncomingPhrase = INCOMING_RE.test(text);
  const trxMatch = text.match(
    /\b(?:trx\s*id|txn\s*id|trxn\s*id|transaction\s*id)\b[:\s#-]*([A-Z0-9_-]{4,40})/i
  );

  if (!trxMatch) {
    return { ok: false, reason: 'No valid TrxID / TxnID found in SMS.' };
  }

  if (!hasIncomingPhrase) {
    return { ok: false, reason: 'SMS does not look like an incoming payment.' };
  }

  const trxKey = normalizeTrxKeyServer(trxMatch[1]);
  if (trxKey.length < 4 || trxKey.length > 40) {
    return { ok: false, reason: 'Invalid TrxID format.' };
  }

  // Prefer amount directly tied to received / cash in / amount label so Balance/Fee are never picked
  const focusedAmtMatch =
    text.match(/(?:received|cash\s*in|credited|amount)\s*[:\s]*(?:tk\.?|bdt|৳|inr|rs\.?|usdt)?\s*([\d,]+(?:\.\d{1,2})?)/i) ||
    text.match(/(?:tk\.?|bdt|৳)\s*([\d,]+(?:\.\d{1,2})?)\s+received/i) ||
    text.match(/(?:tk\.?|bdt|৳|inr|rs\.?|usdt)\s*([\d,]+(?:\.\d{1,2})?)/i);

  if (!focusedAmtMatch) {
    return { ok: false, reason: 'No payment amount found in SMS.' };
  }

  const numericAmt = Number(focusedAmtMatch[1].replace(/,/g, ''));
  const amount = Math.round(numericAmt);
  if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
    return { ok: false, reason: 'Payment amount must be between ৳10 and ৳100,000.' };
  }

  const senderMatch = text.match(
    /\b(?:from\s+(?:a\/c\s*[:\s]*)?|sender\s*[:\s]+|uddokta\s*[:\s]+)(\+?\d{6,15})/i
  );
  const senderNumber = (senderMatch ? senderMatch[1] : String(rawSender || '')).trim().slice(0, 40);
  const method = detectPaymentMethod(text, rawSender);

  return {
    ok: true,
    data: {
      method,
      amount,
      trxKey,
      senderNumber,
    },
  };
}
