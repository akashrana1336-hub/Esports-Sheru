import axios from "axios";
import { getFirebaseAdmin } from "./lib/firebase-admin.js";
import {
  loadFirebaseClientConfig,
  verifyCallerIdToken,
  fetchZapUpiConfigViaRest,
  fetchUserProfileViaRest,
  createPendingTransactionViaRest
} from "./lib/firestore-rest.js";

function getSafeZapUpiBaseUrl(): string {
  const raw = (process.env.ZAPUPI_BASE_URL || "https://pay.zapupi.com").trim().replace(/\/$/, "");
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return "https://pay.zapupi.com";
    if (parsed.hostname === "api.zapupi.com") {
      return "https://pay.zapupi.com";
    }
    if (parsed.hostname === "zapupi.com" || parsed.hostname.endsWith(".zapupi.com")) {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    // Fallback to default ZapUPI domain
  }
  return "https://pay.zapupi.com";
}

function isSafeRedirectOrPaymentUrl(rawUrl: unknown): rawUrl is string {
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
}

export default async function handler(req: any, res: any) {
  const requestOrigin = typeof req.headers?.origin === "string" ? req.headers.origin : "";
  if (requestOrigin) {
    res.setHeader("Access-Control-Allow-Origin", requestOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, X-CSRF-Token, X-Requested-With, Accept, Content-Type"
  );

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const clientCfg = loadFirebaseClientConfig();
  const { app, db, projectId, databaseId, FieldValue: FieldValueObj } = getFirebaseAdmin();
  const resolvedProjectId = projectId || clientCfg.projectId;
  const resolvedDatabaseId = databaseId || clientCfg.databaseId;

  try {
    let parsedBody: any = req.body;
    if (typeof parsedBody === "string") {
      try {
        parsedBody = JSON.parse(parsedBody || "{}");
      } catch {
        parsedBody = {};
      }
    }

    const { amount, userId } = parsedBody || {};
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 1000000) {
      return res.status(400).json({
        success: false,
        error: "Invalid deposit amount (must be between 1 and 1000000)."
      });
    }

    if (!userId || typeof userId !== "string" || !/^[a-zA-Z0-9_-]{4,128}$/.test(userId)) {
      return res.status(400).json({ success: false, error: "Missing or invalid userId" });
    }

    const authHeader = String(req.headers?.authorization || "");
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, error: "Authentication required to initiate payment." });
    }
    const idToken = authHeader.slice(7).trim();
    const callerUid = await verifyCallerIdToken(idToken, app, clientCfg.apiKey);
    if (!callerUid) {
      return res.status(401).json({ success: false, error: "Invalid or expired session token." });
    }
    if (callerUid !== userId) {
      return res.status(403).json({ success: false, error: "Caller does not match userId." });
    }

    const loadGatewayConfig = async (): Promise<Record<string, any> | null> => {
      if (db) {
        try {
          const configDoc = await db.collection("paymentSettings").doc("zapupi").get();
          if (configDoc.exists) {
            return configDoc.data() || {};
          }
          const activeSnap = await db.collection("paymentSettings").where("isActive", "==", true).get();
          for (const d of activeSnap.docs) {
            const data = d.data() || {};
            if (
              d.id.toLowerCase() === "zapupi" ||
              String(data.id || "").toLowerCase() === "zapupi" ||
              String(data.name || "").toLowerCase().includes("zapupi")
            ) {
              return data;
            }
          }
        } catch {
          // Fall through to REST
        }
      }
      return fetchZapUpiConfigViaRest({
        projectId: resolvedProjectId,
        databaseId: resolvedDatabaseId,
        idToken
      });
    };

    const loadUserProfile = async (): Promise<Record<string, any> | null> => {
      if (db) {
        try {
          const userDoc = await db.collection("users").doc(userId).get();
          if (userDoc.exists) {
            return userDoc.data() || {};
          }
        } catch {
          // Fall through to REST
        }
      }
      return fetchUserProfileViaRest({
        projectId: resolvedProjectId,
        databaseId: resolvedDatabaseId,
        idToken,
        userId
      });
    };

    const [gatewayConfig, userData] = await Promise.all([loadGatewayConfig(), loadUserProfile()]);

    let apiKey = (process.env.ZAPUPI_API_KEY || "").trim();
    let secretKey = (process.env.ZAPUPI_SECRET_KEY || "").trim();
    let merchantId = "";

    if (gatewayConfig) {
      if (gatewayConfig.isActive === false && !apiKey && !gatewayConfig.apiKey) {
        return res.status(400).json({
          success: false,
          error: "ZapUPI gateway is disabled in Admin settings."
        });
      }
      if (gatewayConfig.apiKey) apiKey = String(gatewayConfig.apiKey).trim();
      if (gatewayConfig.secretKey) secretKey = String(gatewayConfig.secretKey).trim();
      if (gatewayConfig.merchantId) merchantId = String(gatewayConfig.merchantId).trim();
    }

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        error: "ZapUPI API key is missing. Add it in Admin -> Payment Gateways or ZAPUPI_API_KEY env var."
      });
    }

    let customerName = "Sheru Esports User";
    let customerEmail = "user@sheruesports.com";
    let customerPhone = "9999999999";

    if (userData) {
      customerName = String(userData.username || customerName).slice(0, 60);
      customerEmail = String(userData.email || customerEmail).slice(0, 120);
      const digits = String(userData.mobile || userData.phone || "").replace(/\D/g, "").slice(-10);
      if (digits.length === 10) customerPhone = digits;
    }

    const orderId = `zap_${Date.now()}_${userId}`;

    let baseUrlFull = (process.env.APP_URL || "").trim();
    if (!baseUrlFull) {
      const protocol = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
      baseUrlFull = `${protocol}://${host}`;
    }
    baseUrlFull = baseUrlFull.replace(/\/$/, "");

    let txPersisted = false;
    if (db && FieldValueObj) {
      try {
        await db.collection("transactions").doc(orderId).set(
          {
            userId,
            amount: numericAmount,
            status: "pending",
            type: "deposit",
            gateway: "zapupi",
            title: "Deposit via ZapUPI",
            createdAt: FieldValueObj.serverTimestamp(),
            updatedAt: FieldValueObj.serverTimestamp()
          },
          { merge: true }
        );
        txPersisted = true;
      } catch {
        // Fallback to REST below
      }
    }

    if (!txPersisted) {
      txPersisted = await createPendingTransactionViaRest({
        projectId: resolvedProjectId,
        databaseId: resolvedDatabaseId,
        idToken,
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

    if (secretKey) {
      payload.secret_key = secretKey;
    }
    if (merchantId) {
      payload.cashier_id = merchantId;
      payload.merchant_id = merchantId;
    }

    const apiBase = getSafeZapUpiBaseUrl();
    const endpoints = Array.from(
      new Set([`${apiBase}/api/create-order`, "https://pay.zapupi.com/api/create-order"])
    );

    let lastGatewayErr = "";
    for (let i = 0; i < endpoints.length; i++) {
      const targetUrl = endpoints[i];
      const timeoutMs = i === 0 ? 8500 : 5000;
      try {
        const response = await axios.post(targetUrl, payload, {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "SheruEsports-Server/1.8",
            Accept: "application/json"
          },
          timeout: timeoutMs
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
          paymentUrl = `${apiBase}/pay/${encodeURIComponent(payId.trim())}`;
        }

        const statusStr = String(json.status || "").toLowerCase();
        if (
          (json.status === true || statusStr === "success" || statusStr === "true" || Boolean(paymentUrl)) &&
          isSafeRedirectOrPaymentUrl(paymentUrl)
        ) {
          return res.status(200).json({
            success: true,
            order_id: orderId,
            txPersisted,
            payment_url: paymentUrl,
            redirect_url: paymentUrl,
            paymentUrl,
            pay_id: payId
          });
        }

        return res.status(400).json({
          success: false,
          error: json.msg || json.message || "Payment initiation failed at ZapUPI gateway"
        });
      } catch (err: any) {
        const httpStatus = err?.response?.status;
        const msg = err?.response?.data?.message || err?.response?.data?.msg || err?.message || "Gateway error";
        if (!lastGatewayErr) lastGatewayErr = String(msg);
        // Only try fallback host on network/timeout/404 errors, not explicit 4xx validation rejection from ZapUPI
        if (httpStatus && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 404) {
          return res.status(400).json({ success: false, error: String(msg) });
        }
      }
    }

    return res.status(502).json({
      success: false,
      error: `ZapUPI gateway unreachable: ${lastGatewayErr || "Connection timed out"}`
    });
  } catch (error: any) {
    console.error("[ZapUPI Create Order] Internal Exception:", error?.message || error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
}
