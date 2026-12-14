import React, { useEffect, useRef, useState } from 'react';
import {
  Smartphone,
  Download,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Bell,
  MapPin,
  Upload,
  KeyRound,
  Cpu,
  Globe,
  ExternalLink,
  RefreshCw,
  FileArchive,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { doc, setDoc } from 'firebase/firestore';
import SafeImage from './SafeImage';

interface LastBuildInfo {
  buildId: string;
  apkFileName: string;
  aabFileName?: string | null;
  apkSizeBytes: number;
  builtAt: number;
  appVersion: string;
  versionCode: number;
  packageId: string;
  engine: 'twa_customtabs' | 'webview';
  sha256Fingerprint?: string;
  appUrl: string;
  apkDownloadUrl?: string;
  aabDownloadUrl?: string | null;
}

interface WebAppConfigState {
  appName: string;
  shortName: string;
  description: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  appUrl: string;
  engine: 'twa_customtabs' | 'webview';
  display: 'standalone' | 'fullscreen';
  orientation: 'portrait' | 'default';
  themeColor: string;
  backgroundColor: string;
  iconUrl: string;
  maskableIconUrl: string;
  enableNotifications: boolean;
  enableLocation: boolean;
  enableSiteSettingsShortcut: boolean;
  splashFadeMs: number;
  signingMode: 'auto' | 'reuse' | 'unsigned';
  publishToUsers: boolean;
  sha256Fingerprint: string;
  hostedApkUrl?: string;
  lastBuild: LastBuildInfo | null;
}

const PUBLISHED_DEFAULT_URL =
  'https://ais-pre-jl63n2waao2hfppbmjfwbh-116873627754.asia-southeast1.run.app';

const DEFAULT_CONFIG: WebAppConfigState = {
  appName: 'Sheru Esports',
  shortName: 'SheruEsports',
  description:
    'Official Sheru Esports tournament arena. Join daily BR, Clash Squad, and Lone Wolf custom rooms.',
  packageId: 'com.sheruesports.app',
  versionName: '1.0.0',
  versionCode: 1,
  appUrl: PUBLISHED_DEFAULT_URL,
  engine: 'twa_customtabs',
  display: 'standalone',
  orientation: 'portrait',
  themeColor: '#07080d',
  backgroundColor: '#07080d',
  iconUrl: '/app-icon-512.png',
  maskableIconUrl: '/app-icon-maskable.png',
  enableNotifications: true,
  enableLocation: false,
  enableSiteSettingsShortcut: true,
  splashFadeMs: 300,
  signingMode: 'auto',
  publishToUsers: true,
  sha256Fingerprint: '',
  hostedApkUrl: '',
  lastBuild: null,
};

export default function AdminWebAppBuilderTab() {
  const [config, setConfig] = useState<WebAppConfigState>(DEFAULT_CONFIG);
  const [hasSavedKeystore, setHasSavedKeystore] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [copiedDownloadPage, setCopiedDownloadPage] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [buildState, setBuildState] = useState<{
    active: boolean;
    buildId: string | null;
    status: string;
    progress: number;
    logs: string[];
    error: string | null;
    result: LastBuildInfo | null;
  }>({
    active: false,
    buildId: null,
    status: 'idle',
    progress: 0,
    logs: [],
    error: null,
    result: null,
  });

  const iconInputRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  const getToken = async (): Promise<string> => {
    const token = await auth.currentUser?.getIdToken(true);
    if (!token) throw new Error('Admin login session expired. Please sign in again.');
    return token;
  };

  useEffect(() => {
    const loadConfig = async () => {
      setLoadingConfig(true);
      try {
        const token = await getToken();
        const res = await fetch('/api/webapp/config', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (res.ok && data?.config && isMountedRef.current) {
          setConfig({ ...DEFAULT_CONFIG, ...data.config });
          setHasSavedKeystore(Boolean(data.hasSavedKeystore));
        }
      } catch (err: any) {
        if (isMountedRef.current) {
          setFeedback({ type: 'error', text: err?.message || 'Could not load WebApp Builder config.' });
        }
      } finally {
        if (isMountedRef.current) setLoadingConfig(false);
      }
    };
    loadConfig();
  }, []);

  const syncSummaryToFirestore = async (cfg: WebAppConfigState) => {
    try {
      const apkFileName = cfg.lastBuild?.apkFileName || '';
      const apkDownloadUrl =
        cfg.hostedApkUrl?.trim() ||
        cfg.lastBuild?.apkDownloadUrl ||
        (apkFileName ? `/api/webapp/download/${encodeURIComponent(apkFileName)}` : '');
      await setDoc(
        doc(db, 'appSettings', 'webapp_config'),
        {
          appName: cfg.appName,
          shortName: cfg.shortName,
          packageId: cfg.packageId,
          versionName: cfg.versionName,
          versionCode: cfg.versionCode,
          appUrl: cfg.appUrl,
          engine: cfg.engine,
          display: cfg.display,
          orientation: cfg.orientation,
          enableNotifications: cfg.enableNotifications,
          publishToUsers: cfg.publishToUsers,
          sha256Fingerprint: cfg.sha256Fingerprint || '',
          hostedApkUrl: cfg.hostedApkUrl?.trim() || '',
          lastBuild: cfg.lastBuild
            ? {
                ...cfg.lastBuild,
                apkDownloadUrl,
              }
            : null,
          updatedAt: Date.now(),
        },
        { merge: true }
      );
    } catch {
      // Non-fatal mirror write
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setFeedback(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/webapp/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save WebApp configuration.');
      }
      setConfig({ ...DEFAULT_CONFIG, ...data.config });
      setHasSavedKeystore(Boolean(data.hasSavedKeystore));
      await syncSummaryToFirestore(data.config);
      setFeedback({
        type: 'success',
        text: 'WebApp manifest, theme & Android configuration saved!',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Save failed.' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingIcon(true);
    setFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });

      const token = await getToken();
      const res = await fetch('/api/webapp/upload-icon', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ imageBase64: dataUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || 'Icon upload failed.');
      }
      setConfig((prev) => ({
        ...prev,
        iconUrl: data.url,
        maskableIconUrl: data.url,
      }));
      setFeedback({ type: 'success', text: 'App icon uploaded! Click Save or Build APK to apply.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Icon upload failed.' });
    } finally {
      setUploadingIcon(false);
      if (iconInputRef.current) iconInputRef.current.value = '';
    }
  };

  const pollBuildStatus = async (buildId: string) => {
    if (!isMountedRef.current) return;
    try {
      const token = await getToken();
      const res = await fetch(`/api/webapp/build-status/${encodeURIComponent(buildId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!isMountedRef.current) return;

      if (!res.ok) {
        setBuildState((prev) => ({
          ...prev,
          active: false,
          status: 'failed',
          error: data?.error || 'Could not retrieve build status.',
        }));
        return;
      }

      if (data.status === 'completed' && data.result) {
        setBuildState({
          active: false,
          buildId,
          status: 'completed',
          progress: 100,
          logs: data.logs || [],
          error: null,
          result: data.result,
        });
        const nextCfg: WebAppConfigState = {
          ...config,
          publishToUsers: true,
          sha256Fingerprint: data.result.sha256Fingerprint || config.sha256Fingerprint,
          lastBuild: data.result,
        };
        setConfig(nextCfg);
        await syncSummaryToFirestore(nextCfg);
        if (config.signingMode === 'auto') {
          setHasSavedKeystore(true);
        }
        setFeedback({
          type: 'success',
          text: `Android APK (${data.result.apkFileName}) built & auto-published to App Download Website!`,
        });
        return;
      }

      if (data.status === 'failed') {
        setBuildState({
          active: false,
          buildId,
          status: 'failed',
          progress: 100,
          logs: data.logs || [],
          error: data.error || 'APK build failed.',
          result: null,
        });
        return;
      }

      setBuildState((prev) => ({
        ...prev,
        active: true,
        status: data.status || 'building',
        progress: Number(data.progress || prev.progress),
        logs: Array.isArray(data.logs) ? data.logs : prev.logs,
      }));

      pollTimerRef.current = setTimeout(() => pollBuildStatus(buildId), 2000);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setBuildState((prev) => ({
        ...prev,
        active: false,
        status: 'failed',
        error: err?.message || 'Build polling interrupted.',
      }));
    }
  };

  const handleBuildApk = async () => {
    if (buildState.active) return;
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);

    setFeedback(null);
    setBuildState({
      active: true,
      buildId: null,
      status: 'preflight',
      progress: 8,
      logs: ['Validating Android package settings & verifying live HTTPS manifest...'],
      error: null,
      result: null,
    });

    try {
      const token = await getToken();
      await syncSummaryToFirestore(config);

      const res = await fetch('/api/webapp/build-apk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok || !data?.buildId) {
        throw new Error(data?.error || 'Failed to start APK build.');
      }

      setBuildState((prev) => ({
        ...prev,
        active: true,
        buildId: data.buildId,
        status: data.status || 'enqueued',
        progress: Number(data.progress || 15),
        logs: Array.isArray(data.logs) ? data.logs : prev.logs,
      }));

      pollTimerRef.current = setTimeout(() => pollBuildStatus(data.buildId), 2000);
    } catch (err: any) {
      setBuildState((prev) => ({
        ...prev,
        active: false,
        status: 'failed',
        progress: 0,
        error: err?.message || 'Could not start APK build.',
      }));
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isDevHost =
    currentOrigin.includes('localhost') ||
    currentOrigin.includes('127.0.0.1') ||
    currentOrigin.includes('ais-dev-');

  const activeApkDownloadUrl =
    buildState.result?.apkDownloadUrl ||
    (config.lastBuild?.apkFileName
      ? `/api/webapp/download/${encodeURIComponent(config.lastBuild.apkFileName)}`
      : null);

  const activeAabDownloadUrl =
    buildState.result?.aabDownloadUrl ||
    (config.lastBuild?.aabFileName
      ? `/api/webapp/download/${encodeURIComponent(config.lastBuild.aabFileName)}`
      : null);

  const latestBuildInfo = buildState.result || config.lastBuild;

  if (loadingConfig) {
    return (
      <div className="p-10 bg-neutral-900 border border-neutral-800 rounded-3xl flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-purple-400" />
        <p className="text-xs font-bold uppercase tracking-widest text-neutral-400">
          Loading WebApp &amp; APK Studio...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Summary Card */}
      <div className="p-5 bg-neutral-900 border border-purple-500/30 rounded-3xl space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-purple-600/20 border border-purple-500/35 flex items-center justify-center text-purple-400 shrink-0">
              <Smartphone size={22} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black uppercase tracking-tight text-white">
                WebApp &amp; Direct APK Builder
              </h3>
              <p className="text-[11px] text-neutral-400 leading-snug mt-0.5">
                Configure your Android package, engine &amp; permissions and generate a signed APK directly — zero GitHub setup required.
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-black uppercase tracking-wider whitespace-nowrap shrink-0">
            No GitHub
          </span>
        </div>

        {/* Ready APK Banner if a build already exists */}
        {latestBuildInfo && activeApkDownloadUrl && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                  Signed Android Build Ready
                </p>
                <p className="text-xs font-bold text-white truncate mt-0.5">
                  {latestBuildInfo.apkFileName}
                </p>
                <p className="text-[10px] text-neutral-300 font-mono tabular-nums mt-0.5">
                  v{latestBuildInfo.appVersion} (Code {latestBuildInfo.versionCode}) •{' '}
                  {(latestBuildInfo.apkSizeBytes / (1024 * 1024)).toFixed(2)} MB •{' '}
                  {latestBuildInfo.engine === 'webview' ? 'WebView Engine' : 'TWA Custom Tabs'}
                </p>
              </div>
              <CheckCircle2 size={22} className="text-emerald-400 shrink-0" />
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={activeApkDownloadUrl}
                download={latestBuildInfo.apkFileName}
                onClick={async () => {
                  const publishedCfg = { ...config, publishToUsers: true, lastBuild: latestBuildInfo };
                  setConfig(publishedCfg);
                  await syncSummaryToFirestore(publishedCfg);
                  try {
                    const token = await getToken();
                    await fetch('/api/webapp/config', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify(publishedCfg),
                    });
                  } catch {
                    // Non-fatal mirror sync
                  }
                }}
                className="flex-1 min-w-[160px] min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
              >
                <Download size={15} />
                Download APK (.apk)
              </a>
              {activeAabDownloadUrl && (
                <a
                  href={activeAabDownloadUrl}
                  download={latestBuildInfo.aabFileName || undefined}
                  className="min-h-[42px] px-3.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <FileArchive size={14} />
                  Play Bundle (.aab)
                </a>
              )}
            </div>
          </div>
        )}

        {/* Public Referral & App Download Website Quick Bar */}
        <div className="p-3.5 rounded-2xl bg-black/60 border border-neutral-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-wider text-amber-400">
              Public App Download Website Active
            </p>
            <p className="text-[11px] text-neutral-400 truncate">
              Referral links open the download website first — latest built APK updates here automatically.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/download`;
                navigator.clipboard.writeText(url).catch(() => {});
                setCopiedDownloadPage(true);
                setTimeout(() => setCopiedDownloadPage(false), 2000);
              }}
              className="px-3 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedDownloadPage ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              {copiedDownloadPage ? 'Copied' : 'Copy /download'}
            </button>
            <a
              href="/download"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/40 text-xs font-bold text-purple-200 flex items-center gap-1.5 whitespace-nowrap"
            >
              Open <ExternalLink size={13} />
            </a>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
              : 'bg-red-500/10 border-red-500/35 text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertCircle size={16} className="shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Identity & Versioning */}
      <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-4">
        <h4 className="text-xs font-black uppercase tracking-widest text-neutral-300 flex items-center gap-2">
          <Sparkles size={14} className="text-amber-400" />
          App Identity &amp; Versioning
        </h4>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              App Name *
            </label>
            <input
              type="text"
              value={config.appName}
              onChange={(e) => setConfig((prev) => ({ ...prev, appName: e.target.value }))}
              placeholder="Sheru Esports"
              className="w-full h-11 bg-black border border-neutral-800 focus:border-purple-500 rounded-xl px-3.5 text-xs font-bold text-white outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Launcher Short Name *
            </label>
            <input
              type="text"
              maxLength={20}
              value={config.shortName}
              onChange={(e) => setConfig((prev) => ({ ...prev, shortName: e.target.value }))}
              placeholder="SheruEsports"
              className="w-full h-11 bg-black border border-neutral-800 focus:border-purple-500 rounded-xl px-3.5 text-xs font-bold text-white outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
            Android Package Name (Application ID) *
          </label>
          <input
            type="text"
            value={config.packageId}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                packageId: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''),
              }))
            }
            placeholder="com.sheruesports.app"
            className="w-full h-11 bg-black border border-neutral-800 focus:border-purple-500 rounded-xl px-3.5 text-xs font-mono font-bold text-amber-300 outline-none"
          />
          <p className="text-[10px] text-neutral-500 ml-1">
            Format: lowercase dot-separated segments like <span className="font-mono text-neutral-300">com.sheruesports.app</span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Version Name *
            </label>
            <input
              type="text"
              value={config.versionName}
              onChange={(e) => setConfig((prev) => ({ ...prev, versionName: e.target.value }))}
              placeholder="1.0.0"
              className="w-full h-11 bg-black border border-neutral-800 focus:border-purple-500 rounded-xl px-3.5 text-xs font-mono font-bold text-white outline-none tabular-nums"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Version Code *
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                value={config.versionCode}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    versionCode: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                  }))
                }
                className="w-full h-11 bg-black border border-neutral-800 focus:border-purple-500 rounded-xl px-3.5 text-xs font-mono font-bold text-white outline-none tabular-nums"
              />
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({ ...prev, versionCode: (prev.versionCode || 1) + 1 }))
                }
                className="h-11 px-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-black text-white shrink-0"
                title="Increment Version Code"
              >
                +1
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Live App URL */}
      <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-widest text-neutral-300 flex items-center gap-2">
            <Globe size={14} className="text-sky-400" />
            Live Web App HTTPS URL
          </h4>
          <a
            href="/manifest.json"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] font-bold text-sky-400 hover:text-sky-300 flex items-center gap-1 whitespace-nowrap"
          >
            Preview Manifest <ExternalLink size={11} />
          </a>
        </div>

        <input
          type="url"
          value={config.appUrl}
          onChange={(e) => setConfig((prev) => ({ ...prev, appUrl: e.target.value }))}
          placeholder="https://your-published-app.run.app"
          className="w-full h-11 bg-black border border-neutral-800 focus:border-sky-500 rounded-xl px-3.5 text-xs font-mono text-white outline-none"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setConfig((prev) => ({ ...prev, appUrl: PUBLISHED_DEFAULT_URL }))}
            className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[10px] font-bold whitespace-nowrap"
          >
            Use Published App URL
          </button>
          {currentOrigin.startsWith('https://') && !isDevHost && (
            <button
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, appUrl: currentOrigin }))}
              className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[10px] font-bold whitespace-nowrap"
            >
              Use Current Domain
            </button>
          )}
        </div>

        <p className="text-[11px] text-neutral-400 leading-relaxed">
          APK points to this public <span className="font-mono text-neutral-200">https://</span> URL. Make sure your app is published so players can open it without any workspace login gate.
        </p>
      </div>

      {/* 3. Engine & Anti-Crash Options */}
      <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-4">
        <h4 className="text-xs font-black uppercase tracking-widest text-neutral-300 flex items-center gap-2">
          <Cpu size={14} className="text-emerald-400" />
          App Engine &amp; Crash Protection
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setConfig((prev) => ({ ...prev, engine: 'twa_customtabs' }))}
            className={`p-3.5 rounded-2xl border text-left transition-all ${
              config.engine === 'twa_customtabs'
                ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                : 'bg-black/60 border-neutral-800 text-neutral-400 hover:border-neutral-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase">TWA Custom Tabs</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500 text-black text-[9px] font-black uppercase">
                Recommended
              </span>
            </div>
            <p className="text-[11px] text-neutral-300 mt-1.5 leading-snug">
              Zero Google Login crashes, full UPI payment redirects &amp; native push support.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setConfig((prev) => ({ ...prev, engine: 'webview' }))}
            className={`p-3.5 rounded-2xl border text-left transition-all ${
              config.engine === 'webview'
                ? 'bg-purple-500/15 border-purple-500/50 text-white'
                : 'bg-black/60 border-neutral-800 text-neutral-400 hover:border-neutral-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase">WebView Fallback</span>
              <span className="px-2 py-0.5 rounded bg-neutral-800 text-neutral-300 text-[9px] font-bold uppercase">
                Classic
              </span>
            </div>
            <p className="text-[11px] text-neutral-400 mt-1.5 leading-snug">
              Runs inside Android WebView container when Chrome TWA is unavailable.
            </p>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Display Mode
            </label>
            <select
              value={config.display}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  display: e.target.value === 'fullscreen' ? 'fullscreen' : 'standalone',
                }))
              }
              className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-bold text-white outline-none focus:border-purple-500"
            >
              <option value="standalone">Standalone (Clean App Window)</option>
              <option value="fullscreen">Fullscreen (Immersive Mode)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Orientation
            </label>
            <select
              value={config.orientation}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  orientation: e.target.value === 'default' ? 'default' : 'portrait',
                }))
              }
              className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-bold text-white outline-none focus:border-purple-500"
            >
              <option value="portrait">Portrait Locked</option>
              <option value="default">Auto Rotate</option>
            </select>
          </div>
        </div>

        {/* Permissions & Publishing Toggles */}
        <div className="space-y-2 pt-1">
          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-black/60 border border-neutral-800 cursor-pointer">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell size={16} className="text-purple-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">Notification Permission &amp; Delegation</p>
                <p className="text-[10px] text-neutral-400 truncate">
                  Enables Android POST_NOTIFICATIONS &amp; TWA push alerts for matches/deposits
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={config.enableNotifications}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, enableNotifications: e.target.checked }))
              }
              className="w-4 h-4 accent-purple-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-black/60 border border-neutral-800 cursor-pointer">
            <div className="flex items-center gap-2.5 min-w-0">
              <MapPin size={16} className="text-sky-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">Location Delegation (Optional)</p>
                <p className="text-[10px] text-neutral-400 truncate">
                  Only enable if tournament verification needs geolocation
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={config.enableLocation}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, enableLocation: e.target.checked }))
              }
              className="w-4 h-4 accent-sky-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-black/60 border border-neutral-800 cursor-pointer">
            <div className="flex items-center gap-2.5 min-w-0">
              <Download size={16} className="text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">Auto-Publish APK to Download Website &amp; Profile</p>
                <p className="text-[10px] text-neutral-400 truncate">
                  Automatically updates the referral download page &amp; user menu with your latest APK
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={config.publishToUsers}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, publishToUsers: e.target.checked }))
              }
              className="w-4 h-4 accent-emerald-500 shrink-0"
            />
          </label>

          <div className="p-3.5 rounded-2xl bg-black/60 border border-neutral-800 space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 block">
              External APK Mirror URL (Optional Persistent Link)
            </label>
            <input
              type="url"
              value={config.hostedApkUrl || ''}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, hostedApkUrl: e.target.value }))
              }
              placeholder="https://... (optional backup APK download link if uploaded externally)"
              className="w-full h-10 bg-neutral-950 border border-neutral-800 focus:border-emerald-500 rounded-xl px-3 text-xs font-mono text-white outline-none"
            />
            <p className="text-[10px] text-neutral-500">
              Leave blank to serve the built APK directly from this server; paste an HTTPS APK link here if you also mirror builds on cloud storage.
            </p>
          </div>
        </div>
      </div>

      {/* 4. Branding, Theme Colors & Key Signing */}
      <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-4">
        <h4 className="text-xs font-black uppercase tracking-widest text-neutral-300 flex items-center gap-2">
          <KeyRound size={14} className="text-amber-400" />
          App Icon, Theme &amp; Signing
        </h4>

        <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-black/60 border border-neutral-800">
          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#07080d] border border-neutral-700 shrink-0">
            <SafeImage
              src={config.iconUrl || '/app-icon-512.png'}
              alt="APK Launcher Icon"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <p className="text-xs font-bold text-white">Android Launcher Icon (512x512 PNG)</p>
            <input
              ref={iconInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleIconUpload}
              className="hidden"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => iconInputRef.current?.click()}
                disabled={uploadingIcon}
                className="px-3 py-1.5 rounded-xl bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/40 text-purple-300 text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                {uploadingIcon ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                Upload Custom Icon
              </button>
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    iconUrl: '/app-icon-512.png',
                    maskableIconUrl: '/app-icon-maskable.png',
                  }))
                }
                className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-[11px] font-bold whitespace-nowrap"
              >
                Reset Default
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Theme / Status Bar Color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={config.themeColor}
                onChange={(e) => setConfig((prev) => ({ ...prev, themeColor: e.target.value }))}
                className="w-11 h-11 rounded-xl bg-black border border-neutral-800 cursor-pointer p-1"
              />
              <input
                type="text"
                value={config.themeColor}
                onChange={(e) => setConfig((prev) => ({ ...prev, themeColor: e.target.value }))}
                className="flex-1 h-11 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              Splash Background Color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={config.backgroundColor}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, backgroundColor: e.target.value }))
                }
                className="w-11 h-11 rounded-xl bg-black border border-neutral-800 cursor-pointer p-1"
              />
              <input
                type="text"
                value={config.backgroundColor}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, backgroundColor: e.target.value }))
                }
                className="flex-1 h-11 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              APK Signing Mode
            </label>
            <select
              value={config.signingMode}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  signingMode:
                    e.target.value === 'reuse' || e.target.value === 'unsigned'
                      ? e.target.value
                      : 'auto',
                }))
              }
              className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-bold text-white outline-none focus:border-purple-500"
            >
              <option value="auto">Auto-Signed Release Key (Fresh Install)</option>
              {hasSavedKeystore && (
                <option value="reuse">Reuse Saved Keystore (For App Updates)</option>
              )}
              <option value="unsigned">Unsigned APK (Manual Signing)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
              AssetLinks SHA-256 (Auto-Synced)
            </label>
            <input
              type="text"
              value={config.sha256Fingerprint}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, sha256Fingerprint: e.target.value.toUpperCase() }))
              }
              placeholder="Auto-filled after first signed APK build"
              className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3 text-[11px] font-mono text-emerald-300 outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 text-[11px] text-neutral-400">
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-400" />
            Digital Asset Links active at{' '}
            <a
              href="/.well-known/assetlinks.json"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-emerald-300"
            >
              /.well-known/assetlinks.json
            </a>
          </span>
        </div>
      </div>

      {/* Build Progress & Live Logs */}
      {(buildState.active || buildState.logs.length > 0 || buildState.error) && (
        <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {buildState.active ? (
                <Loader2 size={16} className="animate-spin text-amber-400" />
              ) : buildState.status === 'completed' ? (
                <CheckCircle2 size={16} className="text-emerald-400" />
              ) : (
                <AlertCircle size={16} className="text-red-400" />
              )}
              <span className="text-xs font-black uppercase tracking-wider text-white">
                {buildState.active
                  ? `Building Android APK (${buildState.progress}%)`
                  : buildState.status === 'completed'
                    ? 'APK Build Completed'
                    : 'Build Failed'}
              </span>
            </div>
            <span className="text-[11px] font-mono text-neutral-400 tabular-nums">
              {buildState.progress}%
            </span>
          </div>

          <div className="w-full h-2 rounded-full bg-black overflow-hidden border border-neutral-800">
            <div
              className={`h-full transition-all duration-500 ${
                buildState.status === 'failed'
                  ? 'bg-red-500'
                  : buildState.status === 'completed'
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-r from-amber-500 to-purple-500'
              }`}
              style={{ width: `${Math.max(5, buildState.progress)}%` }}
            />
          </div>

          {buildState.error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 leading-relaxed">
              {buildState.error}
            </div>
          )}

          {buildState.logs.length > 0 && (
            <div className="max-h-40 overflow-y-auto p-3 rounded-xl bg-black border border-neutral-800 font-mono text-[10px] text-neutral-300 space-y-1">
              {buildState.logs.slice(-14).map((line, i) => (
                <div key={i} className="break-all">
                  <span className="text-neutral-600 mr-1.5">&gt;</span>
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={handleSaveConfig}
          disabled={savingConfig || buildState.active}
          className="min-h-[50px] px-5 rounded-2xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50"
        >
          {savingConfig ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Save WebApp Settings
        </button>

        <button
          type="button"
          onClick={handleBuildApk}
          disabled={buildState.active || savingConfig}
          className="min-h-[50px] px-5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110 text-black text-xs font-black uppercase tracking-wider shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 whitespace-nowrap transition-all disabled:opacity-50"
        >
          {buildState.active ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Building APK...
            </>
          ) : (
            <>
              <RefreshCw size={16} />
              Build &amp; Generate APK
            </>
          )}
        </button>
      </div>
    </div>
  );
}
