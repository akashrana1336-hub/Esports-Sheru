import crypto from "crypto";
import { getAuth } from "firebase-admin/auth";
import getFirebaseAdmin from "./firebase-admin.js";
import { loadFirebaseClientConfig, verifyCallerIdToken } from "../../lib/firestoreRest.js";

const ADMIN_UID = "GPKoi6Urg4gAHDsqyH4ohwrtgCn1";
const ADMIN_EMAIL = "akashrana1736@gmail.com";

export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string
): string {
  const pickHeader = (name: string): string => {
    const raw = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(raw)) return String(raw[0] || "");
    return typeof raw === "string" ? raw : "";
  };

  const candidates = [
    pickHeader("cf-connecting-ip"),
    pickHeader("x-real-ip"),
    pickHeader("x-forwarded-for"),
    String(remoteAddress || ""),
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    const first = cand.split(",")[0].trim();
    if (!first) continue;
    let normalized = first;
    if (normalized.startsWith("::ffff:")) {
      normalized = normalized.slice(7);
    }
    if (normalized.startsWith("[") && normalized.includes("]")) {
      normalized = normalized.slice(1, normalized.indexOf("]"));
    } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(normalized)) {
      normalized = normalized.split(":")[0];
    }
    if (normalized && normalized !== "::1") {
      return normalized.slice(0, 64);
    }
  }
  return "127.0.0.1";
}

export function buildIpDocId(ip: string): string {
  const hash = crypto.createHash("sha256").update(ip).digest("hex");
  return `ip_${hash.slice(0, 40)}`;
}

export function maskIpAddress(ip: string): string {
  if (ip.includes(".")) {
    const parts = ip.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.xx.${parts[3]}`;
    }
  }
  if (ip.includes(":")) {
    const parts = ip.split(":").filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]}:${parts[1]}:****:${parts[parts.length - 1]}`;
    }
  }
  return "hidden";
}

async function getSecurityIpSettings(db: any): Promise<{ enabled: boolean; maxAccountsPerIp: number }> {
  try {
    const snap = await db.collection("appSettings").doc("security_ip").get();
    if (snap.exists) {
      const data = snap.data() || {};
      const maxRaw = Number(data.maxAccountsPerIp);
      return {
        enabled: data.enabled !== false,
        maxAccountsPerIp: Number.isFinite(maxRaw) && maxRaw >= 1 && maxRaw <= 50 ? Math.floor(maxRaw) : 2,
      };
    }
  } catch {
    // Fallback to safe defaults
  }
  return { enabled: true, maxAccountsPerIp: 2 };
}

export async function handleIpGuardRequest(params: {
  method?: string;
  body: Record<string, any>;
  headers: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
}): Promise<{ status: number; payload: Record<string, any> }> {
  const ip = extractClientIp(params.headers, params.remoteAddress);
  const ipDocId = buildIpDocId(ip);
  const ipMasked = maskIpAddress(ip);

  const action = String(params.body?.action || "check").trim().toLowerCase();
  const { app: adminApp, db, FieldValue } = getFirebaseAdmin();
  const clientCfg = loadFirebaseClientConfig();

  if (action === "check") {
    if (!db) {
      return {
        status: 200,
        payload: {
          allowed: true,
          enabled: true,
          isBlocked: false,
          accountCount: 0,
          maxAllowed: 2,
          allowUnlimited: false,
          requestStatus: "none",
          ipDocId,
          ipMasked,
          fallbackMode: true,
        },
      };
    }

    try {
      const settings = await getSecurityIpSettings(db);
      const limitSnap = await db.collection("ipLimits").doc(ipDocId).get();
      const reqSnap = await db.collection("ipAccessRequests").doc(ipDocId).get();
      const limitData = limitSnap.exists ? limitSnap.data() || {} : {};
      const reqData = reqSnap.exists ? reqSnap.data() || {} : {};

      const accountUids: string[] = Array.isArray(limitData.accountUids) ? limitData.accountUids : [];
      const accountCount = Math.max(Number(limitData.accountCount || 0), accountUids.length);
      const extraSlots = Math.max(0, Number(limitData.extraSlotsApproved || 0));
      const allowUnlimited = limitData.allowUnlimited === true;
      const isBlocked = limitData.isBlocked === true;
      const maxAllowed = allowUnlimited ? 9999 : settings.maxAccountsPerIp + extraSlots;
      const allowed = !settings.enabled || (!isBlocked && accountCount < maxAllowed);
      const requestStatus =
        typeof reqData.status === "string"
          ? reqData.status
          : typeof limitData.pendingRequest === "string"
            ? limitData.pendingRequest
            : "none";

      return {
        status: 200,
        payload: {
          allowed,
          enabled: settings.enabled,
          isBlocked,
          accountCount,
          maxAllowed,
          allowUnlimited,
          requestStatus,
          ipDocId,
          ipMasked,
        },
      };
    } catch {
      return {
        status: 200,
        payload: {
          allowed: true,
          enabled: true,
          isBlocked: false,
          accountCount: 0,
          maxAllowed: 2,
          allowUnlimited: false,
          requestStatus: "none",
          ipDocId,
          ipMasked,
          fallbackMode: true,
        },
      };
    }
  }

  if (action === "request-permission") {
    const requestedEmail = String(params.body?.email || "").trim().slice(0, 160);
    const requestedUsername = String(params.body?.username || "").trim().slice(0, 80);
    const reason = String(params.body?.reason || "").trim().slice(0, 400);

    if (!reason || reason.length < 4) {
      return {
        status: 400,
        payload: { ok: false, error: "Please enter a brief reason (min 4 characters) for Admin review." },
      };
    }

    if (!db) {
      return {
        status: 503,
        payload: {
          ok: false,
          error: "Server database credentials are required on the host to submit IP permission requests.",
        },
      };
    }

    try {
      const settings = await getSecurityIpSettings(db);
      const limitRef = db.collection("ipLimits").doc(ipDocId);
      const reqRef = db.collection("ipAccessRequests").doc(ipDocId);

      const limitSnap = await limitRef.get();
      const limitData = limitSnap.exists ? limitSnap.data() || {} : {};
      const accountUids: string[] = Array.isArray(limitData.accountUids) ? limitData.accountUids : [];
      const accountCount = Math.max(Number(limitData.accountCount || 0), accountUids.length);
      const maxAllowed =
        limitData.allowUnlimited === true
          ? 9999
          : settings.maxAccountsPerIp + Math.max(0, Number(limitData.extraSlotsApproved || 0));

      const existingReq = await reqRef.get();
      if (existingReq.exists && existingReq.data()?.status === "pending") {
        await reqRef.set(
          {
            requestedEmail: requestedEmail || existingReq.data()?.requestedEmail || "",
            requestedUsername: requestedUsername || existingReq.data()?.requestedUsername || "",
            reason,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return {
          status: 200,
          payload: {
            ok: true,
            status: "pending",
            ipDocId,
            ipMasked,
            message: "Your request is already pending Admin approval.",
          },
        };
      }

      await reqRef.set(
        {
          ip,
          ipMasked,
          ipDocId,
          requestedEmail,
          requestedUsername,
          reason,
          accountCount,
          maxAllowed,
          status: "pending",
          adminNote: "",
          createdAt: existingReq.exists && existingReq.data()?.createdAt ? existingReq.data()?.createdAt : FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      await limitRef.set(
        {
          ip,
          ipMasked,
          ipDocId,
          accountCount,
          accountUids,
          extraSlotsApproved: Math.max(0, Number(limitData.extraSlotsApproved || 0)),
          allowUnlimited: limitData.allowUnlimited === true,
          isBlocked: limitData.isBlocked === true,
          pendingRequest: "pending",
          updatedAt: FieldValue.serverTimestamp(),
          ...(limitSnap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
        },
        { merge: true }
      );

      return {
        status: 200,
        payload: {
          ok: true,
          status: "pending",
          ipDocId,
          ipMasked,
          message: "Permission request sent to Admin! Once approved, you can create your account.",
        },
      };
    } catch {
      return {
        status: 503,
        payload: {
          ok: false,
          error: "Server database credentials are required on the host to submit IP permission requests.",
        },
      };
    }
  }

  if (action === "register") {
    const authHeader = String(params.headers.authorization || params.headers.Authorization || "");
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const rawToken = bearerToken || String(params.body?.idToken || "").trim();
    if (!rawToken) {
      return { status: 401, payload: { ok: false, error: "Authentication token required." } };
    }

    const verifiedUid = await verifyCallerIdToken(rawToken, adminApp, clientCfg.apiKey || "");
    if (!verifiedUid) {
      return { status: 401, payload: { ok: false, error: "Invalid session token." } };
    }

    let userEmail = String(params.body?.email || "").trim().toLowerCase().slice(0, 160);
    const username = String(params.body?.username || "").trim().slice(0, 80);
    let isVerifiedAdmin = verifiedUid === ADMIN_UID;

    if (adminApp) {
      try {
        const authUser = await getAuth(adminApp).getUser(verifiedUid);
        if (authUser.email) userEmail = authUser.email.toLowerCase();
        if (authUser.emailVerified && userEmail === ADMIN_EMAIL) {
          isVerifiedAdmin = true;
        }
      } catch {
        // fallback cleanly
      }
    }

    if (!db) {
      return {
        status: 200,
        payload: {
          ok: true,
          ipDocId,
          ipMasked,
          fallbackMode: true,
        },
      };
    }

    const settings = await getSecurityIpSettings(db);
    const limitRef = db.collection("ipLimits").doc(ipDocId);
    const userRef = db.collection("users").doc(verifiedUid);

    try {
      const result = await db.runTransaction(async (tx: any) => {
        const [limitSnap, reqSnap, userSnap] = await Promise.all([
          tx.get(limitRef),
          tx.get(db.collection("ipAccessRequests").doc(ipDocId)),
          tx.get(userRef),
        ]);

        const limitData = limitSnap.exists ? limitSnap.data() || {} : {};
        const reqData = reqSnap.exists ? reqSnap.data() || {} : {};
        const existingUids: string[] = Array.isArray(limitData.accountUids) ? limitData.accountUids : [];
        const existingEmails: string[] = Array.isArray(limitData.emails) ? limitData.emails : [];
        const existingUsernames: string[] = Array.isArray(limitData.usernames) ? limitData.usernames : [];

        if (existingUids.includes(verifiedUid) || userSnap.exists) {
          if (userSnap.exists) {
            tx.set(userRef, { lastIp: ipMasked, ipDocId }, { merge: true });
          }
          return {
            allowed: true,
            alreadyRegistered: true,
            accountCount: Math.max(Number(limitData.accountCount || 0), existingUids.length),
            maxAllowed:
              limitData.allowUnlimited === true
                ? 9999
                : settings.maxAccountsPerIp + Math.max(0, Number(limitData.extraSlotsApproved || 0)),
            requestStatus: typeof reqData.status === "string" ? reqData.status : "none",
          };
        }

        const currentCount = Math.max(Number(limitData.accountCount || 0), existingUids.length);
        const extraSlots = Math.max(0, Number(limitData.extraSlotsApproved || 0));
        const allowUnlimited = limitData.allowUnlimited === true;
        const isBlocked = limitData.isBlocked === true;
        const maxAllowed = allowUnlimited ? 9999 : settings.maxAccountsPerIp + extraSlots;
        const requestStatus =
          typeof reqData.status === "string"
            ? reqData.status
            : typeof limitData.pendingRequest === "string"
              ? limitData.pendingRequest
              : "none";

        if (!isVerifiedAdmin && settings.enabled) {
          if (isBlocked) {
            return {
              allowed: false,
              code: "IP_BLOCKED",
              accountCount: currentCount,
              maxAllowed,
              requestStatus,
            };
          }
          if (currentCount >= maxAllowed) {
            return {
              allowed: false,
              code: "IP_LIMIT_REACHED",
              accountCount: currentCount,
              maxAllowed,
              requestStatus,
            };
          }
        }

        const nextUids = Array.from(new Set([...existingUids, verifiedUid]));
        const nextEmails = userEmail ? Array.from(new Set([...existingEmails, userEmail])).slice(0, 50) : existingEmails;
        const nextUsernames = username ? Array.from(new Set([...existingUsernames, username])).slice(0, 50) : existingUsernames;

        tx.set(
          limitRef,
          {
            ip,
            ipMasked,
            ipDocId,
            accountUids: nextUids,
            accountCount: nextUids.length,
            emails: nextEmails,
            usernames: nextUsernames,
            extraSlotsApproved: extraSlots,
            allowUnlimited,
            isBlocked,
            lastAttemptAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            ...(limitSnap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
          },
          { merge: true }
        );

        return {
          allowed: true,
          alreadyRegistered: false,
          accountCount: nextUids.length,
          maxAllowed,
          requestStatus,
        };
      });

      if (!result.allowed) {
        if (adminApp && !isVerifiedAdmin) {
          try {
            const existingProfile = await userRef.get();
            if (!existingProfile.exists) {
              await getAuth(adminApp).deleteUser(verifiedUid);
            }
          } catch {
            // ignore cleanup errors if account already removed
          }
        }
        return {
          status: 403,
          payload: {
            ok: false,
            code: result.code || "IP_LIMIT_REACHED",
            accountCount: result.accountCount,
            maxAllowed: result.maxAllowed,
            requestStatus: result.requestStatus,
            ipDocId,
            ipMasked,
            error:
              result.code === "IP_BLOCKED"
                ? "New registrations from this IP / network have been blocked by Admin."
                : `Maximum ${result.maxAllowed} accounts allowed per IP / device (${result.accountCount}/${result.maxAllowed} used). Request Admin permission to create another account.`,
          },
        };
      }

      return {
        status: 200,
        payload: {
          ok: true,
          ipDocId,
          ipMasked,
          accountCount: result.accountCount,
          maxAllowed: result.maxAllowed,
        },
      };
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (err?.code === 7 || msg.includes("PERMISSION_DENIED") || msg.includes("UNAUTHENTICATED")) {
        return {
          status: 200,
          payload: {
            ok: true,
            ipDocId,
            ipMasked,
            fallbackMode: true,
          },
        };
      }
      return {
        status: 500,
        payload: {
          ok: false,
          error: msg || "IP verification failed",
        },
      };
    }
  }

  return { status: 400, payload: { ok: false, error: "Unsupported action" } };
}
