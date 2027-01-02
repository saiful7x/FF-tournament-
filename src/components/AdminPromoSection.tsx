import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { BadgeCheck, ExternalLink, Megaphone, XCircle } from 'lucide-react';
import { db, generateSafeId } from '../lib/firebase';
import { playSound } from '../lib/sound';
import { promoRatesFromConfig, promoTsMillis, type PromoStatus, type PromoSubmission } from '../lib/promo';
import { DEFAULT_APP_CONFIG, type AppConfig } from '../lib/types';

type Filter = 'all' | PromoStatus;

export function AdminPromoSection() {
  const [subs, setSubs] = useState<PromoSubmission[]>([]);
  const [filter, setFilter] = useState<Filter>('pending');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesText, setRulesText] = useState(DEFAULT_APP_CONFIG.promoRulesText || '');
  const [rateInputs, setRateInputs] = useState<Record<string, string>>({});
  const [savingRules, setSavingRules] = useState(false);
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'appSettings', 'public'), (snap) => {
      const cfg = (snap.exists() ? snap.data() : {}) as AppConfig;
      setRulesText(cfg.promoRulesText || DEFAULT_APP_CONFIG.promoRulesText || '');
      const r = promoRatesFromConfig(cfg);
      setRateInputs({
        promoRatePer1000Views: String(r.ratePer1000Views),
        promoRatePer100Likes: String(r.ratePer100Likes),
        promoRatePer50Comments: String(r.ratePer50Comments),
        promoBaseReward: String(r.baseReward),
        promoMaxReward: String(r.maxReward),
        promoMinViews: String(r.minViews),
        promoDailyLimit: String(r.dailyLimit),
      });
    }, () => {});
    return () => unsub();
  }, []);
  const savePromoRules = async () => {
    if (savingRules) return;
    setSavingRules(true);
    try {
      const num = (k: string, max: number) => Math.min(max, Math.max(0, Number(rateInputs[k]) || 0));
      await updateDoc(doc(db, 'appSettings', 'public'), {
        promoRulesText: rulesText.trim().slice(0, 3000),
        promoRatePer1000Views: num('promoRatePer1000Views', 10000),
        promoRatePer100Likes: num('promoRatePer100Likes', 10000),
        promoRatePer50Comments: num('promoRatePer50Comments', 10000),
        promoBaseReward: num('promoBaseReward', 10000),
        promoMaxReward: Math.max(1, num('promoMaxReward', 100000)),
        promoMinViews: Math.round(num('promoMinViews', 10000000)),
        promoDailyLimit: Math.max(1, Math.round(num('promoDailyLimit', 50))),
        updatedAt: serverTimestamp(),
      });
      setFeedback('✅ Promote rules ও rate live save হয়েছে।');
    } catch {
      setFeedback('Rules save ব্যর্থ — rules deploy করা আছে কিনা চেক করুন।');
    } finally { setSavingRules(false); }
  };

  useEffect(() => {
    const q = query(collection(db, 'promoSubmissions'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSubs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PromoSubmission, 'id'>) })));
      },
      () => setSubs([])
    );
    return () => unsub();
  }, []);

  const filtered = useMemo(
    () => (filter === 'all' ? subs : subs.filter((s) => s.status === filter)),
    [subs, filter]
  );
  const pendingCount = subs.filter((s) => s.status === 'pending').length;

  const approve = async (sub: PromoSubmission) => {
    if (sub.status !== 'pending' || busyId) return;
    const amount = Number(amounts[sub.id] ?? sub.estimatedReward ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback('Approve amount 0 এর বেশি দিন।');
      return;
    }
    setBusyId(sub.id);
    setFeedback(null);
    try {
      // Re-read to guard double-pay from another admin/device.
      const freshSnap = await getDoc(doc(db, 'promoSubmissions', sub.id));
      if (!freshSnap.exists() || (freshSnap.data() as PromoSubmission).status !== 'pending') {
        setFeedback('এই submission আগেই প্রসেস করা হয়েছে।');
        return;
      }
      const userSnap = await getDoc(doc(db, 'users', sub.uid));
      if (!userSnap.exists()) {
        setFeedback('User পাওয়া যায়নি।');
        return;
      }
      const txId = generateSafeId('tx');
      const notifId = generateSafeId('ntf');
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', sub.uid), {
        walletBalance: increment(amount),
        totalEarned: increment(amount),
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'transactions', txId), {
        id: txId,
        uid: sub.uid,
        playerCode: sub.playerCode,
        accountName: sub.accountName.slice(0, 50),
        type: 'promo_reward',
        amount,
        method: 'admin_payout',
        status: 'approved',
        adminNote: `Promote & Earn: ${sub.platform} video reward`.slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'promoSubmissions', sub.id), {
        status: 'approved',
        approvedAmount: amount,
        adminNote: (notes[sub.id] || '').trim().slice(0, 200),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: sub.uid,
        title: 'Promote & Earn Reward Credited',
        body: `আপনার ${sub.platform} ভিডিওর জন্য ৳${amount} ওয়ালেটে যোগ হয়েছে।`.slice(0, 300),
        category: 'finance',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      playSound('join');
      setFeedback(`✅ ${sub.accountName} কে ৳${amount} দেওয়া হয়েছে।`);
    } catch {
      playSound('error');
      setFeedback('Approve ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (sub: PromoSubmission) => {
    if (sub.status !== 'pending' || busyId) return;
    setBusyId(sub.id);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'promoSubmissions', sub.id), {
        status: 'rejected',
        adminNote: (notes[sub.id] || 'Rejected by admin').trim().slice(0, 200),
        updatedAt: serverTimestamp(),
      });
      const notifId = generateSafeId('ntf');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: sub.uid,
        title: 'Promote & Earn Submission Rejected',
        body: (notes[sub.id] || 'আপনার ভিডিওটি যাচাইয়ে পাস করেনি। নিয়ম দেখে আবার সাবমিট করুন।').slice(0, 300),
        category: 'finance',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setFeedback(`❌ ${sub.accountName} এর submission reject করা হয়েছে।`);
    } catch {
      setFeedback('Reject ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4 text-white">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-extrabold inline-flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-emerald-400" /> Promo Requests
        </h3>
        <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[11px] font-extrabold text-amber-300 tabular-nums">
          {pendingCount} Pending
        </span>
      </div>


      <div className="rounded-2xl border border-sky-400/35 bg-[#04122e]/90 p-4 space-y-3">
        <button type="button" onClick={() => setRulesOpen((v) => !v)} className="w-full flex items-center justify-between text-left cursor-pointer">
          <span className="font-extrabold text-sm">📜 Promote Rules &amp; Rate Edit</span>
          <span className="text-sky-300 text-xs font-bold">{rulesOpen ? 'বন্ধ করুন ▲' : 'Edit করুন ▼'}</span>
        </button>
        {rulesOpen && (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-white/60">নিয়ম (প্রতি লাইনে একটা করে নিয়ম)</span>
              <textarea value={rulesText} onChange={(e) => setRulesText(e.target.value)} rows={7} maxLength={3000} className="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-sky-400/30 text-xs text-white leading-relaxed focus:outline-none focus:border-sky-400" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['promoRatePer1000Views', 'প্রতি 1000 Views (TK)'],
                ['promoRatePer100Likes', 'প্রতি 100 Likes (TK)'],
                ['promoRatePer50Comments', 'প্রতি 50 Comments (TK)'],
                ['promoBaseReward', 'Base Reward (TK)'],
                ['promoMaxReward', 'Max Reward (TK)'],
                ['promoMinViews', 'Min Views'],
                ['promoDailyLimit', 'Daily Submit Limit'],
              ] as const).map(([key, label]) => (
                <label key={key} className="block space-y-1">
                  <span className="text-[10px] font-bold text-white/55">{label}</span>
                  <input type="number" min={0} value={rateInputs[key] ?? ''} onChange={(e) => setRateInputs((prev) => ({ ...prev, [key]: e.target.value }))} className="w-full px-3 py-2 rounded-xl bg-black/40 border border-sky-400/30 text-xs text-white tabular-nums focus:outline-none focus:border-sky-400" />
                </label>
              ))}
            </div>
            <button type="button" disabled={savingRules} onClick={() => void savePromoRules()} className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-blue-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50">
              {savingRules ? 'Saving...' : '💾 Rules & Rate Live Save'}
            </button>
          </div>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'pending', label: `Pending (${pendingCount})` },
            { id: 'approved', label: `Approved (${subs.filter((s) => s.status === 'approved').length})` },
            { id: 'rejected', label: `Rejected (${subs.filter((s) => s.status === 'rejected').length})` },
            { id: 'all', label: `All (${subs.length})` },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`px-3 py-2 rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer border ${
              filter === f.id
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 border-emerald-400 text-white'
                : 'bg-[#0a1628]/80 border-emerald-500/20 text-white/60'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs font-semibold">{feedback}</div>
      )}

      {filtered.length === 0 ? (
        <p className="text-center text-xs text-white/50 py-10">কোনো promo submission নেই।</p>
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => (
            <article
              key={s.id}
              className="p-4 rounded-2xl bg-gradient-to-b from-[#0d1b33]/95 to-[#081426]/95 border border-emerald-500/25 shadow-[0_16px_40px_-18px_rgba(14,165,233,0.45)] space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-extrabold text-sm break-words">{s.accountName}</div>
                  <div className="text-[11px] text-white/55 tabular-nums">
                    {s.playerCode} · {s.channelName} ·{' '}
                    {promoTsMillis(s.createdAt) ? new Date(promoTsMillis(s.createdAt)).toLocaleString() : ''}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0 ${
                    s.status === 'approved'
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                      : s.status === 'rejected'
                        ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                        : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                  }`}
                >
                  {s.status.toUpperCase()}
                </span>
              </div>

              <a
                href={s.link}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 text-[11px] text-emerald-300 break-all underline"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" /> {s.platform.toUpperCase()}: {s.link}
              </a>

              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: 'Views', val: Number(s.views || 0).toLocaleString() },
                  { label: 'Likes', val: Number(s.likes || 0).toLocaleString() },
                  { label: 'Comments', val: Number(s.comments || 0).toLocaleString() },
                  { label: 'Estimated', val: `৳${Number(s.estimatedReward || 0).toLocaleString()}` },
                ].map((x) => (
                  <div key={x.label} className="p-2 rounded-lg bg-white/[0.04] border border-white/10">
                    <div className="text-[9px] text-white/50 font-semibold">{x.label}</div>
                    <div className="text-xs font-extrabold tabular-nums break-words">{x.val}</div>
                  </div>
                ))}
              </div>

              {s.notes && <p className="text-[11px] text-white/60">Note: {s.notes}</p>}
              {s.status === 'approved' && (
                <p className="text-xs font-bold text-emerald-400 tabular-nums">
                  Paid: ৳{Number(s.approvedAmount ?? s.estimatedReward ?? 0).toLocaleString()}
                </p>
              )}
              {s.adminNote && s.status !== 'pending' && (
                <p className="text-[11px] text-white/55">Admin note: {s.adminNote}</p>
              )}

              {s.status === 'pending' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                    <input
                      type="number"
                      min="0"
                      value={amounts[s.id] ?? String(s.estimatedReward ?? 0)}
                      onChange={(e) => setAmounts((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      aria-label="Approve amount"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#0a1628]/90 border border-emerald-500/25 text-sm text-white focus:outline-none focus:border-emerald-400 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => approve(s)}
                      className="px-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-[#040807] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <BadgeCheck className="w-4 h-4" /> Approve &amp; Pay
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => reject(s)}
                      className="px-3.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-300 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                  </div>
                  <input
                    value={notes[s.id] || ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    maxLength={200}
                    placeholder="Admin note (optional)"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#0a1628]/90 border border-emerald-500/25 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
