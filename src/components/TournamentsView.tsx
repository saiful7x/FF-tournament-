import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  DoorOpen,
  Gamepad2,
  Headphones,
  Lock,
  Map as MapIcon,
  MessageSquare,
  Play,
  Plus,
  Rocket,
  ScrollText,
  ShieldAlert,
  Send,
  Skull,
  Trophy,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { pushNavHistory, useBackHandler } from '../lib/backNavigation';
import { MatchChatModal } from './MatchChatModal';
import { SocialActions } from './PlayerProfileModal';
import { AvatarFrameWrap, CoinIcon, VerifiedBadge } from './VerifiedBadge';
import { playSound } from '../lib/sound';
import { diagnoseUserProfile } from '../lib/rulesDiag';
import {
  auth,
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  ARENA_CATEGORIES,
  AppConfig,
  ArenaCategoryId,
  DEFAULT_APP_CONFIG,
  FriendInvite,
  getTournamentMatchNumber,
  isPlayerOnline,
  normalizeExternalTelegramUrl,
  Registration,
  resolveTournamentSubMode,
  sanitizeDisplayImageUrl,
  SlotBooking,
  SUB_MODE_META,
  Tournament,
  TournamentMode,
  TournamentRoomSecret,
  TournamentSubMode,
  UserProfile,
} from '../lib/types';

export interface ArenaNavState {
  viewLevel: 'home' | 'subcategory' | 'matches';
  selectedCategoryId: ArenaCategoryId | null;
  selectedSubMode: TournamentSubMode | null;
}

interface TournamentsViewProps {
  profile: UserProfile;
  players: UserProfile[];
  tournaments: Tournament[];
  appConfig: AppConfig;
  isAdmin: boolean;
  arenaNav?: ArenaNavState;
  onChangeArenaNav?: (next: ArenaNavState) => void;
  onNavigateDeposit: () => void;
  onNavigateProfile?: () => void;
  social?: SocialActions;
  sentInvites?: FriendInvite[];
  onSelectPlayer?: (player: UserProfile) => void;
  openMatchRequest?: { tournamentId: string; nonce: number } | null;
  onClearOpenMatchRequest?: () => void;
}

type ArenaViewLevel = 'home' | 'subcategory' | 'matches';

type ActiveModalState =
  | null
  | { type: 'slots' | 'room' | 'prizes' | 'join' | 'results' | 'rules' | 'chat'; tournamentId: string };

function useNowTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function formatCountdown(startsAtIso: string | undefined, nowMs: number): string {
  if (!startsAtIso) return 'Starting Soon';
  const target = Date.parse(startsAtIso);
  if (Number.isNaN(target)) return 'Starting Soon';
  const diff = target - nowMs;
  if (diff <= 0) return 'Match Started · Live';
  const totalSec = Math.floor(diff / 1000);
  const totalHours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(totalHours)} Hr ${pad(mins)} Min ${pad(secs)} Sec`;
}

function formatMatchStartTime(startsAtIso?: string, scheduledAt?: string): string {
  if (startsAtIso) {
    const ms = Date.parse(startsAtIso);
    if (!Number.isNaN(ms)) {
      const target = new Date(ms);
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startOfTarget = new Date(
        target.getFullYear(),
        target.getMonth(),
        target.getDate()
      ).getTime();
      const dayDiff = Math.round((startOfTarget - startOfToday) / 86_400_000);
      const timeStr = target.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      if (dayDiff === 0) return `Today · ${timeStr}`;
      if (dayDiff === 1) return `Tomorrow · ${timeStr}`;
      const dateStr = target.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
      });
      return `${dateStr} · ${timeStr}`;
    }
  }
  const fallback = (scheduledAt || '').trim();
  return fallback && fallback.toLowerCase() !== 'countdown match'
    ? fallback
    : 'Starting Soon';
}

function hasMatchStarted(t: Tournament, nowMs: number): boolean {
  if (t.status !== 'upcoming') return true;
  if (t.startsAtIso) {
    const target = Date.parse(t.startsAtIso);
    if (!Number.isNaN(target) && target <= nowMs) return true;
  }
  return false;
}

export function TournamentsView({
  profile,
  players,
  tournaments,
  appConfig,
  isAdmin,
  arenaNav,
  onChangeArenaNav,
  onNavigateDeposit,
  onNavigateProfile,
  social,
  sentInvites = [],
  onSelectPlayer,
  openMatchRequest,
  onClearOpenMatchRequest,
}: TournamentsViewProps) {
  const [localArenaNav, setLocalArenaNav] = useState<ArenaNavState>({
    viewLevel: 'home',
    selectedCategoryId: null,
    selectedSubMode: null,
  });
  const activeNav = arenaNav ?? localArenaNav;
  const setArenaNav = onChangeArenaNav ?? setLocalArenaNav;
  const { viewLevel, selectedCategoryId, selectedSubMode } = activeNav;

  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'live' | 'free'>('all');
  const [activeModal, setActiveModal] = useState<ActiveModalState>(null);
  const [tutorialModalOpen, setTutorialModalOpen] = useState(false);

  const openModal = (next: ActiveModalState) => {
    if (next) {
      pushNavHistory(`arena/${next.type}/${next.tournamentId.slice(0, 12)}`);
    }
    setActiveModal(next);
  };

  const [bannerIndex, setBannerIndex] = useState(0);
  const [failedBannerIndexes, setFailedBannerIndexes] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [myJoinedMap, setMyJoinedMap] = useState<Record<string, boolean>>({});

  const nowMs = useNowTick();

  const disabledSet = useMemo(
    () => new Set(appConfig.disabledSubModes || []),
    [appConfig.disabledSubModes]
  );

  // Banner slides resolved cleanly from appConfig
  const defaultBanner =
    DEFAULT_APP_CONFIG.arenaBannerImage || './src/assets/images/arena_promo_banner_1795958957588.jpg';
  const bannerSlides = useMemo(() => {
    const rawList =
      Array.isArray(appConfig.arenaBannerImages) && appConfig.arenaBannerImages.length > 0
        ? appConfig.arenaBannerImages
        : [appConfig.arenaBannerImage || defaultBanner];
    const clean = rawList
      .map((u) => sanitizeDisplayImageUrl(u, ''))
      .filter(Boolean);
    return clean.length > 0 ? clean : [defaultBanner];
  }, [appConfig.arenaBannerImages, appConfig.arenaBannerImage, defaultBanner]);

  useEffect(() => {
    setBannerIndex(0);
    setFailedBannerIndexes({});
  }, [bannerSlides.length, appConfig.arenaBannerImage]);

  useEffect(() => {
    if (bannerSlides.length <= 1) return;
    const id = window.setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % bannerSlides.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [bannerSlides.length]);

  // Quick track which active tournaments current user has joined (for button state on Match List cards)
  useEffect(() => {
    const activeTournaments = tournaments.filter(
      (t) => t.status === 'upcoming' || t.status === 'live'
    );
    if (activeTournaments.length === 0) {
      setMyJoinedMap({});
      return;
    }
    const unsubs = activeTournaments.map((t) =>
      onSnapshot(
        doc(db, 'tournaments', t.id, 'registrations', profile.uid),
        (snap) => {
          setMyJoinedMap((prev) => {
            const exists = snap.exists();
            if (prev[t.id] === exists) return prev;
            return { ...prev, [t.id]: exists };
          });
        },
        () => {}
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [tournaments, profile.uid]);

  // Open a specific match modal when jumped from PlayerProfileModal or NotificationsDrawer
  useEffect(() => {
    if (!openMatchRequest) return;
    const target = tournaments.find((t) => t.id === openMatchRequest.tournamentId);
    if (!target) {
      onClearOpenMatchRequest?.();
      return;
    }
    const alreadyJoined = Boolean(myJoinedMap[target.id]);
    const isOpen =
      !hasMatchStarted(target, nowMs) && target.joinedCount < target.maxSlots;
    const modalType: 'room' | 'join' | 'slots' = alreadyJoined
      ? 'room'
      : isOpen
        ? 'join'
        : 'slots';
    pushNavHistory(`arena/${modalType}/${target.id.slice(0, 12)}`);
    setActiveModal({ type: modalType, tournamentId: target.id });
    onClearOpenMatchRequest?.();
  }, [openMatchRequest, tournaments, myJoinedMap, nowMs, onClearOpenMatchRequest]);

  // Counts per subMode and category from active Firestore tournaments only (completed/cancelled hidden)
  const liveCountBySubMode = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of tournaments) {
      if (t.status !== 'upcoming' && t.status !== 'live') continue;
      const sm = resolveTournamentSubMode(t);
      counts[sm] = (counts[sm] || 0) + 1;
    }
    return counts;
  }, [tournaments]);

  const totalCountBySubMode = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of tournaments) {
      if (t.status !== 'upcoming' && t.status !== 'live') continue;
      const sm = resolveTournamentSubMode(t);
      counts[sm] = (counts[sm] || 0) + 1;
    }
    return counts;
  }, [tournaments]);

  const getCategoryMatchCount = (catId: ArenaCategoryId): number => {
    const cat = ARENA_CATEGORIES.find((c) => c.id === catId);
    if (!cat) return 0;
    const enabledSubModes = cat.subModes.filter((sm) => !disabledSet.has(sm));
    const liveSum = enabledSubModes.reduce((acc, sm) => acc + (liveCountBySubMode[sm] || 0), 0);
    if (liveSum > 0) return liveSum;
    return enabledSubModes.reduce((acc, sm) => acc + (totalCountBySubMode[sm] || 0), 0);
  };

  const getSubModeMatchCount = (sm: TournamentSubMode): number => {
    const live = liveCountBySubMode[sm] || 0;
    return live > 0 ? live : totalCountBySubMode[sm] || 0;
  };

  const visibleCategories = useMemo(
    () =>
      ARENA_CATEGORIES.filter((cat) => {
        if (disabledSet.has(cat.id)) return false;
        return cat.subModes.some((sm) => !disabledSet.has(sm));
      }),
    [disabledSet]
  );

  const selectedCategory = useMemo(
    () => ARENA_CATEGORIES.find((c) => c.id === selectedCategoryId) || null,
    [selectedCategoryId]
  );

  const visibleSubModes = useMemo(() => {
    if (!selectedCategory) return [];
    return selectedCategory.subModes
      .filter((sm) => !disabledSet.has(sm))
      .map((sm) => SUB_MODE_META[sm]);
  }, [selectedCategory, disabledSet]);

  const filteredMatches = useMemo(() => {
    return tournaments.filter((t) => {
      if (t.status !== 'upcoming' && t.status !== 'live') return false;
      const sm = resolveTournamentSubMode(t);
      if (selectedSubMode && sm !== selectedSubMode) return false;
      const started = hasMatchStarted(t, nowMs);
      if (statusFilter === 'upcoming' && started) return false;
      if (statusFilter === 'live' && !started) return false;
      if (statusFilter === 'free' && (t.entryCurrency === 'coin' || t.entryFee > 0)) return false;
      return true;
    });
  }, [tournaments, selectedSubMode, statusFilter, nowMs]);

  const activeModalTournament = useMemo(() => {
    if (!activeModal) return null;
    return tournaments.find((t) => t.id === activeModal.tournamentId) || null;
  }, [activeModal, tournaments]);

  const supportHref = normalizeExternalTelegramUrl(appConfig.supportTelegram);
  const tutorialHref = normalizeExternalTelegramUrl(appConfig.tutorialUrl) ||
    (appConfig.tutorialUrl && /^https?:\/\//i.test(appConfig.tutorialUrl.trim())
      ? appConfig.tutorialUrl.trim()
      : null);

  const handleCopyPlayerId = async () => {
    try {
      await navigator.clipboard.writeText(profile.playerCode);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSeedStarterMatches = async () => {
    if (!isAdmin || seeding) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      const now = Date.now();
      const starters: Array<{
        title: string;
        mode: TournamentMode;
        subMode: TournamentSubMode;
        pov: 'TPP' | 'FPP';
        matchNumber: string;
        mapName: string;
        imageUrl: string;
        entryFee: number;
        prizePool: number;
        perKillPrize: number;
        prize1st: string;
        prize2nd: string;
        prize3rd: string;
        prize4th: string;
        prize5th: string;
        maxSlots: number;
        scheduledAt: string;
        startsAtIso: string;
        rulesText: string;
      }> = [
        {
          title: 'BR Solo Survival Clash ·Bermuda',
          mode: 'br_solo',
          subMode: 'br_solo',
          pov: 'TPP',
          matchNumber: '143531',
          mapName: 'Bermuda',
          imageUrl: SUB_MODE_META.br_solo.imageUrl,
          entryFee: 20,
          prizePool: 800,
          perKillPrize: 10,
          prize1st: '৳90',
          prize2nd: '৳70',
          prize3rd: '৳40',
          prize4th: '৳30',
          prize5th: '৳20',
          maxSlots: 48,
          scheduledAt: 'Today · 07:30 PM',
          startsAtIso: new Date(now + 90 * 60 * 1000).toISOString(),
          rulesText:
            '⚠️ Follow All Fair Play Rules:\n🚫 Double Vector & Charge Buster Not Allowed\n🚫 Vehicle Not Allowed\n✔️ Level 40+ Free Fire ID Required\n🚫 No hacks, scripts, or teaming.',
        },
        {
          title: 'Duo Time | Normal | ম্যাচ এ জয়েন করার আগে রুলস পরে নেন',
          mode: 'br_duo',
          subMode: 'br_duo',
          pov: 'TPP',
          matchNumber: '143533',
          mapName: 'Bermuda',
          imageUrl: SUB_MODE_META.br_duo.imageUrl,
          entryFee: 20,
          prizePool: 800,
          perKillPrize: 10,
          prize1st: '৳90',
          prize2nd: '৳70',
          prize3rd: '৳40',
          prize4th: '৳30',
          prize5th: '৳20',
          maxSlots: 48,
          scheduledAt: 'Today · 08:30 PM',
          startsAtIso: new Date(now + 150 * 60 * 1000).toISOString(),
          rulesText:
            '⚠️ BR Duo Match Rules & Conditions:\n🚫 Double Vector & Charge Buster Not Allowed\n✔️ M590 Gun Allow\n🚫 Vehicle Not Allowed\n🚫 All Sniper Not Allowed\n⚠️ ৫০ লেভেলের কম ID দিয়ে জয়েন করলে কিক দেওয়া হবে।',
        },
        {
          title: 'Clash Squad 4v4 Rush Cup',
          mode: 'cs',
          subMode: 'cs_4v4',
          pov: 'TPP',
          matchNumber: '204112',
          mapName: 'Kalahari',
          imageUrl: SUB_MODE_META.cs_4v4.imageUrl,
          entryFee: 100,
          prizePool: 360,
          perKillPrize: 0,
          prize1st: '৳360',
          prize2nd: '৳0',
          prize3rd: '৳0',
          prize4th: '৳0',
          prize5th: '৳0',
          maxSlots: 8,
          scheduledAt: 'Today · 09:30 PM',
          startsAtIso: new Date(now + 210 * 60 * 1000).toISOString(),
          rulesText:
            '⚠️ Clash Squad 4v4 Rules:\n🚫 No Grenade / Flashbang\n✔️ Unlimited Ammo Room\n🚫 No PC / Emulator.',
        },
        {
          title: 'Iron Cage 1v1 Lone Wolf',
          mode: 'lone_wolf',
          subMode: 'lw_1v1',
          pov: 'TPP',
          matchNumber: '309821',
          mapName: 'Iron Cage',
          imageUrl: SUB_MODE_META.lw_1v1.imageUrl,
          entryFee: 50,
          prizePool: 90,
          perKillPrize: 0,
          prize1st: '৳90',
          prize2nd: '৳0',
          prize3rd: '৳0',
          prize4th: '৳0',
          prize5th: '৳0',
          maxSlots: 2,
          scheduledAt: 'Today · 10:00 PM',
          startsAtIso: new Date(now + 240 * 60 * 1000).toISOString(),
          rulesText:
            '⚠️ Lone Wolf 1v1 Rules:\n✔️ First to 5 rounds wins full prize\n🚫 No rooftop camping.',
        },
      ];

      for (const item of starters) {
        const id = generateSafeId('match');
        batch.set(doc(db, 'tournaments', id), {
          id,
          ...item,
          joinedCount: 0,
          status: 'upcoming',
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'tournaments', id, 'secrets', 'room'), {
          roomId: '',
          roomPassword: '',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'tournaments/seed');
    } finally {
      setSeeding(false);
    }
  };

  const openCategory = (catId: ArenaCategoryId) => {
    const cat = ARENA_CATEGORIES.find((c) => c.id === catId);
    if (!cat) return;
    if (cat.directSubMode) {
      pushNavHistory(`arena/${cat.id}/${cat.directSubMode}`);
      setStatusFilter('all');
      setArenaNav({
        viewLevel: 'matches',
        selectedCategoryId: cat.id,
        selectedSubMode: cat.directSubMode,
      });
      return;
    }
    pushNavHistory(`arena/${cat.id}`);
    setArenaNav({
      viewLevel: 'subcategory',
      selectedCategoryId: cat.id,
      selectedSubMode: null,
    });
  };

  const openSubMode = (subMode: TournamentSubMode) => {
    pushNavHistory(`arena/${selectedCategoryId || 'cat'}/${subMode}`);
    setStatusFilter('all');
    setArenaNav({
      viewLevel: 'matches',
      selectedCategoryId,
      selectedSubMode: subMode,
    });
  };

  const handleBack = () => {
    if (viewLevel === 'matches') {
      if (selectedCategory?.directSubMode) {
        setArenaNav({
          viewLevel: 'home',
          selectedCategoryId: null,
          selectedSubMode: null,
        });
      } else {
        setArenaNav({
          viewLevel: 'subcategory',
          selectedCategoryId,
          selectedSubMode: null,
        });
      }
      return;
    }
    if (viewLevel === 'subcategory') {
      setArenaNav({
        viewLevel: 'home',
        selectedCategoryId: null,
        selectedSubMode: null,
      });
    }
  };

  useBackHandler(viewLevel === 'matches' || viewLevel === 'subcategory', handleBack, 20);
  useBackHandler(tutorialModalOpen, () => setTutorialModalOpen(false), 45);

  const currentSlideSrc = failedBannerIndexes[bannerIndex]
    ? defaultBanner
    : bannerSlides[bannerIndex] || defaultBanner;

  const avatarInitials = (profile.displayName || 'OP')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="space-y-4">
      {/* ======================= VIEW LEVEL 1: ARENA HOME ======================= */}
      {viewLevel === 'home' && (
        <div className="space-y-4">
          {/* 1. Compact Profile Bar (Matches Screenshot 19-19-38-091) */}
          <div className="rounded-2xl glass-panel border border-emerald-500/30 p-3 sm:p-4 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onNavigateProfile?.()}
                className="shrink-0 cursor-pointer flex items-center justify-center"
                aria-label="Open player profile"
              >
                <AvatarFrameWrap frameId={profile.equippedFrame} size="sm">
                  {profile.photoURL ? (
                    <img
                      src={profile.photoURL}
                      alt={profile.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-bold text-white">{avatarInitials}</span>
                  )}
                </AvatarFrameWrap>
              </button>

              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200/65 leading-tight">
                  WELCOME BACK,
                </div>
                <div className="flex items-center gap-1 min-w-0">
                  <span className="text-xs sm:text-sm font-extrabold text-white tracking-tight truncate tabular-nums">
                    FF ID: #{profile.playerCode}
                  </span>
                  <VerifiedBadge
                    isVerified={profile.isVerified}
                    verifiedType={profile.verifiedType}
                    size="sm"
                  />
                  <button
                    type="button"
                    onClick={handleCopyPlayerId}
                    className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded-md text-emerald-200/75 hover:text-emerald-300 hover:bg-emerald-500/15 transition-colors cursor-pointer shrink-0"
                    aria-label="Copy Player ID"
                    title="Copy Player ID"
                  >
                    {copiedId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <div className="text-[11px] text-emerald-100/75 truncate leading-tight">{profile.displayName}</div>
              </div>
            </div>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={onNavigateDeposit}
                className="min-h-[38px] px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/45 hover:bg-emerald-500/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.2)] whitespace-nowrap"
              >
                <Wallet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-white tabular-nums">
                  + Add Money
                </span>
              </button>
            </div>
          </div>

          {/* 2. Pure Banner Photo Carousel + Dots (Toggleable from Admin) */}
          {appConfig.arenaBannerEnabled !== false && (
            <div className="space-y-2.5">
              <div className="relative rounded-2xl overflow-hidden border border-emerald-500/35 bg-[#040807] shadow-[0_14px_40px_rgba(0,0,0,0.65)]">
                <div className="relative h-44 sm:h-56 lg:h-64 w-full overflow-hidden">
                  <img
                    src={currentSlideSrc}
                    alt="FF TOUR Banner"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedBannerIndexes((prev) => ({ ...prev, [bannerIndex]: true }))
                    }
                    className="w-full h-full object-cover transition-opacity duration-500"
                  />
                </div>
              </div>

              {bannerSlides.length > 1 && (
                <div className="flex items-center justify-center gap-1.5">
                  {bannerSlides.map((_, idx) => {
                    const active = idx === bannerIndex;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setBannerIndex(idx)}
                        aria-label={`View banner slide ${idx + 1}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          active
                            ? 'w-6 bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.8)]'
                            : 'w-2 bg-white/25 hover:bg-white/50'
                        }`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 3. Customer Support Card ("Need any Help? · Customer Support · Contact >") */}
          {appConfig.supportCardEnabled !== false && (
            <div className="rounded-2xl glass-panel border border-emerald-500/35 p-3.5 sm:p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                  <Headphones className="w-5 h-5 text-emerald-400" />
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#040807]"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-bold text-white truncate">
                    Need any Help?
                  </div>
                  <div className="text-xs text-emerald-300 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                    <span>Customer Support</span>
                  </div>
                </div>
              </div>

              {supportHref ? (
                <a
                  href={supportHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 py-2 rounded-full bg-emerald-500 text-[#040807] font-bold text-xs sm:text-sm hover:bg-emerald-400 transition-colors inline-flex items-center gap-1 shrink-0 shadow-[0_6px_20px_rgba(16,185,129,0.35)]"
                >
                  <span>Contact</span>
                  <ChevronRight className="w-4 h-4" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateProfile?.()}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-emerald-500 text-[#040807] font-bold text-xs sm:text-sm hover:bg-emerald-400 transition-colors inline-flex items-center gap-1 shrink-0 shadow-[0_6px_20px_rgba(16,185,129,0.35)] cursor-pointer"
                >
                  <span>Contact</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* 4. Category Match Cards Stack (Responsive: 1-col mobile, 2-col desktop) */}
          {visibleCategories.length === 0 ? (
            <div className="rounded-2xl glass-panel border border-emerald-500/25 p-8 text-center space-y-2">
              <div className="text-sm font-bold text-white">All Match Categories Paused</div>
              <p className="text-xs text-emerald-200/70">
                Administrators have temporarily turned off match categories. Check back shortly.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {visibleCategories.map((cat) => {
                const count = getCategoryMatchCount(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => openCategory(cat.id)}
                    className="w-full text-left rounded-2xl glass-panel border border-emerald-500/40 hover:border-emerald-400 p-3 flex items-center gap-3.5 transition-all cursor-pointer group active:scale-[0.99] shadow-[0_6px_26px_rgba(0,0,0,0.45)]"
                  >
                    <div className="w-28 sm:w-32 h-20 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-[#040807]">
                      <img
                        src={cat.imageUrl}
                        alt={cat.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                        {cat.title}
                      </div>
                      <div className="text-xs text-emerald-100/70 truncate mt-0.5">
                        {cat.subtitle}
                      </div>
                      <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        <span>
                          {count} {count === 1 ? 'Match' : 'Matches'} Live
                        </span>
                      </div>
                    </div>

                    <ChevronRight className="w-5 h-5 text-emerald-200/70 group-hover:text-emerald-300 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Optional Admin Quick Seed when Firestore has 0 matches */}
          {isAdmin && tournaments.length === 0 && (
            <div className="rounded-2xl glass-panel border border-emerald-500/30 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-white">No Live Matches in Database Yet</div>
                <div className="text-xs text-emerald-200/70 mt-0.5">
                  Create your own in the Admin Panel or seed 4 starter tournaments now.
                </div>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedStarterMatches}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold hover:bg-emerald-400 transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>{seeding ? 'Seeding...' : 'Seed 4 Starter Matches'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== VIEW LEVEL 2: SUB-CATEGORY PICKER ==================== */}
      {viewLevel === 'subcategory' && selectedCategory && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 pb-1">
            <button
              type="button"
              onClick={handleBack}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl glass-panel border border-emerald-500/30 text-white hover:border-emerald-400 transition-colors cursor-pointer"
              aria-label="Back to Arena categories"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-base sm:text-lg font-extrabold text-white tracking-wide uppercase">
              {selectedCategory.title}
            </h2>
            <div className="w-[44px]" aria-hidden="true" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {visibleSubModes.map((sub) => {
              const count = getSubModeMatchCount(sub.id);
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => openSubMode(sub.id)}
                  className="w-full text-left rounded-2xl glass-panel border border-emerald-500/40 hover:border-emerald-400 p-3 flex items-center gap-3.5 transition-all cursor-pointer group active:scale-[0.99]"
                >
                  <div className="relative w-28 sm:w-32 h-20 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-[#040807]">
                    <img
                      src={sub.imageUrl}
                      alt={sub.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute bottom-1 left-1 right-1 text-center py-0.5 rounded keep-dark-overlay text-[10px] font-extrabold text-amber-300 tracking-wide">
                      {sub.badgeText}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="text-base sm:text-lg font-extrabold text-white truncate">
                      {sub.label}
                    </div>
                    <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      <span>
                        {count} {count === 1 ? 'Match' : 'Matches'} Live
                      </span>
                    </div>
                  </div>

                  <ChevronRight className="w-5 h-5 text-emerald-200/70 group-hover:text-emerald-300 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== VIEW LEVEL 3: MATCH LIST VIEW ==================== */}
      {viewLevel === 'matches' && selectedSubMode && (
        <div className="space-y-4">
          {/* Top Bar: Back + Sub-Mode Label + Tutorial Pill */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBack}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl glass-panel border border-emerald-500/30 text-white hover:border-emerald-400 transition-colors cursor-pointer shrink-0"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-extrabold text-white truncate">
                  {SUB_MODE_META[selectedSubMode].label}
                </h2>
                <div className="text-[11px] text-emerald-200/65 tabular-nums">
                  {filteredMatches.length} Tournament{filteredMatches.length === 1 ? '' : 's'}
                </div>
              </div>
            </div>

            {appConfig.tutorialEnabled !== false &&
              (tutorialHref ? (
                <a
                  href={tutorialHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3.5 py-1.5 rounded-full glass-panel border border-emerald-500/40 text-xs font-bold text-white hover:border-emerald-400 transition-colors inline-flex items-center gap-1.5 shrink-0"
                >
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-[#040807] flex items-center justify-center">
                    <Play className="w-3 h-3 fill-current" />
                  </span>
                  <span>Tutorial</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    pushNavHistory('arena/tutorial');
                    setTutorialModalOpen(true);
                  }}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-full glass-panel border border-emerald-500/40 text-xs font-bold text-white hover:border-emerald-400 transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-[#040807] flex items-center justify-center">
                    <Play className="w-3 h-3 fill-current" />
                  </span>
                  <span>Tutorial</span>
                </button>
              ))}
          </div>

          {/* Status Filter Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'free', label: 'Free Match' },
                { id: 'upcoming', label: 'Upcoming' },
                { id: 'live', label: 'Live' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === st.id
                    ? 'bg-emerald-500 text-[#040807] border-emerald-400'
                    : 'glass-subpanel border-emerald-500/25 text-emerald-100/75 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Match Cards Grid */}
          {filteredMatches.length === 0 ? (
            <div className="rounded-2xl glass-panel border border-emerald-500/25 p-10 text-center space-y-2">
              <Gamepad2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <div className="text-sm font-bold text-white">No Live or Upcoming Matches Here</div>
              <p className="text-xs text-emerald-200/70 max-w-md mx-auto">
                Admins can schedule new matches for{' '}
                <span className="text-emerald-300 font-semibold">
                  {SUB_MODE_META[selectedSubMode].label}
                </span>{' '}
                inside Admin Panel → Add Matches.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredMatches.map((t) => {
                const subMeta = SUB_MODE_META[resolveTournamentSubMode(t)];
                const matchNumber = getTournamentMatchNumber(t);
                const countdownText = formatCountdown(t.startsAtIso, nowMs);
                const startTimeText = formatMatchStartTime(t.startsAtIso, t.scheduledAt);
                const fillPct = Math.min(100, Math.round((t.joinedCount / Math.max(1, t.maxSlots)) * 100));
                const isJoined = Boolean(myJoinedMap[t.id]);
                const isFull = t.joinedCount >= t.maxSlots;
                const isMatchStarted = hasMatchStarted(t, nowMs);
                const isCoinMatch = t.entryCurrency === 'coin';
                const coinFee = Math.max(0, Math.round(Number(t.entryCoinFee || 0)));
                const isFreeMatch = !isCoinMatch && Math.max(0, Number(t.entryFee || 0)) === 0;
                const thumbSrc = sanitizeDisplayImageUrl(t.imageUrl, subMeta.imageUrl);

                return (
                  <div
                    key={t.id}
                    className="relative rounded-2xl glass-panel border border-emerald-500/40 overflow-hidden flex flex-col justify-between shadow-[0_12px_36px_rgba(0,0,0,0.55)]"
                  >
                    {/* Top-right #matchNumber Ribbon */}
                    <div className="absolute top-0 right-0 z-10 px-3 py-1 rounded-bl-xl bg-emerald-500 text-[#040807] text-xs font-extrabold tabular-nums shadow">
                      {matchNumber}
                    </div>

                    <div className="p-4 pt-5 space-y-4">
                      {/* Header Row: Emblem + Title + Scheduled Start Time */}
                      <div className="flex items-start gap-3 pr-16">
                        <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-emerald-500/35 shrink-0 bg-[#040807]">
                          <img
                            src={thumbSrc}
                            alt={t.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <h3 className="text-sm sm:text-base font-bold text-white leading-snug line-clamp-3">
                            {t.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-semibold tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {isMatchStarted && countdownText === 'Match Started · Live'
                                  ? `${startTimeText} · Live`
                                  : `Time: ${startTimeText}`}
                              </span>
                            </span>
                            {isFreeMatch && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-extrabold text-emerald-300 tracking-wide">
                                FREE ENTRY
                              </span>
                            )}
                            {isCoinMatch && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400/55 text-[10px] font-extrabold text-amber-300 tracking-wide">
                                <CoinIcon className="w-3 h-3" />
                                {coinFee} COINS
                              </span>
                            )}
                            {(t.coinsPerKill ?? 1) > 0 && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-[10px] font-bold text-amber-300">
                                <CoinIcon className="w-3 h-3" />
                                +{t.coinsPerKill ?? 1}/Kill
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 3x2 Mini Info Grid: PRIZE, TYPE, FEE, KILL, MAP, RULES */}
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#040807]/80 border border-white/10 flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-amber-500/15 flex items-center justify-center shrink-0">
                            <Trophy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8px] sm:text-[9px] uppercase text-white/55 font-semibold leading-tight">
                              PRIZE
                            </div>
                            <div className="text-[11px] sm:text-xs font-extrabold text-amber-300 tabular-nums leading-tight whitespace-nowrap">
                              {t.prizePool} TK
                            </div>
                          </div>
                        </div>

                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#040807]/80 border border-white/10 flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-sky-500/15 flex items-center justify-center shrink-0">
                            <UserIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8px] sm:text-[9px] uppercase text-white/55 font-semibold leading-tight">
                              TYPE
                            </div>
                            <div className="text-[11px] sm:text-xs font-extrabold text-white leading-tight truncate">
                              {subMeta.typeLabel}
                            </div>
                          </div>
                        </div>

                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#040807]/80 border border-white/10 flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-emerald-500/15 flex items-center justify-center shrink-0">
                            <Coins className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8px] sm:text-[9px] uppercase text-white/55 font-semibold leading-tight">
                              FEE
                            </div>
                            <div className={`text-[11px] sm:text-xs font-extrabold tabular-nums leading-tight whitespace-nowrap ${isFreeMatch ? 'text-emerald-300' : isCoinMatch ? 'text-amber-300' : 'text-white'}`}>
                              {isCoinMatch ? `${coinFee} COINS` : isFreeMatch ? 'FREE' : `${t.entryFee} TK`}
                            </div>
                          </div>
                        </div>

                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#040807]/80 border border-white/10 flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-rose-500/15 flex items-center justify-center shrink-0">
                            <Skull className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-rose-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8px] sm:text-[9px] uppercase text-white/55 font-semibold leading-tight">
                              KILL
                            </div>
                            <div className="text-[11px] sm:text-xs font-extrabold text-white tabular-nums leading-tight whitespace-nowrap">
                              {t.perKillPrize} TK
                            </div>
                          </div>
                        </div>

                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#040807]/80 border border-white/10 flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-cyan-500/15 flex items-center justify-center shrink-0">
                            <MapIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-cyan-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8px] sm:text-[9px] uppercase text-white/55 font-semibold leading-tight">
                              MAP
                            </div>
                            <div className="text-[11px] sm:text-xs font-extrabold text-white leading-tight truncate">
                              {t.mapName}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openModal({ type: 'rules', tournamentId: t.id })}
                          aria-label={`View rules for ${t.title}`}
                          className="p-2 sm:p-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/35 hover:border-amber-300/70 flex items-center gap-1.5 sm:gap-2 min-w-0 text-left transition-colors cursor-pointer"
                        >
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-amber-500/20 flex items-center justify-center shrink-0">
                            <ScrollText className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-300" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8px] sm:text-[9px] uppercase text-amber-200/80 font-semibold leading-tight">
                              VIEW
                            </div>
                            <div className="text-[11px] sm:text-xs font-extrabold text-amber-300 leading-tight truncate">
                              RULES
                            </div>
                          </div>
                        </button>
                      </div>

                      {/* Registration Progress Bar */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                            <Users className="w-3.5 h-3.5" />
                            <span>Registration</span>
                          </span>
                          <span className="text-white font-bold tabular-nums">
                            {t.joinedCount}/{t.maxSlots}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#040807] border border-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 rounded-full transition-all duration-300"
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>

                      {/* Highlighted Primary Action Button + Side Match Chat Button */}
                      <div className="flex items-stretch gap-2">
                        <div className="flex-1 min-w-0">
                          {isJoined ? (
                            <button
                              type="button"
                              onClick={() => openModal({ type: 'room', tournamentId: t.id })}
                              className="w-full min-h-[46px] px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-extrabold text-xs sm:text-sm hover:brightness-110 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_8px_24px_rgba(16,185,129,0.35)]"
                            >
                              <Check className="w-4 h-4 stroke-[3] shrink-0" />
                              <span className="truncate">Joined · Room</span>
                            </button>
                          ) : isMatchStarted ? (
                            <button
                              type="button"
                              disabled
                              className="w-full min-h-[46px] px-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-300 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-not-allowed"
                            >
                              <Clock className="w-4 h-4 shrink-0" />
                              <span className="truncate">Match Started</span>
                            </button>
                          ) : isFull ? (
                            <button
                              type="button"
                              onClick={() => openModal({ type: 'slots', tournamentId: t.id })}
                              className="w-full min-h-[46px] px-3 rounded-xl bg-white/10 border border-white/20 text-white/80 font-bold text-xs sm:text-sm hover:bg-white/15 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <span className="truncate">Match Full</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openModal({ type: 'join', tournamentId: t.id })}
                              className="w-full min-h-[46px] px-3 rounded-xl bg-emerald-500 text-[#040807] font-extrabold text-xs sm:text-sm hover:bg-emerald-400 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_8px_28px_rgba(16,185,129,0.45)] active:scale-[0.99]"
                            >
                              <Rocket className="w-4 h-4 shrink-0" />
                              <span className="truncate">
                                {isCoinMatch ? `Join (${coinFee} Coins)` : isFreeMatch ? 'Join Free' : 'Join Now'}
                              </span>
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => openModal({ type: 'chat', tournamentId: t.id })}
                          aria-label={`Open chat for ${t.title}`}
                          title="Match Chat"
                          className="min-h-[46px] px-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/45 hover:bg-emerald-500/25 text-emerald-300 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
                        >
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>Chat</span>
                        </button>
                      </div>

                      {/* 3-Button Row: Slots | Room | Prizes */}
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => openModal({ type: 'slots', tournamentId: t.id })}
                          className="min-h-[44px] rounded-xl bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>Slots</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openModal({ type: 'room', tournamentId: t.id })}
                          className="min-h-[44px] rounded-xl bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <DoorOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>Room</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openModal({ type: 'prizes', tournamentId: t.id })}
                          className="min-h-[44px] rounded-xl bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Trophy className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>Prizes</span>
                        </button>
                      </div>
                    </div>

                    {/* Footer Live Countdown */}
                    <div className="px-4 py-2.5 border-t border-white/10 bg-[#040807]/85 flex items-center justify-center gap-2 text-xs">
                      <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="text-white/75">Starts in:</span>
                      <span className="text-emerald-400 font-bold tabular-nums">
                        {countdownText}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TUTORIAL MODAL (WHEN NO VIDEO URL) ==================== */}
      {tutorialModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl glass-panel border border-emerald-500/40 p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Play className="w-4 h-4 text-emerald-400" />
                  <span>How to Join & Play</span>
                </div>
                <button
                  type="button"
                  onClick={() => setTutorialModalOpen(false)}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-white/70 hover:text-white cursor-pointer"
                  aria-label="Close tutorial"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2.5 text-emerald-100/85 leading-relaxed list-decimal pl-4">
                <li>Tap <strong>Join Now</strong> on any upcoming match card.</li>
                <li><strong>Step 1:</strong> Select your open Lobby Slot number.</li>
                <li><strong>Step 2:</strong> Enter your exact Free Fire IGN &amp; UID and verify your wallet balance.</li>
                <li><strong>Step 3:</strong> Read all Match Rules carefully before proceeding.</li>
                <li><strong>Step 4:</strong> Confirm your entry. Open <strong>Room</strong> 10–15 minutes before start to copy the Room ID &amp; Password.</li>
              </ol>
              <button
                type="button"
                onClick={() => setTutorialModalOpen(false)}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500 text-[#040807] font-bold hover:bg-emerald-400 cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* ==================== ACTIVE TOURNAMENT MODALS / SHEETS ==================== */}
      {activeModal &&
        activeModal.type === 'chat' &&
        activeModalTournament && (
          <MatchChatModal
            tournament={activeModalTournament}
            profile={profile}
            players={players}
            isJoined={Boolean(myJoinedMap[activeModalTournament.id])}
            isAdmin={isAdmin}
            canJoinNow={
              !hasMatchStarted(activeModalTournament, nowMs) &&
              activeModalTournament.joinedCount < activeModalTournament.maxSlots
            }
            onClose={() => setActiveModal(null)}
            onRequestJoin={() =>
              openModal({ type: 'join', tournamentId: activeModalTournament.id })
            }
          />
        )}

      {activeModal &&
        activeModal.type !== 'chat' &&
        activeModalTournament &&
        typeof document !== 'undefined' &&
        createPortal(
          <MatchInteractionOverlay
            modeType={activeModal.type}
            tournament={activeModalTournament}
            tournaments={tournaments}
            players={players}
            profile={profile}
            nowMs={nowMs}
            social={social}
            sentInvites={sentInvites}
            onSelectPlayer={onSelectPlayer}
            onClose={() => setActiveModal(null)}
            onSwitchMode={(nextType) =>
              openModal({ type: nextType, tournamentId: activeModalTournament.id })
            }
            onNavigateDeposit={() => {
              setActiveModal(null);
              onNavigateDeposit();
            }}
          />,
          document.body
        )}
    </div>
  );
}

/* ============================================================================
 * MatchInteractionOverlay — Handles Prizes Sheet, Room Sheet, Slots Screen,
 * and 4-Step Join Wizard matching all reference screenshots.
 * ============================================================================ */
function MatchInteractionOverlay({
  modeType,
  tournament,
  tournaments,
  players,
  profile,
  nowMs,
  social,
  sentInvites = [],
  onSelectPlayer,
  onClose,
  onSwitchMode,
  onNavigateDeposit,
}: {
  modeType: 'slots' | 'room' | 'prizes' | 'join' | 'results' | 'rules';
  tournament: Tournament;
  tournaments: Tournament[];
  players: UserProfile[];
  profile: UserProfile;
  nowMs: number;
  social?: SocialActions;
  sentInvites?: FriendInvite[];
  onSelectPlayer?: (player: UserProfile) => void;
  onClose: () => void;
  onSwitchMode: (next: 'slots' | 'room' | 'prizes' | 'join' | 'results' | 'rules') => void;
  onNavigateDeposit: () => void;
}) {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [slotBookings, setSlotBookings] = useState<SlotBooking[]>([]);
  const [roomSecret, setRoomSecret] = useState<TournamentRoomSecret | null>(null);
  const [invitedFriendIds, setInvitedFriendIds] = useState<Record<string, boolean>>({});
  const [invitingUid, setInvitingUid] = useState<string | null>(null);
  const [followBusyUid, setFollowBusyUid] = useState<string | null>(null);

  // 4-step Join Wizard state
  const [joinStep, setJoinStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [ffIgn, setFfIgn] = useState(profile.ffIgn || '');
  const [ffUid, setFfUid] = useState(profile.ffUid || '');
  const [partnerIgn, setPartnerIgn] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useBackHandler(
    true,
    () => {
      if (modeType === 'join' && joinStep > 1) {
        setJoinError(null);
        setJoinStep((s) => (s - 1) as 1 | 2 | 3 | 4);
      } else {
        onClose();
      }
    },
    45
  );

  const subMeta = SUB_MODE_META[resolveTournamentSubMode(tournament)];
  const matchNumber = getTournamentMatchNumber(tournament);
  const isCoinMatch = tournament.entryCurrency === 'coin';
  const coinFee = Math.max(0, Math.round(Number(tournament.entryCoinFee || 0)));
  const entryFeeNum = Math.max(0, Number(tournament.entryFee || 0));
  const walletBalanceNum = Math.max(0, Number(profile.walletBalance || 0));
  const isFreeMatch = !isCoinMatch && entryFeeNum === 0;
  const userCoins = Math.max(0, Math.round(Number(profile.coins || 0)));
  const hasEnoughJoinBalance = isCoinMatch
    ? userCoins >= coinFee
    : isFreeMatch || walletBalanceNum >= entryFeeNum;

  const myRegistration = useMemo(
    () => registrations.find((r) => r.uid === profile.uid) || null,
    [registrations, profile.uid]
  );

  useEffect(() => {
    const qReg = query(
      collection(db, 'tournaments', tournament.id, 'registrations'),
      orderBy('slotNumber', 'asc')
    );
    const unsubReg = onSnapshot(
      qReg,
      (snap) => {
        setRegistrations(snap.docs.map((d) => d.data() as Registration));
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `tournaments/${tournament.id}/registrations`
        );
      }
    );

    const qSlots = query(collection(db, 'tournaments', tournament.id, 'slots'));
    const unsubSlots = onSnapshot(
      qSlots,
      (snap) => {
        setSlotBookings(snap.docs.map((d) => d.data() as SlotBooking));
      },
      () => {}
    );

    return () => {
      unsubReg();
      unsubSlots();
    };
  }, [tournament.id]);

  useEffect(() => {
    if (!myRegistration) {
      setRoomSecret(null);
      return;
    }
    const secretRef = doc(db, 'tournaments', tournament.id, 'secrets', 'room');
    const unsub = onSnapshot(
      secretRef,
      (snap) => {
        if (snap.exists()) {
          setRoomSecret(snap.data() as TournamentRoomSecret);
        } else {
          setRoomSecret(null);
        }
      },
      () => setRoomSecret(null)
    );
    return () => unsub();
  }, [tournament.id, myRegistration]);

  const takenSlotsMap = useMemo(() => {
    const map = new Map<number, { ffIgn: string; playerCode: string }>();
    for (const r of registrations) {
      map.set(r.slotNumber, { ffIgn: r.ffIgn, playerCode: r.playerCode });
    }
    for (const s of slotBookings) {
      map.set(s.slotNumber, { ffIgn: s.ffIgn, playerCode: s.playerCode });
    }
    return map;
  }, [registrations, slotBookings]);

  const allSlotNumbers = useMemo(
    () => Array.from({ length: tournament.maxSlots }, (_, i) => i + 1),
    [tournament.maxSlots]
  );

  // Pair slots for Duo / Squad views (Screenshot 19-21-16-036 shows Team 1 [1][2], Team 2 [3][4])
  const slotGroups = useMemo(() => {
    const groupSize = subMeta.teamSize >= 2 ? 2 : 1;
    if (groupSize === 1 || tournament.maxSlots < 4) return null;
    const pairs: Array<{ teamNumber: number; slots: number[] }> = [];
    for (let i = 0; i < allSlotNumbers.length; i += 2) {
      pairs.push({
        teamNumber: Math.floor(i / 2) + 1,
        slots: allSlotNumbers.slice(i, i + 2),
      });
    }
    return pairs;
  }, [allSlotNumbers, subMeta.teamSize, tournament.maxSlots]);

  const handleCopy = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(label);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore
    }
  };

  const handleStepProceed = () => {
    setJoinError(null);
    if (hasMatchStarted(tournament, Date.now())) {
      setJoinError('ম্যাচটি ইতিমধ্যে শুরু হয়ে গেছে! এখন আর জয়েন করা যাবে না।');
      return;
    }
    if (joinStep === 1) {
      if (!selectedSlot) {
        setJoinError('Please tap an available slot number to continue.');
        return;
      }
      if (takenSlotsMap.has(selectedSlot)) {
        setJoinError(`Slot #${selectedSlot} was already taken. Pick another open slot.`);
        setSelectedSlot(null);
        return;
      }
      pushNavHistory('arena/join/step-2');
      setJoinStep(2);
      return;
    }

    if (joinStep === 2) {
      if (profile.isBlocked) {
        setJoinError('Your account is currently suspended by Admin.');
        return;
      }
      if (!ffIgn.trim() || !ffUid.trim()) {
        setJoinError('Please enter both your Free Fire In-Game Name (IGN) and FF UID.');
        return;
      }
      if (!hasEnoughJoinBalance) {
        setJoinError(
          isCoinMatch
            ? `পর্যাপ্ত কয়েন নেই (${userCoins} Coins)। জয়েন করতে ${coinFee} Coins প্রয়োজন।`
            : `Insufficient balance (৳${profile.walletBalance}). Need ৳${tournament.entryFee} to join.`
        );
        return;
      }
      pushNavHistory('arena/join/step-3');
      setJoinStep(3);
      return;
    }

    if (joinStep === 3) {
      pushNavHistory('arena/join/step-4');
      setJoinStep(4);
      return;
    }

    void handleConfirmJoin();
  };

  const handleConfirmJoin = async () => {
    setJoinError(null);
    if (hasMatchStarted(tournament, Date.now())) {
      setJoinError('ম্যাচটি ইতিমধ্যে শুরু হয়ে গেছে! এখন আর জয়েন করা যাবে না।');
      return;
    }
    if (profile.isBlocked) {
      setJoinError('Your account is currently blocked by the administrator.');
      return;
    }
    if (!selectedSlot || selectedSlot < 1 || selectedSlot > tournament.maxSlots) {
      setJoinError('Please choose an available slot number.');
      return;
    }
    if (takenSlotsMap.has(selectedSlot)) {
      setJoinError(`Slot #${selectedSlot} was just taken by another player. Select another open slot.`);
      setSelectedSlot(null);
      setJoinStep(1);
      return;
    }
    if (!hasEnoughJoinBalance) {
      playSound('error');
      setJoinError(
        isCoinMatch
          ? `পর্যাপ্ত কয়েন নেই। এই ম্যাচে জয়েন করতে ${coinFee} Coins প্রয়োজন।`
          : 'Insufficient wallet balance. Please deposit funds first.'
      );
      return;
    }
    if (tournament.joinedCount >= tournament.maxSlots) {
      playSound('error');
      setJoinError('All slots for this tournament are full.');
      return;
    }

    setJoining(true);
    try {
      const userRef = doc(db, 'users', profile.uid);
      const tourneyRef = doc(db, 'tournaments', tournament.id);
      const slotRef = doc(db, 'tournaments', tournament.id, 'slots', String(selectedSlot));
      const regRef = doc(db, 'tournaments', tournament.id, 'registrations', profile.uid);

      let freshUserData: UserProfile = profile;
      try {
        const freshSnap = await getDocFromServer(userRef);
        if (freshSnap.exists()) freshUserData = freshSnap.data() as UserProfile;
      } catch {
        // Fallback to cached profile snapshot
      }
      if (freshUserData.isBlocked) {
        setJoinError('Your account is currently blocked by the administrator.');
        return;
      }
      const freshBal = Math.max(0, Number(freshUserData.walletBalance || 0));
      const freshCoins = Math.max(0, Math.round(Number(freshUserData.coins || 0)));
      const nextMatchesPlayed = Math.max(0, Math.round(Number(freshUserData.matchesPlayed || 0))) + 1;

      const batch = writeBatch(db);
      const nextBalance = isCoinMatch
        ? freshBal
        : isFreeMatch
          ? freshBal
          : Number((freshBal - entryFeeNum).toFixed(2));
      const nextCoins = isCoinMatch ? Math.max(0, freshCoins - coinFee) : freshCoins;
      const safePlayerCode =
        (freshUserData.playerCode || profile.playerCode || 'FF-0000')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, '')
          .slice(0, 20) || 'FF-0000';
      const safeAccountName = (freshUserData.displayName || profile.displayName || 'Player').trim().slice(0, 50) || 'Player';
      const safeFfIgn = ffIgn.trim().slice(0, 40) || 'Player';
      const safeFfUid = ffUid.trim().slice(0, 30) || '0';
      const safePartnerIgn = partnerIgn.trim().slice(0, 40);
      const activeIdSet = new Set(
        tournaments
          .filter((t) => t.status === 'upcoming' || t.status === 'live')
          .map((t) => t.id)
      );
      const prevActiveIds = Array.isArray(freshUserData.activeMatchIds)
        ? freshUserData.activeMatchIds.filter((id) => activeIdSet.has(id) && id !== tournament.id)
        : [];
      const nextActiveMatchIds = [...prevActiveIds, tournament.id].slice(-20);

      batch.update(userRef, {
        ...(isCoinMatch ? { coins: nextCoins } : { walletBalance: nextBalance }),
        matchesPlayed: nextMatchesPlayed,
        lastMatchId: tournament.id,
        activeMatchIds: nextActiveMatchIds,
        updatedAt: serverTimestamp(),
      });

      batch.update(tourneyRef, {
        joinedCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      batch.set(slotRef, {
        slotNumber: selectedSlot,
        tournamentId: tournament.id,
        uid: profile.uid,
        playerCode: safePlayerCode,
        ffIgn: safeFfIgn,
        bookedAt: serverTimestamp(),
      });

      batch.set(regRef, {
        tournamentId: tournament.id,
        uid: profile.uid,
        playerCode: safePlayerCode,
        accountName: safeAccountName,
        ffIgn: safeFfIgn,
        ffUid: safeFfUid,
        partnerIgn: safePartnerIgn,
        slotNumber: selectedSlot,
        entryPaid: isCoinMatch ? 0 : entryFeeNum,
        placement: 0,
        kills: 0,
        prizeWon: 0,
        payoutCredited: false,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!isCoinMatch && entryFeeNum > 0) {
        const txId = generateSafeId('tx');
        batch.set(doc(db, 'transactions', txId), {
          id: txId,
          uid: profile.uid,
          playerCode: safePlayerCode,
          accountName: safeAccountName,
          type: 'entry_fee',
          amount: entryFeeNum,
          method: 'wallet',
          tournamentId: tournament.id,
          status: 'approved',
          adminNote: `Slot #${selectedSlot} · ${tournament.title}`.slice(0, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      // Fan out match-join notification to followers (cap at 20 for quota safety)
      if (social && social.followerSet.size > 0) {
        const followerUids = Array.from(social.followerSet).slice(0, 20);
        try {
          const notifBatch = writeBatch(db);
          for (const followerUid of followerUids) {
            const notifId = generateSafeId('mj');
            notifBatch.set(doc(db, 'notifications', notifId), {
              id: notifId,
              targetUid: followerUid,
              title: `${profile.displayName} joined a match!`.slice(0, 80),
              body: `${profile.displayName} (${profile.playerCode}) joined "${tournament.title}" (Slot #${selectedSlot}). Tap to view or join!`.slice(0, 300),
              category: 'match',
              tournamentId: tournament.id,
              senderUid: profile.uid,
              senderName: profile.displayName.slice(0, 50),
              isRead: false,
              createdAt: serverTimestamp(),
            });
          }
          await notifBatch.commit();
        } catch {
          // Never fail the completed paid match join if a follower alert hits a rule/limit
        }
      }

      playSound('join');
      onSwitchMode('room');
    } catch (err) {
      playSound('error');
      const code =
        err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code
          : 'error';
      let diag = '';
      if (code === 'permission-denied') {
        const parts: string[] = [`am:${auth.currentUser?.uid === profile.uid ? 1 : 0}`];
        try {
          await updateDoc(doc(db, 'users', profile.uid), {
            lastActiveAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          parts.push('hb:OK');
        } catch (hbErr) {
          const hbCode =
            hbErr && typeof hbErr === 'object' && 'code' in hbErr
              ? String((hbErr as { code: unknown }).code)
              : 'err';
          parts.push(`hb:${hbCode}`);
        }
        try {
          const wb = writeBatch(db);
          wb.update(doc(db, 'users', profile.uid), {
            lastActiveAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await wb.commit();
          parts.push('wb:OK');
        } catch (wbErr) {
          const wbCode =
            wbErr && typeof wbErr === 'object' && 'code' in wbErr
              ? String((wbErr as { code: unknown }).code)
              : 'err';
          parts.push(`wb:${wbCode}`);
        }
        try {
          const [tSnap, uSnap, rSnap, sSnap] = await Promise.all([
            getDocFromServer(doc(db, 'tournaments', tournament.id)),
            getDocFromServer(doc(db, 'users', profile.uid)),
            getDocFromServer(doc(db, 'tournaments', tournament.id, 'registrations', profile.uid)),
            selectedSlot
              ? getDocFromServer(doc(db, 'tournaments', tournament.id, 'slots', String(selectedSlot)))
              : Promise.resolve(null),
          ]);
          parts.push(`re:${rSnap.exists() ? 1 : 0}`);
          parts.push(`se:${sSnap && sSnap.exists() ? 1 : 0}`);
          if (tSnap.exists()) {
            const td = tSnap.data() as Record<string, unknown>;
            const allowedT = new Set([
              'id', 'title', 'mode', 'subMode', 'pov', 'matchNumber', 'mapName', 'imageUrl',
              'entryFee', 'entryCurrency', 'entryCoinFee', 'prizePool', 'perKillPrize', 'coinsPerKill',
              'prize1st', 'prize2nd', 'prize3rd', 'prize4th', 'prize5th', 'maxSlots', 'joinedCount',
              'status', 'scheduledAt', 'startsAtIso', 'rulesText', 'createdBy', 'createdAt', 'updatedAt',
            ]);
            const extraT = Object.keys(td).find((k) => !allowedT.has(k));
            if (extraT) parts.push(`te:${extraT}`);
            const isTsT = (v: unknown) => Boolean(v && typeof v === 'object' && typeof (v as { toMillis?: unknown }).toMillis === 'function');
            if (!isTsT(td.createdAt)) parts.push('tc:bad');
            if (!isTsT(td.updatedAt)) parts.push('tu:bad');
            if (td.startsAtIso === null) parts.push('tiso:null');
            if (td.rulesText === null) parts.push('trul:null');
            if (td.imageUrl === null) parts.push('timg:null');
            if (td.subMode === null) parts.push('tsub:null');
            if (td.pov === null) parts.push('tpov:null');
            if (td.matchNumber === null) parts.push('tnum:null');
            if (td.entryCoinFee === null) parts.push('tcf:null');
            if (td.coinsPerKill === null) parts.push('tcpk:null');
            parts.push(`ts:${String(td.status)}/${String(td.joinedCount)}/${String(td.maxSlots)}/f:${String(td.entryFee)}/c:${String(td.entryCurrency ?? 'none')}`);
          } else {
            parts.push('t:miss');
          }
          if (uSnap.exists()) {
            const ud = uSnap.data() as Record<string, unknown>;
            const isTs = (v: unknown) => Boolean(v && typeof v === 'object' && typeof (v as { toMillis?: unknown }).toMillis === 'function');
            if (!isTs(ud.createdAt)) parts.push('uc:bad');
            if (!isTs(ud.updatedAt)) {
              parts.push(`uu:${ud.updatedAt === null ? 'null' : typeof ud.updatedAt}`);
            }
            if (ud.isBlocked === true) parts.push('u:blk');
            const pc = String(ud.playerCode ?? '');
            const dn = String(ud.displayName ?? '');
            parts.push(`ud:${diagnoseUserProfile(ud)}`);
            parts.push(`ub:${String(ud.walletBalance)}/mp:${String(ud.matchesPlayed)}/pc:${pc}/dn:${dn.length}/am:${Array.isArray(ud.activeMatchIds) ? ud.activeMatchIds.length : 'no'}`);
          }
        } catch {
          parts.push('rd:err');
        }
        diag = ` [${parts.join('|')}]`;
      }
      console.error('Tournament join error:', err, {
        tournamentId: tournament.id,
        uid: profile.uid,
        slot: selectedSlot,
        entryFeeNum,
        walletBalanceNum,
        isFreeMatch,
        isCoinMatch,
        diag,
      });
      setJoinError(`ম্যাচে জয়েন করা যায়নি (${code}${diag})। অনুগ্রহ করে আবার চেষ্টা করুন।`);
    } finally {
      setJoining(false);
    }
  };

  const mutualFriendsForInvite = useMemo(() => {
    if (!social || social.mutualFriendSet.size === 0) return [];
    const joinedSet = new Set(registrations.map((r) => r.uid));
    return players.filter(
      (p) =>
        p.uid !== profile.uid &&
        social.mutualFriendSet.has(p.uid) &&
        !joinedSet.has(p.uid)
    );
  }, [players, profile.uid, registrations, social]);

  const persistedInvitedSet = useMemo(() => {
    const set = new Set<string>();
    for (const inv of sentInvites) {
      if (inv.tournamentId === tournament.id && inv.fromUid === profile.uid) {
        set.add(inv.toUid);
      }
    }
    return set;
  }, [sentInvites, tournament.id, profile.uid]);

  const handleInviteMutualFriend = async (friend: UserProfile) => {
    if (invitingUid || invitedFriendIds[friend.uid] || persistedInvitedSet.has(friend.uid)) {
      return;
    }
    setInvitingUid(friend.uid);
    const inviteId = `${tournament.id}_${profile.uid}_${friend.uid}`;
    const inviteRef = doc(db, 'friendInvites', inviteId);
    try {
      const batch = writeBatch(db);
      batch.set(inviteRef, {
        id: inviteId,
        fromUid: profile.uid,
        fromName: profile.displayName.slice(0, 50),
        fromCode: profile.playerCode.slice(0, 20),
        toUid: friend.uid,
        toName: friend.displayName.slice(0, 50),
        tournamentId: tournament.id,
        tournamentTitle: tournament.title.slice(0, 80),
        entryFee: Math.max(0, Number(tournament.entryFee || 0)),
        prizePool: Math.max(0, Number(tournament.prizePool || 0)),
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      playSound('invite');
      setInvitedFriendIds((prev) => ({ ...prev, [friend.uid]: true }));
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // If a concurrent request or server rule rejected a duplicate create, treat as already invited
      if (code === 'already-exists' || code === 'permission-denied') {
        try {
          const checkSnap = await getDoc(inviteRef);
          if (checkSnap.exists()) {
            setInvitedFriendIds((prev) => ({ ...prev, [friend.uid]: true }));
            return;
          }
        } catch {
          // Fall through to standard error handler
        }
      }
      handleFirestoreError(err, OperationType.WRITE, `friendInvites/${inviteId}`);
    } finally {
      setInvitingUid(null);
    }
  };

  const renderInviteFriendsBox = () => {
    if (!myRegistration || tournament.status === 'completed' || tournament.status === 'cancelled') {
      return null;
    }
    return (
      <div className="rounded-2xl bg-slate-50 dark:bg-[#040807]/85 border border-cyan-500/35 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-cyan-700 dark:text-cyan-300">
            <Users className="w-3.5 h-3.5" />
            <span>Invite Friends to Join</span>
          </div>
          <span className="text-[10px] text-cyan-700/80 dark:text-cyan-200/70 tabular-nums font-semibold">
            {mutualFriendsForInvite.length} Available
          </span>
        </div>

        {mutualFriendsForInvite.length === 0 ? (
          <div className="text-[11px] text-slate-600 dark:text-emerald-200/60 leading-relaxed">
            শুধুমাত্র যারা একে অপরকে Follow করে Friends হয়েছেন, তাদেরই এই ম্যাচে Invite পাঠাতে পারবেন।
          </div>
        ) : (
          <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
            {mutualFriendsForInvite.map((friend) => {
              const online = isPlayerOnline(friend.lastActiveAt, nowMs);
              const invited = Boolean(invitedFriendIds[friend.uid]) || persistedInvitedSet.has(friend.uid);
              const sending = invitingUid === friend.uid;
              return (
                <div
                  key={friend.uid}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => onSelectPlayer?.(friend)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        online ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {friend.displayName}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-emerald-200/60 tabular-nums">
                        {friend.playerCode} · {online ? 'Online' : 'Offline'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={invited || sending}
                    onClick={() => void handleInviteMutualFriend(friend)}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors ${
                      invited
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 dark:border-emerald-400/40 cursor-not-allowed'
                        : 'bg-cyan-500 dark:bg-cyan-400 text-white dark:text-[#040807] hover:bg-cyan-400 dark:hover:bg-cyan-300 cursor-pointer disabled:opacity-70'
                    }`}
                  >
                    {invited ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Already Invited</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3 h-3" />
                        <span>{sending ? '...' : 'Invite'}</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  /* -------------------- 0. MATCH RULES BOTTOM SHEET -------------------- */
  if (modeType === 'rules') {
    const canJoinNow =
      !hasMatchStarted(tournament, nowMs) &&
      !myRegistration &&
      tournament.joinedCount < tournament.maxSlots;

    return (
      <div
        className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl glass-panel border border-amber-400/40 p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl max-h-[88dvh] flex flex-col"
        >
          <div className="w-10 h-1.5 bg-white/25 rounded-full mx-auto shrink-0" />

          <div className="flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-amber-500 text-[#040807] flex items-center justify-center shadow-[0_6px_20px_rgba(245,158,11,0.35)] shrink-0">
                <ScrollText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-white truncate">Match Rules</h3>
                <div className="text-[11px] text-amber-200/80 tabular-nums truncate">
                  {matchNumber} · {subMeta.label} · {tournament.mapName}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-white/70 hover:text-white cursor-pointer shrink-0"
              aria-label="Close match rules"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto rounded-2xl bg-[#040807]/85 border border-amber-400/25 p-4 space-y-3">
            <div className="flex items-start gap-2 text-amber-300 text-sm font-extrabold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{tournament.title}</span>
            </div>
            <div className="text-xs sm:text-sm text-white/90 leading-relaxed whitespace-pre-line">
              {tournament.rulesText?.trim() ||
                '⚠️ Standard Free Fire Custom Match Rules:\n✔️ Join the custom room 10 minutes before match start.\n🚫 No teaming, hacks, scripts, or emulators.\n🚫 Violating match rules results in disqualification without refund.'}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className={`${canJoinNow ? 'flex-1' : 'w-full'} min-h-[46px] px-4 rounded-xl bg-white/10 border border-white/20 text-white text-xs sm:text-sm font-bold hover:bg-white/15 transition-colors cursor-pointer`}
            >
              Close
            </button>
            {canJoinNow && (
              <button
                type="button"
                onClick={() => onSwitchMode('join')}
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-500 text-[#040807] text-xs sm:text-sm font-extrabold hover:bg-emerald-400 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-[0_8px_24px_rgba(16,185,129,0.35)]"
              >
                <Rocket className="w-4 h-4 shrink-0" />
                <span>Join Now</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 1. PRIZES BOTTOM SHEET -------------------- */
  if (modeType === 'prizes') {
    const prizeAmount = (raw?: string) => {
      const n = Number(String(raw || '').replace(/[^0-9.]/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    // Only show positions that actually have a prize set (e.g. only 1st set -> only 1st shown).
    const prizeRows = [
      { rank: '1', label: '1st Winner', val: tournament.prize1st || '', tint: 'text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/20 border-amber-300 dark:border-amber-400/40' },
      { rank: '2', label: '2nd Position', val: tournament.prize2nd || '', tint: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-white/10 border-slate-300 dark:border-white/25' },
      { rank: '3', label: '3rd Position', val: tournament.prize3rd || '', tint: 'text-orange-700 dark:text-orange-300 bg-orange-100 dark:bg-orange-500/15 border-orange-300 dark:border-orange-400/35' },
      { rank: '4', label: '4th Position', val: tournament.prize4th || '', tint: 'text-sky-700 dark:text-sky-300 bg-sky-100 dark:bg-sky-500/15 border-sky-300 dark:border-sky-400/35' },
      { rank: '5', label: '5th Position', val: tournament.prize5th || '', tint: 'text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-400/35' },
    ].filter((row) => prizeAmount(row.val) > 0);
    if (tournament.perKillPrize > 0) {
      prizeRows.push({
        rank: 'skull',
        label: 'Per Kill',
        val: `${tournament.perKillPrize} TK`,
        tint: 'text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-500/15 border-rose-300 dark:border-rose-400/35',
      });
    }

    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-[70] bg-slate-900/55 dark:bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#091210] border border-slate-200 dark:border-emerald-500/35 p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-5 shadow-2xl"
        >
          <div className="w-10 h-1.5 bg-slate-300 dark:bg-white/25 rounded-full mx-auto" />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500 text-white dark:text-[#040807] flex items-center justify-center shadow-lg">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Match Prizes</h3>
                <div className="text-[11px] font-medium text-slate-500 dark:text-emerald-200/70 tabular-nums">{matchNumber}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-white/70 dark:hover:text-white cursor-pointer"
              aria-label="Close prizes"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {prizeRows.map((row) => (
              <div
                key={row.label}
                className="p-3 rounded-xl bg-slate-50 dark:bg-[#040807]/85 border border-slate-200/90 dark:border-white/10 flex flex-col gap-1.5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-md border text-[11px] font-extrabold flex items-center justify-center shrink-0 ${row.tint}`}
                  >
                    {row.rank === 'skull' ? <Skull className="w-3.5 h-3.5" /> : row.rank}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-white/80 truncate">{row.label}</span>
                </div>
                <span className="text-sm font-extrabold text-slate-900 dark:text-amber-300 tabular-nums pl-8">
                  {row.val}
                </span>
              </div>
            ))}
          </div>

          <div className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-emerald-500 text-white dark:text-[#040807] font-extrabold flex items-center justify-between shadow-lg">
            <div className="inline-flex items-center gap-2 text-sm">
              <Trophy className="w-4 h-4" />
              <span>Total Prize</span>
            </div>
            <span className="text-base tabular-nums">{tournament.prizePool} TK</span>
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 2. ROOM DETAILS BOTTOM SHEET (Screenshot 19-21-46-842) -------------------- */
  if (modeType === 'room') {
    const canViewRoom = Boolean(myRegistration);
    const isMatchStarted = hasMatchStarted(tournament, nowMs);
    const canJoinNow =
      !isMatchStarted && tournament.joinedCount < tournament.maxSlots;
    const hasEnoughBalance = hasEnoughJoinBalance;

    return (
      <div
        className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl glass-panel border border-emerald-500/35 p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-5 shadow-2xl"
        >
          <div className="w-10 h-1.5 bg-white/25 rounded-full mx-auto" />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500 text-[#040807] flex items-center justify-center shadow-[0_6px_20px_rgba(16,185,129,0.4)]">
                <DoorOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-white">Room Details</h3>
                <div className="text-[11px] text-emerald-200/70 tabular-nums">{matchNumber}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-white/70 hover:text-white cursor-pointer"
              aria-label="Close room details"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {!canViewRoom ? (
            <div className="rounded-2xl bg-[#040807]/90 border border-amber-500/35 p-5 sm:p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center mx-auto shadow-[0_0_24px_rgba(245,158,11,0.2)]">
                <Lock className="w-7 h-7 text-amber-300" />
              </div>
              <div className="space-y-1.5">
                <div className="text-base font-extrabold text-amber-300">
                  আপনি এখনো এই ম্যাচে জয়েন করেন নি!
                </div>
                <p className="text-xs text-white/80 leading-relaxed max-w-sm mx-auto">
                  শুধুমাত্র যারা এন্ট্রি ফি দিয়ে এই ম্যাচে জয়েন করেছেন, তারাই Room ID ও Password দেখতে পারবেন।
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[10px] text-white/55">Entry Fee</div>
                  <div className="text-xs font-extrabold text-white tabular-nums mt-0.5">
                    {isCoinMatch ? `${coinFee} COINS` : isFreeMatch ? 'FREE' : `৳${tournament.entryFee}`}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[10px] text-white/55">Prize Pool</div>
                  <div className="text-xs font-extrabold text-amber-300 tabular-nums mt-0.5">
                    ৳{tournament.prizePool}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[10px] text-white/55">Open Slots</div>
                  <div className="text-xs font-extrabold text-emerald-400 tabular-nums mt-0.5">
                    {Math.max(0, tournament.maxSlots - tournament.joinedCount)}/{tournament.maxSlots}
                  </div>
                </div>
              </div>

              {canJoinNow ? (
                <div className="space-y-2.5 pt-1">
                  {!hasEnoughBalance && (
                    <div className="p-2.5 rounded-xl bg-red-950/50 border border-red-500/35 text-[11px] text-red-200">
                      {isCoinMatch
                        ? `জয়েন করতে আপনার ${coinFee} Coins প্রয়োজন (বর্তমান কয়েন: ${userCoins})।`
                        : `জয়েন করতে আপনার ওয়ালেটে ৳${tournament.entryFee} প্রয়োজন (বর্তমান ব্যালেন্স: ৳${profile.walletBalance.toLocaleString()})।`}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onSwitchMode('join')}
                    className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-500 text-[#040807] text-sm font-extrabold hover:bg-emerald-400 transition-all cursor-pointer inline-flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(16,185,129,0.35)]"
                  >
                    <Rocket className="w-4 h-4" />
                    <span>এখনই ম্যাচে জয়েন করুন</span>
                  </button>
                  {!hasEnoughBalance && !isCoinMatch && (
                    <button
                      type="button"
                      onClick={onNavigateDeposit}
                      className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-white/10 border border-white/20 text-white text-xs font-bold hover:bg-white/15 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                      <span>আগে টাকা ডিপোজিট করুন</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-white/75">
                  {tournament.joinedCount >= tournament.maxSlots
                    ? 'এই ম্যাচের সব স্লট পূর্ণ হয়ে গেছে। অনুগ্রহ করে অন্য একটি আসন্ন ম্যাচে জয়েন করুন।'
                    : 'ম্যাচটি ইতিমধ্যে শুরু হয়ে গেছে। আসন্ন নতুন ম্যাচে জয়েন করুন।'}
                </div>
              )}
            </div>
          ) : roomSecret && roomSecret.roomId ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[#040807]/85 border border-emerald-500/30 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase text-emerald-200/65 font-semibold">
                    Custom Room ID
                  </div>
                  <div className="text-base font-extrabold text-white tabular-nums mt-0.5">
                    {roomSecret.roomId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('roomId', roomSecret.roomId)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'roomId' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'roomId' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-[#040807]/85 border border-emerald-500/30 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase text-emerald-200/65 font-semibold">
                    Room Password
                  </div>
                  <div className="text-base font-extrabold text-white tabular-nums mt-0.5">
                    {roomSecret.roomPassword || 'Open'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('roomPass', roomSecret.roomPassword)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'roomPass' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'roomPass' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {myRegistration && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between">
                  <span>Your Assigned Slot</span>
                  <span className="font-extrabold text-white tabular-nums">
                    Slot #{myRegistration.slotNumber} ({myRegistration.ffIgn})
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-[#040807]/85 border border-emerald-500/30 p-6 text-center space-y-2">
              <Clock className="w-7 h-7 text-emerald-400 mx-auto" />
              <div className="text-sm font-bold text-white">Room Credentials Pending</div>
              <p className="text-xs text-emerald-200/70">
                Room ID &amp; Password will appear here 10–15 minutes before match start. You&apos;ll also receive an alert notification.
              </p>
            </div>
          )}

          {renderInviteFriendsBox()}
        </div>
      </div>
    );
  }

  /* -------------------- 3. SLOTS LIST SCREEN (Screenshot 19-21-26-010) -------------------- */
  if (modeType === 'slots' || modeType === 'results') {
    const canViewPlayers = Boolean(myRegistration || tournament.status === 'completed');
    const sortedRegs = [...registrations].sort((a, b) => {
      if (tournament.status === 'completed') {
        if (a.placement > 0 && b.placement > 0) return a.placement - b.placement;
        if (a.prizeWon !== b.prizeWon) return b.prizeWon - a.prizeWon;
      }
      return a.slotNumber - b.slotNumber;
    });

    return (
      <div className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-md flex flex-col overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl w-full mx-auto p-4 sm:p-6 space-y-4">
          {/* Top Bar */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl glass-panel border border-emerald-500/30 text-white hover:border-emerald-400 cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span className="px-4 py-1.5 rounded-full bg-emerald-500 text-[#040807] text-xs font-extrabold tabular-nums">
              {matchNumber}
            </span>
            <div className="w-[44px]" aria-hidden="true" />
          </div>

          {/* 2x2 Match Info Card */}
          <div className="rounded-2xl glass-panel border border-emerald-500/35 p-4 grid grid-cols-2 divide-x divide-emerald-500/15 text-center">
            <div className="space-y-3 pr-2">
              <div>
                <div className="text-[11px] text-emerald-300 flex items-center justify-center gap-1">
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span>Match Type</span>
                </div>
                <div className="text-sm font-extrabold text-white mt-0.5">{subMeta.label}</div>
              </div>
              <div className="pt-2 border-t border-emerald-500/15">
                <div className="text-[11px] text-emerald-300 flex items-center justify-center gap-1">
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Map &amp; POV</span>
                </div>
                <div className="text-sm font-extrabold text-white mt-0.5">
                  {tournament.mapName} · {tournament.pov || 'TPP'}
                </div>
              </div>
            </div>

            <div className="space-y-3 pl-2">
              <div>
                <div className="text-[11px] text-emerald-300 flex items-center justify-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Starts In</span>
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-0.5 tabular-nums truncate">
                  {formatCountdown(tournament.startsAtIso, nowMs)}
                </div>
              </div>
              <div className="pt-2 border-t border-emerald-500/15">
                <div className="text-[11px] text-emerald-300 flex items-center justify-center gap-1">
                  <Coins className="w-3.5 h-3.5" />
                  <span>Entry Fee</span>
                </div>
                <div className="text-sm font-extrabold text-white mt-0.5 tabular-nums">
                  {isCoinMatch ? `${coinFee} COINS` : isFreeMatch ? 'FREE' : `${tournament.entryFee} TK`}
                </div>
              </div>
            </div>
          </div>

          {/* Slots List Panel */}
          <div className="rounded-2xl glass-panel border border-emerald-500/35 p-4 sm:p-5 space-y-4 min-h-[340px] flex flex-col">
            <div className="flex items-center justify-between border-b border-emerald-500/20 pb-3">
              <h3 className="text-base font-extrabold text-white">Slots List</h3>
              <span className="text-xs font-semibold text-emerald-200/75 tabular-nums">
                {Math.max(tournament.joinedCount, registrations.length)} Joined
              </span>
            </div>

            {!canViewPlayers ? (
              <div className="flex-1 flex flex-col items-center justify-center py-14 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
                  <Lock className="w-7 h-7 text-emerald-400" />
                </div>
                <div className="space-y-1">
                  <div className="text-base font-extrabold text-emerald-400">Not Joined</div>
                  <p className="text-xs text-white/75">Join match to view players</p>
                </div>
                {!hasMatchStarted(tournament, nowMs) && tournament.joinedCount < tournament.maxSlots ? (
                  <button
                    type="button"
                    onClick={() => onSwitchMode('join')}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Rocket className="w-4 h-4" />
                    <span>Join Now</span>
                  </button>
                ) : (
                  <span className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-bold">
                    {hasMatchStarted(tournament, nowMs) ? 'Match Started' : 'Match Full'}
                  </span>
                )}
              </div>
            ) : sortedRegs.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-12 text-center text-xs text-emerald-200/65">
                No players have booked a slot yet.
              </div>
            ) : (
              <div className="space-y-3">
                {renderInviteFriendsBox()}
                <div className="space-y-2">
                  {sortedRegs.map((reg) => {
                    const isMe = reg.uid === profile.uid;
                    const playerObj =
                      players.find((p) => p.uid === reg.uid) ||
                      ({
                        uid: reg.uid,
                        playerCode: reg.playerCode,
                        displayName: reg.accountName || reg.ffIgn,
                        ffIgn: reg.ffIgn,
                        ffUid: reg.ffUid,
                        walletBalance: 0,
                        totalEarned: 0,
                        matchesPlayed: 0,
                        wins: 0,
                        kills: 0,
                        isBlocked: false,
                        role: 'player',
                      } as UserProfile);
                    const isMutual = social?.mutualFriendSet.has(reg.uid);
                    const isFollowing = social?.followingSet.has(reg.uid);
                    const isFollower = social?.followerSet.has(reg.uid);
                    const busy = followBusyUid === reg.uid;

                    return (
                      <div
                        key={reg.uid}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 text-xs ${
                          isMe
                            ? 'bg-emerald-500/15 border-emerald-400 text-white'
                            : 'bg-[#040807]/85 border-white/10 text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectPlayer?.(playerObj)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-extrabold flex items-center justify-center tabular-nums shrink-0">
                            {reg.slotNumber}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold truncate">
                              {reg.ffIgn} {isMe && <span className="text-emerald-400">(You)</span>}
                            </div>
                            <div className="text-[11px] text-emerald-200/65 tabular-nums truncate">
                              {reg.playerCode}
                              {reg.partnerIgn ? ` · Partner: ${reg.partnerIgn}` : ''}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {tournament.status === 'completed' && (
                            <div className="text-right tabular-nums">
                              <div className="font-bold text-amber-300">
                                {reg.placement > 0 ? `#${reg.placement}` : '—'} · ৳{reg.prizeWon}
                              </div>
                              <div className="text-[11px] text-emerald-200/70">{reg.kills} Kills</div>
                            </div>
                          )}

                          {!isMe && social && (
                            isMutual ? (
                              <span className="px-2 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-extrabold inline-flex items-center gap-1">
                                <UserCheck className="w-3 h-3" />
                                <span>Friend</span>
                              </span>
                            ) : isFollowing ? (
                              <span className="px-2 py-1 rounded-lg bg-white/10 border border-white/15 text-emerald-200/80 text-[10px] font-bold">
                                Following
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setFollowBusyUid(reg.uid);
                                  try {
                                    await social.onFollow(playerObj);
                                  } finally {
                                    setFollowBusyUid(null);
                                  }
                                }}
                                className="min-h-[30px] px-2.5 py-1 rounded-lg bg-emerald-500 text-[#040807] text-[10px] font-extrabold hover:bg-emerald-400 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <UserPlus className="w-3 h-3" />
                                <span>{busy ? '...' : isFollower ? 'Follow Back' : 'Follow'}</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 4. 4-STEP JOIN WIZARD (Screenshots 19-21-16-036 -> 14f2c8ef) -------------------- */
  const stepTitle =
    joinStep === 1
      ? 'Select a Slot'
      : joinStep === 2
        ? 'Enter Player name'
        : joinStep === 3
          ? 'Match Instructions and Rules'
          : 'Confirm Entry';

  return (
    <div className="fixed inset-0 z-[70] h-[100dvh] bg-[#040807] flex flex-col">
      {/* Top Bar */}
      <header className="shrink-0 px-4 py-3 border-b border-emerald-500/20 bg-black/80 backdrop-blur-md">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (joinStep > 1) {
                setJoinError(null);
                setJoinStep((s) => (s - 1) as 1 | 2 | 3 | 4);
              } else {
                onClose();
              }
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-white hover:bg-white/10 cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-sm sm:text-base font-extrabold text-white truncate">{stepTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-white/60 hover:text-white cursor-pointer"
            aria-label="Close wizard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 4-Step Progress Bar: (1) -- (2) -- (3) -- (4) */}
        <div className="max-w-md mx-auto mt-3 mb-1 flex items-center justify-between px-4">
          {([1, 2, 3, 4] as const).map((stepNum, idx) => {
            const done = joinStep > stepNum;
            const current = joinStep === stepNum;
            return (
              <div key={stepNum} className="flex items-center flex-1 last:flex-none">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold transition-all shrink-0 ${
                    done
                      ? 'bg-emerald-500 text-[#040807]'
                      : current
                        ? 'bg-emerald-500 text-[#040807] ring-4 ring-emerald-500/30 border-2 border-white'
                        : 'bg-white/10 text-white/60 border border-white/15'
                  }`}
                >
                  {done ? <Check className="w-4 h-4 stroke-[3]" /> : stepNum}
                </div>
                {idx < 3 && (
                  <div
                    className={`h-0.5 flex-1 mx-2 rounded-full ${
                      joinStep > stepNum ? 'bg-emerald-500' : 'bg-white/15'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5">
        <div className="max-w-2xl mx-auto space-y-4">
          {joinError && (
            <div className="p-3.5 rounded-xl bg-red-950/70 border border-red-500/50 text-xs text-red-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="break-all whitespace-pre-wrap leading-relaxed">{joinError}</div>
                {!isCoinMatch && !isFreeMatch && walletBalanceNum < entryFeeNum && (
                  <button
                    type="button"
                    onClick={onNavigateDeposit}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#040807] font-bold hover:bg-emerald-400 cursor-pointer"
                  >
                    Deposit Funds Now
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 1: Select a Slot */}
          {joinStep === 1 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/75 font-semibold">Available Slots</span>
                <span className="text-emerald-300 font-bold tabular-nums">
                  {selectedSlot ? `Selected: Slot #${selectedSlot}` : `${Math.max(0, tournament.maxSlots - takenSlotsMap.size)} Open`}
                </span>
              </div>

              {slotGroups ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {slotGroups.map((group) => (
                    <div
                      key={group.teamNumber}
                      className="rounded-2xl glass-panel border border-emerald-500/25 p-3 space-y-2"
                    >
                      <div className="text-center text-[11px] font-semibold text-white/60 tabular-nums">
                        {group.teamNumber}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {group.slots.map((slotNum) => {
                          const taken = takenSlotsMap.get(slotNum);
                          const isSelected = selectedSlot === slotNum;
                          return (
                            <button
                              key={slotNum}
                              type="button"
                              disabled={Boolean(taken)}
                              onClick={() => setSelectedSlot(slotNum)}
                              className={`min-h-[54px] rounded-xl font-extrabold text-sm tabular-nums transition-all border ${
                                taken
                                  ? 'bg-red-950/35 border-red-500/30 text-white/45 line-through cursor-not-allowed'
                                  : isSelected
                                    ? 'bg-emerald-500 text-[#040807] border-white shadow-[0_0_20px_rgba(16,185,129,0.5)] cursor-pointer'
                                    : 'bg-[#040807]/85 border-emerald-500/35 text-white hover:border-emerald-400 cursor-pointer'
                              }`}
                            >
                              {slotNum}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                  {allSlotNumbers.map((slotNum) => {
                    const taken = takenSlotsMap.get(slotNum);
                    const isSelected = selectedSlot === slotNum;
                    return (
                      <button
                        key={slotNum}
                        type="button"
                        disabled={Boolean(taken)}
                        onClick={() => setSelectedSlot(slotNum)}
                        className={`min-h-[52px] rounded-xl font-extrabold text-sm tabular-nums transition-all border ${
                          taken
                            ? 'bg-red-950/35 border-red-500/30 text-white/45 line-through cursor-not-allowed'
                            : isSelected
                              ? 'bg-emerald-500 text-[#040807] border-white shadow-[0_0_20px_rgba(16,185,129,0.5)] cursor-pointer'
                              : 'bg-[#040807]/85 border-emerald-500/35 text-white hover:border-emerald-400 cursor-pointer'
                        }`}
                      >
                        {slotNum}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Enter Player Name & Wallet Balance */}
          {joinStep === 2 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-white/80 block">
                  Player 1 (Free Fire In-Game Name) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={ffIgn}
                  onChange={(e) => setFfIgn(e.target.value)}
                  placeholder="Enter Name"
                  className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-[#040807] border-2 border-emerald-500/60 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-white/80 block">
                  Free Fire Numeric UID *
                </label>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={ffUid}
                  onChange={(e) => setFfUid(e.target.value)}
                  placeholder="e.g. 2145983012"
                  className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-[#040807] border border-emerald-500/35 text-sm text-white tabular-nums placeholder:text-white/35 focus:outline-none focus:border-emerald-400"
                />
              </div>

              {subMeta.teamSize > 1 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-white/80 block">
                    Partner / Teammate Name (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={partnerIgn}
                    onChange={(e) => setPartnerIgn(e.target.value)}
                    placeholder="Enter Teammate IGN"
                    className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-[#040807] border border-emerald-500/35 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              )}

              {/* YOUR BALANCE Card (Screenshot 19-21-50-794) */}
              <div className="rounded-2xl glass-panel border border-emerald-500/30 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
                    <Wallet className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-white/60 font-semibold">
                      {isCoinMatch ? 'YOUR COINS' : 'YOUR BALANCE'}
                    </div>
                    <div className="text-xl font-extrabold text-white tabular-nums mt-0.5">
                      {isCoinMatch ? (
                        <>
                          {userCoins}{' '}
                          <span className="text-sm text-amber-400 font-bold">COINS</span>
                        </>
                      ) : (
                        <>
                          {profile.walletBalance}{' '}
                          <span className="text-sm text-emerald-400 font-bold">TK</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {!isCoinMatch && !isFreeMatch && walletBalanceNum < entryFeeNum && (
                  <button
                    type="button"
                    onClick={onNavigateDeposit}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 cursor-pointer"
                  >
                    + Add Money
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: Match Instructions and Rules (Screenshot 19-22-13-359) */}
          {joinStep === 3 && (
            <div className="rounded-2xl glass-panel border border-emerald-500/30 p-5 space-y-4">
              <div className="flex items-center gap-2 text-amber-300 text-sm font-extrabold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{tournament.title}</span>
              </div>
              <div className="text-sm text-white/90 leading-relaxed whitespace-pre-line">
                {tournament.rulesText?.trim() ||
                  '⚠️ Standard Free Fire Custom Match Rules:\n✔️ Join the custom room 10 minutes before match start.\n🚫 No teaming, hacks, scripts, or emulators.\n🚫 Violating match rules results in disqualification without refund.'}
              </div>
            </div>
          )}

          {/* STEP 4: Confirm & Pay */}
          {joinStep === 4 && (
            <div className="rounded-2xl glass-panel border border-emerald-500/35 p-5 space-y-3 text-xs">
              <div className="text-sm font-extrabold text-white border-b border-emerald-500/20 pb-2">
                Confirm Match Registration
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white/65">Match</span>
                <span className="text-white font-bold tabular-nums">
                  {matchNumber} · {subMeta.label}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white/65">Selected Slot</span>
                <span className="text-emerald-400 font-extrabold tabular-nums">
                  Slot #{selectedSlot}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white/65">Player IGN / UID</span>
                <span className="text-white font-bold tabular-nums">
                  {ffIgn} ({ffUid})
                </span>
              </div>
              {partnerIgn.trim() && (
                <div className="flex justify-between py-1">
                  <span className="text-white/65">Partner IGN</span>
                  <span className="text-white font-bold">{partnerIgn}</span>
                </div>
              )}
              <div className="flex justify-between py-1 border-t border-emerald-500/20 pt-2">
                <span className="text-white/65">Entry Fee</span>
                <span className="text-amber-300 font-extrabold tabular-nums">
                  {isCoinMatch ? `${coinFee} COINS` : isFreeMatch ? 'FREE' : `৳${tournament.entryFee}`}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white/65">
                  {isCoinMatch ? 'Remaining Coins After Join' : 'Remaining Balance After Join'}
                </span>
                <span className="text-emerald-300 font-extrabold tabular-nums">
                  {isCoinMatch
                    ? `${Math.max(0, userCoins - coinFee)} Coins`
                    : `৳${Math.max(0, Number((profile.walletBalance - tournament.entryFee).toFixed(2)))}`}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom PROCEED / NEXT Bar (outside bottom nav stacking context) */}
      <div className="shrink-0 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-emerald-500/20 bg-[#040807]/95 backdrop-blur-md">
        <div className="max-w-2xl mx-auto space-y-2">
          {joinStep === 1 && (
            <div className="text-center text-[11px] font-semibold text-emerald-200/75 tabular-nums">
              {selectedSlot
                ? `Slot #${selectedSlot} Selected · Tap PROCEED to continue`
                : 'Tap any available slot number above'}
            </div>
          )}
          <button
            type="button"
            disabled={joining || (joinStep === 1 && !selectedSlot)}
            onClick={handleStepProceed}
            className="w-full min-h-[52px] rounded-2xl bg-emerald-500 text-[#040807] font-extrabold text-sm tracking-wide hover:bg-emerald-400 transition-all disabled:opacity-40 cursor-pointer shadow-[0_8px_28px_rgba(16,185,129,0.4)] active:scale-[0.99] inline-flex items-center justify-center gap-2"
          >
            <span>
              {joining
                ? 'LOCKING SLOT...'
                : joinStep === 4
                  ? isCoinMatch
                    ? `CONFIRM & JOIN (${coinFee} COINS)`
                    : isFreeMatch
                      ? 'CONFIRM & JOIN FREE'
                      : `CONFIRM & JOIN (৳${tournament.entryFee})`
                  : 'PROCEED'}
            </span>
            {!joining && joinStep < 4 && <ChevronRight className="w-4 h-4 stroke-[2.5]" />}
          </button>
        </div>
      </div>
    </div>
  );
}
