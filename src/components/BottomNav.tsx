import { motion } from 'motion/react';
import { useLocation } from 'react-router-dom';
import { Zap, Gamepad2, User as UserIcon, Trophy, Wallet } from 'lucide-react';
import { Page, User } from '../types';

interface BottomNavProps {
  currentPage?: Page;
  onPageChange: (page: Page, param?: string) => void;
  user?: User | null;
  onOpenRules?: () => void;
  onOpenSupport?: () => void;
}

export default function BottomNav({ onPageChange }: BottomNavProps) {
  const location = useLocation();

  const tabs = [
    {
      id: 'ranks',
      label: 'Ranks',
      icon: Trophy,
      path: '/leaderboard',
      page: Page.LEADERBOARD,
      glowClass: 'from-amber-400/40 via-yellow-300/20 to-transparent',
    },
    {
      id: 'earn',
      label: 'Earn',
      icon: Zap,
      path: '/referral',
      page: Page.REFERRAL,
      glowClass: 'from-cyan-400/40 via-sky-400/20 to-transparent',
    },
    {
      id: 'play',
      label: 'PLAY',
      icon: Gamepad2,
      path: '/home',
      page: Page.HOME,
      isCenter: true,
      glowClass: 'from-amber-400/50 via-orange-500/25 to-transparent',
    },
    {
      id: 'wallet',
      label: 'Wallet',
      icon: Wallet,
      path: '/wallet',
      page: Page.WALLET,
      glowClass: 'from-emerald-400/40 via-teal-400/20 to-transparent',
    },
    {
      id: 'account',
      label: 'Profile',
      icon: UserIcon,
      path: '/profile',
      page: Page.PROFILE,
      glowClass: 'from-violet-400/40 via-indigo-400/20 to-transparent',
    },
  ];

  const isTabActive = (tab: (typeof tabs)[number]) => {
    if (tab.isCenter) {
      return (
        location.pathname === '/' ||
        location.pathname.startsWith('/home') ||
        location.pathname.startsWith('/game-modes') ||
        location.pathname.startsWith('/tournaments')
      );
    }
    if (tab.page === Page.PROFILE) {
      return (
        location.pathname.startsWith('/profile') ||
        location.pathname.startsWith('/gift-card') ||
        location.pathname.startsWith('/rules')
      );
    }
    return location.pathname.startsWith(tab.path);
  };

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 max-w-lg mx-auto px-3 pb-[max(0.55rem,env(safe-area-inset-bottom))] pointer-events-none select-none"
    >
      <div className="relative pointer-events-auto">
        {/* Ambient Background Light Rays Radiating Behind the Floating Bubble Bar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-3 -top-5 -bottom-2 -z-10 overflow-visible"
        >
          <div
            className="w-full h-full rounded-full opacity-90 blur-2xl"
            style={{
              background:
                'radial-gradient(65% 80% at 50% 60%, rgba(251, 191, 36, 0.36) 0%, rgba(56, 189, 248, 0.22) 45%, rgba(168, 85, 247, 0.14) 70%, transparent 100%)',
            }}
          />
        </div>

        {/* Center Upward Light Halo Behind PLAY Bubble */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 -top-7 w-24 h-14 rounded-full bg-amber-400/35 blur-xl -z-10"
        />

        {/* Floating Frosted Bubble Dock */}
        <div className="relative rounded-[28px] bg-[#091124]/92 backdrop-blur-2xl border border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.72),0_0_28px_rgba(245,158,11,0.22)] px-1.5">
          {/* Specular Top Light Rim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-300/60 to-transparent"
          />

          <div className="grid grid-cols-5 items-center h-[62px]">
            {tabs.map((tab) => {
              const isPlay = Boolean(tab.isCenter);
              const isActive = isTabActive(tab);
              const Icon = tab.icon;

              if (isPlay) {
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onPageChange(tab.page)}
                    className="relative flex flex-col items-center justify-center min-h-[48px] -mt-5 group focus:outline-hidden"
                  >
                    {/* Radiant Background Light Behind Floating Play Bubble */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute -top-1 w-14 h-14 rounded-full blur-md transition-opacity duration-200 ${
                        isActive ? 'opacity-100 bg-amber-400/55' : 'opacity-65 bg-amber-500/30 group-hover:opacity-90'
                      }`}
                    />

                    {/* Spherical Floating Bubble */}
                    <div
                      className={`relative w-[52px] h-[52px] rounded-full flex items-center justify-center transition-transform duration-150 motion-reduce:transition-none active:scale-90 ring-[3px] ring-[#070e20] ${
                        isActive
                          ? 'bg-gradient-to-tr from-amber-500 via-amber-400 to-yellow-300 text-slate-950 shadow-[0_0_26px_rgba(251,191,36,0.7)] border border-yellow-200/80'
                          : 'bg-gradient-to-b from-[#1a2746] to-[#0c152b] text-amber-300 border border-amber-400/45 shadow-[0_6px_18px_rgba(0,0,0,0.55)] group-hover:border-amber-300'
                      }`}
                    >
                      {/* Glossy Bubble Specular Dot */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1.5 left-2.5 w-3 h-1.5 rounded-full bg-white/45 blur-[0.5px] -rotate-12"
                      />
                      <Icon size={22} strokeWidth={2.3} />
                    </div>

                    <span
                      className={`mt-1 text-[10px] font-black tracking-wider uppercase leading-none whitespace-nowrap shrink-0 transition-colors ${
                        isActive ? 'text-amber-300' : 'text-slate-300 group-hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </span>
                  </button>
                );
              }

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onPageChange(tab.page)}
                  className="relative flex flex-col items-center justify-center min-h-[48px] h-[52px] mx-0.5 rounded-2xl group focus:outline-hidden"
                >
                  {/* Animated Frosted Glowing Bubble + Background Underglow */}
                  {isActive && (
                    <>
                      <motion.div
                        layoutId="navBackgroundLight"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className={`pointer-events-none absolute -inset-1 rounded-full bg-radial ${tab.glowClass} blur-lg -z-10`}
                      />
                      <motion.div
                        layoutId="activeNavBubble"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-b from-white/14 via-amber-400/12 to-amber-500/8 border border-amber-300/35 shadow-[0_0_16px_rgba(251,191,36,0.22)]"
                      />
                    </>
                  )}

                  <div
                    className={`relative z-10 transition-transform duration-150 motion-reduce:transition-none group-active:scale-90 ${
                      isActive ? '-translate-y-0.5' : ''
                    }`}
                  >
                    <Icon
                      size={18}
                      strokeWidth={isActive ? 2.4 : 1.9}
                      className={`transition-colors ${
                        isActive ? 'text-amber-300' : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                    />
                  </div>

                  <span
                    className={`relative z-10 mt-1 text-[10px] font-bold tracking-tight leading-none whitespace-nowrap shrink-0 transition-colors ${
                      isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
