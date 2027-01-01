import { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { CheckCircle2, Coins, Gift, Plus, Trash2 } from 'lucide-react';
import { auth, db, generateSafeId } from '../lib/firebase';
import { playSound } from '../lib/sound';
import {
  AppConfig,
  DEFAULT_FALLBACK_MATCH_RULES,
  POVType,
  Tournament,
  TournamentMode,
  UserProfile,
} from '../lib/types';

export function AdminFreeMatchesSection({
  currentProfile,
  tournaments,
  appConfig,
}: {
  currentProfile: UserProfile;
  tournaments: Tournament[];
  appConfig: AppConfig;
}) {
  const [entryCurrency, setEntryCurrency] = useState<'cash' | 'coin'>('cash');
  const [entryCoinFee, setEntryCoinFee] = useState('10');
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<TournamentMode>('br_solo');
  const [pov, setPov] = useState<POVType>('TPP');
  const [mapName, setMapName] = useState('Bermuda');
  const [prizePool, setPrizePool] = useState('500');
  const [perKillPrize, setPerKillPrize] = useState('10');
  const [coinsPerKill, setCoinsPerKill] = useState(
    String(appConfig.coinsPerKillDefault ?? 1)
  );
  const [prize1st, setPrize1st] = useState('');
  const [prize2nd, setPrize2nd] = useState('');
  const [prize3rd, setPrize3rd] = useState('');
  const [prize4th, setPrize4th] = useState('');
  const [prize5th, setPrize5th] = useState('');
  const [maxSlots, setMaxSlots] = useState('48');
  const [scheduledAt, setScheduledAt] = useState('');
  const [rulesText, setRulesText] = useState(
    appConfig.defaultMatchRules?.free_match || DEFAULT_FALLBACK_MATCH_RULES
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const freeMatches = useMemo(
    () => tournaments.filter((t) => t.subMode === 'free_match'),
    [tournaments]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanTitle = title.trim().slice(0, 80);
    if (cleanTitle.length < 3) {
      setFeedback({ type: 'err', text: 'ম্যাচের নাম কমপক্ষে ৩ অক্ষরের হতে হবে।' });
      return;
    }
    const cleanSlots = Math.max(2, Math.min(100, Math.round(Number(maxSlots) || 48)));
    const cleanPrize = Math.max(0, Math.min(10000000, Number(prizePool) || 0));
    const cleanKill = Math.max(0, Math.min(10000, Number(perKillPrize) || 0));
    const cleanCoinsKill = Math.max(0, Math.min(1000, Math.round(Number(coinsPerKill) || 0)));
    const cleanCoinFee =
      entryCurrency === 'coin'
        ? Math.max(1, Math.min(100000, Math.round(Number(entryCoinFee) || 10)))
        : 0;
    const schedIso = scheduledAt ? new Date(scheduledAt).toISOString() : '';
    const schedLabel = scheduledAt
      ? new Date(scheduledAt).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Today · Soon';

    setBusy(true);
    try {
      const id = generateSafeId('free');
      await setDoc(doc(db, 'tournaments', id), {
        id,
        title: cleanTitle,
        mode,
        subMode: 'free_match',
        pov,
        mapName: mapName.trim().slice(0, 40) || 'Bermuda',
        imageUrl: './src/assets/images/badge_free_match.jpg',
        entryFee: 0,
        entryCurrency,
        entryCoinFee: cleanCoinFee,
        prizePool: cleanPrize,
        perKillPrize: cleanKill,
        coinsPerKill: cleanCoinsKill,
        prize1st: prize1st.trim().slice(0, 40),
        prize2nd: prize2nd.trim().slice(0, 40),
        prize3rd: prize3rd.trim().slice(0, 40),
        prize4th: prize4th.trim().slice(0, 40),
        prize5th: prize5th.trim().slice(0, 40),
        maxSlots: cleanSlots,
        joinedCount: 0,
        status: 'upcoming',
        scheduledAt: schedLabel.slice(0, 40),
        startsAtIso: schedIso.slice(0, 40),
        rulesText: rulesText.trim().slice(0, 1000),
        createdBy: currentProfile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      playSound('success');
      setTitle('');
      setPrize1st('');
      setPrize2nd('');
      setPrize3rd('');
      setPrize4th('');
      setPrize5th('');
      setFeedback({
        type: 'ok',
        text:
          entryCurrency === 'coin'
            ? `Coin Entry Match (${cleanCoinFee} Coins) তৈরি হয়ে Free Match ক্যাটাগরিতে লাইভ হয়েছে!`
            : 'Free Match তৈরি হয়ে Free Match ক্যাটাগরিতে লাইভ হয়েছে!',
      });
    } catch (err) {
      console.error('Create free match error:', err);
      const e = err as { code?: string; message?: string };
      const code = e?.code || 'unknown';
      const msg = String(e?.message || '').replace(/\s+/g, ' ').slice(0, 180);
      const u = auth.currentUser;
      const diag = [
        `code=${code}`,
        `em=${u?.email || 'none'}`,
        `ev=${String(Boolean(u?.emailVerified))}`,
        `um=${u ? (u.uid === currentProfile.uid ? '1' : '0') : 'none'}`,
        `m=${mode}/${pov}/${entryCurrency}`,
        `t=${cleanTitle.length}/map=${(mapName.trim().slice(0, 40) || 'Bermuda').length}/s=${cleanSlots}/sc=${schedLabel.slice(0, 40).length}`,
        msg ? `msg=${msg}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      setFeedback({
        type: 'err',
        text: `ম্যাচ তৈরি করা যায়নি। [${diag}]`,
      });
      playSound('error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'tournaments', id));
      playSound('click');
      setFeedback({ type: 'ok', text: 'ম্যাচটি ডিলিট করা হয়েছে।' });
    } catch (err) {
      const e = err as { code?: string; message?: string };
      const code = e?.code || 'unknown';
      const msg = String(e?.message || '').replace(/\s+/g, ' ').slice(0, 140);
      setFeedback({
        type: 'err',
        text: `ডিলিট করা যায়নি। [code=${code}${msg ? ` | msg=${msg}` : ''}]`,
      });
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="p-4 rounded-2xl glass-panel border border-emerald-500/30 space-y-1">
        <div className="flex items-center gap-2 text-sm font-extrabold text-white">
          <Gift className="w-4 h-4 text-emerald-400" />
          <span>Free Match &amp; Coin Entry Manager</span>
        </div>
        <p className="text-emerald-200/70">
          এখান থেকে সম্পূর্ণ ফ্রি ম্যাচ (0 ৳) অথবা কয়েন দিয়ে জয়েন করার ম্যাচ তৈরি করুন। সব ম্যাচ
          অটোমেটিক গেমের <strong>FREE MATCH</strong> ক্যাটাগরিতে দেখাবে।
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-950/60 border-rose-400/40 text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleCreate} className="p-4 rounded-2xl glass-panel space-y-3.5">
        {/* Entry Type Toggle */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setEntryCurrency('cash')}
            className={`min-h-[42px] rounded-xl font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer ${
              entryCurrency === 'cash'
                ? 'bg-emerald-500 border-emerald-400 text-[#040807]'
                : 'bg-white/5 border-white/15 text-white/75'
            }`}
          >
            <Gift className="w-4 h-4" />
            <span>FREE ENTRY (0 ৳)</span>
          </button>
          <button
            type="button"
            onClick={() => setEntryCurrency('coin')}
            className={`min-h-[42px] rounded-xl font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer ${
              entryCurrency === 'coin'
                ? 'bg-amber-400 border-amber-300 text-[#040807]'
                : 'bg-white/5 border-white/15 text-white/75'
            }`}
          >
            <Coins className="w-4 h-4" />
            <span>COIN ENTRY</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Match Title *</span>
            <input
              type="text"
              required
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Daily Free Solo #12"
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Mode</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as TournamentMode)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            >
              <option value="br_solo">BR Solo</option>
              <option value="br_duo">BR Duo</option>
              <option value="cs">Clash Squad</option>
              <option value="lone_wolf">Lone Wolf</option>
            </select>
          </label>

          {entryCurrency === 'coin' && (
            <label className="space-y-1">
              <span className="text-amber-300 font-semibold">Entry Fee (Coins) *</span>
              <input
                type="number"
                min={1}
                max={100000}
                value={entryCoinFee}
                onChange={(e) => setEntryCoinFee(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-amber-400/40 text-amber-200 font-bold"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Map Name</span>
            <input
              type="text"
              maxLength={40}
              value={mapName}
              onChange={(e) => setMapName(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Perspective</span>
            <select
              value={pov}
              onChange={(e) => setPov(e.target.value as POVType)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            >
              <option value="TPP">TPP</option>
              <option value="FPP">FPP</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Total Winning Prize (৳)</span>
            <input
              type="number"
              min={0}
              value={prizePool}
              onChange={(e) => setPrizePool(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Per Kill Prize (৳)</span>
            <input
              type="number"
              min={0}
              value={perKillPrize}
              onChange={(e) => setPerKillPrize(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Coins Per Kill</span>
            <input
              type="number"
              min={0}
              value={coinsPerKill}
              onChange={(e) => setCoinsPerKill(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Max Slots</span>
            <input
              type="number"
              min={2}
              max={100}
              value={maxSlots}
              onChange={(e) => setMaxSlots(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>

          <label className="space-y-1">
            <span className="text-emerald-100/80 font-semibold">Start Time</span>
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
            />
          </label>
        </div>

        {/* Position Prizes 1st–5th */}
        <div className="space-y-1.5">
          <div className="text-emerald-100/85 font-semibold">Position Prizes (1st–5th)</div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { label: '1st', val: prize1st, set: setPrize1st },
              { label: '2nd', val: prize2nd, set: setPrize2nd },
              { label: '3rd', val: prize3rd, set: setPrize3rd },
              { label: '4th', val: prize4th, set: setPrize4th },
              { label: '5th', val: prize5th, set: setPrize5th },
            ].map((p) => (
              <input
                key={p.label}
                type="text"
                maxLength={40}
                value={p.val}
                onChange={(e) => p.set(e.target.value)}
                placeholder={`${p.label} Prize`}
                className="min-h-[38px] px-2.5 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white text-[11px]"
              />
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-emerald-100/80 font-semibold">Match Rules</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={rulesText}
            onChange={(e) => setRulesText(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white"
          />
        </label>

        <button
          type="submit"
          disabled={busy}
          className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#040807] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>{busy ? 'Publishing...' : 'Publish Free / Coin Match'}</span>
        </button>
      </form>

      {/* Published Free/Coin Matches */}
      <div className="space-y-2.5">
        <div className="text-sm font-bold text-white">
          Published Free &amp; Coin Matches ({freeMatches.length})
        </div>
        {freeMatches.length === 0 ? (
          <div className="p-6 rounded-2xl glass-panel text-center text-emerald-200/60">
            এখনো কোনো Free বা Coin Entry ম্যাচ যোগ করা হয়নি।
          </div>
        ) : (
          freeMatches.map((m) => (
            <div
              key={m.id}
              className="p-3.5 rounded-2xl glass-panel flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-extrabold text-white truncate flex items-center gap-2">
                  <span>{m.title}</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      m.entryCurrency === 'coin'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {m.entryCurrency === 'coin' ? `🪙 ${m.entryCoinFee || 0} Coins` : 'FREE'}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-200/70 mt-0.5">
                  Prize: ৳{m.prizePool} · Kill: ৳{m.perKillPrize} · Slots: {m.joinedCount}/{m.maxSlots} · {m.status}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(m.id)}
                className="p-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-300 hover:bg-rose-500/25 cursor-pointer shrink-0"
                aria-label="Delete match"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
