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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Headphones,
  HelpCircle,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TicketCheck,
  X,
} from 'lucide-react';
import { getApiUrl } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import { db, generateSafeId, handleFirestoreError, OperationType } from '../lib/firebase';
import { playSound } from '../lib/sound';
import {
  AppConfig,
  DEFAULT_FAQS,
  FAQ_CATEGORY_LABELS,
  FaqCategory,
  FaqItem,
  normalizeExternalTelegramUrl,
  SUPPORT_CATEGORY_LABELS,
  SupportMessage,
  SupportTicket,
  SupportTicketCategory,
  UserProfile,
} from '../lib/types';

interface AiChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  needsAdmin?: boolean;
  suggestedCategory?: SupportTicketCategory;
  suggestedSubject?: string;
  error?: boolean;
}

const STARTER_PROMPTS = [
  'ডিপোজিট পেন্ডিং দেখাচ্ছে কেন?',
  'উইথড্র টাকা কত সময়ে পাবো?',
  'রুম আইডি ও পাসওয়ার্ড কোথায় পাবো?',
  'Promote & Earn e video submit kore kivabe taka pabo?',
  'অ্যাডমিনের সাথে কথা বলতে চাই',
];

// Instant local answers for common questions, in the user's own language
// (Bangla script vs Romanized Bangla/English). Falls back to the AI API.
function localSupportAnswer(raw: string, minWithdrawal: number): string | null {
  const text = raw.trim();
  const lower = text.toLowerCase();
  const bangla = /[\u0980-\u09FF]/.test(text);
  const has = (...keys: string[]) => keys.some((k) => lower.includes(k) || text.includes(k));
  if (has('promote', 'প্রমোট', 'video submit', 'ভিডিও সাবমিট', 'earn cash', 'creator')) {
    return bangla
      ? 'Profile থেকে Promote & Earn এ যান। YouTube/TikTok/Facebook/Instagram ভিডিওর লিংক, ভিউ, লাইক, কমেন্ট ও চ্যানেলের নাম সাবমিট করুন। সর্বনিম্ন ১,০০০ ভিউ লাগবে, প্রতি ১,০০০ ভিউতে ৳15, সর্বোচ্চ ৳150, দিনে সর্বোচ্চ ২টি সাবমিশন। অ্যাডমিন অ্যাপ্রুভ করলে টাকা সরাসরি ওয়ালেটে যোগ হবে।'
      : 'Profile theke Promote & Earn e jan. YouTube/TikTok/Facebook/Instagram video link, views, likes, comments ar channel name submit korun. Minimum 1,000 views lagbe, proti 1,000 views e 15 TK, max 150 TK, dine max 2 ta submission. Admin approve korle taka direct wallet e jog hobe.';
  }
  if (has('deposit', 'ডিপোজিট', 'add money', 'taka add', 'টাকা অ্যাড', 'bkash', 'বিকাশ', 'nagad', 'নগদ', 'trxid')) {
    return bangla
      ? 'Deposit পেজ থেকে bKash/Nagad নম্বরে টাকা পাঠিয়ে সঠিক TrxID ও পরিমাণ সাবমিট করুন। TrxID মিললে অটো সাথে সাথে ওয়ালেটে যোগ হবে। পেন্ডিং দেখালে অ্যাডমিন যাচাই করে সাধারণত ৫–১৫ মিনিটে অ্যাপ্রুভ করেন। ভুল TrxID দিলে সাপোর্ট টিকেটে সঠিক TrxID পাঠান।'
      : 'Deposit page theke bKash/Nagad number e taka pathiye sothik TrxID ar amount submit korun. TrxID mille auto sathe sathe wallet e jog hobe. Pending dekhale admin check kore sadharonoto 5-15 minute e approve koren. Vul TrxID dile support ticket e sothik TrxID pathan.';
  }
  if (has('withdraw', 'উইথড্র', 'taka tul', 'টাকা তুল', 'cash out', 'ক্যাশ আউট')) {
    return bangla
      ? `Profile > Withdraw থেকে bKash/Nagad/Rocket নম্বর দিয়ে রিকোয়েস্ট পাঠান। মিনিমাম উইথড্র ৳${minWithdrawal}। অ্যাডমিন যাচাই করে সাধারণত ১৫–৬০ মিনিটের মধ্যে টাকা পাঠিয়ে দেন।`
      : `Profile > Withdraw theke bKash/Nagad/Rocket number diye request pathan. Minimum withdraw ${minWithdrawal} TK. Admin check kore sadharonoto 15-60 minute er moddhe taka pathiye den.`;
  }
  if (has('room', 'রুম', 'password', 'পাসওয়ার্ড', 'পাসওয়ার্ড')) {
    return bangla
      ? 'Header এর My Match বাটনে যান। জয়েন করা ম্যাচে Slot, Entry Fee, Prize আর অ্যাডমিন দিলে Room ID/Password সেখানে দেখাবে। সাধারণত ম্যাচ শুরুর ১০–১৫ মিনিট আগে রুম দেওয়া হয়।'
      : 'Header er My Match button e jan. Join kora match e Slot, Entry Fee, Prize ar admin dile Room ID/Password sekhane dekhabe. Sadharonoto match shurur 10-15 minute age room deoya hoy.';
  }
  if (has('join', 'জয়েন', 'slot', 'স্লট', 'entry fee', 'এন্ট্রি')) {
    return bangla
      ? 'Arena থেকে পছন্দের মোডে যান, ম্যাচ কার্ডে Join চাপুন, খালি Slot সিলেক্ট করে FF IGN ও UID দিয়ে Confirm করুন। ব্যালেন্স কম থাকলে আগে Deposit করুন। জয়েন হলে ম্যাচটি My Match এ দেখাবে।'
      : 'Arena theke pochonder mode e jan, match card e Join chapun, khali Slot select kore FF IGN ar UID diye Confirm korun. Balance kom thakle age Deposit korun. Join hole match ta My Match e dekhabe.';
  }
  if (has('prize', 'প্রাইজ', 'winner', 'উইনার', 'kill', 'কিল', 'coin', 'কয়েন')) {
    return bangla
      ? 'ম্যাচ শেষে অ্যাডমিন রেজাল্ট ও কিল চেক করে Position Prize + Per Kill Prize ওয়ালেটে যোগ করেন, সাথে কিল অনুযায়ী কয়েনও পাবেন। ম্যাচ কার্ডের Prizes বাটনে শুধু যে পজিশনে প্রাইজ সেট করা আছে সেগুলোই দেখাবে।'
      : 'Match seshe admin result ar kill check kore Position Prize + Per Kill Prize wallet e jog koren, sathe kill onujayi coin o paben. Match card er Prizes button e sudhu je position e prize set kora ache seguloi dekhabe.';
  }
  if (has('ban', 'ব্যান', 'hack', 'হ্যাক', 'panel', 'প্যানেল')) {
    return bangla
      ? 'FF TOUR ফেয়ার প্লেয়ারদের জন্য। হ্যাক/প্যানেল ব্যবহার করলে অ্যাকাউন্ট পার্মানেন্ট ব্যান হবে এবং প্রাইজ বাতিল হবে। কেউ হ্যাক করলে ম্যাচের স্ক্রিনশটসহ সাপোর্ট টিকেটে রিপোর্ট করুন।'
      : 'FF TOUR fair player der jonno. Hack/panel use korle account permanent ban hobe ar prize batil hobe. Keu hack korle match er screenshot shoho support ticket e report korun.';
  }
  return null;
}

function toMillis(ts: unknown): number {
  const maybe = ts as { toMillis?: () => number } | undefined;
  return maybe && typeof maybe.toMillis === 'function' ? maybe.toMillis() : 0;
}

function formatShortTime(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusMeta(status: SupportTicket['status']): { label: string; cls: string } {
  switch (status) {
    case 'admin_replied':
      return {
        label: 'Admin Replied',
        cls: 'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-400/40',
      };
    case 'resolved':
      return {
        label: 'Resolved',
        cls: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/40',
      };
    case 'closed':
      return {
        label: 'Closed',
        cls: 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-white/10 dark:text-slate-300 dark:border-white/20',
      };
    default:
      return {
        label: 'Open',
        cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/40',
      };
  }
}

export function SupportCenterModal({
  open,
  onClose,
  profile,
  appConfig,
  initialTab = 'ai',
}: {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  appConfig: AppConfig;
  initialTab?: 'ai' | 'tickets' | 'faq';
}) {
  const [tab, setTab] = useState<'ai' | 'tickets' | 'faq'>(initialTab);

  // Live FAQs
  const [remoteFaqs, setRemoteFaqs] = useState<FaqItem[]>([]);
  const [faqSearch, setFaqSearch] = useState('');
  const [faqCat, setFaqCat] = useState<'all' | FaqCategory>('all');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);

  // AI Chatbot state
  const [aiMessages, setAiMessages] = useState<AiChatEntry[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: `আসসালামু আলাইকুম ${profile.displayName}! আমি FF TOUR AI সাপোর্ট অ্যাসিস্ট্যান্ট। ডিপোজিট, উইথড্র, ম্যাচ রুম আইডি বা যেকোনো সমস্যা লিখে জানান—আমি দ্রুত সমাধান দেওয়ার চেষ্টা করবো। আর সমাধান না হলে সরাসরি অ্যাডমিনের সাথে কানেক্ট করে দেবো।`,
    },
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [escalateBanner, setEscalateBanner] = useState<string | null>(null);
  const [copiedTg, setCopiedTg] = useState(false);
  const aiBottomRef = useRef<HTMLDivElement | null>(null);

  // Tickets state
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketMessages, setTicketMessages] = useState<SupportMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [showNewTicketForm, setShowNewTicketForm] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newCategory, setNewCategory] = useState<SupportTicketCategory>('deposit');
  const [newBody, setNewBody] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [ticketFeedback, setTicketFeedback] = useState<string | null>(null);
  const ticketBottomRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(open, () => {
    if (selectedTicketId) {
      setSelectedTicketId(null);
      return;
    }
    onClose();
  }, 45);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  // Subscribe to Live FAQs
  useEffect(() => {
    if (!open) return;
    const unsub = onSnapshot(
      query(collection(db, 'faqs'), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as FaqItem), id: d.id }))
          .filter((f) => f.enabled !== false)
          .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
        setRemoteFaqs(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'faqs');
      }
    );
    return () => unsub();
  }, [open]);

  // Subscribe to current user's Support Tickets
  useEffect(() => {
    if (!open) return;
    const q = query(
      collection(db, 'supportTickets'),
      where('uid', '==', profile.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as SupportTicket), id: d.id }))
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setTickets(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'supportTickets');
      }
    );
    return () => unsub();
  }, [open, profile.uid]);

  // Subscribe to messages of selected ticket & clear user unread counter
  useEffect(() => {
    if (!open || !selectedTicketId) {
      setTicketMessages([]);
      return;
    }
    const q = query(
      collection(db, 'supportTickets', selectedTicketId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setTicketMessages(
          snap.docs.map((d) => ({ ...(d.data() as SupportMessage), id: d.id }))
        );
        window.setTimeout(() => {
          ticketBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `supportTickets/${selectedTicketId}/messages`
        );
      }
    );

    const active = tickets.find((t) => t.id === selectedTicketId);
    if (active && active.unreadForUser > 0) {
      void updateDoc(doc(db, 'supportTickets', selectedTicketId), {
        unreadForUser: 0,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-critical unread clear
      });
    }

    return () => unsub();
  }, [open, selectedTicketId, tickets]);

  useEffect(() => {
    if (tab === 'ai') {
      window.setTimeout(() => {
        aiBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  }, [aiMessages, aiBusy, tab]);

  const activeFaqs = useMemo(() => {
    return remoteFaqs.length > 0 ? remoteFaqs : DEFAULT_FAQS;
  }, [remoteFaqs]);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return activeFaqs.filter((f) => {
      if (faqCat !== 'all' && f.category !== faqCat) return false;
      if (!q) return true;
      return (
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q)
      );
    });
  }, [activeFaqs, faqSearch, faqCat]);

  const totalUnreadTickets = useMemo(
    () => tickets.reduce((sum, t) => sum + (Number(t.unreadForUser) || 0), 0),
    [tickets]
  );

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const supportTelegramRaw = (appConfig.supportTelegram || '').trim();
  const supportTelegramHandle = supportTelegramRaw
    ? supportTelegramRaw.startsWith('http')
      ? supportTelegramRaw.replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '@')
      : supportTelegramRaw.startsWith('@')
        ? supportTelegramRaw
        : `@${supportTelegramRaw}`
    : '';
  const supportTelegramHref = normalizeExternalTelegramUrl(supportTelegramRaw);

  const hasSuggestedEscalation = useMemo(
    () => aiMessages.some((m) => m.role === 'assistant' && (m.needsAdmin || m.error)),
    [aiMessages]
  );
  const userTurnCount = useMemo(
    () => aiMessages.filter((m) => m.role === 'user').length,
    [aiMessages]
  );

  const copyTelegramId = async () => {
    if (!supportTelegramHandle) return;
    try {
      await navigator.clipboard.writeText(supportTelegramHandle);
      setCopiedTg(true);
      playSound('click');
      window.setTimeout(() => setCopiedTg(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const sendToAi = async (rawText: string) => {
    const text = rawText.trim().slice(0, 600);
    if (!text || aiBusy) return;

    playSound('click');
    const userEntry: AiChatEntry = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
    };
    const nextHistory = [...aiMessages, userEntry];
    setAiMessages(nextHistory);
    setAiInput('');
    setAiBusy(true);
    setEscalateBanner(null);

    const localAnswer = localSupportAnswer(text, appConfig.minWithdrawal ?? 50);
    if (localAnswer) {
      window.setTimeout(() => {
        playSound('invite');
        setAiMessages((prev) => [
          ...prev,
          { id: `a_${Date.now()}`, role: 'assistant', text: localAnswer },
        ]);
        setAiBusy(false);
      }, 350);
      return;
    }

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome' && !m.error)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 16000);
      let res: Response;
      try {
        res = await fetch(getApiUrl('/api/support/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: apiMessages,
            faqs: activeFaqs.slice(0, 15).map((f) => ({
              question: f.question,
              answer: f.answer,
            })),
            context: {
              playerName: profile.displayName,
              walletBalance: profile.walletBalance,
              minWithdrawal: appConfig.minWithdrawal ?? 50,
              coinsPerKillDefault: appConfig.coinsPerKillDefault ?? 1,
              supportTelegram: supportTelegramHandle,
            },
          }),
        });
      } finally {
        window.clearTimeout(timeoutId);
      }

      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        needsAdmin?: boolean;
        suggestedCategory?: SupportTicketCategory;
        suggestedSubject?: string;
        error?: string;
      };

      if (!res.ok || !data.reply) {
        setAiMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text:
              data.error ||
              'AI চ্যাটবট থেকে উত্তর পাওয়া যায়নি। নিচের বাটনে চাপ দিয়ে সরাসরি অ্যাডমিনের সাথে কানেক্ট করুন।',
            needsAdmin: true,
            suggestedCategory: 'other',
            suggestedSubject: text.slice(0, 80),
            error: true,
          },
        ]);
        return;
      }

      playSound('invite');
      setAiMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply || '',
          needsAdmin: Boolean(data.needsAdmin),
          suggestedCategory: data.suggestedCategory || 'other',
          suggestedSubject: data.suggestedSubject || text.slice(0, 80),
        },
      ]);
    } catch {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: 'ইন্টারনেট বা সার্ভার সংযোগে সমস্যা হয়েছে। দয়া করে নিচের বাটনে চাপ দিয়ে সরাসরি অ্যাডমিনের সাথে কানেক্ট করুন।',
          needsAdmin: true,
          suggestedCategory: 'other',
          suggestedSubject: text.slice(0, 80),
          error: true,
        },
      ]);
    } finally {
      setAiBusy(false);
    }
  };

  const handleEscalateToAdmin = async (
    customSubject?: string,
    customCategory?: SupportTicketCategory
  ) => {
    if (escalating || profile.isBlocked) return;
    setEscalating(true);
    setTicketFeedback(null);
    setEscalateBanner(null);

    try {
      const lastBotSuggest = [...aiMessages]
        .reverse()
        .find((m) => m.role === 'assistant' && (m.suggestedSubject || m.suggestedCategory));
      const userLines = aiMessages
        .filter((m) => m.role === 'user')
        .map((m) => m.text);
      const lastUserText = userLines[userLines.length - 1] || 'Player requested direct Admin support.';

      const subject = (
        customSubject ||
        lastBotSuggest?.suggestedSubject ||
        lastUserText.slice(0, 80) ||
        'Direct Admin Support Request'
      )
        .trim()
        .slice(0, 120);
      const category: SupportTicketCategory =
        customCategory || lastBotSuggest?.suggestedCategory || 'other';

      const summary = aiMessages
        .filter((m) => m.id !== 'welcome')
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'Player' : 'AI'}: ${m.text}`)
        .join('\n')
        .slice(0, 600);

      const openingMessage = userLines.length > 0
        ? `AI চ্যাট থেকে অ্যাডমিন কানেকশন:\n${userLines.slice(-3).join('\n')}`
        : 'আমি সরাসরি অ্যাডমিনের সাথে কথা বলতে চাই।';
      const cleanOpening = openingMessage.slice(0, 1000);

      const ticketId = generateSafeId('tkt');
      const msgId = generateSafeId('smsg');
      const batch = writeBatch(db);

      batch.set(doc(db, 'supportTickets', ticketId), {
        id: ticketId,
        uid: profile.uid,
        playerCode: profile.playerCode,
        displayName: profile.displayName.slice(0, 50),
        ...(profile.photoURL ? { photoURL: profile.photoURL.slice(0, 500) } : {}),
        subject,
        category,
        status: 'open',
        connectionState: 'waiting',
        assignedAdminUid: '',
        assignedAdminName: '',
        ...(summary ? { aiSummary: summary } : {}),
        lastMessage: cleanOpening.slice(0, 400),
        lastSenderRole: 'user',
        unreadForAdmin: 1,
        unreadForUser: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'supportTickets', ticketId, 'messages', msgId), {
        id: msgId,
        ticketId,
        senderUid: profile.uid,
        senderName: profile.displayName.slice(0, 50),
        senderRole: 'user',
        text: cleanOpening,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      playSound('success');

      setEscalateBanner(
        supportTelegramHandle
          ? `লাইভ অ্যাডমিন কানেক্ট রিকোয়েস্ট পাঠানো হয়েছে! অ্যাডমিন এক্সেপ্ট করা মাত্রই এখানে চ্যাট শুরু হবে। দ্রুত রিপ্লাই পেতে টেলিগ্রামে (${supportTelegramHandle}) মেসেজ দিতে পারেন।`
          : 'লাইভ অ্যাডমিন কানেক্ট রিকোয়েস্ট পাঠানো হয়েছে! সাপোর্ট অ্যাডমিন রিকোয়েস্ট এক্সেপ্ট করা মাত্রই এখানে আপনার ইনবক্স চালু হবে।'
      );
      setSelectedTicketId(ticketId);
      setTab('tickets');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.error('Support escalate failed:', msg);
      setTicketFeedback('অ্যাডমিনের সাথে কানেক্ট রিকোয়েস্ট পাঠানো যায়নি। ইন্টারনেট চেক করে আবার চেষ্টা করুন।');
      playSound('error');
    } finally {
      setEscalating(false);
    }
  };

  const handleCreateManualTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingTicket || profile.isBlocked) return;
    const cleanSubject = newSubject.trim().slice(0, 120);
    const cleanBody = newBody.trim().slice(0, 1000);
    if (cleanSubject.length < 3 || cleanBody.length < 3) {
      setTicketFeedback('অনুগ্রহ করে বিষয় ও সমস্যার বিবরণ সঠিকভাবে লিখুন।');
      return;
    }

    setCreatingTicket(true);
    setTicketFeedback(null);
    try {
      const ticketId = generateSafeId('tkt');
      const msgId = generateSafeId('smsg');
      const batch = writeBatch(db);

      batch.set(doc(db, 'supportTickets', ticketId), {
        id: ticketId,
        uid: profile.uid,
        playerCode: profile.playerCode,
        displayName: profile.displayName.slice(0, 50),
        ...(profile.photoURL ? { photoURL: profile.photoURL.slice(0, 500) } : {}),
        subject: cleanSubject,
        category: newCategory,
        status: 'open',
        connectionState: 'waiting',
        assignedAdminUid: '',
        assignedAdminName: '',
        lastMessage: cleanBody.slice(0, 400),
        lastSenderRole: 'user',
        unreadForAdmin: 1,
        unreadForUser: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'supportTickets', ticketId, 'messages', msgId), {
        id: msgId,
        ticketId,
        senderUid: profile.uid,
        senderName: profile.displayName.slice(0, 50),
        senderRole: 'user',
        text: cleanBody,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      playSound('success');
      setNewSubject('');
      setNewBody('');
      setShowNewTicketForm(false);
      setSelectedTicketId(ticketId);
    } catch (err) {
      setTicketFeedback('টিকেট তৈরি করা যায়নি।');
      handleFirestoreError(err, OperationType.WRITE, 'supportTickets');
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleSendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || replyBusy || profile.isBlocked) return;
    const text = replyText.trim().slice(0, 1000);
    if (!text) return;

    setReplyBusy(true);
    try {
      const msgId = generateSafeId('smsg');
      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', selectedTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: selectedTicket.id,
        senderUid: profile.uid,
        senderName: profile.displayName.slice(0, 50),
        senderRole: 'user',
        text,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'supportTickets', selectedTicket.id), {
        lastMessage: text.slice(0, 400),
        lastSenderRole: 'user',
        status: 'open',
        unreadForAdmin: increment(1),
        unreadForUser: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setReplyText('');
      playSound('click');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `supportTickets/${selectedTicket.id}`
      );
    } finally {
      setReplyBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Support Center & Live FAQ"
      onClick={onClose}
      className="fixed inset-0 z-[75] bg-slate-900/55 dark:bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl h-[90dvh] sm:h-[82vh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#091210] border border-slate-200 dark:border-emerald-500/30 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 shrink-0 bg-slate-50/80 dark:bg-[#060d0b]">
          <div className="flex items-center gap-3 min-w-0">
            {tab === 'tickets' && selectedTicket ? (
              <button
                type="button"
                onClick={() => setSelectedTicketId(null)}
                className="w-9 h-9 rounded-xl bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Back to ticket list"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-white flex items-center justify-center shadow-md shrink-0">
                <Headphones className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {tab === 'tickets' && selectedTicket
                  ? selectedTicket.subject
                  : 'Support Center & Live FAQ'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-emerald-200/70 truncate">
                {tab === 'tickets' && selectedTicket
                  ? `${SUPPORT_CATEGORY_LABELS[selectedTicket.category]} · Ticket #${selectedTicket.id.slice(-5).toUpperCase()}`
                  : 'AI অ্যাসিস্ট্যান্ট · ডিরেক্ট অ্যাডমিন টিকেট · লাইভ FAQ'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-white/80 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Close Support Center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-2 bg-slate-100/90 dark:bg-black/40 border-b border-slate-200 dark:border-white/10 shrink-0">
          {(
            [
              { id: 'ai', label: 'AI চ্যাট', icon: Bot },
              {
                id: 'tickets',
                label: 'টিকেট',
                icon: TicketCheck,
                badge: totalUnreadTickets,
              },
              { id: 'faq', label: 'লাইভ FAQ', icon: HelpCircle },
            ] as const
          ).map(({ id, label, icon: Icon, ...rest }) => {
            const active = tab === id;
            const badge = 'badge' in rest ? rest.badge : 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  if (id !== 'tickets') setSelectedTicketId(null);
                  playSound('click');
                }}
                className={`min-h-[38px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-emerald-100/75 hover:bg-white/70 dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
                {badge > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: AI SUPPORT CHATBOT */}
        {tab === 'ai' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/60 dark:bg-[#050b09]">
              {/* Fast Reply Telegram Strip (when configured) */}
              {supportTelegramHandle && (
                <div className="px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-400/25 flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <div className="font-bold text-sky-800 dark:text-sky-300">
                      দ্রুত রিপ্লাই টেলিগ্রাম আইডি: {supportTelegramHandle}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyTelegramId()}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-white/10 border border-sky-200 dark:border-sky-400/30 text-sky-700 dark:text-sky-200 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      {copiedTg ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedTg ? 'Copied' : 'Copy'}</span>
                    </button>
                    {supportTelegramHref && (
                      <a
                        href={supportTelegramHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-1 rounded-lg bg-sky-600 text-white font-semibold flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Starter Question Chips */}
              {aiMessages.length <= 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendToAi(prompt)}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-emerald-500/10 border border-slate-200 dark:border-emerald-400/25 text-[11px] font-semibold text-slate-700 dark:text-emerald-200 hover:border-emerald-400 transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              {aiMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1.5`}
                  >
                    <div
                      className={`max-w-[86%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                        isUser
                          ? 'bg-emerald-500 text-white rounded-br-md font-medium'
                          : msg.error
                            ? 'bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-400/35 text-rose-800 dark:text-rose-200 rounded-bl-md'
                            : 'bg-white dark:bg-[#0d1916] border border-slate-200 dark:border-emerald-500/20 text-slate-800 dark:text-emerald-50 rounded-bl-md'
                      }`}
                    >
                      {!isUser && (
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                          <Sparkles className="w-3 h-3" />
                          <span>AI Support Assistant</span>
                        </div>
                      )}
                      {msg.text}
                    </div>

                    {/* Escalation card right under AI reply when Admin handoff is recommended */}
                    {!isUser && msg.needsAdmin && (
                      <div className="w-full max-w-[92%] p-3 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/35 space-y-2.5 text-xs">
                        <div className="flex items-start gap-2">
                          <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                          <div className="text-[11px] text-amber-900 dark:text-amber-100 leading-relaxed">
                            এই সমস্যার জন্য সরাসরি অ্যাডমিনের সহায়তা প্রয়োজন। নিচের বাটনে চাপ দিলে আমি অটোমেটিক আপনার চ্যাট সারসংক্ষেপসহ অ্যাডমিনের কাছে টিকেট কানেক্ট করে দেবো।
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={escalating || profile.isBlocked}
                            onClick={() =>
                              void handleEscalateToAdmin(
                                msg.suggestedSubject,
                                msg.suggestedCategory
                              )
                            }
                            className="flex-1 min-w-[160px] min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 text-white font-extrabold text-xs hover:brightness-110 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {escalating ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Headphones className="w-4 h-4" />
                            )}
                            <span>
                              {escalating
                                ? 'কানেক্ট হচ্ছে...'
                                : 'অ্যাডমিনের সাথে কানেক্ট করুন'}
                            </span>
                          </button>

                          {supportTelegramHref && (
                            <a
                              href={supportTelegramHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Telegram ({supportTelegramHandle})</span>
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {aiBusy && (
                <div className="flex items-start">
                  <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-white dark:bg-[#0d1916] border border-slate-200 dark:border-emerald-500/20 text-xs text-slate-600 dark:text-emerald-200 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                    <span>AI উত্তর তৈরি করছে...</span>
                  </div>
                </div>
              )}

              <div ref={aiBottomRef} />
            </div>

            {ticketFeedback && (
              <div className="mx-3 mb-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-400/40 text-[11px] text-rose-700 dark:text-rose-200 shrink-0">
                {ticketFeedback}
              </div>
            )}

            {/* Subtle persistent handoff bar once conversation starts */}
            {(userTurnCount >= 1 || hasSuggestedEscalation) && (
              <div className="px-3 py-2 border-t border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-[#07110e] flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-medium text-slate-600 dark:text-emerald-100/80 truncate">
                  সমাধান হয়নি? সরাসরি অ্যাডমিন সাপোর্ট নিন
                </span>
                <button
                  type="button"
                  disabled={escalating || profile.isBlocked}
                  onClick={() => void handleEscalateToAdmin()}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-500/20 border border-slate-900 dark:border-emerald-400/45 text-white dark:text-emerald-200 text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {escalating ? 'কানেক্ট হচ্ছে...' : 'Connect Admin'}
                </button>
              </div>
            )}

            {/* AI Chat Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendToAi(aiInput);
              }}
              className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#060d0b] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                maxLength={600}
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="আপনার সমস্যা লিখুন..."
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#040807] border border-slate-200 dark:border-emerald-500/25 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={aiBusy || !aiInput.trim()}
                className="w-11 h-11 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-sm hover:brightness-110 transition-all cursor-pointer disabled:opacity-45 shrink-0"
                aria-label="Send message to AI"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* TAB 2: SUPPORT TICKETS (DIRECT ADMIN CHAT) */}
        {tab === 'tickets' && (
          <div className="flex-1 min-h-0 flex flex-col">
            {escalateBanner && (
              <div className="mx-3 mt-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/35 text-[11px] text-emerald-900 dark:text-emerald-100 space-y-2 shrink-0">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{escalateBanner}</span>
                </div>
                {supportTelegramHandle && (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <span className="font-bold">Telegram: {supportTelegramHandle}</span>
                    <button
                      type="button"
                      onClick={() => void copyTelegramId()}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-white/10 border border-emerald-300 dark:border-emerald-400/30 font-semibold cursor-pointer"
                    >
                      {copiedTg ? 'Copied!' : 'Copy ID'}
                    </button>
                    {supportTelegramHref && (
                      <a
                        href={supportTelegramHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-0.5 rounded-md bg-sky-600 text-white font-semibold"
                      >
                        Open Telegram
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {ticketFeedback && (
              <div className="mx-3 mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/55 border border-rose-200 dark:border-rose-400/35 text-[11px] text-rose-700 dark:text-rose-200 shrink-0">
                {ticketFeedback}
              </div>
            )}

            {!selectedTicket ? (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/60 dark:bg-[#050b09]">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-emerald-100">
                    আপনার সাপোর্ট টিকেট ({tickets.length})
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewTicketForm((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showNewTicketForm ? 'বাতিল' : 'নতুন টিকেট'}</span>
                  </button>
                </div>

                {showNewTicketForm && (
                  <form
                    onSubmit={handleCreateManualTicket}
                    className="p-3.5 rounded-2xl bg-white dark:bg-[#0d1916] border border-slate-200 dark:border-emerald-500/25 space-y-2.5"
                  >
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as SupportTicketCategory)}
                      className="w-full min-h-[40px] px-3 rounded-xl border text-xs"
                    >
                      {Object.entries(SUPPORT_CATEGORY_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      placeholder="বিষয় (যেমন: bKash ডিপোজিট পেন্ডিং)"
                      className="w-full min-h-[40px] px-3 rounded-xl border text-xs"
                    />
                    <textarea
                      rows={3}
                      required
                      maxLength={1000}
                      value={newBody}
                      onChange={(e) => setNewBody(e.target.value)}
                      placeholder="আপনার সমস্যার বিস্তারিত লিখুন..."
                      className="w-full px-3 py-2 rounded-xl border text-xs resize-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingTicket || profile.isBlocked}
                      className="w-full min-h-[42px] rounded-xl bg-emerald-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {creatingTicket ? 'পাঠানো হচ্ছে...' : 'টিকেট সাবমিট করুন'}
                    </button>
                  </form>
                )}

                {tickets.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-white dark:bg-[#0d1916] border border-slate-200 dark:border-white/10 text-center space-y-2">
                    <MessageSquare className="w-8 h-8 mx-auto text-slate-400 dark:text-emerald-300/60" />
                    <div className="text-xs font-bold text-slate-700 dark:text-white">
                      কোনো সাপোর্ট টিকেট নেই
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-emerald-200/70 leading-relaxed">
                      আগে AI চ্যাটে আপনার সমস্যা জিজ্ঞেস করুন অথবা সরাসরি "নতুন টিকেট" খুলুন।
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {tickets.map((t) => {
                      const sm = statusMeta(t.status);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSelectedTicketId(t.id);
                            setEscalateBanner(null);
                          }}
                          className="w-full text-left p-3.5 rounded-2xl bg-white dark:bg-[#0d1916] border border-slate-200 dark:border-white/10 hover:border-emerald-400 transition-colors space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {t.subject}
                            </div>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${sm.cls}`}
                            >
                              {sm.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-emerald-100/70 line-clamp-1">
                            {t.lastSenderRole === 'admin' ? 'Admin: ' : 'You: '}
                            {t.lastMessage}
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-emerald-200/50">
                            <span>{SUPPORT_CATEGORY_LABELS[t.category]}</span>
                            <div className="flex items-center gap-2">
                              {t.unreadForUser > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-bold tabular-nums">
                                  {t.unreadForUser} new
                                </span>
                              )}
                              <span>{formatShortTime(t.updatedAt)}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {supportTelegramHandle && (
                  <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-400/25 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-bold text-sky-900 dark:text-sky-200">
                        Fast Reply via Telegram
                      </div>
                      <div className="text-sky-700 dark:text-sky-300 truncate">
                        {supportTelegramHandle}
                      </div>
                    </div>
                    {supportTelegramHref && (
                      <a
                        href={supportTelegramHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-sky-600 text-white font-bold shrink-0"
                      >
                        Message
                      </a>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/60 dark:bg-[#050b09]">
                  {selectedTicket.connectionState === 'connected' && selectedTicket.assignedAdminName ? (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/35 flex items-center gap-2 text-[11px] text-emerald-800 dark:text-emerald-200 font-bold">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                      <span>
                        কানেক্টেড: সাপোর্ট অ্যাডমিন {selectedTicket.assignedAdminName} আপনার সাথে আছেন
                      </span>
                    </div>
                  ) : selectedTicket.status !== 'closed' && selectedTicket.status !== 'resolved' ? (
                    <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/35 flex items-center gap-2 text-[11px] text-amber-800 dark:text-amber-200 font-semibold">
                      <Clock className="w-3.5 h-3.5 shrink-0 animate-pulse" />
                      <span>
                        অ্যাডমিনের কাছে রিকোয়েস্ট পাঠানো হয়েছে — এক্সেপ্ট করা মাত্রই এখানে রিপ্লাই পাবেন
                      </span>
                    </div>
                  ) : null}

                  {supportTelegramHandle && (
                    <div className="px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-400/25 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-sky-800 dark:text-sky-200 font-semibold truncate">
                        দ্রুত রিপ্লাই: Telegram {supportTelegramHandle}
                      </span>
                      {supportTelegramHref && (
                        <a
                          href={supportTelegramHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-700 dark:text-sky-300 font-bold underline shrink-0"
                        >
                          Open
                        </a>
                      )}
                    </div>
                  )}

                  {ticketMessages.map((m) => {
                    if (m.senderRole === 'system') {
                      return (
                        <div key={m.id} className="flex justify-center py-1">
                          <div className="px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 border border-emerald-300 dark:border-emerald-400/40 text-[10px] font-bold text-emerald-900 dark:text-emerald-200 text-center max-w-[92%]">
                            {m.text}
                          </div>
                        </div>
                      );
                    }
                    const isMine = m.senderRole === 'user';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                            isMine
                              ? 'bg-emerald-500 text-white rounded-br-md'
                              : 'bg-white dark:bg-[#0e1b18] border border-sky-200 dark:border-sky-400/35 text-slate-900 dark:text-white rounded-bl-md'
                          }`}
                        >
                          {!isMine && (
                            <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300 mb-0.5 flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              <span>{m.senderName || 'Support Admin'}</span>
                            </div>
                          )}
                          {m.text}
                        </div>
                        <span className="text-[9px] text-slate-400 dark:text-white/45 mt-1 px-1">
                          {formatShortTime(m.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                  <div ref={ticketBottomRef} />
                </div>

                <form
                  onSubmit={handleSendTicketReply}
                  className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#060d0b] flex items-center gap-2 shrink-0"
                >
                  <input
                    type="text"
                    maxLength={1000}
                    disabled={selectedTicket.status === 'closed' || profile.isBlocked}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      selectedTicket.status === 'closed'
                        ? 'এই টিকেটটি বন্ধ করা হয়েছে'
                        : 'অ্যাডমিনকে মেসেজ লিখুন...'
                    }
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#040807] border border-slate-200 dark:border-emerald-500/25 text-xs focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={
                      replyBusy ||
                      !replyText.trim() ||
                      selectedTicket.status === 'closed' ||
                      profile.isBlocked
                    }
                    className="w-11 h-11 rounded-xl bg-emerald-500 text-white flex items-center justify-center cursor-pointer disabled:opacity-45 shrink-0"
                    aria-label="Send ticket reply"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        )}

        {/* TAB 3: LIVE FAQ */}
        {tab === 'faq' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/60 dark:bg-[#050b09]">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearch}
                onChange={(e) => setFaqSearch(e.target.value)}
                placeholder="প্রশ্ন খুঁজুন (যেমন: ডিপোজিট, উইথড্র, রুম)..."
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(['all', 'deposit', 'withdraw', 'match', 'account', 'general'] as const).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFaqCat(cat)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                      faqCat === cat
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-emerald-100/75'
                    }`}
                  >
                    {cat === 'all' ? 'All' : FAQ_CATEGORY_LABELS[cat]}
                  </button>
                )
              )}
            </div>

            <div className="space-y-2">
              {filteredFaqs.map((faq) => {
                const isOpen = expandedFaqId === faq.id;
                return (
                  <div
                    key={faq.id}
                    className="rounded-2xl bg-white dark:bg-[#0d1916] border border-slate-200 dark:border-white/10 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedFaqId(isOpen ? null : faq.id)}
                      className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                        {faq.question}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180 text-emerald-500' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-3.5 pb-3.5 pt-0 text-xs text-slate-600 dark:text-emerald-100/80 leading-relaxed border-t border-slate-100 dark:border-white/5 pt-2.5">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredFaqs.length === 0 && (
                <div className="p-5 text-center text-xs text-slate-500 dark:text-emerald-200/70">
                  কোনো FAQ পাওয়া যায়নি। AI চ্যাটে আপনার প্রশ্নটি জিজ্ঞেস করুন!
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-400/30 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-emerald-900 dark:text-emerald-100">
                আপনার প্রশ্নের উত্তর পাননি?
              </div>
              <button
                type="button"
                onClick={() => setTab('ai')}
                className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>AI চ্যাটবটে জিজ্ঞেস করুন</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
