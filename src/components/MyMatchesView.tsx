import { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Check, Copy, DoorOpen, Gamepad2, Trophy } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  resolveTournamentSubMode,
  SUB_MODE_META,
  type Registration,
  type Tournament,
  type TournamentRoomSecret,
  type UserProfile,
} from '../lib/types';

interface JoinedMatch {
  tournament: Tournament;
  registration: Registration;
  room: TournamentRoomSecret | null;
}

function prizeAmount(raw?: string): number {
  const n = Number(String(raw || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function MyMatchesView({
  profile,
  tournaments,
  onOpenMatch,
}: {
  profile: UserProfile;
  tournaments: Tournament[];
  onOpenMatch?: (tournamentId: string) => void;
}) {
  const [joined, setJoined] = useState<JoinedMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);

  const candidateKey = useMemo(
    () =>
      tournaments
        .filter((t) => t.status === 'upcoming' || t.status === 'live' || t.status === 'completed')
        .map((t) => t.id)
        .sort()
        .slice(0, 60)
        .join('|'),
    [tournaments]
  );

  useEffect(() => {
    let cancelled = false;
    const candidates = tournaments
      .filter((t) => t.status === 'upcoming' || t.status === 'live' || t.status === 'completed')
      .slice(0, 60);
    setLoading(true);
    Promise.allSettled(
      candidates.map(async (t) => {
        const regSnap = await getDoc(doc(db, 'tournaments', t.id, 'registrations', profile.uid));
        if (!regSnap.exists()) return null;
        const registration = regSnap.data() as Registration;
        let room: TournamentRoomSecret | null = null;
        try {
          const roomSnap = await getDoc(doc(db, 'tournaments', t.id, 'secrets', 'room'));
          if (roomSnap.exists()) room = roomSnap.data() as TournamentRoomSecret;
        } catch {
          room = null;
        }
        return { tournament: t, registration, room } as JoinedMatch;
      })
    ).then((results) => {
      if (cancelled) return;
      const list = results
        .filter((r): r is PromiseFulfilledResult<JoinedMatch | null> => r.status === 'fulfilled')
        .map((r) => r.value)
        .filter((v): v is JoinedMatch => Boolean(v));
      const rank = (t: Tournament) => (t.status === 'live' ? 0 : t.status === 'upcoming' ? 1 : 2);
      list.sort((a, b) => {
        const byRank = rank(a.tournament) - rank(b.tournament);
        if (byRank !== 0) return byRank;
        const aMs = a.tournament.startsAtIso ? Date.parse(a.tournament.startsAtIso) : 0;
        const bMs = b.tournament.startsAtIso ? Date.parse(b.tournament.startsAtIso) : 0;
        return aMs - bMs;
      });
      setJoined(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.uid, candidateKey]);

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-4 pb-8 text-white">
      <header className="flex items-center gap-2 font-extrabold tracking-wide">
        <Gamepad2 className="w-5 h-5 text-emerald-400" />
        <span>MY MATCH</span>
        <span className="ml-auto px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[11px] font-extrabold text-emerald-300 tabular-nums">
          {joined.length} Joined
        </span>
      </header>

      {loading ? (
        <p className="text-center text-xs text-white/55 py-10">Loading your matches...</p>
      ) : joined.length === 0 ? (
        <section className="p-8 rounded-2xl bg-gradient-to-b from-[#0d1b33]/95 to-[#081426]/95 border border-emerald-500/25 text-center space-y-2">
          <Gamepad2 className="w-10 h-10 mx-auto text-white/25" />
          <div className="font-extrabold text-sm">NO JOINED MATCH</div>
          <p className="text-[11px] text-white/50">Arena থেকে ম্যাচে জয়েন করলে এখানে Slot, Prize আর Room ID/Pass দেখাবে।</p>
        </section>
      ) : (
        <div className="space-y-3">
          {joined.map(({ tournament: t, registration: reg, room }) => {
            const meta = SUB_MODE_META[resolveTournamentSubMode(t)];
            const isCoin = t.entryCurrency === 'coin';
            const entryTxt = isCoin
              ? `${Math.max(0, Math.round(Number(t.entryCoinFee || 0)))} Coins`
              : t.entryFee === 0
                ? 'FREE'
                : `৳${t.entryFee}`;
            const winPrize = Number(reg.prizeWon || 0);
            const positionPrizes = [
              { label: '1st', val: t.prize1st },
              { label: '2nd', val: t.prize2nd },
              { label: '3rd', val: t.prize3rd },
              { label: '4th', val: t.prize4th },
              { label: '5th', val: t.prize5th },
            ].filter((p) => prizeAmount(p.val) > 0);
            const roomPublished = Boolean(room && room.roomId);
            return (
              <article
                key={t.id}
                className="p-4 rounded-2xl bg-gradient-to-b from-[#0d1b33]/95 to-[#081426]/95 border border-emerald-500/25 shadow-[0_16px_40px_-18px_rgba(14,165,233,0.45)] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase border ${
                          t.status === 'live'
                            ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                            : t.status === 'completed'
                              ? 'bg-white/10 text-white/60 border-white/20'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                        }`}
                      >
                        {t.status}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[9px] font-extrabold text-cyan-200 tabular-nums">
                        Slot #{reg.slotNumber}
                      </span>
                      {t.matchNumber && (
                        <span className="text-[10px] font-bold text-white/50 tabular-nums">#{t.matchNumber}</span>
                      )}
                    </div>
                    <h3 className="font-extrabold text-sm mt-1 leading-snug">{t.title}</h3>
                    <p className="text-[11px] text-white/55 tabular-nums">
                      {meta.label} · {t.mapName} · {t.scheduledAt}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenMatch?.(t.id)}
                    className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-[11px] font-extrabold text-emerald-300 cursor-pointer shrink-0"
                  >
                    Open
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-white/50 font-semibold">Entry Fee</div>
                    <div className="text-sm font-extrabold tabular-nums">{entryTxt}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-white/50 font-semibold">Prize Pool</div>
                    <div className="text-sm font-extrabold text-amber-300 tabular-nums">৳{t.prizePool}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                    <div className="text-[10px] text-white/50 font-semibold">Win Prize</div>
                    <div className="text-sm font-extrabold text-emerald-400 tabular-nums">
                      {winPrize > 0 ? `৳${winPrize}` : '—'}
                    </div>
                  </div>
                </div>

                {positionPrizes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {positionPrizes.map((p) => (
                      <span
                        key={p.label}
                        className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/30 text-[10px] font-bold text-amber-200 tabular-nums inline-flex items-center gap-1"
                      >
                        <Trophy className="w-3 h-3" /> {p.label}: {p.val}
                      </span>
                    ))}
                    {t.perKillPrize > 0 && (
                      <span className="px-2 py-1 rounded-lg bg-rose-400/10 border border-rose-400/30 text-[10px] font-bold text-rose-200 tabular-nums">
                        Per Kill: ৳{t.perKillPrize}
                      </span>
                    )}
                  </div>
                )}

                <section className="p-3 rounded-xl bg-emerald-500/[0.07] border border-emerald-400/25 space-y-2">
                  <div className="text-[11px] font-extrabold inline-flex items-center gap-1.5">
                    <DoorOpen className="w-3.5 h-3.5 text-emerald-400" /> ROOM ID / PASSWORD
                  </div>
                  {roomPublished && room ? (
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { key: `id-${t.id}`, label: 'Room ID', value: room.roomId },
                        { key: `pass-${t.id}`, label: 'Password', value: room.roomPassword || 'Open' },
                      ].map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => copy(item.key, item.value)}
                          className="p-2.5 rounded-lg bg-[#0a1628]/90 border border-emerald-500/25 text-left cursor-pointer"
                        >
                          <span className="block text-[10px] text-white/50 font-semibold">{item.label}</span>
                          <span className="flex items-center justify-between gap-1 text-sm font-extrabold tabular-nums break-all">
                            {item.value}
                            {copied === item.key ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-white/40 shrink-0" />
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-white/55">
                      অ্যাডমিন Room ID/Pass দিলে এখানে দেখাবে। ম্যাচ শুরুর আগে আবার চেক করুন।
                    </p>
                  )}
                </section>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
