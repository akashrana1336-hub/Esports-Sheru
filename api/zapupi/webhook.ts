import crypto from "crypto";
import axios from "axios";
import { getFirebaseAdmin } from "./lib/firebase-admin.js";
import { buildDepositNotifDocIdRest } from "./lib/firestore-rest.js";
import { interpretZapUpiResponse } from "./lib/zapupi-status.js";

function getSafeZapUpiBaseUrl(): string | null {
  const raw = (process.env.ZAPUPI_BASE_URL || "").trim().replace(/\/$/, "");
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname === "api.zapupi.com") return "https://pay.zapupi.com";
    if (parsed.hostname === "zapupi.com" || parsed.hostname.endsWith(".zapupi.com")) {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    // Ignore invalid URL
  }
  return null;
}

function extractUserIdFromOrderId(orderId: string): string {
  const parts = orderId.split("_");
  if (parts.length >= 3 && parts[0] === "zap") {
    return parts.slice(2).join("_");
  }
  return "";
}

function safeSecretMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-webhook-secret, x-zapupi-secret");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  let parsedBody: any = req.body;
  if (typeof parsedBody === "string") {
    try {
      parsedBody = JSON.parse(parsedBody || "{}");
    } catch {
      parsedBody = {};
    }
  }

  if (!parsedBody || typeof parsedBody !== "object") {
    return res.status(400).json({ success: false, error: "Invalid body" });
  }

  const { db, FieldValue: FieldValueObj } = getFirebaseAdmin();
  if (!db || !FieldValueObj) {
    return res.status(503).json({
      success: false,
      error: "FIREBASE_SERVICE_ACCOUNT_KEY must be configured in server environment variables for webhook auto-credit."
    });
  }

  try {
    const { status, order_id, amount, pay_amount, txn_id, utr } = parsedBody;

    const orderIdFinal = String(order_id || parsedBody.orderId || parsedBody.client_order_id || "").trim();
    const amountFinal = pay_amount || amount || parsedBody.order_amount;
    const statusFinal = status || parsedBody.orderStatus || parsedBody.order_status;
    const transactionId = String(txn_id || parsedBody.tx_id || orderIdFinal);
    const utrFinal = String(utr || parsedBody.bank_ref_num || "");

    if (!orderIdFinal || !/^[a-zA-Z0-9_-]{4,128}$/.test(orderIdFinal)) {
      return res.status(400).json({ success: false, error: "Missing or invalid order_id" });
    }

    const transRef = db.collection("transactions").doc(orderIdFinal);
    const transDoc = await transRef.get();
    const transData = transDoc.exists ? transDoc.data() || {} : {};

    if (transData.status === "completed") {
      return res.status(200).send("OK - Already Processed");
    }

    const userId = transData.userId || extractUserIdFromOrderId(orderIdFinal);
    if (!userId) {
      return res.status(200).send("OK - Unknown User");
    }
    const expectedAmount = Number(transData.amount || 0);

    let apiKey = (process.env.ZAPUPI_API_KEY || "").trim();
    let secretKey = (process.env.ZAPUPI_SECRET_KEY || "").trim();
    let webhookSecret = "";

    try {
      let cfg: Record<string, any> | null = null;
      const configDoc = await db.collection("paymentSettings").doc("zapupi").get();
      if (configDoc.exists) {
        cfg = configDoc.data() || {};
      }
      if (cfg) {
        if (cfg.apiKey) apiKey = String(cfg.apiKey).trim();
        if (cfg.secretKey) secretKey = String(cfg.secretKey).trim();
        if (cfg.webhookSecret) webhookSecret = String(cfg.webhookSecret).trim();
      }
    } catch {
      // Use ENV fallback
    }

    const bodyInterpreted = interpretZapUpiResponse(parsedBody, orderIdFinal);
    const isBodySuccess = bodyInterpreted.status === "success";

    let isVerified = false;
    let verifiedGatewayData: any = null;
    let parsedGateway = bodyInterpreted;

    if (isBodySuccess) {
      if (apiKey) {
        const safeCustomBase = getSafeZapUpiBaseUrl();
        const endpoints = Array.from(
          new Set(
            [
              safeCustomBase ? `${safeCustomBase}/api/order-status` : null,
              "https://pay.zapupi.com/api/order-status"
            ].filter(Boolean) as string[]
          )
        );

        const verifyPayload: Record<string, string> = {
          zap_key: apiKey,
          api_key: apiKey,
          token_key: apiKey,
          order_id: orderIdFinal
        };
        if (secretKey) verifyPayload.secret_key = secretKey;

        for (let i = 0; i < endpoints.length; i++) {
          const verifyUrl = endpoints[i];
          const timeoutMs = i === 0 ? 4500 : 3000;
          try {
            const verifyRes = await axios.post(verifyUrl, verifyPayload, {
              headers: { "Content-Type": "application/json", Accept: "application/json" },
              timeout: timeoutMs
            });
            const vData = verifyRes.data || {};
            const interpreted = interpretZapUpiResponse(vData, orderIdFinal);
            if (interpreted.status === "success") {
              isVerified = true;
              verifiedGatewayData = vData;
              parsedGateway = interpreted;
              break;
            }
            if (interpreted.status === "failed") {
              isVerified = false;
              verifiedGatewayData = vData;
              parsedGateway = interpreted;
              break;
            }
          } catch {
            // Try next endpoint
          }
        }
      }

      if (!isVerified && parsedGateway.status !== "failed" && webhookSecret) {
        const providedSecret = String(req.headers["x-webhook-secret"] || req.headers["x-zapupi-secret"] || "");
        if (safeSecretMatch(providedSecret, webhookSecret)) {
          isVerified = true;
        }
      }
    }

    if (isVerified) {
      const reportedAmount = Number(
        parsedGateway.amount || amountFinal || expectedAmount || 0
      );
      const verifiedAmount =
        expectedAmount > 0 && Number.isFinite(reportedAmount) && reportedAmount > 0
          ? Math.min(reportedAmount, expectedAmount)
          : reportedAmount;

      if (Number.isFinite(verifiedAmount) && verifiedAmount > 0) {
        await db.runTransaction(async (t: any) => {
          const freshTransDoc = await t.get(transRef);
          if (freshTransDoc.exists && freshTransDoc.data()?.status === "completed") return;

          const userRef = db.collection("users").doc(userId);
          t.set(
            transRef,
            {
              userId,
              type: "deposit",
              gateway: "zapupi",
              title: "Deposit via ZapUPI",
              status: "completed",
              amount: verifiedAmount,
              paymentId: String(verifiedGatewayData?.txn_id || verifiedGatewayData?.result?.txn_id || transactionId),
              utr: String(verifiedGatewayData?.utr || verifiedGatewayData?.result?.utr || utrFinal),
              updatedAt: FieldValueObj.serverTimestamp(),
              createdAt: freshTransDoc.exists ? freshTransDoc.data()?.createdAt : FieldValueObj.serverTimestamp()
            },
            { merge: true }
          );

          t.update(userRef, {
            "wallet.deposit": FieldValueObj.increment(verifiedAmount),
            "stats.totalDeposited": FieldValueObj.increment(verifiedAmount)
          });

          const utrVal = String(verifiedGatewayData?.utr || verifiedGatewayData?.result?.utr || utrFinal);
          const amtText = verifiedAmount.toLocaleString("en-IN");
          const utrPart = utrVal ? ` (UTR: ${utrVal})` : "";
          const notifRef = db.collection("notifications").doc(buildDepositNotifDocIdRest(orderIdFinal));
          t.set(
            notifRef,
            {
              title: `Deposit Successful: ₹${amtText}`,
              message: `₹${amtText} has been added to your Deposit Wallet via ZapUPI${utrPart}.`,
              type: "deposit",
              audience: "user",
              amount: verifiedAmount,
              targetUserId: userId,
              actionPage: "wallet",
              actionText: "View Wallet",
              readBy: [],
              createdAt: FieldValueObj.serverTimestamp(),
              createdAtMs: Date.now()
            },
            { merge: true }
          );
        });
      }
    } else if (
      (bodyInterpreted.status === "failed" || parsedGateway.status === "failed") &&
      transDoc.exists &&
      transData.status !== "completed"
    ) {
      await transRef.update({ status: "failed", title: "Deposit Failed (ZapUPI)", updatedAt: FieldValueObj.serverTimestamp() });
      const amt = Number(expectedAmount || amountFinal || 0);
      const amtText = amt > 0 ? ` of ₹${amt.toLocaleString("en-IN")}` : "";
      await db
        .collection("notifications")
        .doc(buildDepositNotifDocIdRest(orderIdFinal))
        .set(
          {
            title: "Deposit Failed / Cancelled",
            message: `Your ZapUPI deposit${amtText} failed. No money was charged from your wallet.`,
            type: "alert",
            audience: "user",
            amount: amt,
            targetUserId: userId,
            actionPage: "wallet",
            actionText: "Check Wallet",
            readBy: [],
            createdAt: FieldValueObj.serverTimestamp(),
            createdAtMs: Date.now()
          },
          { merge: true }
        );
    }

    return res.status(200).send("OK");
  } catch (error: any) {
    console.error("[ZapUPI Webhook] Fatal Error:", error?.message || error);
    return res.status(500).send("Internal Server Error");
  }
}
