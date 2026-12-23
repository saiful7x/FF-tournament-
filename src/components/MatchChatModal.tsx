import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  CornerUpLeft,
  Lock,
  MessageSquare,
  Pin,
  PinOff,
  Rocket,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  ChatMessage,
  ChatMeta,
  getTournamentMatchNumber,
  Tournament,
  UserProfile,
} from '../lib/types';

interface MatchChatModalProps {
  tournament: Tournament;
  profile: UserProfile;
  isJoined: boolean;
  isAdmin: boolean;
  canJoinNow: boolean;
  onClose: () => void;
  onRequestJoin: () => void;
}

const MATCH_QUICK_PHRASES = [
  'Room ID ready?',
  'Slot confirmed!',
  'Good luck everyone!',
  'I am ready!',
];

export function MatchChatModal({
  tournament,
  profile,
  isJoined,
  isAdmin,
  canJoinNow,
  onClose,
  onRequestJoin,
}: MatchChatModalProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatMeta, setChatMeta] = useState<ChatMeta | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [swipeOffsets, setSwipeOffsets] = useState<Record<string, number>>({});

  const touchStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initialScrollDoneRef = useRef(false);

  const canSendMessages = isJoined || isAdmin;
  const isMuted = Boolean(profile.isChatMuted) && !isAdmin;
  const matchNumber = getTournamentMatchNumber(tournament);

  useEffect(() => {
    initialScrollDoneRef.current = false;
    const q = query(
      collection(db, 'tournaments', tournament.id, 'messages'),
      limit(150)
    );

    const unsubMessages = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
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
        handleFirestoreError(err, OperationType.LIST, `tournaments/${tournament.id}/messages`);
      }
    );

    const unsubMeta = onSnapshot(
      doc(db, 'tournaments', tournament.id, 'chatMeta', 'info'),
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
  }, [tournament.id]);

  const uniqueSpeakersCount = useMemo(() => {
    const set = new Set(messages.map((m) => m.uid));
    if (canSendMessages) set.add(profile.uid);
    return set.size;
  }, [messages, canSendMessages, profile.uid]);

  const scrollToMessage = (msgId?: string) => {
    if (!msgId) return;
    const node = messageRefs.current[msgId];
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === msgId ? null : prev));
    }, 1800);
  };

  const selectReply = (msg: ChatMessage) => {
    if (!canSendMessages) return;
    setReplyTarget(msg);
    setSendError(null);
    window.setTimeout(() => inputRef.current?.focus(), 40);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !canSendMessages || profile.isBlocked || isMuted || sending) return;

    setSending(true);
    setSendError(null);
    const id = generateSafeId('mmsg');
    try {
      const payload: Record<string, unknown> = {
        id,
        channelId: tournament.id,
        uid: profile.uid,
        playerCode: profile.playerCode,
        senderName: (profile.ffIgn || profile.displayName || 'Player').slice(0, 50),
        isAdminSender: isAdmin,
        text: trimmed.slice(0, 400),
        createdAt: serverTimestamp(),
      };
      if (replyTarget) {
        payload.replyToId = replyTarget.id;
        payload.replyToUid = replyTarget.uid;
        payload.replyToPlayerCode = replyTarget.playerCode;
        payload.replyToSender = replyTarget.senderName.slice(0, 50);
        payload.replyToText = replyTarget.text.slice(0, 180);
      }
      await setDoc(doc(db, 'tournaments', tournament.id, 'messages', id), payload);
      setText('');
      setReplyTarget(null);
    } catch (err) {
      setSendError('মেসেজ পাঠানো যায়নি। আপনি এই ম্যাচে জয়েন আছেন কিনা যাচাই করে আবার চেষ্টা করুন।');
      handleFirestoreError(err, OperationType.CREATE, `tournaments/${tournament.id}/messages/${id}`);
    } finally {
      setSending(false);
    }
  };

  const handlePinMessage = async (msg: ChatMessage) => {
    if (!isAdmin) return;
    try {
      const isCurrentlyPinned = chatMeta?.pinnedMessageId === msg.id;
      await setDoc(doc(db, 'tournaments', tournament.id, 'chatMeta', 'info'), {
        channelId: tournament.id,
        pinnedMessageId: isCurrentlyPinned ? '' : msg.id,
        pinnedText: isCurrentlyPinned ? '' : msg.text.slice(0, 400),
        pinnedSenderName: isCurrentlyPinned ? '' : msg.senderName.slice(0, 50),
        pinnedSenderUid: isCurrentlyPinned ? '' : msg.uid,
        pinnedUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${tournament.id}/chatMeta/info`);
    }
  };

  const handleUnpin = async () => {
    if (!isAdmin) return;
    try {
      await setDoc(doc(db, 'tournaments', tournament.id, 'chatMeta', 'info'), {
        channelId: tournament.id,
        pinnedMessageId: '',
        pinnedText: '',
        pinnedSenderName: '',
        pinnedSenderUid: '',
        pinnedUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${tournament.id}/chatMeta/info`);
    }
  };

  const handleDeleteMsg = async (id: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'tournaments', tournament.id, 'messages', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tournaments/${tournament.id}/messages/${id}`);
    }
  };

  const hasPinnedPost = Boolean(chatMeta?.pinnedMessageId && chatMeta?.pinnedText);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${tournament.title} Match Chat`}
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl h-[92dvh] sm:h-[82dvh] sm:max-h-[760px] rounded-t-3xl sm:rounded-2xl glass-panel border border-emerald-500/35 flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-emerald-500/20 bg-black/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-white truncate">
                  {tournament.title}
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[10px] font-bold text-emerald-300 tabular-nums shrink-0">
                  {matchNumber}
                </span>
              </div>
              <div className="text-[11px] text-emerald-200/70 flex items-center gap-2 mt-0.5">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Users className="w-3 h-3 text-emerald-400" />
                  {uniqueSpeakersCount} জন সক্রিয়
                </span>
                <span aria-hidden="true">·</span>
                <span>{messages.length} মেসেজ</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    canSendMessages
                      ? 'text-emerald-400 font-semibold'
                      : 'text-amber-400 font-semibold'
                  }
                >
                  {isAdmin ? 'Admin' : isJoined ? 'Joined' : 'Read Only'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close match chat"
            className="min-h-[38px] min-w-[38px] rounded-xl glass-subpanel border border-emerald-500/25 flex items-center justify-center text-emerald-200/80 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pinned Announcement Banner */}
        {hasPinnedPost && (
          <div className="px-4 py-2 border-b border-emerald-400/25 bg-emerald-950/60 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollToMessage(chatMeta?.pinnedMessageId)}
              className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
            >
              <Pin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-emerald-400">
                  Pinned {chatMeta?.pinnedSenderName ? `· ${chatMeta.pinnedSenderName}` : ''}
                </div>
                <div className="text-xs text-white truncate">{chatMeta?.pinnedText}</div>
              </div>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={handleUnpin}
                aria-label="Unpin message"
                className="p-1.5 rounded-lg text-emerald-200/70 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Messages List (Visible to EVERYONE so non-joined players can read the chat list) */}
        <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-2.5 bg-black/30">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2.5 px-4 text-xs text-emerald-200/65">
              <MessageSquare className="w-8 h-8 text-emerald-400/45" />
              <div className="font-bold text-white text-sm">এখনো কোনো মেসেজ নেই</div>
              <p className="max-w-xs leading-relaxed">
                {canSendMessages
                  ? 'এই ম্যাচের চ্যাট বক্সে প্রথম মেসেজটি পাঠিয়ে সবার সাথে কথা বলা শুরু করুন!'
                  : 'এই ম্যাচে জয়েন করা প্লেয়াররা এখানে কথা বলেন। চ্যাটে অংশ নিতে ম্যাচে জয়েন করুন।'}
              </p>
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
                    if (!canSendMessages) return;
                    const touch = e.touches[0];
                    touchStartRef.current = { id: msg.id, x: touch.clientX, y: touch.clientY };
                  }}
                  onTouchMove={(e) => {
                    if (!canSendMessages || !touchStartRef.current || touchStartRef.current.id !== msg.id) return;
                    const dx = e.touches[0].clientX - touchStartRef.current.x;
                    const dy = Math.abs(e.touches[0].clientY - touchStartRef.current.y);
                    if (dx > 8 && dx > dy) {
                      setSwipeOffsets((prev) => ({ ...prev, [msg.id]: Math.min(54, dx) }));
                    }
                  }}
                  onTouchEnd={() => {
                    if (touchStartRef.current?.id === msg.id) {
                      if ((swipeOffsets[msg.id] || 0) >= 38) selectReply(msg);
                      setSwipeOffsets((prev) => ({ ...prev, [msg.id]: 0 }));
                      touchStartRef.current = null;
                    }
                  }}
                  style={{ transform: swipeX > 0 ? `translateX(${swipeX}px)` : undefined }}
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
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 border text-xs space-y-1 transition-all ${
                      isHighlighted ? 'ring-2 ring-emerald-300' : ''
                    } ${
                      msg.isAdminSender
                        ? 'bg-gradient-to-br from-amber-950/60 to-amber-900/30 border-amber-400/50'
                        : isSelf
                          ? 'bg-gradient-to-br from-emerald-500/20 to-cyan-500/15 border-cyan-400/50'
                          : 'bg-black/55 border-emerald-500/25'
                    }`}
                  >
                    {msg.replyToId && msg.replyToText && (
                      <button
                        type="button"
                        onClick={() => scrollToMessage(msg.replyToId)}
                        className="w-full text-left px-2.5 py-1 rounded-lg bg-black/45 border-l-2 border-emerald-400 text-[11px] cursor-pointer block"
                      >
                        <div className="font-semibold text-emerald-300 truncate">
                          {msg.replyToSender}
                        </div>
                        <div className="text-emerald-100/70 truncate">{msg.replyToText}</div>
                      </button>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-white inline-flex items-center gap-1">
                        <span>{msg.senderName}</span>
                        {msg.isAdminSender && (
                          <span className="text-amber-300 inline-flex items-center gap-0.5 text-[10px]">
                            <ShieldCheck className="w-3 h-3" />
                            Admin
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1 text-emerald-200/60 tabular-nums text-[10px]">
                        <span>{msg.playerCode}</span>
                        {canSendMessages && (
                          <button
                            type="button"
                            onClick={() => selectReply(msg)}
                            aria-label="Reply"
                            className="p-1 rounded hover:text-emerald-300 cursor-pointer"
                          >
                            <CornerUpLeft className="w-3 h-3" />
                          </button>
                        )}
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => handlePinMessage(msg)}
                              aria-label={isPinned ? 'Unpin' : 'Pin'}
                              className={`p-1 rounded cursor-pointer ${
                                isPinned ? 'text-emerald-300' : 'hover:text-emerald-300'
                              }`}
                            >
                              {isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMsg(msg.id)}
                              aria-label="Delete"
                              className="p-1 rounded hover:text-rose-400 cursor-pointer"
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

        {/* Bottom Area: LOCKED Notice for non-joined OR Full Composer for Joined/Admin */}
        <div className="p-3.5 border-t border-emerald-500/20 bg-black/75 space-y-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {!canSendMessages ? (
            <div className="rounded-xl p-4 bg-amber-950/50 border border-amber-400/40 space-y-3 text-center">
              <div className="flex items-center justify-center gap-2 text-amber-300 font-bold text-xs">
                <Lock className="w-4 h-4 shrink-0" />
                <span>চ্যাট বক্সটি লক করা আছে</span>
              </div>
              <p className="text-xs text-amber-100 leading-relaxed">
                আপনি এখনো ম্যাচে জয়েন করেননি, এখনই জয়েন করুন তাহলে চ্যাট বক্সটি আপনার জন্য ওপেন হয়ে যাবে।
              </p>
              {canJoinNow && (
                <button
                  type="button"
                  onClick={onRequestJoin}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 text-[#040807] font-extrabold text-xs hover:bg-emerald-400 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Rocket className="w-4 h-4" />
                  <span>এখনই জয়েন করুন</span>
                </button>
              )}
            </div>
          ) : profile.isBlocked ? (
            <div className="p-3 rounded-xl bg-red-950/50 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>আপনার অ্যাকাউন্টটি সাসপেন্ড করা হয়েছে, তাই মেসেজ পাঠানো বন্ধ।</span>
            </div>
          ) : isMuted ? (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
              <VolumeX className="w-4 h-4 shrink-0 text-amber-400" />
              <span>অ্যাডমিন আপনার চ্যাট মিউট করে রেখেছেন।</span>
            </div>
          ) : (
            <>
              {sendError && (
                <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-400/40 text-[11px] text-red-200">
                  {sendError}
                </div>
              )}

              {replyTarget && (
                <div className="px-3 py-2 rounded-xl glass-subpanel border-l-2 border-emerald-400 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-emerald-300 truncate">
                      Replying to {replyTarget.senderName}
                    </div>
                    <div className="text-[11px] text-emerald-100/70 truncate">
                      {replyTarget.text}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="p-1 text-emerald-200/70 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {MATCH_QUICK_PHRASES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => setText(phrase)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-[11px] text-emerald-200 hover:border-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {phrase}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSend} className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={400}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="এই ম্যাচের সবাইকে মেসেজ লিখুন..."
                  className="flex-1 px-4 py-2.5 rounded-xl bg-black/60 border border-emerald-500/30 text-xs text-white placeholder:text-emerald-200/40 focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold hover:brightness-110 transition-all inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
