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
  CheckCircle2,
  ClipboardPaste,
  Coins,
  Eye,
  Facebook,
  FolderOpen,
  Gift,
  Heart,
  Instagram,
  Link2,
  ListChecks,
  MessageCircle,
  MoreHorizontal,
  Music2,
  ScrollText,
  Send,
  ShieldCheck,
  Trophy,
  Video,
  Youtube,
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

const PLATFORMS = [
  { id: 'youtube' as PromoPlatform, label: 'YouTube', icon: Youtube, cls: 'bg-[#ff0000] text-white' },
  { id: 'tiktok' as PromoPlatform, label: 'TikTok', icon: Music2, cls: 'bg-black text-white border border-white/25' },
  { id: 'facebook' as PromoPlatform, label: 'Facebook', icon: Facebook, cls: 'bg-[#1877f2] text-white' },
  { id: 'instagram' as PromoPlatform, label: 'Instagram', icon: Instagram, cls: 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 text-white' },
  { id: 'other' as PromoPlatform, label: 'Other', icon: MoreHorizontal, cls: 'bg-white/10 text-white border border-white/30' },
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
    <div className="w-full max-w-lg mx-auto space-y-4 pb-8 px-3 overflow-x-hidden text-white promote-navy rounded-[28px] bg-[#020617] bg-[radial-gradient(600px_320px_at_90%_-5%,rgba(37,99,235,0.35),transparent_60%),radial-gradient(500px_300px_at_-10%_25%,rgba(14,165,233,0.18),transparent_60%)]">
      <section className="relative pt-2 pb-1 overflow-hidden">
        <div className="flex items-center gap-2 text-sky-400 text-[11px] font-extrabold tracking-[0.22em]">
          <span className="w-6 h-px bg-sky-400" /> CREATOR REWARDS
        </div>
        <h1 className="relative z-10 mt-1 text-[clamp(28px,8.5vw,42px)] leading-[1.02] font-black italic tracking-tight whitespace-nowrap drop-shadow-[0_6px_24px_rgba(37,99,235,0.45)]">
          PROMOTE <span className="text-transparent bg-clip-text bg-gradient-to-r from-sky-400 to-blue-600">&amp; EARN</span>
        </h1>
        <p className="mt-2 text-[13px] text-white/70 leading-relaxed max-w-[62%] relative z-10">
          Submit your content, grow the community &amp; get rewarded.
        </p>
        <div aria-hidden="true" className="absolute right-0 top-2 w-20 h-20 opacity-70 pointer-events-none">
          <div className="absolute inset-2 rounded-[28px] rotate-12 bg-gradient-to-br from-blue-600/50 to-sky-400/10 border border-sky-400/40 shadow-[0_0_40px_rgba(37,99,235,0.55)]" />
          <Trophy className="absolute inset-0 m-auto w-11 h-11 text-amber-300 drop-shadow-[0_0_18px_rgba(251,191,36,0.8)]" />
          <span className="absolute -top-1 left-2 w-8 h-8 rounded-xl bg-blue-600 border border-sky-300/60 flex items-center justify-center rotate-[-10deg] shadow-lg"><Video className="w-4 h-4 text-white" /></span>
          <Heart className="absolute bottom-2 right-1 w-5 h-5 text-pink-400 fill-pink-400/60" />
        </div>
      </section>

      <section className={`${cardCls} p-4 space-y-4 relative overflow-hidden`}>
        <div className="flex items-start gap-3 flex-wrap">
          <span className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-sky-400 border border-sky-300/60 shadow-[0_0_24px_rgba(37,99,235,0.7)] flex items-center justify-center shrink-0">
            <Gift className="w-6 h-6 text-white" />
          </span>
          <div className="min-w-[170px] flex-1">
            <h2 className="text-[16px] font-extrabold leading-snug">Creator Rewards Program</h2>
            <p className="text-xs text-white/65 leading-relaxed mt-0.5">Earn TK by promoting FF TOUR on your social platforms.</p>
          </div>
          <span className="px-2.5 py-1.5 rounded-lg bg-amber-400/10 border border-amber-400/60 text-[10px] font-extrabold text-amber-300 whitespace-nowrap inline-flex items-center gap-1 shrink-0">
            <Trophy className="w-3.5 h-3.5" /> UP TO {PROMO_MAX_REWARD} TK
          </span>
        </div>
        <div className="grid grid-cols-3 divide-x divide-white/10 text-center pt-1 min-w-0">
          <div className="px-1 space-y-1">
            <Coins className="w-5 h-5 mx-auto text-sky-400" />
            <div className="text-[11px] text-white/60">Earned</div>
            <div className="text-[17px] font-extrabold tabular-nums break-words leading-tight">{earned.toLocaleString()} <span className="text-[11px] font-bold">TK</span></div>
          </div>
          <div className="px-1 space-y-1">
            <CheckCircle2 className="w-5 h-5 mx-auto text-emerald-400" />
            <div className="text-[11px] text-white/60">Approved</div>
            <div className="text-[17px] font-extrabold tabular-nums break-words leading-tight">{approvedCount}</div>
          </div>
          <div className="px-1 space-y-1">
            <BadgeCheck className="w-5 h-5 mx-auto text-sky-300" />
            <div className="text-[11px] text-white/60">Today Used</div>
            <div className="text-[17px] font-extrabold tabular-nums break-words leading-tight">{todayUsed}/{PROMO_DAILY_LIMIT}</div>
          </div>
        </div>
      </section>

      <nav className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-[#0a1628]/90 border border-sky-500/20">
        {(
          [
            { id: 'submit', label: 'Video Submit', icon: Video },
            { id: 'rules', label: 'Reward Rules', icon: ScrollText },
            { id: 'mine', label: 'My Submissions', icon: FolderOpen },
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
              <Link2 className="w-4 h-4 text-sky-400" /> Select Platform
            </h2>
            <span className="px-2 py-1 rounded-full bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300 whitespace-nowrap">
              {leftToday} LEFT TODAY
            </span>
          </div>

          <div className="space-y-2">
            
            <div className="grid grid-cols-5 gap-2">
              {PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatform(p.id)}
                  className={`min-h-[74px] rounded-2xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                    platform === p.id
                      ? 'bg-sky-500/20 border-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.35)]'
                      : 'bg-white/[0.03] border-white/10 hover:border-sky-400/40'
                  }`}
                >
                  <span className={`w-9 h-9 rounded-[10px] flex items-center justify-center ${p.cls}`}><p.icon className="w-5 h-5" /></span>
                  <span className="text-[10px] font-bold">{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-extrabold tracking-wide text-white/70">
              Video Link *
            </span>
            <div className="flex gap-2">
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="Paste your video link here..."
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
            
          </label>

          <div className="space-y-2">
            <div className="text-[11px] font-extrabold tracking-wide text-white/70">
              
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="relative block">
                  <Eye className="w-4 h-4 text-sky-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={viewsRaw} onChange={(e) => setViewsRaw(e.target.value)} placeholder="e.g. 10,000" className={`${inputCls} pl-8`} />
                </span>
                <span className="block text-[10px] text-white/50">Views:  {views.toLocaleString()}</span>
              </label>
              <label className="space-y-1">
                <span className="relative block">
                  <Heart className="w-4 h-4 text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={likesRaw} onChange={(e) => setLikesRaw(e.target.value)} placeholder="e.g. 1,200" className={`${inputCls} pl-8`} />
                </span>
                <span className="block text-[10px] text-white/50">Likes:  {likes.toLocaleString()}</span>
              </label>
              <label className="space-y-1">
                <span className="relative block">
                  <MessageCircle className="w-4 h-4 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input value={commentsRaw} onChange={(e) => setCommentsRaw(e.target.value)} placeholder="e.g. 150" className={`${inputCls} pl-8`} />
                </span>
                <span className="block text-[10px] text-white/50">Comments:  {comments.toLocaleString()}</span>
              </label>
            </div>
          </div>

          <section className="p-4 rounded-xl bg-sky-500/[0.08] border border-sky-400/30 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-bold inline-flex items-center gap-2"><span className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-600 to-sky-400 flex items-center justify-center shadow-[0_0_20px_rgba(37,99,235,0.7)]"><Coins className="w-5 h-5 text-white" /></span>Estimated Reward</div>
              {views < PROMO_MIN_VIEWS && (
                <span className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 whitespace-nowrap">
                  Below Min Views
                </span>
              )}
            </div>
            <div className="flex items-end justify-between gap-2"><div className="text-3xl font-extrabold text-white tabular-nums">{estimated.toFixed(2)} <span className="text-base text-sky-400">TK</span></div><div className="text-[10px] text-white/50 text-right">Based on views &amp; engagement</div></div>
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
            className="w-full min-h-[58px] rounded-2xl bg-gradient-to-r from-sky-500 via-blue-600 to-blue-700 text-base font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-[0_12px_30px_-10px_rgba(14,165,233,0.7)]"
          >
            <Send className="w-4 h-4" /> {busy ? 'Submitting...' : 'Submit Promotion'}
          </button>
          <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-white/55">
            <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" /> Your promotion will be reviewed within 24 hours. • Max {PROMO_DAILY_LIMIT} submissions per day.
          </p>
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
