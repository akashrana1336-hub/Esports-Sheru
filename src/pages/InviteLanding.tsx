import { useEffect, useMemo, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Download,
  Gamepad2,
  ShieldCheck,
  Smartphone,
  Ticket,
  Trophy,
  Zap,
} from 'lucide-react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useBranding } from '../context/BrandingContext';
import SafeImage from '../components/SafeImage';
import { usePWAInstall } from '../hooks/usePWAInstall';

const HERO_ARTWORK_PATH =
  '/assets/aistudio/Sheru_Esports__White_Lion_Battle_Royale_c906d3ba.png';
const SECONDARY_ARTWORK_PATH =
  '/assets/aistudio/Sheru_Esports_Free_Fire_India_Tournament_Poster_af20a7fe.png';

interface ApkReleaseMeta {
  hasApk: boolean;
  apkDownloadUrl: string;
  apkFileName: string;
  versionName: string;
  versionCode: number;
  packageId: string;
  apkSizeBytes: number;
  appName?: string;
  updatedAt?: number;
}

interface InviteLandingProps {
  isLoggedIn: boolean;
}

function formatApkSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Ready to Install';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function InviteLanding({ isLoggedIn }: InviteLandingProps) {
  const { refCode } = useParams<{ refCode: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { appName: brandAppName, logoUrl } = useBranding();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const isDirectDownloadRoute = location.pathname.startsWith('/download');
  const rawQueryRef = searchParams.get('ref') || searchParams.get('invite') || '';
  const cleanRef = useMemo(() => {
    const candidate = refCode || rawQueryRef;
    try {
      return candidate ? decodeURIComponent(candidate).trim() : '';
    } catch {
      return candidate.trim();
    }
  }, [refCode, rawQueryRef]);

  const [apkMeta, setApkMeta] = useState<ApkReleaseMeta>({
    hasApk: false,
    apkDownloadUrl: '',
    apkFileName: 'Sheru-Esports.apk',
    versionName: '1.0.0',
    versionCode: 1,
    packageId: 'com.sheruesports.app',
    apkSizeBytes: 0,
  });
  const [loadingApk, setLoadingApk] = useState(true);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  // Persist invite referral code across both localStorage & cookie
  useEffect(() => {
    if (!cleanRef) return;
    try {
      localStorage.setItem('sheru_esports_ref', cleanRef);
    } catch {
      // ignore storage errors
    }
    try {
      document.cookie = `sheru_ref=${encodeURIComponent(
        cleanRef
      )}; max-age=604800; path=/; SameSite=Lax`;
    } catch {
      // ignore cookie errors
    }
  }, [cleanRef]);

  // Fetch latest APK published/downloaded by Admin from both backend API & Firestore webapp_config
  useEffect(() => {
    let active = true;

    const mergeReleaseData = (incoming: Partial<ApkReleaseMeta> | null | undefined) => {
      if (!active || !incoming) return;
      const downloadUrl =
        typeof incoming.apkDownloadUrl === 'string' ? incoming.apkDownloadUrl.trim() : '';
      const hasUrl = Boolean(downloadUrl) && (incoming.hasApk !== false || Boolean(downloadUrl));

      setApkMeta((prev) => ({
        hasApk: prev.hasApk || hasUrl,
        apkDownloadUrl: downloadUrl || prev.apkDownloadUrl,
        apkFileName:
          (typeof incoming.apkFileName === 'string' && incoming.apkFileName.trim()) ||
          prev.apkFileName,
        versionName:
          (typeof incoming.versionName === 'string' && incoming.versionName.trim()) ||
          prev.versionName,
        versionCode:
          typeof incoming.versionCode === 'number' && incoming.versionCode > 0
            ? incoming.versionCode
            : prev.versionCode,
        packageId:
          (typeof incoming.packageId === 'string' && incoming.packageId.trim()) ||
          prev.packageId,
        apkSizeBytes:
          typeof incoming.apkSizeBytes === 'number' && incoming.apkSizeBytes > 0
            ? incoming.apkSizeBytes
            : prev.apkSizeBytes,
        appName:
          (typeof incoming.appName === 'string' && incoming.appName.trim()) || prev.appName,
        updatedAt:
          typeof incoming.updatedAt === 'number' && incoming.updatedAt > 0
            ? incoming.updatedAt
            : prev.updatedAt,
      }));
    };

    const loadServerLatest = async () => {
      try {
        const res = await fetch('/api/webapp/latest', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json?.hasApk && json?.apkDownloadUrl) {
            mergeReleaseData({
              hasApk: true,
              apkDownloadUrl: json.apkDownloadUrl,
              apkFileName: json.apkFileName,
              versionName: json.versionName,
              versionCode: json.versionCode,
              packageId: json.packageId,
              apkSizeBytes: json.apkSizeBytes,
              appName: json.appName,
              updatedAt: json.updatedAt,
            });
          }
        }
      } catch {
        // ignore backend fetch fallback errors
      } finally {
        if (active) setLoadingApk(false);
      }
    };

    void loadServerLatest();

    const configRef = doc(db, 'appSettings', 'webapp_config');
    const parseDocConfig = (data: Record<string, any> | undefined) => {
      if (!data) return;
      const lastBuild = data.lastBuild || {};
      const hostedApkUrl =
        typeof data.hostedApkUrl === 'string' ? data.hostedApkUrl.trim() : '';
      const buildApkUrl =
        typeof lastBuild.apkDownloadUrl === 'string' ? lastBuild.apkDownloadUrl.trim() : '';
      const resolvedUrl = hostedApkUrl || (buildApkUrl.startsWith('https://') ? buildApkUrl : '');

      mergeReleaseData({
        hasApk: Boolean(resolvedUrl),
        apkDownloadUrl: resolvedUrl,
        apkFileName: lastBuild.apkFileName || `${data.appName || brandAppName}.apk`,
        versionName: lastBuild.versionName || data.versionName || '1.0.0',
        versionCode: Number(lastBuild.versionCode || data.versionCode || 1),
        packageId: data.packageId || 'com.sheruesports.app',
        apkSizeBytes: Number(lastBuild.apkSizeBytes || 0),
        appName: data.appName || brandAppName,
        updatedAt: Number(lastBuild.builtAt || data.updatedAt || 0),
      });
    };

    getDoc(configRef)
      .then((snap) => {
        if (snap.exists()) parseDocConfig(snap.data());
      })
      .catch(() => {});

    const unsub = onSnapshot(
      configRef,
      (snap) => {
        if (snap.exists()) parseDocConfig(snap.data());
      },
      () => {}
    );

    return () => {
      active = false;
      unsub();
    };
  }, [brandAppName]);

  // If an already signed-in player visits an /invite/ link, send them into the arena cleanly.
  // Keep /download viewable even when signed in so players & Admin can inspect/download anytime.
  if (isLoggedIn && !isDirectDownloadRoute) {
    return <Navigate to="/home" replace />;
  }

  const displayAppName = apkMeta.appName || brandAppName || 'Sheru Esports';
  const signupPath = cleanRef ? `/signup?ref=${encodeURIComponent(cleanRef)}` : '/signup';
  const loginPath = isLoggedIn ? '/home' : '/login';
  const hasDownloadableApk = Boolean(apkMeta.hasApk && apkMeta.apkDownloadUrl);

  const handleFallbackInstall = async () => {
    setInstallNotice(null);
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        setInstallNotice('App added to your device home screen.');
        return;
      }
    }
    if (isIOS) {
      setInstallNotice('On iPhone/iPad: tap Safari Share -> Add to Home Screen.');
      return;
    }
    navigate(isLoggedIn ? '/home' : signupPath, { replace: true });
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#07080d] text-zinc-100 font-sans antialiased selection:bg-amber-500/30">
      {/* 1. Three-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#07080d]/92 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <a
            href="#top"
            className="text-lg sm:text-xl font-display font-black tracking-tight text-white whitespace-nowrap shrink-0 flex items-center gap-2.5"
          >
            <span className="w-8 h-8 rounded-lg overflow-hidden border border-amber-500/40 bg-black shrink-0">
              <SafeImage src={logoUrl} alt={displayAppName} className="w-full h-full object-cover" />
            </span>
            <span>{displayAppName}</span>
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Download page sections"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400"
          >
            <a
              href="#formats"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Formats
            </a>
            <a
              href="#capabilities"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#install-guide"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Install Guide
            </a>
            <a
              href="#get-started"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Account
            </a>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            {hasDownloadableApk ? (
              <a
                href={apkMeta.apkDownloadUrl}
                download={apkMeta.apkFileName || `${displayAppName}.apk`}
                onClick={() => setDownloadStarted(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold tracking-wide transition-colors whitespace-nowrap shrink-0"
              >
                <Download size={14} />
                <span>Download APK</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => navigate(isLoggedIn ? '/home' : signupPath)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold tracking-wide transition-colors whitespace-nowrap shrink-0"
              >
                <span>{isLoggedIn ? 'Open Arena' : 'Join Now'}</span>
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* 2. Hero Split */}
        <section className="py-10 sm:py-14 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              {/* Unboxed typographic release metadata */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                <span className="text-amber-400 font-semibold">Official Android App</span>
                <span aria-hidden="true">·</span>
                <span>Version {apkMeta.versionName}</span>
                {hasDownloadableApk && apkMeta.apkSizeBytes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{formatApkSize(apkMeta.apkSizeBytes)}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Android 8.0+</span>
              </div>

              <h1 className="font-display font-black tracking-tight text-white leading-[1.06] text-[clamp(2.25rem,4vw,3.65rem)] [text-wrap:balance]">
                Play Daily Mobile Tournaments on {displayAppName}
              </h1>

              <p className="text-[15px] sm:text-base text-zinc-300 leading-relaxed max-w-[60ch]">
                Download the official Android APK for fast custom room alerts, verified slot
                registration, fair-play scoring, and direct UPI payouts in one dedicated app.
              </p>

              {/* Friend Invite Confirmation Strip (when arrived via referral link) */}
              {cleanRef && (
                <div className="p-4 rounded-xl bg-[#0e1422] border border-amber-500/30 flex items-center justify-between gap-4 max-w-xl">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                      <Ticket size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-amber-300">
                        Friend Invite Code Applied
                      </p>
                      <p className="text-sm font-mono font-bold text-white truncate tabular-nums">
                        {cleanRef}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400 shrink-0">
                    <CheckCircle2 size={16} />
                    <span>Bonus Locked</span>
                  </div>
                </div>
              )}

              {/* Primary CTA & Secondary Action */}
              <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-3 max-w-xl">
                {hasDownloadableApk ? (
                  <a
                    href={apkMeta.apkDownloadUrl}
                    download={apkMeta.apkFileName || `${displayAppName}.apk`}
                    onClick={() => setDownloadStarted(true)}
                    className="min-h-[52px] px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-sm font-bold flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap shrink-0 shadow-lg shadow-amber-500/15"
                  >
                    <Download size={18} />
                    <span>
                      {loadingApk
                        ? 'Preparing Latest APK...'
                        : `Download Android APK (${apkMeta.apkSizeBytes > 0 ? formatApkSize(apkMeta.apkSizeBytes) : `v${apkMeta.versionName}`})`}
                    </span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleFallbackInstall}
                    disabled={loadingApk}
                    className="min-h-[52px] px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-sm font-bold flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap shrink-0 shadow-lg shadow-amber-500/15 disabled:opacity-70"
                  >
                    {isInstallable ? <Download size={18} /> : <Smartphone size={18} />}
                    <span>
                      {loadingApk
                        ? 'Checking Latest Release...'
                        : isInstallable
                        ? 'Install Official App'
                        : isInstalled
                        ? 'Open Tournament Arena'
                        : 'Get App & Sign Up'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigate(isLoggedIn ? '/home' : signupPath)}
                  className="min-h-[52px] px-5 py-3 rounded-xl bg-[#101624] hover:bg-[#172035] border border-white/15 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{isLoggedIn ? 'Enter Arena' : 'Sign Up & Claim Bonus'}</span>
                  <ArrowRight size={16} />
                </button>
              </div>

              {downloadStarted && hasDownloadableApk && (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 max-w-xl flex items-start gap-2.5">
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-emerald-300">
                      Download started ({apkMeta.apkFileName})
                    </p>
                    <p className="text-zinc-300 mt-0.5 leading-relaxed">
                      Once downloaded, open the APK file from your browser Downloads to install.{' '}
                      {cleanRef ? `Your invite code (${cleanRef}) is saved automatically.` : ''}
                    </p>
                  </div>
                </div>
              )}

              {installNotice && (
                <p className="text-xs font-medium text-amber-300">{installNotice}</p>
              )}

              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400 pt-1">
                <span>
                  Package: <span className="font-mono text-zinc-200">{apkMeta.packageId}</span>
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => navigate(loginPath)}
                  className="text-zinc-200 hover:text-amber-400 underline underline-offset-4 transition-colors"
                >
                  {isLoggedIn ? 'Go to Dashboard' : 'Already registered? Sign In'}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Hero Artwork */}
          <div className="lg:col-span-5 flex">
            <div className="relative w-full min-h-[280px] lg:h-full rounded-2xl overflow-hidden border border-white/10 bg-[#0d121d]">
              <SafeImage
                src={HERO_ARTWORK_PATH}
                alt={`${displayAppName} competitive esports showcase`}
                className="w-full h-full object-cover object-top"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#07080d] via-[#07080d]/25 to-transparent"
              />
              <div className="absolute inset-x-0 bottom-0 p-5 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-amber-400">
                    Verified Mobile Arena
                  </p>
                  <p className="text-base font-display font-bold text-white mt-0.5">
                    Custom Rooms Every Hour
                  </p>
                </div>
                <span className="text-xs font-mono text-zinc-200 tabular-nums">
                  v{apkMeta.versionName}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Full-Width 4-Column Arena Highlights Strip */}
        <section
          id="formats"
          className="border-y border-white/10 py-6 grid grid-cols-2 lg:grid-cols-4 gap-6"
        >
          <div className="space-y-1">
            <p className="text-xs text-zinc-400">Battle Royale</p>
            <p className="text-lg font-display font-bold text-white tabular-nums">
              Solo · Duo · Squad
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-zinc-400">Clash &amp; Duel</p>
            <p className="text-lg font-display font-bold text-white tabular-nums">
              4v4 · 1v1 Lone Wolf
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-zinc-400">Room Credentials</p>
            <p className="text-lg font-display font-bold text-white tabular-nums">
              10 min Pre-Match
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-zinc-400">Wallet Payouts</p>
            <p className="text-lg font-display font-bold text-amber-400 tabular-nums">
              UPI &amp; Bank Direct
            </p>
          </div>
        </section>

        {/* 4. Asymmetric Capabilities Section */}
        <section id="capabilities" className="py-12 sm:py-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold text-amber-400">Built for Mobile Players</p>
            <h2 className="text-2xl sm:text-3xl font-display font-black text-white [text-wrap:balance]">
              Everything Needed for Smooth Match Entry and Fast Payouts
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Marquee Wide Card (2 columns) */}
            <div className="md:col-span-2 p-6 rounded-2xl bg-[#0c101b] border border-white/10 flex flex-col sm:flex-row gap-6 items-center justify-between">
              <div className="space-y-3 flex-1">
                <span className="text-xs font-mono text-amber-400">01. Live Match Rooms</span>
                <h3 className="text-xl font-display font-bold text-white">
                  Instant Room ID &amp; Password Delivery
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Only players registered in a tournament receive live Room ID &amp; Password
                  notifications directly on their phone before match start—no missed lobbies.
                </p>
                <div className="flex items-center gap-2 text-xs text-zinc-400 pt-1">
                  <Bell size={14} className="text-amber-400 shrink-0" />
                  <span>Direct match alerts for registered squads</span>
                </div>
              </div>
              <div className="w-full sm:w-44 aspect-[3/4] rounded-xl overflow-hidden border border-white/10 bg-black shrink-0">
                <SafeImage
                  src={SECONDARY_ARTWORK_PATH}
                  alt="Tournament poster"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            {/* Single Column Card */}
            <div className="p-6 rounded-2xl bg-[#0c101b] border border-white/10 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <span className="text-xs font-mono text-amber-400">02. Instant Wallet</span>
                <h3 className="text-xl font-display font-bold text-white">
                  UPI Deposits &amp; Verified Withdrawals
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Add tournament coins in seconds via UPI and withdraw match winnings straight to
                  your saved UPI ID or bank account.
                </p>
              </div>
              <div className="pt-3 border-t border-white/10 flex items-center gap-2 text-xs text-zinc-300">
                <Zap size={14} className="text-emerald-400 shrink-0" />
                <span>Automated deposit verification</span>
              </div>
            </div>

            {/* Single Column Card */}
            <div className="p-6 rounded-2xl bg-[#0c101b] border border-white/10 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <span className="text-xs font-mono text-amber-400">03. Anti-Cheat Arena</span>
                <h3 className="text-xl font-display font-bold text-white">
                  Verified Mobile Fair Play
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Strict IP device protection, slot verification by registered IGN, and automatic 100%
                  refunds if any custom room is cancelled.
                </p>
              </div>
              <div className="pt-3 border-t border-white/10 flex items-center gap-2 text-xs text-zinc-300">
                <ShieldCheck size={14} className="text-amber-400 shrink-0" />
                <span>Fair scoring &amp; kill proof review</span>
              </div>
            </div>

            {/* Wide Card (2 columns) */}
            <div className="md:col-span-2 p-6 rounded-2xl bg-[#0c101b] border border-white/10 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <span className="text-xs font-mono text-amber-400">04. Squad Referral Program</span>
                <h3 className="text-xl font-display font-bold text-white">
                  Share Your Link &amp; Earn Instant Rewards
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed max-w-2xl">
                  Every friend who opens your personal invite link gets directed right here to
                  download the latest official APK with your referral bonus locked automatically upon
                  registration.
                </p>
              </div>
              <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-4 text-xs text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Trophy size={14} className="text-amber-400" />
                  Weekly &amp; Monthly Ranks
                </span>
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1.5">
                  <Gamepad2 size={14} className="text-amber-400" />
                  All Game Modes Supported
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Simple 3-Step Install Guide */}
        <section id="install-guide" className="py-12 border-t border-white/10 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-amber-400">3-Step Android Setup</p>
              <h2 className="text-2xl font-display font-black text-white">
                How to Install the APK
              </h2>
            </div>
            {hasDownloadableApk && (
              <span className="text-xs font-mono text-zinc-400 tabular-nums">
                Latest build: {apkMeta.apkFileName}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-[#0c101b] border border-white/10 space-y-2">
              <p className="text-xs font-mono font-bold text-amber-400">01. Download File</p>
              <p className="text-sm font-semibold text-white">Tap Download Android APK</p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Save the official signed <span className="font-mono text-zinc-300">.apk</span>{' '}
                installer directly to your Android phone.
              </p>
            </div>
            <div className="p-5 rounded-xl bg-[#0c101b] border border-white/10 space-y-2">
              <p className="text-xs font-mono font-bold text-amber-400">02. Confirm Install</p>
              <p className="text-sm font-semibold text-white">Allow Browser Installation</p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Open the downloaded APK and tap Install (enable &ldquo;Install unknown apps&rdquo;
                for your browser if prompted once).
              </p>
            </div>
            <div className="p-5 rounded-xl bg-[#0c101b] border border-white/10 space-y-2">
              <p className="text-xs font-mono font-bold text-amber-400">03. Enter Arena</p>
              <p className="text-sm font-semibold text-white">Create Account &amp; Play</p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Sign up with Google or Email inside the app. If you came through a friend&apos;s
                link, your invite bonus applies automatically.
              </p>
            </div>
          </div>
        </section>

        {/* 6. Final Action Band */}
        <section
          id="get-started"
          className="my-8 p-6 sm:p-8 rounded-2xl bg-[#0e1422] border border-amber-500/25 flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
        >
          <div className="space-y-1.5">
            <h2 className="text-xl sm:text-2xl font-display font-black text-white">
              Ready to Drop into the Next Custom Room?
            </h2>
            <p className="text-sm text-zinc-300">
              {cleanRef
                ? `Invite code ${cleanRef} is ready — download the APK or register your account right away.`
                : `Download the latest ${displayAppName} APK or register directly from your device.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {hasDownloadableApk && (
              <a
                href={apkMeta.apkDownloadUrl}
                download={apkMeta.apkFileName || `${displayAppName}.apk`}
                onClick={() => setDownloadStarted(true)}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Download size={16} />
                <span>Download APK</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => navigate(isLoggedIn ? '/home' : signupPath)}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <span>{isLoggedIn ? 'Open Arena' : 'Create Player Account'}</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </section>

        {/* Quiet Footer */}
        <footer className="py-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-zinc-300">{displayAppName}</span>
            <span aria-hidden="true">·</span>
            <span>Official App Download Portal</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="hover:text-zinc-200 transition-colors"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => navigate(signupPath)}
              className="hover:text-zinc-200 transition-colors"
            >
              Register
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
}
