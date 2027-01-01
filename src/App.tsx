import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowDownToLine,
  Bell,
  BellRing,
  Clock,
  Crosshair,
  Download,
  ExternalLink,
  Gamepad2,
  Headphones,
  Megaphone,
  Plus,
  Rocket,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trophy,
  User as UserIcon,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthGate } from './components/AuthGate';
import { BinaryRain } from './components/BinaryRain';
import { AmbientLighting } from './components/CyberScene3D';
import { DepositView } from './components/DepositView';
import { FriendInboxModal } from './components/FriendInboxModal';
import { FriendsView } from './components/FriendsView';
import { LeaderboardView } from './components/LeaderboardView';
import { MyMatchesView } from './components/MyMatchesView';
import { PromoteEarnView } from './components/PromoteEarnView';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { PlayerProfileModal, SocialActions } from './components/PlayerProfileModal';
import { ProfileView } from './components/ProfileView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SplashScreen } from './components/SplashScreen';
import { SupportAdminConsole } from './components/SupportAdminConsole';
import { SupportCenterModal } from './components/SupportCenterModal';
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
  checkPhoneNotificationPermission,
  dispatchPhoneNotification,
  PhoneNotifPermission,
  requestPhoneNotificationPermission,
} from './lib/notifications';
import {
  initBackNavigation,
  pushNavHistory,
  rearmBackGuard,
  useBackHandler,
} from './lib/backNavigation';
import { applyOtaBundleNow, OTA_READY_EVENT, OtaReadyDetail } from './lib/otaUpdater';
import { initSoundUnlock, playSound } from './lib/sound';
import {
  AppConfig,
  ArenaCategoryId,
  DEFAULT_APP_CONFIG,
  DEFAULT_APP_LOGO_URL,
  FollowRecord,
  FriendInvite,
  normalizeExternalTelegramUrl,
  NotificationItem,
  PaymentMethodConfig,
  sanitizeDisplayImageUrl,
  SupportAdminRecord,
  Tournament,
  TournamentSubMode,
  TransactionRecord,
  UserProfile,
} from './lib/types';

type ActiveTab = 'tournaments' | 'deposit' | 'friends' | 'leaderboard' | 'profile' | 'admin' | 'promote' | 'mymatch';

const SPLASH_CACHE_KEY = 'ffops_splash_config_cache_v1';
const DARK_MODE_OVERRIDE_KEY = 'ffops_dark_mode_override_v1';
const ADMIN_DARK_SEEN_KEY = 'ffops_admin_dark_seen_v1';
const ADMIN_THEME_SEEN_KEY = 'ffops_admin_theme_seen_v1';

function loadCachedAppConfig(): AppConfig {
  try {
    const raw = localStorage.getItem(SPLASH_CACHE_KEY);
    if (!raw) return DEFAULT_APP_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return { ...DEFAULT_APP_CONFIG, ...parsed };
  } catch {
    return DEFAULT_APP_CONFIG;
  }
}

function saveCachedAppConfig(cfg: AppConfig): void {
  try {
    localStorage.setItem(
      SPLASH_CACHE_KEY,
      JSON.stringify({
        appTheme: cfg.appTheme,
        appDarkMode: cfg.appDarkMode,
        appLogoUrl: cfg.appLogoUrl,
        splashTitle: cfg.splashTitle,
        splashSubtitle: cfg.splashSubtitle,
        splashLoadingText: cfg.splashLoadingText,
        splashFooterText: cfg.splashFooterText,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function loadInitialDarkMode(initialCfg: AppConfig): boolean {
  try {
    const override = localStorage.getItem(DARK_MODE_OVERRIDE_KEY);
    if (override === 'dark') return true;
    if (override === 'light') return false;
  } catch {
    // Ignore
  }
  if (initialCfg.appTheme === 'pure_white') return false;
  return initialCfg.appDarkMode !== false;
}

function toMillis(ts: unknown): number {
  const maybe = ts as { toMillis?: () => number } | undefined;
  return maybe && typeof maybe.toMillis === 'function' ? maybe.toMillis() : 0;
}

function normalizeExternalActionUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatMaintenanceCountdown(reopenIso: string | undefined, nowMs: number): string {
  if (!reopenIso) return 'খুব শীঘ্রই চালু হবে';
  const target = Date.parse(reopenIso);
  if (Number.isNaN(target)) return 'খুব শীঘ্রই চালু হবে';
  const diff = target - nowMs;
  if (diff <= 0) return 'যেকোনো মুহূর্তে চালু হবে';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return `${days}d ${pad(hours)} Hr ${pad(mins)} Min ${pad(secs)} Sec`;
  }
  return `${pad(hours)} Hr ${pad(mins)} Min ${pad(secs)} Sec`;
}

function loadDeliveredNotifIds(uid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`ffops_delivered_notifs_${uid}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveDeliveredNotifIds(uid: string, ids: Set<string>): void {
  try {
    const compact = Array.from(ids).slice(-120);
    localStorage.setItem(`ffops_delivered_notifs_${uid}`, JSON.stringify(compact));
  } catch {
    // Ignore quota errors
  }
}

function loadReadBroadcastIds(uid: string): string[] {
  try {
    const raw = localStorage.getItem(`ffops_read_broadcasts_${uid}`);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String).slice(-200) : [];
  } catch {
    return [];
  }
}

function saveReadBroadcastIds(uid: string, ids: string[]): void {
  try {
    localStorage.setItem(`ffops_read_broadcasts_${uid}`, JSON.stringify(ids.slice(-200)));
  } catch {
    // Ignore quota errors
  }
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
  const [followingRecords, setFollowingRecords] = useState<FollowRecord[]>([]);
  const [followerRecords, setFollowerRecords] = useState<FollowRecord[]>([]);
  const [receivedInvites, setReceivedInvites] = useState<FriendInvite[]>([]);
  const [sentInvites, setSentInvites] = useState<FriendInvite[]>([]);
  const [activeInboxFriend, setActiveInboxFriend] = useState<UserProfile | null>(null);
  const [inviteToast, setInviteToast] = useState<FriendInvite | null>(null);
  const inviteInitDoneRef = useRef<boolean>(false);
  const seenInviteIdsRef = useRef<Set<string>>(new Set());
  const inviteToastTimerRef = useRef<number>(0);
  const [selectedPlayerProfile, setSelectedPlayerProfile] = useState<UserProfile | null>(null);
  const [openMatchRequest, setOpenMatchRequest] = useState<{
    tournamentId: string;
    nonce: number;
  } | null>(null);
  const [appConfig, setAppConfig] = useState<AppConfig>(() => loadCachedAppConfig());
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() =>
    loadInitialDarkMode(loadCachedAppConfig())
  );
  const [splashDone, setSplashDone] = useState(false);
  const [previewSplashScreen, setPreviewSplashScreen] = useState(false);
  const [otaReady, setOtaReady] = useState<OtaReadyDetail | null>(null);

  useEffect(() => {
    const onOtaReady = (evt: Event) => {
      const detail = (evt as CustomEvent<OtaReadyDetail>).detail;
      if (detail?.bundleId) {
        setOtaReady(detail);
      }
    };
    window.addEventListener(OTA_READY_EVENT, onOtaReady);
    const cleanupAudio = initSoundUnlock();
    return () => {
      window.removeEventListener(OTA_READY_EVENT, onOtaReady);
      cleanupAudio();
    };
  }, []);

  const [isListedAdmin, setIsListedAdmin] = useState(false);
  const [supportAdminRecord, setSupportAdminRecord] = useState<SupportAdminRecord | null>(null);

  const [welcomePopupOpen, setWelcomePopupOpen] = useState(false);
  const [popupLinkNotice, setPopupLinkNotice] = useState<string | null>(null);
  const [supportCenterOpen, setSupportCenterOpen] = useState(false);
  const [supportInitialTab, setSupportInitialTab] = useState<'ai' | 'tickets' | 'faq'>('ai');
  const shownWelcomeForUidRef = useRef<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('tournaments');
  const [tabHistory, setTabHistory] = useState<ActiveTab[]>([]);
  const [arenaNav, setArenaNav] = useState<{
    viewLevel: 'home' | 'subcategory' | 'matches';
    selectedCategoryId: ArenaCategoryId | null;
    selectedSubMode: TournamentSubMode | null;
  }>({
    viewLevel: 'home',
    selectedCategoryId: null,
    selectedSubMode: null,
  });
  const [exitToastVisible, setExitToastVisible] = useState(false);
  const lastRootBackRef = useRef<number>(0);
  const exitToastTimerRef = useRef<number>(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [readBroadcastIds, setReadBroadcastIds] = useState<string[]>([]);
  const [userCreatedAtMs, setUserCreatedAtMs] = useState<number>(0);
  const [liveToast, setLiveToast] = useState<NotificationItem | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifLoadRef = useRef(true);
  const newAccountFloorMsRef = useRef<number>(0);

  const [phonePermission, setPhonePermission] = useState<PhoneNotifPermission>('prompt');
  const [notifPromptOpen, setNotifPromptOpen] = useState(false);
  const [previewUpdateScreen, setPreviewUpdateScreen] = useState(false);
  const [previewMaintenanceScreen, setPreviewMaintenanceScreen] = useState(false);
  const [maintenanceNowMs, setMaintenanceNowMs] = useState(() => Date.now());

  const navigateTab = (next: ActiveTab) => {
    setActiveTab((prev) => {
      if (prev === next) return prev;
      pushNavHistory(next === 'tournaments' ? 'arena' : next);
      setTabHistory((hist) => [...hist.slice(-15), prev]);
      return next;
    });
  };

  useEffect(() => {
    const cleanup = initBackNavigation(() => {
      const now = Date.now();
      if (now - lastRootBackRef.current < 2000) {
        // User pressed back twice within 2 seconds at root screen: allow exit
        lastRootBackRef.current = 0;
        setExitToastVisible(false);
        return true;
      }
      lastRootBackRef.current = now;
      rearmBackGuard();
      setExitToastVisible(true);
      if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
      exitToastTimerRef.current = window.setTimeout(() => {
        setExitToastVisible(false);
      }, 2000);
      return false;
    });
    return () => {
      cleanup();
      if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
    };
  }, []);

  useBackHandler(
    tabHistory.length > 0 || activeTab !== 'tournaments',
    () => {
      if (tabHistory.length > 0) {
        const nextTab = tabHistory[tabHistory.length - 1];
        setTabHistory((hist) => hist.slice(0, -1));
        setActiveTab(nextTab);
      } else {
        setActiveTab('tournaments');
      }
    },
    10
  );
  useBackHandler(drawerOpen, () => setDrawerOpen(false), 35);
  useBackHandler(
    notifPromptOpen,
    () => {
      localStorage.setItem('ffops_notif_prompt_done', '1');
      setNotifPromptOpen(false);
    },
    50
  );
  useBackHandler(welcomePopupOpen, () => setWelcomePopupOpen(false), 50);
  useBackHandler(previewUpdateScreen, () => setPreviewUpdateScreen(false), 60);
  useBackHandler(previewMaintenanceScreen, () => setPreviewMaintenanceScreen(false), 60);
  useBackHandler(previewSplashScreen, () => setPreviewSplashScreen(false), 60);

  useEffect(() => {
    const rawTheme = appConfig.appTheme || 'navy_glass';
    const activeTheme = rawTheme === 'emerald_ops' ? 'navy_glass' : rawTheme;
    document.documentElement.dataset.theme = activeTheme;
  }, [appConfig.appTheme]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  // Public pre-login listener for custom logo, splash text, theme & dark/white mode
  useEffect(() => {
    const unsubPublicCfg = onSnapshot(
      doc(db, 'appSettings', 'public'),
      (snap) => {
        if (!snap.exists()) return;
        const merged: AppConfig = {
          ...DEFAULT_APP_CONFIG,
          ...(snap.data() as Partial<AppConfig>),
        };
        setAppConfig(merged);
        saveCachedAppConfig(merged);
        const nextThemeRaw = merged.appTheme || 'navy_glass';
        const nextTheme = nextThemeRaw === 'emerald_ops' ? 'navy_glass' : nextThemeRaw;
        document.documentElement.dataset.theme = nextTheme;
        const adminDarkVal = nextTheme === 'pure_white' ? false : merged.appDarkMode !== false;
        const adminDarkStr = adminDarkVal ? 'dark' : 'light';
        try {
          const prevThemeSeen = localStorage.getItem(ADMIN_THEME_SEEN_KEY);
          const prevAdminSeen = localStorage.getItem(ADMIN_DARK_SEEN_KEY);
          const themeChanged = prevThemeSeen !== nextTheme;
          const darkChanged = prevAdminSeen !== adminDarkStr;
          if (themeChanged || darkChanged || nextTheme === 'pure_white') {
            localStorage.setItem(ADMIN_THEME_SEEN_KEY, nextTheme);
            localStorage.setItem(ADMIN_DARK_SEEN_KEY, adminDarkStr);
            if (themeChanged || darkChanged) {
              localStorage.removeItem(DARK_MODE_OVERRIDE_KEY);
            }
            setIsDarkMode(adminDarkVal);
            document.documentElement.classList.toggle('dark', adminDarkVal);
          }
        } catch {
          setIsDarkMode(adminDarkVal);
          document.documentElement.classList.toggle('dark', adminDarkVal);
        }
      },
      () => {
        // Ignore if rules/offline block pre-auth read; cache fallback stays active
      }
    );
    return () => unsubPublicCfg();
  }, []);

  const handleToggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DARK_MODE_OVERRIDE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore
      }
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    checkPhoneNotificationPermission().then((perm) => {
      if (active) setPhonePermission(perm);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!appConfig.appMaintenanceEnabled && !previewMaintenanceScreen) return;
    setMaintenanceNowMs(Date.now());
    const id = window.setInterval(() => setMaintenanceNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [appConfig.appMaintenanceEnabled, previewMaintenanceScreen]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (welcomePopupOpen) return;
    if (localStorage.getItem('ffops_notif_prompt_done')) return;
    if (phonePermission !== 'prompt') return;
    const timer = window.setTimeout(() => {
      setNotifPromptOpen(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [authReady, firebaseUser, profile, welcomePopupOpen, phonePermission]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setIsListedAdmin(false);
        setSupportAdminRecord(null);
        setTournaments([]);
        setPlayers([]);
        setTransactions([]);
        setNotifications([]);
        setReadBroadcastIds([]);
        setUserCreatedAtMs(0);
        newAccountFloorMsRef.current = 0;
        setPaymentMethods([]);
        setWelcomePopupOpen(false);
        setSupportCenterOpen(false);
        shownWelcomeForUidRef.current = null;
        setActiveTab('tournaments');
        setTabHistory([]);
        setArenaNav({
          viewLevel: 'home',
          selectedCategoryId: null,
          selectedSubMode: null,
        });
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
    setReadBroadcastIds(loadReadBroadcastIds(uid));
    setUserCreatedAtMs(0);
    newAccountFloorMsRef.current = 0;
    initialNotifLoadRef.current = true;
    seenNotifIdsRef.current.clear();

    async function ensureProfile() {
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          newAccountFloorMsRef.current = Date.now();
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
          const data = snap.data() as UserProfile;
          setProfile(data);
          const resolvedMs = toMillis(data.createdAt);
          if (resolvedMs > 0) {
            setUserCreatedAtMs(resolvedMs);
          } else if (newAccountFloorMsRef.current > 0) {
            setUserCreatedAtMs(newAccountFloorMsRef.current);
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }
    );

    const unsubTournaments = onSnapshot(
      collection(db, 'tournaments'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as Tournament), id: d.id }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setTournaments(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'tournaments');
      }
    );

    const unsubPlayers = onSnapshot(
      query(collection(db, 'users'), orderBy('totalEarned', 'desc'), limit(100)),
      (snap) => {
        setPlayers(snap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
    );

    const unsubTransactions = onSnapshot(
      query(collection(db, 'transactions'), where('uid', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as TransactionRecord), id: d.id }))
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
        limit(100)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as NotificationItem), id: d.id }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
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
        saveCachedAppConfig(merged);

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

    const unsubSupportAdminDoc = onSnapshot(
      doc(db, 'supportAdmins', uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as SupportAdminRecord;
          setSupportAdminRecord(data.enabled ? { ...data, uid: snap.id } : null);
        } else {
          setSupportAdminRecord(null);
        }
      },
      () => {
        setSupportAdminRecord(null);
      }
    );

    const unsubFollowing = onSnapshot(
      query(collection(db, 'follows'), where('followerUid', '==', uid), limit(200)),
      (snap) => {
        setFollowingRecords(snap.docs.map((d) => d.data() as FollowRecord));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'follows/following');
      }
    );

    const unsubFollowers = onSnapshot(
      query(collection(db, 'follows'), where('targetUid', '==', uid), limit(200)),
      (snap) => {
        setFollowerRecords(snap.docs.map((d) => d.data() as FollowRecord));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'follows/followers');
      }
    );

    inviteInitDoneRef.current = false;
    seenInviteIdsRef.current = new Set();

    const unsubReceivedInvites = onSnapshot(
      query(collection(db, 'friendInvites'), where('toUid', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as FriendInvite), id: d.id }));
        setReceivedInvites(list);

        if (!inviteInitDoneRef.current) {
          inviteInitDoneRef.current = true;
          list.forEach((inv) => seenInviteIdsRef.current.add(inv.id));
          return;
        }

        const freshUnread = list.filter(
          (inv) => !inv.isRead && !seenInviteIdsRef.current.has(inv.id)
        );
        list.forEach((inv) => seenInviteIdsRef.current.add(inv.id));

        if (freshUnread.length > 0) {
          const newest = freshUnread[0];
          playSound('invite');
          void dispatchPhoneNotification({
            id: newest.id,
            title: `Match Invite from ${newest.fromName}`,
            body: `${newest.fromName} invited you to "${newest.tournamentTitle}" (Entry ৳${newest.entryFee}, Prize ৳${newest.prizePool}). Open Friends Inbox!`,
          });
          setInviteToast(newest);
          window.clearTimeout(inviteToastTimerRef.current);
          inviteToastTimerRef.current = window.setTimeout(() => {
            setInviteToast(null);
          }, 7000);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'friendInvites/received');
      }
    );

    const unsubSentInvites = onSnapshot(
      query(collection(db, 'friendInvites'), where('fromUid', '==', uid), limit(500)),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as FriendInvite), id: d.id }));
        setSentInvites(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'friendInvites/sent');
      }
    );

    return () => {
      unsubAdminDoc();
      unsubSupportAdminDoc();
      unsubFollowing();
      unsubFollowers();
      unsubReceivedInvites();
      unsubSentInvites();
      unsubProfile();
      unsubTournaments();
      unsubPlayers();
      unsubTransactions();
      unsubNotifications();
      unsubPaymentMethods();
      unsubAppSettings();
      window.clearTimeout(inviteToastTimerRef.current);
    };
  }, [authReady, firebaseUser?.uid]);

  // Online / Offline heartbeat (writes lastActiveAt on mount & every 3 min while visible)
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !profile?.uid) return;
    const uid = firebaseUser.uid;
    const ping = () => {
      if (document.visibilityState !== 'visible') return;
      updateDoc(doc(db, 'users', uid), {
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };
    ping();
    const id = window.setInterval(ping, 180_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') ping();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [authReady, firebaseUser?.uid, profile?.uid]);

  const followingSet = useMemo(
    () => new Set(followingRecords.map((f) => f.targetUid)),
    [followingRecords]
  );

  const followerSet = useMemo(
    () => new Set(followerRecords.map((f) => f.followerUid)),
    [followerRecords]
  );

  const allFriendInvites = useMemo(() => {
    const byId = new Map<string, FriendInvite>();
    for (const inv of receivedInvites) byId.set(inv.id, inv);
    for (const inv of sentInvites) byId.set(inv.id, inv);
    return Array.from(byId.values());
  }, [receivedInvites, sentInvites]);

  const unreadInviteCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inv of receivedInvites) {
      if (!inv.isRead) {
        map[inv.fromUid] = (map[inv.fromUid] || 0) + 1;
      }
    }
    return map;
  }, [receivedInvites]);

  const totalUnreadInvites = useMemo(
    () => receivedInvites.filter((inv) => !inv.isRead).length,
    [receivedInvites]
  );

  const handleOpenInboxForUid = (targetUid: string) => {
    const found = players.find((p) => p.uid === targetUid);
    if (found) {
      setActiveInboxFriend(found);
    }
  };

  const handleGlobalSignOut = async () => {
    if (Capacitor.isNativePlatform()) {
      await SocialLogin.logout({ provider: 'google' }).catch(() => {});
    }
    await signOut(auth);
  };

  const mutualFriendSet = useMemo(() => {
    const out = new Set<string>();
    for (const targetUid of followingSet) {
      if (followerSet.has(targetUid)) out.add(targetUid);
    }
    return out;
  }, [followingSet, followerSet]);

  const socialActions = useMemo<SocialActions>(
    () => ({
      followingSet,
      followerSet,
      mutualFriendSet,
      onFollow: async (target: UserProfile) => {
        if (!profile || target.uid === profile.uid) return;
        const followId = `${profile.uid}_${target.uid}`;
        try {
          await setDoc(doc(db, 'follows', followId), {
            id: followId,
            followerUid: profile.uid,
            targetUid: target.uid,
            followerCode: profile.playerCode,
            followerName: profile.displayName.slice(0, 50),
            targetCode: target.playerCode,
            targetName: target.displayName.slice(0, 50),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `follows/${followId}`);
        }
      },
      onUnfollow: async (targetUid: string) => {
        if (!profile) return;
        const followId = `${profile.uid}_${targetUid}`;
        try {
          await deleteDoc(doc(db, 'follows', followId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `follows/${followId}`);
        }
      },
      onUnfriend: async (targetUid: string) => {
        if (!profile) return;
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, 'follows', `${profile.uid}_${targetUid}`));
          batch.delete(doc(db, 'follows', `${targetUid}_${profile.uid}`));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `follows/unfriend_${targetUid}`);
        }
      },
    }),
    [followingSet, followerSet, mutualFriendSet, profile]
  );

  const handleOpenMatchById = (tournamentId: string) => {
    setActiveTab('tournaments');
    pushNavHistory('arena');
    setOpenMatchRequest({ tournamentId, nonce: Date.now() });
  };

  // Only show broadcasts created on or after the user's account creation time.
  // Direct notifications addressed to this user's UID are always shown.
  const visibleNotifications = useMemo(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return [];
    return notifications.filter((n) => {
      if (n.targetUid === uid) return true;
      if (n.targetUid === 'all') {
        if (userCreatedAtMs <= 0) return false;
        const notifMs = toMillis(n.createdAt);
        return notifMs > 0 && notifMs >= userCreatedAtMs;
      }
      return false;
    });
  }, [notifications, firebaseUser?.uid, userCreatedAtMs]);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || !profile || userCreatedAtMs <= 0) return;

    const delivered = loadDeliveredNotifIds(uid);

    if (initialNotifLoadRef.current) {
      const unreadUnpushed = visibleNotifications.find(
        (n) => !n.isRead && (n.targetUid === uid || !readBroadcastIds.includes(n.id)) && !delivered.has(n.id)
      );
      for (const item of visibleNotifications) {
        seenNotifIdsRef.current.add(item.id);
        delivered.add(item.id);
      }
      saveDeliveredNotifIds(uid, delivered);
      initialNotifLoadRef.current = false;

      if (unreadUnpushed) {
        void dispatchPhoneNotification({
          id: unreadUnpushed.id,
          title: unreadUnpushed.title,
          body: unreadUnpushed.body,
        });
      }
      return;
    }

    const newest = visibleNotifications.find((n) => !seenNotifIdsRef.current.has(n.id));
    for (const item of visibleNotifications) {
      seenNotifIdsRef.current.add(item.id);
      delivered.add(item.id);
    }
    saveDeliveredNotifIds(uid, delivered);
    if (newest) {
      if (/room|password|id:/i.test(newest.title + ' ' + newest.body)) {
        playSound('room_alert');
      } else if (/coin|prize|credited|win/i.test(newest.title + ' ' + newest.body)) {
        playSound('coin');
      }
      setLiveToast(newest);
      window.setTimeout(() => setLiveToast(null), 5000);
      void dispatchPhoneNotification({
        id: newest.id,
        title: newest.title,
        body: newest.body,
      });
    }
  }, [visibleNotifications, firebaseUser?.uid, profile, userCreatedAtMs, readBroadcastIds]);

  const unreadCount = useMemo(() => {
    return visibleNotifications.filter((n) =>
      n.targetUid === 'all' ? !readBroadcastIds.includes(n.id) : !n.isRead
    ).length;
  }, [visibleNotifications, readBroadcastIds]);

  const handleMarkAllBroadcastsRead = (ids: string[]) => {
    const uid = firebaseUser?.uid;
    if (!uid || ids.length === 0) return;
    setReadBroadcastIds((prev) => {
      const existingSet = new Set(prev);
      let changed = false;
      const next = [...prev];
      for (const id of ids) {
        if (!existingSet.has(id)) {
          existingSet.add(id);
          next.push(id);
          changed = true;
        }
      }
      if (!changed) return prev;
      const compact = next.slice(-200);
      saveReadBroadcastIds(uid, compact);
      return compact;
    });
  };

  const officialChannelHref = useMemo(
    () => normalizeExternalTelegramUrl(appConfig.officialChannelUrl),
    [appConfig.officialChannelUrl]
  );
  const supportGroupHref = useMemo(
    () => normalizeExternalTelegramUrl(appConfig.supportGroupUrl),
    [appConfig.supportGroupUrl]
  );
  const appUpdateHref = useMemo(
    () => normalizeExternalActionUrl(appConfig.appUpdateUrl),
    [appConfig.appUpdateUrl]
  );

  const handleEnablePhoneNotifications = async () => {
    const result = await requestPhoneNotificationPermission();
    setPhonePermission(result);
    localStorage.setItem('ffops_notif_prompt_done', '1');
    setNotifPromptOpen(false);
  };

  const activeThemeRaw = appConfig.appTheme || 'navy_glass';
  const activeTheme = activeThemeRaw === 'emerald_ops' ? 'navy_glass' : activeThemeRaw;
  const resolvedAppLogo = sanitizeDisplayImageUrl(appConfig.appLogoUrl, DEFAULT_APP_LOGO_URL);
  const showMaintenanceOverlay =
    previewMaintenanceScreen || (Boolean(appConfig.appMaintenanceEnabled) && !isFirebaseAdmin);
  const showUpdateOverlay =
    !showMaintenanceOverlay &&
    (previewUpdateScreen || (Boolean(appConfig.appUpdateEnabled) && !isFirebaseAdmin));

  const appDataReady =
    authReady && (!firebaseUser || Boolean(profile) || Boolean(supportAdminRecord?.enabled));

  if (!splashDone || previewSplashScreen) {
    return (
      <SplashScreen
        config={appConfig}
        ready={appDataReady}
        isDark={isDarkMode}
        previewMode={previewSplashScreen}
        onComplete={() => {
          setSplashDone(true);
          setPreviewSplashScreen(false);
        }}
      />
    );
  }

  if (!firebaseUser) {
    return <AuthGate />;
  }

  if (supportAdminRecord?.enabled && !isFirebaseAdmin) {
    return (
      <SupportAdminConsole
        staffRecord={supportAdminRecord}
        appConfig={appConfig}
        onSignOut={() => void handleGlobalSignOut()}
      />
    );
  }

  if (!profile) {
    return (
      <SplashScreen
        config={appConfig}
        ready={false}
        isDark={isDarkMode}
        onComplete={() => {}}
      />
    );
  }

  const navItems: Array<{
    key: ActiveTab;
    label: string;
    icon: typeof Crosshair;
  }> = [
    { key: 'tournaments', label: 'Arena', icon: Crosshair },
    { key: 'mymatch', label: 'My Match', icon: Gamepad2 },
    { key: 'deposit', label: 'Deposit', icon: ArrowDownToLine },
    { key: 'friends', label: 'Friends', icon: Users },
    { key: 'leaderboard', label: 'Ranks', icon: Trophy },
    { key: 'profile', label: 'Profile', icon: UserIcon },
    ...(isFirebaseAdmin
      ? [{ key: 'admin' as const, label: 'Admin', icon: Shield }]
      : []),
  ];

  return (
    <div className="min-h-screen relative theme-surface flex flex-col cyber-grid-bg">
      <AmbientLighting theme={activeTheme} isDark={isDarkMode} />
      <BinaryRain opacity={isDarkMode ? 0.14 : 0.08} theme={activeTheme} isDark={isDarkMode} />

      {/* Header: profile pic + name/ID (left) | balance + bell (right), no FF TOUR text */}
      <header className="relative z-20 pt-[env(safe-area-inset-top)] bg-black/75 backdrop-blur-xl border-b border-emerald-500/20">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 h-14 flex items-center justify-between gap-2 sm:gap-6">
          <button
            type="button"
            onClick={() => navigateTab('profile')}
            aria-label="Open Profile"
            className="flex items-center gap-2.5 min-w-0 shrink cursor-pointer text-left"
          >
            <span className="relative w-11 h-11 rounded-full p-[2px] bg-gradient-to-br from-sky-400 via-blue-600 to-cyan-300 shadow-[0_0_18px_rgba(14,165,233,0.55)] shrink-0">
              {profile.photoURL ? (
                <img src={profile.photoURL} alt={profile.displayName} referrerPolicy="no-referrer" className="w-full h-full rounded-full object-cover border-2 border-[#020617]" />
              ) : (
                <span className="w-full h-full rounded-full bg-[#0a1e3f] border-2 border-[#020617] flex items-center justify-center text-sm font-black text-sky-300">
                  {(profile.displayName || 'F').trim().charAt(0).toUpperCase()}
                </span>
              )}
              <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#020617]" />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-extrabold text-white truncate max-w-[130px] sm:max-w-[190px]">{profile.displayName}</span>
              <span className="block text-[11px] font-bold text-sky-300/90 truncate tabular-nums">ID: {profile.playerCode}</span>
            </span>
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-xs font-medium text-emerald-100/70">
            {navItems.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => navigateTab(key)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 inline-flex items-center gap-1.5 ${
                  activeTab === key
                    ? 'text-emerald-400 border-emerald-400 font-semibold'
                    : 'border-transparent hover:text-white'
                }`}
              >
                <span>{label}</span>
                {key === 'friends' && totalUnreadInvites > 0 && (
                  <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold inline-flex items-center justify-center tabular-nums">
                    {totalUnreadInvites > 99 ? '99+' : totalUnreadInvites}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open Notifications"
              className="relative min-h-[40px] w-[40px] rounded-full glass-subpanel border border-emerald-500/30 hover:border-emerald-400/60 transition-colors inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Bell className="w-5 h-5 text-emerald-300" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold leading-none flex items-center justify-center border border-[#040807] tabular-nums shadow-[0_2px_8px_rgba(244,63,94,0.65)]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateTab('deposit')}
              aria-label="Open Wallet & Deposit"
              className="min-h-[40px] pl-3 pr-3.5 py-2 rounded-full glass-subpanel border border-emerald-500/35 hover:border-emerald-400/60 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_0_16px_rgba(16,185,129,0.18)]"
            >
              <Wallet className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="text-sm font-extrabold text-white tabular-nums">
                {profile.walletBalance.toLocaleString()} TK
              </span>
              <span className="w-5 h-5 rounded-full border border-sky-400/60 text-sky-300 inline-flex items-center justify-center"><Plus className="w-3 h-3" /></span>
            </button>
          </div>
        </div>
        <div className="px-3 sm:px-4 pb-2.5 max-w-7xl mx-auto w-full">
          <div className="header-ticker" aria-label="Announcement">
            <span className="header-ticker-chip"><Megaphone className="w-3.5 h-3.5" /></span>
            <div className="header-ticker-viewport">
              <div className="header-ticker-track">
                <span>{appConfig.headerTickerText || DEFAULT_APP_CONFIG.headerTickerText}</span>
                <span aria-hidden="true">{appConfig.headerTickerText || DEFAULT_APP_CONFIG.headerTickerText}</span>
              </div>
            </div>
          </div>
        </div>
      </header>
      <OfflineIndicator />

      {isFirebaseAdmin && (appConfig.appMaintenanceEnabled || appConfig.appUpdateEnabled) && (
        <div className="relative z-10 bg-amber-950/70 border-b border-amber-400/40 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
            <span className="font-semibold">
              {appConfig.appMaintenanceEnabled
                ? 'App Maintenance Mode (App Off) is ACTIVE for players.'
                : 'App Update Screen is ACTIVE for players.'}{' '}
              Admin bypass is active so you can manage controls.
            </span>
            <button
              type="button"
              onClick={() => navigateTab('admin')}
              className="px-2.5 py-1 rounded-md bg-amber-400 text-[#040807] font-bold hover:bg-amber-300 cursor-pointer"
            >
              Manage in Admin
            </button>
          </div>
        </div>
      )}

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
            players={players}
            tournaments={tournaments}
            appConfig={appConfig}
            isAdmin={isFirebaseAdmin}
            arenaNav={arenaNav}
            onChangeArenaNav={setArenaNav}
            onNavigateDeposit={() => navigateTab('deposit')}
            onNavigateProfile={() => navigateTab('profile')}
            social={socialActions}
            sentInvites={sentInvites}
            onSelectPlayer={setSelectedPlayerProfile}
            openMatchRequest={openMatchRequest}
            onClearOpenMatchRequest={() => setOpenMatchRequest(null)}
          />
        )}

        {activeTab === 'deposit' && (
          <DepositView
            profile={profile}
            transactions={transactions}
            paymentMethods={paymentMethods}
            appConfig={appConfig}
          />
        )}

        {activeTab === 'friends' && (
          <FriendsView
            profile={profile}
            players={players}
            social={socialActions}
            unreadInviteCounts={unreadInviteCounts}
            onOpenInbox={setActiveInboxFriend}
            onSelectPlayer={setSelectedPlayerProfile}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView
            profile={profile}
            players={players}
            onSelectPlayer={setSelectedPlayerProfile}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            profile={profile}
            email={firebaseUser.email || ''}
            transactions={transactions}
            paymentMethods={paymentMethods}
            tournaments={tournaments}
            followersCount={followerRecords.length}
            followingCount={followingRecords.length}
            appConfig={appConfig}
            onNavigateDeposit={() => navigateTab('deposit')}
            onNavigateFriends={() => navigateTab('friends')}
            onNavigateLeaderboard={() => navigateTab('leaderboard')}
            onOpenMatch={handleOpenMatchById}
            onOpenSupport={(tab) => {
              setSupportInitialTab(tab || 'ai');
              setSupportCenterOpen(true);
            }}
            onNavigatePromote={() => navigateTab('promote')}
            onSignOut={() => void handleGlobalSignOut()}
          />
        )}

        {activeTab === 'promote' && <PromoteEarnView profile={profile} />}

        {activeTab === 'mymatch' && (
          <MyMatchesView profile={profile} tournaments={tournaments} onOpenMatch={handleOpenMatchById} />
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
            onPreviewUpdateScreen={() => setPreviewUpdateScreen(true)}
            onPreviewMaintenanceScreen={() => setPreviewMaintenanceScreen(true)}
            onPreviewSplashScreen={() => setPreviewSplashScreen(true)}
          />
        )}
      </main>

      {/* Floating AI Support & Live FAQ Button */}
      <div className="fixed bottom-20 right-4 z-30 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => {
            setSupportInitialTab('ai');
            setSupportCenterOpen(true);
          }}
          aria-label="Open AI Support Center & Live FAQ"
          className="min-h-[46px] px-4 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 text-white dark:text-[#040807] font-bold text-xs shadow-[0_10px_28px_rgba(16,185,129,0.4)] hover:scale-105 transition-transform inline-flex items-center gap-2 border border-white/25 cursor-pointer"
        >
          <Headphones className="w-4 h-4 shrink-0" />
          <span>Support</span>
        </button>
      </div>

      {/* Fixed Glassmorphic Bottom Icon Navigation Bar */}
      <nav
        aria-label="Primary Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-black/80 backdrop-blur-xl border-t border-emerald-500/25 shadow-[0_-12px_40px_rgba(0,0,0,0.65)]"
      >
        <div
          className={`max-w-3xl mx-auto grid items-center h-16 px-0.5 ${
            isFirebaseAdmin ? 'grid-cols-7' : 'grid-cols-6'
          }`}
        >
          {navItems.map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigateTab(key)}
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
                <div className="relative">
                  <Icon className="w-5 h-5 shrink-0" />
                  {key === 'friends' && totalUnreadInvites > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold leading-none flex items-center justify-center border border-[#040807] tabular-nums">
                      {totalUnreadInvites > 99 ? '99+' : totalUnreadInvites}
                    </span>
                  )}
                </div>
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
                      FF TOUR Notice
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
                Continue to FF TOUR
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

      {/* First-Launch Phone Notification Permission Prompt */}
      {notifPromptOpen &&
        !welcomePopupOpen &&
        !showMaintenanceOverlay &&
        !showUpdateOverlay && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          >
            <div className="w-full max-w-sm glass-panel rounded-2xl border border-emerald-400/40 shadow-2xl overflow-hidden">
              <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-400" />
              <div className="p-6 space-y-4 text-center">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
                  <BellRing className="w-7 h-7 text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-extrabold text-white">
                    ফোনে সরাসরি নোটিফিকেশন চালু করুন
                  </h2>
                  <p className="text-xs text-emerald-100/80 leading-relaxed">
                    ম্যাচের Room ID ও Password, টুর্নামেন্ট শুরু হওয়ার সময়, প্রাইজ/রিফান্ড ও ডিপোজিট আপডেট সরাসরি আপনার ফোনের নোটিফিকেশনে পেতে Allow করুন।
                  </p>
                </div>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleEnablePhoneNotifications}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold hover:brightness-110 transition-all cursor-pointer shadow-[0_8px_22px_rgba(16,185,129,0.3)]"
                  >
                    Allow Notifications
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.setItem('ffops_notif_prompt_done', '1');
                      setNotifPromptOpen(false);
                    }}
                    className="w-full min-h-[38px] py-2 px-4 rounded-xl border border-emerald-500/25 text-xs text-emerald-200/75 hover:text-white cursor-pointer"
                  >
                    Later
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {/* Full-Screen App Update Overlay */}
      {showUpdateOverlay && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#030706]/95 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-md glass-panel rounded-2xl border border-cyan-400/45 shadow-[0_24px_90px_rgba(0,0,0,0.9)] overflow-hidden my-auto">
            <div className="h-1.5 w-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-500" />
            <div className="p-6 space-y-5">
              <div className="flex items-center gap-3.5">
                <img
                  src={resolvedAppLogo}
                  alt="FF TOUR Logo"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-2xl object-cover border border-cyan-400/40 shadow-[0_0_24px_rgba(34,211,238,0.3)] shrink-0"
                />
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/40 text-[10px] font-extrabold text-cyan-300 uppercase">
                    <Rocket className="w-3 h-3" />
                    <span>{appConfig.appUpdateVersion || 'v2.0.0'}</span>
                  </div>
                  <h2 className="text-lg font-extrabold text-white mt-1 leading-snug">
                    {appConfig.appUpdateTitle || DEFAULT_APP_CONFIG.appUpdateTitle}
                  </h2>
                </div>
              </div>

              <div className="p-4 rounded-xl glass-subpanel border border-emerald-500/20 text-xs text-emerald-100/85 leading-relaxed whitespace-pre-line max-h-64 overflow-y-auto">
                {appConfig.appUpdateBody || DEFAULT_APP_CONFIG.appUpdateBody}
              </div>

              <div className="space-y-2.5">
                {appUpdateHref ? (
                  <a
                    href={appUpdateHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-extrabold text-sm hover:brightness-110 transition-all inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(16,185,129,0.35)]"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Update Now</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-400/35 text-[11px] text-amber-200 text-center">
                    Update download link is being finalized by Admin. Please check back shortly.
                  </div>
                )}

                {previewUpdateScreen ? (
                  <button
                    type="button"
                    onClick={() => setPreviewUpdateScreen(false)}
                    className="w-full min-h-[40px] py-2 px-4 rounded-xl border border-emerald-500/25 text-xs font-semibold text-emerald-200 hover:text-white cursor-pointer"
                  >
                    Close Admin Preview
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      if (Capacitor.isNativePlatform()) {
                        await SocialLogin.logout({ provider: 'google' }).catch(() => {});
                      }
                      await signOut(auth);
                    }}
                    className="w-full min-h-[38px] py-2 px-4 rounded-xl border border-emerald-500/20 text-xs text-emerald-200/70 hover:text-white cursor-pointer"
                  >
                    Sign Out
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen App Off / Maintenance Overlay */}
      {showMaintenanceOverlay && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#030706]/95 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-md glass-panel rounded-2xl border border-amber-400/45 shadow-[0_24px_90px_rgba(0,0,0,0.92)] overflow-hidden my-auto">
            <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-rose-500 to-amber-400" />
            <div className="p-6 space-y-5 text-center">
              <div className="flex flex-col items-center gap-3">
                <img
                  src={resolvedAppLogo}
                  alt="FF TOUR Logo"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover border border-amber-400/45 shadow-[0_0_24px_rgba(245,158,11,0.3)]"
                />
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[11px] font-extrabold text-amber-300 uppercase">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>App Temporarily Closed</span>
                </div>
                <h2 className="text-xl font-extrabold text-white">
                  {appConfig.appMaintenanceTitle || DEFAULT_APP_CONFIG.appMaintenanceTitle}
                </h2>
              </div>

              <div className="p-4 rounded-xl glass-subpanel border border-emerald-500/20 text-xs text-emerald-100/85 leading-relaxed whitespace-pre-line text-left">
                {appConfig.appMaintenanceReason || DEFAULT_APP_CONFIG.appMaintenanceReason}
              </div>

              <div className="p-4 rounded-xl bg-amber-950/45 border border-amber-400/40 space-y-1.5">
                <div className="text-[11px] font-semibold text-amber-200/80 flex items-center justify-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>অ্যাপটি পুনরায় চালু হতে বাকি</span>
                </div>
                <div className="text-lg sm:text-xl font-extrabold text-amber-300 tabular-nums tracking-wide">
                  {formatMaintenanceCountdown(appConfig.appMaintenanceReopenIso, maintenanceNowMs)}
                </div>
              </div>

              <div className="space-y-2.5">
                {officialChannelHref ? (
                  <a
                    href={officialChannelHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] font-extrabold text-xs sm:text-sm hover:brightness-110 transition-all inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(16,185,129,0.35)]"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>{appConfig.officialChannelLabel || 'Join Official Channel'}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ) : (
                  <div className="p-3 rounded-xl glass-subpanel text-[11px] text-emerald-200/70">
                    Official Channel link is not configured yet.
                  </div>
                )}

                {previewMaintenanceScreen ? (
                  <button
                    type="button"
                    onClick={() => setPreviewMaintenanceScreen(false)}
                    className="w-full min-h-[40px] py-2 px-4 rounded-xl border border-emerald-500/25 text-xs font-semibold text-emerald-200 hover:text-white cursor-pointer"
                  >
                    Close Admin Preview
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      if (Capacitor.isNativePlatform()) {
                        await SocialLogin.logout({ provider: 'google' }).catch(() => {});
                      }
                      await signOut(auth);
                    }}
                    className="w-full min-h-[38px] py-2 px-4 rounded-xl border border-emerald-500/20 text-xs text-emerald-200/70 hover:text-white cursor-pointer"
                  >
                    Sign Out
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OTA Live Update Ready Toast (Android APK) */}
      {otaReady && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-24px)] max-w-md px-4 py-3 rounded-2xl bg-[#0b1311]/95 border border-emerald-400/50 shadow-[0_14px_38px_rgba(0,0,0,0.7)] backdrop-blur-md flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-emerald-300">
              নতুন আপডেট রেডি!
            </div>
            <div className="text-[11px] text-emerald-100/75 truncate">
              অ্যাপটি রিফ্রেশ করলেই নতুন ভার্সন চালু হবে।
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void applyOtaBundleNow(otaReady.bundleId)}
              className="min-h-[34px] px-3 py-1.5 rounded-xl bg-emerald-500 text-[#040807] text-xs font-extrabold hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
            >
              Reload Now
            </button>
            <button
              type="button"
              aria-label="Dismiss update toast"
              onClick={() => setOtaReady(null)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-emerald-200/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Double-Back Exit Guard Toast */}
      {exitToastVisible && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-black/90 border border-emerald-400/45 text-white text-xs font-semibold shadow-2xl whitespace-nowrap"
        >
          অ্যাপ থেকে বের হতে আবার Back চাপুন
        </div>
      )}

      {/* Notifications Drawer (Read-Only Inbox with 1-tap Open Match) */}
      <NotificationsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        notifications={visibleNotifications}
        currentUid={profile.uid}
        readBroadcastIds={readBroadcastIds}
        onMarkAllBroadcastsRead={handleMarkAllBroadcastsRead}
        phonePermission={phonePermission}
        onRequestPhonePermission={handleEnablePhoneNotifications}
        onOpenMatch={handleOpenMatchById}
      />

      {/* Incoming Match Invite Live Toast */}
      {inviteToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-24px)] max-w-md px-4 py-3 rounded-2xl bg-[#071512]/95 border border-cyan-400/55 shadow-[0_14px_40px_rgba(0,0,0,0.75)] backdrop-blur-md flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-cyan-300 truncate">
              Match Invite from {inviteToast.fromName}
            </div>
            <div className="text-[11px] text-emerald-100/80 truncate">
              {inviteToast.tournamentTitle} · Entry ৳{inviteToast.entryFee}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const targetUid = inviteToast.fromUid;
                setInviteToast(null);
                handleOpenInboxForUid(targetUid);
              }}
              className="min-h-[34px] px-3 py-1.5 rounded-xl bg-cyan-400 text-[#040807] text-xs font-extrabold hover:bg-cyan-300 cursor-pointer whitespace-nowrap"
            >
              Open Inbox
            </button>
            <button
              type="button"
              aria-label="Dismiss invite notification"
              onClick={() => setInviteToast(null)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-emerald-200/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Messenger/WhatsApp-style Friend Inbox Modal (Match Invites Only, Chat Disabled) */}
      <FriendInboxModal
        friend={activeInboxFriend}
        currentUid={profile.uid}
        invites={allFriendInvites}
        onClose={() => setActiveInboxFriend(null)}
        onViewProfile={(p) => {
          setActiveInboxFriend(null);
          setSelectedPlayerProfile(p);
        }}
        onOpenMatch={handleOpenMatchById}
      />

      {/* Public Player Profile Modal */}
      <PlayerProfileModal
        player={
          selectedPlayerProfile
            ? players.find((p) => p.uid === selectedPlayerProfile.uid) || selectedPlayerProfile
            : null
        }
        currentUid={profile.uid}
        tournaments={tournaments}
        social={socialActions}
        onClose={() => setSelectedPlayerProfile(null)}
        onOpenMatch={handleOpenMatchById}
        onOpenInbox={(p) => {
          setSelectedPlayerProfile(null);
          setActiveInboxFriend(p);
        }}
      />

      {/* AI Support Chatbot, Support Tickets & Live FAQ Modal */}
      <SupportCenterModal
        open={supportCenterOpen}
        onClose={() => setSupportCenterOpen(false)}
        profile={profile}
        appConfig={appConfig}
        initialTab={supportInitialTab}
      />
    </div>
  );
}
