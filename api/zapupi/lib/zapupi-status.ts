export type ResolvedZapUpiStatus = "success" | "failed" | "pending";

const PENDING_VALUES = new Set([
  "pending",
  "created",
  "initiated",
  "processing",
  "waiting",
  "unpaid",
  "open",
  "in_progress",
  "in progress",
  "qr_generated",
  "scan_pending"
]);

const FAILED_VALUES = new Set([
  "failed",
  "failure",
  "fail",
  "cancel",
  "canceled",
  "cancelled",
  "expired",
  "expire",
  "declined",
  "rejected",
  "aborted",
  "timeout",
  "timed_out"
]);

const PAID_VALUES = new Set([
  "success",
  "completed",
  "paid",
  "captured",
  "settled",
  "transaction successful",
  "payment successful",
  "txn_success",
  "txn success"
]);

function cleanString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function isPlaceholderProof(val: string, orderId?: string): boolean {
  if (!val) return true;
  const lower = val.toLowerCase();
  if (orderId && val === orderId) return true;
  return ["na", "n/a", "null", "undefined", "none", "pending", "0", "-"].includes(lower);
}

/**
 * Strictly determines whether a ZapUPI status/webhook payload represents a verified PAID payment.
 * Never treats outer API wrapper fields like `{ status: true, message: "success", data: { status: "Pending" } }`
 * as a completed payment.
 */
export function interpretZapUpiResponse(
  vData: any,
  orderId?: string
): {
  status: ResolvedZapUpiStatus;
  amount: number;
  txnId: string;
  utr: string;
} {
  if (!vData || typeof vData !== "object") {
    return { status: "pending", amount: 0, txnId: orderId || "", utr: "" };
  }

  const rawTxnId =
    cleanString(vData?.data?.txn_id) ||
    cleanString(vData?.data?.tx_id) ||
    cleanString(vData?.data?.payment_id) ||
    cleanString(vData?.result?.txn_id) ||
    cleanString(vData?.result?.tx_id) ||
    cleanString(vData?.result?.payment_id) ||
    cleanString(vData?.txn_id) ||
    cleanString(vData?.tx_id) ||
    cleanString(vData?.payment_id);

  const rawUtr =
    cleanString(vData?.data?.utr) ||
    cleanString(vData?.data?.bank_ref_num) ||
    cleanString(vData?.data?.rrn) ||
    cleanString(vData?.result?.utr) ||
    cleanString(vData?.result?.bank_ref_num) ||
    cleanString(vData?.result?.rrn) ||
    cleanString(vData?.utr) ||
    cleanString(vData?.bank_ref_num) ||
    cleanString(vData?.rrn);

  const vpa =
    cleanString(vData?.data?.customer_vpa) ||
    cleanString(vData?.data?.vpa) ||
    cleanString(vData?.result?.customer_vpa) ||
    cleanString(vData?.result?.vpa) ||
    cleanString(vData?.customer_vpa) ||
    cleanString(vData?.vpa);

  const amountCandidates = [
    vData?.data?.pay_amount,
    vData?.data?.order_amount,
    vData?.data?.amount,
    vData?.result?.pay_amount,
    vData?.result?.order_amount,
    vData?.result?.amount,
    vData?.pay_amount,
    vData?.order_amount,
    vData?.amount
  ];
  let amount = 0;
  for (const cand of amountCandidates) {
    const n = Number(cand);
    if (Number.isFinite(n) && n > 0) {
      amount = n;
      break;
    }
  }

  // Prioritize specific / nested transaction status over top-level wrapper `vData.status`
  const innerStatusCandidates = [
    vData?.data?.txnStatus,
    vData?.data?.txn_status,
    vData?.data?.payment_status,
    vData?.data?.paymentStatus,
    vData?.data?.order_status,
    vData?.data?.orderStatus,
    vData?.data?.status,
    vData?.result?.txnStatus,
    vData?.result?.txn_status,
    vData?.result?.payment_status,
    vData?.result?.paymentStatus,
    vData?.result?.order_status,
    vData?.result?.orderStatus,
    vData?.result?.status,
    vData?.txnStatus,
    vData?.txn_status,
    vData?.payment_status,
    vData?.paymentStatus,
    vData?.order_status,
    vData?.orderStatus
  ]
    .map(cleanString)
    .filter(Boolean);

  const outerStatusStr = cleanString(vData?.status);
  const rawMsg = (
    cleanString(vData?.data?.message) ||
    cleanString(vData?.data?.msg) ||
    cleanString(vData?.result?.message) ||
    cleanString(vData?.result?.msg) ||
    cleanString(vData?.msg) ||
    cleanString(vData?.message) ||
    cleanString(vData?.status_msg)
  ).toLowerCase();

  const effectiveStatus = (innerStatusCandidates[0] || outerStatusStr).toLowerCase();
  const hasExplicitInnerStatus = innerStatusCandidates.length > 0;
  const hasProof =
    !isPlaceholderProof(rawUtr, orderId) ||
    !isPlaceholderProof(rawTxnId, orderId) ||
    !isPlaceholderProof(vpa, orderId);

  let resolved: ResolvedZapUpiStatus = "pending";

  if (FAILED_VALUES.has(effectiveStatus)) {
    resolved = "failed";
  } else if (PENDING_VALUES.has(effectiveStatus)) {
    resolved = "pending";
  } else if (
    rawMsg.includes("pending") ||
    rawMsg.includes("unpaid") ||
    rawMsg.includes("waiting for payment") ||
    rawMsg.includes("not completed") ||
    rawMsg.includes("not paid")
  ) {
    resolved = "pending";
  } else if (
    rawMsg.includes("failed") ||
    rawMsg.includes("cancelled") ||
    rawMsg.includes("canceled") ||
    rawMsg.includes("expired")
  ) {
    resolved = "failed";
  } else if (hasExplicitInnerStatus) {
    if (PAID_VALUES.has(effectiveStatus)) {
      resolved = "success";
    }
  } else if (outerStatusStr) {
    if (["completed", "paid", "captured", "settled", "transaction successful", "payment successful"].includes(effectiveStatus)) {
      resolved = "success";
    } else if (effectiveStatus === "success") {
      // Top-level `status: "success"` alone can just mean API call succeeded; require payment proof or explicit payment message
      if (
        hasProof ||
        rawMsg.includes("transaction successful") ||
        rawMsg.includes("payment successful") ||
        rawMsg.includes("payment completed") ||
        rawMsg.includes("amount credited")
      ) {
        resolved = "success";
      }
    }
  }

  return {
    status: resolved,
    amount,
    txnId: !isPlaceholderProof(rawTxnId, orderId) ? rawTxnId : orderId || "",
    utr: !isPlaceholderProof(rawUtr, orderId) ? rawUtr : ""
  };
}
