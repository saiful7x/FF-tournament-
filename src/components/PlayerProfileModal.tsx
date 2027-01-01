import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, getDoc } from 'firebase/firestore';
import {
  ChevronRight,
  Crosshair,
  Gamepad2,
  Loader2,
  MessageSquare,
  Skull,
  Sparkles,
  Trophy,
  User as UserIcon,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import { db } from '../lib/firebase';
import {
  formatLastSeen,
  getBioColorClass,
  getBioFontStyle,
  isPlayerOnline,
  resolveTournamentSubMode,
  SUB_MODE_META,
  Tournament,
  UserProfile,
} from '../lib/types';
import { AvatarFrameWrap, VerifiedBadge } from './VerifiedBadge';

export interface SocialActions {
  followingSet: Set<string>;
  followerSet: Set<string>;
  mutualFriendSet: Set<string>;
  onFollow: (target: UserProfile) => Promise<void>;
  onUnfollow: (targetUid: string) => Promise<void>;
  onUnfriend: (targetUid: string) => Promise<void>;
}

interface PlayerProfileModalProps {
  player: UserProfile | null;
  currentUid: string;
  tournaments: Tournament[];
  social: SocialActions;
  onClose: () => void;
  onOpenMatch: (tournamentId: string) => void;
  onOpenInbox?: (player: UserProfile) => void;
}

export function PlayerProfileModal({
  player,
  currentUid,
  tournaments,
  social,
  onClose,
  onOpenMatch,
  onOpenInbox,
}: PlayerProfileModalProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useBackHandler(Boolean(player), onClose, 65);

  const [verifiedSlots, setVerifiedSlots] = useState<Record<string, number>>({});
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [checkingMatches, setCheckingMatches] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [player?.uid, player?.photoURL]);

  useEffect(() => {
    if (!player) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [player]);

  const activeTournamentIdsKey = useMemo(() => {
    return tournaments
      .filter((t) => t.status === 'upcoming' || t.status === 'live')
      .map((t) => t.id)
      .sort()
      .slice(0, 40)
      .join('|');
  }, [tournaments]);

  useEffect(() => {
    if (!player?.uid || player.uid === currentUid) {
      setVerifiedSlots({});
      setCheckedIds([]);
      setCheckingMatches(false);
      return;
    }

    const activeList = tournaments
      .filter((t) => t.status === 'upcoming' || t.status === 'live')
      .slice(0, 40);

    if (activeList.length === 0) {
      setVerifiedSlots({});
      setCheckedIds([]);
      setCheckingMatches(false);
      return;
    }

    let cancelled = false;
    setCheckingMatches(true);
    setVerifiedSlots({});
    setCheckedIds([]);

    Promise.allSettled(
      activeList.map(async (t) => {
        const snap = await getDoc(doc(db, 'tournaments', t.id, 'registrations', player.uid));
        if (!snap.exists()) return { id: t.id, joined: false, slotNumber: 0 };
        const data = snap.data() as { slotNumber?: number };
        return {
          id: t.id,
          joined: true,
          slotNumber: Math.max(0, Math.round(Number(data?.slotNumber || 0))),
        };
      })
    )
      .then((results) => {
        if (cancelled) return;
        const nextSlots: Record<string, number> = {};
        const nextChecked: string[] = [];
        for (const r of results) {
          if (r.status === 'fulfilled') {
            nextChecked.push(r.value.id);
            if (r.value.joined) {
              nextSlots[r.value.id] = r.value.slotNumber;
            }
          }
        }
        setVerifiedSlots(nextSlots);
        setCheckedIds(nextChecked);
      })
      .finally(() => {
        if (!cancelled) setCheckingMatches(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.uid, currentUid, activeTournamentIdsKey]);

  const runningMatches = useMemo(() => {
    if (!player) return [];
    const fallbackSet = new Set(Array.isArray(player.activeMatchIds) ? player.activeMatchIds : []);
    const checkedSet = new Set(checkedIds);

    return tournaments
      .filter((t) => {
        if (t.status !== 'upcoming' && t.status !== 'live') return false;
        if (t.id in verifiedSlots) return true;
        if (!checkedSet.has(t.id) && fallbackSet.has(t.id)) return true;
        return false;
      })
      .sort((a, b) => {
        const aMs = a.startsAtIso ? Date.parse(a.startsAtIso) : Number.MAX_SAFE_INTEGER;
        const bMs = b.startsAtIso ? Date.parse(b.startsAtIso) : Number.MAX_SAFE_INTEGER;
        const aLive = a.status === 'live' || (!Number.isNaN(aMs) && aMs <= nowMs);
        const bLive = b.status === 'live' || (!Number.isNaN(bMs) && bMs <= nowMs);
        if (aLive !== bLive) return aLive ? -1 : 1;
        return (Number.isNaN(aMs) ? Number.MAX_SAFE_INTEGER : aMs) -
          (Number.isNaN(bMs) ? Number.MAX_SAFE_INTEGER : bMs);
      });
  }, [player, tournaments, verifiedSlots, checkedIds, nowMs]);

  if (!player || typeof document === 'undefined') return null;

  const isMe = player.uid === currentUid;
  const isFollowing = social.followingSet.has(player.uid);
  const isFollower = social.followerSet.has(player.uid);
  const isMutual = social.mutualFriendSet.has(player.uid);
  const online = isMe ? true : isPlayerOnline(player.lastActiveAt, nowMs);
  const lastSeenText = isMe ? 'Online' : formatLastSeen(player.lastActiveAt, nowMs);

  const bioColorClass = getBioColorClass(player.bioColor);
  const bioFontStyle = getBioFontStyle(player.bioFont);

  const handleAction = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="profile-3d-card w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl glass-panel overflow-hidden max-h-[90dvh] flex flex-col"
      >
        {/* Top Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-400 shrink-0" />

        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Player Profile</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player profile"
            className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-emerald-200/70 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5">
          {/* Avatar + Identity */}
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="relative">
              <AvatarFrameWrap frameId={player.equippedFrame} size="lg">
                {player.photoURL && !imgFailed ? (
                  <img
                    src={player.photoURL}
                    alt={player.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-10 h-10 text-emerald-400/80" />
                )}
              </AvatarFrameWrap>
              <span
                title={online ? 'Online' : 'Offline'}
                className={`absolute bottom-1 right-1 z-20 w-4 h-4 rounded-full border-2 border-[#040807] ${
                  online ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]' : 'bg-slate-500'
                }`}
              />
            </div>

            <div className="space-y-1 max-w-full">
              <h2 className="text-xl font-extrabold text-white inline-flex items-center justify-center gap-1.5 max-w-full px-2">
                <span className="truncate">{player.displayName}</span>
                <VerifiedBadge
                  isVerified={player.isVerified}
                  verifiedType={player.verifiedType}
                  size="md"
                />
                {isMe && <span className="text-xs font-bold text-emerald-400 shrink-0">(You)</span>}
              </h2>
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold">
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-200 tabular-nums">
                  {player.playerCode}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full ${
                    online
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-white/5 text-slate-400 border border-white/10'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      online ? 'bg-emerald-400' : 'bg-slate-500'
                    }`}
                  />
                  <span>{lastSeenText}</span>
                </span>
                {isMutual && !isMe && (
                  <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
                    Friends
                  </span>
                )}
              </div>
              {player.ffIgn && (
                <div className="text-[11px] text-emerald-200/70">
                  FF IGN: <span className="text-white font-semibold">{player.ffIgn}</span>
                </div>
              )}
            </div>

            {/* Approved Styled Bio */}
            {player.bio && player.bio.trim().length > 0 ? (
              <div className="w-full p-3.5 rounded-2xl bg-[#040807]/80 border border-white/10">
                <p
                  className={`text-sm sm:text-base leading-snug break-words ${bioColorClass} ${bioFontStyle.extraClass}`}
                  style={{ fontFamily: bioFontStyle.fontFamily }}
                >
                  {player.bio}
                </p>
              </div>
            ) : (
              <div className="w-full p-3 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-emerald-200/45 italic">
                No approved bio yet
              </div>
            )}

            {/* Follow / Follow Back / Unfriend Controls */}
            {!isMe && (
              <div className="w-full flex items-center gap-2.5 pt-1">
                {isMutual ? (
                  <>
                    {onOpenInbox ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenInbox(player);
                        }}
                        className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold hover:brightness-110 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_6px_18px_rgba(16,185,129,0.28)]"
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>Open Inbox</span>
                      </button>
                    ) : (
                      <div className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/45 text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5">
                        <UserCheck className="w-4 h-4" />
                        <span>Friends</span>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(() => social.onUnfriend(player.uid))}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600/20 border border-red-500/45 text-red-300 text-xs font-bold hover:bg-red-600/35 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <UserMinus className="w-4 h-4" />
                      <span>{busy ? '...' : 'Unfriend'}</span>
                    </button>
                  </>
                ) : isFollowing ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction(() => social.onUnfollow(player.uid))}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl glass-subpanel border border-white/20 text-white text-xs font-bold hover:border-red-400/50 hover:text-red-300 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>{busy ? 'Updating...' : 'Following · Unfollow'}</span>
                  </button>
                ) : isFollower ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction(() => social.onFollow(player))}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold hover:brightness-110 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-[0_8px_22px_rgba(16,185,129,0.3)]"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{busy ? 'Connecting...' : 'Follow Back (Become Friends)'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction(() => social.onFollow(player))}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-[0_8px_22px_rgba(16,185,129,0.3)]"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{busy ? 'Sending...' : 'Follow / Add Friend'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl glass-subpanel text-center space-y-0.5">
              <div className="text-[11px] text-emerald-200/70 inline-flex items-center gap-1 justify-center">
                <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
                <span>Matches Played</span>
              </div>
              <div className="text-2xl font-extrabold text-white tabular-nums">
                {Math.max(0, Number(player.matchesPlayed || 0))}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl glass-subpanel text-center space-y-0.5">
              <div className="text-[11px] text-emerald-200/70 inline-flex items-center gap-1 justify-center">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                <span>Total Won</span>
              </div>
              <div className="text-2xl font-extrabold text-amber-300 tabular-nums">
                ৳{Math.round(Number(player.totalEarned || 0)).toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs px-3.5">
              <span className="text-emerald-200/70 inline-flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-emerald-400" />
                <span>Wins</span>
              </span>
              <span className="font-extrabold text-white tabular-nums">{player.wins || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs px-3.5">
              <span className="text-emerald-200/70 inline-flex items-center gap-1.5">
                <Skull className="w-3.5 h-3.5 text-rose-400" />
                <span>Kills</span>
              </span>
              <span className="font-extrabold text-white tabular-nums">{player.kills || 0}</span>
            </div>
          </div>

          {/* Running Joined Matches: only when another user views this profile */}
          {!isMe && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                <Gamepad2 className="w-4 h-4 text-emerald-400" />
                <span>Running Joined Matches</span>
              </div>
              <div className="flex items-center gap-1.5">
                {checkingMatches && (
                  <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
                )}
                <span className="text-[11px] font-bold text-emerald-300 tabular-nums">
                  {runningMatches.length}
                </span>
              </div>
            </div>

            {checkingMatches && runningMatches.length === 0 ? (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-center text-xs text-emerald-200/65 flex items-center justify-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                <span>রানিং ম্যাচ চেক করা হচ্ছে...</span>
              </div>
            ) : runningMatches.length === 0 ? (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-center text-xs text-emerald-200/55">
                এখনো কোনো রানিং ম্যাচে স্লট কেনা নেই।
              </div>
            ) : (
              <div className="space-y-2">
                {runningMatches.map((m) => {
                  const subMeta = SUB_MODE_META[resolveTournamentSubMode(m)];
                  const startMs = m.startsAtIso ? Date.parse(m.startsAtIso) : NaN;
                  const isLive = m.status === 'live' || (!Number.isNaN(startMs) && startMs <= nowMs);
                  const slotNumber = verifiedSlots[m.id] || 0;
                  const isCoinMatch = m.entryCurrency === 'coin';
                  const entryLabel = isCoinMatch
                    ? `${Math.max(0, Math.round(Number(m.entryCoinFee || 0)))} Coins`
                    : m.entryFee === 0
                      ? 'FREE'
                      : `৳${m.entryFee}`;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMatch(m.id);
                      }}
                      className="w-full p-3 rounded-xl glass-subpanel border border-emerald-500/25 hover:border-emerald-400/70 transition-all flex items-center justify-between gap-3 text-left cursor-pointer group"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                              isLive
                                ? 'bg-rose-500/25 text-rose-300 border border-rose-400/40'
                                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            }`}
                          >
                            {isLive ? 'LIVE' : 'UPCOMING'}
                          </span>
                          {slotNumber > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/35 text-[9px] font-extrabold text-cyan-200 tabular-nums shrink-0">
                              Slot #{slotNumber}
                            </span>
                          )}
                          <span className="text-xs font-bold text-white truncate group-hover:text-emerald-300 transition-colors">
                            {m.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-emerald-200/65 tabular-nums truncate">
                          {subMeta.label} · {m.mapName} · Entry {entryLabel} · Prize ৳{m.prizePool}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-emerald-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
