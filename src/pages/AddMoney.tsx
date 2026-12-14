import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  Zap,
  Loader2,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  RefreshCw
} from 'lucide-react';
import { Page, PaymentGateway } from '../types';
import { db, auth } from '../lib/firebase';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { paymentService } from '../services/paymentService';
import { useBranding } from '../context/BrandingContext';
import { openExternalSafely } from '../utils/mobileNotificationHelper';
import { notifyDepositOutcome } from '../utils/notificationService';

interface AddMoneyProps {
  onPageChange: (page: Page) => void;
}

export default function AddMoney({ onPageChange }: AddMoneyProps) {
  const navigate = useNavigate();
  const { walletLimits } = useBranding();
  const minDeposit = Math.max(1, walletLimits?.minDeposit || 10);
  const maxDeposit = Math.max(minDeposit, walletLimits?.maxDeposit || 10000);

  const [amount, setAmount] = useState('100');
  const [loading, setLoading] = useState(false);
  const [gatewayLoading, setGatewayLoading] = useState(true);
  const [activeGateway, setActiveGateway] = useState<PaymentGateway | null>(null);
  const [pollingOrderId, setPollingOrderId] = useState<string | null>(null);
  const [pollingPaymentUrl, setPollingPaymentUrl] = useState<string | null>(null);
  const [pollingActive, setPollingActive] = useState(false);
  const [pollingTimedOut, setPollingTimedOut] = useState(false);
  const [manualChecking, setManualChecking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const presetAmounts = ['50', '100', '200', '500', '1000'].filter((p) => {
    const num = Number(p);
    return num >= minDeposit && num <= maxDeposit;
  });

  const numericAmount = parseInt(amount, 10);
  const isAmountValid = !isNaN(numericAmount) && numericAmount >= minDeposit && numericAmount <= maxDeposit;
  const isBelowMin = !isNaN(numericAmount) && numericAmount > 0 && numericAmount < minDeposit;
  const isAboveMax = !isNaN(numericAmount) && numericAmount > maxDeposit;

  const PENDING_ZAP_STORAGE_KEY = 'sheru_active_zapupi_order';

  const clearSavedOrder = useCallback(() => {
    try {
      sessionStorage.removeItem(PENDING_ZAP_STORAGE_KEY);
    } catch {
      // ignore storage error
    }
  }, []);

  const checkZapUpiOrder = useCallback(
    async (orderId: string) => {
      try {
        const data = await paymentService.checkZapUpiStatus(orderId, 'check');
        if (!data) return false;

        if (data.status === 'success') {
          if (auth.currentUser?.uid) {
            void notifyDepositOutcome({
              userId: auth.currentUser.uid,
              orderId,
              amount: Number(data.amount || numericAmount || 0),
              status: 'completed',
              utr: data.utr,
            });
          }
          clearSavedOrder();
          setPollingActive(false);
          setPollingOrderId(null);
          setPollingPaymentUrl(null);
          if (data.walletCredited === false) {
            navigate(`/wallet?payment=pending_credit&order_id=${encodeURIComponent(orderId)}`);
          } else {
            navigate('/wallet?payment=success');
          }
          return true;
        }

        if (data.status === 'failed' || data.status === 'cancelled') {
          if (auth.currentUser?.uid) {
            void notifyDepositOutcome({
              userId: auth.currentUser.uid,
              orderId,
              amount: Number(data.amount || numericAmount || 0),
              status: 'failed',
            });
          }
          clearSavedOrder();
          setPollingActive(false);
          setPollingOrderId(null);
          setPollingPaymentUrl(null);
          setPollingTimedOut(false);
          setErrorMessage('Payment was cancelled or failed. No money was added to your wallet.');
          return true;
        }
      } catch (err) {
        console.error('[AddMoney] Polling error:', err);
      }
      return false;
    },
    [clearSavedOrder, navigate, numericAmount]
  );

  // If browser/WebView navigated to ZapUPI in the same tab and user pressed Back to return here,
  // verify once with ZapUPI and cancel automatically if unpaid.
  useEffect(() => {
    let active = true;
    try {
      const raw = sessionStorage.getItem(PENDING_ZAP_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      const savedOrderId = typeof saved?.orderId === 'string' ? saved.orderId : '';
      if (!savedOrderId) {
        clearSavedOrder();
        return;
      }
      const savedAmount = Number(saved?.amount || 0);
      clearSavedOrder();
      setManualChecking(true);
      paymentService
        .cancelZapUpiOrder(savedOrderId)
        .then((res) => {
          if (!active) return;
          if (res?.status === 'success') {
            if (auth.currentUser?.uid) {
              void notifyDepositOutcome({
                userId: auth.currentUser.uid,
                orderId: savedOrderId,
                amount: Number(res?.amount || savedAmount || 0),
                status: 'completed',
                utr: res?.utr,
              });
            }
            if (res.walletCredited === false) {
              navigate(`/wallet?payment=pending_credit&order_id=${encodeURIComponent(savedOrderId)}`);
            } else {
              navigate('/wallet?payment=success');
            }
          } else {
            if (auth.currentUser?.uid) {
              void notifyDepositOutcome({
                userId: auth.currentUser.uid,
                orderId: savedOrderId,
                amount: savedAmount,
                status: 'failed',
              });
            }
            setErrorMessage('Payment cancelled because you returned without completing payment. No amount was credited.');
          }
        })
        .catch(() => {
          if (active) {
            setErrorMessage('Payment cancelled. No amount was credited.');
          }
        })
        .finally(() => {
          if (active) setManualChecking(false);
        });
    } catch {
      clearSavedOrder();
    }
    return () => {
      active = false;
    };
  }, [clearSavedOrder, navigate]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    if (pollingActive && pollingOrderId) {
      setPollingTimedOut(false);

      timeout = setTimeout(() => {
        setPollingActive(false);
        setPollingTimedOut(true);
      }, 5 * 60 * 1000);

      checkZapUpiOrder(pollingOrderId);
      interval = setInterval(() => {
        checkZapUpiOrder(pollingOrderId);
      }, 2500);

      const handleResumeCheck = () => {
        if (document.visibilityState === 'visible') {
          checkZapUpiOrder(pollingOrderId);
        }
      };
      document.addEventListener('visibilitychange', handleResumeCheck);
      window.addEventListener('focus', handleResumeCheck);

      return () => {
        if (interval) clearInterval(interval);
        if (timeout) clearTimeout(timeout);
        document.removeEventListener('visibilitychange', handleResumeCheck);
        window.removeEventListener('focus', handleResumeCheck);
      };
    }

    return () => {
      if (interval) clearInterval(interval);
      if (timeout) clearTimeout(timeout);
    };
  }, [pollingActive, pollingOrderId, checkZapUpiOrder]);

  useEffect(() => {
    let mounted = true;
    const fetchGateway = async () => {
      setGatewayLoading(true);
      try {
        const g = await paymentService.getActiveGatewayAsync();
        if (mounted) setActiveGateway(g);
      } finally {
        if (mounted) setGatewayLoading(false);
      }
    };
    fetchGateway();
    return () => {
      mounted = false;
    };
  }, []);

  const handleDeposit = async () => {
    if (!auth.currentUser || !amount || loading) return;
    const value = parseInt(amount, 10);
    if (isNaN(value) || value < minDeposit || value > maxDeposit) return;

    setLoading(true);
    setErrorMessage(null);
    try {
      const result = await paymentService.initiateDeposit(value, auth.currentUser.uid);

      if (result.txPersisted === false && result.order_id) {
        await setDoc(doc(db, 'transactions', result.order_id), {
          userId: auth.currentUser.uid,
          type: 'deposit',
          amount: value,
          status: 'pending',
          gateway: 'zapupi',
          title: 'Deposit via ZapUPI',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      try {
        sessionStorage.setItem(
          PENDING_ZAP_STORAGE_KEY,
          JSON.stringify({ orderId: result.order_id, amount: value, openedAt: Date.now() })
        );
      } catch {
        // ignore storage error
      }

      setPollingOrderId(result.order_id);
      setPollingPaymentUrl(result.payment_url || null);
      setPollingActive(true);

      if (result.payment_url) {
        openExternalSafely(result.payment_url);
      }
    } catch (error: any) {
      const msg = error instanceof Error ? error.message : 'ZapUPI payment initiation failed';
      console.error('[AddMoney] ZapUPI Error:', error);
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleManualStatusCheck = async () => {
    if (!pollingOrderId || manualChecking) return;
    setManualChecking(true);
    try {
      await checkZapUpiOrder(pollingOrderId);
    } finally {
      setManualChecking(false);
    }
  };

  const handleCancelAndReturn = async (navigateBackToWallet = false) => {
    const orderIdToCancel = pollingOrderId;
    clearSavedOrder();
    setPollingActive(false);
    setPollingOrderId(null);
    setPollingPaymentUrl(null);
    setPollingTimedOut(false);

    if (orderIdToCancel) {
      setManualChecking(true);
      try {
        const res = await paymentService.cancelZapUpiOrder(orderIdToCancel);
        if (res?.status === 'success') {
          if (auth.currentUser?.uid) {
            void notifyDepositOutcome({
              userId: auth.currentUser.uid,
              orderId: orderIdToCancel,
              amount: Number(res?.amount || numericAmount || 0),
              status: 'completed',
              utr: res?.utr,
            });
          }
          if (res.walletCredited === false) {
            navigate(`/wallet?payment=pending_credit&order_id=${encodeURIComponent(orderIdToCancel)}`);
          } else {
            navigate('/wallet?payment=success');
          }
          return;
        }
        if (auth.currentUser?.uid) {
          void notifyDepositOutcome({
            userId: auth.currentUser.uid,
            orderId: orderIdToCancel,
            amount: Number(numericAmount || 0),
            status: 'failed',
          });
        }
        setErrorMessage('Payment cancelled. No amount was added to your wallet.');
      } catch {
        if (auth.currentUser?.uid && orderIdToCancel) {
          void notifyDepositOutcome({
            userId: auth.currentUser.uid,
            orderId: orderIdToCancel,
            amount: Number(numericAmount || 0),
            status: 'failed',
          });
        }
        setErrorMessage('Payment cancelled. No amount was added to your wallet.');
      } finally {
        setManualChecking(false);
      }
    }

    if (navigateBackToWallet) {
      onPageChange(Page.WALLET);
    }
  };

  const isNoGatewayConfigured = !gatewayLoading && !activeGateway;

  return (
    <div className="min-h-screen bg-[#f5f7fb] text-neutral-900 pb-20 max-w-lg mx-auto select-none relative">
      <header className="sticky top-0 z-30 bg-[#0a1835] text-white shadow-lg border-b border-[#182a52] px-4 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => void handleCancelAndReturn(true)}
            className="p-1 -ml-1 text-white hover:bg-white/10 rounded-full transition-colors active:scale-95 flex items-center justify-center"
            aria-label="Back to Wallet"
          >
            <ChevronLeft size={24} className="stroke-[2.5]" />
          </button>
          <h1 className="text-base sm:text-lg font-black tracking-wide">Add Coins</h1>
        </div>

        {activeGateway && (
          <div className="flex items-center gap-1 bg-white/10 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase text-emerald-300 border border-emerald-400/20">
            <ShieldCheck size={12} className="text-emerald-400" />
            <span>ZapUPI Secure</span>
          </div>
        )}
      </header>

      <div className="p-4 sm:p-5 space-y-4">
        {isNoGatewayConfigured ? (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-3">
            <AlertCircle size={20} className="text-amber-600 shrink-0" />
            <div className="flex-1 min-w-0">
              <h2 className="text-xs sm:text-sm font-black text-amber-900">ZapUPI Not Enabled Yet</h2>
              <p className="text-[11px] font-medium text-amber-700 mt-0.5">
                Please setup &amp; activate ZapUPI inside Admin Panel → Payment.
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-[#fcf9ff] border border-purple-200/90 rounded-2xl p-4 shadow-xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-100/80 border border-purple-200 flex items-center justify-center text-purple-600 shrink-0">
              <Zap size={20} className="fill-purple-500 text-purple-600" />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-xs sm:text-sm font-black text-purple-900 leading-tight">
                {gatewayLoading ? 'Connecting ZapUPI Gateway...' : 'Instant Payment via ZapUPI'}
              </h2>
              <p className="text-[11px] font-semibold text-purple-600/80 mt-0.5 tracking-tight">
                Secure &amp; Fast • GPay, PhonePe, Paytm, Any UPI App
              </p>
            </div>
          </div>
        )}

        <div className="pt-2">
          <div className="flex items-center gap-2 pb-2 border-b-2 border-slate-200">
            <span className="text-lg leading-none select-none">💵</span>
            <h3 className="text-xs sm:text-sm font-bold text-slate-500 tracking-tight">
              Amount (Min: ₹{minDeposit.toLocaleString()} | Max: ₹{maxDeposit.toLocaleString()})
            </h3>
          </div>

          <div className="mt-3 bg-white border border-neutral-200/90 rounded-2xl p-3 sm:p-4 shadow-xs flex items-center justify-between focus-within:border-orange-500 focus-within:ring-2 focus-within:ring-orange-500/20 transition-all">
            <div className="flex items-center gap-2 flex-1">
              <span className="text-xl sm:text-2xl font-black text-neutral-800">₹</span>
              <input
                type="number"
                placeholder="Enter amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-transparent text-xl sm:text-2xl font-black text-neutral-900 placeholder:text-neutral-300 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
            </div>
            {amount && (
              <button
                onClick={() => setAmount('')}
                className="text-xs font-bold text-neutral-400 hover:text-neutral-600 px-2 py-1 bg-neutral-100 rounded-lg"
              >
                Clear
              </button>
            )}
          </div>

          {isBelowMin && (
            <p className="text-[11px] font-bold text-red-500 mt-1.5 flex items-center gap-1 pl-1">
              <AlertCircle size={13} />
              <span>Minimum deposit amount is ₹{minDeposit}</span>
            </p>
          )}
          {isAboveMax && (
            <p className="text-[11px] font-bold text-red-500 mt-1.5 flex items-center gap-1 pl-1">
              <AlertCircle size={13} />
              <span>Maximum deposit amount is ₹{maxDeposit.toLocaleString()}</span>
            </p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {presetAmounts.map((preset) => {
            const isSelected = amount === preset;
            return (
              <button
                key={preset}
                onClick={() => setAmount(preset)}
                className={`py-3 sm:py-3.5 px-2 rounded-xl text-xs sm:text-sm font-black transition-all active:scale-95 shadow-xs border ${
                  isSelected
                    ? 'bg-orange-50/60 border-orange-500 text-orange-600 ring-2 ring-orange-500/20'
                    : 'bg-white border-neutral-200/90 text-neutral-900 hover:border-neutral-300'
                }`}
              >
                ₹{preset}
              </button>
            );
          })}

          <button
            onClick={() => setAmount('')}
            className="py-3 sm:py-3.5 px-2 rounded-xl text-xs sm:text-sm font-black bg-white border border-neutral-200/90 text-neutral-900 hover:border-neutral-300 active:scale-95 shadow-xs transition-all"
          >
            Clear
          </button>
        </div>

        <div className="pt-2 space-y-3">
          {errorMessage && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-red-700">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
              <p className="text-xs font-bold leading-snug flex-1">{errorMessage}</p>
            </div>
          )}
          <button
            onClick={handleDeposit}
            disabled={loading || gatewayLoading || !isAmountValid || isNoGatewayConfigured}
            className="w-full py-4 sm:py-4.5 bg-[#f97316] hover:bg-[#ea580c] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 text-white rounded-xl sm:rounded-2xl font-black text-sm sm:text-base uppercase tracking-wider shadow-lg shadow-orange-500/25 transition-all flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="animate-spin" size={18} />
                <span>OPENING ZAPUPI...</span>
              </>
            ) : (
              <span>PAY WITH ZAPUPI</span>
            )}
          </button>
        </div>

        <div className="bg-white border border-neutral-200/90 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-xs space-y-3.5">
          {[
            'Do not press back during payment.',
            'Wait till the payment gets confirmed.',
            'Payment is 100% secure via ZapUPI.',
            'Accepts all UPI apps (GPay, PhonePe, Paytm, BHIM).',
            'No hidden charges.',
            'Instant wallet credit after payment verification.',
            'Contact support for any issues with transactions.'
          ].map((text, idx) => (
            <div key={idx} className="flex items-start gap-3">
              <span className="w-1.5 h-1.5 rounded-full bg-[#f97316] mt-2 shrink-0" />
              <p className="text-xs sm:text-[13px] font-medium text-neutral-700 leading-snug">{text}</p>
            </div>
          ))}
        </div>
      </div>

      <AnimatePresence>
        {(pollingActive || pollingTimedOut) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 15 }}
              className="w-full max-w-sm bg-white rounded-3xl p-6 sm:p-8 text-neutral-900 shadow-2xl text-center border border-neutral-200 relative overflow-hidden"
            >
              <div className="w-16 h-16 rounded-2xl bg-purple-50 border border-purple-200 flex items-center justify-center mx-auto mb-5 text-purple-600">
                <Loader2 className={`text-purple-600 ${pollingTimedOut ? '' : 'animate-spin'}`} size={28} />
              </div>

              <h3 className="text-base sm:text-lg font-black uppercase text-neutral-900 mb-1">
                {pollingTimedOut ? (
                  <span className="text-red-600">Verification Timed Out</span>
                ) : (
                  <>
                    Verifying <span className="text-purple-600">ZapUPI Payment</span>
                  </>
                )}
              </h3>

              <p className="text-xs text-neutral-600 leading-relaxed mb-5 font-medium">
                {pollingTimedOut
                  ? 'Payment verification timed out. If money was deducted, tap Check Status or share your Order ID with support.'
                  : 'Complete the UPI payment on ZapUPI and return here. Balance updates automatically once verified.'}
              </p>

              {pollingOrderId && (
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-2.5 mb-5 text-[11px] font-mono text-neutral-500">
                  Order ID: <span className="font-bold text-neutral-800 select-all break-all">{pollingOrderId}</span>
                </div>
              )}

              <div className="space-y-2.5">
                {pollingPaymentUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalSafely(pollingPaymentUrl)}
                    className="w-full py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                  >
                    <ExternalLink size={14} />
                    <span>Open ZapUPI Payment Page</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleManualStatusCheck}
                  disabled={manualChecking}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw size={14} className={manualChecking ? 'animate-spin' : ''} />
                  <span>{manualChecking ? 'Checking...' : "I've Paid — Check Status"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCancelAndReturn(false)}
                  disabled={manualChecking}
                  className="w-full py-3 bg-neutral-100 hover:bg-neutral-200 disabled:opacity-60 text-neutral-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors"
                >
                  {pollingTimedOut ? 'Close & Cancel Order' : 'Cancel & Return'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
