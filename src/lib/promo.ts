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

export function estimatePromoReward(views: number, likes: number, comments: number): number {
  if (views < PROMO_MIN_VIEWS) return 0;
  const total =
    PROMO_BASE_REWARD +
    Math.floor(views / 1000) * PROMO_RATE_PER_1000_VIEWS +
    Math.floor(likes / 100) * PROMO_RATE_PER_100_LIKES +
    Math.floor(comments / 50) * PROMO_RATE_PER_50_COMMENTS;
  return Math.min(PROMO_MAX_REWARD, Math.max(0, Number(total.toFixed(2))));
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
