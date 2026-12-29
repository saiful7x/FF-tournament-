import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  Bot,
  CheckCircle2,
  Clock,
  Headphones,
  LogOut,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { db, generateSafeId } from '../lib/firebase';
import { playSound } from '../lib/sound';
import {
  AppConfig,
  SUPPORT_CATEGORY_LABELS,
  SupportAdminRecord,
  SupportMessage,
  SupportTicket,
} from '../lib/types';

function toTsMillis(ts: unknown): number {
  const maybe = ts as { toMillis?: () => number; seconds?: number } | undefined;
  if (maybe && typeof maybe.toMillis === 'function') return maybe.toMillis();
  if (maybe && typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  return 0;
}

function formatTime(ts: unknown): string {
  const ms = toTsMillis(ts);
  if (!ms) return '';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SupportAdminConsole({
  staffRecord,
  appConfig,
  onSignOut,
}: {
  staffRecord: SupportAdminRecord;
  appConfig: AppConfig;
  onSignOut: () => void;
}) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [viewFilter, setViewFilter] = useState<'requests' | 'active' | 'resolved'>('requests');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const seenWaitingRef = useRef<Set<string>>(new Set());
  const firstLoadRef = useRef(true);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'supportTickets'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as SupportTicket), id: d.id }))
          .sort((a, b) => toTsMillis(b.updatedAt) - toTsMillis(a.updatedAt));

        // Alert sound when a brand-new live connect request comes in
        let hasNewRequest = false;
        for (const t of list) {
          const isWaiting =
            t.status === 'open' &&
            t.connectionState !== 'connected' &&
            t.connectionState !== 'closed';
          if (isWaiting && !seenWaitingRef.current.has(t.id)) {
            if (!firstLoadRef.current) hasNewRequest = true;
            seenWaitingRef.current.add(t.id);
          }
        }
        firstLoadRef.current = false;
        if (hasNewRequest) {
          playSound('invite');
        }
        setTickets(list);
      },
      (err) => {
        console.error('SupportAdminConsole tickets listen error:', err);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'supportTickets', selectedId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ ...(d.data() as SupportMessage), id: d.id })));
        window.setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      },
      (err) => {
        console.error('SupportAdminConsole messages error:', err);
      }
    );
    return () => unsub();
  }, [selectedId]);

  const waitingRequests = useMemo(
    () =>
      tickets.filter(
        (t) =>
          t.status !== 'closed' &&
          t.status !== 'resolved' &&
          t.connectionState !== 'connected'
      ),
    [tickets]
  );

  const activeChats = useMemo(
    () =>
      tickets.filter(
        (t) =>
          t.status !== 'closed' &&
          t.status !== 'resolved' &&
          t.connectionState === 'connected'
      ),
    [tickets]
  );

  const resolvedTickets = useMemo(
    () => tickets.filter((t) => t.status === 'closed' || t.status === 'resolved'),
    [tickets]
  );

  const visibleList =
    viewFilter === 'requests'
      ? waitingRequests
      : viewFilter === 'active'
        ? activeChats
        : resolvedTickets;

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedId) || null,
    [tickets, selectedId]
  );

  const handleAcceptRequest = async (ticket: SupportTicket) => {
    if (acceptingId) return;
    setAcceptingId(ticket.id);
    setFeedback(null);
    try {
      const msgId = generateSafeId('sys');
      const notifId = generateSafeId('sup');
      const noticeText = `সাপোর্ট অ্যাডমিন ${staffRecord.displayName} আপনার রিকোয়েস্টটি এক্সেপ্ট করেছেন। এখন সরাসরি এখানে মেসেজ করুন!`;
      const batch = writeBatch(db);

      batch.update(doc(db, 'supportTickets', ticket.id), {
        connectionState: 'connected',
        assignedAdminUid: staffRecord.uid,
        assignedAdminName: staffRecord.displayName.slice(0, 50),
        acceptedAt: serverTimestamp(),
        lastMessage: noticeText.slice(0, 400),
        lastSenderRole: 'system',
        unreadForAdmin: 0,
        unreadForUser: increment(1),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'supportTickets', ticket.id, 'messages', msgId), {
        id: msgId,
        ticketId: ticket.id,
        senderUid: staffRecord.uid,
        senderName: staffRecord.displayName.slice(0, 50),
        senderRole: 'system',
        text: noticeText,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: ticket.uid,
        title: `Support Connected: ${staffRecord.displayName}`.slice(0, 80),
        body: noticeText.slice(0, 300),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      playSound('success');
      setSelectedId(ticket.id);
      setViewFilter('active');
      setFeedback(`${ticket.displayName}-এর সাথে লাইভ ইনবক্স কানেক্ট হয়েছে!`);
    } catch (err) {
      console.error('Accept request error:', err);
      setFeedback('রিকোয়েস্ট এক্সেপ্ট করা যায়নি। আবার চেষ্টা করুন।');
      playSound('error');
    } finally {
      setAcceptingId(null);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || busy) return;
    const text = replyText.trim().slice(0, 1000);
    if (!text) return;

    setBusy(true);
    setFeedback(null);
    try {
      const msgId = generateSafeId('smsg');
      const notifId = generateSafeId('sup');
      const batch = writeBatch(db);

      batch.set(doc(db, 'supportTickets', selectedTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: selectedTicket.id,
        senderUid: staffRecord.uid,
        senderName: staffRecord.displayName.slice(0, 50),
        senderRole: 'admin',
        text,
        createdAt: serverTimestamp(),
      });

      batch.update(doc(db, 'supportTickets', selectedTicket.id), {
        connectionState: 'connected',
        assignedAdminUid: selectedTicket.assignedAdminUid || staffRecord.uid,
        assignedAdminName: selectedTicket.assignedAdminName || staffRecord.displayName.slice(0, 50),
        lastMessage: text.slice(0, 400),
        lastSenderRole: 'admin',
        status: 'admin_replied',
        unreadForAdmin: 0,
        unreadForUser: increment(1),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: selectedTicket.uid,
        title: `Support Reply (${staffRecord.displayName})`.slice(0, 80),
        body: text.slice(0, 300),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setReplyText('');
      playSound('click');
    } catch (err) {
      console.error('Support reply error:', err);
      setFeedback('মেসেজ পাঠানো যায়নি।');
      playSound('error');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseTicket = async (status: 'resolved' | 'closed') => {
    if (!selectedTicket) return;
    try {
      const msgId = generateSafeId('sys');
      const closeMsg =
        status === 'resolved'
          ? 'এই সাপোর্ট রিকোয়েস্টটি সমাধান (Resolved) হিসেবে মার্ক করা হয়েছে।'
          : 'এই সাপোর্ট চ্যাটটি বন্ধ করা হয়েছে।';
      const batch = writeBatch(db);
      batch.update(doc(db, 'supportTickets', selectedTicket.id), {
        status,
        connectionState: 'closed',
        lastMessage: closeMsg,
        lastSenderRole: 'system',
        unreadForAdmin: 0,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'supportTickets', selectedTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: selectedTicket.id,
        senderUid: staffRecord.uid,
        senderName: staffRecord.displayName.slice(0, 50),
        senderRole: 'system',
        text: closeMsg,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      playSound('success');
      setFeedback(status === 'resolved' ? 'টিকেট Resolved!' : 'টিকেট বন্ধ হয়েছে!');
    } catch {
      setFeedback('স্ট্যাটাস আপডেট করা যায়নি।');
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#040908] text-white flex flex-col">
      {/* Top Support Desk Header */}
      <header className="sticky top-0 z-30 bg-[#07110e]/95 backdrop-blur-xl border-b border-emerald-500/25 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shrink-0">
            <Headphones className="w-5 h-5 text-[#040807]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold truncate">
              {appConfig.splashTitle || 'FF TOUR'} · Support Desk
            </h1>
            <p className="text-[11px] text-emerald-300/80 truncate flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{staffRecord.displayName} (Support Agent)</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Logout</span>
        </button>
      </header>

      {/* Live Queue Notice */}
      {feedback && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Main Content */}
      {!selectedTicket ? (
        <main className="flex-1 max-w-3xl w-full mx-auto p-4 space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setViewFilter('requests')}
              className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                viewFilter === 'requests'
                  ? 'bg-amber-500/20 border-amber-400/60'
                  : 'bg-[#091512] border-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <Bell className="w-4 h-4 text-amber-400" />
                <span className="text-lg font-black text-amber-300 tabular-nums">
                  {waitingRequests.length}
                </span>
              </div>
              <div className="text-[11px] font-bold text-white/85 mt-1">Requests</div>
            </button>

            <button
              type="button"
              onClick={() => setViewFilter('active')}
              className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                viewFilter === 'active'
                  ? 'bg-emerald-500/20 border-emerald-400/60'
                  : 'bg-[#091512] border-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <span className="text-lg font-black text-emerald-300 tabular-nums">
                  {activeChats.length}
                </span>
              </div>
              <div className="text-[11px] font-bold text-white/85 mt-1">Active Chats</div>
            </button>

            <button
              type="button"
              onClick={() => setViewFilter('resolved')}
              className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                viewFilter === 'resolved'
                  ? 'bg-sky-500/20 border-sky-400/60'
                  : 'bg-[#091512] border-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <CheckCircle2 className="w-4 h-4 text-sky-400" />
                <span className="text-lg font-black text-sky-300 tabular-nums">
                  {resolvedTickets.length}
                </span>
              </div>
              <div className="text-[11px] font-bold text-white/85 mt-1">Resolved</div>
            </button>
          </div>

          {visibleList.length === 0 ? (
            <div className="p-10 rounded-3xl bg-[#091512] border border-white/10 text-center space-y-2">
              <Sparkles className="w-8 h-8 text-emerald-400/70 mx-auto" />
              <div className="text-sm font-bold">
                {viewFilter === 'requests'
                  ? 'কোনো পেন্ডিং লাইভ রিকোয়েস্ট নেই'
                  : viewFilter === 'active'
                    ? 'কোনো চালু ইনবক্স নেই'
                    : 'কোনো ক্লোজড টিকেট নেই'}
              </div>
              <p className="text-xs text-white/55">
                ইউজাররা AI চ্যাটবট থেকে Connect Admin চাপলে সাথে সাথেই এখানে রিকোয়েস্ট চলে আসবে।
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleList.map((t) => {
                const isWaiting =
                  t.status !== 'closed' &&
                  t.status !== 'resolved' &&
                  t.connectionState !== 'connected';
                return (
                  <div
                    key={t.id}
                    className={`p-4 rounded-2xl bg-[#091512] border space-y-2.5 ${
                      isWaiting ? 'border-amber-400/45' : 'border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-white truncate">
                            {t.displayName}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-emerald-200 font-bold">
                            {t.playerCode}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-emerald-300 mt-0.5 truncate">
                          {t.subject}
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 font-bold shrink-0">
                        {SUPPORT_CATEGORY_LABELS[t.category]}
                      </span>
                    </div>

                    {t.aiSummary && (
                      <div className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-[11px] text-white/75 space-y-1">
                        <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-300">
                          <Bot className="w-3 h-3" />
                          <span>AI Chat Summary</span>
                        </div>
                        <div className="whitespace-pre-wrap line-clamp-3">{t.aiSummary}</div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[10px] text-white/55">
                      <span className="truncate flex-1">{t.lastMessage}</span>
                      <span className="shrink-0">{formatTime(t.updatedAt)}</span>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      {isWaiting ? (
                        <button
                          type="button"
                          disabled={acceptingId === t.id}
                          onClick={() => void handleAcceptRequest(t)}
                          className="flex-1 min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>
                            {acceptingId === t.id ? 'Connecting...' : 'Accept & Open Inbox'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedId(t.id)}
                          className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4" />
                          <span>
                            Open Inbox
                            {t.unreadForAdmin > 0 ? ` (${t.unreadForAdmin} new)` : ''}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      ) : (
        <main className="flex-1 max-w-3xl w-full mx-auto flex flex-col min-h-0">
          <div className="px-4 py-3 border-b border-white/10 bg-[#07110e] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="text-xs font-extrabold truncate">
                  {selectedTicket.displayName} ({selectedTicket.playerCode})
                </div>
                <div className="text-[11px] text-emerald-300/80 truncate">
                  {selectedTicket.subject}
                </div>
              </div>
            </div>
            {selectedTicket.status !== 'resolved' && selectedTicket.status !== 'closed' && (
              <button
                type="button"
                onClick={() => void handleCloseTicket('resolved')}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold cursor-pointer shrink-0"
              >
                Mark Resolved
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {selectedTicket.aiSummary && (
              <div className="p-3 rounded-2xl bg-[#091512] border border-emerald-500/25 text-[11px] text-emerald-100/85 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-emerald-300">
                  <Bot className="w-3.5 h-3.5" />
                  <span>AI Pre-Chat Context</span>
                </div>
                <div className="whitespace-pre-wrap">{selectedTicket.aiSummary}</div>
              </div>
            )}

            {selectedTicket.connectionState !== 'connected' &&
              selectedTicket.status !== 'closed' &&
              selectedTicket.status !== 'resolved' && (
                <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 text-amber-200 font-semibold">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>Waiting for agent acceptance</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleAcceptRequest(selectedTicket)}
                    className="px-3 py-1.5 rounded-xl bg-amber-400 text-[#040807] font-extrabold cursor-pointer"
                  >
                    Accept Now
                  </button>
                </div>
              )}

            {messages.map((m) => {
              if (m.senderRole === 'system') {
                return (
                  <div key={m.id} className="flex justify-center py-1">
                    <div className="px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-bold text-emerald-200 text-center max-w-[90%]">
                      {m.text}
                    </div>
                  </div>
                );
              }
              const isAgent = m.senderRole === 'admin';
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isAgent ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words ${
                      isAgent
                        ? 'bg-emerald-500 text-[#040807] font-medium rounded-br-md'
                        : 'bg-[#0c1c18] border border-white/15 text-white rounded-bl-md'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-bold mb-0.5 flex items-center gap-1 ${
                        isAgent ? 'text-[#042318]' : 'text-cyan-300'
                      }`}
                    >
                      {isAgent && <ShieldCheck className="w-3 h-3" />}
                      <span>{m.senderName}</span>
                    </div>
                    {m.text}
                  </div>
                  <span className="text-[9px] text-white/40 mt-1 px-1">
                    {formatTime(m.createdAt)}
                  </span>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={handleSendReply}
            className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#07110e] flex items-center gap-2"
          >
            <input
              type="text"
              maxLength={1000}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="ইউজারকে লাইভ রিপ্লাই লিখুন..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#040908] border border-emerald-500/30 text-xs text-white focus:outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              disabled={busy || !replyText.trim()}
              className="w-11 h-11 rounded-xl bg-emerald-500 text-[#040807] flex items-center justify-center cursor-pointer disabled:opacity-45 shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </main>
      )}
    </div>
  );
}
