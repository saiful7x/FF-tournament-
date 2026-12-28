import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  ChevronRight,
  Gamepad2,
  Lock,
  Send,
  Trophy,
  User as UserIcon,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import { db } from '../lib/firebase';
import {
  formatLastSeen,
  FriendInvite,
  isPlayerOnline,
  toTimestampMs,
  UserProfile,
} from '../lib/types';

interface FriendInboxModalProps {
  friend: UserProfile | null;
  currentUid: string;
  invites: FriendInvite[];
  onClose: () => void;
  onViewProfile: (player: UserProfile) => void;
  onOpenMatch: (tournamentId: string) => void;
}

function formatMessageTime(ts: unknown): string {
  const ms = toTimestampMs(ts);
  if (!ms) return 'Just now';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return timeStr;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${timeStr}`;
}

export function FriendInboxModal({
  friend,
  currentUid,
  invites,
  onClose,
  onViewProfile,
  onOpenMatch,
}: FriendInboxModalProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(Boolean(friend), onClose, 70);

  useEffect(() => {
    setImgFailed(false);
  }, [friend?.uid, friend?.photoURL]);

  useEffect(() => {
    if (!friend) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [friend]);

  const conversation = useMemo(() => {
    if (!friend) return [];
    return invites
      .filter(
        (inv) =>
          (inv.fromUid === friend.uid && inv.toUid === currentUid) ||
          (inv.fromUid === currentUid && inv.toUid === friend.uid)
      )
      .sort((a, b) => toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt));
  }, [friend, invites, currentUid]);

  // Mark incoming unread invites from this friend as read when Inbox is open
  useEffect(() => {
    if (!friend) return;
    const unread = conversation.filter(
      (inv) => inv.toUid === currentUid && inv.fromUid === friend.uid && !inv.isRead
    );
    if (unread.length === 0) return;

    const batch = writeBatch(db);
    unread.slice(0, 40).forEach((inv) => {
      batch.update(doc(db, 'friendInvites', inv.id), { isRead: true });
    });
    batch.commit().catch(() => {});
  }, [friend, conversation, currentUid]);

  useEffect(() => {
    if (!friend) return;
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [friend, conversation.length]);

  if (!friend || typeof document === 'undefined') return null;

  const online = isPlayerOnline(friend.lastActiveAt, nowMs);
  const statusText = formatLastSeen(friend.lastActiveAt, nowMs);

  return createPortal(
    <div className="fixed inset-0 z-[82] bg-[#040807] flex flex-col">
      {/* Messenger / WhatsApp-style Top Header */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)] bg-[#091210]/95 border-b border-emerald-500/25 backdrop-blur-xl">
        <div className="max-w-2xl mx-auto px-3 h-16 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to Friends"
            className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-emerald-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Clickable Profile Header */}
          <button
            type="button"
            onClick={() => onViewProfile(friend)}
            className="flex-1 min-w-0 flex items-center gap-3 px-2 py-1.5 rounded-xl hover:bg-white/5 transition-colors text-left cursor-pointer"
          >
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-full overflow-hidden bg-[#101a16] border border-emerald-500/40 flex items-center justify-center">
                {friend.photoURL && !imgFailed ? (
                  <img
                    src={friend.photoURL}
                    alt={friend.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-5 h-5 text-emerald-400/80" />
                )}
              </div>
              <span
                className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#091210] ${
                  online ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-slate-500'
                }`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-white truncate">
                {friend.displayName}
              </div>
              <div
                className={`text-[11px] font-semibold truncate ${
                  online ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                {statusText}
              </div>
            </div>

            <span className="text-[10px] font-bold text-emerald-300/80 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 shrink-0 hidden sm:inline-flex items-center gap-1">
              <span>Profile</span>
              <ChevronRight className="w-3 h-3" />
            </span>
          </button>
        </div>
      </header>

      {/* Messages Area (Match Invites Only) */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-5 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.08),transparent_60%)]">
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="flex justify-center">
            <div className="px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 text-[11px] text-emerald-200/70 inline-flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>Match invites inbox · Direct chat is disabled</span>
            </div>
          </div>

          {conversation.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
                <Gamepad2 className="w-7 h-7" />
              </div>
              <div className="text-sm font-extrabold text-white">
                এখনো কোনো Match Invite নেই
              </div>
              <p className="text-xs text-emerald-200/65 max-w-xs mx-auto leading-relaxed">
                ম্যাচে জয়েন করে {friend.displayName}-কে ইনভাইট পাঠালে বা সে আপনাকে ইনভাইট পাঠালে এখানে দেখাবে।
              </p>
            </div>
          ) : (
            conversation.map((inv) => {
              const isSent = inv.fromUid === currentUid;
              return (
                <div
                  key={inv.id}
                  className={`flex ${isSent ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`w-full max-w-[85%] sm:max-w-sm rounded-2xl border p-3.5 space-y-2.5 shadow-xl ${
                      isSent
                        ? 'bg-emerald-950/70 border-emerald-500/40 rounded-br-md'
                        : 'bg-[#0c1714]/95 border-cyan-500/35 rounded-bl-md'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          isSent ? 'text-emerald-300' : 'text-cyan-300'
                        }`}
                      >
                        <Gamepad2 className="w-3.5 h-3.5" />
                        <span>{isSent ? 'You sent a match invite' : 'Match Invite'}</span>
                      </span>
                      <span className="text-emerald-200/55 normal-case font-medium tabular-nums">
                        {formatMessageTime(inv.createdAt)}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-2">
                      <div className="text-sm font-extrabold text-white leading-snug">
                        {inv.tournamentTitle}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
                        <span className="text-emerald-200/80">
                          Entry:{' '}
                          <span className="font-bold text-white">৳{inv.entryFee}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                          <Trophy className="w-3 h-3" />
                          <span>Prize ৳{inv.prizePool}</span>
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMatch(inv.tournamentId);
                      }}
                      className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        isSent
                          ? 'bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30'
                          : 'bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#040807] hover:brightness-110 shadow-[0_6px_18px_rgba(16,185,129,0.3)]'
                      }`}
                    >
                      <span>{isSent ? 'View Match' : 'Open Match & Join'}</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
          <div ref={scrollEndRef} />
        </div>
      </main>

      {/* Bottom Composer — Strictly Disabled (No 1-on-1 Chatting) */}
      <footer className="shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 px-3 bg-[#091210]/95 border-t border-emerald-500/20">
        <div className="max-w-2xl mx-auto flex items-center gap-2">
          <div className="flex-1 flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-black/50 border border-white/10 opacity-65">
            <Lock className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              disabled
              readOnly
              value=""
              placeholder="Messaging disabled — Match invites only"
              className="w-full bg-transparent text-xs text-slate-400 placeholder:text-slate-400 cursor-not-allowed focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled
            aria-label="Send message disabled"
            title="Messaging is disabled"
            className="min-h-[42px] min-w-[42px] rounded-2xl bg-white/5 border border-white/10 text-slate-500 flex items-center justify-center cursor-not-allowed shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </div>,
    document.body
  );
}
