/**
 * FF TOUR — Free 24/7 SMS Forwarder Webhook for Cloudflare Workers
 * -----------------------------------------------------------------
 * 1. Create a free Cloudflare account (no card required).
 * 2. Workers & Pages -> Create -> Create Worker -> Deploy.
 * 3. Click "Edit code", replace everything with this file, and click "Deploy".
 * 4. Go to Worker Settings -> Variables and Secrets -> Add Secret:
 *    - SMS_WEBHOOK_SECRET            (same secret you put in SMS Forwarder header x-webhook-secret)
 *    - FIREBASE_SERVICE_ACCOUNT_JSON (full JSON from Firebase Console -> Project Settings -> Service Accounts)
 * 5. Copy your Worker URL (e.g. https://ff-tour-sms.<name>.workers.dev)
 *    and put https://ff-tour-sms.<name>.workers.dev/api/webhooks/sms in SMS Forwarder (Request Type: POST).
 */

const DEFAULT_PROJECT_ID = 'pera-bot-e70bd';
const DEFAULT_DATABASE_ID = 'ai-studio-950cd8ba-1f63-4288-ac53-3faff723ca8c';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-webhook-secret',
};

const OUTGOING_OR_NON_PAYMENT_RE =
  /\b(you have sent|sent tk|cash\s*out|send money successful|payment\s+(?:of\s+)?tk|payment\s+successful|bill\s*pay|mobile\s*recharge|recharge\s+tk|purchase|withdraw(?:al)?|otp|one[- ]time password|verification code|secret code|your pin|do not share)\b/i;

const INCOMING_RE =
  /\b(you have received|money received|received\s+(?:tk|bdt|৳)|cash\s*in(?:\s+received|\s+tk|\s+of|\s+from)?|tk\.?\s*[\d,]+(?:\.\d{1,2})?\s+received|credited|deposited)\b/i;

let cachedFsToken = null;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function base64UrlEncodeBytes(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeString(str) {
  return base64UrlEncodeBytes(new TextEncoder().encode(str));
}

function constantTimeCompare(a, b) {
  const enc = new TextEncoder();
  const bufA = enc.encode(String(a || ''));
  const bufB = enc.encode(String(b || ''));
  const len = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (bufA[i] || 0) ^ (bufB[i] || 0);
  }
  return diff === 0;
}

function normalizeTrxKey(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
}

function detectPaymentMethod(rawMessage, rawSender = '') {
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

  if (bodyLower.includes('txnid:') && (bodyLower.includes('money received') || bodyLower.includes('uddokta'))) {
    return 'nagad';
  }
  if (bodyLower.includes('txnid') && bodyLower.includes('a/c')) {
    return 'rocket';
  }

  return 'bkash';
}

function parsePaymentSms(rawMessage, rawSender = '') {
  const text = String(rawMessage || '').trim();
  if (!text) return { ok: false, reason: 'SMS text is empty.' };
  if (text.length > 1000) return { ok: false, reason: 'SMS text is too long.' };

  if (OUTGOING_OR_NON_PAYMENT_RE.test(text)) {
    return { ok: false, reason: 'Ignored outgoing, OTP, or non-payment SMS.' };
  }

  const hasIncomingPhrase = INCOMING_RE.test(text);
  const trxMatch = text.match(
    /\b(?:trx\s*id|txn\s*id|trxn\s*id|transaction\s*id)\b[:\s#-]*([A-Z0-9_-]{4,40})/i
  );

  if (!trxMatch) return { ok: false, reason: 'No valid TrxID / TxnID found in SMS.' };
  if (!hasIncomingPhrase) return { ok: false, reason: 'SMS does not look like an incoming payment.' };

  const trxKey = normalizeTrxKey(trxMatch[1]);
  if (trxKey.length < 4 || trxKey.length > 40) {
    return { ok: false, reason: 'Invalid TrxID format.' };
  }

  const focusedAmtMatch =
    text.match(/(?:received|cash\s*in|credited|amount)\s*[:\s]*(?:tk\.?|bdt|৳|inr|rs\.?|usdt)?\s*([\d,]+(?:\.\d{1,2})?)/i) ||
    text.match(/(?:tk\.?|bdt|৳)\s*([\d,]+(?:\.\d{1,2})?)\s+received/i) ||
    text.match(/(?:tk\.?|bdt|৳|inr|rs\.?|usdt)\s*([\d,]+(?:\.\d{1,2})?)/i);

  if (!focusedAmtMatch) return { ok: false, reason: 'No payment amount found in SMS.' };

  const amount = Math.round(Number(focusedAmtMatch[1].replace(/,/g, '')));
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
    data: { method, amount, trxKey, senderNumber },
  };
}

function loadServiceAccount(env) {
  const raw = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const jsonText = raw.startsWith('{') ? raw : atob(raw);
    const parsed = JSON.parse(jsonText);
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function pemToArrayBuffer(pem) {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getFirestoreAccessToken(sa) {
  if (cachedFsToken && Date.now() < cachedFsToken.expiresAt - 60_000) {
    return cachedFsToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncodeString(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimB64 = base64UrlEncodeString(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${headerB64}.${claimB64}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsigned)
  );
  const assertion = `${unsigned}.${base64UrlEncodeBytes(new Uint8Array(signatureBuffer))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 120)}`);
  }

  const data = await tokenRes.json();
  if (!data.access_token) {
    throw new Error('Missing access_token from Google OAuth');
  }

  cachedFsToken = {
    token: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

async function createGatewayReceiptDoc(env, receipt) {
  const sa = loadServiceAccount(env);
  if (!sa) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the Worker.');
  }
  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID || sa.project_id || '').trim();
  const databaseId = String(env.FIREBASE_DATABASE_ID || DEFAULT_DATABASE_ID).trim();
  const accessToken = await getFirestoreAccessToken(sa);

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/gatewayReceipts?documentId=${encodeURIComponent(
    receipt.trxKey
  )}`;

  const payload = {
    fields: {
      trxKey: { stringValue: receipt.trxKey },
      method: { stringValue: receipt.method },
      amount: { integerValue: String(Math.round(receipt.amount)) },
      senderNumber: { stringValue: receipt.senderNumber.slice(0, 40) },
      claimed: { booleanValue: false },
      createdAt: { timestampValue: new Date().toISOString() },
    },
  };

  const fsRes = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (fsRes.status === 409) {
    return 'duplicate';
  }
  if (!fsRes.ok) {
    const errText = await fsRes.text().catch(() => '');
    throw new Error(`Firestore write failed (${fsRes.status}): ${errText.slice(0, 160)}`);
  }
  return 'created';
}

function sanitizeRawJsonText(rawText) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

async function extractIncomingFields(request) {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  const reqUrl = new URL(request.url);
  let bodyObj = {};

  if (contentType.includes('application/x-www-form-urlencoded')) {
    const text = await request.text();
    const params = new URLSearchParams(text);
    for (const [k, v] of params.entries()) {
      bodyObj[k] = v;
    }
  } else {
    const rawText = (await request.text()).trim();
    if (rawText.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawText);
        bodyObj = parsed && typeof parsed === 'object' ? parsed : { message: rawText };
      } catch {
        try {
          const repaired = JSON.parse(sanitizeRawJsonText(rawText));
          bodyObj = repaired && typeof repaired === 'object' ? repaired : { message: rawText };
        } catch {
          bodyObj = { message: rawText };
        }
      }
    } else if (rawText.length > 0) {
      bodyObj = { message: rawText };
    }
  }

  const rawMessage = String(
    bodyObj.message ??
      bodyObj.msg ??
      bodyObj.text ??
      bodyObj.sms ??
      bodyObj.body ??
      bodyObj.content ??
      reqUrl.searchParams.get('message') ??
      reqUrl.searchParams.get('text') ??
      reqUrl.searchParams.get('msg') ??
      ''
  ).trim();
  const rawSender = String(
    bodyObj.sender ??
      bodyObj.from ??
      bodyObj.phone ??
      bodyObj.address ??
      bodyObj.number ??
      reqUrl.searchParams.get('sender') ??
      reqUrl.searchParams.get('from') ??
      ''
  ).trim();

  return { rawMessage, rawSender };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'GET' && (pathname === '/' || pathname === '/api/health')) {
      return jsonResponse({ ok: true, service: 'ff-tour-sms-webhook' });
    }

    if (
      request.method === 'GET' &&
      (pathname === '/api/webhooks/sms/status' || pathname === '/status')
    ) {
      const secretConfigured = Boolean(
        env.SMS_WEBHOOK_SECRET && String(env.SMS_WEBHOOK_SECRET).trim().length >= 8
      );
      const firestoreReady = Boolean(loadServiceAccount(env));
      return jsonResponse({
        secretConfigured,
        firestoreReady,
        ready: secretConfigured && firestoreReady,
      });
    }

    if (request.method === 'GET' && pathname === '/api/webhooks/sms') {
      return jsonResponse(
        {
          ok: false,
          error: 'Use HTTP POST (not GET) to send SMS webhook payloads.',
        },
        405
      );
    }

    if (
      request.method === 'POST' &&
      (pathname === '/api/webhooks/sms' || pathname === '/')
    ) {
      const configuredSecret = String(env.SMS_WEBHOOK_SECRET || '').trim();
      if (configuredSecret.length < 8) {
        return jsonResponse(
          { ok: false, error: 'SMS_WEBHOOK_SECRET is not configured on this Worker yet.' },
          503
        );
      }

      const headerSecret = String(request.headers.get('x-webhook-secret') || '').trim();
      const authHeader = String(request.headers.get('authorization') || '').trim();
      const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const providedSecret = headerSecret || bearerSecret;

      if (!providedSecret || !constantTimeCompare(providedSecret, configuredSecret)) {
        return jsonResponse({ ok: false, error: 'Unauthorized webhook secret.' }, 401);
      }

      const { rawMessage, rawSender } = await extractIncomingFields(request);
      if (!rawMessage) {
        return jsonResponse(
          { ok: false, error: 'SMS text is empty. Check JSON body template: {"sender":"%from%","message":"%text%"}' },
          400
        );
      }
      const parsed = parsePaymentSms(rawMessage, rawSender);
      if (!parsed.ok) {
        // Return 200 so SMS Forwarder does not infinitely retry OTP / promo / outgoing SMS
        return jsonResponse({ ok: true, ignored: true, reason: parsed.reason }, 200);
      }

      try {
        const outcome = await createGatewayReceiptDoc(env, parsed.data);
        return jsonResponse({
          ok: true,
          ignored: false,
          status: outcome,
          receipt: {
            trxKey: parsed.data.trxKey,
            method: parsed.data.method,
            amount: parsed.data.amount,
          },
        });
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: err instanceof Error ? err.message : 'Could not save payment receipt.',
          },
          503
        );
      }
    }

    return jsonResponse({ ok: false, error: 'Not found.' }, 404);
  },
};
