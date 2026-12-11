import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export type PhoneNotifPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

const ANDROID_CHANNEL_ID = 'ffops_alerts';
let channelInitialized = false;

function hashNotificationId(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) % 2147483000;
  return positive > 0 ? positive : Math.floor(Date.now() % 1000000) + 1;
}

async function ensureNativeChannel(): Promise<void> {
  if (!Capacitor.isNativePlatform() || channelInitialized) return;
  try {
    await LocalNotifications.createChannel({
      id: ANDROID_CHANNEL_ID,
      name: 'FF-OPS Arena Alerts',
      description: 'Match Room ID, Tournament Start, Refund & Wallet Notifications',
      importance: 5,
      visibility: 1,
      sound: 'default',
      vibration: true,
    });
    channelInitialized = true;
  } catch {
    // Channel creation can fail on older Android versions (<8.0), safe to ignore
  }
}

export async function checkPhoneNotificationPermission(): Promise<PhoneNotifPermission> {
  try {
    if (Capacitor.isNativePlatform()) {
      const status = await LocalNotifications.checkPermissions();
      if (status.display === 'granted') return 'granted';
      if (status.display === 'denied') return 'denied';
      return 'prompt';
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

export async function requestPhoneNotificationPermission(): Promise<PhoneNotifPermission> {
  try {
    if (Capacitor.isNativePlatform()) {
      await ensureNativeChannel();
      const status = await LocalNotifications.requestPermissions();
      if (status.display === 'granted') return 'granted';
      if (status.display === 'denied') return 'denied';
      return 'prompt';
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') return 'granted';
    if (perm === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'denied';
  }
}

export async function dispatchPhoneNotification(payload: {
  id: string;
  title: string;
  body: string;
}): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const status = await LocalNotifications.checkPermissions();
      if (status.display !== 'granted') return false;
      await ensureNativeChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: hashNotificationId(payload.id),
            title: payload.title,
            body: payload.body,
            largeBody: payload.body,
            channelId: ANDROID_CHANNEL_ID,
            smallIcon: 'ic_stat_ffops',
            largeIcon: 'ffops_logo',
            iconColor: '#06B6D4',
            autoCancel: true,
          },
        ],
      });
      return true;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      return false;
    }
    if (Notification.permission !== 'granted') return false;

    const options: NotificationOptions = {
      body: payload.body,
      icon: './app-logo.png',
      badge: './ic_stat_ffops.png',
      tag: payload.id,
    };

    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(payload.title, options);
          return true;
        }
      } catch {
        // Fallback to window Notification below
      }
    }

    new Notification(payload.title, options);
    return true;
  } catch {
    return false;
  }
}
