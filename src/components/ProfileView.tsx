import { ReactNode, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  BarChart3,
  Camera,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Edit3,
  ExternalLink,
  Gamepad2,
  Gift,
  Globe,
  Headphones,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  MessageCircle,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trophy,
  Unlock,
  User as UserIcon,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
  Youtube,
  Zap,
} from 'lucide-react';
import { pushNavHistory, useBackHandler } from '../lib/backNavigation';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  AppConfig,
  AvatarFrameId,
  BIO_COLORS,
  BIO_FONTS,
  BioColorId,
  BioFontId,
  BioRequest,
  DEFAULT_VERIFIED_BADGE_BENEFITS,
  GATEWAY_METHODS_META,
  GatewayMethodId,
  getBioColorClass,
  getBioFontStyle,
  normalizeExternalTelegramUrl,
  PaymentMethodConfig,
  ReferralRecord,
  resolveTournamentSubMode,
  sanitizeDisplayImageUrl,
  SHOP_FRAMES,
  ShopFrameItem,
  SUB_MODE_META,
  Tournament,
  TransactionRecord,
  UserProfile,
  VerificationRequest,
  VerifiedApplicantType,
} from '../lib/types';
import {
  isSoundEnabled,
  playSound,
  setSoundEnabled,
  subscribeSoundEnabled,
} from '../lib/sound';
import { PaymentLogo } from './DepositView';
import { MvpPosterModal } from './MvpPosterModal';
import { AvatarFrameWrap, CoinIcon, VerifiedBadge } from './VerifiedBadge';

interface ProfileViewProps {
  profile: UserProfile;
  email: string;
  transactions: TransactionRecord[];
  paymentMethods?: PaymentMethodConfig[];
  tournaments?: Tournament[];
  followersCount?: number;
  followingCount?: number;
  appConfig: AppConfig;
  onNavigateDeposit: () => void;
  onNavigateFriends?: () => void;
  onNavigateLeaderboard?: () => void;
  onOpenMatch?: (tournamentId: string) => void;
  onOpenSupport?: (tab?: 'ai' | 'tickets' | 'faq') => void;
  onNavigatePromote?: () => void;
  onSignOut?: () => void;
}

type ProfileModalKey =
  | null
  | 'edit'
  | 'wallet'
  | 'bio'
  | 'shop'
  | 'poster'
  | 'verify'
  | 'level'
  | 'referral'
  | 'developer'
  | 'withdraw';

const LEVEL_TIERS = [
  { level: 1, title: 'Striker Level 1', threshold: 200, perk: 'Priority Solo Slot' },
  { level: 2, title: 'Rusher Level 2', threshold: 500, perk: 'Featured Squad Badge' },
  { level: 3, title: 'Ace Level 3', threshold: 2000, perk: 'Fast Payout Queue' },
  { level: 4, title: 'Conqueror Level 4', threshold: 5000, perk: 'VIP Scrim Access' },
  { level: 5, title: 'Grandmaster Level 5', threshold: 10000, perk: 'Elite Legend Status' },
];

function isTimestampToday(val: unknown): boolean {
  if (!val) return false;
  let d: Date | null = null;
  if (val instanceof Date) {
    d = val;
  } else if (typeof val === 'object' && val !== null) {
    if ('toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
      d = (val as { toDate: () => Date }).toDate();
    } else if ('seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
      d = new Date((val as { seconds: number }).seconds * 1000);
    }
  } else if (typeof val === 'string' || typeof val === 'number') {
    d = new Date(val);
  }
  if (!d || Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function normalizeSafeHttpUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeWhatsappUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return normalizeSafeHttpUrl(trimmed);
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length >= 8 && digits.length <= 16) {
    return `https://wa.me/${digits}`;
  }
  return null;
}

function ProfileSheet({
  open,
  title,
  subtitle,
  icon,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#0a100f] border border-slate-200 dark:border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.45)] dark:shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 dark:bg-emerald-500/15 border border-emerald-500/20 dark:border-emerald-400/25 flex items-center justify-center text-emerald-600 dark:text-emerald-300 shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{title}</h2>
              {subtitle && (
                <p className="text-[11px] text-slate-500 dark:text-white/55 truncate">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 dark:text-white/60 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function ProfileView({
  profile,
  email,
  transactions,
  paymentMethods = [],
  tournaments = [],
  followersCount = 0,
  followingCount = 0,
  appConfig,
  onNavigateDeposit,
  onNavigateFriends,
  onNavigateLeaderboard,
  onOpenMatch,
  onOpenSupport,
  onNavigatePromote,
  onSignOut,
}: ProfileViewProps) {
  const [activeModal, setActiveModal] = useState<ProfileModalKey>(null);
  const [joinedSlotsMap, setJoinedSlotsMap] = useState<Record<string, number>>({});
  const [checkedMatchIds, setCheckedMatchIds] = useState<string[]>([]);

  const activeTournamentsKey = useMemo(
    () =>
      tournaments
        .filter((t) => t.status === 'upcoming' || t.status === 'live')
        .map((t) => t.id)
        .sort()
        .slice(0, 40)
        .join('|'),
    [tournaments]
  );

  useEffect(() => {
    const activeList = tournaments
      .filter((t) => t.status === 'upcoming' || t.status === 'live')
      .slice(0, 40);
    if (activeList.length === 0) {
      setJoinedSlotsMap({});
      setCheckedMatchIds([]);
      return;
    }
    let cancelled = false;
    Promise.allSettled(
      activeList.map(async (t) => {
        const snap = await getDoc(doc(db, 'tournaments', t.id, 'registrations', profile.uid));
        if (!snap.exists()) return { id: t.id, joined: false, slotNumber: 0 };
        const data = snap.data() as { slotNumber?: number };
        return {
          id: t.id,
          joined: true,
          slotNumber: Math.max(0, Math.round(Number(data?.slotNumber || 0))),
        };
      })
    ).then((results) => {
      if (cancelled) return;
      const nextSlots: Record<string, number> = {};
      const nextChecked: string[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled') {
          nextChecked.push(r.value.id);
          if (r.value.joined) nextSlots[r.value.id] = r.value.slotNumber;
        }
      }
      setJoinedSlotsMap(nextSlots);
      setCheckedMatchIds(nextChecked);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.uid, activeTournamentsKey]);

  const myRunningMatches = useMemo(() => {
    const fallbackSet = new Set(Array.isArray(profile.activeMatchIds) ? profile.activeMatchIds : []);
    const checkedSet = new Set(checkedMatchIds);
    const now = Date.now();
    return tournaments
      .filter((t) => {
        if (t.status !== 'upcoming' && t.status !== 'live') return false;
        if (t.id in joinedSlotsMap) return true;
        if (!checkedSet.has(t.id) && fallbackSet.has(t.id)) return true;
        return false;
      })
      .sort((a, b) => {
        const aMs = a.startsAtIso ? Date.parse(a.startsAtIso) : Number.MAX_SAFE_INTEGER;
        const bMs = b.startsAtIso ? Date.parse(b.startsAtIso) : Number.MAX_SAFE_INTEGER;
        const aLive = a.status === 'live' || (!Number.isNaN(aMs) && aMs <= now);
        const bLive = b.status === 'live' || (!Number.isNaN(bMs) && bMs <= now);
        if (aLive !== bLive) return aLive ? -1 : 1;
        return (Number.isNaN(aMs) ? Number.MAX_SAFE_INTEGER : aMs) -
          (Number.isNaN(bMs) ? Number.MAX_SAFE_INTEGER : bMs);
      });
  }, [tournaments, profile.activeMatchIds, joinedSlotsMap, checkedMatchIds]);

  const methodLogoMap = useMemo(() => {
    const map = new Map<GatewayMethodId, string | undefined>();
    for (const pm of paymentMethods) {
      map.set(pm.id, pm.logoUrl);
    }
    return map;
  }, [paymentMethods]);

  const minWithdrawal = Math.max(10, Math.round(Number(appConfig.minWithdrawal ?? 50)));
  const dailyLimitCount = Math.max(0, Math.round(Number(appConfig.dailyWithdrawLimitCount ?? 0)));
  const dailyLimitAmount = Math.max(0, Math.round(Number(appConfig.dailyWithdrawLimitAmount ?? 0)));

  const { todayWithdrawCount, todayWithdrawTotal } = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const tx of transactions) {
      if (tx.type !== 'withdrawal' || tx.status === 'rejected') continue;
      if (!isTimestampToday(tx.createdAt)) continue;
      count += 1;
      total += Number(tx.amount || 0);
    }
    return { todayWithdrawCount: count, todayWithdrawTotal: Number(total.toFixed(2)) };
  }, [transactions]);

  const dailyCountReached = dailyLimitCount > 0 && todayWithdrawCount >= dailyLimitCount;
  const dailyAmountRemaining =
    dailyLimitAmount > 0
      ? Math.max(0, Number((dailyLimitAmount - todayWithdrawTotal).toFixed(2)))
      : Infinity;
  const dailyAmountReached = dailyLimitAmount > 0 && dailyAmountRemaining < minWithdrawal;
  const dailyLimitBlocked = dailyCountReached || dailyAmountReached;

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [ffIgn, setFfIgn] = useState(profile.ffIgn || '');
  const [ffUid, setFfUid] = useState(profile.ffUid || '');
  const [photoUrlInput, setPhotoUrlInput] = useState(profile.photoURL || '');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [devAvatarFailed, setDevAvatarFailed] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [copiedRefCode, setCopiedRefCode] = useState(false);

  // Code-based Referral State
  const [redeemCodeInput, setRedeemCodeInput] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemFeedback, setRedeemFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [referredFriends, setReferredFriends] = useState<ReferralRecord[]>([]);

  // Stylish Bio Request State (Admin approval required)
  const [bioRequest, setBioRequest] = useState<BioRequest | null>(null);
  const [bioText, setBioText] = useState((profile.bio || '').slice(0, 50));
  const [bioColor, setBioColor] = useState<BioColorId>(profile.bioColor || 'emerald');
  const [bioFont, setBioFont] = useState<BioFontId>(profile.bioFont || 'rajdhani');
  const [bioBusy, setBioBusy] = useState(false);
  const [bioFeedback, setBioFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const bioInitializedRef = useState(() => ({ done: false }))[0];

  // Withdrawal State
  const [wMethod, setWMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [wAmount, setWAmount] = useState(String(minWithdrawal));
  const [wNumber, setWNumber] = useState('');
  const [wBusy, setWBusy] = useState(false);
  const [wFeedback, setWFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Sound Preference State
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  // Coin Shop & Avatar Frame State
  const [shopBusyId, setShopBusyId] = useState<string | null>(null);
  const [shopFeedback, setShopFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Verified Badge Application State
  const [verifyRequest, setVerifyRequest] = useState<VerificationRequest | null>(null);
  const [vType, setVType] = useState<VerifiedApplicantType>('creator');
  const [vYoutube, setVYoutube] = useState('');
  const [vTiktok, setVTiktok] = useState('');
  const [vOtherLink, setVOtherLink] = useState('');
  const [vFollowers, setVFollowers] = useState('');
  const [vReason, setVReason] = useState('');
  const [vBusy, setVBusy] = useState(false);
  const [vFeedback, setVFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const verifyInitRef = useState(() => ({ done: false }))[0];

  useEffect(() => subscribeSoundEnabled(setSoundOn), []);

  useBackHandler(
    activeModal !== null && !wBusy && !saving && !bioBusy && !vBusy && !shopBusyId,
    () => {
      if (activeModal === 'withdraw') {
        setActiveModal('wallet');
      } else {
        setActiveModal(null);
      }
    },
    55
  );

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile.photoURL]);

  useEffect(() => {
    setDevAvatarFailed(false);
  }, [appConfig.devPhotoUrl]);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setFfIgn(profile.ffIgn || '');
    setFfUid(profile.ffUid || '');
    setPhotoUrlInput(profile.photoURL || '');
  }, [profile.displayName, profile.ffIgn, profile.ffUid, profile.photoURL]);

  useEffect(() => {
    const q = query(
      collection(db, 'referrals'),
      where('referrerUid', '==', profile.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ReferralRecord);
        list.sort((a, b) => Number(b.totalCommissionEarned || 0) - Number(a.totalCommissionEarned || 0));
        setReferredFriends(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'referrals');
      }
    );
    return () => unsub();
  }, [profile.uid]);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'bioRequests', profile.uid),
      (snap) => {
        if (!snap.exists()) {
          setBioRequest(null);
          return;
        }
        const data = snap.data() as BioRequest;
        setBioRequest(data);
        if (!bioInitializedRef.done) {
          bioInitializedRef.done = true;
          setBioText((data.bio || profile.bio || '').slice(0, 50));
          setBioColor(data.bioColor || profile.bioColor || 'emerald');
          setBioFont(data.bioFont || profile.bioFont || 'rajdhani');
        }
      },
      () => {}
    );
    return () => unsub();
  }, [profile.uid, profile.bio, profile.bioColor, profile.bioFont, bioInitializedRef]);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'verificationRequests', profile.uid),
      (snap) => {
        if (!snap.exists()) {
          setVerifyRequest(null);
          return;
        }
        const data = snap.data() as VerificationRequest;
        setVerifyRequest(data);
        if (!verifyInitRef.done) {
          verifyInitRef.done = true;
          setVType(data.applicantType || 'creator');
          setVYoutube(data.youtubeUrl || '');
          setVTiktok(data.tiktokUrl || '');
          setVOtherLink(data.otherLink || '');
          setVFollowers(data.followersInfo || '');
          setVReason(data.reason || '');
        }
      },
      () => {}
    );
    return () => unsub();
  }, [profile.uid, verifyInitRef]);

  const openModal = (key: ProfileModalKey) => {
    if (key) {
      pushNavHistory(`profile/${key}`);
    }
    setActiveModal(key);
  };

  const levelInfo = useMemo(() => {
    const earned = Number(profile.totalEarned || 0);
    let currentLabel = 'Starter';
    let nextTier = LEVEL_TIERS[0];

    for (const tier of LEVEL_TIERS) {
      if (earned >= tier.threshold) {
        currentLabel = tier.title;
      } else {
        nextTier = tier;
        break;
      }
    }

    const isMax = earned >= LEVEL_TIERS[LEVEL_TIERS.length - 1].threshold;
    const targetAmount = isMax ? LEVEL_TIERS[LEVEL_TIERS.length - 1].threshold : nextTier.threshold;
    const pct = Math.min(100, Math.round((earned / targetAmount) * 100));
    const remaining = Math.max(0, targetAmount - earned);

    return { currentLabel, nextTier, targetAmount, pct, remaining, isMax, earned };
  }, [profile.totalEarned]);

  const winRate =
    profile.matchesPlayed > 0
      ? Math.round((profile.wins / profile.matchesPlayed) * 100)
      : 0;

  const kdRatio =
    profile.matchesPlayed > 0
      ? (profile.kills / profile.matchesPlayed).toFixed(2)
      : '0.00';

  const copyPlayerCode = async () => {
    try {
      await navigator.clipboard.writeText(profile.playerCode);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1500);
    } catch {
      // Ignore
    }
  };

  const copyReferralCode = async () => {
    try {
      await navigator.clipboard.writeText(profile.playerCode);
      setCopiedRefCode(true);
      window.setTimeout(() => setCopiedRefCode(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: displayName.trim().slice(0, 50),
        ffIgn: ffIgn.trim().slice(0, 40),
        ffUid: ffUid.trim().slice(0, 30),
        photoURL: photoUrlInput.trim().slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 2000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitBioRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBioFeedback(null);
    if (profile.isBlocked) {
      setBioFeedback({ type: 'err', text: 'Blocked accounts cannot submit bio requests.' });
      return;
    }
    const cleaned = bioText.trim().slice(0, 50);
    if (cleaned.length < 1) {
      setBioFeedback({ type: 'err', text: 'Please write a short bio (1–50 characters).' });
      return;
    }
    setBioBusy(true);
    try {
      const payload: Record<string, unknown> = {
        uid: profile.uid,
        playerCode: profile.playerCode,
        displayName: profile.displayName,
        bio: cleaned,
        bioColor,
        bioFont,
        status: 'pending',
        rejectReason: '',
        updatedAt: serverTimestamp(),
        createdAt: bioRequest?.createdAt || serverTimestamp(),
      };
      if (profile.photoURL) {
        payload.photoURL = profile.photoURL.slice(0, 500);
      }
      await setDoc(doc(db, 'bioRequests', profile.uid), payload);
      setBioFeedback({
        type: 'ok',
        text: 'Bio রিকোয়েস্ট Admin-এর কাছে পাঠানো হয়েছে! Approve হলেই আপনার প্রোফাইলে সেট হয়ে যাবে।',
      });
    } catch (err) {
      setBioFeedback({
        type: 'err',
        text: 'Bio রিকোয়েস্ট পাঠানো যায়নি। আবার চেষ্টা করুন।',
      });
      handleFirestoreError(err, OperationType.WRITE, `bioRequests/${profile.uid}`);
    } finally {
      setBioBusy(false);
    }
  };

  const handleRedeemReferralCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setRedeemFeedback(null);
    if (profile.isBlocked) {
      setRedeemFeedback({ type: 'err', text: 'Blocked accounts cannot redeem referral codes.' });
      return;
    }
    if (profile.referredByUid) {
      setRedeemFeedback({
        type: 'err',
        text: `You already redeemed referral code ${profile.referredByCode || ''}.`,
      });
      return;
    }
    const normalizedCode = redeemCodeInput.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(normalizedCode)) {
      setRedeemFeedback({
        type: 'err',
        text: 'Enter a valid Referral Code (e.g. FF-A1B2C3).',
      });
      return;
    }
    if (normalizedCode === profile.playerCode.toUpperCase()) {
      setRedeemFeedback({
        type: 'err',
        text: 'You cannot redeem your own referral code.',
      });
      return;
    }
    setRedeeming(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'users'), where('playerCode', '==', normalizedCode), limit(1))
      );
      if (snap.empty) {
        setRedeemFeedback({
          type: 'err',
          text: `No player found with referral code "${normalizedCode}".`,
        });
        setRedeeming(false);
        return;
      }
      const referrerDoc = snap.docs[0].data() as UserProfile;
      if (referrerDoc.uid === profile.uid) {
        setRedeemFeedback({
          type: 'err',
          text: 'You cannot use your own account as referrer.',
        });
        setRedeeming(false);
        return;
      }
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        referredByUid: referrerDoc.uid,
        referredByCode: referrerDoc.playerCode,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'referrals', profile.uid), {
        uid: profile.uid,
        playerCode: profile.playerCode,
        displayName: profile.displayName,
        referrerUid: referrerDoc.uid,
        referrerCode: referrerDoc.playerCode,
        totalCommissionEarned: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setRedeemCodeInput('');
      setRedeemFeedback({
        type: 'ok',
        text: `Success! Linked to ${referrerDoc.displayName} (${referrerDoc.playerCode}). They earn 5% on your deposits.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `referrals/${profile.uid}`);
    } finally {
      setRedeeming(false);
    }
  };

  const handleSubmitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWFeedback(null);
    if (profile.isBlocked) {
      setWFeedback({ type: 'err', text: 'Blocked accounts cannot withdraw funds.' });
      return;
    }
    const amount = Number(wAmount);
    if (dailyCountReached) {
      setWFeedback({
        type: 'err',
        text: `আজকের দৈনিক উইথড্রয়াল সীমা (${dailyLimitCount} বার) শেষ হয়ে গেছে। আগামীকাল আবার চেষ্টা করুন।`,
      });
      return;
    }
    if (!Number.isFinite(amount) || amount < minWithdrawal || amount > profile.walletBalance) {
      setWFeedback({
        type: 'err',
        text: `Amount must be between ৳${minWithdrawal} and your available balance (৳${profile.walletBalance}).`,
      });
      return;
    }
    if (dailyLimitAmount > 0 && todayWithdrawTotal + amount > dailyLimitAmount) {
      setWFeedback({
        type: 'err',
        text: `দৈনিক উইথড্রয়াল সীমা ৳${dailyLimitAmount.toLocaleString()}। আজ আর সর্বোচ্চ ৳${dailyAmountRemaining.toLocaleString()} তুলতে পারবেন।`,
      });
      return;
    }
    if (wNumber.trim().length < 8) {
      setWFeedback({ type: 'err', text: 'Enter a valid bKash, Nagad, or Rocket number.' });
      return;
    }
    setWBusy(true);
    const txId = generateSafeId('tx');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        walletBalance: Number((profile.walletBalance - amount).toFixed(2)),
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'transactions', txId), {
        id: txId,
        uid: profile.uid,
        playerCode: profile.playerCode,
        accountName: profile.displayName,
        type: 'withdrawal',
        amount,
        method: wMethod,
        accountNumber: wNumber.trim(),
        trxReference: 'WITHDRAW_REQ',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setWFeedback({
        type: 'ok',
        text: 'Withdrawal submitted! Funds are reserved while Admin processes your payout.',
      });
      setWNumber('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
    } finally {
      setWBusy(false);
    }
  };

  const userCoins = Math.max(0, Math.floor(Number(profile.coins || 0)));
  const ownedFrameIds = useMemo(() => {
    const arr = Array.isArray(profile.unlockedFrames) ? profile.unlockedFrames : [];
    return new Set<string>(['rgb', ...arr]);
  }, [profile.unlockedFrames]);
  const equippedFrameId: AvatarFrameId = profile.equippedFrame || 'rgb';

  const handleShopFrameAction = async (item: ShopFrameItem) => {
    setShopFeedback(null);
    if (profile.isBlocked) {
      setShopFeedback({ type: 'err', text: 'Blocked accounts cannot update frames.' });
      return;
    }

    // Equip already owned frame
    if (ownedFrameIds.has(item.id)) {
      if (equippedFrameId === item.id) return;
      setShopBusyId(item.id);
      try {
        await updateDoc(doc(db, 'users', profile.uid), {
          equippedFrame: item.id,
          updatedAt: serverTimestamp(),
        });
        playSound('click');
        setShopFeedback({ type: 'ok', text: `${item.name} ফ্রেম চালু করা হয়েছে!` });
      } catch (err) {
        playSound('error');
        setShopFeedback({ type: 'err', text: 'ফ্রেম পরিবর্তন করা যায়নি।' });
        handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
      } finally {
        setShopBusyId(null);
      }
      return;
    }

    // Purchase & unlock with Coins
    if (userCoins < item.cost) {
      playSound('error');
      setShopFeedback({
        type: 'err',
        text: `পর্যাপ্ত কয়েন নেই! প্রয়োজন ${item.cost} কয়েন (আপনার আছে ${userCoins} কয়েন)। ম্যাচে কিল করে কয়েন অর্জন করুন!`,
      });
      return;
    }

    setShopBusyId(item.id);
    try {
      const prevUnlocked = Array.isArray(profile.unlockedFrames)
        ? profile.unlockedFrames.filter((f) => f !== item.id)
        : [];
      await updateDoc(doc(db, 'users', profile.uid), {
        coins: userCoins - item.cost,
        unlockedFrames: [...prevUnlocked, item.id],
        equippedFrame: item.id,
        updatedAt: serverTimestamp(),
      });
      playSound('coin');
      setShopFeedback({
        type: 'ok',
        text: `অভিনন্দন! ${item.name} আনলক ও চালু করা হয়েছে (−${item.cost} Coins)।`,
      });
    } catch (err) {
      playSound('error');
      setShopFeedback({ type: 'err', text: 'কয়েন দিয়ে আনলক করা যায়নি। আবার চেষ্টা করুন।' });
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setShopBusyId(null);
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setVFeedback(null);
    if (profile.isBlocked) {
      setVFeedback({ type: 'err', text: 'Blocked accounts cannot apply for verification.' });
      return;
    }
    const cleanReason = vReason.trim().slice(0, 300);
    if (cleanReason.length < 5) {
      setVFeedback({
        type: 'err',
        text: 'আপনি কেন Verified Badge নিতে চান তা কমপক্ষে ৫ অক্ষরে লিখুন।',
      });
      return;
    }
    if (vType === 'creator' && !vYoutube.trim() && !vTiktok.trim() && !vOtherLink.trim()) {
      setVFeedback({
        type: 'err',
        text: 'কন্টেন্ট ক্রিয়েটর হলে YouTube বা TikTok চ্যানেলের অন্তত একটি লিংক দিন।',
      });
      return;
    }

    setVBusy(true);
    try {
      const payload: Record<string, unknown> = {
        uid: profile.uid,
        playerCode: profile.playerCode,
        displayName: (profile.displayName || 'Player').slice(0, 50),
        applicantType: vType,
        reason: cleanReason,
        youtubeUrl: vYoutube.trim().slice(0, 250),
        tiktokUrl: vTiktok.trim().slice(0, 250),
        otherLink: vOtherLink.trim().slice(0, 250),
        followersInfo: vFollowers.trim().slice(0, 80),
        status: 'pending',
        rejectReason: '',
        createdAt: verifyRequest?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (profile.photoURL) {
        payload.photoURL = profile.photoURL.slice(0, 500);
      }
      await setDoc(doc(db, 'verificationRequests', profile.uid), payload);
      playSound('success');
      setVFeedback({
        type: 'ok',
        text: 'আপনার Verified Badge আবেদন সফলভাবে Admin-এর কাছে পাঠানো হয়েছে! রিভিউ করে Approve হলেই আপনার নামের পাশে ব্যাজ যুক্ত হবে।',
      });
    } catch (err) {
      playSound('error');
      setVFeedback({
        type: 'err',
        text: 'আবেদন পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      });
      handleFirestoreError(err, OperationType.WRITE, `verificationRequests/${profile.uid}`);
    } finally {
      setVBusy(false);
    }
  };

  // Developer profile links from Admin config
  const devPhoto = sanitizeDisplayImageUrl(appConfig.devPhotoUrl, '');
  const devTelegramHref = normalizeExternalTelegramUrl(appConfig.devTelegram);
  const devWhatsappHref = normalizeWhatsappUrl(appConfig.devWhatsapp);
  const devWebsiteHref = normalizeSafeHttpUrl(appConfig.devWebsite);
  const devYoutubeHref = normalizeSafeHttpUrl(appConfig.devYoutube);
  const devEmail = (appConfig.devEmail || '').trim();
  const hasAnyDevInfo = Boolean(
    (appConfig.devName || '').trim() ||
      (appConfig.devBio || '').trim() ||
      devPhoto ||
      devTelegramHref ||
      devWhatsappHref ||
      devEmail ||
      devWebsiteHref ||
      devYoutubeHref
  );

  type MenuRowItem = {
    key: string;
    title: string;
    subtitle: string;
    icon: ReactNode;
    iconWrapClass: string;
    meta?: string;
    metaClass?: string;
    isToggle?: boolean;
    toggleOn?: boolean;
    onClick: () => void;
  };

  const menuGroups: Array<{ heading: string; rows: MenuRowItem[] }> = [
    {
      heading: 'Wallet & Rewards',
      rows: [
        {
          key: 'promote',
          title: 'Promote & Earn',
          subtitle: 'Video submit kore wallet cash income',
          icon: <Megaphone className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-sky-500/25 to-blue-600/10 text-sky-600 dark:text-sky-300 ring-1 ring-sky-500/35',
          onClick: () => onNavigatePromote?.(),
        },
        {
          key: 'wallet',
          title: 'Wallet & History',
          subtitle: 'Deposits, withdrawals & transactions',
          icon: <Wallet className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-emerald-500/20 to-teal-500/10 text-emerald-600 dark:text-emerald-300 ring-1 ring-emerald-500/25',
          onClick: () => openModal('wallet'),
        },
        {
          key: 'shop',
          title: 'Shop & Frames',
          subtitle: 'Unlock glowing avatar frames & crowns',
          icon: <ShoppingBag className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-amber-500/22 to-orange-500/10 text-amber-600 dark:text-amber-300 ring-1 ring-amber-500/30',
          meta: `${userCoins} Coins`,
          metaClass: 'text-amber-600 dark:text-amber-300',
          onClick: () => {
            setShopFeedback(null);
            openModal('shop');
          },
        },
        {
          key: 'referral',
          title: 'Refer & Earn 5%',
          subtitle: `${referredFriends.length} referred · ৳${Number(profile.referralEarnings || 0).toLocaleString()} earned`,
          icon: <Gift className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-violet-500/22 to-purple-500/10 text-violet-600 dark:text-violet-300 ring-1 ring-violet-500/30',
          onClick: () => openModal('referral'),
        },
        {
          key: 'level',
          title: 'View Level',
          subtitle: `${levelInfo.currentLabel} tier · ${levelInfo.pct}% progress`,
          icon: <Award className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-cyan-500/22 to-sky-500/10 text-cyan-600 dark:text-cyan-300 ring-1 ring-cyan-500/30',
          meta: `${levelInfo.pct}%`,
          metaClass: 'text-cyan-600 dark:text-cyan-300 tabular-nums',
          onClick: () => openModal('level'),
        },
      ],
    },
    {
      heading: 'Creator & Profile',
      rows: [
        {
          key: 'poster',
          title: 'MVP Winner Poster',
          subtitle: 'Generate & share HD story poster',
          icon: <Trophy className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-orange-500/22 to-amber-500/10 text-orange-600 dark:text-orange-300 ring-1 ring-orange-500/30',
          onClick: () => openModal('poster'),
        },
        {
          key: 'verify',
          title: 'Verified Badge',
          subtitle: profile.isVerified
            ? `${profile.verifiedType === 'creator' ? 'Content Creator' : 'Pro Player'} tick active`
            : 'Apply with YouTube or TikTok link',
          icon: <ShieldCheck className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-sky-500/22 to-blue-500/10 text-sky-600 dark:text-sky-300 ring-1 ring-sky-500/30',
          meta: profile.isVerified
            ? 'Verified'
            : verifyRequest?.status === 'pending'
              ? 'Pending'
              : verifyRequest?.status === 'rejected'
                ? 'Rejected'
                : undefined,
          metaClass: profile.isVerified
            ? 'text-sky-600 dark:text-sky-300'
            : verifyRequest?.status === 'pending'
              ? 'text-amber-600 dark:text-amber-300'
              : 'text-rose-600 dark:text-rose-300',
          onClick: () => {
            setVFeedback(null);
            openModal('verify');
          },
        },
        {
          key: 'bio',
          title: 'Update Bio',
          subtitle: 'Stylish color & font profile bio (50 chars)',
          icon: <Sparkles className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-pink-500/22 to-rose-500/10 text-pink-600 dark:text-pink-300 ring-1 ring-pink-500/30',
          meta:
            bioRequest?.status === 'pending'
              ? 'Pending'
              : bioRequest?.status === 'rejected'
                ? 'Rejected'
                : undefined,
          metaClass:
            bioRequest?.status === 'pending'
              ? 'text-amber-600 dark:text-amber-300'
              : 'text-rose-600 dark:text-rose-300',
          onClick: () => {
            setBioFeedback(null);
            openModal('bio');
          },
        },
      ],
    },
    {
      heading: 'Arena & Preferences',
      rows: [
        {
          key: 'leaderboard',
          title: 'Leaderboard',
          subtitle: 'View top ranked players',
          icon: <BarChart3 className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-indigo-500/22 to-blue-500/10 text-indigo-600 dark:text-indigo-300 ring-1 ring-indigo-500/30',
          onClick: () => onNavigateLeaderboard?.(),
        },
        {
          key: 'sound',
          title: 'Sound Effects',
          subtitle: soundOn ? 'Alerts, coin & UI sounds enabled' : 'All app sounds muted',
          icon: soundOn ? <Volume2 className="w-[18px] h-[18px]" /> : <VolumeX className="w-[18px] h-[18px]" />,
          iconWrapClass: soundOn
            ? 'bg-gradient-to-br from-teal-500/22 to-emerald-500/10 text-teal-600 dark:text-teal-300 ring-1 ring-teal-500/30'
            : 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-500 dark:text-white/50 ring-1 ring-slate-300 dark:ring-white/10',
          isToggle: true,
          toggleOn: soundOn,
          onClick: () => setSoundEnabled(!soundOn),
        },
        {
          key: 'support',
          title: 'Support & Live FAQ',
          subtitle: 'AI chatbot, live tickets & fast Telegram help',
          icon: <Headphones className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-gradient-to-br from-emerald-500/22 to-cyan-500/12 text-emerald-600 dark:text-emerald-300 ring-1 ring-emerald-500/30',
          onClick: () => onOpenSupport?.('ai'),
        },
        {
          key: 'developer',
          title: 'Developer Profile',
          subtitle: 'About the developer & support links',
          icon: <Code2 className="w-[18px] h-[18px]" />,
          iconWrapClass:
            'bg-slate-200/75 dark:bg-white/[0.07] text-slate-700 dark:text-slate-300 ring-1 ring-slate-300/80 dark:ring-white/12',
          onClick: () => openModal('developer'),
        },
      ],
    },
  ];

  return (
    <div className="max-w-lg mx-auto space-y-5 pb-8">
      {/* Centered Clean Profile Hero with Upgraded Pro RGB Lighting */}
      <section className="flex flex-col items-center text-center pt-4 space-y-3">
        <div className="relative">
          <AvatarFrameWrap frameId={equippedFrameId} size="lg">
            <div className="w-[96px] h-[96px] rounded-full overflow-hidden bg-slate-100 dark:bg-[#08100f] flex items-center justify-center ring-2 ring-white dark:ring-[#040807]">
              {profile.photoURL && !avatarFailed ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserIcon className="w-10 h-10 text-emerald-500/80 dark:text-emerald-400/80" />
              )}
            </div>
          </AvatarFrameWrap>
          <button
            type="button"
            onClick={() => openModal('edit')}
            aria-label="Edit profile and photo"
            className="absolute bottom-0 right-0 z-20 w-8 h-8 rounded-full bg-emerald-500 border-2 border-white dark:border-[#040807] text-white dark:text-[#040807] flex items-center justify-center hover:brightness-110 transition-transform active:scale-95 cursor-pointer shadow-md"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-1 max-w-full px-2">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight inline-flex items-center justify-center gap-1.5 max-w-full">
            <span className="truncate">{profile.displayName}</span>
            <VerifiedBadge
              isVerified={profile.isVerified}
              verifiedType={profile.verifiedType}
              size="md"
            />
          </h1>
          {profile.bio && profile.bio.trim().length > 0 && (
            <p
              className={`text-sm sm:text-base leading-snug break-words ${getBioColorClass(profile.bioColor)} ${getBioFontStyle(profile.bioFont).extraClass}`}
              style={{ fontFamily: getBioFontStyle(profile.bioFont).fontFamily }}
            >
              {profile.bio}
            </p>
          )}
        </div>

        {/* Clean Unboxed Followers · Following Row */}
        <div className="flex items-center justify-center gap-4 text-xs pt-0.5">
          <button
            type="button"
            onClick={() => onNavigateFriends?.()}
            className="hover:opacity-80 transition-opacity inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className="font-bold text-slate-900 dark:text-white tabular-nums">{followersCount}</span>
            <span className="text-slate-500 dark:text-white/55 font-medium">Followers</span>
          </button>
          <span className="w-px h-3.5 bg-slate-300 dark:bg-white/15" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onNavigateFriends?.()}
            className="hover:opacity-80 transition-opacity inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className="font-bold text-slate-900 dark:text-white tabular-nums">{followingCount}</span>
            <span className="text-slate-500 dark:text-white/55 font-medium">Following</span>
          </button>
        </div>

        {/* Sleek ID Copy + Edit Profile Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={copyPlayerCode}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 text-xs font-semibold text-slate-700 dark:text-white/90 inline-flex items-center gap-2 transition-all active:scale-[0.98] cursor-pointer tabular-nums shadow-sm dark:shadow-none"
          >
            <span>ID #{profile.playerCode}</span>
            {copiedUid ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400 dark:text-white/50" />
            )}
          </button>

          <button
            type="button"
            onClick={() => openModal('edit')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 text-white dark:text-[#040807] hover:brightness-110 text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer shadow-sm"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Edit Profile</span>
          </button>
        </div>
      </section>

      {/* Refined Balance Card with Quick Withdraw & Deposit */}
      <section className="p-5 rounded-2xl bg-white dark:bg-[#0b1110] border border-slate-200/80 dark:border-white/[0.08] shadow-[0_8px_24px_-12px_rgba(15,23,42,0.12)] dark:shadow-[0_12px_32px_-16px_rgba(0,0,0,0.75)] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-white/55">
              Available balance
            </div>
            <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums tracking-tight mt-0.5">
              ৳{profile.walletBalance.toLocaleString()}
              <span className="ml-1.5 text-xs font-medium text-slate-400 dark:text-white/45">BDT</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openModal('wallet')}
            className="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/10 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
          >
            <span>History</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setWFeedback(null);
              setWAmount(String(Math.max(minWithdrawal, Number(wAmount) || minWithdrawal)));
              openModal('withdraw');
            }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 text-white dark:text-[#040807] text-xs font-bold hover:brightness-110 transition-all active:scale-[0.98] inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Withdraw</span>
          </button>
          <button
            type="button"
            onClick={onNavigateDeposit}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] border border-slate-200/80 dark:border-white/10 hover:bg-slate-200/70 dark:hover:bg-white/[0.12] text-slate-900 dark:text-white text-xs font-bold transition-all active:scale-[0.98] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Deposit</span>
          </button>
        </div>
      </section>

      {/* Running Joined Matches (Live from Firestore Registrations) */}
      {myRunningMatches.length > 0 && (
        <section className="p-4 rounded-2xl bg-white dark:bg-[#0b1110] border border-slate-200/80 dark:border-emerald-500/25 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.12)] dark:shadow-[0_12px_32px_-16px_rgba(0,0,0,0.75)] space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              <Gamepad2 className="w-4 h-4 text-emerald-500" />
              <span>Running Joined Matches</span>
            </div>
            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
              {myRunningMatches.length}
            </span>
          </div>
          <div className="space-y-2">
            {myRunningMatches.map((m) => {
              const subMeta = SUB_MODE_META[resolveTournamentSubMode(m)];
              const startMs = m.startsAtIso ? Date.parse(m.startsAtIso) : NaN;
              const isLive = m.status === 'live' || (!Number.isNaN(startMs) && startMs <= Date.now());
              const slotNum = joinedSlotsMap[m.id] || 0;
              const isCoin = m.entryCurrency === 'coin';
              const entryTxt = isCoin
                ? `${Math.max(0, Math.round(Number(m.entryCoinFee || 0)))} Coins`
                : m.entryFee === 0
                  ? 'FREE'
                  : `৳${m.entryFee}`;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenMatch?.(m.id)}
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-emerald-500/20 hover:border-emerald-400/60 transition-all flex items-center justify-between gap-2.5 text-left cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                          isLive
                            ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-400/40'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/40'
                        }`}
                      >
                        {isLive ? 'LIVE' : 'UPCOMING'}
                      </span>
                      {slotNum > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[9px] font-extrabold text-cyan-700 dark:text-cyan-200 tabular-nums shrink-0">
                          Slot #{slotNum}
                        </span>
                      )}
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {m.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-white/60 tabular-nums truncate">
                      {subMeta.label} · {m.mapName} · Entry {entryTxt} · Prize ৳{m.prizePool}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-emerald-500 shrink-0" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Clean Hairline-Separated 3-Column Stats Strip */}
      <section className="rounded-2xl bg-white dark:bg-[#0b1110] border border-slate-200/80 dark:border-white/[0.08] shadow-sm dark:shadow-none grid grid-cols-3 divide-x divide-slate-200/75 dark:divide-white/[0.07]">
        <div className="py-3.5 px-2 text-center space-y-0.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-white/50">
            Matches
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {profile.matchesPlayed}
          </div>
        </div>

        <div className="py-3.5 px-2 text-center space-y-0.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-white/50">
            Wins / Kills
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {profile.wins}W · {profile.kills}K
          </div>
        </div>

        <div className="py-3.5 px-2 text-center space-y-0.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-white/50">
            Total won
          </div>
          <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            ৳{profile.totalEarned.toLocaleString()}
          </div>
        </div>
      </section>

      {/* Categorized Premium Menu Sections */}
      <div className="space-y-4">
        {menuGroups.map((group) => (
          <section key={group.heading} className="space-y-1.5">
            <h2 className="px-1.5 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-white/45">
              {group.heading}
            </h2>
            <div className="rounded-2xl bg-white dark:bg-[#0b1110] border border-slate-200/80 dark:border-white/[0.08] shadow-[0_4px_20px_-14px_rgba(15,23,42,0.12)] dark:shadow-none overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {group.rows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={row.onClick}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.035] active:bg-slate-100/80 dark:active:bg-white/[0.06] transition-all cursor-pointer group"
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-150 group-active:scale-95 ${row.iconWrapClass}`}
                  >
                    {row.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-semibold text-slate-900 dark:text-white truncate leading-snug">
                      {row.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-white/45 truncate mt-0.5 leading-snug">
                      {row.subtitle}
                    </div>
                  </div>
                  {row.isToggle ? (
                    <span
                      aria-hidden="true"
                      className={`w-11 h-6 rounded-full p-0.5 inline-flex items-center transition-colors shrink-0 ${
                        row.toggleOn
                          ? 'bg-emerald-500 justify-end'
                          : 'bg-slate-300 dark:bg-white/15 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {row.meta && (
                        <span
                          className={`text-[11px] font-semibold whitespace-nowrap ${
                            row.metaClass || 'text-slate-500 dark:text-white/55'
                          }`}
                        >
                          {row.meta}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-400 dark:text-white/30 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </div>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Bottom Clean Logout Action */}
      {onSignOut && (
        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[50px] rounded-2xl bg-white dark:bg-rose-500/[0.08] border border-rose-200 dark:border-rose-500/25 hover:bg-rose-50 dark:hover:bg-rose-500/[0.14] text-rose-600 dark:text-rose-300 text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer shadow-sm dark:shadow-none"
        >
          <LogOut className="w-4 h-4" />
          <span>Log out</span>
        </button>
      )}

      {/* --- MODALS --- */}

      {/* 1. Edit Profile Modal */}
      <ProfileSheet
        open={activeModal === 'edit'}
        title="Edit Profile"
        subtitle={email}
        icon={<Edit3 className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] text-white/55">Win Rate</div>
              <div className="text-lg font-extrabold text-emerald-400 tabular-nums">{winRate}%</div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] text-white/55">Kills / Match</div>
              <div className="text-lg font-extrabold text-white tabular-nums">{kdRatio}</div>
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-emerald-100/80">Account Name</span>
            <input
              type="text"
              required
              maxLength={50}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-emerald-100/80">Avatar Image URL</span>
            <input
              type="url"
              maxLength={500}
              value={photoUrlInput}
              onChange={(e) => setPhotoUrlInput(e.target.value)}
              placeholder="https://example.com/photo.jpg"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-emerald-100/80">Default FF In-Game Name (IGN)</span>
            <input
              type="text"
              maxLength={40}
              value={ffIgn}
              onChange={(e) => setFfIgn(e.target.value)}
              placeholder="Exact in-game name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-emerald-100/80">Default FF UID</span>
            <input
              type="text"
              maxLength={30}
              value={ffUid}
              onChange={(e) => setFfUid(e.target.value)}
              placeholder="Numeric Free Fire UID"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {savedToast ? (
              <>
                <Check className="w-4 h-4" />
                <span>Profile Saved!</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </>
            )}
          </button>
        </form>
      </ProfileSheet>

      {/* 2. Wallet & History Modal */}
      <ProfileSheet
        open={activeModal === 'wallet'}
        title="Wallet & History"
        subtitle={`Available balance: ৳${profile.walletBalance.toLocaleString()}`}
        icon={<Wallet className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <div className="space-y-5">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/70 to-[#060e0b] border border-emerald-400/40 space-y-4">
            <div>
              <div className="text-[11px] font-bold text-emerald-300/80 uppercase tracking-wider">
                Available Balance
              </div>
              <div className="text-3xl font-extrabold text-white tabular-nums mt-0.5">
                ৳{profile.walletBalance.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-emerald-200/70">BDT</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setWFeedback(null);
                  setWAmount(String(Math.max(minWithdrawal, Number(wAmount) || minWithdrawal)));
                  openModal('withdraw');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Withdraw</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveModal(null);
                  onNavigateDeposit();
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 border border-white/15 text-white text-xs font-bold hover:bg-white/15 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>Add Fund</span>
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">Transaction History</span>
              <span className="text-emerald-200/60 tabular-nums">{transactions.length} records</span>
            </div>
            {transactions.length === 0 ? (
              <div className="py-10 text-center text-xs text-white/50 rounded-2xl bg-white/[0.03] border border-white/10">
                No transactions yet.
              </div>
            ) : (
              <div className="space-y-2">
                {transactions.map((tx) => {
                  const isCredit =
                    tx.type === 'deposit' ||
                    tx.type === 'win_payout' ||
                    tx.type === 'refund' ||
                    tx.type === 'referral_commission';
                  return (
                    <div
                      key={tx.id}
                      className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        {(['bkash', 'nagad', 'rocket', 'binance', 'upi'] as string[]).includes(tx.method) ? (
                          <PaymentLogo
                            method={tx.method as GatewayMethodId}
                            logoUrl={methodLogoMap.get(tx.method as GatewayMethodId)}
                            size="md"
                          />
                        ) : (
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              isCredit
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-white/10 text-white/75'
                            }`}
                          >
                            {isCredit ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-white capitalize truncate">
                            {tx.type.replace(/_/g, ' ')}
                          </div>
                          <div className="text-[10px] text-white/50 truncate">
                            {tx.method.toUpperCase()}
                            {tx.trxReference ? ` · ${tx.trxReference}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-extrabold tabular-nums ${
                            isCredit ? 'text-emerald-400' : 'text-white'
                          }`}
                        >
                          {isCredit ? '+' : '-'}৳{tx.amount.toLocaleString()}
                        </div>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            tx.status === 'approved'
                              ? 'text-emerald-400'
                              : tx.status === 'rejected'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </ProfileSheet>

      {/* 3. Withdraw Modal */}
      <ProfileSheet
        open={activeModal === 'withdraw'}
        title="Withdraw Winnings"
        subtitle={`Min ৳${minWithdrawal} · Available ৳${profile.walletBalance.toLocaleString()}`}
        icon={<ArrowUpRight className="w-5 h-5" />}
        onClose={() => !wBusy && setActiveModal('wallet')}
      >
        <form onSubmit={handleSubmitWithdraw} className="space-y-4">
          {dailyLimitCount > 0 || dailyLimitAmount > 0 ? (
            <div
              className={`p-3 rounded-xl border text-[11px] space-y-1 ${
                dailyLimitBlocked
                  ? 'bg-red-950/55 border-red-500/40 text-red-200'
                  : 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
              }`}
            >
              <div className="font-bold">Today&apos;s Withdrawal Limit</div>
              <div className="tabular-nums">
                {dailyLimitCount > 0 && `Count: ${todayWithdrawCount}/${dailyLimitCount} `}
                {dailyLimitAmount > 0 &&
                  `· Amount: ৳${todayWithdrawTotal.toLocaleString()}/৳${dailyLimitAmount.toLocaleString()}`}
              </div>
            </div>
          ) : null}

          {wFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                wFeedback.type === 'ok'
                  ? 'bg-emerald-950/55 border-emerald-400/45 text-emerald-200'
                  : 'bg-red-950/55 border-red-500/45 text-red-300'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{wFeedback.text}</span>
            </div>
          )}

          <div className="space-y-2">
            <span className="text-xs font-semibold text-emerald-100/80">Select Gateway</span>
            <div className="grid grid-cols-3 gap-2.5">
              {(['bkash', 'nagad', 'rocket'] as const).map((m) => {
                const meta = GATEWAY_METHODS_META.find((g) => g.id === m);
                const selected = wMethod === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setWMethod(m)}
                    className={`min-h-[82px] p-2.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                      selected
                        ? m === 'bkash'
                          ? 'bg-pink-500/15 border-pink-400 shadow-[0_0_20px_rgba(236,72,153,0.3)] text-white'
                          : m === 'nagad'
                            ? 'bg-orange-500/15 border-orange-400 shadow-[0_0_20px_rgba(249,115,22,0.3)] text-white'
                            : 'bg-purple-500/15 border-purple-400 shadow-[0_0_20px_rgba(168,85,247,0.3)] text-white'
                        : 'bg-white/[0.04] border-white/10 text-emerald-100/80 hover:border-emerald-400/40'
                    }`}
                  >
                    <PaymentLogo method={m} logoUrl={methodLogoMap.get(m)} size="md" />
                    <span className="text-[11px] font-extrabold">
                      {meta?.shortTag || m.toUpperCase()}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-emerald-100/80">Amount (BDT)</span>
            <input
              type="number"
              required
              min={minWithdrawal}
              max={profile.walletBalance}
              value={wAmount}
              onChange={(e) => setWAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-sm text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-emerald-100/80">
              {wMethod.toUpperCase()} Personal Number
            </span>
            <input
              type="tel"
              required
              maxLength={20}
              value={wNumber}
              onChange={(e) => setWNumber(e.target.value)}
              placeholder="01XXXXXXXXX"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-sm text-white tabular-nums focus:outline-none focus:border-emerald-400"
            />
          </label>

          <button
            type="submit"
            disabled={wBusy || dailyLimitBlocked || profile.isBlocked}
            className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
          >
            {wBusy ? 'Submitting...' : 'Confirm Withdrawal Request'}
          </button>
        </form>
      </ProfileSheet>

      {/* 4. Update Bio Modal (50-char color/font request for Admin approval) */}
      <ProfileSheet
        open={activeModal === 'bio'}
        title="Update Bio"
        subtitle="Max 50 characters · Admin approval required"
        icon={<Sparkles className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <form onSubmit={handleSubmitBioRequest} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-200/75">
              নতুন বায়ো বা পরিবর্তন Admin Approve করলেই প্রোফাইলে দেখাবে।
            </span>
            {bioRequest?.status === 'pending' && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold">
                Pending
              </span>
            )}
            {bioRequest?.status === 'approved' && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-extrabold">
                Approved
              </span>
            )}
            {bioRequest?.status === 'rejected' && (
              <span className="px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-400/40 text-red-300 text-[10px] font-extrabold">
                Rejected
              </span>
            )}
          </div>

          {bioRequest?.status === 'rejected' && bioRequest.rejectReason && (
            <div className="p-3 rounded-xl bg-red-950/55 border border-red-500/40 text-xs text-red-200 space-y-0.5">
              <div className="font-bold text-red-300">Rejection Reason:</div>
              <div>{bioRequest.rejectReason}</div>
            </div>
          )}

          {bioRequest?.status === 'pending' && (
            <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-400/35 text-[11px] text-amber-200">
              রিভিউতে আছে: <span className="font-bold">&ldquo;{bioRequest.bio}&rdquo;</span>
            </div>
          )}

          {bioFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs ${
                bioFeedback.type === 'ok'
                  ? 'bg-emerald-950/55 border-emerald-400/40 text-emerald-200'
                  : 'bg-red-950/55 border-red-500/40 text-red-300'
              }`}
            >
              {bioFeedback.text}
            </div>
          )}

          <div className="p-4 rounded-xl bg-[#040807] border border-white/10 text-center space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-emerald-200/50 font-semibold">
              Live Bio Preview
            </div>
            <p
              className={`text-base sm:text-lg leading-snug break-words min-h-[28px] ${getBioColorClass(bioColor)} ${getBioFontStyle(bioFont).extraClass}`}
              style={{ fontFamily: getBioFontStyle(bioFont).fontFamily }}
            >
              {bioText.trim() || 'Your stylish bio preview...'}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-emerald-100/80 font-semibold">Bio Text</span>
              <span className="text-emerald-300/80 tabular-nums font-bold">{bioText.length}/50</span>
            </div>
            <input
              type="text"
              maxLength={50}
              value={bioText}
              onChange={(e) => {
                setBioText(e.target.value.slice(0, 50));
                setBioFeedback(null);
              }}
              placeholder="Write your cool FF bio (max 50 chars)..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-emerald-100/80">Bio Color</div>
            <div className="grid grid-cols-4 gap-2">
              {BIO_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setBioColor(c.id)}
                  title={c.label}
                  className={`h-9 rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer ${
                    bioColor === c.id
                      ? 'border-white scale-105'
                      : 'border-white/15 opacity-80 hover:opacity-100'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full ${c.swatchClass}`} />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-emerald-100/80">Bio Font Style</div>
            <div className="grid grid-cols-3 gap-2">
              {BIO_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBioFont(f.id)}
                  className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs transition-all cursor-pointer truncate ${
                    bioFont === f.id
                      ? 'bg-emerald-500/20 border-emerald-400 text-white'
                      : 'bg-white/5 border-white/10 text-emerald-100/75 hover:text-white'
                  }`}
                  style={{ fontFamily: f.fontFamily }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={bioBusy || !bioText.trim() || profile.isBlocked}
            className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
          >
            {bioBusy
              ? 'Sending Request...'
              : profile.bio
                ? 'Request Bio Update'
                : 'Send Bio for Approval'}
          </button>
        </form>
      </ProfileSheet>

      {/* 5. View Level Modal */}
      <ProfileSheet
        open={activeModal === 'level'}
        title="Your Level & Perks"
        subtitle={levelInfo.currentLabel}
        icon={<Award className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-emerald-100/80 tabular-nums">
              <span>Total Earned ৳{levelInfo.earned.toLocaleString()}</span>
              <span>Target: ৳{levelInfo.targetAmount.toLocaleString()}</span>
            </div>
            <div className="h-3 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-300 to-white transition-all duration-500"
                style={{ width: `${Math.max(4, levelInfo.pct)}%` }}
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-emerald-100/85 flex items-start gap-2 leading-relaxed">
            <Zap className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>
              {levelInfo.isMax
                ? 'Maximum Grandmaster tier reached! All arena perks unlocked.'
                : `Earn ৳${levelInfo.remaining.toLocaleString()} more in prizes to unlock ${levelInfo.nextTier.title} (${levelInfo.nextTier.perk}).`}
            </span>
          </div>

          <div className="space-y-2.5">
            {LEVEL_TIERS.map((tier) => {
              const unlocked = levelInfo.earned >= tier.threshold;
              return (
                <div
                  key={tier.level}
                  className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                    unlocked
                      ? 'bg-emerald-500/15 border-emerald-400/45 text-white'
                      : 'bg-white/[0.03] border-white/10 text-white/65'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 font-bold">
                      {unlocked ? (
                        <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-white/40" />
                      )}
                      <span>{tier.title}</span>
                    </div>
                    <div className="text-[11px] text-white/55 mt-0.5">{tier.perk}</div>
                  </div>
                  <span className="text-[11px] font-bold tabular-nums shrink-0">
                    ৳{tier.threshold}+
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </ProfileSheet>

      {/* 6. Refer & Earn 5% Modal */}
      <ProfileSheet
        open={activeModal === 'referral'}
        title="Refer & Earn 5%"
        subtitle={`Commission earned: ৳${Number(profile.referralEarnings || 0).toLocaleString()}`}
        icon={<Gift className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-emerald-200/75">
              <span className="font-semibold">Your Referral Code</span>
              <span className="tabular-nums text-emerald-300 font-bold">
                {referredFriends.length} Referred
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/30 text-sm font-bold tracking-wider text-emerald-300 tabular-nums">
                {profile.playerCode}
              </div>
              <button
                type="button"
                onClick={copyReferralCode}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedRefCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedRefCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {profile.referredByUid ? (
            <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/35 flex items-center justify-between gap-2 text-xs">
              <span className="text-emerald-100/85 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Referral Code Redeemed</span>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#040807] border border-emerald-400/40 text-emerald-300 font-bold tabular-nums">
                {profile.referredByCode}
              </span>
            </div>
          ) : (
            <form onSubmit={handleRedeemReferralCode} className="space-y-2">
              <label className="block text-[11px] font-semibold text-emerald-100/85">
                Have a friend&apos;s Referral Code? Redeem it once:
              </label>
              {redeemFeedback && (
                <div
                  className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${
                    redeemFeedback.type === 'ok'
                      ? 'bg-emerald-950/55 border-emerald-400/45 text-emerald-200'
                      : 'bg-red-950/55 border-red-500/45 text-red-300'
                  }`}
                >
                  {redeemFeedback.text}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={20}
                  value={redeemCodeInput}
                  onChange={(e) => setRedeemCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. FF-XXXXXX)"
                  className="flex-1 px-3 py-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white uppercase tracking-wider focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={redeeming || !redeemCodeInput.trim()}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {redeeming ? '...' : 'Redeem'}
                </button>
              </div>
            </form>
          )}

          {referredFriends.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200/80">
                <Users className="w-3.5 h-3.5 text-emerald-400" />
                <span>Your Referred Players</span>
              </div>
              <div className="space-y-1.5">
                {referredFriends.map((refItem) => (
                  <div
                    key={refItem.uid}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-white font-bold truncate">{refItem.displayName}</div>
                      <div className="text-[10px] text-emerald-300/75 tabular-nums">
                        {refItem.playerCode}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-emerald-400 font-extrabold tabular-nums">
                        +৳{Number(refItem.totalCommissionEarned || 0).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-white/50">5% earned</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </ProfileSheet>

      {/* 7. Developer Profile Modal (Admin-configured) */}
      <ProfileSheet
        open={activeModal === 'developer'}
        title="Developer Profile"
        subtitle="About the development team"
        icon={<Code2 className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <div className="space-y-5">
          {!hasAnyDevInfo ? (
            <div className="py-10 px-4 text-center space-y-2 rounded-2xl bg-white/[0.03] border border-white/10">
              <Code2 className="w-8 h-8 text-emerald-400/70 mx-auto" />
              <div className="text-sm font-bold text-white">Developer info not set yet</div>
              <p className="text-xs text-white/55">
                Admin can configure developer name, photo, bio &amp; contact links inside Admin Panel → Settings.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-emerald-400/60 bg-[#0b1411] flex items-center justify-center shadow-[0_0_28px_rgba(16,185,129,0.25)]">
                  {devPhoto && !devAvatarFailed ? (
                    <img
                      src={devPhoto}
                      alt={appConfig.devName || 'Developer'}
                      referrerPolicy="no-referrer"
                      onError={() => setDevAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Code2 className="w-10 h-10 text-emerald-400" />
                  )}
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl font-extrabold text-white">
                    {appConfig.devName || 'FF TOUR Developer'}
                  </h3>
                  <div className="text-xs font-semibold text-emerald-300">
                    {appConfig.devRole || 'App Developer & Founder'}
                  </div>
                </div>
                {appConfig.devBio && appConfig.devBio.trim() && (
                  <p className="text-xs text-white/75 leading-relaxed max-w-sm whitespace-pre-line">
                    {appConfig.devBio}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                {devTelegramHref && (
                  <a
                    href={devTelegramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-200 text-xs font-bold flex items-center justify-between gap-3 hover:bg-sky-500/25 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Send className="w-4 h-4 text-sky-300" />
                      <span>Telegram</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                  </a>
                )}

                {devWhatsappHref && (
                  <a
                    href={devWhatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-bold flex items-center justify-between gap-3 hover:bg-emerald-500/25 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <MessageCircle className="w-4 h-4 text-emerald-300" />
                      <span>WhatsApp</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                  </a>
                )}

                {devEmail && (
                  <a
                    href={`mailto:${devEmail}`}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-xs font-bold flex items-center justify-between gap-3 hover:bg-white/10 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <Mail className="w-4 h-4 text-amber-300 shrink-0" />
                      <span className="truncate">{devEmail}</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  </a>
                )}

                {devWebsiteHref && (
                  <a
                    href={devWebsiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 text-xs font-bold flex items-center justify-between gap-3 hover:bg-cyan-500/25 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Globe className="w-4 h-4 text-cyan-300" />
                      <span>Website</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                  </a>
                )}

                {devYoutubeHref && (
                  <a
                    href={devYoutubeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-bold flex items-center justify-between gap-3 hover:bg-rose-500/25 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Youtube className="w-4 h-4 text-rose-300" />
                      <span>YouTube</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                  </a>
                )}
              </div>
            </>
          )}
        </div>
      </ProfileSheet>

      {/* Shop & Avatar Frames Modal */}
      <ProfileSheet
        open={activeModal === 'shop'}
        title="Shop & Avatar Frames"
        subtitle="Customize your profile ring using Kill Coins"
        icon={<ShoppingBag className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 to-emerald-500/10 border border-amber-400/35 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CoinIcon className="w-9 h-9" />
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">
                  Your Coin Balance
                </div>
                <div className="text-2xl font-extrabold text-white tabular-nums">
                  {userCoins.toLocaleString()} <span className="text-xs text-amber-300">Coins</span>
                </div>
              </div>
            </div>
            <div className="text-right text-[10px] text-emerald-100/70 max-w-[130px] leading-relaxed">
              ম্যাচে প্রতিটি কিলে অটোমেটিক কয়েন পাবেন (Default: 1 Kill = 1 Coin)
            </div>
          </div>

          {shopFeedback && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold border ${
                shopFeedback.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
              }`}
            >
              {shopFeedback.text}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {SHOP_FRAMES.map((item) => {
              const owned = ownedFrameIds.has(item.id);
              const equipped = equippedFrameId === item.id;
              const isBusy = shopBusyId === item.id;
              const canAfford = userCoins >= item.cost;

              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-2xl border space-y-3 transition-colors ${
                    equipped
                      ? 'bg-emerald-500/12 border-emerald-400/60'
                      : 'bg-white/[0.03] border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <AvatarFrameWrap frameId={item.id} size="md">
                      <div className="relative z-10 w-12 h-12 rounded-full overflow-hidden bg-[#0a1210] flex items-center justify-center ring-2 ring-[#040807]">
                        {profile.photoURL && !avatarFailed ? (
                          <img
                            src={profile.photoURL}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <UserIcon className="w-5 h-5 text-emerald-400/80" />
                        )}
                      </div>
                    </AvatarFrameWrap>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold text-white truncate">{item.name}</div>
                      <div className="text-[11px] text-white/55 truncate">{item.nameBn}</div>
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 tabular-nums">
                        {item.cost === 0 ? (
                          <span className="text-emerald-300">Free</span>
                        ) : (
                          <>
                            <CoinIcon className="w-3.5 h-3.5" />
                            <span>{item.cost} Coins</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-white/55 leading-relaxed">{item.description}</p>

                  <button
                    type="button"
                    disabled={isBusy || equipped}
                    onClick={() => void handleShopFrameAction(item)}
                    className={`w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-65 inline-flex items-center justify-center gap-1.5 ${
                      equipped
                        ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                        : owned
                          ? 'bg-white/10 hover:bg-white/15 border border-white/15 text-white'
                          : canAfford
                            ? 'bg-amber-400 hover:bg-amber-300 text-[#040807]'
                            : 'bg-white/5 border border-white/10 text-white/45'
                    }`}
                  >
                    {isBusy
                      ? 'Saving...'
                      : equipped
                        ? 'Equipped ✓'
                        : owned
                          ? 'Equip Frame'
                          : `Unlock (${item.cost} Coins)`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </ProfileSheet>

      {/* Verified Badge Application Modal (with YouTube / TikTok Links & Admin-Editable Benefits) */}
      <ProfileSheet
        open={activeModal === 'verify'}
        title="Verified Badge Application"
        subtitle="Apply as a Player or Content Creator"
        icon={<ShieldCheck className="w-5 h-5" />}
        onClose={() => setActiveModal(null)}
      >
        <div className="space-y-4">
          {profile.isVerified && (
            <div className="p-3.5 rounded-2xl bg-sky-500/15 border border-sky-400/45 flex items-center gap-3 text-xs text-sky-100">
              <VerifiedBadge isVerified verifiedType={profile.verifiedType} size="md" />
              <div>
                <div className="font-extrabold text-white">
                  আপনার অ্যাকাউন্ট ইতিমধ্যেই Verified!
                </div>
                <div className="text-[11px] text-sky-200/80">
                  Badge Type: {profile.verifiedType === 'creator' ? 'Content Creator' : 'Verified Player'}
                </div>
              </div>
            </div>
          )}

          {!profile.isVerified && verifyRequest?.status === 'pending' && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-100 font-semibold">
              আপনার আবেদনটি বর্তমানে Pending আছে। Admin রিভিউ করে Approve করলেই ব্যাজ চালু হবে।
            </div>
          )}

          {!profile.isVerified && verifyRequest?.status === 'rejected' && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 space-y-1">
              <div className="font-extrabold text-rose-300">আবেদন Reject করা হয়েছে</div>
              <div>কারণ: {verifyRequest.rejectReason || 'তথ্য অসম্পূর্ণ ছিল।'}</div>
              <div className="text-[11px] text-rose-100/75">
                সঠিক তথ্য দিয়ে নিচ থেকে আবার আবেদন করতে পারবেন।
              </div>
            </div>
          )}

          {vFeedback && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold border ${
                vFeedback.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
              }`}
            >
              {vFeedback.text}
            </div>
          )}

          {!profile.isVerified && (
            <form onSubmit={handleSubmitVerification} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2 bg-[#040807] p-1 rounded-xl border border-white/10">
                {(
                  [
                    { id: 'creator', label: 'Content Creator' },
                    { id: 'player', label: 'Pro Player' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playSound('click');
                      setVType(opt.id);
                    }}
                    className={`py-2.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      vType === opt.id
                        ? 'bg-emerald-500 text-[#040807]'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {vType === 'creator' && (
                <div className="space-y-3 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
                  <div className="text-[11px] font-bold text-amber-300">
                    Content Creator Links (YouTube / TikTok)
                  </div>
                  <label className="block space-y-1">
                    <span className="text-xs text-white/80">YouTube Channel Link</span>
                    <input
                      type="url"
                      maxLength={250}
                      value={vYoutube}
                      onChange={(e) => setVYoutube(e.target.value)}
                      placeholder="https://youtube.com/@yourchannel"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-white/80">TikTok Profile Link</span>
                    <input
                      type="url"
                      maxLength={250}
                      value={vTiktok}
                      onChange={(e) => setVTiktok(e.target.value)}
                      placeholder="https://tiktok.com/@yourusername"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-white/80">Facebook / Other Link (Optional)</span>
                    <input
                      type="url"
                      maxLength={250}
                      value={vOtherLink}
                      onChange={(e) => setVOtherLink(e.target.value)}
                      placeholder="https://facebook.com/yourpage"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-white/80">Subscribers / Followers Count</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={vFollowers}
                      onChange={(e) => setVFollowers(e.target.value)}
                      placeholder="e.g. YT 10K / TikTok 25K"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs text-white/85 font-semibold">
                  আবেদনের কারণ / আপনার সম্পর্কে লিখুন *
                </span>
                <textarea
                  rows={3}
                  required
                  maxLength={300}
                  value={vReason}
                  onChange={(e) => setVReason(e.target.value)}
                  placeholder="কেন আপনি ভেরিফাইড ব্যাজ নিতে চান তা সংক্ষেপে লিখুন..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[#040807] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
              </label>

              <button
                type="submit"
                disabled={vBusy}
                className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#040807] text-xs font-extrabold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {vBusy
                    ? 'Submitting...'
                    : verifyRequest?.status === 'pending'
                      ? 'Update Pending Request'
                      : 'Submit Verified Badge Request'}
                </span>
              </button>
            </form>
          )}

          {/* Admin-editable Verified Badge Benefits shown below the form */}
          <div className="p-4 rounded-2xl bg-sky-950/30 border border-sky-400/30 space-y-2">
            <div className="text-xs font-extrabold text-sky-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>Verified Badge এর সুবিধা সমূহ</span>
            </div>
            <div className="text-xs text-sky-100/85 whitespace-pre-line leading-relaxed">
              {(appConfig.verifiedBadgeBenefits || DEFAULT_VERIFIED_BADGE_BENEFITS).trim()}
            </div>
          </div>
        </div>
      </ProfileSheet>

      {/* MVP Winner Poster Generator Modal */}
      <MvpPosterModal
        open={activeModal === 'poster'}
        profile={profile}
        transactions={transactions}
        appTitle={appConfig.splashTitle || 'FF TOUR'}
        appLogoUrl={appConfig.appLogoUrl}
        onClose={() => setActiveModal(null)}
      />
    </div>
  );
}
