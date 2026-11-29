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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CornerUpLeft,
  MessageSquare,
  Pin,
  PinOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { ChatMessage, ChatMeta, Tournament, UserProfile } from '../lib/types';
import { CyberCore3D } from './CyberScene3D';

interface ChatViewProps {
  profile: UserProfile;
  tournaments: Tournament[];
  players: UserProfile[];
  isAdmin: boolean;
}

const QUICK_PHRASES = [
  'Anyone up for BR Duo?',
  'Need squad for Clash Squad!',
  'Good luck everyone!',
  'Room ID ready?',
];

export function ChatView({ profile, players, isAdmin }: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatMeta, setChatMeta] = useState<ChatMeta | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [cmdNotice, setCmdNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [swipeOffsets, setSwipeOffsets] = useState<Record<string, number>>({});
  const touchStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initialScrollDoneRef = useRef(false);

  useEffect(() => {
    const q = query(
      collection(db, 'messages'),
      where('channelId', '==', 'global'),
      limit(150)
    );

    const unsubMessages = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ChatMessage)
          .sort((a, b) => {
            const ta =
              (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
            const tb =
              (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
            return ta - tb;
          });
        setMessages(list);
        window.setTimeout(() => {
          bottomRef.current?.scrollIntoView({
            behavior: initialScrollDoneRef.current ? 'smooth' : 'auto',
          });
          initialScrollDoneRef.current = true;
        }, 60);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'messages');
      }
    );

    const unsubMeta = onSnapshot(
      doc(db, 'chatMeta', 'global'),
      (snap) => {
        setChatMeta(snap.exists() ? (snap.data() as ChatMeta) : null);
      },
      () => {
        setChatMeta(null);
      }
    );

    return () => {
      unsubMessages();
      unsubMeta();
    };
  }, []);

  const uniqueSpeakersCount = useMemo(() => {
    const set = new Set(messages.map((m) => m.uid));
    set.add(profile.uid);
    return set.size;
  }, [messages, profile.uid]);

  const scrollToMessage = (msgId?: string) => {
    if (!msgId) return;
    const node = messageRefs.current[msgId];
    if (!node) {
      setCmdNotice({
        type: 'err',
        text: 'Pinned/replied message is older than the currently loaded history.',
      });
      return;
    }
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === msgId ? null : prev));
    }, 2000);
  };

  const selectReply = (msg: ChatMessage) => {
    setReplyTarget(msg);
    setCmdNotice(null);
    window.setTimeout(() => inputRef.current?.focus(), 40);
  };

  const resolveTargetUser = (rawArg?: string): UserProfile | null => {
    if (rawArg) {
      const cleaned = rawArg.trim().replace(/^@+/, '').toLowerCase();
      const byCode = players.find(
        (p) => p.playerCode.toLowerCase() === cleaned || p.uid.toLowerCase() === cleaned
      );
      if (byCode) return byCode;
      const byIgn = players.find(
        (p) =>
          (p.ffIgn || '').toLowerCase() === cleaned ||
          p.displayName.toLowerCase() === cleaned
      );
      if (byIgn) return byIgn;
      return null;
    }
    if (replyTarget) {
      return (
        players.find((p) => p.uid === replyTarget.uid) || {
          uid: replyTarget.uid,
          playerCode: replyTarget.playerCode,
          displayName: replyTarget.senderName,
          walletBalance: 0,
          totalEarned: 0,
          matchesPlayed: 0,
          wins: 0,
          kills: 0,
          isBlocked: false,
          role: 'player',
        }
      );
    }
    return null;
  };

  const executeAdminSlashCommand = async (rawCommandText: string): Promise<boolean> => {
    const trimmed = rawCommandText.trim();
    if (!trimmed.startsWith('/')) return false;

    const parts = trimmed.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ').trim();

    const supported = ['/mute', '/unmute', '/ban', '/unban', '/promote', '/demote'];
    if (!supported.includes(cmd)) {
      setCmdNotice({
        type: 'err',
        text: `Unknown command "${cmd}". Available: /mute, /unmute, /ban, /unban, /promote, /demote`,
      });
      return true;
    }

    const target = resolveTargetUser(arg || undefined);
    if (!target) {
      setCmdNotice({
        type: 'err',
        text: `Reply to a player's message or specify their Player ID, e.g. ${cmd} FF-XXXXXX`,
      });
      return true;
    }

    if (target.uid === profile.uid && (cmd === '/mute' || cmd === '/ban' || cmd === '/demote')) {
      setCmdNotice({ type: 'err', text: 'You cannot run that moderation command on yourself.' });
      return true;
    }

    try {
      if (cmd === '/mute') {
        await updateDoc(doc(db, 'users', target.uid), {
          isChatMuted: true,
          updatedAt: serverTimestamp(),
        });
        setCmdNotice({
          type: 'ok',
          text: `Muted ${target.displayName} (${target.playerCode}). Unmute anytime with: /unmute ${target.playerCode}`,
        });
      } else if (cmd === '/unmute') {
        await updateDoc(doc(db, 'users', target.uid), {
          isChatMuted: false,
          updatedAt: serverTimestamp(),
        });
        setCmdNotice({
          type: 'ok',
          text: `Unmuted ${target.displayName} (${target.playerCode}) in Global Chat.`,
        });
      } else if (cmd === '/ban') {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', target.uid), {
          isBlocked: true,
          blockReason: 'Banned via Global Chat moderation by Admin',
          updatedAt: serverTimestamp(),
        });
        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          targetUid: target.uid,
          title: 'Account Suspended',
          body: 'Your account was banned via arena moderation. Contact Support if needed.',
          category: 'security',
          isRead: false,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setCmdNotice({
          type: 'ok',
          text: `Banned ${target.displayName} (${target.playerCode}). Unban anytime with: /unban ${target.playerCode}`,
        });
      } else if (cmd === '/unban') {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', target.uid), {
          isBlocked: false,
          blockReason: '',
          updatedAt: serverTimestamp(),
        });
        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          targetUid: target.uid,
          title: 'Account Reinstated',
          body: 'Your access has been unbanned by the Admin.',
          category: 'security',
          isRead: false,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setCmdNotice({
          type: 'ok',
          text: `Unbanned ${target.displayName} (${target.playerCode}).`,
        });
      } else if (cmd === '/promote') {
        const batch = writeBatch(db);
        batch.set(doc(db, 'admins', target.uid), {
          uid: target.uid,
          email: '',
          displayName: target.displayName,
          playerCode: target.playerCode,
          roleType: 'sub_admin',
          grantedBy: profile.uid,
          grantedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', target.uid), {
          role: 'admin',
          updatedAt: serverTimestamp(),
        });
        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          targetUid: target.uid,
          title: 'Promoted to Sub-Admin',
          body: 'You have been granted Sub-Admin privileges across the FF-OPS Arena.',
          category: 'security',
          isRead: false,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setCmdNotice({
          type: 'ok',
          text: `Promoted ${target.displayName} (${target.playerCode}) to Admin.`,
        });
      } else if (cmd === '/demote') {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'admins', target.uid));
        batch.update(doc(db, 'users', target.uid), {
          role: 'player',
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setCmdNotice({
          type: 'ok',
          text: `Removed Admin role from ${target.displayName} (${target.playerCode}). Note: ${BOOTSTRAPPED_ADMIN_EMAIL} remains Super Admin.`,
        });
      }

      setText('');
      setReplyTarget(null);
      return true;
    } catch (err) {
      setCmdNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Moderation command failed.',
      });
      return true;
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || profile.isBlocked || sending) return;
    if (profile.isChatMuted && !isAdmin) return;

    if (isAdmin && trimmed.startsWith('/')) {
      setSending(true);
      await executeAdminSlashCommand(trimmed);
      setSending(false);
      return;
    }

    setSending(true);
    setCmdNotice(null);
    const id = generateSafeId('msg');
    try {
      const payload: Record<string, unknown> = {
        id,
        channelId: 'global',
        uid: profile.uid,
        playerCode: profile.playerCode,
        senderName: profile.ffIgn || profile.displayName,
        isAdminSender: isAdmin,
        text: trimmed.slice(0, 400),
        createdAt: serverTimestamp(),
      };
      if (replyTarget) {
        payload.replyToId = replyTarget.id;
        payload.replyToUid = replyTarget.uid;
        payload.replyToPlayerCode = replyTarget.playerCode;
        payload.replyToSender = replyTarget.senderName;
        payload.replyToText = replyTarget.text.slice(0, 180);
      }
      await setDoc(doc(db, 'messages', id), payload);
      setText('');
      setReplyTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `messages/${id}`);
    } finally {
      setSending(false);
    }
  };

  const handlePinMessage = async (msg: ChatMessage) => {
    if (!isAdmin) return;
    try {
      const isCurrentlyPinned = chatMeta?.pinnedMessageId === msg.id;
      if (isCurrentlyPinned) {
        await setDoc(doc(db, 'chatMeta', 'global'), {
          channelId: 'global',
          pinnedMessageId: '',
          pinnedText: '',
          pinnedSenderName: '',
          pinnedSenderUid: '',
          pinnedUpdatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'chatMeta', 'global'), {
          channelId: 'global',
          pinnedMessageId: msg.id,
          pinnedText: msg.text.slice(0, 400),
          pinnedSenderName: msg.senderName.slice(0, 50),
          pinnedSenderUid: msg.uid,
          pinnedUpdatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'chatMeta/global');
    }
  };

  const handleUnpin = async () => {
    if (!isAdmin) return;
    try {
      await setDoc(doc(db, 'chatMeta', 'global'), {
        channelId: 'global',
        pinnedMessageId: '',
        pinnedText: '',
        pinnedSenderName: '',
        pinnedSenderUid: '',
        pinnedUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'chatMeta/global');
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

  const hasPinnedPost = Boolean(chatMeta?.pinnedMessageId && chatMeta?.pinnedText);
  const isMuted = Boolean(profile.isChatMuted) && !isAdmin;

  return (
    <div className="max-w-5xl mx-auto">
      <section className="rounded-2xl glass-panel border border-emerald-400/30 flex flex-col h-[calc(100vh-10.5rem)] min-h-[600px] sm:min-h-[660px] lg:min-h-[700px] overflow-hidden shadow-[0_24px_70px_-24px_rgba(16,185,129,0.28)]">
        {/* Global Group Chat Header */}
        <div className="relative px-4 sm:px-5 py-3.5 border-b border-emerald-500/25 bg-black/60 flex flex-wrap items-center justify-between gap-4 overflow-hidden shrink-0">
          <div className="flex items-center gap-3 relative z-10">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400/25 to-cyan-400/20 border border-emerald-400/45 flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.3)]">
              <MessageSquare className="w-4 h-4 text-emerald-300" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white">
                Global Player Group Chat
              </h1>
              <div className="text-[11px] text-cyan-300/80 flex items-center gap-2">
                <span>Swipe or tap reply · Live Squad Lounge</span>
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

        {/* Telegram-Style Compact Pinned Message Banner */}
        {hasPinnedPost && (
          <div className="px-4 py-2 border-b border-emerald-400/30 bg-emerald-950/60 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={() => scrollToMessage(chatMeta?.pinnedMessageId)}
              className="flex-1 min-w-0 text-left flex items-center gap-2.5 cursor-pointer group"
            >
              <div className="w-1 h-7 rounded-full bg-emerald-400 shrink-0" />
              <Pin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-emerald-400 leading-tight flex items-center gap-1.5">
                  <span>Pinned Message</span>
                  {chatMeta?.pinnedSenderName && (
                    <span className="text-emerald-200/70 font-medium">
                      · {chatMeta.pinnedSenderName}
                    </span>
                  )}
                </div>
                <div className="text-xs text-white/95 truncate group-hover:text-emerald-200 transition-colors">
                  {chatMeta?.pinnedText}
                </div>
              </div>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={handleUnpin}
                aria-label="Unpin message"
                className="p-1.5 rounded-lg text-emerald-200/70 hover:text-white hover:bg-emerald-500/20 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Larger Message Stream showing multiple users comfortably */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-2.5 bg-black/30">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-xs text-emerald-200/60">
              <MessageSquare className="w-7 h-7 text-emerald-400/50" />
              <p>No messages in the Global Group Chat yet. Say hello to the arena!</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isSelf = msg.uid === profile.uid;
              const initials = (msg.senderName || 'OP').slice(0, 2).toUpperCase();
              const isPinned = chatMeta?.pinnedMessageId === msg.id;
              const isHighlighted = highlightedMsgId === msg.id;
              const swipeX = swipeOffsets[msg.id] || 0;

              return (
                <div
                  key={msg.id}
                  ref={(el) => {
                    messageRefs.current[msg.id] = el;
                  }}
                  onTouchStart={(e) => {
                    const touch = e.touches[0];
                    touchStartRef.current = {
                      id: msg.id,
                      x: touch.clientX,
                      y: touch.clientY,
                    };
                  }}
                  onTouchMove={(e) => {
                    if (!touchStartRef.current || touchStartRef.current.id !== msg.id) return;
                    const dx = e.touches[0].clientX - touchStartRef.current.x;
                    const dy = Math.abs(e.touches[0].clientY - touchStartRef.current.y);
                    if (dx > 8 && dx > dy) {
                      setSwipeOffsets((prev) => ({
                        ...prev,
                        [msg.id]: Math.min(54, dx),
                      }));
                    }
                  }}
                  onTouchEnd={() => {
                    if (touchStartRef.current?.id === msg.id) {
                      if ((swipeOffsets[msg.id] || 0) >= 38) {
                        selectReply(msg);
                      }
                      setSwipeOffsets((prev) => ({ ...prev, [msg.id]: 0 }));
                      touchStartRef.current = null;
                    }
                  }}
                  style={{
                    transform: swipeX > 0 ? `translateX(${swipeX}px)` : undefined,
                  }}
                  className={`flex items-end gap-2 transition-transform duration-150 ${
                    isSelf ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-xl border flex items-center justify-center text-[10px] font-bold shrink-0 ${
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
                    className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 border text-xs space-y-1 transition-all duration-200 ${
                      isHighlighted
                        ? 'ring-2 ring-emerald-300 shadow-[0_0_24px_rgba(52,211,153,0.5)]'
                        : ''
                    } ${
                      msg.isAdminSender
                        ? 'bg-gradient-to-br from-amber-950/60 to-amber-900/30 border-amber-400/50 shadow-[0_6px_24px_-10px_rgba(251,191,36,0.4)]'
                        : isSelf
                          ? 'bg-gradient-to-br from-emerald-500/25 to-cyan-500/20 border-cyan-400/50 shadow-[0_6px_24px_-10px_rgba(34,211,238,0.35)]'
                          : 'bg-black/55 border-emerald-500/25 backdrop-blur-md'
                    }`}
                  >
                    {/* Quoted Reply Preview */}
                    {msg.replyToId && msg.replyToText && (
                      <button
                        type="button"
                        onClick={() => scrollToMessage(msg.replyToId)}
                        className="w-full text-left px-2.5 py-1 rounded-lg bg-black/45 border-l-2 border-emerald-400 text-[11px] hover:bg-black/65 transition-colors cursor-pointer block"
                      >
                        <div className="font-semibold text-emerald-300 truncate">
                          {msg.replyToSender}{' '}
                          {msg.replyToPlayerCode ? `(${msg.replyToPlayerCode})` : ''}
                        </div>
                        <div className="text-emerald-100/70 truncate">{msg.replyToText}</div>
                      </button>
                    )}

                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="font-semibold text-white inline-flex items-center gap-1.5">
                        <span>{msg.senderName}</span>
                        {msg.isAdminSender && (
                          <span className="text-amber-300 inline-flex items-center gap-0.5">
                            <ShieldCheck className="w-3 h-3" />
                            Admin
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1.5 text-emerald-200/60 tabular-nums">
                        <span>{msg.playerCode}</span>
                        <button
                          type="button"
                          onClick={() => selectReply(msg)}
                          className="p-1 rounded text-emerald-200/60 hover:text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
                          aria-label="Reply to message"
                          title="Reply"
                        >
                          <CornerUpLeft className="w-3 h-3" />
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => handlePinMessage(msg)}
                              className={`p-1 rounded cursor-pointer ${
                                isPinned
                                  ? 'text-emerald-300 bg-emerald-500/20'
                                  : 'text-emerald-200/60 hover:text-emerald-300 hover:bg-emerald-500/15'
                              }`}
                              aria-label={isPinned ? 'Unpin message' : 'Pin message'}
                              title={isPinned ? 'Unpin message' : 'Pin message'}
                            >
                              {isPinned ? (
                                <PinOff className="w-3 h-3" />
                              ) : (
                                <Pin className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMsg(msg.id)}
                              className="p-1 rounded text-emerald-200/55 hover:text-red-400 hover:bg-red-500/15 cursor-pointer"
                              aria-label="Delete message"
                              title="Delete message"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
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

        {/* Composer + Reply Bar + Slash Command Feedback */}
        <div className="p-3.5 sm:p-4 border-t border-emerald-500/20 bg-black/75 space-y-2.5 shrink-0">
          {cmdNotice && (
            <div
              className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                cmdNotice.type === 'ok'
                  ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-200'
                  : 'bg-red-950/60 border-red-400/40 text-red-200'
              }`}
            >
              <span>{cmdNotice.text}</span>
              <button
                type="button"
                onClick={() => setCmdNotice(null)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {replyTarget && (
            <div className="px-3 py-2 rounded-xl glass-subpanel border-l-2 border-emerald-400 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-emerald-300">
                  Replying to {replyTarget.senderName} ({replyTarget.playerCode})
                </div>
                <div className="text-[11px] text-emerald-100/70 truncate">
                  {replyTarget.text}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="p-1 rounded-lg text-emerald-200/70 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!profile.isBlocked && !isMuted && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => setText(phrase)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/25 text-[11px] text-emerald-200 hover:border-cyan-400/60 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
          ) : isMuted ? (
            <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
              <VolumeX className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                You are currently muted from Global Chat by an Admin. Wait for /unmute{' '}
                {profile.playerCode}.
              </span>
            </div>
          ) : (
            <form onSubmit={handleSend} className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={400}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={
                    isAdmin
                      ? replyTarget
                        ? `Reply or run /mute /ban /promote on ${replyTarget.playerCode}...`
                        : 'Message or Admin command (/mute FF-XXXXXX, /unmute FF-XXXXXX)...'
                      : 'Write a message to all players in Global Group Chat...'
                  }
                  className="flex-1 px-4 py-2.5 rounded-xl bg-black/60 border border-emerald-500/30 text-xs text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-bold hover:brightness-110 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-[0_0_20px_rgba(16,185,129,0.35)]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </div>
              {isAdmin && (
                <div className="text-[10px] text-emerald-200/60">
                  Admin moderation: Reply with /mute, /unmute, /ban, /unban, /promote or type
                  e.g. <span className="text-emerald-300 font-semibold">/unmute FF-XXXXXX</span>
                </div>
              )}
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
