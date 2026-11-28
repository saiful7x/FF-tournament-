import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { MessageSquare, Send, ShieldAlert, ShieldCheck, Trash2, Users } from 'lucide-react';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { ChatMessage, Tournament, UserProfile } from '../lib/types';
import { CyberCore3D } from './CyberScene3D';

interface ChatViewProps {
  profile: UserProfile;
  tournaments: Tournament[];
  isAdmin: boolean;
}

const QUICK_PHRASES = [
  'Anyone up for BR Duo?',
  'Need squad for Clash Squad!',
  'Good luck everyone!',
  'Room ID ready?',
];

export function ChatView({ profile, isAdmin }: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const q = query(
      collection(db, 'messages'),
      where('channelId', '==', 'global'),
      limit(120)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ChatMessage)
          .sort((a, b) => {
            const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
            const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
            return ta - tb;
          });
        setMessages(list);
        window.setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'messages');
      }
    );

    return () => unsub();
  }, []);

  const uniqueSpeakersCount = useMemo(() => {
    const set = new Set(messages.map((m) => m.uid));
    set.add(profile.uid);
    return set.size;
  }, [messages, profile.uid]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || profile.isBlocked || sending) return;

    setSending(true);
    const id = generateSafeId('msg');
    try {
      await setDoc(doc(db, 'messages', id), {
        id,
        channelId: 'global',
        uid: profile.uid,
        playerCode: profile.playerCode,
        senderName: profile.ffIgn || profile.displayName,
        isAdminSender: isAdmin,
        text: trimmed.slice(0, 400),
        createdAt: serverTimestamp(),
      });
      setText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `messages/${id}`);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMsg = async (id: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'messages', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `messages/${id}`);
    }
  };

  return (
    <div className="max-w-5xl mx-auto">
      <section className="rounded-2xl glass-panel border border-emerald-400/30 flex flex-col h-[calc(100vh-14.5rem)] min-h-[500px] overflow-hidden shadow-[0_24px_70px_-24px_rgba(16,185,129,0.28)]">
        {/* Upgraded Luminous Global Group Chat Header */}
        <div className="relative px-5 py-4 border-b border-emerald-500/25 bg-gradient-to-r from-[#04120E]/95 via-[#061C18]/90 to-[#041114]/95 flex flex-wrap items-center justify-between gap-4 overflow-hidden">
          <div className="flex items-center gap-3.5 relative z-10">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400/25 to-cyan-400/20 border border-emerald-400/45 flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.3)]">
              <MessageSquare className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white">
                Global Player Group Chat
              </h1>
              <div className="text-[11px] text-cyan-300/80 flex items-center gap-2">
                <span>Direct Squad & Arena Lounge</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400 tabular-nums">{profile.playerCode}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 relative z-10 text-xs">
            <div className="hidden sm:flex items-center gap-1.5 text-cyan-200/80 tabular-nums">
              <Users className="w-3.5 h-3.5 text-cyan-400" />
              <span>{uniqueSpeakersCount} Active</span>
            </div>
            <div className="text-emerald-200/75 tabular-nums">
              {messages.length} Messages
            </div>
          </div>

          <CyberCore3D className="hidden md:flex absolute -right-10 -top-12 scale-[0.42] opacity-40" />
        </div>

        {/* Upgraded Color Message Stream */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3.5 bg-gradient-to-b from-[#040A09]/50 to-[#051011]/70">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-xs text-emerald-200/60">
              <MessageSquare className="w-7 h-7 text-emerald-400/50" />
              <p>No messages in the Global Group Chat yet. Say hello to the arena!</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isSelf = msg.uid === profile.uid;
              const initials = (msg.senderName || 'OP').slice(0, 2).toUpperCase();
              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-2.5 ${isSelf ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center text-[11px] font-bold shrink-0 ${
                      msg.isAdminSender
                        ? 'bg-amber-400/20 border-amber-400/60 text-amber-300'
                        : isSelf
                          ? 'bg-cyan-400/20 border-cyan-400/55 text-cyan-200'
                          : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                    }`}
                  >
                    {initials}
                  </div>

                  <div
                    className={`max-w-[78%] sm:max-w-[68%] rounded-2xl px-4 py-2.5 border text-xs space-y-1 transition-transform duration-150 ${
                      msg.isAdminSender
                        ? 'bg-gradient-to-br from-amber-950/60 to-amber-900/30 border-amber-400/50 shadow-[0_6px_24px_-10px_rgba(251,191,36,0.4)]'
                        : isSelf
                          ? 'bg-gradient-to-br from-emerald-500/25 to-cyan-500/20 border-cyan-400/50 shadow-[0_6px_24px_-10px_rgba(34,211,238,0.35)]'
                          : 'bg-[#071815]/85 border-emerald-500/25 backdrop-blur-md'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-[11px]">
                      <span className="font-semibold text-white inline-flex items-center gap-1.5">
                        <span>{msg.senderName}</span>
                        {msg.isAdminSender && (
                          <span className="text-amber-300 inline-flex items-center gap-0.5">
                            <ShieldCheck className="w-3 h-3" />
                            Admin
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-2 text-emerald-200/60 tabular-nums">
                        <span>{msg.playerCode}</span>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMsg(msg.id)}
                            className="text-emerald-200/55 hover:text-red-400 cursor-pointer"
                            aria-label="Delete message"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-emerald-50 leading-relaxed break-words">{msg.text}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Quick Tactical Chips + Composer */}
        <div className="p-4 border-t border-emerald-500/20 bg-[#040B0A]/90 space-y-2.5">
          {!profile.isBlocked && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => setText(phrase)}
                  className="px-3 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/25 text-[11px] text-emerald-200 hover:border-cyan-400/60 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {phrase}
                </button>
              ))}
            </div>
          )}

          {profile.isBlocked ? (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Chat disabled: Your account is currently suspended by the Admin.</span>
            </div>
          ) : (
            <form onSubmit={handleSend} className="flex items-center gap-2.5">
              <input
                type="text"
                maxLength={400}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write a message to all players in Global Group Chat..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#091815]/90 border border-emerald-500/30 text-xs text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-bold hover:brightness-110 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-[0_0_20px_rgba(16,185,129,0.35)]"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
