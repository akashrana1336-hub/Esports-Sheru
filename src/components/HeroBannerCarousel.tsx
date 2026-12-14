import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Banner, Page } from '../types';
import SafeImage from './SafeImage';
import { openExternalSafely } from '../utils/mobileNotificationHelper';

interface HeroBannerCarouselProps {
  banners: Banner[];
  onPageChange: (page: Page, id?: string) => void;
}

export default function HeroBannerCarousel({ banners, onPageChange }: HeroBannerCarouselProps) {
  const activeBanners = (banners || []).filter(
    (b) => b.isActive !== false && typeof b.imageUrl === 'string' && b.imageUrl.trim().length > 0
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (currentIndex >= activeBanners.length) {
      setCurrentIndex(0);
    }
  }, [activeBanners.length, currentIndex]);

  useEffect(() => {
    if (activeBanners.length <= 1 || isPaused) return;

    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
    }, 5500);

    return () => clearInterval(timer);
  }, [activeBanners.length, isPaused]);

  if (activeBanners.length === 0) {
    return null;
  }

  const safeIndex = currentIndex < activeBanners.length ? currentIndex : 0;
  const currentBanner = activeBanners[safeIndex];

  const handleBannerClick = (banner: Banner) => {
    const rawUrl = banner.redirectUrl?.trim() || '';
    if (rawUrl) {
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
        openExternalSafely(rawUrl);
        return;
      }
      if (rawUrl.startsWith('/')) {
        if (rawUrl.startsWith('/wallet')) {
          onPageChange(Page.WALLET);
          return;
        }
        if (rawUrl.startsWith('/referral')) {
          onPageChange(Page.REFERRAL);
          return;
        }
        if (rawUrl.startsWith('/gift-card')) {
          onPageChange(Page.GIFT_CARD);
          return;
        }
        if (rawUrl.startsWith('/leaderboard')) {
          onPageChange(Page.LEADERBOARD);
          return;
        }
        if (rawUrl.startsWith('/profile')) {
          onPageChange(Page.PROFILE);
          return;
        }
        if (rawUrl.startsWith('/tournaments/')) {
          onPageChange(Page.TOURNAMENTS, rawUrl.replace('/tournaments/', ''));
          return;
        }
      }
    }
    onPageChange(Page.TOURNAMENTS, banner.type === 'freefire' ? 'freefire' : 'freefire');
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || activeBanners.length <= 1) return;
    const diffX = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diffX) > 40) {
      if (diffX > 0) {
        setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
      } else {
        setCurrentIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
      }
    }
    touchStartX.current = null;
  };

  return (
    <section className="px-4 sm:px-5 mt-3">
      <div
        className="relative w-full aspect-video rounded-2xl overflow-hidden border border-[#1e3461]/80 shadow-xl bg-[#0a1226] select-none"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={currentBanner.id || safeIndex}
            initial={{ opacity: 0.35 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0.35 }}
            transition={{ duration: 0.25 }}
            onClick={() => handleBannerClick(currentBanner)}
            className="w-full h-full relative cursor-pointer group"
          >
            <SafeImage
              src={currentBanner.imageUrl}
              alt="Promotion Banner"
              className="w-full h-full object-cover"
              imgClassName="group-hover:scale-[1.03] transition-transform duration-500 object-cover"
            />
          </motion.div>
        </AnimatePresence>

        {activeBanners.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCurrentIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
              }}
              aria-label="Previous banner"
              className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center border border-white/15"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCurrentIndex((prev) => (prev + 1) % activeBanners.length);
              }}
              aria-label="Next banner"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center border border-white/15"
            >
              <ChevronRight size={15} />
            </button>
          </>
        )}
      </div>

      {activeBanners.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 mt-2">
          {activeBanners.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === safeIndex
                  ? 'w-5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]'
                  : 'w-1.5 bg-[#1e3461] hover:bg-[#2e4d8e]'
              }`}
              aria-label={`Go to slide ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
