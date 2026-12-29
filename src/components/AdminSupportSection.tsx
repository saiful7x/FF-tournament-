import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  HelpCircle,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  TicketCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { db, generateSafeId, handleFirestoreError, OperationType } from '../lib/firebase';
import { playSound } from '../lib/sound';
import {
  AppConfig,
  DEFAULT_FAQS,
  FAQ_CATEGORY_LABELS,
  FaqCategory,
  FaqItem,
  SUPPORT_CATEGORY_LABELS,
  SupportMessage,
  SupportTicket,
  SupportTicketStatus,
  UserProfile,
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

function statusPill(status: SupportTicketStatus): string {
  switch (status) {
    case 'admin_replied':
      return 'bg-sky-500/20 border-sky-400/45 text-sky-300';
    case 'resolved':
      return 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300';
    case 'closed':
      return 'bg-white/10 border-white/20 text-slate-300';
    default:
      return 'bg-amber-500/20 border-amber-400/45 text-amber-300';
  }
}

export function AdminSupportSection({
  adminProfile,
  appConfig,
  tickets,
}: {
  adminProfile: UserProfile;
  appConfig: AppConfig;
  tickets: SupportTicket[];
}) {
  const [subTab, setSubTab] = useState<'tickets' | 'faq'>('tickets');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Live FAQ state
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [editingFaqId, setEditingFaqId] = useState<string | null>(null);
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswer, setFaqAnswer] = useState('');
  const [faqCategory, setFaqCategory] = useState<FaqCategory>('deposit');
  const [faqOrder, setFaqOrder] = useState('1');
  const [faqEnabled, setFaqEnabled] = useState(true);
  const [savingFaq, setSavingFaq] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'faqs'), limit(80)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as FaqItem), id: d.id }))
          .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
        setFaqs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'faqs')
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
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `supportTickets/${selectedId}/messages`)
    );

    const active = tickets.find((t) => t.id === selectedId);
    if (active && active.unreadForAdmin > 0) {
      void updateDoc(doc(db, 'supportTickets', selectedId), {
        unreadForAdmin: 0,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Ignore non-critical clear error
      });
    }
    return () => unsub();
  }, [selectedId, tickets]);

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedId) || null,
    [tickets, selectedId]
  );

  const openTicketCount = useMemo(
    () => tickets.filter((t) => t.status === 'open' || t.unreadForAdmin > 0).length,
    [tickets]
  );

  const handleAcceptTicket = async (ticket: SupportTicket) => {
    setFeedback(null);
    try {
      const msgId = generateSafeId('sys');
      const notifId = generateSafeId('ntf');
      const agentName = adminProfile.displayName.slice(0, 50) || 'Support Admin';
      const noticeText = `অ্যাডমিন ${agentName} আপনার লাইভ সাপোর্ট রিকোয়েস্টটি এক্সেপ্ট করেছেন। এখন সরাসরি এখানে মেসেজ করুন!`;
      const batch = writeBatch(db);
      batch.update(doc(db, 'supportTickets', ticket.id), {
        connectionState: 'connected',
        assignedAdminUid: adminProfile.uid,
        assignedAdminName: agentName,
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
        senderUid: adminProfile.uid,
        senderName: agentName,
        senderRole: 'system',
        text: noticeText,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetUid: ticket.uid,
        title: `Support Connected: ${agentName}`.slice(0, 80),
        body: noticeText.slice(0, 260),
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      playSound('success');
      setFeedback(`${ticket.displayName}-এর সাথে লাইভ চ্যাট কানেক্ট হয়েছে!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticket.id}`);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || replyBusy) return;
    const text = replyText.trim().slice(0, 1000);
    if (!text) return;

    setReplyBusy(true);
    setFeedback(null);
    try {
      const msgId = generateSafeId('smsg');
      const notifId = generateSafeId('ntf');
      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', selectedTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: selectedTicket.id,
        senderUid: adminProfile.uid,
        senderName: adminProfile.displayName.slice(0, 50) || 'Support Admin',
        senderRole: 'admin',
        text,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'supportTickets', selectedTicket.id), {
        connectionState: 'connected',
        assignedAdminUid: selectedTicket.assignedAdminUid || adminProfile.uid,
        assignedAdminName:
          selectedTicket.assignedAdminName || adminProfile.displayName.slice(0, 50) || 'Support Admin',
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
        title: 'Support Ticket Reply',
        body: `${selectedTicket.subject.slice(0, 50)}: ${text.slice(0, 180)}`,
        category: 'system',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setReplyText('');
      playSound('success');
      setFeedback('Reply sent and player notified!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `supportTickets/${selectedTicket.id}`);
    } finally {
      setReplyBusy(false);
    }
  };

  const handleSetStatus = async (ticket: SupportTicket, nextStatus: SupportTicketStatus) => {
    try {
      await updateDoc(doc(db, 'supportTickets', ticket.id), {
        status: nextStatus,
        ...(nextStatus === 'closed' || nextStatus === 'resolved'
          ? { connectionState: 'closed' }
          : { connectionState: 'waiting' }),
        unreadForAdmin: 0,
        updatedAt: serverTimestamp(),
      });
      playSound('click');
      setFeedback(`Ticket marked as ${nextStatus}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticket.id}`);
    }
  };

  const handleDeleteTicket = async (ticketId: string) => {
    try {
      await deleteDoc(doc(db, 'supportTickets', ticketId));
      if (selectedId === ticketId) setSelectedId(null);
      setFeedback('Ticket deleted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `supportTickets/${ticketId}`);
    }
  };

  const resetFaqForm = () => {
    setEditingFaqId(null);
    setFaqQuestion('');
    setFaqAnswer('');
    setFaqCategory('deposit');
    setFaqOrder(String(faqs.length + 1));
    setFaqEnabled(true);
  };

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = faqQuestion.trim().slice(0, 200);
    const a = faqAnswer.trim().slice(0, 1200);
    if (q.length < 2 || a.length < 2) return;

    setSavingFaq(true);
    setFeedback(null);
    try {
      const faqId = editingFaqId || generateSafeId('faq');
      const orderNum = Math.max(0, Math.min(999, Math.round(Number(faqOrder) || 1)));
      await setDoc(doc(db, 'faqs', faqId), {
        id: faqId,
        question: q,
        answer: a,
        category: faqCategory,
        order: orderNum,
        enabled: faqEnabled,
        updatedAt: serverTimestamp(),
      });
      playSound('success');
      setFeedback(editingFaqId ? 'FAQ updated live!' : 'New FAQ added live!');
      resetFaqForm();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'faqs');
    } finally {
      setSavingFaq(false);
    }
  };

  const handleLoadStarterFaqs = async () => {
    setSavingFaq(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      for (const item of DEFAULT_FAQS) {
        batch.set(doc(db, 'faqs', item.id), {
          ...item,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      playSound('success');
      setFeedback('Starter Live FAQs loaded! You can edit or delete any item below.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'faqs');
    } finally {
      setSavingFaq(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Sub-navigation + Telegram hint */}
      <div className="p-4 rounded-2xl glass-panel flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('tickets')}
            className={`min-h-[38px] px-4 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
              subTab === 'tickets'
                ? 'bg-emerald-500 border-emerald-400 text-[#040807]'
                : 'glass-subpanel border-emerald-500/25 text-emerald-100 hover:border-emerald-400'
            }`}
          >
            <TicketCheck className="w-4 h-4" />
            <span>Support Tickets</span>
            {openTicketCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold tabular-nums">
                {openTicketCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('faq')}
            className={`min-h-[38px] px-4 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
              subTab === 'faq'
                ? 'bg-emerald-500 border-emerald-400 text-[#040807]'
                : 'glass-subpanel border-emerald-500/25 text-emerald-100 hover:border-emerald-400'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
            <span>Live FAQ ({faqs.length})</span>
          </button>
        </div>

        <div className="text-[11px] text-emerald-200/80 flex items-center gap-1.5">
          <Bot className="w-3.5 h-3.5 text-cyan-400" />
          <span>
            AI Chatbot Telegram:{' '}
            <strong className="text-white">
              {appConfig.supportTelegram ? appConfig.supportTelegram : 'Not set (App Setup > Support)'}
            </strong>
          </span>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-400/40 text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* ---------------- TICKETS SUB-TAB ---------------- */}
      {subTab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Ticket List */}
          <div
            className={`lg:col-span-5 p-4 rounded-2xl glass-panel space-y-3 ${
              selectedTicket ? 'hidden lg:block' : ''
            }`}
          >
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(['all', 'open', 'admin_replied', 'resolved', 'closed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap cursor-pointer border ${
                    statusFilter === st
                      ? 'bg-emerald-500 border-emerald-400 text-[#040807]'
                      : 'glass-subpanel border-white/10 text-emerald-100/75'
                  }`}
                >
                  {st.replace('_', ' ')}
                </button>
              ))}
            </div>

            {filteredTickets.length === 0 ? (
              <div className="p-8 text-center text-emerald-200/65 space-y-2">
                <MessageSquare className="w-7 h-7 mx-auto opacity-50" />
                <p>No support tickets in this view.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {filteredTickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      selectedId === t.id
                        ? 'bg-emerald-500/20 border-emerald-400'
                        : 'glass-subpanel border-white/10 hover:border-emerald-400/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-white truncate">{t.subject}</span>
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border shrink-0 uppercase ${statusPill(t.status)}`}>
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-emerald-300/85">
                      <span className="truncate">
                        {t.displayName} ({t.playerCode})
                      </span>
                      <span className="shrink-0">{SUPPORT_CATEGORY_LABELS[t.category]}</span>
                    </div>
                    <div className="text-[11px] text-emerald-100/70 line-clamp-1">
                      {t.lastMessage}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-emerald-200/50">
                      <span>{formatTime(t.updatedAt)}</span>
                      {t.unreadForAdmin > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-extrabold tabular-nums">
                          {t.unreadForAdmin} new
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ticket Conversation */}
          <div
            className={`lg:col-span-7 p-4 rounded-2xl glass-panel flex flex-col min-h-[420px] max-h-[72vh] ${
              !selectedTicket ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {!selectedTicket ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-emerald-200/60 gap-2">
                <TicketCheck className="w-8 h-8 opacity-50" />
                <p>Select a support ticket to read the AI summary and reply live.</p>
              </div>
            ) : (
              <>
                <div className="pb-3 mb-3 border-b border-emerald-500/20 flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="lg:hidden w-8 h-8 rounded-lg glass-subpanel flex items-center justify-center cursor-pointer"
                      aria-label="Back to tickets"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-white truncate">
                        {selectedTicket.subject}
                      </div>
                      <div className="text-[11px] text-emerald-200/70">
                        {selectedTicket.displayName} · {selectedTicket.playerCode} ·{' '}
                        {SUPPORT_CATEGORY_LABELS[selectedTicket.category]}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedTicket.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => void handleSetStatus(selectedTicket, 'resolved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold text-[10px] cursor-pointer"
                      >
                        Mark Resolved
                      </button>
                    )}
                    {selectedTicket.status !== 'closed' ? (
                      <button
                        type="button"
                        onClick={() => void handleSetStatus(selectedTicket, 'closed')}
                        className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/20 text-white font-bold text-[10px] cursor-pointer"
                      >
                        Close
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSetStatus(selectedTicket, 'open')}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/45 text-amber-200 font-bold text-[10px] cursor-pointer"
                      >
                        Reopen
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteTicket(selectedTicket.id)}
                      className="p-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-300 cursor-pointer"
                      aria-label="Delete ticket"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {selectedTicket.aiSummary && (
                  <div className="mb-3 p-3 rounded-xl bg-cyan-500/10 border border-cyan-400/30 text-[11px] text-cyan-100 space-y-1">
                    <div className="font-bold text-cyan-300 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>AI Chatbot Pre-Ticket Summary</span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed opacity-90">
                      {selectedTicket.aiSummary}
                    </p>
                  </div>
                )}

                {selectedTicket.status !== 'closed' &&
                  selectedTicket.status !== 'resolved' &&
                  selectedTicket.connectionState !== 'connected' && (
                    <div className="mb-3 p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-amber-200 font-semibold">
                        Waiting for live admin acceptance
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleAcceptTicket(selectedTicket)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#040807] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Accept &amp; Connect</span>
                      </button>
                    </div>
                  )}

                <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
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
                    const isAdmin = m.senderRole === 'admin';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words ${
                            isAdmin
                              ? 'bg-emerald-500 text-[#040807] font-medium rounded-br-md'
                              : 'glass-subpanel border border-white/10 text-white rounded-bl-md'
                          }`}
                        >
                          {!isAdmin && (
                            <div className="text-[10px] font-bold text-emerald-300 mb-0.5 flex items-center gap-1">
                              <span>{m.senderName}</span>
                            </div>
                          )}
                          {isAdmin && (
                            <div className="text-[10px] font-extrabold mb-0.5 flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              <span>Admin</span>
                            </div>
                          )}
                          {m.text}
                        </div>
                        <span className="text-[9px] text-emerald-200/45 mt-0.5 px-1">
                          {formatTime(m.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>

                <form
                  onSubmit={handleReply}
                  className="pt-3 mt-3 border-t border-emerald-500/20 flex items-center gap-2"
                >
                  <input
                    type="text"
                    maxLength={1000}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write admin reply to player..."
                    className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#040807] border border-emerald-500/30 text-xs text-white focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={replyBusy || !replyText.trim()}
                    className="min-h-[42px] px-4 rounded-xl bg-emerald-500 text-[#040807] font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{replyBusy ? 'Sending...' : 'Reply'}</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---------------- LIVE FAQ SUB-TAB ---------------- */}
      {subTab === 'faq' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSaveFaq}
            className="lg:col-span-5 p-4 rounded-2xl glass-panel space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-emerald-400" />
                <span>{editingFaqId ? 'Edit FAQ Item' : 'Add New Live FAQ'}</span>
              </h3>
              {editingFaqId && (
                <button
                  type="button"
                  onClick={resetFaqForm}
                  className="text-[11px] text-emerald-300 underline cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={faqCategory}
                onChange={(e) => setFaqCategory(e.target.value as FaqCategory)}
                className="min-h-[38px] px-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white"
              >
                {Object.entries(FAQ_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={999}
                value={faqOrder}
                onChange={(e) => setFaqOrder(e.target.value)}
                placeholder="Order (1, 2...)"
                className="min-h-[38px] px-2.5 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white"
              />
            </div>

            <input
              type="text"
              required
              maxLength={200}
              value={faqQuestion}
              onChange={(e) => setFaqQuestion(e.target.value)}
              placeholder="FAQ Question (Bengali / English)"
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white"
            />
            <textarea
              rows={4}
              required
              maxLength={1200}
              value={faqAnswer}
              onChange={(e) => setFaqAnswer(e.target.value)}
              placeholder="Detailed helpful answer (also taught to the AI chatbot)..."
              className="w-full px-3 py-2 rounded-xl bg-[#040807] border border-emerald-500/25 text-xs text-white resize-none"
            />

            <label className="flex items-center gap-2 text-emerald-100 cursor-pointer">
              <input
                type="checkbox"
                checked={faqEnabled}
                onChange={(e) => setFaqEnabled(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Visible to players & AI bot</span>
            </label>

            <button
              type="submit"
              disabled={savingFaq}
              className="w-full min-h-[42px] rounded-xl bg-emerald-500 text-[#040807] font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingFaq ? 'Saving...' : editingFaqId ? 'Update FAQ Live' : 'Publish FAQ Live'}
            </button>
          </form>

          <div className="lg:col-span-7 p-4 rounded-2xl glass-panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Published Live FAQs ({faqs.length})</h3>
              {faqs.length === 0 && (
                <button
                  type="button"
                  disabled={savingFaq}
                  onClick={() => void handleLoadStarterFaqs()}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 font-bold text-[11px] cursor-pointer"
                >
                  Load Starter FAQs ({DEFAULT_FAQS.length})
                </button>
              )}
            </div>

            {faqs.length === 0 ? (
              <div className="p-6 rounded-xl glass-subpanel text-center text-emerald-200/70 space-y-1.5">
                <p>No custom FAQs added yet.</p>
                <p className="text-[11px] opacity-80">
                  Built-in starter FAQs are shown to users automatically until you publish custom ones here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
                {faqs.map((faq) => (
                  <div
                    key={faq.id}
                    className="p-3.5 rounded-xl glass-subpanel border border-white/10 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[10px] text-emerald-300/80 mb-0.5">
                          <span>#{faq.order}</span>
                          <span>{FAQ_CATEGORY_LABELS[faq.category]}</span>
                          {!faq.enabled && <span className="text-amber-300">(Hidden)</span>}
                        </div>
                        <div className="font-bold text-white leading-snug">{faq.question}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFaqId(faq.id);
                            setFaqQuestion(faq.question);
                            setFaqAnswer(faq.answer);
                            setFaqCategory(faq.category);
                            setFaqOrder(String(faq.order));
                            setFaqEnabled(faq.enabled);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteDoc(doc(db, 'faqs', faq.id));
                              setFeedback('FAQ deleted.');
                            } catch (err) {
                              handleFirestoreError(err, OperationType.DELETE, `faqs/${faq.id}`);
                            }
                          }}
                          className="p-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-300 cursor-pointer"
                          aria-label="Delete FAQ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-emerald-100/75 leading-relaxed">{faq.answer}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
