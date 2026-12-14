import axios from "axios";
import { getFirebaseAdmin } from "./lib/firebase-admin.js";
import {
  loadFirebaseClientConfig,
  verifyCallerIdToken,
  fetchZapUpiConfigViaRest,
  fetchTransactionViaRest,
  updateTransactionStatusViaRest,
  buildDepositNotifDocIdRest,
  createDepositNotificationViaRest
} from "./lib/firestore-rest.js";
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

    const { order_id, action } = parsedBody || {};
    const requestedAction = action === "cancel" ? "cancel" : "check";
    if (!order_id || typeof order_id !== "string" || !/^[a-zA-Z0-9_-]{4,128}$/.test(order_id)) {
      return res.status(400).json({ success: false, error: "Missing or invalid order_id" });
    }

    const authHeader = String(req.headers?.authorization || "");
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, error: "Authentication required." });
    }
    const idToken = authHeader.slice(7).trim();
    const callerUid = await verifyCallerIdToken(idToken, app, clientCfg.apiKey);
    if (!callerUid) {
      return res.status(401).json({ success: false, error: "Invalid or expired session token." });
    }

    const loadTransaction = async (): Promise<{ data: Record<string, any>; ref: any }> => {
      if (db) {
        try {
          const ref = db.collection("transactions").doc(order_id);
          const snap = await ref.get();
          return { data: snap.exists ? snap.data() || {} : {}, ref };
        } catch {
          // Fall through to REST
        }
      }
      const restData = await fetchTransactionViaRest({
        projectId: resolvedProjectId,
        databaseId: resolvedDatabaseId,
        idToken,
        orderId: order_id
      });
      return { data: restData || {}, ref: null };
    };

    const loadGatewayConfig = async (): Promise<Record<string, any> | null> => {
      if (db) {
        try {
          const configDoc = await db.collection("paymentSettings").doc("zapupi").get();
          if (configDoc.exists) return configDoc.data() || {};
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

    const [{ data: transData, ref: transRef }, gatewayConfig] = await Promise.all([
      loadTransaction(),
      loadGatewayConfig()
    ]);

    if (transData.userId && transData.userId !== callerUid) {
      return res.status(403).json({ success: false, error: "Access denied for this order." });
    }
    if (transData.status === "completed") {
      return res.json({ success: true, status: "success", walletCredited: true, alreadyProcessed: true });
    }
    if (transData.status === "failed") {
      return res.json({ success: false, status: "cancelled", walletCredited: false });
    }

    const userId = transData.userId || extractUserIdFromOrderId(order_id);
    if (!userId || userId !== callerUid) {
      return res.status(403).json({ success: false, error: "Order does not belong to signed-in user." });
    }
    const originalAmount = Number(transData.amount || 0);

    let apiKey = (process.env.ZAPUPI_API_KEY || "").trim();
    let secretKey = (process.env.ZAPUPI_SECRET_KEY || "").trim();
    if (gatewayConfig) {
      if (gatewayConfig.apiKey) apiKey = String(gatewayConfig.apiKey).trim();
      if (gatewayConfig.secretKey) secretKey = String(gatewayConfig.secretKey).trim();
    }

    if (!apiKey) {
      return res.status(500).json({ success: false, error: "ZapUPI API key is missing." });
    }

    const safeCustomBase = getSafeZapUpiBaseUrl();
    const endpoints = Array.from(
      new Set(
        [
          safeCustomBase ? `${safeCustomBase}/api/order-status` : null,
          "https://pay.zapupi.com/api/order-status"
        ].filter(Boolean) as string[]
      )
    );

    const statusPayload: Record<string, string> = {
      zap_key: apiKey,
      api_key: apiKey,
      token_key: apiKey,
      order_id
    };
    if (secretKey) statusPayload.secret_key = secretKey;

    let verifiedData: any = null;
    let finalStatus: "success" | "failed" | "pending" = "pending";
    let parsedResult = { status: "pending" as "success" | "failed" | "pending", amount: 0, txnId: order_id, utr: "" };

    for (let i = 0; i < endpoints.length; i++) {
      const verifyUrl = endpoints[i];
      const timeoutMs = i === 0 ? 4500 : 3000;
      try {
        const verifyRes = await axios.post(verifyUrl, statusPayload, {
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          timeout: timeoutMs
        });

        const vData = verifyRes.data || {};
        const interpreted = interpretZapUpiResponse(vData, order_id);

        if (interpreted.status === "success") {
          finalStatus = "success";
          parsedResult = interpreted;
          verifiedData = vData;
          break;
        }
        if (interpreted.status === "failed") {
          finalStatus = "failed";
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
        // Try next bounded fallback endpoint
      }
    }

    if (finalStatus === "success" && verifiedData) {
      const reportedAmount = parsedResult.amount > 0 ? parsedResult.amount : originalAmount;
      const gatewayAmount =
        originalAmount > 0 && Number.isFinite(reportedAmount) && reportedAmount > 0
          ? Math.min(reportedAmount, originalAmount)
          : reportedAmount;
      const txId = parsedResult.txnId || order_id;
      const utr = parsedResult.utr || "";

      let walletCredited = false;
      if (db && FieldValueObj && Number.isFinite(gatewayAmount) && gatewayAmount > 0) {
        try {
          const resolvedTransRef = transRef || db.collection("transactions").doc(order_id);
          await db.runTransaction(async (t: any) => {
            const freshTransDoc = await t.get(resolvedTransRef);
            if (freshTransDoc.exists && freshTransDoc.data()?.status === "completed") {
              walletCredited = true;
              return;
            }

            const userRef = db.collection("users").doc(userId);
            t.set(
              resolvedTransRef,
              {
                userId,
                type: "deposit",
                gateway: "zapupi",
                title: "Deposit via ZapUPI",
                status: "completed",
                amount: gatewayAmount,
                paymentId: txId,
                utr,
                updatedAt: FieldValueObj.serverTimestamp(),
                createdAt: freshTransDoc.exists ? freshTransDoc.data()?.createdAt : FieldValueObj.serverTimestamp()
              },
              { merge: true }
            );

            t.update(userRef, {
              "wallet.deposit": FieldValueObj.increment(gatewayAmount),
              "stats.totalDeposited": FieldValueObj.increment(gatewayAmount)
            });

            const amtText = gatewayAmount.toLocaleString("en-IN");
            const utrPart = utr ? ` (UTR: ${utr})` : "";
            const notifRef = db.collection("notifications").doc(buildDepositNotifDocIdRest(order_id));
            t.set(
              notifRef,
              {
                title: `Deposit Successful: ₹${amtText}`,
                message: `₹${amtText} has been added to your Deposit Wallet via ZapUPI${utrPart}.`,
                type: "deposit",
                audience: "user",
                amount: gatewayAmount,
                targetUserId: userId,
                actionPage: "wallet",
                actionText: "View Wallet",
                readBy: [],
                createdAt: FieldValueObj.serverTimestamp(),
                createdAtMs: Date.now()
              },
              { merge: true }
            );
            walletCredited = true;
          });
        } catch (dbErr: any) {
          console.warn("[ZapUPI Status Check] Firestore credit notice:", dbErr?.message);
        }
      }

      if (userId) {
        await createDepositNotificationViaRest({
          projectId: resolvedProjectId,
          databaseId: resolvedDatabaseId,
          idToken,
          orderId: order_id,
          userId,
          amount: gatewayAmount,
          outcome: "completed",
          utr
        }).catch(() => {});
      }

      return res.json({
        success: true,
        status: "success",
        walletCredited,
        amount: gatewayAmount,
        txn_id: txId,
        utr
      });
    }

    if (finalStatus === "failed" || requestedAction === "cancel") {
      const cancelTitle =
        finalStatus === "failed" ? "Deposit Failed (ZapUPI)" : "Deposit Cancelled (ZapUPI)";
      let markedCancelled = false;

      if (db && FieldValueObj) {
        try {
          const resolvedTransRef = transRef || db.collection("transactions").doc(order_id);
          await db.runTransaction(async (t: any) => {
            const fresh = await t.get(resolvedTransRef);
            if (fresh.exists && fresh.data()?.status === "completed") {
              return;
            }
            if (fresh.exists) {
              t.update(resolvedTransRef, {
                status: "failed",
                title: cancelTitle,
                updatedAt: FieldValueObj.serverTimestamp()
              });
              const amt = Number(fresh.data()?.amount || originalAmount || 0);
              const amtText = amt > 0 ? ` of ₹${amt.toLocaleString("en-IN")}` : "";
              const notifRef = db.collection("notifications").doc(buildDepositNotifDocIdRest(order_id));
              t.set(
                notifRef,
                {
                  title: "Deposit Failed / Cancelled",
                  message: `Your ZapUPI deposit${amtText} could not be completed. No money was charged.`,
                  type: "alert",
                  audience: "user",
                  amount: amt,
                  targetUserId: fresh.data()?.userId || userId,
                  actionPage: "wallet",
                  actionText: "Check Wallet",
                  readBy: [],
                  createdAt: FieldValueObj.serverTimestamp(),
                  createdAtMs: Date.now()
                },
                { merge: true }
              );
              markedCancelled = true;
            }
          });
        } catch {
          // Fall back to REST update below
        }
      }

      if (!markedCancelled) {
        await updateTransactionStatusViaRest({
          projectId: resolvedProjectId,
          databaseId: resolvedDatabaseId,
          idToken,
          orderId: order_id,
          status: "failed",
          title: cancelTitle
        });
        await createDepositNotificationViaRest({
          projectId: resolvedProjectId,
          databaseId: resolvedDatabaseId,
          idToken,
          orderId: order_id,
          userId,
          amount: originalAmount,
          outcome: "failed"
        }).catch(() => {});
      }

      return res.json({
        success: false,
        status: requestedAction === "cancel" ? "cancelled" : "failed",
        walletCredited: false
      });
    }

    return res.json({ success: true, status: "pending", walletCredited: false });
  } catch (error: any) {
    console.error("[ZapUPI Status Check] Internal Error:", error?.message || error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
}
