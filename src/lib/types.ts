export type TournamentMode = 'br_solo' | 'br_duo' | 'lone_wolf' | 'cs';
export type TournamentStatus = 'upcoming' | 'live' | 'completed' | 'cancelled';
export type TransactionType =
  | 'deposit'
  | 'withdrawal'
  | 'entry_fee'
  | 'win_payout'
  | 'refund'
  | 'referral_commission'
  | 'promo_reward';
export type GatewayMethodId = 'bkash' | 'nagad' | 'rocket' | 'binance' | 'upi';
export type PaymentMethod = GatewayMethodId | 'card' | 'wallet' | 'admin_payout' | 'referral';
export type TransactionStatus = 'pending' | 'approved' | 'rejected';
export type NotificationCategory = 'match' | 'finance' | 'security' | 'system';

export type AppThemeId =
  | 'navy_glass'
  | 'emerald_ops'
  | 'crimson_fury'
  | 'cyber_blue'
  | 'royal_gold'
  | 'violet_storm'
  | 'sunset_blaze'
  | 'arctic_ice'
  | 'neon_lime'
  | 'obsidian_rose'
  | 'cobalt_stealth'
  | 'pure_white';

export const APP_THEMES: Array<{
  id: AppThemeId;
  label: string;
  description: string;
  accentHex: string;
  secondaryHex: string;
  bgHex: string;
  isLight?: boolean;
}> = [
  {
    id: 'navy_glass',
    label: 'Navy Glass',
    description: 'Dark navy blue glass glow esports theme',
    accentHex: '#0EA5E9',
    secondaryHex: '#2563EB',
    bgHex: '#020617',
  },
  {
    id: 'emerald_ops',
    label: 'Emerald Ops',
    description: 'Signature tactical matrix green & cyan HUD',
    accentHex: '#10B981',
    secondaryHex: '#22D3EE',
    bgHex: '#040807',
  },
  {
    id: 'crimson_fury',
    label: 'Crimson Fury',
    description: 'High-heat battle scarlet & ember glow',
    accentHex: '#F43F5E',
    secondaryHex: '#FB923C',
    bgHex: '#0B0406',
  },
  {
    id: 'cyber_blue',
    label: 'Cyber Blue',
    description: 'Electric cobalt & arctic neon wireframe',
    accentHex: '#38BDF8',
    secondaryHex: '#818CF8',
    bgHex: '#040810',
  },
  {
    id: 'royal_gold',
    label: 'Royal Gold',
    description: 'Championship amber gold & obsidian black',
    accentHex: '#F59E0B',
    secondaryHex: '#FDE047',
    bgHex: '#090704',
  },
  {
    id: 'violet_storm',
    label: 'Violet Storm',
    description: 'Esports neon purple & plasma magenta',
    accentHex: '#A855F7',
    secondaryHex: '#EC4899',
    bgHex: '#07040C',
  },
  {
    id: 'sunset_blaze',
    label: 'Sunset Blaze',
    description: 'Blazing tangerine fire & warm copper glow',
    accentHex: '#F97316',
    secondaryHex: '#FBBF24',
    bgHex: '#0C0603',
  },
  {
    id: 'arctic_ice',
    label: 'Arctic Ice',
    description: 'Crisp glacier teal & frosted cyan steel',
    accentHex: '#14B8A6',
    secondaryHex: '#67E8F9',
    bgHex: '#030A0B',
  },
  {
    id: 'neon_lime',
    label: 'Neon Lime',
    description: 'Hyper electric lime & toxic arena spark',
    accentHex: '#84CC16',
    secondaryHex: '#2DD4BF',
    bgHex: '#050903',
  },
  {
    id: 'obsidian_rose',
    label: 'Obsidian Rose',
    description: 'Velvet magenta pink & midnight carbon',
    accentHex: '#EC4899',
    secondaryHex: '#FB7185',
    bgHex: '#0A0408',
  },
  {
    id: 'cobalt_stealth',
    label: 'Cobalt Stealth',
    description: 'Deep tactical indigo & sapphire blue edge',
    accentHex: '#6366F1',
    secondaryHex: '#38BDF8',
    bgHex: '#04050D',
  },
  {
    id: 'pure_white',
    label: 'Pure White',
    description: 'Clean normal white app with crisp blue accent',
    accentHex: '#2563EB',
    secondaryHex: '#0EA5E9',
    bgHex: '#FFFFFF',
    isLight: true,
  },
];

export interface PaymentMethodConfig {
  id: GatewayMethodId;
  label: string;
  enabled: boolean;
  receivingNumber: string;
  accountType: string;
  instructions?: string;
  logoUrl?: string;
  updatedAt?: unknown;
}

export const DEFAULT_APP_LOGO_URL =
  './app-logo.png';

export const DEFAULT_DEPOSIT_PRESETS: number[] = [100, 200, 500, 1000, 2000];

export function sanitizeDepositPresets(raw?: number[] | string): number[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,\s]+/).map((x) => Number(x.trim()))
      : [];
  const cleaned: number[] = [];
  for (const item of list) {
    const n = Math.round(Number(item));
    if (Number.isFinite(n) && n >= 10 && n <= 100000 && !cleaned.includes(n)) {
      cleaned.push(n);
    }
    if (cleaned.length >= 8) break;
  }
  return cleaned.length > 0 ? cleaned : [...DEFAULT_DEPOSIT_PRESETS];
}

export type ArenaCategoryId = 'cat_br' | 'cat_cs' | 'cat_lw' | 'cat_tournament' | 'cat_free';

export type TournamentSubMode =
  | 'br_solo'
  | 'br_duo'
  | 'br_esports'
  | 'cs_4v4'
  | 'cs_1v1'
  | 'cs_headshot'
  | 'lw_1v1'
  | 'lw_2v2'
  | 'lw_lose_to_win'
  | 'lw_headshot'
  | 'tournament_special'
  | 'free_match';

export type POVType = 'TPP' | 'FPP';

export interface AppConfig {
  supportTelegram: string;
  welcomeTitle: string;
  welcomeBody: string;
  officialChannelLabel: string;
  officialChannelUrl: string;
  supportGroupLabel: string;
  supportGroupUrl: string;
  popupEnabled: boolean;
  appTheme?: AppThemeId;
  appDarkMode?: boolean;
  appLogoUrl?: string;
  splashTitle?: string;
  splashSubtitle?: string;
  splashLoadingText?: string;
  splashFooterText?: string;
  arenaBannerEnabled?: boolean;
  arenaBannerImage?: string;
  arenaBannerImages?: string[];
  arenaBannerTag?: string;
  arenaBannerTitle?: string;
  arenaBannerSubtitle?: string;
  supportCardEnabled?: boolean;
  tutorialEnabled?: boolean;
  tutorialUrl?: string;
  disabledSubModes?: string[];
  depositPresets?: number[];
  minWithdrawal?: number;
  dailyWithdrawLimitCount?: number;
  dailyWithdrawLimitAmount?: number;
  defaultMatchRules?: Partial<Record<TournamentSubMode, string>>;
  appUpdateEnabled?: boolean;
  appUpdateVersion?: string;
  appUpdateTitle?: string;
  appUpdateBody?: string;
  appUpdateUrl?: string;
  appMaintenanceEnabled?: boolean;
  appMaintenanceTitle?: string;
  appMaintenanceReason?: string;
  appMaintenanceReopenIso?: string;
  devName?: string;
  devRole?: string;
  devPhotoUrl?: string;
  devBio?: string;
  devTelegram?: string;
  devWhatsapp?: string;
  devEmail?: string;
  devWebsite?: string;
  devYoutube?: string;
  coinsPerKillDefault?: number;
  verifiedBadgeBenefits?: string;
  headerTickerText?: string;
  promoRulesText?: string;
  promoRatePer1000Views?: number;
  promoRatePer100Likes?: number;
  promoRatePer50Comments?: number;
  promoBaseReward?: number;
  promoMaxReward?: number;
  promoMinViews?: number;
  promoDailyLimit?: number;
  updatedAt?: unknown;
}

export const DEFAULT_VERIFIED_BADGE_BENEFITS =
  '• আপনার নামের পাশে প্রিমিয়াম নীল/গোল্ডেন ভেরিফাইড ব্যাজ থাকবে\n• লিডারবোর্ড, ফ্রেন্ড লিস্ট ও প্রোফাইলে বিশ্বস্ত প্লেয়ার/ক্রিয়েটর হিসেবে হাইলাইট হবে\n• VIP ও স্পেশাল টুর্নামেন্টে অগ্রাধিকার পাওয়ার সুযোগ\n• কন্টেন্ট ক্রিয়েটরদের YouTube ও TikTok প্রোফাইলে বিশ্বস্ততা বাড়বে\n• ভেরিফাইড সদস্যদের জন্য দ্রুত সাপোর্ট ও প্রাইজ প্রসেসিং';

export const DEFAULT_APP_CONFIG: AppConfig = {
  supportTelegram: '',
  welcomeTitle: 'Welcome to FF TOUR',
  welcomeBody:
    'Compete in daily BR Solo, BR Duo, Lone Wolf & Clash Squad custom tournaments. Add funds via our Auto Payment Gateway, lock your match slot, and win instant cash prizes.',
  officialChannelLabel: 'Join Official Channel',
  officialChannelUrl: '',
  supportGroupLabel: 'Support Group',
  supportGroupUrl: '',
  popupEnabled: true,
  appTheme: 'navy_glass',
  appDarkMode: true,
  appLogoUrl: DEFAULT_APP_LOGO_URL,
  splashTitle: 'FF TOUR',
  splashSubtitle: 'বাংলাদেশের সেরা Free Fire টুর্নামেন্ট প্ল্যাটফর্ম',
  splashLoadingText:
    'সার্ভারের সাথে সংযোগ স্থাপন করা হচ্ছে...\nলাইভ টুর্নামেন্ট ও রুম ডাটা লোড হচ্ছে...\nআপনার প্রোফাইল ও ওয়ালেট প্রস্তুত করা হচ্ছে...\nসবকিছু প্রস্তুত! অ্যারেনায় প্রবেশ করছেন...',
  splashFooterText: 'নিরাপদ • দ্রুত • বিশ্বস্ত টুর্নামেন্ট সিস্টেম',
  arenaBannerEnabled: true,
  arenaBannerImage: './src/assets/images/arena_promo_banner_1795958957588.jpg',
  arenaBannerImages: [
    './src/assets/images/arena_promo_banner_1795958957588.jpg',
    './src/assets/images/hero_tactical_arena_1795866094051.jpg',
  ],
  arenaBannerTag: 'Active Tournament Operations',
  arenaBannerTitle: 'Deploy Into Verified Free Fire Custom Rooms',
  arenaBannerSubtitle:
    'Pick your custom slot in BR Solo, BR Duo, Lone Wolf, and Clash Squad lobbies. Inspect 1st/2nd/3rd prizes, watch live countdowns, and receive automated payouts.',
  supportCardEnabled: true,
  tutorialEnabled: true,
  tutorialUrl: '',
  disabledSubModes: [],
  depositPresets: [100, 200, 500, 1000, 2000],
  minWithdrawal: 50,
  dailyWithdrawLimitCount: 0,
  dailyWithdrawLimitAmount: 0,
  defaultMatchRules: {},
  appUpdateEnabled: false,
  appUpdateVersion: 'v2.0.0',
  appUpdateTitle: 'New Update Available! 🚀',
  appUpdateBody:
    '• নতুন ও দ্রুততম অটো পেমেন্ট গেটওয়ে সাপোর্ট\n• রিয়েল-টাইম ফোন পুশ নোটিফিকেশন (ম্যাচ রুম আইডি ও প্রাইজ অ্যালার্ট)\n• উন্নত সিকিউরিটি, বাগ ফিক্স এবং আরো স্মুথ টুর্নামেন্ট অভিজ্ঞতা\n\nনিরবচ্ছিন্নভাবে ম্যাচ খেলতে নিচের Update Now বাটনে ক্লিক করে নতুন ভার্সনটি ডাউনলোড করুন।',
  appUpdateUrl: '',
  appMaintenanceEnabled: false,
  appMaintenanceTitle: 'অ্যাপটি এখন বন্ধ আছে',
  appMaintenanceReason:
    'সার্ভার আপডেট এবং নতুন টুর্নামেন্ট সেটআপের কাজ চলছে। নির্ধারিত সময় পর অ্যাপটি আবার সবার জন্য চালু করা হবে।',
  appMaintenanceReopenIso: '',
  devName: '',
  devRole: 'App Developer & Founder',
  devPhotoUrl: '',
  devBio: '',
  devTelegram: '',
  devWhatsapp: '',
  devEmail: '',
  devWebsite: '',
  devYoutube: '',
  coinsPerKillDefault: 1,
  verifiedBadgeBenefits: DEFAULT_VERIFIED_BADGE_BENEFITS,
  headerTickerText:
    'স্বাগতম FF TOUR-এ! প্রতিদিন BR Solo, Duo, Lone Wolf ও Clash Squad ম্যাচ খেলুন, রুম আইডি My Match-এ পাবেন। হ্যাকার/প্যানেল ব্যবহার করলে পার্মানেন্ট ব্যান!',
  promoRulesText:
    'ভিডিওতে FF TOUR নাম বা লোগো এবং আপনার রেফারেল লিংক স্পষ্ট থাকতে হবে।\nআমাদের অফিসিয়াল টেলিগ্রাম চ্যানেল লিংক এবং সাপোর্ট লিংক কমেন্ট বক্সে পিন করে রাখতে হবে।\nঅবশ্যই আমাদের অফিসিয়াল TikTok চ্যানেল এবং YouTube চ্যানেলকে মেনশন দিতে হবে ভিডিওতে ✅\nসর্বনিম্ন ভিউ পূরণ হওয়ার পরই রিওয়ার্ডের জন্য সাবমিট করতে পারবেন।\nএকই ভিডিও দুইবার সাবমিট করলে রিজেক্ট হবে।\nভুয়া ভিউ/লাইক বা এডিট করা স্ট্যাটস দিলে অ্যাকাউন্ট ব্যান হতে পারে।',
  promoRatePer1000Views: 15,
  promoRatePer100Likes: 0,
  promoRatePer50Comments: 0,
  promoBaseReward: 0,
  promoMaxReward: 150,
  promoMinViews: 1000,
  promoDailyLimit: 2,
};

export function sanitizeDisplayImageUrl(raw: string | undefined, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('./') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function normalizeExternalTelegramUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  }

  if (/^(t\.me|telegram\.me)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  const cleanHandle = trimmed.replace(/^@+/, '');
  if (/^[a-zA-Z0-9_/+.-]{3,64}$/.test(cleanHandle)) {
    return `https://t.me/${cleanHandle}`;
  }

  return null;
}

export interface GatewayReceipt {
  trxKey: string;
  method: GatewayMethodId;
  amount: number;
  senderNumber?: string;
  claimed: boolean;
  claimedBy?: string;
  createdAt?: unknown;
  claimedAt?: unknown;
}

export interface TrxLock {
  trxKey: string;
  uid: string;
  txId: string;
  method: GatewayMethodId;
  amount: number;
  status: TransactionStatus;
  createdAt?: unknown;
}

export const GATEWAY_METHODS_META: Array<{
  id: GatewayMethodId;
  label: string;
  shortTag: string;
  defaultType: string;
  placeholder: string;
}> = [
  {
    id: 'bkash',
    label: 'bKash (Auto Payment)',
    shortTag: 'bKash',
    defaultType: 'Personal',
    placeholder: '017XXXXXXXX',
  },
  {
    id: 'nagad',
    label: 'Nagad (Auto Payment)',
    shortTag: 'Nagad',
    defaultType: 'Personal',
    placeholder: '018XXXXXXXX',
  },
  {
    id: 'rocket',
    label: 'Rocket (Auto Payment)',
    shortTag: 'Rocket',
    defaultType: 'Personal',
    placeholder: '019XXXXXXXX',
  },
  {
    id: 'binance',
    label: 'Binance Pay (USDT)',
    shortTag: 'Binance Pay',
    defaultType: 'Binance Pay ID',
    placeholder: 'Pay ID / UID',
  },
  {
    id: 'upi',
    label: 'India / UPI',
    shortTag: 'India / UPI',
    defaultType: 'UPI ID',
    placeholder: 'name@upi',
  },
];

export type BioColorId =
  | 'emerald'
  | 'cyan'
  | 'gold'
  | 'crimson'
  | 'violet'
  | 'pink'
  | 'orange'
  | 'white';

export type BioFontId =
  | 'rajdhani'
  | 'orbitron'
  | 'bebas'
  | 'pacifico'
  | 'playfair'
  | 'mono';

export const BIO_COLORS: Array<{
  id: BioColorId;
  label: string;
  swatchClass: string;
  textClass: string;
}> = [
  { id: 'emerald', label: 'Emerald', swatchClass: 'bg-emerald-400', textClass: 'text-emerald-300' },
  { id: 'cyan', label: 'Neon Cyan', swatchClass: 'bg-cyan-400', textClass: 'text-cyan-300' },
  { id: 'gold', label: 'Royal Gold', swatchClass: 'bg-amber-400', textClass: 'text-amber-300' },
  { id: 'crimson', label: 'Crimson', swatchClass: 'bg-rose-500', textClass: 'text-rose-400' },
  { id: 'violet', label: 'Violet', swatchClass: 'bg-violet-400', textClass: 'text-violet-300' },
  { id: 'pink', label: 'Hot Pink', swatchClass: 'bg-pink-400', textClass: 'text-pink-300' },
  { id: 'orange', label: 'Blaze', swatchClass: 'bg-orange-400', textClass: 'text-orange-300' },
  { id: 'white', label: 'Pure Ice', swatchClass: 'bg-white', textClass: 'text-white' },
];

export const BIO_FONTS: Array<{
  id: BioFontId;
  label: string;
  fontFamily: string;
  extraClass: string;
}> = [
  { id: 'rajdhani', label: 'Tactical', fontFamily: "'Rajdhani', sans-serif", extraClass: 'font-bold tracking-wide' },
  { id: 'orbitron', label: 'Cyber', fontFamily: "'Orbitron', sans-serif", extraClass: 'font-bold tracking-wider' },
  { id: 'bebas', label: 'Poster', fontFamily: "'Bebas Neue', sans-serif", extraClass: 'tracking-widest text-[1.15em]' },
  { id: 'pacifico', label: 'Script', fontFamily: "'Pacifico', cursive", extraClass: 'font-normal' },
  { id: 'playfair', label: 'Royal', fontFamily: "'Playfair Display', serif", extraClass: 'italic font-semibold' },
  { id: 'mono', label: 'Hacker', fontFamily: "'JetBrains Mono', monospace", extraClass: 'font-semibold' },
];

export function getBioColorClass(colorId?: string): string {
  return BIO_COLORS.find((c) => c.id === colorId)?.textClass || 'text-emerald-200';
}

export function getBioFontStyle(fontId?: string): { fontFamily: string; extraClass: string } {
  const found = BIO_FONTS.find((f) => f.id === fontId) || BIO_FONTS[0];
  return { fontFamily: found.fontFamily, extraClass: found.extraClass };
}

export function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') return Date.parse(val) || 0;
  if (typeof val === 'object' && val !== null) {
    const maybe = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      return maybe.toMillis();
    }
    if (typeof maybe.seconds === 'number') {
      return maybe.seconds * 1000;
    }
  }
  return 0;
}

export function isPlayerOnline(lastActiveAt: unknown, nowMs: number = Date.now()): boolean {
  const ms = toTimestampMs(lastActiveAt);
  if (!ms) return false;
  return nowMs - ms <= 5 * 60 * 1000;
}

export function formatLastSeen(lastActiveAt: unknown, nowMs: number = Date.now()): string {
  const ms = toTimestampMs(lastActiveAt);
  if (!ms) return 'Offline';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec <= 5 * 60) return 'Online';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Offline · ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Offline · ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Offline · ${days}d ago`;
  const months = Math.floor(days / 30);
  return `Offline · ${months}mo ago`;
}

export type BioRequestStatus = 'pending' | 'approved' | 'rejected';

export interface BioRequest {
  uid: string;
  playerCode: string;
  displayName: string;
  photoURL?: string;
  bio: string;
  bioColor: BioColorId;
  bioFont: BioFontId;
  status: BioRequestStatus;
  rejectReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FollowRecord {
  id: string;
  followerUid: string;
  targetUid: string;
  followerCode: string;
  followerName: string;
  targetCode: string;
  targetName: string;
  createdAt?: unknown;
}

export interface FriendInvite {
  id: string;
  fromUid: string;
  fromName: string;
  fromCode: string;
  toUid: string;
  toName: string;
  tournamentId: string;
  tournamentTitle: string;
  entryFee: number;
  prizePool: number;
  isRead: boolean;
  createdAt?: unknown;
}

export interface UserProfile {
  uid: string;
  playerCode: string;
  displayName: string;
  ffIgn?: string;
  ffUid?: string;
  photoURL?: string;
  bio?: string;
  bioColor?: BioColorId;
  bioFont?: BioFontId;
  lastActiveAt?: unknown;
  activeMatchIds?: string[];
  walletBalance: number;
  totalEarned: number;
  matchesPlayed: number;
  wins: number;
  kills: number;
  isBlocked: boolean;
  isChatMuted?: boolean;
  blockReason?: string;
  role: 'player' | 'admin';
  referredByUid?: string;
  referredByCode?: string;
  referralEarnings?: number;
  pendingDepositTxId?: string;
  weeklyEarned?: number;
  weeklyMatches?: number;
  weekKey?: string;
  monthlyEarned?: number;
  monthlyMatches?: number;
  monthKey?: string;
  lastMatchId?: string;
  lastTxId?: string;
  coins?: number;
  unlockedFrames?: string[];
  equippedFrame?: AvatarFrameId;
  isVerified?: boolean;
  verifiedType?: VerifiedApplicantType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AvatarFrameId =
  | 'rgb'
  | 'gold'
  | 'cyber'
  | 'inferno'
  | 'royal'
  | 'diamond'
  | 'crown';

export interface ShopFrameItem {
  id: AvatarFrameId;
  name: string;
  nameBn: string;
  cost: number;
  description: string;
  ringClass: string;
  glowClass: string;
  previewBadge: string;
  hasCrown?: boolean;
}

export const SHOP_FRAMES: ShopFrameItem[] = [
  {
    id: 'rgb',
    name: 'RGB Pulse',
    nameBn: 'আরজিবি পালস (ফ্রি)',
    cost: 0,
    description: 'Default animated RGB neon lighting ring.',
    ringClass: 'rgb-avatar-ring',
    glowClass: 'rgb-avatar-glow',
    previewBadge: 'DEFAULT',
  },
  {
    id: 'gold',
    name: 'Solar Gold',
    nameBn: 'সোলার গোল্ড',
    cost: 15,
    description: 'Metallic rotating gold champion aura.',
    ringClass: 'frame-ring-gold',
    glowClass: 'frame-glow-gold',
    previewBadge: 'POPULAR',
  },
  {
    id: 'cyber',
    name: 'Cyber Cyan',
    nameBn: 'সাইবার সায়ান',
    cost: 25,
    description: 'Electric cyan & cobalt plasma orbit.',
    ringClass: 'frame-ring-cyber',
    glowClass: 'frame-glow-cyber',
    previewBadge: 'PRO',
  },
  {
    id: 'inferno',
    name: 'Inferno Blaze',
    nameBn: 'ইনফার্নো ফায়ার',
    cost: 40,
    description: 'Fiery crimson & blazing amber ember ring.',
    ringClass: 'frame-ring-inferno',
    glowClass: 'frame-glow-inferno',
    previewBadge: 'HOT',
  },
  {
    id: 'royal',
    name: 'Royal Violet',
    nameBn: 'রয়্যাল ভায়োলেট',
    cost: 60,
    description: 'Regal amethyst & magenta pulse aura.',
    ringClass: 'frame-ring-royal',
    glowClass: 'frame-glow-royal',
    previewBadge: 'EPIC',
  },
  {
    id: 'diamond',
    name: 'Diamond Frost',
    nameBn: 'ডায়মন্ড ফ্রস্ট',
    cost: 100,
    description: 'Crystalline ice shimmer for top fraggers.',
    ringClass: 'frame-ring-diamond',
    glowClass: 'frame-glow-diamond',
    previewBadge: 'MYTHIC',
  },
  {
    id: 'crown',
    name: 'Emperor Crown',
    nameBn: 'এম্পেরর ক্রাউন',
    cost: 150,
    description: 'Floating golden crown with legend halo.',
    ringClass: 'frame-ring-crown',
    glowClass: 'frame-glow-crown',
    previewBadge: 'LEGEND',
    hasCrown: true,
  },
];

export function getShopFrame(id?: string): ShopFrameItem {
  return SHOP_FRAMES.find((f) => f.id === id) || SHOP_FRAMES[0];
}

export type VerifiedApplicantType = 'player' | 'creator';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';

export interface VerificationRequest {
  uid: string;
  playerCode: string;
  displayName: string;
  photoURL?: string;
  applicantType: VerifiedApplicantType;
  reason: string;
  youtubeUrl?: string;
  tiktokUrl?: string;
  otherLink?: string;
  followersInfo?: string;
  status: VerificationStatus;
  rejectReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminRecord {
  uid: string;
  email: string;
  displayName?: string;
  playerCode?: string;
  roleType?: 'super_admin' | 'sub_admin';
  grantedBy?: string;
  grantedAt?: unknown;
}

export interface ReferralRecord {
  uid: string;
  playerCode: string;
  displayName: string;
  referrerUid: string;
  referrerCode: string;
  totalCommissionEarned: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  updatedAt?: unknown;
}

export interface Tournament {
  id: string;
  title: string;
  mode: TournamentMode;
  subMode?: TournamentSubMode;
  pov?: POVType;
  matchNumber?: string;
  mapName: string;
  imageUrl?: string;
  entryFee: number;
  entryCurrency?: 'cash' | 'coin';
  entryCoinFee?: number;
  prizePool: number;
  perKillPrize: number;
  coinsPerKill?: number;
  prize1st?: string;
  prize2nd?: string;
  prize3rd?: string;
  prize4th?: string;
  prize5th?: string;
  maxSlots: number;
  joinedCount: number;
  status: TournamentStatus;
  scheduledAt: string;
  startsAtIso?: string;
  rulesText?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TournamentRoomSecret {
  roomId: string;
  roomPassword: string;
  updatedAt?: unknown;
}

export interface SlotBooking {
  slotNumber: number;
  tournamentId: string;
  uid: string;
  playerCode: string;
  ffIgn: string;
  bookedAt?: unknown;
}

export interface Registration {
  tournamentId: string;
  uid: string;
  playerCode: string;
  accountName: string;
  ffIgn: string;
  ffUid: string;
  partnerIgn?: string;
  slotNumber: number;
  entryPaid: number;
  placement: number;
  kills: number;
  prizeWon: number;
  coinsAwarded?: number;
  payoutCredited: boolean;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface TransactionRecord {
  id: string;
  uid: string;
  playerCode: string;
  accountName: string;
  type: TransactionType;
  amount: number;
  method: PaymentMethod;
  accountNumber?: string;
  trxReference?: string;
  trxKey?: string;
  tournamentId?: string;
  sourceUid?: string;
  sourceTxId?: string;
  status: TransactionStatus;
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  uid: string;
  playerCode: string;
  senderName: string;
  isAdminSender: boolean;
  text: string;
  replyToId?: string;
  replyToUid?: string;
  replyToPlayerCode?: string;
  replyToSender?: string;
  replyToText?: string;
  createdAt?: unknown;
}

export interface ChatMeta {
  channelId: string;
  pinnedMessageId?: string;
  pinnedText?: string;
  pinnedSenderName?: string;
  pinnedSenderUid?: string;
  isLocked?: boolean;
  pinnedUpdatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  targetUid: string;
  title: string;
  body: string;
  category: NotificationCategory;
  tournamentId?: string;
  senderUid?: string;
  senderName?: string;
  isRead: boolean;
  createdAt?: unknown;
}

export const MODE_LABELS: Record<TournamentMode, string> = {
  br_solo: 'BR Solo',
  br_duo: 'BR Duo',
  lone_wolf: 'Lone Wolf',
  cs: 'Clash Squad',
};

export const MODE_IMAGES: Record<TournamentMode, string> = {
  br_solo: './src/assets/images/mode_battle_royale_1795866093429.jpg',
  br_duo: './src/assets/images/mode_battle_royale_1795866093429.jpg',
  lone_wolf: './src/assets/images/mode_lone_wolf_1795866092977.jpg',
  cs: './src/assets/images/mode_clash_squad_1795866093538.jpg',
};

export const PRESET_MATCH_COVERS: Array<{ label: string; url: string }> = [
  {
    label: 'Arena Promo Hero',
    url: './src/assets/images/arena_promo_banner_1795958957588.jpg',
  },
  {
    label: 'Battle Royale Tactical',
    url: './src/assets/images/mode_battle_royale_1795866093429.jpg',
  },
  {
    label: 'Clash Squad Arena',
    url: './src/assets/images/mode_clash_squad_1795866093538.jpg',
  },
  {
    label: 'Lone Wolf 1v1 Cage',
    url: './src/assets/images/mode_lone_wolf_1795866092977.jpg',
  },
  {
    label: 'Command Operations',
    url: './src/assets/images/hero_tactical_arena_1795866094051.jpg',
  },
];

export interface ArenaCategoryMeta {
  id: ArenaCategoryId;
  title: string;
  subtitle: string;
  imageUrl: string;
  subModes: TournamentSubMode[];
  directSubMode?: TournamentSubMode;
}

export const ARENA_CATEGORIES: ArenaCategoryMeta[] = [
  {
    id: 'cat_br',
    title: 'BR MATCHES',
    subtitle: 'Solo • Duo • Esports PRO',
    imageUrl: './src/assets/images/badge_br_match_1795958955390.jpg',
    subModes: ['br_solo', 'br_duo', 'br_esports'],
  },
  {
    id: 'cat_cs',
    title: 'CS MATCHES',
    subtitle: '4v4 • 1v1 • Headshot Only',
    imageUrl: './src/assets/images/badge_cs_match_1795958956306.jpg',
    subModes: ['cs_4v4', 'cs_1v1', 'cs_headshot'],
  },
  {
    id: 'cat_lw',
    title: 'LW MATCHES',
    subtitle: '1v1 • 2v2 • Lose To Win',
    imageUrl: './src/assets/images/badge_lw_match_1795958956460.jpg',
    subModes: ['lw_1v1', 'lw_2v2', 'lw_lose_to_win', 'lw_headshot'],
  },
  {
    id: 'cat_tournament',
    title: 'TOURNAMENT MATCH',
    subtitle: 'Championship • Custom Events',
    imageUrl: './src/assets/images/badge_tourney_match_1795958957392.jpg',
    subModes: ['tournament_special'],
    directSubMode: 'tournament_special',
  },
  {
    id: 'cat_free',
    title: 'FREE MATCH',
    subtitle: 'Free Entry • Coin Entry Matches',
    imageUrl: './src/assets/images/badge_free_match.jpg',
    subModes: ['free_match'],
    directSubMode: 'free_match',
  },
];

export interface SubModeMeta {
  id: TournamentSubMode;
  categoryId: ArenaCategoryId;
  label: string;
  typeLabel: string;
  mode: TournamentMode;
  teamSize: 1 | 2 | 4;
  defaultSlots: number;
  badgeText: string;
  imageUrl: string;
}

export const SUB_MODE_META: Record<TournamentSubMode, SubModeMeta> = {
  br_solo: {
    id: 'br_solo',
    categoryId: 'cat_br',
    label: 'BR Solo',
    typeLabel: 'Solo',
    mode: 'br_solo',
    teamSize: 1,
    defaultSlots: 48,
    badgeText: 'BR SOLO',
    imageUrl: './src/assets/images/badge_br_match_1795958955390.jpg',
  },
  br_duo: {
    id: 'br_duo',
    categoryId: 'cat_br',
    label: 'BR Duo',
    typeLabel: 'Duo',
    mode: 'br_duo',
    teamSize: 2,
    defaultSlots: 48,
    badgeText: 'BR DUO',
    imageUrl: './src/assets/images/badge_br_match_1795958955390.jpg',
  },
  br_esports: {
    id: 'br_esports',
    categoryId: 'cat_br',
    label: 'BR E-Sports PRO League',
    typeLabel: 'Squad',
    mode: 'br_duo',
    teamSize: 4,
    defaultSlots: 48,
    badgeText: 'PRO LEAGUE',
    imageUrl: './src/assets/images/badge_br_match_1795958955390.jpg',
  },
  cs_4v4: {
    id: 'cs_4v4',
    categoryId: 'cat_cs',
    label: 'Clash Squad',
    typeLabel: '4v4',
    mode: 'cs',
    teamSize: 4,
    defaultSlots: 8,
    badgeText: 'CS 4 VS 4',
    imageUrl: './src/assets/images/badge_cs_match_1795958956306.jpg',
  },
  cs_1v1: {
    id: 'cs_1v1',
    categoryId: 'cat_cs',
    label: 'CS 1v1',
    typeLabel: '1v1',
    mode: 'cs',
    teamSize: 1,
    defaultSlots: 2,
    badgeText: 'CS 1 VS 1',
    imageUrl: './src/assets/images/badge_cs_match_1795958956306.jpg',
  },
  cs_headshot: {
    id: 'cs_headshot',
    categoryId: 'cat_cs',
    label: 'CS Headshot Only',
    typeLabel: 'Headshot',
    mode: 'cs',
    teamSize: 4,
    defaultSlots: 8,
    badgeText: 'CS HEADSHOT',
    imageUrl: './src/assets/images/badge_cs_match_1795958956306.jpg',
  },
  lw_1v1: {
    id: 'lw_1v1',
    categoryId: 'cat_lw',
    label: 'Lone Wolf 1V1',
    typeLabel: '1v1',
    mode: 'lone_wolf',
    teamSize: 1,
    defaultSlots: 2,
    badgeText: 'LW 1 VS 1',
    imageUrl: './src/assets/images/badge_lw_match_1795958956460.jpg',
  },
  lw_2v2: {
    id: 'lw_2v2',
    categoryId: 'cat_lw',
    label: 'Lone Wolf 2V2',
    typeLabel: '2v2',
    mode: 'lone_wolf',
    teamSize: 2,
    defaultSlots: 4,
    badgeText: 'LW 2 VS 2',
    imageUrl: './src/assets/images/badge_lw_match_1795958956460.jpg',
  },
  lw_lose_to_win: {
    id: 'lw_lose_to_win',
    categoryId: 'cat_lw',
    label: 'Lose To Win',
    typeLabel: '1v1',
    mode: 'lone_wolf',
    teamSize: 1,
    defaultSlots: 2,
    badgeText: 'LOSE TO WIN',
    imageUrl: './src/assets/images/badge_lw_match_1795958956460.jpg',
  },
  lw_headshot: {
    id: 'lw_headshot',
    categoryId: 'cat_lw',
    label: 'LW Headshot Only',
    typeLabel: '2v2',
    mode: 'lone_wolf',
    teamSize: 2,
    defaultSlots: 4,
    badgeText: 'LW HEADSHOT',
    imageUrl: './src/assets/images/badge_lw_match_1795958956460.jpg',
  },
  tournament_special: {
    id: 'tournament_special',
    categoryId: 'cat_tournament',
    label: 'Tournament Match',
    typeLabel: 'Special',
    mode: 'br_duo',
    teamSize: 2,
    defaultSlots: 48,
    badgeText: 'TOURNAMENT',
    imageUrl: './src/assets/images/badge_tourney_match_1795958957392.jpg',
  },
  free_match: {
    id: 'free_match',
    categoryId: 'cat_free',
    label: 'Free / Coin Match',
    typeLabel: 'Free / Coin',
    mode: 'br_solo',
    teamSize: 1,
    defaultSlots: 48,
    badgeText: 'FREE MATCH',
    imageUrl: './src/assets/images/badge_free_match.jpg',
  },
};

export function resolveTournamentSubMode(t: Tournament): TournamentSubMode {
  if (t.subMode && SUB_MODE_META[t.subMode]) {
    return t.subMode;
  }
  switch (t.mode) {
    case 'br_solo':
      return 'br_solo';
    case 'br_duo':
      return 'br_duo';
    case 'cs':
      return 'cs_4v4';
    case 'lone_wolf':
      return 'lw_1v1';
    default:
      return 'br_solo';
  }
}

export function getTournamentMatchNumber(t: Tournament): string {
  const custom = (t.matchNumber || '').trim();
  if (custom) {
    return custom.startsWith('#') ? custom : `#${custom}`;
  }
  const clean = t.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();
  return `#${clean || '100001'}`;
}

export const DEFAULT_FALLBACK_MATCH_RULES = 'No teaming, no hacks, no emulators.';

export function sanitizeDefaultMatchRules(
  raw: unknown
): Partial<Record<TournamentSubMode, string>> {
  const out: Partial<Record<TournamentSubMode, string>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(SUB_MODE_META) as TournamentSubMode[]) {
    const val = src[key];
    if (typeof val === 'string') {
      const trimmed = val.trim().slice(0, 1000);
      if (trimmed.length > 0) {
        out[key] = trimmed;
      }
    }
  }
  return out;
}

export function getCurrentWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getCurrentMonthKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// ==================== SUPPORT TICKETS, LIVE FAQ & AI CHAT ====================

export type SupportTicketCategory = 'deposit' | 'withdraw' | 'match' | 'account' | 'other';
export type SupportTicketStatus = 'open' | 'admin_replied' | 'resolved' | 'closed';
export type SupportSenderRole = 'user' | 'admin' | 'system';

export interface SupportTicket {
  id: string;
  uid: string;
  playerCode: string;
  displayName: string;
  photoURL?: string;
  subject: string;
  category: SupportTicketCategory;
  status: SupportTicketStatus;
  aiSummary?: string;
  lastMessage: string;
  lastSenderRole: SupportSenderRole;
  unreadForAdmin: number;
  unreadForUser: number;
  connectionState?: 'waiting' | 'connected' | 'closed';
  assignedAdminUid?: string;
  assignedAdminName?: string;
  acceptedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportAdminRecord {
  uid: string;
  email: string;
  displayName: string;
  playerCode: string;
  enabled: boolean;
  grantedBy: string;
  grantedAt?: unknown;
  updatedAt?: unknown;
}

export interface SmsSyncAgentRecord {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  enabled: boolean;
  syncCount: number;
  lastSyncAt?: unknown;
  lastTrxKey?: string;
  grantedBy: string;
  grantedAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  text: string;
  createdAt?: unknown;
}

export type FaqCategory = 'deposit' | 'withdraw' | 'match' | 'account' | 'general';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category: FaqCategory;
  order: number;
  enabled: boolean;
  updatedAt?: unknown;
}

export const SUPPORT_CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  deposit: 'Deposit',
  withdraw: 'Withdraw',
  match: 'Match & Room',
  account: 'Account & Badge',
  other: 'Other',
};

export const FAQ_CATEGORY_LABELS: Record<FaqCategory, string> = {
  deposit: 'Deposit',
  withdraw: 'Withdraw',
  match: 'Match & Room',
  account: 'Account & Bio',
  general: 'General',
};

export const DEFAULT_FAQS: Array<Omit<FaqItem, 'updatedAt'>> = [
  {
    id: 'faq_deposit_pending',
    question: 'ডিপোজিট পেন্ডিং দেখাচ্ছে কেন? কতক্ষণে অ্যাড হবে?',
    answer:
      'সঠিক TrxID ও পরিমাণ মিললে অটো পেমেন্ট সাথে সাথেই অ্যাড হয়ে যায়। যদি TrxID এখনো ভেরিফাই না হয়, তাহলে সেটি পেন্ডিং হিসেবে অ্যাডমিনের কাছে যায় এবং সাধারণত ৫–১৫ মিনিটের মধ্যে অ্যাপ্রুভ করা হয়।',
    category: 'deposit',
    order: 1,
    enabled: true,
  },
  {
    id: 'faq_withdraw_time',
    question: 'উইথড্র টাকা কত সময়ের মধ্যে পাবো?',
    answer:
      'উইথড্র রিকোয়েস্ট পাঠানোর পর অ্যাডমিন যাচাই করে সাধারণত ১৫–৬০ মিনিটের মধ্যে bKash, Nagad বা Rocket নম্বরে পাঠিয়ে দেন। মিনিমাম উইথড্র অ্যামাউন্ট ও দৈনিক লিমিট উইথড্র পেজে দেখা যায়।',
    category: 'withdraw',
    order: 2,
    enabled: true,
  },
  {
    id: 'faq_room_id',
    question: 'ম্যাচের রুম আইডি ও পাসওয়ার্ড কোথায় পাবো?',
    answer:
      'ম্যাচে স্লট বুক করার পর "My Matches" অথবা ওই ম্যাচের কার্ডে ঢুকলে ম্যাচ শুরুর ১০–১৫ মিনিট আগে Room ID ও Password দেখতে পাবেন। রুম আইডি দেওয়া হলে ফোন নোটিফিকেশনও যাবে।',
    category: 'match',
    order: 3,
    enabled: true,
  },
  {
    id: 'faq_prize_coins',
    question: 'ম্যাচের প্রাইজ ও কয়েন কখন যোগ হয়?',
    answer:
      'ম্যাচ শেষ হলে অ্যাডমিন রেজাল্ট ও কিল চেক করে উইন প্রাইজ সরাসরি ওয়ালেটে এবং কিল অনুযায়ী কয়েন প্রোফাইলে যোগ করে দেন। কয়েন দিয়ে প্রোফাইল শপ থেকে RGB ফ্রেম আনলক করা যায়।',
    category: 'match',
    order: 4,
    enabled: true,
  },
  {
    id: 'faq_bio_verify',
    question: 'বায়ো বা ভেরিফাইড ব্যাজ কীভাবে পাবো?',
    answer:
      'Profile > Update Bio থেকে স্টাইলিশ বায়ো (সর্বোচ্চ ৫০ অক্ষর) রিকোয়েস্ট পাঠাতে পারবেন। আর Verified Badge অপশনে গিয়ে প্লেয়ার বা ক্রিয়েটর (YouTube/TikTok) ফর্ম পূরণ করলে অ্যাডমিন যাচাই করে ব্যাজ চালু করবেন।',
    category: 'account',
    order: 5,
    enabled: true,
  },
  {
    id: 'faq_promote_earn',
    question: 'Promote & Earn এ ভিডিও সাবমিট করে কীভাবে টাকা পাবো?',
    answer:
      'Profile থেকে Promote & Earn এ গিয়ে YouTube/TikTok/Facebook/Instagram ভিডিওর লিংক, ভিউ, লাইক, কমেন্ট ও চ্যানেলের নাম সাবমিট করুন। সর্বনিম্ন ১,০০০ ভিউ লাগবে, প্রতি ১,০০০ ভিউতে ৳15 (সর্বোচ্চ ৳150)। দিনে সর্বোচ্চ ২টি সাবমিশন। অ্যাডমিন যাচাই করে অ্যাপ্রুভ করলে টাকা সরাসরি ওয়ালেটে যোগ হবে।',
    category: 'general',
    order: 6,
    enabled: true,
  },
  {
    id: 'faq_contact_admin',
    question: 'সমস্যা সমাধান না হলে অ্যাডমিনের সাথে কীভাবে কথা বলবো?',
    answer:
      'AI চ্যাটবটে সমস্যা বলুন। সমাধান না হলে নিচের "অ্যাডমিনের সাথে কানেক্ট করুন" বাটনে চাপ দিলে সরাসরি সাপোর্ট টিকেট ওপেন হবে এবং দ্রুত রিপ্লাইয়ের জন্য অ্যাডমিনের টেলিগ্রাম আইডিও পাবেন।',
    category: 'general',
    order: 6,
    enabled: true,
  },
];



