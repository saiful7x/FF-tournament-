import { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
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
  Unlock,
  User as UserIcon,
  UserCheck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { TransactionRecord, UserProfile } from '../lib/types';
import { TiltCard3D } from './TiltCard3D';

interface ProfileViewProps {
  profile: UserProfile;
  email: string;
  transactions: TransactionRecord[];
  onNavigateDeposit: () => void;
}

const LEVEL_TIERS = [
  { level: 1, title: 'Striker Level 1', threshold: 200, perk: 'Priority Solo Slot' },
  { level: 2, title: 'Rusher Level 2', threshold: 500, perk: 'Featured Squad Badge' },
  { level: 3, title: 'Ace Level 3', threshold: 2000, perk: 'Fast Payout Queue' },
  { level: 4, title: 'Conqueror Level 4', threshold: 5000, perk: 'VIP Scrim Access' },
  { level: 5, title: 'Grandmaster Level 5', threshold: 10000, perk: 'Elite Legend Status' },
];

export function ProfileView({
  profile,
  email,
  transactions,
  onNavigateDeposit,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [ffIgn, setFfIgn] = useState(profile.ffIgn || '');
  const [ffUid, setFfUid] = useState(profile.ffUid || '');
  const [photoUrlInput, setPhotoUrlInput] = useState(profile.photoURL || '');
  const [editingPhoto, setEditingPhoto] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  // Withdrawal Modal State
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [wMethod, setWMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [wAmount, setWAmount] = useState('100');
  const [wNumber, setWNumber] = useState('');
  const [wBusy, setWBusy] = useState(false);
  const [wFeedback, setWFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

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

  const referralUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${profile.playerCode}`
      : `https://ff-ops.arena/?ref=${profile.playerCode}`;

  const copyPlayerCode = async () => {
    try {
      await navigator.clipboard.writeText(profile.playerCode);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1500);
    } catch {
      // Ignore
    }
  };

  const copyReferralLink = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1500);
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
    if (!Number.isFinite(amount) || amount < 50 || amount > profile.walletBalance) {
      setWFeedback({
        type: 'err',
        text: `Amount must be between ৳50 and your available balance (৳${profile.walletBalance}).`,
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

          {/* Referral Program / Operator Invite Card (Screenshot 4 inspired) */}
          <div className="p-5 rounded-2xl glass-panel space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Operator Invite Code</div>
                  <div className="text-[11px] text-emerald-200/60">
                    Share your arena squad link
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-500 text-[#040807] text-[11px] font-bold">
                {profile.playerCode}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={referralUrl}
                className="flex-1 px-3 py-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-xs text-emerald-100 truncate focus:outline-none"
              />
              <button
                type="button"
                onClick={copyReferralLink}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold hover:bg-emerald-400 transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedRef ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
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
                    tx.type === 'deposit' || tx.type === 'win_payout' || tx.type === 'refund';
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
                    <span className="text-xs text-emerald-100/80">Amount (Min ৳50)</span>
                    <input
                      type="number"
                      min={50}
                      max={Math.max(50, profile.walletBalance)}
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
                    disabled={wBusy || profile.walletBalance < 50}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {wBusy ? 'Submitting Request...' : 'Confirm Withdrawal'}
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
