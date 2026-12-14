import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { useParams } from 'react-router-dom';
import { Page, StaffMember, User, Transaction, Wallet } from '../types';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  doc,
  onSnapshot,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
  setDoc,
  serverTimestamp,
  writeBatch,
  runTransaction,
  increment,
} from 'firebase/firestore';
import {
  ChevronLeft,
  Shield,
  ShieldAlert,
  Wallet as WalletIcon,
  Trophy,
  History,
  Plus,
  Minus,
  User as UserIcon,
  Mail,
  Phone,
  Landmark,
  Smartphone,
  Copy,
  Check,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { notifyWithdrawalOutcome, notifyAdminWalletUpdate } from '../utils/notificationService';

interface AdminUserDetailProps {
  onPageChange: (page: Page, id?: string) => void;
  staffProfile?: StaffMember | null;
}

export default function AdminUserDetail({ onPageChange, staffProfile }: AdminUserDetailProps) {
  const { id: userId } = useParams();
  const uid = auth.currentUser?.uid;
  const email = (auth.currentUser?.email || '').toLowerCase();
  const isOwnerAdmin = uid === 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1' || email === 'akashrana1736@gmail.com';
  const canManageUsers = isOwnerAdmin || Boolean(staffProfile?.isActive && staffProfile?.permissions?.manageUsers);
  const canManageWithdrawals = isOwnerAdmin || Boolean(staffProfile?.isActive && staffProfile?.permissions?.manageWithdrawals);
  const backTargetPage = isOwnerAdmin ? Page.ADMIN : Page.STAFF;
  const [userData, setUserData] = useState<User | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [joinedMatches, setJoinedMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [balanceModal, setBalanceModal] = useState<{ open: boolean; type: 'add' | 'deduct'; walletType: keyof Wallet } | null>(null);

  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [updatingBalance, setUpdatingBalance] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [ipSlotNote, setIpSlotNote] = useState('');
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;

    const unsubscribeUser = onSnapshot(
      doc(db, 'users', userId),
      (docSnap) => {
        if (docSnap.exists()) {
          setUserData({ id: docSnap.id, ...docSnap.data() } as User);
        } else {
          setUserData(null);
        }
        setLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${userId}`);
        setLoading(false);
      }
    );

    const qTransactions = query(
      collection(db, 'transactions'),
      where('userId', '==', userId),
      limit(50)
    );

    const unsubscribeTransactions = onSnapshot(
      qTransactions,
      (snapshot) => {
        const toMillis = (ts: any) => (ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0);
        const txs = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as Transaction))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
          .slice(0, 30);
        setTransactions(txs);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'transactions')
    );

    const fetchMatches = async () => {
      try {
        const qReg = query(collection(db, 'registrations'), where('userId', '==', userId));
        const regSnap = await getDocs(qReg);
        const matchIds = regSnap.docs.map((d) => d.data().tournamentId).filter(Boolean);

        if (matchIds.length > 0) {
          const qMatches = query(collection(db, 'matches'), where('__name__', 'in', matchIds.slice(0, 30)));
          const matchSnap = await getDocs(qMatches);
          setJoinedMatches(matchSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
      } catch (error) {
        console.error('Error fetching matches:', error);
      }
    };

    fetchMatches();

    return () => {
      unsubscribeUser();
      unsubscribeTransactions();
    };
  }, [userId]);

  const handleCopy = async (val: string, key: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors on restricted WebViews
    }
  };

  const handleToggleBan = () => {
    if (!userData || !userId) return;
    const newBanStatus = !userData.isBanned;
    setConfirmAction({
      title: newBanStatus ? 'Block User?' : 'Unlock User?',
      message: `Are you sure you want to ${newBanStatus ? 'BLOCK' : 'UNLOCK'} this user?`,
      confirmLabel: newBanStatus ? 'Block User' : 'Unlock User',
      danger: newBanStatus,
      onConfirm: async () => {
        try {
          await updateDoc(doc(db, 'users', userId), {
            isBanned: newBanStatus,
          });
          setActionFeedback({
            type: 'success',
            text: `User account ${newBanStatus ? 'blocked' : 'unlocked'}.`,
          });
        } catch (error: any) {
          setActionFeedback({ type: 'error', text: error?.message || 'Failed to update status.' });
          handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
        }
      },
    });
  };

  const handleToggleLeaderboardVisibility = async () => {
    if (!userData || !userId) return;
    const nextHidden = !userData.hideFromLeaderboard;
    try {
      await updateDoc(doc(db, 'users', userId), {
        hideFromLeaderboard: nextHidden,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    }
  };

  const handleDeleteUser = () => {
    if (!userData || !userId || !isOwnerAdmin) return;
    if (userId === auth.currentUser?.uid || userData.isAdmin) {
      setActionFeedback({ type: 'error', text: 'Admin accounts cannot be deleted.' });
      return;
    }
    setConfirmAction({
      title: 'Delete User Permanently?',
      message: `Delete user "${userData.username}" (${userData.email}) permanently?`,
      confirmLabel: 'Delete User',
      danger: true,
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await deleteDoc(doc(db, 'users', userId));
          onPageChange(backTargetPage);
        } catch (error: any) {
          setActionFeedback({ type: 'error', text: error?.message || 'Failed to delete user.' });
          handleFirestoreError(error, OperationType.DELETE, `users/${userId}`);
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const handleConfirmWithdrawal = (txItem: Transaction) => {
    if (!txItem.id || actionBusy) return;
    setConfirmAction({
      title: 'Confirm Payout?',
      message: `Confirm payout of ₹${txItem.amount} has been sent to ${userData?.username}?`,
      confirmLabel: 'Confirm Payout',
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await updateDoc(doc(db, 'transactions', txItem.id!), {
            status: 'completed',
            adminNote: 'Confirmed by Admin',
          });
          if (userId || txItem.userId) {
            void notifyWithdrawalOutcome({
              userId: userId || txItem.userId,
              amount: Number(txItem.amount || 0),
              status: 'completed',
              destination: txItem.payoutDetails?.upiId || txItem.payoutDetails?.bankName,
            });
          }
          setActionFeedback({
            type: 'success',
            text: `Payout of ₹${txItem.amount} confirmed.`,
          });
        } catch (err: any) {
          setActionFeedback({ type: 'error', text: err?.message || 'Failed to confirm withdrawal.' });
          handleFirestoreError(err, OperationType.UPDATE, `transactions/${txItem.id}`);
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const handleRejectWithdrawal = (txItem: Transaction) => {
    if (!txItem.id || !userId || actionBusy) return;
    setConfirmAction({
      title: 'Reject & Refund Withdrawal?',
      message: `Reject withdrawal of ₹${txItem.amount} and refund back to ${userData?.username}'s winnings?`,
      confirmLabel: 'Reject & Refund',
      danger: true,
      onConfirm: async () => {
        setActionBusy(true);
        try {
          await runTransaction(db, async (tx) => {
            const txRef = doc(db, 'transactions', txItem.id!);
            const uRef = doc(db, 'users', userId);
            const txSnap = await tx.get(txRef);
            if (!txSnap.exists()) throw new Error('Transaction not found');
            if (txSnap.data().status !== 'pending') throw new Error('Withdrawal is no longer pending');

            tx.update(txRef, {
              status: 'failed',
              adminNote: 'Rejected & Refunded by Admin',
            });
            tx.update(uRef, {
              'wallet.winnings': increment(Number(txItem.amount || 0)),
            });

            const refundRef = doc(collection(db, 'transactions'));
            tx.set(refundRef, {
              userId,
              userName: userData?.username || 'Player',
              type: 'refund',
              amount: Number(txItem.amount || 0),
              status: 'completed',
              title: 'Withdrawal Rejected Refund',
              createdAt: serverTimestamp(),
            });
          });
          void notifyWithdrawalOutcome({
            userId,
            amount: Number(txItem.amount || 0),
            status: 'rejected',
          });
          setActionFeedback({
            type: 'success',
            text: `Withdrawal rejected and ₹${txItem.amount} refunded.`,
          });
        } catch (err: any) {
          setActionFeedback({ type: 'error', text: err?.message || 'Failed to reject withdrawal.' });
          handleFirestoreError(err, OperationType.UPDATE, `transactions/${txItem.id}`);
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const handleUpdateBalance = async () => {
    if (!userData || !userId || !balanceModal || !amount || updatingBalance) return;
    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setBalanceError('Enter a valid amount greater than 0.');
      return;
    }

    setUpdatingBalance(true);
    setBalanceError(null);
    try {
      const batch = writeBatch(db);
      const userRef = doc(db, 'users', userId);
      const currentVal = Number(userData.wallet?.[balanceModal.walletType] || 0);
      const newBalance = balanceModal.type === 'add' ? currentVal + numAmount : Math.max(0, currentVal - numAmount);

      if (!userData.wallet) {
        batch.update(userRef, {
          wallet: {
            deposit: 0,
            winnings: 0,
            bonus: 0,
            [balanceModal.walletType]: newBalance,
          },
        });
      } else {
        batch.update(userRef, {
          [`wallet.${balanceModal.walletType}`]: newBalance,
        });
      }

      const txRef = doc(collection(db, 'transactions'));
      batch.set(txRef, {
        userId,
        userName: userData.username,
        userEmail: userData.email,
        type: balanceModal.type === 'add' ? 'deposit' : 'withdraw',
        amount: numAmount,
        status: 'completed',
        title: reason || `Admin ${balanceModal.type} balance (${balanceModal.walletType})`,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      void notifyAdminWalletUpdate({
        userId,
        amount: numAmount,
        action: balanceModal.type === 'add' ? 'deposit' : 'withdrawal',
        walletType: balanceModal.walletType,
        reason: reason.trim() || undefined,
      });
      setBalanceModal(null);
      setAmount('');
      setReason('');
    } catch (error: any) {
      setBalanceError(error?.message || 'Failed to update balance. Check admin permissions.');
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    } finally {
      setUpdatingBalance(false);
    }
  };

  if (loading) {
    return (
      <div className="pt-24 flex flex-col items-center justify-center">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!canManageUsers && !canManageWithdrawals) {
    return (
      <div className="pt-24 px-4 text-center">
        <p className="text-neutral-400 text-sm">You do not have permission to view player management details.</p>
        <button
          onClick={() => onPageChange(staffProfile?.isActive ? Page.STAFF : Page.HOME)}
          className="mt-4 px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold"
        >
          Go Back
        </button>
      </div>
    );
  }

  if (!userData) {
    return (
      <div className="pt-24 px-4 text-center">
        <p className="text-neutral-500">User not found</p>
        <button onClick={() => onPageChange(backTargetPage)} className="mt-4 text-primary text-xs font-black uppercase">
          Go Back
        </button>
      </div>
    );
  }

  const isSelfOrAdmin = userId === auth.currentUser?.uid || Boolean(userData.isAdmin);
  const bankDetails = userData.savedBankDetails;
  const hasBank = Boolean(bankDetails?.accountNumber);
  const hasUpi = Boolean(userData.savedUpiId);

  return (
    <div className="pt-6 pb-24 px-4 max-w-lg mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => onPageChange(backTargetPage)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-neutral-900 rounded-xl text-neutral-400 hover:text-white transition-colors"
          >
            <ChevronLeft size={20} />
          </button>
          <div>
            <h1 className="text-xl font-black text-white italic">User Profile</h1>
            <p className="text-[10px] font-black uppercase tracking-widest text-neutral-500">
              {isOwnerAdmin ? 'Management Panel' : 'Staff Moderation'}
            </p>
          </div>
        </div>

        {isOwnerAdmin && !isSelfOrAdmin && (
          <button
            type="button"
            onClick={handleDeleteUser}
            disabled={actionBusy}
            className="min-h-[44px] px-3.5 rounded-xl bg-red-600/15 hover:bg-red-600/25 border border-red-500/35 text-red-400 text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Trash2 size={15} />
            <span>Delete User</span>
          </button>
        )}
      </div>

      {/* User Info Card */}
      <div className="bg-neutral-900/60 border border-neutral-800 rounded-3xl p-6 mb-6">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 bg-gradient-to-br from-primary/20 to-secondary/20 rounded-2xl flex items-center justify-center border border-white/5 shrink-0">
              <UserIcon size={28} className="text-white/60" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-black text-white italic truncate">{userData.username}</h2>
              <p className="text-[11px] text-neutral-500 font-mono truncate">ID: {userId}</p>
              {userData.isBanned && (
                <span className="inline-block mt-1.5 px-2 py-0.5 bg-red-500/10 text-red-400 text-[9px] font-black uppercase tracking-wider rounded border border-red-500/20">
                  Blocked
                </span>
              )}
            </div>
          </div>

          {canManageUsers && !isSelfOrAdmin && (
            <button
              onClick={handleToggleBan}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shrink-0 ${
                userData.isBanned
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25'
                  : 'bg-red-500/15 border-red-500/30 text-red-400 hover:bg-red-500/25'
              }`}
            >
              {userData.isBanned ? <Shield size={16} /> : <ShieldAlert size={16} />}
              <span>{userData.isBanned ? 'Unlock' : 'Block'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3">
          <div className="flex items-center gap-3 p-3 bg-white/5 rounded-2xl border border-white/5">
            <Mail size={16} className="text-neutral-500 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider">Email Address</p>
              <p className="text-sm font-medium text-white truncate">{userData.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3 bg-white/5 rounded-2xl border border-white/5">
            <Phone size={16} className="text-neutral-500 shrink-0" />
            <div>
              <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider">Phone Number</p>
              <p className="text-sm font-medium text-white">{userData.phone || 'Not provided'}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleLeaderboardVisibility}
            className="flex items-center justify-between p-3 bg-white/5 hover:bg-white/10 rounded-2xl border border-white/5 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              {userData.hideFromLeaderboard ? (
                <EyeOff size={16} className="text-amber-400 shrink-0" />
              ) : (
                <Eye size={16} className="text-emerald-400 shrink-0" />
              )}
              <div>
                <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider">Leaderboard / Ranks</p>
                <p className="text-xs font-bold text-white">
                  {userData.hideFromLeaderboard ? 'Hidden from Ranks' : 'Visible in Ranks'}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-black/40 text-neutral-300 border border-white/10">
              {userData.hideFromLeaderboard ? 'Show' : 'Hide'}
            </span>
          </button>

          {isOwnerAdmin && (
            <div className="flex items-center justify-between gap-2 p-3 bg-white/5 rounded-2xl border border-white/5">
              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider">Registration IP / Network</p>
                <p className="text-xs font-mono font-bold text-white truncate">
                  {userData.registrationIp || userData.lastIp || 'Not recorded yet'}
                </p>
                {ipSlotNote && (
                  <p className="text-[10px] text-emerald-400 font-semibold mt-0.5">{ipSlotNote}</p>
                )}
              </div>
              {userData.ipDocId && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={async () => {
                    if (!userData.ipDocId) return;
                    setActionBusy(true);
                    try {
                      await setDoc(
                        doc(db, 'ipLimits', userData.ipDocId),
                        {
                          extraSlotsApproved: increment(1),
                          pendingRequest: 'approved',
                          updatedAt: serverTimestamp(),
                        },
                        { merge: true }
                      );
                      setIpSlotNote('+1 extra account slot granted for this IP.');
                    } catch {
                      setIpSlotNote('Could not update IP limit.');
                    } finally {
                      setActionBusy(false);
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-300 text-[10px] font-black uppercase tracking-wider shrink-0"
                >
                  +1 IP Slot
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Saved Payout Details (Bank Card + UPI) */}
      <h3 className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-3 ml-2">
        Saved Payout Methods (Bank Card &amp; UPI)
      </h3>
      <div className="space-y-3 mb-7">
        <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 text-amber-400">
              <Landmark size={16} />
              <span className="text-xs font-black uppercase tracking-wider">Bank Card Details</span>
            </div>
            {hasBank && (
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    `${bankDetails!.accountHolder} | ${bankDetails!.bankName} | A/C: ${bankDetails!.accountNumber} | IFSC: ${bankDetails!.ifscCode}`,
                    'bank_all'
                  )
                }
                className="text-[10px] font-bold text-neutral-300 hover:text-white flex items-center gap-1 bg-white/5 px-2.5 py-1 rounded-lg"
              >
                {copiedKey === 'bank_all' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                Copy All
              </button>
            )}
          </div>

          {hasBank ? (
            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-white/5">
              <div>
                <p className="text-[9px] font-bold uppercase text-neutral-500">Account Holder</p>
                <p className="font-semibold text-white truncate">{bankDetails!.accountHolder}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase text-neutral-500">Bank Name</p>
                <p className="font-semibold text-white truncate">{bankDetails!.bankName}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase text-neutral-500">Account Number</p>
                <p className="font-mono font-bold text-amber-400 tabular-nums">{bankDetails!.accountNumber}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase text-neutral-500">IFSC Code</p>
                <p className="font-mono font-bold text-amber-400 uppercase">{bankDetails!.ifscCode}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-neutral-500">No bank card added by user yet.</p>
          )}
        </div>

        <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-white/5 rounded-xl text-emerald-400 shrink-0">
              <Smartphone size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider">Saved UPI ID</p>
              <p className="text-sm font-bold text-white truncate">
                {hasUpi ? userData.savedUpiId : 'No UPI ID added by user yet.'}
              </p>
            </div>
          </div>
          {hasUpi && (
            <button
              type="button"
              onClick={() => handleCopy(userData.savedUpiId!, 'upi')}
              className="min-h-[36px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-neutral-200 flex items-center gap-1.5 shrink-0"
            >
              {copiedKey === 'upi' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              Copy
            </button>
          )}
        </div>
      </div>

      {/* Wallet Breakdown */}
      <h3 className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-3 ml-2">Wallet Breakdown</h3>
      <div className="grid grid-cols-1 gap-3 mb-7">
        {(['deposit', 'winnings', 'bonus'] as (keyof Wallet)[]).map((type) => (
          <div key={type} className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-2.5 bg-white/5 rounded-xl text-neutral-400">
                <WalletIcon size={18} />
              </div>
              <div>
                <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider">{type}</p>
                <p className="text-base font-black text-white italic tabular-nums">₹{(userData.wallet?.[type] || 0).toLocaleString()}</p>
              </div>
            </div>
            {canManageUsers && !isSelfOrAdmin && (
              <div className="flex gap-2">
                <button
                  onClick={() => setBalanceModal({ open: true, type: 'deduct', walletType: type })}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-red-500/10 text-red-500 rounded-xl hover:bg-red-500/20 transition-colors"
                  title={`Deduct from ${type}`}
                >
                  <Minus size={18} />
                </button>
                <button
                  onClick={() => setBalanceModal({ open: true, type: 'add', walletType: type })}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-emerald-500/10 text-emerald-500 rounded-xl hover:bg-emerald-500/20 transition-colors"
                  title={`Add to ${type}`}
                >
                  <Plus size={18} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Stats & Matches */}
      <div className="grid grid-cols-2 gap-4 mb-7">
        <div className="bg-neutral-900 border border-neutral-800 rounded-3xl p-5">
          <Trophy size={20} className="text-amber-500 mb-3" />
          <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider mb-1">Matches Played</p>
          <p className="text-2xl font-black text-white italic tabular-nums">{userData.stats?.matchesPlayed || 0}</p>
        </div>
        <div className="bg-neutral-900 border border-neutral-800 rounded-3xl p-5">
          <History size={20} className="text-primary mb-3" />
          <p className="text-[9px] font-black uppercase text-neutral-500 tracking-wider mb-1">Recent Matches</p>
          <p className="text-2xl font-black text-white italic tabular-nums">{joinedMatches.length}</p>
        </div>
      </div>

      {/* Joined Matches List */}
      <h3 className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-3 ml-2">Recent Joined Matches</h3>
      <div className="space-y-3 mb-7">
        {joinedMatches.length > 0 ? (
          joinedMatches.map((match) => (
            <div key={match.id} className="bg-neutral-900/50 border border-neutral-800/50 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black text-primary uppercase italic mb-1">{match.section}</p>
                <h4 className="text-sm font-black text-white italic">{match.title}</h4>
                <p className="text-[10px] text-neutral-500">{match.time}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-black text-white italic tabular-nums">₹{match.entryFee}</p>
                <span className={`text-[8px] font-black uppercase tracking-widest ${match.status === 'completed' ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {match.status || 'Active'}
                </span>
              </div>
            </div>
          ))
        ) : (
          <div className="bg-neutral-900/50 border border-dashed border-neutral-800 rounded-2xl p-8 text-center">
            <p className="text-xs text-neutral-500">No matches joined yet</p>
          </div>
        )}
      </div>

      {/* Transactions History */}
      <h3 className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-3 ml-2">Transaction History</h3>
      <div className="space-y-3">
        {transactions.map((tx) => {
          const isCredit = tx.type === 'deposit' || tx.type === 'win' || tx.type === 'refund' || tx.type === 'gift_card' || tx.type === 'bonus' || tx.type === 'referral';
          const isPendingWithdraw = (tx.type === 'withdraw' || tx.type === 'withdrawal') && tx.status === 'pending';

          return (
            <div key={tx.id} className="bg-neutral-900/60 border border-neutral-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`p-2 rounded-xl shrink-0 ${isCredit ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500'}`}>
                    {isCredit ? <Plus size={14} /> : <Minus size={14} />}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-black text-white italic truncate">{tx.title || String(tx.type || 'transaction').toUpperCase()}</h4>
                    <p className="text-[9px] font-bold uppercase text-neutral-500 tracking-wider">
                      {tx.createdAt?.toDate ? tx.createdAt.toDate().toLocaleString() : 'Recent'}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className={`text-sm font-black italic tabular-nums ${isCredit ? 'text-emerald-500' : 'text-red-500'}`}>
                    {isCredit ? '+' : '-'}₹{tx.amount}
                  </p>
                  <p
                    className={`text-[9px] font-black uppercase tracking-wider ${
                      tx.status === 'completed' ? 'text-emerald-500' : tx.status === 'pending' ? 'text-amber-400' : 'text-red-400'
                    }`}
                  >
                    {tx.status}
                  </p>
                </div>
              </div>

              {tx.payoutDetails && (
                <div className="p-2.5 rounded-xl bg-black/50 border border-white/5 text-[11px] text-neutral-300 space-y-0.5">
                  {tx.payoutDetails.method === 'upi' ? (
                    <p>UPI ID: <span className="font-mono text-emerald-400">{tx.payoutDetails.upiId}</span></p>
                  ) : (
                    <>
                      <p>{tx.payoutDetails.accountHolder} · {tx.payoutDetails.bankName}</p>
                      <p className="font-mono text-amber-400">
                        A/C: {tx.payoutDetails.accountNumber} · IFSC: {tx.payoutDetails.ifscCode}
                      </p>
                    </>
                  )}
                </div>
              )}

              {isPendingWithdraw && (
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleConfirmWithdrawal(tx)}
                    disabled={actionBusy}
                    className="flex-1 min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 size={14} />
                    Confirm Payout
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRejectWithdrawal(tx)}
                    disabled={actionBusy}
                    className="flex-1 min-h-[38px] rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                  >
                    <XCircle size={14} />
                    Reject &amp; Refund
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Balance Modal */}
      {balanceModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setBalanceModal(null)}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="relative w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-[2.5rem] p-8 shadow-2xl"
          >
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-6 border ${
                balanceModal.type === 'add' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500' : 'bg-red-500/10 border-red-500/20 text-red-500'
              }`}
            >
              {balanceModal.type === 'add' ? <Plus size={32} /> : <Minus size={32} />}
            </div>

            <h2 className="text-2xl font-black text-white italic mb-2">{balanceModal.type === 'add' ? 'Add' : 'Deduct'} Balance</h2>
            <p className="text-xs text-neutral-500 font-medium mb-8">
              Adjusting <span className="text-white font-black uppercase italic">{balanceModal.walletType}</span> for {userData.username}
            </p>

            <div className="space-y-4 mb-8">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 ml-1">Amount (₹)</label>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-2xl px-5 py-3.5 text-white font-medium placeholder:text-neutral-700 focus:outline-none focus:border-primary/50 transition-colors"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 ml-1">Reason (Optional)</label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Winning Prize"
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-2xl px-5 py-3.5 text-white font-medium placeholder:text-neutral-700 focus:outline-none focus:border-primary/50 transition-colors"
                />
              </div>
            </div>

            {balanceError && (
              <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-medium">
                {balanceError}
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setBalanceModal(null);
                  setBalanceError(null);
                }}
                disabled={updatingBalance}
                className="flex-1 px-4 py-4 bg-neutral-800 text-white text-xs font-black uppercase tracking-widest rounded-2xl hover:bg-neutral-700 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleUpdateBalance}
                disabled={!amount || updatingBalance}
                className={`flex-1 px-4 py-4 text-white text-xs font-black uppercase tracking-widest rounded-2xl transition-all disabled:opacity-50 ${
                  balanceModal.type === 'add' ? 'bg-emerald-600 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.4)]' : 'bg-red-600 shadow-[0_8px_20px_-6px_rgba(220,38,38,0.4)]'
                }`}
              >
                {updatingBalance ? 'Saving...' : 'Confirm'}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {actionFeedback && (
        <div className="fixed top-4 left-4 right-4 z-[90] max-w-md mx-auto">
          <div
            className={`p-3.5 rounded-2xl border shadow-2xl text-xs font-bold flex items-center justify-between gap-2 ${
              actionFeedback.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                : 'bg-red-950/95 border-red-500/40 text-red-200'
            }`}
          >
            <span>{actionFeedback.text}</span>
            <button type="button" onClick={() => setActionFeedback(null)} className="px-1.5 font-bold">&times;</button>
          </div>
        </div>
      )}

      {confirmAction && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[85] flex items-center justify-center p-5">
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-full max-w-xs bg-neutral-900 border border-neutral-800 rounded-3xl p-6 shadow-2xl text-center space-y-4"
          >
            <h3 className="text-base font-black uppercase text-white">{confirmAction.title}</h3>
            <p className="text-xs text-neutral-300 leading-relaxed">{confirmAction.message}</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={actionBusy}
                className="py-3 bg-neutral-800 text-neutral-300 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cb = confirmAction.onConfirm;
                  setConfirmAction(null);
                  await cb();
                }}
                disabled={actionBusy}
                className={`py-3 rounded-xl text-xs font-black uppercase text-white ${
                  confirmAction.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
