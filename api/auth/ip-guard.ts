import { handleIpGuardRequest } from "../lib/ip-guard-core.js";

export default async function handler(req: any, res: any) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const result = await handleIpGuardRequest({
      method: req.method,
      body: req.body || {},
      headers: req.headers || {},
      remoteAddress: req.socket?.remoteAddress,
    });
    return res.status(result.status).json(result.payload);
  } catch (err: any) {
    console.error("[ip-guard] Error:", err?.message || err);
    return res.status(500).json({ ok: false, error: "Internal server error" });
  }
}
