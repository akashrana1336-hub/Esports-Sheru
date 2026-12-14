import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Ticket,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ClipboardPaste,
  History,
  ShieldCheck,
} from 'lucide-react';
import { Page, User, GiftCard, Transaction } from '../types';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  doc,
  collection,
  runTransaction,
  serverTimestamp,
  query,
  where,
  onSnapshot,
  limit,
} from 'firebase/firestore';
import AppCurrencyBadge from '../components/AppCurrencyBadge';
import { formatBalanceNumber } from '../utils/formatBalance';
import { useBranding } from '../context/BrandingContext';
import { notifyGiftCardRedeemed } from '../utils/notificationService';

interface GiftCardPageProps {
  user: User;
  onPageChange: (page: Page) => void;
}

export default function GiftCardPage({ user, onPageChange }: GiftCardPageProps) {
  const { appName } = useBranding();
  const [giftCodeInput, setGiftCodeInput] = useState('');
  const [claimingGift, setClaimingGift] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [redeemedHistory, setRedeemedHistory] = useState<Transaction[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const totalBalance =
    (user?.wallet?.deposit || 0) + (user?.wallet?.winnings || 0) + (user?.wallet?.bonus || 0);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      setHistoryLoading(false);
      return;
    }

    const q = query(collection(db, 'transactions'), where('userId', '==', uid), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const toMillis = (ts: any) =>
          ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0;
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Transaction))
          .filter((tx) => tx.type === 'gift_card')
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
          .slice(0, 10);
        setRedeemedHistory(list);
        setHistoryLoading(false);
      },
      (err) => {
        console.warn('Error loading gift card history:', err);
        setHistoryLoading(false);
      }
    );

    return () => unsub();
  }, []);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setGiftCodeInput(text.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
      }
    } catch {
      // Clipboard blocked in iframe; user can paste manually
    }
  };

  const handleClaimGiftCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = auth.currentUser?.uid;
    const cleanCode = giftCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');

    if (!uid) {
      setFeedback({ type: 'error', text: 'Please sign in again to redeem a gift card.' });
      return;
    }
    if (!cleanCode || cleanCode.length < 3) {
      setFeedback({ type: 'error', text: 'Enter a valid gift card code (min 3 characters).' });
      return;
    }

    setClaimingGift(true);
    setFeedback(null);

    try {
      const claimResult = await runTransaction(db, async (tx) => {
        const cardRef = doc(db, 'giftCards', cleanCode);
        const userRef = doc(db, 'users', uid);

        const [cardSnap, userSnap] = await Promise.all([tx.get(cardRef), tx.get(userRef)]);
        if (!cardSnap.exists()) {
          throw new Error('Gift card code not found. Double-check the code and try again.');
        }
        if (!userSnap.exists()) {
          throw new Error('User profile not found.');
        }

        const cardData = cardSnap.data() as GiftCard;
        const userData = userSnap.data() as User;

        if (!cardData.isActive) {
          throw new Error('This gift card is currently paused or expired.');
        }

        const redeemedBy = Array.isArray(cardData.redeemedBy) ? cardData.redeemedBy : [];
        if (redeemedBy.includes(uid)) {
          throw new Error('You have already redeemed this gift card.');
        }

        const usedCount = Number(cardData.usedCount || 0);
        const maxUses = Number(cardData.maxUses || 1);
        if (usedCount >= maxUses) {
          throw new Error('This gift card has reached its maximum redemption limit.');
        }

        const rewardAmount = Number(cardData.amount || 0);
        if (rewardAmount <= 0) {
          throw new Error('Invalid gift card value.');
        }

        const walletType: 'deposit' | 'bonus' = cardData.walletType === 'bonus' ? 'bonus' : 'deposit';
        const currentWallet = userData.wallet || { deposit: 0, winnings: 0, bonus: 0 };
        const updatedWallet = {
          deposit: Number(currentWallet.deposit || 0) + (walletType === 'deposit' ? rewardAmount : 0),
          winnings: Number(currentWallet.winnings || 0),
          bonus: Number(currentWallet.bonus || 0) + (walletType === 'bonus' ? rewardAmount : 0),
        };

        tx.update(cardRef, {
          usedCount: usedCount + 1,
          redeemedBy: [...redeemedBy, uid],
        });

        tx.update(userRef, {
          wallet: updatedWallet,
          lastClaimedGiftCard: cleanCode,
        });

        const txRef = doc(collection(db, 'transactions'));
        tx.set(txRef, {
          userId: uid,
          userName: userData.username || user.username || 'Player',
          userEmail: userData.email || user.email || '',
          type: 'gift_card',
          amount: rewardAmount,
          status: 'completed',
          title: `Gift Card Redeemed: ${cleanCode}`,
          createdAt: serverTimestamp(),
        });

        return { rewardAmount, walletType };
      });

      void notifyGiftCardRedeemed({
        userId: uid,
        code: cleanCode,
        amount: claimResult.rewardAmount,
        walletType: claimResult.walletType,
      });

      setGiftCodeInput('');
      setFeedback({
        type: 'success',
        text: `${formatBalanceNumber(claimResult.rewardAmount)} added to your ${
          claimResult.walletType === 'bonus' ? 'Bonus' : 'Deposit'
        } wallet!`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not redeem gift card.' });
      handleFirestoreError(err, OperationType.UPDATE, `giftCards/${cleanCode}`);
    } finally {
      setClaimingGift(false);
    }
  };

  const formatTxDate = (createdAt: any) => {
    try {
      const date =
        typeof createdAt?.toDate === 'function'
          ? createdAt.toDate()
          : createdAt?.seconds
          ? new Date(createdAt.seconds * 1000)
          : new Date(createdAt);
      if (isNaN(date.getTime())) return 'Recent';
      return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    } catch {
      return 'Recent';
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#070a12] text-white pb-20 max-w-lg mx-auto select-none">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#0d1424]/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onPageChange(Page.PROFILE)}
            className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white active:scale-95 transition-all"
            aria-label="Back to Profile"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-white leading-none">
              Redeem Gift Card
            </h1>
            <p className="text-[10px] font-semibold text-amber-400 mt-0.5">{appName} Rewards</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onPageChange(Page.WALLET)}
          className="bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl px-3 py-1.5 flex items-center gap-1.5 transition-colors"
        >
          <AppCurrencyBadge size={16} />
          <span className="text-xs font-black text-white tabular-nums">
            {formatBalanceNumber(totalBalance)}
          </span>
        </button>
      </header>

      <div className="px-4 pt-4 space-y-4">
        {/* Hero Gift Card Banner */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1f1308] via-[#2b1409] to-[#120b18] border border-amber-500/30 p-4 shadow-xl"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-black flex items-center justify-center shadow-lg shadow-amber-500/20 shrink-0">
              <Ticket size={24} />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-amber-300">
                <Sparkles size={11} /> Instant Wallet Credit
              </span>
              <h2 className="text-base font-black text-white tracking-tight mt-0.5">
                Claim Promo &amp; Tournament Vouchers
              </h2>
              <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                Enter official gift codes from {appName} giveaways or events.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Redemption Form Card */}
        <form
          onSubmit={handleClaimGiftCard}
          className="bg-[#0e1526] border border-white/10 rounded-2xl p-4 space-y-3.5 shadow-lg"
        >
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="gift-card-code-input"
                className="text-[11px] font-bold uppercase tracking-wider text-zinc-400"
              >
                Gift Card Code
              </label>
              <button
                type="button"
                onClick={handlePaste}
                className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-400 hover:text-amber-300"
              >
                <ClipboardPaste size={12} /> Paste
              </button>
            </div>
            <input
              id="gift-card-code-input"
              type="text"
              value={giftCodeInput}
              onChange={(e) =>
                setGiftCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
              }
              placeholder="e.g. SHERU500"
              autoComplete="off"
              className="w-full h-12 bg-[#070b14] border border-white/15 focus:border-amber-400 rounded-xl px-4 text-sm font-black tracking-widest uppercase text-white placeholder:text-zinc-600 outline-none transition-colors"
            />
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/15 border-red-500/30 text-red-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="shrink-0" />
              ) : (
                <AlertCircle size={16} className="shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={claimingGift || !giftCodeInput.trim()}
            className="w-full h-12 bg-gradient-to-r from-red-600 via-orange-600 to-amber-500 hover:brightness-110 text-white font-black text-xs uppercase tracking-widest rounded-xl shadow-lg shadow-amber-950/30 flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {claimingGift ? <Loader2 size={16} className="animate-spin" /> : <Ticket size={16} />}
            <span>{claimingGift ? 'Verifying & Claiming...' : 'Claim Gift Card'}</span>
          </button>

          <p className="text-[10px] text-zinc-500 flex items-center justify-center gap-1.5 pt-0.5">
            <ShieldCheck size={12} className="text-emerald-400" />
            <span>Each gift code can be claimed once per player account.</span>
          </p>
        </form>

        {/* Recent Redeemed Gift Cards */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <History size={13} className="text-amber-400" />
              Recent Gift Redemptions
            </h3>
            <span className="text-[10px] font-bold text-zinc-500">{redeemedHistory.length} claimed</span>
          </div>

          {historyLoading ? (
            <div className="py-6 bg-[#0e1526] border border-white/10 rounded-2xl flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={15} className="animate-spin text-amber-400" />
              <span>Loading history...</span>
            </div>
          ) : redeemedHistory.length === 0 ? (
            <div className="py-6 px-4 bg-[#0e1526] border border-dashed border-white/10 rounded-2xl text-center">
              <p className="text-xs font-bold text-zinc-400">No Gift Cards Redeemed Yet</p>
              <p className="text-[10px] text-zinc-500 mt-0.5">
                Claim a promo code above to see your reward history here.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {redeemedHistory.map((tx) => (
                <div
                  key={tx.id}
                  className="bg-[#0e1526] border border-white/10 rounded-xl px-3.5 py-2.5 flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                      <Ticket size={15} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{tx.title}</p>
                      <p className="text-[10px] text-zinc-500 font-semibold">
                        {formatTxDate(tx.createdAt)} • Credited
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-emerald-400 font-black text-xs shrink-0 tabular-nums">
                    <span>+</span>
                    <AppCurrencyBadge size={13} />
                    <span>{formatBalanceNumber(tx.amount)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
