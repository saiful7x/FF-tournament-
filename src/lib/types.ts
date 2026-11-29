export type TournamentMode = 'br_solo' | 'br_duo' | 'lone_wolf' | 'cs';
export type TournamentStatus = 'upcoming' | 'live' | 'completed' | 'cancelled';
export type TransactionType =
  | 'deposit'
  | 'withdrawal'
  | 'entry_fee'
  | 'win_payout'
  | 'refund'
  | 'referral_commission';
export type GatewayMethodId = 'bkash' | 'nagad' | 'rocket' | 'binance' | 'upi';
export type PaymentMethod = GatewayMethodId | 'card' | 'wallet' | 'admin_payout' | 'referral';
export type TransactionStatus = 'pending' | 'approved' | 'rejected';
export type NotificationCategory = 'match' | 'finance' | 'security' | 'system';

export type AppThemeId =
  | 'emerald_ops'
  | 'crimson_fury'
  | 'cyber_blue'
  | 'royal_gold'
  | 'violet_storm';

export const APP_THEMES: Array<{
  id: AppThemeId;
  label: string;
  description: string;
  accentHex: string;
  secondaryHex: string;
  bgHex: string;
}> = [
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
];

export interface PaymentMethodConfig {
  id: GatewayMethodId;
  label: string;
  enabled: boolean;
  receivingNumber: string;
  accountType: string;
  instructions?: string;
  updatedAt?: unknown;
}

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
  arenaBannerImage?: string;
  arenaBannerTag?: string;
  arenaBannerTitle?: string;
  arenaBannerSubtitle?: string;
  updatedAt?: unknown;
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  supportTelegram: '',
  welcomeTitle: 'Welcome to FF-OPS Arena',
  welcomeBody:
    'Compete in daily BR Solo, BR Duo, Lone Wolf & Clash Squad custom tournaments. Add funds via our Auto Payment Gateway, lock your match slot, and win instant cash prizes.',
  officialChannelLabel: 'Join Official Channel',
  officialChannelUrl: '',
  supportGroupLabel: 'Support Group',
  supportGroupUrl: '',
  popupEnabled: true,
  appTheme: 'emerald_ops',
  arenaBannerImage: './src/assets/images/hero_tactical_arena_1795866094051.jpg',
  arenaBannerTag: 'Active Tournament Operations',
  arenaBannerTitle: 'Deploy Into Verified Free Fire Custom Rooms',
  arenaBannerSubtitle:
    'Pick your custom slot in BR Solo, BR Duo, Lone Wolf, and Clash Squad lobbies. Inspect 1st/2nd/3rd prizes, watch live countdowns, and receive automated payouts.',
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

export interface UserProfile {
  uid: string;
  playerCode: string;
  displayName: string;
  ffIgn?: string;
  ffUid?: string;
  photoURL?: string;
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
  lastMatchId?: string;
  lastTxId?: string;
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
  mapName: string;
  imageUrl?: string;
  entryFee: number;
  prizePool: number;
  perKillPrize: number;
  prize1st?: string;
  prize2nd?: string;
  prize3rd?: string;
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
  pinnedUpdatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  targetUid: string;
  title: string;
  body: string;
  category: NotificationCategory;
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
