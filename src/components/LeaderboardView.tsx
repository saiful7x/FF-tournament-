import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Crown, Settings, Star, Trophy, User as UserIcon } from 'lucide-react';
import { pushNavHistory, useBackHandler } from '../lib/backNavigation';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  getCurrentMonthKey,
  getCurrentWeekKey,
  UserProfile,
} from '../lib/types';
import { VerifiedBadge } from './VerifiedBadge';

interface LeaderboardViewProps {
  profile: UserProfile;
  players: UserProfile[];
  onSelectPlayer?: (player: UserProfile) => void;
}

type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';

interface RankedEntry {
  player: UserProfile;
  rank: number;
  earnings: number;
  matches: number;
}

function PlayerAvatar({
  photoURL,
  name,
  sizeClass,
  iconClass,
  tintClass,
  bgClass,
}: {
  photoURL?: string;
  name: string;
  sizeClass: string;
  iconClass: string;
  tintClass: string;
  bgClass: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoURL]);

  const showImg = Boolean(photoURL && photoURL.trim().length > 0 && !imgFailed);

  return (
    <div
      className={`${sizeClass} rounded-full overflow-hidden flex items-center justify-center shrink-0 ${bgClass}`}
    >
      {showImg ? (
        <img
          src={photoURL}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <UserIcon className={`${iconClass} ${tintClass} fill-current`} />
      )}
    </div>
  );
}

export function LeaderboardView({ profile, players, onSelectPlayer }: LeaderboardViewProps) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('weekly');
  const [handleModalOpen, setHandleModalOpen] = useState(false);
  const [handleInput, setHandleInput] = useState((profile.displayName || '').slice(0, 15));
  const [savingHandle, setSavingHandle] = useState(false);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const seenKey = `ffops_lb_ready_seen_${profile.uid}`;

  useBackHandler(handleModalOpen && !savingHandle, () => setHandleModalOpen(false), 50);

  // Show the "Leaderboard Ready" modal automatically once per user on first visit
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(seenKey)) {
        setHandleInput((profile.displayName || '').slice(0, 15));
        setHandleModalOpen(true);
      }
    } catch {
      // Ignore storage failures in restricted webviews
    }
  }, [seenKey, profile.displayName]);

  const markHandleModalSeen = () => {
    try {
      window.localStorage.setItem(seenKey, '1');
    } catch {
      // Ignore storage failures
    }
  };

  const openHandleModal = () => {
    setHandleInput((profile.displayName || '').slice(0, 15));
    setHandleError(null);
    pushNavHistory('leaderboard/handle');
    setHandleModalOpen(true);
  };

  const closeHandleModal = () => {
    if (savingHandle) return;
    markHandleModalSeen();
    setHandleModalOpen(false);
    setHandleError(null);
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = handleInput.trim().slice(0, 15);
    if (cleaned.length < 2) {
      setHandleError('Display name must be at least 2 characters.');
      return;
    }

    setSavingHandle(true);
    setHandleError(null);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: cleaned,
        updatedAt: serverTimestamp(),
      });
      markHandleModalSeen();
      setHandleModalOpen(false);
      setSaveToast(`Display name updated to "${cleaned}"`);
      window.setTimeout(() => setSaveToast(null), 2400);
    } catch (err) {
      setHandleError('Could not save your name right now. Please try again.');
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSavingHandle(false);
    }
  };

  const currentWeekKey = getCurrentWeekKey();
  const currentMonthKey = getCurrentMonthKey();

  const rankedList = useMemo<RankedEntry[]>(() => {
    const mergedMap = new Map<string, UserProfile>();
    for (const p of players) {
      mergedMap.set(p.uid, p);
    }
    mergedMap.set(profile.uid, profile);
    const pool = Array.from(mergedMap.values());

    if (period === 'weekly') {
      return pool
        .filter(
          (p) =>
            p.weekKey === currentWeekKey && Number(p.weeklyEarned || 0) > 0
        )
        .sort((a, b) => {
          const diff = Number(b.weeklyEarned || 0) - Number(a.weeklyEarned || 0);
          if (diff !== 0) return diff;
          return Number(b.weeklyMatches || 0) - Number(a.weeklyMatches || 0);
        })
        .map((p, idx) => ({
          player: p,
          rank: idx + 1,
          earnings: Math.round(Number(p.weeklyEarned || 0)),
          matches: Math.max(0, Math.round(Number(p.weeklyMatches || 0))),
        }));
    }

    if (period === 'monthly') {
      return pool
        .filter(
          (p) =>
            p.monthKey === currentMonthKey && Number(p.monthlyEarned || 0) > 0
        )
        .sort((a, b) => {
          const diff = Number(b.monthlyEarned || 0) - Number(a.monthlyEarned || 0);
          if (diff !== 0) return diff;
          return Number(b.monthlyMatches || 0) - Number(a.monthlyMatches || 0);
        })
        .map((p, idx) => ({
          player: p,
          rank: idx + 1,
          earnings: Math.round(Number(p.monthlyEarned || 0)),
          matches: Math.max(0, Math.round(Number(p.monthlyMatches || 0))),
        }));
    }

    return pool
      .filter(
        (p) =>
          Number(p.totalEarned || 0) > 0 || Number(p.matchesPlayed || 0) > 0
      )
      .sort((a, b) => {
        const diff = Number(b.totalEarned || 0) - Number(a.totalEarned || 0);
        if (diff !== 0) return diff;
        return Number(b.matchesPlayed || 0) - Number(a.matchesPlayed || 0);
      })
      .map((p, idx) => ({
        player: p,
        rank: idx + 1,
        earnings: Math.round(Number(p.totalEarned || 0)),
        matches: Math.max(0, Math.round(Number(p.matchesPlayed || 0))),
      }));
  }, [players, profile, period, currentWeekKey, currentMonthKey]);

  const top1 = rankedList[0] || null;
  const top2 = rankedList[1] || null;
  const top3 = rankedList[2] || null;
  const restRows = rankedList.slice(3);

  const myEntry = useMemo(
    () => rankedList.find((e) => e.player.uid === profile.uid) || null,
    [rankedList, profile.uid]
  );

  const periodEmptyLabel =
    period === 'weekly'
      ? 'No ranked players yet this week. Win a match to claim #1!'
      : period === 'monthly'
        ? 'No ranked players yet this month. Win a match to claim #1!'
        : 'No ranked players yet. Play a match to appear on the Leaderboard!';

  return (
    <div className="max-w-2xl mx-auto pb-28 space-y-5">
      {/* Header Row */}
      <header className="flex items-center justify-between pt-1">
        <div className="w-10 h-10 shrink-0" aria-hidden="true" />
        <h1 className="text-lg sm:text-xl font-extrabold text-white tracking-tight text-center">
          Leaderboard
        </h1>
        <button
          type="button"
          onClick={openHandleModal}
          aria-label="Edit Leaderboard display name"
          className="w-10 h-10 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
        >
          <Settings className="w-5 h-5" />
        </button>
      </header>

      {saveToast && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-950/70 border border-emerald-400/40 text-xs font-semibold text-emerald-200 text-center">
          {saveToast}
        </div>
      )}

      {/* 3-Tab Segmented Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1.5 rounded-2xl bg-[#0d0d0d] border border-white/10">
        {(
          [
            ['weekly', 'Weekly'],
            ['monthly', 'Monthly'],
            ['all_time', 'All-Time'],
          ] as const
        ).map(([key, label]) => {
          const active = period === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setPeriod(key)}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#ff0000] text-white shadow-[0_6px_20px_rgba(255,0,0,0.35)]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Empty State or Podium + List */}
      {rankedList.length === 0 ? (
        <div className="py-16 px-6 rounded-3xl bg-[#0a0a0a] border border-white/10 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-amber-400">
            <Trophy className="w-7 h-7" />
          </div>
          <div className="text-sm font-bold text-white">No Rankings Yet</div>
          <p className="text-xs text-neutral-400 max-w-xs mx-auto leading-relaxed">
            {periodEmptyLabel}
          </p>
        </div>
      ) : (
        <>
          {/* Top-3 Podium */}
          <section className="pt-4 pb-2 px-1">
            <div className="grid grid-cols-3 gap-2 sm:gap-4 items-end">
              {/* Rank #2 (Left - Silver) */}
              <div
                onClick={() => top2 && onSelectPlayer?.(top2.player)}
                className={`flex flex-col items-center text-center min-w-0 pb-1 ${top2 && onSelectPlayer ? 'cursor-pointer hover:scale-[1.03] transition-transform' : ''}`}
              >
                {top2 ? (
                  <>
                    <div className="relative mb-3">
                      <div
                        className="absolute inset-0 -m-2 rounded-full bg-white/10 blur-xl pointer-events-none"
                        aria-hidden="true"
                      />
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 px-2.5 py-0.5 rounded-full bg-[#1a1a1a] border border-white/25 text-[10px] font-extrabold text-neutral-200 tabular-nums leading-none">
                        #2
                      </span>
                      <div className="relative p-[3px] rounded-full bg-neutral-200 shadow-[0_0_24px_rgba(255,255,255,0.22)]">
                        <PlayerAvatar
                          photoURL={top2.player.photoURL}
                          name={top2.player.displayName}
                          sizeClass="w-[68px] h-[68px] sm:w-[82px] sm:h-[82px] border-[3px] border-black"
                          iconClass="w-8 h-8 sm:w-9 sm:h-9"
                          tintClass="text-neutral-500"
                          bgClass="bg-[#121212]"
                        />
                      </div>
                    </div>
                    <div className="w-full flex items-center justify-center gap-1 min-w-0">
                      <span className="truncate text-xs sm:text-sm font-extrabold text-white leading-snug">
                        {top2.player.displayName}
                      </span>
                      <VerifiedBadge isVerified={top2.player.isVerified} verifiedType={top2.player.verifiedType} size="sm" />
                    </div>
                    <div className="text-[10px] sm:text-xs text-neutral-400 tabular-nums mt-0.5">
                      {top2.matches} Matches
                    </div>
                    <div className="text-sm sm:text-base font-extrabold text-[#ff1e1e] tabular-nums mt-1">
                      ৳{top2.earnings.toLocaleString()}
                    </div>
                  </>
                ) : (
                  <div className="h-[130px]" aria-hidden="true" />
                )}
              </div>

              {/* Rank #1 (Center - Elevated Gold + Crown) */}
              <div
                onClick={() => top1 && onSelectPlayer?.(top1.player)}
                className={`flex flex-col items-center text-center min-w-0 -mt-2 ${top1 && onSelectPlayer ? 'cursor-pointer hover:scale-[1.03] transition-transform' : ''}`}
              >
                {top1 && (
                  <>
                    <Crown className="w-8 h-8 sm:w-9 sm:h-9 text-[#f5c518] fill-[#f5c518] mb-1.5 drop-shadow-[0_0_12px_rgba(245,197,24,0.55)]" />
                    <div className="relative mb-4">
                      <div
                        className="absolute inset-0 -m-4 rounded-full bg-[#f5c518]/25 blur-2xl pointer-events-none"
                        aria-hidden="true"
                      />
                      <div className="relative p-[3px] rounded-full bg-[#f5c518] shadow-[0_0_32px_rgba(245,197,24,0.45)]">
                        <PlayerAvatar
                          photoURL={top1.player.photoURL}
                          name={top1.player.displayName}
                          sizeClass="w-[86px] h-[86px] sm:w-[104px] sm:h-[104px] border-[3px] border-black"
                          iconClass="w-10 h-10 sm:w-12 sm:h-12"
                          tintClass="text-[#9e8010]"
                          bgClass="bg-[#121006]"
                        />
                      </div>
                      <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 z-10 px-3 py-1 rounded-full bg-[#f5c518] text-black text-[11px] font-black tabular-nums leading-none shadow-md">
                        #1
                      </span>
                    </div>
                    <div className="w-full flex items-center justify-center gap-1 min-w-0">
                      <span className="truncate text-xs sm:text-base font-extrabold text-white leading-snug">
                        {top1.player.displayName}
                      </span>
                      <VerifiedBadge isVerified={top1.player.isVerified} verifiedType={top1.player.verifiedType} size="sm" />
                    </div>
                    <div className="text-[10px] sm:text-xs text-neutral-400 tabular-nums mt-0.5">
                      {top1.matches} Matches
                    </div>
                    <div className="text-base sm:text-lg font-extrabold text-[#f5c518] tabular-nums mt-1">
                      ৳{top1.earnings.toLocaleString()}
                    </div>
                  </>
                )}
              </div>

              {/* Rank #3 (Right - Bronze) */}
              <div
                onClick={() => top3 && onSelectPlayer?.(top3.player)}
                className={`flex flex-col items-center text-center min-w-0 pb-1 ${top3 && onSelectPlayer ? 'cursor-pointer hover:scale-[1.03] transition-transform' : ''}`}
              >
                {top3 ? (
                  <>
                    <div className="relative mb-3">
                      <div
                        className="absolute inset-0 -m-2 rounded-full bg-[#b87333]/20 blur-xl pointer-events-none"
                        aria-hidden="true"
                      />
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 px-2.5 py-0.5 rounded-full bg-[#1a1410] border border-[#b87333]/60 text-[10px] font-extrabold text-[#e2a86e] tabular-nums leading-none">
                        #3
                      </span>
                      <div className="relative p-[3px] rounded-full bg-[#b87333] shadow-[0_0_24px_rgba(184,115,51,0.35)]">
                        <PlayerAvatar
                          photoURL={top3.player.photoURL}
                          name={top3.player.displayName}
                          sizeClass="w-[68px] h-[68px] sm:w-[82px] sm:h-[82px] border-[3px] border-black"
                          iconClass="w-8 h-8 sm:w-9 sm:h-9"
                          tintClass="text-[#8a572a]"
                          bgClass="bg-[#120d09]"
                        />
                      </div>
                    </div>
                    <div className="w-full flex items-center justify-center gap-1 min-w-0">
                      <span className="truncate text-xs sm:text-sm font-extrabold text-white leading-snug">
                        {top3.player.displayName}
                      </span>
                      <VerifiedBadge isVerified={top3.player.isVerified} verifiedType={top3.player.verifiedType} size="sm" />
                    </div>
                    <div className="text-[10px] sm:text-xs text-neutral-400 tabular-nums mt-0.5">
                      {top3.matches} Matches
                    </div>
                    <div className="text-sm sm:text-base font-extrabold text-[#ff1e1e] tabular-nums mt-1">
                      ৳{top3.earnings.toLocaleString()}
                    </div>
                  </>
                ) : (
                  <div className="h-[130px]" aria-hidden="true" />
                )}
              </div>
            </div>
          </section>

          {/* List Column Headers */}
          {restRows.length > 0 && (
            <section className="space-y-2.5">
              <div className="px-4 flex items-center text-[11px] font-bold text-neutral-400 tracking-wide">
                <span className="w-9 shrink-0">#</span>
                <span className="flex-1">Player</span>
                <span className="shrink-0">Earnings</span>
              </div>

              <div className="space-y-2.5">
                {restRows.map((entry) => {
                  const isSelf = entry.player.uid === profile.uid;
                  return (
                    <div
                      key={entry.player.uid}
                      onClick={() => onSelectPlayer?.(entry.player)}
                      className={`px-4 py-3 rounded-2xl flex items-center gap-3 transition-colors ${
                        onSelectPlayer ? 'cursor-pointer hover:border-emerald-400/50' : ''
                      } ${
                        isSelf
                          ? 'bg-[#121006] border border-[#f5c518]/50'
                          : 'bg-[#0a0a0a] border border-white/[0.06]'
                      }`}
                    >
                      <span
                        className={`w-7 shrink-0 text-sm font-extrabold tabular-nums text-center ${
                          isSelf ? 'text-[#f5c518]' : 'text-neutral-300'
                        }`}
                      >
                        {entry.rank}
                      </span>

                      <PlayerAvatar
                        photoURL={entry.player.photoURL}
                        name={entry.player.displayName}
                        sizeClass="w-11 h-11"
                        iconClass="w-5 h-5"
                        tintClass="text-neutral-500"
                        bgClass="bg-[#181818]"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-sm font-extrabold text-white truncate">
                            {entry.player.displayName}
                          </span>
                          <VerifiedBadge isVerified={entry.player.isVerified} verifiedType={entry.player.verifiedType} size="sm" />
                        </div>
                        <div className="text-[11px] text-neutral-400 tabular-nums mt-0.5">
                          {entry.matches} Matches Played
                        </div>
                      </div>

                      <div className="text-sm sm:text-base font-extrabold text-[#ff1e1e] tabular-nums shrink-0">
                        ৳{entry.earnings.toLocaleString()}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Floating Bottom "You" Status Card */}
      <div className="fixed bottom-[78px] left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-2xl z-30 pointer-events-none">
        {myEntry ? (
          <div className="pointer-events-auto px-4 py-3 rounded-2xl bg-[#0c0a04]/95 border border-[#f5c518]/55 shadow-[0_14px_38px_rgba(0,0,0,0.75)] backdrop-blur-md flex items-center gap-3">
            <span className="w-8 shrink-0 text-sm sm:text-base font-black text-[#f5c518] tabular-nums text-center">
              {myEntry.rank}
            </span>

            <PlayerAvatar
              photoURL={profile.photoURL}
              name={profile.displayName}
              sizeClass="w-11 h-11 ring-1 ring-[#f5c518]/40"
              iconClass="w-5 h-5"
              tintClass="text-[#9e8010]"
              bgClass="bg-[#181508]"
            />

            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-white truncate">You</div>
              <div className="text-[11px] text-neutral-400 tabular-nums mt-0.5">
                {myEntry.matches} Matches Played
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="text-[10px] font-semibold text-neutral-400 leading-none">
                Earnings
              </div>
              <div className="text-sm sm:text-base font-black text-[#f5c518] tabular-nums mt-0.5">
                ৳{myEntry.earnings.toLocaleString()}
              </div>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto px-4 py-3.5 rounded-2xl bg-[#0b0a04]/95 border border-[#f5c518]/35 shadow-[0_14px_38px_rgba(0,0,0,0.75)] backdrop-blur-md text-center">
            <span className="text-xs sm:text-sm font-semibold text-neutral-200">
              You are not in the ranking yet
            </span>
          </div>
        )}
      </div>

      {/* "Leaderboard Ready" Handle Setup Modal */}
      {handleModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={closeHandleModal}
          >
            <form
              onSubmit={handleSaveName}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] rounded-[28px] bg-[#0b0b0b] border border-red-600/45 shadow-[0_0_55px_rgba(255,0,0,0.18)] p-6 space-y-5"
            >
              <div className="flex items-center gap-3">
                <div className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                  <Star className="w-4 h-4 fill-black" />
                </div>
                <h2 className="text-lg font-extrabold text-white tracking-tight">
                  Leaderboard Ready
                </h2>
              </div>

              <p className="text-xs sm:text-[13px] text-neutral-400 leading-relaxed">
                Set your display name to start appearing in the rankings and competing with
                others.
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5 px-4 py-3.5 rounded-2xl bg-[#111111] border border-white/10 focus-within:border-red-500/60 transition-colors">
                  <span className="text-base font-extrabold text-[#ff1e1e] select-none">@</span>
                  <input
                    type="text"
                    maxLength={15}
                    autoFocus
                    value={handleInput}
                    onChange={(e) => {
                      setHandleInput(e.target.value.slice(0, 15));
                      setHandleError(null);
                    }}
                    placeholder="Choose your handle..."
                    className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-neutral-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-between px-1 text-[11px]">
                  <span className="text-red-400 font-medium">{handleError || ''}</span>
                  <span className="text-neutral-500 tabular-nums">
                    {handleInput.length}/15
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={savingHandle}
                  onClick={closeHandleModal}
                  className="min-h-[46px] px-4 py-2.5 rounded-2xl text-sm font-bold text-neutral-200 hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Later
                </button>
                <button
                  type="submit"
                  disabled={savingHandle || handleInput.trim().length < 2}
                  className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#ff0000] hover:bg-[#e60000] text-white text-sm font-extrabold shadow-[0_8px_24px_rgba(255,0,0,0.35)] transition-all cursor-pointer disabled:opacity-50"
                >
                  {savingHandle ? 'Saving...' : 'Save Name'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
