import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, getDoc, getDocFromServer, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  ServerCrash,
  ShieldAlert,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { pushNavHistory, useBackHandler } from '../lib/backNavigation';
import {
  auth,
  db,
  generateSafeId,
} from '../lib/firebase';
import { diagnoseGatewayReceipt, diagnoseUserProfile } from '../lib/rulesDiag';
import {
  AppConfig,
  GATEWAY_METHODS_META,
  GatewayMethodId,
  GatewayReceipt,
  PaymentMethodConfig,
  sanitizeDepositPresets,
  sanitizeDisplayImageUrl,
  TransactionRecord,
  UserProfile,
} from '../lib/types';
import { TiltCard3D } from './TiltCard3D';

interface DepositViewProps {
  profile: UserProfile;
  transactions: TransactionRecord[];
  paymentMethods: PaymentMethodConfig[];
  appConfig?: AppConfig;
}

function normalizeTrxKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

/**
 * Generates up to 2 safe O <-> 0 typo candidates (common in bKash/Nagad/Rocket TrxIDs,
 * e.g. DLS6HDL790 vs DLS6HDL79O).
 */
function getTrxTypoCandidates(trxKey: string): string[] {
  const candidates = new Set<string>();
  if (trxKey.includes('0')) {
    candidates.add(trxKey.replace(/0/g, 'O'));
  }
  if (trxKey.includes('O')) {
    candidates.add(trxKey.replace(/O/g, '0'));
  }
  if (trxKey.endsWith('0')) {
    candidates.add(`${trxKey.slice(0, -1)}O`);
  }
  if (trxKey.endsWith('O')) {
    candidates.add(`${trxKey.slice(0, -1)}0`);
  }
  candidates.delete(trxKey);
  return Array.from(candidates).slice(0, 2);
}

const FAILED_TRX_STORAGE_KEY = 'fftour_server_error_trx_keys';

function loadFailedTrxKeys(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(FAILED_TRX_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((k): k is string => typeof k === 'string' && k.length >= 4));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveFailedTrxKeys(keys: Set<string>) {
  try {
    window.sessionStorage.setItem(FAILED_TRX_STORAGE_KEY, JSON.stringify(Array.from(keys).slice(-20)));
  } catch {
    // Ignore storage errors
  }
}

function extractShortErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if (err instanceof Error && err.message) {
    return err.message.slice(0, 48);
  }
  return 'network-error';
}

const ALLOWED_USER_KEYS = new Set([
  'uid', 'playerCode', 'displayName', 'ffIgn', 'ffUid', 'photoURL',
  'bio', 'bioColor', 'bioFont', 'lastActiveAt', 'activeMatchIds',
  'walletBalance', 'totalEarned', 'matchesPlayed', 'wins', 'kills',
  'isBlocked', 'isChatMuted', 'blockReason', 'role',
  'referredByUid', 'referredByCode', 'referralEarnings',
  'pendingDepositTxId', 'weeklyEarned', 'weeklyMatches', 'weekKey',
  'monthlyEarned', 'monthlyMatches', 'monthKey',
  'lastMatchId', 'lastTxId',
  'coins', 'unlockedFrames', 'equippedFrame', 'isVerified', 'verifiedType',
  'createdAt', 'updatedAt',
]);

const REQUIRED_USER_KEYS = [
  'uid', 'playerCode', 'displayName', 'walletBalance', 'totalEarned',
  'matchesPlayed', 'wins', 'kills', 'isBlocked', 'role', 'createdAt', 'updatedAt',
];

function diagnoseDepositUserDoc(data: Record<string, unknown> | undefined): string | null {
  if (!data) return 'missing-profile';
  for (const key of REQUIRED_USER_KEYS) {
    if (!(key in data) || data[key] === undefined || data[key] === null) {
      return `missing:${key}`;
    }
  }
  if (data.isBlocked === true) return 'account-blocked';
  if (typeof data.isBlocked !== 'boolean') return 'invalid-isBlocked';
  if (typeof data.playerCode !== 'string' || !/^[A-Z0-9-]{4,20}$/.test(data.playerCode)) {
    return `invalid-playerCode:${String(data.playerCode).slice(0, 12)}`;
  }
  if (typeof data.displayName !== 'string' || data.displayName.length < 1 || data.displayName.length > 50) {
    return 'invalid-displayName';
  }
  if (data.role !== 'player' && data.role !== 'admin') {
    return `invalid-role:${String(data.role).slice(0, 12)}`;
  }
  if (typeof data.photoURL === 'string' && data.photoURL.length > 500) {
    return 'photoURL>500';
  }
  if (typeof data.bio === 'string' && data.bio.length > 50) {
    return 'bio>50';
  }
  if (
    data.bioColor !== undefined &&
    data.bioColor !== null &&
    !['emerald', 'cyan', 'gold', 'crimson', 'violet', 'pink', 'orange', 'white'].includes(String(data.bioColor))
  ) {
    return `invalid-bioColor:${String(data.bioColor).slice(0, 16)}`;
  }
  if (
    data.bioFont !== undefined &&
    data.bioFont !== null &&
    !['rajdhani', 'orbitron', 'bebas', 'pacifico', 'playfair', 'mono'].includes(String(data.bioFont))
  ) {
    return `invalid-bioFont:${String(data.bioFont).slice(0, 16)}`;
  }
  if (
    data.verifiedType !== undefined &&
    data.verifiedType !== null &&
    !['player', 'creator'].includes(String(data.verifiedType))
  ) {
    return `invalid-verifiedType:${String(data.verifiedType).slice(0, 16)}`;
  }
  if (Array.isArray(data.activeMatchIds)) {
    if (data.activeMatchIds.length > 20) return 'activeMatchIds>20';
    if (data.activeMatchIds.length > 0 && (typeof data.activeMatchIds[0] !== 'string' || data.activeMatchIds[0].length > 128)) {
      return 'bad-activeMatchId0';
    }
  }
  if (Array.isArray(data.unlockedFrames)) {
    if (data.unlockedFrames.length > 20) return 'unlockedFrames>20';
    if (data.unlockedFrames.length > 0 && (typeof data.unlockedFrames[0] !== 'string' || data.unlockedFrames[0].length > 30)) {
      return 'bad-frame0';
    }
  }
  if (
    data.equippedFrame !== undefined &&
    data.equippedFrame !== null &&
    !['rgb', 'gold', 'cyber', 'inferno', 'royal', 'diamond', 'crown'].includes(String(data.equippedFrame))
  ) {
    return `invalid-frame:${String(data.equippedFrame).slice(0, 16)}`;
  }
  if (typeof data.walletBalance !== 'number' || !Number.isFinite(data.walletBalance) || data.walletBalance < 0) {
    return 'invalid-walletBalance';
  }
  if (typeof data.totalEarned !== 'number' || !Number.isFinite(data.totalEarned) || data.totalEarned < 0) {
    return 'invalid-totalEarned';
  }
  for (const numField of ['matchesPlayed', 'wins', 'kills'] as const) {
    const val = data[numField];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
      return `invalid-${numField}`;
    }
  }
  const maxStrLens: Record<string, number> = {
    ffIgn: 40,
    ffUid: 30,
    blockReason: 200,
    referredByUid: 128,
    referredByCode: 20,
    pendingDepositTxId: 128,
    weekKey: 12,
    monthKey: 10,
    lastMatchId: 128,
    lastTxId: 128,
  };
  for (const [optStr, maxLen] of Object.entries(maxStrLens)) {
    const val = data[optStr];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'string') return `non-str:${optStr}`;
      if (val.length > maxLen) return `len>${maxLen}:${optStr}`;
    }
  }
  for (const optNum of ['referralEarnings', 'weeklyEarned', 'weeklyMatches', 'monthlyEarned', 'monthlyMatches', 'coins'] as const) {
    const val = data[optNum];
    if (val !== undefined && val !== null && (typeof val !== 'number' || !Number.isFinite(val) || val < 0)) {
      return `invalid-${optNum}`;
    }
  }
  for (const optBool of ['isChatMuted', 'isVerified'] as const) {
    const val = data[optBool];
    if (val !== undefined && val !== null && typeof val !== 'boolean') {
      return `non-bool:${optBool}`;
    }
  }
  const isFsTimestamp = (v: unknown) =>
    Boolean(v && typeof v === 'object' && typeof (v as { toMillis?: unknown }).toMillis === 'function');
  if (!isFsTimestamp(data.createdAt)) return 'bad-createdAt';
  if (!isFsTimestamp(data.updatedAt)) return 'bad-updatedAt';
  if (data.lastActiveAt !== undefined && data.lastActiveAt !== null && !isFsTimestamp(data.lastActiveAt)) {
    return 'bad-lastActiveAt';
  }
  if (typeof data.uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.uid)) {
    return 'invalid-uid';
  }
  for (const key of Object.keys(data)) {
    if (!ALLOWED_USER_KEYS.has(key)) {
      return `extra-field:${key.slice(0, 20)}`;
    }
  }
  return null;
}

function diagnoseGatewayReceiptDoc(data: Record<string, unknown> | null): string | null {
  if (!data) return 'receipt-missing';
  const required = ['trxKey', 'method', 'amount', 'claimed', 'createdAt'];
  for (const k of required) {
    if (!(k in data) || data[k] === undefined || data[k] === null) return `rec-missing:${k}`;
  }
  const allowed = new Set(['trxKey', 'method', 'amount', 'senderNumber', 'claimed', 'claimedBy', 'createdAt', 'claimedAt']);
  for (const k of Object.keys(data)) {
    if (!allowed.has(k)) return `rec-extra:${k.slice(0, 16)}`;
  }
  if (typeof data.trxKey !== 'string' || !/^[A-Z0-9_-]{4,40}$/.test(data.trxKey)) return 'rec-bad-trxKey';
  if (!['bkash', 'nagad', 'rocket', 'binance', 'upi'].includes(String(data.method))) return 'rec-bad-method';
  if (typeof data.amount !== 'number' || data.amount < 10 || data.amount > 100000) return 'rec-bad-amount';
  if (data.senderNumber !== undefined && data.senderNumber !== null && (typeof data.senderNumber !== 'string' || data.senderNumber.length > 40)) {
    return 'rec-bad-sender';
  }
  if (data.claimed === true) return 'receipt-already-claimed';
  if (typeof data.claimed !== 'boolean') return 'rec-bad-claimed';
  if (typeof (data.createdAt as { toMillis?: unknown })?.toMillis !== 'function') return 'rec-bad-createdAt';
  return null;
}

async function getDocPreferServer(ref: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(ref);
  } catch {
    return await getDoc(ref);
  }
}

interface VerifyPopupState {
  kind: 'success' | 'duplicate' | 'invalid_trx' | 'server_pending' | 'server_error';
  badge: string;
  title: string;
  message: string;
  detail?: string;
  trxKey?: string;
  suggestedTrxKey?: string;
  canRetryPending?: boolean;
}

const METHOD_VISUALS: Record<
  GatewayMethodId,
  {
    badgeBg: string;
    cardActive: string;
    bannerBg: string;
    tabActive: string;
    iconLabel: string;
  }
> = {
  bkash: {
    badgeBg: 'bg-pink-500/20 text-pink-300 border-pink-400/45',
    cardActive: 'bg-pink-500/15 border-pink-400 shadow-[0_0_24px_rgba(236,72,153,0.28)]',
    bannerBg: 'bg-[#E2136E] text-white',
    tabActive: 'border-2 border-[#E2136E] text-[#E2136E] bg-pink-50/60',
    iconLabel: 'bKash',
  },
  nagad: {
    badgeBg: 'bg-orange-500/20 text-orange-300 border-orange-400/45',
    cardActive: 'bg-orange-500/15 border-orange-400 shadow-[0_0_24px_rgba(249,115,22,0.28)]',
    bannerBg: 'bg-gradient-to-r from-[#ED1C24] to-[#F7941D] text-white',
    tabActive: 'border-2 border-[#EA580C] text-[#EA580C] bg-orange-50/60',
    iconLabel: 'Nagad',
  },
  rocket: {
    badgeBg: 'bg-purple-500/20 text-purple-300 border-purple-400/45',
    cardActive: 'bg-purple-500/15 border-purple-400 shadow-[0_0_24px_rgba(168,85,247,0.28)]',
    bannerBg: 'bg-[#8C3494] text-white',
    tabActive: 'border-2 border-[#8C3494] text-[#8C3494] bg-purple-50/60',
    iconLabel: 'Rocket',
  },
  binance: {
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-400/45',
    cardActive: 'bg-amber-500/15 border-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.28)]',
    bannerBg: 'bg-[#F0B90B] text-slate-950',
    tabActive: 'border-2 border-[#D97706] text-[#B45309] bg-amber-50/70',
    iconLabel: 'USDT',
  },
  upi: {
    badgeBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/45',
    cardActive: 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_24px_rgba(6,182,212,0.28)]',
    bannerBg: 'bg-[#0284C7] text-white',
    tabActive: 'border-2 border-[#0284C7] text-[#0284C7] bg-sky-50/60',
    iconLabel: 'UPI',
  },
};

export function PaymentLogo({
  method,
  logoUrl,
  size = 'md',
}: {
  method: GatewayMethodId;
  logoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeCustomUrl = useMemo(() => sanitizeDisplayImageUrl(logoUrl, ''), [logoUrl]);

  useEffect(() => {
    setImgFailed(false);
  }, [safeCustomUrl]);

  const boxCls =
    size === 'sm'
      ? 'w-5 h-5 rounded-md'
      : size === 'lg'
        ? 'w-12 h-12 rounded-2xl shadow-md'
        : 'w-9 h-9 rounded-xl shadow-sm';
  const svgCls =
    size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-8 h-8' : 'w-6 h-6';

  if (safeCustomUrl && !imgFailed) {
    return (
      <span
        className={`${boxCls} bg-white border border-slate-200/80 inline-flex items-center justify-center shrink-0 overflow-hidden`}
        aria-hidden="true"
      >
        <img
          src={safeCustomUrl}
          alt={`${method} logo`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-0.5"
        />
      </span>
    );
  }

  if (method === 'bkash') {
    return (
      <span
        className={`${boxCls} bg-white border border-pink-200 inline-flex items-center justify-center shrink-0 overflow-hidden`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" className={svgCls} fill="none">
          <path d="M8 10L22 14L17 24L8 10Z" fill="#E2136E" />
          <path d="M22 14L33 11L25 22L17 24L22 14Z" fill="#C10E5D" />
          <path d="M17 24L25 22L28 31L14 28L17 24Z" fill="#F03D8C" />
          <path d="M14 28L20 35L28 31L14 28Z" fill="#9E0B4B" />
        </svg>
      </span>
    );
  }

  if (method === 'nagad') {
    return (
      <span
        className={`${boxCls} bg-white border border-orange-200 inline-flex items-center justify-center shrink-0 overflow-hidden`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" className={svgCls} fill="none">
          <defs>
            <linearGradient id="nagadGrad" x1="6" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ED1C24" />
              <stop offset="100%" stopColor="#F7941D" />
            </linearGradient>
          </defs>
          <circle cx="20" cy="20" r="15" fill="url(#nagadGrad)" />
          <path
            d="M13 24C14.5 17.5 19.5 13 27 12.5C23.5 16 21 19 21 24.5C21 26 22 27.5 23.5 28C18.5 28.5 14 26.5 13 24Z"
            fill="#FFFFFF"
          />
          <circle cx="25.5" cy="21" r="2.3" fill="#FFF3E0" />
        </svg>
      </span>
    );
  }

  if (method === 'rocket') {
    return (
      <span
        className={`${boxCls} bg-white border border-purple-200 inline-flex items-center justify-center shrink-0 overflow-hidden`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" className={svgCls} fill="none">
          <circle cx="20" cy="20" r="15" fill="#8C3494" />
          <path
            d="M27.5 11.5C22.5 12 17.8 15 15 19.6L11.5 21.2L14.5 23.8L16.2 28.2L18.8 25.2C23.4 22.8 27 17.8 27.5 11.5Z"
            fill="#FFFFFF"
          />
          <circle cx="22.3" cy="17.5" r="2.2" fill="#8C3494" />
          <path
            d="M11 28.5C12.5 27.2 14.2 26.8 15.5 27.5C14.8 29 13 29.8 11 28.5Z"
            fill="#F9A8D4"
          />
        </svg>
      </span>
    );
  }

  if (method === 'binance') {
    return (
      <span
        className={`${boxCls} bg-[#181A20] border border-amber-400/50 inline-flex items-center justify-center shrink-0 overflow-hidden`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" className={svgCls} fill="none">
          <path d="M20 7L25 12L15 22L10 17L20 7Z" fill="#F0B90B" />
          <path d="M25 12L30 17L20 27L15 22L25 12Z" fill="#F0B90B" opacity="0.9" />
          <path d="M10 23L15 18L20 23L15 28L10 23Z" fill="#F0B90B" />
          <path d="M25 18L30 23L20 33L15 28L25 18Z" fill="#F0B90B" />
          <rect x="17.5" y="17.5" width="5" height="5" transform="rotate(45 20 20)" fill="#F0B90B" />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`${boxCls} bg-white border border-sky-200 inline-flex items-center justify-center shrink-0 overflow-hidden`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className={svgCls} fill="none">
        <path d="M10 11L21 20L10 29L14.5 20L10 11Z" fill="#FF7722" />
        <path d="M19 11L30 20L19 29L23.5 20L19 11Z" fill="#097939" />
      </svg>
    </span>
  );
}

export function DepositView({
  profile,
  transactions,
  paymentMethods,
  appConfig,
}: DepositViewProps) {
  const presetAmounts = useMemo(
    () => sanitizeDepositPresets(appConfig?.depositPresets).map(String),
    [appConfig?.depositPresets]
  );
  const [amountInput, setAmountInput] = useState(() => presetAmounts[0] || '100');
  const [selectedMethod, setSelectedMethod] = useState<GatewayMethodId | null>(null);
  const [gatewayModalOpen, setGatewayModalOpen] = useState(false);

  const [trxInput, setTrxInput] = useState('');
  const [senderInput, setSenderInput] = useState('');
  const [copiedNum, setCopiedNum] = useState(false);

  const [verifying, setVerifying] = useState(false);
  const [verifyPopup, setVerifyPopup] = useState<VerifyPopupState | null>(null);
  const serverErrorTrxKeysRef = useRef<Set<string>>(new Set());
  const [serverErrorTrxKeys, setServerErrorTrxKeys] = useState<string[]>([]);

  useEffect(() => {
    const initial = loadFailedTrxKeys();
    serverErrorTrxKeysRef.current = initial;
    setServerErrorTrxKeys(Array.from(initial));
  }, []);

  const markTrxAsServerError = (key: string) => {
    if (!key) return;
    serverErrorTrxKeysRef.current.add(key);
    saveFailedTrxKeys(serverErrorTrxKeysRef.current);
    setServerErrorTrxKeys(Array.from(serverErrorTrxKeysRef.current));
  };

  const clearTrxServerError = (key: string) => {
    if (!key || !serverErrorTrxKeysRef.current.has(key)) return;
    serverErrorTrxKeysRef.current.delete(key);
    saveFailedTrxKeys(serverErrorTrxKeysRef.current);
    setServerErrorTrxKeys(Array.from(serverErrorTrxKeysRef.current));
  };

  useBackHandler(Boolean(verifyPopup), () => setVerifyPopup(null), 55);
  useBackHandler(gatewayModalOpen && !verifying && !verifyPopup, () => setGatewayModalOpen(false), 45);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'pending' | 'err';
    text: string;
  } | null>(null);

  const methodMap = useMemo(() => {
    const map = new Map<GatewayMethodId, PaymentMethodConfig>();
    for (const m of paymentMethods) {
      map.set(m.id, m);
    }
    return map;
  }, [paymentMethods]);

  // ONLY show payment gateways turned ON by Admin with a valid receiving number
  const activeMethods = useMemo(
    () =>
      GATEWAY_METHODS_META.filter((meta) => {
        const cfg = methodMap.get(meta.id);
        return Boolean(cfg && cfg.enabled && cfg.receivingNumber.trim().length > 0);
      }),
    [methodMap]
  );

  const effectiveSelectedId: GatewayMethodId | null = useMemo(() => {
    if (selectedMethod && activeMethods.some((m) => m.id === selectedMethod)) {
      return selectedMethod;
    }
    return activeMethods[0]?.id ?? null;
  }, [selectedMethod, activeMethods]);

  const effectiveSelectedMeta = useMemo(
    () => activeMethods.find((m) => m.id === effectiveSelectedId) || null,
    [activeMethods, effectiveSelectedId]
  );

  const effectiveSelectedConfig = effectiveSelectedId
    ? methodMap.get(effectiveSelectedId) || null
    : null;

  const depositHistory = useMemo(
    () => transactions.filter((t) => t.type === 'deposit'),
    [transactions]
  );

  const pendingDeposit = useMemo(
    () => depositHistory.find((t) => t.status === 'pending') || null,
    [depositHistory]
  );

  const hasPendingDeposit = Boolean(
    pendingDeposit ||
      (profile.pendingDepositTxId && profile.pendingDepositTxId.trim().length > 0)
  );

  const handleOpenGateway = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setModalError(null);
    if (profile.isBlocked) {
      setFeedback({ type: 'err', text: 'Blocked accounts cannot add funds.' });
      return;
    }
    if (hasPendingDeposit) {
      setFeedback({
        type: 'pending',
        text: 'আপনার একটি ডিপোজিট রিকোয়েস্ট এখনো পেন্ডিং আছে। আগের ডিপোজিট Approve বা Reject না হওয়া পর্যন্ত নতুন রিকোয়েস্ট পাঠানো যাবে না।',
      });
      return;
    }
    const amount = Math.round(Number(amountInput));
    if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
      setFeedback({ type: 'err', text: 'Enter an amount between ৳10 and ৳100,000.' });
      return;
    }
    if (!effectiveSelectedId || !effectiveSelectedConfig) {
      setFeedback({
        type: 'err',
        text: 'No payment gateway is currently active. Please wait for Admin to enable a channel.',
      });
      return;
    }
    setTrxInput('');
    setSenderInput('');
    setCopiedNum(false);
    pushNavHistory('deposit/pay');
    setGatewayModalOpen(true);
  };

  const copyReceivingNumber = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNum(true);
      window.setTimeout(() => setCopiedNum(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const runVerification = async (overrideTrx?: string, forcePending = false) => {
    if (!effectiveSelectedId || !effectiveSelectedConfig) return;
    if (profile.isBlocked) {
      setModalError('Blocked accounts cannot submit deposits.');
      return;
    }
    if (hasPendingDeposit) {
      setModalError(
        'আপনার একটি ডিপোজিট রিকোয়েস্ট এখনো পেন্ডিং আছে। আগেরটি Approve বা Reject না হওয়া পর্যন্ত নতুন রিকোয়েস্ট পাঠানো যাবে না।'
      );
      return;
    }

    const rawTrx = overrideTrx !== undefined ? overrideTrx : trxInput;
    const amount = Math.round(Number(amountInput));
    if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
      setModalError('৳১০ থেকে ৳১০০,০০০ এর মধ্যে সঠিক পরিমাণ নির্বাচন করুন।');
      return;
    }

    const trxKey = normalizeTrxKey(rawTrx);
    if (trxKey.length < 4 || trxKey.length > 40) {
      setVerifyPopup({
        kind: 'invalid_trx',
        badge: 'ভুল TrxID',
        title: 'সঠিক Transaction ID দিন',
        message:
          'আপনার দেওয়া TrxID-টি সঠিক ফরম্যাটে নেই। পেমেন্ট SMS থেকে সঠিক TrxID (৪ থেকে ৪০ অক্ষর/সংখ্যা) কপি করে আবার দিন।',
        detail: 'সমস্যাটি সার্ভারের নয় — TrxID ইনপুট ঠিক করতে হবে।',
      });
      return;
    }

    // If this exact TrxID previously hit a server error, auto-route straight to Pending on the 2nd submit
    const shouldAutoPending = forcePending || serverErrorTrxKeysRef.current.has(trxKey);

    const safeAccountNumber = (
      senderInput.trim() ||
      effectiveSelectedConfig.receivingNumber.trim() ||
      effectiveSelectedId.toUpperCase()
    ).slice(0, 40);
    const safeAccountName = (profile.displayName || 'Player').trim().slice(0, 50) || 'Player';
    const safePlayerCode =
      (profile.playerCode || 'FF-0000')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 20) || 'FF-0000';

    setVerifying(true);
    setModalError(null);
    setFeedback(null);

    const txId = generateSafeId('tx');
    let activeStage = 'read-lock';
    let receiptData: GatewayReceipt | null = null;
    try {
      // 1. Strict 1-time TrxID lock check (prefer server to avoid stale cache)
      let lockExists = false;
      try {
        const lockSnap = await getDocPreferServer(doc(db, 'trxLocks', trxKey));
        lockExists = lockSnap.exists();
      } catch (lockErr) {
        console.warn('trxLocks read error:', lockErr);
        if (!shouldAutoPending) {
          markTrxAsServerError(trxKey);
          const code = extractShortErrorCode(lockErr);
          setVerifyPopup({
            kind: 'server_error',
            badge: 'সার্ভার সমস্যা',
            title: 'সার্ভারের সাথে সংযোগ হয়নি',
            message:
              'ইন্টারনেট বা সার্ভারের সমস্যার কারণে এই মুহূর্তে TrxID যাচাই করা যায়নি। একই TrxID দিয়ে আবার Submit করলে অটোমেটিক Pending হয়ে যাবে।',
            detail: `সমস্যাটি আপনার TrxID নয় (${code})। আবার চেষ্টা করলে এটি সরাসরি অ্যাডমিনের কাছে Pending যাবে।`,
            trxKey,
            canRetryPending: true,
          });
          return;
        }
        // On 2nd submit (shouldAutoPending), let the atomic pending batch run (rules still block duplicates via !exists)
      }

      if (lockExists) {
        clearTrxServerError(trxKey);
        setVerifyPopup({
          kind: 'duplicate',
          badge: 'ডুপ্লিকেট TrxID',
          title: 'এই TrxID আগেই ব্যবহার হয়েছে',
          message: `TrxID "${trxKey}" ইতিমধ্যেই আগে জমা দেওয়া হয়েছে। একই TrxID দুইবার ব্যবহার করা যাবে না।`,
          detail: 'সমস্যাটি সার্ভারের নয় — আপনার নতুন পেমেন্টের TrxID দিন।',
          trxKey,
        });
        return;
      }

      let receiptLookupFailed = false;

      // Always check gatewayReceipts unless the user explicitly clicked "Pending পাঠান" (forcePending),
      // so a previously failed TrxID still auto-verifies once the server/rules issue is resolved!
      if (!forcePending) {
        // Brief live verification state
        await new Promise((r) => window.setTimeout(r, 450));

        // 2. Check if incoming payment receipt exists (prefer server to avoid stale cache)
        activeStage = 'read-receipt';
        try {
          const receiptSnap = await getDocPreferServer(doc(db, 'gatewayReceipts', trxKey));
          receiptData = receiptSnap.exists() ? (receiptSnap.data() as GatewayReceipt) : null;
        } catch (recErr) {
          console.warn('gatewayReceipts read error:', recErr);
          receiptLookupFailed = true;
        }

        // 2a. Exact TrxID found in gatewayReceipts
        if (!receiptLookupFailed && receiptData) {
          if (receiptData.claimed) {
            clearTrxServerError(trxKey);
            setVerifyPopup({
              kind: 'duplicate',
              badge: 'ব্যবহৃত TrxID',
              title: 'এই TrxID আগেই ভেরিফাই হয়ে গেছে',
              message: `TrxID "${trxKey}" ইতিমধ্যেই অন্য একটি ডিপোজিটে অটো-ভেরিফাই হয়ে গেছে।`,
              detail: 'সমস্যাটি সার্ভারের নয় — দয়া করে নতুন পেমেন্টের TrxID দিন।',
              trxKey,
            });
            return;
          }

          const methodMatches = receiptData.method === effectiveSelectedId;
          const amountMatches = Number(receiptData.amount) === amount;

          if (!methodMatches || !amountMatches) {
            const mismatchParts: string[] = [];
            if (!methodMatches) {
              mismatchParts.push(
                `মেথড মেলেনি (আপনি ${effectiveSelectedId.toUpperCase()}, মেসেজে ${String(receiptData.method).toUpperCase()})`
              );
            }
            if (!amountMatches) {
              mismatchParts.push(
                `টাকার পরিমাণ মেলেনি (আপনি ৳${amount.toLocaleString()}, মেসেজে ৳${Number(receiptData.amount).toLocaleString()})`
              );
            }
            setVerifyPopup({
              kind: 'invalid_trx',
              badge: 'তথ্য মেলেনি (TrxID নয়)',
              title: 'Method বা Amount সঠিক নয়',
              message: `আপনার TrxID "${trxKey}" পেমেন্ট মেসেজে পাওয়া গেছে, কিন্তু: ${mismatchParts.join(' এবং ')}।`,
              detail: 'সঠিক Method ও Amount সিলেক্ট করে আবার VERIFY PAYMENT চাপুন।',
              trxKey,
            });
            return;
          }

          // Exact Match -> Instant Auto-Approve (prefer server read + atomic increment to prevent stale cache errors)
          activeStage = 'auto-approve-read-user';
          const freshUserSnap = await getDocPreferServer(doc(db, 'users', profile.uid));
          const freshUserData = freshUserSnap.exists()
            ? (freshUserSnap.data() as UserProfile)
            : profile;
          if (freshUserData.isBlocked) {
            setModalError('Blocked accounts cannot submit deposits.');
            return;
          }
          const currentBalance = Number(freshUserData.walletBalance || 0);
          const nextBalance = Number((currentBalance + amount).toFixed(2));

          const buildCoreAutoApproveBatch = () => {
            const b = writeBatch(db);
            b.set(doc(db, 'trxLocks', trxKey), {
              trxKey,
              uid: profile.uid,
              txId,
              method: effectiveSelectedId,
              amount,
              status: 'approved',
              createdAt: serverTimestamp(),
            });

            b.update(doc(db, 'gatewayReceipts', trxKey), {
              claimed: true,
              claimedBy: profile.uid,
              claimedAt: serverTimestamp(),
            });

            b.set(doc(db, 'transactions', txId), {
              id: txId,
              uid: profile.uid,
              playerCode: safePlayerCode,
              accountName: safeAccountName,
              type: 'deposit',
              amount,
              method: effectiveSelectedId,
              accountNumber: safeAccountNumber,
              trxReference: `AUTO-${trxKey}`.slice(0, 60),
              trxKey,
              status: 'approved',
              adminNote: 'Auto Payment Gateway Verified',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            // Explicit server-fetched arithmetic (matches ±0.01 tolerance in rules on all Firestore editions)
            b.update(doc(db, 'users', profile.uid), {
              walletBalance: nextBalance,
              lastTxId: txId,
              updatedAt: serverTimestamp(),
            });
            return b;
          };

          const batch = buildCoreAutoApproveBatch();
          let includedReferralWrites = false;

          // Atomic 5% Referral Commission credit if depositor redeemed a referral code
          const referrerUid = freshUserData.referredByUid || '';
          const commission = Math.round(amount * 5) / 100;
          if (referrerUid && referrerUid !== profile.uid && commission > 0) {
            try {
              const referrerSnap = await getDoc(doc(db, 'users', referrerUid));
              if (referrerSnap.exists()) {
                const referrerData = referrerSnap.data() as UserProfile;
                const commTxId = generateSafeId('ref');
                const refCodeSafe =
                  (referrerData.playerCode || 'FF-0000')
                    .trim()
                    .toUpperCase()
                    .replace(/[^A-Z0-9-]/g, '')
                    .slice(0, 20) || 'FF-0000';
                const refNameSafe = (referrerData.displayName || 'Player').trim().slice(0, 50) || 'Player';

                batch.set(doc(db, 'transactions', commTxId), {
                  id: commTxId,
                  uid: referrerUid,
                  playerCode: refCodeSafe,
                  accountName: refNameSafe,
                  type: 'referral_commission',
                  amount: commission,
                  method: 'referral',
                  trxReference: `REF-${safePlayerCode}`.slice(0, 60),
                  sourceUid: profile.uid,
                  sourceTxId: txId,
                  status: 'approved',
                  adminNote: `5% Referral Commission from ${safePlayerCode}`.slice(0, 200),
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });

                const refRecordSnap = await getDocPreferServer(doc(db, 'referrals', profile.uid));
                const prevRefBal = Number(referrerData.walletBalance || 0);
                const prevRefEarn = Number(referrerData.referralEarnings || 0);
                batch.update(doc(db, 'users', referrerUid), {
                  walletBalance: Number((prevRefBal + commission).toFixed(2)),
                  referralEarnings: Number((prevRefEarn + commission).toFixed(2)),
                  lastTxId: commTxId,
                  updatedAt: serverTimestamp(),
                });

                if (refRecordSnap.exists()) {
                  const prevTotal = Number(refRecordSnap.data().totalCommissionEarned || 0);
                  batch.update(doc(db, 'referrals', profile.uid), {
                    totalCommissionEarned: Number((prevTotal + commission).toFixed(2)),
                    updatedAt: serverTimestamp(),
                  });
                }
                includedReferralWrites = true;
              }
            } catch (refErr) {
              console.warn('Referral commission lookup skipped:', refErr);
            }
          }

          activeStage = 'auto-approve-commit';
          try {
            await batch.commit();
          } catch (autoErr) {
            if (includedReferralWrites && extractShortErrorCode(autoErr) === 'permission-denied') {
              console.warn('Auto-approve batch failed with referral writes; retrying core deposit only:', autoErr);
              activeStage = 'auto-approve-core-commit';
              await buildCoreAutoApproveBatch().commit();
            } else {
              throw autoErr;
            }
          }
          clearTrxServerError(trxKey);
          setGatewayModalOpen(false);
          setTrxInput('');
          setSenderInput('');
          setFeedback({
            type: 'ok',
            text: `Payment verified! ৳${amount.toLocaleString()} has been added to your wallet balance.`,
          });
          setVerifyPopup({
            kind: 'success',
            badge: 'অটো-ভেরিফাই সফল',
            title: 'পেমেন্ট সফল হয়েছে!',
            message: `৳${amount.toLocaleString()} সাথে সাথে আপনার ওয়ালেটে যোগ করা হয়েছে।`,
            detail: `TrxID: ${trxKey} · ${effectiveSelectedId.toUpperCase()}`,
            trxKey,
          });
          return;
        }

        // 2b. Check safe O <-> 0 typo candidates before treating as server/SMS issue
        if (!receiptLookupFailed) {
          const typoCandidates = getTrxTypoCandidates(trxKey);
          for (const candidate of typoCandidates) {
            try {
              const candSnap = await getDoc(doc(db, 'gatewayReceipts', candidate));
              if (candSnap.exists()) {
                const candData = candSnap.data() as GatewayReceipt;
                if (!candData.claimed) {
                  setVerifyPopup({
                    kind: 'invalid_trx',
                    badge: 'ভুল TrxID (O বনাম 0)',
                    title: 'TrxID-তে সামান্য ভুল আছে',
                    message: `আপনি "${trxKey}" লিখেছেন, কিন্তু পেমেন্ট মেসেজে "${candidate}" পাওয়া গেছে। ইংরেজি O এবং সংখ্যা 0 ভুল করে লেখা হয়েছে।`,
                    detail: 'সমস্যাটি সার্ভারের নয় — নিচের বাটনে চাপ দিলে সঠিক TrxID দিয়ে ভেরিফাই হবে।',
                    trxKey,
                    suggestedTrxKey: candidate,
                  });
                  return;
                }
              }
            } catch {
              // Ignore typo helper read failures and continue to safe pending fallback
            }
          }
        }
      }

      // 3. 2nd submit after server error OR SMS receipt not yet synced -> send directly to Admin as Pending!
      let freshPendingId = '';
      try {
        const freshUserSnap = await getDoc(doc(db, 'users', profile.uid));
        freshPendingId = freshUserSnap.exists()
          ? String((freshUserSnap.data() as UserProfile).pendingDepositTxId || '').trim()
          : '';
      } catch (uErr) {
        console.warn('Fresh user read warning (continuing with profile state):', uErr);
        freshPendingId = String(profile.pendingDepositTxId || '').trim();
      }

      if (freshPendingId.length > 0) {
        setModalError(
          'আপনার একটি ডিপোজিট রিকোয়েস্ট এখনো পেন্ডিং আছে। আগেরটি Approve বা Reject না হওয়া পর্যন্ত নতুন রিকোয়েস্ট পাঠানো যাবে না।'
        );
        return;
      }

      const pendingNote = shouldAutoPending
        ? 'Auto-Pending: 2nd submit after server error'
        : receiptLookupFailed
          ? 'Server Error: Auto-Verify unreachable (awaiting Admin check)'
          : 'Server/SMS Pending: No auto-receipt matched yet (awaiting Admin)';

      const batch = writeBatch(db);
      batch.set(doc(db, 'trxLocks', trxKey), {
        trxKey,
        uid: profile.uid,
        txId,
        method: effectiveSelectedId,
        amount,
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'transactions', txId), {
        id: txId,
        uid: profile.uid,
        playerCode: safePlayerCode,
        accountName: safeAccountName,
        type: 'deposit',
        amount,
        method: effectiveSelectedId,
        accountNumber: safeAccountNumber,
        trxReference: trxKey.slice(0, 60),
        trxKey,
        status: 'pending',
        adminNote: pendingNote.slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'users', profile.uid), {
        pendingDepositTxId: txId,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      activeStage = 'pending-commit';
      await batch.commit();
      clearTrxServerError(trxKey);
      setGatewayModalOpen(false);
      setTrxInput('');
      setSenderInput('');
      setFeedback({
        type: 'pending',
        text: `TrxID "${trxKey}" (৳${amount.toLocaleString()}) পেন্ডিং হিসেবে অ্যাডমিনের কাছে পাঠানো হয়েছে।`,
      });
      setVerifyPopup({
        kind: 'server_pending',
        badge: shouldAutoPending ? 'অটো পেন্ডিং সফল' : 'সার্ভার / অটো-ভেরিফাই সমস্যা',
        title: 'অ্যাডমিনের কাছে Pending পাঠানো হয়েছে',
        message: shouldAutoPending
          ? 'আগের সার্ভার সমস্যার পর দ্বিতীয়বার একই TrxID দেওয়ায় এটি সরাসরি অ্যাডমিনের কাছে Pending হিসেবে জমা হয়েছে।'
          : receiptLookupFailed
            ? 'সার্ভারের সমস্যার কারণে এই মুহূর্তে অটোমেটিক ভেরিফাই করা যায়নি। সমস্যাটি আপনার TrxID নয় — এটি সার্ভার সমস্যা।'
            : 'এই মুহূর্তে অটো-ভেরিফাই সার্ভারে পেমেন্ট SMS পাওয়া যায়নি (সার্ভার বা SMS রিসিভে দেরি হচ্ছে)।',
        detail: `TrxID "${trxKey}" নিরাপদে Pending হিসেবে অ্যাডমিন প্যানেলে পাঠানো হয়েছে। অ্যাডমিন চেক করে Approve করলে আপনার ওয়ালেটে টাকা যোগ হবে।`,
        trxKey,
      });
    } catch (err) {
      // Check race-condition duplicate lock before showing generic server error
      try {
        const recheckLock = await getDocPreferServer(doc(db, 'trxLocks', trxKey));
        if (recheckLock.exists()) {
          clearTrxServerError(trxKey);
          setVerifyPopup({
            kind: 'duplicate',
            badge: 'ডুপ্লিকেট TrxID',
            title: 'এই TrxID আগেই জমা হয়েছে',
            message: `TrxID "${trxKey}" ইতিমধ্যেই আগে ব্যবহার করা হয়েছে। একই TrxID দুইবার জমা দেওয়া যাবে না।`,
            detail: 'সমস্যাটি সার্ভারের নয় — আপনার নতুন পেমেন্টের TrxID দিন।',
            trxKey,
          });
          return;
        }
      } catch {
        // Ignore recheck failure
      }

      let errCode = extractShortErrorCode(err);
      let profileDiag: string | null = null;
      if (errCode === 'permission-denied') {
        try {
          const diagSnap = await getDocPreferServer(doc(db, 'users', profile.uid));
          const diagData = diagSnap.exists() ? (diagSnap.data() as Record<string, unknown>) : undefined;
          profileDiag = diagnoseDepositUserDoc(diagData);
          if (
            !profileDiag &&
            activeStage === 'pending-commit' &&
            diagData &&
            typeof diagData.pendingDepositTxId === 'string' &&
            diagData.pendingDepositTxId.trim().length > 0
          ) {
            profileDiag = 'pending-locked';
          }
          if (!profileDiag && (activeStage.startsWith('auto-approve') || activeStage === 'pending-commit')) {
            const parts: string[] = [
              `am:${auth.currentUser?.uid === profile.uid ? 1 : 0}`,
              `ud:${diagnoseUserProfile(diagData)}`,
            ];
            if (activeStage.startsWith('auto-approve')) {
              parts.push(`rd:${diagnoseGatewayReceipt(receiptData as unknown as Record<string, unknown> | null)}`);
            }
            if (!profileDiag && diagData) {
              if (diagData.uid !== profile.uid) parts.push('uid-mismatch');
              else if (typeof diagData.walletBalance === 'number' && Number(diagData.walletBalance) > 9900000) {
                parts.push('wallet-overflow');
              }
            }
            if (safePlayerCode.length < 4) parts.push(`bad-pcode:${safePlayerCode}`);
            if (safeAccountName.length < 1) parts.push('bad-aname');
            try {
              await updateDoc(doc(db, 'users', profile.uid), {
                lastActiveAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              parts.push('hb:OK');
            } catch (hbErr) {
              const hbCode =
                hbErr && typeof hbErr === 'object' && 'code' in hbErr
                  ? String((hbErr as { code: unknown }).code)
                  : 'err';
              parts.push(`hb:${hbCode}`);
            }
            try {
              const wb = writeBatch(db);
              wb.update(doc(db, 'users', profile.uid), {
                lastActiveAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              await wb.commit();
              parts.push('wb:OK');
            } catch (wbErr) {
              const wbCode =
                wbErr && typeof wbErr === 'object' && 'code' in wbErr
                  ? String((wbErr as { code: unknown }).code)
                  : 'err';
              parts.push(`wb:${wbCode}`);
            }
            const updVal = diagData?.updatedAt;
            parts.push(`u:${updVal === null ? 'null' : typeof updVal === 'object' && typeof (updVal as { toMillis?: unknown }).toMillis === 'function' ? 'ts' : typeof updVal}`);
            parts.push(`pl:${safePlayerCode}/${safeAccountName.length}/${safeAccountNumber.length}/${txId.length}/${trxKey.length}`);
            if (receiptData) {
              parts.push(`rec:${String(receiptData?.method)}/${String(receiptData?.amount)}/${typeof receiptData?.amount}`);
            }
            parts.push(`bal:${String(diagData?.walletBalance)}/${typeof diagData?.walletBalance}`);
            parts.push(`role:${String(diagData?.role)}/uid:${profile.uid.slice(0, 6)}`);
            profileDiag = parts.join('|');
          }
          errCode = profileDiag
            ? `${errCode} [${activeStage}: ${profileDiag}]`
            : `${errCode} [${activeStage}]`;
        } catch {
          errCode = `${errCode} [${activeStage}]`;
        }
      }
      console.error('Deposit verify error:', err, { trxKey, activeStage, errCode, profileDiag });
      markTrxAsServerError(trxKey);
      const isPendingLock = profileDiag === 'pending-locked';
      setVerifyPopup({
        kind: 'server_error',
        badge: isPendingLock ? 'পেন্ডিং ডিপোজিট আছে' : 'সার্ভার সমস্যা',
        title: isPendingLock ? 'আগের ডিপোজিট এখনো পেন্ডিং' : 'রিকোয়েস্ট সম্পন্ন করা যায়নি',
        message: isPendingLock
          ? 'আপনার আগের একটি ডিপোজিট রিকোয়েস্ট এখনো পেন্ডিং আছে। অ্যাডমিন সেটি Approve বা Reject না করা পর্যন্ত নতুন ডিপোজিট জমা দেওয়া যাবে না।'
          : 'সার্ভার বা ইন্টারনেট সংযোগের সমস্যার কারণে আপনার ডিপোজিট রিকোয়েস্ট জমা হয়নি। একই TrxID দিয়ে আবার Submit করলে এটি অটোমেটিক Pending হয়ে যাবে।',
        detail: isPendingLock
          ? `সমস্যাটি আপনার TrxID নয় (${errCode})।`
          : `সমস্যাটি আপনার TrxID নয় (${errCode})। নিচের বাটনে চাপ দিন অথবা একই TrxID দিয়ে আবার Submit করুন।`,
        trxKey,
        canRetryPending: !isPendingLock,
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    await runVerification();
  };

  const parsedAmount = Math.max(0, Math.round(Number(amountInput) || 0));
  const activeVisual = effectiveSelectedId ? METHOD_VISUALS[effectiveSelectedId] : METHOD_VISUALS.bkash;

  return (
    <div className="space-y-6">
      {/* Main Add Fund Workspace */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Wallet Balance Card */}
        <TiltCard3D className="lg:col-span-4 p-5 sm:p-6 rounded-2xl glass-panel border border-emerald-500/35">
          <div className="h-full flex flex-col justify-between space-y-5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-bold">
                <Zap className="w-4 h-4" />
                <span>Auto Payment Gateway</span>
              </div>
              <h1 className="text-2xl font-extrabold text-white leading-tight [text-wrap:balance]">
                Add Money to Wallet
              </h1>
              <p className="text-xs text-emerald-100/70 leading-relaxed">
                Select an amount and an active payment channel below to open our instant Auto
                Payment Gateway and verify your TrxID.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#040807]/85 border border-emerald-500/30 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-emerald-200/65 font-semibold">
                Available Balance
              </div>
              <div className="text-3xl font-extrabold text-white tabular-nums">
                ৳{profile.walletBalance.toLocaleString()}{' '}
                <span className="text-xs font-bold text-emerald-400">BDT</span>
              </div>
              <div className="text-xs text-emerald-200/65 tabular-nums pt-1 border-t border-white/10">
                FF ID:{' '}
                <span className="text-emerald-400 font-bold">#{profile.playerCode}</span>
              </div>
            </div>
          </div>
        </TiltCard3D>

        {/* Right Add Money Card (Shows ONLY Admin-Enabled Gateways) */}
        <div className="lg:col-span-8 p-5 sm:p-6 rounded-2xl glass-panel border border-emerald-500/35 space-y-5">
          {profile.isBlocked ? (
            <div className="p-4 rounded-xl bg-red-950/50 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                Deposits are disabled: {profile.blockReason || 'Account blocked by administrator.'}
              </span>
            </div>
          ) : (
            <>
              {feedback && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 leading-relaxed ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-950/60 border-emerald-400/50 text-emerald-200'
                      : feedback.type === 'pending'
                        ? 'bg-amber-950/60 border-amber-400/50 text-amber-200'
                        : 'bg-red-950/60 border-red-500/50 text-red-200'
                  }`}
                >
                  {feedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : feedback.type === 'pending' ? (
                    <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {hasPendingDeposit && (
                <div className="p-4 rounded-xl bg-amber-950/60 border border-amber-400/50 text-xs text-amber-100 flex items-start gap-2.5 leading-relaxed">
                  <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <div className="font-bold text-amber-200">
                      একটি ডিপোজিট রিকোয়েস্ট পেন্ডিং আছে
                    </div>
                    <p className="text-amber-100/85">
                      আগের ডিপোজিট Approve বা Reject না হওয়া পর্যন্ত নতুন ডিপোজিট রিকোয়েস্ট পাঠানো যাবে না।
                    </p>
                    {pendingDeposit && (
                      <div className="pt-1 text-[11px] font-semibold text-amber-300 tabular-nums">
                        ৳{pendingDeposit.amount.toLocaleString()} ·{' '}
                        {pendingDeposit.method.toUpperCase()} · TrxID:{' '}
                        {pendingDeposit.trxReference || '—'}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleOpenGateway} className="space-y-5">
                <div className="flex items-center justify-between border-b border-emerald-500/20 pb-3">
                  <div>
                    <h2 className="text-base sm:text-lg font-extrabold text-white">Add Money</h2>
                    <p className="text-[11px] text-emerald-200/65">
                      Choose amount &amp; active payment method
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300 tabular-nums">
                    {activeMethods.length} Active
                  </span>
                </div>

                {/* Amount Input + Quick Amount Pills */}
                <div className="space-y-2.5">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-emerald-100/85">
                      Deposit Amount (BDT ৳)
                    </span>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-base font-extrabold text-emerald-400">
                        ৳
                      </span>
                      <input
                        type="number"
                        min={10}
                        max={100000}
                        step={1}
                        required
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="100"
                        className="w-full pl-9 pr-4 py-3.5 rounded-xl bg-[#040807]/90 border border-emerald-500/35 text-base text-white font-extrabold tabular-nums focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  </label>

                  <div
                    className={`grid gap-2 ${
                      presetAmounts.length <= 4
                        ? 'grid-cols-4'
                        : presetAmounts.length === 5
                          ? 'grid-cols-5'
                          : 'grid-cols-3 sm:grid-cols-4'
                    }`}
                  >
                    {presetAmounts.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAmountInput(amt)}
                        className={`min-h-[40px] px-2 py-1.5 rounded-xl border text-xs font-bold tabular-nums cursor-pointer transition-all ${
                          amountInput === amt
                            ? 'bg-emerald-500 border-emerald-400 text-[#040807] shadow-[0_4px_16px_rgba(16,185,129,0.35)]'
                            : 'bg-[#040807]/70 border-emerald-500/25 text-emerald-100 hover:border-emerald-400/60'
                        }`}
                      >
                        ৳{amt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* ONLY Admin-Enabled Payment Channels */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-emerald-100/85">
                    Select Payment Method
                  </div>

                  {activeMethods.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#040807]/70 border border-emerald-500/20 text-center space-y-1.5">
                      <div className="text-xs font-bold text-white">
                        No Payment Gateways Active Right Now
                      </div>
                      <p className="text-[11px] text-emerald-200/65">
                        Admin has not turned on any payment channel yet. Please check back soon.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {activeMethods.map((meta) => {
                        const cfg = methodMap.get(meta.id)!;
                        const isSelected = effectiveSelectedId === meta.id;
                        const vis = METHOD_VISUALS[meta.id];

                        return (
                          <button
                            key={meta.id}
                            type="button"
                            onClick={() => {
                              setSelectedMethod(meta.id);
                              setFeedback(null);
                            }}
                            className={`text-left p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer flex items-center gap-3.5 min-h-[82px] ${
                              isSelected
                                ? vis.cardActive
                                : 'bg-[#040807]/75 border-emerald-500/25 hover:border-emerald-400/55'
                            }`}
                          >
                            <PaymentLogo method={meta.id} logoUrl={cfg.logoUrl} size="lg" />

                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-extrabold text-white truncate">
                                {meta.shortTag}
                              </div>
                              <div className="text-[11px] text-emerald-200/70 truncate mt-0.5">
                                {cfg.accountType} · Instant Auto Pay
                              </div>
                            </div>

                            {isSelected && (
                              <span className="w-5 h-5 rounded-full bg-emerald-500 text-[#040807] flex items-center justify-center shrink-0">
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={activeMethods.length === 0 || hasPendingDeposit}
                  className="w-full min-h-[50px] py-3 px-6 rounded-2xl bg-gradient-to-r from-emerald-500 to-green-400 text-[#040807] text-sm font-extrabold tracking-wide hover:brightness-110 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-[0_8px_28px_rgba(16,185,129,0.35)] flex items-center justify-center gap-2 active:scale-[0.99]"
                >
                  {hasPendingDeposit ? (
                    <>
                      <Clock className="w-4 h-4" />
                      <span>PENDING DEPOSIT IN PROGRESS</span>
                    </>
                  ) : (
                    <>
                      <CreditCard className="w-4 h-4" />
                      <span>CLICK HERE TO ADD MONEY</span>
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </section>

      {/* My Deposits History */}
      <section className="rounded-2xl glass-panel border border-emerald-500/25 overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-emerald-500/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">My Deposits</h2>
          </div>
          <span className="text-xs text-emerald-200/65 tabular-nums">
            {depositHistory.length} Records
          </span>
        </div>

        {depositHistory.length === 0 ? (
          <div className="p-10 text-center text-xs text-emerald-200/65">No deposit found!</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
                <tr>
                  <th className="py-3 px-4 font-medium">Method</th>
                  <th className="py-3 px-4 font-medium">TrxID / Account</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-500/15">
                {depositHistory.map((tx) => {
                  const isKnownGateway =
                    tx.method === 'bkash' ||
                    tx.method === 'nagad' ||
                    tx.method === 'rocket' ||
                    tx.method === 'binance' ||
                    tx.method === 'upi';
                  return (
                    <tr key={tx.id} className="hover:bg-emerald-500/10">
                      <td className="py-3 px-4 text-white font-semibold uppercase">
                        <div className="inline-flex items-center gap-2">
                          {isKnownGateway && (
                            <PaymentLogo
                              method={tx.method as GatewayMethodId}
                              logoUrl={methodMap.get(tx.method as GatewayMethodId)?.logoUrl}
                              size="sm"
                            />
                          )}
                          <span>{tx.method}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-emerald-100/80">
                        <div>{tx.trxReference || '—'}</div>
                        <div className="text-[11px] text-emerald-200/50">
                          {tx.accountNumber || '—'}
                        </div>
                      </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          tx.status === 'approved'
                            ? 'text-emerald-400 font-semibold'
                            : tx.status === 'rejected'
                              ? 'text-red-400 font-semibold'
                              : 'text-amber-300 font-semibold'
                        }
                      >
                        {tx.status.charAt(0).toUpperCase() + tx.status.slice(1)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-emerald-400 tabular-nums">
                      +৳{tx.amount.toLocaleString()}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ==================== WHITE AUTO PAYMENT GATEWAY MODAL (Matches Reference Pic) ==================== */}
      {gatewayModalOpen &&
        effectiveSelectedMeta &&
        effectiveSelectedConfig &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            onClick={() => !verifying && setGatewayModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-[420px] bg-white text-slate-900 rounded-[28px] p-4 sm:p-5 shadow-[0_24px_80px_rgba(0,0,0,0.65)] space-y-3.5 my-auto"
            >
              {/* Floating Top-Right Close Button */}
              <button
                type="button"
                disabled={verifying}
                onClick={() => setGatewayModalOpen(false)}
                aria-label="Close payment gateway"
                className="absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full bg-white text-slate-800 border border-slate-200 shadow-md flex items-center justify-center hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Vibrant Gateway Header Banner */}
              <div className={`rounded-2xl py-4 px-4 text-center shadow-sm ${activeVisual.bannerBg}`}>
                <div className="flex items-center justify-center gap-2">
                  {effectiveSelectedId && (
                    <PaymentLogo
                      method={effectiveSelectedId}
                      logoUrl={effectiveSelectedConfig.logoUrl}
                      size="sm"
                    />
                  )}
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] opacity-95">
                    AUTO PAYMENT GATEWAY
                  </span>
                </div>
                <div className="text-4xl font-extrabold tabular-nums mt-1 tracking-tight">
                  {parsedAmount}৳
                </div>
                <div className="text-xs font-semibold opacity-95 mt-1">
                  {effectiveSelectedMeta.shortTag} {effectiveSelectedConfig.accountType}
                </div>
              </div>

              {/* Active Gateway Selector Tabs (ONLY Admin-enabled methods) */}
              {activeMethods.length > 1 && (
                <div
                  className="grid gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${Math.min(activeMethods.length, 3)}, minmax(0, 1fr))`,
                  }}
                >
                  {activeMethods.map((m) => {
                    const isActive = m.id === effectiveSelectedId;
                    const vis = METHOD_VISUALS[m.id];
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={verifying}
                        onClick={() => {
                          setSelectedMethod(m.id);
                          setModalError(null);
                          setCopiedNum(false);
                        }}
                        className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                          isActive
                            ? vis.tabActive
                            : 'border border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                        }`}
                      >
                        <PaymentLogo
                          method={m.id}
                          logoUrl={methodMap.get(m.id)?.logoUrl}
                          size="sm"
                        />
                        <span className="truncate">{m.shortTag}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Send Money Number Box with Dashed Border */}
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500 truncate">
                    Send Money Number ({effectiveSelectedConfig.accountType})
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-wide tabular-nums mt-0.5 truncate">
                    {effectiveSelectedConfig.receivingNumber}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyReceivingNumber(effectiveSelectedConfig.receivingNumber)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer shadow-sm"
                >
                  {copiedNum ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedNum ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Light Gray Instructions Box */}
              <div className="rounded-2xl bg-slate-100 p-3.5 text-xs text-slate-700 space-y-1 leading-relaxed">
                <div>
                  ১. আপনার <strong className="text-slate-900">{effectiveSelectedMeta.shortTag}</strong>{' '}
                  App ওপেন করে {effectiveSelectedId === 'binance' || effectiveSelectedId === 'upi' ? 'Pay / Send' : 'Send Money'} তে যান।
                </div>
                <div>
                  ২. নাম্বার দিন:{' '}
                  <strong className="text-slate-900 tabular-nums">
                    {effectiveSelectedConfig.receivingNumber}
                  </strong>
                </div>
                <div>
                  ৩. ঠিক <strong className="text-slate-900 tabular-nums">{parsedAmount}৳</strong> টাকা
                  পাঠান।
                </div>
                <div>৪. মেসেজ থেকে TrxID কপি করে নিচে দিন।</div>
                {effectiveSelectedConfig.instructions && (
                  <div className="pt-1.5 mt-1.5 border-t border-slate-200 text-[11px] text-slate-600">
                    নোট: {effectiveSelectedConfig.instructions}
                  </div>
                )}
              </div>

              {modalError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {modalError}
                </div>
              )}

              {/* Form Fields + Green Verify Button */}
              <form onSubmit={handleVerifyPayment} className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold text-slate-800">
                    Sender Number (Optional)
                  </span>
                  <input
                    type="text"
                    maxLength={35}
                    value={senderInput}
                    onChange={(e) => setSenderInput(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3.5 py-3 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-extrabold text-slate-800">
                    Transaction ID (TrxID) *
                  </span>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={40}
                    value={trxInput}
                    onChange={(e) => setTrxInput(e.target.value)}
                    placeholder="E.G. BKA89X72KL"
                    className="w-full px-3.5 py-3 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                  {serverErrorTrxKeys.includes(normalizeTrxKey(trxInput)) && (
                    <span className="block text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                      এই TrxID-তে আগে সার্ভার সমস্যা হয়েছিল — এখন Submit করলে অটোমেটিক অ্যাডমিনের কাছে Pending যাবে।
                    </span>
                  )}
                </label>

                <button
                  type="submit"
                  disabled={verifying}
                  className="w-full min-h-[48px] py-3 px-5 rounded-xl bg-[#12882A] hover:bg-[#0F7022] text-white text-sm font-extrabold tracking-wide transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2 shadow-md"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>VERIFYING PAYMENT...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>VERIFY PAYMENT</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ==================== VERIFICATION RESULT POPUP (TrxID vs Server Problem) ==================== */}
      {verifyPopup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setVerifyPopup(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] rounded-[26px] bg-[#07110E] border border-emerald-500/35 shadow-[0_24px_80px_rgba(0,0,0,0.8)] p-5 sm:p-6 text-center space-y-4"
            >
              <div className="flex justify-center">
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center border ${
                    verifyPopup.kind === 'success'
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-400'
                      : verifyPopup.kind === 'server_pending'
                        ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                        : verifyPopup.kind === 'server_error'
                          ? 'bg-orange-500/15 border-orange-400/50 text-orange-300'
                          : 'bg-red-500/15 border-red-400/50 text-red-400'
                  }`}
                >
                  {verifyPopup.kind === 'success' ? (
                    <CheckCircle2 className="w-8 h-8" />
                  ) : verifyPopup.kind === 'server_pending' ? (
                    <Clock className="w-8 h-8" />
                  ) : verifyPopup.kind === 'server_error' ? (
                    <ServerCrash className="w-8 h-8" />
                  ) : verifyPopup.kind === 'invalid_trx' ? (
                    <AlertTriangle className="w-8 h-8" />
                  ) : (
                    <ShieldAlert className="w-8 h-8" />
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    verifyPopup.kind === 'success'
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                      : verifyPopup.kind === 'server_pending'
                        ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                        : verifyPopup.kind === 'server_error'
                          ? 'bg-orange-500/15 border-orange-400/40 text-orange-200'
                          : 'bg-red-500/15 border-red-400/40 text-red-200'
                  }`}
                >
                  {verifyPopup.badge}
                </div>
                <h3 className="text-lg font-extrabold text-white leading-snug">
                  {verifyPopup.title}
                </h3>
                <p className="text-xs text-emerald-100/85 leading-relaxed">
                  {verifyPopup.message}
                </p>
              </div>

              {verifyPopup.detail && (
                <div className="rounded-xl bg-[#040807]/90 border border-white/10 p-3 text-[11px] text-emerald-200/80 leading-relaxed break-all whitespace-pre-wrap text-left">
                  {verifyPopup.detail}
                </div>
              )}

              <div className="space-y-2 pt-1">
                {verifyPopup.suggestedTrxKey && (
                  <button
                    type="button"
                    onClick={() => {
                      const suggested = verifyPopup.suggestedTrxKey!;
                      setVerifyPopup(null);
                      setTrxInput(suggested);
                      void runVerification(suggested);
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-green-400 text-[#040807] text-xs font-extrabold cursor-pointer hover:brightness-110 transition-all"
                  >
                    সঠিক TrxID ({verifyPopup.suggestedTrxKey}) দিয়ে ভেরিফাই করুন
                  </button>
                )}

                {verifyPopup.kind === 'server_error' &&
                  verifyPopup.canRetryPending &&
                  verifyPopup.trxKey && (
                    <button
                      type="button"
                      onClick={() => {
                        const retryKey = verifyPopup.trxKey!;
                        setVerifyPopup(null);
                        setTrxInput(retryKey);
                        void runVerification(retryKey, true);
                      }}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#040807] text-xs font-extrabold cursor-pointer transition-colors"
                    >
                      একই TrxID দিয়ে Pending পাঠান
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setVerifyPopup(null)}
                  className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    verifyPopup.suggestedTrxKey ||
                    (verifyPopup.kind === 'server_error' && verifyPopup.canRetryPending)
                      ? 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
                      : verifyPopup.kind === 'success'
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-[#040807]'
                        : verifyPopup.kind === 'server_pending'
                          ? 'bg-amber-400 hover:bg-amber-300 text-[#040807]'
                          : 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
                  }`}
                >
                  {verifyPopup.kind === 'success'
                    ? 'ঠিক আছে'
                    : verifyPopup.kind === 'server_pending'
                      ? 'বুঝেছি (Pending)'
                      : 'বন্ধ করুন'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
