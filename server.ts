import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { initializeApp as initializeFrontendApp } from "firebase/app";
import { 
  getFirestore as getFrontendFirestore, 
  collection, 
  doc,
  getDoc,
  query, 
  where, 
  getDocs
} from "firebase/firestore";
import { initializeApp, getApps, getApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import cors from "cors";
import crypto from "crypto";
import dotenv from "dotenv";
import fs from "fs";
import axios from "axios";
import {
  verifyCallerIdToken,
  fetchZapUpiConfigViaRest,
  fetchUserProfileViaRest,
  createPendingTransactionViaRest,
  updateTransactionStatusViaRest,
  buildDepositNotifDocIdRest,
  createDepositNotificationViaRest
} from "./lib/firestoreRest.js";
import { handleIpGuardRequest } from "./api/lib/ip-guard-core.js";
import { interpretZapUpiResponse } from "./api/zapupi/lib/zapupi-status.js";
import {
  loadWebAppConfig,
  saveWebAppConfig,
  hasSavedKeystore,
  resolveBuildArtifactPath,
  validatePublicHttpsUrl,
  verifyCallerAdmin,
  validateAndSanitizeWebAppInput,
  buildDynamicManifestJson,
  buildDynamicAssetLinksJson,
  startCloudApkBuild,
  pollApkBuildJob,
} from "./lib/webappBuilder.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase Config
const firebaseConfig = JSON.parse(fs.readFileSync(path.join(__dirname, "firebase-applet-config.json"), "utf8"));

// Set project ID in environment if not present
const preferredProjectId = firebaseConfig.projectId;
if (!process.env.GOOGLE_CLOUD_PROJECT && preferredProjectId) {
  process.env.GOOGLE_CLOUD_PROJECT = preferredProjectId;
}

// Initialize Firebase Admin
let app: any;
try {
  if (getApps().length === 0) {
    const rawServiceKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
    if (rawServiceKey) {
      let parsedKey: any = rawServiceKey;
      if (rawServiceKey.startsWith("{") || rawServiceKey.startsWith("[")) {
        parsedKey = JSON.parse(rawServiceKey);
      } else {
        const decoded = Buffer.from(rawServiceKey, "base64").toString("utf8");
        if (decoded.trim().startsWith("{")) parsedKey = JSON.parse(decoded);
      }
      if (parsedKey && typeof parsedKey === "object" && typeof parsedKey.private_key === "string") {
        parsedKey.private_key = parsedKey.private_key.replace(/\\n/g, "\n");
      }
      app = initializeApp({
        credential: cert(parsedKey),
        projectId: preferredProjectId
      });
    } else {
      app = initializeApp({
        projectId: preferredProjectId
      });
    }
    console.log(`[Firebase Admin] Initialized with Project ID: ${preferredProjectId}`);
  } else {
    app = getApp();
  }
} catch (e: any) {
  console.warn("[Firebase Admin] Initialization failed, falling back to default:", e.message);
  try {
    app = getApps().length ? getApp() : initializeApp();
  } catch (e2: any) {
    console.error("[Firebase Admin] Critical: All initialization attempts failed:", e2.message);
  }
}

// Initialize Frontend/Client SDK as Fallback (Subject to rules, but bypasses IAM issues)
const frontendApp = initializeFrontendApp(firebaseConfig);
const hasCustomDatabaseId =
  Boolean(firebaseConfig.firestoreDatabaseId) && firebaseConfig.firestoreDatabaseId !== "(default)";
const frontendFirestore = hasCustomDatabaseId
  ? getFrontendFirestore(frontendApp, firebaseConfig.firestoreDatabaseId)
  : getFrontendFirestore(frontendApp);

// Get reference to the specific Firestore database
let firestore: any;
const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
try {
  firestore = hasCustomDatabaseId ? getFirestore(app, databaseId) : getFirestore(app);
  console.log(`[Firebase Admin] Firestore instance created for database: ${databaseId}`);
} catch (e: any) {
  console.error("[Firebase Admin] Critical Firestore Init Error:", e.message);
  try {
    firestore = app ? getFirestore(app) : getFirestore();
  } catch (e2) {
    console.error("[Firebase Admin] Firestore fallback failed");
  }
}

// Self-seeding Admins and Initial Config (runs only when server IAM credentials allow DB access)
async function seedInitialData() {
  if (!firestore) {
    return;
  }

  try {
    await firestore.collection('paymentSettings').limit(1).get();
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (!msg.includes('PERMISSION_DENIED') && !msg.includes('Could not load the default credentials')) {
      console.warn(`[Firebase Admin] Connectivity check skipped:`, msg);
    }
    return;
  }
  
  try {
    const adminEmails = [
      'akashrana1736@gmail.com'
    ];

    console.log("[Firebase Admin] Seeding admin permissions...");
    
    // Seed by Email
    for (const email of adminEmails) {
      await firestore.collection('admins').doc(email).set({ 
        role: 'super_admin', 
        updatedAt: FieldValue.serverTimestamp() 
      }, { merge: true });
    }

    const zapupiDoc = await firestore.collection('paymentSettings').doc('zapupi').get();
    if (!zapupiDoc.exists) {
      await firestore.collection('paymentSettings').doc('zapupi').set({
        name: 'ZapUPI',
        id: 'zapupi',
        isActive: true,
        isProduction: process.env.ZAPUPI_ENV === 'LIVE',
        apiKey: process.env.ZAPUPI_API_KEY || '',
        secretKey: process.env.ZAPUPI_SECRET_KEY || '',
        updatedAt: FieldValue.serverTimestamp()
      });
      console.log("[Firebase Admin] Seeded default ZapUPI setting");
    }
  } catch (err) {
    console.error("[Firebase Admin] Seeding failed:", err);
  }
}

seedInitialData();

async function startServer() {
  const serverApp = express();
  const PORT = Number(process.env.PORT || 3000);

  serverApp.use(cors());
  
  // API Request Logger
  serverApp.use("/api/*", (req, res, next) => {
    console.log(`[API Request] ${req.method} ${req.path}`);
    next();
  });
  
  // Ensure uploads directory exists
  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  if (!fs.existsSync(uploadsDir)) {
    try {
      fs.mkdirSync(uploadsDir, { recursive: true });
    } catch (e) {
      console.warn("[Uploads] Could not create public/uploads folder:", e);
    }
  }

  // Serve uploads statically
  serverApp.use("/uploads", express.static(uploadsDir));
  serverApp.use("/public/uploads", express.static(uploadsDir));

  // Dynamic PWA Manifest & Android Digital Asset Links (mounted BEFORE Vite/static middleware)
  serverApp.get("/manifest.json", (_req, res) => {
    const cfg = loadWebAppConfig();
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, max-age=0");
    return res.status(200).json(buildDynamicManifestJson(cfg));
  });

  serverApp.get("/.well-known/assetlinks.json", async (_req, res) => {
    const cfg = loadWebAppConfig();
    if (!cfg.sha256Fingerprint && !cfg.lastBuild?.sha256Fingerprint) {
      try {
        const snap = await getDoc(doc(frontendFirestore, "appSettings", "webapp_config"));
        if (snap.exists()) {
          const remote = snap.data() as any;
          if (remote?.packageId) cfg.packageId = String(remote.packageId);
          if (remote?.sha256Fingerprint) cfg.sha256Fingerprint = String(remote.sha256Fingerprint);
        }
      } catch {
        // Ignore non-fatal Firestore fallback errors
      }
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, max-age=0");
    return res.status(200).json(buildDynamicAssetLinksJson(cfg));
  });
  
  // Middleware to capture raw body for webhook verification and support large uncompressed image uploads
  serverApp.use(express.json({
    limit: "50mb",
    verify: (req: any, res, buf) => {
      req.rawBody = buf.toString();
    }
  }));
  serverApp.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Helper to get active ZapUPI gateway config with environment variable fallback
  let lastAdminErrorTime = 0;
  async function getActiveGateway() {
    const zapupiConfig = {
      id: "zapupi",
      name: "ZapUPI",
      isActive: true,
      apiKey: process.env.ZAPUPI_API_KEY,
      secretKey: process.env.ZAPUPI_SECRET_KEY,
      isProduction: process.env.ZAPUPI_ENV === "LIVE"
    };

    try {
      const zapupiDoc = await firestore.collection('paymentSettings').doc('zapupi').get();
      if (zapupiDoc.exists) {
        return { id: 'zapupi', ...zapupiDoc.data() } as any;
      }

      const snap = await firestore.collection('paymentSettings').where('isActive', '==', true).limit(5).get();
      for (const docSnap of snap.docs) {
        const data = docSnap.data() || {};
        if (docSnap.id.toLowerCase() === 'zapupi' || String(data.id || '').toLowerCase() === 'zapupi' || String(data.name || '').toLowerCase().includes('zapupi')) {
          return { id: docSnap.id, ...data } as any;
        }
      }
    } catch (adminErr: any) {
      if (!adminErr.message?.includes('PERMISSION_DENIED')) {
        const now = Date.now();
        if (now - lastAdminErrorTime > 300000) {
          console.warn("[Firebase Admin] Payment settings fetch restricted:", adminErr.message);
          lastAdminErrorTime = now;
        }
      }
    }

    try {
      const q = query(collection(frontendFirestore, 'paymentSettings'), where('isActive', '==', true));
      const snap = await getDocs(q);
      for (const docSnap of snap.docs) {
        const data = docSnap.data() || {};
        if (docSnap.id.toLowerCase() === 'zapupi' || String(data.id || '').toLowerCase() === 'zapupi' || String(data.name || '').toLowerCase().includes('zapupi')) {
          return { id: docSnap.id, ...data } as any;
        }
      }
    } catch {
      // Fallback to env config
    }

    if (zapupiConfig.apiKey) {
      console.log("[ZapUPI] Using environment variable fallback for configuration.");
      return zapupiConfig;
    }

    return null;
  }

  // Uncompressed Original-Quality Image Upload Endpoint
  serverApp.post("/api/upload-image", async (req, res) => {
    try {
      const { imageBase64, filename } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: "Missing image data" });
      }

      // If ImgBB API Key is configured, upload original high-res image to ImgBB
      const imgbbKey = process.env.IMGBB_API_KEY || process.env.IMAGEBB_API_KEY || process.env.VITE_IMGBB_API_KEY;
      if (imgbbKey) {
        try {
          const rawBase64 = imageBase64.includes(",") ? imageBase64.split(",")[1] : imageBase64;
          const formData = new URLSearchParams();
          formData.append("image", rawBase64);
          
          const imgbbRes = await axios.post(`https://api.imgbb.com/1/upload?key=${imgbbKey}`, formData.toString(), {
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            timeout: 30000
          });
          if (imgbbRes.data?.data?.url) {
            console.log(`[Upload] Image uploaded to ImgBB at full original quality: ${imgbbRes.data.data.url}`);
            return res.json({ url: imgbbRes.data.data.url });
          }
        } catch (imgbbErr: any) {
          console.warn("[Upload] ImgBB upload failed, saving to local static storage:", imgbbErr.message);
        }
      }

      const ALLOWED_IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
      let ext = "png";
      let base64Data = imageBase64;
      if (imageBase64.startsWith("data:")) {
        const match = imageBase64.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
        if (match) {
          const candidate = match[1] === "jpeg" ? "jpg" : match[1].toLowerCase();
          if (ALLOWED_IMAGE_EXTS.has(candidate)) ext = candidate;
          base64Data = match[2];
        }
      } else if (filename && filename.includes(".")) {
        const candidate = String(filename.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        if (ALLOWED_IMAGE_EXTS.has(candidate)) ext = candidate;
      }

      const safeName = `match_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
      const filePath = path.join(uploadsDir, safeName);
      
      fs.writeFileSync(filePath, Buffer.from(base64Data, "base64"));
      const directUrl = `/uploads/${safeName}`;
      console.log(`[Upload] Image saved locally at 100% original quality: ${directUrl}`);
      
      return res.json({ url: directUrl });
    } catch (error: any) {
      console.error("[Upload] Error saving uncompressed image:", error.message);
      return res.status(500).json({ error: "Failed to upload image" });
    }
  });

  // ZapUPI Gateway Helpers

  const getSafeZapUpiBaseUrl = (): string => {
    const raw = (process.env.ZAPUPI_BASE_URL || "https://pay.zapupi.com").trim().replace(/\/$/, "");
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "https:") {
        if (parsed.hostname === "api.zapupi.com") return "https://pay.zapupi.com";
        if (parsed.hostname === "zapupi.com" || parsed.hostname.endsWith(".zapupi.com")) {
          return `${parsed.protocol}//${parsed.host}`;
        }
      }
    } catch {
      // Fallback to default ZapUPI URL
    }
    return "https://pay.zapupi.com";
  };

  const isSafeZapUpiPaymentUrl = (rawUrl: unknown): rawUrl is string => {
    if (typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    if (
      trimmed.startsWith("upi://") ||
      trimmed.startsWith("tez://") ||
      trimmed.startsWith("phonepe://") ||
      trimmed.startsWith("paytmmp://")
    ) {
      return true;
    }
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:";
    } catch {
      return false;
    }
  };

  const verifyCallerToken = async (req: express.Request): Promise<{ uid: string; idToken: string } | null> => {
    const authHeader = String(req.headers.authorization || "");
    if (!authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const uid = await verifyCallerIdToken(token, app, firebaseConfig.apiKey || "");
    return uid ? { uid, idToken: token } : null;
  };

  const isZapUpiGatewayObj = (cfg: any): boolean => {
    if (!cfg) return false;
    const idLower = String(cfg.id || "").toLowerCase();
    const nameLower = String(cfg.name || "").toLowerCase();
    return idLower === "zapupi" || nameLower.includes("zapupi");
  };

  // ZapUPI Order Creation
  serverApp.post("/api/zapupi/create-order", async (req, res) => {
    try {
      const { amount, userId } = req.body || {};
      const numericAmount = Number(amount);

      if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 1000000) {
        return res.status(400).json({ success: false, error: "Invalid deposit amount (1 to 1000000)" });
      }
      if (!userId || typeof userId !== "string" || !/^[a-zA-Z0-9_-]{4,128}$/.test(userId)) {
        return res.status(400).json({ success: false, error: "Missing or invalid userId" });
      }

      const authInfo = await verifyCallerToken(req);
      if (!authInfo) {
        return res.status(401).json({ success: false, error: "Authentication required." });
      }
      if (authInfo.uid !== userId) {
        return res.status(403).json({ success: false, error: "Caller mismatch." });
      }

      let config: any = await getActiveGateway();
      if (!isZapUpiGatewayObj(config) || !config?.apiKey) {
        const restCfg = await fetchZapUpiConfigViaRest({
          projectId: preferredProjectId,
          databaseId,
          idToken: authInfo.idToken
        });
        if (restCfg) config = restCfg;
      }

      let apiKey = (process.env.ZAPUPI_API_KEY || "").trim();
      let secretKey = (process.env.ZAPUPI_SECRET_KEY || "").trim();
      let merchantId = "";

      if (config && isZapUpiGatewayObj(config)) {
        if (config.apiKey) apiKey = String(config.apiKey).trim();
        if (config.secretKey) secretKey = String(config.secretKey).trim();
        if (config.merchantId) merchantId = String(config.merchantId).trim();
      } else if (config && !isZapUpiGatewayObj(config) && !apiKey) {
        return res.status(400).json({ success: false, error: "ZapUPI is not the active payment gateway in Admin." });
      }

      if (!apiKey) {
        return res.status(500).json({ success: false, error: "ZapUPI API key is missing. Add it in Admin -> Payment Gateways." });
      }

      let customerName = "Sheru Esports User";
      let customerEmail = "user@sheruesports.com";
      let customerPhone = "9999999999";

      let userData: Record<string, any> | null = null;
      try {
        const userDoc = await firestore.collection("users").doc(userId).get();
        if (userDoc.exists) {
          userData = userDoc.data() || {};
        }
      } catch {
        // Fallback to REST metadata
      }
      if (!userData) {
        userData = await fetchUserProfileViaRest({
          projectId: preferredProjectId,
          databaseId,
          idToken: authInfo.idToken,
          userId
        });
      }
      if (userData) {
        customerName = String(userData.username || customerName).slice(0, 60);
        customerEmail = String(userData.email || customerEmail).slice(0, 120);
        const digits = String(userData.mobile || userData.phone || "").replace(/\D/g, "").slice(-10);
        if (digits.length === 10) customerPhone = digits;
      }

      const orderId = `zap_${Date.now()}_${userId}`;

      let baseUrlFull = (process.env.APP_URL || "").trim();
      if (!baseUrlFull) {
        const publicHost = req.headers["x-forwarded-host"] || req.headers.host;
        const protocol = req.headers["x-forwarded-proto"] || "https";
        baseUrlFull = `${protocol}://${publicHost}`;
      }
      baseUrlFull = baseUrlFull.replace(/\/$/, "");

      let txPersisted = false;
      try {
        await firestore.collection("transactions").doc(orderId).set(
          {
            userId,
            amount: numericAmount,
            status: "pending",
            type: "deposit",
            gateway: "zapupi",
            title: "Deposit via ZapUPI",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
        txPersisted = true;
      } catch {
        // Fallback to REST transaction creation
      }
      if (!txPersisted) {
        txPersisted = await createPendingTransactionViaRest({
          projectId: preferredProjectId,
          databaseId,
          idToken: authInfo.idToken,
          orderId,
          userId,
          amount: numericAmount
        });
      }

      const payload: Record<string, string> = {
        zap_key: apiKey,
        api_key: apiKey,
        token_key: apiKey,
        order_id: orderId,
        client_order_id: orderId,
        amount: numericAmount.toFixed(2),
        customer_name: customerName,
        customer_email: customerEmail,
        customer_mobile: customerPhone,
        remark: `Deposit | ${userId}`,
        webhook_url: `${baseUrlFull}/api/zapupi/webhook`,
        callback_url: `${baseUrlFull}/wallet?payment=checking&order_id=${orderId}`,
        success_url: `${baseUrlFull}/wallet?payment=checking&order_id=${orderId}`,
        failed_url: `${baseUrlFull}/wallet?payment=failed&order_id=${orderId}`,
        timeout_url: `${baseUrlFull}/wallet?payment=timeout&order_id=${orderId}`,
        redirect_url: `${baseUrlFull}/wallet?payment=checking&order_id=${orderId}`,
        return_url: `${baseUrlFull}/wallet?payment=checking&order_id=${orderId}`,
        description: `Wallet Deposit - ${userId}`
      };

      if (secretKey) payload.secret_key = secretKey;
      if (merchantId) {
        payload.cashier_id = merchantId;
        payload.merchant_id = merchantId;
      }

      const baseUrl = getSafeZapUpiBaseUrl();
      const createEndpoints = Array.from(
        new Set([`${baseUrl}/api/create-order`, "https://pay.zapupi.com/api/create-order"])
      );

      let lastErr = "";
      for (let i = 0; i < createEndpoints.length; i++) {
        const zapUrl = createEndpoints[i];
        try {
          const response = await axios.post(zapUrl, payload, {
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "SheruEsports-Server/1.8",
              Accept: "application/json"
            },
            timeout: i === 0 ? 8500 : 5000
          });

          const json = response.data || {};
          let paymentUrl: string | undefined =
            json.redirect_url ||
            json.payment_url ||
            json.paymentUrl ||
            json.url ||
            json.result?.payment_url ||
            json.result?.redirect_url ||
            json.result?.url ||
            json.data?.payment_url ||
            json.data?.redirect_url;

          const payId = json.pay_id || json.result?.pay_id || json.data?.pay_id;
          if (!paymentUrl && typeof payId === "string" && payId.trim()) {
            paymentUrl = `${baseUrl}/pay/${encodeURIComponent(payId.trim())}`;
          }

          const statusStr = String(json.status || "").toLowerCase();
          if (
            (json.status === true || statusStr === "success" || statusStr === "true" || Boolean(paymentUrl)) &&
            isSafeZapUpiPaymentUrl(paymentUrl)
          ) {
            return res.json({
              success: true,
              order_id: orderId,
              txPersisted,
              payment_url: paymentUrl,
              redirect_url: paymentUrl,
              paymentUrl,
              pay_id: payId
            });
          }
          return res.status(400).json({ error: json.msg || json.message || "Payment initiation failed at ZapUPI" });
        } catch (err: any) {
          const httpStatus = err?.response?.status;
          const msg = err?.response?.data?.message || err?.response?.data?.msg || err?.message || "Gateway error";
          if (!lastErr) lastErr = String(msg);
          if (httpStatus && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 404) {
            return res.status(400).json({ error: String(msg) });
          }
        }
      }
      return res.status(502).json({ error: `ZapUPI gateway unreachable: ${lastErr || "Connection timed out"}` });
    } catch (error: any) {
      console.error("[ZapUPI] Order Creation Exception:", error.message);
      return res.status(400).json({ error: "Internal server error" });
    }
  });

  // Helper to handle ZapUPI Wallet Credit
  async function processZapUPIPayment(orderId: string, verifiedAmount: any, transactionId: string, utr: string, environment?: string) {
    const parts = orderId.split("_");
    const userId = parts.length >= 3 && parts[0] === "zap" ? parts.slice(2).join("_") : parts[parts.length - 1];

    if (!userId) {
      return { success: false, error: "User identification failed" };
    }

    const transRef = firestore.collection("transactions").doc(orderId);
    const userRef = firestore.collection("users").doc(userId);

    return await firestore.runTransaction(async (t: any) => {
      const transDoc = await t.get(transRef);
      if (transDoc.exists && transDoc.data()?.status === "completed") {
        return { alreadyProcessed: true };
      }

      const depositAmount = Number(verifiedAmount);
      if (!Number.isFinite(depositAmount) || depositAmount <= 0) {
        throw new Error("Invalid deposit amount");
      }

      t.set(
        transRef,
        {
          userId,
          type: "deposit",
          amount: depositAmount,
          status: "completed",
          title: "Deposit via ZapUPI",
          paymentId: transactionId || orderId,
          utr: utr || "",
          gateway: "zapupi",
          environment: environment || "production",
          updatedAt: FieldValue.serverTimestamp(),
          createdAt: transDoc.exists ? transDoc.data()?.createdAt : FieldValue.serverTimestamp()
        },
        { merge: true }
      );

      t.update(userRef, {
        "wallet.deposit": FieldValue.increment(depositAmount),
        "stats.totalDeposited": FieldValue.increment(depositAmount)
      });

      const notifId = buildDepositNotifDocIdRest(orderId);
      const amtText = depositAmount.toLocaleString("en-IN");
      const utrPart = utr ? ` (UTR: ${utr})` : "";
      const notifRef = firestore.collection("notifications").doc(notifId);
      t.set(
        notifRef,
        {
          title: `Deposit Successful: ₹${amtText}`,
          message: `₹${amtText} has been added to your Deposit Wallet via ZapUPI${utrPart}.`,
          type: "deposit",
          audience: "user",
          amount: depositAmount,
          targetUserId: userId,
          actionPage: "wallet",
          actionText: "View Wallet",
          readBy: [],
          createdAt: FieldValue.serverTimestamp(),
          createdAtMs: Date.now()
        },
        { merge: true }
      );

      return { success: true };
    });
  }

  // ZapUPI Status Check API
  serverApp.post("/api/zapupi/check-status", async (req, res) => {
    try {
      const { order_id, action } = req.body || {};
      const requestedAction = action === "cancel" ? "cancel" : "check";
      if (!order_id || typeof order_id !== "string" || !/^[a-zA-Z0-9_-]{4,128}$/.test(order_id)) {
        return res.status(400).json({ error: "Missing or invalid order_id" });
      }

      const authInfo = await verifyCallerToken(req);
      if (!authInfo) {
        return res.status(401).json({ error: "Authentication required." });
      }

      const parts = order_id.split("_");
      const orderOwnerUid = parts.length >= 3 && parts[0] === "zap" ? parts.slice(2).join("_") : "";
      if (orderOwnerUid && orderOwnerUid !== authInfo.uid) {
        return res.status(403).json({ error: "Access denied for this order." });
      }

      let originalAmount = 0;
      if (firestore) {
        try {
          const existingDoc = await firestore.collection("transactions").doc(order_id).get();
          if (existingDoc.exists) {
            const td = existingDoc.data() || {};
            if (td.userId && td.userId !== authInfo.uid) {
              return res.status(403).json({ error: "Access denied for this order." });
            }
            if (td.status === "completed") {
              return res.json({ success: true, status: "success", walletCredited: true, alreadyProcessed: true });
            }
            if (td.status === "failed") {
              return res.json({ success: false, status: "cancelled", walletCredited: false });
            }
            originalAmount = Number(td.amount || 0);
          }
        } catch {
          // Ignore non-fatal prefetch
        }
      }

      let config: any = await getActiveGateway();
      if (!isZapUpiGatewayObj(config) || !config?.apiKey) {
        const restCfg = await fetchZapUpiConfigViaRest({
          projectId: preferredProjectId,
          databaseId,
          idToken: authInfo.idToken
        });
        if (restCfg) config = restCfg;
      }
      const apiKey = String((isZapUpiGatewayObj(config) ? config?.apiKey : "") || process.env.ZAPUPI_API_KEY || "").trim();
      const secretKey = String((isZapUpiGatewayObj(config) ? config?.secretKey : "") || process.env.ZAPUPI_SECRET_KEY || "").trim();

      if (!apiKey) {
        return res.status(500).json({ error: "ZapUPI API key is missing." });
      }

      const safeBase = getSafeZapUpiBaseUrl();
      const statusEndpoints = Array.from(
        new Set([
          `${safeBase}/api/order-status`,
          "https://pay.zapupi.com/api/order-status"
        ])
      );

      const payload: Record<string, string> = {
        zap_key: apiKey,
        api_key: apiKey,
        token_key: apiKey,
        order_id
      };
      if (secretKey) payload.secret_key = secretKey;

      let status: "success" | "failed" | "pending" = "pending";
      let verifiedData: any = null;
      let parsedResult = { status: "pending" as "success" | "failed" | "pending", amount: 0, txnId: order_id, utr: "" };

      for (let i = 0; i < statusEndpoints.length; i++) {
        const verifyUrl = statusEndpoints[i];
        try {
          const verifyRes = await axios.post(verifyUrl, payload, {
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            timeout: i === 0 ? 4500 : 3000
          });
          const vData = verifyRes.data || {};
          const interpreted = interpretZapUpiResponse(vData, order_id);
          if (interpreted.status === "success") {
            status = "success";
            parsedResult = interpreted;
            verifiedData = vData;
            break;
          } else if (interpreted.status === "failed") {
            status = "failed";
            parsedResult = interpreted;
            verifiedData = vData;
            break;
          }
          if (vData && typeof vData === "object") {
            verifiedData = vData;
            parsedResult = interpreted;
            break;
          }
        } catch {
          // Try next endpoint
        }
      }

      if (status === "success" && verifiedData) {
        const reportedAmount = parsedResult.amount > 0 ? parsedResult.amount : originalAmount;
        const amount =
          originalAmount > 0 && Number.isFinite(reportedAmount) && reportedAmount > 0
            ? Math.min(reportedAmount, originalAmount)
            : reportedAmount;
        const txId = parsedResult.txnId || order_id;
        const utr = parsedResult.utr || "";

        let walletCredited = false;
        try {
          const result = await processZapUPIPayment(order_id, amount, txId, utr);
          walletCredited = Boolean(result.success || result.alreadyProcessed);
        } catch {
          walletCredited = false;
        }
        if (orderOwnerUid || authInfo.uid) {
          await createDepositNotificationViaRest({
            projectId: preferredProjectId,
            databaseId,
            idToken: authInfo.idToken,
            orderId: order_id,
            userId: orderOwnerUid || authInfo.uid,
            amount,
            outcome: "completed",
            utr
          }).catch(() => {});
        }
        return res.json({ success: true, status: "success", walletCredited, amount, txn_id: txId, utr });
      }

      if (status === "failed" || requestedAction === "cancel") {
        const cancelTitle =
          status === "failed" ? "Deposit Failed (ZapUPI)" : "Deposit Cancelled (ZapUPI)";
        let updatedCancel = false;
        const targetUid = orderOwnerUid || authInfo.uid;
        if (firestore) {
          try {
            const ref = firestore.collection("transactions").doc(order_id);
            await firestore.runTransaction(async (t: any) => {
              const snap = await t.get(ref);
              if (snap.exists && snap.data()?.status === "completed") return;
              if (snap.exists) {
                t.update(ref, {
                  status: "failed",
                  title: cancelTitle,
                  updatedAt: FieldValue.serverTimestamp()
                });
                const amt = Number(snap.data()?.amount || originalAmount || 0);
                const amtText = amt > 0 ? ` of ₹${amt.toLocaleString("en-IN")}` : "";
                const notifRef = firestore.collection("notifications").doc(buildDepositNotifDocIdRest(order_id));
                t.set(
                  notifRef,
                  {
                    title: "Deposit Failed / Cancelled",
                    message: `Your ZapUPI deposit${amtText} could not be completed. No money was charged.`,
                    type: "alert",
                    audience: "user",
                    amount: amt,
                    targetUserId: snap.data()?.userId || targetUid,
                    actionPage: "wallet",
                    actionText: "Check Wallet",
                    readBy: [],
                    createdAt: FieldValue.serverTimestamp(),
                    createdAtMs: Date.now()
                  },
                  { merge: true }
                );
                updatedCancel = true;
              }
            });
          } catch {
            // Fall through to REST update
          }
        }
        if (!updatedCancel) {
          await updateTransactionStatusViaRest({
            projectId: preferredProjectId,
            databaseId,
            idToken: authInfo.idToken,
            orderId: order_id,
            status: "failed",
            title: cancelTitle
          });
          if (targetUid) {
            await createDepositNotificationViaRest({
              projectId: preferredProjectId,
              databaseId,
              idToken: authInfo.idToken,
              orderId: order_id,
              userId: targetUid,
              amount: originalAmount,
              outcome: "failed"
            }).catch(() => {});
          }
        }
        return res.json({
          success: false,
          status: requestedAction === "cancel" ? "cancelled" : "failed",
          walletCredited: false
        });
      }

      return res.json({ success: true, status: "pending", walletCredited: false });
    } catch (error: any) {
      console.error("[ZapUPI Status Check] Error:", error.message);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ZapUPI Webhook
  serverApp.post("/api/zapupi/webhook", async (req, res) => {
    try {
      const { status, order_id, amount, pay_amount, txn_id, utr, environment } = req.body || {};

      const orderIdFinal = String(order_id || req.body?.orderId || req.body?.client_order_id || "").trim();
      const amountFinal = pay_amount || amount || req.body?.order_amount;
      const statusFinal = status || req.body?.orderStatus;
      const transactionId = String(txn_id || req.body?.tx_id || orderIdFinal);
      const utrFinal = String(utr || "");

      if (!orderIdFinal || !/^[a-zA-Z0-9_-]{4,128}$/.test(orderIdFinal)) {
        return res.status(400).json({ success: false, error: "Missing or invalid order_id" });
      }

      const config: any = await getActiveGateway();
      const apiKey = String((config?.id === "zapupi" ? config?.apiKey : "") || process.env.ZAPUPI_API_KEY || "").trim();
      const secretKey = String((config?.id === "zapupi" ? config?.secretKey : "") || process.env.ZAPUPI_SECRET_KEY || "").trim();
      const webhookSecret = String(config?.webhookSecret || "").trim();

      const bodyInterpreted = interpretZapUpiResponse(req.body, orderIdFinal);
      const isBodySuccess = bodyInterpreted.status === "success";

      let isVerified = false;
      let verifiedAmount = bodyInterpreted.amount || amountFinal;
      let zapTransactionData: any = null;
      let parsedGateway = bodyInterpreted;

      if (isBodySuccess && apiKey) {
        const safeBase = getSafeZapUpiBaseUrl();
        const hosts = Array.from(new Set([safeBase, "https://pay.zapupi.com"]));
        const paths = ["/api/order-status"];
        const verifyPayload: Record<string, string> = {
          zap_key: apiKey,
          api_key: apiKey,
          token_key: apiKey,
          order_id: orderIdFinal
        };
        if (secretKey) verifyPayload.secret_key = secretKey;

        outer: for (const host of hosts) {
          for (const routePath of paths) {
            const verifyUrl = `${host}${routePath}`;
            try {
              const verifyRes = await axios.post(verifyUrl, verifyPayload, {
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                timeout: 8000
              });
              const vData = verifyRes.data || {};
              const interpreted = interpretZapUpiResponse(vData, orderIdFinal);
              if (interpreted.status === "success") {
                isVerified = true;
                verifiedAmount = interpreted.amount || verifiedAmount;
                zapTransactionData = vData;
                parsedGateway = interpreted;
                break outer;
              } else if (interpreted.status === "failed") {
                parsedGateway = interpreted;
                break outer;
              }
            } catch {
              // Try next endpoint
            }
          }
        }
      }

      if (!isVerified && isBodySuccess && parsedGateway.status !== "failed" && webhookSecret) {
        const providedSecret = String(req.headers["x-webhook-secret"] || req.headers["x-zapupi-secret"] || "");
        if (providedSecret.length === webhookSecret.length && providedSecret.length > 0) {
          isVerified = crypto.timingSafeEqual(Buffer.from(providedSecret), Buffer.from(webhookSecret));
        }
      }

      if (isVerified) {
        await processZapUPIPayment(
          orderIdFinal,
          verifiedAmount,
          parsedGateway.txnId || transactionId || zapTransactionData?.txn_id || orderIdFinal,
          parsedGateway.utr || utrFinal || zapTransactionData?.utr || "",
          environment
        );
      } else if ((bodyInterpreted.status === "failed" || parsedGateway.status === "failed") && firestore) {
        try {
          const ref = firestore.collection("transactions").doc(orderIdFinal);
          const snap = await ref.get();
          if (snap.exists && snap.data()?.status !== "completed") {
            const td = snap.data() || {};
            const amt = Number(td.amount || amountFinal || 0);
            const parts = orderIdFinal.split("_");
            const targetUid = td.userId || (parts.length >= 3 && parts[0] === "zap" ? parts.slice(2).join("_") : "");
            await ref.update({ status: "failed", title: "Deposit Failed (ZapUPI)", updatedAt: FieldValue.serverTimestamp() });
            if (targetUid) {
              const amtText = amt > 0 ? ` of ₹${amt.toLocaleString("en-IN")}` : "";
              await firestore
                .collection("notifications")
                .doc(buildDepositNotifDocIdRest(orderIdFinal))
                .set(
                  {
                    title: "Deposit Failed / Cancelled",
                    message: `Your ZapUPI deposit${amtText} failed. No money was charged from your wallet.`,
                    type: "alert",
                    audience: "user",
                    amount: amt,
                    targetUserId: targetUid,
                    actionPage: "wallet",
                    actionText: "Check Wallet",
                    readBy: [],
                    createdAt: FieldValue.serverTimestamp(),
                    createdAtMs: Date.now()
                  },
                  { merge: true }
                );
            }
          }
        } catch {
          // ignore
        }
      }

      return res.status(200).send("OK");
    } catch (error: any) {
      console.error("[ZapUPI Webhook] CRITICAL ERROR:", error.message);
      return res.status(500).send("Internal Server Error");
    }
  });

  serverApp.post("/api/auth/ip-guard", async (req, res) => {
    try {
      const result = await handleIpGuardRequest({
        method: req.method,
        body: req.body || {},
        headers: req.headers || {},
        remoteAddress: req.socket?.remoteAddress,
      });
      return res.status(result.status).json(result.payload);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "IP verification failed" });
    }
  });

  // ============================================================================
  // Admin Zero-GitHub WebApp & Android APK Builder Endpoints
  // ============================================================================
  serverApp.get("/api/webapp/latest", async (_req, res) => {
    const cfg = loadWebAppConfig();
    const last = cfg.lastBuild;
    if (cfg.publishToUsers && last?.apkFileName) {
      const safePath = resolveBuildArtifactPath(last.apkFileName);
      if (safePath && fs.existsSync(safePath)) {
        return res.json({
          hasApk: true,
          apkDownloadUrl: `/api/webapp/download/${encodeURIComponent(last.apkFileName)}`,
          hostedApkUrl: cfg.hostedApkUrl || null,
          apkFileName: last.apkFileName,
          appName: cfg.appName,
          versionName: last.appVersion,
          versionCode: last.versionCode,
          apkSizeBytes: last.apkSizeBytes,
          builtAt: last.builtAt,
          engine: last.engine,
          packageId: cfg.packageId,
        });
      }
    }

    if (cfg.publishToUsers && cfg.hostedApkUrl) {
      return res.json({
        hasApk: true,
        apkDownloadUrl: cfg.hostedApkUrl,
        apkFileName: `${cfg.shortName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "sheruesports"}-v${cfg.versionName}.apk`,
        appName: cfg.appName,
        versionName: cfg.versionName,
        versionCode: cfg.versionCode,
        apkSizeBytes: 0,
        builtAt: cfg.updatedAt,
        engine: cfg.engine,
        packageId: cfg.packageId,
      });
    }

    try {
      const snap = await getDoc(doc(frontendFirestore, "appSettings", "webapp_config"));
      if (snap.exists()) {
        const remote = snap.data() as any;
        const canPublish = remote?.publishToUsers !== false;
        const remoteHosted = typeof remote?.hostedApkUrl === "string" ? remote.hostedApkUrl.trim() : "";
        if (canPublish && remoteHosted && remoteHosted.startsWith("https://")) {
          return res.json({
            hasApk: true,
            apkDownloadUrl: remoteHosted,
            apkFileName: remote?.lastBuild?.apkFileName || `${(remote?.shortName || cfg.shortName).toLowerCase()}-v${remote?.versionName || cfg.versionName}.apk`,
            appName: remote?.appName || cfg.appName,
            versionName: remote?.lastBuild?.appVersion || remote?.versionName || cfg.versionName,
            versionCode: Number(remote?.lastBuild?.versionCode || remote?.versionCode || cfg.versionCode),
            apkSizeBytes: Number(remote?.lastBuild?.apkSizeBytes || 0),
            builtAt: Number(remote?.lastBuild?.builtAt || remote?.updatedAt || Date.now()),
            engine: remote?.engine || cfg.engine,
            packageId: remote?.packageId || cfg.packageId,
          });
        }
      }
    } catch {
      // Ignore fallback read errors
    }

    return res.json({
      hasApk: false,
      appName: cfg.appName,
      versionName: cfg.versionName,
      packageId: cfg.packageId,
    });
  });

  serverApp.get("/api/webapp/config", async (req, res) => {
    const adminCaller = await verifyCallerAdmin(
      req.headers.authorization,
      app,
      firebaseConfig.apiKey || ""
    );
    if (!adminCaller) {
      return res.status(401).json({ success: false, error: "Admin authentication required." });
    }
    const config = loadWebAppConfig();
    return res.json({
      success: true,
      config,
      hasSavedKeystore: hasSavedKeystore(),
    });
  });

  serverApp.post("/api/webapp/config", async (req, res) => {
    const adminCaller = await verifyCallerAdmin(
      req.headers.authorization,
      app,
      firebaseConfig.apiKey || ""
    );
    if (!adminCaller) {
      return res.status(401).json({ success: false, error: "Admin authentication required." });
    }

    const existing = loadWebAppConfig();
    const validated = validateAndSanitizeWebAppInput(req.body, existing);
    if ("error" in validated) {
      return res.status(400).json({ success: false, error: validated.error });
    }

    const urlCheck = await validatePublicHttpsUrl(validated.config.appUrl);
    if ("error" in urlCheck) {
      return res.status(400).json({ success: false, error: urlCheck.error });
    }

    const saved = saveWebAppConfig(validated.config);
    return res.json({
      success: true,
      config: saved,
      hasSavedKeystore: hasSavedKeystore(),
    });
  });

  serverApp.post("/api/webapp/upload-icon", async (req, res) => {
    const adminCaller = await verifyCallerAdmin(
      req.headers.authorization,
      app,
      firebaseConfig.apiKey || ""
    );
    if (!adminCaller) {
      return res.status(401).json({ success: false, error: "Admin authentication required." });
    }

    try {
      const rawDataUrl = String(req.body?.imageBase64 || "");
      const match = rawDataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
      if (!match) {
        return res.status(400).json({
          success: false,
          error: "Please upload a valid PNG, JPG, or WEBP square icon image.",
        });
      }
      const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
      const buf = Buffer.from(match[2], "base64");
      if (buf.length < 100 || buf.length > 6 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          error: "Icon size must be under 6 MB.",
        });
      }

      const fileName = `webapp_icon_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.${ext}`;
      const targetPath = path.resolve(uploadsDir, fileName);
      if (!targetPath.startsWith(uploadsDir + path.sep)) {
        return res.status(400).json({ success: false, error: "Invalid upload path." });
      }
      fs.writeFileSync(targetPath, buf);
      return res.json({ success: true, url: `/uploads/${fileName}` });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Failed to save icon." });
    }
  });

  serverApp.post("/api/webapp/build-apk", async (req, res) => {
    const adminCaller = await verifyCallerAdmin(
      req.headers.authorization,
      app,
      firebaseConfig.apiKey || ""
    );
    if (!adminCaller) {
      return res.status(401).json({ success: false, error: "Admin authentication required." });
    }

    const existing = loadWebAppConfig();
    const validated = validateAndSanitizeWebAppInput(req.body, existing);
    if ("error" in validated) {
      return res.status(400).json({ success: false, error: validated.error });
    }

    const urlCheck = await validatePublicHttpsUrl(validated.config.appUrl);
    if ("error" in urlCheck) {
      return res.status(400).json({ success: false, error: urlCheck.error });
    }

    const savedCfg = saveWebAppConfig(validated.config);
    const started = await startCloudApkBuild(savedCfg);
    if ("error" in started) {
      return res.status(400).json({ success: false, error: started.error });
    }

    return res.json({
      success: true,
      buildId: started.job.buildId,
      status: started.job.status,
      progress: started.job.progress,
      logs: started.job.logs,
    });
  });

  serverApp.get("/api/webapp/build-status/:buildId", async (req, res) => {
    const adminCaller = await verifyCallerAdmin(
      req.headers.authorization,
      app,
      firebaseConfig.apiKey || ""
    );
    if (!adminCaller) {
      return res.status(401).json({ success: false, error: "Admin authentication required." });
    }

    const buildId = String(req.params.buildId || "").trim();
    if (!/^apk_[0-9]+_[a-f0-9]{8}$/.test(buildId)) {
      return res.status(400).json({ success: false, error: "Invalid buildId." });
    }

    const job = await pollApkBuildJob(buildId);
    if (!job) {
      return res.status(404).json({ success: false, error: "Build session not found or expired." });
    }

    return res.json({
      success: true,
      buildId: job.buildId,
      status: job.status,
      progress: job.progress,
      logs: job.logs,
      error: job.error || null,
      result: job.result
        ? {
            ...job.result,
            apkDownloadUrl: `/api/webapp/download/${encodeURIComponent(job.result.apkFileName)}`,
            aabDownloadUrl: job.result.aabFileName
              ? `/api/webapp/download/${encodeURIComponent(job.result.aabFileName)}`
              : null,
          }
        : null,
    });
  });

  serverApp.get("/api/webapp/download/:fileName", (req, res) => {
    const fileName = String(req.params.fileName || "");
    const safePath = resolveBuildArtifactPath(fileName);
    if (!safePath || !fs.existsSync(safePath)) {
      return res.status(404).json({ success: false, error: "APK artifact not found." });
    }
    const cleanFileName = path.basename(safePath);
    const contentType = cleanFileName.endsWith(".apk")
      ? "application/vnd.android.package-archive"
      : "application/octet-stream";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${cleanFileName}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    return res.sendFile(safePath);
  });

  // API Catch-all for undefined routes
  serverApp.all("/api/*", (req, res) => {
    res.status(404).json({ success: false, error: `API route ${req.method} ${req.originalUrl} not found` });
  });

  // Global error handler for API routes
  serverApp.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith("/api/")) {
      console.error(`[API Error] ${req.method} ${req.path}:`, err);
      return res.status(500).json({ 
        success: false, 
        error: "Internal Server Error", 
        message: err.message 
      });
    }
    next(err);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const hmrEnabled = process.env.ENABLE_HMR === "true" && process.env.DISABLE_HMR !== "true";

    serverApp.get("/sw.js", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      return res.status(200).send("importScripts('/dev-sw.js?dev-sw');\n");
    });

    if (!hmrEnabled) {
      serverApp.get("/@vite/client", (_req, res) => {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        return res.status(200).send(`
const sheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
const cspNonce = typeof document !== "undefined" ? document.querySelector("meta[property=csp-nonce]")?.nonce : undefined;
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (typeof document === "undefined") return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (cspNonce) style.setAttribute("nonce", cspNonce);
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (typeof document === "undefined") return;
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends (typeof HTMLElement !== "undefined" ? HTMLElement : Object) {
  constructor(err) {
    super();
    if (err && console) console.error("[vite]", err);
  }
  close() {
    if (typeof this.remove === "function") this.remove();
  }
}
if (typeof customElements !== "undefined" && !customElements.get("vite-error-overlay")) {
  customElements.define("vite-error-overlay", ErrorOverlay);
}
`);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled,
        ws: hmrEnabled ? undefined : false,
      },
      appType: "spa",
    });
    serverApp.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    serverApp.use(express.static(distPath));
    serverApp.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  serverApp.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
