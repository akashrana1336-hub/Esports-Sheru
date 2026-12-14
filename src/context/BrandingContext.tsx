import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';

export const DEFAULT_APP_NAME = 'Sheru Esports';
export const DEFAULT_APP_LOGO = '/assets/aistudio/66816a4c-48dd-4e0d-9d7d-d6484a7f52a2_d34d1b76.png';
const BRANDING_STORAGE_KEY = 'sheru_esports_branding_v3';

export interface AppBranding {
  appName: string;
  logoUrl: string;
}

export interface WalletLimits {
  minDeposit: number;
  maxDeposit: number;
  minWithdraw: number;
  maxWithdraw: number;
}

export interface SupportConfig {
  whatsapp: string;
  whatsappEnabled: boolean;
  telegram: string;
  telegramEnabled: boolean;
  email: string;
  emailEnabled: boolean;
}

export interface AnnouncementConfig {
  enabled: boolean;
  text: string;
  actionType: 'rules' | 'url';
  actionUrl: string;
}

export interface RanksConfig {
  isVisible: boolean;
  title: string;
  subtitle: string;
  defaultPeriod: 'weekly' | 'monthly';
  minWinnings: number;
  rank1Prize: string;
  rank2Prize: string;
  rank3Prize: string;
  ranksResetAt: number;
}

export interface LoginPopupConfig {
  enabled: boolean;
  title: string;
  message: string;
  imageUrl: string;
  buttonText: string;
  actionUrl: string;
  updatedAt: number;
}

export interface SocialMediaConfig {
  enabled: boolean;
  instagram: string;
  instagramEnabled: boolean;
  youtube: string;
  youtubeEnabled: boolean;
  telegram: string;
  telegramEnabled: boolean;
  discord: string;
  discordEnabled: boolean;
  facebook: string;
  facebookEnabled: boolean;
  whatsappChannel: string;
  whatsappChannelEnabled: boolean;
  x: string;
  xEnabled: boolean;
}

export interface MaintenanceConfig {
  enabled: boolean;
  title: string;
  message: string;
  imageUrl: string;
  buttonText: string;
  actionUrl: string;
  updatedAt: number;
}

interface CachedAppConfig {
  branding: AppBranding;
  walletLimits: WalletLimits;
  support: SupportConfig;
  announcement: AnnouncementConfig;
  ranksConfig: RanksConfig;
  loginPopup: LoginPopupConfig;
  socialMedia: SocialMediaConfig;
  maintenance: MaintenanceConfig;
  revenueResetAt: number;
}

const DEFAULT_CONFIG: CachedAppConfig = {
  branding: {
    appName: DEFAULT_APP_NAME,
    logoUrl: DEFAULT_APP_LOGO,
  },
  walletLimits: {
    minDeposit: 10,
    maxDeposit: 10000,
    minWithdraw: 100,
    maxWithdraw: 50000,
  },
  support: {
    whatsapp: 'https://wa.me/910000000000',
    whatsappEnabled: true,
    telegram: 'https://t.me/sheruesports',
    telegramEnabled: true,
    email: 'support@sheruesports.com',
    emailEnabled: true,
  },
  announcement: {
    enabled: true,
    text: `${DEFAULT_APP_NAME.toUpperCase()} — MAIN RULES & TELEGRAM CHANNEL`,
    actionType: 'rules',
    actionUrl: '',
  },
  ranksConfig: {
    isVisible: true,
    title: 'THE ARENA KINGS',
    subtitle: 'Real-time Global Standings',
    defaultPeriod: 'weekly',
    minWinnings: 0,
    rank1Prize: '',
    rank2Prize: '',
    rank3Prize: '',
    ranksResetAt: 0,
  },
  loginPopup: {
    enabled: false,
    title: '',
    message: '',
    imageUrl: '',
    buttonText: 'Got It',
    actionUrl: '',
    updatedAt: 0,
  },
  socialMedia: {
    enabled: true,
    instagram: '',
    instagramEnabled: true,
    youtube: '',
    youtubeEnabled: true,
    telegram: '',
    telegramEnabled: true,
    discord: '',
    discordEnabled: true,
    facebook: '',
    facebookEnabled: true,
    whatsappChannel: '',
    whatsappChannelEnabled: true,
    x: '',
    xEnabled: true,
  },
  maintenance: {
    enabled: false,
    title: 'Scheduled App Maintenance',
    message: 'We are upgrading servers & tournament rooms to make your arena faster. We will be back live shortly!',
    imageUrl: '',
    buttonText: 'Join Updates Channel',
    actionUrl: '',
    updatedAt: 0,
  },
  revenueResetAt: 0,
};

interface BrandingContextValue extends AppBranding {
  walletLimits: WalletLimits;
  support: SupportConfig;
  announcement: AnnouncementConfig;
  ranksConfig: RanksConfig;
  loginPopup: LoginPopupConfig;
  socialMedia: SocialMediaConfig;
  maintenance: MaintenanceConfig;
  revenueResetAt: number;
  updateLocalBranding: (next: Partial<AppBranding>) => void;
  updateLocalWalletLimits: (next: Partial<WalletLimits>) => void;
  updateLocalSupport: (next: Partial<SupportConfig>) => void;
  updateLocalAnnouncement: (next: Partial<AnnouncementConfig>) => void;
  updateLocalRanksConfig: (next: Partial<RanksConfig>) => void;
  updateLocalLoginPopup: (next: Partial<LoginPopupConfig>) => void;
  updateLocalSocialMedia: (next: Partial<SocialMediaConfig>) => void;
  updateLocalMaintenance: (next: Partial<MaintenanceConfig>) => void;
  updateLocalRevenueResetAt: (tsMs: number) => void;
  resetBrandingDefaults: () => AppBranding;
}

function sanitizePositiveNumber(val: any, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : fallback;
}

function toTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  return 0;
}

function readCachedConfig(): CachedAppConfig {
  try {
    const raw =
      localStorage.getItem(BRANDING_STORAGE_KEY) ||
      localStorage.getItem('sheru_esports_branding_v2') ||
      localStorage.getItem('sheru_esports_branding');
    if (raw) {
      const parsed = JSON.parse(raw);
      const b = parsed?.branding || parsed;
      const wl = parsed?.walletLimits;
      const sp = parsed?.support;
      const an = parsed?.announcement;
      const rk = parsed?.ranksConfig;
      const lp = parsed?.loginPopup;
      const sm = parsed?.socialMedia;
      const mt = parsed?.maintenance;
      return {
        branding: {
          appName: typeof b?.appName === 'string' && b.appName.trim() ? b.appName.trim() : DEFAULT_APP_NAME,
          logoUrl: typeof b?.logoUrl === 'string' && b.logoUrl.trim() ? b.logoUrl.trim() : DEFAULT_APP_LOGO,
        },
        walletLimits: (() => {
          const minDep = sanitizePositiveNumber(wl?.minDeposit, DEFAULT_CONFIG.walletLimits.minDeposit);
          const minWith = sanitizePositiveNumber(wl?.minWithdraw, DEFAULT_CONFIG.walletLimits.minWithdraw);
          return {
            minDeposit: minDep,
            maxDeposit: Math.max(minDep, sanitizePositiveNumber(wl?.maxDeposit, DEFAULT_CONFIG.walletLimits.maxDeposit)),
            minWithdraw: minWith,
            maxWithdraw: Math.max(minWith, sanitizePositiveNumber(wl?.maxWithdraw, DEFAULT_CONFIG.walletLimits.maxWithdraw)),
          };
        })(),
        support: {
          whatsapp: typeof sp?.whatsapp === 'string' ? sp.whatsapp : DEFAULT_CONFIG.support.whatsapp,
          whatsappEnabled: sp?.whatsappEnabled !== false,
          telegram: typeof sp?.telegram === 'string' ? sp.telegram : DEFAULT_CONFIG.support.telegram,
          telegramEnabled: sp?.telegramEnabled !== false,
          email: typeof sp?.email === 'string' ? sp.email : DEFAULT_CONFIG.support.email,
          emailEnabled: sp?.emailEnabled !== false,
        },
        announcement: {
          enabled: an?.enabled !== false,
          text: typeof an?.text === 'string' && an.text.trim() ? an.text : DEFAULT_CONFIG.announcement.text,
          actionType: an?.actionType === 'url' ? 'url' : 'rules',
          actionUrl: typeof an?.actionUrl === 'string' ? an.actionUrl : '',
        },
        ranksConfig: {
          isVisible: rk?.isVisible !== false,
          title: typeof rk?.title === 'string' && rk.title.trim() ? rk.title : DEFAULT_CONFIG.ranksConfig.title,
          subtitle: typeof rk?.subtitle === 'string' && rk.subtitle.trim() ? rk.subtitle : DEFAULT_CONFIG.ranksConfig.subtitle,
          defaultPeriod: rk?.defaultPeriod === 'monthly' ? 'monthly' : 'weekly',
          minWinnings: Number.isFinite(Number(rk?.minWinnings)) && Number(rk?.minWinnings) >= 0 ? Number(rk.minWinnings) : 0,
          rank1Prize: typeof rk?.rank1Prize === 'string' ? rk.rank1Prize : '',
          rank2Prize: typeof rk?.rank2Prize === 'string' ? rk.rank2Prize : '',
          rank3Prize: typeof rk?.rank3Prize === 'string' ? rk.rank3Prize : '',
          ranksResetAt: toTimestampMs(rk?.ranksResetAt),
        },
        loginPopup: {
          enabled: lp?.enabled === true,
          title: typeof lp?.title === 'string' ? lp.title : '',
          message: typeof lp?.message === 'string' ? lp.message : '',
          imageUrl: typeof lp?.imageUrl === 'string' ? lp.imageUrl : '',
          buttonText: typeof lp?.buttonText === 'string' && lp.buttonText.trim() ? lp.buttonText : 'Got It',
          actionUrl: typeof lp?.actionUrl === 'string' ? lp.actionUrl : '',
          updatedAt: toTimestampMs(lp?.updatedAt),
        },
        socialMedia: {
          enabled: sm?.enabled !== false,
          instagram: typeof sm?.instagram === 'string' ? sm.instagram : '',
          instagramEnabled: sm?.instagramEnabled !== false,
          youtube: typeof sm?.youtube === 'string' ? sm.youtube : '',
          youtubeEnabled: sm?.youtubeEnabled !== false,
          telegram: typeof sm?.telegram === 'string' ? sm.telegram : '',
          telegramEnabled: sm?.telegramEnabled !== false,
          discord: typeof sm?.discord === 'string' ? sm.discord : '',
          discordEnabled: sm?.discordEnabled !== false,
          facebook: typeof sm?.facebook === 'string' ? sm.facebook : '',
          facebookEnabled: sm?.facebookEnabled !== false,
          whatsappChannel: typeof sm?.whatsappChannel === 'string' ? sm.whatsappChannel : '',
          whatsappChannelEnabled: sm?.whatsappChannelEnabled !== false,
          x: typeof sm?.x === 'string' ? sm.x : '',
          xEnabled: sm?.xEnabled !== false,
        },
        maintenance: {
          enabled: mt?.enabled === true,
          title: typeof mt?.title === 'string' && mt.title.trim() ? mt.title : DEFAULT_CONFIG.maintenance.title,
          message: typeof mt?.message === 'string' && mt.message.trim() ? mt.message : DEFAULT_CONFIG.maintenance.message,
          imageUrl: typeof mt?.imageUrl === 'string' ? mt.imageUrl : '',
          buttonText: typeof mt?.buttonText === 'string' && mt.buttonText.trim() ? mt.buttonText : 'Join Updates Channel',
          actionUrl: typeof mt?.actionUrl === 'string' ? mt.actionUrl : '',
          updatedAt: toTimestampMs(mt?.updatedAt),
        },
        revenueResetAt: toTimestampMs(parsed?.revenueResetAt),
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CONFIG;
}

const shrinkDataUriForCache = (val: string) =>
  typeof val === 'string' && val.startsWith('data:') && val.length > 25000 ? '' : val;

function writeCachedConfig(config: CachedAppConfig) {
  try {
    const cacheSafe: CachedAppConfig = {
      ...config,
      branding: {
        ...config.branding,
        logoUrl: shrinkDataUriForCache(config.branding.logoUrl) || DEFAULT_APP_LOGO,
      },
      loginPopup: {
        ...config.loginPopup,
        imageUrl: shrinkDataUriForCache(config.loginPopup.imageUrl),
      },
      maintenance: {
        ...config.maintenance,
        imageUrl: shrinkDataUriForCache(config.maintenance.imageUrl),
      },
    };
    localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(cacheSafe));
  } catch {
    // ignore storage errors
  }
}

const BrandingContext = createContext<BrandingContextValue>({
  appName: DEFAULT_APP_NAME,
  logoUrl: DEFAULT_APP_LOGO,
  walletLimits: DEFAULT_CONFIG.walletLimits,
  support: DEFAULT_CONFIG.support,
  announcement: DEFAULT_CONFIG.announcement,
  ranksConfig: DEFAULT_CONFIG.ranksConfig,
  loginPopup: DEFAULT_CONFIG.loginPopup,
  socialMedia: DEFAULT_CONFIG.socialMedia,
  maintenance: DEFAULT_CONFIG.maintenance,
  revenueResetAt: 0,
  updateLocalBranding: () => {},
  updateLocalWalletLimits: () => {},
  updateLocalSupport: () => {},
  updateLocalAnnouncement: () => {},
  updateLocalRanksConfig: () => {},
  updateLocalLoginPopup: () => {},
  updateLocalSocialMedia: () => {},
  updateLocalMaintenance: () => {},
  updateLocalRevenueResetAt: () => {},
  resetBrandingDefaults: () => DEFAULT_CONFIG.branding,
});

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<CachedAppConfig>(readCachedConfig);

  const applyBranding = useCallback((next: Partial<AppBranding>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        branding: {
          appName: next.appName !== undefined ? next.appName.trim() || DEFAULT_APP_NAME : prev.branding.appName,
          logoUrl: next.logoUrl !== undefined ? next.logoUrl.trim() || DEFAULT_APP_LOGO : prev.branding.logoUrl,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applyWalletLimits = useCallback((next: Partial<WalletLimits>) => {
    setConfig((prev) => {
      const nextMinDep =
        next.minDeposit !== undefined
          ? sanitizePositiveNumber(next.minDeposit, prev.walletLimits.minDeposit)
          : prev.walletLimits.minDeposit;
      const nextMaxDep = Math.max(
        nextMinDep,
        next.maxDeposit !== undefined
          ? sanitizePositiveNumber(next.maxDeposit, prev.walletLimits.maxDeposit)
          : prev.walletLimits.maxDeposit
      );
      const nextMinWith =
        next.minWithdraw !== undefined
          ? sanitizePositiveNumber(next.minWithdraw, prev.walletLimits.minWithdraw)
          : prev.walletLimits.minWithdraw;
      const nextMaxWith = Math.max(
        nextMinWith,
        next.maxWithdraw !== undefined
          ? sanitizePositiveNumber(next.maxWithdraw, prev.walletLimits.maxWithdraw)
          : prev.walletLimits.maxWithdraw
      );
      const merged: CachedAppConfig = {
        ...prev,
        walletLimits: {
          minDeposit: nextMinDep,
          maxDeposit: nextMaxDep,
          minWithdraw: nextMinWith,
          maxWithdraw: nextMaxWith,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applySupport = useCallback((next: Partial<SupportConfig>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        support: {
          ...prev.support,
          ...next,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applyAnnouncement = useCallback((next: Partial<AnnouncementConfig>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        announcement: {
          ...prev.announcement,
          ...next,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applyRanksConfig = useCallback((next: Partial<RanksConfig>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        ranksConfig: {
          ...prev.ranksConfig,
          ...next,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applyLoginPopup = useCallback((next: Partial<LoginPopupConfig>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        loginPopup: {
          ...prev.loginPopup,
          ...next,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applySocialMedia = useCallback((next: Partial<SocialMediaConfig>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        socialMedia: {
          ...prev.socialMedia,
          ...next,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applyMaintenance = useCallback((next: Partial<MaintenanceConfig>) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        maintenance: {
          ...prev.maintenance,
          ...next,
        },
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const applyRevenueResetAt = useCallback((tsMs: number) => {
    setConfig((prev) => {
      const merged: CachedAppConfig = {
        ...prev,
        revenueResetAt: tsMs,
      };
      writeCachedConfig(merged);
      return merged;
    });
  }, []);

  const resetBrandingDefaults = useCallback(() => {
    setConfig((prev) => {
      const merged = { ...prev, branding: DEFAULT_CONFIG.branding };
      writeCachedConfig(merged);
      return merged;
    });
    return DEFAULT_CONFIG.branding;
  }, []);

  useEffect(() => {
    document.title = `${config.branding.appName} - Free Fire Esports`;
  }, [config.branding.appName]);

  useEffect(() => {
    let unsubSettings: (() => void) | null = null;
    let unsubPopup: (() => void) | null = null;
    let unsubMaintenance: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (unsubSettings) {
        unsubSettings();
        unsubSettings = null;
      }
      if (unsubPopup) {
        unsubPopup();
        unsubPopup = null;
      }
      if (unsubMaintenance) {
        unsubMaintenance();
        unsubMaintenance = null;
      }

      if (!firebaseUser) return;

      unsubSettings = onSnapshot(
        doc(db, 'appSettings', 'referral_support'),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          setConfig((prev) => {
            const sm = data?.socialMedia;
            const next: CachedAppConfig = {
              branding: data?.branding
                ? {
                    appName: data.branding.appName || DEFAULT_APP_NAME,
                    logoUrl: data.branding.logoUrl || DEFAULT_APP_LOGO,
                  }
                : prev.branding,
              walletLimits: data?.walletLimits
                ? (() => {
                    const minDep = sanitizePositiveNumber(
                      data.walletLimits.minDeposit,
                      DEFAULT_CONFIG.walletLimits.minDeposit
                    );
                    const minWith = sanitizePositiveNumber(
                      data.walletLimits.minWithdraw,
                      DEFAULT_CONFIG.walletLimits.minWithdraw
                    );
                    return {
                      minDeposit: minDep,
                      maxDeposit: Math.max(
                        minDep,
                        sanitizePositiveNumber(data.walletLimits.maxDeposit, DEFAULT_CONFIG.walletLimits.maxDeposit)
                      ),
                      minWithdraw: minWith,
                      maxWithdraw: Math.max(
                        minWith,
                        sanitizePositiveNumber(data.walletLimits.maxWithdraw, DEFAULT_CONFIG.walletLimits.maxWithdraw)
                      ),
                    };
                  })()
                : prev.walletLimits,
              support: data?.support
                ? {
                    whatsapp: data.support.whatsapp ?? prev.support.whatsapp,
                    whatsappEnabled: data.support.whatsappEnabled !== false,
                    telegram: data.support.telegram ?? prev.support.telegram,
                    telegramEnabled: data.support.telegramEnabled !== false,
                    email: data.support.email ?? prev.support.email,
                    emailEnabled: data.support.emailEnabled !== false,
                  }
                : prev.support,
              announcement: data?.announcement
                ? {
                    enabled: data.announcement.enabled !== false,
                    text:
                      typeof data.announcement.text === 'string' && data.announcement.text.trim()
                        ? data.announcement.text
                        : `${(data?.branding?.appName || prev.branding.appName).toUpperCase()} — MAIN RULES & TELEGRAM CHANNEL`,
                    actionType: data.announcement.actionType === 'url' ? 'url' : 'rules',
                    actionUrl: typeof data.announcement.actionUrl === 'string' ? data.announcement.actionUrl : '',
                  }
                : prev.announcement,
              ranksConfig: data?.ranksConfig
                ? {
                    isVisible: data.ranksConfig.isVisible !== false,
                    title: typeof data.ranksConfig.title === 'string' && data.ranksConfig.title.trim() ? data.ranksConfig.title : DEFAULT_CONFIG.ranksConfig.title,
                    subtitle: typeof data.ranksConfig.subtitle === 'string' && data.ranksConfig.subtitle.trim() ? data.ranksConfig.subtitle : DEFAULT_CONFIG.ranksConfig.subtitle,
                    defaultPeriod: data.ranksConfig.defaultPeriod === 'monthly' ? 'monthly' : 'weekly',
                    minWinnings: Number.isFinite(Number(data.ranksConfig.minWinnings)) && Number(data.ranksConfig.minWinnings) >= 0 ? Number(data.ranksConfig.minWinnings) : 0,
                    rank1Prize: typeof data.ranksConfig.rank1Prize === 'string' ? data.ranksConfig.rank1Prize : '',
                    rank2Prize: typeof data.ranksConfig.rank2Prize === 'string' ? data.ranksConfig.rank2Prize : '',
                    rank3Prize: typeof data.ranksConfig.rank3Prize === 'string' ? data.ranksConfig.rank3Prize : '',
                    ranksResetAt: toTimestampMs(data.ranksConfig.ranksResetAt),
                  }
                : prev.ranksConfig,
              loginPopup: data?.loginPopup && !prev.loginPopup.updatedAt
                ? {
                    enabled: data.loginPopup.enabled === true,
                    title: typeof data.loginPopup.title === 'string' ? data.loginPopup.title : '',
                    message: typeof data.loginPopup.message === 'string' ? data.loginPopup.message : '',
                    imageUrl: typeof data.loginPopup.imageUrl === 'string' ? data.loginPopup.imageUrl : '',
                    buttonText: typeof data.loginPopup.buttonText === 'string' && data.loginPopup.buttonText.trim() ? data.loginPopup.buttonText : 'Got It',
                    actionUrl: typeof data.loginPopup.actionUrl === 'string' ? data.loginPopup.actionUrl : '',
                    updatedAt: toTimestampMs(data.loginPopup.updatedAt),
                  }
                : prev.loginPopup,
              socialMedia: sm
                ? {
                    enabled: sm.enabled !== false,
                    instagram: typeof sm.instagram === 'string' ? sm.instagram : '',
                    instagramEnabled: sm.instagramEnabled !== false,
                    youtube: typeof sm.youtube === 'string' ? sm.youtube : '',
                    youtubeEnabled: sm.youtubeEnabled !== false,
                    telegram: typeof sm.telegram === 'string' ? sm.telegram : '',
                    telegramEnabled: sm.telegramEnabled !== false,
                    discord: typeof sm.discord === 'string' ? sm.discord : '',
                    discordEnabled: sm.discordEnabled !== false,
                    facebook: typeof sm.facebook === 'string' ? sm.facebook : '',
                    facebookEnabled: sm.facebookEnabled !== false,
                    whatsappChannel: typeof sm.whatsappChannel === 'string' ? sm.whatsappChannel : '',
                    whatsappChannelEnabled: sm.whatsappChannelEnabled !== false,
                    x: typeof sm.x === 'string' ? sm.x : '',
                    xEnabled: sm.xEnabled !== false,
                  }
                : prev.socialMedia,
              maintenance: prev.maintenance,
              revenueResetAt: toTimestampMs(data?.adminStats?.revenueResetAt) || prev.revenueResetAt,
            };
            writeCachedConfig(next);
            return next;
          });
        },
        () => {
          // Keep cached settings if snapshot fails
        }
      );

      unsubPopup = onSnapshot(
        doc(db, 'appSettings', 'login_popup'),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          setConfig((prev) => {
            const next: CachedAppConfig = {
              ...prev,
              loginPopup: {
                enabled: data?.enabled === true,
                title: typeof data?.title === 'string' ? data.title : '',
                message: typeof data?.message === 'string' ? data.message : '',
                imageUrl: typeof data?.imageUrl === 'string' ? data.imageUrl : '',
                buttonText: typeof data?.buttonText === 'string' && data.buttonText.trim() ? data.buttonText : 'Got It',
                actionUrl: typeof data?.actionUrl === 'string' ? data.actionUrl : '',
                updatedAt: toTimestampMs(data?.updatedAt),
              },
            };
            writeCachedConfig(next);
            return next;
          });
        },
        () => {
          // Keep cached login popup if snapshot fails
        }
      );

      unsubMaintenance = onSnapshot(
        doc(db, 'appSettings', 'maintenance'),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          setConfig((prev) => {
            const next: CachedAppConfig = {
              ...prev,
              maintenance: {
                enabled: data?.enabled === true,
                title: typeof data?.title === 'string' && data.title.trim() ? data.title : DEFAULT_CONFIG.maintenance.title,
                message: typeof data?.message === 'string' && data.message.trim() ? data.message : DEFAULT_CONFIG.maintenance.message,
                imageUrl: typeof data?.imageUrl === 'string' ? data.imageUrl : '',
                buttonText: typeof data?.buttonText === 'string' && data.buttonText.trim() ? data.buttonText : 'Join Updates Channel',
                actionUrl: typeof data?.actionUrl === 'string' ? data.actionUrl : '',
                updatedAt: toTimestampMs(data?.updatedAt),
              },
            };
            writeCachedConfig(next);
            return next;
          });
        },
        () => {
          // Keep cached maintenance config if snapshot fails
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubSettings) unsubSettings();
      if (unsubPopup) unsubPopup();
      if (unsubMaintenance) unsubMaintenance();
    };
  }, []);

  return (
    <BrandingContext.Provider
      value={{
        appName: config.branding.appName,
        logoUrl: config.branding.logoUrl,
        walletLimits: config.walletLimits,
        support: config.support,
        announcement: config.announcement,
        ranksConfig: config.ranksConfig,
        loginPopup: config.loginPopup,
        socialMedia: config.socialMedia,
        maintenance: config.maintenance,
        revenueResetAt: config.revenueResetAt,
        updateLocalBranding: applyBranding,
        updateLocalWalletLimits: applyWalletLimits,
        updateLocalSupport: applySupport,
        updateLocalAnnouncement: applyAnnouncement,
        updateLocalRanksConfig: applyRanksConfig,
        updateLocalLoginPopup: applyLoginPopup,
        updateLocalSocialMedia: applySocialMedia,
        updateLocalMaintenance: applyMaintenance,
        updateLocalRevenueResetAt: applyRevenueResetAt,
        resetBrandingDefaults,
      }}
    >
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
