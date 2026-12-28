import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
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
  Camera,
  Check,
  Copy,
  Crosshair,
  Gift,
  Lock,
  Save,
  ShieldAlert,
  Sparkles,
  Unlock,
  User as UserIcon,
  UserCheck,
  Users,
  Wallet,
  X,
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
  BIO_COLORS,
  BIO_FONTS,
  BioColorId,
  BioFontId,
  BioRequest,
  getBioColorClass,
  getBioFontStyle,
  ReferralRecord,
  TransactionRecord,
  UserProfile,
} from '../lib/types';
import { TiltCard3D } from './TiltCard3D';

interface ProfileViewProps {
  profile: UserProfile;
  email: string;
  transactions: TransactionRecord[];
  appConfig: AppConfig;
  onNavigateDeposit: () => void;
}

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

export function ProfileView({
  profile,
  email,
  transactions,
  appConfig,
  onNavigateDeposit,
}: ProfileViewProps) {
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
  const [editingPhoto, setEditingPhoto] = useState(false);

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

  // Stylish Bio Request State (Admin approval required for initial bio & every update)
  const [bioRequest, setBioRequest] = useState<BioRequest | null>(null);
  const [bioText, setBioText] = useState((profile.bio || '').slice(0, 50));
  const [bioColor, setBioColor] = useState<BioColorId>(profile.bioColor || 'emerald');
  const [bioFont, setBioFont] = useState<BioFontId>(profile.bioFont || 'rajdhani');
  const [bioBusy, setBioBusy] = useState(false);
  const [bioFeedback, setBioFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const bioInitializedRef = useState(() => ({ done: false }))[0];

  // Withdrawal Modal State
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [wMethod, setWMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [wAmount, setWAmount] = useState(String(minWithdrawal));
  const [wNumber, setWNumber] = useState('');
  const [wBusy, setWBusy] = useState(false);
  const [wFeedback, setWFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useBackHandler(withdrawOpen && !wBusy, () => setWithdrawOpen(false), 45);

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
      };
      if (profile.photoURL) {
        payload.photoURL = profile.photoURL.slice(0, 500);
      }
      if (!bioRequest) {
        payload.createdAt = serverTimestamp();
      } else {
        payload.createdAt = bioRequest.createdAt || serverTimestamp();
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

  const winRate =
    profile.matchesPlayed > 0
      ? Math.round((profile.wins / profile.matchesPlayed) * 100)
      : 0;

  const kdRatio =
    profile.matchesPlayed > 0
      ? (profile.kills / profile.matchesPlayed).toFixed(2)
      : '0.00';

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
        text: `Success! You are now linked to ${referrerDoc.displayName} (${referrerDoc.playerCode}). They will earn 5% commission on your deposits.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `referrals/${profile.uid}`);
    } finally {
      setRedeeming(false);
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
      setEditingPhoto(false);
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 2000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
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
      const userRef = doc(db, 'users', profile.uid);
      const txRef = doc(db, 'transactions', txId);

      batch.update(userRef, {
        walletBalance: Number((profile.walletBalance - amount).toFixed(2)),
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      batch.set(txRef, {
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

  return (
    <div className="space-y-8">
      {/* Top Emerald Greeting Banner + Balance Card + Quick Stat Tiles (Screenshot 1 inspired) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          {/* Green Hero Account Card */}
          <div className="p-6 rounded-2xl bg-gradient-to-br from-emerald-600/90 via-emerald-700/85 to-[#063a2a] border border-emerald-400/40 shadow-[0_20px_50px_-20px_rgba(16,185,129,0.45)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  <div className="w-16 h-16 rounded-2xl bg-white/95 text-emerald-700 flex items-center justify-center overflow-hidden shadow-lg border-2 border-emerald-200/70">
                    {profile.photoURL ? (
                      <img
                        src={profile.photoURL}
                        alt={profile.displayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UserIcon className="w-8 h-8" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPhoto((v) => !v)}
                    aria-label="Edit avatar URL"
                    className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-[#040807] border border-emerald-300 text-emerald-300 flex items-center justify-center hover:bg-emerald-500 hover:text-[#040807] transition-colors cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <h1 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                    Hello, {profile.displayName}
                  </h1>
                  <div className="text-xs text-emerald-50/90">
                    {email} · ID: <span className="font-bold">{profile.playerCode}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={copyPlayerCode}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#040807]/55 border border-white/25 text-xs text-white font-semibold hover:bg-[#040807]/80 transition-colors inline-flex items-center gap-2 cursor-pointer tabular-nums"
              >
                <span>UID: {profile.playerCode}</span>
                {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            {profile.bio && profile.bio.trim().length > 0 && (
              <div className="px-4 py-2.5 rounded-xl bg-[#040807]/55 border border-white/15">
                <p
                  className={`text-sm sm:text-base leading-snug break-words ${getBioColorClass(profile.bioColor)} ${getBioFontStyle(profile.bioFont).extraClass}`}
                  style={{ fontFamily: getBioFontStyle(profile.bioFont).fontFamily }}
                >
                  {profile.bio}
                </p>
              </div>
            )}

            {editingPhoto && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/15 text-xs">
                <input
                  type="url"
                  maxLength={500}
                  value={photoUrlInput}
                  onChange={(e) => setPhotoUrlInput(e.target.value)}
                  placeholder="Paste avatar image URL (https://...)"
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[#040807]/80 border border-white/25 text-white placeholder:text-emerald-100/50 focus:outline-none focus:border-white"
                />
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-white text-emerald-900 font-bold cursor-pointer"
                >
                  Save Avatar
                </button>
              </div>
            )}
          </div>

          {/* AVAILABLE BALANCE Card with Withdraw Button right beside Balance */}
          <TiltCard3D className="p-5 rounded-2xl glass-panel border border-emerald-400/35">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-emerald-300/85 font-semibold">
                  <Wallet className="w-4 h-4 text-emerald-400" />
                  <span>AVAILABLE BALANCE</span>
                </div>
                <div className="text-3xl font-bold text-white tabular-nums">
                  ৳{profile.walletBalance.toLocaleString()}{' '}
                  <span className="text-xs font-medium text-emerald-200/75">BDT</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setWFeedback(null);
                    setWAmount(String(Math.max(minWithdrawal, Number(wAmount) || minWithdrawal)));
                    pushNavHistory('profile/withdraw');
                    setWithdrawOpen(true);
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold hover:bg-emerald-400 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 shadow-[0_0_24px_rgba(16,185,129,0.35)]"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Withdraw</span>
                </button>
                <button
                  type="button"
                  onClick={onNavigateDeposit}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl glass-subpanel text-emerald-100 text-xs font-semibold hover:border-emerald-400/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Add Fund
                </button>
              </div>
            </div>
          </TiltCard3D>

          {/* 2-Column Highlight Cards (Screenshot 1) + Full Career Stats */}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl glass-panel text-center space-y-1">
              <div className="text-3xl font-bold text-emerald-400 tabular-nums">
                {profile.matchesPlayed}
              </div>
              <div className="text-xs text-emerald-100/70 font-semibold">TOTAL MATCHES</div>
            </div>
            <div className="p-5 rounded-2xl glass-panel text-center space-y-1">
              <div className="text-3xl font-bold text-emerald-400 tabular-nums">
                ৳{profile.totalEarned.toLocaleString()}
              </div>
              <div className="text-xs text-emerald-100/70 font-semibold">TOTAL EARNED</div>
            </div>
          </div>

          {/* Complete Career Breakdown (Preserved) */}
          <div className="p-5 rounded-2xl glass-panel space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100/85">
              <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
              <span>Career Combat Statistics</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl glass-subpanel">
                <div className="text-xs text-emerald-200/60">Wins / Booyahs</div>
                <div className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">
                  {profile.wins}
                </div>
              </div>
              <div className="p-3 rounded-xl glass-subpanel">
                <div className="text-xs text-emerald-200/60">Total Kills</div>
                <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                  {profile.kills}
                </div>
              </div>
              <div className="p-3 rounded-xl glass-subpanel">
                <div className="text-xs text-emerald-200/60">Win Rate</div>
                <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                  {winRate}%
                </div>
              </div>
              <div className="p-3 rounded-xl glass-subpanel">
                <div className="text-xs text-emerald-200/60">Kills / Match</div>
                <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                  {kdRatio}
                </div>
              </div>
            </div>
          </div>

          {/* Stylish Profile Bio Request Card (Max 50 chars, Admin Approval) */}
          <form
            onSubmit={handleSubmitBioRequest}
            className="p-5 rounded-2xl glass-panel border border-emerald-500/25 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>Customize Bio</span>
              </div>
              {bioRequest?.status === 'pending' && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold">
                  Pending Approval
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

            <p className="text-[11px] text-emerald-200/70 leading-relaxed">
              সর্বোচ্চ ৫০ অক্ষরের রঙিন ও স্টাইলিশ বায়ো সেট করুন। নতুন বায়ো বা আপডেট Admin Approve করলেই প্রোফাইলে দেখাবে।
            </p>

            {bioRequest?.status === 'rejected' && bioRequest.rejectReason && (
              <div className="p-3 rounded-xl bg-red-950/55 border border-red-500/40 text-xs text-red-200 space-y-0.5">
                <div className="font-bold text-red-300">Rejection Reason:</div>
                <div>{bioRequest.rejectReason}</div>
              </div>
            )}

            {bioRequest?.status === 'pending' && (
              <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-400/35 text-[11px] text-amber-200">
                আপনার পাঠানো বায়ো (<span className="font-bold">&ldquo;{bioRequest.bio}&rdquo;</span>) এখন Admin রিভিউতে আছে। চাইলে নতুন করে এডিট করে আবার পাঠাতে পারেন।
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

            {/* Live Styled Preview */}
            <div className="p-4 rounded-xl bg-[#040807]/90 border border-white/10 text-center space-y-1">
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
                <span className="text-emerald-300/80 tabular-nums font-bold">
                  {bioText.length}/50
                </span>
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-xs sm:text-sm text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-emerald-400"
              />
            </div>

            {/* 8 Color Swatches */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-emerald-100/80">Bio Color</div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {BIO_COLORS.map((c) => {
                  const selected = bioColor === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setBioColor(c.id)}
                      title={c.label}
                      className={`h-9 rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer ${
                        selected
                          ? 'border-white scale-105 shadow-[0_0_12px_rgba(255,255,255,0.35)]'
                          : 'border-white/15 opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-full ${c.swatchClass}`} />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 6 Stylish Fonts */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-emerald-100/80">Bio Font Style</div>
              <div className="grid grid-cols-3 gap-2">
                {BIO_FONTS.map((f) => {
                  const selected = bioFont === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setBioFont(f.id)}
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs transition-all cursor-pointer truncate ${
                        selected
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'glass-subpanel border-white/10 text-emerald-100/75 hover:text-white'
                      }`}
                      style={{ fontFamily: f.fontFamily }}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={bioBusy || !bioText.trim() || profile.isBlocked}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 shadow-[0_8px_22px_rgba(16,185,129,0.28)]"
            >
              {bioBusy
                ? 'Sending Request...'
                : profile.bio
                  ? 'Request Bio Update'
                  : 'Send Bio for Approval'}
            </button>
          </form>
        </div>

        {/* Right Column: YOUR LEVEL Progression Card + Referral Card + Editable Free Fire Identity */}
        <div className="lg:col-span-5 space-y-5">
          {/* YOUR LEVEL Card (Screenshot 4 inspired) */}
          <div className="p-6 rounded-2xl bg-gradient-to-br from-[#1f2937]/90 via-[#122620]/90 to-[#081512]/95 border border-emerald-400/25 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-emerald-300">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] text-emerald-200/65 font-semibold">YOUR LEVEL</div>
                  <div className="text-base font-bold text-white">{levelInfo.currentLabel}</div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-white text-[#040807] text-[11px] font-bold">
                UNLOCKED
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-emerald-100/80 tabular-nums">
                <span>Total Earned ৳{levelInfo.earned.toLocaleString()}</span>
                <span>Target: ৳{levelInfo.targetAmount.toLocaleString()}</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {LEVEL_TIERS.map((tier) => {
                const unlocked = levelInfo.earned >= tier.threshold;
                return (
                  <div
                    key={tier.level}
                    className={`p-3 rounded-xl border text-xs ${
                      unlocked
                        ? 'bg-emerald-500/15 border-emerald-400/45 text-white'
                        : 'bg-white/5 border-white/10 text-emerald-100/75'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {unlocked ? (
                        <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-emerald-200/50" />
                      )}
                      <span>{tier.title}</span>
                    </div>
                    <div className="text-[11px] text-emerald-200/60 mt-0.5 tabular-nums">
                      ৳{tier.threshold}+ earned
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Code-Based Referral Hub (5% Deposit Commission) */}
          <div className="p-5 rounded-2xl glass-panel space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Refer & Earn 5%</div>
                  <div className="text-[11px] text-emerald-200/65">
                    Share your code. Earn 5% when friends deposit!
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-emerald-200/60 font-semibold">COMMISSION</div>
                <div className="text-sm font-bold text-emerald-400 tabular-nums">
                  ৳{Number(profile.referralEarnings || 0).toLocaleString()}
                </div>
              </div>
            </div>

            {/* My Referral Code */}
            <div className="p-3.5 rounded-xl glass-subpanel space-y-2">
              <div className="flex items-center justify-between text-[11px] text-emerald-200/70">
                <span className="font-semibold">Your Referral Code</span>
                <span className="tabular-nums text-emerald-300 font-semibold">
                  {referredFriends.length} Referred
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/30 text-sm font-bold tracking-wider text-emerald-300 tabular-nums">
                  {profile.playerCode}
                </div>
                <button
                  type="button"
                  onClick={copyReferralCode}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold hover:bg-emerald-400 transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedRefCode ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedRefCode ? 'Copied' : 'Copy Code'}</span>
                </button>
              </div>
            </div>

            {/* Redeem Someone Else's Referral Code */}
            {profile.referredByUid ? (
              <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/35 flex items-center justify-between gap-2 text-xs">
                <span className="text-emerald-100/85 inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Referral Code Redeemed</span>
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#040807]/75 border border-emerald-400/40 text-emerald-300 font-bold tabular-nums">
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
                    className="flex-1 px-3 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-xs text-white uppercase tracking-wider focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={redeeming || !redeemCodeInput.trim()}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-bold hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {redeeming ? 'Applying...' : 'Redeem'}
                  </button>
                </div>
              </form>
            )}

            {/* Referred Friends & Earned 5% Commission List */}
            {referredFriends.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-emerald-500/20">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200/80">
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Your Referred Players (5% Per Deposit)</span>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {referredFriends.map((refItem) => (
                    <div
                      key={refItem.uid}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg glass-subpanel text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="text-white font-semibold truncate">
                          {refItem.displayName}
                        </div>
                        <div className="text-emerald-300/75 tabular-nums">
                          {refItem.playerCode}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-emerald-400 font-bold tabular-nums">
                          +৳{Number(refItem.totalCommissionEarned || 0).toLocaleString()}
                        </div>
                        <div className="text-[10px] text-emerald-200/55">5% earned</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Editable Free Fire Identity Card (Preserved) */}
          <form
            onSubmit={handleSaveProfile}
            className="p-6 rounded-2xl glass-panel flex flex-col justify-between space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <span>Free Fire Identity</span>
              </div>
              <span className="text-xs text-emerald-200/65 tabular-nums">{profile.playerCode}</span>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-emerald-100/80">Account Name</span>
              <input
                type="text"
                required
                maxLength={50}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-emerald-100/80">Default FF In-Game Name (IGN)</span>
              <input
                type="text"
                maxLength={40}
                value={ffIgn}
                onChange={(e) => setFfIgn(e.target.value)}
                placeholder="Exact in-game name"
                className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-emerald-100/80">Default FF UID</span>
              <input
                type="text"
                maxLength={30}
                value={ffUid}
                onChange={(e) => setFfUid(e.target.value)}
                placeholder="Numeric Free Fire UID"
                className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-400"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_0_20px_rgba(16,185,129,0.28)]"
            >
              {savedToast ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Profile Saved</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Updating...' : 'Save Identity'}</span>
                </>
              )}
            </button>
          </form>
        </div>
      </section>

      {/* Complete Transaction History (Preserved) */}
      <section className="rounded-2xl glass-panel overflow-hidden">
        <div className="px-6 py-4 border-b border-emerald-500/20 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Wallet & Match Ledger</h2>
          <span className="text-xs text-emerald-200/65 tabular-nums">
            {transactions.length} Entries
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-emerald-200/65">
            No withdrawals, deposits, entry fees, or prize payouts recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
                <tr>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Method</th>
                  <th className="py-3 px-4 font-medium">Reference</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-500/15">
                {transactions.map((tx) => {
                  const isCredit =
                    tx.type === 'deposit' ||
                    tx.type === 'win_payout' ||
                    tx.type === 'refund' ||
                    tx.type === 'referral_commission';
                  return (
                    <tr key={tx.id} className="hover:bg-emerald-500/10">
                      <td className="py-3 px-4 font-medium text-white flex items-center gap-2">
                        {isCredit ? (
                          <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        )}
                        <span className="capitalize">{tx.type.replace('_', ' ')}</span>
                      </td>
                      <td className="py-3 px-4 text-emerald-100/80 uppercase">{tx.method}</td>
                      <td className="py-3 px-4 text-emerald-100/75">
                        <div>{tx.trxReference || tx.accountNumber || '—'}</div>
                        {tx.adminNote && (
                          <div className="text-[11px] text-emerald-200/50">{tx.adminNote}</div>
                        )}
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
                      <td
                        className={`py-3 px-4 text-right font-bold tabular-nums ${
                          isCredit ? 'text-emerald-400' : 'text-white'
                        }`}
                      >
                        {isCredit ? '+' : '-'}৳{tx.amount.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Withdrawal Modal Triggered Beside Balance */}
      {withdrawOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md glass-panel rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-emerald-500/20 bg-[#040807]/85 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <ArrowUpRight className="w-4 h-4 text-emerald-400" />
                <span>Withdraw Winnings</span>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-emerald-200/70 hover:text-white hover:bg-emerald-500/15 cursor-pointer"
                aria-label="Close withdrawal modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3.5 rounded-xl glass-subpanel flex items-center justify-between text-xs">
                <span className="text-emerald-200/65">Available Balance</span>
                <span className="text-base font-bold text-white tabular-nums">
                  ৳{profile.walletBalance.toLocaleString()}
                </span>
              </div>

              {(dailyLimitCount > 0 || dailyLimitAmount > 0) && (
                <div
                  className={`p-3 rounded-xl border text-xs space-y-1 tabular-nums ${
                    dailyLimitBlocked
                      ? 'bg-amber-950/50 border-amber-400/45 text-amber-200'
                      : 'glass-subpanel border-emerald-500/25 text-emerald-100/85'
                  }`}
                >
                  <div className="font-semibold text-[11px] uppercase tracking-wider opacity-80">
                    Daily Withdrawal Limit
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {dailyLimitCount > 0 && (
                      <span>
                        Requests: <strong>{todayWithdrawCount}</strong> / {dailyLimitCount}
                      </span>
                    )}
                    {dailyLimitAmount > 0 && (
                      <span>
                        Amount: <strong>৳{todayWithdrawTotal.toLocaleString()}</strong> / ৳
                        {dailyLimitAmount.toLocaleString()}
                      </span>
                    )}
                  </div>
                  {dailyLimitBlocked && (
                    <div className="text-[11px] text-amber-300 font-medium pt-0.5">
                      আজকের দৈনিক উইথড্রয়াল সীমা শেষ। আগামীকাল আবার চেষ্টা করুন।
                    </div>
                  )}
                </div>
              )}

              {profile.isBlocked ? (
                <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Withdrawals disabled: {profile.blockReason || 'Account blocked.'}</span>
                </div>
              ) : (
                <form onSubmit={handleSubmitWithdraw} className="space-y-4">
                  {wFeedback && (
                    <div
                      className={`p-3 rounded-lg border text-xs ${
                        wFeedback.type === 'ok'
                          ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                          : 'bg-red-950/50 border-red-500/40 text-red-300'
                      }`}
                    >
                      {wFeedback.text}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    {(['bkash', 'nagad', 'rocket'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setWMethod(m)}
                        className={`min-h-[44px] py-2 rounded-lg border text-xs font-semibold uppercase cursor-pointer ${
                          wMethod === m
                            ? 'bg-emerald-500/20 border-emerald-400 text-white'
                            : 'glass-subpanel text-emerald-100/70 hover:text-white'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs text-emerald-100/80">
                      Amount (Min ৳{minWithdrawal})
                    </span>
                    <input
                      type="number"
                      min={minWithdrawal}
                      max={Math.max(minWithdrawal, profile.walletBalance)}
                      required
                      value={wAmount}
                      onChange={(e) => setWAmount(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-emerald-100/80">Receiver Account Number</span>
                    <input
                      type="text"
                      required
                      maxLength={30}
                      value={wNumber}
                      onChange={(e) => setWNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={wBusy || profile.walletBalance < minWithdrawal || dailyLimitBlocked}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {wBusy
                      ? 'Submitting Request...'
                      : dailyLimitBlocked
                        ? 'Daily Withdrawal Limit Reached'
                        : profile.walletBalance < minWithdrawal
                          ? `Minimum ৳${minWithdrawal} Required`
                          : 'Confirm Withdrawal'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
