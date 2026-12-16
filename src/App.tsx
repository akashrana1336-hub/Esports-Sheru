import React, { useState, useEffect, useCallback, Suspense, lazy, Component, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { Page, StaffMember, User } from './types';
import Header from './components/Header';
import BottomNav from './components/BottomNav';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp, collection, query, where, getDocs, writeBatch, onSnapshot, increment, updateDoc } from 'firebase/firestore';
import { GAMES } from './constants';
import { getUserReferralCode } from './utils/formatBalance';
import { Ban, LogOut, Headphones, Wrench, ExternalLink } from 'lucide-react';
import { useBranding } from './context/BrandingContext';
import SafeImage from './components/SafeImage';
import { openExternalSafely } from './utils/mobileNotificationHelper';
import { buildReferralNotificationBatchEntries } from './utils/notificationService';

// Primary Pages (Eager for instant tab switching)
import Auth from './pages/Auth';
import Home from './pages/Home';
import WalletPage from './pages/Wallet';
import ProfilePage from './pages/Profile';
import GlobalNotificationListener from './components/GlobalNotificationListener';
import SplashScreen from './components/SplashScreen';
import SupportModal from './components/SupportModal';
import { OfflineIndicator } from './components/PWAInstallButton';

const safeStorageGet = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeStorageSet = (key: string, val: string) => {
  try {
    localStorage.setItem(key, val);
  } catch {
    // ignore storage errors
  }
};

const safeStorageRemove = (key: string) => {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
};

class RouteErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  declare props: Readonly<{ children: ReactNode }>;
  public state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('RouteErrorBoundary caught screen error:', error);
    const msg = String(error?.message || '');
    const isChunkOrHookMismatch =
      msg.includes('useContext') ||
      msg.includes('Invalid hook call') ||
      msg.includes('dynamically imported module') ||
      msg.includes('Failed to fetch');
    if (isChunkOrHookMismatch) {
      try {
        if (sessionStorage.getItem('sheru_chunk_reloaded') !== '1') {
          sessionStorage.setItem('sheru_chunk_reloaded', '1');
          if (typeof caches !== 'undefined') {
            caches
              .keys()
              .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
              .catch(() => {})
              .finally(() => window.location.reload());
          } else {
            window.location.reload();
          }
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[80dvh] bg-[#07080d] text-white flex flex-col items-center justify-center px-6 text-center">
          <div className="w-full max-w-sm bg-[#0f131d] border border-amber-500/30 rounded-3xl p-6 space-y-4 shadow-xl">
            <h2 className="text-base font-black uppercase tracking-tight text-amber-400">
              Screen Refresh Needed
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Something interrupted loading this screen. Tap below to restore cleanly.
            </p>
            <button
              type="button"
              onClick={() => {
                if (typeof caches !== 'undefined') {
                  caches
                    .keys()
                    .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
                    .catch(() => {})
                    .finally(() => window.location.reload());
                } else {
                  window.location.reload();
                }
              }}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black font-black text-xs uppercase tracking-wider"
            >
              Reload Screen
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      const mod = await factory();
      try {
        sessionStorage.removeItem('sheru_chunk_reloaded');
      } catch {
        // ignore
      }
      return mod;
    } catch (err) {
      let alreadyRetried = false;
      try {
        alreadyRetried = sessionStorage.getItem('sheru_chunk_reloaded') === '1';
        if (!alreadyRetried) {
          sessionStorage.setItem('sheru_chunk_reloaded', '1');
          if (typeof caches !== 'undefined') {
            await caches
              .keys()
              .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
              .catch(() => {});
          }
          window.location.reload();
        }
      } catch {
        // ignore storage errors
      }
      throw err;
    }
  });
}

// Secondary & Admin Pages (Lazy-loaded for fast startup)
const Tournaments = lazyWithRetry(() => import('./pages/Tournaments'));
const JoinMatch = lazyWithRetry(() => import('./pages/JoinMatch'));
const AddMoney = lazyWithRetry(() => import('./pages/AddMoney'));
const Withdraw = lazyWithRetry(() => import('./pages/Withdraw'));
const AdminPage = lazyWithRetry(() => import('./pages/Admin'));
const AdminUserDetail = lazyWithRetry(() => import('./pages/AdminUserDetail'));
const AdminEditMatch = lazyWithRetry(() => import('./pages/AdminEditMatch'));
const AdminCreateMatch = lazyWithRetry(() => import('./pages/AdminCreateMatch'));
const ReferralPage = lazyWithRetry(() => import('./pages/Referral'));
const ProfileDetails = lazyWithRetry(() => import('./pages/ProfileDetails'));
const GameStats = lazyWithRetry(() => import('./pages/GameStats'));
const GameModes = lazyWithRetry(() => import('./pages/GameModes'));
const AdminModes = lazyWithRetry(() => import('./pages/AdminModes'));
const Leaderboard = lazyWithRetry(() => import('./pages/Leaderboard'));
const MatchDetails = lazyWithRetry(() => import('./pages/MatchDetails'));
const GiftCardPage = lazyWithRetry(() => import('./pages/GiftCard'));
const RulesPage = lazyWithRetry(() => import('./pages/Rules'));
const InviteLanding = lazyWithRetry(() => import('./pages/InviteLanding'));

const DEFAULT_USER_DATA = {
  wallet: {
    deposit: 0,
    winnings: 0,
    bonus: 0,
  },
  isKycVerified: false,
  isAdmin: false,
  stats: {
    matchesPlayed: 0,
    totalWins: 0,
    totalKills: 0,
    totalWinnings: 0,
  }
};

const pageToPath = {
  [Page.LOGIN]: '/login',
  [Page.SIGNUP]: '/signup',
  [Page.HOME]: '/home',
  [Page.TOURNAMENTS]: '/tournaments',
  [Page.JOIN_MATCH]: '/match',
  [Page.WALLET]: '/wallet',
  [Page.ADD_MONEY]: '/wallet/add',
  [Page.WITHDRAW]: '/wallet/withdraw',
  [Page.PROFILE]: '/profile',
  [Page.ADMIN]: '/admin',
  [Page.ADMIN_USER_PROFILE]: '/admin/user',
  [Page.ADMIN_EDIT_MATCH]: '/admin/match/edit',
  [Page.ADMIN_CREATE_MATCH]: '/admin/match/create',
  [Page.REFERRAL]: '/referral',
  [Page.PROFILE_DETAILS]: '/profile/details',
  [Page.GAME_STATS]: '/profile/stats',
  [Page.GAME_MODES]: '/game-modes',
  [Page.ADMIN_MODES]: '/admin/modes',
  [Page.LEADERBOARD]: '/leaderboard',
  [Page.MATCH_DETAILS]: '/match-details',
  [Page.GIFT_CARD]: '/gift-card',
  [Page.RULES]: '/rules',
  [Page.STAFF]: '/staff'
};

const pathToPage: Record<string, Page> = {
  '/login': Page.LOGIN,
  '/signup': Page.SIGNUP,
  '/home': Page.HOME,
  '/tournaments': Page.TOURNAMENTS,
  '/match': Page.JOIN_MATCH,
  '/match-details': Page.MATCH_DETAILS,
  '/wallet': Page.WALLET,
  '/wallet/add': Page.ADD_MONEY,
  '/wallet/withdraw': Page.WITHDRAW,
  '/profile': Page.PROFILE,
  '/admin': Page.ADMIN,
  '/admin/user': Page.ADMIN_USER_PROFILE,
  '/admin/match/edit': Page.ADMIN_EDIT_MATCH,
  '/admin/match/create': Page.ADMIN_CREATE_MATCH,
  '/referral': Page.REFERRAL,
  '/profile/details': Page.PROFILE_DETAILS,
  '/profile/stats': Page.GAME_STATS,
  '/game-modes': Page.GAME_MODES,
  '/admin/modes': Page.ADMIN_MODES,
  '/leaderboard': Page.LEADERBOARD,
  '/gift-card': Page.GIFT_CARD,
  '/rules': Page.RULES,
  '/staff': Page.STAFF
};

function readReferralCookie(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('sheru_ref='));
  return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : '';
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pathname]);
  return null;
}

interface ProtectedRouteProps {
  children: React.ReactNode;
  loading: boolean;
  isLoggedIn: boolean;
  hasAuthSession: boolean;
  authBlockedMessage: string | null;
  user: User | null;
  isUserBlocked: boolean;
  isUnderMaintenance: boolean;
  appName: string;
  logoUrl: string;
  maintenance: any;
  isBannedSupportOpen: boolean;
  setIsBannedSupportOpen: (open: boolean) => void;
  handleLogout: () => void;
}

function ProtectedRoute({
  children,
  loading,
  isLoggedIn,
  hasAuthSession,
  authBlockedMessage,
  user,
  isUserBlocked,
  isUnderMaintenance,
  appName,
  logoUrl,
  maintenance,
  isBannedSupportOpen,
  setIsBannedSupportOpen,
  handleLogout,
}: ProtectedRouteProps) {
  if (loading) {
    return (
      <div className="fixed inset-0 z-40 w-full h-[100dvh] bg-[#070a12] flex flex-col items-center justify-center">
        <div className="w-9 h-9 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-neutral-400">Initializing Arena...</p>
      </div>
    );
  }
  if (authBlockedMessage && !user) {
    return <Navigate to="/login" replace />;
  }
  if (!isLoggedIn && !hasAuthSession && !auth.currentUser) {
    return <Navigate to="/login" replace />;
  }
  if (!user) {
    return (
      <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#070a12] flex flex-col items-center justify-center">
        <div className="w-9 h-9 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-neutral-400">Loading profile...</p>
      </div>
    );
  }
  if (isUserBlocked) {
    return (
      <div className="min-h-[100dvh] bg-[#07080d] text-white flex flex-col items-center justify-center px-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 mb-5">
          <Ban size={32} />
        </div>
        <h2 className="text-xl font-extrabold tracking-tight mb-2">Account Blocked</h2>
        <p className="text-sm text-zinc-400 max-w-xs leading-relaxed mb-6">
          Your account ({user?.username}) has been suspended by the administrator. Please contact customer support for assistance.
        </p>
        <div className="w-full max-w-xs space-y-3">
          <button
            type="button"
            onClick={() => setIsBannedSupportOpen(true)}
            className="w-full min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Headphones size={18} />
            Contact Support
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[48px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut size={17} />
            Sign Out
          </button>
        </div>
        <SupportModal isOpen={isBannedSupportOpen} onClose={() => setIsBannedSupportOpen(false)} />
      </div>
    );
  }
  if (isUnderMaintenance) {
    return (
      <div className="min-h-[100dvh] bg-[#070b14] text-white flex flex-col items-center justify-center px-5 py-8 text-center">
        <div className="w-full max-w-sm bg-[#0d1526] border border-amber-500/25 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-center gap-2">
            <div className="w-8 h-8 rounded-full overflow-hidden border border-amber-500/40 bg-black shrink-0">
              <SafeImage src={logoUrl} alt={appName} className="w-full h-full object-contain" showLoader={false} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest text-amber-400">
              {appName}
            </span>
          </div>

          {maintenance.imageUrl ? (
            <div className="w-full aspect-video rounded-2xl overflow-hidden border border-white/10 bg-black shadow-lg">
              <SafeImage
                src={maintenance.imageUrl}
                alt={maintenance.title || 'App Maintenance'}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
              <Wrench size={30} />
            </div>
          )}

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-black uppercase tracking-widest">
              <Wrench size={11} /> Under Maintenance
            </span>
            <h2 className="text-lg sm:text-xl font-black tracking-tight text-white">
              {maintenance.title || 'Scheduled App Maintenance'}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed whitespace-pre-line">
              {maintenance.message || 'We are upgrading servers & tournament rooms. We will be back shortly!'}
            </p>
          </div>

          <div className="space-y-2.5 pt-2">
            {maintenance.actionUrl && (
              <button
                type="button"
                onClick={() => openExternalSafely(maintenance.actionUrl)}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-105 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20"
              >
                <ExternalLink size={15} />
                <span>{maintenance.buttonText || 'Join Updates Channel'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsBannedSupportOpen(true)}
              className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
            >
              <Headphones size={16} />
              <span>Contact Support</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[42px] rounded-xl bg-transparent hover:bg-white/5 border border-white/10 text-zinc-400 hover:text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
        <SupportModal isOpen={isBannedSupportOpen} onClose={() => setIsBannedSupportOpen(false)} />
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { maintenance, logoUrl, appName } = useBranding();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [hasAuthSession, setHasAuthSession] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const [joinedMatchIds, setJoinedMatchIds] = useState<string[]>([]);
  const [authBlockedMessage, setAuthBlockedMessage] = useState<string | null>(null);
  const [isBannedSupportOpen, setIsBannedSupportOpen] = useState(false);

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
  }, []);

  useEffect(() => {
    let unsubscribeUser: (() => void) | null = null;
    let unsubscribeRegs: (() => void) | null = null;
    let unsubscribeStaff: (() => void) | null = null;

    const seedDatabase = async (email: string, uid: string) => {
      const admins = ["akashrana1736@gmail.com"];
      const adminUids = ["GPKoi6Urg4gAHDsqyH4ohwrtgCn1"];
      if (!admins.includes(email) && !adminUids.includes(uid)) return;
      try {
        // Independence seeding for games
        const gamesSnap = await getDocs(collection(db, 'games'));
        if (gamesSnap.empty) {
          const batch = writeBatch(db);
          GAMES.forEach(game => {
            batch.set(doc(db, 'games', game.id), game);
          });
          await batch.commit();
          console.log('Games seeded');
        }

        // Seeding comprehensive Esports Rules & Fair Play sections if missing
        const rulesSnap = await getDocs(collection(db, 'gameRules'));
        const existingRuleIds = new Set(rulesSnap.docs.map((d) => d.id));
        const defaultRules = [
          {
            id: 'fair_play',
            title: 'Rules & Fair Play',
            type: 'Rules & Fair Play',
            category: 'Fair Play & Terms',
            rules: [
              'Zero Tolerance for Hacks: Aimbots, wallhacks, ESP, config/data scripts, GFX tools, or modified APKs result in instant permanent ban and prize forfeiture.',
              'Mobile & Tablet Only: PC emulators, keyboard-mouse adapters, and external triggers are strictly prohibited across standard rooms.',
              'One Account Per Player: Multiple accounts on the same device to farm referral bonuses or occupy extra slots are not permitted.',
              'Exact In-Game Name & UID: Join custom rooms strictly with your registered IGN/UID. Unregistered or mismatched players may be kicked before start without refund.',
              'Slot Discipline: Sit only in your confirmed booked slot inside the custom room. Changing slots may lead to kick or disqualification.',
              'Room ID & Password Confidentiality: Credentials unlock 10–15 minutes before match time. Sharing Room ID/Password with non-joined players causes instant disqualification.',
              'Screenshot & Screen-Recording Proof: Keep clear victory/kill scoreboard screenshots ready for 30 minutes after match end for prize verification or dispute claims.',
              '100% Refund Guarantee: If Admin cancels a contest due to technical or room issues, 100% of your entry fee is refunded back to your wallet automatically.',
              'Respect & Final Authority: Toxic chat, teaming with enemies, or intentional bug abuse is banned. Admin decisions on disputes and rewards are final.'
            ]
          },
          {
            id: 'battle_royale',
            title: 'Battle Royale',
            type: 'Battle Royale',
            rules: [
              'Mobile & tablet players only; emulators and third-party aim tools are strictly prohibited.',
              'Minimum ID Level 40+ recommended unless stated otherwise in match details.',
              'Teaming with opponents in Solo, Duo, or Squad matches leads to immediate disqualification without refund.',
              'Join the custom room 10 minutes before match time and stay in your assigned slot.',
              'Kill rewards and Booyah rank prizes are verified and distributed from the final match scorecard.',
              'Bug/glitch abuse (under-map hiding or wall exploits) results in instant disqualification.',
              'Save the final result screenshot for any dispute review within 30 minutes of completion.'
            ]
          },
          {
            id: 'clash_squad',
            title: 'Clash Squad',
            type: 'Clash Squad',
            rules: [
              'Sit in your confirmed slot side (Team A / Team B) matching your registration.',
              'Only weapons and throwables permitted by the contest settings (e.g. No Grenade / Limited Ammo) may be used.',
              'Intentional AFK, friendly sabotage, or rooftop/out-of-zone glitching is strictly prohibited.',
              'Emulators, hacks, scripts, and modded clients lead to permanent account ban.',
              'Match tie-breakers or disconnects follow standard custom room completion rules; Admin decision is final.'
            ]
          },
          {
            id: 'lone_wolf',
            title: 'Lone Wolf',
            type: 'Lone Wolf',
            rules: [
              '1v1 and 2v2 fair duel — zero tolerance for hacks, scripts, or teaming.',
              'Mobile & tablet devices only; PC emulators are not allowed.',
              'Follow room-specific restrictions (e.g. One-Tap Headshot / Sniper Only / Limited Gloo Wall).',
              'Do not deliberately stall rounds or camp outside playable duel zones.',
              'Capture the final victory screen for instant verification and prize settlement.'
            ]
          },
          {
            id: 'custom_room',
            title: 'Custom Room',
            type: 'Custom Room',
            rules: [
              'Read the match title and description carefully for gun, character skill, and grenade restrictions.',
              'Enter the room using the exact IGN/UID submitted during slot registration.',
              'Do not invite friends or spectate inside custom rooms unless approved by the Admin.',
              'Violating room presets or cheating voids all match winnings immediately.'
            ]
          }
        ];
        const missingRules = defaultRules.filter(rule => !existingRuleIds.has(rule.id));
        if (missingRules.length > 0) {
          const batch = writeBatch(db);
          missingRules.forEach(rule => {
            batch.set(doc(db, 'gameRules', rule.id), rule);
          });
          await batch.commit();
        }

        // Seeding app settings
        const settingsSnap = await getDoc(doc(db, 'appSettings', 'referral_support'));
        if (!settingsSnap.exists()) {
          await setDoc(doc(db, 'appSettings', 'referral_support'), {
            referral: {
              baseUrl: window.location.origin,
              perReferralReward: 50,
              rewardType: 'bonus',
              depositPercentage: 50,
              bonusPercentage: 50,
              newUserReward: 10
            },
            support: {
              whatsapp: 'https://wa.me/910000000000',
              telegram: 'https://t.me/sheruesports',
              email: 'support@sheruesports.com'
            }
          });
          console.log('App settings seeded');
        }

        // Seeding initial Game Modes from constants
        const modesSnap = await getDocs(collection(db, 'gameModes'));
        if (modesSnap.empty) {
          const { GAME_MODES_DATA } = await import('./constants');
          const batch = writeBatch(db);
          Object.entries(GAME_MODES_DATA).forEach(([gameId, modes]) => {
            modes.forEach((mode, index) => {
              const modeId = `${gameId}_${mode.id}`;
              batch.set(doc(db, 'gameModes', modeId), {
                ...mode,
                gameId,
                order: index
              });
            });
          });
          await batch.commit();
          console.log('Game modes seeded from constants');
        }
      } catch (error) {
        console.error('Error seeding database:', error);
      }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubscribeUser) {
        unsubscribeUser();
        unsubscribeUser = null;
      }
      if (unsubscribeRegs) {
        unsubscribeRegs();
        unsubscribeRegs = null;
      }
      if (unsubscribeStaff) {
        unsubscribeStaff();
        unsubscribeStaff = null;
      }

      if (firebaseUser) {
        setHasAuthSession(true);
        let initialDataLoaded = false;
        const userDocRef = doc(db, 'users', firebaseUser.uid);

        unsubscribeStaff = onSnapshot(
          doc(db, 'staff', firebaseUser.uid),
          (staffSnap) => {
            if (staffSnap.exists()) {
              const sData = staffSnap.data() as any;
              setStaffProfile({
                id: staffSnap.id,
                uid: sData.uid || staffSnap.id,
                username: sData.username || 'Staff Member',
                email: sData.email || '',
                roleLabel: sData.roleLabel || 'Staff',
                isActive: sData.isActive === true,
                permissions: {
                  viewDashboard: Boolean(sData.permissions?.viewDashboard),
                  manageMatches: Boolean(sData.permissions?.manageMatches),
                  manageUsers: Boolean(sData.permissions?.manageUsers),
                  manageWithdrawals: Boolean(sData.permissions?.manageWithdrawals),
                  manageNotifications: Boolean(sData.permissions?.manageNotifications),
                  manageContent: Boolean(sData.permissions?.manageContent),
                },
                addedBy: sData.addedBy,
                addedByEmail: sData.addedByEmail,
                createdAt: sData.createdAt,
                updatedAt: sData.updatedAt,
              });
            } else {
              setStaffProfile(null);
            }
          },
          () => {
            setStaffProfile(null);
          }
        );

        const loadInitialUserData = () => {
          if (initialDataLoaded) return;
          initialDataLoaded = true;

          seedDatabase(firebaseUser.email || '', firebaseUser.uid);

          const regQuery = query(collection(db, 'registrations'), where('userId', '==', firebaseUser.uid));
          unsubscribeRegs = onSnapshot(
            regQuery,
            (regSnap) => {
              const activeMatchIds = Array.from(
                new Set(
                  regSnap.docs
                    .filter((d) => d.data().status !== 'cancelled')
                    .map((d) => d.data().tournamentId)
                    .filter((tid): tid is string => typeof tid === 'string' && tid.length > 0)
                )
              );
              setJoinedMatchIds(activeMatchIds);
            },
            (error) => {
              console.error('Error listening to registrations:', error);
            }
          );
        };
        
        // Listen for user changes (balance, etc.)
        unsubscribeUser = onSnapshot(userDocRef, async (userDoc) => {
          if (userDoc.exists()) {
            const data = userDoc.data() as any;
            
            // Migration check: if user doesn't have the new wallet structure
            if (!data.wallet) {
              console.log("Migrating user wallet structure...");
              const migratedWallet = {
                deposit: data.walletBalance || 0,
                winnings: data.winnings || 0,
                bonus: data.bonus || 0
              };
              
              if (data.walletBalance === undefined && data.winnings === undefined && data.bonus === undefined) {
                Object.assign(migratedWallet, DEFAULT_USER_DATA.wallet);
              }

              try {
                const batch = writeBatch(db);
                batch.update(userDocRef, { wallet: migratedWallet });
                await batch.commit();
              } catch (migErr) {
                console.warn("Wallet migration skipped:", migErr);
              }
              data.wallet = migratedWallet;
            }

            const isVerifiedAdminEmail =
              Boolean(firebaseUser.emailVerified) &&
              (firebaseUser.email || '').toLowerCase() === 'akashrana1736@gmail.com';
            const isOwnerAdmin =
              firebaseUser.uid === 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1' ||
              isVerifiedAdminEmail;

            if (isOwnerAdmin && data.isAdmin !== true) {
              updateDoc(userDocRef, { isAdmin: true }).catch(() => {});
            }

            const computedRefCode = getUserReferralCode(data.username, userDoc.id, data.referralCode);
            if (!data.referralCode && computedRefCode) {
              updateDoc(userDocRef, { referralCode: computedRefCode }).catch(() => {});
            }

            setUser({
              id: userDoc.id,
              ...data,
              referralCode: computedRefCode,
              isAdmin: Boolean(data.isAdmin || isOwnerAdmin),
            } as User);
            setIsLoggedIn(true);
            setAuthBlockedMessage(null);
            setLoading(false);

            loadInitialUserData();

            // Process referral rewards if eligible
            if (data.referredBy && !data.referralClaimed) {
              processReferralReward(data, firebaseUser.uid);
            }
            
            // Immediate redirect to home if on login/signup/invite pages
            const livePath = window.location.pathname;
            if (
              livePath === '/login' ||
              livePath === '/signup' ||
              livePath === '/' ||
              livePath.startsWith('/invite/')
            ) {
              navigate('/home');
            }
          } else {
            // For Google Auth or unexpected cases, create default profile
            const isAdmin =
              firebaseUser.uid === 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1' ||
              (Boolean(firebaseUser.emailVerified) &&
                (firebaseUser.email || '').toLowerCase() === 'akashrana1736@gmail.com');
            const params = new URLSearchParams(window.location.search);
            const referredBy: string | null =
              params.get('ref')?.trim() ||
              safeStorageGet('sheru_esports_ref')?.trim() ||
              readReferralCookie().trim() ||
              null;
            let deviceId = safeStorageGet('sheru_esports_device_id');
            if (!deviceId) {
              deviceId = Math.random().toString(36).substring(2) + Date.now().toString(36);
              safeStorageSet('sheru_esports_device_id', deviceId);
            }
            const defaultUsername = firebaseUser.displayName || `Gamer_${firebaseUser.uid.slice(0, 5)}`;
            let ipRegisterData: { ipMasked?: string; ipDocId?: string } = {};
            if (!isAdmin) {
              try {
                const idToken = await firebaseUser.getIdToken();
                const regRes = await fetch('/api/auth/ip-guard', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                  },
                  body: JSON.stringify({
                    action: 'register',
                    email: (firebaseUser.email || '').toLowerCase(),
                    username: defaultUsername,
                  }),
                });
                const regJson = await regRes.json().catch(() => ({}));
                if (regRes.status === 403 && (regJson.code === 'IP_LIMIT_REACHED' || regJson.code === 'IP_BLOCKED')) {
                  const errMsg = regJson.error || 'Maximum accounts per IP limit reached. Request Admin permission first.';
                  try {
                    sessionStorage.setItem(
                      'sheru_ip_limit_block',
                      JSON.stringify({
                        code: regJson.code,
                        message: errMsg,
                        accountCount: regJson.accountCount,
                        maxAllowed: regJson.maxAllowed,
                        ipMasked: regJson.ipMasked,
                        requestStatus: regJson.requestStatus,
                        email: firebaseUser.email || '',
                        username: defaultUsername,
                      })
                    );
                  } catch {
                    // ignore storage errors
                  }
                  await firebaseUser.delete().catch(() => {});
                  await auth.signOut().catch(() => {});
                  setAuthBlockedMessage(errMsg);
                  setLoading(false);
                  return;
                }
                if (regRes.ok) {
                  ipRegisterData = {
                    ipMasked: regJson.ipMasked,
                    ipDocId: regJson.ipDocId,
                  };
                }
              } catch {
                // ignore offline IP guard failure
              }
            }

            const newUser: User = {
              username: defaultUsername,
              email: firebaseUser.email || '',
              phone: firebaseUser.phoneNumber || '',
              referralCode: getUserReferralCode(defaultUsername, firebaseUser.uid),
              ...DEFAULT_USER_DATA,
              isAdmin: isAdmin
            };
            try {
              await setDoc(userDocRef, {
                ...newUser,
                referredBy,
                deviceId,
                registrationIp: ipRegisterData.ipMasked || '',
                lastIp: ipRegisterData.ipMasked || '',
                ipDocId: ipRegisterData.ipDocId || '',
                referralClaimed: false,
                referralPromptShown: Boolean(referredBy) || isAdmin,
                createdAt: serverTimestamp(),
              });
            } catch (createErr) {
              handleFirestoreError(createErr, OperationType.CREATE, `users/${firebaseUser.uid}`);
              setAuthBlockedMessage('Firestore permissions are locked on "sheru-esports". Publish firestore.rules in Firebase Console → Firestore Database → Rules, then try again.');
              setLoading(false);
            }
            // Snapshot will pick this up
          }
        }, (error) => {
          handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
          setIsLoggedIn(false);
          setUser(null);
          setAuthBlockedMessage('Firestore permissions are locked on "sheru-esports". Publish firestore.rules in Firebase Console → Firestore Database → Rules, then try again.');
          setLoading(false);
        });
      } else {
        setHasAuthSession(false);
        setIsLoggedIn(false);
        setUser(null);
        setStaffProfile(null);
        setAuthBlockedMessage(null);
        setJoinedMatchIds([]);
        const currentPathname = window.location.pathname;
        const isPublicRoute =
          ['/login', '/signup', '/download'].includes(currentPathname) ||
          currentPathname.startsWith('/invite/') ||
          currentPathname.startsWith('/download');
        if (!isPublicRoute) {
          navigate('/login');
        }
        setLoading(false);
      }
    });

    const safetyLoadingTimer = setTimeout(() => {
      setLoading((prev) => (prev ? false : prev));
    }, 5500);

    return () => {
      clearTimeout(safetyLoadingTimer);
      unsubscribeAuth();
      if (unsubscribeUser) unsubscribeUser();
      if (unsubscribeRegs) unsubscribeRegs();
      if (unsubscribeStaff) unsubscribeStaff();
    };
  }, []);

  const handleLogin = useCallback(() => {
    setAuthBlockedMessage(null);
    if (auth.currentUser) {
      setHasAuthSession(true);
    }
    navigate('/home', { replace: true });
  }, [navigate]);

  const handleLogout = async () => {
    try {
      Object.keys(sessionStorage).forEach((k) => {
        if (k.startsWith('sheru_login_popup_seen_')) {
          sessionStorage.removeItem(k);
        }
      });
    } catch {
      // ignore storage errors
    }
    await auth.signOut();
    navigate('/login');
  };

  const handlePageChange = useCallback((page: Page, id?: string) => {
    let path = pageToPath[page];
    if (id) {
      if (page === Page.TOURNAMENTS) path = `${path}/${id}`;
      else if (page === Page.JOIN_MATCH) path = `${path}/${id}`;
      else if (page === Page.MATCH_DETAILS) path = `${path}/${id}`;
      else if (page === Page.ADMIN_USER_PROFILE) path = `${path}/${id}`;
      else if (page === Page.ADMIN_EDIT_MATCH) path = `${path}/${id}`;
      else if (page === Page.ADMIN_CREATE_MATCH) path = `${path}/${id}`;
      else if (page === Page.GAME_MODES) path = `${path}/${id}`;
    }
    navigate(path);
  }, [navigate]);

  const handleJoinSuccess = (matchId: string) => {
    setJoinedMatchIds(prev => (prev.includes(matchId) ? prev : [...prev, matchId]));
  };

  const processReferralReward = async (currentUser: any, uid: string) => {
    if (!currentUser.referredBy || currentUser.referralClaimed) return;

    console.log("Checking referral reward for user:", currentUser.username);
    try {
      const settingsSnap = await getDoc(doc(db, 'appSettings', 'referral_support'));
      if (!settingsSnap.exists()) return;
      const settings = settingsSnap.data();
      const refSettings = settings.referral;
      if (!refSettings) return;

      // Find referrer by unique referralCode first, fallback to username
      let referrerSnap = await getDocs(
        query(collection(db, 'users'), where('referralCode', '==', currentUser.referredBy.toUpperCase()))
      );
      if (referrerSnap.empty) {
        referrerSnap = await getDocs(
          query(collection(db, 'users'), where('username', '==', currentUser.referredBy))
        );
      }
      if (referrerSnap.empty) {
        await updateDoc(doc(db, 'users', uid), { referralClaimed: true });
        return;
      }

      // Device check: Are there other users with this deviceId who already claimed?
      const qDevice = query(collection(db, 'users'), where('deviceId', '==', currentUser.deviceId || 'unknown'));
      const deviceSnap = await getDocs(qDevice);
      const deviceAlreadyClaimed = deviceSnap.docs.some((d) => d.id !== uid && d.data().referralClaimed === true);
      if (deviceAlreadyClaimed) {
        console.warn("Fraud alert: Device already used for referral reward");
        await updateDoc(doc(db, 'users', uid), { referralClaimed: true });
        safeStorageRemove('sheru_esports_ref');
        return;
      }
      
      const referrerDoc = referrerSnap.docs[0];
      const referrerId = referrerDoc.id;

      // Prevent self-referral
      if (referrerId === uid) {
        await updateDoc(doc(db, 'users', uid), { referralClaimed: true });
        safeStorageRemove('sheru_esports_ref');
        return;
      }

      const refReward = Number(refSettings.perReferralReward || 0);
      const newUserReward = Number(refSettings.newUserReward || 0);
      const batch = writeBatch(db);

      // 1. Reward Referrer
      if (refReward > 0) {
        const referrerUpdate: any = {};
        if (refSettings.rewardType === 'deposit') {
          referrerUpdate['wallet.deposit'] = increment(refReward);
        } else if (refSettings.rewardType === 'bonus') {
          referrerUpdate['wallet.bonus'] = increment(refReward);
        } else if (refSettings.rewardType === 'both') {
          const depPercentage = Number(refSettings.depositPercentage ?? 50);
          const depAmount = (refReward * depPercentage) / 100;
          const bonusAmount = refReward - depAmount;
          if (depAmount > 0) referrerUpdate['wallet.deposit'] = increment(depAmount);
          if (bonusAmount > 0) referrerUpdate['wallet.bonus'] = increment(bonusAmount);
        }

        if (Object.keys(referrerUpdate).length > 0) {
          batch.update(doc(db, 'users', referrerId), referrerUpdate);
          batch.set(doc(collection(db, 'transactions')), {
            userId: referrerId,
            type: 'bonus',
            amount: refReward,
            status: 'completed',
            title: `Referral Reward: ${currentUser.username}`,
            createdAt: serverTimestamp()
          });
        }
      }

      // 2. Reward New User
      if (newUserReward > 0) {
        batch.update(doc(db, 'users', uid), {
          'wallet.bonus': increment(newUserReward),
          referralClaimed: true,
          referralPromptShown: true,
        });
        
        batch.set(doc(collection(db, 'transactions')), {
          userId: uid,
          type: 'bonus',
          amount: newUserReward,
          status: 'completed',
          title: `Referral Bonus (from ${currentUser.referredBy})`,
          createdAt: serverTimestamp()
        });
      } else {
        batch.update(doc(db, 'users', uid), { referralClaimed: true, referralPromptShown: true });
      }

      await batch.commit();

      const notifEntries = buildReferralNotificationBatchEntries({
        referrerId,
        newUserId: uid,
        newUserName: currentUser.username || 'Player',
        referredCode: currentUser.referredBy,
        refReward,
        newUserReward,
      });
      void Promise.allSettled(
        notifEntries.map((entry) => setDoc(doc(db, 'notifications', entry.id), entry.data))
      );

      safeStorageRemove('sheru_esports_ref');
      try {
        document.cookie = 'sheru_ref=; max-age=0; path=/; SameSite=Lax';
      } catch {
        // ignore cookie clear errors
      }
      console.log("Referral rewards processed successfully");
    } catch (err) {
      console.error("Error processing referral reward:", err);
    }
  };

  if (loading && !showSplash) {
    return (
      <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#070a12] flex flex-col items-center justify-center">
        <div className="w-11 h-11 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-xs font-black uppercase tracking-widest text-neutral-400">Initializing Arena...</p>
      </div>
    );
  }

  // Derive currentPage for components that still need it
  const currentPath = location.pathname;
  let currentPage = Page.HOME;
  for (const [path, page] of Object.entries(pathToPage)) {
    if (currentPath.startsWith(path)) {
      currentPage = page;
      break;
    }
  }

  const isUserBlocked = Boolean(user?.isBanned && !user?.isAdmin);
  const isUnderMaintenance = Boolean(maintenance?.enabled && !user?.isAdmin);

  const guardProps = {
    loading,
    isLoggedIn,
    hasAuthSession,
    authBlockedMessage,
    user,
    isUserBlocked,
    isUnderMaintenance,
    appName,
    logoUrl,
    maintenance,
    isBannedSupportOpen,
    setIsBannedSupportOpen,
    handleLogout,
  };

  // Pages that display header/nav
  const isLandingWebsite =
    location.pathname.startsWith('/invite/') || location.pathname.startsWith('/download');
  const showChrome =
    isLoggedIn &&
    !isUserBlocked &&
    !isUnderMaintenance &&
    !['/login', '/signup'].includes(location.pathname) &&
    !isLandingWebsite;
  const showHeader =
    showChrome &&
    ![
      '/home',
      '/tournaments',
      '/match/',
      '/match-details/',
      '/wallet/add',
      '/wallet/withdraw',
      '/admin',
      '/staff',
      '/referral',
      '/gift-card',
      '/profile/details',
      '/profile/stats',
      '/game-modes',
      '/profile',
      '/rules',
    ].some((p) => location.pathname.startsWith(p));
  const showNav =
    showChrome &&
    !['/match/', '/match-details/', '/admin', '/staff'].some((p) =>
      location.pathname.startsWith(p)
    );

  const routeFallback = (
    <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#070a12] flex flex-col items-center justify-center">
      <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
      <p className="mt-3 text-[10px] font-black uppercase tracking-widest text-neutral-400">Loading...</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-background relative selection:bg-primary/20">
      <AnimatePresence>
        {showSplash && (
          <SplashScreen
            isReady={!loading}
            onFinish={handleSplashFinish}
          />
        )}
      </AnimatePresence>
      <ScrollToTop />
      <OfflineIndicator />
      {isLoggedIn && user && !isUserBlocked && !isUnderMaintenance && (
        <GlobalNotificationListener 
          user={user} 
          joinedMatchIds={joinedMatchIds} 
          onPageChange={handlePageChange} 
        />
      )}
      {isLoggedIn && user?.isAdmin && maintenance?.enabled && (
        <div className="mx-auto max-w-lg bg-amber-500 text-black px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider sticky top-0 z-50">
          <div className="flex items-center gap-1.5 truncate">
            <Wrench size={12} className="shrink-0" />
            <span className="truncate">Maintenance Mode Active (Users Blocked)</span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="px-2 py-0.5 bg-black text-amber-400 rounded-md shrink-0"
          >
            Manage
          </button>
        </div>
      )}
      {showHeader && !loading && <Header user={user!} onPageChange={handlePageChange} />}
      
      <main
        className={
          isLandingWebsite
            ? 'w-full min-h-screen bg-background overflow-x-hidden'
            : 'mx-auto max-w-lg min-h-screen bg-background overflow-x-hidden'
        }
      >
        <RouteErrorBoundary>
          <Suspense fallback={routeFallback}>
            <Routes location={location}>
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route path="/login" element={<Auth onLogin={handleLogin} externalError={authBlockedMessage} />} />
            <Route path="/signup" element={<Auth onLogin={handleLogin} externalError={authBlockedMessage} />} />
            <Route path="/download" element={<InviteLanding isLoggedIn={isLoggedIn} />} />
            <Route path="/invite/:refCode" element={<InviteLanding isLoggedIn={isLoggedIn} />} />
              
              <Route path="/home" element={
                <ProtectedRoute {...guardProps}>
                  <Home user={user} onPageChange={handlePageChange} joinedMatchIds={joinedMatchIds} />
                </ProtectedRoute>
              } />

              <Route path="/game-modes/:gameId" element={
                <ProtectedRoute {...guardProps}>
                  <GameModes onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />
              
              <Route path="/tournaments" element={
                <ProtectedRoute {...guardProps}>
                  <Tournaments onPageChange={handlePageChange} joinedMatchIds={joinedMatchIds} />
                </ProtectedRoute>
              } />
              
              <Route path="/tournaments/:gameId" element={
                <ProtectedRoute {...guardProps}>
                  <Tournaments onPageChange={handlePageChange} joinedMatchIds={joinedMatchIds} />
                </ProtectedRoute>
              } />

              <Route path="/match-details/:id" element={
                <ProtectedRoute {...guardProps}>
                  <MatchDetails 
                    user={user!}
                    onPageChange={handlePageChange} 
                    joinedMatchIds={joinedMatchIds}
                  />
                </ProtectedRoute>
              } />

              <Route path="/match/:id" element={
                <ProtectedRoute {...guardProps}>
                  <JoinMatch 
                    user={user!}
                    onPageChange={handlePageChange} 
                    joinedMatchIds={joinedMatchIds}
                    onJoinSuccess={handleJoinSuccess}
                  />
                </ProtectedRoute>
              } />

              <Route path="/wallet" element={
                <ProtectedRoute {...guardProps}>
                  <WalletPage user={user} onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/wallet/add" element={
                <ProtectedRoute {...guardProps}>
                  <AddMoney onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/wallet/withdraw" element={
                <ProtectedRoute {...guardProps}>
                  <Withdraw user={user} onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/profile" element={
                <ProtectedRoute {...guardProps}>
                  <ProfilePage user={user} staffProfile={staffProfile} onPageChange={handlePageChange} onLogout={handleLogout} />
                </ProtectedRoute>
              } />

              <Route path="/profile/details" element={
                <ProtectedRoute {...guardProps}>
                  <ProfileDetails user={user!} onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/profile/stats" element={
                <ProtectedRoute {...guardProps}>
                  <GameStats user={user!} onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/referral" element={
                <ProtectedRoute {...guardProps}>
                  <ReferralPage user={user!} onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/gift-card" element={
                <ProtectedRoute {...guardProps}>
                  <GiftCardPage user={user!} onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="/admin" element={
                <ProtectedRoute {...guardProps}>
                  <AdminPage onPageChange={handlePageChange} staffProfile={staffProfile} />
                </ProtectedRoute>
              } />

              <Route path="/staff" element={
                <ProtectedRoute {...guardProps}>
                  <AdminPage onPageChange={handlePageChange} staffProfile={staffProfile} isStaffRoute />
                </ProtectedRoute>
              } />

              <Route path="/admin/user/:id" element={
                <ProtectedRoute {...guardProps}>
                  <AdminUserDetail onPageChange={handlePageChange} staffProfile={staffProfile} />
                </ProtectedRoute>
              } />

              <Route path="/admin/match/edit/:id" element={
                <ProtectedRoute {...guardProps}>
                  <AdminEditMatch onPageChange={handlePageChange} staffProfile={staffProfile} />
                </ProtectedRoute>
              } />

              <Route path="/admin/match/create" element={
                <ProtectedRoute {...guardProps}>
                  <AdminCreateMatch onPageChange={handlePageChange} staffProfile={staffProfile} />
                </ProtectedRoute>
              } />

              <Route path="/admin/match/create/:duplicateId" element={
                <ProtectedRoute {...guardProps}>
                  <AdminCreateMatch onPageChange={handlePageChange} staffProfile={staffProfile} />
                </ProtectedRoute>
              } />

              <Route path="/admin/modes" element={
                <ProtectedRoute {...guardProps}>
                  <AdminModes onPageChange={handlePageChange} staffProfile={staffProfile} />
                </ProtectedRoute>
              } />

              <Route path="/leaderboard" element={
                <ProtectedRoute {...guardProps}>
                  <Leaderboard />
                </ProtectedRoute>
              } />

              <Route path="/rules" element={
                <ProtectedRoute {...guardProps}>
                  <RulesPage onPageChange={handlePageChange} />
                </ProtectedRoute>
              } />

              <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </main>

      {showNav && (
        <BottomNav 
          currentPage={currentPage} 
          onPageChange={handlePageChange} 
          user={user}
        />
      )}
      
      {/* Global Background Glow */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-lg h-full pointer-events-none -z-10 overflow-hidden">
        <div className="absolute top-[-10%] left-[-20%] w-[80%] h-[40%] bg-primary/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-20%] w-[80%] h-[40%] bg-secondary/10 blur-[120px] rounded-full" />
      </div>
    </div>
  );
}
