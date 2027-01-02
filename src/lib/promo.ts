// Promote & Earn (Creator Rewards) shared constants + helpers.
// Rates mirror the reference program; admin can change them here in one place.
export const PROMO_DAILY_LIMIT = 2;
export const PROMO_MIN_VIEWS = 1000;
export const PROMO_RATE_PER_1000_VIEWS = 15; // TK per 1,000 views (1K slab)
export const PROMO_RATE_PER_100_LIKES = 0; // TK per 100 likes (0 = off, like reference)
export const PROMO_RATE_PER_50_COMMENTS = 0; // TK per 50 comments (0 = off)
export const PROMO_BASE_REWARD = 0;
export const PROMO_MAX_REWARD = 150;

export type PromoPlatform = 'youtube' | 'tiktok' | 'facebook' | 'instagram' | 'other';
export type PromoStatus = 'pending' | 'approved' | 'rejected';

export interface PromoSubmission {
  id: string;
  uid: string;
  playerCode: string;
  accountName: string;
  platform: PromoPlatform;
  link: string;
  views: number;
  likes: number;
  comments: number;
  estimatedReward: number;
  channelName: string;
  notes: string;
  status: PromoStatus;
  approvedAmount?: number;
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

/** Parse engagement input supporting K / M / B suffixes, e.g. "1.8K" -> 1800, "5K" -> 5000. */
export function parseEngagement(raw: string): number {
  const cleaned = (raw || '').trim().replace(/,/g, '').toUpperCase();
  if (!cleaned) return 0;
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*([KMB])?$/);
  if (!match) {
    const numeric = Number(cleaned.replace(/[^0-9.]/g, ''));
    return Number.isFinite(numeric) ? Math.max(0, Math.round(numeric)) : 0;
  }
  const base = Number(match[1]);
  const mult =
    match[2] === 'K' ? 1_000 : match[2] === 'M' ? 1_000_000 : match[2] === 'B' ? 1_000_000_000 : 1;
  return Math.max(0, Math.round(base * mult));
}

export interface PromoRates {
  ratePer1000Views: number;
  ratePer100Likes: number;
  ratePer50Comments: number;
  baseReward: number;
  maxReward: number;
  minViews: number;
  dailyLimit: number;
}
export const DEFAULT_PROMO_RATES: PromoRates = {
  ratePer1000Views: PROMO_RATE_PER_1000_VIEWS,
  ratePer100Likes: PROMO_RATE_PER_100_LIKES,
  ratePer50Comments: PROMO_RATE_PER_50_COMMENTS,
  baseReward: PROMO_BASE_REWARD,
  maxReward: PROMO_MAX_REWARD,
  minViews: PROMO_MIN_VIEWS,
  dailyLimit: PROMO_DAILY_LIMIT,
};
export function promoRatesFromConfig(c?: {
  promoRatePer1000Views?: number; promoRatePer100Likes?: number; promoRatePer50Comments?: number;
  promoBaseReward?: number; promoMaxReward?: number; promoMinViews?: number; promoDailyLimit?: number;
} | null): PromoRates {
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return {
    ratePer1000Views: n(c?.promoRatePer1000Views, DEFAULT_PROMO_RATES.ratePer1000Views),
    ratePer100Likes: n(c?.promoRatePer100Likes, DEFAULT_PROMO_RATES.ratePer100Likes),
    ratePer50Comments: n(c?.promoRatePer50Comments, DEFAULT_PROMO_RATES.ratePer50Comments),
    baseReward: n(c?.promoBaseReward, DEFAULT_PROMO_RATES.baseReward),
    maxReward: n(c?.promoMaxReward, DEFAULT_PROMO_RATES.maxReward) || DEFAULT_PROMO_RATES.maxReward,
    minViews: n(c?.promoMinViews, DEFAULT_PROMO_RATES.minViews),
    dailyLimit: Math.max(1, Math.round(n(c?.promoDailyLimit, DEFAULT_PROMO_RATES.dailyLimit))),
  };
}
export function estimatePromoReward(views: number, likes: number, comments: number, rates: PromoRates = DEFAULT_PROMO_RATES): number {
  if (views < rates.minViews) return 0;
  const total =
    rates.baseReward +
    Math.floor(views / 1000) * rates.ratePer1000Views +
    Math.floor(likes / 100) * rates.ratePer100Likes +
    Math.floor(comments / 50) * rates.ratePer50Comments;
  return Math.min(rates.maxReward, Math.max(0, Number(total.toFixed(2))));
}

export function promoTsMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof (ts as { seconds?: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export function isPromoToday(ts: unknown): boolean {
  const ms = promoTsMillis(ts);
  if (!ms) return false;
  const d = new Date(ms);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}
