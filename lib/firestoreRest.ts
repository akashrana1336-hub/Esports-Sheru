import axios from "axios";
import { getAuth } from "firebase-admin/auth";
import fs from "fs";
import path from "path";

export const DEFAULT_FIREBASE_CLIENT_CONFIG = {
  projectId: "sheru-esports",
  apiKey: "AIzaSyB4bNXvvSLRSj6c2s6jXVBtGnxmHsGzWBA",
  firestoreDatabaseId: "(default)"
};

export function loadFirebaseClientConfig() {
  let cfg = { ...DEFAULT_FIREBASE_CLIENT_CONFIG };
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
      cfg = {
        projectId: parsed.projectId || cfg.projectId,
        apiKey: parsed.apiKey || cfg.apiKey,
        firestoreDatabaseId: parsed.firestoreDatabaseId || cfg.firestoreDatabaseId
      };
    }
  } catch {
    // Use defaults in serverless bundles
  }
  return {
    projectId:
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.FIREBASE_PROJECT_ID ||
      cfg.projectId,
    apiKey: process.env.FIREBASE_WEB_API_KEY || cfg.apiKey,
    databaseId:
      process.env.FIRESTORE_DATABASE_ID ||
      cfg.firestoreDatabaseId ||
      "(default)"
  };
}

export async function verifyCallerIdToken(
  idToken: string,
  adminApp: any,
  webApiKey: string
): Promise<string | null> {
  if (!idToken) return null;

  if (adminApp) {
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(idToken);
      if (decoded?.uid) return decoded.uid;
    } catch {
      // Fallback to Firebase Identity Toolkit REST verification
    }
  }

  if (!webApiKey) return null;
  try {
    const res = await axios.post(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
      { idToken },
      { headers: { "Content-Type": "application/json" }, timeout: 4000 }
    );
    const uid = res.data?.users?.[0]?.localId;
    return typeof uid === "string" && uid ? uid : null;
  } catch {
    return null;
  }
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return String(val.stringValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("nullValue" in val) return null;
  if ("timestampValue" in val) return val.timestampValue;
  if ("arrayValue" in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreValue);
  }
  if ("mapValue" in val) {
    return decodeFirestoreFields(val.mapValue?.fields || {});
  }
  return undefined;
}

export function decodeFirestoreFields(fields: Record<string, any> | undefined): Record<string, any> {
  if (!fields || typeof fields !== "object") return {};
  const result: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    const decoded = decodeFirestoreValue(v);
    if (decoded !== undefined) {
      result[k] = decoded;
    }
  }
  return result;
}

function getFirestoreBaseUrl(projectId: string, databaseId: string): string {
  const db = encodeURIComponent(databaseId || "(default)");
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${db}/documents`;
}

function isZapUpiDoc(docId: string, data: Record<string, any>): boolean {
  const idLower = docId.toLowerCase();
  const dataIdLower = String(data.id || "").toLowerCase();
  const nameLower = String(data.name || "").toLowerCase();
  return idLower === "zapupi" || dataIdLower === "zapupi" || nameLower.includes("zapupi");
}

export async function fetchZapUpiConfigViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
}): Promise<Record<string, any> | null> {
  const { projectId, databaseId, idToken } = params;
  if (!idToken) return null;

  const baseUrl = getFirestoreBaseUrl(projectId, databaseId);
  const headers = {
    Authorization: `Bearer ${idToken}`,
    Accept: "application/json"
  };

  try {
    const res = await axios.get(`${baseUrl}/paymentSettings/zapupi`, {
      headers,
      timeout: 4000
    });
    if (res.data?.fields) {
      return { id: "zapupi", ...decodeFirestoreFields(res.data.fields) };
    }
  } catch {
    // Try active gateways query below
  }

  try {
    const queryRes = await axios.post(
      `${baseUrl}:runQuery`,
      {
        structuredQuery: {
          from: [{ collectionId: "paymentSettings" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "isActive" },
              op: "EQUAL",
              value: { booleanValue: true }
            }
          },
          limit: 10
        }
      },
      {
        headers: { ...headers, "Content-Type": "application/json" },
        timeout: 4000
      }
    );

    const rows = Array.isArray(queryRes.data) ? queryRes.data : [];
    for (const row of rows) {
      const docObj = row?.document;
      if (!docObj?.fields) continue;
      const docName = String(docObj.name || "");
      const docId = docName.split("/").pop() || "";
      const decoded = decodeFirestoreFields(docObj.fields);
      if (isZapUpiDoc(docId, decoded)) {
        return { id: docId || "zapupi", ...decoded };
      }
    }
  } catch {
    // Ignore REST fallback failure
  }

  return null;
}

export async function fetchUserProfileViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  userId: string;
}): Promise<Record<string, any> | null> {
  const { projectId, databaseId, idToken, userId } = params;
  if (!idToken || !userId) return null;

  const baseUrl = getFirestoreBaseUrl(projectId, databaseId);
  try {
    const res = await axios.get(`${baseUrl}/users/${encodeURIComponent(userId)}`, {
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: "application/json"
      },
      timeout: 3500
    });
    if (res.data?.fields) {
      return decodeFirestoreFields(res.data.fields);
    }
  } catch {
    // Ignore metadata lookup error
  }
  return null;
}

export async function fetchTransactionViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  orderId: string;
}): Promise<Record<string, any> | null> {
  const { projectId, databaseId, idToken, orderId } = params;
  if (!idToken || !orderId) return null;

  const baseUrl = getFirestoreBaseUrl(projectId, databaseId);
  try {
    const res = await axios.get(`${baseUrl}/transactions/${encodeURIComponent(orderId)}`, {
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: "application/json"
      },
      timeout: 3500
    });
    if (res.data?.fields) {
      return decodeFirestoreFields(res.data.fields);
    }
  } catch {
    // Document may not exist yet
  }
  return null;
}

export async function createPendingTransactionViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  orderId: string;
  userId: string;
  amount: number;
}): Promise<boolean> {
  const { projectId, databaseId, idToken, orderId, userId, amount } = params;
  if (!idToken || !orderId || !userId) return false;

  const baseUrl = getFirestoreBaseUrl(projectId, databaseId);
  const nowIso = new Date().toISOString();

  try {
    await axios.patch(
      `${baseUrl}/transactions/${encodeURIComponent(orderId)}?currentDocument.exists=false`,
      {
        fields: {
          userId: { stringValue: userId },
          amount: { doubleValue: amount },
          status: { stringValue: "pending" },
          type: { stringValue: "deposit" },
          gateway: { stringValue: "zapupi" },
          title: { stringValue: "Deposit via ZapUPI" },
          createdAt: { timestampValue: nowIso },
          updatedAt: { timestampValue: nowIso }
        }
      },
      {
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json"
        },
        timeout: 3500
      }
    );
    return true;
  } catch {
    return false;
  }
}

export async function updateTransactionStatusViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  orderId: string;
  status: "failed";
  title?: string;
}): Promise<boolean> {
  const { projectId, databaseId, idToken, orderId, status, title } = params;
  if (!idToken || !orderId) return false;

  const baseUrl = getFirestoreBaseUrl(projectId, databaseId);
  const nowIso = new Date().toISOString();

  try {
    await axios.patch(
      `${baseUrl}/transactions/${encodeURIComponent(orderId)}?updateMask.fieldPaths=status&updateMask.fieldPaths=title&updateMask.fieldPaths=updatedAt`,
      {
        fields: {
          status: { stringValue: status },
          title: { stringValue: title || "Deposit Cancelled (ZapUPI)" },
          updatedAt: { timestampValue: nowIso }
        }
      },
      {
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json"
        },
        timeout: 3500
      }
    );
    return true;
  } catch {
    return false;
  }
}

export function buildDepositNotifDocIdRest(orderId: string): string {
  const parts = String(orderId || "").split("_");
  const parsedTs = parts.length >= 2 && parts[0] === "zap" ? Number(parts[1]) : NaN;
  const tsMs =
    Number.isFinite(parsedTs) && parsedTs > 1_600_000_000_000 && parsedTs < 9_999_999_999_999
      ? parsedTs
      : Date.now();
  const rev = String(Math.max(0, 9999999999999 - Math.floor(tsMs))).padStart(13, "0");
  const cleanOrder = String(orderId || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 90);
  return `00_${rev}_dep_${cleanOrder}`;
}

export async function createDepositNotificationViaRest(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  orderId: string;
  userId: string;
  amount: number;
  outcome: "completed" | "failed";
  utr?: string;
}): Promise<boolean> {
  const { projectId, databaseId, idToken, orderId, userId, amount, outcome, utr } = params;
  if (!idToken || !orderId || !userId) return false;

  const baseUrl = getFirestoreBaseUrl(projectId, databaseId);
  const notifId = buildDepositNotifDocIdRest(orderId);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const amtText = Number(amount || 0).toLocaleString("en-IN");
  const isSuccess = outcome === "completed";
  const utrPart = utr ? ` (UTR: ${utr})` : "";

  const fields: Record<string, any> = {
    title: {
      stringValue: isSuccess ? `Deposit Successful: ₹${amtText}` : "Deposit Failed / Cancelled"
    },
    message: {
      stringValue: isSuccess
        ? `₹${amtText} has been added to your Deposit Wallet via ZapUPI${utrPart}.`
        : `Your ZapUPI deposit${amount ? ` of ₹${amtText}` : ""} could not be completed. No money was charged.`
    },
    type: { stringValue: isSuccess ? "deposit" : "alert" },
    audience: { stringValue: "user" },
    targetUserId: { stringValue: userId },
    actionPage: { stringValue: "wallet" },
    actionText: { stringValue: isSuccess ? "View Wallet" : "Check Wallet" },
    readBy: { arrayValue: { values: [] } },
    createdAt: { timestampValue: nowIso },
    createdAtMs: { integerValue: String(nowMs) }
  };
  if (Number.isFinite(amount) && amount >= 0) {
    fields.amount = { doubleValue: amount };
  }

  try {
    await axios.patch(
      `${baseUrl}/notifications/${encodeURIComponent(notifId)}?currentDocument.exists=false`,
      { fields },
      {
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json"
        },
        timeout: 3500
      }
    );
    return true;
  } catch {
    return false;
  }
}

