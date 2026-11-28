# Security Specification: Free Fire Tournament Platform

## 1. Data Invariants
1. **Identity & Privilege Integrity**: A non-admin user can never create a profile with `role != 'player'`, `isBlocked != false`, or `walletBalance > 0`. Role escalation or self-unblocking is blocked at the rule layer.
2. **PII Isolation**: User email and phone reside strictly in `/users/{userId}/private/info`, accessible only by `userId` owner or `isAdmin()`. Public leaderboard reads on `/users/{userId}` expose zero PII.
3. **Room Secret Gating**: `/tournaments/{tournamentId}/secrets/room` is readable only if `isAdmin()` or the user has a valid registration doc at `/tournaments/{tournamentId}/registrations/{request.auth.uid}`.
4. **Atomic Wallet & Slot Consistency**: Non-admin users can only decrement `walletBalance` via atomic batch writes linked to an `existsAfter` registration (`joinMatchDebit`) or `existsAfter` pending withdrawal transaction (`withdrawalHold`). Arbitrary balance inflation is impossible.
5. **Blocked User Enforcement**: Blocked users (`isBlocked == true`) are rejected from creating registrations, sending chat messages, or submitting deposits/withdrawals.
6. **Terminal Transaction & Result Locking**: Only `isAdmin()` can update transaction status (`pending` -> `approved`/`rejected`) or modify match placement, kills, and prize payouts.
7. **Temporal & ID Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars), and `createdAt`/`updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Role Escalation**: Creating `/users/attacker` with `role: 'admin'`. -> `PERMISSION_DENIED`
2. **Wallet Inflation on Signup**: Creating `/users/attacker` with `walletBalance: 99999`. -> `PERMISSION_DENIED`
3. **Shadow Field Injection**: Updating `/users/attacker` with `{ displayName: 'Pro', isVerified: true }`. -> `PERMISSION_DENIED`
4. **Unverified Email Spoofing**: Requesting admin access with `email: 'sksaifulvip4@gmail.com'` and `email_verified: false`. -> `PERMISSION_DENIED`
5. **PII Scraping**: User A reading `/users/userB/private/info`. -> `PERMISSION_DENIED`
6. **Room Credential Sniping**: Unregistered User A reading `/tournaments/t1/secrets/room`. -> `PERMISSION_DENIED`
7. **Free Match Join (Skip Debit)**: Creating registration for paid tournament `t1` without atomically decrementing `walletBalance`. -> `PERMISSION_DENIED`
8. **Fake Deposit Auto-Approval**: Creating `/transactions/tx1` with `type: 'deposit', status: 'approved'`. -> `PERMISSION_DENIED`
9. **Self-Service Prize Payout**: Updating `/tournaments/t1/registrations/attacker` with `prizeWon: 5000`. -> `PERMISSION_DENIED`
10. **Oversized String DoS**: Creating `/messages/m1` with a 50,000-character `text` payload. -> `PERMISSION_DENIED`
11. **Blocked User Chat Bypass**: Blocked user posting to `/messages/m2`. -> `PERMISSION_DENIED`
12. **Cross-User Transaction Query**: User A listing `/transactions` without filtering `uid == userA`. -> `PERMISSION_DENIED`
