import { useEffect, useState } from 'react';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Headphones,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, generatePlayerCode } from '../lib/firebase';
import { playSound } from '../lib/sound';
import { SupportAdminRecord, UserProfile } from '../lib/types';

export function AdminSupportAdminsSection({
  currentProfile,
}: {
  currentProfile: UserProfile;
}) {
  const [agents, setAgents] = useState<SupportAdminRecord[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'supportAdmins'),
      (snap) => {
        setAgents(
          snap.docs.map((d) => ({ ...(d.data() as SupportAdminRecord), uid: d.id }))
        );
      },
      (err) => console.error('supportAdmins listen error:', err)
    );
    return () => unsub();
  }, []);

  const handleCreateSupportAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanName = nameInput.trim().slice(0, 50);
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanName || !cleanEmail.includes('@') || passwordInput.length < 6) {
      setFeedback({
        type: 'err',
        text: 'সঠিক নাম, Gmail/Email এবং কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।',
      });
      return;
    }

    setCreating(true);
    const secApp = initializeApp(firebaseConfig, `support_admin_creator_${Date.now()}`);
    const secAuth = getAuth(secApp);

    try {
      const cred = await createUserWithEmailAndPassword(secAuth, cleanEmail, passwordInput);
      const newUid = cred.user.uid;
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
      const playerCode = generatePlayerCode(newUid);

      const batch = writeBatch(db);
      // Strictly store inside /supportAdmins (NOT /admins) so they ONLY get the Support Desk!
      batch.set(doc(db, 'supportAdmins', newUid), {
        uid: newUid,
        email: cleanEmail,
        displayName: cleanName,
        playerCode,
        enabled: true,
        grantedBy: currentProfile.uid,
        grantedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', newUid), {
        uid: newUid,
        playerCode,
        displayName: cleanName,
        ffIgn: '',
        ffUid: '',
        photoURL: '',
        walletBalance: 0,
        totalEarned: 0,
        matchesPlayed: 0,
        wins: 0,
        kills: 0,
        isBlocked: false,
        isChatMuted: false,
        blockReason: '',
        role: 'player',
        referredByUid: '',
        referredByCode: '',
        referralEarnings: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', newUid, 'private', 'info'), {
        uid: newUid,
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      playSound('success');
      setNameInput('');
      setEmailInput('');
      setPasswordInput('');
      setFeedback({
        type: 'ok',
        text: `Support Admin তৈরি হয়েছে! এই Gmail (${cleanEmail}) ও পাসওয়ার্ড দিয়ে লগইন করলেই শুধুমাত্র সাপোর্ট মেসেজ ও রিকোয়েস্ট এক্সেপ্ট করার ইন্টারফেস ওপেন হবে।`,
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/email-already-in-use') {
        setFeedback({
          type: 'err',
          text: 'এই Gmail দিয়ে আগে থেকেই একটি অ্যাকাউন্ট আছে। নতুন একটি Gmail ব্যবহার করুন।',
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

  const handleToggleAgent = async (agent: SupportAdminRecord) => {
    try {
      await updateDoc(doc(db, 'supportAdmins', agent.uid), {
        enabled: !agent.enabled,
        updatedAt: serverTimestamp(),
      });
      playSound('click');
    } catch {
      setFeedback({ type: 'err', text: 'স্ট্যাটাস আপডেট করা যায়নি।' });
    }
  };

  const handleDeleteAgent = async (agent: SupportAdminRecord) => {
    try {
      await deleteDoc(doc(db, 'supportAdmins', agent.uid));
      playSound('click');
      setFeedback({ type: 'ok', text: `${agent.displayName}-এর Support Admin অ্যাক্সেস বাতিল করা হয়েছে।` });
    } catch {
      setFeedback({ type: 'err', text: 'ডিলিট করা যায়নি।' });
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="p-4 rounded-2xl glass-panel border border-emerald-500/30 space-y-1.5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-white">
          <Headphones className="w-4 h-4 text-emerald-400" />
          <span>Support Admin Manager (Inbox-Only Role)</span>
        </div>
        <p className="text-emerald-200/70 leading-relaxed">
          এখান থেকে Gmail ও পাসওয়ার্ড দিয়ে আলাদা <strong>Support Admin</strong> তৈরি করুন। তারা লগইন করলে
          কোনো ওয়ালেট, ডিপোজিট বা ম্যাচ সেটিংস দেখতে পাবে না—শুধুমাত্র ইউজারদের সাপোর্ট রিকোয়েস্ট এক্সেপ্ট ও
          লাইভ মেসেজ রিপ্লাই দিতে পারবে।
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-start gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-950/60 border-rose-400/40 text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleCreateSupportAdmin} className="p-4 rounded-2xl glass-panel space-y-3">
        <div className="text-sm font-bold text-white flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-emerald-400" />
          <span>Create New Support Admin</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            required
            maxLength={50}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Agent Name (e.g. Support Riad)"
            className="min-h-[42px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
          <input
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="Login Gmail (e.g. agent@gmail.com)"
            className="min-h-[42px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
          <input
            type="password"
            required
            minLength={6}
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Password (min 6 chars)"
            className="min-h-[42px] px-3 rounded-xl bg-[#040807]/85 border border-emerald-500/25 text-white focus:outline-none focus:border-emerald-400"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#040807] font-extrabold cursor-pointer disabled:opacity-50"
        >
          {creating ? 'Creating Support Admin...' : 'Create Support Admin'}
        </button>
      </form>

      <div className="space-y-2.5">
        <div className="text-sm font-bold text-white">
          Active Support Admins ({agents.length})
        </div>
        {agents.length === 0 ? (
          <div className="p-6 rounded-2xl glass-panel text-center text-emerald-200/60">
            এখনো কোনো Support Admin তৈরি করা হয়নি।
          </div>
        ) : (
          agents.map((ag) => (
            <div
              key={ag.uid}
              className="p-3.5 rounded-2xl glass-panel flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-white truncate flex items-center gap-2">
                    <span>{ag.displayName}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        ag.enabled
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {ag.enabled ? 'ACTIVE' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-200/70 truncate">{ag.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleAgent(ag)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{ag.enabled ? 'Disable' : 'Enable'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteAgent(ag)}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
