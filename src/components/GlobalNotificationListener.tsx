import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bell,
  X,
  Key,
  Trophy,
  Gift,
  ShieldCheck,
  Wallet,
  ChevronRight,
  Smartphone,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { doc, updateDoc, arrayUnion } from 'firebase/firestore';
import { Page, AppNotification, User } from '../types';
import SafeImage from './SafeImage';
import {
  registerNotificationServiceWorker,
  requestMobileNotificationPermission,
  triggerMobileStatusBarNotification,
  getMobileNotificationPermissionStatus,
  isPushNotificationEnabledByUser,
} from '../utils/mobileNotificationHelper';
import {
  subscribeUserNotifications,
  getNotificationTimestampMs,
} from '../utils/notificationService';

interface GlobalNotificationListenerProps {
  user?: User | null;
  joinedMatchIds?: string[];
  onPageChange: (page: Page, id?: string) => void;
  onOpenNotificationsModal?: () => void;
}

const getSeenStorageKey = (uid: string) => `sheru_seen_notif_ids_${uid}`;

const loadSeenNotifIds = (uid: string): Set<string> => {
  try {
    const raw = localStorage.getItem(getSeenStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === 'string'));
    }
  } catch {
    // ignore storage read error
  }
  return new Set();
};

const persistSeenNotifIds = (uid: string, set: Set<string>) => {
  try {
    const list = Array.from(set).slice(-250);
    localStorage.setItem(getSeenStorageKey(uid), JSON.stringify(list));
  } catch {
    // ignore storage write error
  }
};

export default function GlobalNotificationListener({
  user,
  joinedMatchIds = [],
  onPageChange,
  onOpenNotificationsModal,
}: GlobalNotificationListenerProps) {
  const [activePopup, setActivePopup] = useState<AppNotification | null>(null);
  const [showPermissionBanner, setShowPermissionBanner] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);

  const seenNotifIds = useRef<Set<string>>(new Set());
  const listenerStartMsRef = useRef<number>(Date.now());
  const audioContextRef = useRef<AudioContext | null>(null);
  const popupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const joinedMatchIdsKey = joinedMatchIds.slice().sort().join(',');

  // Initialize Service Worker & check Web/PWA notification permission on mount
  useEffect(() => {
    registerNotificationServiceWorker();

    if (typeof window === 'undefined') return;
    let dismissed: string | null = null;
    try {
      dismissed = sessionStorage.getItem('kg_notif_banner_dismissed');
    } catch {
      dismissed = null;
    }
    if (dismissed) return;

    if (getMobileNotificationPermissionStatus() === 'default') {
      const timer = setTimeout(() => {
        setShowPermissionBanner(true);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, []);

  // Listen for navigation requests coming from Service Worker notification clicks
  useEffect(() => {
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'NAVIGATE_FROM_NOTIFICATION') {
        if (event.data.actionPage) {
          onPageChange(event.data.actionPage as Page, event.data.targetMatchId);
        } else if (onOpenNotificationsModal) {
          onOpenNotificationsModal();
        }
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
      return () => {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      };
    }
  }, [onPageChange, onOpenNotificationsModal]);

  // Gentle audio chime
  const playAlertSound = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioCtx();
      }
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.35);
    } catch {
      // Ignore audio restriction
    }
  };

  // Sync browser/PWA notification permission status to Firestore user document
  useEffect(() => {
    if (!user?.id) return;

    const grantedInBrowser = getMobileNotificationPermissionStatus() === 'granted';
    if (grantedInBrowser && (!user.fcmEnabled || !user.notificationsEnabled)) {
      updateDoc(doc(db, 'users', user.id), {
        fcmEnabled: true,
        notificationsEnabled: true,
      }).catch(() => {});
    }
  }, [user?.id, user?.fcmEnabled, user?.notificationsEnabled]);

  // Reset per-user dedupe baseline when logged-in user changes
  useEffect(() => {
    if (!user?.id) {
      seenNotifIds.current = new Set();
      return;
    }
    seenNotifIds.current = loadSeenNotifIds(user.id);
    listenerStartMsRef.current = Date.now();
  }, [user?.id]);

  // Real-time targeted listener for personal + broadcast + joined-match notifications
  useEffect(() => {
    if (!user?.id) return;
    const currentUserId = user.id;
    let firstSeeded = false;

    const unsub = subscribeUserNotifications(currentUserId, joinedMatchIds, (event) => {
      if (!firstSeeded && event.items.length > 0 && event.addedItems.length === 0) {
        event.items.forEach((item) => {
          if (!item.id) return;
          const tsMs = getNotificationTimestampMs(item);
          // Mark older items seen on initial hydration, while still surfacing brand-new (<15s) unseen alerts
          if (tsMs === 0 || tsMs < listenerStartMsRef.current - 15_000) {
            seenNotifIds.current.add(item.id);
          }
        });
        persistSeenNotifIds(currentUserId, seenNotifIds.current);
        firstSeeded = true;
      }

      const candidates = event.addedItems.length > 0
        ? event.addedItems
        : event.items.filter((item) => {
            if (!item.id || seenNotifIds.current.has(item.id)) return false;
            const tsMs = getNotificationTimestampMs(item);
            return tsMs >= listenerStartMsRef.current - 15_000;
          });

      for (const data of candidates) {
        const notifId = data.id;
        if (!notifId || seenNotifIds.current.has(notifId)) continue;

        seenNotifIds.current.add(notifId);
        persistSeenNotifIds(currentUserId, seenNotifIds.current);

        if (data.readBy?.includes(currentUserId)) continue;

        const notifTsMs = getNotificationTimestampMs(data);
        if (notifTsMs > 0 && notifTsMs < listenerStartMsRef.current - 30_000) {
          continue;
        }
        if (notifTsMs === 0 && event.fromCache) {
          continue;
        }
        if (!isPushNotificationEnabledByUser()) continue;

        setActivePopup(data);
        playAlertSound();

        triggerMobileStatusBarNotification(data.title, data.message, {
          tag: data.id || 'sheru-esports-alert',
          targetMatchId: data.targetMatchId,
          actionPage: data.actionPage,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
        });

        if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
        popupTimerRef.current = setTimeout(() => {
          setActivePopup((curr) => (curr?.id === notifId ? null : curr));
        }, 6500);
      }
    });

    return () => {
      unsub();
      if (popupTimerRef.current) {
        clearTimeout(popupTimerRef.current);
        popupTimerRef.current = null;
      }
    };
  }, [user?.id, joinedMatchIdsKey]);

  const handleEnablePermission = async () => {
    setIsRequestingPermission(true);
    try {
      const res = await requestMobileNotificationPermission(user?.id);
      if (res === 'granted') {
        setShowPermissionBanner(false);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsRequestingPermission(false);
    }
  };

  const handleDismissPermissionBanner = () => {
    setShowPermissionBanner(false);
    try {
      sessionStorage.setItem('kg_notif_banner_dismissed', 'true');
    } catch {
      // ignore storage errors
    }
  };

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (user?.id && activePopup?.id) {
      updateDoc(doc(db, 'notifications', activePopup.id), {
        readBy: arrayUnion(user.id),
      }).catch(() => {});
    }
    setActivePopup(null);
  };

  const handleTap = () => {
    if (!activePopup) return;

    if (user?.id && activePopup.id) {
      updateDoc(doc(db, 'notifications', activePopup.id), {
        readBy: arrayUnion(user.id),
      }).catch(() => {});
    }

    if (activePopup.actionPage) {
      onPageChange(activePopup.actionPage as Page, activePopup.targetMatchId);
    } else if (onOpenNotificationsModal) {
      onOpenNotificationsModal();
    }
    setActivePopup(null);
  };

  const getVisualMeta = (type?: string) => {
    switch (type) {
      case 'deposit':
        return {
          icon: <ArrowDownLeft size={18} className="text-emerald-400" />,
          label: 'Deposit Alert',
          boxClass: 'bg-emerald-500/20 border-emerald-500/35',
          labelClass: 'text-emerald-400',
        };
      case 'withdrawal':
        return {
          icon: <ArrowUpRight size={18} className="text-cyan-400" />,
          label: 'Withdrawal Update',
          boxClass: 'bg-cyan-500/20 border-cyan-500/35',
          labelClass: 'text-cyan-400',
        };
      case 'win':
        return {
          icon: <Trophy size={18} className="text-amber-400" />,
          label: 'Match Winnings',
          boxClass: 'bg-amber-500/20 border-amber-500/35',
          labelClass: 'text-amber-400',
        };
      case 'refund':
        return {
          icon: <RotateCcw size={18} className="text-sky-400" />,
          label: 'Instant Refund',
          boxClass: 'bg-sky-500/20 border-sky-500/35',
          labelClass: 'text-sky-400',
        };
      case 'reward':
        return {
          icon: <Gift size={18} className="text-pink-400" />,
          label: 'Reward Credited',
          boxClass: 'bg-pink-500/20 border-pink-500/35',
          labelClass: 'text-pink-400',
        };
      case 'room_creds':
        return {
          icon: <Key size={18} className="text-purple-400" />,
          label: 'Match Room Credentials',
          boxClass: 'bg-purple-600/20 border-purple-500/35',
          labelClass: 'text-purple-400',
        };
      case 'tournament':
        return {
          icon: <Trophy size={18} className="text-amber-400" />,
          label: 'Tournament Update',
          boxClass: 'bg-amber-500/20 border-amber-500/35',
          labelClass: 'text-amber-400',
        };
      case 'offer':
        return {
          icon: <Gift size={18} className="text-pink-400" />,
          label: 'Special Offer',
          boxClass: 'bg-pink-500/20 border-pink-500/35',
          labelClass: 'text-pink-400',
        };
      case 'wallet':
        return {
          icon: <Wallet size={18} className="text-emerald-400" />,
          label: 'Wallet Activity',
          boxClass: 'bg-emerald-500/20 border-emerald-500/35',
          labelClass: 'text-emerald-400',
        };
      case 'fairplay':
        return {
          icon: <ShieldCheck size={18} className="text-teal-400" />,
          label: 'FairPlay Notice',
          boxClass: 'bg-teal-500/20 border-teal-500/35',
          labelClass: 'text-teal-400',
        };
      case 'alert':
        return {
          icon: <AlertCircle size={18} className="text-rose-400" />,
          label: 'Important Alert',
          boxClass: 'bg-rose-500/20 border-rose-500/35',
          labelClass: 'text-rose-400',
        };
      default:
        return {
          icon: <Bell size={18} className="text-purple-400" />,
          label: 'Live Notification',
          boxClass: 'bg-purple-600/20 border-purple-500/30',
          labelClass: 'text-purple-400',
        };
    }
  };

  return (
    <>
      {/* 1. Web / PWA Notification Permission Prompt Banner */}
      <AnimatePresence>
        {showPermissionBanner && (
          <div className="fixed bottom-20 left-0 right-0 z-50 px-3 sm:px-4 pointer-events-none flex justify-center">
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 40, scale: 0.95 }}
              className="w-full max-w-md bg-[#0a0f24]/95 border border-purple-500/50 backdrop-blur-xl p-4 rounded-3xl shadow-2xl shadow-purple-950 pointer-events-auto flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-lg shadow-purple-900/50">
                  <Smartphone size={20} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-black text-white uppercase tracking-tight truncate">
                    Enable Live Alerts
                  </h4>
                  <p className="text-[10px] text-neutral-300 font-medium truncate mt-0.5">
                    Get instant Deposit, Withdrawal &amp; Room ID alerts!
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleEnablePermission}
                  disabled={isRequestingPermission}
                  className="px-3.5 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 active:scale-95 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shadow-md transition-all flex items-center gap-1"
                >
                  <Bell size={12} />
                  <span>{isRequestingPermission ? 'Enabling...' : 'Allow'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDismissPermissionBanner}
                  className="p-1.5 text-neutral-400 hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 2. Floating Live In-App Notification Banner */}
      <AnimatePresence>
        {activePopup && (() => {
          const meta = getVisualMeta(activePopup.type);
          return (
            <div className="fixed top-3 left-0 right-0 z-50 px-3 sm:px-4 pointer-events-none flex justify-center">
              <motion.div
                initial={{ opacity: 0, y: -40, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -30, scale: 0.95 }}
                transition={{ type: 'spring', damping: 20, stiffness: 300 }}
                onClick={handleTap}
                className="w-full max-w-md bg-[#0a0a10]/95 backdrop-blur-xl border border-purple-500/40 p-3.5 rounded-2xl shadow-2xl shadow-purple-950/80 pointer-events-auto cursor-pointer flex flex-col gap-2.5 group active:scale-[0.98] transition-transform"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 shadow-inner ${meta.boxClass}`}>
                      {meta.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[9px] font-black uppercase tracking-wider ${meta.labelClass}`}>
                          {meta.label}
                        </span>
                      </div>
                      <h4 className="text-xs font-black text-white truncate leading-tight mt-0.5">
                        {activePopup.title}
                      </h4>
                      <p className="text-[11px] text-neutral-300 truncate leading-tight mt-0.5 font-medium">
                        {activePopup.message}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <div className="w-7 h-7 rounded-lg bg-white/5 group-hover:bg-purple-600/30 flex items-center justify-center text-neutral-400 group-hover:text-white transition-colors">
                      <ChevronRight size={15} />
                    </div>
                    <button
                      type="button"
                      onClick={handleDismiss}
                      className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-neutral-500 hover:text-white transition-colors"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                {activePopup.imageUrl && (
                  <div className="w-full aspect-video rounded-xl overflow-hidden border border-white/10 bg-black">
                    <SafeImage
                      src={activePopup.imageUrl}
                      alt={activePopup.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>
    </>
  );
}
