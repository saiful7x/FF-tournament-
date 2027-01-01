import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BadgeCheck,
  Ban,
  BellPlus,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Coins,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  Gamepad2,
  Headphones,
  History,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Megaphone,
  ScrollText,
  Moon,
  Palette,
  Play,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Trophy,
  Unlock,
  Upload,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useBackHandler } from '../lib/backNavigation';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  generatePlayerCode,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { parsePaymentSms } from '../lib/smsParser';
import { diagnoseTransaction, diagnoseUserProfile } from '../lib/rulesDiag';
import { playSound } from '../lib/sound';
import { AdminFreeMatchesSection } from './AdminFreeMatchesSection';
import { AdminPromoSection } from './AdminPromoSection';
import { AdminSmsSyncAgentsSection } from './AdminSmsSyncAgentsSection';
import { AdminSupportAdminsSection } from './AdminSupportAdminsSection';
import { AdminSupportSection } from './AdminSupportSection';
import { CoinIcon, VerifiedBadge } from './VerifiedBadge';
import {
  AdminRecord,
  APP_THEMES,
  AppConfig,
  AppThemeId,
  ARENA_CATEGORIES,
  BioRequest,
  DEFAULT_APP_CONFIG,
  DEFAULT_APP_LOGO_URL,
  DEFAULT_DEPOSIT_PRESETS,
  DEFAULT_FALLBACK_MATCH_RULES,
  DEFAULT_VERIFIED_BADGE_BENEFITS,
  GATEWAY_METHODS_META,
  GatewayMethodId,
  GatewayReceipt,
  getBioColorClass,
  getBioFontStyle,
  getCurrentMonthKey,
  getCurrentWeekKey,
  MODE_IMAGES,
  MODE_LABELS,
  normalizeExternalTelegramUrl,
  NotificationCategory,
  PaymentMethodConfig,
  POVType,
  PRESET_MATCH_COVERS,
  Registration,
  resolveTournamentSubMode,
  sanitizeDefaultMatchRules,
  sanitizeDepositPresets,
  sanitizeDisplayImageUrl,
  SUB_MODE_META,
  SupportTicket,
  Tournament,
  TournamentMode,
  TournamentRoomSecret,
  TournamentStatus,
  TournamentSubMode,
  TransactionRecord,
  UserProfile,
  VerificationRequest,
} from '../lib/types';

interface AdminPanelProps {
  currentProfile: UserProfile;
  currentEmail: string;
  isFirebaseAdmin: boolean;
  isPrimarySuperAdmin: boolean;
  players: UserProfile[];
  tournaments: Tournament[];
  paymentMethods: PaymentMethodConfig[];
  appConfig: AppConfig;
  onPreviewWelcomePopup: () => void;
  onPreviewUpdateScreen: () => void;
  onPreviewMaintenanceScreen: () => void;
  onPreviewSplashScreen: () => void;
}

function toTsMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof (ts as { seconds?: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function AdminPanel({
  currentProfile,
  currentEmail,
  isFirebaseAdmin,
  isPrimarySuperAdmin,
  players,
  tournaments,
  paymentMethods,
  appConfig,
  onPreviewWelcomePopup,
  onPreviewUpdateScreen,
  onPreviewMaintenanceScreen,
  onPreviewSplashScreen,
}: AdminPanelProps) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<{
    loading: boolean;
    configured: boolean;
    source: string;
  }>({ loading: true, configured: true, source: 'env' });
  const [secretInput, setSecretInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [section, setSection] = useState<
    | 'home'
    | 'users'
    | 'admins'
    | 'support_admins'
    | 'matches'
    | 'free_matches'
    | 'match_payouts'
    | 'promo_requests'
    | 'match_rules'
    | 'gateway'
    | 'deposits'
    | 'withdrawals'
    | 'bio_requests'
    | 'verify_requests'
    | 'support'
    | 'alerts'
    | 'settings'
  >('home');
  const [showGuide, setShowGuide] = useState(false);
  const [historyUid, setHistoryUid] = useState<string | null>(null);
  const [allTransactions, setAllTransactions] = useState<TransactionRecord[]>([]);
  const [bioRequests, setBioRequests] = useState<BioRequest[]>([]);
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequest[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useBackHandler(section !== 'home', () => setSection('home'), 20);
  useBackHandler(showGuide, () => setShowGuide(false), 45);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform() && isFirebaseAdmin) {
      setAdminToken((prev) => prev || 'native-firebase-admin');
      setAuthStatus({ loading: false, configured: true, source: 'native' });
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);

    fetch('/api/admin/status', { signal: controller.signal })
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          throw new Error('non_json');
        }
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setAuthStatus({
          loading: false,
          configured: Boolean(data.configured),
          source: String(data.source || 'env'),
        });
      })
      .catch(() => {
        if (!active) return;
        if (Capacitor.isNativePlatform() && isFirebaseAdmin) {
          setAdminToken('native-firebase-admin');
        }
        setAuthStatus({ loading: false, configured: true, source: 'env' });
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isFirebaseAdmin]);

  useEffect(() => {
    if (!adminToken || !isFirebaseAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'transactions'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as TransactionRecord), id: d.id }))
          .sort((a, b) => toTsMillis(b.createdAt) - toTsMillis(a.createdAt));
        setAllTransactions(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'transactions');
      }
    );
    return () => unsub();
  }, [adminToken, isFirebaseAdmin]);

  useEffect(() => {
    if (!adminToken || !isFirebaseAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'bioRequests'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as BioRequest), uid: d.id }))
          .sort((a, b) => toTsMillis(b.updatedAt) - toTsMillis(a.updatedAt));
        setBioRequests(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'bioRequests');
      }
    );
    return () => unsub();
  }, [adminToken, isFirebaseAdmin]);

  useEffect(() => {
    if (!adminToken || !isFirebaseAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'verificationRequests'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as VerificationRequest), uid: d.id }))
          .sort((a, b) => toTsMillis(b.updatedAt) - toTsMillis(a.updatedAt));
        setVerificationRequests(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'verificationRequests');
      }
    );
    return () => unsub();
  }, [adminToken, isFirebaseAdmin]);

  useEffect(() => {
    if (!adminToken || !isFirebaseAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'supportTickets'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as SupportTicket), id: d.id }))
          .sort((a, b) => toTsMillis(b.updatedAt) - toTsMillis(a.updatedAt));
        setSupportTickets(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'supportTickets');
      }
    );
    return () => unsub();
  }, [adminToken, isFirebaseAdmin]);

  const pendingDeposits = allTransactions.filter(
    (t) => t.type === 'deposit' && t.status === 'pending'
  ).length;
  const pendingWithdrawals = allTransactions.filter(
    (t) => t.type === 'withdrawal' && t.status === 'pending'
  ).length;
  const pendingBioRequests = bioRequests.filter((r) => r.status === 'pending').length;
  const pendingVerifyRequests = verificationRequests.filter((r) => r.status === 'pending').length;
  const pendingSupportTickets = supportTickets.filter(
    (t) => t.status === 'open' || Number(t.unreadForAdmin || 0) > 0
  ).length;

  const startedMatchesCount = useMemo(() => {
    return tournaments.filter((t) => {
      if (t.status === 'completed' || t.status === 'cancelled') return false;
      if (t.status === 'live') return true;
      if (t.status === 'upcoming' && t.startsAtIso) {
        const ts = Date.parse(t.startsAtIso);
        return !Number.isNaN(ts) && ts <= nowMs;
      }
      return false;
    }).length;
  }, [tournaments, nowMs]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: secretInput,
          operatorUid: currentProfile.uid,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Failed to initialize admin secret password.');
      } else {
        setAdminToken(data.token);
        setAuthStatus({ loading: false, configured: true, source: 'claimed' });
        setSecretInput('');
      }
    } catch {
      setAuthError('Unable to reach authentication server.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: secretInput,
          operatorUid: currentProfile.uid,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Invalid secret password.');
      } else {
        setAdminToken(data.token);
        setSecretInput('');
      }
    } catch {
      setAuthError('Unable to reach authentication server.');
    } finally {
      setAuthBusy(false);
    }
  };

  if (!isFirebaseAdmin) {
    return (
      <div className="max-w-xl mx-auto p-8 rounded-2xl glass-panel border-red-500/40 space-y-4">
        <div className="flex items-center gap-2 text-xs text-red-400 font-semibold">
          <Lock className="w-4 h-4" />
          <span>Restricted Admin Perimeter</span>
        </div>
        <h2 className="text-lg font-bold text-white">Admin Privileges Required</h2>
        <p className="text-xs text-emerald-100/75 leading-relaxed">
          Your signed-in account ({currentEmail || currentProfile.playerCode}) does not hold administrator clearance. Sign in with{' '}
          <span className="text-emerald-400 font-semibold">{BOOTSTRAPPED_ADMIN_EMAIL}</span> to access admin controls.
        </p>
      </div>
    );
  }

  if (!adminToken) {
    return (
      <div className="max-w-md mx-auto p-6 sm:p-8 rounded-2xl glass-panel space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
            <Shield className="w-4 h-4" />
            <span>Admin Command Clearance</span>
          </div>
          <h2 className="text-xl font-bold text-white">
            {authStatus.configured ? 'Enter Secret Password' : 'Claim Admin Secret Password'}
          </h2>
          <p className="text-xs text-emerald-100/70 leading-relaxed">
            {authStatus.configured
              ? 'Verify your server secret passphrase to unlock player controls, financial approvals, and match payouts.'
              : 'No ADMIN_SECRET_PASSWORD environment secret is set yet. Define your initial secret passphrase to lock this command center.'}
          </p>
        </div>

        {authError && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-300">
            {authError}
          </div>
        )}

        <form
          onSubmit={authStatus.configured ? handleUnlock : handleBootstrap}
          className="space-y-4"
        >
          <label className="block space-y-1">
            <span className="text-xs text-emerald-100/80 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-emerald-400/70" />
              Secret Passphrase
            </span>
            <input
              type="password"
              required
              minLength={6}
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder={
                authStatus.configured
                  ? 'Enter admin secret password'
                  : 'Create passphrase (min 6 chars)'
              }
              className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
          </label>

          <button
            type="submit"
            disabled={authBusy || authStatus.loading}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 shadow-[0_0_24px_rgba(16,185,129,0.3)]"
          >
            {authBusy
              ? 'Verifying...'
              : authStatus.configured
                ? 'Unlock Admin Console'
                : 'Initialize & Unlock Console'}
          </button>
        </form>
      </div>
    );
  }

  const sectionTitleMap: Record<Exclude<typeof section, 'home'>, string> = {
    users: 'Users & UID',
    admins: 'Sub-Admins',
    support_admins: 'Support Staff (Inbox Only)',
    matches: 'Add Matches',
    free_matches: 'Free & Coin Matches',
    match_payouts: 'Match Payment',
    promo_requests: 'Promo Requests',
    gateway: 'Gateway',
    deposits: 'Deposit Requests',
    withdrawals: 'Withdraw Requests',
    bio_requests: 'Bio Requests',
    verify_requests: 'Verify Badge',
    support: 'Support & Live FAQ',
    alerts: 'Broadcast',
    settings: 'Theme, Banner & Support',
  };

  return (
    <div className="space-y-6 admin-navy">
      {section === 'home' ? (
        <div className="max-w-3xl mx-auto space-y-6 py-2">
          {/* Centered Admin Panel Hero Icon + Title (Matches Reference Screenshot) */}
          <div className="admin-hero-card flex items-center gap-4 text-left p-4 sm:p-5 rounded-3xl">
            <div className="w-20 h-20 flex items-center justify-center" aria-hidden="true">
              <svg viewBox="0 0 80 80" className="w-20 h-20 drop-shadow-md" fill="none">
                <rect x="31" y="60" width="18" height="8" rx="2" fill="#475569" />
                <rect x="20" y="66" width="40" height="5" rx="2.5" fill="#64748B" />
                <rect x="8" y="10" width="64" height="52" rx="8" fill="#4F46E5" />
                <rect x="13" y="15" width="54" height="42" rx="4" fill="#F1F5F9" />
                <rect x="13" y="15" width="27" height="42" rx="4" fill="#E2E8F0" />
                <circle cx="21" cy="24" r="2.6" fill="#EF4444" />
                <rect x="27" y="22" width="9" height="4" rx="2" fill="#94A3B8" />
                <circle cx="21" cy="34" r="2.6" fill="#3B82F6" />
                <rect x="27" y="32" width="9" height="4" rx="2" fill="#94A3B8" />
                <circle cx="21" cy="44" r="2.6" fill="#6366F1" />
                <rect x="27" y="42" width="9" height="4" rx="2" fill="#94A3B8" />
                <circle cx="53" cy="32" r="10" fill="#FB923C" />
                <path d="M53 32 L53 22 A10 10 0 0 1 63 32 Z" fill="#10B981" />
                <rect x="44" y="47" width="8" height="4" rx="2" fill="#FACC15" />
                <rect x="55" y="47" width="8" height="4" rx="2" fill="#22C55E" />
              </svg>
            </div>
            <div><h1 className="text-2xl font-extrabold text-white tracking-tight">Admin Panel</h1><p className="text-xs text-sky-200/70 mt-1">Manage your app &amp; tournament</p></div>
          </div>

          {/* 3-Column Rounded-Square Colorful Icon-Tile Grid (Preserves Every Admin Option) */}
          <div className="grid grid-cols-4 gap-2.5 sm:gap-4 admin-tile-grid">
            {/* 1. Users & UID */}
            <button
              type="button"
              onClick={() => setSection('users')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <circle cx="32" cy="32" r="26" fill="#FEF3C7" />
                <circle cx="19" cy="27" r="6" fill="#FDBA74" />
                <path d="M10 47c0-6 4-10 9-10s9 4 9 10" fill="#3B82F6" />
                <circle cx="45" cy="27" r="6" fill="#D6A07A" />
                <path d="M36 47c0-6 4-10 9-10s9 4 9 10" fill="#64748B" />
                <circle cx="32" cy="24" r="7.5" fill="#FCD3A7" />
                <path d="M24 23c0-5 4-8 8-8s8 3 8 8c-2-2-5-3-8-3s-6 1-8 3Z" fill="#475569" />
                <path d="M19 52c0-7.5 5.5-12 13-12s13 4.5 13 12Z" fill="#1D4ED8" />
                <path d="M30 40l2 8 2-8Z" fill="#EF4444" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Users
              </span>
            </button>

            {/* 2. Sub-Admins */}
            <button
              type="button"
              onClick={() => setSection('admins')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <path d="M32 7L12 15v15c0 13 8.5 23 20 27 11.5-4 20-14 20-27V15L32 7Z" fill="#0EA5E9" />
                <path d="M32 11L16 17.5V30c0 10.5 6.8 18.8 16 22.2V11Z" fill="#38BDF8" />
                <path d="M32 20l3.2 6.8 7.5 1-5.4 5.2 1.3 7.4L32 36.8 25.4 40.4l1.3-7.4-5.4-5.2 7.5-1L32 20Z" fill="#FACC15" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Sub-Admins
              </span>
            </button>

            {/* 3. Add Matches */}
            <button
              type="button"
              onClick={() => setSection('matches')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <path d="M32 20c0-6 6-7 6-11H24" stroke="#475569" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M18 22h28c8 0 13 10 12 22-.7 7-6 9-10 5l-5-5H21l-5 5c-4 4-9.3 2-10-5-1-12 4-22 12-22Z" fill="#334155" />
                <rect x="15" y="30" width="12" height="4" rx="1.5" fill="#F8FAFC" />
                <rect x="19" y="26" width="4" height="12" rx="1.5" fill="#F8FAFC" />
                <circle cx="43" cy="28" r="2.4" fill="#FACC15" />
                <circle cx="49" cy="33" r="2.4" fill="#EF4444" />
                <circle cx="38" cy="33" r="2.4" fill="#38BDF8" />
                <circle cx="43" cy="38" r="2.4" fill="#10B981" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Matches
              </span>
            </button>

            {/* 4. Match Payment */}
            <button
              type="button"
              onClick={() => setSection('match_payouts')}
              className="relative aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              {startedMatchesCount > 0 && (
                <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-amber-400 text-[#040807] text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {startedMatchesCount}
                </span>
              )}
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <path d="M18 16H11c0 10 4 16 11 16" stroke="#F59E0B" strokeWidth="4" strokeLinecap="round" />
                <path d="M46 16h7c0 10-4 16-11 16" stroke="#F59E0B" strokeWidth="4" strokeLinecap="round" />
                <path d="M18 12h28v17c0 8.5-6.3 15-14 15S18 37.5 18 29V12Z" fill="#FBBF24" />
                <rect x="28" y="42" width="8" height="10" fill="#D97706" />
                <rect x="19" y="51" width="26" height="6" rx="3" fill="#B45309" />
                <circle cx="32" cy="25" r="7" fill="#FEF3C7" />
                <path d="M32 20.5v9M29.5 23.2c0-1.1 1.1-1.7 2.5-1.7s2.5.6 2.5 1.7-1 1.6-2.5 1.8c-1.5.2-2.5.7-2.5 1.8s1.1 1.7 2.5 1.7 2.5-.6 2.5-1.7" stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Match Pay
              </span>
            </button>

            {/* Promo Requests (Promote & Earn) */}
            <button
              type="button"
              onClick={() => setSection('promo_requests')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 flex items-center justify-center shadow-[0_10px_26px_-8px_rgba(14,165,233,0.8)]">
                <Megaphone className="w-6 h-6 text-white" />
              </span>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Promo Requests
              </span>
            </button>

            {/* Match Rules */}
            <button type="button" onClick={() => setSection('match_rules')} className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center">
              <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-700 flex items-center justify-center"><ScrollText className="w-6 h-6 text-white" /></span>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight">Match Rules</span>
            </button>

            {/* 5. Gateway (Add Money / Auto Payment) */}
            <button
              type="button"
              onClick={() => setSection('gateway')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="12" y="13" width="38" height="14" rx="4" fill="#F59E0B" />
                <rect x="10" y="20" width="44" height="30" rx="6" fill="#FB923C" />
                <path d="M40 30h16v10H40a5 5 0 0 1 0-10Z" fill="#EA580C" />
                <circle cx="43" cy="35" r="2.2" fill="#FEF3C7" />
                <circle cx="17" cy="46" r="10.5" fill="#10B981" />
                <path d="M17 41v10M12 46h10" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Gateway
              </span>
            </button>

            {/* 6. Deposit Requests */}
            <button
              type="button"
              onClick={() => setSection('deposits')}
              className="relative aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              {pendingDeposits > 0 && (
                <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-500 text-[#040807] text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {pendingDeposits}
                </span>
              )}
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="10" y="14" width="44" height="36" rx="7" fill="#10B981" />
                <rect x="14" y="20" width="36" height="24" rx="4" fill="#D1FAE5" />
                <path d="M32 23v14M26 32l6 6 6-6" stroke="#047857" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="48" cy="46" r="10" fill="#059669" />
                <path d="M48 41v10M43 46h10" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Deposit
              </span>
            </button>

            {/* 7. Withdraw Requests */}
            <button
              type="button"
              onClick={() => setSection('withdrawals')}
              className="relative aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              {pendingWithdrawals > 0 && (
                <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {pendingWithdrawals}
                </span>
              )}
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="10" y="9" width="28" height="46" rx="5" fill="#0EA5E9" />
                <rect x="14" y="15" width="20" height="31" rx="2" fill="#E0F2FE" />
                <circle cx="24" cy="50.5" r="1.8" fill="#E0F2FE" />
                <circle cx="42" cy="30" r="13.5" fill="#0284C7" />
                <circle cx="42" cy="30" r="10" fill="#38BDF8" />
                <path d="M42 23.5v13M38.5 27.3c0-1.5 1.5-2.3 3.5-2.3s3.5.8 3.5 2.3-1.4 2.1-3.5 2.5c-2.1.4-3.5 1-3.5 2.5s1.5 2.3 3.5 2.3 3.5-.8 3.5-2.3" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Withdraw
              </span>
            </button>

            {/* 8. Bio Requests */}
            <button
              type="button"
              onClick={() => setSection('bio_requests')}
              className="relative aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              {pendingBioRequests > 0 && (
                <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-fuchsia-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {pendingBioRequests}
                </span>
              )}
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="10" y="10" width="38" height="44" rx="7" fill="#A855F7" />
                <rect x="16" y="18" width="26" height="5" rx="2.5" fill="#F3E8FF" />
                <rect x="16" y="28" width="20" height="4" rx="2" fill="#E9D5FF" />
                <rect x="16" y="36" width="14" height="4" rx="2" fill="#E9D5FF" />
                <circle cx="45" cy="43" r="11" fill="#EC4899" />
                <path d="M45 36.5l1.9 4 4.4.6-3.2 3.1.8 4.3-3.9-2.1-3.9 2.1.8-4.3-3.2-3.1 4.4-.6 1.9-4Z" fill="#FEF08A" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Bio Requests
              </span>
            </button>

            {/* 9. Verify Badge Requests */}
            <button
              type="button"
              onClick={() => setSection('verify_requests')}
              className="relative aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              {pendingVerifyRequests > 0 && (
                <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-sky-500 text-[#040807] text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {pendingVerifyRequests}
                </span>
              )}
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <path
                  d="M32 7l6.2 5.4 8.2-.7 3.2 7.6 7.6 3.2-.7 8.2L62 32l-5.4 6.2.7 8.2-7.6 3.2-3.2 7.6-8.2-.7L32 62l-6.2-5.4-8.2.7-3.2-7.6-7.6-3.2.7-8.2L2 32l5.4-6.2-.7-8.2 7.6-3.2 3.2-7.6 8.2.7L32 7Z"
                  fill="#0EA5E9"
                />
                <path
                  d="M22.5 32.5l6.5 6.5 13-14"
                  stroke="#FFFFFF"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Verify Badge
              </span>
            </button>

            {/* Support Tickets & Live FAQ */}
            <button
              type="button"
              onClick={() => setSection('support')}
              className="relative aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              {pendingSupportTickets > 0 && (
                <span className="absolute top-2 right-2 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow-lg">
                  {pendingSupportTickets}
                </span>
              )}
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="8" y="10" width="48" height="36" rx="12" fill="#10B981" />
                <path d="M22 44l-6 10 14-8" fill="#10B981" />
                <circle cx="22" cy="28" r="3.6" fill="#FFFFFF" />
                <circle cx="32" cy="28" r="3.6" fill="#FFFFFF" />
                <circle cx="42" cy="28" r="3.6" fill="#FFFFFF" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Support FAQ
              </span>
            </button>

            {/* 7. Broadcast (Notice) */}
            <button
              type="button"
              onClick={() => setSection('alerts')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <path d="M22 39l4 13a2.5 2.5 0 0 0 4.8-1.4L27.5 39" fill="#FACC15" />
                <path d="M13 30l28-14v32L13 36v-6Z" fill="#94A3B8" />
                <path d="M38 16l6-3v38l-6-3V16Z" fill="#EF4444" />
                <path d="M11 28h7v10h-7a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z" fill="#F97316" />
                <path d="M49 24l6-4M51 32h7M49 40l6 4" stroke="#F97316" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Notice
              </span>
            </button>

            {/* 8. Theme, Banner & Support (App Settings / Versions) */}
            <button
              type="button"
              onClick={() => setSection('settings')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="11" y="11" width="19" height="19" rx="6" fill="#C084FC" />
                <rect x="34" y="11" width="19" height="19" rx="9.5" fill="#F472B6" />
                <rect x="11" y="34" width="19" height="19" rx="6" fill="#A855F7" />
                <rect x="34" y="34" width="19" height="19" rx="6" fill="#F59E0B" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                App Setup
              </span>
            </button>

            {/* 9. Guide */}
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <circle cx="32" cy="32" r="24" fill="#EF4444" />
                <path d="M27 22l16 10-16 10V22Z" fill="#FFFFFF" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Guide
              </span>
            </button>

            {/* 10. Open Web Console */}
            <a
              href="/admin/"
              target="_blank"
              rel="noopener noreferrer"
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="8" y="13" width="48" height="38" rx="7" fill="#06B6D4" />
                <rect x="12" y="23" width="40" height="24" rx="3" fill="#ECFEFF" />
                <circle cx="15" cy="18" r="2" fill="#FFFFFF" />
                <circle cx="22" cy="18" r="2" fill="#FFFFFF" />
                <circle cx="32" cy="35" r="8" stroke="#0891B2" strokeWidth="2.5" />
                <path d="M24 35h16M32 27c2.5 2.5 2.5 13.5 0 16M32 27c-2.5 2.5-2.5 13.5 0 16" stroke="#0891B2" strokeWidth="2" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Web Panel
              </span>
            </a>

            {/* 11. Download Standalone HTML */}
            <a
              href="/admin/download"
              download="index.html"
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <rect x="10" y="12" width="44" height="36" rx="8" fill="#FDA4AF" />
                <path d="M12 41l12-13 10 10 6-6 12 12v2a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4v-5Z" fill="#FB7185" />
                <circle cx="42" cy="24" r="4" fill="#FFF1F2" />
                <circle cx="45" cy="45" r="11" fill="#EC4899" />
                <path d="M45 39v10M40.5 44.5L45 49l4.5-4.5" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Get HTML
              </span>
            </a>

            {/* Free & Coin Matches */}
            <button
              type="button"
              onClick={() => setSection('free_matches')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <circle cx="32" cy="32" r="26" fill="#D1FAE5" />
                <path d="M32 14l5.2 10.6 11.7 1.7-8.4 8.2 2 11.6L32 40.6l-10.5 5.5 2-11.6-8.4-8.2 11.7-1.7L32 14Z" fill="#10B981" />
                <circle cx="32" cy="32" r="6" fill="#FDE047" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Free Match
              </span>
            </button>

            {/* Support Staff (Inbox Only) */}
            <button
              type="button"
              onClick={() => setSection('support_admins')}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <circle cx="32" cy="32" r="26" fill="#CFFAFE" />
                <path d="M18 35v-3a14 14 0 0 1 28 0v3" stroke="#0891B2" strokeWidth="5" strokeLinecap="round" />
                <rect x="14" y="33" width="8" height="14" rx="4" fill="#06B6D4" />
                <rect x="42" y="33" width="8" height="14" rx="4" fill="#06B6D4" />
                <path d="M44 47c0 4-5 6-12 6" stroke="#0891B2" strokeWidth="3.5" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-white leading-tight truncate max-w-full">
                Support Staff
              </span>
            </button>

            {/* 12. Lock Session */}
            <button
              type="button"
              onClick={() => setAdminToken(null)}
              className="aspect-square rounded-[20px] p-2.5 sm:p-4 glass-panel hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer flex flex-col items-center justify-center gap-2 text-center"
            >
              <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" fill="none" aria-hidden="true">
                <path d="M22 28v-8a10 10 0 0 1 20 0v8" stroke="#64748B" strokeWidth="5" strokeLinecap="round" />
                <rect x="14" y="27" width="36" height="27" rx="7" fill="#EF4444" />
                <circle cx="32" cy="39" r="4" fill="#FFFFFF" />
                <path d="M32 42v6" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <span className="text-[11px] sm:text-xs font-bold text-red-400 leading-tight truncate max-w-full">
                Lock
              </span>
            </button>
          </div>

          {showGuide && (
            <div className="p-5 rounded-2xl glass-panel space-y-4 text-xs text-emerald-100/80">
              <div className="flex items-center justify-between border-b border-emerald-500/20 pb-2">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 text-emerald-400" />
                  <span>Quick Admin Guide</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="text-emerald-300 font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="text-emerald-400 font-semibold mb-1">1. Users &amp; Sub-Admins</div>
                  <p className="leading-relaxed">
                    Search players by FF-XXXXXX ID, block/unban access, or create/promote Sub-Admin accounts that get full Admin Panel access on sign-in.
                  </p>
                </div>
                <div>
                  <div className="text-emerald-400 font-semibold mb-1">2. Add Matches &amp; Match Payment</div>
                  <p className="leading-relaxed">
                    Create or edit matches, set countdowns, and publish Room ID/Password in Matches. Once a match starts, send winner prizes and mark it Completed inside Match Pay.
                  </p>
                </div>
                <div>
                  <div className="text-emerald-400 font-semibold mb-1">3. Gateway &amp; 5% Referral Commission</div>
                  <p className="leading-relaxed">
                    Enable payment methods and sync TrxIDs. Only enabled channels appear in Deposit. Approved deposits credit 5% referral commission automatically.
                  </p>
                </div>
                <div>
                  <div className="text-emerald-400 font-semibold mb-1">4. App Theme, Banner &amp; Support</div>
                  <p className="leading-relaxed">
                    Switch the global app color theme, update the Arena banner photo, configure Telegram support, and manage the Welcome Popup live.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl glass-panel">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="min-h-[40px] px-3 py-1.5 rounded-xl glass-subpanel text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer hover:brightness-110 transition-all shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
            {sectionTitleMap[section]}
          </h2>
          <button
            type="button"
            onClick={() => setAdminToken(null)}
            className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0 inline-flex items-center gap-1"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
        </div>
      )}

      {section === 'users' && (
        <AdminUsersSection players={players} allTransactions={allTransactions} initialUid={historyUid} />
      )}

      {section === 'admins' && (
        <AdminSubAdminsSection
          currentProfile={currentProfile}
          isPrimarySuperAdmin={isPrimarySuperAdmin}
          players={players}
        />
      )}

      {section === 'support_admins' && (
        <AdminSupportAdminsSection currentProfile={currentProfile} />
      )}

      {section === 'free_matches' && (
        <AdminFreeMatchesSection
          currentProfile={currentProfile}
          tournaments={tournaments}
          appConfig={appConfig}
        />
      )}

      {section === 'matches' && (
        <AdminMatchesSection
          adminUid={currentProfile.uid}
          adminToken={adminToken}
          tournaments={tournaments}
          appConfig={appConfig}
          nowMs={nowMs}
          onOpenMatchPayment={() => setSection('match_payouts')}
        />
      )}

      {section === 'match_payouts' && (
        <AdminMatchPaymentSection
          tournaments={tournaments}
          players={players}
          appConfig={appConfig}
          nowMs={nowMs}
        />
      )}

      {section === 'promo_requests' && <AdminPromoSection />}
      {section === 'match_rules' && <AdminMatchRulesSection appConfig={appConfig} />}

      {section === 'gateway' && (
        <AdminGatewaySection
          paymentMethods={paymentMethods}
          adminToken={adminToken}
          currentProfile={currentProfile}
        />
      )}

      {section === 'deposits' && (
        <AdminFinanceSection
          transactions={allTransactions}
          players={players}
          lockedType="deposit"
        />
      )}

      {section === 'withdrawals' && (
        <AdminFinanceSection
          transactions={allTransactions}
          players={players}
          lockedType="withdrawal"
          onOpenHistory={(uid) => { setHistoryUid(uid); setSection('users'); }}
        />
      )}

      {section === 'bio_requests' && (
        <AdminBioRequestsSection bioRequests={bioRequests} players={players} />
      )}

      {section === 'verify_requests' && (
        <AdminVerifyRequestsSection
          verificationRequests={verificationRequests}
          appConfig={appConfig}
        />
      )}

      {section === 'support' && (
        <AdminSupportSection
          adminProfile={currentProfile}
          appConfig={appConfig}
          tickets={supportTickets}
        />
      )}

      {section === 'alerts' && <AdminAlertsSection players={players} />}

      {section === 'settings' && (
        <AdminSettingsSection
          appConfig={appConfig}
          adminToken={adminToken}
          onPreviewWelcomePopup={onPreviewWelcomePopup}
          onPreviewUpdateScreen={onPreviewUpdateScreen}
          onPreviewMaintenanceScreen={onPreviewMaintenanceScreen}
          onPreviewSplashScreen={onPreviewSplashScreen}
        />
      )}
    </div>
  );
}

function AdminUsersSection({
  players,
  allTransactions,
  initialUid,
}: {
  players: UserProfile[];
  allTransactions: TransactionRecord[];
  initialUid?: string | null;
}) {
  const [searchUid, setSearchUid] = useState('');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [banReason, setBanReason] = useState('');
  const [balanceMode, setBalanceMode] = useState<'add' | 'deduct' | 'set'>('add');
  const [balanceAmount, setBalanceAmount] = useState('');
  const [balanceNote, setBalanceNote] = useState('');
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!initialUid) return;
    const target = players.find((pl) => pl.uid === initialUid);
    if (target) { setSearchUid(target.playerCode); setSelectedUid(target.uid); }
  }, [initialUid, players]);

  const hasQuery = searchUid.trim().length > 0;

  const filtered = useMemo(() => {
    const q = searchUid.trim().toLowerCase();
    if (!q) return [];
    return players.filter(
      (p) =>
        p.playerCode.toLowerCase().includes(q) ||
        p.uid.toLowerCase().includes(q) ||
        p.displayName.toLowerCase().includes(q) ||
        (p.ffIgn || '').toLowerCase().includes(q) ||
        (p.ffUid || '').toLowerCase().includes(q)
    );
  }, [players, searchUid]);

  const inspectedUser = useMemo(() => {
    if (!hasQuery) return null;
    if (selectedUid) {
      const match = filtered.find((p) => p.uid === selectedUid);
      if (match) return match;
    }
    return filtered[0] || null;
  }, [hasQuery, filtered, selectedUid]);

  useEffect(() => {
    if (!inspectedUser) {
      setBanReason('');
      return;
    }
    setBanReason(inspectedUser.isBlocked ? inspectedUser.blockReason || '' : '');
    setBalanceAmount('');
    setBalanceNote('');
    setActionFeedback(null);
  }, [inspectedUser?.uid]);

  const userTransactions = useMemo(() => {
    if (!inspectedUser) return [];
    return allTransactions.filter((t) => t.uid === inspectedUser.uid).slice(0, 60);
  }, [allTransactions, inspectedUser]);

  const previewNewBalance = useMemo(() => {
    if (!inspectedUser) return null;
    const raw = Number(balanceAmount);
    if (!Number.isFinite(raw) || balanceAmount.trim() === '') return null;
    const rounded = Math.round(raw * 100) / 100;
    if (rounded < 0) return null;
    const current = Number(inspectedUser.walletBalance || 0);
    if (balanceMode === 'add') return Math.round((current + rounded) * 100) / 100;
    if (balanceMode === 'deduct') return Math.round((current - rounded) * 100) / 100;
    return rounded;
  }, [inspectedUser, balanceAmount, balanceMode]);

  const handleUpdateBalance = async (target: UserProfile) => {
    setActionFeedback(null);
    const current = Number(target.walletBalance || 0);
    const parsed = Number(balanceAmount);
    if (!Number.isFinite(parsed) || balanceAmount.trim() === '' || parsed < 0) {
      setActionFeedback({ type: 'err', text: 'সঠিক টাকার পরিমাণ লিখুন।' });
      return;
    }
    const amt = Math.round(parsed * 100) / 100;
    const nextBalance =
      balanceMode === 'add'
        ? Math.round((current + amt) * 100) / 100
        : balanceMode === 'deduct'
          ? Math.round((current - amt) * 100) / 100
          : amt;

    if (nextBalance < 0) {
      setActionFeedback({ type: 'err', text: 'ব্যালেন্স ০ এর নিচে নামতে পারবে না।' });
      return;
    }
    if (nextBalance > 10000000) {
      setActionFeedback({ type: 'err', text: 'সর্বোচ্চ সীমা ৳১,০০,০০,০০০।' });
      return;
    }
    const delta = Math.round((nextBalance - current) * 100) / 100;
    if (delta === 0) {
      setActionFeedback({ type: 'err', text: 'ব্যালেন্সে কোনো পরিবর্তন নেই।' });
      return;
    }

    setBusy(true);
    try {
      const txId = generateSafeId('adm');
      const notifId = generateSafeId('notif');
      const cleanNote = (
        balanceNote.trim() ||
        (delta > 0 ? 'Admin wallet credit adjustment' : 'Admin wallet debit adjustment')
      ).slice(0, 200);
      const safeCode =
        (target.playerCode || 'FF-0000')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, '')
          .slice(0, 20) || 'FF-0000';
      const safeName = (target.displayName || 'Player').trim().slice(0, 50) || 'Player';

      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        walletBalance: nextBalance,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'transactions', txId), {
        id: txId,
        uid: target.uid,
        playerCode: safeCode,
        accountName: safeName,
        type: delta > 0 ? 'deposit' : 'withdrawal',
        amount: Math.min(1000000, Math.abs(delta)),
        method: 'admin_payout',
        trxReference: delta > 0 ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT',
        status: 'approved',
        adminNote: cleanNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: target.uid,
        title: (delta > 0 ? 'Wallet Credited' : 'Wallet Adjusted').slice(0, 80),
        body: (
          delta > 0
            ? `Admin added ৳${Math.abs(delta).toLocaleString()} to your wallet. Note: ${cleanNote}`
            : `Admin deducted ৳${Math.abs(delta).toLocaleString()} from your wallet. Note: ${cleanNote}`
        ).slice(0, 300),
        category: 'finance',
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setBalanceAmount('');
      setBalanceNote('');
      setActionFeedback({
        type: 'ok',
        text: `ব্যালেন্স আপডেট হয়েছে: ৳${current.toLocaleString()} → ৳${nextBalance.toLocaleString()}`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ব্যালেন্স আপডেট করা যায়নি।',
      });
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBlock = async (target: UserProfile) => {
    setActionFeedback(null);
    const nextBlocked = !target.isBlocked;
    const finalReason = banReason.trim() || 'Rule violation / Suspicious activity';
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        isBlocked: nextBlocked,
        blockReason: nextBlocked ? finalReason.slice(0, 200) : '',
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: target.uid,
        title: (nextBlocked ? 'Account Suspended' : 'Account Reinstated').slice(0, 80),
        body: (nextBlocked
          ? `Your account was blocked: ${finalReason}`
          : 'Your operator access has been restored by the administrator.'
        ).slice(0, 300),
        category: 'security',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setActionFeedback({
        type: 'ok',
        text: nextBlocked
          ? `প্লেয়ারকে Ban করা হয়েছে (${finalReason})।`
          : 'প্লেয়ারের অ্যাকাউন্ট Unblock করা হয়েছে।',
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'স্ট্যাটাস আপডেট করা যায়নি।',
      });
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 rounded-2xl glass-panel overflow-hidden flex flex-col">
        <div className="p-4 border-b border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-emerald-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchUid}
              onChange={(e) => {
                setSearchUid(e.target.value);
                if (!e.target.value.trim()) setSelectedUid(null);
              }}
              placeholder="Search Player ID (FF-XXXXXX), Name, IGN, or UID..."
              className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-emerald-400"
            />
          </div>
          {hasQuery && (
            <span className="text-xs text-emerald-200/70 tabular-nums shrink-0">
              {filtered.length} Match{filtered.length === 1 ? '' : 'es'}
            </span>
          )}
        </div>

        {!hasQuery ? (
          <div className="p-10 text-center space-y-3 my-auto">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 flex items-center justify-center mx-auto">
              <Search className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-bold text-white">Search a Player to Inspect</div>
              <p className="text-xs text-emerald-200/60 max-w-sm mx-auto leading-relaxed">
                আগে থেকে কোনো প্লেয়ারের আইডি দেখানো হয় না। উপরে Player ID (FF-XXXXXX), নাম, IGN বা
                UID লিখে সার্চ করুন।
              </p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2 my-auto">
            <Users className="w-8 h-8 text-emerald-300/35 mx-auto" />
            <div className="text-xs font-semibold text-white">কোনো প্লেয়ার পাওয়া যায়নি</div>
            <p className="text-[11px] text-emerald-200/55">
              &ldquo;{searchUid.trim()}&rdquo; দিয়ে কোনো ম্যাচিং প্লেয়ার নেই।
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Unique ID</th>
                  <th className="py-2.5 px-3 font-medium">Name / IGN</th>
                  <th className="py-2.5 px-3 font-medium text-right">Balance</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-500/15">
                {filtered.map((user) => (
                  <tr
                    key={user.uid}
                    onClick={() => setSelectedUid(user.uid)}
                    className={`cursor-pointer transition-colors ${
                      inspectedUser?.uid === user.uid
                        ? 'bg-emerald-500/20'
                        : 'hover:bg-emerald-500/10'
                    }`}
                  >
                    <td className="py-2.5 px-3 tabular-nums font-semibold text-emerald-400">
                      {user.playerCode}
                    </td>
                    <td className="py-1.5 px-2.5">
                      <div className="text-white font-medium">{user.displayName}</div>
                      <div className="text-[11px] text-emerald-200/55">
                        IGN: {user.ffIgn || '—'} · UID: {user.uid.slice(0, 8)}...
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-white font-semibold">
                      ৳{Number(user.walletBalance || 0).toLocaleString()}
                    </td>
                    <td className="py-1.5 px-2.5">
                      {user.isBlocked ? (
                        <span className="text-red-400 font-semibold">Banned</span>
                      ) : (
                        <span className="text-emerald-400">Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="lg:col-span-5 rounded-2xl glass-panel p-5 space-y-5">
        {inspectedUser ? (
          <>
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-emerald-500/20">
              <div className="space-y-1 min-w-0">
                <div className="text-xs text-emerald-400 font-semibold tabular-nums">
                  {inspectedUser.playerCode}
                </div>
                <h3 className="text-base font-bold text-white truncate">
                  {inspectedUser.displayName}
                </h3>
                <div className="text-[11px] text-emerald-200/60 break-all">
                  Firebase UID: {inspectedUser.uid}
                </div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  inspectedUser.isBlocked ? 'text-red-400' : 'text-emerald-400'
                }`}
              >
                {inspectedUser.isBlocked ? 'Banned' : 'Active'}
              </span>
            </div>

            {actionFeedback && (
              <div
                className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                  actionFeedback.type === 'ok'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : 'bg-red-950/60 border-red-500/40 text-red-200'
                }`}
              >
                {actionFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                )}
                <span>{actionFeedback.text}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg glass-subpanel">
                <div className="text-emerald-200/55">Wallet Balance</div>
                <div className="text-white font-bold tabular-nums mt-0.5 text-sm">
                  ৳{Number(inspectedUser.walletBalance || 0).toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-lg glass-subpanel">
                <div className="text-emerald-200/55">Total Earned</div>
                <div className="text-emerald-400 font-bold tabular-nums mt-0.5 text-sm">
                  ৳{Number(inspectedUser.totalEarned || 0).toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-lg glass-subpanel">
                <div className="text-emerald-200/55">FF IGN / UID</div>
                <div className="text-white font-medium mt-0.5 truncate">
                  {inspectedUser.ffIgn || '—'} / {inspectedUser.ffUid || '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg glass-subpanel">
                <div className="text-emerald-200/55">Stats (M/W/K)</div>
                <div className="text-white font-medium tabular-nums mt-0.5">
                  {inspectedUser.matchesPlayed} / {inspectedUser.wins} / {inspectedUser.kills}
                </div>
              </div>
            </div>

            {inspectedUser.isBlocked && inspectedUser.blockReason && (
              <div className="p-3 rounded-lg bg-red-950/45 border border-red-500/35 text-xs text-red-200">
                <span className="font-semibold text-red-300">Current Ban Reason:</span>{' '}
                {inspectedUser.blockReason}
              </div>
            )}

            {/* Balance Update Section */}
            <div className="space-y-3 pt-3 border-t border-emerald-500/20">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Wallet className="w-4 h-4 text-emerald-400" />
                <span>Update Wallet Balance</span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-[#040807]/85 p-1 rounded-lg border border-emerald-500/20">
                {(
                  [
                    { id: 'add', label: 'Add (+)' },
                    { id: 'deduct', label: 'Deduct (−)' },
                    { id: 'set', label: 'Set (=)' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setBalanceMode(mode.id)}
                    className={`py-2 px-2 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                      balanceMode === mode.id
                        ? mode.id === 'deduct'
                          ? 'bg-red-500 text-white'
                          : 'bg-emerald-500 text-[#040807]'
                        : 'text-emerald-200/70 hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={balanceAmount}
                  onChange={(e) => setBalanceAmount(e.target.value)}
                  placeholder="Amount (৳)"
                  className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-400"
                />
                <input
                  type="text"
                  maxLength={160}
                  value={balanceNote}
                  onChange={(e) => setBalanceNote(e.target.value)}
                  placeholder="Reason / Note (optional)"
                  className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
              </div>

              {previewNewBalance !== null && (
                <div className="flex items-center justify-between text-[11px] px-3 py-1.5 rounded-lg bg-[#040807]/70 border border-white/10">
                  <span className="text-emerald-200/70">Balance Preview</span>
                  <span
                    className={`font-bold tabular-nums ${
                      previewNewBalance < 0 ? 'text-red-400' : 'text-emerald-400'
                    }`}
                  >
                    ৳{Number(inspectedUser.walletBalance || 0).toLocaleString()} → ৳
                    {previewNewBalance.toLocaleString()}
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={busy || balanceAmount.trim() === ''}
                onClick={() => void handleUpdateBalance(inspectedUser)}
                className="w-full min-h-[42px] py-2 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#040807] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
              >
                <Wallet className="w-4 h-4" />
                <span>Apply Balance Update</span>
              </button>
            </div>

            {/* Ban / Unban Section */}
            <div className="space-y-3 pt-3 border-t border-emerald-500/20">
              <label className="block space-y-1">
                <span className="text-xs text-emerald-100/85 font-semibold">
                  Block / Ban Reason (কি কারণে ban করা হচ্ছে)
                </span>
                <input
                  type="text"
                  maxLength={180}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="e.g. Fake TrxID / Hacking / Rule violation..."
                  className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleBlock(inspectedUser)}
                className={`w-full min-h-[44px] py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50 ${
                  inspectedUser.isBlocked
                    ? 'bg-emerald-500 text-[#040807] hover:bg-emerald-400'
                    : 'bg-red-600 text-white hover:bg-red-500'
                }`}
              >
                {inspectedUser.isBlocked ? (
                  <>
                    <Unlock className="w-4 h-4" />
                    <span>Unblock User Access</span>
                  </>
                ) : (
                  <>
                    <Ban className="w-4 h-4" />
                    <span>Block & Ban User</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-3 pt-3 border-t border-sky-400/25" id="user-history">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <History className="w-4 h-4 text-sky-300" />
                <span>User History — কোথা থেকে পেয়েছে, কোথায় খরচ</span>
              </div>
              {(() => {
                const earned = userTransactions.filter((t) => ['win_payout','promo_reward','referral_commission','deposit','refund'].includes(t.type) && t.status === 'approved').reduce((a, t) => a + t.amount, 0);
                const spent = userTransactions.filter((t) => t.type === 'entry_fee').reduce((a, t) => a + t.amount, 0);
                const withdrawn = userTransactions.filter((t) => t.type === 'withdrawal' && t.status === 'approved').reduce((a, t) => a + t.amount, 0);
                return (
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30"><div className="text-[10px] text-emerald-200/70">মোট পেয়েছে</div><div className="text-emerald-300 font-black tabular-nums">৳{earned.toLocaleString()}</div></div>
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30"><div className="text-[10px] text-amber-200/70">Match Join খরচ</div><div className="text-amber-300 font-black tabular-nums">৳{spent.toLocaleString()}</div></div>
                    <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30"><div className="text-[10px] text-sky-200/70">Withdrawal</div><div className="text-sky-300 font-black tabular-nums">৳{withdrawn.toLocaleString()}</div></div>
                  </div>
                );
              })()}
              {userTransactions.length === 0 ? (
                <div className="text-xs text-sky-200/60">No transactions yet.</div>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {userTransactions.map((tx) => {
                    const meta: Record<string, { label: string; plus: boolean; cls: string }> = {
                      win_payout: { label: '🏆 Match Win Prize', plus: true, cls: 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10' },
                      promo_reward: { label: '📣 Promote & Earn Reward', plus: true, cls: 'text-sky-300 border-sky-400/30 bg-sky-500/10' },
                      referral_commission: { label: '👥 Referral Commission', plus: true, cls: 'text-violet-300 border-violet-400/30 bg-violet-500/10' },
                      deposit: { label: '⬇ Deposit', plus: true, cls: 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10' },
                      refund: { label: '↩ Refund', plus: true, cls: 'text-teal-300 border-teal-400/30 bg-teal-500/10' },
                      entry_fee: { label: '🎮 Match Join Entry Fee', plus: false, cls: 'text-amber-300 border-amber-400/30 bg-amber-500/10' },
                      withdrawal: { label: '⬆ Withdrawal', plus: false, cls: 'text-rose-300 border-rose-400/30 bg-rose-500/10' },
                    };
                    const m = meta[tx.type] || { label: tx.type, plus: true, cls: 'text-white border-white/20 bg-white/5' };
                    const when = toTsMillis(tx.createdAt);
                    return (
                      <div key={tx.id} className={`p-3 rounded-2xl border ${m.cls}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold">{m.label}</span>
                          <span className="font-black tabular-nums">{m.plus ? '+' : '−'}৳{tx.amount.toLocaleString()}</span>
                        </div>
                        <div className="mt-1 text-[10px] opacity-75 flex flex-wrap gap-x-2">
                          <span className="uppercase">{tx.method}</span>
                          <span>· {tx.status}</span>
                          {when > 0 && <span>· {new Date(when).toLocaleString()}</span>}
                          {tx.tournamentId && <span>· Match: {tx.tournamentId.slice(0, 14)}</span>}
                          {tx.accountNumber && <span>· {tx.accountNumber}</span>}
                        </div>
                        {tx.adminNote && <div className="mt-0.5 text-[10px] opacity-60">{tx.adminNote}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="py-12 text-center space-y-2 text-xs text-emerald-200/65">
            <Search className="w-6 h-6 text-emerald-400/50 mx-auto" />
            <div>প্লেয়ারের তথ্য, ব্যালেন্স আপডেট ও ব্যান কন্ট্রোল দেখতে আগে সার্চ করুন।</div>
          </div>
        )}
      </div>
    </div>
  );
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function addMinutesIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}


function AdminMatchRulesSection({ appConfig }: { appConfig: AppConfig }) {
  const saved = useMemo(() => sanitizeDefaultMatchRules(appConfig.defaultMatchRules), [appConfig.defaultMatchRules]);
  const [sub, setSub] = useState<TournamentSubMode>('br_solo');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setText(saved[sub] || ''); }, [sub, saved]);
  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const next: Partial<Record<TournamentSubMode, string>> = { ...saved };
      const cleaned = text.trim().slice(0, 1000);
      if (cleaned) next[sub] = cleaned; else delete next[sub];
      const ref = doc(db, 'appSettings', 'public');
      const snap = await getDoc(ref);
      if (snap.exists()) await updateDoc(ref, { defaultMatchRules: next, updatedAt: serverTimestamp() });
      else await setDoc(ref, { ...DEFAULT_APP_CONFIG, defaultMatchRules: next, updatedAt: serverTimestamp() });
      setMsg(`Saved rules for ${SUB_MODE_META[sub].label}. Add Match e auto bosbe.`);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Save failed'); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <div className="glass-panel rounded-2xl p-4">
        <h3 className="text-white font-extrabold">Match Rules</h3>
        <p className="text-xs text-slate-300 mt-1">12 mode er default rules save/edit kro. Match add korle oi mode er rules auto bosbe. Saved: {Object.keys(saved).length}/12</p>
        <div className="flex flex-wrap gap-1.5 mt-3">
          {(Object.keys(SUB_MODE_META) as TournamentSubMode[]).map((k) => (
            <button key={k} type="button" onClick={() => setSub(k)} className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold ${sub === k ? 'bg-emerald-500 text-white' : 'bg-white/10 text-slate-200'}`}>{SUB_MODE_META[k].label}{saved[k] ? ' ✓' : ''}</button>
          ))}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={1000} placeholder={`${SUB_MODE_META[sub].label} rules likho...`} className="w-full mt-3 px-3 py-2 rounded-xl bg-black/40 border border-emerald-500/30 text-white text-sm" />
        {msg && <p className="text-xs text-emerald-300 mt-2">{msg}</p>}
        <button type="button" disabled={busy} onClick={() => void save()} className="w-full mt-3 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-extrabold disabled:opacity-50">{busy ? 'Saving...' : `Save ${SUB_MODE_META[sub].label} Rules`}</button>
      </div>
    </div>
  );
}

function AdminMatchesSection({
  adminUid,
  adminToken,
  tournaments,
  appConfig,
  nowMs,
  onOpenMatchPayment,
}: {
  adminUid: string;
  adminToken: string;
  tournaments: Tournament[];
  appConfig: AppConfig;
  nowMs: number;
  onOpenMatchPayment: () => void;
}) {
  const savedDefaultRules = useMemo(
    () => sanitizeDefaultMatchRules(appConfig.defaultMatchRules),
    [appConfig.defaultMatchRules]
  );
  const savedRulesCount = Object.keys(savedDefaultRules).length;
  const [ruleEditorOpen, setRuleEditorOpen] = useState(false);
  const [ruleEditorSubMode, setRuleEditorSubMode] = useState<TournamentSubMode>('br_solo');
  const [ruleEditorText, setRuleEditorText] = useState(
    () => savedDefaultRules.br_solo || DEFAULT_FALLBACK_MATCH_RULES
  );
  const [savingDefaultRule, setSavingDefaultRule] = useState(false);

  const [title, setTitle] = useState('');
  const [subMode, setSubMode] = useState<TournamentSubMode>('br_solo');
  const [mode, setMode] = useState<TournamentMode>('br_solo');
  const [pov, setPov] = useState<POVType>('TPP');
  const [matchNumber, setMatchNumber] = useState('');
  const nextAutoMatchNumber = useMemo(() => {
    let max = 0;
    for (const t of tournaments) {
      if ((t.subMode || t.mode) !== subMode) continue;
      const n = parseInt(String(t.matchNumber || '').replace(/[^0-9]/g, ''), 10);
      if (!Number.isNaN(n) && n > max) max = n;
    }
    return `#${max + 1}`;
  }, [tournaments, subMode]);
  useEffect(() => { setMatchNumber(nextAutoMatchNumber); }, [nextAutoMatchNumber]);
  const [mapName, setMapName] = useState('Bermuda');
  const [imageUrl, setImageUrl] = useState(SUB_MODE_META.br_solo.imageUrl);
  const [entryFee, setEntryFee] = useState('20');
  const [prizePool, setPrizePool] = useState('800');
  const [perKillPrize, setPerKillPrize] = useState('10');
  const [coinsPerKill, setCoinsPerKill] = useState(() =>
    String(appConfig.coinsPerKillDefault ?? 1)
  );
  const [prize1st, setPrize1st] = useState('90');
  const [prize2nd, setPrize2nd] = useState('70');
  const [prize3rd, setPrize3rd] = useState('40');
  const [prize4th, setPrize4th] = useState('30');
  const [prize5th, setPrize5th] = useState('20');
  const [maxSlots, setMaxSlots] = useState('48');
  const [scheduledAt, setScheduledAt] = useState('Countdown Match');
  const [startsAtIso, setStartsAtIso] = useState(() => addMinutesIso(90));
  const [createDelayHrs, setCreateDelayHrs] = useState('1');
  const [createDelayMins, setCreateDelayMins] = useState('30');
  const [rulesText, setRulesText] = useState(
    () => savedDefaultRules.br_solo || DEFAULT_FALLBACK_MATCH_RULES
  );
  const [creating, setCreating] = useState(false);
  const [uploadingCover, setUploadingCover] = useState<'create' | 'edit' | null>(null);

  useEffect(() => {
    setRuleEditorText(savedDefaultRules[ruleEditorSubMode] || '');
  }, [ruleEditorSubMode, savedDefaultRules]);

  const persistDefaultMatchRule = async (
    targetSubMode: TournamentSubMode,
    text: string
  ) => {
    setSavingDefaultRule(true);
    setStatusError(null);
    setStatusFeedback(null);
    try {
      const nextMap: Partial<Record<TournamentSubMode, string>> = {
        ...savedDefaultRules,
      };
      const cleaned = text.trim().slice(0, 1000);
      if (cleaned) {
        nextMap[targetSubMode] = cleaned;
      } else {
        delete nextMap[targetSubMode];
      }
      const cfgRef = doc(db, 'appSettings', 'public');
      const existingSnap = await getDoc(cfgRef);
      if (existingSnap.exists()) {
        await updateDoc(cfgRef, {
          defaultMatchRules: nextMap,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(cfgRef, {
          ...DEFAULT_APP_CONFIG,
          defaultMatchRules: nextMap,
          updatedAt: serverTimestamp(),
        });
      }
      if (targetSubMode === subMode && cleaned) {
        setRulesText(cleaned);
      }
      setStatusFeedback(
        cleaned
          ? `Saved default rules for ${SUB_MODE_META[targetSubMode].label}. Future matches of this mode will auto-fill these rules.`
          : `Cleared saved default rules for ${SUB_MODE_META[targetSubMode].label}.`
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to save default rules.');
      handleFirestoreError(err, OperationType.WRITE, 'appSettings/public');
    } finally {
      setSavingDefaultRule(false);
    }
  };

  const [matchSearch, setMatchSearch] = useState('');
  const [matchStatusFilter, setMatchStatusFilter] = useState<'all' | 'room' | 'payment' | 'done'>('all');
  const isRoomPending = (t: Tournament) => t.status === 'upcoming'; // room publish flips status to live
  const isPaymentPending = (t: Tournament) => t.status === 'live' || (t.status === 'upcoming' && !!t.startsAtIso && Date.parse(t.startsAtIso) <= nowMs);
  const demoCounts = useMemo(() => ({
    all: tournaments.length,
    room: tournaments.filter(isRoomPending).length,
    payment: tournaments.filter(isPaymentPending).length,
    done: tournaments.filter((t) => t.status === 'completed' || t.status === 'cancelled').length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [tournaments, nowMs]);

  const filteredMatches = useMemo(() => {
    const q = matchSearch.trim().toLowerCase();
    return [...tournaments]
      .sort((a, b) => String(a.startsAtIso || '9999').localeCompare(String(b.startsAtIso || '9999')))
      .filter((t) => {
        if (matchStatusFilter === 'room' && !isRoomPending(t)) return false;
        if (matchStatusFilter === 'payment' && !isPaymentPending(t)) return false;
        if (matchStatusFilter === 'done' && t.status !== 'completed' && t.status !== 'cancelled') return false;
        if (!q) return true;
        return [t.title, t.mapName, t.matchNumber, t.id]
          .some((f) => String(f || '').toLowerCase().includes(q));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournaments, matchSearch, matchStatusFilter, nowMs]);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(
    tournaments[0]?.id || null
  );
  const selectedMatch = useMemo(
    () =>
      filteredMatches.find((t) => t.id === selectedMatchId) ||
      tournaments.find((t) => t.id === selectedMatchId) ||
      filteredMatches[0] ||
      tournaments[0] ||
      null,
    [filteredMatches, tournaments, selectedMatchId]
  );

  // Edit existing/default match state
  const [editTitle, setEditTitle] = useState('');
  const [editSubMode, setEditSubMode] = useState<TournamentSubMode>('br_solo');
  const [editPov, setEditPov] = useState<POVType>('TPP');
  const [editMatchNumber, setEditMatchNumber] = useState('');
  const [editMapName, setEditMapName] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editMaxSlots, setEditMaxSlots] = useState('48');
  const [editEntryFee, setEditEntryFee] = useState('0');
  const [editPrizePool, setEditPrizePool] = useState('0');
  const [editPerKillPrize, setEditPerKillPrize] = useState('0');
  const [editPrize1st, setEditPrize1st] = useState('');
  const [editPrize2nd, setEditPrize2nd] = useState('');
  const [editPrize3rd, setEditPrize3rd] = useState('');
  const [editPrize4th, setEditPrize4th] = useState('');
  const [editPrize5th, setEditPrize5th] = useState('');
  const [editScheduledAt, setEditScheduledAt] = useState('');
  const [editStartsAtIso, setEditStartsAtIso] = useState('');
  const [editRulesText, setEditRulesText] = useState('');
  const [savingMatchDetails, setSavingMatchDetails] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingMatch, setDeletingMatch] = useState(false);

  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [roomIdInput, setRoomIdInput] = useState('');
  const [roomPassInput, setRoomPassInput] = useState('');
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDeleteOpen(false);
    setStatusError(null);
    if (!selectedMatch) return;
    setEditTitle(selectedMatch.title || '');
    setEditSubMode(resolveTournamentSubMode(selectedMatch));
    setEditPov(selectedMatch.pov || 'TPP');
    setEditMatchNumber(selectedMatch.matchNumber || '');
    setEditMapName(selectedMatch.mapName || '');
    setEditImageUrl(selectedMatch.imageUrl || SUB_MODE_META[resolveTournamentSubMode(selectedMatch)].imageUrl);
    setEditMaxSlots(String(selectedMatch.maxSlots ?? 48));
    setEditEntryFee(String(selectedMatch.entryFee ?? 0));
    setEditPrizePool(String(selectedMatch.prizePool ?? 0));
    setEditPerKillPrize(String(selectedMatch.perKillPrize ?? 0));
    setEditPrize1st(selectedMatch.prize1st || '');
    setEditPrize2nd(selectedMatch.prize2nd || '');
    setEditPrize3rd(selectedMatch.prize3rd || '');
    setEditPrize4th(selectedMatch.prize4th || '');
    setEditPrize5th(selectedMatch.prize5th || '');
    setEditScheduledAt(selectedMatch.scheduledAt || 'Countdown Match');
    setEditStartsAtIso(selectedMatch.startsAtIso || '');
    setEditRulesText(selectedMatch.rulesText || '');
  }, [
    selectedMatch?.id,
    selectedMatch?.title,
    selectedMatch?.subMode,
    selectedMatch?.pov,
    selectedMatch?.matchNumber,
    selectedMatch?.mapName,
    selectedMatch?.imageUrl,
    selectedMatch?.maxSlots,
    selectedMatch?.entryFee,
    selectedMatch?.prizePool,
    selectedMatch?.perKillPrize,
    selectedMatch?.prize1st,
    selectedMatch?.prize2nd,
    selectedMatch?.prize3rd,
    selectedMatch?.prize4th,
    selectedMatch?.prize5th,
    selectedMatch?.scheduledAt,
    selectedMatch?.startsAtIso,
    selectedMatch?.rulesText,
  ]);

  useEffect(() => {
    if (!selectedMatch) {
      setRegistrations([]);
      return;
    }

    const q = query(
      collection(db, 'tournaments', selectedMatch.id, 'registrations'),
      orderBy('slotNumber', 'asc')
    );
    const unsubReg = onSnapshot(
      q,
      (snap) => {
        setRegistrations(snap.docs.map((d) => d.data() as Registration));
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `tournaments/${selectedMatch.id}/registrations`
        );
      }
    );

    const unsubSecret = onSnapshot(
      doc(db, 'tournaments', selectedMatch.id, 'secrets', 'room'),
      (snap) => {
        if (snap.exists()) {
          const s = snap.data() as TournamentRoomSecret;
          setRoomIdInput(s.roomId || '');
          setRoomPassInput(s.roomPassword || '');
        } else {
          setRoomIdInput('');
          setRoomPassInput('');
        }
      },
      () => {}
    );

    return () => {
      unsubReg();
      unsubSecret();
    };
  }, [selectedMatch?.id]);

  const handleUploadCoverFile = async (
    file: File | undefined,
    target: 'create' | 'edit'
  ) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setStatusFeedback('Only PNG, JPG, or WEBP cover images are supported.');
      return;
    }
    if (file.size > 1_500_000) {
      setStatusFeedback('Cover image must be under 1.5 MB.');
      return;
    }
    setUploadingCover(target);
    setStatusFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/upload-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setStatusFeedback(data.error || 'Cover upload failed.');
      } else {
        if (target === 'create') {
          setImageUrl(data.url);
        } else {
          setEditImageUrl(data.url);
        }
        setStatusFeedback('Match cover image uploaded. Save or Create to apply.');
      }
    } catch {
      setStatusFeedback('Unable to upload cover image.');
    } finally {
      setUploadingCover(null);
    }
  };

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    const id = generateSafeId('match');
    try {
      const batch = writeBatch(db);
      const subMeta = SUB_MODE_META[subMode];
      const safeScheduleLabel =
        scheduledAt.trim().length >= 4
          ? scheduledAt.trim().slice(0, 40)
          : 'Countdown Match';
      const docPayload: Record<string, unknown> = {
        id,
        title: title.trim().slice(0, 80),
        mode: subMeta.mode,
        subMode,
        pov,
        mapName: mapName.trim().slice(0, 40),
        entryFee: Math.max(0, Number(entryFee) || 0),
        prizePool: Math.max(0, Number(prizePool) || 0),
        perKillPrize: Math.max(0, Number(perKillPrize) || 0),
        coinsPerKill: Math.max(0, Math.min(1000, Math.round(Number(coinsPerKill) || 0))),
        maxSlots: Math.max(2, Math.min(100, Number(maxSlots) || subMeta.defaultSlots)),
        joinedCount: 0,
        status: 'upcoming',
        scheduledAt: safeScheduleLabel,
        rulesText: rulesText.trim().slice(0, 1000),
        createdBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (matchNumber.trim()) docPayload.matchNumber = matchNumber.trim().slice(0, 20);
      if (imageUrl.trim()) docPayload.imageUrl = imageUrl.trim().slice(0, 500);
      if (prize1st.trim()) docPayload.prize1st = prize1st.trim().slice(0, 40);
      if (prize2nd.trim()) docPayload.prize2nd = prize2nd.trim().slice(0, 40);
      if (prize3rd.trim()) docPayload.prize3rd = prize3rd.trim().slice(0, 40);
      if (prize4th.trim()) docPayload.prize4th = prize4th.trim().slice(0, 40);
      if (prize5th.trim()) docPayload.prize5th = prize5th.trim().slice(0, 40);
      if (startsAtIso.trim()) docPayload.startsAtIso = startsAtIso.trim().slice(0, 40);

      batch.set(doc(db, 'tournaments', id), docPayload);
      batch.set(doc(db, 'tournaments', id, 'secrets', 'room'), {
        roomId: '',
        roomPassword: '',
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: 'all',
        title: `New ${subMeta.label} Match Scheduled`.slice(0, 80),
        body: `${title.trim()} (${safeScheduleLabel}) · Prize Pool ৳${Number(prizePool) || 0}`.slice(0, 300),
        category: 'match',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setTitle('');
      setMatchNumber('');
      setSelectedMatchId(id);
      setStatusError(null);
      setStatusFeedback('New tournament created and announced to all players.');
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to create match. Check fields and try again.'
      );
      handleFirestoreError(err, OperationType.CREATE, `tournaments/${id}`);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveMatchDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMatch) return;
    setStatusFeedback(null);
    setStatusError(null);

    const safeTitle = editTitle.trim().slice(0, 80);
    const safeMap = editMapName.trim().slice(0, 40);
    if (safeTitle.length < 3) {
      setStatusError('Match title must be at least 3 characters.');
      return;
    }
    if (safeMap.length < 2) {
      setStatusError('Map name must be at least 2 characters.');
      return;
    }
    const minAllowedSlots = Math.max(2, Number(selectedMatch.joinedCount || 0));
    const safeMaxSlots = Math.max(
      minAllowedSlots,
      Math.min(100, Math.round(Number(editMaxSlots) || selectedMatch.maxSlots || 48))
    );

    setSavingMatchDetails(true);
    try {
      const subMeta = SUB_MODE_META[editSubMode];
      const safeEditSchedule =
        editScheduledAt.trim().length >= 4
          ? editScheduledAt.trim().slice(0, 40)
          : 'Countdown Match';
      await updateDoc(doc(db, 'tournaments', selectedMatch.id), {
        title: safeTitle,
        mode: subMeta.mode,
        subMode: editSubMode,
        pov: editPov,
        matchNumber: editMatchNumber.trim() ? editMatchNumber.trim().slice(0, 20) : deleteField(),
        mapName: safeMap,
        imageUrl: editImageUrl.trim() ? editImageUrl.trim().slice(0, 500) : deleteField(),
        maxSlots: safeMaxSlots,
        entryFee: Math.max(0, Math.min(100000, Number(editEntryFee) || 0)),
        prizePool: Math.max(0, Math.min(10000000, Number(editPrizePool) || 0)),
        perKillPrize: Math.max(0, Math.min(10000, Number(editPerKillPrize) || 0)),
        prize1st: editPrize1st.trim() ? editPrize1st.trim().slice(0, 40) : deleteField(),
        prize2nd: editPrize2nd.trim() ? editPrize2nd.trim().slice(0, 40) : deleteField(),
        prize3rd: editPrize3rd.trim() ? editPrize3rd.trim().slice(0, 40) : deleteField(),
        prize4th: editPrize4th.trim() ? editPrize4th.trim().slice(0, 40) : deleteField(),
        prize5th: editPrize5th.trim() ? editPrize5th.trim().slice(0, 40) : deleteField(),
        scheduledAt: safeEditSchedule,
        startsAtIso: editStartsAtIso.trim() ? editStartsAtIso.trim().slice(0, 40) : deleteField(),
        rulesText: editRulesText.trim().slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
      setStatusFeedback(`Updated details, slots, prizes, countdown, and rules for "${safeTitle}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save match changes.';
      setStatusError(
        `Edit failed (${msg}). If this is an old/legacy match document with missing fields, you can Delete it and recreate it.`
      );
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${selectedMatch.id}`);
    } finally {
      setSavingMatchDetails(false);
    }
  };

  const handleDeleteMatch = async () => {
    if (!selectedMatch) return;
    setDeletingMatch(true);
    setStatusFeedback(null);
    setStatusError(null);
    const targetId = selectedMatch.id;
    const targetTitle = selectedMatch.title;
    try {
      try {
        await deleteDoc(doc(db, 'tournaments', targetId, 'secrets', 'room'));
      } catch {
        // Room secret may not exist on legacy docs
      }
      await deleteDoc(doc(db, 'tournaments', targetId));
      setConfirmDeleteOpen(false);
      setSelectedMatchId(null);
      setStatusFeedback(`Deleted match "${targetTitle}" from App & Admin Panel.`);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Failed to delete match.'
      );
      handleFirestoreError(err, OperationType.DELETE, `tournaments/${targetId}`);
    } finally {
      setDeletingMatch(false);
    }
  };

  const handleUpdateMatchStatus = async (status: TournamentStatus) => {
    if (!selectedMatch) return;
    setStatusError(null);
    try {
      await updateDoc(doc(db, 'tournaments', selectedMatch.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      setStatusFeedback(`Match status updated to ${status.toUpperCase()}.`);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to update match status.'
      );
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${selectedMatch.id}`);
    }
  };

  const handlePublishRoomCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMatch) return;
    setStatusError(null);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'tournaments', selectedMatch.id, 'secrets', 'room'), {
        roomId: roomIdInput.trim().slice(0, 40),
        roomPassword: roomPassInput.trim().slice(0, 40),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'tournaments', selectedMatch.id), {
        status: 'live',
        updatedAt: serverTimestamp(),
      });
      for (const reg of registrations) {
        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          targetUid: reg.uid,
          title: `Room Ready: ${selectedMatch.title}`.slice(0, 80),
          body: 'Open the match lobby to view your Room ID and Password. Match is now LIVE.'.slice(0, 300),
          category: 'match',
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setStatusFeedback('Room credentials published & joined players notified.');
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to publish room credentials.'
      );
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `tournaments/${selectedMatch.id}/secrets/room`
      );
    }
  };

  const isSelectedStarted = Boolean(
    selectedMatch &&
      selectedMatch.status !== 'completed' &&
      selectedMatch.status !== 'cancelled' &&
      (selectedMatch.status === 'live' ||
        (selectedMatch.status === 'upcoming' &&
          typeof selectedMatch.startsAtIso === 'string' &&
          selectedMatch.startsAtIso.length > 0 &&
          Date.parse(selectedMatch.startsAtIso) <= nowMs))
  );

  return (
    <div className="space-y-6">
      {statusFeedback && (
        <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-300">
          {statusFeedback}
        </div>
      )}
      {statusError && (
        <div className="p-3 rounded-lg bg-red-950/60 border border-red-500/45 text-xs text-red-200">
          {statusError}
        </div>
      )}

      {/* Saved Reusable Default Match Rules Manager */}
      <div className="p-5 rounded-2xl glass-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setRuleEditorOpen((v) => !v)}
            className="flex items-center gap-2 text-sm font-bold text-white cursor-pointer"
          >
            <ScrollText className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Saved Default Match Rules</span>
            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-[10px] font-bold text-amber-300 tabular-nums">
              {savedRulesCount}/{Object.keys(SUB_MODE_META).length} saved
            </span>
          </button>
          <button
            type="button"
            onClick={() => setRuleEditorOpen((v) => !v)}
            className="px-3 py-1.5 rounded-lg glass-subpanel border border-emerald-500/25 text-[11px] font-semibold text-emerald-300 hover:text-white cursor-pointer"
          >
            {ruleEditorOpen ? 'Hide Editor' : 'Manage Saved Rules'}
          </button>
        </div>

        {ruleEditorOpen && (
          <div className="space-y-3 pt-1">
            <p className="text-[11px] text-emerald-100/75 leading-relaxed">
              Save reusable rules once per match type. When creating a new match, rules auto-fill from here — and you can still edit or override rules for any individual match.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="block space-y-1">
                <span className="text-emerald-100/80">Select Match Type / Sub-Mode</span>
                <select
                  value={ruleEditorSubMode}
                  onChange={(e) => setRuleEditorSubMode(e.target.value as TournamentSubMode)}
                  className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                >
                  {(Object.keys(SUB_MODE_META) as TournamentSubMode[]).map((key) => (
                    <option key={key} value={key}>
                      {SUB_MODE_META[key].label}
                      {savedDefaultRules[key] ? ' ✓' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sm:col-span-2 flex items-end gap-2">
                <button
                  type="button"
                  disabled={savingDefaultRule}
                  onClick={() => void persistDefaultMatchRule(ruleEditorSubMode, ruleEditorText)}
                  className="min-h-[38px] px-4 py-2 rounded-lg bg-amber-400 text-[#040807] text-xs font-extrabold hover:bg-amber-300 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {savingDefaultRule
                      ? 'Saving...'
                      : `Save Default for ${SUB_MODE_META[ruleEditorSubMode].label}`}
                  </span>
                </button>
                {savedDefaultRules[ruleEditorSubMode] && (
                  <button
                    type="button"
                    disabled={savingDefaultRule}
                    onClick={() => {
                      setRuleEditorText('');
                      void persistDefaultMatchRule(ruleEditorSubMode, '');
                    }}
                    className="min-h-[38px] px-3 py-2 rounded-lg border border-rose-500/35 text-rose-300 text-xs font-semibold hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <textarea
              rows={4}
              maxLength={1000}
              value={ruleEditorText}
              onChange={(e) => setRuleEditorText(e.target.value)}
              placeholder={`Enter reusable default rules for ${SUB_MODE_META[ruleEditorSubMode].label}...`}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white leading-relaxed focus:outline-none focus:border-emerald-400"
            />
          </div>
        )}
      </div>

      <form
        onSubmit={handleCreateMatch}
        className="p-5 rounded-2xl glass-panel space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Plus className="w-4 h-4 text-emerald-400" />
          <span>Schedule New Tournament</span>
        </div>

        <div className="text-[11px] font-black tracking-[0.18em] text-sky-300">1 · MATCH INFO</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Match Title</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Duo Time | Normal | Bermuda"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Arena Category / Sub-Mode</span>
            <select
              value={subMode}
              onChange={(e) => {
                const nextSub = e.target.value as TournamentSubMode;
                const meta = SUB_MODE_META[nextSub];
                setSubMode(nextSub);
                setMode(meta.mode);
                setMaxSlots(String(meta.defaultSlots));
                setImageUrl(meta.imageUrl);
                setRulesText(savedDefaultRules[nextSub] || DEFAULT_FALLBACK_MATCH_RULES);
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            >
              {(Object.keys(SUB_MODE_META) as TournamentSubMode[]).map((key) => (
                <option key={key} value={key}>
                  {SUB_MODE_META[key].label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">POV Mode</span>
            <select
              value={pov}
              onChange={(e) => setPov(e.target.value as POVType)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            >
              <option value="TPP">TPP</option>
              <option value="FPP">FPP</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Match # (Auto per mode)</span>
            <input
              type="text"
              maxLength={20}
              value={matchNumber}
              onChange={(e) => setMatchNumber(e.target.value)}
              placeholder="e.g. #143533"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Map</span>
            <input
              type="text"
              required
              maxLength={40}
              value={mapName}
              onChange={(e) => setMapName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Schedule Label</span>
            <input
              type="text"
              required
              maxLength={40}
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-emerald-100/80">Entry Fee (৳)</span>
              <button
                type="button"
                onClick={() => setEntryFee(entryFee === '0' ? '20' : '0')}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                  Number(entryFee) === 0
                    ? 'bg-emerald-500 text-[#040807] border-emerald-400'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                }`}
              >
                {Number(entryFee) === 0 ? 'FREE ✓' : 'Free Match (৳0)'}
              </button>
            </div>
            <input
              type="number"
              min={0}
              required
              value={entryFee}
              onChange={(e) => setEntryFee(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Total Prize Pool (৳)</span>
            <input
              type="number"
              min={0}
              required
              value={prizePool}
              onChange={(e) => setPrizePool(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Per Kill (৳)</span>
            <input
              type="number"
              min={0}
              required
              value={perKillPrize}
              onChange={(e) => setPerKillPrize(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-amber-300 flex items-center gap-1">
              <Coins className="w-3.5 h-3.5" /> Coins / Kill
            </span>
            <input
              type="number"
              min={0}
              max={1000}
              value={coinsPerKill}
              onChange={(e) => setCoinsPerKill(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-amber-400/35 text-amber-200 tabular-nums focus:outline-none focus:border-amber-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-100/80">Max Slots</span>
            <input
              type="number"
              min={2}
              max={100}
              required
              value={maxSlots}
              onChange={(e) => setMaxSlots(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <div className="text-[11px] font-black tracking-[0.18em] text-amber-300">2 · POSITION PRIZE (1st–5th)</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          <label className="block space-y-1">
            <span className="text-amber-300 font-semibold">1st Winner</span>
            <input
              type="text"
              maxLength={40}
              value={prize1st}
              onChange={(e) => setPrize1st(e.target.value)}
              placeholder="90"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-amber-400/30 text-white focus:outline-none focus:border-amber-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-cyan-300 font-semibold">2nd Position</span>
            <input
              type="text"
              maxLength={40}
              value={prize2nd}
              onChange={(e) => setPrize2nd(e.target.value)}
              placeholder="70"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-cyan-400/30 text-white focus:outline-none focus:border-cyan-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-300 font-semibold">3rd Position</span>
            <input
              type="text"
              maxLength={40}
              value={prize3rd}
              onChange={(e) => setPrize3rd(e.target.value)}
              placeholder="40"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-400/30 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sky-300 font-semibold">4th Position</span>
            <input
              type="text"
              maxLength={40}
              value={prize4th}
              onChange={(e) => setPrize4th(e.target.value)}
              placeholder="30"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-sky-400/30 text-white focus:outline-none focus:border-sky-400"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-emerald-200 font-semibold">5th Position</span>
            <input
              type="text"
              maxLength={40}
              value={prize5th}
              onChange={(e) => setPrize5th(e.target.value)}
              placeholder="20"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-400/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <div className="text-[11px] font-black tracking-[0.18em] text-sky-300">3 · SCHEDULE</div>
        <div className="space-y-2 text-xs">
          <span className="text-emerald-100/80 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            Countdown Start Time (Players see Hours / Minutes / Seconds remaining)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(startsAtIso)}
              onChange={(e) => {
                const v = e.target.value;
                setStartsAtIso(v ? new Date(v).toISOString() : '');
              }}
              className="flex-1 min-w-[190px] px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white text-xs focus:outline-none focus:border-emerald-400"
            />
            <div className="flex items-center gap-1.5 glass-subpanel px-2 py-1 rounded-lg">
              <input
                type="number"
                min={0}
                max={72}
                value={createDelayHrs}
                onChange={(e) => setCreateDelayHrs(e.target.value)}
                className="w-12 px-1.5 py-1 rounded bg-[#040807]/85 border border-emerald-500/25 text-white text-center tabular-nums"
              />
              <span className="text-[11px] text-emerald-200/70">Hr</span>
              <input
                type="number"
                min={0}
                max={59}
                value={createDelayMins}
                onChange={(e) => setCreateDelayMins(e.target.value)}
                className="w-12 px-1.5 py-1 rounded bg-[#040807]/85 border border-emerald-500/25 text-white text-center tabular-nums"
              />
              <span className="text-[11px] text-emerald-200/70">Min</span>
              <button
                type="button"
                onClick={() => {
                  const totalM =
                    Math.max(0, Number(createDelayHrs) || 0) * 60 +
                    Math.max(0, Number(createDelayMins) || 0);
                  setStartsAtIso(addMinutesIso(totalM));
                }}
                className="px-2 py-1 rounded bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-semibold text-emerald-300 hover:text-white cursor-pointer"
              >
                Apply
              </button>
            </div>
            {[
              ['+30m', 30],
              ['+1h', 60],
              ['+2h', 120],
              ['+6h', 360],
            ].map(([lbl, mins]) => (
              <button
                key={lbl as string}
                type="button"
                onClick={() => setStartsAtIso(addMinutesIso(mins as number))}
                className="px-2.5 py-2 rounded-lg glass-subpanel text-[11px] font-semibold text-emerald-300 hover:text-white cursor-pointer"
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Cover Image Picker & Upload */}
        <div className="p-3.5 rounded-xl glass-subpanel space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
              Match Cover Picture (Preset, URL, or Upload)
            </span>
            <label className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold hover:bg-emerald-500/25 cursor-pointer inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingCover === 'create' ? 'Uploading...' : 'Upload Picture'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={uploadingCover !== null}
                onChange={(e) => {
                  handleUploadCoverFile(e.target.files?.[0], 'create');
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_MATCH_COVERS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => setImageUrl(preset.url)}
                className={`flex items-center gap-2 p-1.5 pr-3 rounded-lg border transition-colors cursor-pointer ${
                  imageUrl === preset.url
                    ? 'bg-emerald-500/20 border-emerald-400 text-white'
                    : 'bg-[#040807]/70 border-emerald-500/20 text-emerald-100/75 hover:text-white'
                }`}
              >
                <img
                  src={preset.url}
                  alt={preset.label}
                  referrerPolicy="no-referrer"
                  className="w-8 h-6 rounded object-cover"
                />
                <span className="text-[11px]">{preset.label}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <img
              src={imageUrl || MODE_IMAGES[mode]}
              alt="Cover preview"
              referrerPolicy="no-referrer"
              className="w-16 h-10 rounded-lg object-cover border border-emerald-500/30 shrink-0 bg-[#040807]"
            />
            <input
              type="text"
              maxLength={500}
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="Custom cover image URL or /uploads/..."
              className="flex-1 px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <label className="flex-1 block space-y-1.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-emerald-100/80">
                Match Instructions &amp; Rules (Auto-filled from saved defaults, editable per match)
              </span>
              <span className="inline-flex items-center gap-1.5">
                {savedDefaultRules[subMode] && (
                  <button
                    type="button"
                    onClick={() => setRulesText(savedDefaultRules[subMode] || '')}
                    className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    Load Saved Default
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingDefaultRule || !rulesText.trim()}
                  onClick={() => void persistDefaultMatchRule(subMode, rulesText)}
                  className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-[10px] font-bold text-amber-300 hover:bg-amber-500/25 cursor-pointer disabled:opacity-50"
                >
                  Save as Default
                </button>
              </span>
            </div>
            <textarea
              rows={3}
              maxLength={1000}
              value={rulesText}
              onChange={(e) => setRulesText(e.target.value)}
              placeholder="Multi-line match rules (English / Bengali supported)..."
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white leading-relaxed focus:outline-none focus:border-emerald-400"
            />
          </label>
          <button
            type="submit"
            disabled={creating}
            className="min-h-[44px] px-5 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {creating ? 'Publishing...' : 'Create Tournament'}
          </button>
        </div>
      </form>

      {(() => { const next = [...tournaments].filter((t) => t.status === 'upcoming' || t.status === 'live').sort((a,b)=>String(a.startsAtIso||a.scheduledAt).localeCompare(String(b.startsAtIso||b.scheduledAt)))[0]; return next ? (
        <button type="button" onClick={() => setSelectedMatchId(next.id)} className="admin-next-match w-full text-left cursor-pointer">
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="min-w-0"><div className="text-[10px] font-black tracking-[0.22em] text-sky-200">NEXT MATCH</div>
            <div className="font-black text-base truncate">{next.title}</div>
            <div className="text-[11px] text-sky-100/80">{next.mapName} • {next.joinedCount}/{next.maxSlots} joined • Prize ৳{next.prizePool}</div>
            <div className="text-lg font-black tabular-nums text-white">{(() => { const ms = next.startsAtIso ? Date.parse(next.startsAtIso) - nowMs : NaN; if (Number.isNaN(ms)) return next.scheduledAt || ''; if (ms <= 0) return 'LIVE NOW'; const sec = Math.floor(ms/1000); return `${String(Math.floor(sec/3600)).padStart(2,'0')}:${String(Math.floor(sec%3600/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')} baki`; })()}</div></div>
            <span className="shrink-0 px-3 py-2 rounded-xl bg-white/15 border border-sky-200/50 text-[11px] font-black">{next.status === 'live' ? 'LIVE' : 'ROOM PENDING'}</span>
          </div>
        </button>) : null; })()}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 rounded-2xl glass-panel p-4 space-y-2.5 max-h-[680px] overflow-y-auto">
          <div className="text-xs font-semibold text-emerald-200/80 px-1 pb-2 border-b border-emerald-500/20 flex items-center justify-between">
            <span>All Matches ({tournaments.length})</span>
            <span className="text-[11px] text-emerald-400/80 tabular-nums">
              Showing {filteredMatches.length}
            </span>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-emerald-200/50 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={matchSearch}
              onChange={(e) => setMatchSearch(e.target.value)}
              placeholder="Search title, map, #ID..."
              className="w-full pl-8 pr-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {([['all','Sob'],['room','Room Baki'],['payment','Payment Baki'],['done','Sesh']] as const).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setMatchStatusFilter(key)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border ${matchStatusFilter === key ? 'bg-sky-500 border-sky-300 text-white shadow-[0_8px_20px_-8px_rgba(14,165,233,.9)]' : 'bg-[#020617]/80 border-sky-500/25 text-sky-100/75 hover:text-white'}`}>
                {label} ({demoCounts[key]})
              </button>
            ))}
          </div>
          {filteredMatches.length === 0 ? (
            <div className="p-4 text-center text-xs text-emerald-200/60">
              No matches match this filter.
            </div>
          ) : (
            filteredMatches.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedMatchId(t.id)}
                className={`w-full text-left p-2.5 rounded-xl border text-xs transition-all cursor-pointer ${
                  selectedMatch?.id === t.id
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                    : 'glass-subpanel text-emerald-100/80 hover:border-emerald-400/40'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 shadow-[0_0_10px_currentColor] ${t.status === 'completed' || t.status === 'cancelled' ? 'bg-slate-500 text-slate-500' : isPaymentPending(t) ? 'bg-rose-400 text-rose-400' : isRoomPending(t) ? 'bg-amber-400 text-amber-400' : 'bg-emerald-400 text-emerald-400'}`} />
                  <span className="font-semibold truncate">{t.matchNumber ? `${t.matchNumber} · ` : ''}{t.title}</span>
                </div>
                <div className="text-[11px] text-sky-100/65 mt-1 flex items-center justify-between gap-2">
                  <span className="truncate">{MODE_LABELS[t.mode] || t.mode} · {t.mapName} · {t.startsAtIso ? new Date(t.startsAtIso).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : t.scheduledAt}</span>
                  <span className="tabular-nums shrink-0">{t.joinedCount || 0}/{t.maxSlots} · ৳{t.prizePool}</span>
                </div>
                <div className="text-[10px] font-bold mt-0.5">{t.status === 'completed' ? '✅ Sesh' : isPaymentPending(t) ? '🔴 Payment Baki' : isRoomPending(t) ? '🟡 Room Baki' : '🟢 Room Published'}</div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 rounded-2xl glass-panel p-5 space-y-6">
          {selectedMatch ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-emerald-500/20">
                <div>
                  <div className="text-xs text-emerald-400 font-semibold">
                    {MODE_LABELS[selectedMatch.mode] || selectedMatch.mode} · {selectedMatch.mapName}
                  </div>
                  <h3 className="text-base font-bold text-white">{selectedMatch.title}</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 glass-subpanel rounded-xl">
                    {(['upcoming', 'live', 'completed', 'cancelled'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleUpdateMatchStatus(st)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold capitalize cursor-pointer ${
                          selectedMatch.status === st
                            ? 'bg-emerald-500 text-[#040807]'
                            : 'text-emerald-100/70 hover:text-white'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen((v) => !v)}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-[11px] font-semibold hover:bg-red-500/25 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Match</span>
                  </button>
                </div>
              </div>

              {confirmDeleteOpen && (
                <div className="p-4 rounded-xl bg-red-950/55 border border-red-500/45 space-y-2.5 text-xs">
                  <div className="font-bold text-red-200">
                    Permanently delete &ldquo;{selectedMatch.title}&rdquo;?
                  </div>
                  <p className="text-red-100/80">
                    This immediately removes the match from both the App and Admin Panel.
                    {selectedMatch.joinedCount > 0
                      ? ` (${selectedMatch.joinedCount} player(s) have joined — use Refund All in Match Payment first if you want to return their entry fees.)`
                      : ''}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingMatch}
                      onClick={handleDeleteMatch}
                      className="min-h-[34px] px-3.5 py-1.5 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-500 cursor-pointer disabled:opacity-50"
                    >
                      {deletingMatch ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingMatch}
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="min-h-[34px] px-3.5 py-1.5 rounded-lg bg-[#040807]/80 border border-emerald-500/25 text-emerald-100 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Edit Existing / Default Match Cover, 1st/2nd/3rd Prizes, Countdown & Rules */}
              <form
                onSubmit={handleSaveMatchDetails}
                className="p-4 rounded-xl glass-subpanel space-y-3 text-xs border border-emerald-500/25"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-300" />
                    Edit Match Cover Picture, 1st/2nd/3rd Prizes, Countdown & Rules
                  </span>
                  <label className="min-h-[32px] px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold hover:bg-emerald-500/25 cursor-pointer inline-flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingCover === 'edit' ? 'Uploading...' : 'Change Cover Pic'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploadingCover !== null}
                      onChange={(e) => {
                        handleUploadCoverFile(e.target.files?.[0], 'edit');
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {PRESET_MATCH_COVERS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setEditImageUrl(preset.url)}
                      className={`flex items-center gap-1.5 p-1 pr-2.5 rounded-lg border cursor-pointer ${
                        editImageUrl === preset.url
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'bg-[#040807]/70 border-emerald-500/20 text-emerald-100/70 hover:text-white'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-7 h-5 rounded object-cover"
                      />
                      <span className="text-[11px]">{preset.label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  <img
                    src={editImageUrl || MODE_IMAGES[selectedMatch.mode]}
                    alt="Selected match cover"
                    referrerPolicy="no-referrer"
                    className="w-16 h-10 rounded-lg object-cover border border-emerald-500/30 shrink-0 bg-[#040807]"
                  />
                  <input
                    type="text"
                    maxLength={500}
                    value={editImageUrl}
                    onChange={(e) => setEditImageUrl(e.target.value)}
                    placeholder="Cover image URL or /uploads/..."
                    className="flex-1 px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Title</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={80}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Sub-Mode Category</span>
                    <select
                      value={editSubMode}
                      onChange={(e) => setEditSubMode(e.target.value as TournamentSubMode)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                    >
                      {(Object.keys(SUB_MODE_META) as TournamentSubMode[]).map((key) => (
                        <option key={key} value={key}>
                          {SUB_MODE_META[key].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">POV &amp; Match #</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={editPov}
                        onChange={(e) => setEditPov(e.target.value as POVType)}
                        className="px-2 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                      >
                        <option value="TPP">TPP</option>
                        <option value="FPP">FPP</option>
                      </select>
                      <input
                        type="text"
                        maxLength={20}
                        value={editMatchNumber}
                        onChange={(e) => setEditMatchNumber(e.target.value)}
                        placeholder="#143533"
                        className="px-2 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Map</span>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={editMapName}
                      onChange={(e) => setEditMapName(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-emerald-100/75">Schedule Label</span>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={editScheduledAt}
                      onChange={(e) => setEditScheduledAt(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-amber-300 font-semibold">1st Winner</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={editPrize1st}
                      onChange={(e) => setEditPrize1st(e.target.value)}
                      placeholder="90"
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-amber-400/30 text-white focus:outline-none focus:border-amber-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-cyan-300 font-semibold">2nd Position</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={editPrize2nd}
                      onChange={(e) => setEditPrize2nd(e.target.value)}
                      placeholder="70"
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-cyan-400/30 text-white focus:outline-none focus:border-cyan-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-300 font-semibold">3rd Position</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={editPrize3rd}
                      onChange={(e) => setEditPrize3rd(e.target.value)}
                      placeholder="40"
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-400/30 text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-sky-300 font-semibold">4th Position</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={editPrize4th}
                      onChange={(e) => setEditPrize4th(e.target.value)}
                      placeholder="30"
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-sky-400/30 text-white focus:outline-none focus:border-sky-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-200 font-semibold">5th Position</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={editPrize5th}
                      onChange={(e) => setEditPrize5th(e.target.value)}
                      placeholder="20"
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-400/25 text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Entry (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={editEntryFee}
                      onChange={(e) => setEditEntryFee(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Pool (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={editPrizePool}
                      onChange={(e) => setEditPrizePool(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Kill (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={editPerKillPrize}
                      onChange={(e) => setEditPerKillPrize(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/75">Max Slots</span>
                    <input
                      type="number"
                      min={Math.max(2, selectedMatch.joinedCount || 0)}
                      max={100}
                      value={editMaxSlots}
                      onChange={(e) => setEditMaxSlots(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-emerald-100/75">Countdown Start:</span>
                  <input
                    type="datetime-local"
                    value={toDatetimeLocalValue(editStartsAtIso)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEditStartsAtIso(v ? new Date(v).toISOString() : '');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                  />
                  {[
                    ['+30m', 30],
                    ['+1h', 60],
                    ['+2h', 120],
                    ['+6h', 360],
                  ].map(([lbl, mins]) => (
                    <button
                      key={lbl as string}
                      type="button"
                      onClick={() => setEditStartsAtIso(addMinutesIso(mins as number))}
                      className="px-2 py-1.5 rounded-lg bg-[#040807]/70 border border-emerald-500/25 text-[11px] font-semibold text-emerald-300 hover:text-white cursor-pointer"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-emerald-100/80">Match Rules (Custom for this match)</span>
                    {savedDefaultRules[editSubMode] && (
                      <button
                        type="button"
                        onClick={() => setEditRulesText(savedDefaultRules[editSubMode] || '')}
                        className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Load Saved Default ({SUB_MODE_META[editSubMode].label})
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={editRulesText}
                      onChange={(e) => setEditRulesText(e.target.value)}
                      placeholder="Multi-line match rules..."
                      className="flex-1 px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white leading-relaxed focus:outline-none focus:border-emerald-400"
                    />
                    <button
                      type="submit"
                      disabled={savingMatchDetails}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingMatchDetails ? 'Saving...' : 'Save Match Changes'}</span>
                    </button>
                  </div>
                </div>
              </form>

              <form
                onSubmit={handlePublishRoomCredentials}
                className="p-4 rounded-xl glass-subpanel space-y-3"
              >
                <div className="text-sm font-black text-white">🔑 Room ID / Pass Publish</div>
                <div className="flex items-center gap-2 text-[10px] font-bold text-sky-200"><span className="px-2 py-1 rounded-full bg-sky-500/25 border border-sky-400/50">1 Room ID</span><span>→</span><span className="px-2 py-1 rounded-full bg-sky-500/25 border border-sky-400/50">2 Password</span><span>→</span><span className="px-2 py-1 rounded-full bg-emerald-500/25 border border-emerald-400/50">3 Publish</span></div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    maxLength={40}
                    value={roomIdInput}
                    onChange={(e) => setRoomIdInput(e.target.value)}
                    placeholder="Custom Room ID"
                    className="px-4 py-3.5 rounded-2xl bg-[#020617]/90 border-2 border-sky-400/50 text-lg font-black tracking-wider text-white tabular-nums focus:outline-none focus:border-sky-300 shadow-[inset_0_3px_10px_rgba(0,0,0,.7),0_0_24px_-8px_rgba(56,189,248,.9)]"
                  />
                  <input
                    type="text"
                    maxLength={40}
                    value={roomPassInput}
                    onChange={(e) => setRoomPassInput(e.target.value)}
                    placeholder="Room Password"
                    className="px-4 py-3.5 rounded-2xl bg-[#020617]/90 border-2 border-sky-400/50 text-lg font-black tracking-wider text-white focus:outline-none focus:border-sky-300 shadow-[inset_0_3px_10px_rgba(0,0,0,.7),0_0_24px_-8px_rgba(56,189,248,.9)]"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer"
                  >
                    Launch & Send Room
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-white">
                      Joined Players Roster
                    </h4>
                    <p className="text-[11px] text-emerald-200/65">
                      Prize distribution &amp; match completion are handled in the Match Payment tab once the match starts.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-emerald-200/75 tabular-nums font-semibold">
                      {registrations.length} Joined
                    </span>
                    {isSelectedStarted && (
                      <button
                        type="button"
                        onClick={onOpenMatchPayment}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg bg-amber-500 text-[#040807] text-xs font-bold hover:bg-amber-400 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Trophy className="w-3.5 h-3.5" />
                        <span>Go to Match Payment</span>
                      </button>
                    )}
                  </div>
                </div>

                {registrations.length === 0 ? (
                  <div className="p-6 rounded-xl glass-subpanel text-center text-xs text-emerald-200/65">
                    No players have joined this match yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-emerald-500/20">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Slot</th>
                          <th className="py-2.5 px-3 font-medium">Player ID / Account</th>
                          <th className="py-2.5 px-3 font-medium">FF IGN / UID</th>
                          <th className="py-2.5 px-3 font-medium text-right">Prize Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-500/15">
                        {registrations.map((reg) => (
                          <tr key={reg.uid} className="hover:bg-emerald-500/10">
                            <td className="py-2.5 px-3 font-bold text-white tabular-nums">
                              #{reg.slotNumber}
                            </td>
                            <td className="py-1.5 px-2.5">
                              <div className="text-emerald-400 font-semibold tabular-nums">
                                {reg.playerCode}
                              </div>
                              <div className="text-white break-words [overflow-wrap:anywhere]">{reg.accountName}</div>
                            </td>
                            <td className="py-1.5 px-2.5">
                              <div className="text-white font-medium break-words [overflow-wrap:anywhere]">{reg.ffIgn}</div>
                              <div className="text-[11px] text-emerald-200/60 tabular-nums">
                                UID: {reg.ffUid}
                              </div>
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              {reg.payoutCredited ? (
                                <span className="text-emerald-400 font-semibold tabular-nums">
                                  Paid ৳{reg.prizeWon}
                                </span>
                              ) : (
                                <span className="text-emerald-200/55">Pending Match End</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-emerald-200/65">
              Create a tournament above to begin managing lobbies.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function parsePrizeAmount(raw?: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function AdminMatchPaymentSection({
  tournaments,
  players,
  appConfig,
  nowMs,
}: {
  tournaments: Tournament[];
  players: UserProfile[];
  appConfig: AppConfig;
  nowMs: number;
}) {
  const startedMatches = useMemo(() => {
    return tournaments.filter((t) => {
      if (t.status === 'completed' || t.status === 'cancelled') return false;
      if (t.status === 'live') return true;
      if (t.status === 'upcoming' && t.startsAtIso) {
        const ts = Date.parse(t.startsAtIso);
        return !Number.isNaN(ts) && ts <= nowMs;
      }
      return false;
    });
  }, [tournaments, nowMs]);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(
    startedMatches[0]?.id || null
  );
  const selectedMatch = useMemo(
    () => startedMatches.find((t) => t.id === selectedMatchId) || startedMatches[0] || null,
    [startedMatches, selectedMatchId]
  );

  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [coinsRate, setCoinsRate] = useState<string>(() =>
    String(appConfig.coinsPerKillDefault ?? 1)
  );
  const [payoutEdits, setPayoutEdits] = useState<
    Record<string, { placement: string; kills: string; prizeWon: string; coins: string }>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [completingAll, setCompletingAll] = useState(false);
  const [confirmRefundOpen, setConfirmRefundOpen] = useState(false);
  const [refundingAll, setRefundingAll] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [paySearch, setPaySearch] = useState('');
  const [prizeOnly, setPrizeOnly] = useState(false);

  useEffect(() => {
    setConfirmRefundOpen(false);
    if (!selectedMatch) {
      setRegistrations([]);
      setPayoutEdits({});
      return;
    }

    const matchCoinsRate = Math.max(
      0,
      Math.round(Number(selectedMatch.coinsPerKill ?? appConfig.coinsPerKillDefault ?? 1))
    );
    setCoinsRate(String(matchCoinsRate));
    setPayoutEdits({});
    const q = query(
      collection(db, 'tournaments', selectedMatch.id, 'registrations'),
      orderBy('slotNumber', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Registration);
        setRegistrations(list);
        setPayoutEdits((prev) => {
          const next = { ...prev };
          for (const r of list) {
            if (!next[r.uid]) {
              const initCoins =
                typeof r.coinsAwarded === 'number'
                  ? r.coinsAwarded
                  : Math.max(0, Math.round((r.kills || 0) * matchCoinsRate));
              next[r.uid] = {
                placement: String(r.placement || 0),
                kills: String(r.kills || 0),
                prizeWon: String(r.prizeWon || 0),
                coins: String(initCoins),
              };
            }
          }
          return next;
        });
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `tournaments/${selectedMatch.id}/registrations`
        );
      }
    );

    return () => unsub();
  }, [selectedMatch?.id, appConfig.coinsPerKillDefault]);

  const handleAutoCalcPrizes = () => {
    if (!selectedMatch) return;
    const rankPrizes: Record<number, number> = {
      1: parsePrizeAmount(selectedMatch.prize1st),
      2: parsePrizeAmount(selectedMatch.prize2nd),
      3: parsePrizeAmount(selectedMatch.prize3rd),
      4: parsePrizeAmount(selectedMatch.prize4th),
      5: parsePrizeAmount(selectedMatch.prize5th),
    };
    const rate = Math.max(0, Number(coinsRate) || 0);

    setPayoutEdits((prev) => {
      const next = { ...prev };
      for (const reg of registrations) {
        const cur = next[reg.uid] || {
          placement: String(reg.placement || 0),
          kills: String(reg.kills || 0),
          prizeWon: String(reg.prizeWon || 0),
          coins: String(reg.coinsAwarded || 0),
        };
        const rank = Math.max(0, Number(cur.placement) || 0);
        const kills = Math.max(0, Number(cur.kills) || 0);
        const total =
          kills * (selectedMatch.perKillPrize || 0) + (rankPrizes[rank] || 0);
        const totalCoins = Math.max(0, Math.round(kills * rate));
        next[reg.uid] = {
          ...cur,
          prizeWon: String(Math.round(total)),
          coins: String(totalCoins),
        };
      }
      return next;
    });
    setFeedback(
      `Calculated prizes (৳) and coins (${rate} Coin/Kill) from kills & placement. Review amounts and click Complete Match & Send All Prizes.`
    );
  };

  const handleCreditPrize = async (reg: Registration) => {
    if (!selectedMatch) return;
    const rate = Math.max(0, Number(coinsRate) || 0);
    const edit = payoutEdits[reg.uid] || {
      placement: String(reg.placement || 0),
      kills: String(reg.kills || 0),
      prizeWon: String(reg.prizeWon || 0),
      coins: String(reg.coinsAwarded ?? Math.round((reg.kills || 0) * rate)),
    };
    const placement = Math.max(0, Number(edit.placement) || 0);
    const kills = Math.max(0, Number(edit.kills) || 0);
    const prizeWon = Math.max(0, Number(edit.prizeWon) || 0);
    const coins = Math.max(0, Math.round(Number(edit.coins) || 0));

    const deltaPrize = Number((prizeWon - reg.prizeWon).toFixed(2));
    const deltaCoins = coins - Number(reg.coinsAwarded || 0);
    const deltaKills = kills - reg.kills;
    const wasWinner = reg.placement === 1;
    const isNowWinner = placement === 1;
    const deltaWins = (isNowWinner ? 1 : 0) - (wasWinner ? 1 : 0);

    setSavingId(reg.uid);
    setFeedback(null);
    try {
      const userRef = doc(db, 'users', reg.uid);
      const freshSnap = await getDoc(userRef);
      const freshUser = freshSnap.exists()
        ? (freshSnap.data() as UserProfile)
        : players.find((p) => p.uid === reg.uid);

      const batch = writeBatch(db);
      const regRef = doc(db, 'tournaments', selectedMatch.id, 'registrations', reg.uid);

      batch.update(regRef, {
        placement,
        kills,
        prizeWon,
        coinsAwarded: coins,
        payoutCredited: prizeWon > 0 || coins > 0 || reg.payoutCredited,
        updatedAt: serverTimestamp(),
      });

      const currentWallet = freshUser?.walletBalance ?? 0;
      const currentEarned = freshUser?.totalEarned ?? 0;
      const currentCoins = Number(freshUser?.coins ?? 0);

      if (freshSnap.exists()) {
        const currentWeekKey = getCurrentWeekKey();
        const currentMonthKey = getCurrentMonthKey();
        const prevWeeklyEarned =
          freshUser?.weekKey === currentWeekKey ? Number(freshUser.weeklyEarned || 0) : 0;
        const prevWeeklyMatches =
          freshUser?.weekKey === currentWeekKey ? Number(freshUser.weeklyMatches || 0) : 0;
        const prevMonthlyEarned =
          freshUser?.monthKey === currentMonthKey ? Number(freshUser.monthlyEarned || 0) : 0;
        const prevMonthlyMatches =
          freshUser?.monthKey === currentMonthKey ? Number(freshUser.monthlyMatches || 0) : 0;
        const matchCountBump =
          !reg.payoutCredited && (prizeWon > 0 || kills > 0 || coins > 0 || placement === 1) ? 1 : 0;

        batch.update(userRef, {
          walletBalance: Math.max(0, Number((currentWallet + deltaPrize).toFixed(2))),
          totalEarned: Math.max(0, Number((currentEarned + deltaPrize).toFixed(2))),
          coins: Math.max(0, Math.round(currentCoins + deltaCoins)),
          weeklyEarned: Math.max(0, Number((prevWeeklyEarned + deltaPrize).toFixed(2))),
          weeklyMatches: Math.max(0, prevWeeklyMatches + matchCountBump),
          weekKey: currentWeekKey,
          monthlyEarned: Math.max(0, Number((prevMonthlyEarned + deltaPrize).toFixed(2))),
          monthlyMatches: Math.max(0, prevMonthlyMatches + matchCountBump),
          monthKey: currentMonthKey,
          kills: increment(deltaKills),
          wins: increment(deltaWins),
          updatedAt: serverTimestamp(),
        });
      }

      if (deltaPrize > 0) {
        const txId = generateSafeId('tx');
        batch.set(doc(db, 'transactions', txId), {
          id: txId,
          uid: reg.uid,
          playerCode: reg.playerCode,
          accountName: reg.accountName,
          type: 'win_payout',
          amount: deltaPrize,
          method: 'admin_payout',
          tournamentId: selectedMatch.id,
          status: 'approved',
          adminNote: `${selectedMatch.title} · Rank #${placement || '-'} · ${kills} Kills · +${coins} Coins`.slice(0, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: reg.uid,
        title: `Match Prize Credited: ${selectedMatch.title}`.slice(0, 80),
        body: `Rank #${placement || '-'} · ${kills} Kills · Prize Won: ৳${prizeWon}${coins > 0 ? ` · +${coins} Coins` : ''}`.slice(0, 300),
        category: 'finance',
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      playSound('coin');
      setFeedback(`Credited ৳${prizeWon} & ${coins} Coins to ${reg.ffIgn} (${reg.playerCode}).`);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `tournaments/${selectedMatch.id}/registrations/${reg.uid}`
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleCompleteAndDistributeAll = async () => {
    if (!selectedMatch) return;
    setCompletingAll(true);
    setFeedback(null);
    const rate = Math.max(0, Number(coinsRate) || 0);
    try {
      const freshSnaps = await Promise.all(
        registrations.map((reg) => getDoc(doc(db, 'users', reg.uid)))
      );

      const batch = writeBatch(db);
      let totalPaidOut = 0;
      let totalCoinsOut = 0;
      let winnersCount = 0;

      registrations.forEach((reg, idx) => {
        const edit = payoutEdits[reg.uid] || {
          placement: String(reg.placement || 0),
          kills: String(reg.kills || 0),
          prizeWon: String(reg.prizeWon || 0),
          coins: String(reg.coinsAwarded ?? Math.round((reg.kills || 0) * rate)),
        };
        const placement = Math.max(0, Number(edit.placement) || 0);
        const kills = Math.max(0, Number(edit.kills) || 0);
        const prizeWon = Math.max(0, Number(edit.prizeWon) || 0);
        const coins = Math.max(0, Math.round(Number(edit.coins) || 0));

        const deltaPrize = Number((prizeWon - reg.prizeWon).toFixed(2));
        const deltaCoins = coins - Number(reg.coinsAwarded || 0);
        const deltaKills = kills - reg.kills;
        const wasWinner = reg.placement === 1;
        const isNowWinner = placement === 1;
        const deltaWins = (isNowWinner ? 1 : 0) - (wasWinner ? 1 : 0);

        if (prizeWon > 0) winnersCount += 1;
        if (deltaPrize > 0) totalPaidOut += deltaPrize;
        if (deltaCoins > 0) totalCoinsOut += deltaCoins;

        const regRef = doc(db, 'tournaments', selectedMatch.id, 'registrations', reg.uid);
        batch.update(regRef, {
          placement,
          kills,
          prizeWon,
          coinsAwarded: coins,
          payoutCredited: prizeWon > 0 || coins > 0 || reg.payoutCredited,
          updatedAt: serverTimestamp(),
        });

        const freshUser = freshSnaps[idx]?.exists()
          ? (freshSnaps[idx].data() as UserProfile)
          : players.find((p) => p.uid === reg.uid);

        if (freshUser) {
          const userRef = doc(db, 'users', reg.uid);
          const currentWallet = Number(freshUser.walletBalance || 0);
          const currentEarned = Number(freshUser.totalEarned || 0);
          const currentCoins = Number(freshUser.coins || 0);
          const currentWeekKey = getCurrentWeekKey();
          const currentMonthKey = getCurrentMonthKey();
          const prevWeeklyEarned =
            freshUser.weekKey === currentWeekKey ? Number(freshUser.weeklyEarned || 0) : 0;
          const prevWeeklyMatches =
            freshUser.weekKey === currentWeekKey ? Number(freshUser.weeklyMatches || 0) : 0;
          const prevMonthlyEarned =
            freshUser.monthKey === currentMonthKey ? Number(freshUser.monthlyEarned || 0) : 0;
          const prevMonthlyMatches =
            freshUser.monthKey === currentMonthKey ? Number(freshUser.monthlyMatches || 0) : 0;
          const matchCountBump =
            !reg.payoutCredited && (prizeWon > 0 || kills > 0 || coins > 0 || placement === 1) ? 1 : 0;

          batch.update(userRef, {
            walletBalance: Math.max(0, Number((currentWallet + deltaPrize).toFixed(2))),
            totalEarned: Math.max(0, Number((currentEarned + deltaPrize).toFixed(2))),
            coins: Math.max(0, Math.round(currentCoins + deltaCoins)),
            weeklyEarned: Math.max(0, Number((prevWeeklyEarned + deltaPrize).toFixed(2))),
            weeklyMatches: Math.max(0, prevWeeklyMatches + matchCountBump),
            weekKey: currentWeekKey,
            monthlyEarned: Math.max(0, Number((prevMonthlyEarned + deltaPrize).toFixed(2))),
            monthlyMatches: Math.max(0, prevMonthlyMatches + matchCountBump),
            monthKey: currentMonthKey,
            kills: increment(deltaKills),
            wins: increment(deltaWins),
            updatedAt: serverTimestamp(),
          });
        }

        if (deltaPrize > 0) {
          const txId = generateSafeId('tx');
          batch.set(doc(db, 'transactions', txId), {
            id: txId,
            uid: reg.uid,
            playerCode: reg.playerCode,
            accountName: reg.accountName,
            type: 'win_payout',
            amount: deltaPrize,
            method: 'admin_payout',
            tournamentId: selectedMatch.id,
            status: 'approved',
            adminNote: `${selectedMatch.title} · Rank #${placement || '-'} · ${kills} Kills · +${coins} Coins`.slice(0, 200),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (deltaPrize > 0 || deltaCoins > 0 || placement > 0 || kills > 0) {
          const notifId = generateSafeId('notif');
          batch.set(doc(db, 'notifications', notifId), {
            id: notifId,
            targetUid: reg.uid,
            title: `Match Completed: ${selectedMatch.title}`.slice(0, 80),
            body: (
              prizeWon > 0 || coins > 0
                ? `Congratulations! Rank #${placement || '-'} · ${kills} Kills · ৳${prizeWon}${coins > 0 ? ` & +${coins} Coins` : ''} credited.`
                : `Match finalized. Rank #${placement || '-'} · ${kills} Kills.`
            ).slice(0, 300),
            category: 'finance',
            isRead: false,
            createdAt: serverTimestamp(),
          });
        }
      });

      batch.update(doc(db, 'tournaments', selectedMatch.id), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      playSound('success');
      setFeedback(
        `"${selectedMatch.title}" marked COMPLETED. Credited ৳${totalPaidOut.toLocaleString()} & ${totalCoinsOut.toLocaleString()} Coins across ${winnersCount} prize winner(s).`
      );
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `tournaments/${selectedMatch.id}`
      );
    } finally {
      setCompletingAll(false);
    }
  };

  const handleRefundAllAndCancelMatch = async () => {
    if (!selectedMatch) return;
    setRefundingAll(true);
    setFeedback(null);
    try {
      const freshSnaps =
        registrations.length > 0
          ? await Promise.all(registrations.map((reg) => getDoc(doc(db, 'users', reg.uid))))
          : [];

      let totalRefunded = 0;
      const CHUNK_SIZE = 100;

      if (registrations.length === 0) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'tournaments', selectedMatch.id), {
          status: 'cancelled',
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        for (let start = 0; start < registrations.length; start += CHUNK_SIZE) {
          const end = Math.min(start + CHUNK_SIZE, registrations.length);
          const batch = writeBatch(db);

          for (let i = start; i < end; i += 1) {
            const reg = registrations[i];
            const refundAmt = Math.max(
              0,
              Number(reg.entryPaid ?? selectedMatch.entryFee ?? 0)
            );
            totalRefunded += refundAmt;

            const freshUser = freshSnaps[i]?.exists()
              ? (freshSnaps[i].data() as UserProfile)
              : players.find((p) => p.uid === reg.uid);

            if (freshUser && refundAmt > 0) {
              const currentWallet = Number(freshUser.walletBalance || 0);
              batch.update(doc(db, 'users', reg.uid), {
                walletBalance: Number((currentWallet + refundAmt).toFixed(2)),
                updatedAt: serverTimestamp(),
              });
            }

            if (refundAmt > 0) {
              const txId = generateSafeId('tx');
              batch.set(doc(db, 'transactions', txId), {
                id: txId,
                uid: reg.uid,
                playerCode: reg.playerCode,
                accountName: reg.accountName,
                type: 'refund',
                amount: refundAmt,
                method: 'admin_payout',
                tournamentId: selectedMatch.id,
                status: 'approved',
                adminNote: `Match Refunded: ${selectedMatch.title}`.slice(0, 200),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }

            const notifId = generateSafeId('notif');
            batch.set(doc(db, 'notifications', notifId), {
              id: notifId,
              targetUid: reg.uid,
              title: `Match Refunded: ${selectedMatch.title}`.slice(0, 80),
              body: (refundAmt > 0
                ? `This match was cancelled by Admin. Your ৳${refundAmt} entry fee has been refunded to your wallet.`
                : `This match was cancelled by Admin and removed from the Arena schedule.`
              ).slice(0, 300),
              category: 'finance',
              isRead: false,
              createdAt: serverTimestamp(),
            });
          }

          if (end >= registrations.length) {
            batch.update(doc(db, 'tournaments', selectedMatch.id), {
              status: 'cancelled',
              updatedAt: serverTimestamp(),
            });
          }

          await batch.commit();
        }
      }

      setConfirmRefundOpen(false);
      setFeedback(
        `"${selectedMatch.title}" refunded (৳${totalRefunded.toLocaleString()} across ${registrations.length} player(s)), notifications sent, and match removed from Arena.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${selectedMatch.id}`);
    } finally {
      setRefundingAll(false);
    }
  };

  const payTotals = useMemo(() => {
    let prize = 0, coins = 0, winners = 0;
    for (const r of registrations) {
      const e = payoutEdits[r.uid];
      const pz = Math.max(0, Number(e?.prizeWon ?? r.prizeWon) || 0);
      const cn = Math.max(0, Number(e?.coins ?? r.coinsAwarded ?? 0) || 0);
      prize += pz; coins += cn; if (pz > 0 || cn > 0) winners += 1;
    }
    return { prize: Math.round(prize), coins: Math.round(coins), winners };
  }, [registrations, payoutEdits]);
  const visibleRegs = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    return registrations.filter((r) => {
      const e = payoutEdits[r.uid];
      const pz = Math.max(0, Number(e?.prizeWon ?? r.prizeWon) || 0);
      const cn = Math.max(0, Number(e?.coins ?? r.coinsAwarded ?? 0) || 0);
      const rank = Math.max(0, Number(e?.placement ?? r.placement) || 0);
      const kills = Math.max(0, Number(e?.kills ?? r.kills) || 0);
      if (prizeOnly && !(pz > 0 || cn > 0 || rank > 0 || kills > 0)) return false;
      if (!q) return true;
      return [r.accountName, r.ffIgn, r.playerCode, r.ffUid, String(r.slotNumber)].some((f) => String(f || '').toLowerCase().includes(q));
    });
  }, [registrations, payoutEdits, paySearch, prizeOnly]);

  const totalRefundPreview = useMemo(() => {
    if (!selectedMatch) return 0;
    return registrations.reduce(
      (sum, r) => sum + Math.max(0, Number(r.entryPaid ?? selectedMatch.entryFee ?? 0)),
      0
    );
  }, [registrations, selectedMatch]);

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-400/45 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 rounded-2xl glass-panel p-4 space-y-2.5 max-h-[650px] overflow-y-auto">
          <div className="flex items-center justify-between px-2 pb-2 border-b border-emerald-500/20">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5 text-amber-400" />
              <span>Started Matches Only</span>
            </span>
            <span className="text-[11px] font-semibold text-emerald-300 tabular-nums">
              {startedMatches.length}
            </span>
          </div>

          {startedMatches.length === 0 ? (
            <div className="p-5 rounded-xl glass-subpanel text-center text-xs text-emerald-200/65 leading-relaxed">
              No started matches waiting for payment. Matches appear here automatically once their countdown reaches 0 or Room ID is launched.
            </div>
          ) : (
            startedMatches.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedMatchId(t.id)}
                className={`w-full text-left p-3 rounded-xl border text-xs transition-colors cursor-pointer ${
                  selectedMatch?.id === t.id
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                    : 'glass-subpanel text-emerald-100/80 hover:border-emerald-400/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold truncate">{t.title}</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-300 shrink-0 uppercase">
                    Started
                  </span>
                </div>
                <div className="text-[11px] text-emerald-200/65 mt-1.5 flex items-center justify-between">
                  <span>
                    {MODE_LABELS[t.mode]} · ৳{t.prizePool}
                  </span>
                  <span className="tabular-nums">
                    {t.joinedCount}/{t.maxSlots} Joined
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 rounded-2xl glass-panel p-5 space-y-5">
          {selectedMatch ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-emerald-500/20">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
                    <Zap className="w-3.5 h-3.5" />
                    <span>
                      {MODE_LABELS[selectedMatch.mode]} · {selectedMatch.mapName} · Per Kill ৳{selectedMatch.perKillPrize}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-white">{selectedMatch.title}</h3>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                    {selectedMatch.prize1st && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold">
                        1st: ৳{parsePrizeAmount(selectedMatch.prize1st) || selectedMatch.prize1st}
                      </span>
                    )}
                    {selectedMatch.prize2nd && (
                      <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 font-semibold">
                        2nd: ৳{parsePrizeAmount(selectedMatch.prize2nd) || selectedMatch.prize2nd}
                      </span>
                    )}
                    {selectedMatch.prize3rd && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-semibold">
                        3rd: ৳{parsePrizeAmount(selectedMatch.prize3rd) || selectedMatch.prize3rd}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-400/35 text-[11px] font-bold text-amber-200">
                    <CoinIcon className="w-3.5 h-3.5" />
                    <span>Coins/Kill</span>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={coinsRate}
                      onChange={(e) => {
                        const nextRateStr = e.target.value;
                        setCoinsRate(nextRateStr);
                        const nextRate = Math.max(0, Number(nextRateStr) || 0);
                        setPayoutEdits((prev) => {
                          const updated = { ...prev };
                          for (const r of registrations) {
                            const cur = updated[r.uid] || {
                              placement: String(r.placement || 0),
                              kills: String(r.kills || 0),
                              prizeWon: String(r.prizeWon || 0),
                              coins: String(r.coinsAwarded || 0),
                            };
                            const k = Math.max(0, Number(cur.kills) || 0);
                            updated[r.uid] = {
                              ...cur,
                              coins: String(Math.round(k * nextRate)),
                            };
                          }
                          return updated;
                        });
                      }}
                      className="w-12 px-1.5 py-0.5 rounded bg-[#040807]/85 border border-amber-400/35 text-amber-200 text-xs tabular-nums focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={registrations.length === 0 || completingAll || refundingAll}
                    onClick={handleAutoCalcPrizes}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg glass-subpanel border border-emerald-400/35 text-xs font-semibold text-emerald-300 hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    Auto-Calc Kills &amp; Rank
                  </button>
                  <button
                    type="button"
                    disabled={completingAll || refundingAll}
                    onClick={() => setConfirmRefundOpen((v) => !v)}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-500/20 border border-rose-400/55 text-rose-200 text-xs font-bold hover:bg-rose-500/30 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Refund All</span>
                  </button>
                  <button
                    type="button"
                    disabled={completingAll || refundingAll}
                    onClick={handleCompleteAndDistributeAll}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-bold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-[0_0_20px_rgba(16,185,129,0.28)]"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {completingAll
                        ? 'Completing & Paying...'
                        : 'Complete Match & Send All Prizes'}
                    </span>
                  </button>
                </div>
              </div>

              {confirmRefundOpen && (
                <div className="p-4 rounded-xl bg-rose-950/55 border border-rose-400/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="font-extrabold text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>Confirm Match Refund &amp; Removal</span>
                    </div>
                    <p className="text-rose-100/80 leading-relaxed">
                      This will refund ৳{totalRefundPreview.toLocaleString()} back to{' '}
                      {registrations.length} joined player(s), send each player a notification, and immediately remove &ldquo;{selectedMatch.title}&rdquo; from the app.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={refundingAll}
                      onClick={() => setConfirmRefundOpen(false)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg glass-subpanel text-emerald-100/80 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={refundingAll}
                      onClick={handleRefundAllAndCancelMatch}
                      className="min-h-[38px] px-4 py-1.5 rounded-lg bg-rose-500 text-white font-bold hover:bg-rose-400 cursor-pointer disabled:opacity-50"
                    >
                      {refundingAll ? 'Refunding All...' : 'Confirm Refund All'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-xl overflow-hidden border border-sky-400/40 text-[11px] font-bold">
                  <button type="button" onClick={() => setPrizeOnly(true)} className={`px-3 py-2 cursor-pointer ${prizeOnly ? 'bg-sky-500 text-white' : 'bg-[#020617]/80 text-sky-100/70'}`}>Sudhu Prize Pabe</button>
                  <button type="button" onClick={() => setPrizeOnly(false)} className={`px-3 py-2 cursor-pointer ${!prizeOnly ? 'bg-sky-500 text-white' : 'bg-[#020617]/80 text-sky-100/70'}`}>Sobai ({registrations.length})</button>
                </div>
                <input type="search" value={paySearch} onChange={(e) => setPaySearch(e.target.value)} placeholder="Name / slot / UID search..." className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-[#020617]/85 border border-sky-500/30 text-xs text-white focus:outline-none focus:border-sky-300" />
              </div>
              {registrations.length === 0 ? (
                <div className="p-6 rounded-xl glass-subpanel text-center text-xs text-emerald-200/65">
                  No players joined this match. You can still click &ldquo;Complete Match &amp; Send All Prizes&rdquo; to archive and hide it from the app.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-emerald-500/20">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Player ID / Account</th>
                        <th className="py-2.5 px-3 font-medium">FF IGN / UID</th>
                        <th className="py-2.5 px-3 font-medium w-20">Rank</th>
                        <th className="py-2.5 px-3 font-medium w-20">Kills</th>
                        <th className="py-2.5 px-3 font-medium w-24">Prize (৳)</th>
                        <th className="py-2.5 px-3 font-medium w-20 text-amber-300">Coins</th>
                        <th className="py-2.5 px-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-500/15">
                      {visibleRegs.map((reg) => {
                        const rateNum = Math.max(0, Number(coinsRate) || 0);
                        const edit = payoutEdits[reg.uid] || {
                          placement: String(reg.placement),
                          kills: String(reg.kills),
                          prizeWon: String(reg.prizeWon),
                          coins: String(reg.coinsAwarded ?? Math.round((reg.kills || 0) * rateNum)),
                        };
                        return (
                          <tr key={reg.uid} className="hover:bg-emerald-500/10">
                            <td className="py-1.5 px-2.5">
                              <div className="text-emerald-400 font-semibold tabular-nums">
                                {reg.playerCode}
                              </div>
                              <div className="text-white break-words [overflow-wrap:anywhere]">{reg.accountName}</div>
                              <div className="text-[10px] text-emerald-200/50">
                                Slot #{reg.slotNumber}
                              </div>
                            </td>
                            <td className="py-1.5 px-2.5">
                              <div className="text-white font-medium break-words [overflow-wrap:anywhere]">{reg.ffIgn}</div>
                              <div className="text-[11px] text-emerald-200/60 tabular-nums">
                                UID: {reg.ffUid}
                              </div>
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={edit.placement}
                                onChange={(e) => {
                                  const rank = Math.max(0, Number(e.target.value) || 0);
                                  const k = Math.max(0, Number(edit.kills) || 0);
                                  const rankPrizes: Record<number, number> = {1: parsePrizeAmount(selectedMatch.prize1st),2: parsePrizeAmount(selectedMatch.prize2nd),3: parsePrizeAmount(selectedMatch.prize3rd),4: parsePrizeAmount(selectedMatch.prize4th),5: parsePrizeAmount(selectedMatch.prize5th)};
                                  setPayoutEdits((prev) => ({ ...prev, [reg.uid]: { ...edit, placement: e.target.value, prizeWon: String(Math.round((rankPrizes[rank] || 0) + k * (selectedMatch.perKillPrize || 0))) } }));
                                }}
                                className="w-16 px-2 py-1.5 rounded bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={edit.kills}
                                onChange={(e) => {
                                  const nextKills = e.target.value;
                                  const kNum = Math.max(0, Number(nextKills) || 0);
                                  const autoCoins = Math.round(kNum * rateNum);
                                  setPayoutEdits((prev) => ({
                                    ...prev,
                                    [reg.uid]: {
                                      ...edit,
                                      kills: nextKills,
                                      coins: String(autoCoins),
                                      prizeWon: String(Math.round((({1: parsePrizeAmount(selectedMatch.prize1st),2: parsePrizeAmount(selectedMatch.prize2nd),3: parsePrizeAmount(selectedMatch.prize3rd),4: parsePrizeAmount(selectedMatch.prize4th),5: parsePrizeAmount(selectedMatch.prize5th)} as Record<number, number>)[Math.max(0, Number(edit.placement) || 0)] || 0) + kNum * (selectedMatch.perKillPrize || 0))),
                                    },
                                  }));
                                }}
                                className="w-16 px-2 py-1.5 rounded bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="number"
                                min={0}
                                max={1000000}
                                value={edit.prizeWon}
                                onChange={(e) =>
                                  setPayoutEdits((prev) => ({
                                    ...prev,
                                    [reg.uid]: { ...edit, prizeWon: e.target.value },
                                  }))
                                }
                                className="w-20 px-2 py-1.5 rounded bg-[#040807]/85 border border-emerald-500/25 text-emerald-400 font-semibold tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="number"
                                min={0}
                                max={100000}
                                value={edit.coins}
                                onChange={(e) =>
                                  setPayoutEdits((prev) => ({
                                    ...prev,
                                    [reg.uid]: { ...edit, coins: e.target.value },
                                  }))
                                }
                                className="w-16 px-2 py-1.5 rounded bg-[#040807]/85 border border-amber-400/35 text-amber-300 font-semibold tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              <button
                                type="button"
                                disabled={savingId === reg.uid || completingAll}
                                onClick={() => handleCreditPrize(reg)}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500 text-[#040807] font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                {savingId === reg.uid
                                  ? 'Saving...'
                                  : reg.payoutCredited
                                    ? 'Update'
                                    : 'Credit'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="sticky bottom-2 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-sky-400/50 bg-[#020617]/95 backdrop-blur px-3 py-2.5 shadow-[0_24px_50px_-16px_rgba(14,165,233,.85),inset_0_1px_0_rgba(224,242,254,.3)]">
                <span className="text-[11px] font-bold text-sky-100">Total ৳{payTotals.prize.toLocaleString()} · {payTotals.coins} Coins · {payTotals.winners} Winner</span>
                <button type="button" onClick={handleAutoCalcPrizes} disabled={registrations.length === 0} className="px-3 py-2 rounded-xl bg-sky-500/25 border border-sky-400/60 text-[11px] font-black text-sky-100 cursor-pointer disabled:opacity-50">Auto-Calc</button>
                <button type="button" onClick={handleCompleteAndDistributeAll} disabled={completingAll || refundingAll} className="flex-1 min-w-[170px] px-3 py-2.5 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-white text-[11px] font-black cursor-pointer disabled:opacity-50 shadow-[0_5px_0_#064e3b,0_16px_30px_-10px_rgba(16,185,129,.9)]">{completingAll ? 'Completing...' : 'Complete Match & Send All Prizes'}</button>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs text-emerald-200/65">
              Select a started match on the left to credit prizes and complete the match.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdminFinanceSection({
  transactions,
  players,
  lockedType,
  onOpenHistory,
}: {
  transactions: TransactionRecord[];
  players: UserProfile[];
  lockedType: 'deposit' | 'withdrawal';
  onOpenHistory?: (uid: string) => void;
}) {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyText = async (key: string, value: string) => {
    try { await navigator.clipboard.writeText(value); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = value; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    }
    setCopiedKey(key);
    playSound('success');
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
  };

  const visibleTx = useMemo(() => {
    const relevant = transactions.filter((t) => t.type === lockedType);
    return filter === 'pending'
      ? relevant.filter((t) => t.status === 'pending')
      : relevant;
  }, [transactions, filter, lockedType]);

  const handleDecision = async (
    tx: TransactionRecord,
    decision: 'approved' | 'rejected'
  ) => {
    setActionError(null);
    setProcessingId(tx.id);
    try {
      const batch = writeBatch(db);
      const txRef = doc(db, 'transactions', tx.id);
      const userRef = doc(db, 'users', tx.uid);
      const freshUserSnap = await getDoc(userRef);
      const userDoc = freshUserSnap.exists()
        ? (freshUserSnap.data() as UserProfile)
        : players.find((p) => p.uid === tx.uid);

      batch.update(txRef, {
        status: decision,
        adminNote: (decision === 'approved'
          ? `Approved by Admin (${tx.type})`
          : `Rejected by Admin (${tx.type})`
        ).slice(0, 200),
        updatedAt: serverTimestamp(),
      });

      if (tx.type === 'deposit' && decision === 'approved' && userDoc) {
        batch.update(userRef, {
          walletBalance: Number((Number(userDoc.walletBalance || 0) + tx.amount).toFixed(2)),
          pendingDepositTxId: '',
          updatedAt: serverTimestamp(),
        });

        // Credit 5% referral commission to referrer if depositor redeemed a referral code
        const referrerUid = userDoc.referredByUid || '';
        const commission = Math.round(tx.amount * 5) / 100;
        if (referrerUid && referrerUid !== tx.uid && commission > 0) {
          const referrerSnap = await getDoc(doc(db, 'users', referrerUid));
          if (referrerSnap.exists()) {
            const referrerData = referrerSnap.data() as UserProfile;
            const commTxId = generateSafeId('ref');
            const prevBalance = Number(referrerData.walletBalance || 0);
            const prevRefEarnings = Number(referrerData.referralEarnings || 0);

            batch.set(doc(db, 'transactions', commTxId), {
              id: commTxId,
              uid: referrerUid,
              playerCode: referrerData.playerCode,
              accountName: referrerData.displayName,
              type: 'referral_commission',
              amount: commission,
              method: 'referral',
              trxReference: `REF-${userDoc.playerCode}`,
              sourceUid: tx.uid,
              sourceTxId: tx.id,
              status: 'approved',
              adminNote: `5% Referral Commission from ${userDoc.playerCode}`.slice(0, 200),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            batch.update(doc(db, 'users', referrerUid), {
              walletBalance: Number((prevBalance + commission).toFixed(2)),
              referralEarnings: Number((prevRefEarnings + commission).toFixed(2)),
              lastTxId: commTxId,
              updatedAt: serverTimestamp(),
            });

            const refRecordSnap = await getDoc(doc(db, 'referrals', tx.uid));
            if (refRecordSnap.exists()) {
              const prevEarned = Number(refRecordSnap.data().totalCommissionEarned || 0);
              batch.update(doc(db, 'referrals', tx.uid), {
                totalCommissionEarned: Number((prevEarned + commission).toFixed(2)),
                updatedAt: serverTimestamp(),
              });
            }

            const refNotifId = generateSafeId('notif');
            batch.set(doc(db, 'notifications', refNotifId), {
              id: refNotifId,
              targetUid: referrerUid,
              title: '5% Referral Commission Credited!'.slice(0, 80),
              body: `You earned ৳${commission.toLocaleString()} commission from ${userDoc.playerCode}'s ৳${tx.amount.toLocaleString()} deposit.`.slice(0, 300),
              category: 'finance',
              isRead: false,
              createdAt: serverTimestamp(),
            });
          }
        }
      }

      if (tx.type === 'deposit' && decision === 'rejected' && userDoc) {
        batch.update(userRef, {
          pendingDepositTxId: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (tx.type === 'withdrawal' && decision === 'rejected' && userDoc) {
        batch.update(userRef, {
          walletBalance: Number((Number(userDoc.walletBalance || 0) + tx.amount).toFixed(2)),
          updatedAt: serverTimestamp(),
        });
      }

      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: tx.uid,
        title: `${tx.type === 'deposit' ? 'Deposit' : 'Withdrawal'} ${
          decision === 'approved' ? 'Approved' : 'Rejected'
        }`.slice(0, 80),
        body: (decision === 'approved'
          ? `Your ৳${tx.amount} ${tx.type} via ${tx.method.toUpperCase()} has been processed.`
          : `Your ৳${tx.amount} ${tx.type} was rejected.${
              tx.type === 'withdrawal' ? ' Funds refunded to wallet.' : ''
            }`
        ).slice(0, 300),
        category: 'finance',
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (err) {
      console.error('Transaction decision error:', err);
      const e = err as { code?: string; message?: string };
      const code = e?.code || 'unknown';
      const msg = String(e?.message || '').replace(/\s+/g, ' ').slice(0, 180);
      const u = auth.currentUser;
      let txDiag = 'skip';
      let userDiag = 'skip';
      let refInfo = '';
      try {
        const [dTxSnap, dUserSnap] = await Promise.all([
          getDoc(doc(db, 'transactions', tx.id)),
          getDoc(doc(db, 'users', tx.uid)),
        ]);
        const dTxData = dTxSnap.exists() ? (dTxSnap.data() as Record<string, unknown>) : null;
        const dUserData = dUserSnap.exists() ? (dUserSnap.data() as Record<string, unknown>) : null;
        txDiag = diagnoseTransaction(dTxData);
        userDiag = diagnoseUserProfile(dUserData);
        if (dUserData && typeof dUserData.referredByUid === 'string' && dUserData.referredByUid.trim()) {
          refInfo = `ref=${dUserData.referredByUid.slice(0, 6)}`;
        }
      } catch {
        txDiag = 'rd-err';
      }
      const diag = [
        `code=${code}`,
        `op=${tx.type}/${decision}`,
        `id=${tx.id}`,
        `txu=${tx.uid.slice(0, 6)}`,
        `same=${tx.uid === u?.uid ? 1 : 0}`,
        `txd=${txDiag}`,
        `ud=${userDiag}`,
        refInfo,
        `m=${tx.method}`,
        `amt=${tx.amount}`,
        `em=${u?.email || 'none'}`,
        `ev=${String(Boolean(u?.emailVerified))}`,
        `uid=${u?.uid ? u.uid.slice(0, 6) : 'none'}`,
        msg ? `msg=${msg}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      setActionError(
        `${tx.type === 'deposit' ? 'Deposit' : 'Withdrawal'} ${decision} ব্যর্থ হয়েছে। [${diag}]`
      );
      playSound('error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="rounded-2xl glass-panel overflow-hidden">
      <div className="px-6 py-4 border-b border-emerald-500/20 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-white">
          {lockedType === 'deposit' ? 'Deposit Verification Queue' : 'Withdrawal Payout Queue'}
        </h2>
        <div className="flex items-center gap-1 p-1 glass-subpanel rounded-xl">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 text-xs rounded-lg font-medium cursor-pointer ${
              filter === 'pending'
                ? 'bg-emerald-500 text-[#040807] font-semibold'
                : 'text-emerald-100/70 hover:text-white'
            }`}
          >
            Pending Only
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs rounded-lg font-medium cursor-pointer ${
              filter === 'all'
                ? 'bg-emerald-500 text-[#040807] font-semibold'
                : 'text-emerald-100/70 hover:text-white'
            }`}
          >
            All Requests
          </button>
        </div>
      </div>

      {actionError && (
        <div className="mx-4 mt-4 p-3.5 rounded-xl border bg-rose-950/60 border-rose-400/40 text-rose-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">{actionError}</span>
        </div>
      )}

      {visibleTx.length === 0 ? (
        <div className="p-8 text-center text-xs text-emerald-200/65">
          No {filter === 'pending' ? 'pending' : ''} {lockedType} requests.
        </div>
      ) : lockedType === 'withdrawal' ? (
        <div className="p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleTx.map((tx) => {
            const user = players.find((pl) => pl.uid === tx.uid);
            const balance = Number(user?.walletBalance ?? 0);
            const when = toTsMillis(tx.createdAt);
            const methodLabel = tx.method === 'bkash' ? 'bKash' : tx.method === 'nagad' ? 'Nagad' : tx.method === 'rocket' ? 'Rocket' : tx.method.toUpperCase();
            const methodCls = tx.method === 'bkash' ? 'from-pink-500 to-rose-600' : tx.method === 'nagad' ? 'from-orange-500 to-red-600' : tx.method === 'rocket' ? 'from-violet-500 to-purple-700' : 'from-sky-500 to-blue-700';
            return (
              <article key={tx.id} className="withdraw-card">
                <div className="flex items-start gap-3">
                  {user?.photoURL ? (
                    <img src={user.photoURL} alt="" className="w-12 h-12 rounded-2xl object-cover ring-2 ring-sky-400/70 shadow-[0_10px_24px_-8px_rgba(56,189,248,.9)]" />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-700 ring-2 ring-sky-300/60 flex items-center justify-center text-white font-black text-lg shadow-[0_10px_24px_-8px_rgba(56,189,248,.9)]">{(tx.accountName || '?').trim().charAt(0).toUpperCase()}</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-white font-black text-sm leading-tight break-words">{user?.displayName || tx.accountName}</div>
                    <div className="text-[11px] text-sky-300 font-bold tabular-nums">ID: {tx.playerCode}{user?.ffIgn ? ` · IGN: ${user.ffIgn}` : ''}</div>
                    <div className="text-[10px] text-sky-200/60">{when > 0 ? new Date(when).toLocaleString() : ''}</div>
                  </div>
                  <span className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wide border ${tx.status === 'pending' ? 'bg-amber-400/15 text-amber-300 border-amber-300/50' : tx.status === 'approved' ? 'bg-emerald-400/15 text-emerald-300 border-emerald-300/50' : 'bg-rose-500/15 text-rose-300 border-rose-400/50'}`}>{tx.status}</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="withdraw-stat">
                    <div className="text-[10px] text-sky-200/65 font-bold uppercase">Withdrawal Amount</div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xl font-black text-white tabular-nums">৳{tx.amount.toLocaleString()}</span>
                      <button type="button" aria-label="Copy amount" onClick={() => void copyText(`${tx.id}-amt`, String(tx.amount))} className="withdraw-copy">{copiedKey === `${tx.id}-amt` ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}</button>
                    </div>
                    {copiedKey === `${tx.id}-amt` && <div className="text-[10px] text-emerald-300 font-bold">Amount copied ✓</div>}
                  </div>
                  <div className="withdraw-stat">
                    <div className="text-[10px] text-sky-200/65 font-bold uppercase">Current Balance</div>
                    <div className="text-xl font-black text-sky-300 tabular-nums">৳{balance.toLocaleString()}</div>
                    <div className="text-[10px] text-sky-200/55">wallet এ এখন আছে</div>
                  </div>
                </div>

                <div className="mt-2.5 withdraw-stat flex items-center gap-2.5">
                  <span className={`shrink-0 px-2.5 py-1.5 rounded-xl bg-gradient-to-br ${methodCls} text-white text-[11px] font-black shadow-lg`}>{methodLabel}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] text-sky-200/65 font-bold uppercase">Account Number</div>
                    <div className="text-white font-black tracking-wide tabular-nums break-all">{tx.accountNumber || '—'}</div>
                  </div>
                  {tx.accountNumber && (
                    <button type="button" aria-label="Copy account number" onClick={() => void copyText(`${tx.id}-num`, tx.accountNumber || '')} className="withdraw-copy !w-10 !h-10">
                      {copiedKey === `${tx.id}-num` ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                    </button>
                  )}
                </div>
                {copiedKey === `${tx.id}-num` && <div className="mt-1 text-[10px] text-emerald-300 font-bold text-right">Number copied ✓</div>}

                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => onOpenHistory?.(tx.uid)} className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-b from-sky-400 to-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-[0_5px_0_#172554,0_14px_28px_-10px_rgba(37,99,235,.95)] active:translate-y-[2px] cursor-pointer">
                    <History className="w-4 h-4" /> History
                  </button>
                  {tx.status === 'pending' && (
                    <>
                      <button type="button" disabled={processingId === tx.id} onClick={() => handleDecision(tx, 'approved')} className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-[0_5px_0_#064e3b,0_14px_28px_-10px_rgba(16,185,129,.95)] active:translate-y-[2px] disabled:opacity-50 cursor-pointer">
                        <CheckCircle2 className="w-4 h-4" /> Approve
                      </button>
                      <button type="button" disabled={processingId === tx.id} onClick={() => handleDecision(tx, 'rejected')} className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-b from-rose-500 to-red-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-[0_5px_0_#4c0519,0_14px_28px_-10px_rgba(244,63,94,.95)] active:translate-y-[2px] disabled:opacity-50 cursor-pointer">
                        <XCircle className="w-4 h-4" /> Reject
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
              <tr>
                <th className="py-2.5 px-4 font-medium">Player ID</th>
                <th className="py-2.5 px-4 font-medium">Type & Method</th>
                <th className="py-2.5 px-4 font-medium">Account / TrxID</th>
                <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-500/15">
              {visibleTx.map((tx) => (
                <tr key={tx.id} className="hover:bg-emerald-500/10">
                  <td className="py-3 px-4">
                    <div className="text-emerald-400 font-semibold tabular-nums">
                      {tx.playerCode}
                    </div>
                    <div className="text-white">{tx.accountName}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-white font-medium capitalize">{tx.type}</div>
                    <div className="text-[11px] text-emerald-200/60 uppercase">{tx.method}</div>
                  </td>
                  <td className="py-3 px-4 text-emerald-100/80">
                    <div>{tx.accountNumber || '—'}</div>
                    <div className="text-[11px] text-emerald-200/50">{tx.trxReference || '—'}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-white tabular-nums">
                    ৳{tx.amount.toLocaleString()}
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
                  <td className="py-3 px-4 text-right">
                    {tx.status === 'pending' ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={processingId === tx.id}
                          onClick={() => handleDecision(tx, 'approved')}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-500 text-[#040807] font-semibold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={processingId === tx.id}
                          onClick={() => handleDecision(tx, 'rejected')}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-500 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-emerald-200/50">Processed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AdminBioRequestsSection({
  bioRequests,
  players,
}: {
  bioRequests: BioRequest[];
  players: UserProfile[];
}) {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [processingUid, setProcessingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const visibleRequests = useMemo(() => {
    return filter === 'pending'
      ? bioRequests.filter((r) => r.status === 'pending')
      : bioRequests;
  }, [bioRequests, filter]);

  const handleApproveBio = async (req: BioRequest) => {
    setProcessingUid(req.uid);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'bioRequests', req.uid), {
        status: 'approved',
        rejectReason: '',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', req.uid), {
        bio: req.bio.slice(0, 50),
        bioColor: req.bioColor,
        bioFont: req.bioFont,
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('bio');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: req.uid,
        title: 'Profile Bio Approved!'.slice(0, 80),
        body: `Your bio "${req.bio}" has been approved by Admin and is now live on your profile!`.slice(0, 300),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setFeedback(`Approved bio for ${req.displayName} (${req.playerCode}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `bioRequests/${req.uid}`);
    } finally {
      setProcessingUid(null);
    }
  };

  const handleRejectBio = async (req: BioRequest) => {
    const reason = (reasons[req.uid] || '').trim().slice(0, 200);
    if (!reason) {
      setFeedback('Please enter a short rejection reason before rejecting.');
      return;
    }
    setProcessingUid(req.uid);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'bioRequests', req.uid), {
        status: 'rejected',
        rejectReason: reason,
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('bio');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: req.uid,
        title: 'Profile Bio Rejected'.slice(0, 80),
        body: `Your bio request was rejected. Reason: ${reason}`.slice(0, 300),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setReasons((prev) => ({ ...prev, [req.uid]: '' }));
      setFeedback(`Rejected bio request for ${req.displayName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `bioRequests/${req.uid}`);
    } finally {
      setProcessingUid(null);
    }
  };

  return (
    <div className="rounded-2xl glass-panel overflow-hidden">
      <div className="px-6 py-4 border-b border-emerald-500/20 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-fuchsia-400" />
          <h2 className="text-sm font-bold text-white">Profile Bio Approval Queue</h2>
        </div>
        <div className="flex items-center gap-1 p-1 glass-subpanel rounded-xl">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 text-xs rounded-lg font-medium cursor-pointer ${
              filter === 'pending'
                ? 'bg-emerald-500 text-[#040807] font-semibold'
                : 'text-emerald-100/70 hover:text-white'
            }`}
          >
            Pending Only
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs rounded-lg font-medium cursor-pointer ${
              filter === 'all'
                ? 'bg-emerald-500 text-[#040807] font-semibold'
                : 'text-emerald-100/70 hover:text-white'
            }`}
          >
            All Requests
          </button>
        </div>
      </div>

      {feedback && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-emerald-950/50 border border-emerald-400/35 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {visibleRequests.length === 0 ? (
        <div className="p-8 text-center text-xs text-emerald-200/65">
          No {filter === 'pending' ? 'pending' : ''} bio requests right now.
        </div>
      ) : (
        <div className="p-5 space-y-4">
          {visibleRequests.map((req) => {
            const player = players.find((p) => p.uid === req.uid);
            const busy = processingUid === req.uid;
            const colorClass = getBioColorClass(req.bioColor);
            const fontStyle = getBioFontStyle(req.bioFont);
            return (
              <div
                key={req.uid}
                className="p-4 rounded-2xl glass-subpanel border border-emerald-500/20 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-white">{req.displayName}</div>
                    <div className="text-[11px] text-emerald-300/80 tabular-nums">
                      {req.playerCode} · {req.bio.length}/50 chars · {req.bioColor} / {req.bioFont}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                      req.status === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : req.status === 'rejected'
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {req.status}
                  </span>
                </div>

                {player?.bio && (
                  <div className="text-[11px] text-emerald-200/65">
                    Current live bio: <span className="text-white font-semibold">&ldquo;{player.bio}&rdquo;</span>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[#040807]/90 border border-white/10 text-center">
                  <p
                    className={`text-base sm:text-lg leading-snug break-words ${colorClass} ${fontStyle.extraClass}`}
                    style={{ fontFamily: fontStyle.fontFamily }}
                  >
                    {req.bio}
                  </p>
                </div>

                {req.status === 'rejected' && req.rejectReason && (
                  <div className="text-xs text-red-300">
                    Rejected reason: <span className="font-semibold">{req.rejectReason}</span>
                  </div>
                )}

                {req.status === 'pending' && (
                  <div className="space-y-2.5 pt-1">
                    <input
                      type="text"
                      maxLength={200}
                      value={reasons[req.uid] || ''}
                      onChange={(e) =>
                        setReasons((prev) => ({ ...prev, [req.uid]: e.target.value }))
                      }
                      placeholder="Rejection reason (required if rejecting)..."
                      className="w-full px-3 py-2 rounded-xl bg-[#040807]/85 border border-white/15 text-xs text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-red-400"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApproveBio(req)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{busy ? 'Processing...' : 'Approve & Set Bio'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRejectBio(req)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-red-600 text-white text-xs font-extrabold hover:bg-red-500 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminVerifyRequestsSection({
  verificationRequests,
  appConfig,
}: {
  verificationRequests: VerificationRequest[];
  appConfig: AppConfig;
}) {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'all'>('pending');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [benefitsInput, setBenefitsInput] = useState(
    () => appConfig.verifiedBadgeBenefits || DEFAULT_VERIFIED_BADGE_BENEFITS
  );
  const [savingBenefits, setSavingBenefits] = useState(false);

  useEffect(() => {
    setBenefitsInput(appConfig.verifiedBadgeBenefits || DEFAULT_VERIFIED_BADGE_BENEFITS);
  }, [appConfig.verifiedBadgeBenefits]);

  const visible = useMemo(() => {
    if (filter === 'pending') return verificationRequests.filter((r) => r.status === 'pending');
    if (filter === 'approved') return verificationRequests.filter((r) => r.status === 'approved');
    return verificationRequests;
  }, [verificationRequests, filter]);

  const handleSaveBenefits = async () => {
    const cleaned = benefitsInput.trim().slice(0, 1200);
    if (!cleaned) return;
    setSavingBenefits(true);
    setFeedback(null);
    try {
      const cfgRef = doc(db, 'appSettings', 'public');
      const snap = await getDoc(cfgRef);
      if (snap.exists()) {
        await updateDoc(cfgRef, {
          verifiedBadgeBenefits: cleaned,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(cfgRef, {
          ...DEFAULT_APP_CONFIG,
          verifiedBadgeBenefits: cleaned,
          updatedAt: serverTimestamp(),
        });
      }
      playSound('success');
      setFeedback('Saved Verified Badge benefits text. Players see it below the application form.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appSettings/public');
    } finally {
      setSavingBenefits(false);
    }
  };

  const handleApprove = async (req: VerificationRequest) => {
    setBusyUid(req.uid);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'verificationRequests', req.uid), {
        status: 'approved',
        rejectReason: deleteField(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', req.uid), {
        isVerified: true,
        verifiedType: req.applicantType,
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: req.uid,
        title: 'Verified Badge Approved!',
        body: `Congratulations! Your ${req.applicantType === 'creator' ? 'Content Creator' : 'Pro Player'} Verified Badge is now active on your profile.`.slice(0, 300),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      playSound('success');
      setFeedback(`Approved Verified Badge for ${req.displayName} (${req.playerCode}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `verificationRequests/${req.uid}`);
    } finally {
      setBusyUid(null);
    }
  };

  const handleReject = async (req: VerificationRequest) => {
    const reason = (reasons[req.uid] || '').trim().slice(0, 200) || 'Requirements not met yet.';
    setBusyUid(req.uid);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'verificationRequests', req.uid), {
        status: 'rejected',
        rejectReason: reason,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', req.uid), {
        isVerified: false,
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: req.uid,
        title: 'Verified Badge Request Declined',
        body: `Reason: ${reason}`.slice(0, 300),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setFeedback(`Rejected Verified Badge request for ${req.displayName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `verificationRequests/${req.uid}`);
    } finally {
      setBusyUid(null);
    }
  };

  const handleRevoke = async (req: VerificationRequest) => {
    setBusyUid(req.uid);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'verificationRequests', req.uid), {
        status: 'rejected',
        rejectReason: 'Revoked by Admin',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', req.uid), {
        isVerified: false,
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: req.uid,
        title: 'Verified Badge Removed',
        body: 'Your Verified Badge has been revoked by Admin.',
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setFeedback(`Revoked Verified Badge from ${req.displayName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `verificationRequests/${req.uid}`);
    } finally {
      setBusyUid(null);
    }
  };

  const safeHref = (url?: string) => {
    if (!url) return '';
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  };

  return (
    <div className="space-y-5">
      {/* Editable Benefits Text */}
      <div className="rounded-2xl glass-panel p-5 space-y-3 border border-sky-400/25">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BadgeCheck className="w-5 h-5 text-sky-400" />
            <div>
              <h3 className="text-sm font-bold text-white">Verified Badge Benefits Text</h3>
              <p className="text-[11px] text-emerald-200/65">
                Shown directly below the player Verification application form (1 benefit per line).
              </p>
            </div>
          </div>
        </div>
        <textarea
          rows={5}
          maxLength={1200}
          value={benefitsInput}
          onChange={(e) => setBenefitsInput(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-sky-400/30 text-xs text-white leading-relaxed focus:outline-none focus:border-sky-400"
          placeholder="One benefit per line..."
        />
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={savingBenefits}
            onClick={() => void handleSaveBenefits()}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-sky-500 text-[#040807] text-xs font-extrabold hover:bg-sky-400 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingBenefits ? 'Saving...' : 'Save Benefits Text'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 font-semibold">
          {feedback}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'pending', label: `Pending (${verificationRequests.filter((r) => r.status === 'pending').length})` },
            { id: 'approved', label: `Verified (${verificationRequests.filter((r) => r.status === 'approved').length})` },
            { id: 'all', label: `All (${verificationRequests.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
              filter === tab.id
                ? 'bg-sky-500 text-[#040807] border-sky-400'
                : 'glass-subpanel text-emerald-100/75 border-white/10 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl glass-panel p-8 text-center text-xs text-emerald-200/65">
          No verification requests in this filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((req) => {
            const busy = busyUid === req.uid;
            return (
              <div
                key={req.uid}
                className="rounded-2xl glass-panel p-4 space-y-3 border border-white/10"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-extrabold text-white truncate">
                        {req.displayName}
                      </span>
                      <VerifiedBadge
                        isVerified={req.status === 'approved'}
                        verifiedType={req.applicantType}
                        size="sm"
                      />
                    </div>
                    <div className="text-[11px] text-emerald-300 font-semibold tabular-nums">
                      {req.playerCode} · {req.applicantType === 'creator' ? 'Content Creator' : 'Pro Player'}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                        req.applicantType === 'creator'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                          : 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                      }`}
                    >
                      {req.applicantType === 'creator' ? 'Content Creator' : 'Pro Player'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        req.status === 'approved'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : req.status === 'rejected'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/15 text-amber-200'
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                </div>

                {/* Links */}
                <div className="space-y-1.5 text-xs">
                  {req.youtubeUrl && (
                    <a
                      href={safeHref(req.youtubeUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-400/30 text-red-200 hover:bg-red-500/20"
                    >
                      <span className="truncate font-semibold">YouTube: {req.youtubeUrl}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  )}
                  {req.tiktokUrl && (
                    <a
                      href={safeHref(req.tiktokUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-400/30 text-cyan-200 hover:bg-cyan-500/20"
                    >
                      <span className="truncate font-semibold">TikTok: {req.tiktokUrl}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  )}
                  {req.otherLink && (
                    <a
                      href={safeHref(req.otherLink)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-emerald-100 hover:bg-white/10"
                    >
                      <span className="truncate">Other: {req.otherLink}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  )}
                </div>

                {(req.followersInfo || req.reason) && (
                  <div className="p-2.5 rounded-xl bg-[#040807]/70 border border-white/10 text-[11px] space-y-1 text-emerald-100/80">
                    {req.followersInfo && (
                      <div>
                        <span className="text-emerald-200/55">Audience: </span>
                        <span className="font-semibold text-white">{req.followersInfo}</span>
                      </div>
                    )}
                    {req.reason && (
                      <div>
                        <span className="text-emerald-200/55">Note: </span>
                        <span>{req.reason}</span>
                      </div>
                    )}
                  </div>
                )}

                {req.status === 'rejected' && req.rejectReason && (
                  <div className="text-[11px] text-red-300">
                    Rejected reason: <span className="font-semibold">{req.rejectReason}</span>
                  </div>
                )}

                {req.status === 'pending' && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      maxLength={200}
                      value={reasons[req.uid] || ''}
                      onChange={(e) =>
                        setReasons((prev) => ({ ...prev, [req.uid]: e.target.value }))
                      }
                      placeholder="Rejection reason (optional)..."
                      className="w-full px-3 py-2 rounded-xl bg-[#040807]/85 border border-white/15 text-xs text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-red-400"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApprove(req)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-sky-500 text-[#040807] text-xs font-extrabold hover:bg-sky-400 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <BadgeCheck className="w-4 h-4" />
                        <span>{busy ? 'Processing...' : 'Approve & Verify'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReject(req)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-red-600 text-white text-xs font-extrabold hover:bg-red-500 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}

                {req.status === 'approved' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevoke(req)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-red-500/15 border border-red-400/35 text-red-300 text-[11px] font-bold hover:bg-red-500/25 cursor-pointer disabled:opacity-50"
                  >
                    Revoke Badge
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminAlertsSection({ players }: { players: UserProfile[] }) {
  const [target, setTarget] = useState('all');
  const [category, setCategory] = useState<NotificationCategory>('system');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sentOk, setSentOk] = useState(false);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSending(true);
    setSentOk(false);
    const id = generateSafeId('notif');
    try {
      await setDoc(doc(db, 'notifications', id), {
        id,
        targetUid: target,
        title: title.trim().slice(0, 80),
        body: body.trim().slice(0, 300),
        category,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      setTitle('');
      setBody('');
      setSentOk(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      onSubmit={handleBroadcast}
      className="max-w-2xl p-6 rounded-2xl glass-panel space-y-4"
    >
      <div className="flex items-center gap-2 text-sm font-bold text-white">
        <BellPlus className="w-4 h-4 text-emerald-400" />
        <span>Dispatch Real-Time Notification</span>
      </div>

      {sentOk && (
        <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-300">
          Alert dispatched in real time.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="block space-y-1">
          <span className="text-emerald-100/80">Target Audience</span>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          >
            <option value="all">All Operators (Broadcast)</option>
            {players.map((p) => (
              <option key={p.uid} value={p.uid}>
                {p.playerCode} — {p.displayName}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-emerald-100/80">Category</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as NotificationCategory)}
            className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          >
            <option value="system">System Announcement</option>
            <option value="match">Tournament Schedule</option>
            <option value="finance">Wallet / Payout</option>
            <option value="security">Security Notice</option>
          </select>
        </label>
      </div>

      <label className="block space-y-1 text-xs">
        <span className="text-emerald-100/80">Alert Headline</span>
        <input
          type="text"
          required
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Weekend Mega Clash Registration Open"
          className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
        />
      </label>

      <label className="block space-y-1 text-xs">
        <span className="text-emerald-100/80">Message</span>
        <textarea
          required
          rows={3}
          maxLength={300}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write concise tournament or payout alert..."
          className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
        />
      </label>

      <button
        type="submit"
        disabled={sending}
        className="min-h-[44px] px-5 py-2.5 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
      >
        {sending ? 'Dispatching...' : 'Send Notification'}
      </button>
    </form>
  );
}

function AdminGatewaySection({
  paymentMethods,
  adminToken,
  currentProfile,
}: {
  paymentMethods: PaymentMethodConfig[];
  adminToken: string;
  currentProfile: UserProfile;
}) {
  const [drafts, setDrafts] = useState<
    Record<
      GatewayMethodId,
      {
        enabled: boolean;
        receivingNumber: string;
        accountType: string;
        instructions: string;
        logoUrl: string;
      }
    >
  >(() => {
    const initial = {} as Record<
      GatewayMethodId,
      {
        enabled: boolean;
        receivingNumber: string;
        accountType: string;
        instructions: string;
        logoUrl: string;
      }
    >;
    for (const meta of GATEWAY_METHODS_META) {
      const existing = paymentMethods.find((m) => m.id === meta.id);
      initial[meta.id] = {
        enabled: existing?.enabled ?? false,
        receivingNumber: existing?.receivingNumber ?? '',
        accountType: existing?.accountType ?? meta.defaultType,
        instructions: existing?.instructions ?? '',
        logoUrl: existing?.logoUrl ?? '',
      };
    }
    return initial;
  });

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const meta of GATEWAY_METHODS_META) {
        const existing = paymentMethods.find((m) => m.id === meta.id);
        if (existing) {
          next[meta.id] = {
            enabled: existing.enabled,
            receivingNumber: existing.receivingNumber,
            accountType: existing.accountType,
            instructions: existing.instructions || '',
            logoUrl: existing.logoUrl || '',
          };
        }
      }
      return next;
    });
  }, [paymentMethods]);

  const [savingMethod, setSavingMethod] = useState<GatewayMethodId | null>(null);
  const [uploadingLogoMethod, setUploadingLogoMethod] = useState<GatewayMethodId | null>(null);
  const [gatewayMsg, setGatewayMsg] = useState<string | null>(null);

  const handleUploadGatewayLogo = async (id: GatewayMethodId, file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setGatewayMsg('Only PNG, JPG, or WEBP logo images are supported.');
      return;
    }
    if (file.size > 1_500_000) {
      setGatewayMsg('Gateway logo image must be under 1.5 MB.');
      return;
    }
    setUploadingLogoMethod(id);
    setGatewayMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/upload-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setGatewayMsg(
          data.error ||
            'Upload server unavailable here. Paste a direct HTTPS logo URL in the field below.'
        );
      } else {
        setDrafts((prev) => ({
          ...prev,
          [id]: { ...prev[id], logoUrl: String(data.url).slice(0, 500) },
        }));
        setGatewayMsg(`${id.toUpperCase()} logo uploaded! Click "Save" to publish live.`);
      }
    } catch {
      setGatewayMsg(
        'Upload server unreachable (static mode). Paste a direct HTTPS image URL for this gateway logo.'
      );
    } finally {
      setUploadingLogoMethod(null);
    }
  };

  // Auto-Verify Receipt Pool
  const [receipts, setReceipts] = useState<GatewayReceipt[]>([]);
  const [smsText, setSmsText] = useState('');
  const [rMethod, setRMethod] = useState<GatewayMethodId>('bkash');
  const [rAmount, setRAmount] = useState('200');
  const [rTrxId, setRTrxId] = useState('');
  const [rSender, setRSender] = useState('');
  const [savingReceipt, setSavingReceipt] = useState(false);

  // SMS Forwarder Webhook Status
  const [webhookStatus, setWebhookStatus] = useState<{
    secretConfigured: boolean;
    firestoreReady: boolean;
    ready: boolean;
  } | null>(null);
  const [copiedWebhookKey, setCopiedWebhookKey] = useState<string | null>(null);
  const [customWebhookBase, setCustomWebhookBase] = useState<string>(() => {
    try {
      return window.localStorage.getItem('fftour_webhook_base_url') || '';
    } catch {
      return '';
    }
  });

  const isLocalNativeOrigin =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.protocol === 'capacitor:');

  const normalizeWebhookBaseUrl = (raw: string): string => {
    let val = raw.trim();
    if (!val) return '';
    // Unwrap accidental Google redirect links (e.g. https://www.google.com/url?sa=E&q=https://...)
    try {
      const parsed = new URL(val);
      if (parsed.hostname.includes('google.') && parsed.pathname === '/url') {
        const target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
        if (target) val = target.trim();
      }
    } catch {
      // Keep raw value while user is still typing
    }
    return val
      .replace(/\/api\/webhooks\/sms\/?$/i, '')
      .replace(/\/+$/, '');
  };

  const hasGoogleRedirectInBase = /google\.[^/]+\/url\?/i.test(customWebhookBase);
  const cleanCustomBase = normalizeWebhookBaseUrl(customWebhookBase);
  const effectiveBaseUrl =
    cleanCustomBase ||
    (typeof window !== 'undefined' && !isLocalNativeOrigin ? window.location.origin : '');
  const webhookUrl = effectiveBaseUrl
    ? `${effectiveBaseUrl}/api/webhooks/sms`
    : 'https://YOUR-PUBLISHED-URL.run.app/api/webhooks/sms';
  const webhookBodySample = '{"sender":"%from%","message":"%text%"}';

  const handleCustomBaseChange = (val: string) => {
    const cleaned = normalizeWebhookBaseUrl(val);
    setCustomWebhookBase(cleaned);
    try {
      window.localStorage.setItem('fftour_webhook_base_url', cleaned);
    } catch {
      // Ignore storage failures
    }
  };

  useEffect(() => {
    const statusTarget = cleanCustomBase
      ? `${cleanCustomBase}/api/webhooks/sms/status`
      : !isLocalNativeOrigin
        ? '/api/webhooks/sms/status'
        : '';
    if (!statusTarget) {
      setWebhookStatus(null);
      return;
    }
    fetch(statusTarget)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.ready === 'boolean') {
          setWebhookStatus({
            secretConfigured: Boolean(data.secretConfigured),
            firestoreReady: Boolean(data.firestoreReady),
            ready: Boolean(data.ready),
          });
        } else {
          setWebhookStatus(null);
        }
      })
      .catch(() => {
        setWebhookStatus(null);
      });
  }, [isLocalNativeOrigin, cleanCustomBase]);

  const copyWebhookSnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWebhookKey(key);
      window.setTimeout(() => setCopiedWebhookKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'gatewayReceipts'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as GatewayReceipt), trxKey: d.id }))
          .sort((a, b) => toTsMillis(b.createdAt) - toTsMillis(a.createdAt));
        setReceipts(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'gatewayReceipts');
      }
    );
    return () => unsub();
  }, []);

  const handleSaveChannel = async (id: GatewayMethodId) => {
    const meta = GATEWAY_METHODS_META.find((m) => m.id === id)!;
    const d = drafts[id];
    if (d.enabled && d.receivingNumber.trim().length < 3) {
      setGatewayMsg(`Enter a valid receiving number/ID before enabling ${meta.label}.`);
      return;
    }

    const cleanLogoUrl = d.logoUrl.trim()
      ? sanitizeDisplayImageUrl(d.logoUrl.trim(), '').slice(0, 500)
      : '';

    setSavingMethod(id);
    setGatewayMsg(null);
    try {
      await setDoc(doc(db, 'paymentMethods', id), {
        id,
        label: meta.label,
        enabled: d.enabled,
        receivingNumber: d.receivingNumber.trim().slice(0, 60),
        accountType: (d.accountType.trim() || meta.defaultType).slice(0, 30),
        instructions: d.instructions.trim().slice(0, 200),
        logoUrl: cleanLogoUrl,
        updatedAt: serverTimestamp(),
      });
      setGatewayMsg(
        `${meta.shortTag} saved: ${
          d.enabled ? `OPEN (${d.receivingNumber.trim()})` : 'COMING SOON (Disabled)'
        }.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentMethods/${id}`);
    } finally {
      setSavingMethod(null);
    }
  };

  const handleParseSms = () => {
    const raw = smsText.trim();
    if (!raw) return;

    const result = parsePaymentSms(raw);
    if (!result.ok) {
      setGatewayMsg(`SMS skipped: ${result.reason}`);
      return;
    }

    setRMethod(result.data.method);
    setRAmount(String(result.data.amount));
    setRTrxId(result.data.trxKey);
    if (result.data.senderNumber) {
      setRSender(result.data.senderNumber);
    }
    setGatewayMsg(
      `Detected ${result.data.method.toUpperCase()} payment: ৳${result.data.amount} · TrxID ${result.data.trxKey}`
    );
  };

  const handleAddReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const trxKey = rTrxId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    const amount = Math.round(Number(rAmount));

    if (trxKey.length < 4 || trxKey.length > 40) {
      setGatewayMsg('TrxID must be 4–40 characters (letters/numbers).');
      return;
    }
    if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
      setGatewayMsg('Receipt amount must be between ৳10 and ৳100,000.');
      return;
    }

    setSavingReceipt(true);
    setGatewayMsg(null);
    try {
      await setDoc(doc(db, 'gatewayReceipts', trxKey), {
        trxKey,
        method: rMethod,
        amount,
        senderNumber: rSender.trim().slice(0, 40),
        claimed: false,
        createdAt: serverTimestamp(),
      });
      setRTrxId('');
      setRSender('');
      setSmsText('');
      setGatewayMsg(
        `Synced TrxID "${trxKey}" (৳${amount} · ${rMethod.toUpperCase()}) for instant auto-verification!`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `gatewayReceipts/${trxKey}`);
    } finally {
      setSavingReceipt(false);
    }
  };

  return (
    <div className="space-y-6">
      {gatewayMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-400/45 text-xs text-emerald-200">
          {gatewayMsg}
        </div>
      )}

      {/* 1. Payment Methods Configuration */}
      <section className="p-5 rounded-2xl glass-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <CreditCard className="w-4 h-4 text-emerald-400" />
              <span>Payment Channels & Receiving Numbers</span>
            </div>
            <p className="text-xs text-emerald-200/65 mt-0.5">
              Only enabled methods with a receiving number appear in the Deposit section. Disabled channels stay hidden from players.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {GATEWAY_METHODS_META.map((meta) => {
            const draft = drafts[meta.id];
            return (
              <div
                key={meta.id}
                className={`p-4 rounded-xl border space-y-3 text-xs ${
                  draft.enabled
                    ? 'glass-subpanel border-emerald-400/45'
                    : 'bg-[#040807]/60 border-emerald-500/15'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{meta.label}</div>
                    <div className="text-[11px] text-emerald-200/60">
                      Status: {draft.enabled ? 'Visible to Players' : 'Hidden from Players'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDrafts((prev) => ({
                        ...prev,
                        [meta.id]: { ...prev[meta.id], enabled: !prev[meta.id].enabled },
                      }))
                    }
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                      draft.enabled
                        ? 'bg-emerald-500 text-[#040807]'
                        : 'bg-[#040807] border border-emerald-500/30 text-emerald-200'
                    }`}
                  >
                    {draft.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="sm:col-span-2 block space-y-1">
                    <span className="text-emerald-100/80">Receiving Number / ID</span>
                    <input
                      type="text"
                      maxLength={60}
                      value={draft.receivingNumber}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [meta.id]: { ...prev[meta.id], receivingNumber: e.target.value },
                        }))
                      }
                      placeholder={meta.placeholder}
                      className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-emerald-100/80">Account Type</span>
                    <input
                      type="text"
                      maxLength={30}
                      value={draft.accountType}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [meta.id]: { ...prev[meta.id], accountType: e.target.value },
                        }))
                      }
                      placeholder={meta.defaultType}
                      className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>

                {/* Custom Payment Gateway Logo (Upload or URL) */}
                <div className="p-2.5 rounded-lg bg-[#040807]/55 border border-emerald-500/20 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-white border border-white/25 flex items-center justify-center overflow-hidden shrink-0">
                        {draft.logoUrl.trim() ? (
                          <img
                            src={sanitizeDisplayImageUrl(draft.logoUrl, '')}
                            alt={`${meta.shortTag} logo preview`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain p-0.5"
                          />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-slate-500" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-white truncate">
                          {meta.shortTag} Logo
                        </div>
                        <div className="text-[10px] text-emerald-200/55 truncate">
                          {draft.logoUrl.trim() ? 'Custom logo active' : 'Using default built-in logo'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <label className="min-h-[32px] px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingLogoMethod === meta.id ? '...' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            void handleUploadGatewayLogo(meta.id, e.target.files?.[0]);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                      {draft.logoUrl.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            setDrafts((prev) => ({
                              ...prev,
                              [meta.id]: { ...prev[meta.id], logoUrl: '' },
                            }))
                          }
                          className="min-h-[32px] px-2 py-1 rounded-md bg-black/40 border border-white/15 text-emerald-100/70 hover:text-white text-[10px] font-semibold cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    maxLength={500}
                    value={draft.logoUrl}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [meta.id]: { ...prev[meta.id], logoUrl: e.target.value },
                      }))
                    }
                    placeholder={`Paste ${meta.shortTag} logo URL (https://...)`}
                    className="w-full px-2.5 py-1.5 rounded-md bg-[#040807]/85 border border-emerald-500/20 text-[11px] text-white focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    maxLength={200}
                    value={draft.instructions}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [meta.id]: { ...prev[meta.id], instructions: e.target.value },
                      }))
                    }
                    placeholder="Optional note (e.g. Use Send Money only)"
                    className="flex-1 px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    disabled={savingMethod === meta.id}
                    onClick={() => handleSaveChannel(meta.id)}
                    className="min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] font-semibold hover:bg-emerald-400 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingMethod === meta.id ? 'Saving...' : 'Save'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Auto SMS Forwarder Webhook Setup (Easy Guide) */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Zap className="w-4 h-4 text-emerald-400" />
              <span>Auto SMS Forwarder Webhook (bKash / Nagad / Rocket)</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              যে ফোনে পেমেন্ট সিম থাকে সেখান থেকে ইনকামিং SMS অটোমেটিক পাঠালে ইউজারের ডিপোজিট সাথে সাথে অটো-অ্যাপ্রুভ হবে।
            </p>
          </div>
          {webhookStatus && (
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                webhookStatus.ready
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                  : 'bg-amber-950/60 border-amber-400/45 text-amber-200'
              }`}
            >
              {webhookStatus.ready
                ? 'Webhook Ready'
                : !webhookStatus.secretConfigured
                  ? 'Secret Needed'
                  : 'Firebase Key Needed'}
            </span>
          )}
        </div>

        {isLocalNativeOrigin && (
          <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-400/40 space-y-2">
            <div className="text-[11px] font-bold text-amber-200">
              আপনি APK থেকে দেখছেন — আপনার Cloudflare Worker বা Live Server URL বসান
            </div>
            <input
              type="url"
              value={customWebhookBase}
              onChange={(e) => handleCustomBaseChange(e.target.value)}
              placeholder="https://ff-tour-sms.your-name.workers.dev"
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/90 border border-amber-400/35 text-white text-[11px] focus:outline-none focus:border-amber-300"
            />
            <p className="text-[10px] text-amber-100/75 leading-relaxed">
              ফ্রি ও কার্ড ছাড়া ২৪/৭ চালাতে <code className="text-amber-200">cloudflare-worker/sms-webhook-worker.js</code> ফাইলটি Cloudflare Workers-এ ডিপ্লয় করে আপনার <code className="text-amber-200">workers.dev</code> URL এখানে দিন এবং SMS Forwarder-এ <strong>POST</strong> সিলেক্ট করুন।
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl glass-subpanel space-y-2">
            <div className="text-[11px] font-bold text-emerald-300">1. Webhook URL (POST)</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate px-2.5 py-2 rounded-lg bg-[#040807]/90 border border-emerald-500/25 text-white text-[11px]">
                {webhookUrl}
              </code>
              <button
                type="button"
                onClick={() => void copyWebhookSnippet('url', webhookUrl)}
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500 text-[#040807] font-bold cursor-pointer inline-flex items-center gap-1 shrink-0"
              >
                {copiedWebhookKey === 'url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedWebhookKey === 'url' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="text-[11px] text-emerald-200/70">
              Request Type: <strong className="text-white">POST</strong> · Header: <strong className="text-white">x-webhook-secret</strong>
            </div>
            <div className="text-[10px] text-amber-200/85 leading-relaxed">
              সতর্কতা: SMS Forwarder-এ সরাসরি এই URL-টি পেস্ট করুন। <code className="text-amber-100">google.com/url?sa=E&amp;q=</code> যুক্ত কোনো লিংক দিলে Forwarder-এ <strong>Success</strong> দেখালেও SMS সার্ভারে পৌঁছাবে না।
            </div>
            {hasGoogleRedirectInBase && (
              <div className="text-[10px] text-red-300 font-semibold">
                Google redirect লিংক শনাক্ত হয়েছিল — অটোমেটিক পরিষ্কার করা হয়েছে।
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl glass-subpanel space-y-2">
            <div className="text-[11px] font-bold text-emerald-300">2. JSON Body Template</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate px-2.5 py-2 rounded-lg bg-[#040807]/90 border border-emerald-500/25 text-white text-[11px]">
                {webhookBodySample}
              </code>
              <button
                type="button"
                onClick={() => void copyWebhookSnippet('body', webhookBodySample)}
                className="min-h-[34px] px-3 py-1.5 rounded-lg glass-subpanel border border-emerald-500/35 text-emerald-200 font-bold cursor-pointer inline-flex items-center gap-1 shrink-0"
              >
                {copiedWebhookKey === 'body' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedWebhookKey === 'body' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="text-[11px] text-emerald-200/70">
              Content-Type: <strong className="text-white">application/json</strong>
            </div>
          </div>
        </div>

        <ol className="list-decimal list-inside space-y-1 text-[11px] text-emerald-100/80 leading-relaxed">
          <li>
            AI Studio থেকে অ্যাপটি <strong>Publish</strong> করুন যাতে একটি আসল লাইভ পাবলিক সার্ভার URL পাওয়া যায় (নইলে <code className="text-amber-300">HTTP 404</code> আসবে)।
          </li>
          <li>
            <strong>Settings → Secrets</strong>-এ <code className="text-emerald-300">SMS_WEBHOOK_SECRET</code> ও <code className="text-emerald-300">FIREBASE_SERVICE_ACCOUNT_JSON</code> সেট করা থাকতে হবে।
          </li>
          <li>
            SMS Forwarder-এ Sender filter: <code className="text-emerald-300">bKash</code>, <code className="text-emerald-300">16247</code>, <code className="text-emerald-300">Nagad</code>, <code className="text-emerald-300">16167</code>, <code className="text-emerald-300">16216</code>।
          </li>
          <li>
            URL সেটিংয়ে <strong>Request Type = POST</strong> (GET নয়!), উপরের Published Webhook URL, <code className="text-emerald-300">x-webhook-secret</code> হেডার এবং JSON Body বসিয়ে সেভ করুন। (Send Money / OTP SMS অটো ইগনোর হবে!)
          </li>
        </ol>
      </section>

      {/* 3. Sync Received Payments (Auto-Verify TrxID Pool) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddReceipt}
          className="lg:col-span-5 p-5 rounded-2xl glass-panel space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Zap className="w-4 h-4 text-cyan-300" />
            <span>Sync Incoming Payment (Auto-Verify Feed)</span>
          </div>
          <p className="text-emerald-200/65 leading-relaxed">
            Paste a payment SMS or enter the received TrxID and amount. When the player submits this TrxID, their wallet is credited automatically in seconds.
          </p>

          <div className="space-y-1.5">
            <span className="text-emerald-100/80">Paste bKash / Nagad / Rocket SMS (Optional)</span>
            <textarea
              rows={2}
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              placeholder="You have received Tk 500.00 from 017XXXXXXXX. TrxID BKS94M2X8Q..."
              className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
            <button
              type="button"
              onClick={handleParseSms}
              className="px-3 py-1.5 rounded-lg glass-subpanel text-cyan-300 font-semibold hover:text-white cursor-pointer"
            >
              Auto-Extract TrxID & Amount
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-emerald-100/80">Method</span>
              <select
                value={rMethod}
                onChange={(e) => setRMethod(e.target.value as GatewayMethodId)}
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              >
                {GATEWAY_METHODS_META.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.shortTag}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-emerald-100/80">Amount (৳)</span>
              <input
                type="number"
                min={10}
                max={100000}
                required
                value={rAmount}
                onChange={(e) => setRAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-emerald-100/80">Received TrxID *</span>
              <input
                type="text"
                required
                minLength={4}
                maxLength={40}
                value={rTrxId}
                onChange={(e) => setRTrxId(e.target.value)}
                placeholder="BKS94M2X8Q"
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white uppercase focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-emerald-100/80">Sender (Optional)</span>
              <input
                type="text"
                maxLength={40}
                value={rSender}
                onChange={(e) => setRSender(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={savingReceipt}
            className="w-full min-h-[42px] py-2 px-4 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold hover:brightness-110 cursor-pointer disabled:opacity-50"
          >
            {savingReceipt ? 'Syncing Receipt...' : 'Add to Auto-Verify Pool'}
          </button>
        </form>

        <div className="lg:col-span-7 rounded-2xl glass-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-emerald-500/20 flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Synced Incoming Receipts</h3>
            <span className="text-xs text-emerald-200/65 tabular-nums">
              {receipts.length} Total
            </span>
          </div>

          {receipts.length === 0 ? (
            <div className="p-8 text-center text-xs text-emerald-200/65">
              No incoming TrxIDs synced yet. Any player deposit without a matching synced TrxID goes straight to the Pending Finance queue.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">TrxID</th>
                    <th className="py-2.5 px-3 font-medium">Channel</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-3 font-medium">State</th>
                    <th className="py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-500/15">
                  {receipts.map((rec) => (
                    <tr key={rec.trxKey} className="hover:bg-emerald-500/10">
                      <td className="py-2.5 px-3 font-semibold text-white">{rec.trxKey}</td>
                      <td className="py-2.5 px-3 uppercase text-emerald-200/80">{rec.method}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-400 tabular-nums">
                        ৳{rec.amount.toLocaleString()}
                      </td>
                      <td className="py-1.5 px-2.5">
                        {rec.claimed ? (
                          <span className="text-cyan-300 font-semibold">Auto-Credited</span>
                        ) : (
                          <span className="text-emerald-400">Ready</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-right">
                        {!rec.claimed && (
                          <button
                            type="button"
                            onClick={() => deleteDoc(doc(db, 'gatewayReceipts', rec.trxKey))}
                            className="p-1.5 rounded text-red-400 hover:bg-red-500/15 cursor-pointer"
                            aria-label="Remove receipt"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Dedicated Companion App SMS Sync Accounts (direct Firebase write, zero Cloudflare needed) */}
      <AdminSmsSyncAgentsSection currentProfile={currentProfile} />
    </div>
  );
}

function isoToLocalDatetimeInput(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function localDatetimeInputToIso(localVal: string): string {
  const trimmed = localVal.trim();
  if (!trimmed) return '';
  const ts = Date.parse(trimmed);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toISOString();
}

function AdminSettingsSection({
  appConfig,
  adminToken,
  onPreviewWelcomePopup,
  onPreviewUpdateScreen,
  onPreviewMaintenanceScreen,
  onPreviewSplashScreen,
}: {
  appConfig: AppConfig;
  adminToken: string;
  onPreviewWelcomePopup: () => void;
  onPreviewUpdateScreen: () => void;
  onPreviewMaintenanceScreen: () => void;
  onPreviewSplashScreen: () => void;
}) {
  const defaultAppLogo = DEFAULT_APP_CONFIG.appLogoUrl || DEFAULT_APP_LOGO_URL;
  const defaultBannerImg =
    DEFAULT_APP_CONFIG.arenaBannerImage || './src/assets/images/arena_promo_banner_1795958957588.jpg';
  const [arenaBannerEnabled, setArenaBannerEnabled] = useState(
    appConfig.arenaBannerEnabled ?? true
  );
  const [arenaBannerImage, setArenaBannerImage] = useState(
    appConfig.arenaBannerImage || defaultBannerImg
  );
  const [arenaBannerImages, setArenaBannerImages] = useState<string[]>(
    appConfig.arenaBannerImages && appConfig.arenaBannerImages.length > 0
      ? appConfig.arenaBannerImages
      : [appConfig.arenaBannerImage || defaultBannerImg]
  );
  const [newSlideUrl, setNewSlideUrl] = useState('');
  const [arenaBannerTag, setArenaBannerTag] = useState(
    appConfig.arenaBannerTag || DEFAULT_APP_CONFIG.arenaBannerTag || 'Active Tournament Operations'
  );
  const [arenaBannerTitle, setArenaBannerTitle] = useState(
    appConfig.arenaBannerTitle ||
      DEFAULT_APP_CONFIG.arenaBannerTitle ||
      'Deploy Into Verified Free Fire Custom Rooms'
  );
  const [arenaBannerSubtitle, setArenaBannerSubtitle] = useState(
    appConfig.arenaBannerSubtitle || DEFAULT_APP_CONFIG.arenaBannerSubtitle || ''
  );
  const [supportCardEnabled, setSupportCardEnabled] = useState(
    appConfig.supportCardEnabled ?? true
  );
  const [tutorialEnabled, setTutorialEnabled] = useState(appConfig.tutorialEnabled ?? true);
  const [tutorialUrl, setTutorialUrl] = useState(appConfig.tutorialUrl || '');
  const [disabledSubModes, setDisabledSubModes] = useState<string[]>(
    appConfig.disabledSubModes || []
  );
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [bannerPreviewFailed, setBannerPreviewFailed] = useState(false);

  const [appTheme, setAppTheme] = useState<AppThemeId>(
    appConfig.appTheme || DEFAULT_APP_CONFIG.appTheme || 'navy_glass'
  );
  const [appDarkMode, setAppDarkMode] = useState<boolean>(
    appConfig.appDarkMode ?? DEFAULT_APP_CONFIG.appDarkMode ?? true
  );
  const [appLogoUrl, setAppLogoUrl] = useState(
    appConfig.appLogoUrl || defaultAppLogo
  );
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false);
  const [splashTitle, setSplashTitle] = useState(
    appConfig.splashTitle || DEFAULT_APP_CONFIG.splashTitle || 'FF TOUR'
  );
  const [splashSubtitle, setSplashSubtitle] = useState(
    appConfig.splashSubtitle || DEFAULT_APP_CONFIG.splashSubtitle || ''
  );
  const [splashLoadingText, setSplashLoadingText] = useState(
    appConfig.splashLoadingText || DEFAULT_APP_CONFIG.splashLoadingText || ''
  );
  const [splashFooterText, setSplashFooterText] = useState(
    appConfig.splashFooterText || DEFAULT_APP_CONFIG.splashFooterText || ''
  );
  const [supportTelegram, setSupportTelegram] = useState(appConfig.supportTelegram);
  const [headerTickerText, setHeaderTickerText] = useState(
    appConfig.headerTickerText || DEFAULT_APP_CONFIG.headerTickerText || ''
  );
  const [popupEnabled, setPopupEnabled] = useState(appConfig.popupEnabled);
  const [welcomeTitle, setWelcomeTitle] = useState(appConfig.welcomeTitle);
  const [welcomeBody, setWelcomeBody] = useState(appConfig.welcomeBody);
  const [officialChannelLabel, setOfficialChannelLabel] = useState(
    appConfig.officialChannelLabel || DEFAULT_APP_CONFIG.officialChannelLabel
  );
  const [officialChannelUrl, setOfficialChannelUrl] = useState(appConfig.officialChannelUrl);
  const [supportGroupLabel, setSupportGroupLabel] = useState(
    appConfig.supportGroupLabel || DEFAULT_APP_CONFIG.supportGroupLabel
  );
  const [supportGroupUrl, setSupportGroupUrl] = useState(appConfig.supportGroupUrl);

  const [depositPresetsInput, setDepositPresetsInput] = useState(() =>
    sanitizeDepositPresets(appConfig.depositPresets).join(', ')
  );
  const [minWithdrawalInput, setMinWithdrawalInput] = useState(
    String(appConfig.minWithdrawal ?? DEFAULT_APP_CONFIG.minWithdrawal ?? 50)
  );
  const [dailyWithdrawLimitCountInput, setDailyWithdrawLimitCountInput] = useState(
    String(appConfig.dailyWithdrawLimitCount ?? DEFAULT_APP_CONFIG.dailyWithdrawLimitCount ?? 0)
  );
  const [dailyWithdrawLimitAmountInput, setDailyWithdrawLimitAmountInput] = useState(
    String(appConfig.dailyWithdrawLimitAmount ?? DEFAULT_APP_CONFIG.dailyWithdrawLimitAmount ?? 0)
  );
  const [appUpdateEnabled, setAppUpdateEnabled] = useState(Boolean(appConfig.appUpdateEnabled));
  const [appUpdateVersion, setAppUpdateVersion] = useState(
    appConfig.appUpdateVersion || DEFAULT_APP_CONFIG.appUpdateVersion || 'v2.0.0'
  );
  const [appUpdateTitle, setAppUpdateTitle] = useState(
    appConfig.appUpdateTitle || DEFAULT_APP_CONFIG.appUpdateTitle || 'New Update Available!'
  );
  const [appUpdateBody, setAppUpdateBody] = useState(
    appConfig.appUpdateBody || DEFAULT_APP_CONFIG.appUpdateBody || ''
  );
  const [appUpdateUrl, setAppUpdateUrl] = useState(appConfig.appUpdateUrl || '');

  const [appMaintenanceEnabled, setAppMaintenanceEnabled] = useState(
    Boolean(appConfig.appMaintenanceEnabled)
  );
  const [appMaintenanceTitle, setAppMaintenanceTitle] = useState(
    appConfig.appMaintenanceTitle || DEFAULT_APP_CONFIG.appMaintenanceTitle || 'অ্যাপটি এখন বন্ধ আছে'
  );
  const [appMaintenanceReason, setAppMaintenanceReason] = useState(
    appConfig.appMaintenanceReason || DEFAULT_APP_CONFIG.appMaintenanceReason || ''
  );
  const [appMaintenanceReopenLocal, setAppMaintenanceReopenLocal] = useState(
    isoToLocalDatetimeInput(appConfig.appMaintenanceReopenIso)
  );
  const [devName, setDevName] = useState(appConfig.devName || '');
  const [devRole, setDevRole] = useState(
    appConfig.devRole || DEFAULT_APP_CONFIG.devRole || 'App Developer & Founder'
  );
  const [devPhotoUrl, setDevPhotoUrl] = useState(appConfig.devPhotoUrl || '');
  const [devBio, setDevBio] = useState(appConfig.devBio || '');
  const [devTelegram, setDevTelegram] = useState(appConfig.devTelegram || '');
  const [devWhatsapp, setDevWhatsapp] = useState(appConfig.devWhatsapp || '');
  const [devEmail, setDevEmail] = useState(appConfig.devEmail || '');
  const [devWebsite, setDevWebsite] = useState(appConfig.devWebsite || '');
  const [devYoutube, setDevYoutube] = useState(appConfig.devYoutube || '');

  const [saving, setSaving] = useState(false);
  const [applyingThemeId, setApplyingThemeId] = useState<AppThemeId | null>(null);
  const [themeError, setThemeError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setAppTheme(appConfig.appTheme || DEFAULT_APP_CONFIG.appTheme || 'navy_glass');
    setHeaderTickerText(appConfig.headerTickerText || DEFAULT_APP_CONFIG.headerTickerText || '');
    setAppDarkMode(appConfig.appDarkMode ?? DEFAULT_APP_CONFIG.appDarkMode ?? true);
    setAppLogoUrl(appConfig.appLogoUrl || defaultAppLogo);
    setLogoPreviewFailed(false);
    setSplashTitle(appConfig.splashTitle || DEFAULT_APP_CONFIG.splashTitle || 'FF TOUR');
    setDepositPresetsInput(sanitizeDepositPresets(appConfig.depositPresets).join(', '));
    setSplashSubtitle(appConfig.splashSubtitle || DEFAULT_APP_CONFIG.splashSubtitle || '');
    setSplashLoadingText(appConfig.splashLoadingText || DEFAULT_APP_CONFIG.splashLoadingText || '');
    setSplashFooterText(appConfig.splashFooterText || DEFAULT_APP_CONFIG.splashFooterText || '');
    setArenaBannerEnabled(appConfig.arenaBannerEnabled ?? true);
    setArenaBannerImage(appConfig.arenaBannerImage || defaultBannerImg);
    setArenaBannerImages(
      appConfig.arenaBannerImages && appConfig.arenaBannerImages.length > 0
        ? appConfig.arenaBannerImages
        : [appConfig.arenaBannerImage || defaultBannerImg]
    );
    setArenaBannerTag(
      appConfig.arenaBannerTag || DEFAULT_APP_CONFIG.arenaBannerTag || 'Active Tournament Operations'
    );
    setArenaBannerTitle(
      appConfig.arenaBannerTitle ||
        DEFAULT_APP_CONFIG.arenaBannerTitle ||
        'Deploy Into Verified Free Fire Custom Rooms'
    );
    setArenaBannerSubtitle(
      appConfig.arenaBannerSubtitle || DEFAULT_APP_CONFIG.arenaBannerSubtitle || ''
    );
    setSupportCardEnabled(appConfig.supportCardEnabled ?? true);
    setTutorialEnabled(appConfig.tutorialEnabled ?? true);
    setTutorialUrl(appConfig.tutorialUrl || '');
    setDisabledSubModes(appConfig.disabledSubModes || []);
    setBannerPreviewFailed(false);
    setSupportTelegram(appConfig.supportTelegram || '');
    setPopupEnabled(appConfig.popupEnabled ?? true);
    setWelcomeTitle(appConfig.welcomeTitle || DEFAULT_APP_CONFIG.welcomeTitle);
    setWelcomeBody(appConfig.welcomeBody || DEFAULT_APP_CONFIG.welcomeBody);
    setOfficialChannelLabel(
      appConfig.officialChannelLabel || DEFAULT_APP_CONFIG.officialChannelLabel
    );
    setOfficialChannelUrl(appConfig.officialChannelUrl || '');
    setSupportGroupLabel(
      appConfig.supportGroupLabel || DEFAULT_APP_CONFIG.supportGroupLabel
    );
    setSupportGroupUrl(appConfig.supportGroupUrl || '');
    setMinWithdrawalInput(
      String(appConfig.minWithdrawal ?? DEFAULT_APP_CONFIG.minWithdrawal ?? 50)
    );
    setDailyWithdrawLimitCountInput(
      String(appConfig.dailyWithdrawLimitCount ?? DEFAULT_APP_CONFIG.dailyWithdrawLimitCount ?? 0)
    );
    setDailyWithdrawLimitAmountInput(
      String(appConfig.dailyWithdrawLimitAmount ?? DEFAULT_APP_CONFIG.dailyWithdrawLimitAmount ?? 0)
    );
    setAppUpdateEnabled(Boolean(appConfig.appUpdateEnabled));
    setAppUpdateVersion(
      appConfig.appUpdateVersion || DEFAULT_APP_CONFIG.appUpdateVersion || 'v2.0.0'
    );
    setAppUpdateTitle(
      appConfig.appUpdateTitle || DEFAULT_APP_CONFIG.appUpdateTitle || 'New Update Available!'
    );
    setAppUpdateBody(appConfig.appUpdateBody || DEFAULT_APP_CONFIG.appUpdateBody || '');
    setAppUpdateUrl(appConfig.appUpdateUrl || '');
    setAppMaintenanceEnabled(Boolean(appConfig.appMaintenanceEnabled));
    setAppMaintenanceTitle(
      appConfig.appMaintenanceTitle ||
        DEFAULT_APP_CONFIG.appMaintenanceTitle ||
        'অ্যাপটি এখন বন্ধ আছে'
    );
    setAppMaintenanceReason(
      appConfig.appMaintenanceReason || DEFAULT_APP_CONFIG.appMaintenanceReason || ''
    );
    setAppMaintenanceReopenLocal(isoToLocalDatetimeInput(appConfig.appMaintenanceReopenIso));
    setDevName(appConfig.devName || '');
    setDevRole(appConfig.devRole || DEFAULT_APP_CONFIG.devRole || 'App Developer & Founder');
    setDevPhotoUrl(appConfig.devPhotoUrl || '');
    setDevBio(appConfig.devBio || '');
    setDevTelegram(appConfig.devTelegram || '');
    setDevWhatsapp(appConfig.devWhatsapp || '');
    setDevEmail(appConfig.devEmail || '');
    setDevWebsite(appConfig.devWebsite || '');
    setDevYoutube(appConfig.devYoutube || '');
  }, [appConfig, defaultBannerImg, defaultAppLogo]);

  const resolvedSupportLink = normalizeExternalTelegramUrl(supportTelegram);
  const resolvedChannelLink = normalizeExternalTelegramUrl(officialChannelUrl);
  const resolvedGroupLink = normalizeExternalTelegramUrl(supportGroupUrl);
  const resolvedLogoPreview = logoPreviewFailed
    ? defaultAppLogo
    : sanitizeDisplayImageUrl(appLogoUrl, defaultAppLogo);
  const resolvedBannerPreview = bannerPreviewFailed
    ? defaultBannerImg
    : sanitizeDisplayImageUrl(arenaBannerImages[0] || arenaBannerImage, defaultBannerImg);

  const handleUploadLogoFile = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback('Only PNG, JPG, or WEBP logo images are supported.');
      return;
    }
    if (file.size > 1_500_000) {
      setFeedback('Logo image must be under 1.5 MB.');
      return;
    }
    setUploadingLogo(true);
    setFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/upload-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setFeedback(
          data.error ||
            'Logo upload endpoint unavailable here. Paste a direct HTTPS logo URL below.'
        );
      } else {
        setAppLogoUrl(data.url);
        setLogoPreviewFailed(false);
        setFeedback('App logo uploaded. Click "Save Arena & App Settings" to publish live.');
      }
    } catch {
      setFeedback(
        'Upload server unreachable (static mode). Paste a direct HTTPS image URL for the app logo.'
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleUploadBannerFile = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback('Only PNG, JPG, or WEBP banner images are supported.');
      return;
    }
    if (file.size > 1_500_000) {
      setFeedback('Banner image must be under 1.5 MB.');
      return;
    }
    setUploadingBanner(true);
    setFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/upload-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setFeedback(
          data.error ||
            'Banner upload endpoint unavailable here. Paste a direct HTTPS image URL or pick a preset below.'
        );
      } else {
        setArenaBannerImage(data.url);
        setArenaBannerImages((prev) =>
          [data.url, ...prev.filter((u) => u !== data.url)].slice(0, 5)
        );
        setBannerPreviewFailed(false);
        setFeedback('Arena banner picture uploaded. Click "Save Arena & App Settings" to publish.');
      }
    } catch {
      setFeedback(
        'Upload server unreachable (static mode). Paste a direct HTTPS image URL or choose a preset image.'
      );
    } finally {
      setUploadingBanner(false);
    }
  };

  const buildSettingsPayload = (
    themeToSave: AppThemeId,
    overrides?: {
      appDarkMode?: boolean;
      arenaBannerEnabled?: boolean;
      supportCardEnabled?: boolean;
      tutorialEnabled?: boolean;
      disabledSubModes?: string[];
      depositPresets?: number[];
      arenaBannerImages?: string[];
      appUpdateEnabled?: boolean;
      appMaintenanceEnabled?: boolean;
      minWithdrawal?: number;
      dailyWithdrawLimitCount?: number;
      dailyWithdrawLimitAmount?: number;
      appMaintenanceReopenIso?: string;
    }
  ) => {
    const cleanTitle = welcomeTitle.trim().slice(0, 100) || DEFAULT_APP_CONFIG.welcomeTitle;
    const cleanBody = welcomeBody.trim().slice(0, 1000) || DEFAULT_APP_CONFIG.welcomeBody;
    const cleanChannelLabel =
      officialChannelLabel.trim().slice(0, 40) || DEFAULT_APP_CONFIG.officialChannelLabel;
    const cleanGroupLabel =
      supportGroupLabel.trim().slice(0, 40) || DEFAULT_APP_CONFIG.supportGroupLabel;
    const cleanLogoUrl = sanitizeDisplayImageUrl(appLogoUrl, defaultAppLogo).slice(0, 500);
    const cleanSplashTitle =
      splashTitle.trim().slice(0, 80) || DEFAULT_APP_CONFIG.splashTitle || 'FF TOUR';
    const cleanSplashSubtitle = splashSubtitle.trim().slice(0, 140);
    const cleanSplashLoadingText = splashLoadingText.trim().slice(0, 400);
    const cleanSplashFooterText = splashFooterText.trim().slice(0, 120);
    const slideSource = overrides?.arenaBannerImages ?? arenaBannerImages;
    const cleanSlides = slideSource
      .map((s) => sanitizeDisplayImageUrl(s, '').slice(0, 500))
      .filter(Boolean)
      .slice(0, 5);
    const cleanBannerImage =
      cleanSlides[0] || sanitizeDisplayImageUrl(arenaBannerImage, defaultBannerImg).slice(0, 500);
    const cleanBannerTag =
      arenaBannerTag.trim().slice(0, 60) ||
      DEFAULT_APP_CONFIG.arenaBannerTag ||
      'Active Tournament Operations';
    const cleanBannerTitle =
      arenaBannerTitle.trim().slice(0, 120) ||
      DEFAULT_APP_CONFIG.arenaBannerTitle ||
      'Deploy Into Verified Free Fire Custom Rooms';
    const cleanBannerSubtitle =
      arenaBannerSubtitle.trim().slice(0, 300) ||
      DEFAULT_APP_CONFIG.arenaBannerSubtitle ||
      '';
    const cleanDisabled = (overrides?.disabledSubModes ?? disabledSubModes)
      .map((s) => s.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    const cleanDepositPresets = sanitizeDepositPresets(
      overrides?.depositPresets ?? depositPresetsInput
    );
    const parsedMinW = Math.min(
      100000,
      Math.max(10, Math.round(Number(overrides?.minWithdrawal ?? minWithdrawalInput) || 50))
    );
    const parsedDailyCount = Math.min(
      50,
      Math.max(
        0,
        Math.round(Number(overrides?.dailyWithdrawLimitCount ?? dailyWithdrawLimitCountInput) || 0)
      )
    );
    const parsedDailyAmount = Math.min(
      1000000,
      Math.max(
        0,
        Math.round(
          Number(overrides?.dailyWithdrawLimitAmount ?? dailyWithdrawLimitAmountInput) || 0
        )
      )
    );
    const cleanUpdateVersion =
      appUpdateVersion.trim().slice(0, 30) || DEFAULT_APP_CONFIG.appUpdateVersion || 'v2.0.0';
    const cleanUpdateTitle =
      appUpdateTitle.trim().slice(0, 120) ||
      DEFAULT_APP_CONFIG.appUpdateTitle ||
      'New Update Available!';
    const cleanUpdateBody = appUpdateBody.trim().slice(0, 1500);
    const cleanUpdateUrl = appUpdateUrl.trim().slice(0, 400);
    const cleanMaintTitle =
      appMaintenanceTitle.trim().slice(0, 120) ||
      DEFAULT_APP_CONFIG.appMaintenanceTitle ||
      'অ্যাপটি এখন বন্ধ আছে';
    const cleanMaintReason = appMaintenanceReason.trim().slice(0, 1000);
    const cleanReopenIso = (
      overrides?.appMaintenanceReopenIso !== undefined
        ? overrides.appMaintenanceReopenIso
        : localDatetimeInputToIso(appMaintenanceReopenLocal)
    ).slice(0, 40);

    return {
      supportTelegram: supportTelegram.trim().slice(0, 64),
      popupEnabled: Boolean(popupEnabled),
      welcomeTitle: cleanTitle,
      welcomeBody: cleanBody,
      officialChannelLabel: cleanChannelLabel,
      officialChannelUrl: officialChannelUrl.trim().slice(0, 200),
      supportGroupLabel: cleanGroupLabel,
      supportGroupUrl: supportGroupUrl.trim().slice(0, 200),
      appTheme: themeToSave,
      appDarkMode: overrides?.appDarkMode ?? Boolean(appDarkMode),
      appLogoUrl: cleanLogoUrl,
      splashTitle: cleanSplashTitle,
      splashSubtitle: cleanSplashSubtitle,
      splashLoadingText: cleanSplashLoadingText,
      splashFooterText: cleanSplashFooterText,
      arenaBannerEnabled: overrides?.arenaBannerEnabled ?? Boolean(arenaBannerEnabled),
      arenaBannerImage: cleanBannerImage,
      arenaBannerImages: cleanSlides.length > 0 ? cleanSlides : [cleanBannerImage],
      arenaBannerTag: cleanBannerTag,
      arenaBannerTitle: cleanBannerTitle,
      arenaBannerSubtitle: cleanBannerSubtitle,
      supportCardEnabled: overrides?.supportCardEnabled ?? Boolean(supportCardEnabled),
      tutorialEnabled: overrides?.tutorialEnabled ?? Boolean(tutorialEnabled),
      tutorialUrl: tutorialUrl.trim().slice(0, 300),
      disabledSubModes: cleanDisabled,
      depositPresets: cleanDepositPresets,
      minWithdrawal: parsedMinW,
      dailyWithdrawLimitCount: parsedDailyCount,
      dailyWithdrawLimitAmount: parsedDailyAmount,
      defaultMatchRules: sanitizeDefaultMatchRules(appConfig.defaultMatchRules),
      coinsPerKillDefault: Math.max(0, Math.min(1000, Math.round(Number(appConfig.coinsPerKillDefault ?? 1)))),
      verifiedBadgeBenefits:
        typeof appConfig.verifiedBadgeBenefits === 'string' && appConfig.verifiedBadgeBenefits
          ? appConfig.verifiedBadgeBenefits.slice(0, 1500)
          : Array.isArray(appConfig.verifiedBadgeBenefits)
            ? (appConfig.verifiedBadgeBenefits as unknown[]).join('\n').slice(0, 1500)
            : DEFAULT_VERIFIED_BADGE_BENEFITS,
      headerTickerText: headerTickerText.trim().slice(0, 500),
      appUpdateEnabled: overrides?.appUpdateEnabled ?? Boolean(appUpdateEnabled),
      appUpdateVersion: cleanUpdateVersion,
      appUpdateTitle: cleanUpdateTitle,
      appUpdateBody: cleanUpdateBody,
      appUpdateUrl: cleanUpdateUrl,
      appMaintenanceEnabled: overrides?.appMaintenanceEnabled ?? Boolean(appMaintenanceEnabled),
      appMaintenanceTitle: cleanMaintTitle,
      appMaintenanceReason: cleanMaintReason,
      appMaintenanceReopenIso: cleanReopenIso,
      devName: devName.trim().slice(0, 60),
      devRole: devRole.trim().slice(0, 60),
      devPhotoUrl: devPhotoUrl.trim().slice(0, 500),
      devBio: devBio.trim().slice(0, 400),
      devTelegram: devTelegram.trim().slice(0, 100),
      devWhatsapp: devWhatsapp.trim().slice(0, 40),
      devEmail: devEmail.trim().slice(0, 120),
      devWebsite: devWebsite.trim().slice(0, 200),
      devYoutube: devYoutube.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    };
  };

  const handleToggleArenaControlLive = async (
    overrides: {
      appDarkMode?: boolean;
      arenaBannerEnabled?: boolean;
      supportCardEnabled?: boolean;
      tutorialEnabled?: boolean;
      disabledSubModes?: string[];
      depositPresets?: number[];
      appUpdateEnabled?: boolean;
      appMaintenanceEnabled?: boolean;
      minWithdrawal?: number;
      dailyWithdrawLimitCount?: number;
      dailyWithdrawLimitAmount?: number;
      appMaintenanceReopenIso?: string;
    },
    successMsg: string
  ) => {
    setFeedback(null);
    setThemeError(null);
    if (typeof overrides.appDarkMode === 'boolean') {
      document.documentElement.classList.toggle('dark', overrides.appDarkMode);
    }
    try {
      const ref = doc(db, 'appSettings', 'public');
      const partialPayload = {
        ...overrides,
        updatedAt: serverTimestamp(),
      };
      try {
        await updateDoc(ref, partialPayload);
      } catch (updateErr) {
        const code = (updateErr as { code?: string })?.code;
        if (code === 'not-found') {
          await setDoc(ref, buildSettingsPayload(appTheme, overrides));
        } else {
          throw updateErr;
        }
      }
      setFeedback(successMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save live setting.';
      setThemeError(`লাইভ সেটিং সেভ হয়নি: ${msg}`);
      console.error('appSettings live toggle error:', err);
    }
  };

  const handleToggleKey = (key: string, label: string) => {
    const isCurrentlyDisabled = disabledSubModes.includes(key);
    const nextList = isCurrentlyDisabled
      ? disabledSubModes.filter((k) => k !== key)
      : [...disabledSubModes, key];
    setDisabledSubModes(nextList);
    void handleToggleArenaControlLive(
      { disabledSubModes: nextList },
      `${label} turned ${isCurrentlyDisabled ? 'ON' : 'OFF'} live on the Arena page.`
    );
  };

  const handleApplyThemeLive = async (themeId: AppThemeId) => {
    const prevWasLight = appTheme === 'pure_white';
    const nextIsLightTheme = themeId === 'pure_white';
    const nextDarkMode = nextIsLightTheme
      ? false
      : prevWasLight
        ? true
        : Boolean(appDarkMode);
    setAppTheme(themeId);
    setAppDarkMode(nextDarkMode);
    setApplyingThemeId(themeId);
    setFeedback(null);
    setThemeError(null);
    // Apply immediately in DOM so admin sees instant preview
    document.documentElement.dataset.theme = themeId;
    document.documentElement.classList.toggle('dark', nextDarkMode);
    try {
      const ref = doc(db, 'appSettings', 'public');
      try {
        await updateDoc(ref, {
          appTheme: themeId,
          appDarkMode: nextDarkMode,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        const code = (updateErr as { code?: string })?.code;
        if (code === 'not-found') {
          await setDoc(ref, buildSettingsPayload(themeId, { appDarkMode: nextDarkMode }));
        } else {
          throw updateErr;
        }
      }
      const meta = APP_THEMES.find((t) => t.id === themeId);
      setFeedback(
        nextIsLightTheme
          ? 'App theme switched live to Pure White (Normal Light App) for all players!'
          : `App theme switched live to "${meta?.label || themeId}" for all players!`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save theme.';
      setThemeError(`থিম সেভ করা যায়নি: ${msg} — দয়া করে Admin হিসেবে লগইন আছেন কিনা চেক করুন।`);
      console.error('appSettings theme update error:', err);
    } finally {
      setApplyingThemeId(null);
    }
  };

  const handleSaveTickerLive = async () => {
    setFeedback(null);
    setThemeError(null);
    try {
      const ref = doc(db, 'appSettings', 'public');
      try {
        await updateDoc(ref, {
          headerTickerText: headerTickerText.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        const code = (updateErr as { code?: string })?.code;
        if (code === 'not-found') {
          await setDoc(ref, buildSettingsPayload(appTheme));
        } else {
          throw updateErr;
        }
      }
      setFeedback('Header scrolling text (vasoman lekha) saved live!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save ticker text.';
      setThemeError(`Ticker text save hoyni: ${msg}`);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await setDoc(doc(db, 'appSettings', 'public'), buildSettingsPayload(appTheme));
      setFeedback('Theme, Arena Banner Slides, Category Toggles, Support & Welcome Popup saved live!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appSettings/public');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSaveSettings} className="space-y-6">
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-400/40 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {themeError && (
        <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-400/50 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{themeError}</span>
        </div>
      )}

      <section className="p-5 rounded-2xl glass-panel space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Megaphone className="w-4 h-4 text-sky-400" />
          <span>Header Scrolling Text (Vasoman Lekha)</span>
        </div>
        <p className="text-sky-200/65">Header er niche vasoman lekha ekhan theke edit korun. Save dile sob player er app e live dekhabe.</p>
        <textarea
          value={headerTickerText}
          onChange={(e) => setHeaderTickerText(e.target.value)}
          maxLength={500}
          rows={3}
          className="w-full px-3.5 py-3 rounded-xl bg-[#0a1628]/90 border border-sky-500/25 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-sky-400"
          placeholder="স্বাগতম FF TOUR-এ! ..."
        />
        <button
          type="button"
          onClick={() => void handleSaveTickerLive()}
          className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white text-xs font-extrabold cursor-pointer"
        >
          Save Ticker Text Live
        </button>
      </section>

      {/* App Color Theme Selector + Dark / White Mode Toggle */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Palette className="w-4 h-4 text-emerald-400" />
              <span>App Color Theme Control ({APP_THEMES.length} Themes)</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Tap any theme below or switch Dark / White mode live for every player.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !appDarkMode;
                setAppDarkMode(next);
                void handleToggleArenaControlLive(
                  { appDarkMode: next },
                  `Default app mode switched live to ${next ? 'Dark Theme ON' : 'White / Light Theme ON'}!`
                );
              }}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                appDarkMode
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-amber-500/20 border-amber-400/70 text-amber-200'
              }`}
            >
              {appDarkMode ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{appDarkMode ? 'Dark Mode: ON' : 'White Mode: ON'}</span>
            </button>
            <span className="px-3 py-1.5 rounded-lg glass-subpanel text-[11px] font-semibold text-emerald-300">
              Active: {APP_THEMES.find((t) => t.id === appTheme)?.label || 'Emerald Ops'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {APP_THEMES.map((themeItem) => {
            const isSelected = appTheme === themeItem.id;
            const isBusy = applyingThemeId === themeItem.id;
            return (
              <button
                key={themeItem.id}
                type="button"
                disabled={Boolean(applyingThemeId)}
                onClick={() => handleApplyThemeLive(themeItem.id)}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-3 min-h-[112px] ${
                  isSelected
                    ? 'bg-emerald-500/20 border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.28)]'
                    : 'glass-subpanel border-emerald-500/20 hover:border-emerald-400/55'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full border border-white/30 shadow-sm"
                      style={{ backgroundColor: themeItem.accentHex }}
                    />
                    <span
                      className="w-4 h-4 rounded-full border border-white/30 shadow-sm"
                      style={{ backgroundColor: themeItem.secondaryHex }}
                    />
                    <span
                      className={`w-4 h-4 rounded-full border shadow-sm ${
                        themeItem.isLight ? 'border-slate-400' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: themeItem.bgHex }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {themeItem.isLight && (
                      <span className="text-[9px] font-bold uppercase tracking-wider text-sky-400">
                        Light
                      </span>
                    )}
                    {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-bold text-white">
                    {isBusy ? 'Applying...' : themeItem.label}
                  </div>
                  <div className="text-[11px] text-emerald-200/65 mt-0.5 leading-snug">
                    {themeItem.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* App Logo & Loading (Splash) Screen Customization */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <span>App Logo &amp; Loading Screen (Splash) Settings</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              অ্যাপ ওপেন করার সময় যে লোগো, ০%-১০০% লোডিং স্ক্রিন ও লেখা দেখায় সেগুলো এখান থেকে কাস্টমাইজ করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={onPreviewSplashScreen}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Loading Screen (0% → 100%)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl glass-subpanel border border-emerald-500/20 flex flex-col items-center justify-center gap-3 text-center">
            <div className="w-24 h-24 rounded-2xl border border-emerald-400/40 bg-black/30 p-1.5 flex items-center justify-center overflow-hidden shadow-lg">
              <img
                src={resolvedLogoPreview}
                alt="App Logo Preview"
                onError={() => setLogoPreviewFailed(true)}
                className="w-full h-full object-contain rounded-xl"
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingLogo ? 'Uploading...' : 'Upload Logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadLogoFile(e.target.files?.[0]);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setAppLogoUrl(defaultAppLogo);
                  setLogoPreviewFailed(false);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg glass-panel border border-emerald-500/25 text-emerald-100/80 hover:text-white font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
            <div className="w-full text-left">
              <label className="block text-[10px] uppercase tracking-wider text-emerald-300/80 mb-1">
                App Logo Image URL (HTTPS or ./app-logo.png)
              </label>
              <input
                type="text"
                value={appLogoUrl}
                onChange={(e) => {
                  setAppLogoUrl(e.target.value);
                  setLogoPreviewFailed(false);
                }}
                maxLength={500}
                placeholder="https://example.com/logo.png"
                className="w-full px-3 py-2 rounded-lg input-cyber text-xs"
              />
            </div>
          </div>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-emerald-300/80 mb-1">
                Loading Screen Title
              </label>
              <input
                type="text"
                value={splashTitle}
                onChange={(e) => setSplashTitle(e.target.value)}
                maxLength={80}
                placeholder="FF TOUR"
                className="w-full px-3 py-2 rounded-lg input-cyber text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-emerald-300/80 mb-1">
                Loading Screen Subtitle
              </label>
              <input
                type="text"
                value={splashSubtitle}
                onChange={(e) => setSplashSubtitle(e.target.value)}
                maxLength={140}
                placeholder="বাংলাদেশের সেরা Free Fire টুর্নামেন্ট প্ল্যাটফর্ম"
                className="w-full px-3 py-2 rounded-lg input-cyber text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-emerald-300/80 mb-1">
                Loading Status Lines (এক লাইনে একটি লেখা — ০% থেকে ১০০% হওয়ার সময় ঘুরবে)
              </label>
              <textarea
                rows={4}
                value={splashLoadingText}
                onChange={(e) => setSplashLoadingText(e.target.value)}
                maxLength={400}
                placeholder={'সার্ভারের সাথে সংযোগ স্থাপন করা হচ্ছে...\nলাইভ টুর্নামেন্ট ও রুম ডাটা লোড হচ্ছে...'}
                className="w-full px-3 py-2 rounded-lg input-cyber text-xs leading-relaxed"
              />
              <div className="text-[10px] text-emerald-200/50 mt-1 text-right">
                {splashLoadingText.length}/400
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-emerald-300/80 mb-1">
                Loading Footer Text
              </label>
              <input
                type="text"
                value={splashFooterText}
                onChange={(e) => setSplashFooterText(e.target.value)}
                maxLength={120}
                placeholder="নিরাপদ • দ্রুত • বিশ্বস্ত টুর্নামেন্ট সিস্টেম"
                className="w-full px-3 py-2 rounded-lg input-cyber text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-4 py-2 rounded-lg btn-emerald-solid text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Logo & Splash Settings'}</span>
          </button>
        </div>
      </section>

      {/* 0. Arena Layout, Banner Carousel & Category ON/OFF Controls */}
      <section className="p-5 rounded-2xl glass-panel space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
              <span>Arena Page Controls &amp; ON/OFF Switches</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Turn ON/OFF the Arena Banner, Customer Support card, Tutorial button, and any Match Category or Sub-Mode live.
            </p>
          </div>
        </div>

        {/* Section-level ON/OFF switches */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => {
              const next = !arenaBannerEnabled;
              setArenaBannerEnabled(next);
              void handleToggleArenaControlLive(
                { arenaBannerEnabled: next },
                `Arena Top Banner Carousel turned ${next ? 'ON' : 'OFF'}.`
              );
            }}
            className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              arenaBannerEnabled
                ? 'bg-emerald-500/15 border-emerald-400/60 text-white'
                : 'glass-subpanel border-red-500/30 text-white/60'
            }`}
          >
            <div>
              <div className="font-bold">Arena Banner Slider</div>
              <div className="text-[11px] opacity-75">Top photo carousel</div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold ${
                arenaBannerEnabled ? 'bg-emerald-500 text-[#040807]' : 'bg-red-500/25 text-red-300'
              }`}
            >
              {arenaBannerEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !supportCardEnabled;
              setSupportCardEnabled(next);
              void handleToggleArenaControlLive(
                { supportCardEnabled: next },
                `Customer Support card turned ${next ? 'ON' : 'OFF'}.`
              );
            }}
            className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              supportCardEnabled
                ? 'bg-emerald-500/15 border-emerald-400/60 text-white'
                : 'glass-subpanel border-red-500/30 text-white/60'
            }`}
          >
            <div>
              <div className="font-bold">Need Any Help? Card</div>
              <div className="text-[11px] opacity-75">Customer Support bar</div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold ${
                supportCardEnabled ? 'bg-emerald-500 text-[#040807]' : 'bg-red-500/25 text-red-300'
              }`}
            >
              {supportCardEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !tutorialEnabled;
              setTutorialEnabled(next);
              void handleToggleArenaControlLive(
                { tutorialEnabled: next },
                `Tutorial button turned ${next ? 'ON' : 'OFF'}.`
              );
            }}
            className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              tutorialEnabled
                ? 'bg-emerald-500/15 border-emerald-400/60 text-white'
                : 'glass-subpanel border-red-500/30 text-white/60'
            }`}
          >
            <div>
              <div className="font-bold">Tutorial Button</div>
              <div className="text-[11px] opacity-75">Top-right in Match List</div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold ${
                tutorialEnabled ? 'bg-emerald-500 text-[#040807]' : 'bg-red-500/25 text-red-300'
              }`}
            >
              {tutorialEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        {/* Tutorial Video Link */}
        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium flex items-center gap-1.5">
            <Play className="w-3.5 h-3.5 text-emerald-400" />
            Tutorial Video / YouTube Link (Optional — shows guide popup if blank)
          </span>
          <input
            type="text"
            maxLength={300}
            value={tutorialUrl}
            onChange={(e) => setTutorialUrl(e.target.value)}
            placeholder="https://youtube.com/watch?v=..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
        </label>

        {/* Category & Sub-Category ON/OFF Grid */}
        <div className="space-y-3 pt-2 border-t border-emerald-500/20">
          <div className="font-bold text-white flex items-center gap-1.5">
            <Gamepad2 className="w-4 h-4 text-emerald-400" />
            <span>Categories &amp; Sub-Categories Visibility (Tap to Toggle ON/OFF)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ARENA_CATEGORIES.map((cat) => {
              const catOff = disabledSubModes.includes(cat.id);
              return (
                <div key={cat.id} className="p-3.5 rounded-xl glass-subpanel space-y-2.5 border border-emerald-500/20">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-white">{cat.title}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleKey(cat.id, cat.title)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                        catOff
                          ? 'bg-red-500/20 border border-red-500/40 text-red-300'
                          : 'bg-emerald-500 text-[#040807]'
                      }`}
                    >
                      {catOff ? 'Category OFF' : 'Category ON'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {cat.subModes.map((sm) => {
                      const subMeta = SUB_MODE_META[sm];
                      const smOff = disabledSubModes.includes(sm);
                      return (
                        <button
                          key={sm}
                          type="button"
                          onClick={() => handleToggleKey(sm, subMeta.label)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                            smOff
                              ? 'bg-red-950/40 border-red-500/35 text-red-300 line-through'
                              : 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25'
                          }`}
                        >
                          {subMeta.label} · {smOff ? 'OFF' : 'ON'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 0b. Arena Banner Slides Editor */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ImageIcon className="w-4 h-4 text-emerald-400" />
              <span>Arena Top Banner Carousel (Up to 5 Slides)</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Customize or add multiple banner photos shown in the Arena slider.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold hover:bg-emerald-500/25 cursor-pointer inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingBanner ? 'Uploading...' : 'Upload Slide'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={uploadingBanner}
                onChange={(e) => {
                  handleUploadBannerFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setArenaBannerImage(defaultBannerImg);
                setArenaBannerImages(DEFAULT_APP_CONFIG.arenaBannerImages || [defaultBannerImg]);
                setBannerPreviewFailed(false);
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-lg glass-subpanel text-emerald-100/80 hover:text-white cursor-pointer"
            >
              Reset Default
            </button>
          </div>
        </div>

        {/* Live Slide Preview */}
        <div className="rounded-xl overflow-hidden border border-emerald-500/25 bg-[#040807]/85 h-40 relative">
          <img
            src={resolvedBannerPreview}
            alt="Arena Banner Preview"
            referrerPolicy="no-referrer"
            onError={() => setBannerPreviewFailed(true)}
            className="w-full h-full object-cover"
          />
        </div>

        {/* Active Slides List */}
        <div className="space-y-2">
          <span className="text-emerald-100/80 font-medium block">
            Active Carousel Slides ({arenaBannerImages.length}/5)
          </span>
          <div className="space-y-2">
            {arenaBannerImages.map((slideUrl, idx) => (
              <div
                key={`${slideUrl}-${idx}`}
                className="flex items-center gap-2 p-2 rounded-xl glass-subpanel border border-emerald-500/20"
              >
                <img
                  src={sanitizeDisplayImageUrl(slideUrl, defaultBannerImg)}
                  alt={`Slide ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-16 h-9 rounded object-cover shrink-0 bg-black"
                />
                <input
                  type="text"
                  maxLength={500}
                  value={slideUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setArenaBannerImages((prev) => prev.map((item, i) => (i === idx ? val : item)));
                    if (idx === 0) setArenaBannerImage(val);
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
                />
                {arenaBannerImages.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setArenaBannerImages((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="min-h-[34px] px-2.5 rounded-lg bg-red-600/80 text-white hover:bg-red-500 cursor-pointer"
                    aria-label="Remove slide"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {arenaBannerImages.length < 5 && (
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                maxLength={500}
                value={newSlideUrl}
                onChange={(e) => setNewSlideUrl(e.target.value)}
                placeholder="Paste another banner image URL to add slide..."
                className="flex-1 px-3 py-2 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => {
                  const clean = sanitizeDisplayImageUrl(newSlideUrl, '');
                  if (!clean) return;
                  setArenaBannerImages((prev) => [...prev, clean].slice(0, 5));
                  setNewSlideUrl('');
                }}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] font-bold hover:bg-emerald-400 cursor-pointer shrink-0"
              >
                + Add Slide
              </button>
            </div>
          )}
        </div>

        {/* Preset Thumbnails */}
        <div className="space-y-1.5">
          <span className="text-emerald-100/80 font-medium block">Quick Banner Presets (Tap to set Slide 1)</span>
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_MATCH_COVERS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setArenaBannerImage(preset.url);
                  setArenaBannerImages((prev) =>
                    prev.length > 0 ? [preset.url, ...prev.slice(1)] : [preset.url]
                  );
                  setBannerPreviewFailed(false);
                }}
                className={`flex items-center gap-2 p-1.5 pr-3 rounded-lg border transition-colors cursor-pointer ${
                  (arenaBannerImages[0] || arenaBannerImage) === preset.url
                    ? 'bg-emerald-500/20 border-emerald-400 text-white'
                    : 'bg-[#040807]/70 border-emerald-500/20 text-emerald-100/75 hover:text-white'
                }`}
              >
                <img
                  src={preset.url}
                  alt={preset.label}
                  referrerPolicy="no-referrer"
                  className="w-9 h-6 rounded object-cover"
                />
                <span className="text-[11px]">{preset.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 1. Floating Support Button Config */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Headphones className="w-4 h-4 text-emerald-400" />
              <span>Floating Telegram Support Button</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Enter your Telegram username (e.g. @sksaiful_support). The floating support button at the bottom of the app will open this chat directly.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Support Admin Telegram Username</span>
            <input
              type="text"
              maxLength={64}
              value={supportTelegram}
              onChange={(e) => setSupportTelegram(e.target.value)}
              placeholder="@ffops_support or https://t.me/ffops_support"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <div className="p-3 rounded-xl glass-subpanel space-y-1">
            <div className="text-[11px] text-emerald-200/60">Active Floating Button Destination</div>
            <div className="text-xs font-semibold text-emerald-300 break-all">
              {resolvedSupportLink || 'Not configured yet (shows setup prompt until entered)'}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Post-Login Welcome Popup Config */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="w-4 h-4 text-cyan-300" />
              <span>Post-Login Welcome Popup & Community Links</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Players see this popup right after signing in. Customize the app introduction and the two bottom links from here.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPreviewWelcomePopup}
              className="min-h-[36px] px-3 py-1.5 rounded-lg glass-subpanel text-cyan-300 hover:text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Popup</span>
            </button>
            <button
              type="button"
              onClick={() => setPopupEnabled((v) => !v)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                popupEnabled
                  ? 'bg-emerald-500 text-[#040807]'
                  : 'bg-[#040807] border border-emerald-500/30 text-emerald-200'
              }`}
            >
              {popupEnabled ? 'Popup On' : 'Popup Off'}
            </button>
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">Popup Headline *</span>
          <input
            type="text"
            required
            maxLength={100}
            value={welcomeTitle}
            onChange={(e) => setWelcomeTitle(e.target.value)}
            placeholder="Welcome to FF TOUR"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">About App / Notice Message *</span>
          <textarea
            rows={4}
            required
            maxLength={1000}
            value={welcomeBody}
            onChange={(e) => setWelcomeBody(e.target.value)}
            placeholder="Write about rules, daily matches, fast payouts, or announcements..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white leading-relaxed focus:outline-none focus:border-emerald-400"
          />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl glass-subpanel space-y-3">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <Send className="w-3.5 h-3.5" />
              <span>Button 1: Official Channel</span>
            </div>
            <label className="block space-y-1">
              <span className="text-emerald-100/75">Button Label</span>
              <input
                type="text"
                required
                maxLength={40}
                value={officialChannelLabel}
                onChange={(e) => setOfficialChannelLabel(e.target.value)}
                placeholder="Join Official Channel"
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-emerald-100/75">Channel Username or URL</span>
              <input
                type="text"
                maxLength={200}
                value={officialChannelUrl}
                onChange={(e) => setOfficialChannelUrl(e.target.value)}
                placeholder="@ffops_channel or https://t.me/ffops_channel"
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>
            <div className="text-[11px] text-emerald-200/60 break-all">
              Link: {resolvedChannelLink || 'Not set yet'}
            </div>
          </div>

          <div className="p-4 rounded-xl glass-subpanel space-y-3">
            <div className="flex items-center gap-2 font-semibold text-cyan-300">
              <Users className="w-3.5 h-3.5" />
              <span>Button 2: Support Group</span>
            </div>
            <label className="block space-y-1">
              <span className="text-emerald-100/75">Button Label</span>
              <input
                type="text"
                required
                maxLength={40}
                value={supportGroupLabel}
                onChange={(e) => setSupportGroupLabel(e.target.value)}
                placeholder="Support Group"
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-emerald-100/75">Support Group Username or URL</span>
              <input
                type="text"
                maxLength={200}
                value={supportGroupUrl}
                onChange={(e) => setSupportGroupUrl(e.target.value)}
                placeholder="@ffops_support_group or https://t.me/..."
                className="w-full px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>
            <div className="text-[11px] text-emerald-200/60 break-all">
              Link: {resolvedGroupLink || 'Not set yet'}
            </div>
          </div>
        </div>
      </section>

      {/* Deposit Quick Preset Amounts */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <CreditCard className="w-4 h-4 text-emerald-400" />
              <span>Deposit Quick Preset Amounts</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Deposit পেজে যে ৳100, ৳200, ৳500, ৳1000, ৳2000 বাটনগুলো দেখায় সেগুলো এখান থেকে কমা দিয়ে পরিবর্তন করুন (সর্বোচ্চ ৮টি)।
            </p>
          </div>
          <span className="px-3 py-1 rounded-lg glass-subpanel text-[11px] font-bold text-emerald-300 tabular-nums">
            {sanitizeDepositPresets(depositPresetsInput).length} Presets
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="flex-1 space-y-1.5">
            <span className="text-emerald-100/80 font-medium">
              Amounts (৳, comma separated — e.g. 100, 200, 500, 1000, 2000)
            </span>
            <input
              type="text"
              value={depositPresetsInput}
              onChange={(e) => setDepositPresetsInput(e.target.value)}
              placeholder="100, 200, 500, 1000, 2000"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white font-bold tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDepositPresetsInput(DEFAULT_DEPOSIT_PRESETS.join(', '))}
              className="min-h-[40px] px-3 py-2 rounded-xl glass-subpanel border border-emerald-500/25 text-emerald-200 font-bold hover:border-emerald-400/60 cursor-pointer inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Default</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const cleaned = sanitizeDepositPresets(depositPresetsInput);
                setDepositPresetsInput(cleaned.join(', '));
                void handleToggleArenaControlLive(
                  { depositPresets: cleaned },
                  `Deposit preset amounts updated live: ${cleaned.map((n) => `৳${n}`).join(', ')}.`
                );
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] font-bold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Presets</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-emerald-200/60 mr-1">Live Preview:</span>
          {sanitizeDepositPresets(depositPresetsInput).map((amt) => (
            <span
              key={amt}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold tabular-nums"
            >
              ৳{amt}
            </span>
          ))}
        </div>
      </section>

      {/* Withdrawal Limits (Min & Daily) */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Wallet className="w-4 h-4 text-emerald-400" />
              <span>Withdrawal Limits (Min &amp; Daily)</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Set minimum withdrawal amount and optional daily request/amount limits per player (set 0 for Unlimited).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span className="px-2.5 py-1 rounded-lg glass-subpanel text-[11px] font-bold text-emerald-300">
              Min: ৳{Math.min(100000, Math.max(10, Math.round(Number(minWithdrawalInput) || 50)))}
            </span>
            <span className="px-2.5 py-1 rounded-lg glass-subpanel text-[11px] font-bold text-cyan-300">
              Daily:{' '}
              {Math.max(0, Math.round(Number(dailyWithdrawLimitCountInput) || 0)) === 0
                ? '∞ req'
                : `${Math.min(50, Math.max(0, Math.round(Number(dailyWithdrawLimitCountInput) || 0)))} req`}
              {' · '}
              {Math.max(0, Math.round(Number(dailyWithdrawLimitAmountInput) || 0)) === 0
                ? '∞ ৳'
                : `৳${Math.min(1000000, Math.max(0, Math.round(Number(dailyWithdrawLimitAmountInput) || 0))).toLocaleString()}`}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Minimum Withdrawal (৳)</span>
            <input
              type="number"
              min={10}
              max={100000}
              value={minWithdrawalInput}
              onChange={(e) => setMinWithdrawalInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white font-bold tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Daily Max Requests (0 = Unlimited)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={dailyWithdrawLimitCountInput}
              onChange={(e) => setDailyWithdrawLimitCountInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white font-bold tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Daily Max Amount ৳ (0 = Unlimited)</span>
            <input
              type="number"
              min={0}
              max={1000000}
              value={dailyWithdrawLimitAmountInput}
              onChange={(e) => setDailyWithdrawLimitAmountInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white font-bold tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {[50, 100, 200, 500].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setMinWithdrawalInput(String(preset))}
                className="min-h-[36px] px-3 py-1.5 rounded-xl glass-subpanel border border-emerald-500/25 text-emerald-200 font-bold hover:border-emerald-400/60 cursor-pointer tabular-nums"
              >
                Min ৳{preset}
              </button>
            ))}
            {[0, 1, 2, 3].map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setDailyWithdrawLimitCountInput(String(cnt))}
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl glass-subpanel border border-cyan-500/25 text-cyan-200 font-bold hover:border-cyan-400/60 cursor-pointer tabular-nums"
              >
                {cnt === 0 ? '∞/day' : `${cnt}x/day`}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const nextMin = Math.min(
                100000,
                Math.max(10, Math.round(Number(minWithdrawalInput) || 50))
              );
              const nextCount = Math.min(
                50,
                Math.max(0, Math.round(Number(dailyWithdrawLimitCountInput) || 0))
              );
              const nextAmount = Math.min(
                1000000,
                Math.max(0, Math.round(Number(dailyWithdrawLimitAmountInput) || 0))
              );
              void handleToggleArenaControlLive(
                {
                  minWithdrawal: nextMin,
                  dailyWithdrawLimitCount: nextCount,
                  dailyWithdrawLimitAmount: nextAmount,
                },
                `Withdrawal limits updated live (Min ৳${nextMin}, Daily ${
                  nextCount === 0 ? '∞ req' : `${nextCount} req`
                } / ${nextAmount === 0 ? '∞ ৳' : `৳${nextAmount.toLocaleString()}`}).`
              );
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] font-bold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Limits</span>
          </button>
        </div>
      </section>

      {/* App Update Notice Control */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Rocket className="w-4 h-4 text-cyan-300" />
              <span>App Update System (Force Update Screen)</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              When turned ON, players see the Update Screen with your message and an &ldquo;Update Now&rdquo; button opening your APK/download link.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPreviewUpdateScreen}
              className="min-h-[36px] px-3 py-1.5 rounded-lg glass-subpanel text-cyan-300 hover:text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !appUpdateEnabled;
                setAppUpdateEnabled(next);
                void handleToggleArenaControlLive(
                  { appUpdateEnabled: next },
                  `App Update Screen turned ${next ? 'ON' : 'OFF'} for all players.`
                );
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg font-extrabold cursor-pointer transition-colors ${
                appUpdateEnabled
                  ? 'bg-cyan-400 text-[#040807]'
                  : 'glass-subpanel border border-emerald-500/30 text-emerald-200'
              }`}
            >
              {appUpdateEnabled ? 'Update Screen: ON' : 'Update Screen: OFF'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Version Tag</span>
            <input
              type="text"
              maxLength={30}
              value={appUpdateVersion}
              onChange={(e) => setAppUpdateVersion(e.target.value)}
              placeholder="v2.1.0"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1.5 md:col-span-2">
            <span className="text-emerald-100/80 font-medium">Update Headline</span>
            <input
              type="text"
              maxLength={120}
              value={appUpdateTitle}
              onChange={(e) => setAppUpdateTitle(e.target.value)}
              placeholder="New Update Available! 🚀"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">What&apos;s New / Update Details</span>
          <textarea
            rows={4}
            maxLength={1500}
            value={appUpdateBody}
            onChange={(e) => setAppUpdateBody(e.target.value)}
            placeholder="Write detailed update notes, features, and instructions for players..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white leading-relaxed focus:outline-none focus:border-emerald-400"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">Update Now Download Link (APK / Drive / Website URL)</span>
          <input
            type="text"
            maxLength={400}
            value={appUpdateUrl}
            onChange={(e) => setAppUpdateUrl(e.target.value)}
            placeholder="https://example.com/ffops-latest.apk"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
        </label>
      </section>

      {/* App Off / Maintenance Mode Control */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Wrench className="w-4 h-4 text-amber-400" />
              <span>App Off / Maintenance Mode</span>
            </div>
            <p className="text-emerald-200/65 mt-0.5">
              Temporarily close the app for players, show a live countdown until reopen, and display your Official Channel button below.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPreviewMaintenanceScreen}
              className="min-h-[36px] px-3 py-1.5 rounded-lg glass-subpanel text-amber-300 hover:text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !appMaintenanceEnabled;
                setAppMaintenanceEnabled(next);
                void handleToggleArenaControlLive(
                  { appMaintenanceEnabled: next },
                  next
                    ? 'App Maintenance Mode turned ON — players see the closed countdown screen.'
                    : 'App Maintenance Mode turned OFF — app is open for all players.'
                );
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg font-extrabold cursor-pointer transition-colors ${
                appMaintenanceEnabled
                  ? 'bg-rose-500 text-white'
                  : 'glass-subpanel border border-emerald-500/30 text-emerald-200'
              }`}
            >
              {appMaintenanceEnabled ? 'App Status: OFF (Closed)' : 'App Status: ON (Live)'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Closed Screen Title</span>
            <input
              type="text"
              maxLength={120}
              value={appMaintenanceTitle}
              onChange={(e) => setAppMaintenanceTitle(e.target.value)}
              placeholder="অ্যাপটি এখন বন্ধ আছে"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Reopen Date &amp; Time (Countdown Target)</span>
            <input
              type="datetime-local"
              value={appMaintenanceReopenLocal}
              onChange={(e) => setAppMaintenanceReopenLocal(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-emerald-200/70 mr-1">Quick Reopen Timer:</span>
          {[
            { label: '+30 Min', mins: 30 },
            { label: '+1 Hour', mins: 60 },
            { label: '+3 Hours', mins: 180 },
            { label: '+12 Hours', mins: 720 },
          ].map((preset) => (
            <button
              key={preset.mins}
              type="button"
              onClick={() => {
                const targetIso = new Date(Date.now() + preset.mins * 60_000).toISOString();
                setAppMaintenanceReopenLocal(isoToLocalDatetimeInput(targetIso));
              }}
              className="px-2.5 py-1 rounded-lg glass-subpanel border border-amber-400/30 text-[11px] font-semibold text-amber-200 hover:border-amber-400 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAppMaintenanceReopenLocal('')}
            className="px-2.5 py-1 rounded-lg glass-subpanel border border-emerald-500/20 text-[11px] text-emerald-200/70 hover:text-white cursor-pointer"
          >
            Clear Timer
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">Maintenance Reason / Notice to Players</span>
          <textarea
            rows={3}
            maxLength={1000}
            value={appMaintenanceReason}
            onChange={(e) => setAppMaintenanceReason(e.target.value)}
            placeholder="সার্ভার আপডেটের কাজ চলছে। নির্ধারিত সময় পর অ্যাপটি চালু হবে।"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white leading-relaxed focus:outline-none focus:border-emerald-400"
          />
        </label>
      </section>

      {/* Developer Profile Info (Shown on Profile → Developer Profile) */}
      <section className="p-5 rounded-2xl glass-panel space-y-4 text-xs">
        <div className="border-b border-emerald-500/20 pb-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Code2 className="w-4 h-4 text-emerald-400" />
            <span>Developer Profile Info</span>
          </div>
          <p className="text-emerald-200/65 mt-0.5">
            Shown when players tap <span className="font-semibold text-white">Developer Profile</span> inside their Profile menu.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Developer Name</span>
            <input
              type="text"
              maxLength={60}
              value={devName}
              onChange={(e) => setDevName(e.target.value)}
              placeholder="e.g. Saiful Islam"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Role / Title</span>
            <input
              type="text"
              maxLength={60}
              value={devRole}
              onChange={(e) => setDevRole(e.target.value)}
              placeholder="App Developer & Founder"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">Developer Photo URL</span>
          <input
            type="url"
            maxLength={500}
            value={devPhotoUrl}
            onChange={(e) => setDevPhotoUrl(e.target.value)}
            placeholder="https://example.com/dev-avatar.jpg"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">About Developer (Bio)</span>
          <textarea
            rows={3}
            maxLength={400}
            value={devBio}
            onChange={(e) => setDevBio(e.target.value)}
            placeholder="Short introduction about the developer or team..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white leading-relaxed focus:outline-none focus:border-emerald-400"
          />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Telegram (@username or URL)</span>
            <input
              type="text"
              maxLength={100}
              value={devTelegram}
              onChange={(e) => setDevTelegram(e.target.value)}
              placeholder="@dev_handle"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">WhatsApp (number or URL)</span>
            <input
              type="text"
              maxLength={40}
              value={devWhatsapp}
              onChange={(e) => setDevWhatsapp(e.target.value)}
              placeholder="8801XXXXXXXXX"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Email Address</span>
            <input
              type="email"
              maxLength={120}
              value={devEmail}
              onChange={(e) => setDevEmail(e.target.value)}
              placeholder="developer@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-emerald-100/80 font-medium">Website URL</span>
            <input
              type="text"
              maxLength={200}
              value={devWebsite}
              onChange={(e) => setDevWebsite(e.target.value)}
              placeholder="https://yoursite.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-emerald-100/80 font-medium">YouTube Channel URL</span>
          <input
            type="text"
            maxLength={200}
            value={devYoutube}
            onChange={(e) => setDevYoutube(e.target.value)}
            placeholder="https://youtube.com/@channel"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
        </label>
      </section>

        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(16,185,129,0.28)]"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving Settings...' : 'Save App & Support Settings'}</span>
        </button>
    </form>
  );
}

function AdminSubAdminsSection({
  currentProfile,
  isPrimarySuperAdmin,
  players,
}: {
  currentProfile: UserProfile;
  isPrimarySuperAdmin: boolean;
  players: UserProfile[];
}) {
  const [adminList, setAdminList] = useState<AdminRecord[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [creating, setCreating] = useState(false);

  const [selectedPromoteUid, setSelectedPromoteUid] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [revokingUid, setRevokingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'admins'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AdminRecord);
        setAdminList(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'admins');
      }
    );
    return () => unsub();
  }, []);

  const adminUidSet = useMemo(() => new Set(adminList.map((a) => a.uid)), [adminList]);

  const promotablePlayers = useMemo(
    () =>
      players.filter(
        (p) => !adminUidSet.has(p.uid) && p.role !== 'admin' && p.uid !== currentProfile.uid
      ),
    [players, adminUidSet, currentProfile.uid]
  );

  const handleCreateSubAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanName = nameInput.trim().slice(0, 50);
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanName || !cleanEmail || passwordInput.length < 6) {
      setFeedback({
        type: 'err',
        text: 'Enter Name, valid Email, and Password (minimum 6 characters).',
      });
      return;
    }

    setCreating(true);
    const secondaryName = `subadmin_creator_${Date.now()}`;
    const secApp = initializeApp(firebaseConfig, secondaryName);
    const secAuth = getAuth(secApp);

    try {
      const cred = await createUserWithEmailAndPassword(secAuth, cleanEmail, passwordInput);
      const newUid = cred.user.uid;
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});

      const playerCode = generatePlayerCode(newUid);
      const batch = writeBatch(db);

      batch.set(doc(db, 'admins', newUid), {
        uid: newUid,
        email: cleanEmail,
        displayName: cleanName,
        playerCode,
        roleType: 'sub_admin',
        grantedBy: currentProfile.uid,
        grantedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', newUid), {
        uid: newUid,
        playerCode,
        displayName: cleanName,
        ffIgn: '',
        ffUid: '',
        photoURL: '',
        walletBalance: 0,
        totalEarned: 0,
        matchesPlayed: 0,
        wins: 0,
        kills: 0,
        isBlocked: false,
        isChatMuted: false,
        blockReason: '',
        role: 'admin',
        referredByUid: '',
        referredByCode: '',
        referralEarnings: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', newUid, 'private', 'info'), {
        uid: newUid,
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      setNameInput('');
      setEmailInput('');
      setPasswordInput('');
      setFeedback({
        type: 'ok',
        text: `Sub-Admin account created! Login Email: ${cleanEmail} (${playerCode}). Logging in with this account opens full Admin controls.`,
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const message = err instanceof Error ? err.message : String(err);
      if (code === 'auth/email-already-in-use') {
        setFeedback({
          type: 'err',
          text: 'This email already exists. Have them sign in once, then promote their account using "Promote Existing Player" below.',
        });
      } else if (code === 'auth/operation-not-allowed') {
        setFeedback({
          type: 'err',
          text: 'Enable Email/Password sign-in in Firebase Console -> Authentication -> Sign-in method to create email Sub-Admins, or promote an existing Google-signed-in player below.',
        });
      } else {
        setFeedback({ type: 'err', text: message });
      }
    } finally {
      await signOut(secAuth).catch(() => {});
      await deleteApp(secApp).catch(() => {});
      setCreating(false);
    }
  };

  const handlePromotePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPromoteUid) return;
    const target = players.find((p) => p.uid === selectedPromoteUid);
    if (!target) return;

    setPromoting(true);
    setFeedback(null);
    try {
      let resolvedEmail = `${target.playerCode.toLowerCase()}@ffops.local`;
      const privSnap = await getDoc(doc(db, 'users', target.uid, 'private', 'info'));
      if (privSnap.exists()) {
        const privEmail = String(privSnap.data().email || '').trim();
        if (privEmail) resolvedEmail = privEmail;
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'admins', target.uid), {
        uid: target.uid,
        email: resolvedEmail,
        displayName: target.displayName,
        playerCode: target.playerCode,
        roleType: 'sub_admin',
        grantedBy: currentProfile.uid,
        grantedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', target.uid), {
        role: 'admin',
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: target.uid,
        title: 'Sub-Admin Access Granted',
        body: 'You have been promoted to Sub-Admin. Open the Admin tab to manage tournaments, finances, chat, and settings.',
        category: 'security',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      setSelectedPromoteUid('');
      setFeedback({
        type: 'ok',
        text: `${target.displayName} (${target.playerCode}) is now a Sub-Admin with full Admin Panel access.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${selectedPromoteUid}`);
    } finally {
      setPromoting(false);
    }
  };

  const handleRevokeAdmin = async (record: AdminRecord) => {
    if (record.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      setFeedback({
        type: 'err',
        text: 'Primary Super Admin cannot be revoked.',
      });
      return;
    }

    setRevokingUid(record.uid);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'admins', record.uid));
      const userSnap = await getDoc(doc(db, 'users', record.uid));
      if (userSnap.exists()) {
        batch.update(doc(db, 'users', record.uid), {
          role: 'player',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFeedback({
        type: 'ok',
        text: `Revoked Sub-Admin access for ${record.displayName || record.email}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${record.uid}`);
    } finally {
      setRevokingUid(null);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border leading-relaxed ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/45 text-emerald-200'
              : 'bg-red-950/60 border-red-500/45 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Create New Sub-Admin Account + Promote Existing Player */}
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={handleCreateSubAdmin} className="p-5 rounded-2xl glass-panel space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <UserPlus className="w-4 h-4 text-emerald-400" />
              <span>Create Sub-Admin Account</span>
            </div>
            <p className="text-emerald-200/70 leading-relaxed">
              Create a dedicated Sub-Admin email &amp; password account. Signing in with this
              account grants full Admin Panel controls without touching your Super Admin session.
            </p>

            <label className="block space-y-1">
              <span className="text-emerald-100/80">Sub-Admin Name *</span>
              <input
                type="text"
                required
                maxLength={50}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Match Moderator 1"
                className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-emerald-100/80">Login Email *</span>
              <input
                type="email"
                required
                maxLength={120}
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="subadmin@ffops.arena"
                className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-emerald-100/80">Password * (min 6 characters)</span>
              <input
                type="password"
                required
                minLength={6}
                maxLength={64}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Create strong password"
                className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              />
            </label>

            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
            >
              {creating ? 'Creating Sub-Admin...' : 'Create Sub-Admin Account'}
            </button>
          </form>

          <form onSubmit={handlePromotePlayer} className="p-5 rounded-2xl glass-panel space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-cyan-300" />
              <span>Promote Existing Player to Sub-Admin</span>
            </div>
            <p className="text-emerald-200/65 leading-relaxed">
              Already signed in via Google or Email? Pick their Player ID below to grant full Admin Panel access immediately.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={selectedPromoteUid}
                onChange={(e) => setSelectedPromoteUid(e.target.value)}
                className="flex-1 px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
              >
                <option value="">Select player ({promotablePlayers.length})...</option>
                {promotablePlayers.map((p) => (
                  <option key={p.uid} value={p.uid}>
                    {p.playerCode} — {p.displayName}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={promoting || !selectedPromoteUid}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] font-bold hover:bg-emerald-400 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {promoting ? 'Promoting...' : 'Promote'}
              </button>
            </div>
          </form>
        </div>

        {/* Right: Active Sub-Admins Directory */}
        <div className="lg:col-span-7 rounded-2xl glass-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-emerald-500/20 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">Active Admin &amp; Sub-Admin Roster</h3>
              <p className="text-[11px] text-emerald-200/60 mt-0.5">
                Primary Super Admin ({BOOTSTRAPPED_ADMIN_EMAIL}) is permanently protected.
                {isPrimarySuperAdmin ? ' · Signed in as Super Admin' : ''}
              </p>
            </div>
            <span className="text-xs text-emerald-300 font-semibold tabular-nums">
              {adminList.length} Listed
            </span>
          </div>

          <div className="divide-y divide-emerald-500/15">
            {/* Primary Super Admin Always Shown */}
            <div className="p-4 flex items-center justify-between gap-3 bg-emerald-500/10">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-white font-bold">Primary Super Admin</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500 text-[#040807] text-[10px] font-bold">
                    SUPER ADMIN
                  </span>
                </div>
                <div className="text-emerald-300/85 mt-0.5 truncate">{BOOTSTRAPPED_ADMIN_EMAIL}</div>
              </div>
              <span className="text-[11px] text-emerald-300 font-semibold shrink-0">Protected</span>
            </div>

            {adminList.filter(
              (a) => a.email.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
            ).length === 0 ? (
              <div className="p-8 text-center text-emerald-200/65">
                No additional Sub-Admins added yet. Create or promote one on the left.
              </div>
            ) : (
              adminList
                .filter((a) => a.email.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase())
                .map((record) => (
                  <div
                    key={record.uid}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-emerald-500/10"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-white font-semibold">
                          {record.displayName || 'Sub-Admin'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-bold">
                          SUB-ADMIN
                        </span>
                        {record.playerCode && (
                          <span className="text-emerald-400 font-semibold tabular-nums">
                            {record.playerCode}
                          </span>
                        )}
                      </div>
                      <div className="text-emerald-200/70 mt-0.5 truncate">{record.email}</div>
                    </div>

                    <button
                      type="button"
                      disabled={revokingUid === record.uid}
                      onClick={() => handleRevokeAdmin(record)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-600/90 text-white font-semibold hover:bg-red-500 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{revokingUid === record.uid ? 'Revoking...' : 'Revoke'}</span>
                    </button>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
