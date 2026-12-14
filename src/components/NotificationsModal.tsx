import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bell,
  X,
  ShieldCheck,
  Gift,
  Trophy,
  ArrowRight,
  Key,
  Zap,
  Wallet,
  Check,
  ExternalLink,
  Smartphone,
  CheckCircle2,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';
import { Page, AppNotification, User } from '../types';
import { db } from '../lib/firebase';
import { doc, updateDoc, arrayUnion } from 'firebase/firestore';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import SafeImage from './SafeImage';
import {
  requestMobileNotificationPermission,
  triggerMobileStatusBarNotification,
  getMobileNotificationPermissionStatus,
  openExternalSafely,
} from '../utils/mobileNotificationHelper';
import {
  subscribeUserNotifications,
  getNotificationTimestampMs,
} from '../utils/notificationService';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPageChange: (page: Page, id?: string) => void;
  user?: User | null;
  joinedMatchIds?: string[];
}

type NotifCategoryFilter = 'all' | 'wallet' | 'matches' | 'alerts';

export default function NotificationsModal({
  isOpen,
  onClose,
  onPageChange,
  user,
  joinedMatchIds = [],
}: NotificationsModalProps) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<NotifCategoryFilter>('all');
  const [permissionStatus, setPermissionStatus] = useState<string>(
    getMobileNotificationPermissionStatus()
  );
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [testSent, setTestSent] = useState(false);

  const joinedMatchIdsKey = joinedMatchIds.slice().sort().join(',');

  useModalBackHandler(isOpen, onClose);

  useEffect(() => {
    setPermissionStatus(getMobileNotificationPermissionStatus());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (!user?.id) {
      setNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const currentUserId = user.id;

    const unsub = subscribeUserNotifications(currentUserId, joinedMatchIds, (event) => {
      const list = event.items;

      if (list.length > 0) {
        try {
          const storageKey = `sheru_seen_notif_ids_${currentUserId}`;
          const existingRaw = localStorage.getItem(storageKey);
          const existing = existingRaw ? JSON.parse(existingRaw) : [];
          const merged = new Set<string>(Array.isArray(existing) ? existing : []);
          list.forEach((n) => {
            if (n.id) merged.add(n.id);
          });
          localStorage.setItem(storageKey, JSON.stringify(Array.from(merged).slice(-250)));
        } catch {
          // ignore storage errors
        }
      }

      setNotifications(list);
      setLoading(false);
    });

    return () => unsub();
  }, [isOpen, user?.id, joinedMatchIdsKey]);

  const handleEnableMobileNotifications = async () => {
    setIsRequestingPermission(true);
    try {
      const perm = await requestMobileNotificationPermission(user?.id);
      setPermissionStatus(perm);
    } catch (e) {
      console.error(e);
    } finally {
      setIsRequestingPermission(false);
    }
  };

  const handleSendTestNotification = async () => {
    await triggerMobileStatusBarNotification(
      '🔥 Esports Live Alert!',
      'Deposits, withdrawals, winnings & match Room IDs appear right here!',
      { tag: 'test-mobile-bar-alert', icon: '/pwa-192x192.png', badge: '/pwa-192x192.png' }
    );
    setTestSent(true);
    setTimeout(() => setTestSent(false), 3000);
  };

  const handleMarkAsRead = async (notifId?: string) => {
    if (!notifId || !user?.id || notifId.startsWith('default')) return;
    try {
      await updateDoc(doc(db, 'notifications', notifId), {
        readBy: arrayUnion(user.id),
      });
    } catch (e) {
      console.error('Could not mark as read:', e);
    }
  };

  const handleMarkAllAsRead = async () => {
    if (!user?.id || notifications.length === 0) return;
    const unreadItems = notifications.filter(
      (n) => n.id && !n.id.startsWith('default') && !n.readBy?.includes(user.id!)
    );
    if (unreadItems.length === 0) return;
    try {
      await Promise.all(
        unreadItems.map((n) =>
          updateDoc(doc(db, 'notifications', n.id!), {
            readBy: arrayUnion(user.id!),
          }).catch(() => {})
        )
      );
    } catch (e) {
      console.error('Could not mark all as read:', e);
    }
  };

  const getIconAndStyle = (type?: string) => {
    switch (type) {
      case 'deposit':
        return {
          icon: ArrowDownLeft,
          color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40',
          badge: 'Deposit',
        };
      case 'withdrawal':
        return {
          icon: ArrowUpRight,
          color: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40',
          badge: 'Withdrawal',
        };
      case 'win':
        return {
          icon: Trophy,
          color: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
          badge: 'Match Win',
        };
      case 'refund':
        return {
          icon: RotateCcw,
          color: 'bg-sky-500/20 text-sky-400 border-sky-500/40',
          badge: 'Refund',
        };
      case 'reward':
        return {
          icon: Gift,
          color: 'bg-pink-500/20 text-pink-400 border-pink-500/40',
          badge: 'Reward',
        };
      case 'room_creds':
        return {
          icon: Key,
          color: 'bg-purple-500/20 text-purple-400 border-purple-500/40',
          badge: 'Room Credentials',
        };
      case 'tournament':
        return {
          icon: Trophy,
          color: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
          badge: 'Tournament Alert',
        };
      case 'offer':
        return {
          icon: Gift,
          color: 'bg-pink-500/20 text-pink-400 border-pink-500/40',
          badge: 'Exclusive Offer',
        };
      case 'wallet':
        return {
          icon: Wallet,
          color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40',
          badge: 'Wallet / Cash',
        };
      case 'fairplay':
        return {
          icon: ShieldCheck,
          color: 'bg-teal-500/20 text-teal-400 border-teal-500/40',
          badge: 'FairPlay Notice',
        };
      case 'alert':
      default:
        return {
          icon: Zap,
          color: 'bg-blue-500/20 text-blue-400 border-blue-500/40',
          badge: 'Announcement',
        };
    }
  };

  const formatTimeAgo = (item: AppNotification) => {
    const ms = getNotificationTimestampMs(item);
    if (!ms) return 'Just now';
    try {
      const diffSecs = Math.floor((Date.now() - ms) / 1000);
      if (diffSecs < 60) return 'Just now';
      if (diffSecs < 3600) return `${Math.floor(diffSecs / 60)}m ago`;
      if (diffSecs < 86400) return `${Math.floor(diffSecs / 3600)}h ago`;
      return new Date(ms).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    } catch {
      return 'Recent';
    }
  };

  const rawItems: AppNotification[] =
    notifications.length > 0
      ? notifications
      : !loading
      ? [
          {
            id: 'default_1',
            title: 'Grand Free Fire Championship',
            message:
              'Join our daily Clash Squad & Battle Royale tournaments. Instant room credentials and guaranteed prize distribution.',
            type: 'tournament',
            audience: 'all',
            actionPage: Page.TOURNAMENTS,
            actionText: 'View Arena',
            createdAt: null,
          },
          {
            id: 'default_2',
            title: 'FairPlay & Anti-Cheat Active',
            message:
              'All custom rooms are strictly monitored. Emulators, hacks and config files result in immediate permanent ban.',
            type: 'fairplay',
            audience: 'all',
            createdAt: null,
          },
          {
            id: 'default_3',
            title: 'Refer & Earn Bonus Cash',
            message:
              'Invite your squad and earn instant bonus rewards in your wallet.',
            type: 'offer',
            audience: 'all',
            actionPage: Page.REFERRAL,
            actionText: 'Invite Friends',
            createdAt: null,
          },
        ]
      : [];

  const matchesFilter = (item: AppNotification) => {
    if (activeFilter === 'all') return true;
    const t = item.type;
    if (activeFilter === 'wallet') {
      return t === 'deposit' || t === 'withdrawal' || t === 'win' || t === 'refund' || t === 'reward' || t === 'wallet';
    }
    if (activeFilter === 'matches') {
      return t === 'room_creds' || t === 'tournament';
    }
    if (activeFilter === 'alerts') {
      return t === 'offer' || t === 'fairplay' || t === 'alert';
    }
    return true;
  };

  const displayItems = rawItems.filter(matchesFilter);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0"
          />

          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.92, opacity: 0, y: 20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="relative w-full max-w-md bg-[#0a1226] border border-[#1e3461] rounded-[2rem] p-5 sm:p-6 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Background Glow */}
            <div className="absolute top-0 right-0 w-44 h-44 bg-blue-600/15 blur-3xl rounded-full -mr-16 -mt-16 pointer-events-none" />

            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-white/10 relative z-10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shadow-inner">
                  <Bell size={18} />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black uppercase tracking-tight text-white flex items-center gap-1.5">
                    Notifications
                    {notifications.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 text-[10px] font-bold border border-blue-500/30 tabular-nums">
                        {notifications.length}
                      </span>
                    )}
                  </h3>
                  <p className="text-[10px] font-bold text-blue-400/80 uppercase tracking-wider">
                    Wallet, Match &amp; Official Alerts
                  </p>
                </div>
              </div>

              <button
                onClick={onClose}
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Notification Bar Card */}
            <div className="mt-3 p-3 bg-gradient-to-r from-purple-950/40 to-blue-950/40 border border-purple-500/30 rounded-2xl flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-purple-600/20 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
                  <Smartphone size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-black text-white uppercase tracking-tight truncate">
                    Device Alerts
                  </p>
                  <p className="text-[9px] text-neutral-400 truncate">
                    {permissionStatus === 'granted'
                      ? 'Active • Instant notifications enabled'
                      : 'Disabled • Tap Allow for live status alerts'}
                  </p>
                </div>
              </div>

              {permissionStatus === 'granted' ? (
                <button
                  type="button"
                  onClick={handleSendTestNotification}
                  className="px-2.5 py-1.5 bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 hover:bg-emerald-600/30 rounded-xl text-[9px] font-black uppercase tracking-wider transition-all shrink-0 flex items-center gap-1"
                >
                  <CheckCircle2 size={11} />
                  <span>{testSent ? 'Sent!' : 'Test'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEnableMobileNotifications}
                  disabled={isRequestingPermission}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shadow-sm transition-all shrink-0 active:scale-95"
                >
                  {isRequestingPermission ? '...' : 'Enable'}
                </button>
              )}
            </div>

            {/* Category Filter Bar */}
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'wallet', label: 'Wallet' },
                  { id: 'matches', label: 'Matches' },
                  { id: 'alerts', label: 'Updates' },
                ] as { id: NotifCategoryFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                    activeFilter === tab.id
                      ? 'bg-blue-600 text-white border-blue-400 shadow-sm'
                      : 'bg-[#0b162c] text-slate-400 border-[#1b2f58] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Notifications List */}
            <div className="mt-3 space-y-2.5 overflow-y-auto no-scrollbar pr-0.5 relative z-10 flex-1">
              {loading ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  Loading notifications...
                </div>
              ) : displayItems.length === 0 ? (
                <div className="py-12 text-center space-y-1.5">
                  <p className="text-xs font-bold text-slate-300">No notifications in this category</p>
                  <p className="text-[10px] text-slate-500">
                    Deposits, withdrawals, match rooms &amp; winnings appear here automatically.
                  </p>
                </div>
              ) : (
                displayItems.map((item) => {
                  const style = getIconAndStyle(item.type);
                  const Icon = style.icon;
                  const isRead = user?.id && item.readBy?.includes(user.id);

                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-2xl border transition-all shadow-md relative overflow-hidden ${
                        isRead
                          ? 'bg-[#0b162c]/60 border-[#1a2f55]/60 opacity-80'
                          : 'bg-[#0f1d3b] border-[#223d72] hover:border-blue-500/50'
                      }`}
                    >
                      {!isRead && user?.id && item.id && !item.id.startsWith('default') && (
                        <div className="absolute top-3 right-3 flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                        </div>
                      )}

                      <div className="flex items-start gap-3">
                        <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 shadow-sm ${style.color}`}>
                          <Icon size={16} />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap pr-4">
                            <span className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md border ${style.color}`}>
                              {style.badge}
                            </span>
                            <span className="text-[8px] font-medium text-slate-400">
                              {formatTimeAgo(item)}
                            </span>
                          </div>

                          <h4 className="text-xs font-black text-white leading-tight tracking-tight">
                            {item.title}
                          </h4>

                          <p className="text-[11px] text-slate-300 leading-relaxed font-normal mt-1 whitespace-pre-line">
                            {item.message}
                          </p>

                          {item.imageUrl && (
                            <div className="mt-2.5 aspect-video w-full rounded-xl overflow-hidden border border-white/10 bg-black">
                              <SafeImage
                                src={item.imageUrl}
                                alt="Notification Attachment"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}

                          {item.targetMatchTitle && (
                            <div className="mt-2 text-[9px] font-bold text-amber-300 bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/20 inline-block">
                              🎮 Match: {item.targetMatchTitle}
                            </div>
                          )}

                          {item.actionPage || item.actionUrl || item.actionText ? (
                            <div className="mt-2 flex items-center justify-between pt-2 border-t border-white/5">
                              <button
                                onClick={() => {
                                  handleMarkAsRead(item.id);
                                  onClose();
                                  if (item.actionUrl) {
                                    openExternalSafely(item.actionUrl);
                                  } else if (item.actionPage) {
                                    onPageChange(item.actionPage as Page, item.targetMatchId);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-cyan-400 hover:text-cyan-300 transition-colors"
                              >
                                <span>{item.actionText || 'Open Details'}</span>
                                {item.actionUrl ? <ExternalLink size={11} /> : <ArrowRight size={12} />}
                              </button>

                              {!isRead && user?.id && item.id && !item.id.startsWith('default') && (
                                <button
                                  onClick={() => handleMarkAsRead(item.id)}
                                  className="text-[9px] font-bold text-slate-400 hover:text-white transition-colors"
                                >
                                  Mark as Read
                                </button>
                              )}
                            </div>
                          ) : (
                            !isRead &&
                            user?.id &&
                            item.id &&
                            !item.id.startsWith('default') && (
                              <div className="mt-2 flex justify-end pt-2 border-t border-white/5">
                                <button
                                  onClick={() => handleMarkAsRead(item.id)}
                                  className="text-[9px] font-bold text-slate-400 hover:text-white transition-colors"
                                >
                                  Mark as Read
                                </button>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Footer */}
            <div className="mt-3.5 pt-3 border-t border-white/5 flex gap-2">
              {user?.id &&
                notifications.some(
                  (n) => n.id && !n.id.startsWith('default') && !n.readBy?.includes(user.id!)
                ) && (
                  <button
                    type="button"
                    onClick={handleMarkAllAsRead}
                    className="px-4 py-3 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all shrink-0 flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>Mark All Read</span>
                  </button>
                )}
              <button
                onClick={onClose}
                className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-blue-600/25 active:scale-[0.98]"
              >
                Close
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
