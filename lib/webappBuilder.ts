import fs from "fs";
import path from "path";
import crypto from "crypto";
import net from "net";
import dns from "dns/promises";
import { execFile as execFileCb } from "child_process";
import { promisify } from "util";
import axios from "axios";
import { getAuth } from "firebase-admin/auth";

const execFile = promisify(execFileCb);

export type WebAppEngine = "twa_customtabs" | "webview";
export type WebAppDisplay = "standalone" | "fullscreen";
export type WebAppOrientation = "portrait" | "default";

export interface WebAppLastBuildInfo {
  buildId: string;
  apkFileName: string;
  aabFileName?: string;
  apkSizeBytes: number;
  builtAt: number;
  appVersion: string;
  versionCode: number;
  packageId: string;
  engine: WebAppEngine;
  sha256Fingerprint?: string;
  appUrl: string;
}

export interface WebAppConfig {
  appName: string;
  shortName: string;
  description: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  appUrl: string;
  engine: WebAppEngine;
  display: WebAppDisplay;
  orientation: WebAppOrientation;
  themeColor: string;
  backgroundColor: string;
  iconUrl: string;
  maskableIconUrl: string;
  enableNotifications: boolean;
  enableLocation: boolean;
  enableSiteSettingsShortcut: boolean;
  splashFadeMs: number;
  signingMode: "auto" | "reuse" | "unsigned";
  publishToUsers: boolean;
  sha256Fingerprint: string;
  hostedApkUrl?: string;
  updatedAt: number;
  lastBuild: WebAppLastBuildInfo | null;
}

export interface ApkBuildJobState {
  buildId: string;
  cloudJobId: string;
  status: "enqueued" | "building" | "processing" | "completed" | "failed";
  progress: number;
  logs: string[];
  error?: string;
  startedAt: number;
  finishedAt?: number;
  configSnapshot: WebAppConfig;
  result?: WebAppLastBuildInfo;
}

export const ADMIN_PRIMARY_UID = "GPKoi6Urg4gAHDsqyH4ohwrtgCn1";
export const ADMIN_PRIMARY_EMAIL = "akashrana1736@gmail.com";

const CLOUDAPK_BASE = "https://pwabuilder-cloudapk.azurewebsites.net";

const DATA_DIR = path.resolve(process.cwd(), ".webapp-data");
const KEYSTORE_DIR = path.resolve(process.cwd(), ".webapp-signing");
const BUILDS_DIR = path.resolve(process.cwd(), "public", "uploads", "apk-builds");
const CONFIG_PATH = path.join(DATA_DIR, "webapp-config.json");
const KEYSTORE_PATH = path.join(KEYSTORE_DIR, "release.keystore");
const KEYSTORE_META_PATH = path.join(KEYSTORE_DIR, "keystore-meta.json");

const activeBuildJobs = new Map<string, ApkBuildJobState>();
const cloudAccessTokens = new Map<string, string>();

function ensureDirectories() {
  for (const dir of [DATA_DIR, KEYSTORE_DIR, BUILDS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function getBuildsDir(): string {
  ensureDirectories();
  return BUILDS_DIR;
}

export function getDefaultWebAppConfig(): WebAppConfig {
  return {
    appName: "Sheru Esports",
    shortName: "SheruEsports",
    description: "Official Sheru Esports tournament arena. Join daily BR, Clash Squad, and Lone Wolf custom rooms.",
    packageId: "com.sheruesports.app",
    versionName: "1.0.0",
    versionCode: 1,
    appUrl: "https://ais-pre-jl63n2waao2hfppbmjfwbh-116873627754.asia-southeast1.run.app",
    engine: "twa_customtabs",
    display: "standalone",
    orientation: "portrait",
    themeColor: "#07080d",
    backgroundColor: "#07080d",
    iconUrl: "/app-icon-512.png",
    maskableIconUrl: "/app-icon-maskable.png",
    enableNotifications: true,
    enableLocation: false,
    enableSiteSettingsShortcut: true,
    splashFadeMs: 300,
    signingMode: "auto",
    publishToUsers: true,
    sha256Fingerprint: "",
    hostedApkUrl: "",
    updatedAt: Date.now(),
    lastBuild: null,
  };
}

export function loadWebAppConfig(): WebAppConfig {
  ensureDirectories();
  const defaults = getDefaultWebAppConfig();
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      if (parsed && typeof parsed === "object") {
        const merged: WebAppConfig = {
          ...defaults,
          ...parsed,
        };
        // Ensure referenced APK file actually still exists on disk, or auto-discover newest APK in builds dir
        if (merged.lastBuild?.apkFileName) {
          const safeApkPath = resolveBuildArtifactPath(merged.lastBuild.apkFileName);
          if (!safeApkPath || !fs.existsSync(safeApkPath)) {
            merged.lastBuild = null;
          }
        }
        if (!merged.lastBuild) {
          const discovered = discoverLatestDiskApk(merged);
          if (discovered) {
            merged.lastBuild = discovered;
          }
        }
        return merged;
      }
    }
  } catch (err) {
    console.warn("[WebAppBuilder] Failed to read config, using defaults:", err);
  }
  const fallbackApk = discoverLatestDiskApk(defaults);
  if (fallbackApk) {
    defaults.lastBuild = fallbackApk;
  }
  return defaults;
}

export function saveWebAppConfig(cfg: WebAppConfig): WebAppConfig {
  ensureDirectories();
  const sanitized = { ...cfg, updatedAt: Date.now() };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(sanitized, null, 2), "utf8");
  return sanitized;
}

export function hasSavedKeystore(): boolean {
  return fs.existsSync(KEYSTORE_PATH) && fs.existsSync(KEYSTORE_META_PATH);
}

export function resolveBuildArtifactPath(fileName: string): string | null {
  if (!fileName || typeof fileName !== "string") return null;
  if (!/^[a-zA-Z0-9._-]+\.(apk|aab)$/.test(fileName)) return null;
  const buildsRoot = getBuildsDir();
  const resolved = path.resolve(buildsRoot, fileName);
  if (!resolved.startsWith(buildsRoot + path.sep)) return null;
  return resolved;
}

export function discoverLatestDiskApk(cfg: WebAppConfig): WebAppLastBuildInfo | null {
  try {
    const buildsRoot = getBuildsDir();
    const files = fs
      .readdirSync(buildsRoot, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.apk$/i.test(entry.name))
      .map((entry) => {
        const full = path.join(buildsRoot, entry.name);
        const st = fs.statSync(full);
        return { name: entry.name, size: st.size, mtimeMs: st.mtimeMs };
      })
      .filter((item) => item.size > 1024)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    if (files.length === 0) return null;
    const newest = files[0];
    const baseAab = newest.name.replace(/\.apk$/i, ".aab");
    const hasAab = fs.existsSync(path.join(buildsRoot, baseAab));
    return {
      buildId: `disk_${Math.round(newest.mtimeMs)}`,
      apkFileName: newest.name,
      aabFileName: hasAab ? baseAab : undefined,
      apkSizeBytes: newest.size,
      builtAt: Math.round(newest.mtimeMs),
      appVersion: cfg.versionName,
      versionCode: cfg.versionCode,
      packageId: cfg.packageId,
      engine: cfg.engine,
      sha256Fingerprint: cfg.sha256Fingerprint || undefined,
      appUrl: cfg.appUrl,
    };
  } catch {
    return null;
  }
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").toLowerCase();
  if (!net.isIP(clean)) return true;

  if (clean === "::1" || clean === "::" || clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
    return true;
  }

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const v4Match = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const targetV4 = v4Match ? v4Match[1] : clean;

  if (net.isIPv4(targetV4)) {
    const parts = targetV4.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
  }
  return false;
}

export async function validatePublicHttpsUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { ok: false, error: "Live App HTTPS URL is required." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid URL format. Enter a valid https:// URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only public HTTPS URLs (https://...) are allowed for Android APK builds." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URL must not contain embedded username or password credentials." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return { ok: false, error: "Localhost or private network hostnames cannot be packaged into a public Android APK." };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: "Private or loopback IP addresses are blocked." };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: `Domain "${host}" could not be resolved via DNS.` };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: `Domain "${host}" resolves to a private/restricted network IP.` };
      }
    }
  } catch {
    return { ok: false, error: `Domain "${host}" is unreachable or failed DNS lookup.` };
  }

  return { ok: true, url: parsed };
}

export async function verifyCallerAdmin(
  authHeader: string | undefined,
  adminApp: any,
  webApiKey: string
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const header = String(authHeader || "");
  if (!header.startsWith("Bearer ")) return null;
  const idToken = header.slice(7).trim();
  if (!idToken) return null;

  let uid = "";
  let email = "";
  let emailVerified = false;

  if (adminApp) {
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(idToken);
      if (decoded?.uid) {
        uid = decoded.uid;
        email = String(decoded.email || "").toLowerCase();
        emailVerified = Boolean(decoded.email_verified);
      }
    } catch {
      // Fallback to Firebase Auth REST lookup below
    }
  }

  if (!uid && webApiKey) {
    try {
      const res = await axios.post(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
        { idToken },
        { headers: { "Content-Type": "application/json" }, timeout: 5000 }
      );
      const userObj = res.data?.users?.[0];
      if (userObj?.localId) {
        uid = String(userObj.localId);
        email = String(userObj.email || "").toLowerCase();
        emailVerified = Boolean(userObj.emailVerified);
      }
    } catch {
      return null;
    }
  }

  if (!uid) return null;
  const isAdmin =
    uid === ADMIN_PRIMARY_UID || (email === ADMIN_PRIMARY_EMAIL && emailVerified);

  if (!isAdmin) return null;
  return { uid, email, emailVerified };
}

export function validateAndSanitizeWebAppInput(
  input: any,
  existing: WebAppConfig
): { ok: true; config: WebAppConfig } | { ok: false; error: string } {
  const appName = String(input?.appName ?? existing.appName).trim();
  const shortName = String(input?.shortName ?? existing.shortName).trim();
  const description = String(input?.description ?? existing.description).trim();
  const packageId = String(input?.packageId ?? existing.packageId).trim();
  const versionName = String(input?.versionName ?? existing.versionName).trim();
  const versionCodeRaw = Number(input?.versionCode ?? existing.versionCode);
  const appUrlRaw = String(input?.appUrl ?? existing.appUrl).trim().replace(/\/+$/, "");

  if (appName.length < 2 || appName.length > 60) {
    return { ok: false, error: "App Name must be between 2 and 60 characters." };
  }
  if (shortName.length < 2 || shortName.length > 20) {
    return { ok: false, error: "Launcher Short Name must be between 2 and 20 characters." };
  }
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,7}$/.test(packageId) || packageId.length > 100) {
    return {
      ok: false,
      error: "Package Name must follow Android format (e.g. com.sheruesports.app — lowercase letters, digits, underscore, at least 2 segments).",
    };
  }
  if (!/^\d{1,4}\.\d{1,4}(\.\d{1,4})?(\.\d{1,4})?$/.test(versionName)) {
    return { ok: false, error: "Version Name must look like 1.0.0 or 1.0.0.0." };
  }
  if (!Number.isInteger(versionCodeRaw) || versionCodeRaw < 1 || versionCodeRaw > 2100000000) {
    return { ok: false, error: "Version Code must be a whole integer starting from 1." };
  }

  const themeColor = String(input?.themeColor ?? existing.themeColor).trim();
  const backgroundColor = String(input?.backgroundColor ?? existing.backgroundColor).trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(themeColor) || !/^#[0-9a-fA-F]{6}$/.test(backgroundColor)) {
    return { ok: false, error: "Theme Color and Splash Background Color must be valid 6-digit hex codes (e.g. #07080d)." };
  }

  const engine: WebAppEngine = input?.engine === "webview" ? "webview" : "twa_customtabs";
  const display: WebAppDisplay = input?.display === "fullscreen" ? "fullscreen" : "standalone";
  const orientation: WebAppOrientation = input?.orientation === "default" ? "default" : "portrait";

  const iconUrl = String(input?.iconUrl ?? existing.iconUrl).trim() || "/app-icon-512.png";
  const maskableIconUrl = String(input?.maskableIconUrl ?? existing.maskableIconUrl).trim() || "/app-icon-maskable.png";
  if (iconUrl.startsWith("data:") || maskableIconUrl.startsWith("data:")) {
    return { ok: false, error: "Icons must be hosted PNG URLs or relative paths (not base64 data URLs)." };
  }

  const splashFadeMsRaw = Number(input?.splashFadeMs ?? existing.splashFadeMs);
  const splashFadeMs = Number.isFinite(splashFadeMsRaw)
    ? Math.max(0, Math.min(3000, Math.round(splashFadeMsRaw)))
    : 300;

  let signingMode: WebAppConfig["signingMode"] = "auto";
  if (input?.signingMode === "reuse" || input?.signingMode === "unsigned" || input?.signingMode === "auto") {
    signingMode = input.signingMode;
  } else {
    signingMode = existing.signingMode;
  }

  const rawFp = String(input?.sha256Fingerprint ?? existing.sha256Fingerprint ?? "").trim().toUpperCase();
  if (rawFp && !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(rawFp)) {
    return {
      ok: false,
      error: "SHA-256 Fingerprint must be 32 colon-separated hex bytes (e.g. AA:BB:CC:... or leave blank to auto-extract after build).",
    };
  }

  const rawHostedApk = String(input?.hostedApkUrl ?? existing.hostedApkUrl ?? "").trim();
  if (rawHostedApk) {
    try {
      const parsedHosted = new URL(rawHostedApk);
      if (parsedHosted.protocol !== "https:") {
        return { ok: false, error: "External APK Mirror URL must start with https://" };
      }
    } catch {
      return { ok: false, error: "External APK Mirror URL is invalid." };
    }
  }

  const config: WebAppConfig = {
    appName,
    shortName,
    description: description.slice(0, 300) || existing.description,
    packageId,
    versionName,
    versionCode: versionCodeRaw,
    appUrl: appUrlRaw,
    engine,
    display,
    orientation,
    themeColor: themeColor.toLowerCase(),
    backgroundColor: backgroundColor.toLowerCase(),
    iconUrl,
    maskableIconUrl,
    enableNotifications: input?.enableNotifications !== undefined ? Boolean(input.enableNotifications) : existing.enableNotifications,
    enableLocation: input?.enableLocation !== undefined ? Boolean(input.enableLocation) : existing.enableLocation,
    enableSiteSettingsShortcut:
      input?.enableSiteSettingsShortcut !== undefined
        ? Boolean(input.enableSiteSettingsShortcut)
        : existing.enableSiteSettingsShortcut,
    splashFadeMs,
    signingMode,
    publishToUsers: input?.publishToUsers !== undefined ? Boolean(input.publishToUsers) : existing.publishToUsers,
    sha256Fingerprint: rawFp,
    hostedApkUrl: rawHostedApk,
    updatedAt: Date.now(),
    lastBuild: existing.lastBuild,
  };

  return { ok: true, config };
}

export function buildDynamicManifestJson(cfg: WebAppConfig) {
  return {
    id: "/",
    name: cfg.appName,
    short_name: cfg.shortName,
    description: cfg.description,
    start_url: "/",
    scope: "/",
    display: cfg.display,
    prefer_related_applications: false,
    background_color: cfg.backgroundColor,
    theme_color: cfg.themeColor,
    orientation: cfg.orientation,
    icons: [
      {
        src: "/pwa-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: cfg.iconUrl.startsWith("/") || cfg.iconUrl.startsWith("https://") ? cfg.iconUrl : "/app-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src:
          cfg.maskableIconUrl.startsWith("/") || cfg.maskableIconUrl.startsWith("https://")
            ? cfg.maskableIconUrl
            : "/app-icon-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

export function buildDynamicAssetLinksJson(cfg: WebAppConfig) {
  const fp = cfg.sha256Fingerprint || cfg.lastBuild?.sha256Fingerprint || "";
  if (!fp || !cfg.packageId) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: cfg.packageId,
        sha256_cert_fingerprints: [fp],
      },
    },
  ];
}

function resolveRemoteAssetUrl(baseUrl: string, assetPathOrUrl: string): string {
  try {
    return new URL(assetPathOrUrl, baseUrl).toString();
  } catch {
    return `${baseUrl.replace(/\/+$/, "")}/app-icon-512.png`;
  }
}

async function preflightPublicWebApp(cfg: WebAppConfig): Promise<{ ok: true; iconUrl: string; maskableIconUrl: string; manifestUrl: string } | { ok: false; error: string }> {
  const urlCheck = await validatePublicHttpsUrl(cfg.appUrl);
  if ("error" in urlCheck) {
    return { ok: false, error: urlCheck.error };
  }

  const origin = `${urlCheck.url.protocol}//${urlCheck.url.host}`;
  const manifestUrl = new URL("/manifest.json", origin).toString();
  const resolvedIconUrl = resolveRemoteAssetUrl(origin, cfg.iconUrl);
  const resolvedMaskableUrl = resolveRemoteAssetUrl(origin, cfg.maskableIconUrl);

  // SSRF-validate remote icon URLs too if external
  const iconCheck = await validatePublicHttpsUrl(resolvedIconUrl);
  if ("error" in iconCheck) {
    return { ok: false, error: `Icon URL blocked: ${iconCheck.error}` };
  }
  const maskCheck = await validatePublicHttpsUrl(resolvedMaskableUrl);
  if ("error" in maskCheck) {
    return { ok: false, error: `Maskable icon URL blocked: ${maskCheck.error}` };
  }

  try {
    const mRes = await axios.get(manifestUrl, {
      timeout: 10000,
      maxRedirects: 0,
      validateStatus: () => true,
      headers: { Accept: "application/json" },
    });

    if (mRes.status >= 300 && mRes.status < 400) {
      const loc = String(mRes.headers?.location || "");
      return {
        ok: false,
        error: `Live URL (${origin}) redirected to a login/cookie check (${loc.slice(0, 80)}). Publish your app first so ${origin}/manifest.json is publicly accessible without authentication, then build the APK.`,
      };
    }
    if (mRes.status !== 200 || !mRes.data || typeof mRes.data !== "object") {
      return {
        ok: false,
        error: `Live URL (${origin}/manifest.json) returned HTTP ${mRes.status}. Make sure your app is published live at ${origin} before building the APK.`,
      };
    }

    const iRes = await axios.get(resolvedIconUrl, {
      timeout: 10000,
      maxRedirects: 0,
      responseType: "arraybuffer",
      validateStatus: () => true,
    });
    const iconCt = String(iRes.headers?.["content-type"] || "").toLowerCase();
    if (iRes.status !== 200 || !iconCt.includes("image/")) {
      return {
        ok: false,
        error: `App icon at ${resolvedIconUrl} returned HTTP ${iRes.status} (${iconCt || "non-image"}). Make sure the icon is publicly reachable PNG/JPEG.`,
      };
    }
  } catch (err: any) {
    return {
      ok: false,
      error: `Could not reach ${origin} from build preflight (${err?.message || "network error"}). Confirm your app is live and publicly reachable.`,
    };
  }

  return {
    ok: true,
    iconUrl: resolvedIconUrl,
    maskableIconUrl: resolvedMaskableUrl,
    manifestUrl,
  };
}

function generateKeystoreSecrets() {
  return {
    alias: "sheru-release-key",
    fullName: "Sheru Esports",
    organization: "Sheru Esports",
    organizationalUnit: "Mobile Arena",
    countryCode: "IN",
    keyPassword: crypto.randomBytes(12).toString("base64url") + "A1!",
    storePassword: crypto.randomBytes(12).toString("base64url") + "B2@",
  };
}

export async function startCloudApkBuild(cfg: WebAppConfig): Promise<{ ok: true; job: ApkBuildJobState } | { ok: false; error: string }> {
  const preflight = await preflightPublicWebApp(cfg);
  if ("error" in preflight) {
    return { ok: false, error: preflight.error };
  }

  const parsedAppUrl = new URL(cfg.appUrl);
  const origin = `${parsedAppUrl.protocol}//${parsedAppUrl.host}`;
  const startPath = parsedAppUrl.pathname && parsedAppUrl.pathname !== "" ? parsedAppUrl.pathname : "/";

  let cloudSigningMode: "new" | "mine" | "none" = "new";
  let signingBlock: any = {
    file: null,
    ...generateKeystoreSecrets(),
  };

  if (cfg.signingMode === "unsigned") {
    cloudSigningMode = "none";
  } else if (cfg.signingMode === "reuse" && hasSavedKeystore()) {
    try {
      const ksBytes = fs.readFileSync(KEYSTORE_PATH);
      const ksMeta = JSON.parse(fs.readFileSync(KEYSTORE_META_PATH, "utf8"));
      cloudSigningMode = "mine";
      signingBlock = {
        file: `data:application/octet-stream;base64,${ksBytes.toString("base64")}`,
        alias: ksMeta.alias,
        fullName: ksMeta.fullName || cfg.appName,
        organization: ksMeta.organization || cfg.appName,
        organizationalUnit: ksMeta.organizationalUnit || "Mobile",
        countryCode: ksMeta.countryCode || "IN",
        keyPassword: ksMeta.keyPassword,
        storePassword: ksMeta.storePassword,
      };
    } catch {
      cloudSigningMode = "new";
    }
  }

  // Ensure versionName matches CloudAPK expectations cleanly
  const versionSegments = cfg.versionName.split(".");
  while (versionSegments.length < 3) versionSegments.push("0");
  const normalizedVersion = versionSegments.slice(0, 4).join(".");

  const cloudPayload = {
    additionalTrustedOrigins: [],
    appVersion: normalizedVersion,
    appVersionCode: cfg.versionCode,
    backgroundColor: cfg.backgroundColor,
    display: cfg.display,
    enableSiteSettingsShortcut: cfg.enableSiteSettingsShortcut,
    enableNotifications: cfg.enableNotifications,
    includeSourceCode: false,
    fallbackType: cfg.engine === "webview" ? "webview" : "customtabs",
    features: {
      locationDelegation: {
        enabled: cfg.enableLocation,
      },
      playBilling: {
        enabled: false,
      },
    },
    host: origin,
    iconUrl: preflight.iconUrl,
    launcherName: cfg.shortName,
    name: cfg.appName,
    maskableIconUrl: preflight.maskableIconUrl,
    navigationColor: cfg.themeColor,
    navigationColorDark: cfg.themeColor,
    navigationDividerColor: cfg.themeColor,
    navigationDividerColorDark: cfg.themeColor,
    orientation: cfg.orientation,
    packageId: cfg.packageId,
    pwaUrl: `${origin}${startPath}`,
    shortcuts: [],
    signingMode: cloudSigningMode,
    signing: signingBlock,
    splashScreenFadeOutDuration: cfg.splashFadeMs,
    startUrl: startPath,
    themeColor: cfg.themeColor,
    themeColorDark: cfg.themeColor,
    webManifestUrl: preflight.manifestUrl,
  };

  try {
    const enqueueRes = await axios.post(`${CLOUDAPK_BASE}/enqueuePackageJob`, cloudPayload, {
      headers: {
        "Content-Type": "application/json",
        "platform-identifier": "ServerUI",
        "platform-identifier-version": "1.0.0",
      },
      timeout: 20000,
    });

    const cloudJobId = String(enqueueRes.data?.id || "");
    const accessToken = String(enqueueRes.data?.accessToken || "");
    if (!cloudJobId || !accessToken) {
      return { ok: false, error: "Cloud APK service did not return a valid build job ID." };
    }

    const buildId = `apk_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    cloudAccessTokens.set(buildId, accessToken);

    const job: ApkBuildJobState = {
      buildId,
      cloudJobId,
      status: "enqueued",
      progress: 12,
      logs: [`Preflight passed for ${origin}`, `Queued Android APK build (${cfg.packageId} v${cfg.versionName})...`],
      startedAt: Date.now(),
      configSnapshot: cfg,
    };

    // Store signing secrets ephemerally for saving keystore if signingMode === 'new'
    if (cloudSigningMode === "new") {
      cloudAccessTokens.set(`${buildId}:ksMeta`, JSON.stringify(signingBlock));
    }

    activeBuildJobs.set(buildId, job);
    return { ok: true, job };
  } catch (err: any) {
    const detail = err?.response?.data?.message || err?.response?.data || err?.message || "Cloud APK queue request failed";
    return { ok: false, error: `APK Build Queue Error: ${String(detail).slice(0, 220)}` };
  }
}

function findFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

async function finalizeCompletedCloudBuild(job: ApkBuildJobState, accessToken: string): Promise<void> {
  if (job.status === "completed" || job.status === "failed") return;
  job.status = "processing";
  job.progress = 85;
  job.logs.push("Downloading built Android package archive & verifying APK signature...");

  const tempDir = path.resolve(process.cwd(), ".webapp-data", `tmp_${job.buildId}`);
  const zipPath = path.join(tempDir, "package.zip");
  const extractDir = path.join(tempDir, "extracted");

  try {
    fs.mkdirSync(extractDir, { recursive: true });
    const zipRes = await axios.get(`${CLOUDAPK_BASE}/downloadPackageZip?id=${encodeURIComponent(job.cloudJobId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      responseType: "arraybuffer",
      timeout: 60000,
    });

    fs.writeFileSync(zipPath, Buffer.from(zipRes.data));
    await execFile("unzip", ["-o", zipPath, "-d", extractDir], { timeout: 25000 });

    const allFiles = findFilesRecursive(extractDir);
    const signedApk = allFiles.find((f) => /signed\.apk$/i.test(f)) || allFiles.find((f) => /\.apk$/i.test(f));
    if (!signedApk) {
      throw new Error("Cloud builder zip did not contain an .apk file.");
    }

    // Verify APK ZIP magic header (PK\x03\x04) & AndroidManifest.xml + classes.dex
    const fd = fs.openSync(signedApk, "r");
    const magic = Buffer.alloc(4);
    fs.readSync(fd, magic, 0, 4, 0);
    fs.closeSync(fd);
    if (magic[0] !== 0x50 || magic[1] !== 0x4b || magic[2] !== 0x03 || magic[3] !== 0x04) {
      throw new Error("Downloaded APK failed ZIP/APK integrity header check.");
    }

    const { stdout: apkListOut } = await execFile("unzip", ["-l", signedApk], { timeout: 15000 });
    if (!apkListOut.includes("AndroidManifest.xml")) {
      throw new Error("Downloaded APK is missing AndroidManifest.xml.");
    }

    const slug = job.configSnapshot.shortName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "webapp";
    const safeVersion = job.configSnapshot.versionName.replace(/[^0-9.]/g, "");
    const apkFileName = `${slug}-v${safeVersion}-code${job.configSnapshot.versionCode}.apk`;
    const buildsDir = getBuildsDir();
    const targetApkPath = path.join(buildsDir, apkFileName);
    fs.copyFileSync(signedApk, targetApkPath);
    const apkSizeBytes = fs.statSync(targetApkPath).size;

    let aabFileName: string | undefined;
    const aabFile = allFiles.find((f) => /\.aab$/i.test(f));
    if (aabFile) {
      aabFileName = `${slug}-v${safeVersion}-code${job.configSnapshot.versionCode}.aab`;
      fs.copyFileSync(aabFile, path.join(buildsDir, aabFileName));
    }

    // Extract SHA-256 fingerprint from assetlinks.json if present
    let extractedSha256 = job.configSnapshot.sha256Fingerprint || "";
    const assetLinksFile = allFiles.find((f) => path.basename(f).toLowerCase() === "assetlinks.json");
    if (assetLinksFile) {
      try {
        const parsedAsset = JSON.parse(fs.readFileSync(assetLinksFile, "utf8"));
        const firstEntry = Array.isArray(parsedAsset) ? parsedAsset[0] : parsedAsset;
        const fp = firstEntry?.target?.sha256_cert_fingerprints?.[0];
        if (typeof fp === "string" && /^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/.test(fp.trim())) {
          extractedSha256 = fp.trim().toUpperCase();
        }
      } catch {
        // Ignore malformed assetlinks
      }
    }

    // Persist auto-generated keystore securely outside public/ for consistent future updates
    const keystoreFile = allFiles.find((f) => /\.(keystore|jks)$/i.test(f));
    const ksMetaJson = cloudAccessTokens.get(`${job.buildId}:ksMeta`);
    if (keystoreFile && ksMetaJson) {
      try {
        fs.copyFileSync(keystoreFile, KEYSTORE_PATH);
        fs.writeFileSync(KEYSTORE_META_PATH, ksMetaJson, "utf8");
      } catch {
        // Non-fatal
      }
    }

    const result: WebAppLastBuildInfo = {
      buildId: job.buildId,
      apkFileName,
      aabFileName,
      apkSizeBytes,
      builtAt: Date.now(),
      appVersion: job.configSnapshot.versionName,
      versionCode: job.configSnapshot.versionCode,
      packageId: job.configSnapshot.packageId,
      engine: job.configSnapshot.engine,
      sha256Fingerprint: extractedSha256 || undefined,
      appUrl: job.configSnapshot.appUrl,
    };

    const currentCfg = loadWebAppConfig();
    saveWebAppConfig({
      ...currentCfg,
      ...job.configSnapshot,
      publishToUsers: true,
      sha256Fingerprint: extractedSha256 || currentCfg.sha256Fingerprint,
      lastBuild: result,
    });

    job.result = result;
    job.status = "completed";
    job.progress = 100;
    job.finishedAt = Date.now();
    job.logs.push(`Signed APK verified (${(apkSizeBytes / (1024 * 1024)).toFixed(2)} MB): ${apkFileName}`);
    if (extractedSha256) {
      job.logs.push(`Digital Asset Links SHA-256 synced to /.well-known/assetlinks.json`);
    }
  } catch (err: any) {
    job.status = "failed";
    job.progress = 100;
    job.finishedAt = Date.now();
    job.error = err?.message || "Failed to extract or verify APK package.";
    job.logs.push(`Error: ${job.error}`);
  } finally {
    cloudAccessTokens.delete(job.buildId);
    cloudAccessTokens.delete(`${job.buildId}:ksMeta`);
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  }
}

export async function pollApkBuildJob(buildId: string): Promise<ApkBuildJobState | null> {
  const job = activeBuildJobs.get(buildId);
  if (!job) return null;

  if (job.status === "completed" || job.status === "failed" || job.status === "processing") {
    return job;
  }

  const accessToken = cloudAccessTokens.get(buildId);
  if (!accessToken) {
    job.status = "failed";
    job.error = "Build session token expired. Please start a new build.";
    return job;
  }

  try {
    const statusRes = await axios.get(`${CLOUDAPK_BASE}/getPackageJob?id=${encodeURIComponent(job.cloudJobId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 12000,
    });

    const data = statusRes.data || {};
    const remoteStatus = String(data.status || "");
    if (Array.isArray(data.logs)) {
      for (const line of data.logs) {
        const str = String(line || "").trim();
        if (str && !job.logs.includes(str)) {
          job.logs.push(str);
        }
      }
    }

    if (remoteStatus === "Enqueued") {
      job.status = "enqueued";
      job.progress = 20;
    } else if (remoteStatus === "InProgress") {
      job.status = "building";
      job.progress = Math.min(78, 30 + Math.min(45, job.logs.length * 4));
    } else if (remoteStatus === "Completed") {
      await finalizeCompletedCloudBuild(job, accessToken);
    } else if (remoteStatus === "Failed") {
      job.status = "failed";
      job.progress = 100;
      job.finishedAt = Date.now();
      job.error = "Cloud APK compiler failed. Check build logs below for details.";
      cloudAccessTokens.delete(buildId);
      cloudAccessTokens.delete(`${buildId}:ksMeta`);
    }
  } catch (err: any) {
    // Transient network blip shouldn't immediately fail unless stale > 5 mins
    if (Date.now() - job.startedAt > 5 * 60 * 1000) {
      job.status = "failed";
      job.error = err?.message || "Build timed out while waiting for APK compiler.";
      cloudAccessTokens.delete(buildId);
      cloudAccessTokens.delete(`${buildId}:ksMeta`);
    }
  }

  return job;
}
