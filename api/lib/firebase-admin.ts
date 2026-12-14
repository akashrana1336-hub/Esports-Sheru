import { getApps, initializeApp, getApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import fs from "fs";
import path from "path";

const DEFAULT_FIREBASE_CONFIG = {
  projectId: "sheru-esports",
  appId: "1:859554208781:web:ca313ba758c12313c98944",
  apiKey: "AIzaSyB4bNXvvSLRSj6c2s6jXVBtGnxmHsGzWBA",
  authDomain: "sheru-esports.firebaseapp.com",
  databaseURL: "https://sheru-esports-default-rtdb.firebaseio.com",
  firestoreDatabaseId: "(default)",
  storageBucket: "sheru-esports.firebasestorage.app",
  messagingSenderId: "859554208781",
  measurementId: "G-GRFZ3JVN7V"
};

export function hasAdminCredentials(targetProjectId?: string): boolean {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim()) {
    return true;
  }
  const hasRuntimeIdentity = Boolean(process.env.K_SERVICE || process.env.FUNCTION_TARGET);
  if (!hasRuntimeIdentity) {
    return false;
  }
  const runtimeProject =
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCP_PROJECT ||
    "";
  return Boolean(runtimeProject && targetProjectId && runtimeProject === targetProjectId);
}

function parseServiceAccount(rawKey: string): any {
  const trimmed = rawKey.trim();
  let parsed: any = trimmed;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    parsed = JSON.parse(trimmed);
  } else {
    // Support base64-encoded service account JSON in environment variables
    const decoded = Buffer.from(trimmed, "base64").toString("utf8");
    if (decoded.trim().startsWith("{")) {
      parsed = JSON.parse(decoded);
    }
  }
  if (parsed && typeof parsed === "object" && typeof parsed.private_key === "string") {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }
  return parsed;
}

export function getFirebaseAdmin() {
  let firebaseConfig: any = { ...DEFAULT_FIREBASE_CONFIG };

  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const fileData = JSON.parse(fs.readFileSync(configPath, "utf8"));
      firebaseConfig = { ...firebaseConfig, ...fileData };
    }
  } catch {
    // Ignore file read error in serverless environments
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    firebaseConfig.projectId ||
    "sheru-esports";

  const databaseId =
    process.env.FIRESTORE_DATABASE_ID ||
    firebaseConfig.firestoreDatabaseId ||
    "(default)";

  // CRITICAL: Do NOT initialize Admin Firestore without real credentials on external hosts.
  // Uncredentialed/cross-project Admin Firestore causes PERMISSION_DENIED or gRPC timeout.
  if (!hasAdminCredentials(projectId)) {
    return { app: null, db: null, projectId, databaseId, FieldValue };
  }

  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  let app: any = null;

  if (getApps().length === 0) {
    try {
      if (serviceAccountKey?.trim()) {
        const parsedKey = parseServiceAccount(serviceAccountKey);
        app = initializeApp({
          credential: cert(parsedKey),
          projectId
        });
      } else {
        app = initializeApp({ projectId });
      }
    } catch (err: any) {
      console.warn("[Firebase Admin] Init notice:", err?.message || err);
      app = getApps()[0] || null;
    }
  } else {
    app = getApp();
  }

  let db: any = null;
  if (app) {
    try {
      db =
        databaseId && databaseId !== "(default)"
          ? getFirestore(app, databaseId)
          : getFirestore(app);
    } catch (e3: any) {
      console.error("[Firebase Admin] Firestore init error:", e3?.message || e3);
      db = null;
    }
  }

  return { app, db, projectId, databaseId, FieldValue };
}

export default getFirebaseAdmin;
