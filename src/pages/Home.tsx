import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, Star, Plus, X, Loader2, Gift, Sparkles, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Page, User, Tournament, Banner } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  where,
  setDoc,
  updateDoc,
  writeBatch,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

import HomeHeader from '../components/HomeHeader';
import AnnouncementBar from '../components/AnnouncementBar';
import HeroBannerCarousel from '../components/HeroBannerCarousel';
import MyMatches from '../components/MyMatches';
import EsportsGamesGrid from '../components/EsportsGamesGrid';
import RulesModal from '../components/RulesModal';
import NotificationsModal from '../components/NotificationsModal';
import SafeImage from '../components/SafeImage';
import { useBranding } from '../context/BrandingContext';
import { buildReferralNotificationBatchEntries } from '../utils/notificationService';

interface HomeProps {
  user: User;
  onPageChange: (page: Page, id?: string) => void;
  joinedMatchIds: string[];
}

export default function Home({ user, onPageChange, joinedMatchIds }: HomeProps) {
  const navigate = useNavigate();
  const { appName, announcement, loginPopup } = useBranding();
  const [selectedPrizeMatch, setSelectedPrizeMatch] = useState<Tournament | null>(null);
  const [selectedResultsMatch, setSelectedResultsMatch] = useState<Tournament | null>(null);
  const [selectedRulesMatch, setSelectedRulesMatch] = useState<Tournament | null>(null);
  
  const [isGeneralRulesOpen, setIsGeneralRulesOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  
  // Use custom back button hook for modals
  useModalBackHandler(!!selectedPrizeMatch, () => setSelectedPrizeMatch(null));
  useModalBackHandler(!!selectedResultsMatch, () => setSelectedResultsMatch(null));
  useModalBackHandler(!!selectedRulesMatch || isGeneralRulesOpen, () => {
    setSelectedRulesMatch(null);
    setIsGeneralRulesOpen(false);
  });
  useModalBackHandler(isNotificationsOpen, () => setIsNotificationsOpen(false));
  
  const [matchResults, setMatchResults] = useState<any>(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [matches, setMatches] = useState<Tournament[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(true);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [heroBanners, setHeroBanners] = useState<Banner[]>([]);
  const [showIdPass, setShowIdPass] = useState<{ isOpen: boolean; roomId?: string; roomPass?: string }>({ isOpen: false });

  // One-Time Referral Code Modal (for social / Google signups without referral code)
  const [isReferralPromptOpen, setIsReferralPromptOpen] = useState(false);
  const [referralInput, setReferralInput] = useState('');
  const [referralSubmitting, setReferralSubmitting] = useState(false);
  const [referralFeedback, setReferralFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Admin-Managed Post-Login Popup Modal
  const [isLoginPopupOpen, setIsLoginPopupOpen] = useState(false);

  const dismissReferralPrompt = async () => {
    setIsReferralPromptOpen(false);
    if (!user?.id) return;
    try {
      localStorage.setItem(`sheru_ref_prompt_done_${user.id}`, '1');
      await updateDoc(doc(db, 'users', user.id), { referralPromptShown: true });
    } catch {
      // ignore non-critical dismiss update
    }
  };

  const closeLoginPopup = () => {
    setIsLoginPopupOpen(false);
    if (!user?.id) return;
    try {
      sessionStorage.setItem(`sheru_login_popup_seen_${user.id}_${loginPopup?.updatedAt || 0}`, '1');
    } catch {
      // ignore storage errors
    }
  };

  useModalBackHandler(showIdPass.isOpen, () => setShowIdPass({ isOpen: false }));
  useModalBackHandler(isReferralPromptOpen, () => {
    if (!referralSubmitting) dismissReferralPrompt();
  });
  useModalBackHandler(isLoginPopupOpen, closeLoginPopup);

  // Show One-Time Referral Code Popup ONLY once if user has no referrer and hasn't been prompted
  useEffect(() => {
    if (!user?.id) return;
    const localDone = (() => {
      try {
        return localStorage.getItem(`sheru_ref_prompt_done_${user.id}`) === '1';
      } catch {
        return false;
      }
    })();

    const alreadyHandled =
      Boolean(user.isAdmin) ||
      user.referralPromptShown === true ||
      user.referralClaimed === true ||
      Boolean(user.referredBy) ||
      localDone;

    if (alreadyHandled) {
      setIsReferralPromptOpen(false);
      return;
    }

    const timer = setTimeout(() => {
      setIsReferralPromptOpen(true);
    }, 350);
    return () => clearTimeout(timer);
  }, [user?.id, user?.isAdmin, user?.referralPromptShown, user?.referralClaimed, user?.referredBy]);

  // Show Admin-Managed Login Popup once per login session (queued after Referral modal if both apply)
  useEffect(() => {
    if (!user?.id || isReferralPromptOpen) return;
    if (!loginPopup?.enabled) {
      setIsLoginPopupOpen(false);
      return;
    }
    const hasContent =
      Boolean(loginPopup.title?.trim()) ||
      Boolean(loginPopup.message?.trim()) ||
      Boolean(loginPopup.imageUrl?.trim());
    if (!hasContent) return;

    const sessionKey = `sheru_login_popup_seen_${user.id}_${loginPopup.updatedAt || 0}`;
    try {
      if (sessionStorage.getItem(sessionKey) === '1') return;
    } catch {
      // ignore
    }

    const timer = setTimeout(() => {
      setIsLoginPopupOpen(true);
    }, 300);
    return () => clearTimeout(timer);
  }, [
    user?.id,
    isReferralPromptOpen,
    loginPopup?.enabled,
    loginPopup?.title,
    loginPopup?.message,
    loginPopup?.imageUrl,
    loginPopup?.updatedAt,
  ]);

  const handleApplyReferralPopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || referralSubmitting) return;

    const rawCode = referralInput.trim();
    if (!rawCode) {
      setReferralFeedback({ type: 'error', text: 'Please enter a valid referral code or username.' });
      return;
    }

    setReferralSubmitting(true);
    setReferralFeedback(null);

    try {
      let referrerSnap = await getDocs(
        query(collection(db, 'users'), where('referralCode', '==', rawCode.toUpperCase()))
      );
      if (referrerSnap.empty) {
        referrerSnap = await getDocs(
          query(collection(db, 'users'), where('username', '==', rawCode))
        );
      }

      if (referrerSnap.empty) {
        setReferralFeedback({ type: 'error', text: 'Referral code not found. Check spelling and try again.' });
        setReferralSubmitting(false);
        return;
      }

      const referrerDoc = referrerSnap.docs[0];
      const referrerId = referrerDoc.id;

      if (referrerId === user.id) {
        setReferralFeedback({ type: 'error', text: 'You cannot apply your own referral code.' });
        setReferralSubmitting(false);
        return;
      }

      const currentDeviceId = user.deviceId || localStorage.getItem('sheru_esports_device_id') || '';
      if (currentDeviceId) {
        const deviceSnap = await getDocs(
          query(collection(db, 'users'), where('deviceId', '==', currentDeviceId))
        );
        const deviceAlreadyClaimed = deviceSnap.docs.some((d) => d.id !== user.id && d.data().referralClaimed === true);
        if (deviceAlreadyClaimed) {
          setReferralFeedback({
            type: 'error',
            text: 'Referral bonus is limited to one account per device.',
          });
          setReferralSubmitting(false);
          return;
        }
      }

      const settingsSnap = await getDoc(doc(db, 'appSettings', 'referral_support'));
      const refSettings = settingsSnap.exists() ? settingsSnap.data()?.referral : null;
      const refReward = Math.max(0, Number(refSettings?.perReferralReward || 0));
      const newUserReward = Math.max(0, Number(refSettings?.newUserReward || 0));
      const rewardType = refSettings?.rewardType || 'bonus';

      const batch = writeBatch(db);

      if (refReward > 0) {
        const referrerUpdate: Record<string, any> = {};
        if (rewardType === 'deposit') {
          referrerUpdate['wallet.deposit'] = increment(refReward);
        } else if (rewardType === 'both') {
          const depPercentage = Number(refSettings?.depositPercentage ?? 50);
          const depAmount = (refReward * depPercentage) / 100;
          const bonusAmount = refReward - depAmount;
          if (depAmount > 0) referrerUpdate['wallet.deposit'] = increment(depAmount);
          if (bonusAmount > 0) referrerUpdate['wallet.bonus'] = increment(bonusAmount);
        } else {
          referrerUpdate['wallet.bonus'] = increment(refReward);
        }

        if (Object.keys(referrerUpdate).length > 0) {
          batch.update(doc(db, 'users', referrerId), referrerUpdate);
          batch.set(doc(collection(db, 'transactions')), {
            userId: referrerId,
            type: 'bonus',
            amount: refReward,
            status: 'completed',
            title: `Referral Reward: ${user.username}`,
            createdAt: serverTimestamp(),
          });
        }
      }

      const userUpdatePayload: Record<string, any> = {
        referredBy: rawCode,
        referralClaimed: true,
        referralPromptShown: true,
      };

      if (newUserReward > 0) {
        userUpdatePayload['wallet.bonus'] = increment(newUserReward);
        batch.set(doc(collection(db, 'transactions')), {
          userId: user.id,
          type: 'bonus',
          amount: newUserReward,
          status: 'completed',
          title: `Referral Bonus (from ${rawCode})`,
          createdAt: serverTimestamp(),
        });
      }

      batch.update(doc(db, 'users', user.id), userUpdatePayload);
      await batch.commit();

      const notifEntries = buildReferralNotificationBatchEntries({
        referrerId,
        newUserId: user.id,
        newUserName: user.username || 'Player',
        referredCode: rawCode,
        refReward,
        newUserReward,
      });
      void Promise.allSettled(
        notifEntries.map((entry) => setDoc(doc(db, 'notifications', entry.id), entry.data))
      );

      try {
        localStorage.setItem(`sheru_ref_prompt_done_${user.id}`, '1');
        localStorage.removeItem('sheru_esports_ref');
      } catch {
        // ignore
      }

      setReferralFeedback({
        type: 'success',
        text: newUserReward > 0 ? `Referral applied! ₹${newUserReward} bonus added.` : 'Referral code applied!',
      });

      setTimeout(() => {
        setIsReferralPromptOpen(false);
      }, 1100);
    } catch (err: any) {
      console.error('Failed to apply referral code:', err);
      setReferralFeedback({
        type: 'error',
        text: err?.message || 'Could not apply referral code right now.',
      });
    } finally {
      setReferralSubmitting(false);
    }
  };

  const handleLoginPopupAction = () => {
    const target = loginPopup?.actionUrl?.trim();
    closeLoginPopup();
    if (!target) return;
    if (target.startsWith('/')) {
      navigate(target);
    } else if (/^https?:\/\//i.test(target)) {
      window.open(target, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCopy = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors on restricted WebViews
    }
  };

  useEffect(() => {
    // Realtime matches subscription
    const q = query(collection(db, 'matches'), orderBy('matchNumber', 'desc'));
    const unsubMatches = onSnapshot(
      q,
      (snapshot) => {
        setMatches(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Tournament)));
        setLoadingMatches(false);
      },
      (err) => {
        console.error('Error fetching matches for home:', err);
        handleFirestoreError(err, OperationType.LIST, 'matches');
        setLoadingMatches(false);
      }
    );

    // Realtime active banners (avoid orderBy drop on docs missing order, include all active types)
    const unsubBanners = onSnapshot(
      collection(db, 'banners'),
      (snapshot) => {
        const fetchedBanners = snapshot.docs
          .map((doc) => ({ id: doc.id, ...doc.data() } as Banner))
          .filter((b) => b.isActive !== false && typeof b.imageUrl === 'string' && b.imageUrl.trim().length > 0)
          .sort((a, b) => (Number(a.order ?? 0)) - (Number(b.order ?? 0)));
        setBanners(fetchedBanners);
        setHeroBanners(fetchedBanners);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'banners')
    );

    return () => {
      unsubMatches();
      unsubBanners();
    };
  }, []);

  useEffect(() => {
    if (selectedResultsMatch) {
      setLoadingResults(true);
      const fetchResults = async () => {
        try {
          const resSnap = await getDocs(
            query(collection(db, 'matchResults'), where('matchId', '==', selectedResultsMatch.id))
          );
          if (!resSnap.empty) {
            setMatchResults(resSnap.docs[0].data());
          } else {
            setMatchResults(null);
          }
        } catch (error) {
          console.error('Error fetching results:', error);
        } finally {
          setLoadingResults(false);
        }
      };
      fetchResults();
    } else {
      setMatchResults(null);
    }
  }, [selectedResultsMatch]);

  return (
    <div className="pb-28 max-w-lg mx-auto bg-[#07152b] min-h-screen text-white select-none">
      {/* 1. Top Header */}
      <HomeHeader 
        user={user}
        joinedMatchIds={joinedMatchIds}
        onPageChange={onPageChange} 
        onOpenNotifications={() => setIsNotificationsOpen(true)}
      />

      {/* 2. Admin-Managed Notice / Announcement Bar */}
      {announcement?.enabled !== false && (
        <AnnouncementBar
          text={announcement?.text?.trim() || `${appName.toUpperCase()} — MAIN RULES & TELEGRAM CHANNEL`}
          onClick={() => {
            if (announcement?.actionType === 'url' && announcement?.actionUrl?.trim()) {
              const targetUrl = announcement.actionUrl.trim();
              if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
                import('../utils/mobileNotificationHelper').then(({ openExternalSafely }) => {
                  openExternalSafely(targetUrl);
                });
                return;
              }
            }
            onPageChange(Page.RULES);
          }}
        />
      )}

      {/* 3. Hero Banner Carousel */}
      <HeroBannerCarousel banners={heroBanners} onPageChange={onPageChange} />

      {/* 4. My Matches (3 Cards: Ongoing, Upcoming, Completed) */}
      <MyMatches
        matches={matches}
        joinedMatchIds={joinedMatchIds}
        onPageChange={onPageChange}
      />

      {/* 5. Esports Games (3-Column Grid with Tournament/Solo toggle) */}
      <EsportsGamesGrid
        matches={matches}
        onPageChange={onPageChange}
      />

      {/* Prize Pool Breakdown Modal */}
      <AnimatePresence>
        {selectedPrizeMatch && (() => {
          const isSurvival = selectedPrizeMatch.prizeType === 'survival';
          const distribution = isSurvival
            ? selectedPrizeMatch.prizeDistribution || {}
            : selectedPrizeMatch.positionPrizeDistribution || {};
          
          const validEntries = Object.entries(distribution)
            .sort(([a], [b]) => Number(a) - Number(b))
            .filter(([_, amount]) => (Number(amount) || 0) > 0);

          const calculatedTotal = validEntries.length > 0
            ? validEntries.reduce((sum, [_, amt]) => sum + (Number(amt) || 0), 0)
            : (selectedPrizeMatch.prizePool || 0);

          const displayTotalPool = calculatedTotal > 0 ? calculatedTotal : (selectedPrizeMatch.prizePool || 0);
          const winnersCount = validEntries.length > 0 
            ? validEntries.length 
            : (selectedPrizeMatch.winnersCount || (isSurvival ? 1 : 0));

          return (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/90 backdrop-blur-sm"
              onClick={() => setSelectedPrizeMatch(null)}
            >
              <motion.div
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9, y: 20 }}
                className="w-full max-w-sm bg-[#0a1226] border border-[#1e3461] rounded-[2.5rem] p-6 shadow-2xl relative overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="absolute top-5 right-5">
                  <button
                    onClick={() => setSelectedPrizeMatch(null)}
                    className="p-2 bg-white/5 text-neutral-400 rounded-xl hover:text-white transition-colors"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/15 flex items-center justify-center text-amber-400 border border-amber-500/30 shrink-0">
                    <Trophy size={22} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white">Prize Breakdown</h3>
                    <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest truncate max-w-[200px]">
                      {selectedPrizeMatch.title}
                    </p>
                  </div>
                </div>

                {/* Summary Banner */}
                <div className="bg-[#0e2042] border border-[#1e3c75] rounded-2xl p-3.5 mb-4 grid grid-cols-2 gap-2 text-center">
                  <div className="border-r border-[#1e3c75] pr-2">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-neutral-400 block">
                      Total Prize Pool
                    </span>
                    <span className="text-base font-black text-amber-400 mt-0.5 block">
                      ₹{displayTotalPool}
                    </span>
                  </div>
                  <div className="pl-2 flex flex-col justify-center">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-neutral-400 block">
                      {isSurvival ? 'Per Kill Reward' : 'Per Kill'}
                    </span>
                    <span className="text-base font-black text-emerald-400 mt-0.5 block">
                      {isSurvival ? '₹0' : `₹${selectedPrizeMatch.perKillAmount || 0}`}
                    </span>
                  </div>
                </div>

                {/* Top Winners Tag */}
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-purple-300">
                    {winnersCount > 1 ? `Top ${winnersCount} Players Rewarded` : `Top 1 Winner`}
                  </span>
                  <span className="text-[9px] font-bold text-neutral-400 uppercase">
                    Rank System
                  </span>
                </div>

                {/* Distribution List */}
                <div className="max-h-[40vh] overflow-y-auto no-scrollbar space-y-2 pr-0.5">
                  {validEntries.length > 0 ? (
                    validEntries.map(([pos, amount]) => {
                      const posNum = Number(pos);
                      const isFirst = posNum === 1;
                      const isSecond = posNum === 2;
                      const isThird = posNum === 3;
                      
                      const rankTitle = isFirst 
                        ? '1st Place (Winner)' 
                        : isSecond 
                        ? '2nd Place' 
                        : isThird 
                        ? '3rd Place' 
                        : `Rank #${posNum}`;

                      return (
                        <div
                          key={pos}
                          className={`flex items-center justify-between p-3 rounded-2xl border ${
                            isFirst
                              ? 'bg-amber-500/10 border-amber-500/30'
                              : 'bg-[#0f1d3b] border-white/5'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`text-[10px] font-black w-8 ${isFirst ? 'text-amber-400' : 'text-neutral-400'}`}>
                              #{pos}
                            </span>
                            <span className="text-[10px] font-black uppercase tracking-widest text-neutral-300">
                              {rankTitle}
                            </span>
                          </div>
                          <span className="text-sm font-black text-emerald-400">₹{amount}</span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="text-[10px] font-black text-amber-400 w-8">#1</span>
                        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-300">
                          1st Place (Winner)
                        </span>
                      </div>
                      <span className="text-sm font-black text-emerald-400">₹{displayTotalPool}</span>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => setSelectedPrizeMatch(null)}
                  className="w-full h-11 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all mt-5 shadow-lg shadow-blue-600/30"
                >
                  Close Details
                </button>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Match Results Modal */}
      <AnimatePresence>
        {selectedResultsMatch && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/90 backdrop-blur-sm"
            onClick={() => setSelectedResultsMatch(null)}
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#0a1226] border border-[#1e3461] rounded-[2.5rem] p-7 shadow-2xl relative overflow-hidden flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6 relative">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-400 border border-amber-500/20">
                    <Trophy size={24} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white line-clamp-1">
                      {selectedResultsMatch.title}
                    </h3>
                    <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                      Match Results View
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedResultsMatch(null)}
                  className="p-2 bg-white/5 text-neutral-400 rounded-xl hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {loadingResults ? (
                <div className="flex-1 flex flex-col items-center justify-center py-20">
                  <Loader2 size={32} className="text-blue-500 animate-spin mb-4" />
                  <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                    Fetching standings...
                  </p>
                </div>
              ) : matchResults ? (
                <div className="flex-1 overflow-hidden flex flex-col">
                  {/* Summary Stats */}
                  <div className="grid grid-cols-2 gap-3 mb-4">
                    <div className="p-3 bg-[#0f1d3b] rounded-2xl border border-white/5">
                      <p className="text-[8px] font-black uppercase text-neutral-400 tracking-widest mb-0.5">
                        Participants
                      </p>
                      <p className="text-sm font-black text-white">{matchResults.results?.length || 0}</p>
                    </div>
                    <div className="p-3 bg-[#0f1d3b] rounded-2xl border border-white/5">
                      <p className="text-[8px] font-black uppercase text-neutral-400 tracking-widest mb-0.5">
                        Total Distributed
                      </p>
                      <p className="text-sm font-black text-emerald-400">
                        ₹{((matchResults.results || []).reduce((sum: number, r: any) => sum + (r.winningAmount || 0), 0) || 0).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto no-scrollbar space-y-2.5 pr-1">
                    {matchResults.results
                      ?.sort((a: any, b: any) => {
                        const isSurvival =
                          matchResults.prizeType === 'survival' || matchResults.section !== 'Battle Royale';
                        if (isSurvival) return a.rankOrKills - b.rankOrKills;
                        return b.rankOrKills - a.rankOrKills;
                      })
                      .map((res: any, idx: number) => {
                        const isWinner =
                          res.rankOrKills === 1 &&
                          (matchResults.prizeType === 'survival' || matchResults.section !== 'Battle Royale');

                        return (
                          <div
                            key={`${res.userId}_${res.slot || idx}`}
                            className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                              isWinner
                                ? 'bg-amber-500/10 border-amber-500/30'
                                : 'bg-[#0f1d3b] border-white/5'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-8 h-8 rounded-xl flex items-center justify-center text-[10px] font-black border ${
                                  isWinner
                                    ? 'bg-amber-500 text-black border-amber-400'
                                    : 'bg-white/5 text-neutral-400 border-white/10'
                                }`}
                              >
                                {matchResults.prizeType === 'perKill' ? 'K' : `#${res.rankOrKills}`}
                              </div>
                              <div>
                                <h4 className={`text-xs font-bold ${isWinner ? 'text-amber-400' : 'text-white'}`}>
                                  {res.ign || res.username}
                                </h4>
                                {matchResults.prizeType === 'perKill' && (
                                  <p className="text-[8px] font-black uppercase text-neutral-400 tracking-widest">
                                    {res.rankOrKills} Kills
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="text-right">
                              <p
                                className={`text-sm font-black ${
                                  res.winningAmount > 0 ? 'text-emerald-400' : 'text-neutral-500'
                                }`}
                              >
                                {res.winningAmount > 0 ? `+₹${res.winningAmount}` : '₹0'}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center py-20">
                  <p className="text-xs text-neutral-400">Results pending declaration</p>
                </div>
              )}

              <button
                onClick={() => setSelectedResultsMatch(null)}
                className="mt-6 w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black uppercase tracking-widest rounded-2xl transition-all shadow-lg shadow-blue-600/30"
              >
                Close Results
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ID Pass Modal */}
      <AnimatePresence>
        {showIdPass.isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/90 backdrop-blur-md"
            onClick={() => setShowIdPass({ isOpen: false })}
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#0a1226] border border-[#1e3461] rounded-[2.5rem] p-7 shadow-2xl relative overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6 relative">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-400 border border-amber-500/20">
                    <Star size={24} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white line-clamp-1">
                      Room Credentials
                    </h3>
                    <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                      Entry strictly for joined players
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowIdPass({ isOpen: false })}
                  className="p-2 bg-white/5 text-neutral-400 rounded-xl hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3.5 mb-6">
                <div className="p-3.5 bg-[#0f1d3b] rounded-2xl border border-white/5">
                  <p className="text-[7px] font-black uppercase text-neutral-400 tracking-widest mb-1">Room ID</p>
                  <div className="flex items-center justify-between">
                    <p className="text-lg font-black text-white tracking-wider">{showIdPass.roomId || 'PENDING'}</p>
                    <button
                      onClick={() => handleCopy(showIdPass.roomId || '')}
                      className="p-2 bg-white/5 text-neutral-400 rounded-xl hover:text-white transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                <div className="p-3.5 bg-[#0f1d3b] rounded-2xl border border-white/5">
                  <p className="text-[7px] font-black uppercase text-neutral-400 tracking-widest mb-1">Password</p>
                  <div className="flex items-center justify-between">
                    <p className="text-lg font-black text-white tracking-wider">{showIdPass.roomPass || 'PENDING'}</p>
                    <button
                      onClick={() => handleCopy(showIdPass.roomPass || '')}
                      className="p-2 bg-white/5 text-neutral-400 rounded-xl hover:text-white transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              </div>

              <p className="text-[8px] text-amber-400/80 uppercase font-bold tracking-wider bg-amber-500/10 p-3 rounded-xl border border-amber-500/20 mb-6 leading-relaxed">
                Notice: Sharing these credentials with non-joined players will result in an immediate match disqualification.
              </p>

              <button
                onClick={() => setShowIdPass({ isOpen: false })}
                className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black uppercase tracking-widest rounded-2xl transition-all shadow-lg shadow-blue-600/30 active:scale-95"
              >
                Close Portal
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <RulesModal
        isOpen={!!selectedRulesMatch || isGeneralRulesOpen}
        onClose={() => {
          setSelectedRulesMatch(null);
          setIsGeneralRulesOpen(false);
        }}
        section={selectedRulesMatch?.section || 'Fair Play'}
        isJoined={selectedRulesMatch ? joinedMatchIds.includes(selectedRulesMatch.id) : true}
        onJoin={() => {
          if (selectedRulesMatch?.id) {
            onPageChange(Page.JOIN_MATCH, selectedRulesMatch.id);
          }
        }}
      />

      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        onPageChange={onPageChange}
        user={user}
        joinedMatchIds={joinedMatchIds}
      />

      {/* One-Time Referral Code Modal (Google / Social Signups) */}
      <AnimatePresence>
        {isReferralPromptOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/85 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.92, y: 18 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 18 }}
              className="w-full max-w-sm bg-[#0a1226] border border-[#1e3461] rounded-[2rem] p-6 shadow-2xl relative overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                disabled={referralSubmitting}
                onClick={dismissReferralPrompt}
                aria-label="Skip referral code"
                className="absolute top-4 right-4 min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors disabled:opacity-50"
              >
                <X size={18} />
              </button>

              <div className="flex items-center gap-3.5 mb-4 pr-8">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Gift size={24} />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight text-white">Have a Referral Code?</h3>
                  <p className="text-[11px] font-semibold text-amber-400">One-time welcome bonus offer</p>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed mb-4">
                Enter your friend&apos;s referral code or username below to claim your joining bonus. This prompt appears only once.
              </p>

              <form onSubmit={handleApplyReferralPopup} className="space-y-3.5">
                <input
                  type="text"
                  value={referralInput}
                  onChange={(e) => setReferralInput(e.target.value)}
                  placeholder="Enter referral code (e.g. SHERU123)"
                  disabled={referralSubmitting}
                  className="w-full h-12 bg-[#070d1c] border border-[#1e3461] focus:border-amber-500 rounded-xl px-4 text-sm font-bold text-white placeholder:text-slate-500 outline-none transition-colors"
                />

                {referralFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      referralFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-300'
                    }`}
                  >
                    {referralFeedback.type === 'success' ? (
                      <CheckCircle2 size={15} className="shrink-0" />
                    ) : (
                      <AlertCircle size={15} className="shrink-0" />
                    )}
                    <span>{referralFeedback.text}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={referralSubmitting}
                    onClick={dismissReferralPrompt}
                    className="min-h-[46px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    Skip
                  </button>
                  <button
                    type="submit"
                    disabled={referralSubmitting || !referralInput.trim()}
                    className="min-h-[46px] rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110 text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/20 disabled:opacity-50"
                  >
                    {referralSubmitting ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <>
                        <Sparkles size={15} />
                        <span>Claim Bonus</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Admin-Managed Post-Login Welcome Popup */}
      <AnimatePresence>
        {isLoginPopupOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/85 backdrop-blur-md"
            onClick={closeLoginPopup}
          >
            <motion.div
              initial={{ scale: 0.92, y: 18 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 18 }}
              className="w-full max-w-sm bg-[#0a1226] border border-[#1e3461] rounded-[2rem] overflow-hidden shadow-2xl relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={closeLoginPopup}
                aria-label="Close popup"
                className="absolute top-3 right-3 z-20 min-w-[40px] min-h-[40px] rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>

              {loginPopup.imageUrl?.trim() && (
                <div className="w-full aspect-[16/10] bg-[#060b18] overflow-hidden border-b border-white/10">
                  <SafeImage
                    src={loginPopup.imageUrl.trim()}
                    alt={loginPopup.title || 'Announcement'}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="p-6 space-y-4">
                {loginPopup.title?.trim() && (
                  <h3 className="text-lg font-black tracking-tight text-white pr-6">
                    {loginPopup.title.trim()}
                  </h3>
                )}

                {loginPopup.message?.trim() && (
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed whitespace-pre-line max-h-[38vh] overflow-y-auto no-scrollbar">
                    {loginPopup.message.trim()}
                  </p>
                )}

                <div className="flex items-center gap-2.5 pt-1">
                  {loginPopup.actionUrl?.trim() ? (
                    <>
                      <button
                        type="button"
                        onClick={closeLoginPopup}
                        className="min-h-[46px] px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold transition-colors"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        onClick={handleLoginPopupAction}
                        className="flex-1 min-h-[46px] rounded-xl bg-gradient-to-r from-red-600 to-amber-600 hover:brightness-110 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-red-600/20"
                      >
                        <span>{loginPopup.buttonText?.trim() || 'Open'}</span>
                        <ExternalLink size={14} />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={closeLoginPopup}
                      className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-110 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-600/25"
                    >
                      {loginPopup.buttonText?.trim() || 'Got It'}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
