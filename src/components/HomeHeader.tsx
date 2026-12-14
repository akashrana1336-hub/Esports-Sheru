import React, { useState, useEffect } from 'react';
import { Bell } from 'lucide-react';
import { Page, User } from '../types';
import SafeImage from './SafeImage';
import AppCurrencyBadge from './AppCurrencyBadge';
import { useBranding } from '../context/BrandingContext';
import { formatBalanceNumber } from '../utils/formatBalance';
import { subscribeUserNotifications } from '../utils/notificationService';

interface HomeHeaderProps {
  user: User;
  joinedMatchIds?: string[];
  onPageChange: (page: Page, id?: string) => void;
  onOpenNotifications?: () => void;
}

export default function HomeHeader({ user, joinedMatchIds = [], onPageChange, onOpenNotifications }: HomeHeaderProps) {
  const { appName, logoUrl } = useBranding();
  const displayName = user?.username || appName;
  const totalBalance = (user?.wallet?.deposit || 0) + (user?.wallet?.winnings || 0) + (user?.wallet?.bonus || 0);
  const [unreadCount, setUnreadCount] = useState(0);

  const joinedMatchIdsKey = joinedMatchIds.slice().sort().join(',');

  useEffect(() => {
    if (!user?.id) {
      setUnreadCount(0);
      return;
    }

    const currentUserId = user.id;
    const unsub = subscribeUserNotifications(currentUserId, joinedMatchIds, (event) => {
      const unread = event.items.filter(
        (item) => !item.readBy || !item.readBy.includes(currentUserId)
      ).length;
      setUnreadCount(unread);
    });

    return () => unsub();
  }, [user?.id, joinedMatchIdsKey]);

  return (
    <header className="px-4 pt-2.5 pb-1">
      <div className="flex items-center justify-between gap-2">
        {/* Left: Circular App Logo Badge */}
        <button
          type="button"
          onClick={() => onPageChange(Page.PROFILE)}
          className="flex items-center cursor-pointer active:scale-95 transition-transform shrink-0"
          aria-label="Open Profile"
        >
          <div className="w-10 h-10 rounded-full bg-[#090d16] p-0.5 border border-amber-500/40 shadow-md flex items-center justify-center overflow-hidden">
            <SafeImage
              src={logoUrl}
              alt={appName}
              className="w-full h-full object-contain rounded-full"
            />
          </div>
        </button>

        {/* Center: Welcome Back & Username */}
        <div className="text-center flex-1 px-1 min-w-0">
          <p className="text-[11px] font-medium text-slate-300 tracking-tight leading-none">
            Welcome Back,
          </p>
          <h1 className="text-sm sm:text-base font-black text-white tracking-wide leading-tight truncate max-w-[180px] mx-auto mt-0.5">
            {displayName}
          </h1>
        </div>

        {/* Right: Notifications Bell + Balance Card */}
        <div className="flex items-center gap-2 shrink-0">
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative w-9 h-9 rounded-xl bg-[#0f1d3b] hover:bg-[#162a54] border border-[#223963] text-slate-300 hover:text-white flex items-center justify-center active:scale-95 transition-all shadow-sm"
              title="Notifications"
            >
              <Bell size={16} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center shadow-md tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          )}

          {/* White Balance Card with App Logo Currency Token & Whole Number */}
          <button
            type="button"
            onClick={() => onPageChange(Page.WALLET)}
            className="bg-white hover:bg-slate-50 text-slate-900 border border-slate-200 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 shadow-sm active:scale-95 transition-all"
          >
            <AppCurrencyBadge size={18} />
            <span className="text-xs sm:text-sm font-black text-[#0f172a] tracking-tight tabular-nums">
              {formatBalanceNumber(totalBalance)}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
