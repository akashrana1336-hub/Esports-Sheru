import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { useBranding } from '../context/BrandingContext';
import SafeImage from './SafeImage';

interface SplashScreenProps {
  isReady: boolean;
  onFinish: () => void;
}

export default function SplashScreen({ isReady, onFinish }: SplashScreenProps) {
  const { appName, logoUrl } = useBranding();
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  const onFinishRef = useRef(onFinish);
  const finishedRef = useRef(false);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  const triggerFinish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinishRef.current();
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setMinTimeElapsed(true);
    }, 450);
    const hardFallback = setTimeout(() => {
      triggerFinish();
    }, 2800);
    return () => {
      clearTimeout(timer);
      clearTimeout(hardFallback);
    };
  }, []);

  useEffect(() => {
    if (minTimeElapsed && isReady) {
      triggerFinish();
    }
  }, [minTimeElapsed, isReady]);

  return (
    <motion.div
      key="sheru-splash"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      transition={{ duration: 0.45, ease: 'easeOut' }}
      onClick={() => {
        if (isReady) triggerFinish();
      }}
      className="fixed inset-0 z-[9999] bg-[#04070f] flex items-center justify-center overflow-hidden select-none"
    >
      {/* Mobile-centered poster container */}
      <div className="relative w-full max-w-lg h-[100dvh] overflow-hidden bg-black shadow-2xl">
        {/* White Lion Battle Royale Splash Poster */}
        <motion.img
          src="/assets/aistudio/Sheru_Esports__White_Lion_Battle_Royale_c906d3ba.png"
          alt={`${appName} - Battle Royale`}
          decoding="async"
          initial={{ opacity: 0, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="w-full h-full object-cover object-center"
        />

        {/* Subtle crimson and golden radial glow pulse */}
        <motion.div
          animate={{ opacity: [0.16, 0.36, 0.16] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_24%,rgba(251,191,36,0.28),rgba(220,38,38,0.16)_42%,transparent_68%)]"
        />

        {/* Bottom gradient + animated loader bar */}
        <div className="absolute inset-x-0 bottom-0 pt-16 pb-6 px-6 bg-gradient-to-t from-black via-black/80 to-transparent flex flex-col items-center gap-3">
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-black/80 border border-amber-500/25">
            <div className="w-7 h-7 rounded-lg overflow-hidden shrink-0">
              <SafeImage src={logoUrl} alt={appName} className="w-full h-full object-contain" showLoader={false} />
            </div>
            <span className="text-xs font-extrabold tracking-wide text-white uppercase">{appName}</span>
          </div>

          <div className="w-full max-w-[240px] h-1.5 rounded-full bg-white/15 overflow-hidden border border-amber-400/20">
            <motion.div
              initial={{ width: '0%' }}
              animate={{ width: '100%' }}
              transition={{ duration: 2.4, ease: [0.16, 1, 0.3, 1] }}
              className="h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-400 to-orange-500 shadow-[0_0_12px_rgba(251,191,36,0.9)]"
            />
          </div>

          <div className="flex items-center justify-between w-full max-w-[240px]">
            <motion.span
              animate={{ opacity: [0.55, 1, 0.55] }}
              transition={{ duration: 1.2, repeat: Infinity }}
              className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-300"
            >
              {isReady ? 'Entering Arena...' : 'Loading Arena...'}
            </motion.span>

            {isReady && (
              <motion.button
                initial={{ opacity: 0, x: 6 }}
                animate={{ opacity: 1, x: 0 }}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFinish();
                }}
                className="flex items-center gap-0.5 text-[10px] font-black uppercase tracking-widest text-white/80 hover:text-amber-300 transition-colors"
              >
                Skip <ChevronRight size={12} />
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
