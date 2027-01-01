const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const PLAYER_CODE_RE = /^[A-Z0-9-]+$/;
const TRX_KEY_RE = /^[A-Z0-9_-]+$/;

function isTs(v: unknown): boolean {
  return Boolean(
    v &&
      typeof v === 'object' &&
      typeof (v as { toMillis?: unknown }).toMillis === 'function'
  );
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidIdStr(v: unknown): boolean {
  return typeof v === 'string' && v.length >= 1 && v.length <= 128 && VALID_ID_RE.test(v);
}

function checkStr(
  data: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  optional = false,
  allowNull = true
): string | null {
  if (!(key in data)) return optional ? null : `miss:${key}`;
  const v = data[key];
  if (v === null) return optional && allowNull ? null : `null:${key}`;
  if (typeof v !== 'string') return `type:${key}=${typeof v}`;
  if (v.length < min || v.length > max) return `len:${key}=${v.length}`;
  return null;
}

function checkNum(
  data: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  optional = false,
  allowNull = true
): string | null {
  if (!(key in data)) return optional ? null : `miss:${key}`;
  const v = data[key];
  if (v === null) return optional && allowNull ? null : `null:${key}`;
  if (!isNum(v)) return `type:${key}=${typeof v}`;
  if (v < min || v > max) return `rng:${key}=${v}`;
  return null;
}

function checkEnum(
  data: Record<string, unknown>,
  key: string,
  allowed: string[],
  optional = false,
  allowNull = true
): string | null {
  if (!(key in data)) return optional ? null : `miss:${key}`;
  const v = data[key];
  if (v === null) return optional && allowNull ? null : `null:${key}`;
  if (typeof v !== 'string' || !allowed.includes(v)) return `enum:${key}=${String(v).slice(0, 16)}`;
  return null;
}

const USER_REQUIRED = [
  'uid', 'playerCode', 'displayName', 'walletBalance', 'totalEarned',
  'matchesPlayed', 'wins', 'kills', 'isBlocked', 'role', 'createdAt', 'updatedAt',
];

const USER_ALLOWED = new Set([
  'uid', 'playerCode', 'displayName', 'ffIgn', 'ffUid', 'photoURL',
  'bio', 'bioColor', 'bioFont', 'lastActiveAt', 'activeMatchIds',
  'walletBalance', 'totalEarned', 'matchesPlayed', 'wins', 'kills',
  'isBlocked', 'isChatMuted', 'blockReason', 'role',
  'referredByUid', 'referredByCode', 'referralEarnings',
  'pendingDepositTxId', 'weeklyEarned', 'weeklyMatches', 'weekKey',
  'monthlyEarned', 'monthlyMatches', 'monthKey',
  'lastMatchId', 'lastTxId',
  'coins', 'unlockedFrames', 'equippedFrame', 'isVerified', 'verifiedType',
  'createdAt', 'updatedAt',
]);

export function diagnoseUserProfile(data: Record<string, unknown> | undefined | null): string {
  if (!data) return 'u:missing';
  const issues: string[] = [];
  for (const k of USER_REQUIRED) {
    if (!(k in data)) issues.push(`miss:${k}`);
  }
  for (const k of Object.keys(data)) {
    if (!USER_ALLOWED.has(k)) issues.push(`extra:${k}`);
  }
  if ('uid' in data && !isValidIdStr(data.uid)) issues.push('bad:uid');
  if ('playerCode' in data) {
    const pc = data.playerCode;
    if (typeof pc !== 'string' || pc.length < 4 || pc.length > 20 || !PLAYER_CODE_RE.test(pc)) {
      issues.push(`bad:pc=${String(pc).slice(0, 14)}`);
    }
  }
  const checks = [
    checkStr(data, 'displayName', 1, 50, false, false),
    checkStr(data, 'ffIgn', 0, 40, true),
    checkStr(data, 'ffUid', 0, 30, true),
    checkStr(data, 'photoURL', 0, 500, true),
    checkStr(data, 'bio', 0, 50, true),
    checkEnum(data, 'bioColor', ['emerald', 'cyan', 'gold', 'crimson', 'violet', 'pink', 'orange', 'white'], true),
    checkEnum(data, 'bioFont', ['rajdhani', 'orbitron', 'bebas', 'pacifico', 'playfair', 'mono'], true),
    checkNum(data, 'walletBalance', 0, 10000000, false, false),
    checkNum(data, 'totalEarned', 0, 10000000, false, false),
    checkNum(data, 'matchesPlayed', 0, 100000, false, false),
    checkNum(data, 'wins', 0, 100000, false, false),
    checkNum(data, 'kills', 0, 1000000, false, false),
    checkStr(data, 'blockReason', 0, 200, true),
    checkEnum(data, 'role', ['player', 'admin'], false, false),
    checkStr(data, 'referredByUid', 0, 128, true),
    checkStr(data, 'referredByCode', 0, 20, true),
    checkNum(data, 'referralEarnings', 0, 10000000, true),
    checkStr(data, 'pendingDepositTxId', 0, 128, true),
    checkNum(data, 'weeklyEarned', 0, 10000000, true),
    checkNum(data, 'weeklyMatches', 0, 100000, true),
    checkStr(data, 'weekKey', 0, 12, true),
    checkNum(data, 'monthlyEarned', 0, 10000000, true),
    checkNum(data, 'monthlyMatches', 0, 100000, true),
    checkStr(data, 'monthKey', 0, 10, true),
    checkStr(data, 'lastMatchId', 0, 128, true),
    checkStr(data, 'lastTxId', 0, 128, true),
    checkNum(data, 'coins', 0, 10000000, true),
    checkEnum(data, 'equippedFrame', ['rgb', 'gold', 'cyber', 'inferno', 'royal', 'diamond', 'crown'], true),
    checkEnum(data, 'verifiedType', ['player', 'creator'], true),
  ];
  for (const c of checks) if (c) issues.push(c);
  if ('isBlocked' in data && typeof data.isBlocked !== 'boolean') issues.push(`type:isBlocked=${typeof data.isBlocked}`);
  if ('isChatMuted' in data && data.isChatMuted !== null && typeof data.isChatMuted !== 'boolean') {
    issues.push(`type:isChatMuted=${typeof data.isChatMuted}`);
  }
  if ('isVerified' in data && data.isVerified !== null && typeof data.isVerified !== 'boolean') {
    issues.push(`type:isVerified=${typeof data.isVerified}`);
  }
  if ('lastActiveAt' in data && data.lastActiveAt !== null && !isTs(data.lastActiveAt)) {
    issues.push(`type:lastActiveAt=${typeof data.lastActiveAt}`);
  }
  if ('activeMatchIds' in data && data.activeMatchIds !== null) {
    if (!Array.isArray(data.activeMatchIds)) issues.push('type:activeMatchIds');
    else if (data.activeMatchIds.length > 20) issues.push(`len:activeMatchIds=${data.activeMatchIds.length}`);
    else if (data.activeMatchIds.length > 0 && (typeof data.activeMatchIds[0] !== 'string' || data.activeMatchIds[0].length > 128)) {
      issues.push('bad:activeMatchIds[0]');
    }
  }
  if ('unlockedFrames' in data && data.unlockedFrames !== null) {
    if (!Array.isArray(data.unlockedFrames)) issues.push('type:unlockedFrames');
    else if (data.unlockedFrames.length > 20) issues.push(`len:unlockedFrames=${data.unlockedFrames.length}`);
    else if (data.unlockedFrames.length > 0 && (typeof data.unlockedFrames[0] !== 'string' || data.unlockedFrames[0].length > 30)) {
      issues.push('bad:unlockedFrames[0]');
    }
  }
  if ('createdAt' in data && !isTs(data.createdAt)) issues.push(`type:createdAt=${data.createdAt === null ? 'null' : typeof data.createdAt}`);
  if ('updatedAt' in data && !isTs(data.updatedAt)) issues.push(`type:updatedAt=${data.updatedAt === null ? 'null' : typeof data.updatedAt}`);
  return issues.length > 0 ? issues.slice(0, 4).join(',') : 'OK';
}

const TX_REQUIRED = [
  'id', 'uid', 'playerCode', 'accountName', 'type', 'amount',
  'method', 'status', 'createdAt', 'updatedAt',
];
const TX_ALLOWED = new Set([
  'id', 'uid', 'playerCode', 'accountName', 'type', 'amount',
  'method', 'accountNumber', 'trxReference', 'trxKey', 'tournamentId',
  'sourceUid', 'sourceTxId', 'status', 'adminNote', 'createdAt', 'updatedAt',
]);

export function diagnoseTransaction(data: Record<string, unknown> | undefined | null): string {
  if (!data) return 'tx:missing';
  const issues: string[] = [];
  for (const k of TX_REQUIRED) if (!(k in data)) issues.push(`miss:${k}`);
  for (const k of Object.keys(data)) if (!TX_ALLOWED.has(k)) issues.push(`extra:${k}`);
  if ('id' in data && !isValidIdStr(data.id)) issues.push('bad:id');
  if ('uid' in data && !isValidIdStr(data.uid)) issues.push('bad:uid');
  const checks = [
    checkStr(data, 'playerCode', 4, 20, false, false),
    checkStr(data, 'accountName', 1, 50, false, false),
    checkEnum(data, 'type', ['deposit', 'withdrawal', 'entry_fee', 'win_payout', 'refund', 'referral_commission'], false, false),
    checkNum(data, 'amount', 0.0001, 1000000, false, false),
    checkEnum(data, 'method', ['bkash', 'nagad', 'rocket', 'binance', 'upi', 'card', 'wallet', 'admin_payout', 'referral'], false, false),
    checkStr(data, 'accountNumber', 0, 40, true, false),
    checkStr(data, 'trxReference', 0, 60, true, false),
    checkStr(data, 'tournamentId', 0, 128, true, false),
    checkStr(data, 'sourceUid', 0, 128, true, false),
    checkStr(data, 'sourceTxId', 0, 128, true, false),
    checkEnum(data, 'status', ['pending', 'approved', 'rejected'], false, false),
    checkStr(data, 'adminNote', 0, 200, true, false),
  ];
  for (const c of checks) if (c) issues.push(c);
  if ('trxKey' in data) {
    const tk = data.trxKey;
    if (typeof tk !== 'string' || tk.length < 4 || tk.length > 40 || !TRX_KEY_RE.test(tk)) {
      issues.push(`bad:trxKey=${String(tk).slice(0, 16)}`);
    }
  }
  if ('createdAt' in data && !isTs(data.createdAt)) issues.push(`type:createdAt=${data.createdAt === null ? 'null' : typeof data.createdAt}`);
  if ('updatedAt' in data && !isTs(data.updatedAt)) issues.push(`type:updatedAt=${data.updatedAt === null ? 'null' : typeof data.updatedAt}`);
  return issues.length > 0 ? issues.slice(0, 4).join(',') : 'OK';
}

const REC_REQUIRED = ['trxKey', 'method', 'amount', 'claimed', 'createdAt'];
const REC_ALLOWED = new Set([
  'trxKey', 'method', 'amount', 'senderNumber', 'claimed', 'claimedBy', 'createdAt', 'claimedAt',
]);

export function diagnoseGatewayReceipt(data: Record<string, unknown> | undefined | null): string {
  if (!data) return 'rec:missing';
  const issues: string[] = [];
  for (const k of REC_REQUIRED) if (!(k in data)) issues.push(`miss:${k}`);
  for (const k of Object.keys(data)) if (!REC_ALLOWED.has(k)) issues.push(`extra:${k}`);
  if ('trxKey' in data) {
    const tk = data.trxKey;
    if (typeof tk !== 'string' || tk.length < 4 || tk.length > 40 || !TRX_KEY_RE.test(tk)) {
      issues.push(`bad:trxKey=${String(tk).slice(0, 16)}`);
    }
  }
  const checks = [
    checkEnum(data, 'method', ['bkash', 'nagad', 'rocket', 'binance', 'upi'], false, false),
    checkNum(data, 'amount', 10, 100000, false, false),
    checkStr(data, 'senderNumber', 0, 40, true),
    checkStr(data, 'claimedBy', 0, 128, true),
  ];
  for (const c of checks) if (c) issues.push(c);
  if ('claimed' in data && typeof data.claimed !== 'boolean') issues.push(`type:claimed=${typeof data.claimed}`);
  if ('createdAt' in data && !isTs(data.createdAt)) issues.push(`type:createdAt=${data.createdAt === null ? 'null' : typeof data.createdAt}`);
  if ('claimedAt' in data && data.claimedAt !== null && !isTs(data.claimedAt)) issues.push(`type:claimedAt=${typeof data.claimedAt}`);
  return issues.length > 0 ? issues.slice(0, 4).join(',') : 'OK';
}
