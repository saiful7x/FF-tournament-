import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  Clock,
  Copy,
  Crosshair,
  Image as ImageIcon,
  Key,
  Plus,
  ShieldAlert,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  AppConfig,
  DEFAULT_APP_CONFIG,
  MODE_IMAGES,
  MODE_LABELS,
  Registration,
  sanitizeDisplayImageUrl,
  SlotBooking,
  Tournament,
  TournamentMode,
  TournamentRoomSecret,
  TournamentStatus,
  UserProfile,
} from '../lib/types';
import { CyberCore3D } from './CyberScene3D';
import { TiltCard3D } from './TiltCard3D';

interface TournamentsViewProps {
  profile: UserProfile;
  tournaments: Tournament[];
  appConfig: AppConfig;
  isAdmin: boolean;
  onNavigateDeposit: () => void;
}

function useNowTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function formatCountdown(startsAtIso: string | undefined, fallbackText: string, nowMs: number): string {
  if (!startsAtIso) return fallbackText;
  const target = Date.parse(startsAtIso);
  if (Number.isNaN(target)) return fallbackText;
  const diff = target - nowMs;
  if (diff <= 0) return 'Starting / Live';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (days > 0) return `${days}d ${hh}h ${mm}m ${ss}s`;
  return `${hh}h ${mm}m ${ss}s`;
}

const MODE_THEME: Record<
  'all' | TournamentMode,
  { label: string; active: string; inactive: string }
> = {
  all: {
    label: 'All Modes',
    active:
      'bg-emerald-500 text-[#040807] border-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.55)]',
    inactive:
      'bg-emerald-950/35 text-emerald-200 border-emerald-500/30 hover:border-emerald-400/70 hover:text-white',
  },
  br_solo: {
    label: 'BR Solo',
    active:
      'bg-cyan-400 text-[#040807] border-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.55)]',
    inactive:
      'bg-cyan-950/35 text-cyan-200 border-cyan-500/35 hover:border-cyan-400/75 hover:text-white',
  },
  br_duo: {
    label: 'BR Duo',
    active:
      'bg-lime-400 text-[#040807] border-lime-200 shadow-[0_0_24px_rgba(163,230,53,0.55)]',
    inactive:
      'bg-lime-950/35 text-lime-200 border-lime-500/35 hover:border-lime-400/75 hover:text-white',
  },
  lone_wolf: {
    label: 'Lone Wolf',
    active:
      'bg-amber-400 text-[#040807] border-amber-200 shadow-[0_0_24px_rgba(251,191,36,0.55)]',
    inactive:
      'bg-amber-950/35 text-amber-200 border-amber-500/35 hover:border-amber-400/75 hover:text-white',
  },
  cs: {
    label: 'Clash Squad',
    active:
      'bg-orange-400 text-[#040807] border-orange-200 shadow-[0_0_24px_rgba(251,146,60,0.55)]',
    inactive:
      'bg-orange-950/35 text-orange-200 border-orange-500/35 hover:border-orange-400/75 hover:text-white',
  },
};

export function TournamentsView({
  profile,
  tournaments,
  appConfig,
  isAdmin,
  onNavigateDeposit,
}: TournamentsViewProps) {
  const [modeFilter, setModeFilter] = useState<'all' | TournamentMode>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TournamentStatus>('all');
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const nowMs = useNowTick();

  useEffect(() => {
    setBannerImgFailed(false);
  }, [appConfig.arenaBannerImage]);

  const defaultBannerImage =
    DEFAULT_APP_CONFIG.arenaBannerImage || './src/assets/images/hero_tactical_arena_1795866094051.jpg';
  const bannerImageSrc = bannerImgFailed
    ? defaultBannerImage
    : sanitizeDisplayImageUrl(appConfig.arenaBannerImage, defaultBannerImage);
  const bannerTag = (appConfig.arenaBannerTag || '').trim() || DEFAULT_APP_CONFIG.arenaBannerTag;
  const bannerTitle =
    (appConfig.arenaBannerTitle || '').trim() || DEFAULT_APP_CONFIG.arenaBannerTitle;
  const bannerSubtitle =
    (appConfig.arenaBannerSubtitle || '').trim() || DEFAULT_APP_CONFIG.arenaBannerSubtitle;

  const selectedTournament = useMemo(
    () => tournaments.find((t) => t.id === selectedTournamentId) || null,
    [tournaments, selectedTournamentId]
  );

  const filteredTournaments = useMemo(() => {
    return tournaments.filter((t) => {
      if (modeFilter !== 'all' && t.mode !== modeFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      return true;
    });
  }, [tournaments, modeFilter, statusFilter]);

  const activeCount = useMemo(
    () => tournaments.filter((t) => t.status === 'upcoming' || t.status === 'live').length,
    [tournaments]
  );

  const totalPrizePool = useMemo(
    () =>
      tournaments
        .filter((t) => t.status !== 'cancelled')
        .reduce((sum, t) => sum + (Number(t.prizePool) || 0), 0),
    [tournaments]
  );

  const handleSeedStarterMatches = async () => {
    if (!isAdmin || seeding) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      const now = Date.now();
      const starters: Array<{
        title: string;
        mode: TournamentMode;
        mapName: string;
        imageUrl: string;
        entryFee: number;
        prizePool: number;
        perKillPrize: number;
        prize1st: string;
        prize2nd: string;
        prize3rd: string;
        maxSlots: number;
        scheduledAt: string;
        startsAtIso: string;
        rulesText: string;
      }> = [
        {
          title: 'Bermuda Night Raid — Solo',
          mode: 'br_solo',
          mapName: 'Bermuda',
          imageUrl: MODE_IMAGES.br_solo,
          entryFee: 50,
          prizePool: 1800,
          perKillPrize: 20,
          prize1st: '৳900',
          prize2nd: '৳500',
          prize3rd: '৳400',
          maxSlots: 48,
          scheduledAt: 'In 2 Hours',
          startsAtIso: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
          rulesText: 'No emulator or third-party scripts. Teaming results in instant ban.',
        },
        {
          title: 'Purgatory Duo Scrims',
          mode: 'br_duo',
          mapName: 'Purgatory',
          imageUrl: MODE_IMAGES.br_duo,
          entryFee: 100,
          prizePool: 2200,
          perKillPrize: 25,
          prize1st: '৳1200',
          prize2nd: '৳650',
          prize3rd: '৳350',
          maxSlots: 24,
          scheduledAt: 'In 3.5 Hours',
          startsAtIso: new Date(now + 3.5 * 60 * 60 * 1000).toISOString(),
          rulesText: 'Standard BR Duo rules. Partner IGN must match in-game lobby.',
        },
        {
          title: 'Iron Cage 1v1 Lone Wolf',
          mode: 'lone_wolf',
          mapName: 'Iron Cage',
          imageUrl: MODE_IMAGES.lone_wolf,
          entryFee: 80,
          prizePool: 140,
          perKillPrize: 0,
          prize1st: '৳140',
          prize2nd: '৳0',
          prize3rd: '৳0',
          maxSlots: 2,
          scheduledAt: 'In 5 Hours',
          startsAtIso: new Date(now + 5 * 60 * 60 * 1000).toISOString(),
          rulesText: 'Headshot skill match. First to 5 rounds wins full prize.',
        },
        {
          title: 'Clash Squad 4v4 Rush Cup',
          mode: 'cs',
          mapName: 'Kalahari',
          imageUrl: MODE_IMAGES.cs,
          entryFee: 200,
          prizePool: 350,
          perKillPrize: 0,
          prize1st: '৳350',
          prize2nd: '৳0',
          prize3rd: '৳0',
          maxSlots: 2,
          scheduledAt: 'In 6 Hours',
          startsAtIso: new Date(now + 6 * 60 * 60 * 1000).toISOString(),
          rulesText: 'Limited ammo mode ON. Character skills enabled. Best of 13 rounds.',
        },
      ];

      for (const item of starters) {
        const id = generateSafeId('match');
        const tRef = doc(db, 'tournaments', id);
        batch.set(tRef, {
          id,
          ...item,
          joinedCount: 0,
          status: 'upcoming',
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const secretRef = doc(db, 'tournaments', id, 'secrets', 'room');
        batch.set(secretRef, {
          roomId: '',
          roomPassword: '',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'tournaments');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Arena Banner Photo Only (Clean Visual Showcase) */}
      <section className="rounded-2xl glass-panel overflow-hidden border border-emerald-500/25">
        <div className="relative w-full h-44 sm:h-60 lg:h-72 bg-[#040807] overflow-hidden">
          <img
            src={bannerImageSrc}
            alt={bannerTitle || 'FF-OPS Arena Banner'}
            referrerPolicy="no-referrer"
            onError={() => setBannerImgFailed(true)}
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* Highlighted 3D Color Mode Selector + Status Filter */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-emerald-500/20 pb-4">
        <div
          className="flex items-center gap-2 p-1.5 glass-panel rounded-2xl overflow-x-auto"
          style={{ perspective: '800px' }}
        >
          {(['all', 'br_solo', 'br_duo', 'lone_wolf', 'cs'] as const).map((key) => {
            const theme = MODE_THEME[key];
            const isActive = modeFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setModeFilter(key)}
                className={`min-h-[42px] px-4 py-2 text-xs font-semibold rounded-xl border transition-all duration-200 transform-gpu whitespace-nowrap shrink-0 cursor-pointer hover:-translate-y-0.5 hover:scale-[1.03] active:scale-[0.98] ${
                  isActive ? `${theme.active} -translate-y-0.5` : theme.inactive
                }`}
              >
                {theme.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 p-1 glass-panel rounded-xl self-start">
          {(
            [
              ['all', 'All Status'],
              ['upcoming', 'Upcoming'],
              ['live', 'Live'],
              ['completed', 'Results'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === key
                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                  : 'text-emerald-100/70 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Tournament Grid */}
      {filteredTournaments.length === 0 ? (
        <div className="p-10 rounded-2xl glass-panel text-center space-y-4">
          <div className="text-sm font-semibold text-white">
            No Tournaments Found in This View
          </div>
          <p className="text-xs text-emerald-100/65 max-w-md mx-auto">
            {tournaments.length === 0
              ? 'No tournament lobbies have been published yet.'
              : 'Try adjusting your game mode or status filters above.'}
          </p>
          {isAdmin && tournaments.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedStarterMatches}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {seeding ? 'Creating Starter Matches...' : 'Create 4 Starter Tournaments'}
            </button>
          )}
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredTournaments.map((match) => {
            const slotsLeft = Math.max(0, match.maxSlots - match.joinedCount);
            const fillPct = Math.min(100, Math.round((match.joinedCount / match.maxSlots) * 100));
            const coverSrc = match.imageUrl || MODE_IMAGES[match.mode];
            const countdownLabel = formatCountdown(match.startsAtIso, match.scheduledAt, nowMs);
            const modeColor =
              match.mode === 'br_solo'
                ? 'text-cyan-400'
                : match.mode === 'br_duo'
                  ? 'text-lime-400'
                  : match.mode === 'lone_wolf'
                    ? 'text-amber-400'
                    : 'text-orange-400';

            const isCompleted = match.status === 'completed';
            const isCancelled = match.status === 'cancelled';

            return (
              <TiltCard3D
                key={match.id}
                className="rounded-2xl glass-panel hover:border-emerald-400/60 transition-colors"
              >
                <article className="h-full flex flex-col justify-between">
                  <div>
                    <div className="relative h-44 bg-[#040807] overflow-hidden">
                      {!failedImages[match.id] ? (
                        <img
                          src={coverSrc}
                          alt={match.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [match.id]: true }))
                          }
                          className="w-full h-full object-cover opacity-85"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-[#040807] to-teal-950 flex flex-col items-center justify-center gap-2 text-emerald-400/70">
                          <ImageIcon className="w-7 h-7" />
                          <span className="text-xs font-medium">{MODE_LABELS[match.mode]}</span>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#091310] via-[#091310]/45 to-emerald-950/20" />
                    </div>

                    <div className="p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2 text-xs text-emerald-100/70">
                        <div className="flex items-center gap-2">
                          <span className={`${modeColor} font-semibold`}>
                            {MODE_LABELS[match.mode]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{match.mapName}</span>
                        </div>
                        <span
                          className={
                            match.status === 'live'
                              ? 'text-amber-300 font-semibold'
                              : match.status === 'completed'
                                ? 'text-emerald-100/80'
                                : 'text-emerald-400'
                          }
                        >
                          {match.status.charAt(0).toUpperCase() + match.status.slice(1)}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <h3 className="text-base font-bold text-white leading-snug">
                          {match.title}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs text-emerald-300 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>Starts: {countdownLabel}</span>
                        </div>
                      </div>

                      {/* 1st / 2nd / 3rd Prize Highlights */}
                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl glass-subpanel text-[11px]">
                        <div>
                          <div className="text-amber-300/80">1st Prize</div>
                          <div className="text-white font-bold tabular-nums mt-0.5 truncate">
                            {match.prize1st || `৳${match.prizePool}`}
                          </div>
                        </div>
                        <div>
                          <div className="text-emerald-200/70">2nd Prize</div>
                          <div className="text-white font-semibold tabular-nums mt-0.5 truncate">
                            {match.prize2nd || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-emerald-200/60">3rd Prize</div>
                          <div className="text-white font-semibold tabular-nums mt-0.5 truncate">
                            {match.prize3rd || '—'}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3 pt-2 border-t border-emerald-500/20 text-xs">
                        <div>
                          <div className="text-emerald-200/55">Total Pool</div>
                          <div className="text-emerald-400 font-bold mt-0.5 tabular-nums">
                            ৳{match.prizePool}
                          </div>
                        </div>
                        <div>
                          <div className="text-emerald-200/55">Per Kill</div>
                          <div className="text-white font-semibold mt-0.5 tabular-nums">
                            ৳{match.perKillPrize}
                          </div>
                        </div>
                        <div>
                          <div className="text-emerald-200/55">Entry Fee</div>
                          <div className="text-white font-semibold mt-0.5 tabular-nums">
                            {match.entryFee === 0 ? 'Free' : `৳${match.entryFee}`}
                          </div>
                        </div>
                      </div>

                      {/* Proportional Slot Fill Progress Line */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-emerald-100 font-medium tabular-nums">
                            {match.joinedCount} / {match.maxSlots} Joined
                          </span>
                          <span className="text-emerald-200/70 tabular-nums">
                            {slotsLeft} slots left
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#040807] border border-emerald-500/20 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 shadow-[0_0_12px_rgba(52,211,153,0.85)] transition-all duration-300"
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Highlighted Join Match CTA */}
                  <div className="px-5 pb-5">
                    <button
                      type="button"
                      onClick={() => setSelectedTournamentId(match.id)}
                      className={`w-full min-h-[48px] py-3 px-4 rounded-xl text-xs font-extrabold tracking-wide transition-all cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-2 ${
                        isCompleted || isCancelled
                          ? 'glass-subpanel text-emerald-100 hover:border-emerald-400 hover:text-white'
                          : 'bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] shadow-[0_8px_28px_rgba(16,185,129,0.45)] ring-2 ring-emerald-300/60 hover:brightness-110 active:scale-[0.99]'
                      }`}
                    >
                      <Crosshair className="w-4 h-4 shrink-0" />
                      <span>
                        {isCompleted
                          ? 'View Match Results'
                          : isCancelled
                            ? 'Match Cancelled'
                            : match.status === 'live'
                              ? 'LIVE LOBBY · View Room'
                              : match.entryFee === 0
                                ? 'JOIN FREE MATCH · Select Slot'
                                : `JOIN MATCH · ৳${match.entryFee} Entry`}
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </article>
              </TiltCard3D>
            );
          })}
        </section>
      )}

      {/* Bottom Arena Summary & Live Stats (Moved below matches as requested) */}
      <section className="space-y-4 pt-2 border-t border-emerald-500/20">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl glass-panel space-y-1">
            <div className="text-xs text-emerald-200/65">Open & Live Matches</div>
            <div className="text-xl font-bold text-white tabular-nums">{activeCount}</div>
          </div>
          <div className="p-4 rounded-xl glass-panel space-y-1">
            <div className="text-xs text-emerald-200/65">Active Prize Pool</div>
            <div className="text-xl font-bold text-emerald-400 tabular-nums">
              ৳{totalPrizePool.toLocaleString()}
            </div>
          </div>
          <div className="p-4 rounded-xl glass-panel space-y-1">
            <div className="text-xs text-emerald-200/65">Wallet Balance</div>
            <div className="text-xl font-bold text-white tabular-nums">
              ৳{profile.walletBalance.toLocaleString()}
            </div>
          </div>
          <div className="p-4 rounded-xl glass-panel space-y-1">
            <div className="text-xs text-emerald-200/65">Your Unique Player ID</div>
            <div className="text-xl font-bold text-emerald-400 tabular-nums">
              {profile.playerCode}
            </div>
          </div>
        </div>

        <TiltCard3D className="rounded-2xl glass-panel">
          <div className="p-6 lg:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="text-xs text-emerald-400 font-semibold">{bannerTag}</div>
              <h1 className="text-xl lg:text-2xl font-bold text-white leading-tight [text-wrap:balance]">
                {bannerTitle}
              </h1>
              <p className="text-xs lg:text-sm text-emerald-100/80 leading-relaxed">
                {bannerSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('upcoming');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-[0_0_24px_rgba(16,185,129,0.35)]"
                >
                  Browse Open Matches
                </button>
                <button
                  type="button"
                  onClick={onNavigateDeposit}
                  className="min-h-[44px] px-4 py-2 rounded-lg glass-subpanel text-emerald-100 text-xs font-medium hover:border-emerald-400/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Deposit Funds
                </button>
              </div>
            </div>
            <CyberCore3D className="hidden lg:flex shrink-0 scale-90" />
          </div>
        </TiltCard3D>
      </section>

      {selectedTournament && (
        <TournamentDetailModal
          tournament={selectedTournament}
          profile={profile}
          isAdmin={isAdmin}
          nowMs={nowMs}
          onClose={() => setSelectedTournamentId(null)}
          onNavigateDeposit={() => {
            setSelectedTournamentId(null);
            onNavigateDeposit();
          }}
        />
      )}
    </div>
  );
}

function TournamentDetailModal({
  tournament,
  profile,
  isAdmin,
  nowMs,
  onClose,
  onNavigateDeposit,
}: {
  tournament: Tournament;
  profile: UserProfile;
  isAdmin: boolean;
  nowMs: number;
  onClose: () => void;
  onNavigateDeposit: () => void;
}) {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [slotBookings, setSlotBookings] = useState<SlotBooking[]>([]);
  const [roomSecret, setRoomSecret] = useState<TournamentRoomSecret | null>(null);

  // 2-Step Join State: Step 1 = details form, Step 2 = interactive slot picker & payment
  const [joinStep, setJoinStep] = useState<'details' | 'slot'>('details');
  const [ffIgn, setFfIgn] = useState(profile.ffIgn || '');
  const [ffUid, setFfUid] = useState(profile.ffUid || '');
  const [partnerIgn, setPartnerIgn] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);

  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
      () => {
        // Fallback smoothly to registrations if slots list isn't populated yet
      }
    );

    return () => {
      unsubReg();
      unsubSlots();
    };
  }, [tournament.id]);

  useEffect(() => {
    if (!myRegistration && !isAdmin) {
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
      () => {
        setRoomSecret(null);
      }
    );
    return () => unsub();
  }, [tournament.id, myRegistration, isAdmin]);

  // Combined map of taken slots from both SlotBooking locks and Registrations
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

  const handleCopy = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(label);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore
    }
  };

  const handleNextToSlotPicker = (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    if (profile.isBlocked) {
      setJoinError('Your account is currently blocked by the administrator.');
      return;
    }
    if (!ffIgn.trim() || !ffUid.trim()) {
      setJoinError('Free Fire IGN and Free Fire UID are required before selecting a slot.');
      return;
    }
    setJoinStep('slot');
  };

  const handleConfirmSlotAndPay = async () => {
    setJoinError(null);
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
      return;
    }
    if (profile.walletBalance < tournament.entryFee) {
      setJoinError('Insufficient wallet balance. Please deposit funds first.');
      return;
    }
    if (tournament.joinedCount >= tournament.maxSlots) {
      setJoinError('All slots for this tournament are full.');
      return;
    }

    setJoining(true);
    try {
      const batch = writeBatch(db);
      const userRef = doc(db, 'users', profile.uid);
      const tourneyRef = doc(db, 'tournaments', tournament.id);
      const slotRef = doc(db, 'tournaments', tournament.id, 'slots', String(selectedSlot));
      const regRef = doc(db, 'tournaments', tournament.id, 'registrations', profile.uid);

      const nextBalance = Number((profile.walletBalance - tournament.entryFee).toFixed(2));

      batch.update(userRef, {
        walletBalance: nextBalance,
        matchesPlayed: increment(1),
        lastMatchId: tournament.id,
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
        playerCode: profile.playerCode,
        ffIgn: ffIgn.trim(),
        bookedAt: serverTimestamp(),
      });

      batch.set(regRef, {
        tournamentId: tournament.id,
        uid: profile.uid,
        playerCode: profile.playerCode,
        accountName: profile.displayName,
        ffIgn: ffIgn.trim(),
        ffUid: ffUid.trim(),
        partnerIgn: partnerIgn.trim(),
        slotNumber: selectedSlot,
        entryPaid: tournament.entryFee,
        placement: 0,
        kills: 0,
        prizeWon: 0,
        payoutCredited: false,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (tournament.entryFee > 0) {
        const txId = generateSafeId('tx');
        const txRef = doc(db, 'transactions', txId);
        batch.set(txRef, {
          id: txId,
          uid: profile.uid,
          playerCode: profile.playerCode,
          accountName: profile.displayName,
          type: 'entry_fee',
          amount: tournament.entryFee,
          method: 'wallet',
          tournamentId: tournament.id,
          status: 'approved',
          adminNote: `Slot #${selectedSlot} · ${tournament.title}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `tournaments/${tournament.id}/registrations/${profile.uid}`
      );
    } finally {
      setJoining(false);
    }
  };

  const sortedResults = useMemo(() => {
    return [...registrations].sort((a, b) => {
      if (a.placement > 0 && b.placement > 0) return a.placement - b.placement;
      if (a.prizeWon !== b.prizeWon) return b.prizeWon - a.prizeWon;
      return a.slotNumber - b.slotNumber;
    });
  }, [registrations]);

  const fillPct = Math.min(100, Math.round((tournament.joinedCount / tournament.maxSlots) * 100));
  const countdownText = formatCountdown(tournament.startsAtIso, tournament.scheduledAt, nowMs);
  const allSlotNumbers = useMemo(
    () => Array.from({ length: tournament.maxSlots }, (_, i) => i + 1),
    [tournament.maxSlots]
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-4xl glass-panel rounded-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-emerald-500/20 bg-[#040807]/85">
          <div className="space-y-0.5">
            <div className="text-xs text-emerald-400 font-semibold">
              {MODE_LABELS[tournament.mode]} · {tournament.mapName} · Starts: {countdownText}
            </div>
            <h2 className="text-lg font-bold text-white">{tournament.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-emerald-200/70 hover:text-white hover:bg-emerald-500/15 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {/* Live Countdown + Slot Fill Line */}
          <div className="p-4 rounded-xl glass-subpanel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold tabular-nums">
                <Clock className="w-4 h-4 text-emerald-400" />
                <span>Start Countdown: {countdownText}</span>
              </div>
              <div className="text-white font-semibold tabular-nums">
                {tournament.joinedCount} / {tournament.maxSlots} Joined ({Math.max(0, tournament.maxSlots - tournament.joinedCount)} Open)
              </div>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#040807] border border-emerald-500/25 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 shadow-[0_0_14px_rgba(52,211,153,0.8)] transition-all duration-300"
                style={{ width: `${fillPct}%` }}
              />
            </div>
          </div>

          {/* 1st / 2nd / 3rd Prize Breakdown + Entry Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 p-4 rounded-xl glass-subpanel text-xs">
            <div>
              <div className="text-amber-300/80 flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                <span>1st Prize</span>
              </div>
              <div className="text-sm font-bold text-amber-300 tabular-nums mt-0.5">
                {tournament.prize1st || `৳${tournament.prizePool}`}
              </div>
            </div>
            <div>
              <div className="text-emerald-200/70">2nd Prize</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {tournament.prize2nd || '—'}
              </div>
            </div>
            <div>
              <div className="text-emerald-200/60">3rd Prize</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {tournament.prize3rd || '—'}
              </div>
            </div>
            <div>
              <div className="text-emerald-200/55">Total Pool</div>
              <div className="text-sm font-bold text-emerald-400 tabular-nums mt-0.5">
                ৳{tournament.prizePool}
              </div>
            </div>
            <div>
              <div className="text-emerald-200/55">Per Kill</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                ৳{tournament.perKillPrize}
              </div>
            </div>
            <div>
              <div className="text-emerald-200/55">Entry Fee</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {tournament.entryFee === 0 ? 'Free' : `৳${tournament.entryFee}`}
              </div>
            </div>
          </div>

          {(myRegistration || isAdmin) && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/40 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                  <Key className="w-4 h-4" />
                  <span>Custom Room Credentials</span>
                </div>
                {myRegistration && (
                  <span className="text-xs text-emerald-100 font-semibold tabular-nums">
                    Your Locked Slot #{myRegistration.slotNumber}
                  </span>
                )}
              </div>

              {roomSecret && roomSecret.roomId ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="flex items-center justify-between p-3 rounded-lg glass-subpanel">
                    <div>
                      <div className="text-emerald-200/55">Room ID</div>
                      <div className="text-white font-bold tabular-nums mt-0.5">
                        {roomSecret.roomId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('roomId', roomSecret.roomId)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedKey === 'roomId' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg glass-subpanel">
                    <div>
                      <div className="text-emerald-200/55">Password</div>
                      <div className="text-white font-bold tabular-nums mt-0.5">
                        {roomSecret.roomPassword || 'Open'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('roomPass', roomSecret.roomPassword)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedKey === 'roomPass' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-emerald-100/75">
                  Room ID and Password will appear here 10 minutes before match launch.
                </p>
              )}
            </div>
          )}

          {/* 2-Step Registration Flow */}
          {!myRegistration && tournament.status === 'upcoming' && (
            <div className="p-5 rounded-xl glass-subpanel space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Crosshair className="w-4 h-4 text-emerald-400" />
                  <span>
                    {joinStep === 'details'
                      ? 'Step 1 of 2 · Player Identity Details'
                      : 'Step 2 of 2 · Choose Your Custom Slot & Pay Entry'}
                  </span>
                </h3>
                <span className="text-xs text-emerald-200/70 tabular-nums">
                  Wallet: ৳{profile.walletBalance.toLocaleString()}
                </span>
              </div>

              {profile.isBlocked ? (
                <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Account blocked: {profile.blockReason || 'Contact Admin.'}</span>
                </div>
              ) : joinStep === 'details' ? (
                <form onSubmit={handleNextToSlotPicker} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs text-emerald-100/80">Free Fire In-Game Name (IGN)</span>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={ffIgn}
                        onChange={(e) => setFfIgn(e.target.value)}
                        placeholder="Exact FF IGN"
                        className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs text-emerald-100/80">Free Fire UID</span>
                      <input
                        type="text"
                        required
                        maxLength={30}
                        value={ffUid}
                        onChange={(e) => setFfUid(e.target.value)}
                        placeholder="e.g. 2481920451"
                        className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white tabular-nums focus:outline-none focus:border-emerald-400"
                      />
                    </label>
                  </div>

                  {(tournament.mode === 'br_duo' || tournament.mode === 'cs') && (
                    <label className="block space-y-1">
                      <span className="text-xs text-emerald-100/80">
                        {tournament.mode === 'br_duo'
                          ? 'Duo Partner IGN'
                          : 'Squad Tag / Teammate IGNs'}
                      </span>
                      <input
                        type="text"
                        maxLength={40}
                        value={partnerIgn}
                        onChange={(e) => setPartnerIgn(e.target.value)}
                        placeholder="Optional teammate reference"
                        className="w-full px-3 py-2.5 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white focus:outline-none focus:border-emerald-400"
                      />
                    </label>
                  )}

                  {joinError && (
                    <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-300">
                      {joinError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="text-xs text-emerald-200/70 tabular-nums">
                      Entry Fee: <span className="text-white font-semibold">৳{tournament.entryFee}</span>
                    </div>
                    <button
                      type="submit"
                      disabled={tournament.joinedCount >= tournament.maxSlots}
                      className="min-h-[44px] px-5 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-2 shadow-[0_0_20px_rgba(16,185,129,0.3)]"
                    >
                      <span>Next: Select Your Slot</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-100/80">
                    <span>
                      Tap any open number to claim your preferred slot. Crossed (<strong className="text-red-400">X</strong>) slots are already booked.
                    </span>
                    <div className="flex items-center gap-3 text-[11px]">
                      <span className="text-emerald-400">Open</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-400">X = Taken</span>
                    </div>
                  </div>

                  {/* Interactive Slot Picker Grid */}
                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 max-h-60 overflow-y-auto p-1">
                    {allSlotNumbers.map((slotNum) => {
                      const occupant = takenSlotsMap.get(slotNum);
                      const isTaken = Boolean(occupant);
                      const isChosen = selectedSlot === slotNum;
                      return (
                        <button
                          key={slotNum}
                          type="button"
                          disabled={isTaken}
                          onClick={() => {
                            setSelectedSlot(slotNum);
                            setJoinError(null);
                          }}
                          title={
                            isTaken
                              ? `Slot #${slotNum} taken by ${occupant?.ffIgn}`
                              : `Select Slot #${slotNum}`
                          }
                          className={`min-h-[44px] rounded-xl border text-xs font-bold tabular-nums flex flex-col items-center justify-center transition-all duration-150 ${
                            isTaken
                              ? 'bg-red-950/40 border-red-500/40 text-red-400 cursor-not-allowed opacity-80'
                              : isChosen
                                ? 'bg-emerald-500 border-emerald-300 text-[#040807] shadow-[0_0_18px_rgba(16,185,129,0.5)] scale-[1.03] cursor-pointer'
                                : 'bg-[#040807]/85 border-emerald-500/25 text-emerald-100 hover:border-emerald-400 hover:text-white cursor-pointer'
                          }`}
                        >
                          {isTaken ? (
                            <>
                              <span className="text-sm leading-none font-extrabold text-red-400">
                                X
                              </span>
                              <span className="text-[10px] text-red-300/70 mt-0.5">
                                #{slotNum}
                              </span>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              {isChosen && <Check className="w-3 h-3" />}
                              #{slotNum}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {joinError && (
                    <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-300 flex items-center justify-between gap-3">
                      <span>{joinError}</span>
                      {profile.walletBalance < tournament.entryFee && (
                        <button
                          type="button"
                          onClick={onNavigateDeposit}
                          className="px-3 py-1.5 rounded bg-emerald-500 text-[#040807] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Deposit Now
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-emerald-500/20">
                    <button
                      type="button"
                      onClick={() => {
                        setJoinError(null);
                        setJoinStep('details');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-lg glass-panel text-emerald-100 text-xs font-medium hover:text-white cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>

                    {profile.walletBalance < tournament.entryFee ? (
                      <button
                        type="button"
                        onClick={onNavigateDeposit}
                        className="min-h-[44px] px-5 py-2 rounded-lg bg-amber-400 text-[#040807] text-xs font-semibold hover:bg-amber-300 transition-colors cursor-pointer"
                      >
                        Balance Low (Need ৳{tournament.entryFee}) · Go to Deposit
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={joining || !selectedSlot}
                        onClick={handleConfirmSlotAndPay}
                        className="min-h-[44px] px-5 py-2 rounded-lg bg-emerald-500 text-[#040807] text-xs font-semibold hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50 shadow-[0_0_24px_rgba(16,185,129,0.35)]"
                      >
                        {joining
                          ? 'Confirming Slot...'
                          : selectedSlot
                            ? `Confirm Slot #${selectedSlot} & Pay ৳${tournament.entryFee}`
                            : 'Select a Slot Above'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Participants / Official Results Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                {tournament.status === 'completed' ? (
                  <Trophy className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Users className="w-4 h-4 text-emerald-400" />
                )}
                <span>
                  {tournament.status === 'completed'
                    ? 'Official Match Results & Prize Distribution'
                    : 'Registered Participants'}
                </span>
              </h3>
              <span className="text-xs text-emerald-200/65 tabular-nums">
                {registrations.length} Players
              </span>
            </div>

            {registrations.length === 0 ? (
              <div className="p-6 rounded-xl glass-subpanel text-center text-xs text-emerald-200/65">
                No participants have registered for this match yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-emerald-500/20">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Slot</th>
                      <th className="py-2.5 px-3 font-medium">Player ID</th>
                      <th className="py-2.5 px-3 font-medium">Account / FF IGN</th>
                      <th className="py-2.5 px-3 font-medium">FF UID</th>
                      <th className="py-2.5 px-3 font-medium text-right">Rank</th>
                      <th className="py-2.5 px-3 font-medium text-right">Kills</th>
                      <th className="py-2.5 px-3 font-medium text-right">Prize Won</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-500/15 bg-[#091310]/65">
                    {sortedResults.map((reg) => (
                      <tr key={reg.uid} className="hover:bg-emerald-500/10">
                        <td className="py-2.5 px-3 tabular-nums text-emerald-100/80">
                          #{reg.slotNumber}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-emerald-400 font-medium">
                          {reg.playerCode}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-white font-medium">{reg.ffIgn}</div>
                          <div className="text-[11px] text-emerald-200/50">{reg.accountName}</div>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-emerald-100/80">
                          {reg.ffUid}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-emerald-100">
                          {reg.placement > 0 ? `#${reg.placement}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-emerald-100">
                          {reg.kills}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-400">
                          {reg.prizeWon > 0 ? `৳${reg.prizeWon}` : '৳0'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Match Rules Explicitly Placed at the Bottom */}
          {tournament.rulesText && (
            <div className="p-4 rounded-xl glass-subpanel text-xs text-emerald-100/80 space-y-1.5 border border-emerald-500/20">
              <div className="text-emerald-400 font-semibold">Match Rules & Guidelines</div>
              <p className="leading-relaxed">{tournament.rulesText}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
