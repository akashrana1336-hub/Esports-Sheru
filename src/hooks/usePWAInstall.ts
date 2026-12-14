import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const APP_MODE_STORAGE_KEY = 'sheru_app_mode_active';

let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(e: BeforeInstallPromptEvent | null) => void>();

export function detectInstalledAppMode(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  try {
    const search = new URLSearchParams(window.location.search);
    const sourceParam = (search.get('source') || search.get('utm_source') || '').toLowerCase();
    const appModeParam = (search.get('app_mode') || search.get('mode') || '').toLowerCase();
    if (
      sourceParam === 'pwa' ||
      sourceParam === 'twa' ||
      sourceParam === 'apk' ||
      appModeParam === '1' ||
      appModeParam === 'standalone' ||
      appModeParam === 'fullscreen'
    ) {
      try {
        sessionStorage.setItem(APP_MODE_STORAGE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return true;
    }
  } catch {
    // ignore URL parsing errors
  }

  try {
    if (
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
      window.matchMedia?.('(display-mode: minimal-ui)')?.matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    ) {
      try {
        sessionStorage.setItem(APP_MODE_STORAGE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return true;
    }
  } catch {
    // ignore matchMedia errors
  }

  try {
    if (document.referrer && document.referrer.startsWith('android-app://')) {
      try {
        sessionStorage.setItem(APP_MODE_STORAGE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return true;
    }
  } catch {
    // ignore referrer errors
  }

  const ua = navigator.userAgent || '';
  const isEmbeddedWrapper =
    /;\s*wv\)|WebView/i.test(ua) ||
    Boolean(
      (window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView ||
        (window as unknown as { Android?: unknown }).Android
    );
  if (isEmbeddedWrapper) {
    return true;
  }

  try {
    if (sessionStorage.getItem(APP_MODE_STORAGE_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore storage errors
  }

  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedDeferredPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((cb) => cb(cachedDeferredPrompt));
  });

  window.addEventListener('appinstalled', () => {
    cachedDeferredPrompt = null;
    try {
      sessionStorage.setItem(APP_MODE_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    promptListeners.forEach((cb) => cb(null));
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    cachedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectInstalledAppMode());
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const syncAppShellState = () => {
      const detected = detectInstalledAppMode();
      setIsInstalled(detected);
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('sheru-app-mode', detected);
        document.documentElement.classList.toggle('sheru-app-mode', detected);
      }
      return detected;
    };

    syncAppShellState();

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const listener = (promptEvent: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(promptEvent);
      if (!promptEvent) {
        syncAppShellState();
      }
    };

    promptListeners.add(listener);

    const handleAppInstalled = () => {
      try {
        sessionStorage.setItem(APP_MODE_STORAGE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      cachedDeferredPrompt = null;
      setDeferredPrompt(null);
      syncAppShellState();
    };

    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayChange = () => {
      syncAppShellState();
    };
    standaloneQuery?.addEventListener?.('change', handleDisplayChange);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      promptListeners.delete(listener);
      standaloneQuery?.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    const promptToUse = deferredPrompt || cachedDeferredPrompt;
    if (!promptToUse) return false;
    try {
      await promptToUse.prompt();
      const { outcome } = await promptToUse.userChoice;
      if (outcome === 'accepted') {
        cachedDeferredPrompt = null;
        setDeferredPrompt(null);
        try {
          sessionStorage.setItem(APP_MODE_STORAGE_KEY, '1');
        } catch {
          // ignore storage errors
        }
        setIsInstalled(true);
        if (typeof document !== 'undefined') {
          document.body.classList.add('sheru-app-mode');
          document.documentElement.classList.add('sheru-app-mode');
        }
        return true;
      }
    } catch (err) {
      console.warn('App install prompt failed:', err);
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isAppMode: isInstalled,
    isIOS,
    install,
  };
}
