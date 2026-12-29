import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { parsePaymentSms } from './src/lib/smsParser.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '256kb' }));
app.use(express.text({ type: 'text/plain', limit: '256kb' }));

const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
app.use('/uploads', express.static(UPLOADS_DIR));

// Ephemeral in-memory HMAC signing secret fallback if ADMIN_SESSION_SECRET is not provided
const SIGNING_SECRET =
  process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.length >= 16
    ? process.env.ADMIN_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

// First-run claimed admin hash (used only when process.env.ADMIN_SECRET_PASSWORD is empty)
let claimedAdminHash: { salt: string; hash: string } | null = null;

// Simple in-memory rate limit for admin unlock attempts
const attemptTracker = new Map<string, { count: number; resetAt: number }>();

// In-memory auto-payment gateway sessions (short-lived 10 minutes)
interface AutoGatewaySession {
  sessionId: string;
  gatewayOrderId: string;
  method: 'bkash' | 'nagad' | 'rocket' | 'card';
  amount: number;
  accountNumber: string;
  otp: string;
  expiresAt: number;
  consumed: boolean;
}
const autoGatewaySessions = new Map<string, AutoGatewaySession>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = attemptTracker.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptTracker.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 12;
}

function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function constantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function createAdminToken(operatorUid: string): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + 1000 * 60 * 60 * 4; // 4 hours
  const payloadObj = { uid: operatorUid, exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payloadB64).digest('base64url');
  return { token: `${payloadB64}.${sig}`, expiresAt };
}

function verifyAdminToken(token: string): { valid: boolean; uid?: string; expiresAt?: number } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SIGNING_SECRET).update(payloadB64).digest('base64url');
  if (!constantTimeCompare(sig, expectedSig)) return { valid: false };
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, uid: String(parsed.uid || ''), expiresAt: parsed.exp };
  } catch {
    return { valid: false };
  }
}

function hasEnvAdminPassword(): boolean {
  return typeof process.env.ADMIN_SECRET_PASSWORD === 'string' && process.env.ADMIN_SECRET_PASSWORD.trim().length > 0;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// ==================== AI SUPPORT CHATBOT (SERVER-SIDE GEMINI) ====================
const aiSupportRateTracker = new Map<string, { count: number; resetAt: number }>();

function isSupportChatRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = aiSupportRateTracker.get(ip);
  if (!entry || now > entry.resetAt) {
    aiSupportRateTracker.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 20;
}

let cachedGeminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

function applySupportCors(req: express.Request, res: express.Response): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const allowedOrigin =
    !origin ||
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin.startsWith('http://localhost:') ||
    origin === 'capacitor://localhost' ||
    origin.endsWith('.run.app')
      ? origin || '*'
      : '';
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

app.options('/api/support/chat', (req, res) => {
  applySupportCors(req, res);
  res.status(204).end();
});

app.post('/api/support/chat', async (req, res) => {
  applySupportCors(req, res);
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (isSupportChatRateLimited(clientIp)) {
    res.status(429).json({
      error: 'অনেক বেশি মেসেজ পাঠানো হয়েছে। অনুগ্রহ করে ১ মিনিট পর আবার চেষ্টা করুন।',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI চ্যাটবট সার্ভার এখনো প্রস্তুত হয়নি। নিচের বাটনে চাপ দিয়ে সরাসরি সাপোর্ট অ্যাডমিনের সাথে কানেক্ট করুন।',
    });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    messages?: unknown;
    faqs?: unknown;
    context?: unknown;
  };

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    res.status(400).json({ error: 'কমপক্ষে একটি মেসেজ লিখুন।' });
    return;
  }

  const safeHistory = body.messages
    .slice(-12)
    .map((m) => {
      const item = m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
      const role = item.role === 'assistant' ? 'assistant' : 'user';
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 600) : '';
      return { role, text };
    })
    .filter((m) => m.text.length > 0);

  if (safeHistory.length === 0 || safeHistory[safeHistory.length - 1].role !== 'user') {
    res.status(400).json({ error: 'বৈধ ইউজার মেসেজ প্রয়োজন।' });
    return;
  }

  const safeFaqs = Array.isArray(body.faqs)
    ? body.faqs
        .slice(0, 15)
        .map((f) => {
          const item = f && typeof f === 'object' ? (f as Record<string, unknown>) : {};
          const q = typeof item.question === 'string' ? item.question.trim().slice(0, 200) : '';
          const a = typeof item.answer === 'string' ? item.answer.trim().slice(0, 500) : '';
          return q && a ? `Q: ${q}\nA: ${a}` : '';
        })
        .filter(Boolean)
        .join('\n\n')
    : '';

  const ctx =
    body.context && typeof body.context === 'object'
      ? (body.context as Record<string, unknown>)
      : {};
  const minWithdrawal = Number.isFinite(Number(ctx.minWithdrawal))
    ? Math.max(10, Math.min(100000, Number(ctx.minWithdrawal)))
    : 50;
  const coinsPerKillDefault = Number.isFinite(Number(ctx.coinsPerKillDefault))
    ? Math.max(0, Math.min(1000, Number(ctx.coinsPerKillDefault)))
    : 1;
  const supportTelegram =
    typeof ctx.supportTelegram === 'string' ? ctx.supportTelegram.trim().slice(0, 64) : '';
  const playerName =
    typeof ctx.playerName === 'string' ? ctx.playerName.trim().slice(0, 50) : 'Player';
  const walletBalance = Number.isFinite(Number(ctx.walletBalance))
    ? Math.max(0, Number(ctx.walletBalance))
    : 0;

  const systemInstruction = [
    'You are the warm, polite, smart AI Support Assistant for FF TOUR, a Free Fire esports tournament app in Bangladesh.',
    'Always reply in friendly, natural Bengali (use Banglish/English only if the user explicitly prefers it). Keep replies concise (2-4 crisp sentences), clear, and helpful.',
    'If the user sends a casual greeting (like "Hlw", "Hi", "Hello", "Assalamu Alaikum", "ভাই"), greet them warmly by name and ask what issue you can help with today — and keep needsAdmin = false!',
    'Important App Info:',
    `- Player name: ${playerName} (Wallet balance: ${walletBalance} BDT)`,
    `- Minimum withdrawal: ${minWithdrawal} BDT (bKash / Nagad / Rocket). Withdrawals are verified by Admin (usually 15-60 mins).`,
    `- Auto Deposit: bKash / Nagad / Rocket / Binance / UPI. Matching TrxIDs auto-approve instantly; unmatched TrxIDs stay pending for Admin review (5-15 mins).`,
    `- Match Room ID & Password: Shown inside "My Matches" / match card 10-15 minutes before start.`,
    `- Free Match & Coin Match: Players can join Free Matches for free or using Coins earned from match kills (default ${coinsPerKillDefault} coin/kill) and unlock RGB avatar frames in Profile Shop.`,
    `- Bio & Verified Badge: Both require Admin approval from Profile section.`,
    supportTelegram
      ? `- Admin Telegram for fast reply: ${supportTelegram}`
      : '- Admin Telegram is not configured yet; advise connecting to a live Support Admin.',
    safeFaqs ? `\nLive FAQ Knowledge Base:\n${safeFaqs}` : '',
    '\nRules:',
    '- Never ask for passwords, OTPs, bKash PINs, or API keys.',
    '- Never promise manual refunds or confirm payments yourself — explain clearly how Admin checks them.',
    '- Set needsAdmin to true ONLY when: (a) the user asks to talk to Admin/support staff/human, (b) they say your previous solution did not work / still stuck, (c) a deposit/withdrawal is stuck/rejected/missing, (d) account is banned or match dispute/cheater report requires human review.',
    '- For greetings or simple questions you can answer directly, set needsAdmin to false.',
    '- When needsAdmin is true, politely tell them to tap the "অ্যাডমিনের সাথে কানেক্ট করুন" button below so a live Support Admin can accept their request and chat directly.',
  ]
    .filter(Boolean)
    .join('\n');

  const conversationTranscript = safeHistory
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: `Conversation so far:\n${conversationTranscript}\n\nRespond to the user's latest message in JSON.`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Short, friendly Bengali support reply (2-4 sentences).',
            },
            needsAdmin: {
              type: 'boolean',
              description:
                'True ONLY when the user needs direct Admin escalation, asks for a human, or reports the bot advice did not solve their issue.',
            },
            suggestedCategory: {
              type: 'string',
              enum: ['deposit', 'withdraw', 'match', 'account', 'other'],
            },
            suggestedSubject: {
              type: 'string',
              description: 'Concise ticket subject (3-8 words) summarizing the user issue.',
            },
          },
          required: ['reply', 'needsAdmin', 'suggestedCategory', 'suggestedSubject'],
        },
      },
      store: false,
    });

    const maybeInteraction = interaction as unknown as {
      output_text?: string;
      outputs?: Array<{ type?: string; text?: string }>;
    };
    let rawText = (maybeInteraction.output_text || '').trim();
    if (!rawText && Array.isArray(maybeInteraction.outputs)) {
      rawText = maybeInteraction.outputs
        .filter((o) => o && typeof o.text === 'string')
        .map((o) => o.text || '')
        .join('\n')
        .trim();
    }
    if (!rawText) {
      throw new Error('Empty response from Gemini model.');
    }

    let parsed: {
      reply?: string;
      needsAdmin?: boolean;
      suggestedCategory?: string;
      suggestedSubject?: string;
    };
    try {
      const cleanedJson = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
      parsed = JSON.parse(cleanedJson);
    } catch {
      parsed = {
        reply: rawText.slice(0, 800),
        needsAdmin: false,
        suggestedCategory: 'other',
        suggestedSubject: 'Player Support Request',
      };
    }

    const allowedCats = new Set(['deposit', 'withdraw', 'match', 'account', 'other']);
    const safeCat = allowedCats.has(String(parsed.suggestedCategory))
      ? String(parsed.suggestedCategory)
      : 'other';

    res.json({
      reply: String(parsed.reply || '').trim().slice(0, 900) || 'হ্যালো! কীভাবে সাহায্য করতে পারি বলুন।',
      needsAdmin: Boolean(parsed.needsAdmin),
      suggestedCategory: safeCat,
      suggestedSubject: String(parsed.suggestedSubject || 'Support Request').trim().slice(0, 100),
    });
  } catch (err) {
    console.error('AI support chat error:', err instanceof Error ? err.message : err);
    const status = (err as { status?: number })?.status;
    if (status === 429) {
      res.status(429).json({
        error: 'AI সার্ভিস এখন ব্যস্ত আছে। নিচের বাটনে চাপ দিয়ে সরাসরি অ্যাডমিনের সাথে যোগাযোগ করুন।',
      });
      return;
    }
    res.status(502).json({
      error: 'AI চ্যাটবটে সংযোগ সমস্যা হয়েছে। দয়া করে আবার চেষ্টা করুন অথবা অ্যাডমিনের সাথে কানেক্ট করুন।',
    });
  }
});

// ==================== SMS FORWARDER AUTO-PAYMENT WEBHOOK ====================
const webhookAttempts = new Map<string, { count: number; resetAt: number }>();

function isWebhookRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = webhookAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    webhookAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 60;
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

let cachedFsToken: { token: string; expiresAt: number } | null = null;

function loadServiceAccount(): ServiceAccountCreds | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const jsonText = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonText) as Partial<ServiceAccountCreds>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function loadFirebaseAppletMeta(): { projectId: string; databaseId: string } {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      projectId: String(raw.projectId || ''),
      databaseId: String(raw.firestoreDatabaseId || '(default)'),
    };
  } catch {
    return { projectId: '', databaseId: '(default)' };
  }
}

async function getFirestoreAccessToken(sa: ServiceAccountCreds): Promise<string> {
  if (cachedFsToken && Date.now() < cachedFsToken.expiresAt - 60_000) {
    return cachedFsToken.token;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  ).toString('base64url');
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(sa.private_key, 'base64url');
  const assertion = `${unsigned}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`OAuth token exchange failed (${tokenRes.status})`);
  }
  const data = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Missing access_token from Google OAuth');
  }
  cachedFsToken = {
    token: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

async function createGatewayReceiptDoc(receipt: {
  trxKey: string;
  method: string;
  amount: number;
  senderNumber: string;
}): Promise<'created' | 'duplicate'> {
  const sa = loadServiceAccount();
  if (!sa) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the server.');
  }
  const meta = loadFirebaseAppletMeta();
  const projectId = meta.projectId || sa.project_id || '';
  if (!projectId) {
    throw new Error('Firebase projectId is missing.');
  }
  const accessToken = await getFirestoreAccessToken(sa);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(meta.databaseId)}/documents/gatewayReceipts?documentId=${encodeURIComponent(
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

app.get('/api/webhooks/sms/status', (_req, res) => {
  const secretConfigured = Boolean(
    process.env.SMS_WEBHOOK_SECRET && process.env.SMS_WEBHOOK_SECRET.trim().length >= 8
  );
  const firestoreReady = Boolean(loadServiceAccount());
  res.json({
    secretConfigured,
    firestoreReady,
    ready: secretConfigured && firestoreReady,
  });
});

app.get('/api/webhooks/sms', (_req, res) => {
  res.status(405).json({
    ok: false,
    error: 'Use HTTP POST (not GET) to send SMS webhook payloads.',
  });
});

app.post('/api/webhooks/sms', async (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (isWebhookRateLimited(clientIp)) {
    res.status(429).json({ ok: false, error: 'Too many requests.' });
    return;
  }

  const configuredSecret = (process.env.SMS_WEBHOOK_SECRET || '').trim();
  if (configuredSecret.length < 8) {
    res.status(503).json({
      ok: false,
      error: 'SMS_WEBHOOK_SECRET is not configured on the server yet.',
    });
    return;
  }

  const headerSecret = String(req.headers['x-webhook-secret'] || '').trim();
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const providedSecret = headerSecret || bearerSecret;

  if (!providedSecret || !constantTimeCompare(providedSecret, configuredSecret)) {
    res.status(401).json({ ok: false, error: 'Unauthorized webhook secret.' });
    return;
  }

  let bodyObj: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    const trimmedRaw = req.body.trim();
    if (trimmedRaw.startsWith('{')) {
      try {
        const parsedJson = JSON.parse(trimmedRaw) as unknown;
        bodyObj =
          parsedJson && typeof parsedJson === 'object'
            ? (parsedJson as Record<string, unknown>)
            : { message: trimmedRaw };
      } catch {
        bodyObj = { message: trimmedRaw };
      }
    } else {
      bodyObj = { message: trimmedRaw };
    }
  } else if (req.body && typeof req.body === 'object') {
    bodyObj = req.body as Record<string, unknown>;
  }

  // Support common SMS Forwarder / Zerogic / MacroDroid JSON, form, and plain-text payloads
  const rawMessage = String(
    bodyObj.message ??
      bodyObj.msg ??
      bodyObj.text ??
      bodyObj.sms ??
      bodyObj.body ??
      bodyObj.content ??
      ''
  ).trim();
  const rawSender = String(
    bodyObj.sender ?? bodyObj.from ?? bodyObj.phone ?? bodyObj.address ?? bodyObj.number ?? ''
  ).trim();

  const parsed = parsePaymentSms(rawMessage, rawSender);
  if (!parsed.ok) {
    // Return 200 with ignored:true so SMS Forwarder apps don't infinitely retry promo/OTP messages
    res.status(200).json({ ok: true, ignored: true, reason: parsed.reason });
    return;
  }

  try {
    const outcome = await createGatewayReceiptDoc(parsed.data);
    res.status(200).json({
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
    console.error('SMS webhook write error:', err instanceof Error ? err.message : err);
    res.status(503).json({
      ok: false,
      error: 'Could not save payment receipt. Check FIREBASE_SERVICE_ACCOUNT_JSON secret.',
    });
  }
});

app.get('/firebase-applet-config.json', (_req, res) => {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(cfgPath);
  } else {
    res.status(404).json({ error: 'Firebase configuration not found.' });
  }
});

app.get('/admin', (_req, res) => {
  res.redirect(302, '/admin/');
});

app.get('/admin/download', (_req, res) => {
  const candidates = [
    path.resolve(__dirname, 'public/admin/index.html'),
    path.resolve(__dirname, 'dist/admin/index.html'),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) {
    res.status(404).send('Standalone admin index.html not found.');
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.download(filePath, 'index.html');
});

app.get('/api/admin/status', (_req, res) => {
  const envConfigured = hasEnvAdminPassword();
  const configured = envConfigured || claimedAdminHash !== null;
  res.json({
    configured,
    source: envConfigured ? 'env' : claimedAdminHash ? 'claimed' : 'unconfigured',
  });
});

app.post('/api/admin/bootstrap', (req, res) => {
  if (hasEnvAdminPassword() || claimedAdminHash !== null) {
    res.status(409).json({ error: 'Admin secret password is already configured.' });
    return;
  }
  const { password, operatorUid } = req.body ?? {};
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Secret password must be between 6 and 128 characters.' });
    return;
  }
  if (typeof operatorUid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(operatorUid)) {
    res.status(400).json({ error: 'Valid signed-in operator UID is required.' });
    return;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordScrypt(password, salt);
  claimedAdminHash = { salt, hash };

  const session = createAdminToken(operatorUid);
  res.json(session);
});

app.post('/api/admin/unlock', (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (isRateLimited(clientIp)) {
    res.status(429).json({ error: 'Too many attempts. Wait 60 seconds and try again.' });
    return;
  }

  const { password, operatorUid } = req.body ?? {};
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    res.status(400).json({ error: 'Password is required.' });
    return;
  }
  if (typeof operatorUid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(operatorUid)) {
    res.status(400).json({ error: 'Valid signed-in operator UID is required.' });
    return;
  }

  if (hasEnvAdminPassword()) {
    const envDigest = crypto.createHash('sha256').update(process.env.ADMIN_SECRET_PASSWORD!.trim()).digest('hex');
    const inputDigest = crypto.createHash('sha256').update(password).digest('hex');
    if (!constantTimeCompare(envDigest, inputDigest)) {
      res.status(401).json({ error: 'Invalid admin secret password.' });
      return;
    }
    const session = createAdminToken(operatorUid);
    res.json(session);
    return;
  }

  if (claimedAdminHash) {
    const candidateHash = hashPasswordScrypt(password, claimedAdminHash.salt);
    if (!constantTimeCompare(candidateHash, claimedAdminHash.hash)) {
      res.status(401).json({ error: 'Invalid admin secret password.' });
      return;
    }
    const session = createAdminToken(operatorUid);
    res.json(session);
    return;
  }

  res.status(428).json({ error: 'Admin secret password has not been initialized yet.' });
});

app.get('/api/admin/verify', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ valid: false });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const result = verifyAdminToken(token);
  if (!result.valid) {
    res.status(401).json({ valid: false });
    return;
  }
  res.json(result);
});

app.post('/api/admin/upload-cover', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin token required.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const authRes = verifyAdminToken(token);
  if (!authRes.valid) {
    res.status(401).json({ error: 'Invalid or expired admin session.' });
    return;
  }

  const { dataUrl } = req.body ?? {};
  if (typeof dataUrl !== 'string') {
    res.status(400).json({ error: 'Image dataUrl is required.' });
    return;
  }

  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPG, or WEBP images are allowed.' });
    return;
  }

  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 1_500_000) {
    res.status(400).json({ error: 'Image must be under 1.5 MB.' });
    return;
  }

  const filename = `cover-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const outPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(outPath, buffer);
  res.json({ url: `/uploads/${filename}` });
});

// Manual Payment Gateway Session
app.post('/api/gateway/checkout', (req, res) => {
  const { method, amount, accountNumber } = req.body ?? {};
  const allowedMethods = new Set(['bkash', 'nagad', 'rocket', 'card']);
  if (typeof method !== 'string' || !allowedMethods.has(method)) {
    res.status(400).json({ error: 'Unsupported payment method.' });
    return;
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 10 || amount > 100000) {
    res.status(400).json({ error: 'Amount must be between 10 and 100,000.' });
    return;
  }
  if (typeof accountNumber !== 'string' || accountNumber.trim().length < 4 || accountNumber.trim().length > 40) {
    res.status(400).json({ error: 'Valid sender wallet/card reference is required.' });
    return;
  }

  const gatewayOrderId = `GW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const merchantTargets: Record<string, string> = {
    bkash: '01700-884422 (bKash Merchant)',
    nagad: '01800-884422 (Nagad Merchant)',
    rocket: '01900-8844229 (Rocket Merchant)',
    card: 'FF-OPS Instant Gateway Checkout',
  };

  res.json({
    gatewayOrderId,
    merchantTarget: merchantTargets[method],
    amount,
    method,
    createdAt: new Date().toISOString(),
  });
});

// Auto Payment Gateway: Initiate Instant Checkout Session
app.post('/api/gateway/auto-checkout', (req, res) => {
  const { method, amount, accountNumber } = req.body ?? {};
  const allowedMethods = new Set(['bkash', 'nagad', 'rocket', 'card']);
  if (typeof method !== 'string' || !allowedMethods.has(method)) {
    res.status(400).json({ error: 'Unsupported payment method.' });
    return;
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 10 || amount > 25000) {
    res.status(400).json({ error: 'Auto gateway supports ৳10 to ৳25,000 per transaction.' });
    return;
  }
  if (typeof accountNumber !== 'string' || accountNumber.trim().length < 4 || accountNumber.trim().length > 40) {
    res.status(400).json({ error: 'Valid wallet number or card last-4 digits required.' });
    return;
  }

  const sessionId = crypto.randomBytes(8).toString('hex');
  const gatewayOrderId = `GW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = Date.now() + 1000 * 60 * 10;

  autoGatewaySessions.set(sessionId, {
    sessionId,
    gatewayOrderId,
    method: method as AutoGatewaySession['method'],
    amount,
    accountNumber: accountNumber.trim(),
    otp,
    expiresAt,
    consumed: false,
  });

  res.json({
    sessionId,
    gatewayOrderId,
    method,
    amount,
    accountNumber: accountNumber.trim(),
    verificationCode: otp,
    expiresAt,
  });
});

// Auto Payment Gateway: Verify OTP & Issue Verified AUTO Reference
app.post('/api/gateway/auto-verify', (req, res) => {
  const { sessionId, otp } = req.body ?? {};
  if (typeof sessionId !== 'string' || typeof otp !== 'string') {
    res.status(400).json({ error: 'Session ID and verification code are required.' });
    return;
  }

  const session = autoGatewaySessions.get(sessionId);
  if (!session) {
    res.status(404).json({ error: 'Checkout session not found or expired.' });
    return;
  }
  if (session.consumed || Date.now() > session.expiresAt) {
    autoGatewaySessions.delete(sessionId);
    res.status(410).json({ error: 'Checkout session expired. Start a new payment.' });
    return;
  }
  if (!constantTimeCompare(otp.trim(), session.otp)) {
    res.status(401).json({ error: 'Invalid verification code.' });
    return;
  }

  session.consumed = true;
  autoGatewaySessions.delete(sessionId);

  const trxReference = `AUTO-${session.gatewayOrderId.replace('GW-', '')}`;
  res.json({
    verified: true,
    trxReference,
    gatewayOrderId: session.gatewayOrderId,
    method: session.method,
    amount: session.amount,
    accountNumber: session.accountNumber,
  });
});

async function startServer() {
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    const viteClientStub = `
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const [pathname, search] = url.split('?');
  return pathname + '?' + queryToInject + (search ? '&' + search : '');
}

export class ErrorOverlay {}
`.trim();

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(viteClientStub);
    });

    app.get('/admin/', (_req, res) => {
      const adminHtml = path.resolve(__dirname, 'public/admin/index.html');
      if (fs.existsSync(adminHtml)) {
        res.sendFile(adminHtml);
      } else {
        res.status(404).send('Admin panel not found.');
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
