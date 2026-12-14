import React, { useEffect, useState } from 'react';
import { Download, Smartphone, X, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'pill' | 'full';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'full',
  className = '',
}) => {
  const { isInstallable, isInstalled, isAppMode, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Completely hide browser/install UI whenever running inside installed app, TWA, or APK wrapper
  if (isInstalled || isAppMode) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'pill'
            ? `inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-black shadow-md active:scale-95 transition-all whitespace-nowrap shrink-0 ${className}`
            : `w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-110 text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-[0.98] transition-all ${className}`
        }
      >
        {isInstallable ? <Download size={15} /> : <Smartphone size={15} />}
        <span>{isInstallable ? 'Install Mobile App' : isIOS ? 'Add to Home Screen' : 'Install Official App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#0d1322] border border-amber-500/35 p-5 shadow-2xl space-y-4 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black uppercase tracking-wider text-amber-400">
                {isIOS ? 'Install on iPhone / iPad' : 'Install Official App'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300"
              >
                <X size={16} />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <span className="inline-flex items-center gap-1 font-bold text-white"><Share size={13} /> Share</span> button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <span className="font-bold text-white">Add to Home Screen</span>.
                </li>
                <li>
                  Tap <span className="font-bold text-amber-400">Add</span> to launch full-screen with instant match alerts.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                <li>Open your browser menu (<span className="font-bold text-white">⋮</span> in Chrome or Edge).</li>
                <li>Tap <span className="font-bold text-white">Install app</span> or <span className="font-bold text-white">Add to Home screen</span>.</li>
                <li>Confirm <span className="font-bold text-amber-400">Install</span> for full-screen native launch, Google Login, and live alerts.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-black shadow-lg">
      <span>Offline Mode — Reconnecting</span>
    </div>
  );
}
