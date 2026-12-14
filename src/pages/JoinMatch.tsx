import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useParams } from 'react-router-dom';
import { ChevronLeft, User as UserIcon, Check, Loader2, X, AlertCircle, CheckCircle2, Lock, Users } from 'lucide-react';
import { Page, User as UserType, Tournament } from '../types';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { 
  collection, 
  doc, 
  serverTimestamp,
  onSnapshot,
  arrayUnion,
  increment,
  updateDoc,
  runTransaction
} from 'firebase/firestore';
import AppCurrencyBadge from '../components/AppCurrencyBadge';
import { formatBalanceNumber } from '../utils/formatBalance';
import { notifyMatchJoined } from '../utils/notificationService';

interface JoinMatchProps {
  user: UserType;
  onPageChange: (page: Page, id?: string) => void;
  joinedMatchIds: string[];
  onJoinSuccess: (matchId: string) => void;
}

// 3D Wallet Illustration Component
function WalletIllustration() {
  return (
    <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 drop-shadow-xl">
      <svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
        {/* Money Bills poking out */}
        <g transform="translate(18, 8) rotate(-12)">
          <rect x="0" y="0" width="34" height="24" rx="3" fill="#22c55e" stroke="#15803d" strokeWidth="1.5" />
          <circle cx="17" cy="12" r="4" fill="#86efac" />
          <line x1="4" y1="4" x2="30" y2="4" stroke="#86efac" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        <g transform="translate(32, 10) rotate(8)">
          <rect x="0" y="0" width="34" height="24" rx="3" fill="#4ade80" stroke="#16a34a" strokeWidth="1.5" />
          <circle cx="17" cy="12" r="4" fill="#bbf7d0" />
        </g>

        {/* Wallet Back */}
        <rect x="12" y="24" width="76" height="56" rx="14" fill="#c25e00" />
        
        {/* Wallet Body Main */}
        <rect x="10" y="28" width="78" height="54" rx="12" fill="url(#walletGrad)" stroke="#7c2d12" strokeWidth="1.5" />
        
        {/* Flap Stitching */}
        <path d="M16 38 H82" stroke="#7c2d12" strokeWidth="1" strokeDasharray="3 2" opacity="0.6" />
        
        {/* Front Flap Clasp */}
        <path d="M56 46 H88 V66 H56 C50 66 50 46 56 46 Z" fill="#b45309" stroke="#78350f" strokeWidth="1.2" />
        <circle cx="78" cy="56" r="4" fill="#fbbf24" stroke="#78350f" strokeWidth="1" />
        <circle cx="78" cy="56" r="1.5" fill="#d97706" />

        <defs>
          <linearGradient id="walletGrad" x1="10" y1="28" x2="88" y2="82" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f59e0b" />
            <stop offset="1" stopColor="#d97706" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}

export default function JoinMatch({ user, onPageChange, joinedMatchIds, onJoinSuccess }: JoinMatchProps) {
  const { id: matchId } = useParams();
  const isJoined = matchId ? joinedMatchIds.includes(matchId) : false;

  // Flow steps: 'select_position' | 'summary' | 'success'
  const [currentStep, setCurrentStep] = useState<'select_position' | 'summary' | 'success'>('select_position');
  
  // State for positions & IGN
  const [selectedSlots, setSelectedSlots] = useState<number[]>([]);
  const [inGameName, setInGameName] = useState('');
  const [ignModalOpen, setIgnModalOpen] = useState(false);
  const [ignModalError, setIgnModalError] = useState<string | null>(null);
  const [tempIgn, setTempIgn] = useState('');
  const [activeEditingSlotIndex, setActiveEditingSlotIndex] = useState<number>(0);
  const [teammateIGNs, setTeammateIGNs] = useState<string[]>(['', '', '']); // For multi-slot/teammates

  const [loading, setLoading] = useState(false);
  const [matchData, setMatchData] = useState<Tournament | null>(null);
  const [takenSlots, setTakenSlots] = useState<number[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [allowTeamBooking, setAllowTeamBooking] = useState(false);
  const submittingRef = useRef(false);

  // Determine game key for IGN retrieval
  const getGameKey = (gameId?: string, section?: string) => {
    const g = (gameId || '').toLowerCase();
    const s = (section || '').toLowerCase();
    if (g.includes('freefire') || s.includes('battle royale') || s.includes('clash squad') || s.includes('lone wolf')) {
      return 'freefire';
    }
    if (g.includes('cod') || g.includes('call of duty')) {
      return 'codm';
    }
    if (g.includes('bgmi') || g.includes('pubg')) {
      return 'bgmi';
    }
    return g || 'freefire';
  };

  // Real-time listener for current match
  useEffect(() => {
    if (!matchId) return;

    const unsubscribe = onSnapshot(doc(db, 'matches', matchId), (doc) => {
      if (doc.exists()) {
        const data = doc.data() as Tournament;
        setMatchData({ id: doc.id, ...data });
        if (data.players) {
          setTakenSlots((data.players as any[]).map((p: any) => p.slot));
        }
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `matches/${matchId}`);
    });

    return () => unsubscribe();
  }, [matchId]);

  // Autofill Game-Specific IGN from Profile
  useEffect(() => {
    if (matchData && user) {
      const gameKey = getGameKey(matchData.gameId, matchData.section);
      const savedGameIGN = user.gameIGNs?.[gameKey] || user.gameIGNs?.[matchData.gameId] || user.ign || (user as any)[`${gameKey}IGN`];
      
      if (savedGameIGN && !inGameName) {
        setInGameName(savedGameIGN);
      }
    }
  }, [matchData, user]);

  const currentUid = auth.currentUser?.uid || user?.id;
  const myJoinedEntries = ((matchData?.players as any[]) || []).filter((p: any) => p.userId === currentUid);
  const isUserJoined = myJoinedEntries.length > 0 || isJoined;
  const isMatchCancelled = matchData?.status === 'cancelled';
  const isMatchClosed = matchData?.status === 'ongoing' || matchData?.status === 'completed' || isMatchCancelled;

  const totalSlots = matchData?.totalSlots || matchData?.maxPlayers || 48;
  const maxTeamSlots = matchData?.mode === 'Duo' ? 2 : matchData?.mode === 'Squad' ? 4 : 1;

  // Toggle position selection in Step 1
  // Default: single-slot selection (re-tapping another slot swaps instead of accumulating multiple slots)
  const toggleSlot = (slotId: number) => {
    if (takenSlots.includes(slotId) || isUserJoined || isMatchClosed || submittingRef.current) return;

    if (allowTeamBooking && maxTeamSlots > 1) {
      if (selectedSlots.includes(slotId)) {
        setSelectedSlots(selectedSlots.filter(id => id !== slotId));
      } else if (selectedSlots.length < maxTeamSlots) {
        setSelectedSlots([...selectedSlots, slotId].sort((a, b) => a - b));
      } else {
        // Replace oldest extra selection rather than exceeding team size
        setSelectedSlots([...selectedSlots.slice(1), slotId].sort((a, b) => a - b));
      }
      return;
    }

    // Strict single-slot mode: tapping a slot swaps to that 1 slot; tapping the same slot deselects it
    if (selectedSlots.includes(slotId) && selectedSlots.length === 1) {
      setSelectedSlots([]);
    } else {
      setSelectedSlots([slotId]);
    }
  };

  // Proceed from Step 1 to Step 2
  const handleProceedToSummary = () => {
    if (selectedSlots.length === 0) return;
    
    // If user doesn't have an IGN yet, we can open the summary with "ADD IGN" button or open the modal directly
    setCurrentStep('summary');
  };

  // Open IGN Modal
  const openIgnModal = (slotIndex: number = 0) => {
    setActiveEditingSlotIndex(slotIndex);
    if (slotIndex === 0) {
      setTempIgn(inGameName || '');
    } else {
      setTempIgn(teammateIGNs[slotIndex - 1] || '');
    }
    setIgnModalError(null);
    setIgnModalOpen(true);
  };

  // Save IGN from Modal
  const handleSaveIgnModal = async () => {
    const trimmed = tempIgn.trim();
    if (!trimmed) {
      setIgnModalError('Please enter a valid in-game name.');
      return;
    }
    setIgnModalError(null);

    if (activeEditingSlotIndex === 0) {
      setInGameName(trimmed);
      // Persist to user profile in Firestore
      if (auth.currentUser) {
        try {
          const gameKey = getGameKey(matchData?.gameId, matchData?.section);
          await updateDoc(doc(db, 'users', auth.currentUser.uid), {
            [`gameIGNs.${gameKey}`]: trimmed,
            ign: trimmed
          });
        } catch (e) {
          console.warn('Could not auto-save IGN to profile:', e);
        }
      }
    } else {
      const updated = [...teammateIGNs];
      updated[activeEditingSlotIndex - 1] = trimmed;
      setTeammateIGNs(updated);
    }

    setIgnModalOpen(false);
  };

  // Final Join Action in Step 4
  const handleFinalJoin = async () => {
    if (submittingRef.current || loading) return;
    if (selectedSlots.length === 0 || !matchId || !auth.currentUser) return;
    if (isUserJoined) {
      setErrorMessage('You have already joined this match.');
      return;
    }
    if (isMatchClosed) {
      setErrorMessage(
        isMatchCancelled
          ? 'This match was cancelled by Admin.'
          : 'Registration is closed for this match.'
      );
      return;
    }

    // Check if main IGN is provided
    if (!inGameName) {
      openIgnModal(0);
      return;
    }

    // Check teammate IGNs if multiple slots
    if (selectedSlots.length > 1) {
      for (let i = 0; i < selectedSlots.length - 1; i++) {
        if (!teammateIGNs[i]) {
          openIgnModal(i + 1);
          return;
        }
      }
    }

    submittingRef.current = true;
    setLoading(true);
    setErrorMessage(null);

    try {
      const userRef = doc(db, 'users', auth.currentUser.uid);
      const matchRef = doc(db, 'matches', matchId);
      const regId = `${matchId}_${auth.currentUser.uid}`;
      const regRef = doc(db, 'registrations', regId);

      const entryFeePerSlot = matchData?.entryFee || 0;
      const totalFee = entryFeePerSlot * selectedSlots.length;

      await runTransaction(db, async (transaction) => {
        const userDoc = await transaction.get(userRef);
        const matchDoc = await transaction.get(matchRef);

        if (!userDoc.exists()) throw new Error('User profile not found. Please log in again.');
        if (!matchDoc.exists()) throw new Error('Match not found.');

        const userData = userDoc.data() as UserType;
        const tournamentData = matchDoc.data() as Tournament;

        if (tournamentData.status === 'cancelled' || tournamentData.status === 'ongoing' || tournamentData.status === 'completed') {
          throw new Error(
            tournamentData.status === 'cancelled'
              ? 'This match has been cancelled by Admin.'
              : 'Match registration is closed.'
          );
        }

        if ((tournamentData.players as any[])?.some((p: any) => p.userId === auth.currentUser?.uid)) {
          throw new Error('You have already joined this match.');
        }

        const deposit = userData.wallet?.deposit || 0;
        const winnings = userData.wallet?.winnings || 0;
        const bonus = userData.wallet?.bonus || 0;
        const totalPayable = deposit + winnings + bonus;

        if (totalPayable < totalFee) {
          throw new Error('NOT_ENOUGH_BALANCE');
        }

        const updatedPlayers = (tournamentData.players as any[]) || [];
        // Check if any of the selected slots are taken
        for (const slotId of selectedSlots) {
          if (updatedPlayers.some((p: any) => p.slot === slotId)) {
            throw new Error(`Position ${slotId} was just taken. Please choose another position.`);
          }
        }

        if (updatedPlayers.length + selectedSlots.length > (tournamentData.totalSlots || tournamentData.maxPlayers || 48)) {
          throw new Error('Match does not have enough slots left.');
        }

        // Deduction Logic: Bonus -> Deposit -> Winnings
        let remaining = totalFee;
        let newBonus = bonus;
        let newDeposit = deposit;
        let newWinnings = winnings;

        // 1. Use Bonus first
        if (newBonus >= remaining) {
          newBonus -= remaining;
          remaining = 0;
        } else {
          remaining -= newBonus;
          newBonus = 0;
        }

        // 2. Use Deposit next
        if (remaining > 0) {
          if (newDeposit >= remaining) {
            newDeposit -= remaining;
            remaining = 0;
          } else {
            remaining -= newDeposit;
            newDeposit = 0;
          }
        }

        // 3. Use Winnings last
        if (remaining > 0) {
          newWinnings = Math.max(0, newWinnings - remaining);
          remaining = 0;
        }

        transaction.update(userRef, {
          "wallet.deposit": newDeposit,
          "wallet.winnings": newWinnings,
          "wallet.bonus": newBonus
        });

        // Prepare team members array
        const teamMembers = [
          { name: inGameName, isOwner: true }
        ];
        for (let i = 0; i < selectedSlots.length - 1; i++) {
          teamMembers.push({ name: teammateIGNs[i], isOwner: false } as any);
        }

        // Prepare match players to add
        const resolvedUsername = userData.username || user.username || 'Player';
        const playersToAdd = selectedSlots.map((slot, index) => ({
          userId: auth.currentUser!.uid,
          username: resolvedUsername,
          ign: (index === 0 ? inGameName : teammateIGNs[index - 1]) || inGameName || 'Player',
          slot: slot
        }));

        // Update Match
        transaction.update(matchRef, {
          players: arrayUnion(...playersToAdd),
          playersCount: increment(selectedSlots.length)
        });

        // Create registration
        transaction.set(regRef, {
          tournamentId: matchId,
          userId: auth.currentUser!.uid,
          ign: inGameName,
          slots: selectedSlots,
          teamMembers: teamMembers,
          totalSlotsBooked: selectedSlots.length,
          joinedAt: serverTimestamp(),
          gameId: tournamentData.gameId || 'freefire',
          status: 'active'
        });

        // Add transaction log
        if (totalFee > 0) {
          const transRef = doc(collection(db, 'transactions'));
          transaction.set(transRef, {
            userId: auth.currentUser!.uid,
            type: 'entry',
            amount: totalFee,
            matchId: matchId,
            status: 'completed',
            title: `JOINED MATCH: ${tournamentData.title || tournamentData.displayId || '#000'} (${selectedSlots.length} Slots)`,
            createdAt: serverTimestamp()
          });
        }
      });

      void notifyMatchJoined({
        userId: auth.currentUser.uid,
        matchId,
        matchTitle: matchData?.title || `Match #${matchData?.displayId || ''}`,
        slots: selectedSlots,
        entryFeePaid: totalFee,
      });

      onJoinSuccess(matchId);
      setCurrentStep('success');
    } catch (error: any) {
      console.error('Registration failed:', error);
      const errorMsg = error.message || '';
      if (errorMsg === 'NOT_ENOUGH_BALANCE' || errorMsg.includes('Insufficient') || errorMsg.includes('balance')) {
        setErrorMessage('Insufficient wallet balance. Please recharge your wallet.');
        setTimeout(() => {
          onPageChange(Page.WALLET);
        }, 1500);
      } else {
        setErrorMessage(error instanceof Error ? error.message : 'Failed to join match');
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  if (!matchData) {
    return (
      <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#070e20] flex flex-col items-center justify-center text-white">
        <Loader2 size={32} className="text-cyan-400 animate-spin mb-4" />
        <p className="text-xs font-black uppercase tracking-widest text-neutral-300">Loading Contest Positions...</p>
      </div>
    );
  }

  // Display calculations
  const entryFeePerSlot = matchData.entryFee !== undefined && matchData.entryFee !== null ? matchData.entryFee : 5;
  const totalAmount = entryFeePerSlot * Math.max(1, selectedSlots.length);
  const userBalance = ((user.wallet?.deposit || 0) + (user.wallet?.winnings || 0) + (user.wallet?.bonus || 0));
  const teamLabel = matchData.mode ? `${matchData.mode} Match` : 'Solo Match';

  // ==========================================
  // STEP 5: SUCCESS SCREEN
  // ==========================================
  if (currentStep === 'success') {
    const confirmedSlots = myJoinedEntries.length > 0
      ? myJoinedEntries.map((p: any) => p.slot).filter(Boolean)
      : selectedSlots;
    return (
      <div className="min-h-screen bg-[#070e20] text-white flex flex-col justify-between p-6 max-w-lg mx-auto select-none">
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <motion.div
            initial={{ scale: 0, rotate: -35 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', damping: 14, stiffness: 180 }}
            className="w-24 h-24 rounded-full bg-gradient-to-tr from-[#2da380] to-[#45c4a0] flex items-center justify-center text-white shadow-2xl shadow-emerald-500/35 mb-6 border border-emerald-300/40"
          >
            <Check size={48} className="stroke-[3.5]" />
          </motion.div>

          <p className="text-[11px] font-black uppercase tracking-widest text-emerald-400 mb-1.5">
            Registration Confirmed
          </p>
          <h2 className="text-xl font-black uppercase tracking-tight text-white px-4 max-w-xs leading-tight mb-1.5">
            {matchData.title || 'Match Joined'}
          </h2>
          <p className="text-xs text-neutral-300 font-medium mb-6">
            Your slot is locked and confirmed for this contest.
          </p>

          <div className="w-full max-w-sm bg-[#0a1835] border border-white/10 rounded-2xl p-4 text-left space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-white/5 pb-2">
              <span className="text-neutral-400 font-bold text-[11px] uppercase">Booked Position</span>
              <span className="font-black text-emerald-400 tabular-nums">
                Slot #{confirmedSlots.join(', #')}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-white/5 pb-2">
              <span className="text-neutral-400 font-bold text-[11px] uppercase">In-Game Name</span>
              <span className="font-extrabold text-cyan-300 truncate max-w-[160px]">{inGameName || myJoinedEntries[0]?.ign}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-neutral-400 font-bold text-[11px] uppercase">Entry Fee Paid</span>
              <span className="font-black text-amber-300 tabular-nums">₹{totalAmount}</span>
            </div>
          </div>
        </div>

        <div className="w-full pt-6 space-y-2.5">
          <button
            onClick={() => onPageChange(Page.MATCH_DETAILS, matchId)}
            className="w-full py-4 bg-[#45c4a0] hover:bg-[#3db392] text-white rounded-xl text-sm font-black tracking-wider uppercase shadow-lg shadow-emerald-500/25 active:scale-98 transition-all"
          >
            View Match &amp; Room Details
          </button>
          <button
            onClick={() => onPageChange(Page.HOME)}
            className="w-full py-3.5 bg-[#0a1835] hover:bg-[#10234b] border border-white/10 text-neutral-200 rounded-xl text-xs font-black tracking-wider uppercase transition-all"
          >
            Go to Home
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // LOCKED VIEW: ALREADY JOINED OR CLOSED MATCH
  // ==========================================
  if (isUserJoined) {
    return (
      <div className="min-h-screen bg-[#070e20] text-white flex flex-col justify-between max-w-lg mx-auto select-none">
        <header className="sticky top-0 z-40 bg-[#0a1835] border-b border-[#142850] px-4 py-3.5 flex items-center">
          <button
            onClick={() => onPageChange(Page.MATCH_DETAILS, matchId)}
            className="p-1 -ml-1 text-white hover:text-cyan-400 active:scale-95 transition-transform min-w-[44px] min-h-[44px] flex items-center justify-center"
            aria-label="Back to match details"
          >
            <ChevronLeft size={26} className="stroke-[2.5]" />
          </button>
          <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-white flex-1 text-center pr-10 truncate">
            {matchData.title || 'Contest Slot'}
          </h1>
        </header>

        <div className="p-5 flex-1 flex flex-col items-center justify-center text-center">
          <div className="w-20 h-20 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center mb-5 shadow-lg">
            <CheckCircle2 size={38} />
          </div>
          <h2 className="text-lg font-black uppercase tracking-tight text-white mb-1.5">
            Already Joined
          </h2>
          <p className="text-xs text-neutral-400 max-w-xs mb-6 leading-relaxed">
            Your position in this match is already locked. Re-joining or selecting additional slots is disabled to prevent double charges.
          </p>

          <div className="w-full max-w-sm bg-[#0a1835] border border-white/10 rounded-2xl p-4 text-left space-y-3 text-xs mb-6">
            <div className="flex items-center justify-between border-b border-white/5 pb-2.5">
              <span className="text-neutral-400 font-bold uppercase text-[11px]">Booked Slot</span>
              <span className="font-black text-emerald-400 tabular-nums">
                #{myJoinedEntries.map((p: any) => p.slot).filter(Boolean).join(', #') || 'Confirmed'}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-white/5 pb-2.5">
              <span className="text-neutral-400 font-bold uppercase text-[11px]">Registered IGN</span>
              <span className="font-extrabold text-white truncate max-w-[170px]">
                {myJoinedEntries.map((p: any) => p.ign).filter(Boolean).join(', ') || user.ign || user.username}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-neutral-400 font-bold uppercase text-[11px]">Match Status</span>
              <span className="font-black uppercase text-amber-300">
                {matchData.status || 'upcoming'}
              </span>
            </div>
          </div>

          <div className="w-full max-w-sm space-y-2.5">
            <button
              onClick={() => onPageChange(Page.MATCH_DETAILS, matchId)}
              className="w-full min-h-[48px] py-3.5 bg-[#45c4a0] hover:bg-[#3db392] text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/20"
            >
              View Room &amp; Contest Details
            </button>
            <button
              onClick={() => onPageChange(Page.TOURNAMENTS, matchData.gameId)}
              className="w-full min-h-[48px] py-3.5 bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 rounded-xl font-black text-xs uppercase tracking-wider"
            >
              Back to Contests
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isMatchClosed) {
    return (
      <div className="min-h-screen bg-[#070e20] text-white flex flex-col justify-between max-w-lg mx-auto select-none">
        <header className="sticky top-0 z-40 bg-[#0a1835] border-b border-[#142850] px-4 py-3.5 flex items-center">
          <button
            onClick={() => onPageChange(Page.TOURNAMENTS, matchData.gameId)}
            className="p-1 -ml-1 text-white hover:text-cyan-400 active:scale-95 transition-transform min-w-[44px] min-h-[44px] flex items-center justify-center"
            aria-label="Back to tournaments"
          >
            <ChevronLeft size={26} className="stroke-[2.5]" />
          </button>
          <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-white flex-1 text-center pr-10 truncate">
            {matchData.title || 'Contest Locked'}
          </h1>
        </header>

        <div className="p-6 flex-1 flex flex-col items-center justify-center text-center">
          <div className={`w-20 h-20 rounded-2xl flex items-center justify-center mb-5 border ${
            isMatchCancelled
              ? 'bg-red-500/15 border-red-500/35 text-red-400'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-400'
          }`}>
            <Lock size={34} />
          </div>
          <h2 className="text-lg font-black uppercase tracking-tight text-white mb-2">
            {isMatchCancelled
              ? 'Match Cancelled'
              : matchData.status === 'ongoing'
              ? 'Match Already Started'
              : 'Match Completed'}
          </h2>
          <p className="text-xs text-neutral-400 max-w-xs mb-6 leading-relaxed">
            {isMatchCancelled
              ? 'This match was cancelled by Admin. All entry fees have been refunded.'
              : 'Slot registration is closed for this contest.'}
          </p>
          <button
            onClick={() => onPageChange(Page.TOURNAMENTS, matchData.gameId)}
            className="w-full max-w-xs min-h-[48px] py-3.5 bg-[#45c4a0] hover:bg-[#3db392] text-white rounded-xl font-black text-xs uppercase tracking-wider"
          >
            Back to Contests
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // STEP 2 & 4: JOINING MATCH SUMMARY SCREEN
  // ==========================================
  if (currentStep === 'summary') {
    return (
      <div className="min-h-screen bg-[#197843] text-white flex flex-col justify-between max-w-lg mx-auto select-none">
        {/* Header */}
        <header className="sticky top-0 z-40 bg-[#0a1835] border-b border-[#142850] px-4 py-3.5 flex items-center">
          <button
            onClick={() => setCurrentStep('select_position')}
            className="p-1 -ml-1 text-white hover:text-cyan-400 active:scale-95 transition-transform"
            aria-label="Back to positions"
          >
            <ChevronLeft size={26} className="stroke-[2.5]" />
          </button>
          <h1 className="text-base font-black uppercase tracking-tight text-white flex-1 text-center pr-6">
            JOINING MATCH
          </h1>
        </header>

        {/* Content Body */}
        <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
          <div>
            {/* Top Wallet Card Summary */}
            <div className="flex items-center gap-3 sm:gap-4 mb-6 pt-2">
              <WalletIllustration />
              <div className="flex-1 space-y-1.5 text-xs sm:text-[13px]">
                <div className="flex items-center justify-between text-white font-bold">
                  <span className="opacity-90">CURRENT BALANCE:</span>
                  <span className="text-sm font-black inline-flex items-center gap-1 tabular-nums">
                    <AppCurrencyBadge size={14} />
                    {formatBalanceNumber(userBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-white font-bold">
                  <span className="opacity-90">PER SLOT ENTRY FEE:</span>
                  <span className="text-sm font-black inline-flex items-center gap-1 tabular-nums">
                    <AppCurrencyBadge size={14} />
                    {formatBalanceNumber(entryFeePerSlot)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-white font-bold">
                  <span className="opacity-90">SELECTED SLOTS:</span>
                  <span className="text-sm font-black">{selectedSlots.length}</span>
                </div>
                <div className="flex items-center justify-between font-black pt-1 border-t border-white/20">
                  <span className="text-white">TOTAL AMOUNT:</span>
                  <span className="text-base font-black text-amber-300 inline-flex items-center gap-1 tabular-nums">
                    <AppCurrencyBadge size={15} />
                    {formatBalanceNumber(totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Error Alert if any */}
            {errorMessage && (
              <div className="mb-4 p-3 bg-red-600/90 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg">
                <AlertCircle size={16} className="shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Selected Position Table Card */}
            <div className="bg-white text-neutral-900 rounded-2xl overflow-hidden shadow-2xl mb-4">
              {/* Purple Top Banner */}
              <div className="bg-[#6320ee] text-white text-center py-2.5 px-4 font-black text-xs uppercase tracking-wider">
                SELECTED POSITION TABLE
              </div>

              {/* Table Column Headers */}
              <div className="grid grid-cols-3 text-center py-2.5 px-3 border-b border-neutral-100 text-[11px] font-bold text-neutral-500 uppercase tracking-wider">
                <div>TEAM</div>
                <div>POSITION</div>
                <div>IGN</div>
              </div>

              {/* Table Rows */}
              <div className="divide-y divide-neutral-100 max-h-[36vh] overflow-y-auto">
                {selectedSlots.map((slotNum, idx) => {
                  const currentSlotIgn = idx === 0 ? inGameName : teammateIGNs[idx - 1];
                  return (
                    <div key={slotNum} className="grid grid-cols-3 items-center text-center py-3 px-3">
                      {/* Team column */}
                      <span className="text-xs sm:text-[13px] font-bold text-neutral-800">
                        {teamLabel}
                      </span>

                      {/* Position column */}
                      <span className="text-sm font-black text-[#6320ee]">
                        {slotNum}
                      </span>

                      {/* IGN column */}
                      <div className="flex items-center justify-center">
                        {currentSlotIgn ? (
                          <button
                            onClick={() => openIgnModal(idx)}
                            className="text-xs sm:text-[13px] font-extrabold text-neutral-900 hover:text-blue-600 truncate max-w-[110px]"
                            title="Click to edit IGN"
                          >
                            {currentSlotIgn}
                          </button>
                        ) : (
                          <button
                            onClick={() => openIgnModal(idx)}
                            className="bg-[#111827] hover:bg-black text-white text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full active:scale-95 transition-transform"
                          >
                            ADD IGN
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Actions & Footer Note */}
          <div className="pt-4">
            {/* CANCEL and JOIN Buttons */}
            <div className="flex items-center gap-3 mb-3">
              <button
                onClick={() => setCurrentStep('select_position')}
                disabled={loading}
                className="flex-1 py-3.5 bg-[#1f2937] hover:bg-[#111827] text-white rounded-xl font-black text-sm tracking-wider uppercase shadow-md active:scale-95 transition-transform"
              >
                CANCEL
              </button>

              <button
                onClick={handleFinalJoin}
                disabled={loading}
                className="flex-1 py-3.5 bg-[#6320ee] hover:bg-[#5318d1] text-white rounded-xl font-black text-sm tracking-wider uppercase shadow-xl shadow-purple-950/40 active:scale-95 transition-transform flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>JOINING...</span>
                  </>
                ) : (
                  <span>JOIN</span>
                )}
              </button>
            </div>

            {/* Helper Note */}
            <p className="text-[10px] text-center text-emerald-100 font-medium leading-relaxed px-2">
              Note - Please Enter Your In Game Username/Name accurately.
            </p>
          </div>
        </div>

        {/* STEP 3: IGN Modal Overlay */}
        <AnimatePresence>
          {ignModalOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/80 backdrop-blur-xs"
              onClick={() => setIgnModalOpen(false)}
            >
              <motion.div
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9, y: 20 }}
                className="w-full max-w-xs bg-white rounded-2xl overflow-hidden shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Dark Navy Header */}
                <div className="bg-[#121c32] text-white text-center py-3.5 px-4 font-black text-sm uppercase tracking-wider">
                  JOIN MATCH
                </div>

                {/* Modal Body */}
                <div className="p-5 text-neutral-900">
                  <label className="block text-[11px] font-black uppercase text-neutral-700 tracking-wider mb-2">
                    ENTER IN GAME NAME {activeEditingSlotIndex > 0 ? `(PLAYER ${activeEditingSlotIndex + 1})` : ''}
                  </label>

                  {/* Input with User Icon */}
                  <div className="relative mb-3">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-neutral-400">
                      <UserIcon size={18} />
                    </div>
                    <input
                      type="text"
                      value={tempIgn}
                      onChange={(e) => {
                        setTempIgn(e.target.value);
                        if (ignModalError) setIgnModalError(null);
                      }}
                      placeholder="e.g. Mps thakur"
                      autoFocus
                      className="w-full pl-10 pr-3 py-2.5 border-2 border-neutral-300 focus:border-[#45c4a0] rounded-xl text-sm font-bold text-neutral-900 focus:outline-hidden transition-colors"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveIgnModal();
                      }}
                    />
                  </div>

                  {ignModalError && (
                    <p className="text-[11px] font-bold text-red-600 mb-3">{ignModalError}</p>
                  )}

                  <p className="text-[10px] text-neutral-500 font-medium leading-normal mb-5">
                    Make sure you have entered the exact case-sensitive in-game tag.
                  </p>

                  {/* Modal Action Buttons: CANCEL & JOIN */}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setIgnModalOpen(false)}
                      className="flex-1 py-2.5 bg-[#ef4444] hover:bg-[#dc2626] text-white rounded-xl text-xs font-black uppercase tracking-wider active:scale-95 transition-transform"
                    >
                      CANCEL
                    </button>
                    <button
                      onClick={handleSaveIgnModal}
                      className="flex-1 py-2.5 bg-[#45c4a0] hover:bg-[#3db392] text-white rounded-xl text-xs font-black uppercase tracking-wider active:scale-95 transition-transform"
                    >
                      JOIN
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // ==========================================
  // STEP 1: SELECT MATCH POSITION SCREEN
  // ==========================================
  const positions = Array.from({ length: totalSlots }, (_, i) => i + 1);

  return (
    <div className="min-h-screen bg-[#070e20] text-white flex flex-col justify-between max-w-lg mx-auto select-none">
      {/* 1. Header (Dark Navy Header with Match Title) */}
      <header className="sticky top-0 z-40 bg-[#0a1835] border-b border-[#142850] px-4 py-3.5 flex items-center">
        <button
          onClick={() => onPageChange(Page.TOURNAMENTS, matchData.gameId)}
          className="p-1 -ml-1 text-white hover:text-cyan-400 active:scale-95 transition-transform"
          aria-label="Back to tournaments"
        >
          <ChevronLeft size={26} className="stroke-[2.5]" />
        </button>
        <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-white flex-1 text-center pr-6 truncate">
          {matchData.title || 'BR SOLO BATTLE'}
        </h1>
      </header>

      {/* 2. Positions Area */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col">
        {/* Mint/Teal Header Banner */}
        <div className="bg-[#45c4a0] text-white text-center py-2.5 px-4 font-black text-xs sm:text-sm uppercase tracking-wider rounded-t-2xl shadow-md">
          SELECT MATCH POSITION
        </div>

        {/* Team / Single Slot Selector Helper */}
        <div className="bg-emerald-50 border-x border-neutral-200 px-4 py-2.5 flex items-center justify-between gap-2 text-neutral-800">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold text-neutral-800">
              {selectedSlots.length > 0
                ? `Selected Slot: #${selectedSlots.join(', #')} (${selectedSlots.length} ${selectedSlots.length === 1 ? 'Seat' : 'Seats'})`
                : 'Tap any available number to pick 1 slot'}
            </p>
            <p className="text-[10px] font-medium text-neutral-600">
              {allowTeamBooking && maxTeamSlots > 1
                ? `Team mode: up to ${maxTeamSlots} seats`
                : 'Tap another number anytime to switch your seat'}
            </p>
          </div>
          {maxTeamSlots > 1 && (
            <button
              type="button"
              onClick={() => {
                setAllowTeamBooking((prev) => {
                  const next = !prev;
                  if (!next && selectedSlots.length > 1) {
                    setSelectedSlots([selectedSlots[0]]);
                  }
                  return next;
                });
              }}
              className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-[10px] font-black uppercase tracking-wider border whitespace-nowrap shrink-0 flex items-center gap-1 transition-colors ${
                allowTeamBooking
                  ? 'bg-[#0a1835] text-white border-[#0a1835]'
                  : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-400'
              }`}
            >
              <Users size={12} />
              <span>{allowTeamBooking ? 'Team ON' : 'Book Team'}</span>
            </button>
          )}
        </div>

        {/* 4-Column Positions Card Grid */}
        <div className="bg-white text-neutral-900 rounded-b-2xl p-4 sm:p-5 shadow-2xl flex-1 max-h-[64vh] overflow-y-auto">
          <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5">
            {positions.map((pos) => {
              const isOccupied = takenSlots.includes(pos);
              const isSelected = selectedSlots.includes(pos);

              return (
                <button
                  type="button"
                  key={pos}
                  disabled={isOccupied}
                  onClick={() => toggleSlot(pos)}
                  className={`flex items-center justify-between px-2.5 py-2.5 min-h-[44px] rounded-lg border transition-all select-none ${
                    isOccupied
                      ? 'bg-neutral-100 border-neutral-200 cursor-not-allowed opacity-60'
                      : isSelected
                      ? 'bg-emerald-50 border-[#45c4a0] shadow-sm cursor-pointer ring-1 ring-[#45c4a0]'
                      : 'bg-white border-neutral-200 hover:border-neutral-400 cursor-pointer active:scale-95'
                  }`}
                >
                  {/* Position Number on Left */}
                  <span className={`text-xs sm:text-sm font-bold tabular-nums ${
                    isOccupied ? 'text-neutral-400' : isSelected ? 'text-[#219675] font-black' : 'text-neutral-700'
                  }`}>
                    {pos}
                  </span>

                  {/* Square Slot Indicator on Right */}
                  <div
                    className={`w-5 h-5 rounded-[4px] flex items-center justify-center shrink-0 transition-all ${
                      isOccupied
                        ? 'bg-neutral-300 border-2 border-neutral-300'
                        : isSelected
                        ? 'bg-[#45c4a0] border-2 border-[#45c4a0] text-white shadow-xs'
                        : 'border-2 border-neutral-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check size={13} className="stroke-[3.5]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. Bottom Large JOIN NOW Button */}
      <div className="p-4 sm:p-5 bg-[#0a1835] border-t border-[#142850]">
        <button
          onClick={handleProceedToSummary}
          disabled={selectedSlots.length === 0}
          className={`w-full py-4 rounded-xl text-base font-black uppercase tracking-wider shadow-lg transition-all ${
            selectedSlots.length > 0
              ? 'bg-[#45c4a0] hover:bg-[#3db392] text-white shadow-emerald-500/25 active:scale-98 cursor-pointer'
              : 'bg-neutral-700 text-neutral-400 cursor-not-allowed opacity-60'
          }`}
        >
          {selectedSlots.length > 0
            ? `JOIN SLOT #${selectedSlots.join(', #')} (₹${totalAmount})`
            : 'SELECT A SLOT'}
        </button>
      </div>
    </div>
  );
}
