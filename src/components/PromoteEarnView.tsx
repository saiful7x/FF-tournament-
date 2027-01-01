import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  BadgeCheck,
  ClipboardPaste,
  Eye,
  Gift,
  Heart,
  ListChecks,
  Megaphone,
  MessageCircle,
  Send,
  Trophy,
  Video,
  Wallet,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { playSound } from '../lib/sound';
import type { UserProfile } from '../lib/types';
import {
  estimatePromoReward,
  isPromoToday,
  parseEngagement,
  PROMO_DAILY_LIMIT,
  PROMO_MAX_REWARD,
  PROMO_MIN_VIEWS,
  PROMO_RATE_PER_1000_VIEWS,
  PROMO_RATE_PER_100_LIKES,
  PROMO_RATE_PER_50_COMMENTS,
  PROMO_BASE_REWARD,
  promoTsMillis,
  type PromoPlatform,
  type PromoStatus,
  type PromoSubmission,
} from '../lib/promo';

const PLATFORMS: Array<{ id: PromoPlatform; label: string; emoji: string }> = [
  { id: 'youtube', label: 'YouTube', emoji: '▶️' },
  { id: 'tiktok', label: 'TikTok', emoji: '🎵' },
  { id: 'facebook', label: 'Facebook', emoji: '📘' },
  { id: 'instagram', label: 'Instagram', emoji: '📸' },
  { id: 'other', label: 'Other', emoji: '🔗' },
];

type PromoTab = 'submit' | 'rules' | 'mine';
type MineFilter = 'all' | PromoStatus;

export function PromoteEarnView({ profile }: { profile: UserProfile }) {
  const [tab, setTab] = useState<PromoTab>('submit');
  const [mineFilter, setMineFilter] = useState<MineFilter>('all');
  const [subs, setSubs] = useState<PromoSubmission[]>([]);
  const [platform, setPlatform] = useState<PromoPlatform>('youtube');
  const [link, setLink] = useState('');
  const [viewsRaw, setViewsRaw] = useState('');
  const [likesRaw, setLikesRaw] = useState('');
  const [commentsRaw, setCommentsRaw] = useState('');
  const [channelName, setChannelName] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'promoSubmissions'), where('uid', '==', profile.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PromoSubmission, 'id'>) }));
        list.sort((a, b) => promoTsMillis(b.createdAt) - promoTsMillis(a.createdAt));
        setSubs(list);
      },
      () => setSubs([])
    );
    return () => unsub();
  }, [profile.uid]);

  const views = parseEngagement(viewsRaw);
  const likes = parseEngagement(likesRaw);
  const comments = parseEngagement(commentsRaw);
  const estimated = estimatePromoReward(views, likes, comments);
  const todayUsed = subs.filter((s) => isPromoToday(s.createdAt)).length;
  const leftToday = Math.max(0, PROMO_DAILY_LIMIT - todayUsed);
  const earned = subs
    .filter((s) => s.status === 'approved')
    .reduce((sum, s) => sum + Number(s.approvedAmount ?? s.estimatedReward ?? 0), 0);
  const approvedCount = subs.filter((s) => s.status === 'approved').length;
  const filtered = useMemo(
    () => (mineFilter === 'all' ? subs : subs.filter((s) => s.status === mineFilter)),
    [subs, mineFilter]
  );

  const pasteLink = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setLink(text.trim());
    } catch {
      setFeedback({ ok: false, text: 'Paste করা যায়নি, লিংকটি নিজে লিখুন।' });
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanLink = link.trim();
    if (!/^https?:\/\/.+/i.test(cleanLink)) {
      setFeedback({ ok: false, text: 'সঠিক ভিডিও লিংক দিন (https:// দিয়ে শুরু)।' });
      return;
    }
    if (!channelName.trim()) {
      setFeedback({ ok: false, text: 'Channel / Page এর নাম দিন।' });
      return;
    }
    if (leftToday <= 0) {
      setFeedback({ ok: false, text: `আজকের ${PROMO_DAILY_LIMIT}টি সাবমিশন শেষ। আগামীকাল আবার চেষ্টা করুন।` });
      return;
    }
    if (profile.isBlocked) {
      setFeedback({ ok: false, text: 'আপনার অ্যাকাউন্ট সাসপেন্ড করা আছে।' });
      return;
    }
    setBusy(true);
    try {
      await addDoc(collection(db, 'promoSubmissions'), {
        uid: profile.uid,
        playerCode: profile.playerCode,
        accountName: profile.displayName.slice(0, 50),
        platform,
        link: cleanLink.slice(0, 500),
        views,
        likes,
        comments,
        estimatedReward: estimated,
        channelName: channelName.trim().slice(0, 80),
        notes: notes.trim().slice(0, 300),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      playSound('join');
      setFeedback({ ok: true, text: 'সাবমিট হয়েছে ✅ অ্যাডমিন যাচাই করে ওয়ালেটে টাকা দেবেন।' });
      setLink('');
      setViewsRaw('');
      setLikesRaw('');
      setCommentsRaw('');
      setNotes('');
      setTab('mine');
    } catch {
      playSound('error');
      setFeedback({ ok: false, text: 'সাবমিট ব্যর্থ হয়েছে। ইন্টারনেট চেক করে আবার চেষ্টা করুন।' });
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full px-3.5 py-3 rounded-xl bg-[#0a1628]/90 border border-sky-500/25 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-sky-400';
  const cardCls =
    'rounded-2xl bg-gradient-to-b from-[#0d1b33]/95 to-[#081426]/95 border border-sky-500/25 shadow-[0_16px_40px_-18px_rgba(14,165,233,0.45)]';

  return (
    <div className="max-w-lg mx-auto space-y-4 pb-8 text-white promote-navy">
      <header className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 font-extrabold tracking-wide">
          <Megaphone className="w-5 h-5 text-sky-400" />
          <span>PROMOTE &amp; EARN</span>
        </div>
        <span className="px-3 py-1.5 rounded-full bg-sky-500/15 border border-sky-400/40 text-xs font-bold inline-flex items-center gap-1.5 tabular-nums">
          <Wallet className="w-3.5 h-3.5 text-sky-300" /> ৳{profile.walletBalance.toLocaleString()}
        </span>
      </header>

      <section className={`${cardCls} p-5 space-y-4`}>
        <span className="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold tracking-widest text-sky-300">
          CREATOR REWARDS PROGRAM
        </span>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-3xl font-black leading-tight">
            PROMOTE <span className="text-sky-400">&amp; EARN</span>
          </h1>
          <span className="px-2.5 py-1.5 rounded-full bg-amber-400/15 border border-amber-400/45 text-[10px] font-extrabold text-amber-300 whitespace-nowrap inline-flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5" /> UP TO ৳{PROMO_MAX_REWARD} TK
          </span>
        </div>
        <p className="text-xs text-white/65 leading-relaxed">
          Promote FF TOUR on social media. Share your video link with stats and earn direct wallet
          cash upon admin review!
        </p>
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-lg font-extrabold text-emerald-400 tabular-nums">৳{earned.toLocaleString()}</div>
            <div className="text-[10px] font-semibold text-white/55">EARNED</div>
          </div>
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-lg font-extrabold tabular-nums inline-flex items-center gap-1">
              <BadgeCheck className="w-4 h-4 text-sky-400" />
              {approvedCount}
            </div>
            <div className="text-[10px] font-semibold text-white/55">APPROVED</div>
          </div>
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-lg font-extrabold tabular-nums">
              {todayUsed}/{PROMO_DAILY_LIMIT}
            </div>
            <div className="text-[10px] font-semibold text-white/55">TODAY&apos;S USED</div>
          </div>
        </div>
      </section>

      <nav className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-[#0a1628]/90 border border-sky-500/20">
        {(
          [
            { id: 'submit', label: 'ভিডিও সাবমিট', icon: Video },
            { id: 'rules', label: 'রেওয়ার্ড ও নিয়ম', icon: Gift },
            { id: 'mine', label: `My Submissions (${subs.length})`, icon: ListChecks },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`min-h-[48px] px-1 rounded-xl text-[11px] font-bold inline-flex flex-col sm:flex-row items-center justify-center gap-1 cursor-pointer transition-colors ${
              tab === id ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-lg' : 'text-white/60 hover:text-white'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="leading-tight text-center">{label}</span>
          </button>
        ))}
      </nav>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold ${
            feedback.ok
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {tab === 'submit' && (
        <form onSubmit={submit} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-extrabold text-sm inline-flex items-center gap-2">
              <Video className="w-4 h-4 text-sky-400" /> SUBMIT PROMOTION VIDEO
            </h2>
            <span className="px-2 py-1 rounded-full bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300 whitespace-nowrap">
              {leftToday} LEFT TODAY
            </span>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-extrabold tracking-wide text-white/70">SELECT SOCIAL PLATFORM</div>
            <div className="grid grid-cols-5 gap-2">
              {PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatform(p.id)}
                  className={`min-h-[62px] rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                    platform === p.id
                      ? 'bg-sky-500/20 border-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.35)]'
                      : 'bg-white/[0.03] border-white/10 hover:border-sky-400/40'
                  }`}
                >
                  <span className="text-lg leading-none">{p.emoji}</span>
                  <span className="text-[9px] font-extrabold uppercase">{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-extrabold tracking-wide text-white/70">
              {platform.toUpperCase()} VIDEO LINK *
            </span>
            <div className="flex gap-2">
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://..."
                inputMode="url"
                className={inputCls}
              />
              <button
                type="button"
                onClick={pasteLink}
                className="px-3 rounded-xl bg-white/[0.06] border border-white/15 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <ClipboardPaste className="w-3.5 h-3.5" /> Paste
              </button>
            </div>
            <span className="block text-[11px] text-white/45">Paste your public video link URL</span>
          </label>

          <div className="space-y-2">
            <div className="text-[11px] font-extrabold tracking-wide text-white/70">
              ENGAGEMENT STATISTICS <span className="text-sky-300">K, M, B সাপোর্টেড (যেমন: 1.8K, 5K)</span> *
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="relative block">
                  <Eye className="w-4 h-4 text-sky-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={viewsRaw} onChange={(e) => setViewsRaw(e.target.value)} placeholder="1.8K" className={`${inputCls} pl-8`} />
                </span>
                <span className="block text-[10px] text-white/50">ভিউ: {views.toLocaleString()}</span>
              </label>
              <label className="space-y-1">
                <span className="relative block">
                  <Heart className="w-4 h-4 text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={likesRaw} onChange={(e) => setLikesRaw(e.target.value)} placeholder="550" className={`${inputCls} pl-8`} />
                </span>
                <span className="block text-[10px] text-white/50">লাইক: {likes.toLocaleString()}</span>
              </label>
              <label className="space-y-1">
                <span className="relative block">
                  <MessageCircle className="w-4 h-4 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={commentsRaw} onChange={(e) => setCommentsRaw(e.target.value)} placeholder="34" className={`${inputCls} pl-8`} />
                </span>
                <span className="block text-[10px] text-white/50">কমেন্ট: {comments.toLocaleString()}</span>
              </label>
            </div>
          </div>

          <section className="p-4 rounded-xl bg-sky-500/[0.08] border border-sky-400/30 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-bold">Estimated Reward • সম্ভাব্য রেওয়ার্ড</div>
              {views < PROMO_MIN_VIEWS && (
                <span className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 whitespace-nowrap">
                  Below Min Views
                </span>
              )}
            </div>
            <div className="text-3xl font-extrabold text-emerald-400 tabular-nums">৳ {estimated.toFixed(2)}</div>
            <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-white/70">
              <span className="px-2 py-1 rounded-md bg-white/[0.05] border border-white/10">Base: ৳{PROMO_BASE_REWARD.toFixed(2)}</span>
              <span className="px-2 py-1 rounded-md bg-white/[0.05] border border-white/10">
                Views: +৳{(views >= PROMO_MIN_VIEWS ? Math.floor(views / 1000) * PROMO_RATE_PER_1000_VIEWS : 0).toFixed(2)}
              </span>
              <span className="px-2 py-1 rounded-md bg-white/[0.05] border border-white/10">
                Likes: +৳{(Math.floor(likes / 100) * PROMO_RATE_PER_100_LIKES).toFixed(2)}
              </span>
              <span className="px-2 py-1 rounded-md bg-white/[0.05] border border-white/10">
                Comments: +৳{(Math.floor(comments / 50) * PROMO_RATE_PER_50_COMMENTS).toFixed(2)}
              </span>
            </div>
            {views < PROMO_MIN_VIEWS && (
              <p className="text-[11px] font-semibold text-amber-300">
                ⚠️ সর্বনিম্ন 1K (1,000) ভিউ প্রয়োজন রিওয়ার্ড পাওয়ার জন্য।
              </p>
            )}
          </section>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-extrabold tracking-wide text-white/70">CHANNEL / PAGE NAME</span>
            <input value={channelName} onChange={(e) => setChannelName(e.target.value)} maxLength={80} placeholder="e.g. @GamingProBD or YT: Gaming Bangla" className={inputCls} />
            <span className="block text-[11px] text-white/45">Your social media channel, TikTok username, or Facebook page name.</span>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-extrabold tracking-wide text-white/70">NOTES / MESSAGE FOR ADMIN (OPTIONAL)</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="e.g. Check pinned comment for referral link" className={inputCls} />
            <span className="block text-[11px] text-white/45">Any extra information to help admin verify your promotion.</span>
          </label>

          <button
            type="submit"
            disabled={busy || leftToday <= 0}
            className="w-full min-h-[52px] rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_12px_30px_-10px_rgba(14,165,233,0.7)]"
          >
            <Send className="w-4 h-4" /> {busy ? 'Submitting...' : 'SUBMIT PROMOTION'}
          </button>
          <button type="button" onClick={() => setTab('rules')} className="w-full text-center text-xs font-semibold text-sky-300 cursor-pointer">
            ⓘ প্রমোশন রেওয়ার্ড রেট ও নিয়মাবলী দেখুন
          </button>
        </form>
      )}

      {tab === 'rules' && (
        <section className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold inline-flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" /> রেওয়ার্ড রেট তালিকা
            </h2>
            <span className="px-2 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[10px] font-extrabold text-emerald-300">লাইভ রেট</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { label: 'প্রতি ১,০০০ ভিউ (1K Slab)', val: `৳${PROMO_RATE_PER_1000_VIEWS.toFixed(2)}`, cls: 'text-sky-400' },
              { label: 'প্রতি ১০০ লাইক (100 Slab)', val: `৳${PROMO_RATE_PER_100_LIKES.toFixed(2)}`, cls: 'text-emerald-400' },
              { label: 'প্রতি ৫০ কমেন্ট (50 Slab)', val: `৳${PROMO_RATE_PER_50_COMMENTS.toFixed(2)}`, cls: 'text-amber-400' },
              { label: 'বেস / সর্বনিম্ন রিওয়ার্ড', val: `৳${PROMO_BASE_REWARD.toFixed(2)}`, cls: 'text-white' },
              { label: 'সর্বোচ্চ রেওয়ার্ড লিমিট', val: `৳${PROMO_MAX_REWARD.toFixed(2)}`, cls: 'text-rose-400' },
              { label: 'সর্বনিম্ন ভিউ যোগ্যতা', val: '1K+ ভিউ', cls: 'text-sky-400' },
            ].map((r) => (
              <div key={r.label} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                <div className="text-[11px] text-white/60 leading-snug">{r.label}</div>
                <div className={`text-lg font-extrabold tabular-nums ${r.cls}`}>{r.val}</div>
              </div>
            ))}
          </div>
          <div className="space-y-2.5">
            <h3 className="font-extrabold text-sm">🛡️ প্রমোশন নিয়ম ও শর্তাবলী</h3>
            {[
              'ভিডিওতে FF TOUR নাম বা লোগো এবং আপনার রেফারেল লিংক স্পষ্ট থাকতে হবে।',
              'আমাদের অফিসিয়াল টেলিগ্রাম চ্যানেল লিংক এবং সাপোর্ট লিংক কমেন্ট বক্সে পিন করে রাখতে হবে।',
              'অবশ্যই আমাদের অফিসিয়াল TikTok চ্যানেল এবং YouTube চ্যানেলকে মেনশন দিতে হবে ভিডিওতে ✅',
              'সর্বনিম্ন ভিউ পূরণ হওয়ার পরই রিওয়ার্ডের জন্য সাবমিট করতে পারবেন।',
              `দিনে সর্বোচ্চ ${PROMO_DAILY_LIMIT}টি ভিডিও সাবমিট করা যাবে। একই ভিডিও দুইবার সাবমিট করলে রিজেক্ট হবে।`,
              'ভুয়া ভিউ/লাইক বা এডিট করা স্ট্যাটস দিলে অ্যাকাউন্ট ব্যান হতে পারে।',
            ].map((rule, i) => (
              <div key={rule} className="flex gap-2.5 text-xs text-white/75 leading-relaxed">
                <span className="w-5 h-5 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span>{rule}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'mine' && (
        <section className={`${cardCls} p-5 space-y-4`}>
          <h2 className="font-extrabold inline-flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-sky-400" /> MY SUBMISSIONS
          </h2>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'all', label: `All (${subs.length})` },
                { id: 'pending', label: `Pending (${subs.filter((s) => s.status === 'pending').length})` },
                { id: 'approved', label: `Approved (${approvedCount})` },
                { id: 'rejected', label: `Rejected (${subs.filter((s) => s.status === 'rejected').length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setMineFilter(f.id)}
                className={`px-3 py-2 rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer border ${
                  mineFilter === f.id ? 'bg-sky-500 border-sky-400 text-white' : 'bg-white/[0.04] border-white/12 text-white/60'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {filtered.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <ListChecks className="w-10 h-10 mx-auto text-white/25" />
              <div className="font-extrabold text-sm">NO PROMOTIONS FOUND</div>
              <p className="text-[11px] text-white/50">You have not submitted any video promotions under this filter yet.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((s) => (
                <article key={s.id} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase">{s.platform}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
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
                  <a href={s.link} target="_blank" rel="noreferrer" className="block text-[11px] text-sky-300 break-all underline">
                    {s.link}
                  </a>
                  <div className="text-[11px] text-white/60 tabular-nums">
                    👁 {Number(s.views || 0).toLocaleString()} · ❤️ {Number(s.likes || 0).toLocaleString()} · 💬{' '}
                    {Number(s.comments || 0).toLocaleString()} · {s.channelName}
                  </div>
                  <div className="text-xs font-bold tabular-nums">
                    {s.status === 'approved'
                      ? `Paid: ৳${Number(s.approvedAmount ?? s.estimatedReward ?? 0).toLocaleString()}`
                      : `Estimated: ৳${Number(s.estimatedReward || 0).toLocaleString()}`}
                  </div>
                  {s.adminNote && <p className="text-[11px] text-white/55">Admin: {s.adminNote}</p>}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
