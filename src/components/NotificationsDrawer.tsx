import { doc, updateDoc } from 'firebase/firestore';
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
  onMarkBroadcastRead: (id: string) => void;
  phonePermission: PhoneNotifPermission;
  onRequestPhonePermission: () => void;
}

export function NotificationsDrawer({
  open,
  onClose,
  notifications,
  currentUid,
  readBroadcastIds,
  onMarkBroadcastRead,
  phonePermission,
  onRequestPhonePermission,
}: NotificationsDrawerProps) {
  if (!open) return null;

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.targetUid === 'all') {
      onMarkBroadcastRead(item.id);
      return;
    }
    if (item.targetUid === currentUid && !item.isRead) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), { isRead: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notifications/${item.id}`);
      }
    }
  };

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
            notifications.map((item) => {
              const isUnread =
                item.targetUid === 'all'
                  ? !readBroadcastIds.includes(item.id)
                  : !item.isRead;
              return (
                <div
                  key={item.id}
                  onClick={() => handleMarkRead(item)}
                  className={`p-4 rounded-xl border text-xs space-y-1.5 cursor-pointer transition-colors ${
                    isUnread
                      ? 'bg-emerald-500/15 border-emerald-400/50'
                      : 'glass-subpanel'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{item.title}</span>
                    <span className="text-[11px] text-emerald-200/60 capitalize">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-emerald-100/80 leading-relaxed">{item.body}</p>
                  {isUnread && (
                    <div className="pt-1 flex items-center gap-1 text-[11px] text-emerald-400">
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Click to mark as read</span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
