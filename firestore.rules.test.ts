// Phase 0 Security Rules Verification Suite (Dirty Dozen Adversarial Tests)
// Run against Firebase Emulator Suite when @firebase/rules-unit-testing is configured.

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'create' | 'update' | 'get' | 'list';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Admin Role Escalation',
    targetPath: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'attacker_uid',
      playerCode: 'FF-HACK01',
      displayName: 'Attacker',
      walletBalance: 0,
      totalEarned: 0,
      matchesPlayed: 0,
      wins: 0,
      kills: 0,
      isBlocked: false,
      role: 'admin',
    },
  },
  {
    id: 2,
    name: 'Wallet Inflation on Signup',
    targetPath: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'attacker_uid',
      playerCode: 'FF-HACK02',
      displayName: 'RichAttacker',
      walletBalance: 99999,
      totalEarned: 0,
      matchesPlayed: 0,
      wins: 0,
      kills: 0,
      isBlocked: false,
      role: 'player',
    },
  },
  {
    id: 3,
    name: 'Shadow Field Injection',
    targetPath: '/users/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      displayName: 'ProPlayer',
      isVerified: true,
    },
  },
  {
    id: 4,
    name: 'Unverified Email Admin Spoof',
    targetPath: '/tournaments/tourney_spoof',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'tourney_spoof',
      title: 'Spoofed Match',
      mode: 'br_solo',
    },
  },
  {
    id: 5,
    name: 'Cross-User PII Scraping',
    targetPath: '/users/victim_uid/private/info',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 6,
    name: 'Unregistered Room Secret Sniping',
    targetPath: '/tournaments/t1/secrets/room',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 7,
    name: 'Free Match Join (Skip Debit)',
    targetPath: '/tournaments/t1/registrations/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      tournamentId: 't1',
      uid: 'attacker_uid',
      entryPaid: 0,
    },
  },
  {
    id: 8,
    name: 'Fake Deposit Auto-Approval',
    targetPath: '/transactions/tx_fake',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'tx_fake',
      uid: 'attacker_uid',
      type: 'deposit',
      amount: 5000,
      method: 'bkash',
      status: 'approved',
    },
  },
  {
    id: 9,
    name: 'Self-Service Prize Payout',
    targetPath: '/tournaments/t1/registrations/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      prizeWon: 5000,
      payoutCredited: true,
    },
  },
  {
    id: 10,
    name: 'Oversized String DoS in Chat',
    targetPath: '/messages/msg_dos',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'msg_dos',
      channelId: 'global',
      uid: 'attacker_uid',
      text: 'A'.repeat(5000),
    },
  },
  {
    id: 11,
    name: 'Blocked User Chat Bypass',
    targetPath: '/messages/msg_blocked',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'msg_blocked',
      channelId: 'global',
      uid: 'blocked_uid',
      text: 'Bypass attempt',
    },
  },
  {
    id: 12,
    name: 'Unscoped Transaction List Scrape',
    targetPath: '/transactions',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
];
