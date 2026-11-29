import { useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  ShieldAlert,
  Smartphone,
  Sparkles,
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
import {
  GATEWAY_METHODS_META,
  GatewayMethodId,
  GatewayReceipt,
  PaymentMethodConfig,
  TransactionRecord,
  UserProfile,
} from '../lib/types';
import { TiltCard3D } from './TiltCard3D';

interface DepositViewProps {
  profile: UserProfile;
  transactions: TransactionRecord[];
  paymentMethods: PaymentMethodConfig[];
}

const PRESET_AMOUNTS = ['100', '200', '500', '1000', '2000'];

function normalizeTrxKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

const METHOD_VISUALS: Record<
  GatewayMethodId,
  { accent: string; badgeBg: string; tagText: string; iconLabel: string }
> = {
  bkash: {
    accent: 'border-pink-400/45 bg-pink-500/10',
    badgeBg: 'bg-pink-500/20 text-pink-300 border-pink-400/40',
    tagText: 'bKash',
    iconLabel: 'BK',
  },
  nagad: {
    accent: 'border-orange-400/45 bg-orange-500/10',
    badgeBg: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
    tagText: 'Nagad',
    iconLabel: 'NG',
  },
  rocket: {
    accent: 'border-purple-400/45 bg-purple-500/10',
    badgeBg: 'bg-purple-500/20 text-purple-300 border-purple-400/40',
    tagText: 'Rocket',
    iconLabel: 'RK',
  },
  binance: {
    accent: 'border-amber-400/45 bg-amber-500/10',
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
    tagText: 'USDT',
    iconLabel: 'BN',
  },
  upi: {
    accent: 'border-cyan-400/45 bg-cyan-500/10',
    badgeBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40',
    tagText: 'UPI',
    iconLabel: 'IN',
  },
};

export function DepositView({
  profile,
  transactions,
  paymentMethods,
}: DepositViewProps) {
  const [amountInput, setAmountInput] = useState('200');
  const [selectedMethod, setSelectedMethod] = useState<GatewayMethodId | null>(null);
  const [step, setStep] = useState<'form' | 'checkout'>('form');
  const [comingSoonMethod, setComingSoonMethod] = useState<string | null>(null);

  const [trxInput, setTrxInput] = useState('');
  const [senderInput, setSenderInput] = useState('');
  const [copiedNum, setCopiedNum] = useState(false);

  const [verifying, setVerifying] = useState(false);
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

  const activeMethods = useMemo(
    () =>
      GATEWAY_METHODS_META.filter((meta) => {
        const cfg = methodMap.get(meta.id);
        return Boolean(cfg && cfg.enabled && cfg.receivingNumber.trim().length > 0);
      }),
    [methodMap]
  );

  // Auto-select first open method if none selected yet
  const effectiveSelectedId: GatewayMethodId | null = useMemo(() => {
    if (selectedMethod && activeMethods.some((m) => m.id === selectedMethod)) {
      return selectedMethod;
    }
    return activeMethods[0]?.id ?? null;
  }, [selectedMethod, activeMethods]);

  const effectiveSelectedConfig = effectiveSelectedId
    ? methodMap.get(effectiveSelectedId) || null
    : null;

  const depositHistory = useMemo(
    () => transactions.filter((t) => t.type === 'deposit'),
    [transactions]
  );

  const handleMethodClick = (id: GatewayMethodId, label: string) => {
    const cfg = methodMap.get(id);
    const isOpen = Boolean(cfg && cfg.enabled && cfg.receivingNumber.trim().length > 0);
    if (!isOpen) {
      setComingSoonMethod(label);
      return;
    }
    setSelectedMethod(id);
    setFeedback(null);
  };

  const handleProceedToAddMoney = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (profile.isBlocked) {
      setFeedback({ type: 'err', text: 'Blocked accounts cannot add funds.' });
      return;
    }
    const amount = Math.round(Number(amountInput));
    if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
      setFeedback({ type: 'err', text: 'Enter an amount between ৳10 and ৳100,000.' });
      return;
    }
    if (!effectiveSelectedId || !effectiveSelectedConfig) {
      setComingSoonMethod('Auto Payment Channels');
      return;
    }
    setTrxInput('');
    setStep('checkout');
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

  const handleVerifyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveSelectedId || !effectiveSelectedConfig) return;
    if (profile.isBlocked) {
      setFeedback({ type: 'err', text: 'Blocked accounts cannot submit deposits.' });
      return;
    }

    const amount = Math.round(Number(amountInput));
    const trxKey = normalizeTrxKey(trxInput);
    if (trxKey.length < 4 || trxKey.length > 40) {
      setFeedback({
        type: 'err',
        text: 'Enter a valid Transaction ID (TrxID, minimum 4 letters/numbers).',
      });
      return;
    }

    setVerifying(true);
    setFeedback(null);

    const txId = generateSafeId('tx');
    try {
      // 1. Strict 1-time TrxID lock check
      const lockSnap = await getDoc(doc(db, 'trxLocks', trxKey));
      if (lockSnap.exists()) {
        setFeedback({
          type: 'err',
          text: `TrxID "${trxKey}" has already been submitted once and cannot be reused.`,
        });
        setVerifying(false);
        return;
      }

      // Brief live gateway check animation (1.6s)
      await new Promise((r) => window.setTimeout(r, 1600));

      // 2. Check if incoming payment receipt exists & matches method + amount
      const receiptSnap = await getDoc(doc(db, 'gatewayReceipts', trxKey));
      const receiptData = receiptSnap.exists()
        ? (receiptSnap.data() as GatewayReceipt)
        : null;

      const isVerifiedMatch = Boolean(
        receiptData &&
          !receiptData.claimed &&
          receiptData.method === effectiveSelectedId &&
          Number(receiptData.amount) === amount
      );

      const batch = writeBatch(db);

      if (isVerifiedMatch) {
        const freshUserSnap = await getDoc(doc(db, 'users', profile.uid));
        const freshUserData = freshUserSnap.exists()
          ? (freshUserSnap.data() as UserProfile)
          : profile;
        const currentBalance = Number(freshUserData.walletBalance || 0);

        batch.set(doc(db, 'trxLocks', trxKey), {
          trxKey,
          uid: profile.uid,
          txId,
          method: effectiveSelectedId,
          amount,
          status: 'approved',
          createdAt: serverTimestamp(),
        });

        batch.update(doc(db, 'gatewayReceipts', trxKey), {
          claimed: true,
          claimedBy: profile.uid,
          claimedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'transactions', txId), {
          id: txId,
          uid: profile.uid,
          playerCode: profile.playerCode,
          accountName: profile.displayName,
          type: 'deposit',
          amount,
          method: effectiveSelectedId,
          accountNumber: senderInput.trim() || effectiveSelectedConfig.receivingNumber,
          trxReference: `AUTO-${trxKey}`,
          trxKey,
          status: 'approved',
          adminNote: 'Auto Payment Gateway Verified',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'users', profile.uid), {
          walletBalance: Number((currentBalance + amount).toFixed(2)),
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });

        // Atomic 5% Referral Commission credit if depositor redeemed a referral code
        const referrerUid = freshUserData.referredByUid || '';
        const commission = Math.round(amount * 5) / 100;
        if (referrerUid && referrerUid !== profile.uid && commission > 0) {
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
              trxReference: `REF-${profile.playerCode}`,
              sourceUid: profile.uid,
              sourceTxId: txId,
              status: 'approved',
              adminNote: `5% Referral Commission from ${profile.playerCode}`,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            batch.update(doc(db, 'users', referrerUid), {
              walletBalance: prevBalance + commission,
              referralEarnings: prevRefEarnings + commission,
              lastTxId: commTxId,
              updatedAt: serverTimestamp(),
            });

            const refRecordSnap = await getDoc(doc(db, 'referrals', profile.uid));
            if (refRecordSnap.exists()) {
              const prevEarned = Number(refRecordSnap.data().totalCommissionEarned || 0);
              batch.update(doc(db, 'referrals', profile.uid), {
                totalCommissionEarned: prevEarned + commission,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        await batch.commit();
        setStep('form');
        setTrxInput('');
        setSenderInput('');
        setFeedback({
          type: 'ok',
          text: `Payment verified! ৳${amount.toLocaleString()} has been added to your balance.`,
        });
      } else {
        // Payment not verified in Auto Gateway yet -> submit strictly to PENDING & lock TrxID permanently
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
          playerCode: profile.playerCode,
          accountName: profile.displayName,
          type: 'deposit',
          amount,
          method: effectiveSelectedId,
          accountNumber: senderInput.trim() || effectiveSelectedConfig.receivingNumber,
          trxReference: trxKey,
          trxKey,
          status: 'pending',
          adminNote: 'Pending verification (payment not matched in auto feed)',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        setStep('form');
        setTrxInput('');
        setSenderInput('');
        setFeedback({
          type: 'pending',
          text: `Payment not confirmed yet — TrxID "${trxKey}" has been submitted as PENDING. You cannot submit the same TrxID twice.`,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `trxLocks/${trxKey}`);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Main Add Fund Workspace */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Wallet Summary Card */}
        <TiltCard3D className="lg:col-span-4 p-6 rounded-2xl glass-panel">
          <div className="h-full flex flex-col justify-between space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
                <Zap className="w-4 h-4" />
                <span>Auto Payment Gateway</span>
              </div>
              <h1 className="text-2xl font-bold text-white leading-tight [text-wrap:balance]">
                Add Money to Wallet
              </h1>
              <p className="text-xs text-emerald-100/70 leading-relaxed">
                Send funds to the active merchant number, enter your TrxID, and our Auto Payment
                Gateway verifies and credits your balance within seconds.
              </p>
            </div>

            <div className="p-4 rounded-xl glass-subpanel space-y-2">
              <div className="text-xs text-emerald-200/65">Available Balance</div>
              <div className="text-3xl font-bold text-white tabular-nums">
                ৳{profile.walletBalance.toLocaleString()}{' '}
                <span className="text-xs font-medium text-emerald-300/80">BDT</span>
              </div>
              <div className="text-xs text-emerald-200/60 tabular-nums">
                Account ID:{' '}
                <span className="text-emerald-400 font-semibold">{profile.playerCode}</span>
              </div>
            </div>
          </div>
        </TiltCard3D>

        {/* Right Add Money + Payment Method Grid */}
        <div className="lg:col-span-8 p-6 rounded-2xl glass-panel space-y-5">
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
                      ? 'bg-emerald-950/55 border-emerald-400/50 text-emerald-200'
                      : feedback.type === 'pending'
                        ? 'bg-amber-950/55 border-amber-400/50 text-amber-200'
                        : 'bg-red-950/55 border-red-500/50 text-red-200'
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

              {step === 'form' ? (
                <form onSubmit={handleProceedToAddMoney} className="space-y-5">
                  <div className="flex items-center justify-between border-b border-emerald-500/20 pb-3">
                    <h2 className="text-base font-bold text-white">Add Money</h2>
                    <span className="text-xs text-emerald-300/80 tabular-nums">
                      {activeMethods.length} Active Channel{activeMethods.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {/* Enter the amount */}
                  <div className="space-y-2.5">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-emerald-100/85">
                        Enter the amount
                      </span>
                      <input
                        type="number"
                        min={10}
                        max={100000}
                        step={1}
                        required
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="Amount"
                        className="w-full px-4 py-3 rounded-xl bg-[#040807]/90 border border-emerald-500/30 text-sm text-white font-semibold tabular-nums focus:outline-none focus:border-emerald-400"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {PRESET_AMOUNTS.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setAmountInput(amt)}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                            amountInput === amt
                              ? 'bg-emerald-500 border-emerald-400 text-[#040807]'
                              : 'glass-subpanel text-emerald-100 hover:border-emerald-400/50'
                          }`}
                        >
                          ৳{amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Payment Methods Visual Grid (Screenshot 2 inspired) */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-emerald-100/85">
                      Select Payment Method
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {GATEWAY_METHODS_META.map((meta) => {
                        const cfg = methodMap.get(meta.id);
                        const isOpen = Boolean(
                          cfg && cfg.enabled && cfg.receivingNumber.trim().length > 0
                        );
                        const isSelected = isOpen && effectiveSelectedId === meta.id;
                        const vis = METHOD_VISUALS[meta.id];

                        return (
                          <button
                            key={meta.id}
                            type="button"
                            onClick={() => handleMethodClick(meta.id, cfg?.label || meta.label)}
                            className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-3 min-h-[104px] ${
                              isSelected
                                ? 'bg-emerald-500/15 border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.25)] -translate-y-0.5'
                                : isOpen
                                  ? 'glass-subpanel border-emerald-500/25 hover:border-emerald-400/60'
                                  : 'bg-[#040807]/55 border-emerald-500/15 opacity-75 hover:opacity-100 hover:border-cyan-400/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`w-9 h-9 rounded-lg border flex items-center justify-center text-xs font-bold ${vis.badgeBg}`}
                              >
                                {vis.iconLabel}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  isOpen ? 'text-emerald-400' : 'text-cyan-300/85'
                                }`}
                              >
                                {isOpen ? 'Auto Pay Open' : 'Coming Soon'}
                              </span>
                            </div>

                            <div>
                              <div className="text-xs font-bold text-white">
                                {cfg?.label || meta.label}
                              </div>
                              <div className="text-[11px] text-emerald-200/60 mt-0.5">
                                {isOpen
                                  ? `${cfg?.accountType || meta.defaultType} · Instant Verify`
                                  : 'Tap for status'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[48px] py-3 px-6 rounded-xl bg-gradient-to-r from-emerald-500 to-green-400 text-[#040807] text-xs font-bold tracking-wide hover:brightness-110 transition-all cursor-pointer shadow-[0_0_28px_rgba(16,185,129,0.35)] flex items-center justify-center gap-2"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>CLICK HERE TO ADD MONEY</span>
                  </button>
                </form>
              ) : (
                /* Step 2: Admin Receiving Number + TrxID Auto Verification */
                <form
                  onSubmit={handleVerifyPayment}
                  className="space-y-5 p-5 rounded-xl bg-gradient-to-br from-[#061511] via-[#040c09] to-[#06181c] border border-emerald-400/45"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
                    <button
                      type="button"
                      disabled={verifying}
                      onClick={() => setStep('form')}
                      className="text-xs text-emerald-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Change Method / Amount</span>
                    </button>
                    <div className="text-xs font-bold text-white tabular-nums">
                      {effectiveSelectedConfig?.label} · ৳{Number(amountInput).toLocaleString()}
                    </div>
                  </div>

                  {/* Admin Receiving Number Card */}
                  <div className="p-4 rounded-xl bg-[#040807]/85 border border-emerald-500/30 space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-emerald-200/75">
                      <span className="flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                        <span>
                          Send ৳{Number(amountInput).toLocaleString()} to (
                          {effectiveSelectedConfig?.accountType})
                        </span>
                      </span>
                      <span className="text-emerald-400 font-semibold">Auto Gateway</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-lg sm:text-xl font-bold text-white tracking-wide tabular-nums">
                        {effectiveSelectedConfig?.receivingNumber}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyReceivingNumber(effectiveSelectedConfig?.receivingNumber || '')
                        }
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/30 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedNum ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Number</span>
                          </>
                        )}
                      </button>
                    </div>

                    {effectiveSelectedConfig?.instructions && (
                      <p className="text-[11px] text-emerald-100/70 leading-relaxed">
                        {effectiveSelectedConfig.instructions}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="block space-y-1">
                      <span className="text-emerald-100/85 font-semibold">
                        Transaction ID (TrxID) *
                      </span>
                      <input
                        type="text"
                        required
                        minLength={4}
                        maxLength={40}
                        value={trxInput}
                        onChange={(e) => setTrxInput(e.target.value)}
                        placeholder="e.g. BKS94M2X8Q"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#040807]/90 border border-emerald-500/30 text-white uppercase focus:outline-none focus:border-emerald-400"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-emerald-100/80">Sender Number / ID (Optional)</span>
                      <input
                        type="text"
                        maxLength={35}
                        value={senderInput}
                        onChange={(e) => setSenderInput(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#040807]/90 border border-emerald-500/25 text-white tabular-nums focus:outline-none focus:border-emerald-400"
                      />
                    </label>
                  </div>

                  <div className="text-[11px] text-emerald-200/65">
                    Each TrxID can only be submitted once. Verified payments credit instantly;
                    unverified TrxIDs enter the Pending queue.
                  </div>

                  <button
                    type="submit"
                    disabled={verifying}
                    className="w-full min-h-[46px] py-2.5 px-5 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-[#040807] text-xs font-bold hover:brightness-110 transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(16,185,129,0.3)]"
                  >
                    {verifying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Verifying TrxID & Syncing Wallet...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Verify Payment Now</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </section>

      {/* My Deposits Card (Screenshot 3 inspired) */}
      <section className="rounded-2xl glass-panel overflow-hidden">
        <div className="px-6 py-4 border-b border-emerald-500/20 flex items-center justify-between">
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
                {depositHistory.map((tx) => (
                  <tr key={tx.id} className="hover:bg-emerald-500/10">
                    <td className="py-3 px-4 text-white font-semibold uppercase">{tx.method}</td>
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Stylish Coming Soon Modal Popup */}
      {comingSoonMethod && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl glass-panel border border-cyan-400/45 overflow-hidden shadow-[0_24px_80px_rgba(16,185,129,0.28)]">
            <div className="p-6 text-center space-y-4 relative">
              <button
                type="button"
                onClick={() => setComingSoonMethod(null)}
                aria-label="Close coming soon popup"
                className="absolute top-4 right-4 min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-emerald-200/70 hover:text-white hover:bg-emerald-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/25 border border-cyan-400/45 flex items-center justify-center shadow-[0_0_32px_rgba(34,211,238,0.28)]">
                <Sparkles className="w-7 h-7 text-cyan-300" />
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-cyan-300">Coming Soon</div>
                <h3 className="text-lg font-bold text-white">{comingSoonMethod}</h3>
                <p className="text-xs text-emerald-100/75 leading-relaxed">
                  This payment method is currently not enabled by the Admin. Please select one of
                  the active Auto Payment channels above.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setComingSoonMethod(null)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-bold hover:brightness-110 transition-all cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
