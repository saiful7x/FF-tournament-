import { useEffect, useRef } from 'react';
import { doc, writeBatch } from 'firebase/firestore';
import { Bell, BellRing, CheckCheck, Smartphone, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { PhoneNotifPermission } from '../lib/notifications';
import { NotificationItem } from '../lib/types';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  currentUid: string;
  readBroadcastIds: string[];
  onMarkAllBroadcastsRead: (ids: string[]) => void;
  phonePermission: PhoneNotifPermission;
  onRequestPhonePermission: () => void;
  onOpenMatch?: (tournamentId: string) => void;
}

export function NotificationsDrawer({
  open,
  onClose,
  notifications,
  currentUid,
  readBroadcastIds,
  onMarkAllBroadcastsRead,
  phonePermission,
  onRequestPhonePermission,
  onOpenMatch,
}: NotificationsDrawerProps) {
  const markingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open) {
      markingIdsRef.current.clear();
      return;
    }

    const unreadBroadcastIds = notifications
      .filter((n) => n.targetUid === 'all' && !readBroadcastIds.includes(n.id))
      .map((n) => n.id);
    if (unreadBroadcastIds.length > 0) {
      onMarkAllBroadcastsRead(unreadBroadcastIds);
    }

    const unreadPersonal = notifications.filter(
      (n) => n.targetUid === currentUid && !n.isRead && !markingIdsRef.current.has(n.id)
    );
    if (unreadPersonal.length === 0) return;

    const batch = writeBatch(db);
    for (const item of unreadPersonal) {
      markingIdsRef.current.add(item.id);
      batch.update(doc(db, 'notifications', item.id), { isRead: true });
    }
    batch.commit().catch((err) => {
      for (const item of unreadPersonal) {
        markingIdsRef.current.delete(item.id);
      }
      handleFirestoreError(err, OperationType.UPDATE, 'notifications/batch-read');
    });
  }, [open, notifications, currentUid, readBroadcastIds, onMarkAllBroadcastsRead]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-md glass-panel border-l border-emerald-500/25 h-full flex flex-col">
        <div className="px-5 py-4 border-b border-emerald-500/20 flex items-center justify-between bg-[#040807]/85">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Bell className="w-4 h-4 text-emerald-400" />
            <span>Real-Time Alerts</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-emerald-200/70 hover:text-white hover:bg-emerald-500/15 cursor-pointer"
            aria-label="Close notifications"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Phone Notification Permission Banner */}
        <div className="px-4 py-3 border-b border-emerald-500/15 bg-black/40">
          {phonePermission === 'granted' ? (
            <div className="flex items-center justify-between gap-2 text-xs text-emerald-300">
              <span className="inline-flex items-center gap-2 font-medium">
                <BellRing className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Phone Push Notifications: Active</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-[10px] font-bold">
                ON
              </span>
            </div>
          ) : phonePermission === 'denied' ? (
            <div className="text-[11px] text-amber-200/85 flex items-center gap-2 leading-snug">
              <Smartphone className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Phone notifications are blocked in device/browser settings. Enable them to receive Room ID &amp; Prize alerts on your phone.
              </span>
            </div>
          ) : phonePermission === 'prompt' ? (
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-emerald-100/85 leading-snug">
                ফোনে সরাসরি ম্যাচ ও প্রাইজ নোটিফিকেশন পেতে অনুমতি দিন।
              </span>
              <button
                type="button"
                onClick={onRequestPhonePermission}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500 text-[#040807] font-bold text-[11px] hover:bg-emerald-400 shrink-0 cursor-pointer"
              >
                Enable
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-emerald-200/65">
              No tournament or wallet alerts yet.
            </div>
          ) : (
            notifications.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border glass-subpanel text-xs space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{item.title}</span>
                  <span className="text-[11px] text-emerald-200/60 capitalize inline-flex items-center gap-1 shrink-0">
                    <CheckCheck className="w-3 h-3 text-emerald-400/80" />
                    <span>{item.category}</span>
                  </span>
                </div>
                <p className="text-emerald-100/80 leading-relaxed">{item.body}</p>
                {item.tournamentId && onOpenMatch && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMatch(item.tournamentId!);
                    }}
                    className="mt-1 min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500 text-[#040807] text-[11px] font-extrabold hover:bg-emerald-400 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <span>Open Match &amp; Join</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

