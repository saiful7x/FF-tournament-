// server.ts
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express from "express";
import { GoogleGenAI } from "@google/genai";

// src/lib/smsParser.ts
var OUTGOING_OR_NON_PAYMENT_RE = /\b(you have sent|sent tk|cash\s*out|send money successful|payment\s+(?:of\s+)?tk|payment\s+successful|bill\s*pay|mobile\s*recharge|recharge\s+tk|purchase|withdraw(?:al)?|otp|one[- ]time password|verification code|secret code|your pin|do not share)\b/i;
var INCOMING_RE = /\b(you have received|money received|received\s+(?:tk|bdt|৳)|cash\s*in(?:\s+received|\s+tk|\s+of|\s+from)?|tk\.?\s*[\d,]+(?:\.\d{1,2})?\s+received|credited|deposited)\b/i;
function normalizeTrxKeyServer(raw) {
  return String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40);
}
function detectPaymentMethod(rawMessage, rawSender = "") {
  const senderLower = String(rawSender || "").toLowerCase();
  const bodyLower = String(rawMessage || "").toLowerCase();
  if (senderLower.includes("nagad") || senderLower.includes("16167")) return "nagad";
  if (senderLower.includes("rocket") || senderLower.includes("dbbl") || senderLower.includes("16216")) {
    return "rocket";
  }
  if (senderLower.includes("bkash") || senderLower.includes("16247")) return "bkash";
  if (bodyLower.includes("nagad")) return "nagad";
  if (bodyLower.includes("rocket") || bodyLower.includes("dbbl")) return "rocket";
  if (bodyLower.includes("binance") || bodyLower.includes("usdt")) return "binance";
  if (bodyLower.includes("upi")) return "upi";
  if (bodyLower.includes("bkash")) return "bkash";
  if (bodyLower.includes("txnid:") && (bodyLower.includes("money received") || bodyLower.includes("uddokta"))) {
    return "nagad";
  }
  if (bodyLower.includes("txnid") && bodyLower.includes("a/c")) {
    return "rocket";
  }
  return "bkash";
}
function parsePaymentSms(rawMessage, rawSender = "") {
  const text = String(rawMessage || "").trim();
  if (!text) {
    return { ok: false, reason: "SMS text is empty." };
  }
  if (text.length > 1e3) {
    return { ok: false, reason: "SMS text is too long." };
  }
  if (OUTGOING_OR_NON_PAYMENT_RE.test(text)) {
    return { ok: false, reason: "Ignored outgoing, OTP, or non-payment SMS." };
  }
  const hasIncomingPhrase = INCOMING_RE.test(text);
  const trxMatch = text.match(
    /\b(?:trx\s*id|txn\s*id|trxn\s*id|transaction\s*id)\b[:\s#-]*([A-Z0-9_-]{4,40})/i
  );
  if (!trxMatch) {
    return { ok: false, reason: "No valid TrxID / TxnID found in SMS." };
  }
  if (!hasIncomingPhrase) {
    return { ok: false, reason: "SMS does not look like an incoming payment." };
  }
  const trxKey = normalizeTrxKeyServer(trxMatch[1]);
  if (trxKey.length < 4 || trxKey.length > 40) {
    return { ok: false, reason: "Invalid TrxID format." };
  }
  const focusedAmtMatch = text.match(/(?:received|cash\s*in|credited|amount)\s*[:\s]*(?:tk\.?|bdt|৳|inr|rs\.?|usdt)?\s*([\d,]+(?:\.\d{1,2})?)/i) || text.match(/(?:tk\.?|bdt|৳)\s*([\d,]+(?:\.\d{1,2})?)\s+received/i) || text.match(/(?:tk\.?|bdt|৳|inr|rs\.?|usdt)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (!focusedAmtMatch) {
    return { ok: false, reason: "No payment amount found in SMS." };
  }
  const numericAmt = Number(focusedAmtMatch[1].replace(/,/g, ""));
  const amount = Math.round(numericAmt);
  if (!Number.isFinite(amount) || amount < 10 || amount > 1e5) {
    return { ok: false, reason: "Payment amount must be between \u09F310 and \u09F3100,000." };
  }
  const senderMatch = text.match(
    /\b(?:from\s+(?:a\/c\s*[:\s]*)?|sender\s*[:\s]+|uddokta\s*[:\s]+)(\+?\d{6,15})/i
  );
  const senderNumber = (senderMatch ? senderMatch[1] : String(rawSender || "")).trim().slice(0, 40);
  const method = detectPaymentMethod(text, rawSender);
  return {
    ok: true,
    data: {
      method,
      amount,
      trxKey,
      senderNumber
    }
  };
}

// server.ts
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var app = express();
var PORT = 3e3;
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false, limit: "256kb" }));
app.use(express.text({ type: "text/plain", limit: "256kb" }));
var UPLOADS_DIR = path.resolve(__dirname, "uploads");
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
app.use("/uploads", express.static(UPLOADS_DIR));
var SIGNING_SECRET = process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.length >= 16 ? process.env.ADMIN_SESSION_SECRET : crypto.randomBytes(32).toString("hex");
var claimedAdminHash = null;
var attemptTracker = /* @__PURE__ */ new Map();
var autoGatewaySessions = /* @__PURE__ */ new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const entry = attemptTracker.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptTracker.set(ip, { count: 1, resetAt: now + 6e4 });
    return false;
  }
  entry.count += 1;
  return entry.count > 12;
}
function hashPasswordScrypt(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}
function constantTimeCompare(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
function createAdminToken(operatorUid) {
  const expiresAt = Date.now() + 1e3 * 60 * 60 * 4;
  const payloadObj = { uid: operatorUid, exp: expiresAt, nonce: crypto.randomBytes(8).toString("hex") };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SIGNING_SECRET).update(payloadB64).digest("base64url");
  return { token: `${payloadB64}.${sig}`, expiresAt };
}
function verifyAdminToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", SIGNING_SECRET).update(payloadB64).digest("base64url");
  if (!constantTimeCompare(sig, expectedSig)) return { valid: false };
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, uid: String(parsed.uid || ""), expiresAt: parsed.exp };
  } catch {
    return { valid: false };
  }
}
function hasEnvAdminPassword() {
  return typeof process.env.ADMIN_SECRET_PASSWORD === "string" && process.env.ADMIN_SECRET_PASSWORD.trim().length > 0;
}
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});
var aiSupportRateTracker = /* @__PURE__ */ new Map();
function isSupportChatRateLimited(ip) {
  const now = Date.now();
  const entry = aiSupportRateTracker.get(ip);
  if (!entry || now > entry.resetAt) {
    aiSupportRateTracker.set(ip, { count: 1, resetAt: now + 6e4 });
    return false;
  }
  entry.count += 1;
  return entry.count > 20;
}
var cachedGeminiClient = null;
function getGeminiClient() {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key || key === "MY_GEMINI_API_KEY") return null;
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedGeminiClient;
}
function applySupportCors(req, res) {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  const allowedOrigin = !origin || origin === "https://localhost" || origin === "http://localhost" || origin.startsWith("http://localhost:") || origin === "capacitor://localhost" || origin.endsWith(".run.app") ? origin || "*" : "";
  if (allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}
app.options("/api/support/chat", (req, res) => {
  applySupportCors(req, res);
  res.status(204).end();
});
app.post("/api/support/chat", async (req, res) => {
  applySupportCors(req, res);
  const clientIp = req.ip || req.socket.remoteAddress || "unknown";
  if (isSupportChatRateLimited(clientIp)) {
    res.status(429).json({
      error: "\u0985\u09A8\u09C7\u0995 \u09AC\u09C7\u09B6\u09BF \u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09DF\u09C7\u099B\u09C7\u0964 \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09E7 \u09AE\u09BF\u09A8\u09BF\u099F \u09AA\u09B0 \u0986\u09AC\u09BE\u09B0 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09C1\u09A8\u0964"
    });
    return;
  }
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "AI \u099A\u09CD\u09AF\u09BE\u099F\u09AC\u099F \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u098F\u0996\u09A8\u09CB \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4 \u09B9\u09DF\u09A8\u09BF\u0964 \u09A8\u09BF\u099A\u09C7\u09B0 \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09DF\u09C7 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u09B8\u09BE\u09AA\u09CB\u09B0\u09CD\u099F \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u09A8\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964"
    });
    return;
  }
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    res.status(400).json({ error: "\u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 \u098F\u0995\u099F\u09BF \u09AE\u09C7\u09B8\u09C7\u099C \u09B2\u09BF\u0996\u09C1\u09A8\u0964" });
    return;
  }
  const safeHistory = body.messages.slice(-12).map((m) => {
    const item = m && typeof m === "object" ? m : {};
    const role = item.role === "assistant" ? "assistant" : "user";
    const text = typeof item.text === "string" ? item.text.trim().slice(0, 600) : "";
    return { role, text };
  }).filter((m) => m.text.length > 0);
  if (safeHistory.length === 0 || safeHistory[safeHistory.length - 1].role !== "user") {
    res.status(400).json({ error: "\u09AC\u09C8\u09A7 \u0987\u0989\u099C\u09BE\u09B0 \u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09CD\u09B0\u09DF\u09CB\u099C\u09A8\u0964" });
    return;
  }
  const safeFaqs = Array.isArray(body.faqs) ? body.faqs.slice(0, 15).map((f) => {
    const item = f && typeof f === "object" ? f : {};
    const q = typeof item.question === "string" ? item.question.trim().slice(0, 200) : "";
    const a = typeof item.answer === "string" ? item.answer.trim().slice(0, 500) : "";
    return q && a ? `Q: ${q}
A: ${a}` : "";
  }).filter(Boolean).join("\n\n") : "";
  const ctx = body.context && typeof body.context === "object" ? body.context : {};
  const minWithdrawal = Number.isFinite(Number(ctx.minWithdrawal)) ? Math.max(10, Math.min(1e5, Number(ctx.minWithdrawal))) : 50;
  const coinsPerKillDefault = Number.isFinite(Number(ctx.coinsPerKillDefault)) ? Math.max(0, Math.min(1e3, Number(ctx.coinsPerKillDefault))) : 1;
  const supportTelegram = typeof ctx.supportTelegram === "string" ? ctx.supportTelegram.trim().slice(0, 64) : "";
  const playerName = typeof ctx.playerName === "string" ? ctx.playerName.trim().slice(0, 50) : "Player";
  const walletBalance = Number.isFinite(Number(ctx.walletBalance)) ? Math.max(0, Number(ctx.walletBalance)) : 0;
  const systemInstruction = [
    "You are the warm, polite, smart AI Support Assistant for FF TOUR, a Free Fire esports tournament app in Bangladesh.",
    "Always reply in friendly, natural Bengali (use Banglish/English only if the user explicitly prefers it). Keep replies concise (2-4 crisp sentences), clear, and helpful.",
    'If the user sends a casual greeting (like "Hlw", "Hi", "Hello", "Assalamu Alaikum", "\u09AD\u09BE\u0987"), greet them warmly by name and ask what issue you can help with today \u2014 and keep needsAdmin = false!',
    "Important App Info:",
    `- Player name: ${playerName} (Wallet balance: ${walletBalance} BDT)`,
    `- Minimum withdrawal: ${minWithdrawal} BDT (bKash / Nagad / Rocket). Withdrawals are verified by Admin (usually 15-60 mins).`,
    `- Auto Deposit: bKash / Nagad / Rocket / Binance / UPI. Matching TrxIDs auto-approve instantly; unmatched TrxIDs stay pending for Admin review (5-15 mins).`,
    `- Match Room ID & Password: Shown inside "My Matches" / match card 10-15 minutes before start.`,
    `- Free Match & Coin Match: Players can join Free Matches for free or using Coins earned from match kills (default ${coinsPerKillDefault} coin/kill) and unlock RGB avatar frames in Profile Shop.`,
    `- Bio & Verified Badge: Both require Admin approval from Profile section.`,
    supportTelegram ? `- Admin Telegram for fast reply: ${supportTelegram}` : "- Admin Telegram is not configured yet; advise connecting to a live Support Admin.",
    safeFaqs ? `
Live FAQ Knowledge Base:
${safeFaqs}` : "",
    "\nRules:",
    "- Never ask for passwords, OTPs, bKash PINs, or API keys.",
    "- Never promise manual refunds or confirm payments yourself \u2014 explain clearly how Admin checks them.",
    "- Set needsAdmin to true ONLY when: (a) the user asks to talk to Admin/support staff/human, (b) they say your previous solution did not work / still stuck, (c) a deposit/withdrawal is stuck/rejected/missing, (d) account is banned or match dispute/cheater report requires human review.",
    "- For greetings or simple questions you can answer directly, set needsAdmin to false.",
    '- When needsAdmin is true, politely tell them to tap the "\u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u09A8\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8" button below so a live Support Admin can accept their request and chat directly.'
  ].filter(Boolean).join("\n");
  const conversationTranscript = safeHistory.map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`).join("\n");
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: `Conversation so far:
${conversationTranscript}

Respond to the user's latest message in JSON.`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            reply: {
              type: "string",
              description: "Short, friendly Bengali support reply (2-4 sentences)."
            },
            needsAdmin: {
              type: "boolean",
              description: "True ONLY when the user needs direct Admin escalation, asks for a human, or reports the bot advice did not solve their issue."
            },
            suggestedCategory: {
              type: "string",
              enum: ["deposit", "withdraw", "match", "account", "other"]
            },
            suggestedSubject: {
              type: "string",
              description: "Concise ticket subject (3-8 words) summarizing the user issue."
            }
          },
          required: ["reply", "needsAdmin", "suggestedCategory", "suggestedSubject"]
        }
      },
      store: false
    });
    const maybeInteraction = interaction;
    let rawText = (maybeInteraction.output_text || "").trim();
    if (!rawText && Array.isArray(maybeInteraction.outputs)) {
      rawText = maybeInteraction.outputs.filter((o) => o && typeof o.text === "string").map((o) => o.text || "").join("\n").trim();
    }
    if (!rawText) {
      throw new Error("Empty response from Gemini model.");
    }
    let parsed;
    try {
      const cleanedJson = rawText.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
      parsed = JSON.parse(cleanedJson);
    } catch {
      parsed = {
        reply: rawText.slice(0, 800),
        needsAdmin: false,
        suggestedCategory: "other",
        suggestedSubject: "Player Support Request"
      };
    }
    const allowedCats = /* @__PURE__ */ new Set(["deposit", "withdraw", "match", "account", "other"]);
    const safeCat = allowedCats.has(String(parsed.suggestedCategory)) ? String(parsed.suggestedCategory) : "other";
    res.json({
      reply: String(parsed.reply || "").trim().slice(0, 900) || "\u09B9\u09CD\u09AF\u09BE\u09B2\u09CB! \u0995\u09C0\u09AD\u09BE\u09AC\u09C7 \u09B8\u09BE\u09B9\u09BE\u09AF\u09CD\u09AF \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09BF \u09AC\u09B2\u09C1\u09A8\u0964",
      needsAdmin: Boolean(parsed.needsAdmin),
      suggestedCategory: safeCat,
      suggestedSubject: String(parsed.suggestedSubject || "Support Request").trim().slice(0, 100)
    });
  } catch (err) {
    console.error("AI support chat error:", err instanceof Error ? err.message : err);
    const status = err?.status;
    if (status === 429) {
      res.status(429).json({
        error: "AI \u09B8\u09BE\u09B0\u09CD\u09AD\u09BF\u09B8 \u098F\u0996\u09A8 \u09AC\u09CD\u09AF\u09B8\u09CD\u09A4 \u0986\u099B\u09C7\u0964 \u09A8\u09BF\u099A\u09C7\u09B0 \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09DF\u09C7 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8\u0964"
      });
      return;
    }
    res.status(502).json({
      error: "AI \u099A\u09CD\u09AF\u09BE\u099F\u09AC\u099F\u09C7 \u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09B9\u09DF\u09C7\u099B\u09C7\u0964 \u09A6\u09DF\u09BE \u0995\u09B0\u09C7 \u0986\u09AC\u09BE\u09B0 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09C1\u09A8 \u0985\u09A5\u09AC\u09BE \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u09A8\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964"
    });
  }
});
var webhookAttempts = /* @__PURE__ */ new Map();
function isWebhookRateLimited(ip) {
  const now = Date.now();
  const entry = webhookAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    webhookAttempts.set(ip, { count: 1, resetAt: now + 6e4 });
    return false;
  }
  entry.count += 1;
  return entry.count > 60;
}
var cachedFsToken = null;
function loadServiceAccount() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) return null;
  try {
    const jsonText = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const parsed = JSON.parse(jsonText);
    if (typeof parsed.client_email === "string" && parsed.client_email.includes("@") && typeof parsed.private_key === "string" && parsed.private_key.includes("PRIVATE KEY")) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, "\n"),
        project_id: typeof parsed.project_id === "string" ? parsed.project_id : void 0
      };
    }
    return null;
  } catch {
    return null;
  }
}
function loadFirebaseAppletMeta() {
  const cfgPath = path.resolve(__dirname, "firebase-applet-config.json");
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    return {
      projectId: String(raw.projectId || ""),
      databaseId: String(raw.firestoreDatabaseId || "(default)")
    };
  } catch {
    return { projectId: "", databaseId: "(default)" };
  }
}
async function getFirestoreAccessToken(sa) {
  if (cachedFsToken && Date.now() < cachedFsToken.expiresAt - 6e4) {
    return cachedFsToken.token;
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600
    })
  ).toString("base64url");
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  const signature = signer.sign(sa.private_key, "base64url");
  const assertion = `${unsigned}.${signature}`;
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  if (!tokenRes.ok) {
    throw new Error(`OAuth token exchange failed (${tokenRes.status})`);
  }
  const data = await tokenRes.json();
  if (!data.access_token) {
    throw new Error("Missing access_token from Google OAuth");
  }
  cachedFsToken = {
    token: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1e3
  };
  return data.access_token;
}
async function createGatewayReceiptDoc(receipt) {
  const sa = loadServiceAccount();
  if (!sa) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the server.");
  }
  const meta = loadFirebaseAppletMeta();
  const projectId = meta.projectId || sa.project_id || "";
  if (!projectId) {
    throw new Error("Firebase projectId is missing.");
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
      createdAt: { timestampValue: (/* @__PURE__ */ new Date()).toISOString() }
    }
  };
  const fsRes = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (fsRes.status === 409) {
    return "duplicate";
  }
  if (!fsRes.ok) {
    const errText = await fsRes.text().catch(() => "");
    throw new Error(`Firestore write failed (${fsRes.status}): ${errText.slice(0, 160)}`);
  }
  return "created";
}
app.get("/api/webhooks/sms/status", (_req, res) => {
  const secretConfigured = Boolean(
    process.env.SMS_WEBHOOK_SECRET && process.env.SMS_WEBHOOK_SECRET.trim().length >= 8
  );
  const firestoreReady = Boolean(loadServiceAccount());
  res.json({
    secretConfigured,
    firestoreReady,
    ready: secretConfigured && firestoreReady
  });
});
app.get("/api/webhooks/sms", (_req, res) => {
  res.status(405).json({
    ok: false,
    error: "Use HTTP POST (not GET) to send SMS webhook payloads."
  });
});
app.post("/api/webhooks/sms", async (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || "unknown";
  if (isWebhookRateLimited(clientIp)) {
    res.status(429).json({ ok: false, error: "Too many requests." });
    return;
  }
  const configuredSecret = (process.env.SMS_WEBHOOK_SECRET || "").trim();
  if (configuredSecret.length < 8) {
    res.status(503).json({
      ok: false,
      error: "SMS_WEBHOOK_SECRET is not configured on the server yet."
    });
    return;
  }
  const headerSecret = String(req.headers["x-webhook-secret"] || "").trim();
  const authHeader = String(req.headers.authorization || "").trim();
  const bearerSecret = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const providedSecret = headerSecret || bearerSecret;
  if (!providedSecret || !constantTimeCompare(providedSecret, configuredSecret)) {
    res.status(401).json({ ok: false, error: "Unauthorized webhook secret." });
    return;
  }
  let bodyObj = {};
  if (typeof req.body === "string") {
    const trimmedRaw = req.body.trim();
    if (trimmedRaw.startsWith("{")) {
      try {
        const parsedJson = JSON.parse(trimmedRaw);
        bodyObj = parsedJson && typeof parsedJson === "object" ? parsedJson : { message: trimmedRaw };
      } catch {
        bodyObj = { message: trimmedRaw };
      }
    } else {
      bodyObj = { message: trimmedRaw };
    }
  } else if (req.body && typeof req.body === "object") {
    bodyObj = req.body;
  }
  const rawMessage = String(
    bodyObj.message ?? bodyObj.msg ?? bodyObj.text ?? bodyObj.sms ?? bodyObj.body ?? bodyObj.content ?? ""
  ).trim();
  const rawSender = String(
    bodyObj.sender ?? bodyObj.from ?? bodyObj.phone ?? bodyObj.address ?? bodyObj.number ?? ""
  ).trim();
  const parsed = parsePaymentSms(rawMessage, rawSender);
  if (!parsed.ok) {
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
        amount: parsed.data.amount
      }
    });
  } catch (err) {
    console.error("SMS webhook write error:", err instanceof Error ? err.message : err);
    res.status(503).json({
      ok: false,
      error: "Could not save payment receipt. Check FIREBASE_SERVICE_ACCOUNT_JSON secret."
    });
  }
});
app.get("/firebase-applet-config.json", (_req, res) => {
  const cfgPath = path.resolve(__dirname, "firebase-applet-config.json");
  if (fs.existsSync(cfgPath)) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(cfgPath);
  } else {
    res.status(404).json({ error: "Firebase configuration not found." });
  }
});
app.get("/admin", (_req, res) => {
  res.redirect(302, "/admin/");
});
app.get("/admin/download", (_req, res) => {
  const candidates = [
    path.resolve(__dirname, "public/admin/index.html"),
    path.resolve(__dirname, "dist/admin/index.html")
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) {
    res.status(404).send("Standalone admin index.html not found.");
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.download(filePath, "index.html");
});
app.get("/api/admin/status", (_req, res) => {
  const envConfigured = hasEnvAdminPassword();
  const configured = envConfigured || claimedAdminHash !== null;
  res.json({
    configured,
    source: envConfigured ? "env" : claimedAdminHash ? "claimed" : "unconfigured"
  });
});
app.post("/api/admin/bootstrap", (req, res) => {
  if (hasEnvAdminPassword() || claimedAdminHash !== null) {
    res.status(409).json({ error: "Admin secret password is already configured." });
    return;
  }
  const { password, operatorUid } = req.body ?? {};
  if (typeof password !== "string" || password.length < 6 || password.length > 128) {
    res.status(400).json({ error: "Secret password must be between 6 and 128 characters." });
    return;
  }
  if (typeof operatorUid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(operatorUid)) {
    res.status(400).json({ error: "Valid signed-in operator UID is required." });
    return;
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPasswordScrypt(password, salt);
  claimedAdminHash = { salt, hash };
  const session = createAdminToken(operatorUid);
  res.json(session);
});
app.post("/api/admin/unlock", (req, res) => {
  const clientIp = req.ip || "unknown";
  if (isRateLimited(clientIp)) {
    res.status(429).json({ error: "Too many attempts. Wait 60 seconds and try again." });
    return;
  }
  const { password, operatorUid } = req.body ?? {};
  if (typeof password !== "string" || password.length === 0 || password.length > 128) {
    res.status(400).json({ error: "Password is required." });
    return;
  }
  if (typeof operatorUid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(operatorUid)) {
    res.status(400).json({ error: "Valid signed-in operator UID is required." });
    return;
  }
  if (hasEnvAdminPassword()) {
    const envDigest = crypto.createHash("sha256").update(process.env.ADMIN_SECRET_PASSWORD.trim()).digest("hex");
    const inputDigest = crypto.createHash("sha256").update(password).digest("hex");
    if (!constantTimeCompare(envDigest, inputDigest)) {
      res.status(401).json({ error: "Invalid admin secret password." });
      return;
    }
    const session = createAdminToken(operatorUid);
    res.json(session);
    return;
  }
  if (claimedAdminHash) {
    const candidateHash = hashPasswordScrypt(password, claimedAdminHash.salt);
    if (!constantTimeCompare(candidateHash, claimedAdminHash.hash)) {
      res.status(401).json({ error: "Invalid admin secret password." });
      return;
    }
    const session = createAdminToken(operatorUid);
    res.json(session);
    return;
  }
  res.status(428).json({ error: "Admin secret password has not been initialized yet." });
});
app.get("/api/admin/verify", (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ valid: false });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const result = verifyAdminToken(token);
  if (!result.valid) {
    res.status(401).json({ valid: false });
    return;
  }
  res.json(result);
});
app.post("/api/admin/upload-cover", (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Admin token required." });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const authRes = verifyAdminToken(token);
  if (!authRes.valid) {
    res.status(401).json({ error: "Invalid or expired admin session." });
    return;
  }
  const { dataUrl } = req.body ?? {};
  if (typeof dataUrl !== "string") {
    res.status(400).json({ error: "Image dataUrl is required." });
    return;
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: "Only PNG, JPG, or WEBP images are allowed." });
    return;
  }
  const ext = match[1] === "jpeg" ? "jpg" : match[1];
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length > 15e5) {
    res.status(400).json({ error: "Image must be under 1.5 MB." });
    return;
  }
  const filename = `cover-${crypto.randomBytes(6).toString("hex")}.${ext}`;
  const outPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(outPath, buffer);
  res.json({ url: `/uploads/${filename}` });
});
app.post("/api/gateway/checkout", (req, res) => {
  const { method, amount, accountNumber } = req.body ?? {};
  const allowedMethods = /* @__PURE__ */ new Set(["bkash", "nagad", "rocket", "card"]);
  if (typeof method !== "string" || !allowedMethods.has(method)) {
    res.status(400).json({ error: "Unsupported payment method." });
    return;
  }
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 10 || amount > 1e5) {
    res.status(400).json({ error: "Amount must be between 10 and 100,000." });
    return;
  }
  if (typeof accountNumber !== "string" || accountNumber.trim().length < 4 || accountNumber.trim().length > 40) {
    res.status(400).json({ error: "Valid sender wallet/card reference is required." });
    return;
  }
  const gatewayOrderId = `GW-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const merchantTargets = {
    bkash: "01700-884422 (bKash Merchant)",
    nagad: "01800-884422 (Nagad Merchant)",
    rocket: "01900-8844229 (Rocket Merchant)",
    card: "FF-OPS Instant Gateway Checkout"
  };
  res.json({
    gatewayOrderId,
    merchantTarget: merchantTargets[method],
    amount,
    method,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
});
app.post("/api/gateway/auto-checkout", (req, res) => {
  const { method, amount, accountNumber } = req.body ?? {};
  const allowedMethods = /* @__PURE__ */ new Set(["bkash", "nagad", "rocket", "card"]);
  if (typeof method !== "string" || !allowedMethods.has(method)) {
    res.status(400).json({ error: "Unsupported payment method." });
    return;
  }
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 10 || amount > 25e3) {
    res.status(400).json({ error: "Auto gateway supports \u09F310 to \u09F325,000 per transaction." });
    return;
  }
  if (typeof accountNumber !== "string" || accountNumber.trim().length < 4 || accountNumber.trim().length > 40) {
    res.status(400).json({ error: "Valid wallet number or card last-4 digits required." });
    return;
  }
  const sessionId = crypto.randomBytes(8).toString("hex");
  const gatewayOrderId = `GW-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const otp = String(Math.floor(1e5 + Math.random() * 9e5));
  const expiresAt = Date.now() + 1e3 * 60 * 10;
  autoGatewaySessions.set(sessionId, {
    sessionId,
    gatewayOrderId,
    method,
    amount,
    accountNumber: accountNumber.trim(),
    otp,
    expiresAt,
    consumed: false
  });
  res.json({
    sessionId,
    gatewayOrderId,
    method,
    amount,
    accountNumber: accountNumber.trim(),
    verificationCode: otp,
    expiresAt
  });
});
app.post("/api/gateway/auto-verify", (req, res) => {
  const { sessionId, otp } = req.body ?? {};
  if (typeof sessionId !== "string" || typeof otp !== "string") {
    res.status(400).json({ error: "Session ID and verification code are required." });
    return;
  }
  const session = autoGatewaySessions.get(sessionId);
  if (!session) {
    res.status(404).json({ error: "Checkout session not found or expired." });
    return;
  }
  if (session.consumed || Date.now() > session.expiresAt) {
    autoGatewaySessions.delete(sessionId);
    res.status(410).json({ error: "Checkout session expired. Start a new payment." });
    return;
  }
  if (!constantTimeCompare(otp.trim(), session.otp)) {
    res.status(401).json({ error: "Invalid verification code." });
    return;
  }
  session.consumed = true;
  autoGatewaySessions.delete(sessionId);
  const trxReference = `AUTO-${session.gatewayOrderId.replace("GW-", "")}`;
  res.json({
    verified: true,
    trxReference,
    gatewayOrderId: session.gatewayOrderId,
    method: session.method,
    amount: session.amount,
    accountNumber: session.accountNumber
  });
});
async function startServer() {
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false
      },
      appType: "spa"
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
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(viteClientStub);
    });
    app.get("/admin/", (_req, res) => {
      const adminHtml = path.resolve(__dirname, "public/admin/index.html");
      if (fs.existsSync(adminHtml)) {
        res.sendFile(adminHtml);
      } else {
        res.status(404).send("Admin panel not found.");
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build output not found.");
      }
    });
  }
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}
startServer();
