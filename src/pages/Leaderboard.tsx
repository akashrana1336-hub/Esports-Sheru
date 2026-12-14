import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Crown, Trophy, Wallet, ChevronRight, Zap, Star } from 'lucide-react';
import { db } from '../lib/firebase';
import { collection, query, orderBy, limit, onSnapshot, getDocs, where } from 'firebase/firestore';
import { User } from '../types';
import SafeImage from '../components/SafeImage';
import AppCurrencyBadge from '../components/AppCurrencyBadge';
import { formatBalanceNumber } from '../utils/formatBalance';
import { useBranding } from '../context/BrandingContext';

type LeaderboardTab = 'weekly' | 'monthly';

export default function Leaderboard() {
  const { logoUrl: APP_LOGO, ranksConfig } = useBranding();
  const [activeTab, setActiveTab] = useState<LeaderboardTab>(ranksConfig.defaultPeriod || 'weekly');
  const [loading, setLoading] = useState(true);
  const [allUsers, setAllUsers] = useState<Record<string, User>>({});
  const [periodTransactions, setPeriodTransactions] = useState<any[]>([]);

  // Real-time listener for all users
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const usersMap = snap.docs.reduce((acc, d) => {
          acc[d.id] = { id: d.id, ...d.data() } as User;
          return acc;
        }, {} as Record<string, User>);
        setAllUsers(usersMap);
      },
      (error) => {
        console.warn('Leaderboard users listener error:', error.message);
      }
    );
    return () => unsub();
  }, []);

  // Real-time listener for period winnings
  useEffect(() => {
    setLoading(true);
    const now = new Date();
    let startDate: Date;
    
    if (activeTab === 'weekly') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      startDate = new Date(now.setDate(diff));
      startDate.setHours(0, 0, 0, 0);
    } else {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      startDate.setHours(0, 0, 0, 0);
    }

    const q = query(
      collection(db, 'transactions'),
      where('type', '==', 'win')
    );

    const unsub = onSnapshot(q, (snap) => {
      const effectiveStartMs = Math.max(startDate.getTime(), ranksConfig.ranksResetAt || 0);
      const filtered = snap.docs
        .map(d => ({ id: d.id, ...d.data() } as any))
        .filter((t) => {
          const ms = t.createdAt?.toMillis ? t.createdAt.toMillis() : (t.createdAt?.seconds ? t.createdAt.seconds * 1000 : 0);
          return ms >= effectiveStartMs;
        });
      setPeriodTransactions(filtered);
      setLoading(false);
    }, (error) => {
      console.error("Leaderboard trans error:", error);
      setLoading(false);
    });

    return () => unsub();
  }, [activeTab, ranksConfig.ranksResetAt]);

  // Merge and calculate leaderboard
  const displayPlayers = React.useMemo(() => {
    const userIds = new Set([
      ...Object.keys(allUsers),
      ...periodTransactions.map(t => t.userId)
    ]);

    const earningsMap: Record<string, number> = {};
    periodTransactions.forEach(t => {
      if (t.userId) {
        earningsMap[t.userId] = (earningsMap[t.userId] || 0) + (Number(t.amount) || 0);
      }
    });

    const minReq = Number(ranksConfig.minWinnings || 0);

    const lbData = Array.from(userIds)
      .filter((uid) => {
        const u = allUsers[uid];
        return !u?.hideFromLeaderboard && !u?.isBanned;
      })
      .map(uid => {
        const user = allUsers[uid];
        const periodWin = earningsMap[uid] || 0;
        const totalWin = user?.stats?.totalWinnings || 0;

        return {
          ...(user || { id: uid, username: 'Unknown Gamer', photoURL: undefined as string | undefined }),
          periodWinnings: periodWin,
          totalWinnings: totalWin
        };
      })
      .filter((p) => minReq <= 0 || Math.max(p.periodWinnings, p.totalWinnings) >= minReq);

    return lbData
      .sort((a, b) => {
        if (b.periodWinnings !== a.periodWinnings) {
          return b.periodWinnings - a.periodWinnings;
        }
        return (b.totalWinnings || 0) - (a.totalWinnings || 0);
      })
      .slice(0, 100);
  }, [allUsers, periodTransactions, ranksConfig.minWinnings]);

  const topThree = displayPlayers.slice(0, 3);
  const remainingPlayers = displayPlayers.slice(3);

  // If we have less than 3 players, we still want to show placeholders or adjust
  const hasTopThree = topThree.length > 0;

  return (
    <div className="h-[100dvh] flex flex-col bg-[#050505] text-white max-w-lg mx-auto overflow-hidden selection:bg-purple-500/30">
      {/* Background Decor */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-[-10%] left-1/2 -translate-x-1/2 w-full h-[500px] bg-purple-600/10 blur-[120px] rounded-full opacity-50" />
        <div className="absolute top-[20%] left-[-20%] w-[300px] h-[300px] bg-blue-600/5 blur-[100px] rounded-full" />
        <div className="absolute bottom-[10%] right-[-20%] w-[300px] h-[300px] bg-purple-600/5 blur-[100px] rounded-full" />
      </div>

      {/* Header Container */}
      <header className="relative pt-4 pb-3 px-4 sm:px-5 z-20 flex-none bg-[#050505]/85 backdrop-blur-md">
        <div className="text-center mb-3.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-purple-500/10 border border-purple-500/20 rounded-full mb-1.5">
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-purple-400">Elite Rankings</span>
          </div>
          
          <h1 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter leading-none mb-1">
            {ranksConfig.title || 'THE ARENA KINGS'}
          </h1>
          <p className="text-[10px] text-neutral-500 uppercase tracking-[0.22em] font-bold">
            {ranksConfig.subtitle || 'Real-time Global Standings'}
          </p>
        </div>

        {/* Tab Selection */}
        <div className="flex bg-neutral-900/70 backdrop-blur-xl p-1 rounded-xl border border-white/5 shadow-xl relative">
          {(['weekly', 'monthly'] as LeaderboardTab[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-2 text-[10px] font-black uppercase tracking-[0.15em] transition-all rounded-lg relative ${
                activeTab === tab ? 'text-white' : 'text-neutral-500 hover:text-neutral-300'
              }`}
            >
              <AnimatePresence>
                {activeTab === tab && (
                  <motion.div
                    layoutId="active-tab-glitter"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-linear-to-r from-purple-600 to-purple-500 rounded-xl shadow-[0_0_25px_rgba(168,85,247,0.4)]"
                  />
                )}
              </AnimatePresence>
              <span className="relative z-10 flex items-center justify-center gap-2">
                <Star size={10} className={activeTab === tab ? 'fill-current' : ''} />
                {tab}
              </span>
            </button>
          ))}
        </div>
      </header>

      {/* Main Content Area - Scrollable */}
      <main className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-5 pb-20 custom-scrollbar">
        {ranksConfig.isVisible === false ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <Trophy size={40} className="text-neutral-700 mb-4" />
            <h3 className="text-lg font-black uppercase tracking-tight text-neutral-400 mb-1">
              Rankings Temporarily Paused
            </h3>
            <p className="text-xs text-neutral-500 max-w-xs">
              Leaderboard standings are currently being updated by Admin. Check back soon.
            </p>
          </div>
        ) : loading ? (
          <div className="flex flex-col items-center justify-center py-20 space-y-6">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 4, repeat: Infinity, ease: "linear" }}
              className="w-16 h-16 p-1 bg-linear-to-tr from-purple-500/20 to-transparent border border-purple-500/30 rounded-2xl"
            >
              <div className="w-full h-full rounded-xl overflow-hidden bg-black shadow-[0_0_20px_rgba(168,85,247,0.2)]">
                <img src={APP_LOGO} alt="Loading" className="w-full h-full scale-90" />
              </div>
            </motion.div>
            <div className="space-y-2 text-center">
              <p className="text-[10px] font-black uppercase tracking-[0.3em] text-neutral-500">Syncing Arena Data</p>
              <div className="w-32 h-1 bg-neutral-900 rounded-full mx-auto overflow-hidden">
                <motion.div
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                  className="w-full h-full bg-purple-500 shadow-[0_0_10px_purple]"
                />
              </div>
            </div>
          </div>
        ) : !hasTopThree ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="w-20 h-20 mb-6 relative">
              <div className="absolute inset-0 bg-purple-500/10 blur-2xl rounded-full" />
              <img src={APP_LOGO} alt="No Data" className="w-full h-full opacity-20 filter grayscale" />
            </div>
            <h3 className="text-xl font-black italic uppercase tracking-tighter text-neutral-600 mb-2">No Rankings Yet</h3>
            <p className="text-[10px] text-neutral-700 uppercase tracking-widest font-bold">Be the first to dominate the arena</p>
          </div>
        ) : (
          <>
            {/* Podium Section */}
            <div className="flex items-end justify-center gap-2 sm:gap-3 pt-7 mb-5 px-1">
              {/* RANK 2 - LEFT */}
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.15 }}
                className="flex-1 flex flex-col items-center"
              >
                <div className="relative mb-2.5 group">
                  <div className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-neutral-900 border-2 ${topThree[1] ? 'border-neutral-500' : 'border-white/5'} p-0.5 shadow-xl`}>
                    <div className="w-full h-full rounded-[14px] overflow-hidden bg-black">
                      <SafeImage src={topThree[1] ? (topThree[1].photoURL || APP_LOGO) : undefined} className="w-full h-full object-cover" showLoader={false} />
                    </div>
                  </div>
                  <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 bg-neutral-300 text-black rounded-lg flex items-center justify-center border-2 border-black text-[11px] font-black italic shadow-lg">2</div>
                </div>
                <div className="text-center w-full">
                  <h4 className="text-[10px] font-black uppercase tracking-wider text-neutral-300 truncate px-1">
                    {topThree[1]?.username || '---'}
                  </h4>
                  {topThree[1] && (
                    <span className="text-xs font-black italic text-neutral-400 tracking-tight flex items-center justify-center gap-1 tabular-nums mt-0.5">
                      <AppCurrencyBadge size={12} /> {formatBalanceNumber(topThree[1].periodWinnings || 0)}
                    </span>
                  )}
                  {ranksConfig.rank2Prize && (
                    <span className="block text-[9px] font-bold text-neutral-400 mt-0.5 truncate px-1">
                      {ranksConfig.rank2Prize}
                    </span>
                  )}
                </div>
              </motion.div>

              {/* RANK 1 - CENTER */}
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className="w-28 sm:w-32 flex flex-col items-center -mt-4 relative z-20"
              >
                <div className="relative mb-3 group">
                  {topThree[0] && <div className="absolute -inset-3 bg-amber-500/20 blur-2xl rounded-full" />}
                  
                  <div className="absolute -top-7 left-1/2 -translate-x-1/2 drop-shadow-[0_0_12px_rgba(251,191,36,0.7)] flex items-center justify-center">
                    <Crown size={28} className={`${topThree[0] ? 'text-amber-400' : 'text-neutral-800'} fill-current`} />
                  </div>

                  <div className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-neutral-900 border-3 ${topThree[0] ? 'border-amber-400' : 'border-white/5'} p-1 shadow-[0_0_30px_rgba(251,191,36,0.2)]`}>
                    <div className="w-full h-full rounded-[20px] overflow-hidden bg-black">
                      <SafeImage src={topThree[0] ? (topThree[0].photoURL || APP_LOGO) : undefined} className="w-full h-full object-cover" showLoader={false} />
                    </div>
                  </div>

                  <div className={`absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-8 h-8 ${topThree[0] ? 'bg-amber-400' : 'bg-neutral-800'} text-black rounded-xl flex items-center justify-center border-3 border-black shadow-xl z-20`}>
                    <Trophy size={14} />
                  </div>
                </div>

                <div className="text-center w-full">
                  <h4 className={`text-[11px] font-black uppercase tracking-widest ${topThree[0] ? 'text-amber-400' : 'text-neutral-600'} mb-1 truncate px-1`}>
                    {topThree[0]?.username || '---'}
                  </h4>
                  {topThree[0] && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-400/10 rounded-xl border border-amber-400/20">
                      <AppCurrencyBadge size={14} />
                      <span className="text-base font-black italic text-white tracking-tight tabular-nums">{formatBalanceNumber(topThree[0].periodWinnings || 0)}</span>
                    </div>
                  )}
                  {ranksConfig.rank1Prize && (
                    <span className="block text-[9px] font-bold text-amber-300 mt-1 truncate px-1">
                      {ranksConfig.rank1Prize}
                    </span>
                  )}
                </div>
              </motion.div>

              {/* RANK 3 - RIGHT */}
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.2 }}
                className="flex-1 flex flex-col items-center"
              >
                <div className="relative mb-2.5 group">
                  <div className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-neutral-900 border-2 ${topThree[2] ? 'border-[#CD7F32]/70' : 'border-white/5'} p-0.5 shadow-xl`}>
                    <div className="w-full h-full rounded-[14px] overflow-hidden bg-black">
                      <SafeImage src={topThree[2] ? (topThree[2].photoURL || APP_LOGO) : undefined} className="w-full h-full object-cover" showLoader={false} />
                    </div>
                  </div>
                  <div className="absolute -bottom-1.5 -left-1.5 w-6 h-6 bg-[#CD7F32] text-black rounded-lg flex items-center justify-center border-2 border-black text-[11px] font-black italic shadow-lg">3</div>
                </div>
                <div className="text-center w-full">
                  <h4 className="text-[10px] font-black uppercase tracking-wider text-neutral-300 truncate px-1">
                    {topThree[2]?.username || '---'}
                  </h4>
                  {topThree[2] && (
                    <span className="text-xs font-black italic text-neutral-400 tracking-tight flex items-center justify-center gap-1 tabular-nums mt-0.5">
                      <AppCurrencyBadge size={12} /> {formatBalanceNumber(topThree[2].periodWinnings || 0)}
                    </span>
                  )}
                  {ranksConfig.rank3Prize && (
                    <span className="block text-[9px] font-bold text-amber-500/80 mt-0.5 truncate px-1">
                      {ranksConfig.rank3Prize}
                    </span>
                  )}
                </div>
              </motion.div>
            </div>

            {/* Top 100 List */}
            <div className="space-y-2 mb-6">
              <div className="flex items-center justify-between px-2 mb-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-neutral-500">Hall of Fame</span>
                <div className="h-px bg-neutral-900 flex-1 mx-3" />
                <span className="text-[9px] font-black uppercase tracking-widest text-purple-400">Top 100</span>
              </div>

              {remainingPlayers.length > 0 ? (
                remainingPlayers.map((player, index) => (
                  <motion.div
                    key={player.id}
                    initial={{ opacity: 0, y: 10 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: Math.min(index * 0.03, 0.3) }}
                    className="bg-neutral-900/60 backdrop-blur-md rounded-2xl border border-white/5 px-3.5 py-2.5 flex items-center justify-between hover:border-purple-500/30 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 text-center text-sm font-black italic text-neutral-500 shrink-0">
                        #{index + 4}
                      </span>

                      <div className="w-10 h-10 rounded-xl bg-neutral-800 border border-white/10 p-0.5 shrink-0 overflow-hidden">
                        <SafeImage src={player.photoURL || APP_LOGO} className="w-full h-full rounded-lg object-cover" showLoader={false} />
                      </div>

                      <div className="min-w-0">
                        <h4 className="text-xs font-black uppercase tracking-wide text-white truncate">
                          {player.username}
                        </h4>
                        <span className="text-[9px] font-bold text-neutral-500 uppercase tracking-wider">
                          Ranked Competitor
                        </span>
                      </div>
                    </div>

                    <div className="px-3 py-1.5 bg-black/50 rounded-xl border border-white/5 flex items-center gap-1.5 shrink-0">
                      <AppCurrencyBadge size={13} />
                      <span className="text-sm font-black italic text-white tabular-nums">
                        {formatBalanceNumber(player.periodWinnings || 0)}
                      </span>
                    </div>
                  </motion.div>
                ))
              ) : (
                <div className="py-8 bg-neutral-900/40 rounded-2xl border border-dashed border-white/5 text-center">
                  <p className="text-[10px] font-black uppercase tracking-widest text-neutral-500">More challengers needed</p>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

