import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Landmark,
  Banknote,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Smartphone,
  Edit2,
  Trash2,
  Clock,
  AlertCircle,
  Search,
  ChevronDown,
  Check,
  X,
} from 'lucide-react';
import { Page, User, SavedBankDetails, PayoutDetails } from '../types';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { doc, increment, runTransaction, collection, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useBranding } from '../context/BrandingContext';
import { INDIAN_BANKS } from '../constants/indianBanks';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { notifyWithdrawalSubmitted } from '../utils/notificationService';

interface WithdrawProps {
  user: User;
  onPageChange: (page: Page) => void;
}

export default function Withdraw({ user, onPageChange }: WithdrawProps) {
  const { walletLimits } = useBranding();
  const minWithdraw = Math.max(1, walletLimits?.minWithdraw || 100);
  const maxWithdraw = Math.max(minWithdraw, walletLimits?.maxWithdraw || 50000);
  const [amount, setAmount] = useState(String(Math.max(100, minWithdraw)));
  const [loading, setLoading] = useState(false);
  const [savingMethod, setSavingMethod] = useState(false);
  const [payoutMethod, setPayoutMethod] = useState<'bank' | 'upi'>(() => {
    if (user.savedUpiId && !user.savedBankDetails) return 'upi';
    return 'bank';
  });

  const [isEditingBank, setIsEditingBank] = useState(!user.savedBankDetails?.accountNumber);
  const [isEditingUpi, setIsEditingUpi] = useState(!user.savedUpiId);

  const [bankForm, setBankForm] = useState<SavedBankDetails>({
    accountHolder: user.savedBankDetails?.accountHolder || '',
    bankName: user.savedBankDetails?.bankName || '',
    accountNumber: user.savedBankDetails?.accountNumber || '',
    ifscCode: user.savedBankDetails?.ifscCode || '',
  });
  const [upiInput, setUpiInput] = useState(user.savedUpiId || '');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isBankPickerOpen, setIsBankPickerOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const bankSearchInputRef = useRef<HTMLInputElement>(null);
  const [withdrawalSuccessInfo, setWithdrawalSuccessInfo] = useState<{
    amount: number;
    method: 'bank' | 'upi';
    destination: string;
  } | null>(null);

  useModalBackHandler(isBankPickerOpen, () => setIsBankPickerOpen(false));
  useModalBackHandler(Boolean(withdrawalSuccessInfo), () => {
    setWithdrawalSuccessInfo(null);
    onPageChange(Page.WALLET);
  });

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return INDIAN_BANKS;
    return INDIAN_BANKS.filter(
      (b) => b.name.toLowerCase().includes(q) || b.keywords.toLowerCase().includes(q) || b.category.toLowerCase().includes(q)
    );
  }, [bankSearch]);

  useEffect(() => {
    if (user.savedBankDetails) {
      setBankForm({
        accountHolder: user.savedBankDetails.accountHolder || '',
        bankName: user.savedBankDetails.bankName || '',
        accountNumber: user.savedBankDetails.accountNumber || '',
        ifscCode: user.savedBankDetails.ifscCode || '',
      });
    }
    if (user.savedUpiId !== undefined) {
      setUpiInput(user.savedUpiId || '');
    }
  }, [user.savedBankDetails, user.savedUpiId]);

  const handleSaveBankDetails = async () => {
    if (!auth.currentUser) return;
    const accountHolder = bankForm.accountHolder.trim();
    const bankName = bankForm.bankName.trim();
    const accountNumber = bankForm.accountNumber.replace(/\s+/g, '');
    const ifscCode = bankForm.ifscCode.trim().toUpperCase();

    if (!accountHolder || !bankName || accountNumber.length < 6 || ifscCode.length < 6) {
      setFeedback({ type: 'error', text: 'Please enter valid Account Holder, Bank Name, Account Number, and IFSC Code.' });
      return;
    }

    setSavingMethod(true);
    setFeedback(null);
    try {
      const payload: SavedBankDetails = {
        accountHolder,
        bankName,
        accountNumber,
        ifscCode,
      };
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        savedBankDetails: payload,
      });
      setIsEditingBank(false);
      setFeedback({ type: 'success', text: 'Bank card details saved for future withdrawals.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not save bank details.' });
      handleFirestoreError(err, OperationType.UPDATE, `users/${auth.currentUser.uid}`);
    } finally {
      setSavingMethod(false);
    }
  };

  const handleRemoveBankDetails = async () => {
    if (!auth.currentUser) return;
    setSavingMethod(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        savedBankDetails: null,
      });
      setBankForm({ accountHolder: '', bankName: '', accountNumber: '', ifscCode: '' });
      setIsEditingBank(true);
      setFeedback({ type: 'success', text: 'Saved bank card removed.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not remove bank card.' });
    } finally {
      setSavingMethod(false);
    }
  };

  const handleSaveUpi = async () => {
    if (!auth.currentUser) return;
    const cleanUpi = upiInput.trim().toLowerCase();
    if (!cleanUpi || !cleanUpi.includes('@') || cleanUpi.length < 5) {
      setFeedback({ type: 'error', text: 'Enter a valid UPI ID (e.g. username@okicici or mobile@ybl).' });
      return;
    }

    setSavingMethod(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        savedUpiId: cleanUpi,
      });
      setUpiInput(cleanUpi);
      setIsEditingUpi(false);
      setFeedback({ type: 'success', text: 'UPI ID saved for future withdrawals.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not save UPI ID.' });
      handleFirestoreError(err, OperationType.UPDATE, `users/${auth.currentUser.uid}`);
    } finally {
      setSavingMethod(false);
    }
  };

  const handleRemoveUpi = async () => {
    if (!auth.currentUser) return;
    setSavingMethod(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        savedUpiId: '',
      });
      setUpiInput('');
      setIsEditingUpi(true);
      setFeedback({ type: 'success', text: 'Saved UPI ID removed.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not remove UPI ID.' });
    } finally {
      setSavingMethod(false);
    }
  };

  const hasSavedBank = Boolean(user.savedBankDetails?.accountNumber && user.savedBankDetails?.ifscCode);
  const hasSavedUpi = Boolean(user.savedUpiId && user.savedUpiId.includes('@'));

  const isSelectedMethodReady = payoutMethod === 'bank' ? hasSavedBank && !isEditingBank : hasSavedUpi && !isEditingUpi;
  const parsedAmount = parseInt(amount, 10);
  const availableWinnings = Number(user.wallet?.winnings || 0);
  const isBelowMinWithdraw = !isNaN(parsedAmount) && parsedAmount > 0 && parsedAmount < minWithdraw;
  const isAboveMaxWithdraw = !isNaN(parsedAmount) && parsedAmount > maxWithdraw;
  const isAboveBalance = !isNaN(parsedAmount) && parsedAmount > availableWinnings;
  const isAmountValid = !isNaN(parsedAmount) && parsedAmount >= minWithdraw && parsedAmount <= maxWithdraw && parsedAmount <= availableWinnings;

  const handleWithdraw = async () => {
    if (!auth.currentUser || !isAmountValid || !isSelectedMethodReady) return;

    const payoutDetails: PayoutDetails =
      payoutMethod === 'bank'
        ? {
            method: 'bank',
            accountHolder: user.savedBankDetails!.accountHolder,
            bankName: user.savedBankDetails!.bankName,
            accountNumber: user.savedBankDetails!.accountNumber,
            ifscCode: user.savedBankDetails!.ifscCode,
          }
        : {
            method: 'upi',
            upiId: user.savedUpiId!,
          };

    setLoading(true);
    setFeedback(null);
    try {
      const userRef = doc(db, 'users', auth.currentUser.uid);
      await runTransaction(db, async (transaction) => {
        const uSnap = await transaction.get(userRef);
        if (!uSnap.exists()) throw new Error('User not found');

        const userData = uSnap.data() as User;
        const currentWinnings = Number(userData.wallet?.winnings || 0);

        if (currentWinnings < parsedAmount) throw new Error('Insufficient winnings balance');

        transaction.update(userRef, {
          'wallet.winnings': increment(-parsedAmount),
        });

        const transRef = doc(collection(db, 'transactions'));
        transaction.set(transRef, {
          userId: auth.currentUser!.uid,
          userName: userData.username || user.username || 'Player',
          userEmail: userData.email || user.email || '',
          type: 'withdraw',
          amount: parsedAmount,
          status: 'pending',
          payoutMethod,
          payoutDetails,
          title:
            payoutMethod === 'bank'
              ? `Bank Withdrawal (${payoutDetails.bankName} ••${(payoutDetails.accountNumber || '').slice(-4)})`
              : `UPI Withdrawal (${payoutDetails.upiId})`,
          createdAt: serverTimestamp(),
        });
      });

      const destinationLabel =
        payoutMethod === 'bank'
          ? `${payoutDetails.bankName} (••${(payoutDetails.accountNumber || '').slice(-4)})`
          : payoutDetails.upiId || '';

      void notifyWithdrawalSubmitted({
        userId: auth.currentUser.uid,
        amount: parsedAmount,
        method: payoutMethod,
        destination: destinationLabel,
      });

      setWithdrawalSuccessInfo({
        amount: parsedAmount,
        method: payoutMethod,
        destination: destinationLabel,
      });
    } catch (error: any) {
      setFeedback({ type: 'error', text: error?.message || 'Withdrawal request failed' });
      handleFirestoreError(error, OperationType.UPDATE, `users/${auth.currentUser.uid}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pb-28 max-w-lg mx-auto bg-background min-h-screen text-white">
      <div className="px-5 py-6">
        <div className="flex items-center gap-4 mb-6">
          <button
            type="button"
            onClick={() => onPageChange(Page.WALLET)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-400 hover:text-white transition-colors"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex flex-col">
            <h2 className="text-xl font-bold tracking-tight uppercase italic">
              Withdraw <span className="text-amber-400">Winnings</span>
            </h2>
            <span className="text-[10px] font-semibold text-neutral-400 mt-0.5">
              Bank Card &amp; UPI · Credited Within 72 Hours
            </span>
          </div>
        </div>

        {/* Amount Card */}
        <section className="bg-neutral-900 border border-neutral-800 rounded-3xl p-6 mb-6 flex flex-col items-center shadow-xl">
          <div className="w-14 h-14 bg-amber-500/10 rounded-2xl flex items-center justify-center text-amber-400 mb-4 border border-amber-500/20">
            <Banknote size={28} />
          </div>

          <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-1">
            Available Winnings
          </p>
          <h3 className="text-3xl font-black tracking-tight mb-5 tabular-nums">
            ₹{availableWinnings.toLocaleString()}
          </h3>

          <div className="w-full space-y-1.5 text-left">
            <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 pl-1 block">
              Withdrawal Amount (₹)
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-black text-neutral-500">₹</span>
              <input
                type="number"
                min={minWithdraw}
                max={maxWithdraw}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-black border border-neutral-800 rounded-2xl py-3.5 pl-9 pr-4 text-lg font-black tracking-tight outline-none focus:border-amber-500/60 text-white tabular-nums"
                placeholder="0"
              />
            </div>
            <div className="flex justify-between px-1 pt-1 text-[10px] font-bold text-neutral-500 tabular-nums">
              <span>Min: ₹{minWithdraw.toLocaleString()}</span>
              <span>Max: ₹{maxWithdraw.toLocaleString()}</span>
            </div>
            {isBelowMinWithdraw && (
              <p className="text-[11px] font-bold text-red-400 pt-1 flex items-center gap-1 pl-1">
                <AlertCircle size={13} />
                <span>Minimum withdrawal is ₹{minWithdraw.toLocaleString()}</span>
              </p>
            )}
            {isAboveMaxWithdraw && (
              <p className="text-[11px] font-bold text-red-400 pt-1 flex items-center gap-1 pl-1">
                <AlertCircle size={13} />
                <span>Maximum withdrawal is ₹{maxWithdraw.toLocaleString()}</span>
              </p>
            )}
            {!isBelowMinWithdraw && !isAboveMaxWithdraw && isAboveBalance && (
              <p className="text-[11px] font-bold text-amber-400 pt-1 flex items-center gap-1 pl-1">
                <AlertCircle size={13} />
                <span>Insufficient winnings balance (Available: ₹{availableWinnings.toLocaleString()})</span>
              </p>
            )}
          </div>
        </section>

        {/* Payout Method Selector */}
        <div className="mb-5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-2.5 pl-1">
            Select Payout Method
          </h4>
          <div className="grid grid-cols-2 gap-2.5 p-1 bg-neutral-900 border border-neutral-800 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setPayoutMethod('bank');
                setFeedback(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                payoutMethod === 'bank'
                  ? 'bg-gradient-to-r from-red-600 to-amber-600 text-white shadow-md'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Landmark size={16} />
              <span>Bank Card</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPayoutMethod('upi');
                setFeedback(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                payoutMethod === 'upi'
                  ? 'bg-gradient-to-r from-red-600 to-amber-600 text-white shadow-md'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Smartphone size={16} />
              <span>UPI Transfer</span>
            </button>
          </div>
        </div>

        {/* Selected Payout Details Form / Card */}
        {payoutMethod === 'bank' ? (
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 mb-6 space-y-4">
            {hasSavedBank && !isEditingBank ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-black flex items-center justify-center text-amber-400 border border-white/10 shrink-0">
                      <Landmark size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {user.savedBankDetails!.bankName}
                      </p>
                      <p className="text-xs text-neutral-400 truncate">
                        {user.savedBankDetails!.accountHolder}
                      </p>
                      <p className="text-xs font-mono text-amber-400 mt-1 tabular-nums">
                        A/C: {user.savedBankDetails!.accountNumber} · IFSC: {user.savedBankDetails!.ifscCode}
                      </p>
                    </div>
                  </div>
                  <span className="p-1.5 bg-emerald-500/10 rounded-lg text-emerald-400 shrink-0">
                    <CheckCircle2 size={16} />
                  </span>
                </div>

                <div className="flex gap-2 pt-2 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => setIsEditingBank(true)}
                    className="flex-1 min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-neutral-200 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Edit2 size={14} />
                    Edit Bank Card
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveBankDetails}
                    disabled={savingMethod}
                    className="min-h-[40px] px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-xs font-bold text-red-400 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-white">
                    {hasSavedBank ? 'Update Bank Card Details' : 'Add Your Bank Card'}
                  </h5>
                  {hasSavedBank && (
                    <button
                      type="button"
                      onClick={() => setIsEditingBank(false)}
                      className="text-xs font-semibold text-neutral-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  placeholder="Account Holder Full Name"
                  value={bankForm.accountHolder}
                  onChange={(e) => setBankForm({ ...bankForm, accountHolder: e.target.value })}
                  className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    setBankSearch('');
                    setIsBankPickerOpen(true);
                  }}
                  className="w-full min-h-[44px] bg-black border border-neutral-800 hover:border-amber-500/60 rounded-xl px-3.5 text-xs font-semibold text-left flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Landmark size={15} className="text-amber-400 shrink-0" />
                    <span className={`truncate ${bankForm.bankName ? 'text-white font-bold' : 'text-neutral-500'}`}>
                      {bankForm.bankName || 'Select Bank Name (All India Banks)'}
                    </span>
                  </span>
                  <ChevronDown size={16} className="text-neutral-400 shrink-0" />
                </button>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Account Number"
                    value={bankForm.accountNumber}
                    onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value.replace(/[^0-9]/g, '') })}
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-mono font-semibold text-white outline-none focus:border-amber-500 tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="IFSC Code (e.g. SBIN0001234)"
                    value={bankForm.ifscCode}
                    onChange={(e) => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })}
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-mono font-semibold text-white outline-none focus:border-amber-500 uppercase"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSaveBankDetails}
                  disabled={savingMethod}
                  className="w-full min-h-[44px] bg-white text-black hover:bg-neutral-200 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  {savingMethod ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  Save Bank Card
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 mb-6 space-y-4">
            {hasSavedUpi && !isEditingUpi ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-black flex items-center justify-center text-emerald-400 border border-white/10 shrink-0">
                      <Smartphone size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                        Saved UPI ID
                      </p>
                      <p className="text-sm font-bold text-white truncate">{user.savedUpiId}</p>
                    </div>
                  </div>
                  <span className="p-1.5 bg-emerald-500/10 rounded-lg text-emerald-400 shrink-0">
                    <CheckCircle2 size={16} />
                  </span>
                </div>

                <div className="flex gap-2 pt-2 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => setIsEditingUpi(true)}
                    className="flex-1 min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-neutral-200 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Edit2 size={14} />
                    Change UPI ID
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveUpi}
                    disabled={savingMethod}
                    className="min-h-[40px] px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-xs font-bold text-red-400 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-white">
                    {hasSavedUpi ? 'Update UPI ID' : 'Add Your UPI ID'}
                  </h5>
                  {hasSavedUpi && (
                    <button
                      type="button"
                      onClick={() => setIsEditingUpi(false)}
                      className="text-xs font-semibold text-neutral-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  placeholder="Enter UPI ID (e.g. player@ybl or 9876543210@paytm)"
                  value={upiInput}
                  onChange={(e) => setUpiInput(e.target.value.trim())}
                  className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500"
                />

                <button
                  type="button"
                  onClick={handleSaveUpi}
                  disabled={savingMethod}
                  className="w-full min-h-[44px] bg-white text-black hover:bg-neutral-200 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  {savingMethod ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  Save UPI ID
                </button>
              </div>
            )}
          </div>
        )}

        {feedback && (
          <div
            className={`mb-5 p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2.5 ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-red-500/10 border-red-500/30 text-red-400'
            }`}
          >
            {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* 72-Hour Payout Notice */}
        <div className="bg-neutral-900/60 border border-neutral-800 rounded-2xl p-4 mb-6 flex gap-3.5">
          <Clock className="text-amber-400 shrink-0 mt-0.5" size={18} />
          <div className="space-y-1">
            <h5 className="text-xs font-bold text-neutral-200">72-Hour Payout Processing</h5>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              Your withdrawal will be processed and credited to your selected bank account or UPI within 72 hours.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleWithdraw}
          disabled={loading || !isAmountValid || !isSelectedMethodReady}
          className={`w-full min-h-[52px] rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl flex items-center justify-center gap-2.5 transition-all ${
            loading || !isAmountValid || !isSelectedMethodReady
              ? 'bg-neutral-900 text-neutral-600 border border-neutral-800 cursor-not-allowed'
              : 'bg-gradient-to-r from-red-600 to-amber-600 text-white shadow-red-600/20 active:scale-[0.98]'
          }`}
        >
          {loading ? <Loader2 className="animate-spin" size={18} /> : 'Submit Withdrawal Request'}
        </button>

        {!isSelectedMethodReady && (
          <p className="text-center text-[11px] text-amber-400/90 font-semibold mt-3 flex items-center justify-center gap-1.5">
            <ShieldAlert size={13} />
            Save your {payoutMethod === 'bank' ? 'Bank Card' : 'UPI ID'} details above to withdraw
          </p>
        )}
      </div>

      {/* All-India Searchable Bank Picker Bottom Sheet */}
      {isBankPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setIsBankPickerOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[#0d111a] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-3xl flex flex-col max-h-[84dvh] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Landmark size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wide text-white">Select Indian Bank</h3>
                  <p className="text-[10px] font-semibold text-neutral-400">
                    {INDIAN_BANKS.length}+ Indian banks supported
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBankPickerOpen(false)}
                aria-label="Close bank selector"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Bank List */}
            <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-1">
              {filteredBanks.map((bank) => {
                const isSelected = bankForm.bankName === bank.name;
                return (
                  <button
                    key={bank.name}
                    type="button"
                    onClick={() => {
                      setBankForm((prev) => ({ ...prev, bankName: bank.name }));
                      setIsBankPickerOpen(false);
                    }}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300'
                        : 'hover:bg-white/5 border border-transparent text-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold truncate">{bank.name}</p>
                      <p className="text-[10px] font-semibold text-neutral-500">{bank.category}</p>
                    </div>
                    {isSelected && <Check size={16} className="text-amber-400 shrink-0" />}
                  </button>
                );
              })}

              {bankSearch.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBankForm((prev) => ({ ...prev, bankName: bankSearch.trim() }));
                    setIsBankPickerOpen(false);
                  }}
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-300 flex items-center justify-between gap-2 text-left mt-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">Use &ldquo;{bankSearch.trim()}&rdquo;</p>
                    <p className="text-[10px] text-blue-300/75">Custom / Other Bank Name</p>
                  </div>
                  <Check size={16} className="shrink-0" />
                </button>
              )}

              {filteredBanks.length === 0 && !bankSearch.trim() && (
                <p className="text-center text-xs text-neutral-500 py-8">No banks found.</p>
              )}
            </div>

            {/* Bottom-Docked Search Bar */}
            <div className="p-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] bg-[#080b12] border-t border-white/10 shrink-0">
              <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400 pointer-events-none" />
                <input
                  ref={bankSearchInputRef}
                  type="text"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Search any Indian bank (SBI, HDFC, Paytm, Gramin...)"
                  className="w-full h-12 bg-[#111726] border border-white/15 focus:border-amber-500 rounded-xl pl-10 pr-10 text-sm font-semibold text-white placeholder:text-neutral-500 outline-none"
                />
                {bankSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setBankSearch('');
                      bankSearchInputRef.current?.focus();
                    }}
                    aria-label="Clear bank search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-neutral-400 hover:text-white"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Withdrawal 72-Hour Confirmation Popup */}
      {withdrawalSuccessInfo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => {
            setWithdrawalSuccessInfo(null);
            onPageChange(Page.WALLET);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#0d111a] border border-white/15 rounded-3xl p-6 text-center shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
              <CheckCircle2 size={32} />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-black uppercase tracking-tight text-white">
                Withdrawal Submitted
              </h3>
              <p className="text-2xl font-black text-amber-400 tabular-nums">
                ₹{withdrawalSuccessInfo.amount.toLocaleString()}
              </p>
              <p className="text-xs text-neutral-300 leading-relaxed pt-1">
                Your withdrawal request has been received and will arrive in your account within <span className="font-black text-white">72 hours</span>.
              </p>
            </div>

            <div className="bg-black/60 border border-white/10 rounded-2xl p-3.5 text-left space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                {withdrawalSuccessInfo.method === 'bank' ? 'Bank Account' : 'UPI ID'}
              </p>
              <p className="text-xs font-bold text-white break-all">
                {withdrawalSuccessInfo.destination}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setWithdrawalSuccessInfo(null);
                onPageChange(Page.WALLET);
              }}
              className="w-full min-h-[48px] bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg transition-all active:scale-[0.98]"
            >
              Done · View Wallet
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
