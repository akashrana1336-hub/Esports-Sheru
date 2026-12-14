import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { useParams } from 'react-router-dom';
import { ChevronLeft, Gamepad2, Star, Loader2 } from 'lucide-react';
import { GAMES } from '../constants';
import { Game, Page } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, query, where, onSnapshot, doc } from 'firebase/firestore';
import SafeImage from '../components/SafeImage';

interface GameMode {
  id: string;
  docId?: string;
  gameId: string;
  title: string;
  subtitle: string;
  image: string;
  category: string;
  order: number;
}

interface GameModesProps {
  onPageChange: (page: Page, id?: string) => void;
}

export default function GameModes({ onPageChange }: GameModesProps) {
  const { gameId } = useParams<{ gameId: string }>();
  const [modes, setModes] = useState<GameMode[]>([]);
  const [game, setGame] = useState<Game | null>(() => GAMES.find(g => g.id === gameId) || null);
  const [loading, setLoading] = useState(true);
  const [gameChecked, setGameChecked] = useState(false);

  useEffect(() => {
    if (!gameId) {
      setGameChecked(true);
      setLoading(false);
      return;
    }

    const unsubGame = onSnapshot(
      doc(db, 'games', gameId),
      (snap) => {
        if (snap.exists()) {
          setGame({ id: snap.id, ...(snap.data() as Omit<Game, 'id'>) });
        } else {
          setGame(GAMES.find(g => g.id === gameId) || null);
        }
        setGameChecked(true);
      },
      () => {
        setGame(GAMES.find(g => g.id === gameId) || null);
        setGameChecked(true);
      }
    );

    setLoading(true);
    const q = query(
      collection(db, 'gameModes'),
      where('gameId', '==', gameId)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedModes = snapshot.docs
        .map(d => ({ ...(d.data() as GameMode), docId: d.id }))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setModes(fetchedModes);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'gameModes');
      setLoading(false);
    });

    return () => {
      unsubGame();
      unsubscribe();
    };
  }, [gameId]);

  if (loading || !gameChecked) {
    return (
      <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#070e20] flex flex-col items-center justify-center text-white">
        <Loader2 size={30} className="text-purple-400 animate-spin mb-3" />
        <p className="text-xs font-black uppercase tracking-widest text-neutral-300">Loading Game Modes...</p>
      </div>
    );
  }

  if (!game && modes.length === 0) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-5">
        <div className="text-center opacity-70">
          <Gamepad2 size={48} className="mx-auto mb-4 text-neutral-700" />
          <p className="text-neutral-400 mb-4 font-bold uppercase tracking-widest text-xs">Arena not found</p>
          <button 
            onClick={() => onPageChange(Page.HOME)}
            className="text-purple-400 font-black uppercase tracking-[0.3em] text-[10px]"
          >
            Return to Base
          </button>
        </div>
      </div>
    );
  }

  const resolvedGame = game || { id: gameId || 'freefire', title: (gameId || 'Arena').toUpperCase(), image: '', players: 0 };

  return (
    <div className="min-h-[100dvh] bg-black text-white pb-20 max-w-lg mx-auto overflow-x-hidden">
      {/* Header Area */}
      <div className="relative pt-4 pb-5 px-4 sm:px-5 overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-48 bg-purple-600/10 blur-[90px] pointer-events-none" />
        
        <div className="relative z-10">
          <div className="flex items-center justify-between mb-4">
            <motion.button 
              whileTap={{ scale: 0.9 }}
              onClick={() => onPageChange(Page.HOME)}
              className="w-10 h-10 rounded-xl bg-neutral-900 border border-white/10 flex items-center justify-center text-neutral-300"
            >
              <ChevronLeft size={18} />
            </motion.button>
            
            <div className="text-center">
              <h2 className="text-[10px] font-black uppercase tracking-[0.35em] text-purple-400">
                {`${resolvedGame.title} ARENA`.toUpperCase()}
              </h2>
            </div>

            <div className="w-10" />
          </div>

          <div className="text-center">
            <h1 className="text-2xl font-black italic uppercase tracking-tighter mb-1">
              Choose Your <span className="text-purple-500">Mode</span>
            </h1>
            <p className="text-[10px] text-neutral-400 uppercase tracking-[0.18em] font-medium">
              Select a category to view available contests
            </p>
          </div>
        </div>
      </div>

      <div className="px-3">
        {/* Modes Grid - 3 Columns Square Grid */}
        <div className="grid grid-cols-3 gap-2 pb-6">
          {modes.length === 0 ? (
            <div className="col-span-3 py-20 text-center opacity-50">
              <Star size={40} className="mx-auto mb-4 text-neutral-700" />
              <p className="text-[10px] font-black uppercase tracking-[0.3em]">No Active Categories</p>
            </div>
          ) : (
            modes.map((mode, index) => (
              <motion.div
                key={mode.docId || `${resolvedGame.id}_${mode.id}`}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: index * 0.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => onPageChange(Page.TOURNAMENTS, `${resolvedGame.id}?mode=${encodeURIComponent(mode.docId || `${resolvedGame.id}_${mode.id}`)}`)}
                className="group relative aspect-square rounded-2xl overflow-hidden border border-white/5 cursor-pointer bg-neutral-900 shadow-xl"
              >
                <SafeImage 
                  src={mode.image || resolvedGame.image || 'https://i.ibb.co/v4v8Q5N/freefire.jpg'} 
                  alt={mode.title} 
                  className="absolute inset-0 w-full h-full"
                  imgClassName="transition-transform duration-700 group-hover:scale-110"
                  showLoader={false}
                />
                
                <div className="absolute inset-0 border-2 border-purple-500/0 group-hover:border-purple-500/40 rounded-2xl transition-all duration-300 z-20 pointer-events-none" />
                
                <div className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-black via-black/60 to-transparent z-10" />
                
                <div className="absolute inset-x-0 bottom-0 p-2 z-30 text-center">
                  <h3 className="text-[10px] font-black text-white uppercase tracking-tighter leading-tight group-hover:text-purple-400 transition-colors truncate">
                    {mode.title}
                  </h3>
                  <p className="text-[6px] font-bold text-neutral-500 uppercase tracking-widest leading-none mt-0.5 truncate">
                    {mode.subtitle || 'Arena'}
                  </p>
                </div>
              </motion.div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

