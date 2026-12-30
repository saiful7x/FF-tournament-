import { useEffect, useState } from 'react';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Power,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { db } from '../lib/firebase';
import { playSound } from '../lib/sound';
import { SmsSyncAgentRecord, UserProfile } from '../lib/types';

export const SMS_SYNC_EMAIL_DOMAIN = 'smssync.fftour.local';

export function usernameToSmsSyncEmail(rawUsername: string): string {
  const clean = rawUsername
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (rawUsername.includes('@')) {
    return rawUsername.trim().toLowerCase();
  }
  return `${clean}@${SMS_SYNC_EMAIL_DOMAIN}`;
}

function formatLastSync(val: unknown): string {
  if (!val) return 'Never synced yet';
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    const d = (val as { toDate: () => Date }).toDate();
    return d.toLocaleString();
  }
  return 'Active';
}

export function AdminSmsSyncAgentsSection({
  currentProfile,
}: {
  currentProfile: UserProfile;
}) {
  const [agents, setAgents] = useState<SmsSyncAgentRecord[]>([]);
  const [displayName, setDisplayName] = useState('Main Payment Phone');
  const [usernameInput, setUsernameInput] = useState('7xsaiful');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'smsSyncAgents'),
      (snap) => {
        setAgents(
          snap.docs.map((d) => ({ ...(d.data() as SmsSyncAgentRecord), uid: d.id }))
        );
      },
      (err) => console.error('smsSyncAgents listen error:', err)
    );
    return () => unsub();
  }, []);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanName = displayName.trim().slice(0, 50) || 'Payment Phone';
    const cleanUsername = usernameInput
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 32);

    if (cleanUsername.length < 3) {
      setFeedback({
        type: 'err',
        text: 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে (শুধু ইংরেজি ছোট হাতের অক্ষর, সংখ্যা, ., _, -)।',
      });
      return;
    }
    if (passwordInput.length < 6) {
      setFeedback({
        type: 'err',
        text: 'কমপক্ষে ৬ অক্ষরের একটি শক্তিশালী পাসওয়ার্ড দিন (Firebase নিয়ম)।',
      });
      return;
    }

    const mappedEmail = usernameToSmsSyncEmail(cleanUsername);
    setCreating(true);
    const secApp = initializeApp(firebaseConfig, `sms_sync_creator_${Date.now()}`);
    const secAuth = getAuth(secApp);

    try {
      let targetUid = '';
      let linkedExisting = false;
      try {
        const cred = await createUserWithEmailAndPassword(secAuth, mappedEmail, passwordInput);
        targetUid = cred.user.uid;
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
      } catch (createErr: unknown) {
        const createCode = (createErr as { code?: string })?.code || '';
        if (createCode === 'auth/email-already-in-use') {
          // If the user already exists in Firebase Auth with this password, link their smsSyncAgents role doc cleanly
          const existingCred = await signInWithEmailAndPassword(secAuth, mappedEmail, passwordInput);
          targetUid = existingCred.user.uid;
          linkedExisting = true;
        } else {
          throw createErr;
        }
      }

      await setDoc(doc(db, 'smsSyncAgents', targetUid), {
        uid: targetUid,
        username: cleanUsername,
        email: mappedEmail,
        displayName: cleanName,
        enabled: true,
        syncCount: 0,
        grantedBy: currentProfile.uid,
        grantedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      playSound('success');
      setPasswordInput('');
      setFeedback({
        type: 'ok',
        text: linkedExisting
          ? `"${cleanUsername}" অ্যাকাউন্টটি আগে থেকেই Firebase-এ ছিল — SMS Sync পারমিশন চালু করে লিংক করা হয়েছে! এখন অ্যাপে Username "${cleanUsername}" ও ওই পাসওয়ার্ড দিয়ে লগইন করুন।`
          : `SMS Sync অ্যাকাউন্ট তৈরি হয়েছে! FF TOUR SMS Sync অ্যাপে Username: "${cleanUsername}" ও আপনার দেওয়া পাসওয়ার্ড দিয়ে লগইন করুন।`,
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setFeedback({
          type: 'err',
          text: `"${cleanUsername}" (${mappedEmail}) অ্যাকাউন্টটি আগে থেকেই ভিন্ন পাসওয়ার্ডে তৈরি আছে। সঠিক পাসওয়ার্ড দিন অথবা Firebase Console → Authentication → Users থেকে রিসেট/ডিলিট করুন।`,
        });
      } else if (code === 'auth/operation-not-allowed') {
        setFeedback({
          type: 'err',
          text: 'Firebase Console -> Authentication -> Sign-in method থেকে Email/Password চালু করুন, তারপর আবার চেষ্টা করুন।',
        });
      } else {
        setFeedback({ type: 'err', text: msg });
      }
      playSound('error');
    } finally {
      await signOut(secAuth).catch(() => {});
      await deleteApp(secApp).catch(() => {});
      setCreating(false);
    }
  };

  const handleToggleAgent = async (agent: SmsSyncAgentRecord) => {
    try {
      await updateDoc(doc(db, 'smsSyncAgents', agent.uid), {
        enabled: !agent.enabled,
        updatedAt: serverTimestamp(),
      });
      playSound('click');
    } catch {
      setFeedback({ type: 'err', text: 'স্ট্যাটাস পরিবর্তন করা যায়নি।' });
    }
  };

  const handleDeleteAgent = async (agent: SmsSyncAgentRecord) => {
    try {
      await deleteDoc(doc(db, 'smsSyncAgents', agent.uid));
      playSound('click');
      setFeedback({
        type: 'ok',
        text: `"${agent.username}" SMS Sync অ্যাক্সেস বাতিল করা হয়েছে।`,
      });
    } catch {
      setFeedback({ type: 'err', text: 'অ্যাক্সেস বাতিল করা যায়নি।' });
    }
  };

  return (
    <section className="p-5 rounded-2xl glass-panel border border-cyan-400/35 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Smartphone className="w-4 h-4 text-cyan-400" />
            <span>FF TOUR SMS Sync App Accounts (No Cloudflare Needed)</span>
          </div>
          <p className="text-xs text-emerald-200/70 mt-0.5 leading-relaxed">
            আপনার নিজের পেমেন্ট রিসিভিং Android ফোনের SMS Sync অ্যাপে লগইন করার জন্য ইউজারনেম ও পাসওয়ার্ড তৈরি করুন। এই অ্যাকাউন্টটি শুধুমাত্র পেমেন্ট SMS রিসিভ করে <strong className="text-cyan-300">gatewayReceipts</strong>-এ পাঠাতে পারবে — কোনো ওয়ালেট বা অ্যাডমিন অ্যাক্সেস পাবে না।
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-bold text-cyan-200">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Least-Privilege Sync Role</span>
        </span>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/45 text-emerald-200'
              : 'bg-red-950/60 border-red-400/45 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={handleCreateAgent}
        className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs"
      >
        <label className="space-y-1">
          <span className="text-emerald-100/80">Phone / Label Name</span>
          <input
            type="text"
            required
            maxLength={50}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Main Payment Phone"
            className="w-full px-3 py-2.5 rounded-xl bg-[#040807]/90 border border-emerald-500/30 text-white focus:outline-none focus:border-cyan-400"
          />
        </label>

        <label className="space-y-1">
          <span className="text-emerald-100/80">App Username</span>
          <input
            type="text"
            required
            minLength={3}
            maxLength={32}
            value={usernameInput}
            onChange={(e) =>
              setUsernameInput(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))
            }
            placeholder="7xsaiful"
            className="w-full px-3 py-2.5 rounded-xl bg-[#040807]/90 border border-emerald-500/30 text-white focus:outline-none focus:border-cyan-400"
          />
        </label>

        <label className="space-y-1">
          <span className="text-emerald-100/80 flex items-center gap-1">
            <KeyRound className="w-3 h-3 text-amber-300" />
            <span>Password (min 6 chars)</span>
          </span>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Enter password"
              className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-[#040807]/90 border border-emerald-500/30 text-white focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-emerald-200/70 hover:text-white cursor-pointer"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </label>

        <button
          type="submit"
          disabled={creating}
          className="min-h-[40px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 text-[#040807] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 hover:brightness-110 transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>{creating ? 'Creating...' : 'Create Sync Login'}</span>
        </button>
      </form>

      <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-400/30 text-[11px] text-amber-100/85 leading-relaxed space-y-1">
        <div>
          একবারই করণীয়: Firebase Console → <strong>Authentication</strong> → <strong>Sign-in method</strong> → <strong>Email/Password</strong> চালু করে নিন। এরপর উপরের ফর্ম থেকে Username (<code className="text-amber-200">{usernameInput || '7xsaiful'}</code>) ও আপনার পছন্দের পাসওয়ার্ড দিয়ে <strong>Create Sync Login</strong> চাপুন।
        </div>
        <div className="text-cyan-200/90 flex flex-wrap items-center gap-1.5">
          <span>Auth Email (auto-mapped): <code className="text-white">{usernameToSmsSyncEmail(usernameInput || '7xsaiful')}</code></span>
          <button
            type="button"
            onClick={() => void handleCopy('mapped_email', usernameToSmsSyncEmail(usernameInput || '7xsaiful'))}
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold text-cyan-200 cursor-pointer inline-flex items-center gap-1"
          >
            {copiedKey === 'mapped_email' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            <span>{copiedKey === 'mapped_email' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {agents.length === 0 ? (
        <div className="p-5 rounded-xl bg-[#040807]/50 border border-emerald-500/15 text-center text-xs text-emerald-200/60">
          এখনো কোনো SMS Sync App অ্যাকাউন্ট তৈরি করা হয়নি।
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {agents.map((agent) => (
            <div
              key={agent.uid}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                agent.enabled
                  ? 'glass-subpanel border-cyan-400/40'
                  : 'bg-[#040807]/60 border-white/10 opacity-75'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-white truncate">
                    {agent.displayName}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      agent.enabled
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        : 'bg-red-500/15 border-red-400/40 text-red-300'
                    }`}
                  >
                    {agent.enabled ? 'ACTIVE' : 'DISABLED'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-cyan-200">
                  <span>Username: <strong className="text-white">{agent.username}</strong></span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(agent.uid, agent.username)}
                    className="p-1 rounded hover:bg-white/10 text-cyan-300 cursor-pointer"
                    aria-label="Copy username"
                  >
                    {copiedKey === agent.uid ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <div className="text-[10px] text-emerald-200/60 tabular-nums">
                  Synced: <strong className="text-emerald-300">{agent.syncCount || 0}</strong>
                  {agent.lastTrxKey ? ` · Last: ${agent.lastTrxKey}` : ''} · {formatLastSync(agent.lastSyncAt)}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleToggleAgent(agent)}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-emerald-200 cursor-pointer"
                  title={agent.enabled ? 'Disable agent' : 'Enable agent'}
                  aria-label={agent.enabled ? 'Disable agent' : 'Enable agent'}
                >
                  <Power className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteAgent(agent)}
                  className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-400/30 text-red-300 cursor-pointer"
                  title="Revoke access"
                  aria-label="Revoke access"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
