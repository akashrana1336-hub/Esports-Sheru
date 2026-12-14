import { db } from '../lib/firebase';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { AppNotification, NotificationAudience, NotificationType, Page } from '../types';

export function buildChronoNotifId(prefix = 'ntf', tsMs = Date.now()): string {
  const rev = String(Math.max(0, 9999999999999 - Math.floor(tsMs))).padStart(13, '0');
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'ntf';
  const rand = Math.random().toString(36).slice(2, 8);
  return `00_${rev}_${cleanPrefix}_${rand}`;
}

export function extractTimestampMsFromOrderId(orderId: string): number {
  const parts = String(orderId || '').split('_');
  if (parts.length >= 2 && parts[0] === 'zap') {
    const parsed = Number(parts[1]);
    if (Number.isFinite(parsed) && parsed > 1_600_000_000_000 && parsed < 9_999_999_999_999) {
      return parsed;
    }
  }
  return Date.now();
}

export function buildDepositNotifId(orderId: string): string {
  const tsMs = extractTimestampMsFromOrderId(orderId);
  const rev = String(Math.max(0, 9999999999999 - Math.floor(tsMs))).padStart(13, '0');
  const cleanOrder = String(orderId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 90);
  return `00_${rev}_dep_${cleanOrder}`;
}

export function getNotificationTimestampMs(data: Partial<AppNotification>): number {
  if (typeof data.createdAtMs === 'number' && data.createdAtMs > 0) {
    return data.createdAtMs;
  }
  const ts = data.createdAt;
  if (!ts) return 0;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  if (typeof ts === 'number') return ts;
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export interface CreateNotificationInput {
  title: string;
  message: string;
  type: NotificationType;
  audience: NotificationAudience;
  amount?: number;
  targetUserId?: string;
  targetUsername?: string;
  targetMatchId?: string;
  targetMatchTitle?: string;
  actionPage?: Page | string;
  actionUrl?: string;
  actionText?: string;
  imageUrl?: string;
  createdBy?: string;
}

function buildNotificationDocPayload(input: CreateNotificationInput, tsMs = Date.now()) {
  const payload: Record<string, any> = {
    title: String(input.title || '').slice(0, 140),
    message: String(input.message || '').slice(0, 600),
    type: input.type,
    audience: input.audience,
    readBy: [],
    createdAt: serverTimestamp(),
    createdAtMs: tsMs,
  };
  if (typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount >= 0) {
    payload.amount = input.amount;
  }
  if (input.targetUserId) payload.targetUserId = String(input.targetUserId).slice(0, 128);
  if (input.targetUsername) payload.targetUsername = String(input.targetUsername).slice(0, 100);
  if (input.targetMatchId) payload.targetMatchId = String(input.targetMatchId).slice(0, 128);
  if (input.targetMatchTitle) payload.targetMatchTitle = String(input.targetMatchTitle).slice(0, 160);
  if (input.actionPage) payload.actionPage = String(input.actionPage).slice(0, 64);
  if (input.actionUrl) payload.actionUrl = String(input.actionUrl).slice(0, 400);
  if (input.actionText) payload.actionText = String(input.actionText).slice(0, 60);
  if (input.imageUrl) payload.imageUrl = String(input.imageUrl).slice(0, 350000);
  if (input.createdBy) payload.createdBy = String(input.createdBy).slice(0, 128);
  return payload;
}

export async function createNotificationSafe(
  input: CreateNotificationInput,
  prefix = 'ntf',
  customId?: string
): Promise<string | null> {
  try {
    const nowMs = Date.now();
    const docId = customId || buildChronoNotifId(prefix, nowMs);
    await setDoc(doc(db, 'notifications', docId), buildNotificationDocPayload(input, nowMs));
    return docId;
  } catch (err) {
    console.warn('[Notifications] Could not create notification:', err);
    return null;
  }
}

export async function createNotificationIfAbsent(
  docId: string,
  input: CreateNotificationInput
): Promise<boolean> {
  try {
    const ref = doc(db, 'notifications', docId);
    const snap = await getDoc(ref);
    if (snap.exists()) return true;
    await setDoc(ref, buildNotificationDocPayload(input, Date.now()));
    return true;
  } catch (err) {
    console.warn('[Notifications] Idempotent create notice:', err);
    return false;
  }
}

// ---------- Typed Domain Event Helpers ----------

export async function notifyDepositOutcome(params: {
  userId: string;
  orderId: string;
  amount: number;
  status: 'completed' | 'failed';
  utr?: string;
  reason?: string;
}): Promise<void> {
  if (!params.userId || !params.orderId) return;
  const docId = buildDepositNotifId(params.orderId);
  const amtText = Number(params.amount || 0).toLocaleString('en-IN');

  if (params.status === 'completed') {
    const utrPart = params.utr ? ` (UTR: ${params.utr})` : '';
    await createNotificationIfAbsent(docId, {
      title: `Deposit Successful: ₹${amtText}`,
      message: `₹${amtText} has been added to your Deposit Wallet via ZapUPI${utrPart}.`,
      type: 'deposit',
      audience: 'user',
      amount: Number(params.amount || 0),
      targetUserId: params.userId,
      actionPage: Page.WALLET,
      actionText: 'View Wallet',
    });
  } else {
    await createNotificationIfAbsent(docId, {
      title: 'Deposit Failed / Cancelled',
      message:
        params.reason ||
        `Your ZapUPI deposit${params.amount ? ` of ₹${amtText}` : ''} could not be completed. No money was charged from your wallet.`,
      type: 'alert',
      audience: 'user',
      amount: Number(params.amount || 0),
      targetUserId: params.userId,
      actionPage: Page.WALLET,
      actionText: 'Check Wallet',
    });
  }
}

export async function notifyWithdrawalSubmitted(params: {
  userId: string;
  amount: number;
  method: 'bank' | 'upi';
  destination: string;
}): Promise<void> {
  if (!params.userId || params.amount <= 0) return;
  const amtText = Number(params.amount).toLocaleString('en-IN');
  const methodLabel = params.method === 'bank' ? 'Bank Transfer' : 'UPI';
  await createNotificationSafe(
    {
      title: `Withdrawal Request Submitted: ₹${amtText}`,
      message: `Your ${methodLabel} withdrawal of ₹${amtText} (${params.destination}) is pending admin approval.`,
      type: 'withdrawal',
      audience: 'user',
      amount: params.amount,
      targetUserId: params.userId,
      actionPage: Page.WALLET,
      actionText: 'Track Status',
    },
    'wdr'
  );
}

export async function notifyWithdrawalOutcome(params: {
  userId: string;
  amount: number;
  status: 'completed' | 'rejected';
  destination?: string;
}): Promise<void> {
  if (!params.userId) return;
  const amtText = Number(params.amount || 0).toLocaleString('en-IN');
  if (params.status === 'completed') {
    await createNotificationSafe(
      {
        title: `Withdrawal Paid: ₹${amtText}`,
        message: `Your withdrawal of ₹${amtText}${params.destination ? ` to ${params.destination}` : ''} has been approved and processed!`,
        type: 'withdrawal',
        audience: 'user',
        amount: Number(params.amount || 0),
        targetUserId: params.userId,
        actionPage: Page.WALLET,
        actionText: 'View Statement',
      },
      'wdr_ok'
    );
  } else {
    await createNotificationSafe(
      {
        title: `Withdrawal Rejected & Refunded: ₹${amtText}`,
        message: `Your withdrawal of ₹${amtText} was rejected by Admin. ₹${amtText} has been refunded back to your Winnings Wallet.`,
        type: 'refund',
        audience: 'user',
        amount: Number(params.amount || 0),
        targetUserId: params.userId,
        actionPage: Page.WALLET,
        actionText: 'View Wallet',
      },
      'wdr_rej'
    );
  }
}

export async function notifyAdminWalletUpdate(params: {
  userId: string;
  amount: number;
  action: 'deposit' | 'withdrawal';
  walletType?: string;
  reason?: string;
}): Promise<void> {
  if (!params.userId || params.amount <= 0) return;
  const amtText = Number(params.amount).toLocaleString('en-IN');
  const walletLabel = params.walletType ? `${params.walletType} wallet` : 'wallet';
  if (params.action === 'deposit') {
    await createNotificationSafe(
      {
        title: `Wallet Credited: ₹${amtText}`,
        message: `Admin added ₹${amtText} to your ${walletLabel}${params.reason ? ` — ${params.reason}` : '.'}`,
        type: 'deposit',
        audience: 'user',
        amount: params.amount,
        targetUserId: params.userId,
        actionPage: Page.WALLET,
        actionText: 'View Wallet',
      },
      'adm_dep'
    );
  } else {
    await createNotificationSafe(
      {
        title: `Wallet Updated: -₹${amtText}`,
        message: `Admin deducted ₹${amtText} from your ${walletLabel}${params.reason ? ` — ${params.reason}` : '.'}`,
        type: 'wallet',
        audience: 'user',
        amount: params.amount,
        targetUserId: params.userId,
        actionPage: Page.WALLET,
        actionText: 'View Wallet',
      },
      'adm_wd'
    );
  }
}

export async function notifyMatchJoined(params: {
  userId: string;
  matchId: string;
  matchTitle: string;
  slots: number[];
  entryFeePaid: number;
}): Promise<void> {
  if (!params.userId || !params.matchId) return;
  const slotList = params.slots.join(', ');
  const feeText = params.entryFeePaid > 0 ? ` • Entry ₹${params.entryFeePaid}` : ' • Free Entry';
  await createNotificationSafe(
    {
      title: `Match Joined: ${params.matchTitle}`,
      message: `Slot ${slotList} confirmed${feeText}. Room ID & Password will be sent here before match starts!`,
      type: 'tournament',
      audience: 'user',
      amount: params.entryFeePaid,
      targetUserId: params.userId,
      targetMatchId: params.matchId,
      targetMatchTitle: params.matchTitle,
      actionPage: Page.MATCH_DETAILS,
      actionText: 'Match Details',
    },
    'join'
  );
}

export async function notifyRoomCredentials(params: {
  matchId: string;
  matchTitle: string;
  roomId: string;
  roomPassword: string;
}): Promise<void> {
  if (!params.matchId) return;
  await createNotificationSafe(
    {
      title: `Room ID & Pass Ready: ${params.matchTitle}`,
      message: `Room ID: ${params.roomId || 'Check App'} | Password: ${params.roomPassword || 'No Password'}. Join the custom room now!`,
      type: 'room_creds',
      audience: 'match',
      targetMatchId: params.matchId,
      targetMatchTitle: params.matchTitle,
      actionPage: Page.MATCH_DETAILS,
      actionText: 'View Credentials',
    },
    'room'
  );
}

export async function notifyMatchCancelled(params: {
  userId: string;
  matchId: string;
  matchTitle: string;
  refundAmount: number;
}): Promise<void> {
  if (!params.userId) return;
  const refundText = params.refundAmount > 0
    ? ` ₹${Number(params.refundAmount).toLocaleString('en-IN')} has been refunded to your Deposit Wallet.`
    : '';
  await createNotificationSafe(
    {
      title: `Match Cancelled: ${params.matchTitle}`,
      message: `Admin cancelled ${params.matchTitle}.${refundText}`,
      type: 'refund',
      audience: 'user',
      amount: params.refundAmount,
      targetUserId: params.userId,
      targetMatchId: params.matchId,
      targetMatchTitle: params.matchTitle,
      actionPage: Page.WALLET,
      actionText: 'Check Wallet',
    },
    'mcanc'
  );
}

export async function notifyMatchResult(params: {
  userId: string;
  matchId: string;
  matchTitle: string;
  winningAmount: number;
  totalKills?: number;
}): Promise<void> {
  if (!params.userId || !params.matchId) return;
  const won = Number(params.winningAmount || 0);
  if (won > 0) {
    const wonText = won.toLocaleString('en-IN');
    const killPart = params.totalKills ? ` with ${params.totalKills} kills` : '';
    await createNotificationSafe(
      {
        title: `You Won ₹${wonText} in ${params.matchTitle}!`,
        message: `Congratulations! You won ₹${wonText}${killPart}. Prize credited to your Winnings Wallet.`,
        type: 'win',
        audience: 'user',
        amount: won,
        targetUserId: params.userId,
        targetMatchId: params.matchId,
        targetMatchTitle: params.matchTitle,
        actionPage: Page.WALLET,
        actionText: 'View Winnings',
      },
      'win'
    );
  } else {
    await createNotificationSafe(
      {
        title: `Match Results Declared: ${params.matchTitle}`,
        message: `Results for ${params.matchTitle} are now live. Tap to inspect full standings & scorecard.`,
        type: 'tournament',
        audience: 'user',
        targetUserId: params.userId,
        targetMatchId: params.matchId,
        targetMatchTitle: params.matchTitle,
        actionPage: Page.MATCH_DETAILS,
        actionText: 'View Results',
      },
      'res'
    );
  }
}

export async function notifyGiftCardRedeemed(params: {
  userId: string;
  code: string;
  amount: number;
  walletType: 'deposit' | 'bonus';
}): Promise<void> {
  if (!params.userId || params.amount <= 0) return;
  const amtText = Number(params.amount).toLocaleString('en-IN');
  const walletLabel = params.walletType === 'bonus' ? 'Bonus Wallet' : 'Deposit Wallet';
  await createNotificationSafe(
    {
      title: `Gift Card Redeemed: ₹${amtText}`,
      message: `Promo code ${params.code} applied! ₹${amtText} credited to your ${walletLabel}.`,
      type: 'reward',
      audience: 'user',
      amount: params.amount,
      targetUserId: params.userId,
      actionPage: Page.WALLET,
      actionText: 'View Wallet',
    },
    'gift'
  );
}

export function buildReferralNotificationBatchEntries(params: {
  referrerId: string;
  newUserId: string;
  newUserName: string;
  referredCode: string;
  refReward: number;
  newUserReward: number;
}): { id: string; data: Record<string, any> }[] {
  const entries: { id: string; data: Record<string, any> }[] = [];
  const nowMs = Date.now();

  if (params.refReward > 0 && params.referrerId) {
    const amtText = Number(params.refReward).toLocaleString('en-IN');
    entries.push({
      id: buildChronoNotifId('ref_r', nowMs),
      data: buildNotificationDocPayload(
        {
          title: `Referral Reward Earned: ₹${amtText}`,
          message: `${params.newUserName || 'A friend'} joined using your referral code! ₹${amtText} added to your wallet.`,
          type: 'reward',
          audience: 'user',
          amount: params.refReward,
          targetUserId: params.referrerId,
          actionPage: Page.REFERRAL,
          actionText: 'View Referrals',
        },
        nowMs
      ),
    });
  }

  if (params.newUserReward > 0 && params.newUserId) {
    const amtText = Number(params.newUserReward).toLocaleString('en-IN');
    entries.push({
      id: buildChronoNotifId('ref_u', nowMs),
      data: buildNotificationDocPayload(
        {
          title: `Referral Bonus Credited: ₹${amtText}`,
          message: `Welcome bonus of ₹${amtText} from invite code ${params.referredCode} is now in your Bonus Wallet!`,
          type: 'reward',
          audience: 'user',
          amount: params.newUserReward,
          targetUserId: params.newUserId,
          actionPage: Page.WALLET,
          actionText: 'View Wallet',
        },
        nowMs
      ),
    });
  }

  return entries;
}

// ---------- Multi-Query Realtime Subscription ----------

export interface NotificationFeedEvent {
  items: AppNotification[];
  addedItems: AppNotification[];
  fromCache: boolean;
  initialized: boolean;
}

export function subscribeUserNotifications(
  userId: string,
  joinedMatchIds: string[],
  onUpdate: (event: NotificationFeedEvent) => void
): Unsubscribe {
  if (!userId) {
    onUpdate({ items: [], addedItems: [], fromCache: false, initialized: true });
    return () => {};
  }

  const buckets = new Map<string, Map<string, AppNotification>>();
  const initializedBuckets = new Set<string>();
  const unsubs: Unsubscribe[] = [];

  const uniqueMatchIds = Array.from(new Set(joinedMatchIds.filter(Boolean))).slice(0, 30);
  const totalExpectedBuckets = 2 + (uniqueMatchIds.length > 0 ? 1 : 0);

  const mergeAndEmit = (addedItems: AppNotification[], fromCache: boolean) => {
    const merged = new Map<string, AppNotification>();
    for (const bucket of buckets.values()) {
      for (const [id, item] of bucket.entries()) {
        merged.set(id, item);
      }
    }
    const sorted = Array.from(merged.values()).sort(
      (a, b) => getNotificationTimestampMs(b) - getNotificationTimestampMs(a)
    );
    onUpdate({
      items: sorted,
      addedItems,
      fromCache,
      initialized: initializedBuckets.size >= totalExpectedBuckets,
    });
  };

  const attachBucket = (bucketKey: string, qRef: ReturnType<typeof query>) => {
    buckets.set(bucketKey, new Map());
    const unsub = onSnapshot(
      qRef,
      (snapshot) => {
        const bucketMap = new Map<string, AppNotification>();
        const addedItems: AppNotification[] = [];
        const wasBucketInitialized = initializedBuckets.has(bucketKey);

        snapshot.docs.forEach((docSnap) => {
          const item = { id: docSnap.id, ...(docSnap.data() as any) } as AppNotification;
          const isAllowed =
            item.audience === 'all'
              ? true
              : item.audience === 'user'
                ? item.targetUserId === userId
                : item.audience === 'match'
                  ? Boolean(item.targetMatchId && uniqueMatchIds.includes(item.targetMatchId))
                  : !item.targetUserId && !item.targetMatchId;
          if (isAllowed) {
            bucketMap.set(docSnap.id, item);
          }
        });

        if (wasBucketInitialized) {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const matched = bucketMap.get(change.doc.id);
              if (matched) addedItems.push(matched);
            }
          });
        } else {
          initializedBuckets.add(bucketKey);
        }

        buckets.set(bucketKey, bucketMap);
        mergeAndEmit(addedItems, snapshot.metadata.fromCache);
      },
      (err) => {
        console.warn(`[Notifications] Stream (${bucketKey}) notice:`, err?.message || err);
        initializedBuckets.add(bucketKey);
        mergeAndEmit([], false);
      }
    );
    unsubs.push(unsub);
  };

  attachBucket(
    'personal',
    query(collection(db, 'notifications'), where('targetUserId', '==', userId), limit(45))
  );
  attachBucket(
    'broadcast',
    query(collection(db, 'notifications'), where('audience', '==', 'all'), limit(30))
  );
  if (uniqueMatchIds.length > 0) {
    attachBucket(
      'match',
      query(collection(db, 'notifications'), where('audience', '==', 'match'), limit(40))
    );
  }

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore unsubscribe error
      }
    });
  };
}
