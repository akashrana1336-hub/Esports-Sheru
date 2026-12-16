import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Loader2, Gamepad, X, Trophy, Star, Plus, Users, Search } from 'lucide-react';
import { Game, Page, Tournament } from '../types';
import { GAMES } from '../constants';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, onSnapshot, query, where, orderBy } from 'firebase/firestore';
import RulesModal from '../components/RulesModal';
import SafeImage from '../components/SafeImage';
import AppCurrencyBadge from '../components/AppCurrencyBadge';
import { useBranding } from '../context/BrandingContext';
import { parseLocalDateTime } from '../utils/autoMatchScheduler';

interface TournamentListProps {
  onPageChange: (page: Page, id?: string) => void;
  selectedGameId?: string | null;
  joinedMatchIds: string[];
}

function GoldenCoinIcon({ size = 16 }: { size?: number }) {
  return <AppCurrencyBadge size={size} />;
}

// Format tournament date/time string to "Time : DD/MM/YYYY at hh:mm A"
function formatTournamentSchedule(timeStr?: string) {
  if (!timeStr) return 'Time : 21/08/2026 at 08:00 AM';
  try {
    const d = parseLocalDateTime(timeStr) || new Date(timeStr);
    if (isNaN(d.getTime())) {
      return `Time : ${timeStr}`;
    }
    const day = d.getDate().toString().padStart(2, '0');
    const month = (d.getMonth() + 1).toString().padStart(2, '0');
    const year = d.getFullYear();
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const strHours = hours.toString().padStart(2, '0');
    return `Time : ${day}/${month}/${year} at ${strHours}:${minutes} ${ampm}`;
  } catch {
    return `Time : ${timeStr}`;
  }
}

// Default Fallback Esports artwork based on Section/Mode
function getDefaultEsportsImage(section?: string, mode?: string) {
  const s = (section || '').toLowerCase();
  const m = (mode || '').toLowerCase();

  if (s.includes('clash') || m.includes('cs')) {
    return 'https://images.unsplash.com/photo-1511512578047-dfb367046420?q=80&w=1200&auto=format&fit=crop';
  }
  if (s.includes('lone') || m.includes('wolf')) {
    return 'https://images.unsplash.com/photo-1579373903781-fd5c0c30c4cd?q=80&w=1200&auto=format&fit=crop';
  }
  if (m.includes('survival') || m.includes('solo')) {
    return 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?q=80&w=1200&auto=format&fit=crop';
  }
  return 'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=1200&auto=format&fit=crop';
}

export default function Tournaments({ onPageChange, joinedMatchIds }: TournamentListProps) {
  const { logoUrl, appName } = useBranding();
  const { gameId } = useParams();
  const [searchParams] = useSearchParams();
  const selectedGameId = gameId;
  const selectedModeId = searchParams.get('mode');
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [gamesList, setGamesList] = useState<Game[]>(GAMES);
  const [gameModes, setGameModes] = useState<{ id: string; docId: string; title: string; category?: string; subtitle?: string; gameId?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPrizeMatch, setSelectedPrizeMatch] = useState<Tournament | null>(null);
  const [selectedResultsMatch, setSelectedResultsMatch] = useState<Tournament | null>(null);
  const [selectedRulesMatch, setSelectedRulesMatch] = useState<Tournament | null>(null);
  const [matchResults, setMatchResults] = useState<any>(null);
  const [loadingResults, setLoadingResults] = useState(false);

  // Tabs: Ongoing, Upcoming, Resulted
  const statusParam = searchParams.get('status') as 'upcoming' | 'ongoing' | 'completed' | null;
  const [activeTab, setActiveTab] = useState<'upcoming' | 'ongoing' | 'completed'>(statusParam || 'upcoming');
  const [showIdPass, setShowIdPass] = useState<{ isOpen: boolean; roomId?: string; roomPass?: string }>({ isOpen: false });
  const [selectedJoinedMatch, setSelectedJoinedMatch] = useState<Tournament | null>(null);
  const [joinedSearch, setJoinedSearch] = useState('');

  useEffect(() => {
    if (statusParam && (statusParam === 'upcoming' || statusParam === 'ongoing' || statusParam === 'completed')) {
      setActiveTab(statusParam);
    }
  }, [statusParam]);

  const handleCopy = (text: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
  };

  const gamesTitleMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    gamesList.forEach((g) => {
      map[g.id.toLowerCase()] = g.title;
    });
    return map;
  }, [gamesList]);

  // Helper to resolve the specific gameMode matching selectedGameId + selectedModeId
  const resolveActiveMode = () => {
    if (!selectedModeId) return undefined;
    const modeIdLower = selectedModeId.toLowerCase().trim();
    const gameIdLower = selectedGameId && selectedGameId !== 'all' ? selectedGameId.toLowerCase().trim() : '';

    return (
      gameModes.find(m => m.docId.toLowerCase() === modeIdLower) ||
      gameModes.find(m => {
        const mGame = (m.gameId || 'freefire').toLowerCase();
        if (gameIdLower && mGame !== gameIdLower) return false;
        return m.id.toLowerCase() === modeIdLower || `${mGame}_${m.id}`.toLowerCase() === modeIdLower;
      })
    );
  };

  // Derive page title accurately based on the active section / mode / game
  const getPageTitle = () => {
    const resolvedMode = resolveActiveMode();
    if (resolvedMode && resolvedMode.title) {
      const titleUpper = resolvedMode.title.trim().toUpperCase();
      return titleUpper.endsWith('CONTESTS') || titleUpper.endsWith('CONTEST')
        ? titleUpper
        : `${titleUpper} CONTESTS`;
    }

    if (selectedModeId) {
      const modeIdLower = selectedModeId.toLowerCase().trim();
      const gamePrefix = selectedGameId && selectedGameId !== 'all' ? `${selectedGameId.toLowerCase()}_` : '';
      const stripped = gamePrefix && modeIdLower.startsWith(gamePrefix)
        ? modeIdLower.slice(gamePrefix.length)
        : modeIdLower;

      const cleanSlug = stripped.replace(/[_-]/g, ' ').trim().toUpperCase();
      return cleanSlug.endsWith('CONTESTS') || cleanSlug.endsWith('CONTEST')
        ? cleanSlug
        : `${cleanSlug} CONTESTS`;
    }

    if (selectedGameId === 'all') {
      return 'MY & ALL CONTESTS';
    }

    if (selectedGameId) {
      const gameTitle = gamesTitleMap[selectedGameId.toLowerCase()];
      if (gameTitle) return `${gameTitle.toUpperCase()} CONTESTS`;
      const g = selectedGameId.toLowerCase();
      if (g.includes('cs') || g.includes('clash')) return 'CLASH SQUAD CONTESTS';
      if (g.includes('wolf')) return 'LONE WOLF CONTESTS';
      if (g.includes('survival')) return 'BR SURVIVAL CONTESTS';
      if (g.includes('freefire')) return 'BR FULL MAP CONTESTS';
      return `${selectedGameId.toUpperCase()} CONTESTS`;
    }

    return 'ESPORTS CONTESTS';
  };

  const filteredMatches = tournaments.filter(m => {
    const status = m.status || 'upcoming';
    // Handle legacy 'active' status cleanly
    const matchesStatus = status === 'active' ? activeTab === 'upcoming' : status === activeTab;
    if (!matchesStatus) return false;

    // 1. Strict Game Isolation (NEVER leak another game's matches!)
    if (selectedGameId && selectedGameId !== 'all') {
      const matchGameId = (m.gameId || 'freefire').toLowerCase().trim();
      if (matchGameId !== selectedGameId.toLowerCase().trim()) {
        return false;
      }
    }

    // 2. Strict Mode Isolation scoped inside the selected game
    if (selectedModeId) {
      const modeIdLower = selectedModeId.toLowerCase().trim();
      const matchGameId = (m.gameId || 'freefire').toLowerCase().trim();
      const mModeDocId = (m.modeDocId || '').toLowerCase().trim();
      const mModeId = (m.modeId || '').toLowerCase().trim();
      const matchedGameMode = resolveActiveMode();

      // Exact composite modeDocId match (most authoritative)
      if (mModeDocId && mModeDocId === modeIdLower) {
        return true;
      }

      // Composite match against matched mode metadata scoped to the same game
      if (matchedGameMode) {
        const expectedDocId = matchedGameMode.docId.toLowerCase();
        const expectedRawId = matchedGameMode.id.toLowerCase();

        if (mModeDocId) {
          return mModeDocId === expectedDocId;
        }
        if (mModeId) {
          return mModeId === expectedDocId || mModeId === expectedRawId;
        }

        const gmTitleL = (matchedGameMode.title || '').toLowerCase();
        const gmCatL = (matchedGameMode.category || '').toLowerCase();
        const gmSubL = (matchedGameMode.subtitle || '').toLowerCase();
        return (
          (m.mode && m.mode.toLowerCase() === gmTitleL) ||
          (m.section && (
            m.section.toLowerCase() === gmTitleL ||
            (gmCatL && m.section.toLowerCase() === gmCatL) ||
            (gmSubL && m.section.toLowerCase() === gmSubL)
          ))
        );
      }

      // Legacy match checks when mode document doesn't exist
      const gamePrefix = `${matchGameId}_`;
      const strippedSelected = modeIdLower.startsWith(gamePrefix)
        ? modeIdLower.slice(gamePrefix.length)
        : modeIdLower;

      if (mModeId === modeIdLower || mModeId === strippedSelected || `${matchGameId}_${mModeId}` === modeIdLower) {
        return true;
      }

      const modeClean = strippedSelected.replace(/[_-]/g, ' ').trim();
      const modeLower = (m.mode || '').toLowerCase().trim();
      const sectionLower = (m.section || '').toLowerCase().trim();

      if (strippedSelected.startsWith('br_') && (sectionLower === 'battle royale' || !sectionLower)) {
        const targetMode = strippedSelected.replace('br_', '');
        if (modeLower === targetMode) return true;
      } else if (strippedSelected.startsWith('cs_') && (sectionLower === 'clash squad' || sectionLower === 'cs 1v1' || sectionLower === 'cs 2v2')) {
        const targetMode = strippedSelected.replace('cs_', '');
        if (modeLower === targetMode) return true;
      } else if (strippedSelected.startsWith('lone_wolf_') && sectionLower === 'lone wolf') {
        const targetMode = strippedSelected.replace('lone_wolf_', '');
        if (modeLower === targetMode) return true;
      }

      return modeLower === modeClean || sectionLower === modeClean;
    }

    return true;
  });

  useEffect(() => {
    if (selectedResultsMatch) {
      setLoadingResults(true);
      const fetchResults = async () => {
        try {
          const { getDocs, query, collection, where } = await import('firebase/firestore');
          const resSnap = await getDocs(query(collection(db, 'matchResults'), where('matchId', '==', selectedResultsMatch.id)));
          if (!resSnap.empty) {
            setMatchResults(resSnap.docs[0].data());
          } else {
            setMatchResults(null);
          }
        } catch (error) {
          console.error("Error fetching results:", error);
        } finally {
          setLoadingResults(false);
        }
      };
      fetchResults();
    } else {
      setMatchResults(null);
    }
  }, [selectedResultsMatch]);

  // Listen to games + gameModes collections
  useEffect(() => {
    const unsubGames = onSnapshot(
      collection(db, 'games'),
      (snap) => {
        const merged = new Map<string, Game>();
        GAMES.forEach((g) => merged.set(g.id, g));
        snap.docs.forEach((d) => {
          merged.set(d.id, { id: d.id, ...(d.data() as Omit<Game, 'id'>) });
        });
        setGamesList(Array.from(merged.values()));
      },
      () => {
        setGamesList(GAMES);
      }
    );

    const qModes = query(collection(db, 'gameModes'), orderBy('order', 'asc'));
    const unsubModes = onSnapshot(
      qModes,
      (snapshot) => {
        const modesData = snapshot.docs.map((docSnap) => {
          const raw = docSnap.data() as { id?: string; title?: string; category?: string; subtitle?: string; gameId?: string };
          return {
            ...raw,
            docId: docSnap.id,
            id: raw.id || docSnap.id,
            title: raw.title || ''
          };
        });
        setGameModes(modesData);
      },
      (error) => {
        console.warn('Error fetching game modes for Tournaments page:', error);
      }
    );

    return () => {
      unsubGames();
      unsubModes();
    };
  }, []);

  useEffect(() => {
    const filterByGame = Boolean(selectedGameId && selectedGameId !== 'all');
    const q = filterByGame
      ? query(collection(db, 'matches'), where('gameId', '==', selectedGameId))
      : query(collection(db, 'matches'), orderBy('createdAt', 'desc'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const toMillis = (ts: any) => (ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0);
      const data = snapshot.docs
        .map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        })) as Tournament[];
      if (filterByGame) {
        data.sort((a: any, b: any) => toMillis(b.createdAt) - toMillis(a.createdAt));
      }
      setTournaments(data);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'matches');
      setLoading(false);
    });

    return () => unsubscribe();
  }, [selectedGameId]);

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 w-full h-[100dvh] flex flex-col items-center justify-center bg-[#070e20] px-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-[#0e172e] border border-amber-500/35 p-1.5 shadow-xl mb-4 overflow-hidden">
          <SafeImage src={logoUrl} alt={appName} className="w-full h-full object-contain rounded-xl" showLoader={false} />
        </div>
        <Loader2 size={28} className="text-cyan-400 animate-spin mb-2.5" />
        <p className="text-xs font-black uppercase tracking-widest text-neutral-300">Loading contests...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070e20] text-white pb-24 max-w-lg mx-auto select-none">
      {/* 1. Page Header (Exact Blue/Dark Gaming Header with Back Button) */}
      <header className="sticky top-0 z-40 bg-[#0a1835] border-b border-[#142850] shadow-md">
        <div className="flex items-center justify-between px-4 py-3.5">
          <button
            onClick={() => onPageChange(Page.HOME)}
            className="p-1 -ml-1 text-white hover:text-cyan-400 active:scale-95 transition-transform"
            aria-label="Back to home"
          >
            <ChevronLeft size={26} className="stroke-[2.5]" />
          </button>

          <h1 className="text-base sm:text-lg font-black uppercase tracking-tight text-white text-center flex-1 pr-6">
            {getPageTitle()}
          </h1>
        </div>

        {/* 2. Three Tabs: Ongoing | Upcoming | Resulted with Active Underline */}
        <div className="flex items-center justify-between border-t border-[#122347] bg-[#0a1835] px-2">
          {/* Ongoing Tab */}
          <button
            onClick={() => setActiveTab('ongoing')}
            className={`flex-1 py-3 text-center text-xs sm:text-[13px] font-bold tracking-wide transition-all relative ${
              activeTab === 'ongoing'
                ? 'text-white'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <span>Ongoing</span>
            {activeTab === 'ongoing' && (
              <motion.div
                layoutId="tournamentActiveTabUnderline"
                className="absolute bottom-0 inset-x-4 h-[2.5px] bg-white rounded-t-full shadow-sm"
              />
            )}
          </button>

          {/* Upcoming Tab */}
          <button
            onClick={() => setActiveTab('upcoming')}
            className={`flex-1 py-3 text-center text-xs sm:text-[13px] font-bold tracking-wide transition-all relative ${
              activeTab === 'upcoming'
                ? 'text-white'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <span>Upcoming</span>
            {activeTab === 'upcoming' && (
              <motion.div
                layoutId="tournamentActiveTabUnderline"
                className="absolute bottom-0 inset-x-4 h-[2.5px] bg-white rounded-t-full shadow-sm"
              />
            )}
          </button>

          {/* Resulted Tab */}
          <button
            onClick={() => setActiveTab('completed')}
            className={`flex-1 py-3 text-center text-xs sm:text-[13px] font-bold tracking-wide transition-all relative ${
              activeTab === 'completed'
                ? 'text-white'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <span>Resulted</span>
            {activeTab === 'completed' && (
              <motion.div
                layoutId="tournamentActiveTabUnderline"
                className="absolute bottom-0 inset-x-4 h-[2.5px] bg-white rounded-t-full shadow-sm"
              />
            )}
          </button>
        </div>
      </header>

      {/* 3. Tournament Cards Container */}
      <div className="px-4 py-4 sm:px-5 sm:py-5 space-y-5">
        {filteredMatches.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center bg-[#09152b] rounded-3xl border border-dashed border-[#1a315e] px-6 text-center">
            <Gamepad size={36} className="text-[#203c74] mb-3" />
            <p className="text-xs font-black uppercase tracking-widest text-neutral-400">
              No {activeTab === 'completed' ? 'resulted' : activeTab} tournaments found
            </p>
            <p className="text-[10px] text-neutral-500 mt-1 font-medium">
              Check back soon for new battleground contests!
            </p>
          </div>
        ) : (
          filteredMatches.map((t, idx) => {
            const currentUid = auth.currentUser?.uid;
            const isJoined = t.status !== 'cancelled' && (
              joinedMatchIds.includes(t.id) ||
              Boolean(currentUid && (t.players || []).some(p => p.userId === currentUid))
            );
            const isOngoing = t.status === 'ongoing';
            const isCompleted = t.status === 'completed';
            const gameBadgeLabel = gamesTitleMap[(t.gameId || 'freefire').toLowerCase()] || t.gameName || t.gameId || 'Free Fire';

            // Calculate Prize Pool Number
            const getCalculatedPrizePool = () => {
              if (t.prizePool && Number(t.prizePool) > 0) return Number(t.prizePool);
              if (t.prizeDistribution && Object.keys(t.prizeDistribution).length > 0) {
                const total = (Object.values(t.prizeDistribution) as any[]).reduce((sum: number, val: any) => sum + (Number(val) || 0), 0);
                if (total > 0) return total;
              }
              if (t.prize) {
                const parsed = parseInt(String(t.prize).replace(/[^0-9]/g, ''));
                if (!isNaN(parsed) && parsed > 0) return parsed;
              }
              return 300;
            };

            const prizePoolNum = getCalculatedPrizePool();

            // Calculate Winning System (PER KILL: ₹0 for survival/rank, perKillAmount for perKill)
            const getWinningSystemInfo = () => {
              if (t.prizeType === 'survival') {
                return {
                  label: 'PER KILL',
                  value: 0
                };
              }
              if (t.prizeType === 'perKill') {
                return {
                  label: 'PER KILL',
                  value: Number(t.perKillAmount) || 0
                };
              }
              // If prizeType is not explicitly set, check perKillAmount
              if (t.perKillAmount && Number(t.perKillAmount) > 0) {
                return {
                  label: 'PER KILL',
                  value: Number(t.perKillAmount)
                };
              }
              return {
                label: 'PER KILL',
                value: 0
              };
            };

            const winningInfo = getWinningSystemInfo();

            // Slots & Progress calculations
            const totalSlots = t.totalSlots || t.maxPlayers || 48;
            const playersCount = t.playersCount || (t.players ? t.players.length : 0);
            const spotsLeft = Math.max(0, totalSlots - playersCount);
            const progressPercentage = Math.min(100, Math.max(0, (playersCount / totalSlots) * 100));

            // Dynamic title with displayId
            const displayTitle = () => {
              let title = t.title || 'BR SOLO BATTLE';
              const idTag = t.displayId ? `${t.displayId}` : (t as any).matchNumber ? `#${(t as any).matchNumber}` : '';
              if (idTag && !title.includes(idTag)) {
                return `${title} ${idTag}`;
              }
              return title;
            };

            // Map and section names
            const mapName = (t.map || 'BERMUDA').toUpperCase();
            const typeName = (t.section || 'BATTLE ROYALE').toUpperCase();
            const entryFeeValue = t.entryFee !== undefined && t.entryFee !== null ? t.entryFee : 5;
            const entryPerPlayer = entryFeeValue;

            // Tournament banner image
            const cardImage = t.image || getDefaultEsportsImage(t.section, t.mode);

            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                onClick={() => onPageChange(Page.MATCH_DETAILS, t.id)}
                className="w-full rounded-2xl overflow-hidden shadow-2xl bg-white flex flex-col border border-neutral-200 cursor-pointer hover:border-blue-400/50 hover:shadow-blue-500/10 transition-all duration-200"
              >
                {/* A) IMAGE SECTION — approximately 30% of total card height */}
                <div
                  className="relative w-full aspect-[16/7.5] sm:aspect-[16/7] bg-[#070e20] overflow-hidden cursor-pointer"
                >
                  <SafeImage
                    src={cardImage}
                    alt={t.title || 'Tournament'}
                    className="w-full h-full object-cover"
                    imgClassName="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                  />

                  {/* Game Label Badge when viewing all games */}
                  {(!selectedGameId || selectedGameId === 'all') && (
                    <div className="absolute top-2.5 left-2.5 z-10 bg-black/80 backdrop-blur-xs text-sky-300 border border-white/15 text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-md">
                      {gameBadgeLabel}
                    </div>
                  )}

                  {/* Joined Badge if user has joined */}
                  {isJoined && (
                    <div className="absolute top-2.5 right-2.5 z-10 bg-emerald-600/90 backdrop-blur-xs text-white text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-md">
                      Joined
                    </div>
                  )}
                </div>

                {/* B) DETAILS SECTION — approximately 70% of total card height */}
                <div className="p-4 sm:p-5 bg-white text-neutral-900 flex flex-col justify-between">
                  {/* Tournament Title */}
                  <h3
                    className="text-[14px] sm:text-base font-extrabold uppercase tracking-tight text-neutral-900 leading-snug cursor-pointer hover:text-blue-600 transition-colors"
                  >
                    {displayTitle()}
                  </h3>

                  {/* Time Row */}
                  <p className="text-[11.5px] sm:text-xs font-semibold text-neutral-600 mt-1 mb-3.5">
                    {formatTournamentSchedule(t.time)}
                  </p>

                  {/* 3-Column Top Information Row: PRIZE POOL | PER KILL | ENTRY FEE */}
                  <div className="grid grid-cols-3 gap-2 py-2.5 border-t border-neutral-100">
                    {/* PRIZE POOL */}
                    <div
                      className="flex flex-col items-center justify-center text-center cursor-pointer group/prize py-0.5 px-1 rounded-lg hover:bg-neutral-50 transition-colors"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPrizeMatch(t);
                      }}
                    >
                      <div className="flex items-center gap-1">
                        <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide group-hover/prize:text-blue-600 transition-colors">
                          PRIZE POOL
                        </span>
                        <Trophy size={10} className="text-amber-500" />
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <GoldenCoinIcon size={17} />
                        <span className="text-sm sm:text-base font-black text-neutral-900 leading-none">
                          {prizePoolNum}
                        </span>
                      </div>
                    </div>

                    {/* PER KILL / SURVIVAL */}
                    <div className="flex flex-col items-center justify-center text-center">
                      <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide">
                        {winningInfo.label}
                      </span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <GoldenCoinIcon size={17} />
                        <span className="text-sm sm:text-base font-black text-neutral-900 leading-none">
                          {winningInfo.value}
                        </span>
                      </div>
                    </div>

                    {/* ENTRY FEE */}
                    <div className="flex flex-col items-center justify-center text-center">
                      <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide">
                        ENTRY FEE
                      </span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <GoldenCoinIcon size={17} />
                        <span className="text-sm sm:text-base font-black text-neutral-900 leading-none">
                          {entryFeeValue === 0 ? 'FREE' : entryFeeValue}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3-Column Bottom Information Row: TYPE | ENTRY PER PLAYER | MAP */}
                  <div className="grid grid-cols-3 gap-2 py-2.5 border-t border-neutral-100">
                    {/* TYPE */}
                    <div className="flex flex-col items-center justify-center text-center">
                      <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide">
                        TYPE
                      </span>
                      <span className="text-[11px] sm:text-xs font-black uppercase text-neutral-900 mt-0.5 leading-tight">
                        {typeName}
                      </span>
                    </div>

                    {/* ENTRY PER PLAYER */}
                    <div className="flex flex-col items-center justify-center text-center">
                      <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide">
                        ENTRY PER PLAYER
                      </span>
                      <span className="text-[11px] sm:text-xs font-black uppercase text-neutral-900 mt-0.5 leading-tight">
                        {entryPerPlayer === 0 ? 'FREE' : entryPerPlayer}
                      </span>
                    </div>

                    {/* MAP */}
                    <div className="flex flex-col items-center justify-center text-center">
                      <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide">
                        MAP
                      </span>
                      <span className="text-[11px] sm:text-xs font-black uppercase text-neutral-900 mt-0.5 leading-tight">
                        {mapName}
                      </span>
                    </div>
                  </div>

                  {/* Bottom Section: Progress Bar, Spots Count, and Join Button */}
                  <div className="mt-3.5 pt-3 border-t border-neutral-100 flex items-center justify-between gap-3 sm:gap-4">
                    {/* Slots & Progress Bar (Left) */}
                    <div
                      className="flex-1 cursor-pointer"
                      onClick={() => onPageChange(Page.MATCH_DETAILS, t.id)}
                    >
                      {/* Horizontal Progress Bar */}
                      <div className="w-full h-1.5 bg-neutral-200 rounded-full overflow-hidden mb-1">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${progressPercentage}%` }}
                          className="h-full bg-amber-400 rounded-full"
                        />
                      </div>

                      {/* Text below progress bar */}
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] sm:text-[11.5px] font-bold text-amber-500 leading-none">
                          {spotsLeft === 0
                            ? 'Match Full'
                            : spotsLeft === 1
                            ? 'Only 1 Spot Left'
                            : `Only ${spotsLeft} Spot Left`}
                        </span>
                        <span className="text-[10.5px] sm:text-[11.5px] font-bold text-amber-500 leading-none">
                          {playersCount}/{totalSlots}
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons (Right): Joined Players + Join/ID Pass */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setJoinedSearch('');
                          setSelectedJoinedMatch(t);
                        }}
                        className="px-3 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-800 text-xs font-bold flex items-center gap-1.5 transition-colors tabular-nums"
                        title="View Joined Players"
                      >
                        <Users size={13} className="text-blue-600" />
                        <span>Joined ({playersCount})</span>
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCompleted) {
                            if (isJoined) {
                              setSelectedResultsMatch(t);
                              return;
                            }
                          } else if (isOngoing) {
                            if (isJoined) {
                              setShowIdPass({ isOpen: true, roomId: t.roomId, roomPass: t.roomPassword });
                              return;
                            }
                          }
                          onPageChange(Page.MATCH_DETAILS, t.id);
                        }}
                        className={`px-5 sm:px-6 py-2 rounded-xl text-xs sm:text-sm font-bold tracking-wide shadow-md transition-all shrink-0 active:scale-95 ${
                          isCompleted
                            ? isJoined
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : 'bg-neutral-300 text-neutral-600 cursor-default'
                            : isOngoing
                            ? isJoined
                              ? 'bg-amber-500 hover:bg-amber-600 text-white'
                              : 'bg-neutral-300 text-neutral-600 cursor-not-allowed'
                            : isJoined
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-[#4285f4] hover:bg-[#3367d6] text-white'
                        }`}
                      >
                        {isCompleted
                          ? isJoined
                            ? 'Results'
                            : 'Finished'
                          : isOngoing
                          ? isJoined
                            ? 'ID Pass'
                            : 'Live'
                          : isJoined
                          ? 'Joined'
                          : 'Join'}
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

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
              className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/85 backdrop-blur-xs"
              onClick={() => setSelectedPrizeMatch(null)}
            >
              <motion.div
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9, y: 20 }}
                className="w-full max-w-sm bg-[#09152b] border border-[#1b3464] rounded-3xl p-5 shadow-2xl relative overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="absolute top-4 right-4">
                  <button
                    onClick={() => setSelectedPrizeMatch(null)}
                    className="p-1.5 bg-[#122347] text-neutral-400 rounded-xl hover:text-white transition-colors"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/15 flex items-center justify-center text-amber-400 border border-amber-500/30 shrink-0 shadow-inner">
                    <Trophy size={22} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white">Prize Breakdown</h3>
                    <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate max-w-[200px]">
                      {selectedPrizeMatch.title}
                    </p>
                  </div>
                </div>

                {/* Summary Banner */}
                <div className="bg-[#0e2042] border border-[#1e3c75] rounded-2xl p-3.5 mb-4 grid grid-cols-2 gap-2 text-center">
                  <div className="border-r border-[#1e3c75] pr-2">
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-neutral-400 block">
                      Total Prize Pool
                    </span>
                    <div className="flex items-center justify-center gap-1 mt-0.5">
                      <GoldenCoinIcon size={16} />
                      <span className="text-base font-black text-amber-400">
                        {displayTotalPool}
                      </span>
                    </div>
                  </div>
                  <div className="pl-2 flex flex-col justify-center">
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-neutral-400 block">
                      {isSurvival ? 'Per Kill Reward' : 'Per Kill'}
                    </span>
                    <span className="text-base font-black text-emerald-400 mt-0.5">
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
                <div className="max-h-[42vh] overflow-y-auto no-scrollbar space-y-2 pr-0.5">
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
                          className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                            isFirst
                              ? 'bg-amber-500/10 border-amber-500/30'
                              : 'bg-[#0d1e3d] border-[#1b3464]'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`text-[11px] font-black w-7 ${isFirst ? 'text-amber-400' : 'text-neutral-400'}`}>
                              #{pos}
                            </span>
                            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-200">
                              {rankTitle}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 font-black text-sm text-emerald-400">
                            <GoldenCoinIcon size={14} />
                            <span>{amount}</span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] font-black text-amber-400 w-7">#1</span>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-200">
                          1st Place (Winner)
                        </span>
                      </div>
                      <div className="flex items-center gap-1 font-black text-sm text-emerald-400">
                        <GoldenCoinIcon size={14} />
                        <span>{displayTotalPool}</span>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => setSelectedPrizeMatch(null)}
                  className="w-full h-10 bg-[#122347] hover:bg-[#1a315e] text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all mt-4"
                >
                  Close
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
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/85 backdrop-blur-xs"
            onClick={() => setSelectedResultsMatch(null)}
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#09152b] border border-[#1b3464] rounded-3xl p-6 shadow-2xl relative overflow-hidden flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6 relative">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-400 border border-amber-500/20">
                    <Trophy size={22} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white line-clamp-1">{selectedResultsMatch.title}</h3>
                    <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Match Results View</p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedResultsMatch(null)}
                  className="p-1.5 bg-[#122347] text-neutral-400 rounded-xl hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {loadingResults ? (
                <div className="flex-1 flex flex-col items-center justify-center py-16">
                  <Loader2 size={28} className="text-cyan-400 animate-spin mb-3" />
                  <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Fetching standings...</p>
                </div>
              ) : matchResults ? (
                <div className="flex-1 overflow-hidden flex flex-col">
                  {/* Summary Stats */}
                  <div className="grid grid-cols-2 gap-2.5 mb-4">
                    <div className="p-3 bg-[#0d1e3d] rounded-xl border border-[#1b3464]">
                      <p className="text-[8px] font-bold uppercase text-neutral-400 tracking-wider mb-0.5">Participants</p>
                      <p className="text-sm font-black text-white">{matchResults.results?.length || 0}</p>
                    </div>
                    <div className="p-3 bg-[#0d1e3d] rounded-xl border border-[#1b3464]">
                      <p className="text-[8px] font-bold uppercase text-neutral-400 tracking-wider mb-0.5">Total Distributed</p>
                      <p className="text-sm font-black text-emerald-400">
                        ₹{((matchResults.results || []).reduce((sum: number, r: any) => sum + (r.winningAmount || 0), 0) || 0).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto no-scrollbar space-y-2.5 pr-1">
                    {matchResults.results
                      ?.sort((a: any, b: any) => {
                        const isSurvival = matchResults.prizeType === 'survival' || matchResults.section !== 'Battle Royale';
                        if (isSurvival) return a.rankOrKills - b.rankOrKills;
                        return b.rankOrKills - a.rankOrKills;
                      })
                      .map((res: any, idx: number) => {
                        const isWinner = res.rankOrKills === 1 && (matchResults.prizeType === 'survival' || matchResults.section !== 'Battle Royale');

                        return (
                          <div
                            key={`${res.userId}_${res.slot || idx}`}
                            className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                              isWinner
                                ? 'bg-amber-500/10 border-amber-500/30'
                                : 'bg-[#0d1e3d] border-[#1b3464]'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black border ${
                                isWinner
                                  ? 'bg-amber-400 text-black border-amber-300'
                                  : 'bg-[#142850] text-neutral-300 border-white/10'
                              }`}>
                                {matchResults.prizeType === 'perKill' ? 'K' : `#${res.rankOrKills}`}
                              </div>
                              <div>
                                <h4 className={`text-xs font-bold ${isWinner ? 'text-amber-300' : 'text-white'}`}>
                                  {res.ign || res.username}
                                </h4>
                                {matchResults.prizeType === 'perKill' && (
                                  <p className="text-[8px] font-bold uppercase text-neutral-400 tracking-wider">
                                    {res.rankOrKills} Kills
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="text-right">
                              <p className={`text-xs sm:text-sm font-black ${res.winningAmount > 0 ? 'text-emerald-400' : 'text-neutral-500'}`}>
                                {res.winningAmount > 0 ? `+₹${res.winningAmount}` : '₹0'}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center py-16">
                  <p className="text-xs text-neutral-400 font-medium">Results pending declaration</p>
                </div>
              )}

              <button
                onClick={() => setSelectedResultsMatch(null)}
                className="mt-5 w-full py-3 bg-[#122347] hover:bg-[#1a315e] text-white text-xs font-bold uppercase tracking-wider rounded-xl transition-colors"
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
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/85 backdrop-blur-xs"
            onClick={() => setShowIdPass({ isOpen: false })}
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#09152b] border border-[#1b3464] rounded-3xl p-6 shadow-2xl relative overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6 relative">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-400 border border-amber-500/20">
                    <Star size={22} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white line-clamp-1">Room Credentials</h3>
                    <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Authorized Battleground Access</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowIdPass({ isOpen: false })}
                  className="p-1.5 bg-[#122347] text-neutral-400 rounded-xl hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3 mb-6 relative z-10">
                <div className="p-3.5 bg-[#0d1e3d] rounded-xl border border-[#1b3464]">
                  <p className="text-[8px] font-bold uppercase text-neutral-400 tracking-wider mb-1">Room ID</p>
                  <div className="flex items-center justify-between">
                    <p className="text-base font-black text-white tracking-widest">{showIdPass.roomId || 'PENDING'}</p>
                    <button
                      onClick={() => handleCopy(showIdPass.roomId || '')}
                      className="p-1.5 bg-[#142850] text-neutral-300 rounded-lg hover:text-white transition-colors"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <div className="p-3.5 bg-[#0d1e3d] rounded-xl border border-[#1b3464]">
                  <p className="text-[8px] font-bold uppercase text-neutral-400 tracking-wider mb-1">Password</p>
                  <div className="flex items-center justify-between">
                    <p className="text-base font-black text-white tracking-widest">{showIdPass.roomPass || 'PENDING'}</p>
                    <button
                      onClick={() => handleCopy(showIdPass.roomPass || '')}
                      className="p-1.5 bg-[#142850] text-neutral-300 rounded-lg hover:text-white transition-colors"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
              </div>

              <p className="text-[9px] text-amber-400/80 font-medium bg-amber-500/10 p-3 rounded-xl border border-amber-500/20 mb-6 leading-relaxed">
                Authorized access. Do not share room credentials. Multiple logins on the same credentials will trigger an anti-cheat flag.
              </p>

              <button
                onClick={() => setShowIdPass({ isOpen: false })}
                className="w-full py-3 bg-[#4285f4] hover:bg-[#3367d6] text-white text-xs font-bold uppercase tracking-wider rounded-xl active:scale-95 transition-transform shadow-md"
              >
                Enter Battle
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Joined Players Modal */}
      <AnimatePresence>
        {selectedJoinedMatch && (() => {
          const liveMatch = tournaments.find((item) => item.id === selectedJoinedMatch.id) || selectedJoinedMatch;
          const rawPlayers: any[] = Array.isArray(liveMatch.players) ? liveMatch.players : [];
          const q = joinedSearch.trim().toLowerCase();
          const filteredPlayers = rawPlayers.filter((p, idx) => {
            if (!q) return true;
            const txt = `${p?.ign || ''} ${p?.gameName || ''} ${p?.username || ''} ${p?.slot || idx + 1}`.toLowerCase();
            return txt.includes(q);
          });

          return (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/85 backdrop-blur-xs"
              onClick={() => {
                setSelectedJoinedMatch(null);
                setJoinedSearch('');
              }}
            >
              <motion.div
                initial={{ scale: 0.94, y: 16 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.94, y: 16 }}
                className="w-full max-w-sm bg-[#09152b] border border-[#1b3464] rounded-3xl p-5 shadow-2xl flex flex-col max-h-[82vh]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#1b3464]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                      <Users size={18} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">
                        Joined Players ({rawPlayers.length}/{liveMatch.totalSlots || liveMatch.maxPlayers || 0})
                      </h3>
                      <p className="text-[11px] text-neutral-400 truncate">
                        {liveMatch.title}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedJoinedMatch(null);
                      setJoinedSearch('');
                    }}
                    className="p-1.5 bg-[#122347] text-neutral-400 rounded-xl hover:text-white transition-colors"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="relative my-3">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    placeholder="Search player name or slot..."
                    value={joinedSearch}
                    onChange={(e) => setJoinedSearch(e.target.value)}
                    className="w-full h-10 bg-[#0d1e3d] border border-[#1b3464] rounded-xl pl-9 pr-3 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-blue-400"
                  />
                </div>

                <div className="flex-1 overflow-y-auto no-scrollbar space-y-2 pr-0.5">
                  {rawPlayers.length === 0 ? (
                    <div className="py-10 text-center text-neutral-400">
                      <Users size={28} className="mx-auto mb-2 opacity-40" />
                      <p className="text-xs font-bold text-neutral-300">Abhi tak koi player join nahi hua hai</p>
                    </div>
                  ) : filteredPlayers.length === 0 ? (
                    <div className="py-8 text-center text-xs text-neutral-400">
                      No players found matching &quot;{joinedSearch}&quot;
                    </div>
                  ) : (
                    filteredPlayers.map((player, idx) => (
                      <div
                        key={`${player?.userId || 'p'}_${player?.slot || idx}_${idx}`}
                        className="p-3 rounded-xl bg-[#0d1e3d] border border-[#1b3464] flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="min-w-[34px] h-7 px-2 rounded-lg bg-blue-500/20 border border-blue-400/30 text-blue-300 text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                            #{player?.slot || idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {player?.ign || player?.gameName || player?.username || 'Gamer'}
                            </p>
                            {player?.username && (
                              <p className="text-[11px] text-neutral-400 truncate">
                                @{player.username}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                          Joined
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedJoinedMatch(null);
                    setJoinedSearch('');
                  }}
                  className="mt-4 w-full py-2.5 bg-[#122347] hover:bg-[#1a315e] text-white text-xs font-bold rounded-xl transition-colors"
                >
                  Close
                </button>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Rules Modal */}
      <RulesModal
        isOpen={!!selectedRulesMatch}
        onClose={() => setSelectedRulesMatch(null)}
        section={selectedRulesMatch?.section || 'Battle Royale'}
        isJoined={joinedMatchIds.includes(selectedRulesMatch?.id || '')}
        onJoin={() => onPageChange(Page.JOIN_MATCH, selectedRulesMatch?.id || '')}
      />
    </div>
  );
}
