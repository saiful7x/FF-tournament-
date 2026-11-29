import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowDownToLine,
  Bell,
  Crosshair,
  ExternalLink,
  Headphones,
  LogOut,
  MessageSquare,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trophy,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthGate } from './components/AuthGate';
import { BinaryRain } from './components/BinaryRain';
import { ChatView } from './components/ChatView';
import { AmbientLighting } from './components/CyberScene3D';
import { DepositView } from './components/DepositView';
import { LeaderboardView } from './components/LeaderboardView';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProfileView } from './components/ProfileView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { TournamentsView } from './components/TournamentsView';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  generatePlayerCode,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  AppConfig,
  DEFAULT_APP_CONFIG,
  normalizeExternalTelegramUrl,
  NotificationItem,
  PaymentMethodConfig,
  Tournament,
  TransactionRecord,
  UserProfile,
} from './lib/types';

type ActiveTab = 'tournaments' | 'deposit' | 'leaderboard' | 'chat' | 'profile' | 'admin';

function toMillis(ts: unknown): number {
  const maybe = ts as { toMillis?: () => number } | undefined;
  return maybe && typeof maybe.toMillis === 'function' ? maybe.toMillis() : 0;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [players, setPlayers] = useState<UserProfile[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [appConfig, setAppConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);

  const [isListedAdmin, setIsListedAdmin] = useState(false);

  const [welcomePopupOpen, setWelcomePopupOpen] = useState(false);
  const [popupLinkNotice, setPopupLinkNotice] = useState<string | null>(null);
  const [supportTipOpen, setSupportTipOpen] = useState(false);
  const shownWelcomeForUidRef = useRef<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('tournaments');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [readBroadcastIds, setReadBroadcastIds] = useState<string[]>([]);
  const [liveToast, setLiveToast] = useState<NotificationItem | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifLoadRef = useRef(true);

  useEffect(() => {
    const activeTheme = appConfig.appTheme || 'emerald_ops';
    document.documentElement.dataset.theme = activeTheme;
  }, [appConfig.appTheme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setIsListedAdmin(false);
        setTournaments([]);
        setPlayers([]);
        setTransactions([]);
        setNotifications([]);
        setPaymentMethods([]);
        setAppConfig(DEFAULT_APP_CONFIG);
        setWelcomePopupOpen(false);
        setSupportTipOpen(false);
        shownWelcomeForUidRef.current = null;
        setActiveTab('tournaments');
        initialNotifLoadRef.current = true;
        seenNotifIdsRef.current.clear();
      }
    });
    return () => unsub();
  }, []);

  // Admin visibility: Primary verified super admin OR any Sub-Admin registered in /admins/{uid}
  const isPrimarySuperAdmin = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
  const isFirebaseAdmin = isPrimarySuperAdmin || isListedAdmin;

  // Ensure non-admin can never stay on 'admin' tab
  useEffect(() => {
    if (!isFirebaseAdmin && activeTab === 'admin') {
      setActiveTab('tournaments');
    }
  }, [isFirebaseAdmin, activeTab]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);
    const privateRef = doc(db, 'users', uid, 'private', 'info');

    async function ensureProfile() {
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const rawName =
            firebaseUser?.displayName ||
            firebaseUser?.email?.split('@')[0] ||
            'Operator';
          const parts = rawName.split('|').map((s) => s.trim());
          const cleanName = parts[0].slice(0, 50) || 'Operator';
          const parsedIgn = parts[1] ? parts[1].slice(0, 40) : '';

          await setDoc(userRef, {
            uid,
            playerCode: generatePlayerCode(uid),
            displayName: cleanName,
            ffIgn: parsedIgn,
            ffUid: '',
            photoURL: firebaseUser?.photoURL || '',
            walletBalance: 0,
            totalEarned: 0,
            matchesPlayed: 0,
            wins: 0,
            kills: 0,
            isBlocked: false,
            isChatMuted: false,
            blockReason: '',
            role: isPrimarySuperAdmin ? 'admin' : 'player',
            referredByUid: '',
            referredByCode: '',
            referralEarnings: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const privSnap = await getDoc(privateRef);
        if (!privSnap.exists()) {
          await setDoc(privateRef, {
            uid,
            email: firebaseUser?.email || '',
            phone: firebaseUser?.phoneNumber || '',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      }
    }

    ensureProfile();

    const unsubProfile = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }
    );

    const unsubTournaments = onSnapshot(
      query(collection(db, 'tournaments'), orderBy('createdAt', 'desc')),
      (snap) => {
        setTournaments(snap.docs.map((d) => d.data() as Tournament));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'tournaments');
      }
    );

    const unsubPlayers = onSnapshot(
      query(collection(db, 'users'), orderBy('totalEarned', 'desc'), limit(100)),
      (snap) => {
        setPlayers(snap.docs.map((d) => d.data() as UserProfile));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
    );

    const unsubTransactions = onSnapshot(
      query(collection(db, 'transactions'), where('uid', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as TransactionRecord)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setTransactions(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'transactions');
      }
    );

    const unsubNotifications = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('targetUid', 'in', [uid, 'all']),
        limit(40)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as NotificationItem)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

        if (initialNotifLoadRef.current) {
          for (const item of list) seenNotifIdsRef.current.add(item.id);
          initialNotifLoadRef.current = false;
        } else {
          const newest = list.find((n) => !seenNotifIdsRef.current.has(n.id));
          for (const item of list) seenNotifIdsRef.current.add(item.id);
          if (newest) {
            setLiveToast(newest);
            window.setTimeout(() => setLiveToast(null), 5000);
          }
        }

        setNotifications(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'notifications');
      }
    );

    const unsubPaymentMethods = onSnapshot(
      collection(db, 'paymentMethods'),
      (snap) => {
        setPaymentMethods(snap.docs.map((d) => d.data() as PaymentMethodConfig));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'paymentMethods');
      }
    );

    const unsubAppSettings = onSnapshot(
      doc(db, 'appSettings', 'public'),
      (snap) => {
        const merged: AppConfig = snap.exists()
          ? { ...DEFAULT_APP_CONFIG, ...(snap.data() as Partial<AppConfig>) }
          : DEFAULT_APP_CONFIG;
        setAppConfig(merged);

        if (shownWelcomeForUidRef.current !== uid) {
          shownWelcomeForUidRef.current = uid;
          if (merged.popupEnabled !== false) {
            setPopupLinkNotice(null);
            setWelcomePopupOpen(true);
          }
        }
      },
      () => {
        setAppConfig(DEFAULT_APP_CONFIG);
        if (shownWelcomeForUidRef.current !== uid) {
          shownWelcomeForUidRef.current = uid;
          setWelcomePopupOpen(true);
        }
      }
    );

    const unsubAdminDoc = onSnapshot(
      doc(db, 'admins', uid),
      (snap) => {
        setIsListedAdmin(snap.exists());
      },
      () => {
        setIsListedAdmin(false);
      }
    );

    return () => {
      unsubAdminDoc();
      unsubProfile();
      unsubTournaments();
      unsubPlayers();
      unsubTransactions();
      unsubNotifications();
      unsubPaymentMethods();
      unsubAppSettings();
    };
  }, [authReady, firebaseUser?.uid]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) =>
      n.targetUid === 'all' ? !readBroadcastIds.includes(n.id) : !n.isRead
    ).length;
  }, [notifications, readBroadcastIds]);

  const supportHref = useMemo(
    () => normalizeExternalTelegramUrl(appConfig.supportTelegram),
    [appConfig.supportTelegram]
  );
  const officialChannelHref = useMemo(
    () => normalizeExternalTelegramUrl(appConfig.officialChannelUrl),
    [appConfig.officialChannelUrl]
  );
  const supportGroupHref = useMemo(
    () => normalizeExternalTelegramUrl(appConfig.supportGroupUrl),
    [appConfig.supportGroupUrl]
  );

  const activeTheme = appConfig.appTheme || 'emerald_ops';

  if (!authReady) {
    return (
      <div className="min-h-screen theme-surface flex items-center justify-center p-6">
        <div className="text-xs text-emerald-400">Initializing FF-OPS Terminal...</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthGate />;
  }

  if (!profile) {
    return (
      <div className="min-h-screen theme-surface flex items-center justify-center p-6">
        <AmbientLighting theme={activeTheme} />
        <BinaryRain opacity={0.18} theme={activeTheme} />
        <div className="relative z-10 text-xs text-emerald-400">
          Syncing operator profile and unique Player ID...
        </div>
      </div>
    );
  }

  const navItems: Array<{
    key: ActiveTab;
    label: string;
    icon: typeof Crosshair;
  }> = [
    { key: 'tournaments', label: 'Arena', icon: Crosshair },
    { key: 'deposit', label: 'Deposit', icon: ArrowDownToLine },
    { key: 'leaderboard', label: 'Ranks', icon: Trophy },
    { key: 'chat', label: 'Chat', icon: MessageSquare },
    { key: 'profile', label: 'Profile', icon: UserIcon },
    ...(isFirebaseAdmin
      ? [{ key: 'admin' as const, label: 'Admin', icon: Shield }]
      : []),
  ];

  return (
    <div className="min-h-screen relative theme-surface flex flex-col cyber-grid-bg">
      <AmbientLighting theme={activeTheme} />
      <BinaryRain opacity={0.14} theme={activeTheme} />

      {/* Clean Non-Sticky Top Bar (3-Zone Contract) */}
      <header className="relative z-20 bg-black/65 backdrop-blur-xl border-b border-emerald-500/20">
        <div className="max-w-7xl mx-auto px-4 lg:px-8 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('tournaments')}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            FF-OPS
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-xs font-medium text-emerald-100/70">
            {navItems.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  activeTab === key
                    ? 'text-emerald-400 border-emerald-400 font-semibold'
                    : 'border-transparent hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={async () => {
                if (Capacitor.isNativePlatform()) {
                  await SocialLogin.logout({ provider: 'google' }).catch(() => {});
                }
                await signOut(auth);
              }}
              className="px-4 py-2 text-xs font-semibold text-[#040807] bg-emerald-500 rounded-lg hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.28)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>
      <OfflineIndicator />

      {/* Workspace Info Strip */}
      <div className="relative z-10 border-b border-emerald-500/15 bg-black/50 backdrop-blur-lg">
        <div className="max-w-7xl mx-auto px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-emerald-100/70">
            <span className="text-white font-semibold">{profile.displayName}</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400 font-semibold tabular-nums">
              {profile.playerCode}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="tabular-nums text-emerald-100 hover:text-emerald-400 transition-colors cursor-pointer"
            >
              Balance: ৳{profile.walletBalance.toLocaleString()}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-lg glass-subpanel text-emerald-100 hover:border-emerald-400/50 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Bell className="w-3.5 h-3.5 text-emerald-400" />
            <span>Alerts</span>
            {unreadCount > 0 && (
              <span className="text-emerald-400 font-bold tabular-nums">
                ({unreadCount})
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Blocked User Banner */}
      {profile.isBlocked && (
        <div className="relative z-10 bg-red-950/60 border-b border-red-500/40 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 lg:px-8 py-3 flex items-center gap-3 text-xs text-red-200">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <span>
              Your account ({profile.playerCode}) is currently suspended:{' '}
              {profile.blockReason || 'Contact the tournament administrator.'}
            </span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 lg:px-8 py-7 pb-28">
        {activeTab === 'tournaments' && (
          <TournamentsView
            profile={profile}
            tournaments={tournaments}
            appConfig={appConfig}
            isAdmin={isFirebaseAdmin}
            onNavigateDeposit={() => setActiveTab('deposit')}
            onOpenAlerts={() => setDrawerOpen(true)}
            onNavigateChat={() => setActiveTab('chat')}
            onNavigateProfile={() => setActiveTab('profile')}
          />
        )}

        {activeTab === 'deposit' && (
          <DepositView
            profile={profile}
            transactions={transactions}
            paymentMethods={paymentMethods}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView profile={profile} players={players} />
        )}

        {activeTab === 'chat' && (
          <ChatView
            profile={profile}
            tournaments={tournaments}
            players={players}
            isAdmin={isFirebaseAdmin}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            profile={profile}
            email={firebaseUser.email || ''}
            transactions={transactions}
            onNavigateDeposit={() => setActiveTab('deposit')}
          />
        )}

        {activeTab === 'admin' && isFirebaseAdmin && (
          <AdminPanel
            currentProfile={profile}
            currentEmail={firebaseUser.email || ''}
            isFirebaseAdmin={isFirebaseAdmin}
            isPrimarySuperAdmin={isPrimarySuperAdmin}
            players={players}
            tournaments={tournaments}
            paymentMethods={paymentMethods}
            appConfig={appConfig}
            onPreviewWelcomePopup={() => {
              setPopupLinkNotice(null);
              setWelcomePopupOpen(true);
            }}
          />
        )}
      </main>

      {/* Floating Telegram Support Button */}
      <div className="fixed bottom-20 right-4 z-30 flex flex-col items-end gap-2">
        {supportTipOpen && !supportHref && (
          <div className="w-64 p-3.5 rounded-2xl glass-panel border border-emerald-400/35 shadow-2xl text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-300">Support Unavailable</span>
              <button
                type="button"
                onClick={() => setSupportTipOpen(false)}
                className="text-emerald-200/60 hover:text-white cursor-pointer"
                aria-label="Close support message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-emerald-100/75 leading-relaxed">
              Support Admin Telegram username has not been set yet.
            </p>
            {isFirebaseAdmin && (
              <button
                type="button"
                onClick={() => {
                  setSupportTipOpen(false);
                  setActiveTab('admin');
                }}
                className="w-full py-1.5 px-3 rounded-lg bg-emerald-500 text-[#040807] font-semibold hover:bg-emerald-400 cursor-pointer"
              >
                Set in Admin Panel
              </button>
            )}
          </div>
        )}

        {supportHref ? (
          <a
            href={supportHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Contact Admin Support on Telegram"
            className="min-h-[46px] px-4 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold text-xs shadow-[0_10px_30px_rgba(16,185,129,0.45)] hover:scale-105 transition-transform inline-flex items-center gap-2 border border-white/25"
          >
            <Headphones className="w-4 h-4 shrink-0" />
            <span>Support</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={() => setSupportTipOpen((v) => !v)}
            aria-label="Admin Support Info"
            className="min-h-[46px] px-4 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold text-xs shadow-[0_10px_30px_rgba(16,185,129,0.45)] hover:scale-105 transition-transform inline-flex items-center gap-2 border border-white/25 cursor-pointer"
          >
            <Headphones className="w-4 h-4 shrink-0" />
            <span>Support</span>
          </button>
        )}
      </div>

      {/* Fixed Glassmorphic Bottom Icon Navigation Bar */}
      <nav
        aria-label="Primary Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-black/80 backdrop-blur-xl border-t border-emerald-500/25 shadow-[0_-12px_40px_rgba(0,0,0,0.65)]"
      >
        <div
          className={`max-w-3xl mx-auto grid items-center h-16 px-1 ${
            isFirebaseAdmin ? 'grid-cols-6' : 'grid-cols-5'
          }`}
        >
          {navItems.map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer relative ${
                  isActive
                    ? 'text-emerald-400'
                    : 'text-emerald-100/60 hover:text-white'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-9 h-0.5 bg-emerald-400 rounded-full shadow-[0_0_12px_rgba(52,211,153,0.9)]"
                  />
                )}
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[10px] sm:text-[11px] font-medium whitespace-nowrap leading-none">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Post-Login Welcome Popup Modal */}
      {welcomePopupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-popup-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="relative w-full max-w-md glass-panel rounded-2xl border border-emerald-400/35 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
            <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-400" />
            <div className="p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-emerald-400">
                      FF-OPS Arena Notice
                    </div>
                    <h2 id="welcome-popup-title" className="text-lg font-bold text-white leading-snug">
                      {appConfig.welcomeTitle || DEFAULT_APP_CONFIG.welcomeTitle}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWelcomePopupOpen(false)}
                  aria-label="Close welcome notice"
                  className="p-1.5 rounded-lg text-emerald-200/70 hover:text-white hover:bg-emerald-500/15 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-xl glass-subpanel text-xs text-emerald-100/85 leading-relaxed whitespace-pre-line max-h-56 overflow-y-auto">
                {appConfig.welcomeBody || DEFAULT_APP_CONFIG.welcomeBody}
              </div>

              {popupLinkNotice && (
                <div className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-400/35 text-[11px] text-amber-200 text-center">
                  {popupLinkNotice}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {officialChannelHref ? (
                  <a
                    href={officialChannelHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold text-xs hover:brightness-110 transition-all inline-flex items-center justify-center gap-1.5 shadow-[0_8px_22px_rgba(16,185,129,0.3)]"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {appConfig.officialChannelLabel || 'Join Official Channel'}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setPopupLinkNotice('Official Channel link has not been set by Admin yet.')
                    }
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-bold text-xs hover:brightness-110 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {appConfig.officialChannelLabel || 'Join Official Channel'}
                    </span>
                  </button>
                )}

                {supportGroupHref ? (
                  <a
                    href={supportGroupHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050C0A] border border-cyan-400/40 text-cyan-300 font-bold text-xs hover:bg-cyan-500/15 transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {appConfig.supportGroupLabel || 'Support Group'}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setPopupLinkNotice('Support Group link has not been set by Admin yet.')
                    }
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050C0A] border border-cyan-400/40 text-cyan-300 font-bold text-xs hover:bg-cyan-500/15 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {appConfig.supportGroupLabel || 'Support Group'}
                    </span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setWelcomePopupOpen(false)}
                className="w-full min-h-[40px] py-2 px-4 rounded-xl border border-emerald-500/20 text-xs font-medium text-emerald-200/80 hover:text-white hover:border-emerald-400/40 transition-colors cursor-pointer"
              >
                Continue to FF-OPS Arena
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-time Toast Alert */}
      {liveToast && (
        <div className="fixed bottom-36 right-4 z-50 max-w-sm glass-panel rounded-xl p-4 shadow-2xl space-y-1">
          <div className="flex items-center justify-between gap-4 text-xs">
            <span className="font-semibold text-emerald-400">{liveToast.title}</span>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="text-emerald-200/60 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <p className="text-xs text-emerald-100/80 leading-relaxed">{liveToast.body}</p>
        </div>
      )}

      {/* Notifications Drawer */}
      <NotificationsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        notifications={notifications}
        currentUid={profile.uid}
        readBroadcastIds={readBroadcastIds}
        onMarkBroadcastRead={(id) =>
          setReadBroadcastIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
        }
      />
    </div>
  );
}
