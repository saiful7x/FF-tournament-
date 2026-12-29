import { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Search,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatLastSeen, isPlayerOnline, UserProfile } from '../lib/types';
import { SocialActions } from './PlayerProfileModal';
import { VerifiedBadge } from './VerifiedBadge';

interface FriendsViewProps {
  profile: UserProfile;
  players: UserProfile[];
  social: SocialActions;
  unreadInviteCounts?: Record<string, number>;
  onOpenInbox: (player: UserProfile) => void;
  onSelectPlayer: (player: UserProfile) => void;
}

type FriendsTab = 'friends' | 'following' | 'followers' | 'search';

function MiniAvatar({
  photoURL,
  name,
  online,
}: {
  photoURL?: string;
  name: string;
  online: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoURL]);

  return (
    <div className="relative shrink-0">
      <div className="w-11 h-11 rounded-full overflow-hidden bg-[#101a16] border border-emerald-500/35 flex items-center justify-center">
        {photoURL && !imgFailed ? (
          <img
            src={photoURL}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <UserIcon className="w-5 h-5 text-emerald-400/80" />
        )}
      </div>
      <span
        title={online ? 'Online' : 'Offline'}
        className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#040807] ${
          online ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-slate-500'
        }`}
      />
    </div>
  );
}

export function FriendsView({
  profile,
  players,
  social,
  unreadInviteCounts,
  onOpenInbox,
  onSelectPlayer,
}: FriendsViewProps) {
  const [tab, setTab] = useState<FriendsTab>('friends');
  const [searchInput, setSearchInput] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const otherPlayers = useMemo(
    () => players.filter((p) => p.uid !== profile.uid),
    [players, profile.uid]
  );

  const mutualList = useMemo(
    () =>
      otherPlayers
        .filter((p) => social.mutualFriendSet.has(p.uid))
        .sort((a, b) => Number(isPlayerOnline(b.lastActiveAt, nowMs)) - Number(isPlayerOnline(a.lastActiveAt, nowMs))),
    [otherPlayers, social.mutualFriendSet, nowMs]
  );

  const followingList = useMemo(
    () =>
      otherPlayers
        .filter((p) => social.followingSet.has(p.uid))
        .sort((a, b) => Number(isPlayerOnline(b.lastActiveAt, nowMs)) - Number(isPlayerOnline(a.lastActiveAt, nowMs))),
    [otherPlayers, social.followingSet, nowMs]
  );

  const followersList = useMemo(
    () =>
      otherPlayers
        .filter((p) => social.followerSet.has(p.uid))
        .sort((a, b) => {
          const aNeedsBack = !social.followingSet.has(a.uid) ? 1 : 0;
          const bNeedsBack = !social.followingSet.has(b.uid) ? 1 : 0;
          if (aNeedsBack !== bNeedsBack) return bNeedsBack - aNeedsBack;
          return Number(isPlayerOnline(b.lastActiveAt, nowMs)) - Number(isPlayerOnline(a.lastActiveAt, nowMs));
        }),
    [otherPlayers, social.followerSet, social.followingSet, nowMs]
  );

  const pendingFollowBackCount = useMemo(
    () =>
      followersList.filter((p) => !social.followingSet.has(p.uid)).length,
    [followersList, social.followingSet]
  );

  const searchResults = useMemo(() => {
    const q = searchInput.trim().toLowerCase().replace(/^#/, '');
    if (!q) return otherPlayers.slice(0, 20);
    return otherPlayers
      .filter((p) => {
        const code = (p.playerCode || '').toLowerCase();
        const name = (p.displayName || '').toLowerCase();
        const ign = (p.ffIgn || '').toLowerCase();
        return code.includes(q) || name.includes(q) || ign.includes(q);
      })
      .slice(0, 30);
  }, [otherPlayers, searchInput]);

  const activeList =
    tab === 'friends'
      ? mutualList
      : tab === 'following'
        ? followingList
        : tab === 'followers'
          ? followersList
          : searchResults;

  const onlineFollowingCount = useMemo(
    () => followingList.filter((p) => isPlayerOnline(p.lastActiveAt, nowMs)).length,
    [followingList, nowMs]
  );

  const runAction = async (targetUid: string, fn: () => Promise<void>) => {
    if (busyUid) return;
    setBusyUid(targetUid);
    try {
      await fn();
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
            <Users className="w-6 h-6 text-emerald-400" />
            <span>Friends</span>
          </h1>
          <p className="text-xs text-emerald-200/70 mt-0.5">
            ID দিয়ে প্লেয়ার খুঁজুন, ফলো দিন ও মিউচুয়াল ফ্রেন্ড হয়ে ম্যাচে ইনভাইট পাঠান।
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs tabular-nums">
          <span className="px-3 py-1.5 rounded-xl glass-subpanel border border-emerald-500/30 text-emerald-300 font-bold inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>{onlineFollowingCount} Online</span>
          </span>
        </div>
      </div>

      {/* 4-Tab Bar */}
      <div className="grid grid-cols-4 gap-1.5 p-1.5 rounded-2xl glass-panel border border-emerald-500/20">
        {(
          [
            { key: 'friends', label: 'Friends', count: mutualList.length },
            { key: 'following', label: 'Following', count: followingList.length },
            { key: 'followers', label: 'Followers', count: pendingFollowBackCount > 0 ? pendingFollowBackCount : followersList.length, highlight: pendingFollowBackCount > 0 },
            { key: 'search', label: 'Search ID', count: 0 },
          ] as Array<{ key: FriendsTab; label: string; count: number; highlight?: boolean }>
        ).map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`min-h-[42px] px-1.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                active
                  ? 'bg-emerald-500 text-[#040807] shadow-[0_6px_18px_rgba(16,185,129,0.35)]'
                  : 'text-emerald-100/70 hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {item.key !== 'search' && (
                <span
                  className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums ${
                    active
                      ? 'bg-[#040807]/20 text-[#040807]'
                      : item.highlight
                        ? 'bg-rose-500 text-white'
                        : 'bg-white/10 text-emerald-200'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search Input (shown on Search ID tab) */}
      {tab === 'search' && (
        <div className="relative">
          <Search className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by Player ID (e.g. FF-123456), Name or FF IGN..."
            className="w-full pl-10 pr-4 py-3 rounded-2xl glass-panel border border-emerald-500/30 text-xs sm:text-sm text-white placeholder:text-emerald-200/45 focus:outline-none focus:border-emerald-400"
          />
        </div>
      )}

      {/* Player List */}
      {activeList.length === 0 ? (
        <div className="py-14 px-6 rounded-3xl glass-panel border border-emerald-500/20 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
            <Users className="w-6 h-6" />
          </div>
          <div className="text-sm font-bold text-white">
            {tab === 'friends'
              ? 'এখনো কোনো ফ্রেন্ড নেই'
              : tab === 'following'
                ? 'আপনি এখনো কাউকে ফলো দেননি'
                : tab === 'followers'
                  ? 'এখনো কোনো ফলোয়ার নেই'
                  : 'কোনো প্লেয়ার পাওয়া যায়নি'}
          </div>
          <p className="text-xs text-emerald-200/65 max-w-xs mx-auto leading-relaxed">
            {tab === 'friends'
              ? 'কাউকে ফলো দিন; সে Follow Back দিলেই আপনারা Friends হয়ে যাবেন!'
              : tab === 'search'
                ? 'সঠিক FF-XXXXXX আইডি বা প্লেয়ারের নাম লিখে খুঁজুন।'
                : 'Search ID ট্যাব, Leaderboard অথবা Match Slots থেকে প্লেয়ারদের ফলো করুন।'}
          </p>
          {tab !== 'search' && (
            <button
              type="button"
              onClick={() => setTab('search')}
              className="mt-2 min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Find Players</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {activeList.map((p) => {
            const online = isPlayerOnline(p.lastActiveAt, nowMs);
            const lastSeenLabel = formatLastSeen(p.lastActiveAt, nowMs);
            const isFollowing = social.followingSet.has(p.uid);
            const isFollower = social.followerSet.has(p.uid);
            const isMutual = social.mutualFriendSet.has(p.uid);
            const isBusy = busyUid === p.uid;
            const unreadCount = unreadInviteCounts?.[p.uid] || 0;

            return (
              <div
                key={p.uid}
                className={`p-3.5 rounded-2xl glass-panel border transition-colors flex items-center justify-between gap-2.5 ${
                  unreadCount > 0
                    ? 'border-cyan-400/55 shadow-[0_0_20px_rgba(34,211,238,0.12)]'
                    : 'border-emerald-500/20 hover:border-emerald-400/45'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenInbox(p)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <MiniAvatar photoURL={p.photoURL} name={p.displayName} online={online} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-extrabold text-white truncate">
                        {p.displayName}
                      </span>
                      <VerifiedBadge
                        isVerified={p.isVerified}
                        verifiedType={p.verifiedType}
                        size="sm"
                      />
                      {unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0 tabular-nums">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                      {isMutual && unreadCount === 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-extrabold shrink-0">
                          Friend
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-emerald-200/70 tabular-nums">
                      <span>{p.playerCode}</span>
                      <span className={online ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                        • {lastSeenLabel}
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectPlayer(p)}
                    aria-label={`View ${p.displayName}'s profile`}
                    title="View Profile"
                    className="min-h-[38px] min-w-[38px] rounded-xl glass-subpanel border border-white/15 text-emerald-200 hover:text-white hover:border-emerald-400/50 transition-colors flex items-center justify-center cursor-pointer"
                  >
                    <UserIcon className="w-3.5 h-3.5" />
                  </button>
                  {isMutual ? (
                    <button
                      type="button"
                      onClick={() => onOpenInbox(p)}
                      aria-label={`Open inbox with ${p.displayName}`}
                      title="Open Inbox"
                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 text-[11px] font-bold hover:bg-cyan-500/25 transition-colors inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Inbox</span>
                    </button>
                  ) : isFollowing ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runAction(p.uid, () => social.onUnfollow(p.uid))}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl glass-subpanel border border-white/15 text-emerald-100 text-[11px] font-bold hover:border-red-400/50 hover:text-red-300 transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{isBusy ? '...' : 'Following'}</span>
                    </button>
                  ) : isFollower ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runAction(p.uid, () => social.onFollow(p))}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-[11px] font-extrabold hover:brightness-110 transition-all inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{isBusy ? '...' : 'Follow Back'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runAction(p.uid, () => social.onFollow(p))}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500 text-[#040807] text-[11px] font-extrabold hover:bg-emerald-400 transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{isBusy ? '...' : 'Follow'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
