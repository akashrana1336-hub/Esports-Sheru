import { db } from '../lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';

export function isPushNotificationEnabledByUser(): boolean {
  try {
    return localStorage.getItem('sheru_esports_push_notifications') !== 'false';
  } catch {
    return true;
  }
}

export function getMobileNotificationPermissionStatus(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function openExternalSafely(url: string): void {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) return;
  if (
    cleanUrl.startsWith('http://') ||
    cleanUrl.startsWith('https://') ||
    cleanUrl.startsWith('mailto:') ||
    cleanUrl.startsWith('tel:') ||
    cleanUrl.startsWith('upi://')
  ) {
    const popup = window.open(cleanUrl, '_blank', 'noopener,noreferrer');
    if (!popup) {
      window.location.href = cleanUrl;
    }
  }
}

// Register or retrieve Service Worker for Mobile & Desktop Push Notifications
export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) {
      return existing;
    }
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (readyReg) {
      return readyReg;
    }
    const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js';
    const registration = await navigator.serviceWorker.register(swUrl, {
      scope: '/',
    });
    return registration;
  } catch (err) {
    console.warn('Service Worker registration failed:', err);
    return null;
  }
}

// Request Web / PWA Notification Permission & Sync Flag with Firestore
export async function requestMobileNotificationPermission(userId?: string): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }

  try {
    const permission = await Notification.requestPermission();

    if (permission === 'granted') {
      await registerNotificationServiceWorker();

      if (userId) {
        await updateDoc(doc(db, 'users', userId), {
          fcmEnabled: true,
          notificationsEnabled: true,
        }).catch(() => {});
      }

      triggerMobileStatusBarNotification(
        'Notifications Enabled!',
        'You will now receive instant deposit, withdrawal, Room ID, match result & reward alerts.',
        { tag: 'welcome-notification' }
      );
    } else if (userId && permission === 'denied') {
      await updateDoc(doc(db, 'users', userId), {
        notificationsEnabled: false,
      }).catch(() => {});
    }

    return permission;
  } catch (err) {
    console.error('Error requesting notification permission:', err);
    return 'denied';
  }
}

export interface MobileNotificationOptions {
  tag?: string;
  targetMatchId?: string;
  actionPage?: string;
  icon?: string;
  badge?: string;
  data?: Record<string, unknown>;
}

// Trigger Browser / PWA Status Bar Notification
export async function triggerMobileStatusBarNotification(
  title: string,
  body: string,
  options: MobileNotificationOptions = {}
) {
  if (typeof window === 'undefined' || !isPushNotificationEnabledByUser()) {
    return;
  }

  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return;
  }

  const notifData = {
    url: window.location.origin,
    targetMatchId: options.targetMatchId,
    actionPage: options.actionPage,
    ...(options.data || {}),
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: options.icon || '/app-icon-512.png',
          badge: options.badge || '/app-icon-512.png',
          vibrate: [250, 100, 250, 100, 250],
          tag: options.tag || `sheru-esports-${Date.now()}`,
          renotify: true,
          data: notifData,
        } as NotificationOptions);
        return;
      }
    }

    new Notification(title, {
      body,
      icon: options.icon || '/app-icon-512.png',
      tag: options.tag || `sheru-esports-${Date.now()}`,
    });
  } catch (err) {
    console.warn('Web status bar notification trigger failed:', err);
  }
}
