import React, { Component, useState, useEffect, useRef, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, Shield, Users, Trophy, DollarSign, Settings, 
  Search, Ban, Unlock, Wallet, Plus, Minus, Trash2, 
  Clock, Map as MapIcon, Users as UsersIcon, LogOut,
  CheckCircle2, AlertCircle, Loader2, Save, RefreshCw,
  Edit2, Copy, Upload, Gamepad2, Key, Check, CheckCheck,
  ListChecks, FileText, Sparkles, PlusCircle, RotateCcw,
  Filter, ChevronUp, ChevronDown, ChevronRight, Send, Bell, Image as ImageIcon,
  Ticket, Megaphone, XCircle, Landmark, Smartphone, Wrench, Globe,
  Eye, EyeOff, Zap, Repeat, Layers
} from 'lucide-react';
import { Page, User, Tournament, Banner, PaymentGateway, GiftCard, Game, IpLimitRecord, IpAccessRequest, StaffMember, AutoMatchSchedule } from '../types';
import { GAMES } from '../constants';
import { db, auth, storage, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatMatchTime } from '../utils/dateUtils';
import {
  getMsUntilNextMidnight,
  syncDueAutoMatchSchedules,
  toggleAutoRepeatForMatch,
} from '../utils/autoMatchScheduler';
import {
  buildModeFolders,
  ModeFolder,
  toggleModeAutoRepeat,
} from '../utils/matchModeResolver';
import SafeImage from '../components/SafeImage';
import { uploadOriginalImage } from '../utils/imageCompressor';
import AdminNotificationsTab from '../components/AdminNotificationsTab';
import AdminWebAppBuilderTab from '../components/AdminWebAppBuilderTab';
import AdminStaffTab from '../components/AdminStaffTab';
import AdminModes from './AdminModes';
import { useBranding, DEFAULT_APP_NAME, DEFAULT_APP_LOGO } from '../context/BrandingContext';
import {
  notifyWithdrawalOutcome,
  notifyAdminWalletUpdate,
  notifyRoomCredentials,
  notifyMatchCancelled,
  notifyMatchResult,
} from '../utils/notificationService';

import { 
  collection, doc, onSnapshot, updateDoc, deleteDoc,
  addDoc, serverTimestamp, runTransaction, writeBatch,
  query, where, orderBy, getDoc, getDocs, increment, setDoc, limit, deleteField
} from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface AdminPageProps {
  onPageChange: (page: Page, id?: string) => void;
  staffProfile?: StaffMember | null;
  isStaffRoute?: boolean;
}

enum AdminTab {
  DASHBOARD = 'dashboard',
  GAMES = 'games',
  MODES = 'modes',
  MATCHES = 'matches',
  NOTIFICATIONS = 'notifications',
  USERS = 'users',
  STAFF = 'staff',
  TRANSACTIONS = 'transactions',
  GIFTCARDS = 'gift cards',
  RULES = 'rules',
  REFERRAL = 'referral',
  SETTINGS = 'settings',
  BANNERS = 'banners',
  PAYMENT = 'payment',
  IP_SECURITY = 'ip security',
  WEBAPP_BUILDER = 'webapp builder'
}

// Built-in rule presets for various game modes and sections
const RULE_PRESETS: Record<string, { title: string; category: string; rules: string[] }> = {
  fair_play: {
    title: 'Rules & Fair Play',
    category: 'Fair Play & Integrity',
    rules: [
      'Zero Tolerance Anti-Cheat: Aimbot, ESP, wallhacks, auto-headshot scripts, config/OBB edits, macro tools, or modded APKs result in an immediate permanent account & device ban with wallet forfeiture.',
      'Mobile & Tablet Only: Emulators, PC/Mac clients, keyboard-mouse adapters, and external triggers are strictly banned unless an event is explicitly labeled PC-Allowed.',
      'Verified In-Game Identity: You must join the custom room using the exact IGN/UID registered in the match. Unregistered names or impostor accounts will be kicked without refund.',
      'Strict Slot Discipline: Sit ONLY in the exact slot number assigned to your registration. Sitting in another player’s slot results in removal before match start.',
      'Single Account Per Device: Creating duplicate/smurf accounts to farm bonuses, multi-join slots, or bypass bans will terminate all linked profiles.',
      'No Teaming or Win-Trading: Cross-team collaboration, feeding kills, or intentional throwing violates competitive integrity and voids all prizes.',
      'Proof & Dispute Window: Raise result or cheater disputes within 15 minutes of match completion with full-screen victory screenshot and continuous screen-recording / killcam proof.',
      'Instant Refund & Admin Finality: Cancelled matches automatically refund 100% of entry fees to your deposit wallet. All tournament referee decisions are final and binding.'
    ]
  },
  battle_royale: {
    title: 'Battle Royale (BR)',
    category: 'Battle Royale',
    rules: [
      'Account Eligibility: Minimum in-game Level 40+ required (Free Fire / BGMI / CODM) and career headshot percentage under 70% to pass anti-smurf screening.',
      'Lobby Reporting Time: Room ID & Password go live 10–15 minutes before start time. Players must join at least 2 minutes before launch; late entries are forfeited.',
      'Device & Network: Strictly mobile/tablet devices with stable connection. No rematch or refund is issued for individual game crashes or high ping.',
      'Anti-Teaming & Stream Sniping: Teaming across opposing solos/duos/squads is strictly banned and leads to instant disqualification + account suspension.',
      'Per-Kill & Rank Scoring: Kills and survival placements are verified strictly from the final official post-match scoreboard.',
      'Glitch & Bug Abuse: Exploiting map textures, invisible walls, out-of-zone healing bugs, or roof gloo-traps forfeits match winnings.',
      'Mandatory Victory Proof: Winners or disputing players must keep an uncropped final scorecard screenshot clearly displaying IGN, kills, and placement.',
      'Prize Crediting & Refunds: Verified prizes credit directly to your Winnings Wallet within 15–30 minutes. Admin-cancelled rooms trigger 100% instant fee refunds.'
    ]
  },
  clash_squad: {
    title: 'Clash Squad / TDM Arena',
    category: 'Clash Squad',
    rules: [
      'Squad & Account Eligibility: Minimum Level 40+ profile and career headshot rate below 70%. Full squad/duo must register valid IGNs prior to room lock.',
      'Preset Room Configuration: Character skills, gun attributes, limited/unlimited ammo, and round counts follow the exact match card description.',
      'Weapon & Throwables Discipline: Respect room bans (e.g. No Grenade, No Flashbang, No M1887, No Double Vector). Breaking weapon restrictions causes instant round/match loss.',
      'No Spawn Camping or Map Glitches: Climbing prohibited roofs, out-of-bounds glitch spots, or infinite gloo-wall trapping is forbidden.',
      'Match Disconnects: Matches will not restart after round 1 begins unless server-wide crash occurs and Admin orders a replay.',
      'Victory Verification: Winning team captain must capture the final match summary screen showing round scores and player names.',
      'Automated Prize Settlement: Once Admin verifies results, the winning pool is distributed to the winning team’s wallets.'
    ]
  },
  lone_wolf: {
    title: 'Lone Wolf (1v1 / 2v2)',
    category: 'Lone Wolf',
    rules: [
      'Account Check: Minimum Level 30+ profile and fair career stats (max 75% headshot rate) required.',
      'Pure Mobile Showdown: Only touch-screen mobile/tablet play permitted. Triggers, emulators, and mouse adapters result in instant disqualification.',
      'Duel Conduct: No deliberate stalling outside the play zone, glitch exploiting, or intentional round-throwing.',
      'Custom Gun Modes: Follow the weapon class rule posted on the match card (e.g. One-Tap Headshot, Sniper Only, Shotgun Only).',
      'AFK / No-Show Policy: Failure to enter the lobby within 5 minutes of Room ID publication counts as a walkover forfeit.',
      'Proof & Payout: Capture the final win screen screenshot for dispute protection. Verified prizes credit within 10–15 minutes.'
    ]
  },
  custom_room: {
    title: 'Custom Room & Scrims',
    category: 'Custom Room',
    rules: [
      'Universal Fair Play: All zero-tolerance anti-cheat, anti-emulator, and anti-teaming rules apply across every custom room.',
      'Room Slot Compliance: Enter the exact assigned slot shown on your match ticket. Moving slots without Admin permission leads to kick.',
      'Custom Room Ruleset: Ammo limits, loadouts, fall damage, and character skills follow the posted match details.',
      'Spectator & Host Authority: Never occupy observer/spectator slots unless invited as an official tournament caster.',
      'Dispute Submission: Submit continuous screen recording plus final scoreboard screenshot for any cheater claim.',
      'Guaranteed Refund Protection: If room creation fails or Admin cancels the contest, 100% of your entry fee returns immediately.'
    ]
  },
  sniper_only: {
    title: 'Sniper Only Challenge',
    category: 'Sniper Only',
    rules: [
      'Approved Weapons Only: Only bolt-action / heavy Sniper Rifles (AWM, Kar98k, M82B, M24, AWM-Y) are allowed.',
      'Sidearm & Melee Ban: Using pistols, SMGs, ARs, shotguns, pan/katana, or offensive grenades causes instant 0-point disqualification.',
      'Mobile Touch Only: No emulators, macro double-switch scripts, or third-party crosshairs allowed.',
      'Mandatory Proof: Final damage and kill feed screenshot must be retained for prize verification.'
    ]
  },
  four_v_four: {
    title: '4v4 Clash Duel',
    category: '4v4 Clash',
    rules: [
      'Squad Readiness: All 4 registered teammates must join the custom room at least 2 minutes before lock.',
      'Exact IGN Verification: Substitutes not listed on the registration roster are not allowed to play.',
      'Fair Terrain Play: No sky-walking, roof bugs, or gloo-wall out-of-bounds exploits.',
      'Match Settlement: First squad to reach the target round count wins; submit final scoreboard proof on dispute.'
    ]
  },
  one_v_one: {
    title: '1v1 Duel Arena',
    category: '1v1 Duel',
    rules: [
      'Head-to-Head Fair Play: Mobile/tablet only; no scripts, macros, or emulator spoofing.',
      'Weapon Compliance: Adhere strictly to the match title weapon rules (e.g. Desert Eagle only, Shotgun only, or All-Gun).',
      'Active Engagement: No intentional zone camping or gloo-wall trapping bugs.',
      'Proof & Verification: Keep final victory screenshot in case opponent challenges result.'
    ]
  }
};

interface AdminErrorBoundaryProps {
  onReset: () => void;
  children: ReactNode;
}

interface AdminErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class AdminSectionErrorBoundary extends Component<AdminErrorBoundaryProps, AdminErrorBoundaryState> {
  declare props: Readonly<AdminErrorBoundaryProps>;
  public state: AdminErrorBoundaryState = { hasError: false, errorMsg: '' };

  static getDerivedStateFromError(error: Error): AdminErrorBoundaryState {
    return { hasError: true, errorMsg: error?.message || 'Section failed to render' };
  }

  componentDidCatch(error: Error) {
    console.error('Admin section error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 bg-neutral-900 border border-red-500/30 rounded-3xl text-center space-y-3">
          <AlertCircle size={28} className="text-red-400 mx-auto" />
          <h3 className="text-sm font-black uppercase text-white">Section Interrupted</h3>
          <p className="text-xs text-neutral-400">{this.state.errorMsg}</p>
          <button
            type="button"
            onClick={() => this.props.onReset()}
            className="px-4 py-2.5 rounded-xl bg-purple-600 text-white text-xs font-black uppercase tracking-wider"
          >
            Reload Admin Tab
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function AdminPage({ onPageChange, staffProfile, isStaffRoute }: AdminPageProps) {
  const [boundaryResetTick, setBoundaryResetTick] = useState(0);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  const currentUid = auth.currentUser?.uid || '';
  const currentEmail = (auth.currentUser?.email || '').toLowerCase();
  const isOwnerAdmin =
    currentUid === 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1' ||
    currentEmail === 'akashrana1736@gmail.com';
  const isActiveStaff = !isOwnerAdmin && Boolean(staffProfile?.isActive);
  const staffPerms = staffProfile?.permissions;

  const canViewDashboard = isOwnerAdmin || Boolean(staffPerms?.viewDashboard);
  const canManageMatches = isOwnerAdmin || Boolean(staffPerms?.manageMatches);
  const canManageUsers = isOwnerAdmin || Boolean(staffPerms?.manageUsers);
  const canManageWithdrawals = isOwnerAdmin || Boolean(staffPerms?.manageWithdrawals);
  const canManageNotifications = isOwnerAdmin || Boolean(staffPerms?.manageNotifications);
  const canManageContent = isOwnerAdmin || Boolean(staffPerms?.manageContent);

  const allowedTabs = React.useMemo<AdminTab[]>(() => {
    if (isOwnerAdmin) return Object.values(AdminTab);
    if (!isActiveStaff) return [];
    const list: AdminTab[] = [];
    if (canViewDashboard) list.push(AdminTab.DASHBOARD);
    if (canManageContent) list.push(AdminTab.GAMES, AdminTab.MODES);
    if (canManageMatches) list.push(AdminTab.MATCHES);
    if (canManageNotifications) list.push(AdminTab.NOTIFICATIONS);
    if (canManageUsers) list.push(AdminTab.USERS);
    if (canManageWithdrawals) list.push(AdminTab.TRANSACTIONS);
    if (canManageContent) list.push(AdminTab.GIFTCARDS, AdminTab.RULES, AdminTab.BANNERS);
    return list;
  }, [
    isOwnerAdmin,
    isActiveStaff,
    canViewDashboard,
    canManageContent,
    canManageMatches,
    canManageNotifications,
    canManageUsers,
    canManageWithdrawals,
  ]);

  const [activeTab, setActiveTabState] = useState<AdminTab>(() => {
    try {
      const saved = sessionStorage.getItem('sheru_admin_active_tab');
      if (saved && (Object.values(AdminTab) as string[]).includes(saved)) {
        return saved as AdminTab;
      }
    } catch {
      // ignore storage errors
    }
    return AdminTab.DASHBOARD;
  });

  const setActiveTab = (tab: AdminTab) => {
    setActiveTabState(tab);
    try {
      sessionStorage.setItem('sheru_admin_active_tab', tab);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [allowedTabs, activeTab]);
  const [visibleUsersLimit, setVisibleUsersLimit] = useState(40);
  const [visibleMatchesLimit, setVisibleMatchesLimit] = useState(40);
  const [visibleTxLimit, setVisibleTxLimit] = useState(40);
  const [users, setUsers] = useState<User[]>([]);
  const [matches, setMatches] = useState<Tournament[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState<{ isOpen: boolean, matchId: string }>({ isOpen: false, matchId: '' });
  const [isResultModalOpen, setIsResultModalOpen] = useState(false);
  const [selectedMatchResults, setSelectedMatchResults] = useState<Tournament | null>(null);
  const [playerResults, setPlayerResults] = useState<Record<string, number>>({}); // userId -> value (kills or rank)
  const [playerPositionResults, setPlayerPositionResults] = useState<Record<string, number>>({}); // userId -> rank (for PER KILL matches)
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Dynamic Rules State for All Game Mode Sections
  const [gameRulesDocs, setGameRulesDocs] = useState<Record<string, { id: string; title: string; category?: string; section?: string; rules: string[]; updatedAt?: any }>>({});
  const [gameModesList, setGameModesList] = useState<any[]>([]);
  const [activeRuleTab, setActiveRuleTab] = useState<string>('battle_royale');
  const [activeSectionTitle, setActiveSectionTitle] = useState<string>('Battle Royale');
  const [activeSectionCategory, setActiveSectionCategory] = useState<string>('Battle Royale');
  const [ruleText, setRuleText] = useState('');
  const [ruleList, setRuleList] = useState<string[]>([]);
  const [ruleEditMode, setRuleEditMode] = useState<'interactive' | 'raw'>('interactive');
  const [newSingleRuleText, setNewSingleRuleText] = useState('');
  const [isAddSectionModalOpen, setIsAddSectionModalOpen] = useState(false);
  const [newSectionForm, setNewSectionForm] = useState({ title: '', category: '', template: 'battle_royale' });

  // Room ID & Password Declaration State
  const [isDeclareRoomModalOpen, setIsDeclareRoomModalOpen] = useState(false);
  const [selectedDeclareRoomMatch, setSelectedDeclareRoomMatch] = useState<Tournament | null>(null);
  const [declareRoomForm, setDeclareRoomForm] = useState({
    roomId: '',
    roomPassword: '',
    setStatusLive: true,
    customNotes: '',
    sendNotificationOnRoomDeclare: true
  });
  const [matchStatusFilter, setMatchStatusFilter] = useState<'all' | 'upcoming' | 'ongoing' | 'completed' | 'cancelled' | 'need_room' | 'room_ready'>('all');
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState<{ isOpen: boolean; match: Tournament | null }>({ isOpen: false, match: null });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [autoSchedules, setAutoSchedules] = useState<AutoMatchSchedule[]>([]);
  const [autoSchedulesReady, setAutoSchedulesReady] = useState(false);
  const [matchesReady, setMatchesReady] = useState(false);
  const [isSyncingSchedules, setIsSyncingSchedules] = useState(false);
  const autoSyncLockRef = useRef(false);
  const hasAutoSyncedInitialRef = useRef(false);
  const [selectedMatchModeKey, setSelectedMatchModeKey] = useState<string | null>(null);
  const [matchOverviewView, setMatchOverviewView] = useState<'modes' | 'all'>('modes');
  const [selectedJoinedPlayersMatch, setSelectedJoinedPlayersMatch] = useState<Tournament | null>(null);
  const [joinedPlayersSearch, setJoinedPlayersSearch] = useState('');

  const [appSettings, setAppSettings] = useState<any>(null);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [isBannerModalOpen, setIsBannerModalOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [redirectUrl, setRedirectUrl] = useState('');
  const [bannerType, setBannerType] = useState<Banner['type']>('main');
  const [bannerOrder, setBannerOrder] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [paymentGateways, setPaymentGateways] = useState<PaymentGateway[]>([]);
  const [isGatewayModalOpen, setIsGatewayModalOpen] = useState(false);
  const [editingGateway, setEditingGateway] = useState<PaymentGateway | null>(null);
  const [editingGatewayId, setEditingGatewayId] = useState<string | null>(null);
  const [gatewayActivateOnSave, setGatewayActivateOnSave] = useState(true);
  const [showGatewaySecrets, setShowGatewaySecrets] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [gatewayForm, setGatewayForm] = useState({
    name: '',
    apiKey: '',
    secretKey: '',
    merchantId: '',
    webhookSecret: '',
    upiId: ''
  });

  const navigate = useNavigate();
  const [gamesList, setGamesList] = useState<Game[]>(GAMES);
  const [selectedModesGameId, setSelectedModesGameId] = useState<string>(GAMES[0].id);
  const [matchGameFilter, setMatchGameFilter] = useState<string>('all');
  const [isGameModalOpen, setIsGameModalOpen] = useState(false);
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [gameForm, setGameForm] = useState({ id: '', title: '', image: '', players: 850 });
  const [isUploadingGameImg, setIsUploadingGameImg] = useState(false);
  const [gameUploadProgress, setGameUploadProgress] = useState(0);
  const [gameFormFeedback, setGameFormFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const gameFileInputRef = React.useRef<HTMLInputElement>(null);

  const [gatewayModalError, setGatewayModalError] = useState<string | null>(null);
  const [withdrawalActionModal, setWithdrawalActionModal] = useState<{ tx: any; action: 'confirm' | 'reject' } | null>(null);
  const [txActionFeedback, setTxActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [adminToast, setAdminToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [adminConfirm, setAdminConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showAdminToast = (type: 'success' | 'error', text: string) => {
    setAdminToast({ type, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setAdminToast(null), 4200);
  };

  // Modal back handlers
  useModalBackHandler(isDeleteConfirmOpen.isOpen, () => setIsDeleteConfirmOpen({ isOpen: false, matchId: '' }));
  useModalBackHandler(isCancelConfirmOpen.isOpen, () => setIsCancelConfirmOpen({ isOpen: false, match: null }));
  useModalBackHandler(isResultModalOpen, () => setIsResultModalOpen(false));
  useModalBackHandler(isBannerModalOpen, () => setIsBannerModalOpen(false));
  useModalBackHandler(isDeclareRoomModalOpen, () => setIsDeclareRoomModalOpen(false));
  useModalBackHandler(isAddSectionModalOpen, () => setIsAddSectionModalOpen(false));
  useModalBackHandler(isGameModalOpen, () => setIsGameModalOpen(false));
  useModalBackHandler(isGatewayModalOpen, () => setIsGatewayModalOpen(false));
  useModalBackHandler(Boolean(withdrawalActionModal), () => setWithdrawalActionModal(null));
  useModalBackHandler(Boolean(adminConfirm), () => setAdminConfirm(null));
  useModalBackHandler(Boolean(selectedJoinedPlayersMatch), () => {
    setSelectedJoinedPlayersMatch(null);
    setJoinedPlayersSearch('');
  });
  const [deletingBannerId, setDeletingBannerId] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // App Branding Settings State
  const {
    appName: activeAppName,
    logoUrl: activeLogoUrl,
    walletLimits: activeWalletLimits,
    support: activeSupport,
    announcement: activeAnnouncement,
    ranksConfig: activeRanksConfig,
    loginPopup: activeLoginPopup,
    socialMedia: activeSocialMedia,
    maintenance: activeMaintenance,
    revenueResetAt: activeRevenueResetAt,
    updateLocalBranding,
    updateLocalWalletLimits,
    updateLocalSupport,
    updateLocalAnnouncement,
    updateLocalRanksConfig,
    updateLocalLoginPopup,
    updateLocalSocialMedia,
    updateLocalMaintenance,
    updateLocalRevenueResetAt
  } = useBranding();
  const [brandingName, setBrandingName] = useState(activeAppName);
  const [brandingLogo, setBrandingLogo] = useState(activeLogoUrl);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [brandingFeedback, setBrandingFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const logoFileInputRef = React.useRef<HTMLInputElement>(null);

  // Maintenance Mode Settings State
  const [maintenanceForm, setMaintenanceForm] = useState({
    enabled: activeMaintenance.enabled,
    title: activeMaintenance.title || 'Scheduled App Maintenance',
    message: activeMaintenance.message || '',
    imageUrl: activeMaintenance.imageUrl || '',
    buttonText: activeMaintenance.buttonText || 'Join Telegram Updates',
    actionUrl: activeMaintenance.actionUrl || '',
  });
  const [isUploadingMaintImg, setIsUploadingMaintImg] = useState(false);
  const [maintenanceFeedback, setMaintenanceFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const maintFileInputRef = React.useRef<HTMLInputElement>(null);

  // Profile Social Media Links State
  const [socialMediaForm, setSocialMediaForm] = useState({
    enabled: activeSocialMedia.enabled,
    instagram: activeSocialMedia.instagram,
    instagramEnabled: activeSocialMedia.instagramEnabled,
    youtube: activeSocialMedia.youtube,
    youtubeEnabled: activeSocialMedia.youtubeEnabled,
    telegram: activeSocialMedia.telegram,
    telegramEnabled: activeSocialMedia.telegramEnabled,
    whatsappChannel: activeSocialMedia.whatsappChannel,
    whatsappChannelEnabled: activeSocialMedia.whatsappChannelEnabled,
    discord: activeSocialMedia.discord,
    discordEnabled: activeSocialMedia.discordEnabled,
    facebook: activeSocialMedia.facebook,
    facebookEnabled: activeSocialMedia.facebookEnabled,
    x: activeSocialMedia.x,
    xEnabled: activeSocialMedia.xEnabled,
  });
  const [socialMediaFeedback, setSocialMediaFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Deposit & Withdrawal Limits State
  const [minDepositInput, setMinDepositInput] = useState<string>(String(activeWalletLimits.minDeposit));
  const [maxDepositInput, setMaxDepositInput] = useState<string>(String(activeWalletLimits.maxDeposit || 10000));
  const [minWithdrawInput, setMinWithdrawInput] = useState<string>(String(activeWalletLimits.minWithdraw));
  const [maxWithdrawInput, setMaxWithdrawInput] = useState<string>(String(activeWalletLimits.maxWithdraw || 50000));
  const [limitsFeedback, setLimitsFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Customer Support Channels State
  const [supportForm, setSupportForm] = useState({
    whatsapp: activeSupport.whatsapp,
    whatsappEnabled: activeSupport.whatsappEnabled,
    telegram: activeSupport.telegram,
    telegramEnabled: activeSupport.telegramEnabled,
    email: activeSupport.email,
    emailEnabled: activeSupport.emailEnabled,
  });
  const [supportFeedback, setSupportFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Notice Bar (Above Banner) Settings State
  const [announcementForm, setAnnouncementForm] = useState({
    enabled: activeAnnouncement.enabled,
    text: activeAnnouncement.text,
    actionType: activeAnnouncement.actionType,
    actionUrl: activeAnnouncement.actionUrl,
  });
  const [announcementFeedback, setAnnouncementFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Post-Login Welcome Popup Settings State
  const [loginPopupForm, setLoginPopupForm] = useState({
    enabled: activeLoginPopup.enabled,
    title: activeLoginPopup.title,
    message: activeLoginPopup.message,
    imageUrl: activeLoginPopup.imageUrl,
    buttonText: activeLoginPopup.buttonText || 'Got It',
    actionUrl: activeLoginPopup.actionUrl,
  });
  const [isUploadingPopupImg, setIsUploadingPopupImg] = useState(false);
  const [loginPopupFeedback, setLoginPopupFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const loginPopupFileInputRef = React.useRef<HTMLInputElement>(null);

  // Ranks & Leaderboard Settings State
  const [ranksForm, setRanksForm] = useState({
    isVisible: activeRanksConfig.isVisible,
    title: activeRanksConfig.title,
    subtitle: activeRanksConfig.subtitle,
    defaultPeriod: activeRanksConfig.defaultPeriod,
    minWinnings: String(activeRanksConfig.minWinnings || 0),
    rank1Prize: activeRanksConfig.rank1Prize,
    rank2Prize: activeRanksConfig.rank2Prize,
    rank3Prize: activeRanksConfig.rank3Prize,
  });
  const [ranksFeedback, setRanksFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Gift Cards State
  const [giftCards, setGiftCards] = useState<GiftCard[]>([]);
  const [giftCardForm, setGiftCardForm] = useState({
    code: '',
    amount: '50',
    walletType: 'deposit' as 'deposit' | 'bonus',
    maxUses: '10',
    title: '',
  });
  const [giftCardFeedback, setGiftCardFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Separated Transactions Tab State
  const [txSection, setTxSection] = useState<'withdrawals' | 'deposits' | 'matches' | 'bonuses' | 'all'>('withdrawals');
  const [txSearch, setTxSearch] = useState('');

  // Users Tab Filter
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'blocked'>('all');

  // IP Multi-Account Security & Permission Queue State
  const [ipLimits, setIpLimits] = useState<IpLimitRecord[]>([]);
  const [ipAccessRequests, setIpAccessRequests] = useState<IpAccessRequest[]>([]);
  const [securityIpForm, setSecurityIpForm] = useState({
    enabled: true,
    maxAccountsPerIp: '2',
  });
  const [ipActionFeedback, setIpActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [ipSearch, setIpSearch] = useState('');

  const compressBannerToDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read banner image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid banner image file.'));
        img.onload = () => {
          const maxWidth = 1280;
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let quality = 0.84;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > 550000 && quality > 0.45) {
            quality -= 0.12;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          resolve(out);
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setBannerError(null);
    setUploadProgress(15);

    try {
      // Compress locally first so fallback data URL never exceeds Firestore's 1MB limit
      const compressedDataUrl = await compressBannerToDataUrl(file);
      setUploadProgress(50);

      let finalUrl = compressedDataUrl;
      try {
        const uploadedUrl = await uploadOriginalImage(file, (progress) => {
          setUploadProgress(Math.max(50, progress));
        });
        // Only use external URL if ImgBB / cloud hosted https URL; avoid ephemeral /uploads/ paths or >600KB raw base64
        if (uploadedUrl.startsWith('https://') || uploadedUrl.startsWith('http://')) {
          finalUrl = uploadedUrl;
        }
      } catch {
        // Fallback silently to crisp compressed DataURL which works across all hosts
      }

      setImageUrl(finalUrl);
      setUploadProgress(100);
    } catch (error: any) {
      console.error('Banner Upload Error:', error);
      setBannerError(error?.message || 'Upload failed, try another image or paste an image URL.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const compressDataUrlIfHuge = (
    dataUrl: string,
    maxLength = 240000,
    maxDim = 960
  ): Promise<string> => {
    return new Promise((resolve) => {
      if (!dataUrl.startsWith('data:image') || dataUrl.length <= maxLength) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        let curMaxDim = maxDim;
        let out = dataUrl;
        for (let pass = 0; pass < 3; pass++) {
          const scale = Math.min(1, curMaxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let quality = 0.82;
          out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > maxLength && quality > 0.35) {
            quality -= 0.12;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          if (out.length <= maxLength) break;
          curMaxDim = Math.round(curMaxDim * 0.72);
        }
        resolve(out);
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  };

  const resizeLogoIfHuge = (dataUrl: string): Promise<string> => {
    return compressDataUrlIfHuge(dataUrl, 180000, 384);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingLogo(true);
    setBrandingFeedback(null);
    try {
      const uploaded = await uploadOriginalImage(file);
      const safeLogoUrl = await resizeLogoIfHuge(uploaded);
      setBrandingLogo(safeLogoUrl);
      setBrandingFeedback({ type: 'success', text: 'Logo uploaded. Click Save App Branding to apply.' });
    } catch (err) {
      console.error('Logo upload failed:', err);
      setBrandingFeedback({ type: 'error', text: 'Logo upload failed. Try another image or paste an image URL.' });
    } finally {
      setIsUploadingLogo(false);
      if (logoFileInputRef.current) logoFileInputRef.current.value = '';
    }
  };

  const handleSaveBranding = async () => {
    const cleanName = brandingName.trim() || DEFAULT_APP_NAME;
    const rawLogo = brandingLogo.trim() || DEFAULT_APP_LOGO;
    const cleanLogo = await resizeLogoIfHuge(rawLogo);
    setIsProcessing(true);
    setBrandingFeedback(null);
    try {
      await setDoc(
        doc(db, 'appSettings', 'referral_support'),
        {
          branding: {
            appName: cleanName,
            logoUrl: cleanLogo,
            updatedAt: serverTimestamp(),
          },
        },
        { merge: true }
      );
      setBrandingName(cleanName);
      setBrandingLogo(cleanLogo);
      updateLocalBranding({ appName: cleanName, logoUrl: cleanLogo });
      setBrandingFeedback({ type: 'success', text: 'App name and logo updated across the app!' });
    } catch (e: any) {
      console.error('Failed to save branding:', e);
      setBrandingFeedback({ type: 'error', text: e?.message || 'Failed to save app branding.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveWalletLimits = async () => {
    const minDep = Math.round(Number(minDepositInput) || 0);
    const maxDep = Math.round(Number(maxDepositInput) || 0);
    const minWith = Math.round(Number(minWithdrawInput) || 0);
    const maxWith = Math.round(Number(maxWithdrawInput) || 0);
    if (!Number.isFinite(minDep) || !Number.isFinite(maxDep) || !Number.isFinite(minWith) || !Number.isFinite(maxWith) || minDep < 1 || minWith < 1) {
      setLimitsFeedback({ type: 'error', text: 'Enter valid amounts (minimum ₹1).' });
      return;
    }
    if (maxDep < minDep) {
      setLimitsFeedback({ type: 'error', text: 'Max Deposit must be greater than or equal to Min Deposit.' });
      return;
    }
    if (maxWith < minWith) {
      setLimitsFeedback({ type: 'error', text: 'Max Withdrawal must be greater than or equal to Min Withdrawal.' });
      return;
    }
    setIsProcessing(true);
    setLimitsFeedback(null);
    try {
      await setDoc(
        doc(db, 'appSettings', 'referral_support'),
        {
          walletLimits: {
            minDeposit: minDep,
            maxDeposit: maxDep,
            minWithdraw: minWith,
            maxWithdraw: maxWith,
            updatedAt: serverTimestamp(),
          },
        },
        { merge: true }
      );
      setMinDepositInput(String(minDep));
      setMaxDepositInput(String(maxDep));
      setMinWithdrawInput(String(minWith));
      setMaxWithdrawInput(String(maxWith));
      updateLocalWalletLimits({
        minDeposit: minDep,
        maxDeposit: maxDep,
        minWithdraw: minWith,
        maxWithdraw: maxWith,
      });
      setLimitsFeedback({
        type: 'success',
        text: `Limits saved! Deposit: ₹${minDep.toLocaleString()}–₹${maxDep.toLocaleString()} · Withdraw: ₹${minWith.toLocaleString()}–₹${maxWith.toLocaleString()}`,
      });
    } catch (e: any) {
      console.error('Failed to save wallet limits:', e);
      setLimitsFeedback({ type: 'error', text: e?.message || 'Failed to save deposit/withdrawal limits.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveSupportSettings = async () => {
    setIsProcessing(true);
    setSupportFeedback(null);
    try {
      const payload = {
        whatsapp: supportForm.whatsapp.trim(),
        whatsappEnabled: Boolean(supportForm.whatsappEnabled),
        telegram: supportForm.telegram.trim(),
        telegramEnabled: Boolean(supportForm.telegramEnabled),
        email: supportForm.email.trim(),
        emailEnabled: Boolean(supportForm.emailEnabled),
      };
      await setDoc(
        doc(db, 'appSettings', 'referral_support'),
        { support: payload },
        { merge: true }
      );
      updateLocalSupport(payload);
      setSupportFeedback({ type: 'success', text: 'Customer support channels & live status updated!' });
    } catch (e: any) {
      console.error('Failed to save support settings:', e);
      setSupportFeedback({ type: 'error', text: e?.message || 'Failed to update customer support.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveAnnouncement = async () => {
    setIsProcessing(true);
    setAnnouncementFeedback(null);
    try {
      const payload = {
        enabled: Boolean(announcementForm.enabled),
        text: announcementForm.text.trim() || `${activeAppName.toUpperCase()} — MAIN RULES & TELEGRAM CHANNEL`,
        actionType: announcementForm.actionType === 'url' ? ('url' as const) : ('rules' as const),
        actionUrl: announcementForm.actionUrl.trim(),
      };
      await setDoc(
        doc(db, 'appSettings', 'referral_support'),
        { announcement: payload },
        { merge: true }
      );
      updateLocalAnnouncement(payload);
      setAnnouncementFeedback({ type: 'success', text: 'Notice bar updated successfully!' });
    } catch (e: any) {
      setAnnouncementFeedback({ type: 'error', text: e?.message || 'Failed to update notice bar.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleLoginPopupImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingPopupImg(true);
    setLoginPopupFeedback(null);
    try {
      const rawCompressed = await compressBannerToDataUrl(file);
      let finalUrl = await compressDataUrlIfHuge(rawCompressed, 240000, 960);
      try {
        const uploadedUrl = await uploadOriginalImage(file);
        if (uploadedUrl.startsWith('https://') || uploadedUrl.startsWith('http://')) {
          finalUrl = uploadedUrl;
        }
      } catch {
        // Use compressed data URL fallback
      }
      setLoginPopupForm((prev) => ({ ...prev, imageUrl: finalUrl }));
      setLoginPopupFeedback({ type: 'success', text: 'Popup image ready. Click Save Login Popup to publish.' });
    } catch (err: any) {
      setLoginPopupFeedback({ type: 'error', text: err?.message || 'Image upload failed. Try another image or URL.' });
    } finally {
      setIsUploadingPopupImg(false);
      if (loginPopupFileInputRef.current) loginPopupFileInputRef.current.value = '';
    }
  };

  const handleSaveLoginPopup = async () => {
    const rawImg = loginPopupForm.imageUrl.trim();
    const cleanTitle = loginPopupForm.title.trim();
    const cleanMessage = loginPopupForm.message.trim();

    if (loginPopupForm.enabled && !rawImg && !cleanTitle && !cleanMessage) {
      setLoginPopupFeedback({ type: 'error', text: 'Add a Title, Message, or Image before setting the popup Live.' });
      return;
    }

    setIsProcessing(true);
    setLoginPopupFeedback(null);
    try {
      const cleanImg = rawImg.startsWith('data:image')
        ? await compressDataUrlIfHuge(rawImg, 240000, 960)
        : rawImg;
      const nowVersion = Date.now();
      const payload = {
        enabled: Boolean(loginPopupForm.enabled),
        title: cleanTitle,
        message: cleanMessage,
        imageUrl: cleanImg,
        buttonText: loginPopupForm.buttonText.trim() || 'Got It',
        actionUrl: loginPopupForm.actionUrl.trim(),
        updatedAt: nowVersion,
      };
      await setDoc(doc(db, 'appSettings', 'login_popup'), payload);
      updateDoc(doc(db, 'appSettings', 'referral_support'), {
        loginPopup: deleteField(),
      }).catch(() => {});
      setLoginPopupForm((prev) => ({ ...prev, imageUrl: cleanImg }));
      updateLocalLoginPopup(payload);
      setLoginPopupFeedback({
        type: 'success',
        text: payload.enabled ? 'Login welcome popup saved & live!' : 'Login welcome popup saved (currently hidden).',
      });
    } catch (e: any) {
      setLoginPopupFeedback({ type: 'error', text: e?.message || 'Failed to save login popup.' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Game Add / Edit Image Handlers (Fixes Game Image Update Bug)
  const handleGameImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingGameImg(true);
    setGameFormFeedback(null);
    setGameUploadProgress(15);
    try {
      const localCompressed = await compressDataUrlIfHuge(await compressBannerToDataUrl(file), 220000, 720);
      setGameUploadProgress(55);
      let finalUrl = localCompressed;
      try {
        const uploadedUrl = await uploadOriginalImage(file, (p) => setGameUploadProgress(Math.max(55, p)));
        if (uploadedUrl.startsWith('https://') || uploadedUrl.startsWith('http://')) {
          finalUrl = uploadedUrl;
        }
      } catch {
        // Fallback silently to compressed DataURL within Firestore limit
      }
      setGameForm((prev) => ({ ...prev, image: finalUrl }));
      setGameUploadProgress(100);
      setGameFormFeedback({ type: 'success', text: 'Game image ready! Click Save Game to apply everywhere.' });
    } catch (err: any) {
      setGameFormFeedback({ type: 'error', text: err?.message || 'Image upload failed. Try another image or URL.' });
    } finally {
      setIsUploadingGameImg(false);
      if (gameFileInputRef.current) gameFileInputRef.current.value = '';
    }
  };

  const openAddGameModal = () => {
    setEditingGameId(null);
    setGameForm({ id: '', title: '', image: '', players: 850 });
    setGameFormFeedback(null);
    setIsGameModalOpen(true);
  };

  const openEditGameModal = (g: Game) => {
    setEditingGameId(g.id);
    setGameForm({
      id: g.id,
      title: g.title || '',
      image: g.image || '',
      players: Number(g.players ?? 850),
    });
    setGameFormFeedback(null);
    setIsGameModalOpen(true);
  };

  const handleSaveGame = async () => {
    const cleanTitle = gameForm.title.trim();
    const rawId = editingGameId || gameForm.id.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    const cleanId = rawId || cleanTitle.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    const rawImg = gameForm.image.trim();

    if (!cleanId || cleanId.length < 2) {
      setGameFormFeedback({ type: 'error', text: 'Enter a valid Game ID (letters/numbers/underscores).' });
      return;
    }
    if (!cleanTitle) {
      setGameFormFeedback({ type: 'error', text: 'Enter the game display title.' });
      return;
    }
    if (!rawImg) {
      setGameFormFeedback({ type: 'error', text: 'Upload a game thumbnail or paste an image URL.' });
      return;
    }

    setIsProcessing(true);
    setGameFormFeedback(null);
    try {
      const safeImage = rawImg.startsWith('data:image')
        ? await compressDataUrlIfHuge(rawImg, 220000, 720)
        : rawImg;

      await setDoc(
        doc(db, 'games', cleanId),
        {
          id: cleanId,
          title: cleanTitle,
          image: safeImage,
          players: Math.max(0, Math.round(Number(gameForm.players) || 0)),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setIsGameModalOpen(false);
      setEditingGameId(null);
    } catch (e: any) {
      handleFirestoreError(e, OperationType.WRITE, `games/${cleanId}`);
      setGameFormFeedback({ type: 'error', text: e?.message || 'Failed to save game. Please try again.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteGame = (g: Game) => {
    setAdminConfirm({
      title: 'Delete Game?',
      message: `Delete game "${g.title}"? Existing matches remain saved in database.`,
      confirmLabel: 'Delete Game',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await deleteDoc(doc(db, 'games', g.id));
          showAdminToast('success', `Game "${g.title}" deleted.`);
        } catch (e: any) {
          handleFirestoreError(e, OperationType.DELETE, `games/${g.id}`);
          showAdminToast('error', e?.message || 'Failed to delete game.');
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  // Maintenance Mode Handlers
  const handleMaintenanceImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingMaintImg(true);
    setMaintenanceFeedback(null);
    try {
      const rawCompressed = await compressBannerToDataUrl(file);
      let finalUrl = await compressDataUrlIfHuge(rawCompressed, 240000, 960);
      try {
        const uploadedUrl = await uploadOriginalImage(file);
        if (uploadedUrl.startsWith('https://') || uploadedUrl.startsWith('http://')) {
          finalUrl = uploadedUrl;
        }
      } catch {
        // Fallback silently to compressed data URL
      }
      setMaintenanceForm((prev) => ({ ...prev, imageUrl: finalUrl }));
      setMaintenanceFeedback({ type: 'success', text: 'Maintenance banner uploaded. Click Save Maintenance Mode to apply.' });
    } catch (err: any) {
      setMaintenanceFeedback({ type: 'error', text: err?.message || 'Image upload failed.' });
    } finally {
      setIsUploadingMaintImg(false);
      if (maintFileInputRef.current) maintFileInputRef.current.value = '';
    }
  };

  const handleSaveMaintenance = async () => {
    const cleanTitle = maintenanceForm.title.trim() || 'Scheduled App Maintenance';
    const cleanMsg = maintenanceForm.message.trim() || 'We are upgrading our servers and tournament arena. Please check back shortly!';
    const rawImg = maintenanceForm.imageUrl.trim();

    setIsProcessing(true);
    setMaintenanceFeedback(null);
    try {
      const cleanImg = rawImg.startsWith('data:image')
        ? await compressDataUrlIfHuge(rawImg, 240000, 960)
        : rawImg;
      const nowVersion = Date.now();
      const payload = {
        enabled: Boolean(maintenanceForm.enabled),
        title: cleanTitle,
        message: cleanMsg,
        imageUrl: cleanImg,
        buttonText: maintenanceForm.buttonText.trim() || 'Join Telegram Updates',
        actionUrl: maintenanceForm.actionUrl.trim(),
        updatedAt: nowVersion,
      };
      await setDoc(doc(db, 'appSettings', 'maintenance'), payload);
      setMaintenanceForm((prev) => ({ ...prev, imageUrl: cleanImg, title: cleanTitle, message: cleanMsg }));
      updateLocalMaintenance(payload);
      setMaintenanceFeedback({
        type: 'success',
        text: payload.enabled ? 'App Maintenance Mode is now LIVE for all users!' : 'Maintenance Mode saved (currently OFF).',
      });
    } catch (e: any) {
      handleFirestoreError(e, OperationType.WRITE, 'appSettings/maintenance');
      setMaintenanceFeedback({ type: 'error', text: e?.message || 'Failed to save maintenance mode.' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Profile Social Media Links Handler
  const handleSaveSocialMedia = async () => {
    setIsProcessing(true);
    setSocialMediaFeedback(null);
    try {
      const payload = {
        enabled: Boolean(socialMediaForm.enabled),
        instagram: socialMediaForm.instagram.trim(),
        instagramEnabled: Boolean(socialMediaForm.instagramEnabled),
        youtube: socialMediaForm.youtube.trim(),
        youtubeEnabled: Boolean(socialMediaForm.youtubeEnabled),
        telegram: socialMediaForm.telegram.trim(),
        telegramEnabled: Boolean(socialMediaForm.telegramEnabled),
        whatsappChannel: socialMediaForm.whatsappChannel.trim(),
        whatsappChannelEnabled: Boolean(socialMediaForm.whatsappChannelEnabled),
        discord: socialMediaForm.discord.trim(),
        discordEnabled: Boolean(socialMediaForm.discordEnabled),
        facebook: socialMediaForm.facebook.trim(),
        facebookEnabled: Boolean(socialMediaForm.facebookEnabled),
        x: socialMediaForm.x.trim(),
        xEnabled: Boolean(socialMediaForm.xEnabled),
      };
      await setDoc(
        doc(db, 'appSettings', 'referral_support'),
        { socialMedia: payload },
        { merge: true }
      );
      updateLocalSocialMedia(payload);
      setSocialMediaFeedback({ type: 'success', text: 'Profile social media links updated!' });
    } catch (e: any) {
      handleFirestoreError(e, OperationType.WRITE, 'appSettings/referral_support');
      setSocialMediaFeedback({ type: 'error', text: e?.message || 'Failed to save social media links.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveRanksConfig = async () => {
    setIsProcessing(true);
    setRanksFeedback(null);
    try {
      const payload = {
        isVisible: Boolean(ranksForm.isVisible),
        title: ranksForm.title.trim() || 'THE ARENA KINGS',
        subtitle: ranksForm.subtitle.trim() || 'Real-time Global Standings',
        defaultPeriod: ranksForm.defaultPeriod === 'monthly' ? ('monthly' as const) : ('weekly' as const),
        minWinnings: Math.max(0, Number(ranksForm.minWinnings) || 0),
        rank1Prize: ranksForm.rank1Prize.trim(),
        rank2Prize: ranksForm.rank2Prize.trim(),
        rank3Prize: ranksForm.rank3Prize.trim(),
      };
      await setDoc(
        doc(db, 'appSettings', 'referral_support'),
        { ranksConfig: payload },
        { merge: true }
      );
      updateLocalRanksConfig(payload);
      setRanksFeedback({ type: 'success', text: 'Ranks & Leaderboard settings saved!' });
    } catch (e: any) {
      setRanksFeedback({ type: 'error', text: e?.message || 'Failed to save ranks settings.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleResetRanksStandings = () => {
    setAdminConfirm({
      title: 'Reset Leaderboard?',
      message: 'Reset current Weekly/Monthly leaderboard standings from right now?',
      confirmLabel: 'Reset Standings',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        setRanksFeedback(null);
        try {
          await setDoc(
            doc(db, 'appSettings', 'referral_support'),
            { ranksConfig: { ranksResetAt: serverTimestamp() } },
            { merge: true }
          );
          updateLocalRanksConfig({ ranksResetAt: Date.now() });
          setRanksFeedback({ type: 'success', text: 'Leaderboard period standings reset!' });
        } catch (e: any) {
          setRanksFeedback({ type: 'error', text: e?.message || 'Failed to reset standings.' });
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleResetRevenue = () => {
    setAdminConfirm({
      title: 'Reset Revenue Counter?',
      message: 'Reset dashboard Revenue counter to ₹0 starting from now? (Transaction logs stay preserved)',
      confirmLabel: 'Reset Revenue',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await setDoc(
            doc(db, 'appSettings', 'referral_support'),
            { adminStats: { revenueResetAt: serverTimestamp() } },
            { merge: true }
          );
          updateLocalRevenueResetAt(Date.now());
          showAdminToast('success', 'Dashboard Revenue counter reset to ₹0.');
        } catch (e: any) {
          showAdminToast('error', e?.message || 'Failed to reset revenue.');
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleDeleteUser = (u: User) => {
    if (!u.id) return;
    if (!isOwnerAdmin) {
      showAdminToast('error', 'Only Primary Admin can permanently delete users.');
      return;
    }
    if (u.id === auth.currentUser?.uid || u.isAdmin) {
      showAdminToast('error', 'Admin accounts cannot be deleted.');
      return;
    }
    setAdminConfirm({
      title: 'Delete User Permanently?',
      message: `Delete user "${u.username}" (${u.email}) permanently?`,
      confirmLabel: 'Delete User',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await deleteDoc(doc(db, 'users', u.id!));
          if (selectedUser?.id === u.id) setSelectedUser(null);
          showAdminToast('success', `User "${u.username}" deleted.`);
        } catch (e: any) {
          showAdminToast('error', e?.message || 'Failed to delete user.');
          handleFirestoreError(e, OperationType.DELETE, `users/${u.id}`);
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleConfirmWithdrawal = (txItem: any) => {
    if (!txItem?.id || isProcessing) return;
    setTxActionFeedback(null);
    setWithdrawalActionModal({ tx: txItem, action: 'confirm' });
  };

  const handleRejectWithdrawal = (txItem: any) => {
    if (!txItem?.id || !txItem?.userId || isProcessing) return;
    setTxActionFeedback(null);
    setWithdrawalActionModal({ tx: txItem, action: 'reject' });
  };

  const processWithdrawalAction = async () => {
    if (!withdrawalActionModal || isProcessing) return;
    const { tx: txItem, action } = withdrawalActionModal;
    if (!txItem?.id) return;

    setIsProcessing(true);
    setTxActionFeedback(null);
    try {
      if (action === 'confirm') {
        await updateDoc(doc(db, 'transactions', txItem.id), {
          status: 'completed',
          adminNote: 'Confirmed by Admin',
          updatedAt: serverTimestamp(),
        });
        if (txItem.userId) {
          void notifyWithdrawalOutcome({
            userId: txItem.userId,
            amount: Number(txItem.amount || 0),
            status: 'completed',
            destination: txItem.payoutDetails?.upiId || txItem.payoutDetails?.bankName,
          });
        }
        setWithdrawalActionModal(null);
        setTxActionFeedback({
          type: 'success',
          text: `Payout of ₹${Number(txItem.amount || 0).toLocaleString()} confirmed for ${txItem.userName || txItem.userId}.`,
        });
      } else {
        if (!txItem.userId) {
          throw new Error('User ID missing on transaction.');
        }
        const refundAmount = Number(txItem.amount || 0);
        await runTransaction(db, async (tx) => {
          const txRef = doc(db, 'transactions', txItem.id);
          const uRef = doc(db, 'users', txItem.userId);
          const txSnap = await tx.get(txRef);
          if (!txSnap.exists()) throw new Error('Withdrawal transaction not found.');
          const currentStatus = String(txSnap.data()?.status || '').toLowerCase();
          if (currentStatus !== 'pending') {
            throw new Error(`Withdrawal is already ${currentStatus || 'processed'}.`);
          }

          const uSnap = await tx.get(uRef);

          tx.update(txRef, {
            status: 'failed',
            adminNote: 'Rejected & Refunded by Admin',
            updatedAt: serverTimestamp(),
          });

          if (uSnap.exists()) {
            tx.update(uRef, {
              'wallet.winnings': increment(refundAmount),
            });
          } else {
            tx.set(
              uRef,
              { wallet: { deposit: 0, winnings: refundAmount, bonus: 0 } },
              { merge: true }
            );
          }

          const refundRef = doc(collection(db, 'transactions'));
          tx.set(refundRef, {
            userId: txItem.userId,
            userName: txItem.userName || 'Player',
            userEmail: txItem.userEmail || '',
            type: 'refund',
            amount: refundAmount,
            status: 'completed',
            title: 'Withdrawal Rejected Refund',
            createdAt: serverTimestamp(),
          });
        });
        void notifyWithdrawalOutcome({
          userId: txItem.userId,
          amount: refundAmount,
          status: 'rejected',
        });
        setWithdrawalActionModal(null);
        setTxActionFeedback({
          type: 'success',
          text: `Withdrawal of ₹${refundAmount.toLocaleString()} rejected and refunded to ${txItem.userName || 'user'}'s Winnings Wallet.`,
        });
      }
    } catch (e: any) {
      const msg = e?.message || `Failed to ${action} withdrawal.`;
      setWithdrawalActionModal(null);
      setTxActionFeedback({ type: 'error', text: msg });
      handleFirestoreError(e, OperationType.UPDATE, `transactions/${txItem.id}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCreateGiftCard = async () => {
    const cleanCode = giftCardForm.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const amount = Math.round(Number(giftCardForm.amount) || 0);
    const maxUses = Math.max(1, Math.round(Number(giftCardForm.maxUses) || 1));

    if (!cleanCode || cleanCode.length < 3) {
      setGiftCardFeedback({ type: 'error', text: 'Code must be at least 3 letters/numbers (e.g. SHERU100).' });
      return;
    }
    if (amount < 1) {
      setGiftCardFeedback({ type: 'error', text: 'Enter a valid amount (minimum ₹1).' });
      return;
    }

    setIsProcessing(true);
    setGiftCardFeedback(null);
    try {
      await setDoc(doc(db, 'giftCards', cleanCode), {
        code: cleanCode,
        amount,
        walletType: giftCardForm.walletType,
        maxUses,
        usedCount: 0,
        redeemedBy: [],
        isActive: true,
        title: giftCardForm.title.trim() || `Gift Card ₹${amount}`,
        createdAt: serverTimestamp(),
      });
      setGiftCardForm({ code: '', amount: '50', walletType: 'deposit', maxUses: '10', title: '' });
      setGiftCardFeedback({ type: 'success', text: `Gift card "${cleanCode}" (₹${amount}) created!` });
    } catch (e: any) {
      setGiftCardFeedback({ type: 'error', text: e?.message || 'Failed to create gift card.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleToggleGiftCard = async (card: GiftCard) => {
    try {
      await updateDoc(doc(db, 'giftCards', card.id), { isActive: !card.isActive });
      showAdminToast('success', `Gift card "${card.code}" ${card.isActive ? 'paused' : 'activated'}.`);
    } catch (e: any) {
      showAdminToast('error', e?.message || 'Failed to update gift card.');
    }
  };

  const handleDeleteGiftCard = (card: GiftCard) => {
    setAdminConfirm({
      title: 'Delete Gift Card?',
      message: `Delete gift card "${card.code}" permanently?`,
      confirmLabel: 'Delete Card',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'giftCards', card.id));
          showAdminToast('success', `Gift card "${card.code}" deleted.`);
        } catch (e: any) {
          showAdminToast('error', e?.message || 'Failed to delete gift card.');
        }
      },
    });
  };

  // Real-time listeners (strictly scoped by Primary Admin or active Staff permissions)
  useEffect(() => {
    if (!currentUid) {
      onPageChangeRef.current(Page.HOME);
      return;
    }

    let isCancelled = false;
    const unsubs: Array<() => void> = [];

    const startListeners = (
      owner: boolean,
      perms?: StaffMember['permissions']
    ) => {
      if (isCancelled) return;

      const allowUsers = owner || Boolean(perms?.viewDashboard || perms?.manageUsers || perms?.manageWithdrawals || perms?.manageNotifications);
      const allowMatches = owner || Boolean(perms?.viewDashboard || perms?.manageMatches || perms?.manageNotifications);
      const allowTransactions = owner || Boolean(perms?.manageWithdrawals);
      const allowRules = owner || Boolean(perms?.manageContent);
      const allowGames = owner || Boolean(perms?.manageContent || perms?.manageMatches);
      const allowModes = owner || Boolean(perms?.manageContent || perms?.manageMatches);
      const allowGiftCards = owner || Boolean(perms?.manageContent);
      const allowBanners = owner || Boolean(perms?.manageContent);
      const allowAutoSchedules = owner || Boolean(perms?.manageMatches);

      if (allowUsers) {
        unsubs.push(
          onSnapshot(query(collection(db, 'users'), limit(300)), (snapshot) => {
            setUsers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as User)));
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'users'))
        );
      } else {
        setUsers([]);
      }

      if (allowMatches) {
        unsubs.push(
          onSnapshot(query(collection(db, 'matches'), limit(200)), (snapshot) => {
            setMatches(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Tournament)));
            setMatchesReady(true);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'matches'))
        );
      } else {
        setMatches([]);
        setMatchesReady(false);
      }

      if (allowAutoSchedules) {
        unsubs.push(
          onSnapshot(query(collection(db, 'autoMatchSchedules'), limit(100)), (snapshot) => {
            const toMs = (ts: any) => (ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0);
            const rows = snapshot.docs
              .map((d) => ({ id: d.id, ...d.data() } as AutoMatchSchedule))
              .sort((a, b) => Number(b.isActive) - Number(a.isActive) || toMs(b.updatedAt) - toMs(a.updatedAt));
            setAutoSchedules(rows);
            setAutoSchedulesReady(true);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'autoMatchSchedules'))
        );
      } else {
        setAutoSchedules([]);
        setAutoSchedulesReady(false);
      }

      if (allowTransactions) {
        unsubs.push(
          onSnapshot(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(200)), (snapshot) => {
            setTransactions(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'transactions'))
        );
      } else {
        setTransactions([]);
      }

      if (allowRules) {
        unsubs.push(
          onSnapshot(collection(db, 'gameRules'), (snapshot) => {
            const docsMap: Record<string, any> = {};
            snapshot.docs.forEach(docSnap => {
              const data = docSnap.data();
              docsMap[docSnap.id] = {
                id: docSnap.id,
                title: data.title || data.section || data.type || docSnap.id.replace(/_/g, ' '),
                category: data.category || data.title || 'General',
                section: data.section || data.title || docSnap.id,
                rules: data.rules || [],
                updatedAt: data.updatedAt
              };
            });
            setGameRulesDocs(docsMap);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'gameRules'))
        );
      }

      if (allowGames) {
        unsubs.push(
          onSnapshot(collection(db, 'games'), (snapshot) => {
            const merged = new Map<string, Game>();
            GAMES.forEach((g) => merged.set(g.id, g));
            snapshot.docs.forEach((docSnap) => {
              const d = docSnap.data() as Omit<Game, 'id'>;
              merged.set(docSnap.id, { id: docSnap.id, ...d });
            });
            setGamesList(Array.from(merged.values()));
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'games'))
        );
      }

      if (allowModes) {
        unsubs.push(
          onSnapshot(collection(db, 'gameModes'), (snapshot) => {
            setGameModesList(snapshot.docs.map(docSnap => ({
              ...docSnap.data(),
              docId: docSnap.id,
              id: docSnap.data().id || docSnap.id,
            })));
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'gameModes'))
        );
      }

      unsubs.push(
        onSnapshot(doc(db, 'appSettings', 'referral_support'), (snapshot) => {
          if (snapshot.exists()) {
            const data = snapshot.data();
            setAppSettings(data);
            if (data?.branding) {
              if (data.branding.appName) setBrandingName(data.branding.appName);
              if (data.branding.logoUrl) setBrandingLogo(data.branding.logoUrl);
            }
            if (data?.walletLimits) {
              if (data.walletLimits.minDeposit) setMinDepositInput(String(data.walletLimits.minDeposit));
              if (data.walletLimits.maxDeposit) setMaxDepositInput(String(data.walletLimits.maxDeposit));
              if (data.walletLimits.minWithdraw) setMinWithdrawInput(String(data.walletLimits.minWithdraw));
              if (data.walletLimits.maxWithdraw) setMaxWithdrawInput(String(data.walletLimits.maxWithdraw));
            }
            if (data?.support) {
              setSupportForm({
                whatsapp: data.support.whatsapp ?? '',
                whatsappEnabled: data.support.whatsappEnabled !== false,
                telegram: data.support.telegram ?? '',
                telegramEnabled: data.support.telegramEnabled !== false,
                email: data.support.email ?? '',
                emailEnabled: data.support.emailEnabled !== false,
              });
            }
            if (data?.socialMedia) {
              setSocialMediaForm({
                enabled: data.socialMedia.enabled !== false,
                instagram: data.socialMedia.instagram ?? '',
                instagramEnabled: data.socialMedia.instagramEnabled !== false,
                youtube: data.socialMedia.youtube ?? '',
                youtubeEnabled: data.socialMedia.youtubeEnabled !== false,
                telegram: data.socialMedia.telegram ?? '',
                telegramEnabled: data.socialMedia.telegramEnabled !== false,
                whatsappChannel: data.socialMedia.whatsappChannel ?? '',
                whatsappChannelEnabled: data.socialMedia.whatsappChannelEnabled !== false,
                discord: data.socialMedia.discord ?? '',
                discordEnabled: data.socialMedia.discordEnabled !== false,
                facebook: data.socialMedia.facebook ?? '',
                facebookEnabled: data.socialMedia.facebookEnabled !== false,
                x: data.socialMedia.x ?? '',
                xEnabled: data.socialMedia.xEnabled !== false,
              });
            }
            if (data?.announcement) {
              setAnnouncementForm({
                enabled: data.announcement.enabled !== false,
                text: data.announcement.text ?? '',
                actionType: data.announcement.actionType === 'url' ? 'url' : 'rules',
                actionUrl: data.announcement.actionUrl ?? '',
              });
            }
            if (data?.ranksConfig) {
              setRanksForm({
                isVisible: data.ranksConfig.isVisible !== false,
                title: data.ranksConfig.title ?? 'THE ARENA KINGS',
                subtitle: data.ranksConfig.subtitle ?? 'Real-time Global Standings',
                defaultPeriod: data.ranksConfig.defaultPeriod === 'monthly' ? 'monthly' : 'weekly',
                minWinnings: String(data.ranksConfig.minWinnings ?? 0),
                rank1Prize: data.ranksConfig.rank1Prize ?? '',
                rank2Prize: data.ranksConfig.rank2Prize ?? '',
                rank3Prize: data.ranksConfig.rank3Prize ?? '',
              });
            }
            if (data?.loginPopup) {
              setLoginPopupForm({
                enabled: data.loginPopup.enabled === true,
                title: data.loginPopup.title ?? '',
                message: data.loginPopup.message ?? '',
                imageUrl: data.loginPopup.imageUrl ?? '',
                buttonText: data.loginPopup.buttonText ?? 'Got It',
                actionUrl: data.loginPopup.actionUrl ?? '',
              });
            }
          }
        }, (err) => handleFirestoreError(err, OperationType.GET, 'appSettings/referral_support'))
      );

      if (owner) {
        unsubs.push(
          onSnapshot(doc(db, 'appSettings', 'login_popup'), (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data();
              setLoginPopupForm({
                enabled: data?.enabled === true,
                title: data?.title ?? '',
                message: data?.message ?? '',
                imageUrl: data?.imageUrl ?? '',
                buttonText: data?.buttonText ?? 'Got It',
                actionUrl: data?.actionUrl ?? '',
              });
            }
          }, (err) => handleFirestoreError(err, OperationType.GET, 'appSettings/login_popup'))
        );

        unsubs.push(
          onSnapshot(doc(db, 'appSettings', 'maintenance'), (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data();
              setMaintenanceForm({
                enabled: data?.enabled === true,
                title: data?.title ?? 'Scheduled App Maintenance',
                message: data?.message ?? '',
                imageUrl: data?.imageUrl ?? '',
                buttonText: data?.buttonText ?? 'Join Telegram Updates',
                actionUrl: data?.actionUrl ?? '',
              });
            }
          }, (err) => handleFirestoreError(err, OperationType.GET, 'appSettings/maintenance'))
        );
      }

      if (allowGiftCards) {
        unsubs.push(
          onSnapshot(collection(db, 'giftCards'), (snapshot) => {
            const toMillis = (ts: any) => (ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0);
            const cards = snapshot.docs
              .map(d => ({ id: d.id, ...d.data() } as GiftCard))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setGiftCards(cards);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'giftCards'))
        );
      }

      if (allowBanners) {
        unsubs.push(
          onSnapshot(collection(db, 'banners'), (snapshot) => {
            const sorted = snapshot.docs
              .map(doc => ({ id: doc.id, ...doc.data() } as Banner))
              .sort((a, b) => (Number(a.order ?? 0)) - (Number(b.order ?? 0)));
            setBanners(sorted);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'banners'))
        );
      }

      if (owner) {
        unsubs.push(
          onSnapshot(collection(db, 'paymentSettings'), (snapshot) => {
            setPaymentGateways(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as PaymentGateway)));
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'paymentSettings'))
        );

        unsubs.push(
          onSnapshot(doc(db, 'appSettings', 'security_ip'), (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data() || {};
              setSecurityIpForm({
                enabled: data.enabled !== false,
                maxAccountsPerIp: String(data.maxAccountsPerIp ?? 2),
              });
            }
          }, (err) => handleFirestoreError(err, OperationType.GET, 'appSettings/security_ip'))
        );

        unsubs.push(
          onSnapshot(query(collection(db, 'ipLimits'), limit(200)), (snapshot) => {
            const toMs = (ts: any) => (ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0);
            const rows = snapshot.docs
              .map((d) => ({ id: d.id, ...d.data() } as IpLimitRecord))
              .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));
            setIpLimits(rows);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'ipLimits'))
        );

        unsubs.push(
          onSnapshot(query(collection(db, 'ipAccessRequests'), limit(200)), (snapshot) => {
            const toMs = (ts: any) => (ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : 0);
            const rows = snapshot.docs
              .map((d) => ({ id: d.id, ...d.data() } as IpAccessRequest))
              .sort((a, b) => toMs(b.updatedAt || b.createdAt) - toMs(a.updatedAt || a.createdAt));
            setIpAccessRequests(rows);
          }, (err) => handleFirestoreError(err, OperationType.LIST, 'ipAccessRequests'))
        );
      }

      setLoading(false);
    };

    if (isOwnerAdmin) {
      startListeners(true);
    } else if (isActiveStaff) {
      startListeners(false, staffPerms);
    } else {
      getDoc(doc(db, 'staff', currentUid))
        .then((snap) => {
          if (isCancelled) return;
          if (!snap.exists() || snap.data()?.isActive !== true) {
            onPageChangeRef.current(Page.HOME);
            return;
          }
          startListeners(false, snap.data()?.permissions);
        })
        .catch(() => {
          if (!isCancelled) onPageChangeRef.current(Page.HOME);
        });
    }

    return () => {
      isCancelled = true;
      unsubs.forEach((fn) => fn());
    };
  }, [
    currentUid,
    isOwnerAdmin,
    isActiveStaff,
    canViewDashboard,
    canManageMatches,
    canManageUsers,
    canManageWithdrawals,
    canManageNotifications,
    canManageContent,
  ]);

  // Dashboard Stats
  const totalUsers = users.length;
  const totalMatches = matches.length;
  const totalJoinedPlayers = matches.reduce((acc, m) => acc + (m.playersCount || 0), 0);
  const revenueResetMs = (() => {
    const raw = appSettings?.adminStats?.revenueResetAt;
    if (raw?.toMillis) return raw.toMillis();
    if (raw?.seconds) return raw.seconds * 1000;
    return activeRevenueResetAt || 0;
  })();
  const getTxMs = (t: any) => (t?.createdAt?.toMillis ? t.createdAt.toMillis() : t?.createdAt?.seconds ? t.createdAt.seconds * 1000 : 0);
  const totalDeposits = transactions
    .filter(t => t.type === 'deposit' && t.status === 'completed' && getTxMs(t) >= revenueResetMs)
    .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
  const totalWithdrawals = transactions
    .filter(t => (t.type === 'withdrawal' || t.type === 'withdraw') && t.status === 'completed' && getTxMs(t) >= revenueResetMs)
    .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
  const pendingWithdrawalsCount = transactions.filter(
    t => (t.type === 'withdrawal' || t.type === 'withdraw') && t.status === 'pending'
  ).length;
  const pendingIpRequestsCount = ipAccessRequests.filter(r => r.status === 'pending').length;

  const handleSaveSecurityIpSettings = async () => {
    const parsedMax = Math.max(1, Math.min(50, Math.floor(Number(securityIpForm.maxAccountsPerIp) || 2)));
    setIsProcessing(true);
    setIpActionFeedback(null);
    try {
      await setDoc(
        doc(db, 'appSettings', 'security_ip'),
        {
          enabled: securityIpForm.enabled,
          maxAccountsPerIp: parsedMax,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSecurityIpForm((prev) => ({ ...prev, maxAccountsPerIp: String(parsedMax) }));
      setIpActionFeedback({
        type: 'success',
        text: securityIpForm.enabled
          ? `IP Multi-Account Guard active: max ${parsedMax} accounts per IP without Admin approval.`
          : 'IP Multi-Account Guard paused.',
      });
    } catch (e: any) {
      setIpActionFeedback({ type: 'error', text: e?.message || 'Failed to save IP security settings.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleResolveIpRequest = async (
    reqItem: IpAccessRequest,
    decision: 'add1' | 'add2' | 'unlimited' | 'reject' | 'block'
  ) => {
    const targetIpId = reqItem.ipDocId || reqItem.id;
    if (!targetIpId || isProcessing) return;
    setIsProcessing(true);
    setIpActionFeedback(null);
    try {
      const limitRef = doc(db, 'ipLimits', targetIpId);
      const reqRef = doc(db, 'ipAccessRequests', reqItem.id);
      const batch = writeBatch(db);

      if (decision === 'add1' || decision === 'add2') {
        const delta = decision === 'add2' ? 2 : 1;
        batch.set(
          limitRef,
          {
            ip: reqItem.ip || '',
            ipMasked: reqItem.ipMasked || targetIpId,
            ipDocId: targetIpId,
            extraSlotsApproved: increment(delta),
            isBlocked: false,
            pendingRequest: 'approved',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          reqRef,
          {
            status: 'approved',
            adminNote: `Granted +${delta} account slot(s)`,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({ type: 'success', text: `Approved +${delta} extra account slot(s) for ${reqItem.ipMasked || targetIpId}.` });
      } else if (decision === 'unlimited') {
        batch.set(
          limitRef,
          {
            ip: reqItem.ip || '',
            ipMasked: reqItem.ipMasked || targetIpId,
            ipDocId: targetIpId,
            allowUnlimited: true,
            isBlocked: false,
            pendingRequest: 'approved',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          reqRef,
          {
            status: 'approved',
            adminNote: 'Unlimited accounts approved',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({ type: 'success', text: `Allowed unlimited accounts for ${reqItem.ipMasked || targetIpId}.` });
      } else if (decision === 'reject') {
        batch.set(
          limitRef,
          {
            pendingRequest: 'rejected',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          reqRef,
          {
            status: 'rejected',
            adminNote: 'Rejected by Admin',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({ type: 'success', text: `Rejected IP request from ${reqItem.ipMasked || targetIpId}.` });
      } else {
        batch.set(
          limitRef,
          {
            ip: reqItem.ip || '',
            ipMasked: reqItem.ipMasked || targetIpId,
            ipDocId: targetIpId,
            isBlocked: true,
            pendingRequest: 'rejected',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          reqRef,
          {
            status: 'rejected',
            adminNote: 'IP Blocked by Admin',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({ type: 'success', text: `Blocked IP ${reqItem.ipMasked || targetIpId} from new registrations.` });
      }
      await batch.commit();
    } catch (e: any) {
      setIpActionFeedback({ type: 'error', text: e?.message || 'Failed to process IP request.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleAdjustIpRecord = async (rec: IpLimitRecord, action: 'add1' | 'reset' | 'toggle_block') => {
    if (!rec.id || isProcessing) return;
    setIsProcessing(true);
    setIpActionFeedback(null);
    try {
      const limitRef = doc(db, 'ipLimits', rec.id);
      if (action === 'add1') {
        await setDoc(
          limitRef,
          {
            extraSlotsApproved: increment(1),
            pendingRequest: 'approved',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({ type: 'success', text: `Granted +1 slot for ${rec.ipMasked || rec.id}.` });
      } else if (action === 'reset') {
        await setDoc(
          limitRef,
          {
            accountCount: 0,
            accountUids: [],
            isBlocked: false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({ type: 'success', text: `Reset account counter for ${rec.ipMasked || rec.id}.` });
      } else {
        const nextBlocked = !rec.isBlocked;
        await setDoc(
          limitRef,
          {
            isBlocked: nextBlocked,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIpActionFeedback({
          type: 'success',
          text: nextBlocked ? `Blocked ${rec.ipMasked || rec.id}.` : `Unblocked ${rec.ipMasked || rec.id}.`,
        });
      }
    } catch (e: any) {
      setIpActionFeedback({ type: 'error', text: e?.message || 'Failed to update IP record.' });
    } finally {
      setIsProcessing(false);
    }
  };

  // User Actions
  const handleBanUser = async (userId: string, currentStatus: boolean) => {
    try {
      await updateDoc(doc(db, 'users', userId), { isBanned: !currentStatus });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
    }
  };

  const handleUpdateBalance = async (userId: string, amount: number, type: 'deposit' | 'withdrawal') => {
    try {
      await runTransaction(db, async (transaction) => {
        const userRef = doc(db, 'users', userId);
        const userSnap = await transaction.get(userRef);
        if (!userSnap.exists()) throw new Error('User not found');
        
        const userData = userSnap.data() as User;
        const currentDeposit = Number(userData.wallet?.deposit || 0);
        
        if (type === 'withdrawal' && currentDeposit < amount) {
          throw new Error('Insufficient deposit balance');
        }

        const newDeposit = type === 'deposit' ? currentDeposit + amount : currentDeposit - amount;
        
        if (!userData.wallet) {
          transaction.update(userRef, {
            wallet: { deposit: newDeposit, winnings: 0, bonus: 0 }
          });
        } else {
          transaction.update(userRef, { "wallet.deposit": newDeposit });
        }
        
        const transRef = doc(collection(db, 'transactions'));
        transaction.set(transRef, {
          userId,
          type,
          amount,
          status: 'completed',
          title: `Admin ${type}`,
          createdAt: serverTimestamp()
        });
      });
      void notifyAdminWalletUpdate({
        userId,
        amount,
        action: type,
        walletType: 'deposit',
      });
    } catch (e: any) {
      console.error('Balance update failed:', e);
      handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
    }
  };

  const handleResetPassword = async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email);
      showAdminToast('success', `Password reset email sent to ${email}`);
    } catch (e) {
      showAdminToast('error', 'Failed to send reset email');
      console.error(e);
    }
  };


  const processDeleteMatch = async () => {
    const { matchId } = isDeleteConfirmOpen;

    if (!matchId || typeof matchId !== "string") {
      console.error("Invalid matchId provided for deletion:", matchId);
      return;
    }

    setIsProcessing(true);
    try {
      console.log("Deleting matchId:", matchId);

      let refundedByUser = new Map<string, number>();
      let deletedMatchTitle = `Match #${matchId.slice(0, 6)}`;

      await runTransaction(db, async (tx) => {
        refundedByUser = new Map<string, number>();
        const matchRef = doc(db, "matches", matchId);
        const matchSnap = await tx.get(matchRef);
        
        if (!matchSnap.exists()) {
           console.warn("Match document does not exist:", matchId);
           return; 
        }

        const matchData = matchSnap.data() as Tournament;
        deletedMatchTitle = matchData.title || `Match ${matchData.displayId || ''}`.trim();
        const players = matchData.players || [];
        const entryFee = Number(matchData.entryFee || 0);

        console.log("Match Data fetched for delete:", {
          matchId,
          players,
          entryFee,
          status: matchData.status
        });

        // 1. Process Refunds - Only if NOT already completed or cancelled
        if (matchData.status !== 'completed' && matchData.status !== 'cancelled' && players.length > 0 && entryFee > 0) {
          console.log(`Processing refunds for ${players.length} players...`, players);
          for (const player of players) {
            if (!player.userId || typeof player.userId !== 'string') continue;
            
            const userRef = doc(db, "users", player.userId);
            
            // Refund entry fee using increment to wallet.deposit
            tx.update(userRef, { 
              "wallet.deposit": increment(entryFee)
            });

            // Record refund transaction
            const transCol = collection(db, "transactions");
            const newTransRef = doc(transCol);
            tx.set(newTransRef, {
              userId: player.userId,
              type: 'refund',
              amount: entryFee,
              matchId,
              status: 'completed',
              title: `REFUND: ${matchData.displayId || '#000'}`,
              createdAt: serverTimestamp()
            });

            refundedByUser.set(player.userId, (refundedByUser.get(player.userId) || 0) + entryFee);
          }
        } else {
          console.log("Skipping refunds (Match completed/cancelled or no players/fee)");
        }

        // 2. Delete Match
        tx.delete(matchRef);
      });

      refundedByUser.forEach((refundAmount, uid) => {
        void notifyMatchCancelled({
          userId: uid,
          matchId,
          matchTitle: deletedMatchTitle,
          refundAmount,
        });
      });

      setIsDeleteConfirmOpen({ isOpen: false, matchId: '' });
      showAdminToast('success', 'Match deleted and joined players refunded (if applicable).');
    } catch (e) {
      console.error("Error during match deletion:", e);
      handleFirestoreError(e, OperationType.DELETE, `matches/${matchId}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const latestSyncInputsRef = useRef({ autoSchedules, matches, gamesList });
  latestSyncInputsRef.current = { autoSchedules, matches, gamesList };

  const runAutoSync = async (silent = true, customMatches?: Tournament[]) => {
    const latest = latestSyncInputsRef.current;
    if (!canManageMatches || autoSyncLockRef.current) return;
    if (latest.autoSchedules.length === 0) {
      if (!silent) showAdminToast('success', 'No auto-repeat schedules configured yet.');
      return;
    }
    autoSyncLockRef.current = true;
    if (!silent) setIsSyncingSchedules(true);
    try {
      const res = await syncDueAutoMatchSchedules({
        schedules: latest.autoSchedules,
        matches: customMatches || latest.matches,
        gamesList: latest.gamesList,
      });
      if (res.createdCount > 0) {
        showAdminToast(
          'success',
          `Auto-created ${res.createdCount} next-date match${res.createdCount > 1 ? 'es' : ''}: ${res.createdTitles.slice(0, 2).join(', ')}`
        );
      } else if (!silent) {
        showAdminToast('success', 'All active auto schedules already have upcoming matches.');
      }
    } catch (err: any) {
      console.error('Auto match sync error:', err);
      if (!silent) showAdminToast('error', err?.message || 'Failed to sync auto-repeat matches.');
    } finally {
      autoSyncLockRef.current = false;
      if (!silent) setIsSyncingSchedules(false);
    }
  };

  useEffect(() => {
    if (!canManageMatches || !autoSchedulesReady || !matchesReady) return;
    if (!hasAutoSyncedInitialRef.current) {
      hasAutoSyncedInitialRef.current = true;
      if (autoSchedules.some((s) => s.isActive)) {
        void runAutoSync(true);
      }
    }

    const triggerCheck = () => {
      if (latestSyncInputsRef.current.autoSchedules.some((s) => s.isActive)) {
        void runAutoSync(true);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    };

    let midnightTimeoutId: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnightSync = () => {
      midnightTimeoutId = setTimeout(() => {
        triggerCheck();
        scheduleMidnightSync();
      }, getMsUntilNextMidnight());
    };

    window.addEventListener('focus', triggerCheck);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(triggerCheck, 60_000);
    scheduleMidnightSync();

    return () => {
      window.removeEventListener('focus', triggerCheck);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
      if (midnightTimeoutId) clearTimeout(midnightTimeoutId);
    };
  }, [canManageMatches, autoSchedulesReady, matchesReady]);

  const handleToggleMatchAutoRepeat = async (m: Tournament) => {
    if (!m.id || isProcessing) return;
    const nextEnabled = !m.autoRepeatEnabled;
    setIsProcessing(true);
    try {
      const res = await toggleAutoRepeatForMatch({
        match: m,
        enable: nextEnabled,
        gamesList,
        existingMatches: matches,
      });
      if (nextEnabled) {
        showAdminToast(
          'success',
          res.spawnedNext && res.nextTime
            ? `Auto Next-Date ON & created match for ${formatMatchTime(res.nextTime)}!`
            : 'Auto Next-Date Match turned ON.'
        );
      } else {
        showAdminToast('success', 'Auto Next-Date Match turned OFF.');
      }
    } catch (err: any) {
      showAdminToast('error', err?.message || 'Could not update Auto Next-Date toggle.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleQuickMatchStatusChange = async (
    match: Tournament,
    targetStatus: 'upcoming' | 'ongoing' | 'completed'
  ) => {
    if (!match.id) return;
    if ((match.status || 'upcoming') === targetStatus) return;

    setIsProcessing(true);
    try {
      await updateDoc(doc(db, 'matches', match.id), {
        status: targetStatus,
        updatedAt: serverTimestamp(),
      });
      if ((targetStatus === 'ongoing' || targetStatus === 'completed') && match.autoRepeatEnabled) {
        const updatedMatches = matches.map((item) =>
          item.id === match.id ? { ...item, status: targetStatus } : item
        );
        void runAutoSync(true, updatedMatches);
      }
    } catch (err) {
      console.error('Failed to update match status:', err);
      handleFirestoreError(err, OperationType.UPDATE, `matches/${match.id}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const processCancelMatch = async () => {
    const targetMatch = isCancelConfirmOpen.match;
    if (!targetMatch?.id) return;

    const matchId = targetMatch.id;
    setIsProcessing(true);
    try {
      let notifyTargets: { uid: string; refundAmount: number }[] = [];
      let cancelledTitle = targetMatch.title || `Match ${targetMatch.displayId || ''}`.trim();

      await runTransaction(db, async (tx) => {
        notifyTargets = [];
        const matchRef = doc(db, 'matches', matchId);
        const matchSnap = await tx.get(matchRef);
        if (!matchSnap.exists()) {
          throw new Error('Match not found.');
        }

        const matchData = matchSnap.data() as Tournament;
        cancelledTitle = matchData.title || cancelledTitle;
        if (matchData.status === 'cancelled') {
          return;
        }
        if (matchData.status === 'completed') {
          throw new Error('Completed matches cannot be cancelled.');
        }

        const players = (matchData.players as any[]) || [];
        const entryFee = Number(matchData.entryFee || 0);

        // Group refund totals by unique userId (handles duo/squad multi-slot bookings cleanly)
        const slotsByUser = new Map<string, number>();
        for (const player of players) {
          const uid = player?.userId;
          if (!uid || typeof uid !== 'string') continue;
          slotsByUser.set(uid, (slotsByUser.get(uid) || 0) + 1);
        }

        // All Firestore transaction READS must happen BEFORE any writes
        const userChecks: { uid: string; slotCount: number; userRef: any; userExists: boolean; regRef: any; regExists: boolean }[] = [];
        for (const [uid, slotCount] of slotsByUser.entries()) {
          const userRef = doc(db, 'users', uid);
          const regRef = doc(db, 'registrations', `${matchId}_${uid}`);
          const [userSnap, regSnap] = await Promise.all([tx.get(userRef), tx.get(regRef)]);
          userChecks.push({
            uid,
            slotCount,
            userRef,
            userExists: userSnap.exists(),
            regRef,
            regExists: regSnap.exists(),
          });
        }

        // Apply WRITES: Refunds + Registrations + Match Cancelled status
        for (const item of userChecks) {
          const refundAmount = entryFee * item.slotCount;
          if (item.userExists && refundAmount > 0) {
            tx.update(item.userRef, {
              'wallet.deposit': increment(refundAmount),
            });
            const transRef = doc(collection(db, 'transactions'));
            tx.set(transRef, {
              userId: item.uid,
              type: 'refund',
              amount: refundAmount,
              matchId,
              status: 'completed',
              title: `MATCH CANCELLED REFUND: ${matchData.title || matchData.displayId || '#000'}`,
              createdAt: serverTimestamp(),
            });
          }
          if (item.userExists) {
            notifyTargets.push({ uid: item.uid, refundAmount });
          }
          if (item.regExists) {
            tx.update(item.regRef, {
              status: 'cancelled',
              cancelledAt: serverTimestamp(),
            });
          }
        }

        tx.update(matchRef, {
          status: 'cancelled',
          cancelledAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      notifyTargets.forEach((target) => {
        void notifyMatchCancelled({
          userId: target.uid,
          matchId,
          matchTitle: cancelledTitle,
          refundAmount: target.refundAmount,
        });
      });

      setIsCancelConfirmOpen({ isOpen: false, match: null });
      showAdminToast('success', 'Match cancelled and all joined players refunded.');
    } catch (err: any) {
      console.error('Error cancelling match:', err);
      showAdminToast('error', err?.message || 'Failed to cancel match.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeclareResult = (match: Tournament) => {
    setSelectedMatchResults(match);
    setPlayerResults({});
    setPlayerPositionResults({});
    setIsResultModalOpen(true);
  };

  const handleEditMatch = (m: Tournament) => {
    console.log("Navigating to edit match:", m.id);
    if (!m.id) {
      console.error("Match ID is missing!");
      return;
    }
    onPageChange(Page.ADMIN_EDIT_MATCH, m.id);
  };

  const handleDuplicateMatch = async (m: Tournament) => {
    console.log("Navigating to duplicate match:", m.id);
    if (!m.id) {
       console.error("Duplicate failed: Match object or ID missing");
       showAdminToast('error', 'Cannot duplicate: Match data missing.');
       return;
    }
    onPageChange(Page.ADMIN_CREATE_MATCH, m.id);
  };

  const handleSubmitResult = async () => {
    if (!selectedMatchResults || !selectedMatchResults.id) {
       console.error("No valid match selected for results declaration");
       return;
    }
    
    console.log("Submitting results for matchId:", selectedMatchResults.id);
    setIsProcessing(true);

    try {
      let userResultsMap = new Map<string, { won: number; kills: number }>();

      await runTransaction(db, async (tx) => {
        userResultsMap = new Map<string, { won: number; kills: number }>();
        const matchId = selectedMatchResults.id!;
        const players = selectedMatchResults.players || [];
        
        // 1. Collect all User References and Snapshots (READS)
        const userDocs: { ref: any, snap: any, userId: string, player: any }[] = [];
        for (const player of players) {
          const userId = player.userId;
          if (!userId || typeof userId !== 'string') continue;
          const userRef = doc(db, 'users', userId);
          const snap = await tx.get(userRef);
          userDocs.push({ ref: userRef, snap, userId, player });
        }
        
        // 2. Process and Apply Updates (WRITES)
        for (const { ref: userRef, snap: uSnap, userId, player } of userDocs) {
          if (uSnap.exists()) {
            let winningAmount = 0;

            if (selectedMatchResults.section === 'Battle Royale') {
              if (selectedMatchResults.prizeType === 'perKill') {
                const playerKey = `${player.userId}_${player.slot}`;
                const kills = playerResults[playerKey] || 0;
                const killsWinning = kills * (selectedMatchResults.perKillAmount || 0);
                const rank = playerPositionResults[playerKey] || 0;
                const positionWinning = selectedMatchResults.positionPrizeDistribution?.[rank] || 0;
                winningAmount = killsWinning + positionWinning;
              } else if (selectedMatchResults.prizeType === 'survival') {
                const rank = playerResults[`${player.userId}_${player.slot}`] || 0;
                winningAmount = selectedMatchResults.prizeDistribution?.[rank] || 0;
              }
            } else {
              // For Clash Squad / Lone Wolf, if rank is 1, give them the prize pool
              const rank = playerResults[`${player.userId}_${player.slot}`] || 0;
              if (rank === 1) {
                winningAmount = selectedMatchResults.prizePool || 0;
              }
            }

            // Prepare updates object
            const updates: any = {
              'stats.matchesPlayed': increment(1)
            };

            if (winningAmount > 0) {
              updates["wallet.winnings"] = increment(winningAmount);
              updates['stats.totalWinnings'] = increment(winningAmount);

              // Create Transaction record
              const transCol = collection(db, 'transactions');
              const transRef = doc(transCol);
              tx.set(transRef, {
                userId,
                type: 'win',
                amount: winningAmount,
                matchId: matchId,
                status: 'completed',
                title: `WON IN MATCH: ${selectedMatchResults.displayId || '#000'}`,
                createdAt: serverTimestamp()
              });
            }
            
            // Add kills if applicable
            const slotKills = selectedMatchResults.prizeType === 'perKill'
              ? (playerResults[`${player.userId}_${player.slot}`] || 0)
              : 0;
            if (selectedMatchResults.prizeType === 'perKill') {
               updates['stats.totalKills'] = increment(slotKills);
            }

            const prev = userResultsMap.get(userId) || { won: 0, kills: 0 };
            userResultsMap.set(userId, {
              won: prev.won + winningAmount,
              kills: prev.kills + slotKills,
            });

            tx.update(userRef, updates);
          }
        }

        // Mark match as completed and save results summary
        const matchRef = doc(db, 'matches', matchId);
        
        const resultsArray = players.map(player => {
          const playerKey = `${player.userId}_${player.slot}`;
          const score = playerResults[playerKey] || 0;
          let winningAmount = 0;

          if (selectedMatchResults.section === 'Battle Royale') {
            if (selectedMatchResults.prizeType === 'perKill') {
              const kills = score;
              const killsWinning = kills * (selectedMatchResults.perKillAmount || 0);
              const rank = playerPositionResults[playerKey] || 0;
              const positionWinning = selectedMatchResults.positionPrizeDistribution?.[rank] || 0;
              winningAmount = killsWinning + positionWinning;
            } else if (selectedMatchResults.prizeType === 'survival') {
              winningAmount = selectedMatchResults.prizeDistribution?.[score] || 0;
            }
          } else {
            if (score === 1) {
              winningAmount = selectedMatchResults.prizePool || 0;
            }
          }

          return {
            userId: player.userId || '',
            slot: Number(player.slot || 0),
            username: player.username || 'Player',
            ign: player.ign || '',
            rankOrKills: score,
            positionRank: playerPositionResults[playerKey] || null,
            winningAmount,
            killsWinning: selectedMatchResults.prizeType === 'perKill' ? score * (selectedMatchResults.perKillAmount || 0) : 0,
            positionWinning: selectedMatchResults.prizeType === 'perKill' ? (selectedMatchResults.positionPrizeDistribution?.[playerPositionResults[playerKey] || 0] || 0) : 0
          };
        });

        const resultsRef = doc(db, 'matchResults', matchId);
        tx.set(resultsRef, {
          matchId,
          matchTitle: selectedMatchResults.title || `Match #${selectedMatchResults.matchNumber || ''}`,
          section: selectedMatchResults.section || 'Battle Royale',
          prizeType: selectedMatchResults.prizeType || null,
          results: resultsArray,
          createdAt: serverTimestamp()
        });

        tx.update(matchRef, { status: 'completed' });
      });

      userResultsMap.forEach((summary, uid) => {
        void notifyMatchResult({
          userId: uid,
          matchId: selectedMatchResults.id!,
          matchTitle: selectedMatchResults.title,
          winningAmount: summary.won,
          totalKills: summary.kills,
        });
      });

      setIsResultModalOpen(false);
      showAdminToast('success', 'Results declared and prizes credited successfully!');
      if (selectedMatchResults.autoRepeatEnabled) {
        const updatedMatches = matches.map((item) =>
          item.id === selectedMatchResults.id ? { ...item, status: 'completed' as const } : item
        );
        void runAutoSync(true, updatedMatches);
      }
    } catch (e) {
      console.error("Error during result submission:", e);
      handleFirestoreError(e, OperationType.UPDATE, `matches/${selectedMatchResults.id}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Extract all unique sections combining presets, gameModes, and Firestore gameRules docs
  const allAvailableRuleSections = React.useMemo(() => {
    const map: Record<string, { id: string; title: string; category: string; rulesCount: number; isPreset: boolean }> = {};

    // 1. Add standard presets
    Object.keys(RULE_PRESETS).forEach(key => {
      const p = RULE_PRESETS[key];
      const firestoreDoc = gameRulesDocs[key];
      map[key] = {
        id: key,
        title: firestoreDoc?.title || p.title,
        category: firestoreDoc?.category || p.category,
        rulesCount: firestoreDoc?.rules ? firestoreDoc.rules.length : p.rules.length,
        isPreset: true
      };
    });

    // 2. Add gameModes from Firestore
    gameModesList.forEach(m => {
      const rawKey = String(m?.id || m?.title || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
      if (rawKey && !map[rawKey]) {
        const firestoreDoc = gameRulesDocs[rawKey];
        map[rawKey] = {
          id: rawKey,
          title: firestoreDoc?.title || m.title || m.subtitle || rawKey.replace(/_/g, ' '),
          category: firestoreDoc?.category || m.category || 'Custom Mode',
          rulesCount: firestoreDoc?.rules?.length || 0,
          isPreset: false
        };
      }
    });

    // 3. Add any existing documents from gameRulesDocs
    Object.keys(gameRulesDocs).forEach(key => {
      const docData = gameRulesDocs[key];
      if (!map[key]) {
        map[key] = {
          id: key,
          title: docData.title || key.replace(/_/g, ' '),
          category: docData.category || 'Custom Section',
          rulesCount: docData.rules?.length || 0,
          isPreset: false
        };
      } else {
        map[key].title = docData.title || map[key].title;
        map[key].category = docData.category || map[key].category;
        map[key].rulesCount = docData.rules?.length || 0;
      }
    });

    return Object.values(map);
  }, [gameRulesDocs, gameModesList]);

  // Sync active section content whenever section changes or Firestore rules update
  useEffect(() => {
    const currentDoc = gameRulesDocs[activeRuleTab];
    if (currentDoc && currentDoc.rules && currentDoc.rules.length > 0) {
      setRuleList(currentDoc.rules);
      setRuleText(currentDoc.rules.join('\n'));
      setActiveSectionTitle(currentDoc.title || activeRuleTab.replace(/_/g, ' '));
      setActiveSectionCategory(currentDoc.category || 'General');
    } else if (RULE_PRESETS[activeRuleTab]) {
      const p = RULE_PRESETS[activeRuleTab];
      setRuleList(p.rules);
      setRuleText(p.rules.join('\n'));
      setActiveSectionTitle(p.title);
      setActiveSectionCategory(p.category);
    } else {
      const defaultSample = [
        'Fair Play: No hacking, scripts or third-party tools allowed.',
        'Device Requirements: Mobile & tablet devices only. Strictly no emulators.',
        'Verification: High-definition victory/final scorecard screenshot mandatory in case of dispute.',
        'Match Entry: Room closes 2 minutes before match start time.',
        'Admin Decision: Admin decision is final and binding for all participants.'
      ];
      setRuleList(defaultSample);
      setRuleText(defaultSample.join('\n'));
      setActiveSectionTitle(activeRuleTab.replace(/_/g, ' '));
      setActiveSectionCategory('General');
    }
  }, [activeRuleTab, gameRulesDocs]);

  // Save current active section rules
  const handleSaveCurrentSectionRules = async () => {
    setIsProcessing(true);
    try {
      const finalRules = ruleEditMode === 'raw' 
        ? ruleText.split('\n').map(r => r.trim()).filter(r => r.length > 0)
        : ruleList.map(r => r.trim()).filter(r => r.length > 0);

      if (finalRules.length === 0) {
        showAdminToast('error', 'Please provide at least one rule item.');
        setIsProcessing(false);
        return;
      }

      await setDoc(doc(db, 'gameRules', activeRuleTab), {
        id: activeRuleTab,
        title: activeSectionTitle.trim() || activeRuleTab.replace(/_/g, ' '),
        section: activeSectionTitle.trim() || activeRuleTab.replace(/_/g, ' '),
        category: activeSectionCategory.trim() || 'General',
        rules: finalRules,
        updatedAt: serverTimestamp()
      }, { merge: true });

      setRuleList(finalRules);
      setRuleText(finalRules.join('\n'));
      showAdminToast('success', `Rules for "${activeSectionTitle}" saved successfully!`);
    } catch (e) {
      console.error("Error saving rules:", e);
      handleFirestoreError(e, OperationType.UPDATE, `gameRules/${activeRuleTab}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Add a single rule to interactive list
  const handleAddSingleRule = () => {
    if (!newSingleRuleText.trim()) return;
    const updated = [...ruleList, newSingleRuleText.trim()];
    setRuleList(updated);
    setRuleText(updated.join('\n'));
    setNewSingleRuleText('');
  };

  // Delete a single rule from interactive list
  const handleDeleteSingleRule = (index: number) => {
    const updated = ruleList.filter((_, i) => i !== index);
    setRuleList(updated);
    setRuleText(updated.join('\n'));
  };

  // Move rule up or down
  const handleMoveRule = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === ruleList.length - 1) return;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    const updated = [...ruleList];
    const item = updated[index];
    updated[index] = updated[targetIdx];
    updated[targetIdx] = item;
    setRuleList(updated);
    setRuleText(updated.join('\n'));
  };

  // Load a preset template into active section
  const handleApplyPresetTemplate = (presetKey: string) => {
    if (RULE_PRESETS[presetKey]) {
      const preset = RULE_PRESETS[presetKey];
      setAdminConfirm({
        title: 'Load Rules Preset?',
        message: `Load "${preset.title}" rules into the current section editor?`,
        confirmLabel: 'Load Preset',
        onConfirm: () => {
          setRuleList([...preset.rules]);
          setRuleText(preset.rules.join('\n'));
          showAdminToast('success', `Loaded "${preset.title}" rules into editor.`);
        },
      });
    }
  };

  // Create new section rules document
  const handleAddNewSectionSubmit = async () => {
    if (!newSectionForm.title.trim()) {
      showAdminToast('error', 'Please enter a section title / name.');
      return;
    }
    const cleanId = newSectionForm.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    if (!cleanId) {
      showAdminToast('error', 'Invalid section title.');
      return;
    }

    setIsProcessing(true);
    try {
      const starterTemplate = RULE_PRESETS[newSectionForm.template] || RULE_PRESETS.battle_royale;
      const initialRules = [...starterTemplate.rules];

      await setDoc(doc(db, 'gameRules', cleanId), {
        id: cleanId,
        title: newSectionForm.title.trim(),
        section: newSectionForm.title.trim(),
        category: newSectionForm.category.trim() || newSectionForm.title.trim(),
        rules: initialRules,
        updatedAt: serverTimestamp()
      }, { merge: true });

      const createdTitle = newSectionForm.title.trim();
      setActiveRuleTab(cleanId);
      setActiveSectionTitle(createdTitle);
      setActiveSectionCategory(newSectionForm.category.trim() || createdTitle);
      setRuleList(initialRules);
      setRuleText(initialRules.join('\n'));
      setIsAddSectionModalOpen(false);
      setNewSectionForm({ title: '', category: '', template: 'battle_royale' });
      showAdminToast('success', `Section rules for "${createdTitle}" created!`);
    } catch (err) {
      console.error('Failed to create new rule section:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  // Delete custom section rules
  const handleDeleteCustomSectionRules = (secId: string, secTitle: string) => {
    if (['fair_play', 'battle_royale', 'clash_squad', 'lone_wolf'].includes(secId)) {
      showAdminToast('error', 'Default game mode & fair play sections cannot be deleted.');
      return;
    }
    setAdminConfirm({
      title: 'Delete Section Rules?',
      message: `Are you sure you want to delete rules for section "${secTitle}"?`,
      confirmLabel: 'Delete Rules',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await deleteDoc(doc(db, 'gameRules', secId));
          setActiveRuleTab('battle_royale');
          showAdminToast('success', `Rules for section "${secTitle}" removed.`);
        } catch (err) {
          console.error('Failed to delete section rules:', err);
          showAdminToast('error', 'Failed to delete section rules.');
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  // Room ID & Password Modal Handlers
  const handleOpenDeclareRoomModal = (m: Tournament) => {
    setSelectedDeclareRoomMatch(m);
    setDeclareRoomForm({
      roomId: m.roomId || '',
      roomPassword: m.roomPassword || '',
      setStatusLive: m.status !== 'completed',
      customNotes: (m as any).roomNotes || '',
      sendNotificationOnRoomDeclare: true
    });
    setIsDeclareRoomModalOpen(true);
  };

  const handleSaveDeclareRoom = async () => {
    if (!selectedDeclareRoomMatch) return;
    setIsProcessing(true);
    try {
      const cleanRoomId = declareRoomForm.roomId.trim();
      const cleanPass = declareRoomForm.roomPassword.trim();

      const updates: any = {
        roomId: cleanRoomId,
        roomPassword: cleanPass,
        roomNotes: declareRoomForm.customNotes.trim(),
        roomDeclaredAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      if (declareRoomForm.setStatusLive && selectedDeclareRoomMatch.status !== 'completed') {
        updates.status = 'ongoing';
      }

      await updateDoc(doc(db, 'matches', selectedDeclareRoomMatch.id), updates);

      // Auto push notification strictly to users who joined this match
      if (declareRoomForm.sendNotificationOnRoomDeclare && (cleanRoomId || cleanPass)) {
        try {
          await notifyRoomCredentials({
            matchId: selectedDeclareRoomMatch.id,
            matchTitle: selectedDeclareRoomMatch.title,
            roomId: cleanRoomId,
            roomPassword: cleanPass,
          });
        } catch (notifErr) {
          console.warn('Could not auto push notification:', notifErr);
        }
      }

      setIsDeclareRoomModalOpen(false);
      if (updates.status === 'ongoing' && selectedDeclareRoomMatch.autoRepeatEnabled) {
        const updatedMatches = matches.map((item) =>
          item.id === selectedDeclareRoomMatch.id ? { ...item, status: 'ongoing' as const } : item
        );
        void runAutoSync(true, updatedMatches);
      }
      setSelectedDeclareRoomMatch(null);
      showAdminToast('success', 'Room ID & Password declared & joined players notified!');
    } catch (err: any) {
      console.error('Failed to declare room:', err);
      handleFirestoreError(err, OperationType.UPDATE, `matches/${selectedDeclareRoomMatch.id}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClearRoomCredentials = (matchId: string) => {
    setAdminConfirm({
      title: 'Clear Room Credentials?',
      message: 'Are you sure you want to clear the Room ID & Password for this match?',
      confirmLabel: 'Clear Credentials',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await updateDoc(doc(db, 'matches', matchId), {
            roomId: '',
            roomPassword: '',
            roomNotes: '',
            updatedAt: serverTimestamp()
          });
          if (isDeclareRoomModalOpen) {
            setIsDeclareRoomModalOpen(false);
            setSelectedDeclareRoomMatch(null);
          }
          showAdminToast('success', 'Room credentials cleared.');
        } catch (err) {
          console.error('Failed to clear room:', err);
          showAdminToast('error', 'Failed to clear room credentials.');
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleCopyCredential = (text: string, key: string) => {
    if (!text) return;
    try {
      const p = navigator.clipboard?.writeText(text);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // ignore clipboard restriction in WebView
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSaveSettings = async (data: any) => {
    setIsProcessing(true);
    try {
      await setDoc(doc(db, 'appSettings', 'referral_support'), data, { merge: true });
      showAdminToast('success', 'Settings updated successfully!');
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'appSettings/referral_support');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveBanner = async () => {
    const cleanImageUrl = imageUrl.trim();
    if (!cleanImageUrl) {
      setBannerError('Please upload a banner image or paste an image URL.');
      return;
    }
    if (cleanImageUrl.length > 850000) {
      setBannerError('Image file is too large for Firestore. Please upload a smaller image or paste an https:// image link.');
      return;
    }
    setIsProcessing(true);
    setBannerError(null);
    try {
      const bannerData = {
        imageUrl: cleanImageUrl,
        redirectUrl: redirectUrl.trim(),
        type: bannerType,
        order: Number(bannerOrder) || 0,
        isActive: true,
        updatedAt: serverTimestamp()
      };

      if (editingBanner?.id) {
        await updateDoc(doc(db, 'banners', editingBanner.id), bannerData);
      } else {
        await addDoc(collection(db, 'banners'), {
          ...bannerData,
          createdAt: serverTimestamp()
        });
      }
      setIsBannerModalOpen(false);
      setEditingBanner(null);
      setImageUrl('');
      setRedirectUrl('');
      setBannerError(null);
    } catch (e: any) {
      handleFirestoreError(e, OperationType.WRITE, 'banners');
      setBannerError(e?.message || 'Failed to save promotion banner. Check Firestore rules and try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleToggleBannerActive = async (banner: Banner) => {
    if (!banner.id) return;
    try {
      await updateDoc(doc(db, 'banners', banner.id), {
        isActive: banner.isActive === false,
        updatedAt: serverTimestamp()
      });
    } catch (e: any) {
      showAdminToast('error', e?.message || 'Failed to update banner status.');
    }
  };

  const handleDeleteBanner = (id: string) => {
    setAdminConfirm({
      title: 'Delete Banner?',
      message: 'Are you sure you want to permanently delete this banner? This action cannot be undone.',
      confirmLabel: 'Delete Banner',
      danger: true,
      onConfirm: async () => {
        setDeletingBannerId(id);
        try {
          await deleteDoc(doc(db, 'banners', id));
          showAdminToast('success', 'Promotion banner deleted.');
        } catch (e) {
          console.error("Error deleting banner:", e);
          showAdminToast('error', 'Failed to delete banner. Try again.');
          handleFirestoreError(e, OperationType.DELETE, `banners/${id}`);
        } finally {
          setDeletingBannerId(null);
        }
      },
    });
  };

  const handleDeleteAllBanners = () => {
    if (banners.length === 0) return;
    setAdminConfirm({
      title: 'Remove All Banners?',
      message: `Remove all ${banners.length} promotion banner(s)? No default banners will be shown until you add a new one.`,
      confirmLabel: 'Remove All',
      danger: true,
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          const batch = writeBatch(db);
          banners.forEach((b) => {
            if (b.id) batch.delete(doc(db, 'banners', b.id));
          });
          await batch.commit();
          showAdminToast('success', 'All promotion banners removed.');
        } catch (e) {
          handleFirestoreError(e, OperationType.DELETE, 'banners');
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleToggleGateway = async (gatewayId: string, currentStatus: boolean) => {
    setIsProcessing(true);
    try {
      if (!currentStatus) {
        const batch = writeBatch(db);
        paymentGateways.forEach((g) => {
          if (g.id !== gatewayId) {
            batch.delete(doc(db, 'paymentSettings', g.id));
          }
        });
        batch.set(
          doc(db, 'paymentSettings', gatewayId),
          {
            id: 'zapupi',
            name: 'ZapUPI',
            isActive: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await batch.commit();
      } else {
        await updateDoc(doc(db, 'paymentSettings', gatewayId), {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `paymentSettings/${gatewayId}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const openGatewaySetupModal = (gId: string | null = 'zapupi', existing?: PaymentGateway | null) => {
    const resolved = existing || paymentGateways.find((g) => g.id === 'zapupi') || null;
    setEditingGateway(resolved);
    setEditingGatewayId(gId || 'zapupi');
    setShowGatewaySecrets(false);
    setCopiedWebhookUrl(false);
    setGatewayModalError(null);
    setGatewayActivateOnSave(resolved ? Boolean(resolved.isActive) : true);
    setGatewayForm({
      name: resolved?.name || 'ZapUPI',
      apiKey: resolved?.apiKey || '',
      secretKey: resolved?.secretKey || '',
      merchantId: resolved?.merchantId || '',
      webhookSecret: resolved?.webhookSecret || '',
      upiId: resolved?.upiId || '',
    });
    setIsGatewayModalOpen(true);
  };

  const handleSaveGateway = async () => {
    const cleanApiKey = gatewayForm.apiKey.trim();
    if (!cleanApiKey) {
      setGatewayModalError('Please enter your ZapUPI API Key (zap_key) from ZapUPI Dashboard.');
      return;
    }

    setIsProcessing(true);
    setGatewayModalError(null);
    try {
      const gatewayData = {
        id: 'zapupi',
        name: 'ZapUPI',
        apiKey: cleanApiKey,
        secretKey: gatewayForm.secretKey.trim(),
        merchantId: gatewayForm.merchantId.trim(),
        webhookSecret: gatewayForm.webhookSecret.trim(),
        upiId: gatewayForm.upiId.trim(),
        isActive: gatewayActivateOnSave,
        updatedAt: serverTimestamp(),
      };

      const batch = writeBatch(db);
      paymentGateways.forEach((g) => {
        if (g.id !== 'zapupi') {
          batch.delete(doc(db, 'paymentSettings', g.id));
        }
      });
      batch.set(doc(db, 'paymentSettings', 'zapupi'), gatewayData, { merge: true });
      await batch.commit();

      setIsGatewayModalOpen(false);
      setEditingGateway(null);
      setEditingGatewayId(null);
      setGatewayModalError(null);
      setGatewayForm({
        name: '',
        apiKey: '',
        secretKey: '',
        merchantId: '',
        webhookSecret: '',
        upiId: '',
      });
    } catch (e: any) {
      setGatewayModalError(e?.message || 'Failed to save ZapUPI settings.');
      handleFirestoreError(e, OperationType.WRITE, 'paymentSettings');
    } finally {
      setIsProcessing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader2 className="text-purple-500 animate-spin" size={32} />
      </div>
    );
  }

  const renderWalletLimitsSection = () => (
    <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
            Deposit &amp; Withdrawal Amount Manager
          </h3>
          <p className="text-[10px] text-neutral-400 font-semibold mt-0.5">
            Set minimum and maximum deposit &amp; withdrawal coin amounts
          </p>
        </div>
        <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
          <Wallet size={18} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
            Min Deposit (₹)
          </label>
          <input
            type="number"
            min={1}
            value={minDepositInput}
            onChange={(e) => setMinDepositInput(e.target.value)}
            placeholder="10"
            className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-sm font-bold text-white outline-none focus:border-emerald-500 transition-colors tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
            Max Deposit (₹)
          </label>
          <input
            type="number"
            min={1}
            value={maxDepositInput}
            onChange={(e) => setMaxDepositInput(e.target.value)}
            placeholder="10000"
            className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-sm font-bold text-white outline-none focus:border-emerald-500 transition-colors tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
            Min Withdrawal (₹)
          </label>
          <input
            type="number"
            min={1}
            value={minWithdrawInput}
            onChange={(e) => setMinWithdrawInput(e.target.value)}
            placeholder="100"
            className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-sm font-bold text-white outline-none focus:border-amber-500 transition-colors tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
            Max Withdrawal (₹)
          </label>
          <input
            type="number"
            min={1}
            value={maxWithdrawInput}
            onChange={(e) => setMaxWithdrawInput(e.target.value)}
            placeholder="50000"
            className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-sm font-bold text-white outline-none focus:border-amber-500 transition-colors tabular-nums"
          />
        </div>
      </div>

      {limitsFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            limitsFeedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          {limitsFeedback.type === 'success' ? <CheckCircle2 size={15} className="shrink-0" /> : <AlertCircle size={15} className="shrink-0" />}
          <span>{limitsFeedback.text}</span>
        </div>
      )}

      <button
        type="button"
        onClick={handleSaveWalletLimits}
        disabled={isProcessing}
        className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-emerald-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
      >
        {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        Save Deposit &amp; Withdrawal Limits
      </button>
    </div>
  );

  return (
    <div className="pb-12 max-w-lg mx-auto bg-background min-h-screen">
      <div className="px-5 py-8">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => onPageChange(Page.PROFILE)}
              className="p-2.5 bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-500 hover:text-white transition-colors"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h2 className="text-xl font-bold tracking-tighter uppercase italic text-white leading-none">
                {isOwnerAdmin && !isStaffRoute ? (
                  <>Admin <span className="text-purple-500">Panel</span></>
                ) : (
                  <>Staff <span className="text-emerald-400">Panel</span></>
                )}
              </h2>
              <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500 mt-1">
                {isOwnerAdmin
                  ? 'Full Control Console'
                  : (staffProfile?.roleLabel || 'Authorized Staff Access')}
              </p>
            </div>
          </div>
          {!isOwnerAdmin && staffProfile?.roleLabel && (
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-black uppercase tracking-wider text-emerald-300">
              {staffProfile.roleLabel}
            </span>
          )}
        </div>

        {/* Tab Navigation */}
        {allowedTabs.length > 0 ? (
          <div className="flex gap-2 mb-8 overflow-x-auto pb-2 no-scrollbar">
            {allowedTabs.map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap border ${
                  activeTab === tab 
                    ? isOwnerAdmin
                      ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/30'
                      : 'bg-emerald-600 border-emerald-500 text-white shadow-lg shadow-emerald-600/30'
                    : 'bg-neutral-900 border-neutral-800 text-neutral-500'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        ) : (
          <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl text-center space-y-2 mb-6">
            <Shield size={26} className="text-amber-400 mx-auto" />
            <h3 className="text-sm font-black uppercase text-white">No Active Permissions</h3>
            <p className="text-xs text-neutral-400">
              Your Staff role is active, but no sections have been assigned yet. Contact the Primary Admin.
            </p>
          </div>
        )}

        <AdminSectionErrorBoundary
          key={`${activeTab}_${boundaryResetTick}`}
          onReset={() => {
            setBoundaryResetTick((t) => t + 1);
            if (allowedTabs.length > 0) setActiveTab(allowedTabs[0]);
          }}
        >
          {activeTab === AdminTab.DASHBOARD && canViewDashboard && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {(isOwnerAdmin || canManageUsers || canViewDashboard) && (
                  <StatCard label="Total Users" value={totalUsers} icon={Users} color="text-blue-400" />
                )}
                {(isOwnerAdmin || canManageMatches || canViewDashboard) && (
                  <>
                    <StatCard label="Total Matches" value={totalMatches} icon={Trophy} color="text-purple-400" />
                    <StatCard label="Joined Players" value={totalJoinedPlayers} icon={UsersIcon} color="text-orange-400" />
                  </>
                )}
                {(isOwnerAdmin || canManageWithdrawals) && (
                  <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 flex flex-col justify-between h-32 relative overflow-hidden group">
                    <DollarSign size={48} className="absolute -right-2 -bottom-2 opacity-10 text-emerald-400" />
                    <div className="flex items-center justify-between relative z-10 gap-2">
                      <p className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-500">Revenue</p>
                      {isOwnerAdmin && (
                        <button
                          type="button"
                          onClick={handleResetRevenue}
                          disabled={isProcessing}
                          className="px-2 py-1 rounded-lg bg-white/5 hover:bg-red-500/20 border border-white/10 hover:border-red-500/30 text-[9px] font-black uppercase tracking-wider text-neutral-300 hover:text-red-300 flex items-center gap-1 transition-colors"
                          title="Reset Revenue counter to ₹0"
                        >
                          <RotateCcw size={10} />
                          Reset
                        </button>
                      )}
                    </div>
                    <p className="text-2xl font-black italic tracking-tighter truncate relative z-10 tabular-nums">
                      ₹{(totalDeposits - totalWithdrawals).toLocaleString()}
                    </p>
                  </div>
                )}
              </div>

              {(canManageWithdrawals || canManageContent) && (
                <div className="grid grid-cols-2 gap-3">
                  {canManageWithdrawals && (
                    <button
                      type="button"
                      onClick={() => {
                        setTxSection('withdrawals');
                        setActiveTab(AdminTab.TRANSACTIONS);
                      }}
                      className="p-4 bg-amber-500/10 border border-amber-500/25 rounded-2xl flex flex-col items-start gap-1.5 active:scale-95 transition-all text-left"
                    >
                      <div className="flex items-center justify-between w-full">
                        <Landmark className="text-amber-400" size={20} />
                        {pendingWithdrawalsCount > 0 && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded bg-amber-500 text-black tabular-nums">
                            {pendingWithdrawalsCount} Pending
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-black uppercase tracking-wider text-white mt-1">Withdrawals</span>
                    </button>
                  )}

                  {canManageContent && (
                    <button
                      type="button"
                      onClick={() => setActiveTab(AdminTab.GIFTCARDS)}
                      className="p-4 bg-purple-600/10 border border-purple-500/25 rounded-2xl flex flex-col items-start gap-1.5 active:scale-95 transition-all text-left"
                    >
                      <Ticket className="text-purple-400" size={20} />
                      <span className="text-xs font-black uppercase tracking-wider text-white mt-1">Gift Cards</span>
                    </button>
                  )}
                </div>
              )}

              {isOwnerAdmin && (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab(AdminTab.STAFF)}
                    className="p-4 bg-emerald-500/10 border border-emerald-500/25 rounded-2xl flex flex-col items-start gap-1.5 active:scale-95 transition-all text-left"
                  >
                    <Shield className="text-emerald-400" size={20} />
                    <span className="text-xs font-black uppercase tracking-wider text-white mt-1">Staff Team</span>
                    <span className="text-[10px] text-neutral-400">Assign Roles &amp; Permissions</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab(AdminTab.IP_SECURITY)}
                    className="p-4 bg-red-500/10 border border-red-500/25 rounded-2xl flex flex-col items-start gap-1.5 active:scale-95 transition-all text-left"
                  >
                    <div className="flex items-center justify-between w-full">
                      <Shield className="text-red-400 shrink-0" size={20} />
                      {pendingIpRequestsCount > 0 && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-amber-500 text-black tabular-nums">
                          {pendingIpRequestsCount}
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-black uppercase tracking-wider text-white mt-1">IP Guard</span>
                    <span className="text-[10px] text-neutral-400">
                      Max {securityIpForm.maxAccountsPerIp || 2}/IP · {ipLimits.length} IPs
                    </span>
                  </button>
                </div>
              )}

              {(canManageContent || canManageMatches) && (
                <div className="grid grid-cols-3 gap-2.5">
                  {canManageContent && (
                    <>
                      <button
                        type="button"
                        onClick={() => setActiveTab(AdminTab.GAMES)}
                        className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex flex-col items-center gap-2 active:scale-95 transition-all"
                      >
                        <Globe className="text-blue-400" size={22} />
                        <span className="text-[10px] font-black uppercase tracking-widest text-blue-300">Games</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab(AdminTab.MODES)}
                        className="p-4 bg-purple-600/10 border border-purple-500/20 rounded-2xl flex flex-col items-center gap-2 active:scale-95 transition-all"
                      >
                        <Gamepad2 className="text-purple-400" size={22} />
                        <span className="text-[10px] font-black uppercase tracking-widest text-purple-300">Modes</span>
                      </button>
                    </>
                  )}
                  {canManageMatches && (
                    <button
                      type="button"
                      onClick={() => setActiveTab(AdminTab.MATCHES)}
                      className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex flex-col items-center gap-2 active:scale-95 transition-all"
                    >
                      <Trophy className="text-amber-400" size={22} />
                      <span className="text-[10px] font-black uppercase tracking-widest text-amber-300">Matches</span>
                    </button>
                  )}
                </div>
              )}

              <div className="p-6 bg-neutral-900/60 border border-neutral-800 rounded-3xl mt-4">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-500 mb-6 flex items-center gap-2">
                  <Shield size={12} className="text-purple-500" /> System Health
                </h4>
                <div className="space-y-4">
                  <HealthBar label="Database" status="Operational" />
                  <HealthBar label="Auth Service" status="Operational" />
                  <HealthBar label="Storage" status="Optimal" />
                </div>
              </div>
            </div>
          )}

          {activeTab === AdminTab.NOTIFICATIONS && (
            <motion.div
              key="notifications"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <AdminNotificationsTab 
                matches={matches} 
                users={users} 
                onPageChange={onPageChange} 
              />
            </motion.div>
          )}

          {activeTab === AdminTab.USERS && (
            <motion.div
              key="users"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.15 }}
              className="space-y-4"
            >
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
                <input 
                  type="text"
                  placeholder="Search by username or email..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-2xl py-4 pl-12 pr-4 text-xs font-bold outline-none focus:border-amber-500 transition-all"
                />
              </div>

              <div className="flex gap-2">
                {([
                  { id: 'all', label: `All (${users.length})` },
                  { id: 'active', label: `Active (${users.filter(u => !u.isBanned).length})` },
                  { id: 'blocked', label: `Blocked (${users.filter(u => u.isBanned).length})` }
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={`flex-1 min-h-[40px] rounded-xl text-[10px] font-black uppercase tracking-wider border transition-colors ${
                      userFilter === f.id
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                {(() => {
                  const filteredUsersList = users.filter(u => {
                    const q = String(searchTerm || '').toLowerCase();
                    const matchesText =
                      String(u?.username || '').toLowerCase().includes(q) ||
                      String(u?.email || '').toLowerCase().includes(q);
                    if (!matchesText) return false;
                    if (userFilter === 'active') return !u.isBanned;
                    if (userFilter === 'blocked') return Boolean(u.isBanned);
                    return true;
                  });
                  const visibleUsers = filteredUsersList.slice(0, visibleUsersLimit);
                  return (
                    <>
                      {visibleUsers.map((u) => {
                        const isSelfOrAdmin = u.id === auth.currentUser?.uid || Boolean(u.isAdmin);
                        const totalUserBalance =
                          Number(u.wallet?.deposit || 0) + Number(u.wallet?.winnings || 0) + Number(u.wallet?.bonus || 0);
                        return (
                          <div 
                            key={u.id}
                            onClick={() => onPageChange(Page.ADMIN_USER_PROFILE, u.id)}
                            className={`p-4 bg-neutral-900 border rounded-2xl flex items-center justify-between gap-3 group cursor-pointer transition-all ${
                              u.isBanned ? 'border-red-500/35 bg-red-950/10' : 'border-neutral-800 hover:border-amber-500/40'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={`w-10 h-10 rounded-xl bg-black flex items-center justify-center border shrink-0 ${
                                u.isBanned ? 'text-red-400 border-red-500/30' : 'text-neutral-500 border-white/5'
                              }`}>
                                {u.isBanned ? <Ban size={18} /> : <Users size={18} />}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h4 className="text-xs font-black text-white truncate">{u.username || 'Player'}</h4>
                                  {u.isBanned && (
                                    <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/30 shrink-0">
                                      Blocked
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] font-medium text-neutral-500 truncate">{u.email || ''}</p>
                                <p className="text-[11px] font-black text-emerald-400 mt-0.5 tabular-nums">
                                  ₹{totalUserBalance.toLocaleString()}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {!isSelfOrAdmin && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleBanUser(u.id!, Boolean(u.isBanned));
                                    }}
                                    className={`min-h-[38px] px-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider border flex items-center gap-1 transition-all active:scale-95 ${
                                      u.isBanned
                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25'
                                        : 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                                    }`}
                                  >
                                    {u.isBanned ? <Unlock size={13} /> : <Ban size={13} />}
                                    {u.isBanned ? 'Unlock' : 'Block'}
                                  </button>
                                  {isOwnerAdmin && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteUser(u);
                                      }}
                                      className="min-h-[38px] min-w-[38px] rounded-xl text-red-400 bg-red-500/15 border border-red-500/35 hover:bg-red-500/25 flex items-center justify-center transition-all active:scale-95"
                                      title="Delete User"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {filteredUsersList.length > visibleUsersLimit && (
                        <button
                          type="button"
                          onClick={() => setVisibleUsersLimit((prev) => prev + 40)}
                          className="w-full py-3 rounded-2xl bg-neutral-900 border border-neutral-800 text-xs font-black uppercase tracking-wider text-amber-400 hover:bg-neutral-800"
                        >
                          Show More Users ({filteredUsersList.length - visibleUsersLimit} remaining)
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.GAMES && (
            <motion.div
              key="games"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              className="space-y-4"
            >
              <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight text-white flex items-center gap-2">
                    <Globe size={16} className="text-blue-400" />
                    Games Management ({gamesList.length})
                  </h3>
                  <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                    Add new games, update game thumbnails/titles, or jump to a game&apos;s modes &amp; matches
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddGameModal}
                  className="min-h-[42px] px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shrink-0 shadow-lg shadow-purple-600/25"
                >
                  <Plus size={14} />
                  Add Game
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {gamesList.map((g) => {
                  const gameMatchCount = matches.filter((m) => (m.gameId || 'freefire') === g.id).length;
                  const gameModesCount = gameModesList.filter((md) => (md.gameId || 'freefire') === g.id).length;
                  return (
                    <div
                      key={g.id}
                      className="p-4 bg-neutral-900 border border-neutral-800 rounded-2xl flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-14 h-14 rounded-2xl overflow-hidden border border-white/10 bg-black shrink-0">
                          <SafeImage src={g.image} alt={g.title} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-black text-white truncate">{g.title}</h4>
                          <p className="text-[10px] font-mono text-neutral-500 truncate">ID: {g.id}</p>
                          <div className="flex items-center gap-2 mt-1 text-[10px] font-bold">
                            <span className="text-purple-400 tabular-nums">{gameModesCount} modes</span>
                            <span className="text-neutral-600">•</span>
                            <span className="text-emerald-400 tabular-nums">{gameMatchCount} matches</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditGameModal(g)}
                          className="min-h-[38px] px-3 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-[10px] font-black uppercase flex items-center gap-1"
                        >
                          <Edit2 size={12} />
                          Edit
                        </button>
                        {canManageContent && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedModesGameId(g.id);
                              setActiveTab(AdminTab.MODES);
                            }}
                            className="min-h-[38px] px-2.5 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 text-[10px] font-black uppercase"
                          >
                            Modes
                          </button>
                        )}
                        {canManageMatches && (
                          <button
                            type="button"
                            onClick={() => {
                              setMatchGameFilter(g.id);
                              setSelectedMatchModeKey(null);
                              setActiveTab(AdminTab.MATCHES);
                            }}
                            className="min-h-[38px] px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-black uppercase"
                          >
                            Matches
                          </button>
                        )}
                        {g.id !== 'freefire' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteGame(g)}
                            className="min-h-[38px] w-9 rounded-xl bg-red-500/10 hover:bg-red-500/25 border border-red-500/25 text-red-400 flex items-center justify-center"
                            title="Delete Game"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.MODES && canManageContent && (
            <motion.div
              key="modes"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
            >
              <AdminModes
                onPageChange={onPageChange}
                embedded
                initialGameId={selectedModesGameId}
                staffProfile={staffProfile}
              />
            </motion.div>
          )}

          {activeTab === AdminTab.MATCHES && (() => {
            const gamesById = gamesList.reduce((acc, g) => {
              acc[g.id] = g;
              return acc;
            }, {} as Record<string, Game>);

            const modeFolders = buildModeFolders({
              gamesList,
              gameModesList,
              matches,
              autoSchedules,
              selectedGameId: matchGameFilter,
            });

            const activeFolder: ModeFolder | null =
              selectedMatchModeKey
                ? modeFolders.find((f) => f.key === selectedMatchModeKey) || null
                : null;

            const handleModeAutoSwitch = async (folder: ModeFolder) => {
              if (isProcessing) return;
              const targetEnable = !folder.isAutoActive;
              setIsProcessing(true);
              try {
                const res = await toggleModeAutoRepeat({
                  folder,
                  enable: targetEnable,
                  gamesList,
                  allMatches: matches,
                });
                if (res.needsFirstMatch) {
                  showAdminToast(
                    'success',
                    `${folder.title} mein pehla match banayein (Auto ON set kar diya gaya hai).`
                  );
                  navigate(
                    `/admin/match/create?gameId=${encodeURIComponent(folder.gameId)}&modeDocId=${encodeURIComponent(folder.modeDocId)}&auto=1`
                  );
                  return;
                }
                if (targetEnable) {
                  showAdminToast(
                    'success',
                    res.spawnedNext && res.nextTime
                      ? `${folder.title} Auto Daily ON (12:00 AM) — Next match ${formatMatchTime(res.nextTime)} ban gaya!`
                      : `${folder.title} Auto Daily ON (12:00 AM).`
                  );
                } else {
                  showAdminToast('success', `${folder.title} Auto Daily OFF ho gaya.`);
                }
              } catch (err: any) {
                showAdminToast('error', err?.message || 'Auto Daily toggle update nahi ho paya.');
              } finally {
                setIsProcessing(false);
              }
            };

            const renderSimpleMatchCard = (m: Tournament, modeLabelOverride?: string) => {
              const hasRoomCreds = Boolean(m.roomId && m.roomPassword);
              const normalizedStatus = m.status === 'active' || !m.status ? 'upcoming' : m.status;
              const cardGameTitle = String(
                m.gameName || gamesById[m.gameId || 'freefire']?.title || m.gameId || 'Free Fire'
              );
              const modeLabel = modeLabelOverride || m.section || m.mode || 'Match';

              return (
                <div
                  key={m.id}
                  className="p-4 sm:p-5 bg-neutral-900 border border-neutral-800 rounded-2xl space-y-3.5"
                >
                  {/* Top Row: ID · Game · Mode | Action Icons */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-xs text-neutral-400">
                      <span className="font-bold text-purple-400 tabular-nums shrink-0">
                        {m.displayId || '#000'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-neutral-300 truncate">{cardGameTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{modeLabel}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleToggleMatchAutoRepeat(m);
                        }}
                        className={`min-h-[34px] px-2.5 rounded-lg text-[10px] font-bold border flex items-center gap-1 transition-colors disabled:opacity-50 ${
                          m.autoRepeatEnabled
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/25'
                            : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                        }`}
                        title="Auto Next-Date Match ON/OFF"
                      >
                        <Repeat size={12} />
                        <span>{m.autoRepeatEnabled ? 'Auto ON' : 'Auto OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleDuplicateMatch(m);
                        }}
                        className="w-8 h-8 bg-neutral-800 text-purple-400 rounded-lg hover:bg-purple-600 hover:text-white flex items-center justify-center transition-colors"
                        title="Duplicate Match"
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleEditMatch(m);
                        }}
                        className="w-8 h-8 bg-neutral-800 text-blue-400 rounded-lg hover:bg-blue-600 hover:text-white flex items-center justify-center transition-colors"
                        title="Edit Match"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsDeleteConfirmOpen({ isOpen: true, matchId: m.id });
                        }}
                        className="w-8 h-8 bg-neutral-800 text-red-400 rounded-lg hover:bg-red-600 hover:text-white flex items-center justify-center transition-colors"
                        title="Delete Match"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Title & Status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white truncate">{m.title}</h4>
                      <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-neutral-400">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock size={12} className="text-neutral-500" />
                          {formatMatchTime(m.time)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapIcon size={12} className="text-neutral-500" />
                          {m.map}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-bold shrink-0 ${
                        normalizedStatus === 'cancelled'
                          ? 'text-red-400'
                          : normalizedStatus === 'completed'
                          ? 'text-emerald-400'
                          : normalizedStatus === 'ongoing'
                          ? 'text-amber-400'
                          : 'text-blue-400'
                      }`}
                    >
                      {normalizedStatus === 'ongoing'
                        ? 'Live Now'
                        : normalizedStatus === 'completed'
                        ? 'Completed'
                        : normalizedStatus === 'cancelled'
                        ? 'Cancelled'
                        : 'Upcoming'}
                    </span>
                  </div>

                  {/* Key Numbers Row */}
                  <div className="grid grid-cols-3 gap-3 py-2.5 border-y border-neutral-800 text-xs">
                    <div>
                      <p className="text-neutral-500 text-[11px]">Slots</p>
                      <p className="font-bold text-white tabular-nums">
                        {m.playersCount || 0}/{m.totalSlots || m.maxPlayers || 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-neutral-500 text-[11px]">Entry</p>
                      <p className="font-bold text-emerald-400 tabular-nums">
                        {m.entryFee === 0 ? 'Free' : `₹${m.entryFee}`}
                      </p>
                    </div>
                    <div>
                      <p className="text-neutral-500 text-[11px]">Prize</p>
                      <p className="font-bold text-amber-400 tabular-nums">
                        {m.prizeType === 'perKill' ? `₹${m.perKillAmount}/kill` : `₹${m.prizePool}`}
                      </p>
                    </div>
                  </div>

                  {/* Simple Room ID & Password Bar */}
                  <div className="space-y-2 bg-black/50 p-3 rounded-xl border border-neutral-800/90">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-300">
                        <Key size={13} className={hasRoomCreds ? 'text-emerald-400' : 'text-amber-400'} />
                        Room ID &amp; Pass
                      </span>
                      <span className={`text-[11px] font-semibold ${hasRoomCreds ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {hasRoomCreds ? 'Published' : 'Pending'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Room ID"
                        defaultValue={m.roomId || ''}
                        id={`quick_room_${m.id}`}
                        className="flex-1 min-w-0 h-9 bg-neutral-900 border border-neutral-800 rounded-lg px-2.5 text-xs font-semibold text-white outline-none focus:border-purple-500 placeholder:text-neutral-600"
                      />
                      <input
                        type="text"
                        placeholder="Password"
                        defaultValue={m.roomPassword || ''}
                        id={`quick_pass_${m.id}`}
                        className="flex-1 min-w-0 h-9 bg-neutral-900 border border-neutral-800 rounded-lg px-2.5 text-xs font-semibold text-white outline-none focus:border-purple-500 placeholder:text-neutral-600"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const idInput = document.getElementById(`quick_room_${m.id}`) as HTMLInputElement;
                            const passInput = document.getElementById(`quick_pass_${m.id}`) as HTMLInputElement;
                            const rId = idInput ? idInput.value.trim() : '';
                            const rPass = passInput ? passInput.value.trim() : '';
                            const updates: any = {
                              roomId: rId,
                              roomPassword: rPass,
                              updatedAt: serverTimestamp(),
                            };
                            if (rId && m.status === 'upcoming') {
                              updates.status = 'ongoing';
                            }
                            await updateDoc(doc(db, 'matches', m.id), updates);

                            const credsChanged =
                              rId !== (m.roomId || '').trim() ||
                              rPass !== (m.roomPassword || '').trim();
                            if ((rId || rPass) && credsChanged) {
                              try {
                                await notifyRoomCredentials({
                                  matchId: m.id,
                                  matchTitle: m.title,
                                  roomId: rId,
                                  roomPassword: rPass,
                                });
                              } catch (notifErr) {
                                console.warn('Could not push inline room notification:', notifErr);
                              }
                            }
                            showAdminToast('success', 'Room ID/Pass saved & joined players notified!');
                          } catch (err: any) {
                            showAdminToast('error', err?.message || 'Failed to update room credentials.');
                          }
                        }}
                        className="h-9 px-3 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                        title="Save & Notify Players"
                      >
                        <Save size={13} />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>

                  {/* Clean Action Row: Status + Result / Room Modal */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1 bg-black/60 p-1 rounded-xl border border-neutral-800">
                      {([
                        { id: 'upcoming', label: 'Upcoming' },
                        { id: 'ongoing', label: 'Live' },
                        { id: 'completed', label: 'Done' },
                      ] as const).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          disabled={isProcessing || normalizedStatus === 'cancelled'}
                          onClick={() => handleQuickMatchStatusChange(m, st.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 whitespace-nowrap ${
                            normalizedStatus === st.id
                              ? st.id === 'ongoing'
                                ? 'bg-amber-500 text-black'
                                : st.id === 'completed'
                                ? 'bg-emerald-500 text-black'
                                : 'bg-blue-500 text-white'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                      {normalizedStatus !== 'completed' && normalizedStatus !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => setIsCancelConfirmOpen({ isOpen: true, match: m })}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-red-400 hover:bg-red-500/15 transition-colors whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setJoinedPlayersSearch('');
                          setSelectedJoinedPlayersMatch(m);
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap tabular-nums"
                      >
                        <UsersIcon size={13} />
                        <span>Joined ({Math.max(m.playersCount || 0, (m.players || []).length)})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenDeclareRoomModal(m)}
                        disabled={normalizedStatus === 'cancelled'}
                        className="min-h-[36px] px-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-45 whitespace-nowrap"
                      >
                        <Key size={13} className="text-purple-400" />
                        <span>{hasRoomCreds ? 'Edit Room' : 'Room Modal'}</span>
                      </button>

                      {normalizedStatus === 'cancelled' ? (
                        <span className="min-h-[36px] px-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap">
                          <XCircle size={13} />
                          Refunded
                        </span>
                      ) : normalizedStatus !== 'completed' ? (
                        <button
                          type="button"
                          onClick={() => handleDeclareResult(m)}
                          className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Trophy size={13} />
                          <span>Declare Result</span>
                        </button>
                      ) : (
                        <span className="min-h-[36px] px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap">
                          <CheckCheck size={13} />
                          Result Done
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            };

            const applySearchAndStatusFilter = (list: Tournament[]) =>
              list.filter((m) => {
                const gameTitle = String(m.gameName || gamesById[m.gameId || 'freefire']?.title || m.gameId || '');
                const matchText = `${String(m.displayId || '')} ${String(m.title || '')} ${String(m.section || '')} ${String(m.mode || '')} ${String(m.map || '')} ${gameTitle}`;
                const matchesSearch = matchText.toLowerCase().includes(String(searchTerm || '').trim().toLowerCase());
                if (!matchesSearch) return false;

                if (matchStatusFilter === 'upcoming') {
                  return !m.status || m.status === 'upcoming' || m.status === 'active';
                }
                if (matchStatusFilter === 'ongoing') return m.status === 'ongoing';
                if (matchStatusFilter === 'completed') return m.status === 'completed';
                if (matchStatusFilter === 'cancelled') return m.status === 'cancelled';
                if (matchStatusFilter === 'need_room') {
                  return (!m.roomId || !m.roomPassword) && m.status !== 'completed' && m.status !== 'cancelled';
                }
                if (matchStatusFilter === 'room_ready') {
                  return Boolean(m.roomId && m.roomPassword) && m.status !== 'completed' && m.status !== 'cancelled';
                }
                return true;
              });

            const matchesByGame = matches.filter((m) =>
              matchGameFilter === 'all' ? true : (m.gameId || 'freefire') === matchGameFilter
            );

            return (
              <motion.div
                key="matches"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -16 }}
                className="space-y-5"
              >
                {/* CASE A: Inside a Specific Mode Folder (e.g., BR SOLO or BR DUO only!) */}
                {matchOverviewView === 'modes' && activeFolder ? (
                  (() => {
                    const folderFiltered = applySearchAndStatusFilter(activeFolder.matches);
                    const visibleFolderMatches = folderFiltered.slice(0, visibleMatchesLimit);
                    const needRoomInFolder = activeFolder.needRoomCount;
                    const cancelledInFolder = activeFolder.matches.filter((m) => m.status === 'cancelled').length;

                    return (
                      <div className="space-y-4">
                        {/* Mode Folder Back Bar + Create Button */}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedMatchModeKey(null);
                                setMatchStatusFilter('all');
                                setSearchTerm('');
                              }}
                              className="min-h-[42px] px-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-200 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                            >
                              <ArrowLeft size={15} />
                              <span>All Modes</span>
                            </button>
                            <div className="min-w-0">
                              <h3 className="text-base font-bold text-white truncate">
                                {activeFolder.title}
                              </h3>
                              <p className="text-xs text-neutral-400 truncate">
                                {activeFolder.gameTitle}
                                {activeFolder.subtitle ? ` · ${activeFolder.subtitle}` : ''}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                `/admin/match/create?gameId=${encodeURIComponent(activeFolder.gameId)}&modeDocId=${encodeURIComponent(activeFolder.modeDocId)}`
                              )
                            }
                            className="min-h-[42px] px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-md shadow-purple-600/20 transition-colors"
                          >
                            <Plus size={16} />
                            <span>New {activeFolder.title}</span>
                          </button>
                        </div>

                        {/* Single Simple Auto Daily Switch (12:00 AM) */}
                        <div
                          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                            activeFolder.isAutoActive
                              ? 'bg-emerald-500/10 border-emerald-500/35'
                              : 'bg-neutral-900 border-neutral-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Repeat
                                size={15}
                                className={activeFolder.isAutoActive ? 'text-emerald-400' : 'text-neutral-400'}
                              />
                              <span className="text-sm font-bold text-white">
                                Auto Daily Next-Date (12:00 AM)
                              </span>
                            </div>
                            <p className="text-xs text-neutral-400 mt-1">
                              {activeFolder.isAutoActive
                                ? activeFolder.nextAutoTime
                                  ? `ON · Roz 12:00 AM ke baad automatic match banega (Next: ${formatMatchTime(activeFolder.nextAutoTime)})`
                                  : 'ON · Roz raat 12:00 AM ke baad agle din ka match automatic banega'
                                : `OFF · Turn ON karein taaki ${activeFolder.title} ka match daily automatic bane`}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => void handleModeAutoSwitch(activeFolder)}
                            className={`min-h-[42px] px-5 rounded-xl text-xs font-bold border shrink-0 transition-colors disabled:opacity-50 ${
                              activeFolder.isAutoActive
                                ? 'bg-emerald-500 border-emerald-400 text-black'
                                : 'bg-neutral-800 border-neutral-700 text-neutral-200 hover:text-white'
                            }`}
                          >
                            {activeFolder.isAutoActive ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        {/* Simple Search & 4 Clean Status Tabs */}
                        <div className="space-y-3">
                          <div className="relative">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" size={15} />
                            <input
                              type="text"
                              placeholder={`Search inside ${activeFolder.title}...`}
                              value={searchTerm}
                              onChange={(e) => setSearchTerm(e.target.value)}
                              className="w-full h-11 bg-neutral-900 border border-neutral-800 rounded-xl pl-10 pr-4 text-xs font-semibold outline-none focus:border-purple-500 text-white"
                            />
                          </div>

                          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                            {[
                              { id: 'all', label: `All (${activeFolder.matches.length})` },
                              { id: 'upcoming', label: `Upcoming (${activeFolder.upcomingCount})` },
                              { id: 'ongoing', label: `Live (${activeFolder.ongoingCount})` },
                              { id: 'completed', label: `Completed (${activeFolder.completedCount})` },
                              ...(needRoomInFolder > 0
                                ? [{ id: 'need_room', label: `Room Pending (${needRoomInFolder})` }]
                                : []),
                              ...(cancelledInFolder > 0
                                ? [{ id: 'cancelled', label: `Cancelled (${cancelledInFolder})` }]
                                : []),
                            ].map((tab) => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setMatchStatusFilter(tab.id as any)}
                                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                                  matchStatusFilter === tab.id
                                    ? 'bg-purple-600 border-purple-500 text-white'
                                    : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Matches strictly inside this Mode */}
                        {visibleFolderMatches.length === 0 ? (
                          <div className="p-8 rounded-2xl bg-neutral-900/70 border border-neutral-800 text-center space-y-3">
                            <p className="text-sm font-bold text-white">
                              {activeFolder.matches.length === 0
                                ? `${activeFolder.title} mein abhi koi match nahi hai`
                                : 'Is filter mein koi match nahi mila'}
                            </p>
                            <p className="text-xs text-neutral-400">
                              Niche button dabakar {activeFolder.title} ka naya match banayein.
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  `/admin/match/create?gameId=${encodeURIComponent(activeFolder.gameId)}&modeDocId=${encodeURIComponent(activeFolder.modeDocId)}`
                                )
                              }
                              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors"
                            >
                              <Plus size={16} />
                              <span>Create {activeFolder.title} Match</span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3.5">
                            {visibleFolderMatches.map((m) => renderSimpleMatchCard(m, activeFolder.title))}
                            {folderFiltered.length > visibleMatchesLimit && (
                              <button
                                type="button"
                                onClick={() => setVisibleMatchesLimit((prev) => prev + 40)}
                                className="w-full py-3 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-bold text-purple-400 hover:bg-neutral-800"
                              >
                                Show More ({folderFiltered.length - visibleMatchesLimit} remaining)
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  /* CASE B: Mode Folders Hub (Default) OR All Matches Overview */
                  <div className="space-y-4">
                    {/* Top Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-white">
                          {matchOverviewView === 'modes' ? 'Matches by Mode' : 'All Matches'}
                        </h3>
                        <p className="text-xs text-neutral-400">
                          {matchOverviewView === 'modes'
                            ? 'BR Solo, BR Duo, CS, Lone Wolf alag-alag mode folder mein manage karein'
                            : 'Sabhi modes ke matches ek list mein'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center p-1 bg-neutral-900 border border-neutral-800 rounded-xl">
                          <button
                            type="button"
                            onClick={() => {
                              setMatchOverviewView('modes');
                              setSelectedMatchModeKey(null);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                              matchOverviewView === 'modes'
                                ? 'bg-purple-600 text-white'
                                : 'text-neutral-400 hover:text-white'
                            }`}
                          >
                            By Mode
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMatchOverviewView('all');
                              setSelectedMatchModeKey(null);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                              matchOverviewView === 'all'
                                ? 'bg-purple-600 text-white'
                                : 'text-neutral-400 hover:text-white'
                            }`}
                          >
                            All List
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (matchGameFilter !== 'all') {
                              navigate(`/admin/match/create?gameId=${encodeURIComponent(matchGameFilter)}`);
                            } else {
                              onPageChange(Page.ADMIN_CREATE_MATCH);
                            }
                          }}
                          className="min-h-[40px] px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shadow-md shadow-purple-600/20 transition-colors"
                        >
                          <Plus size={15} />
                          <span>Create Match</span>
                        </button>
                      </div>
                    </div>

                    {/* Game Filter Row */}
                    <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => {
                          setMatchGameFilter('all');
                          setSelectedMatchModeKey(null);
                        }}
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                          matchGameFilter === 'all'
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                        }`}
                      >
                        All Games ({matches.length})
                      </button>
                      {gamesList.map((g) => {
                        const count = matches.filter((m) => (m.gameId || 'freefire') === g.id).length;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => {
                              setMatchGameFilter(g.id);
                              setSelectedMatchModeKey(null);
                            }}
                            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                              matchGameFilter === g.id
                                ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                                : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {g.title} ({count})
                          </button>
                        );
                      })}
                    </div>

                    {/* Search Bar */}
                    <div className="relative">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
                      <input
                        type="text"
                        placeholder="Search Match ID (#012), Title, Mode (BR Duo) or Map..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full h-11 bg-neutral-900 border border-neutral-800 rounded-xl pl-10 pr-4 text-xs font-semibold outline-none focus:border-purple-500 text-white"
                      />
                    </div>

                    {matchOverviewView === 'modes' && !searchTerm.trim() ? (
                      /* Separate Mode Cards Grid: BR SOLO, BR DUO, BR SQUAD, CS, LONE WOLF... */
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {modeFolders.map((folder) => {
                          const activeCount = folder.upcomingCount + folder.ongoingCount;
                          return (
                            <div
                              key={folder.key}
                              className="bg-neutral-900 border border-neutral-800 hover:border-neutral-700 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors"
                            >
                              {/* Card Clickable Body */}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMatchModeKey(folder.key);
                                  setMatchStatusFilter('all');
                                }}
                                className="p-4 text-left w-full flex items-start gap-3 hover:bg-neutral-800/35 transition-colors"
                              >
                                <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-950 border border-neutral-800 shrink-0 flex items-center justify-center">
                                  {folder.image ? (
                                    <SafeImage
                                      src={folder.image}
                                      alt={folder.title}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Layers size={20} className="text-purple-400" />
                                  )}
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <h4 className="text-sm font-bold text-white truncate">
                                      {folder.title}
                                    </h4>
                                    <ChevronRight size={16} className="text-neutral-500 shrink-0" />
                                  </div>

                                  <p className="text-xs text-neutral-400 truncate mt-0.5">
                                    {folder.gameTitle}
                                    {folder.subtitle ? ` · ${folder.subtitle}` : ''}
                                  </p>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-2 text-xs tabular-nums">
                                    {activeCount > 0 ? (
                                      <span className="font-semibold text-neutral-200">
                                        {folder.upcomingCount} Upcoming · {folder.ongoingCount} Live
                                      </span>
                                    ) : (
                                      <span className="text-neutral-500">
                                        {folder.totalCount > 0
                                          ? `${folder.totalCount} Past Match${folder.totalCount > 1 ? 'es' : ''}`
                                          : 'No matches yet'}
                                      </span>
                                    )}
                                    {folder.needRoomCount > 0 && (
                                      <span className="text-amber-400 font-semibold">
                                        · Room Pending ({folder.needRoomCount})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              {/* Card Bottom Action Bar: Auto Daily Toggle + Quick Create */}
                              <div className="px-4 py-2.5 bg-black/40 border-t border-neutral-800/80 flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() => void handleModeAutoSwitch(folder)}
                                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap ${
                                    folder.isAutoActive
                                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/25'
                                      : 'bg-neutral-800/90 border-neutral-700 text-neutral-400 hover:text-white'
                                  }`}
                                  title="Daily 12:00 AM Auto Next-Date Match"
                                >
                                  <Repeat size={12} />
                                  <span>{folder.isAutoActive ? 'Auto ON' : 'Auto OFF'}</span>
                                </button>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(
                                        `/admin/match/create?gameId=${encodeURIComponent(folder.gameId)}&modeDocId=${encodeURIComponent(folder.modeDocId)}`
                                      )
                                    }
                                    className="min-h-[34px] px-2.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Plus size={12} />
                                    <span>Add</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMatchModeKey(folder.key);
                                      setMatchStatusFilter('all');
                                    }}
                                    className="min-h-[34px] px-3 rounded-lg bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/35 text-purple-300 text-[11px] font-bold whitespace-nowrap"
                                  >
                                    Manage
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* Search results OR explicit All List view */
                      (() => {
                        const allFiltered = applySearchAndStatusFilter(matchesByGame);
                        const visibleAll = allFiltered.slice(0, visibleMatchesLimit);
                        return (
                          <div className="space-y-4">
                            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                              {[
                                { id: 'all', label: `All (${matchesByGame.length})` },
                                {
                                  id: 'upcoming',
                                  label: `Upcoming (${matchesByGame.filter((m) => !m.status || m.status === 'upcoming' || m.status === 'active').length})`,
                                },
                                {
                                  id: 'ongoing',
                                  label: `Live (${matchesByGame.filter((m) => m.status === 'ongoing').length})`,
                                },
                                {
                                  id: 'completed',
                                  label: `Completed (${matchesByGame.filter((m) => m.status === 'completed').length})`,
                                },
                                {
                                  id: 'need_room',
                                  label: `Room Pending (${matchesByGame.filter((m) => (!m.roomId || !m.roomPassword) && m.status !== 'completed' && m.status !== 'cancelled').length})`,
                                },
                              ].map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => setMatchStatusFilter(tab.id as any)}
                                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                                    matchStatusFilter === tab.id
                                      ? 'bg-purple-600 border-purple-500 text-white'
                                      : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>

                            {visibleAll.length === 0 ? (
                              <div className="p-8 rounded-2xl bg-neutral-900/70 border border-neutral-800 text-center text-xs text-neutral-400">
                                Koi match nahi mila.
                              </div>
                            ) : (
                              <div className="space-y-3.5">
                                {visibleAll.map((m) => renderSimpleMatchCard(m))}
                                {allFiltered.length > visibleMatchesLimit && (
                                  <button
                                    type="button"
                                    onClick={() => setVisibleMatchesLimit((prev) => prev + 40)}
                                    className="w-full py-3 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-bold text-purple-400 hover:bg-neutral-800"
                                  >
                                    Show More ({allFiltered.length - visibleMatchesLimit} remaining)
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                )}
              </motion.div>
            );
          })()}

          {activeTab === AdminTab.TRANSACTIONS && (() => {
            const usersById = users.reduce((acc, u) => {
              if (u.id) acc[u.id] = u;
              return acc;
            }, {} as Record<string, User>);

            const withdrawalTxs = transactions.filter(t => t.type === 'withdraw' || t.type === 'withdrawal');
            const depositTxs = transactions.filter(t => t.type === 'deposit');
            const matchTxs = transactions.filter(t => t.type === 'entry' || t.type === 'win' || t.type === 'refund');
            const bonusTxs = transactions.filter(t => t.type === 'gift_card' || t.type === 'bonus' || t.type === 'referral');

            const activeList = (
              txSection === 'withdrawals' ? withdrawalTxs :
              txSection === 'deposits' ? depositTxs :
              txSection === 'matches' ? matchTxs :
              txSection === 'bonuses' ? bonusTxs :
              transactions
            ).filter((t) => {
              const q = String(txSearch || '').trim().toLowerCase();
              if (!q) return true;
              const u = usersById[t.userId];
              return (
                String(t.title || '').toLowerCase().includes(q) ||
                String(t.type || '').toLowerCase().includes(q) ||
                String(t.userName || u?.username || '').toLowerCase().includes(q) ||
                String(t.userEmail || u?.email || '').toLowerCase().includes(q) ||
                String(t.payoutDetails?.upiId || '').toLowerCase().includes(q) ||
                String(t.payoutDetails?.accountNumber || '').toLowerCase().includes(q)
              );
            });

            return (
              <motion.div
                key="transactions"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="space-y-4"
              >
                <div className="relative">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
                  <input
                    type="text"
                    placeholder="Search player, UPI, bank A/C, or title..."
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    className="w-full bg-neutral-900 border border-neutral-800 rounded-2xl py-3.5 pl-11 pr-4 text-xs font-bold outline-none focus:border-amber-500 transition-all"
                  />
                </div>

                {/* Separate Transaction Category Sections */}
                <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {([
                    { id: 'withdrawals', label: `Withdrawals (${withdrawalTxs.length})`, badge: pendingWithdrawalsCount },
                    { id: 'deposits', label: `Deposits (${depositTxs.length})`, badge: 0 },
                    { id: 'matches', label: `Matches (${matchTxs.length})`, badge: 0 },
                    { id: 'bonuses', label: `Gift & Bonus (${bonusTxs.length})`, badge: 0 },
                    { id: 'all', label: `All (${transactions.length})`, badge: 0 },
                  ] as const).map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setTxSection(sec.id)}
                      className={`min-h-[40px] px-3.5 rounded-xl text-[10px] font-black uppercase tracking-wider whitespace-nowrap border flex items-center gap-1.5 transition-all ${
                        txSection === sec.id
                          ? 'bg-gradient-to-r from-red-600 to-amber-600 border-amber-400/50 text-white shadow-md'
                          : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                      }`}
                    >
                      <span>{sec.label}</span>
                      {sec.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-black/40 text-amber-300 text-[9px] tabular-nums">
                          {sec.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 bg-neutral-900/90 border border-neutral-800 rounded-2xl px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider text-neutral-300 truncate">
                      Limits: Deposit ₹{activeWalletLimits.minDeposit}–₹{activeWalletLimits.maxDeposit} · Withdraw ₹{activeWalletLimits.minWithdraw}–₹{activeWalletLimits.maxWithdraw}
                    </p>
                  </div>
                  {isOwnerAdmin && (
                    <button
                      type="button"
                      onClick={() => setActiveTab(AdminTab.PAYMENT)}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-[9px] font-black uppercase tracking-wider shrink-0"
                    >
                      Manage Limits
                    </button>
                  )}
                </div>

                {txActionFeedback && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                      txActionFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {txActionFeedback.type === 'success' ? (
                        <CheckCircle2 size={16} className="shrink-0 text-emerald-400" />
                      ) : (
                        <AlertCircle size={16} className="shrink-0 text-red-400" />
                      )}
                      <span>{txActionFeedback.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTxActionFeedback(null)}
                      className="text-[10px] font-black uppercase px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 shrink-0"
                    >
                      Close
                    </button>
                  </div>
                )}

                {activeList.length === 0 ? (
                  <div className="py-12 bg-neutral-900 border border-neutral-800 rounded-2xl text-center">
                    <p className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                      No transactions in this section
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeList.slice(0, visibleTxLimit).map((t) => {
                      const u = usersById[t.userId];
                      const playerName = t.userName || u?.username || 'Player';
                      const safeType = String(t.type || 'transaction');
                      const isCredit =
                        safeType === 'deposit' ||
                        safeType === 'win' ||
                        safeType === 'refund' ||
                        safeType === 'gift_card' ||
                        safeType === 'bonus' ||
                        safeType === 'referral';
                      const isWithdraw = safeType === 'withdraw' || safeType === 'withdrawal';
                      const isPendingWithdraw = isWithdraw && String(t.status || '').toLowerCase() === 'pending';

                      const payout = t.payoutDetails || (isWithdraw && u?.savedBankDetails ? { method: 'bank', ...u.savedBankDetails } : isWithdraw && u?.savedUpiId ? { method: 'upi', upiId: u.savedUpiId } : null);

                      return (
                        <div key={t.id} className="p-4 bg-neutral-900 border border-neutral-800 rounded-2xl space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center border border-white/5 shrink-0 ${
                                  isCredit ? 'text-emerald-400 bg-emerald-400/10' : 'text-red-400 bg-red-400/10'
                                }`}
                              >
                                {isCredit ? <Plus size={16} /> : <Minus size={16} />}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-xs font-black text-white truncate">
                                  {t.title || safeType.toUpperCase()}
                                </h4>
                                <p className="text-[10px] font-semibold text-neutral-400 truncate">
                                  {playerName} · {safeType.toUpperCase()}
                                </p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <p className={`text-sm font-black italic tabular-nums ${isCredit ? 'text-emerald-400' : 'text-red-400'}`}>
                                {isCredit ? '+' : '-'}₹{Number(t.amount || 0)}
                              </p>
                              <span
                                className={`text-[9px] font-black uppercase tracking-wider ${
                                  t.status === 'completed' ? 'text-emerald-400' : t.status === 'pending' ? 'text-amber-400' : 'text-red-400'
                                }`}
                              >
                                {String(t.status || 'completed')}
                              </span>
                            </div>
                          </div>

                          {/* Payout Details (Bank Card or UPI) for Withdrawals */}
                          {isWithdraw && payout && (
                            <div className="p-3 rounded-xl bg-black/70 border border-white/5 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                                  {payout.method === 'upi' ? <Smartphone size={12} /> : <Landmark size={12} />}
                                  {payout.method === 'upi' ? 'UPI Payout Details' : 'Bank Card Payout Details'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyCredential(
                                      payout.method === 'upi'
                                        ? payout.upiId || ''
                                        : `${payout.accountHolder || ''} | ${payout.bankName || ''} | ${payout.accountNumber || ''} | ${payout.ifscCode || ''}`,
                                      `tx_${t.id}`
                                    )
                                  }
                                  className="text-[10px] font-bold text-neutral-300 hover:text-white flex items-center gap-1"
                                >
                                  {copiedKey === `tx_${t.id}` ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                                  Copy
                                </button>
                              </div>
                              {payout.method === 'upi' ? (
                                <p className="font-mono text-emerald-400 font-bold">{payout.upiId || ''}</p>
                              ) : (
                                <div className="text-[11px] text-neutral-300 space-y-0.5">
                                  <p>{payout.accountHolder || ''} · {payout.bankName || ''}</p>
                                  <p className="font-mono text-amber-300 tabular-nums">
                                    A/C: {payout.accountNumber || ''} · IFSC: {payout.ifscCode || ''}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-between text-[10px] text-neutral-500">
                            <span>{t.createdAt?.toDate ? t.createdAt.toDate().toLocaleString() : 'Recent'}</span>
                            <button
                              type="button"
                              onClick={() => onPageChange(Page.ADMIN_USER_PROFILE, t.userId)}
                              className="font-bold text-amber-400 hover:underline"
                            >
                              View Player
                            </button>
                          </div>

                          {isPendingWithdraw && (
                            <div className="flex gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleConfirmWithdrawal(t)}
                                disabled={isProcessing}
                                className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
                              >
                                <CheckCircle2 size={14} />
                                Confirm Payout
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectWithdrawal(t)}
                                disabled={isProcessing}
                                className="flex-1 min-h-[42px] rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
                              >
                                <XCircle size={14} />
                                Reject &amp; Refund
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {activeList.length > visibleTxLimit && (
                      <button
                        type="button"
                        onClick={() => setVisibleTxLimit((prev) => prev + 40)}
                        className="w-full py-3 rounded-2xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-xs font-black uppercase tracking-wider text-amber-400 transition-colors"
                      >
                        Show More Transactions ({activeList.length - visibleTxLimit} remaining)
                      </button>
                    )}
                  </div>
                )}
              </motion.div>
            );
          })()}

          {activeTab === AdminTab.GIFTCARDS && (
            <motion.div
              key="giftcards"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="space-y-6"
            >
              {/* Create Gift Card Form */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      Create Gift Card
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Users redeem these codes from Profile → Redeem Gift Card
                    </p>
                  </div>
                  <Ticket size={18} className="text-amber-400 shrink-0" />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">Code *</label>
                    <input
                      type="text"
                      value={giftCardForm.code}
                      onChange={(e) => setGiftCardForm({ ...giftCardForm, code: e.target.value.toUpperCase() })}
                      placeholder="SHERU100"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-black tracking-widest uppercase text-white outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">Amount (₹) *</label>
                    <input
                      type="number"
                      min={1}
                      value={giftCardForm.amount}
                      onChange={(e) => setGiftCardForm({ ...giftCardForm, amount: e.target.value })}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500 tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">Credit Wallet</label>
                    <select
                      value={giftCardForm.walletType}
                      onChange={(e) => setGiftCardForm({ ...giftCardForm, walletType: e.target.value as 'deposit' | 'bonus' })}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500"
                    >
                      <option value="deposit">Deposit Wallet</option>
                      <option value="bonus">Bonus Wallet</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">Max Redemptions</label>
                    <input
                      type="number"
                      min={1}
                      value={giftCardForm.maxUses}
                      onChange={(e) => setGiftCardForm({ ...giftCardForm, maxUses: e.target.value })}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500 tabular-nums"
                    />
                  </div>
                </div>

                <input
                  type="text"
                  value={giftCardForm.title}
                  onChange={(e) => setGiftCardForm({ ...giftCardForm, title: e.target.value })}
                  placeholder="Optional Label (e.g. Weekend Giveaway)"
                  className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500"
                />

                {giftCardFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      giftCardFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {giftCardFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{giftCardFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCreateGiftCard}
                  disabled={isProcessing}
                  className="w-full min-h-[48px] bg-gradient-to-r from-red-600 to-amber-600 text-white rounded-2xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                  Create Gift Card
                </button>
              </div>

              {/* Existing Gift Cards */}
              <div className="space-y-3">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-500 pl-1">
                  All Gift Cards ({giftCards.length})
                </h4>
                {giftCards.length === 0 ? (
                  <div className="py-10 bg-neutral-900 border border-dashed border-neutral-800 rounded-2xl text-center">
                    <p className="text-xs text-neutral-500">No gift cards created yet.</p>
                  </div>
                ) : (
                  giftCards.map((card) => (
                    <div key={card.id} className="p-4 bg-neutral-900 border border-neutral-800 rounded-2xl flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-black tracking-widest text-amber-400">{card.code}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyCredential(card.code, `gc_${card.id}`)}
                            className="p-1 text-neutral-400 hover:text-white"
                            title="Copy Code"
                          >
                            {copiedKey === `gc_${card.id}` ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                          </button>
                          <span
                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${
                              card.isActive
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                                : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                            }`}
                          >
                            {card.isActive ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-white mt-1 tabular-nums">
                          ₹{card.amount} → {card.walletType === 'bonus' ? 'Bonus' : 'Deposit'} · Used {card.usedCount || 0}/{card.maxUses || 1}
                        </p>
                        {card.title && <p className="text-[10px] text-neutral-500 truncate">{card.title}</p>}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleGiftCard(card)}
                          className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-[10px] font-black uppercase text-neutral-200 border border-white/10"
                        >
                          {card.isActive ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGiftCard(card)}
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 flex items-center justify-center"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.RULES && (
            <motion.div
              key="rules"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              {/* Header & Add Section Action */}
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black italic uppercase tracking-tight text-white flex items-center gap-2">
                    <ListChecks size={16} className="text-purple-400" />
                    Rules &amp; Fair Play Manager
                  </h3>
                  <p className="text-[8px] font-black uppercase tracking-widest text-neutral-500 mt-0.5">
                    Manage &ldquo;Rules &amp; Fair Play&rdquo; (Profile/Notice) and all game mode rules
                  </p>
                </div>
                <button
                  onClick={() => setIsAddSectionModalOpen(true)}
                  className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all shadow-md shadow-purple-600/20"
                >
                  <PlusCircle size={13} />
                  Add Section
                </button>
              </div>

              {/* Dynamic Horizontal Section Tabs */}
              <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                {allAvailableRuleSections.map((sec) => {
                  const isActive = activeRuleTab === sec.id;
                  return (
                    <button
                      key={sec.id}
                      onClick={() => setActiveRuleTab(sec.id)}
                      className={`px-4 py-3 rounded-2xl text-[9px] font-black uppercase tracking-wider transition-all whitespace-nowrap border flex items-center gap-2 ${
                        isActive
                          ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/30'
                          : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
                      }`}
                    >
                      <span>{sec.title}</span>
                      <span className={`text-[8px] px-1.5 py-0.2 rounded-full font-bold ${
                        isActive ? 'bg-black/40 text-purple-200' : 'bg-neutral-800 text-neutral-500'
                      }`}>
                        {sec.rulesCount}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Active Section Rule Configuration Card */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                {/* Section Meta Inputs */}
                <div className="grid grid-cols-2 gap-3 pb-4 border-b border-neutral-800">
                  <div className="space-y-1">
                    <label className="text-[8px] font-black uppercase tracking-widest text-neutral-500">Section Title</label>
                    <input 
                      type="text"
                      value={activeSectionTitle}
                      onChange={(e) => setActiveSectionTitle(e.target.value)}
                      placeholder="e.g. Battle Royale"
                      className="w-full bg-black border border-neutral-800 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none focus:border-purple-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[8px] font-black uppercase tracking-widest text-neutral-500">Category Tag</label>
                    <input 
                      type="text"
                      value={activeSectionCategory}
                      onChange={(e) => setActiveSectionCategory(e.target.value)}
                      placeholder="e.g. BR Esports"
                      className="w-full bg-black border border-neutral-800 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                {/* Editor Mode Switcher */}
                <div className="flex items-center justify-between">
                  <div className="flex gap-1 p-1 bg-black rounded-xl border border-neutral-800">
                    <button
                      onClick={() => setRuleEditMode('interactive')}
                      className={`px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-wider transition-all ${
                        ruleEditMode === 'interactive' ? 'bg-purple-600 text-white' : 'text-neutral-500'
                      }`}
                    >
                      Interactive Builder ({ruleList.length})
                    </button>
                    <button
                      onClick={() => setRuleEditMode('raw')}
                      className={`px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-wider transition-all ${
                        ruleEditMode === 'raw' ? 'bg-purple-600 text-white' : 'text-neutral-500'
                      }`}
                    >
                      Multi-line Text
                    </button>
                  </div>

                  {/* Preset Template Loaders */}
                  <div className="relative group">
                    <button className="text-[8px] font-black uppercase tracking-wider text-purple-400 bg-purple-500/10 border border-purple-500/20 px-2.5 py-1.5 rounded-lg flex items-center gap-1">
                      <Sparkles size={11} />
                      Load Preset
                    </button>
                    <div className="absolute right-0 top-full mt-1 hidden group-hover:flex flex-col bg-neutral-900 border border-neutral-800 rounded-xl p-1.5 shadow-2xl z-20 w-48 space-y-1">
                      {Object.keys(RULE_PRESETS).map(pKey => (
                        <button
                          key={pKey}
                          onClick={() => handleApplyPresetTemplate(pKey)}
                          className="text-left px-3 py-2 rounded-lg text-[9px] font-bold text-neutral-300 hover:bg-purple-600 hover:text-white transition-colors"
                        >
                          {RULE_PRESETS[pKey].title}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Interactive Builder Mode */}
                {ruleEditMode === 'interactive' ? (
                  <div className="space-y-3">
                    {/* Add Single Rule Input */}
                    <div className="flex gap-2">
                      <input 
                        type="text"
                        placeholder="Add a new rule item (e.g. Device Requirement, Headshot Limit)..."
                        value={newSingleRuleText}
                        onChange={(e) => setNewSingleRuleText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSingleRule();
                          }
                        }}
                        className="flex-1 bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-medium text-white outline-none focus:border-purple-500 placeholder:text-neutral-600"
                      />
                      <button
                        onClick={handleAddSingleRule}
                        className="px-4 py-3 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider active:scale-95 transition-all"
                      >
                        Add
                      </button>
                    </div>

                    {/* Rule List Items */}
                    <div className="space-y-2 max-h-96 overflow-y-auto pr-1 no-scrollbar">
                      {ruleList.length === 0 ? (
                        <div className="py-8 text-center bg-black/40 rounded-2xl border border-dashed border-neutral-800">
                          <p className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">No rules in this section yet</p>
                          <p className="text-[8px] text-neutral-600 mt-1">Use the input above or load a starter preset</p>
                        </div>
                      ) : (
                        ruleList.map((r, idx) => (
                          <div key={idx} className="p-3.5 bg-black/60 border border-neutral-800/80 rounded-2xl flex items-start gap-3 group">
                            <span className="w-5 h-5 rounded-full bg-neutral-800 text-purple-400 text-[9px] font-black flex items-center justify-center shrink-0 mt-0.5">
                              {idx + 1}
                            </span>
                            <div className="flex-1">
                              <input 
                                type="text"
                                value={r}
                                onChange={(e) => {
                                  const updated = [...ruleList];
                                  updated[idx] = e.target.value;
                                  setRuleList(updated);
                                  setRuleText(updated.join('\n'));
                                }}
                                className="w-full bg-transparent text-xs text-neutral-200 font-medium outline-none focus:text-white"
                              />
                            </div>
                            <div className="flex items-center gap-1 opacity-60 group-hover:opacity-100 transition-opacity shrink-0">
                              <button 
                                onClick={() => handleMoveRule(idx, 'up')}
                                disabled={idx === 0}
                                className="p-1 hover:text-purple-400 disabled:opacity-20"
                                title="Move Up"
                              >
                                <ChevronUp size={14} />
                              </button>
                              <button 
                                onClick={() => handleMoveRule(idx, 'down')}
                                disabled={idx === ruleList.length - 1}
                                className="p-1 hover:text-purple-400 disabled:opacity-20"
                                title="Move Down"
                              >
                                <ChevronDown size={14} />
                              </button>
                              <button 
                                onClick={() => handleDeleteSingleRule(idx)}
                                className="p-1 hover:text-red-400 text-neutral-500"
                                title="Delete Rule"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  /* Multi-line Raw Mode */
                  <div className="space-y-2">
                    <p className="text-[8px] font-black text-neutral-500 uppercase tracking-widest">
                      Enter one rule per line ({ruleText.split('\n').filter(r => r.trim().length > 0).length} lines detected)
                    </p>
                    <textarea
                      value={ruleText}
                      onChange={(e) => {
                        setRuleText(e.target.value);
                        setRuleList(e.target.value.split('\n').filter(r => r.trim().length > 0));
                      }}
                      placeholder="Enter match rules here..."
                      className="w-full h-80 bg-black border border-neutral-800 rounded-2xl p-4 text-[11px] font-medium text-neutral-300 outline-none focus:border-purple-500 transition-all resize-none no-scrollbar leading-loose font-mono"
                    />
                  </div>
                )}

                {/* Save Regulations & Section Actions */}
                <div className="pt-2 flex flex-col gap-2">
                  <button
                    onClick={handleSaveCurrentSectionRules}
                    disabled={isProcessing}
                    className="w-full py-4 bg-purple-600 hover:bg-purple-500 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all"
                  >
                    {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    Save "{activeSectionTitle}" Regulations
                  </button>

                  {!['fair_play', 'battle_royale', 'clash_squad', 'lone_wolf'].includes(activeRuleTab) && (
                    <button
                      onClick={() => handleDeleteCustomSectionRules(activeRuleTab, activeSectionTitle)}
                      disabled={isProcessing}
                      className="w-full py-2.5 text-red-400 hover:text-red-300 text-[8px] font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Trash2 size={12} />
                      Delete This Custom Section Rules
                    </button>
                  )}
                </div>
              </div>

              {/* Guidelines Info Banner */}
              <div className="p-4 bg-purple-500/5 border border-purple-500/10 rounded-2xl">
                 <p className="text-[8px] font-black text-purple-400 uppercase tracking-widest leading-relaxed flex items-center gap-1.5">
                   <Sparkles size={12} />
                   Live Sync: Rules configured here are dynamically matched to user screens by Section and Mode name.
                 </p>
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.REFERRAL && isOwnerAdmin && (
            <motion.div
              key="referral"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              {/* Referral Settings */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-6">
                <div className="flex items-center justify-between mb-2">
                   <h3 className="text-sm font-black italic uppercase tracking-tight text-white">Referral Engine</h3>
                   <Copy size={16} className="text-purple-500" />
                </div>
                
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Base Invite URL (generates /invite/CODE links)</label>
                      <button
                        type="button"
                        onClick={() => setAppSettings({
                          ...appSettings,
                          referral: { ...appSettings?.referral, baseUrl: window.location.origin }
                        })}
                        className="text-[9px] font-black uppercase tracking-wider text-amber-400 hover:text-amber-300"
                      >
                        Use Current Live URL
                      </button>
                    </div>
                    <input 
                      type="text"
                      placeholder={window.location.origin}
                      value={appSettings?.referral?.baseUrl || ''}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        referral: { ...appSettings?.referral, baseUrl: e.target.value }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Per Referral Reward (₹)</label>
                    <input 
                      type="number"
                      value={appSettings?.referral?.perReferralReward || 0}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        referral: { ...appSettings?.referral, perReferralReward: Number(e.target.value) }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Reward Type</label>
                    <select 
                      value={appSettings?.referral?.rewardType || 'deposit'}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        referral: { ...appSettings?.referral, rewardType: e.target.value }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500 appearance-none shadow-none ring-0"
                    >
                      <option value="deposit">Deposit Only</option>
                      <option value="bonus">Bonus Only</option>
                      <option value="both">Both (Split)</option>
                    </select>
                  </div>

                  {appSettings?.referral?.rewardType === 'both' && (
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Deposit %</label>
                        <input 
                          type="number"
                          value={appSettings?.referral?.depositPercentage || 50}
                          onChange={(e) => setAppSettings({
                            ...appSettings,
                            referral: { ...appSettings?.referral, depositPercentage: Number(e.target.value) }
                          })}
                          className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Bonus %</label>
                        <input 
                          type="number"
                          value={appSettings?.referral?.bonusPercentage || 50}
                          onChange={(e) => setAppSettings({
                            ...appSettings,
                            referral: { ...appSettings?.referral, bonusPercentage: Number(e.target.value) }
                          })}
                          className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">New User Reward (₹)</label>
                    <input 
                      type="number"
                      value={appSettings?.referral?.newUserReward || 0}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        referral: { ...appSettings?.referral, newUserReward: Number(e.target.value) }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                <button 
                  onClick={() => handleSaveSettings(appSettings)}
                  disabled={isProcessing}
                  className="w-full py-4 bg-purple-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Referral configuration
                </button>
              </div>

              {/* Support Settings */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-6">
                <div className="flex items-center justify-between mb-2">
                   <h3 className="text-sm font-black italic uppercase tracking-tight text-white">Customer support</h3>
                   <UsersIcon size={16} className="text-blue-500" />
                </div>
                
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-600 ml-1">WhatsApp link</label>
                    <input 
                      type="text"
                      placeholder="https://wa.me/..."
                      value={appSettings?.support?.whatsapp || ''}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        support: { ...appSettings?.support, whatsapp: e.target.value }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-600 ml-1">Telegram link</label>
                    <input 
                      type="text"
                      placeholder="https://t.me/..."
                      value={appSettings?.support?.telegram || ''}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        support: { ...appSettings?.support, telegram: e.target.value }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-600 ml-1">support email</label>
                    <input 
                      type="email"
                      placeholder="support@example.com"
                      value={appSettings?.support?.email || ''}
                      onChange={(e) => setAppSettings({
                        ...appSettings,
                        support: { ...appSettings?.support, email: e.target.value }
                      })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                <button 
                  onClick={() => handleSaveSettings(appSettings)}
                  disabled={isProcessing}
                  className="w-full py-4 bg-blue-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-blue-600/30 active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Update support links
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.SETTINGS && isOwnerAdmin && (
            <motion.div
              key="settings"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">App Branding & Logo</h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Customize the App Name and Logo shown on Login, Headers & Profile
                    </p>
                  </div>
                  <Settings size={18} className="text-amber-400 shrink-0" />
                </div>

                {/* Live Brand Preview */}
                <div className="rounded-2xl bg-[#07080d] border border-white/10 p-4 space-y-3">
                  <span className="block text-[9px] font-bold uppercase tracking-widest text-neutral-500">
                    Live Preview
                  </span>
                  <div className="flex items-center gap-3.5">
                    <div className="w-16 h-16 rounded-2xl bg-black border border-amber-500/30 p-1 flex items-center justify-center overflow-hidden shrink-0 shadow-lg">
                      <SafeImage
                        src={brandingLogo || DEFAULT_APP_LOGO}
                        alt={brandingName || DEFAULT_APP_NAME}
                        className="w-full h-full object-contain rounded-xl"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-black tracking-tight text-white truncate">
                        {brandingName.trim() || DEFAULT_APP_NAME}
                      </p>
                      <p className="text-[11px] font-semibold text-amber-400/90 mt-0.5">
                        Competitive Esports Arena
                      </p>
                    </div>
                  </div>
                </div>

                {/* App Name Input */}
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    App Name
                  </label>
                  <input
                    type="text"
                    value={brandingName}
                    onChange={(e) => setBrandingName(e.target.value)}
                    placeholder={DEFAULT_APP_NAME}
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-bold text-white outline-none focus:border-amber-500 transition-colors"
                  />
                </div>

                {/* App Logo Upload + URL */}
                <div className="space-y-2.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    App Logo
                  </label>
                  <input
                    ref={logoFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => logoFileInputRef.current?.click()}
                      disabled={isUploadingLogo || isProcessing}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      {isUploadingLogo ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                      {isUploadingLogo ? 'Uploading...' : 'Upload Logo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBrandingLogo(DEFAULT_APP_LOGO);
                        setBrandingFeedback(null);
                      }}
                      disabled={isUploadingLogo || isProcessing}
                      className="min-h-[44px] px-3.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      title="Restore default Sheru Esports logo"
                    >
                      <RotateCcw size={14} />
                      Default
                    </button>
                  </div>

                  <div className="relative">
                    <ImageIcon size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                      type="text"
                      value={(brandingLogo || '').startsWith('data:') ? '' : (brandingLogo || '')}
                      onChange={(e) => setBrandingLogo(e.target.value)}
                      placeholder={(brandingLogo || '').startsWith('data:') ? 'Uploaded logo image ready' : 'Or paste direct logo image URL...'}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl pl-9 pr-4 text-xs font-semibold text-neutral-200 outline-none focus:border-amber-500 transition-colors"
                    />
                  </div>
                </div>

                {brandingFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      brandingFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {brandingFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{brandingFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveBranding}
                  disabled={isProcessing || isUploadingLogo}
                  className="w-full min-h-[48px] bg-gradient-to-r from-red-600 to-amber-600 hover:brightness-110 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-red-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save App Branding
                </button>
              </div>

              {/* Deposit & Withdrawal Amount Limits */}
              {renderWalletLimitsSection()}

              {/* Customer Support Channel Toggles & Links */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      Customer Support Channels
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Choose which support channels are live for players
                    </p>
                  </div>
                  <UsersIcon size={18} className="text-sky-400 shrink-0" />
                </div>

                <div className="space-y-4">
                  {/* WhatsApp Toggle + Link */}
                  <div className="p-3.5 rounded-2xl bg-black/70 border border-neutral-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">WhatsApp Support</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSupportForm((prev) => ({ ...prev, whatsappEnabled: !prev.whatsappEnabled }))
                        }
                        className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                          supportForm.whatsappEnabled
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                            : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                        }`}
                      >
                        {supportForm.whatsappEnabled ? 'Live' : 'Hidden'}
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="https://wa.me/91..."
                      value={supportForm.whatsapp}
                      onChange={(e) => setSupportForm((prev) => ({ ...prev, whatsapp: e.target.value }))}
                      className="w-full h-10 bg-neutral-900 border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-sky-500"
                    />
                  </div>

                  {/* Telegram Toggle + Link */}
                  <div className="p-3.5 rounded-2xl bg-black/70 border border-neutral-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Telegram Channel / Support</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSupportForm((prev) => ({ ...prev, telegramEnabled: !prev.telegramEnabled }))
                        }
                        className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                          supportForm.telegramEnabled
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                            : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                        }`}
                      >
                        {supportForm.telegramEnabled ? 'Live' : 'Hidden'}
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="https://t.me/..."
                      value={supportForm.telegram}
                      onChange={(e) => setSupportForm((prev) => ({ ...prev, telegram: e.target.value }))}
                      className="w-full h-10 bg-neutral-900 border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-sky-500"
                    />
                  </div>

                  {/* Email Toggle + Address */}
                  <div className="p-3.5 rounded-2xl bg-black/70 border border-neutral-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Email Support</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSupportForm((prev) => ({ ...prev, emailEnabled: !prev.emailEnabled }))
                        }
                        className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                          supportForm.emailEnabled
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                            : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                        }`}
                      >
                        {supportForm.emailEnabled ? 'Live' : 'Hidden'}
                      </button>
                    </div>
                    <input
                      type="email"
                      placeholder="support@sheruesports.com"
                      value={supportForm.email}
                      onChange={(e) => setSupportForm((prev) => ({ ...prev, email: e.target.value }))}
                      className="w-full h-10 bg-neutral-900 border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                {supportFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      supportFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {supportFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{supportFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveSupportSettings}
                  disabled={isProcessing}
                  className="w-full min-h-[48px] bg-sky-600 hover:bg-sky-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-sky-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Support Channels
                </button>
              </div>

              {/* Notice / Announcement Bar (Above Banner) */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      Notice Bar (Above Banner)
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Edit, show/hide, or set click link for the home notice bar
                    </p>
                  </div>
                  <Megaphone size={18} className="text-orange-400 shrink-0" />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/70 border border-neutral-800">
                  <span className="text-xs font-bold text-white">Show Notice Bar on Home</span>
                  <button
                    type="button"
                    onClick={() => setAnnouncementForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                      announcementForm.enabled
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                    }`}
                  >
                    {announcementForm.enabled ? 'Visible' : 'Hidden'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Notice Text
                  </label>
                  <input
                    type="text"
                    value={announcementForm.text}
                    onChange={(e) => setAnnouncementForm((prev) => ({ ...prev, text: e.target.value }))}
                    placeholder="SHERU ESPORTS — MAIN RULES & TELEGRAM CHANNEL"
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-bold text-white outline-none focus:border-orange-500"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    On Click Action
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAnnouncementForm((prev) => ({ ...prev, actionType: 'rules' }))}
                      className={`min-h-[40px] rounded-xl text-[10px] font-black uppercase tracking-wider border ${
                        announcementForm.actionType === 'rules'
                          ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                          : 'bg-black border-neutral-800 text-neutral-400'
                      }`}
                    >
                      Open Rules Modal
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnnouncementForm((prev) => ({ ...prev, actionType: 'url' }))}
                      className={`min-h-[40px] rounded-xl text-[10px] font-black uppercase tracking-wider border ${
                        announcementForm.actionType === 'url'
                          ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                          : 'bg-black border-neutral-800 text-neutral-400'
                      }`}
                    >
                      Open Custom Link
                    </button>
                  </div>
                </div>

                {announcementForm.actionType === 'url' && (
                  <input
                    type="text"
                    value={announcementForm.actionUrl}
                    onChange={(e) => setAnnouncementForm((prev) => ({ ...prev, actionUrl: e.target.value }))}
                    placeholder="https://t.me/yourchannel"
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-semibold text-white outline-none focus:border-orange-500"
                  />
                )}

                {announcementFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      announcementFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {announcementFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{announcementFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveAnnouncement}
                  disabled={isProcessing}
                  className="w-full min-h-[48px] bg-orange-600 hover:bg-orange-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-orange-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Notice Bar
                </button>
              </div>

              {/* Post-Login Welcome Popup Manager (Text + Image) */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      Login Welcome Popup
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Show a custom image &amp; text popup to players right after login
                    </p>
                  </div>
                  <Sparkles size={18} className="text-amber-400 shrink-0" />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/70 border border-neutral-800">
                  <span className="text-xs font-bold text-white">Popup Status</span>
                  <button
                    type="button"
                    onClick={() => setLoginPopupForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                      loginPopupForm.enabled
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                    }`}
                  >
                    {loginPopupForm.enabled ? 'Live' : 'Hidden'}
                  </button>
                </div>

                {/* Popup Image Upload & URL */}
                <div className="space-y-2.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Popup Image (Optional)
                  </label>
                  <input
                    ref={loginPopupFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleLoginPopupImageUpload}
                    className="hidden"
                  />
                  {loginPopupForm.imageUrl && (
                    <div className="relative aspect-[16/10] rounded-2xl overflow-hidden border border-white/10 bg-black">
                      <SafeImage
                        src={loginPopupForm.imageUrl}
                        alt="Popup preview"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setLoginPopupForm((prev) => ({ ...prev, imageUrl: '' }))}
                        className="absolute top-2 right-2 min-h-[32px] px-2.5 rounded-lg bg-red-600/90 hover:bg-red-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
                      >
                        <Trash2 size={12} />
                        Remove
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => loginPopupFileInputRef.current?.click()}
                      disabled={isUploadingPopupImg || isProcessing}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      {isUploadingPopupImg ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                      {isUploadingPopupImg ? 'Uploading...' : 'Upload Image'}
                    </button>
                  </div>
                  <div className="relative">
                    <ImageIcon size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                      type="text"
                      value={(loginPopupForm.imageUrl || '').startsWith('data:') ? '' : (loginPopupForm.imageUrl || '')}
                      onChange={(e) => setLoginPopupForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                      placeholder={(loginPopupForm.imageUrl || '').startsWith('data:') ? 'Uploaded popup image ready' : 'Or paste popup image URL (https://...)'}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl pl-9 pr-4 text-xs font-semibold text-neutral-200 outline-none focus:border-amber-500 transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Popup Title
                  </label>
                  <input
                    type="text"
                    value={loginPopupForm.title}
                    onChange={(e) => setLoginPopupForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="e.g. Mega Sunday Tournament Live!"
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-bold text-white outline-none focus:border-amber-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Popup Message / Text
                  </label>
                  <textarea
                    rows={3}
                    value={loginPopupForm.message}
                    onChange={(e) => setLoginPopupForm((prev) => ({ ...prev, message: e.target.value }))}
                    placeholder="Write your announcement, bonus details, or welcome text..."
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500 resize-y"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Button Text</label>
                    <input
                      type="text"
                      value={loginPopupForm.buttonText}
                      onChange={(e) => setLoginPopupForm((prev) => ({ ...prev, buttonText: e.target.value }))}
                      placeholder="Got It"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Redirect Link (Optional)</label>
                    <input
                      type="text"
                      value={loginPopupForm.actionUrl}
                      onChange={(e) => setLoginPopupForm((prev) => ({ ...prev, actionUrl: e.target.value }))}
                      placeholder="/tournaments or https://..."
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {loginPopupFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      loginPopupFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {loginPopupFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{loginPopupFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveLoginPopup}
                  disabled={isProcessing || isUploadingPopupImg}
                  className="w-full min-h-[48px] bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110 text-black rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-amber-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Login Popup
                </button>
              </div>

              {/* Ranks & Leaderboard Management */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      Ranks &amp; Leaderboard Settings
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Control leaderboard visibility, top prizes, min winnings, and season resets
                    </p>
                  </div>
                  <Trophy size={18} className="text-amber-400 shrink-0" />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/70 border border-neutral-800">
                  <span className="text-xs font-bold text-white">Leaderboard Status</span>
                  <button
                    type="button"
                    onClick={() => setRanksForm((prev) => ({ ...prev, isVisible: !prev.isVisible }))}
                    className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                      ranksForm.isVisible
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                    }`}
                  >
                    {ranksForm.isVisible ? 'Live' : 'Paused'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Title</label>
                    <input
                      type="text"
                      value={ranksForm.title}
                      onChange={(e) => setRanksForm((prev) => ({ ...prev, title: e.target.value }))}
                      placeholder="THE ARENA KINGS"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Subtitle</label>
                    <input
                      type="text"
                      value={ranksForm.subtitle}
                      onChange={(e) => setRanksForm((prev) => ({ ...prev, subtitle: e.target.value }))}
                      placeholder="Real-time Global Standings"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Default Period</label>
                    <select
                      value={ranksForm.defaultPeriod}
                      onChange={(e) => setRanksForm((prev) => ({ ...prev, defaultPeriod: e.target.value as 'weekly' | 'monthly' }))}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500"
                    >
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Min Winnings (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={ranksForm.minWinnings}
                      onChange={(e) => setRanksForm((prev) => ({ ...prev, minWinnings: e.target.value }))}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500 tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={ranksForm.rank1Prize}
                    onChange={(e) => setRanksForm((prev) => ({ ...prev, rank1Prize: e.target.value }))}
                    placeholder="#1 Prize"
                    className="h-10 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-semibold text-white outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    value={ranksForm.rank2Prize}
                    onChange={(e) => setRanksForm((prev) => ({ ...prev, rank2Prize: e.target.value }))}
                    placeholder="#2 Prize"
                    className="h-10 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-semibold text-white outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    value={ranksForm.rank3Prize}
                    onChange={(e) => setRanksForm((prev) => ({ ...prev, rank3Prize: e.target.value }))}
                    placeholder="#3 Prize"
                    className="h-10 bg-black border border-neutral-800 rounded-xl px-3 text-xs font-semibold text-white outline-none focus:border-amber-500"
                  />
                </div>

                {ranksFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      ranksFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {ranksFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{ranksFeedback.text}</span>
                  </div>
                )}

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={handleSaveRanksConfig}
                    disabled={isProcessing}
                    className="flex-1 min-h-[48px] bg-purple-600 hover:bg-purple-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    Save Ranks Settings
                  </button>
                  <button
                    type="button"
                    onClick={handleResetRanksStandings}
                    disabled={isProcessing}
                    className="min-h-[48px] px-4 bg-red-600/15 hover:bg-red-600/25 border border-red-500/35 text-red-300 rounded-2xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                    title="Start fresh season leaderboard"
                  >
                    <RotateCcw size={14} />
                    Reset
                  </button>
                </div>
              </div>

              {/* App Maintenance Mode Manager */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      App Maintenance Mode
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Show a full-screen maintenance image &amp; text banner while Admin retains full access
                    </p>
                  </div>
                  <Wrench size={18} className="text-amber-400 shrink-0" />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/70 border border-neutral-800">
                  <div>
                    <span className="text-xs font-bold text-white block">Maintenance Status</span>
                    <span className="text-[10px] text-neutral-500">
                      {maintenanceForm.enabled ? 'Users currently see the Maintenance screen' : 'App is live for all users'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMaintenanceForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                      maintenanceForm.enabled
                        ? 'bg-red-500/20 border-red-500/50 text-red-300'
                        : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                    }`}
                  >
                    {maintenanceForm.enabled ? 'Maintenance ON' : 'App Live'}
                  </button>
                </div>

                {/* Maintenance Image (16:9) */}
                <div className="space-y-2.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Maintenance Image (16:9 Recommended)
                  </label>
                  <input
                    ref={maintFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleMaintenanceImageUpload}
                    className="hidden"
                  />
                  {maintenanceForm.imageUrl && (
                    <div className="relative aspect-video rounded-2xl overflow-hidden border border-white/10 bg-black">
                      <SafeImage
                        src={maintenanceForm.imageUrl}
                        alt="Maintenance preview"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setMaintenanceForm((prev) => ({ ...prev, imageUrl: '' }))}
                        className="absolute top-2 right-2 min-h-[32px] px-2.5 rounded-lg bg-red-600/90 hover:bg-red-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
                      >
                        <Trash2 size={12} />
                        Remove
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => maintFileInputRef.current?.click()}
                      disabled={isUploadingMaintImg || isProcessing}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      {isUploadingMaintImg ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                      {isUploadingMaintImg ? 'Uploading...' : 'Upload Maintenance Image'}
                    </button>
                  </div>
                  <div className="relative">
                    <ImageIcon size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                      type="text"
                      value={(maintenanceForm.imageUrl || '').startsWith('data:') ? '' : (maintenanceForm.imageUrl || '')}
                      onChange={(e) => setMaintenanceForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                      placeholder={(maintenanceForm.imageUrl || '').startsWith('data:') ? 'Uploaded maintenance image ready' : 'Or paste maintenance banner URL (https://...)'}
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl pl-9 pr-4 text-xs font-semibold text-neutral-200 outline-none focus:border-amber-500 transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Maintenance Title
                  </label>
                  <input
                    type="text"
                    value={maintenanceForm.title}
                    onChange={(e) => setMaintenanceForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="Scheduled App Maintenance"
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-bold text-white outline-none focus:border-amber-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 ml-1 block">
                    Maintenance Message
                  </label>
                  <textarea
                    rows={3}
                    value={maintenanceForm.message}
                    onChange={(e) => setMaintenanceForm((prev) => ({ ...prev, message: e.target.value }))}
                    placeholder="We are upgrading servers and new tournaments. Back shortly!"
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500 resize-y"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Action Button Text</label>
                    <input
                      type="text"
                      value={maintenanceForm.buttonText}
                      onChange={(e) => setMaintenanceForm((prev) => ({ ...prev, buttonText: e.target.value }))}
                      placeholder="Join Telegram Updates"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-bold text-white outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 ml-1">Action Link (Optional)</label>
                    <input
                      type="text"
                      value={maintenanceForm.actionUrl}
                      onChange={(e) => setMaintenanceForm((prev) => ({ ...prev, actionUrl: e.target.value }))}
                      placeholder="https://t.me/..."
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {maintenanceFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      maintenanceFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {maintenanceFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{maintenanceFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveMaintenance}
                  disabled={isProcessing || isUploadingMaintImg}
                  className="w-full min-h-[48px] bg-amber-500 hover:bg-amber-400 text-black rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-amber-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Maintenance Mode
                </button>
              </div>

              {/* Profile Social Media Links Manager */}
              <div className="p-6 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black italic uppercase tracking-tight text-white">
                      Profile Social Media Links
                    </h3>
                    <p className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                      Control official social links displayed inside player Profiles
                    </p>
                  </div>
                  <Globe size={18} className="text-pink-400 shrink-0" />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/70 border border-neutral-800">
                  <span className="text-xs font-bold text-white">Show Social Media Section on Profile</span>
                  <button
                    type="button"
                    onClick={() => setSocialMediaForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`min-h-[34px] px-3 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                      socialMediaForm.enabled
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                    }`}
                  >
                    {socialMediaForm.enabled ? 'Live' : 'Hidden'}
                  </button>
                </div>

                <div className="space-y-3">
                  {([
                    { key: 'instagram', toggleKey: 'instagramEnabled', label: 'Instagram', placeholder: 'https://instagram.com/...' },
                    { key: 'youtube', toggleKey: 'youtubeEnabled', label: 'YouTube Channel', placeholder: 'https://youtube.com/@...' },
                    { key: 'telegram', toggleKey: 'telegramEnabled', label: 'Telegram Channel', placeholder: 'https://t.me/...' },
                    { key: 'whatsappChannel', toggleKey: 'whatsappChannelEnabled', label: 'WhatsApp Channel', placeholder: 'https://whatsapp.com/channel/...' },
                    { key: 'discord', toggleKey: 'discordEnabled', label: 'Discord Server', placeholder: 'https://discord.gg/...' },
                    { key: 'facebook', toggleKey: 'facebookEnabled', label: 'Facebook Page', placeholder: 'https://facebook.com/...' },
                    { key: 'x', toggleKey: 'xEnabled', label: 'X (Twitter)', placeholder: 'https://x.com/...' },
                  ] as const).map((item) => (
                    <div key={item.key} className="p-3 rounded-2xl bg-black/70 border border-neutral-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">{item.label}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setSocialMediaForm((prev) => ({
                              ...prev,
                              [item.toggleKey]: !prev[item.toggleKey],
                            }))
                          }
                          className={`min-h-[30px] px-2.5 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                            socialMediaForm[item.toggleKey]
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                              : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                          }`}
                        >
                          {socialMediaForm[item.toggleKey] ? 'Live' : 'Hidden'}
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder={item.placeholder}
                        value={socialMediaForm[item.key]}
                        onChange={(e) =>
                          setSocialMediaForm((prev) => ({
                            ...prev,
                            [item.key]: e.target.value,
                          }))
                        }
                        className="w-full h-10 bg-neutral-900 border border-neutral-800 rounded-xl px-3.5 text-xs font-semibold text-white outline-none focus:border-pink-500"
                      />
                    </div>
                  ))}
                </div>

                {socialMediaFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      socialMediaFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {socialMediaFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{socialMediaFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveSocialMedia}
                  disabled={isProcessing}
                  className="w-full min-h-[48px] bg-gradient-to-r from-pink-600 to-purple-600 hover:brightness-110 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-pink-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Save Social Media Links
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.BANNERS && (
            <motion.div
              key="banners"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button 
                  onClick={() => {
                    setEditingBanner(null);
                    setImageUrl('');
                    setRedirectUrl('');
                    setBannerType('main');
                    setBannerOrder(banners.length);
                    setBannerError(null);
                    setIsBannerModalOpen(true);
                  }}
                  className="flex-1 py-4 bg-purple-600 hover:bg-purple-500 rounded-2xl flex items-center justify-center gap-2.5 shadow-lg shadow-purple-600/20 active:scale-[0.98] transition-all"
                >
                  <Plus size={18} />
                  <span className="text-xs font-black uppercase tracking-widest">Add Promotion Banner</span>
                </button>
                {banners.length > 0 && (
                  <button
                    onClick={handleDeleteAllBanners}
                    disabled={isProcessing}
                    className="px-4 py-4 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 rounded-2xl flex items-center justify-center gap-2 text-xs font-black uppercase tracking-wider transition-all disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                    <span>Remove All ({banners.length})</span>
                  </button>
                )}
              </div>

              <div className="space-y-4">
                {banners.length === 0 ? (
                  <div className="py-12 px-6 bg-neutral-900 border border-dashed border-neutral-800 rounded-3xl text-center">
                    <ImageIcon size={32} className="mx-auto mb-3 text-neutral-600" />
                    <p className="text-xs font-black uppercase tracking-wider text-neutral-300">
                      No Promotion Banners Active
                    </p>
                    <p className="text-[10px] text-neutral-500 mt-1">
                      Default banners are disabled. Tap &ldquo;Add Promotion Banner&rdquo; to publish one.
                    </p>
                  </div>
                ) : (
                  banners.map((b) => (
                    <div key={b.id} className={`p-4 bg-neutral-900 border rounded-3xl group ${b.isActive === false ? 'border-neutral-800/60 opacity-65' : 'border-neutral-800'}`}>
                      <div className="relative aspect-video rounded-2xl overflow-hidden mb-4 border border-white/5 bg-black">
                        <SafeImage 
                          src={b.imageUrl} 
                          alt="Banner" 
                          className="w-full h-full"
                        />
                        <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-md px-3 py-1 rounded-full border border-white/10 flex items-center gap-2 z-20">
                          <span className="text-[9px] font-black uppercase text-white tracking-widest">{b.type || 'main'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleBannerActive(b)}
                          className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider border z-20 ${
                            b.isActive === false
                              ? 'bg-neutral-900/90 border-neutral-700 text-neutral-400'
                              : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          }`}
                        >
                          {b.isActive === false ? 'Hidden' : 'Live'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="min-w-0 pr-2">
                          <p className="text-[10px] font-bold uppercase text-neutral-400 tracking-wider mb-0.5">Order: {b.order ?? 0}</p>
                          {b.redirectUrl && <p className="text-[10px] font-semibold text-purple-400 truncate max-w-[200px]">{b.redirectUrl}</p>}
                        </div>
                        <div className="flex gap-2 shrink-0">
                           <button 
                            onClick={() => {
                              setEditingBanner(b);
                              setImageUrl(b.imageUrl);
                              setRedirectUrl(b.redirectUrl || '');
                              setBannerType(b.type || 'main');
                              setBannerOrder(b.order ?? 0);
                              setBannerError(null);
                              setIsBannerModalOpen(true);
                            }}
                            className="p-2.5 bg-blue-500/10 text-blue-500 rounded-xl hover:bg-blue-500 hover:text-white transition-all"
                           >
                            <Edit2 size={16} />
                           </button>
                           <button 
                            onClick={() => handleDeleteBanner(b.id!)}
                            disabled={deletingBannerId === b.id}
                            className="p-2.5 bg-red-500/10 text-red-500 rounded-xl hover:bg-red-500 hover:text-white transition-all disabled:opacity-50"
                           >
                            {deletingBannerId === b.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                           </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}

          {activeTab === AdminTab.PAYMENT && isOwnerAdmin && (
            <motion.div
              key="payment"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              <div className="p-6 bg-emerald-600/10 border border-emerald-500/20 rounded-3xl flex items-center justify-between gap-3 shadow-xl">
                <div>
                  <h3 className="text-sm font-black italic uppercase tracking-tight text-white mb-1">
                    ZapUPI Payment Gateway
                  </h3>
                  <p className="text-[9px] font-black uppercase tracking-widest text-emerald-400">
                    Clean Single-Gateway UPI Setup (Production Ready)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openGatewaySetupModal('zapupi', paymentGateways.find((g) => g.id === 'zapupi'))}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 rounded-xl text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all shadow-lg shrink-0"
                >
                  <Zap size={14} />
                  <span>{paymentGateways.find((g) => g.id === 'zapupi')?.apiKey ? 'Configure ZapUPI' : 'Setup ZapUPI'}</span>
                </button>
              </div>

              {/* Deposit & Withdrawal Amount Manager */}
              {renderWalletLimitsSection()}

              {(() => {
                const gateway = paymentGateways.find((g) => g.id === 'zapupi');
                const isConfigured = Boolean(gateway?.apiKey);
                const isActive = Boolean(gateway?.isActive);
                const webhookUrl =
                  typeof window !== 'undefined'
                    ? `${window.location.origin}/api/zapupi/webhook`
                    : 'https://ais-pre-jl63n2waao2hfppbmjfwbh-116873627754.asia-southeast1.run.app/api/zapupi/webhook';

                return (
                  <div
                    className={`p-5 bg-neutral-900 border rounded-3xl transition-all space-y-4 ${
                      isActive
                        ? 'border-emerald-500 shadow-[0_0_24px_rgba(16,185,129,0.14)]'
                        : 'border-neutral-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-2xl flex items-center justify-center border shrink-0 ${
                            isActive
                              ? 'bg-emerald-600 border-emerald-400 text-white'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                          }`}
                        >
                          <Zap size={20} />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-black italic uppercase tracking-tight truncate text-white">
                            ZapUPI (Instant UPI)
                          </h4>
                          <div className="flex items-center gap-2 flex-wrap mt-0.5">
                            <span
                              className={`text-[9px] font-black uppercase tracking-widest ${
                                isConfigured ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {isConfigured ? 'API Key Configured' : 'API Key Required'}
                            </span>
                            {isActive && (
                              <span className="text-[8px] font-black uppercase tracking-widest text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-500/25">
                                Active
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openGatewaySetupModal('zapupi', gateway || null)}
                          className="px-3 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95 bg-neutral-800 text-neutral-200 hover:text-white border border-neutral-700"
                        >
                          <Settings size={13} />
                          <span>{isConfigured ? 'Edit Keys' : 'Add Keys'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isProcessing || !isConfigured}
                          onClick={() => handleToggleGateway('zapupi', isActive)}
                          className={`w-12 h-6 rounded-full relative transition-all ${
                            isActive ? 'bg-emerald-600' : 'bg-neutral-800'
                          } ${!isConfigured ? 'opacity-30 cursor-not-allowed' : ''}`}
                          aria-label="Toggle ZapUPI"
                        >
                          <motion.div
                            className="absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow-lg"
                            animate={{ x: isActive ? 24 : 0 }}
                          />
                        </button>
                      </div>
                    </div>

                    {isConfigured && (
                      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/5">
                        <div>
                          <p className="text-[8px] font-black uppercase tracking-widest text-neutral-500">
                            ZapUPI API Key (zap_key)
                          </p>
                          <p className="text-[10px] font-mono font-bold text-neutral-300 truncate">
                            {gateway?.apiKey ? `••••${gateway.apiKey.slice(-6)}` : 'Not Set'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[8px] font-black uppercase tracking-widest text-neutral-500">
                            Secret Key
                          </p>
                          <p className="text-[10px] font-mono font-bold text-neutral-300 truncate">
                            {gateway?.secretKey ? `••••${gateway.secretKey.slice(-4)}` : 'Optional'}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="pt-3 border-t border-white/5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[8px] font-black uppercase tracking-widest text-emerald-400">
                          ZapUPI Webhook URL (Paste in ZapUPI Dashboard)
                        </p>
                        <p className="text-[10px] font-mono text-neutral-300 truncate">{webhookUrl}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(webhookUrl);
                          setCopiedWebhookUrl(true);
                          setTimeout(() => setCopiedWebhookUrl(false), 2000);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-black border border-neutral-800 text-[9px] font-bold text-neutral-300 hover:text-white flex items-center gap-1 shrink-0"
                      >
                        {copiedWebhookUrl ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        <span>{copiedWebhookUrl ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          )}

          {activeTab === AdminTab.IP_SECURITY && isOwnerAdmin && (
            <div className="space-y-5">
              {/* Global IP Guard Policy */}
              <div className="p-5 bg-neutral-900 border border-red-500/30 rounded-3xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-white flex items-center gap-2">
                      <Shield size={17} className="text-red-400" />
                      IP Multi-Account Protection
                    </h3>
                    <p className="text-[11px] text-neutral-400 mt-1 leading-relaxed">
                      Blocks creating more than {securityIpForm.maxAccountsPerIp || 2} accounts from the same IP / device unless Admin approves an exception. Existing accounts can always sign in.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={securityIpForm.enabled}
                    onClick={() => setSecurityIpForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                      securityIpForm.enabled ? 'bg-emerald-500' : 'bg-neutral-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        securityIpForm.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-end gap-3">
                  <div className="flex-1 space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400 ml-1 block">
                      Max Free Accounts Per IP
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={securityIpForm.maxAccountsPerIp}
                      onChange={(e) => setSecurityIpForm((prev) => ({ ...prev, maxAccountsPerIp: e.target.value }))}
                      className="w-full h-11 bg-black border border-neutral-800 focus:border-red-500 rounded-xl px-4 text-sm font-bold text-white outline-none tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveSecurityIpSettings}
                    disabled={isProcessing}
                    className="h-11 px-5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                  >
                    <Save size={14} />
                    <span>Save Rule</span>
                  </button>
                </div>

                {ipActionFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      ipActionFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-300'
                    }`}
                  >
                    {ipActionFeedback.type === 'success' ? (
                      <CheckCircle2 size={15} className="shrink-0" />
                    ) : (
                      <AlertCircle size={15} className="shrink-0" />
                    )}
                    <span>{ipActionFeedback.text}</span>
                  </div>
                )}
              </div>

              {/* Pending Permission Requests Queue */}
              <div className="p-5 bg-neutral-900 border border-amber-500/30 rounded-3xl space-y-3.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-widest text-white">
                    Permission Requests ({pendingIpRequestsCount} Pending)
                  </h4>
                  <span className="text-[10px] font-mono text-neutral-400">{ipAccessRequests.length} total</span>
                </div>

                {ipAccessRequests.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-black/50 border border-dashed border-neutral-800 text-center text-xs text-neutral-500">
                    No users have hit the IP limit and requested extra account permission yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ipAccessRequests.map((reqItem) => (
                      <div
                        key={reqItem.id}
                        className="p-4 rounded-2xl bg-black/60 border border-neutral-800 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-mono font-bold text-white truncate">
                              {reqItem.ip || reqItem.ipMasked}
                            </p>
                            <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                              {reqItem.requestedUsername || 'New Player'} • {reqItem.requestedEmail || 'No email'}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border shrink-0 ${
                              reqItem.status === 'pending'
                                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                : reqItem.status === 'approved'
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                  : 'bg-red-500/15 border-red-500/35 text-red-300'
                            }`}
                          >
                            {reqItem.status}
                          </span>
                        </div>

                        <p className="text-xs text-neutral-200 bg-white/5 rounded-xl p-2.5 border border-white/5">
                          &ldquo;{reqItem.reason}&rdquo;
                        </p>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleResolveIpRequest(reqItem, 'add1')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider"
                          >
                            Approve +1
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleResolveIpRequest(reqItem, 'add2')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-[10px] font-black uppercase tracking-wider"
                          >
                            +2 Slots
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleResolveIpRequest(reqItem, 'unlimited')}
                            className="px-3 py-1.5 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/35 text-purple-300 text-[10px] font-black uppercase tracking-wider"
                          >
                            Unlimited
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleResolveIpRequest(reqItem, 'reject')}
                            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] font-black uppercase tracking-wider"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleResolveIpRequest(reqItem, 'block')}
                            className="px-3 py-1.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/35 text-red-300 text-[10px] font-black uppercase tracking-wider"
                          >
                            Block IP
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* All Tracked IP Addresses */}
              <div className="p-5 bg-neutral-900 border border-neutral-800 rounded-3xl space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black uppercase tracking-widest text-white">
                    Tracked IPs ({ipLimits.length})
                  </h4>
                  <input
                    type="text"
                    value={ipSearch}
                    onChange={(e) => setIpSearch(e.target.value)}
                    placeholder="Filter IP / email..."
                    className="w-44 h-9 bg-black border border-neutral-800 rounded-xl px-3 text-xs text-white outline-none focus:border-purple-500"
                  />
                </div>

                {ipLimits.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-black/50 border border-dashed border-neutral-800 text-center text-xs text-neutral-500">
                    IP registration counters appear here automatically as players sign up on your live site.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto no-scrollbar pr-0.5">
                    {ipLimits
                      .filter((rec) => {
                        const q = ipSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          String(rec.ip || '').toLowerCase().includes(q) ||
                          String(rec.ipMasked || '').toLowerCase().includes(q) ||
                          (rec.emails || []).some((em) => em.toLowerCase().includes(q)) ||
                          (rec.usernames || []).some((un) => un.toLowerCase().includes(q))
                        );
                      })
                      .map((rec) => {
                        const baseMax = Math.max(1, Number(securityIpForm.maxAccountsPerIp) || 2);
                        const allowedTotal = rec.allowUnlimited ? '∞' : baseMax + Number(rec.extraSlotsApproved || 0);
                        return (
                          <div
                            key={rec.id}
                            className="p-3.5 rounded-2xl bg-black/60 border border-neutral-800 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-mono font-bold text-white truncate">
                                  {rec.ip || rec.ipMasked}
                                </p>
                                <p className="text-[10px] text-neutral-400 truncate">
                                  Accounts: <span className="text-amber-300 font-bold">{rec.accountCount} / {allowedTotal}</span>
                                  {rec.emails && rec.emails.length > 0 ? ` • ${rec.emails.join(', ')}` : ''}
                                </p>
                              </div>
                              {rec.isBlocked && (
                                <span className="px-2 py-0.5 rounded bg-red-500/20 border border-red-500/35 text-red-300 text-[9px] font-black uppercase">
                                  Blocked
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleAdjustIpRecord(rec, 'add1')}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-[10px] font-black uppercase"
                              >
                                +1 Slot
                              </button>
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleAdjustIpRecord(rec, 'reset')}
                                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] font-black uppercase"
                              >
                                Reset Count
                              </button>
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleAdjustIpRecord(rec, 'toggle_block')}
                                className={`px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase ${
                                  rec.isBlocked
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                    : 'bg-red-500/15 border-red-500/35 text-red-300'
                                }`}
                              >
                                {rec.isBlocked ? 'Unblock IP' : 'Block IP'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === AdminTab.STAFF && isOwnerAdmin && (
            <AdminStaffTab users={users} />
          )}

          {activeTab === AdminTab.WEBAPP_BUILDER && isOwnerAdmin && (
            <AdminWebAppBuilderTab />
          )}
        </AdminSectionErrorBoundary>
      </div>

      {/* User Modal */}
      <AnimatePresence>
        {selectedUser && (() => {
          const liveUser = users.find((u) => u.id === selectedUser.id) || selectedUser;
          return (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-end justify-center">
            <motion.div 
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              className="w-full max-w-lg bg-neutral-900 rounded-t-[3rem] p-8 pb-12 border-t border-neutral-800 max-h-[85vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-8">
                <h3 className="text-lg font-black italic">Manage User</h3>
                <button onClick={() => setSelectedUser(null)} className="p-2 text-neutral-500 text-2xl">&times;</button>
              </div>

              <div className="space-y-6">
                <div className="flex items-center justify-between p-4 bg-black rounded-2xl border border-neutral-800">
                  <div>
                    <p className="text-[8px] font-black uppercase tracking-widest text-neutral-600">Current Balance</p>
                    <p className="text-xl font-black italic text-emerald-400">
                      ₹{Number(liveUser.wallet?.deposit || 0) + Number(liveUser.wallet?.winnings || 0) + Number(liveUser.wallet?.bonus || 0)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => handleUpdateBalance(liveUser.id!, 100, 'deposit')}
                      className="p-3 bg-emerald-500 rounded-xl text-white shadow-lg shadow-emerald-500/20 active:scale-95"
                    >
                      <Plus size={18} />
                    </button>
                    <button 
                      onClick={() => handleUpdateBalance(liveUser.id!, 100, 'withdrawal')}
                      className="p-3 bg-red-500 rounded-xl text-white shadow-lg shadow-red-500/20 active:scale-95"
                    >
                      <Minus size={18} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between p-4 bg-black rounded-2xl border border-neutral-800">
                  <div>
                    <h4 className="text-xs font-black italic mb-1">Account Safety</h4>
                    <p className="text-[8px] font-black uppercase tracking-widest text-neutral-600">
                      {liveUser.isBanned ? 'User is Banned' : 'User is Active'}
                    </p>
                  </div>
                  <button 
                    onClick={() => handleBanUser(liveUser.id!, liveUser.isBanned || false)}
                    className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 border ${
                      liveUser.isBanned 
                        ? 'bg-emerald-500/10 border-emerald-500 text-emerald-500' 
                        : 'bg-red-500/10 border-red-500 text-red-500'
                    } transition-all active:scale-95`}
                  >
                    {liveUser.isBanned ? <Unlock size={14} /> : <Ban size={14} />}
                    {liveUser.isBanned ? 'Unban' : 'Ban User'}
                  </button>
                </div>

                <div className="flex items-center justify-between p-4 bg-black rounded-2xl border border-neutral-800">
                  <div>
                    <h4 className="text-xs font-black italic mb-1">Password Management</h4>
                    <p className="text-[8px] font-black uppercase tracking-widest text-neutral-600">Send Reset Link</p>
                  </div>
                  <button 
                    onClick={() => handleResetPassword(liveUser.email)}
                    className="px-6 py-3 bg-neutral-800 border border-neutral-700 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-neutral-700 transition-all shadow-lg active:scale-95"
                  >
                    Reset Password
                  </button>
                </div>

                <div className="p-6 bg-black rounded-2xl border border-neutral-800">
                   <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-500 mb-4">Account &amp; Payout Details</h4>
                   <div className="space-y-4">
                      <DetailRow label="Username" value={liveUser.username} />
                      <DetailRow label="Email" value={liveUser.email} />
                      <DetailRow label="Phone" value={liveUser.phone || 'N/A'} />
                      <DetailRow label="Wallet" value={`₹${Number(liveUser.wallet?.deposit || 0) + Number(liveUser.wallet?.winnings || 0) + Number(liveUser.wallet?.bonus || 0)}`} />
                      <DetailRow label="UPI ID" value={liveUser.savedUpiId || 'Not Added'} />
                      <DetailRow
                        label="Bank Card"
                        value={
                          liveUser.savedBankDetails?.accountNumber
                            ? `${liveUser.savedBankDetails.bankName} · ${liveUser.savedBankDetails.accountNumber} (${liveUser.savedBankDetails.ifscCode})`
                            : 'Not Added'
                        }
                      />
                   </div>
                </div>

                {isOwnerAdmin && liveUser.id !== auth.currentUser?.uid && !liveUser.isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDeleteUser(liveUser)}
                    disabled={isProcessing}
                    className="w-full min-h-[48px] rounded-2xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2"
                  >
                    <Trash2 size={15} />
                    Delete User Permanently
                  </button>
                )}
              </div>
            </motion.div>
          </div>
          );
        })()}
      </AnimatePresence>


      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {isDeleteConfirmOpen.isOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-5">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-xs bg-neutral-900 rounded-[2.5rem] p-8 border border-neutral-800 shadow-2xl text-center"
            >
              <div className="w-16 h-16 bg-red-500/10 rounded-2xl flex items-center justify-center text-red-500 mx-auto mb-6">
                <Trash2 size={32} />
              </div>
              <h3 className="text-lg font-black italic mb-2">Delete Match?</h3>
              <p className="text-[10px] font-black uppercase tracking-widest text-neutral-500 mb-8 leading-relaxed">
                This will delete the match and refund all joined players automatically.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => setIsDeleteConfirmOpen({ isOpen: false, matchId: '' })}
                  className="py-4 bg-neutral-800 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={processDeleteMatch}
                  disabled={isProcessing}
                  className="py-4 bg-red-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {isProcessing ? <Loader2 size={14} className="animate-spin" /> : 'Delete'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Cancel Match + Auto Refund Confirmation Modal */}
      <AnimatePresence>
        {isCancelConfirmOpen.isOpen && isCancelConfirmOpen.match && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-5">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-xs bg-neutral-900 rounded-[2.5rem] p-7 border border-red-500/30 shadow-2xl text-center"
            >
              <div className="w-14 h-14 bg-red-500/15 border border-red-500/30 rounded-2xl flex items-center justify-center text-red-400 mx-auto mb-5">
                <XCircle size={30} />
              </div>
              <h3 className="text-base font-black uppercase tracking-tight text-white mb-2">
                Cancel Match?
              </h3>
              <p className="text-xs text-neutral-300 font-medium mb-2 leading-relaxed">
                {isCancelConfirmOpen.match.title}
              </p>
              <p className="text-[11px] text-neutral-400 mb-7 leading-relaxed">
                This marks the match as <span className="text-red-400 font-bold">Cancelled</span> and automatically refunds 100% of entry fees to all {isCancelConfirmOpen.match.playersCount || 0} joined slot(s).
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setIsCancelConfirmOpen({ isOpen: false, match: null })}
                  className="min-h-[46px] bg-neutral-800 hover:bg-neutral-700 text-white rounded-2xl text-xs font-black uppercase tracking-wider"
                >
                  Keep Match
                </button>
                <button
                  type="button"
                  onClick={processCancelMatch}
                  disabled={isProcessing}
                  className="min-h-[46px] bg-red-600 hover:bg-red-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2"
                >
                  {isProcessing ? <Loader2 size={14} className="animate-spin" /> : 'Confirm Cancel'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Withdrawal Confirm / Reject Modal (Replaces browser confirm/alert for WebView & iframe compatibility) */}
      <AnimatePresence>
        {withdrawalActionModal && (
          <div
            className="fixed inset-0 bg-black/85 backdrop-blur-sm z-[75] flex items-center justify-center p-5"
            onClick={() => !isProcessing && setWithdrawalActionModal(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-xs bg-neutral-900 rounded-[2.2rem] p-6 border shadow-2xl text-center ${
                withdrawalActionModal.action === 'confirm' ? 'border-emerald-500/35' : 'border-red-500/35'
              }`}
            >
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4 border ${
                  withdrawalActionModal.action === 'confirm'
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : 'bg-red-500/15 border-red-500/30 text-red-400'
                }`}
              >
                {withdrawalActionModal.action === 'confirm' ? <CheckCircle2 size={28} /> : <XCircle size={28} />}
              </div>
              <h3 className="text-base font-black uppercase tracking-tight text-white mb-1">
                {withdrawalActionModal.action === 'confirm' ? 'Confirm Payout?' : 'Reject & Refund?'}
              </h3>
              <p className="text-xl font-black text-amber-400 tabular-nums mb-2">
                ₹{Number(withdrawalActionModal.tx?.amount || 0).toLocaleString()}
              </p>
              <p className="text-xs text-neutral-300 leading-relaxed mb-6">
                {withdrawalActionModal.action === 'confirm'
                  ? `Mark this withdrawal to ${withdrawalActionModal.tx?.userName || withdrawalActionModal.tx?.userId} as Completed?`
                  : `Reject this withdrawal and refund ₹${Number(withdrawalActionModal.tx?.amount || 0).toLocaleString()} back to ${withdrawalActionModal.tx?.userName || 'user'}'s Winnings Wallet?`}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setWithdrawalActionModal(null)}
                  className="min-h-[46px] bg-neutral-800 hover:bg-neutral-700 text-white rounded-2xl text-xs font-black uppercase tracking-wider disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={processWithdrawalAction}
                  className={`min-h-[46px] text-white rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                    withdrawalActionModal.action === 'confirm'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-red-600 hover:bg-red-500'
                  }`}
                >
                  {isProcessing ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : withdrawalActionModal.action === 'confirm' ? (
                    'Confirm'
                  ) : (
                    'Reject & Refund'
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Declare Result Modal */}
      <AnimatePresence>
        {isResultModalOpen && selectedMatchResults && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-5">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-lg bg-neutral-900 rounded-[2.5rem] p-8 border border-neutral-800 shadow-2xl max-h-[90vh] flex flex-col"
            >
              <div className="flex justify-between items-center mb-6">
                <div>
                   <h3 className="text-lg font-black italic">Declare Result</h3>
                   <p className="text-[8px] font-black uppercase tracking-widest text-neutral-500 mt-1">{selectedMatchResults.title}</p>
                </div>
                <button onClick={() => setIsResultModalOpen(false)} className="text-neutral-500 text-2xl">&times;</button>
              </div>

              <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 pr-1">
                <div className="bg-black/40 rounded-2xl p-4 border border-white/5 space-y-2">
                   <p className="text-[9px] font-black uppercase tracking-widest text-purple-500">Match Info</p>
                   <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-[8px] text-neutral-600 uppercase font-black">Type</p>
                        <p className="text-[10px] font-black text-white italic">
                          {selectedMatchResults.section === 'Battle Royale' 
                            ? (selectedMatchResults.prizeType === 'perKill' ? 'Per Kill' : 'Survival')
                            : selectedMatchResults.section}
                        </p>
                      </div>
                      <div>
                        <p className="text-[8px] text-neutral-600 uppercase font-black">Prize Pool</p>
                        <p className="text-[10px] font-black text-emerald-400 italic">
                          {selectedMatchResults.section === 'Battle Royale'
                            ? (selectedMatchResults.prizeType === 'perKill' ? `₹${selectedMatchResults.perKillAmount}/kill` : 'Split')
                            : `₹${selectedMatchResults.prizePool}`}
                        </p>
                      </div>
                   </div>
                </div>

                <div className="space-y-3">
                   <p className="text-[9px] font-black uppercase tracking-widest text-neutral-600">Enter Results for Participants</p>
                   {selectedMatchResults.playersCount === 0 ? (
                     <div className="text-center py-10">
                        <UsersIcon size={32} className="mx-auto text-neutral-800 mb-4" />
                        <p className="text-[10px] font-black uppercase tracking-widest text-neutral-700 italic">No players have joined this match</p>
                     </div>
                   ) : (
                     <div className="space-y-2">
                        {(selectedMatchResults.players || []).map(player => {
                            const playerKey = `${player.userId}_${player.slot}`;
                            const kills = playerResults[playerKey] || 0;
                            const rank = playerPositionResults[playerKey] || 0;
                            const killsReward = kills * (selectedMatchResults.perKillAmount || 0);
                            const posReward = selectedMatchResults.positionPrizeDistribution?.[rank] || 0;
                            const totalReward = killsReward + posReward;

                            return (
                              <div key={playerKey} className="p-4 bg-black/40 rounded-2xl border border-white/5 space-y-4">
                                <div className="flex items-center justify-between">
                                  <div 
                                    onClick={() => onPageChange(Page.ADMIN_USER_PROFILE, player.userId)}
                                    className="flex items-center gap-3 cursor-pointer group"
                                  >
                                   <div className="w-8 h-8 rounded-lg bg-neutral-800 flex items-center justify-center text-neutral-500 border border-white/5 group-hover:bg-primary/20 group-hover:text-primary transition-colors">
                                      <UsersIcon size={16} />
                                   </div>
                                   <div>
                                     <h4 className="text-[10px] font-black italic group-hover:text-primary transition-colors leading-none mb-1">{player.ign}</h4>
                                     <p className="text-[7px] text-neutral-600 font-bold uppercase tracking-widest">{player.username}</p>
                                   </div>
                                </div>
                                {totalReward > 0 && (
                                  <div className="text-right">
                                    <p className="text-[10px] font-black text-emerald-400 italic">₹{totalReward}</p>
                                    <p className="text-[6px] text-neutral-600 font-bold uppercase">Total Winnings</p>
                                  </div>
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                  <label className="text-[7px] font-black uppercase tracking-widest text-neutral-500 ml-1">
                                    {selectedMatchResults.section === 'Battle Royale' 
                                      ? (selectedMatchResults.prizeType === 'perKill' ? 'Kills' : 'Rank')
                                      : 'Rank (1=Win)'}
                                  </label>
                                  <div className="relative">
                                    <input 
                                      type="number"
                                      placeholder="0"
                                      value={playerResults[`${player.userId}_${player.slot}`] || ''}
                                      onChange={(e) => setPlayerResults({ ...playerResults, [`${player.userId}_${player.slot}`]: Number(e.target.value) })}
                                      className="w-full bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-2 text-[10px] font-black italic text-white focus:border-purple-500 outline-none"
                                    />
                                    {selectedMatchResults.prizeType === 'perKill' && killsReward > 0 && (
                                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-emerald-500">₹{killsReward}</span>
                                    )}
                                  </div>
                                </div>

                                {selectedMatchResults.prizeType === 'perKill' && (
                                  <div className="space-y-1.5">
                                    <label className="text-[7px] font-black uppercase tracking-widest text-neutral-500 ml-1">Rank (Optional)</label>
                                    <div className="relative">
                                      <select 
                                        value={rank}
                                        onChange={(e) => setPlayerPositionResults({ ...playerPositionResults, [`${player.userId}_${player.slot}`]: Number(e.target.value) })}
                                        className="w-full bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-2 text-[10px] font-black italic text-white focus:border-purple-500 outline-none appearance-none"
                                      >
                                        <option value={0}>No Rank</option>
                                        {Array.from({ length: selectedMatchResults.positionWinnersCount || 0 }).map((_, idx) => (
                                          <option key={idx + 1} value={idx + 1}>Rank {idx + 1}</option>
                                        ))}
                                      </select>
                                      {posReward > 0 && (
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-emerald-500">₹{posReward}</span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>

                              {selectedMatchResults.prizeType === 'perKill' && totalReward > 0 && (
                                <div className="pt-3 border-t border-white/5 flex justify-between items-center px-1">
                                  <div className="flex gap-3">
                                    <p className="text-[7px] text-neutral-600 font-bold uppercase tracking-tight">Kills: <span className="text-white">₹{killsReward}</span></p>
                                    {posReward > 0 && (
                                      <p className="text-[7px] text-neutral-600 font-bold uppercase tracking-tight">Rank: <span className="text-white">₹{posReward}</span></p>
                                    )}
                                  </div>
                                  <p className="text-[8px] font-black text-emerald-400 italic">Total: ₹{totalReward}</p>
                                </div>
                              )}
                            </div>
                          );
                        })}
                     </div>
                   )}
                </div>
              </div>

              <button 
                onClick={handleSubmitResult}
                disabled={isProcessing || selectedMatchResults.playersCount === 0}
                className="w-full mt-8 py-5 bg-purple-600 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? <Loader2 size={18} className="animate-spin" /> : 'Finalize & Declare Results'}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Banner Management Modal */}
      <AnimatePresence>
        {isBannerModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-5">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-lg bg-neutral-900 rounded-[2.5rem] p-8 border border-neutral-800 shadow-2xl overflow-y-auto no-scrollbar max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-8">
                <h3 className="text-lg font-black italic">{editingBanner ? 'Edit Banner' : 'New Banner'}</h3>
                <button onClick={() => setIsBannerModalOpen(false)} className="text-neutral-500 text-2xl transition-colors hover:text-white">&times;</button>
              </div>

              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 ml-1">Banner Type</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {['main', 'offer', 'freefire'].map(t => (
                      <button
                        key={t}
                        onClick={() => {
                          setBannerType(t as any);
                          // Reset image when type changes if it's not a fresh upload? No, keep it.
                        }}
                        className={`py-3 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all ${
                          bannerType === t 
                            ? 'bg-purple-600 border-purple-500 text-white' 
                            : 'bg-black border-neutral-800 text-neutral-500'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 ml-1">Banner Image (16:9 Ratio Recommended)</label>
                  
                  {imageUrl ? (
                    <div className="relative group aspect-video rounded-2xl overflow-hidden border border-neutral-800 bg-black">
                      <SafeImage 
                        src={imageUrl} 
                        alt="Preview" 
                        className="w-full h-full"
                      />
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-all z-20">
                        <button 
                          onClick={() => fileInputRef.current?.click()}
                          className="px-4 py-2 bg-white text-black text-[10px] font-black uppercase rounded-lg shadow-xl active:scale-95 transition-all"
                        >
                          Change Image
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading}
                      className="w-full aspect-video rounded-3xl border-2 border-dashed border-neutral-800 flex flex-col items-center justify-center gap-3 hover:border-purple-500/50 hover:bg-neutral-900/50 transition-all group"
                    >
                      {isUploading ? (
                        <Loader2 size={32} className="text-purple-500 animate-spin" />
                      ) : (
                        <>
                          <div className="w-12 h-12 rounded-2xl bg-neutral-900 flex items-center justify-center text-neutral-500 group-hover:text-purple-500 transition-colors">
                            <Upload size={24} />
                          </div>
                          <p className="text-[10px] font-black uppercase tracking-widest text-neutral-600 group-hover:text-neutral-400">Upload Banner Image</p>
                        </>
                      )}
                    </button>
                  )}
                  
                  <input 
                    type="file" 
                    ref={fileInputRef}
                    onChange={handleImageUpload}
                    accept="image/*"
                    className="hidden"
                  />
                  
                  {isUploading && (
                    <div className="space-y-2">
                      <div className="flex justify-between items-center px-1">
                        <span className="text-[8px] font-black text-purple-400">UPLOADING...</span>
                        <span className="text-[8px] font-black text-purple-400">{Math.round(uploadProgress)}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-black rounded-full overflow-hidden border border-white/5">
                        <motion.div 
                          className="h-full bg-purple-600"
                          initial={{ width: 0 }}
                          animate={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">
                      Or Paste Banner Image URL
                    </label>
                    <input
                      type="text"
                      value={(imageUrl || '').startsWith('data:') ? '' : (imageUrl || '')}
                      onChange={(e) => {
                        setBannerError(null);
                        setImageUrl(e.target.value);
                      }}
                      placeholder="https://example.com/banner.jpg"
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-white outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 ml-1">Redirect Link (Optional)</label>
                  <input 
                    type="text"
                    value={redirectUrl}
                    onChange={(e) => setRedirectUrl(e.target.value)}
                    placeholder="https://... or /wallet or /tournaments/freefire"
                    className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 ml-1">Display Order</label>
                  <input 
                    type="number"
                    value={bannerOrder}
                    onChange={(e) => setBannerOrder(Number(e.target.value))}
                    className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-purple-500"
                  />
                </div>

                {bannerError && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{bannerError}</span>
                  </div>
                )}

                <button 
                  onClick={handleSaveBanner}
                  disabled={isProcessing || isUploading || !imageUrl}
                  className="w-full py-5 bg-purple-600 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 flex items-center justify-center gap-3 active:scale-95 transition-all mt-4 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : isUploading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  {isUploading ? 'Uploading Image...' : editingBanner ? 'Update Promotion' : 'Publish Banner'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ZapUPI Gateway Setup Modal */}
      <AnimatePresence>
        {isGatewayModalOpen && (() => {
          const modalWebhookUrl =
            typeof window !== 'undefined'
              ? `${window.location.origin}/api/zapupi/webhook`
              : 'https://ais-pre-jl63n2waao2hfppbmjfwbh-116873627754.asia-southeast1.run.app/api/zapupi/webhook';

          return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-5">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="w-full max-w-lg bg-neutral-900 rounded-[2.5rem] p-8 border border-neutral-800 shadow-2xl overflow-y-auto no-scrollbar max-h-[90vh]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-between items-center mb-6">
                  <div>
                    <h3 className="text-lg font-black italic text-white">ZapUPI Gateway Setup</h3>
                    <p className="text-[10px] font-bold text-emerald-400 mt-0.5">
                      Enter your ZapUPI API Key (zap_key) from ZapUPI Dashboard
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsGatewayModalOpen(false)}
                    className="text-neutral-500 text-2xl transition-colors hover:text-white"
                  >
                    &times;
                  </button>
                </div>

                <div className="mb-5 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9px] font-black uppercase tracking-widest text-emerald-400">
                      Paste Webhook URL in ZapUPI Dashboard
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(modalWebhookUrl);
                        setCopiedWebhookUrl(true);
                        setTimeout(() => setCopiedWebhookUrl(false), 2000);
                      }}
                      className="px-2 py-1 rounded-lg bg-black/60 border border-emerald-500/30 text-[9px] font-bold text-emerald-300 flex items-center gap-1"
                    >
                      {copiedWebhookUrl ? <Check size={11} /> : <Copy size={11} />}
                      <span>{copiedWebhookUrl ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="text-[10px] font-mono text-neutral-300 break-all select-all">
                    {modalWebhookUrl}
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">
                        ZapUPI API Key / Token (zap_key — Required)
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowGatewaySecrets((prev) => !prev)}
                        className="text-[9px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                      >
                        {showGatewaySecrets ? <EyeOff size={12} /> : <Eye size={12} />}
                        <span>{showGatewaySecrets ? 'Hide Keys' : 'Show Keys'}</span>
                      </button>
                    </div>
                    <input 
                      type={showGatewaySecrets ? 'text' : 'password'}
                      value={gatewayForm.apiKey}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, apiKey: e.target.value })}
                      placeholder="Paste ZapUPI API Key (zap_key)"
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">
                      ZapUPI Secret Key (Optional — if shown in your panel)
                    </label>
                    <input 
                      type={showGatewaySecrets ? 'text' : 'password'}
                      value={gatewayForm.secretKey}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, secretKey: e.target.value })}
                      placeholder="Optional ZapUPI Secret Key"
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">
                        Merchant / Cashier ID (Optional)
                      </label>
                      <input 
                        type="text"
                        value={gatewayForm.merchantId}
                        onChange={(e) => setGatewayForm({ ...gatewayForm, merchantId: e.target.value })}
                        placeholder="Optional"
                        className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Merchant UPI ID (Optional)</label>
                      <input 
                        type="text"
                        value={gatewayForm.upiId}
                        onChange={(e) => setGatewayForm({ ...gatewayForm, upiId: e.target.value })}
                        placeholder="merchant@upi"
                        className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-neutral-500 ml-1">Webhook Secret (Optional)</label>
                    <input 
                      type={showGatewaySecrets ? 'text' : 'password'}
                      value={gatewayForm.webhookSecret}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, webhookSecret: e.target.value })}
                      placeholder="Optional Webhook Secret"
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                    />
                  </div>

                  <label className="flex items-center justify-between p-3.5 bg-black rounded-2xl border border-neutral-800 cursor-pointer">
                    <div>
                      <p className="text-xs font-black text-white">Activate ZapUPI Immediately</p>
                      <p className="text-[10px] text-neutral-500">Enable ZapUPI for Add Coins &amp; remove legacy gateways</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={gatewayActivateOnSave}
                      onChange={(e) => setGatewayActivateOnSave(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>

                  {gatewayModalError && (
                    <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-xs font-semibold flex items-center gap-2">
                      <AlertCircle size={15} className="shrink-0 text-red-400" />
                      <span>{gatewayModalError}</span>
                    </div>
                  )}

                  <div className="pt-2">
                    <button 
                      type="button"
                      onClick={handleSaveGateway}
                      disabled={isProcessing}
                      className="w-full py-4.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
                    >
                      {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                      <span>{gatewayActivateOnSave ? 'Save & Activate ZapUPI' : 'Save Configuration'}</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* Declare Room Credentials Modal */}
      <AnimatePresence>
        {isDeclareRoomModalOpen && selectedDeclareRoomMatch && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[75] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.92, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 20 }}
              className="w-full max-w-md bg-neutral-900 border border-neutral-800 rounded-[2.5rem] p-7 shadow-2xl overflow-hidden relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 border-b border-neutral-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
                    <Key size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black italic uppercase text-white tracking-wide">
                      Declare Room Credentials
                    </h3>
                    <p className="text-[8px] font-black uppercase tracking-widest text-neutral-500">
                      Match: {selectedDeclareRoomMatch.displayId || selectedDeclareRoomMatch.id.slice(0, 6)} • {selectedDeclareRoomMatch.title}
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsDeclareRoomModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-neutral-800 flex items-center justify-center text-neutral-400 hover:text-white"
                >
                  &times;
                </button>
              </div>

              <div className="space-y-4 py-5">
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Custom Room ID *
                  </label>
                  <div className="relative">
                    <input 
                      type="text"
                      value={declareRoomForm.roomId}
                      onChange={(e) => setDeclareRoomForm({ ...declareRoomForm, roomId: e.target.value })}
                      placeholder="e.g. 19284752"
                      className="w-full bg-black border border-neutral-800 rounded-2xl px-4 py-3.5 text-sm font-bold font-mono text-white outline-none focus:border-purple-500 transition-all placeholder:text-neutral-600"
                    />
                    {declareRoomForm.roomId && (
                      <button
                        onClick={() => handleCopyCredential(declareRoomForm.roomId, 'modal_room')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-neutral-400 hover:text-white"
                      >
                        {copiedKey === 'modal_room' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Room Password *
                  </label>
                  <div className="relative">
                    <input 
                      type="text"
                      value={declareRoomForm.roomPassword}
                      onChange={(e) => setDeclareRoomForm({ ...declareRoomForm, roomPassword: e.target.value })}
                      placeholder="e.g. 1234 or freefire"
                      className="w-full bg-black border border-neutral-800 rounded-2xl px-4 py-3.5 text-sm font-bold font-mono text-white outline-none focus:border-purple-500 transition-all placeholder:text-neutral-600"
                    />
                    {declareRoomForm.roomPassword && (
                      <button
                        onClick={() => handleCopyCredential(declareRoomForm.roomPassword, 'modal_pass')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-neutral-400 hover:text-white"
                      >
                        {copiedKey === 'modal_pass' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Match Status Transition
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeclareRoomForm({ ...declareRoomForm, setStatusLive: true })}
                      className={`py-3 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all ${
                        declareRoomForm.setStatusLive
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'bg-black border-neutral-800 text-neutral-500'
                      }`}
                    >
                      ⚡ Mark Live / Ongoing
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeclareRoomForm({ ...declareRoomForm, setStatusLive: false })}
                      className={`py-3 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all ${
                        !declareRoomForm.setStatusLive
                          ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                          : 'bg-black border-neutral-800 text-neutral-500'
                      }`}
                    >
                      🕒 Keep Existing Status
                    </button>
                  </div>
                </div>

                {/* Auto Push Notification Toggle */}
                <div 
                  onClick={() => setDeclareRoomForm({ 
                    ...declareRoomForm, 
                    sendNotificationOnRoomDeclare: !declareRoomForm.sendNotificationOnRoomDeclare 
                  })}
                  className={`p-3.5 rounded-2xl border cursor-pointer flex items-center justify-between transition-all ${
                    declareRoomForm.sendNotificationOnRoomDeclare 
                      ? 'bg-purple-600/20 border-purple-500/50' 
                      : 'bg-black border-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      declareRoomForm.sendNotificationOnRoomDeclare 
                        ? 'bg-purple-500 text-white' 
                        : 'bg-neutral-800 text-neutral-500'
                    }`}>
                      <Bell size={14} />
                    </div>
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-wider text-white">
                        Auto Push Notification
                      </p>
                      <p className="text-[8px] text-neutral-400 font-medium">
                        Instantly alert joined players with Room ID & Pass
                      </p>
                    </div>
                  </div>
                  <div className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                    declareRoomForm.sendNotificationOnRoomDeclare 
                      ? 'bg-purple-600 border-purple-500 text-white' 
                      : 'border-neutral-700 bg-neutral-900'
                  }`}>
                    {declareRoomForm.sendNotificationOnRoomDeclare && <Check size={12} />}
                  </div>
                </div>

                <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-2xl">
                  <p className="text-[8px] font-bold text-purple-300 leading-relaxed">
                    💡 Once declared, players who joined this match will immediately see Room ID & Password on their Match Details screen and in their My Matches lobby.
                  </p>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  onClick={handleSaveDeclareRoom}
                  disabled={isProcessing}
                  className="w-full py-4 bg-purple-600 hover:bg-purple-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Publish Room Credentials
                </button>

                {(selectedDeclareRoomMatch.roomId || selectedDeclareRoomMatch.roomPassword) && (
                  <button
                    onClick={() => handleClearRoomCredentials(selectedDeclareRoomMatch.id)}
                    disabled={isProcessing}
                    className="w-full py-2.5 text-neutral-500 hover:text-red-400 text-[9px] font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-1"
                  >
                    <Trash2 size={12} />
                    Clear Credentials
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Joined Players Modal (Admin View) */}
      <AnimatePresence>
        {selectedJoinedPlayersMatch && (() => {
          const liveMatch =
            matches.find((item) => item.id === selectedJoinedPlayersMatch.id) || selectedJoinedPlayersMatch;
          const rawPlayers: any[] = Array.isArray(liveMatch.players) ? liveMatch.players : [];
          const q = joinedPlayersSearch.trim().toLowerCase();
          const filteredPlayers = rawPlayers.filter((p, idx) => {
            if (!q) return true;
            const linked = p?.userId ? users.find((u) => u.id === p.userId) : undefined;
            const text = `${p?.ign || ''} ${p?.gameName || ''} ${p?.username || ''} ${linked?.username || ''} ${p?.inGameUid || ''} ${p?.slot || idx + 1}`.toLowerCase();
            return text.includes(q);
          });

          return (
            <div
              className="fixed inset-0 bg-black/85 backdrop-blur-sm z-[78] flex items-center justify-center p-4"
              onClick={() => {
                setSelectedJoinedPlayersMatch(null);
                setJoinedPlayersSearch('');
              }}
            >
              <motion.div
                initial={{ scale: 0.94, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.94, opacity: 0, y: 12 }}
                className="w-full max-w-md bg-neutral-900 border border-neutral-800 rounded-3xl p-5 shadow-2xl flex flex-col max-h-[84vh]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-neutral-800">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                      <UsersIcon size={18} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">
                        Joined Players ({rawPlayers.length}/{liveMatch.totalSlots || liveMatch.maxPlayers || 0})
                      </h3>
                      <p className="text-xs text-neutral-400 truncate">
                        {liveMatch.displayId || '#000'} · {liveMatch.title}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedJoinedPlayersMatch(null);
                      setJoinedPlayersSearch('');
                    }}
                    className="w-9 h-9 rounded-xl bg-neutral-800 text-neutral-400 hover:text-white flex items-center justify-center shrink-0"
                    aria-label="Close joined players"
                  >
                    &times;
                  </button>
                </div>

                <div className="relative my-3.5">
                  <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
                  <input
                    type="text"
                    placeholder="Search player name, IGN, username or slot..."
                    value={joinedPlayersSearch}
                    onChange={(e) => setJoinedPlayersSearch(e.target.value)}
                    className="w-full h-10 bg-black border border-neutral-800 rounded-xl pl-9 pr-3 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                  {rawPlayers.length === 0 ? (
                    <div className="py-12 text-center text-neutral-400 space-y-1.5">
                      <UsersIcon size={28} className="mx-auto opacity-40" />
                      <p className="text-xs font-bold text-neutral-300">Abhi tak koi user join nahi hua hai</p>
                      <p className="text-[11px] text-neutral-500">Jab players join karenge toh unka naam yahan dikhega.</p>
                    </div>
                  ) : filteredPlayers.length === 0 ? (
                    <div className="py-10 text-center text-xs text-neutral-400">
                      &quot;{joinedPlayersSearch}&quot; se koi player nahi mila.
                    </div>
                  ) : (
                    filteredPlayers.map((p, idx) => {
                      const linked = p?.userId ? users.find((u) => u.id === p.userId) : undefined;
                      const displayIgn = p?.ign || p?.gameName || p?.inGameName || linked?.ign || p?.username || linked?.username || `Player ${idx + 1}`;
                      const acctName = linked?.username || p?.username || '';
                      const slotNum = p?.slot || p?.slotNumber || idx + 1;
                      return (
                        <div
                          key={`${p?.userId || 'p'}_${slotNum}_${idx}`}
                          className="p-3 rounded-xl bg-black/60 border border-neutral-800 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="min-w-[36px] h-8 px-2 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                              #{slotNum}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{displayIgn}</p>
                              <p className="text-[11px] text-neutral-400 truncate">
                                {acctName ? `@${acctName}` : 'Registered Player'}
                                {p?.inGameUid ? ` · UID: ${p.inGameUid}` : ''}
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                            Joined
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="pt-3 mt-3 border-t border-neutral-800 flex items-center justify-between">
                  <span className="text-xs text-neutral-400 tabular-nums">
                    Showing {filteredPlayers.length} of {rawPlayers.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedJoinedPlayersMatch(null);
                      setJoinedPlayersSearch('');
                    }}
                    className="min-h-[38px] px-4 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-bold"
                  >
                    Close
                  </button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* Add New Game Mode Section Rules Modal */}
      <AnimatePresence>
        {isAddSectionModalOpen && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[75] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.92, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 20 }}
              className="w-full max-w-md bg-neutral-900 border border-neutral-800 rounded-[2.5rem] p-7 shadow-2xl overflow-hidden relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 border-b border-neutral-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
                    <PlusCircle size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black italic uppercase text-white tracking-wide">
                      Create Mode Section Rules
                    </h3>
                    <p className="text-[8px] font-black uppercase tracking-widest text-neutral-500">
                      Add a new game section with tailored rules
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsAddSectionModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-neutral-800 flex items-center justify-center text-neutral-400 hover:text-white"
                >
                  &times;
                </button>
              </div>

              <div className="space-y-4 py-5">
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Section Name / Game Mode *
                  </label>
                  <input 
                    type="text"
                    value={newSectionForm.title}
                    onChange={(e) => setNewSectionForm({ ...newSectionForm, title: e.target.value })}
                    placeholder="e.g. Clash Squad 2v2, Lone Wolf Pro, Daily Scrims"
                    className="w-full bg-black border border-neutral-800 rounded-2xl px-4 py-3.5 text-xs font-bold text-white outline-none focus:border-purple-500 transition-all"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Category Tag
                  </label>
                  <input 
                    type="text"
                    value={newSectionForm.category}
                    onChange={(e) => setNewSectionForm({ ...newSectionForm, category: e.target.value })}
                    placeholder="e.g. Custom Tournament, Duo Scrims"
                    className="w-full bg-black border border-neutral-800 rounded-2xl px-4 py-3.5 text-xs font-bold text-white outline-none focus:border-purple-500 transition-all"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Initial Rules Preset
                  </label>
                  <select
                    value={newSectionForm.template}
                    onChange={(e) => setNewSectionForm({ ...newSectionForm, template: e.target.value })}
                    className="w-full bg-black border border-neutral-800 rounded-2xl px-4 py-3.5 text-xs font-bold text-white outline-none focus:border-purple-500 transition-all"
                  >
                    {Object.keys(RULE_PRESETS).map((pKey) => (
                      <option key={pKey} value={pKey}>
                        {RULE_PRESETS[pKey].title} ({RULE_PRESETS[pKey].rules.length} rules)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2">
                <button
                  onClick={handleAddNewSectionSubmit}
                  disabled={isProcessing}
                  className="w-full py-4 bg-purple-600 hover:bg-purple-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <PlusCircle size={16} />}
                  Create Section & Rules
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add / Edit Game Modal */}
      <AnimatePresence>
        {isGameModalOpen && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[75] flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 20 }}
              className="w-full max-w-md bg-neutral-900 border border-neutral-800 rounded-[2.5rem] p-7 shadow-2xl overflow-y-auto no-scrollbar max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 border-b border-neutral-800">
                <div>
                  <h3 className="text-base font-black italic uppercase text-white">
                    {editingGameId ? 'Edit Game & Image' : 'Add New Game'}
                  </h3>
                  <p className="text-[10px] text-neutral-500 font-semibold">
                    Updates the game thumbnail and title across Home, Modes &amp; Admin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsGameModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-neutral-800 flex items-center justify-center text-neutral-400 hover:text-white"
                >
                  &times;
                </button>
              </div>

              <div className="space-y-4 py-5">
                {!editingGameId && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                      Game ID Slug *
                    </label>
                    <input
                      type="text"
                      value={gameForm.id}
                      onChange={(e) => setGameForm((prev) => ({ ...prev, id: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') }))}
                      placeholder="e.g. bgmi, codm, freefire_max"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-bold text-white outline-none focus:border-purple-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Game Title *
                  </label>
                  <input
                    type="text"
                    value={gameForm.title}
                    onChange={(e) => setGameForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="e.g. Free Fire, BGMI, Call of Duty Mobile"
                    className="w-full h-11 bg-black border border-neutral-800 rounded-xl px-4 text-xs font-bold text-white outline-none focus:border-purple-500"
                  />
                </div>

                <div className="space-y-2.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400 ml-1">
                    Game Thumbnail Image *
                  </label>
                  <input
                    ref={gameFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleGameImageUpload}
                    className="hidden"
                  />

                  {gameForm.image ? (
                    <div className="relative group aspect-square w-36 mx-auto rounded-2xl overflow-hidden border border-white/10 bg-black">
                      <SafeImage src={gameForm.image} alt="Game thumbnail preview" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => gameFileInputRef.current?.click()}
                        className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-black uppercase text-white transition-opacity"
                      >
                        Change Photo
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => gameFileInputRef.current?.click()}
                      disabled={isUploadingGameImg}
                      className="w-full h-32 rounded-2xl border-2 border-dashed border-neutral-800 hover:border-purple-500/50 flex flex-col items-center justify-center gap-2 text-neutral-500 hover:text-purple-400 transition-colors"
                    >
                      {isUploadingGameImg ? <Loader2 size={24} className="animate-spin text-purple-400" /> : <Upload size={22} />}
                      <span className="text-[10px] font-black uppercase tracking-wider">
                        {isUploadingGameImg ? `Uploading ${Math.round(gameUploadProgress)}%...` : 'Upload Game Photo'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => gameFileInputRef.current?.click()}
                    disabled={isUploadingGameImg || isProcessing}
                    className="w-full min-h-[42px] rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {isUploadingGameImg ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                    {isUploadingGameImg ? 'Uploading Image...' : 'Choose Image From Device'}
                  </button>

                  <div className="relative">
                    <ImageIcon size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                      type="text"
                      value={(gameForm.image || '').startsWith('data:') ? '' : (gameForm.image || '')}
                      onChange={(e) => setGameForm((prev) => ({ ...prev, image: e.target.value }))}
                      placeholder="Or paste image URL (https://...)"
                      className="w-full h-11 bg-black border border-neutral-800 rounded-xl pl-9 pr-4 text-xs font-semibold text-white outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                {gameFormFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      gameFormFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-400'
                    }`}
                  >
                    {gameFormFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                    <span>{gameFormFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveGame}
                  disabled={isProcessing || isUploadingGameImg}
                  className="w-full min-h-[48px] bg-purple-600 hover:bg-purple-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
                >
                  {isProcessing ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  {editingGameId ? 'Update Game & Image' : 'Create Game'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Non-blocking Admin Floating Toast Banner */}
      <AnimatePresence>
        {adminToast && (
          <div className="fixed top-4 left-0 right-0 z-[95] px-4 pointer-events-none flex justify-center">
            <motion.div
              initial={{ opacity: 0, y: -16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              className={`max-w-md w-full p-3.5 rounded-2xl border backdrop-blur-xl shadow-2xl pointer-events-auto flex items-center justify-between gap-3 text-xs font-bold ${
                adminToast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                  : 'bg-red-950/95 border-red-500/40 text-red-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {adminToast.type === 'success' ? (
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle size={16} className="text-red-400 shrink-0" />
                )}
                <span className="leading-snug">{adminToast.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setAdminToast(null)}
                className="text-white/60 hover:text-white px-1.5 text-base leading-none shrink-0"
                aria-label="Dismiss"
              >
                &times;
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Non-blocking Admin Confirmation Dialog */}
      <AnimatePresence>
        {adminConfirm && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[90] flex items-center justify-center p-5">
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="w-full max-w-xs bg-neutral-900 rounded-3xl p-6 border border-neutral-800 shadow-2xl text-center space-y-4"
            >
              <h3 className="text-base font-black uppercase tracking-tight text-white">
                {adminConfirm.title}
              </h3>
              <p className="text-xs text-neutral-300 leading-relaxed">{adminConfirm.message}</p>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setAdminConfirm(null)}
                  disabled={isProcessing}
                  className="py-3 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-xl text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const cb = adminConfirm.onConfirm;
                    setAdminConfirm(null);
                    await cb();
                  }}
                  disabled={isProcessing}
                  className={`py-3 rounded-xl text-xs font-black uppercase tracking-wider text-white ${
                    adminConfirm.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-purple-600 hover:bg-purple-500'
                  }`}
                >
                  {adminConfirm.confirmLabel || 'Confirm'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, color }: any) {
  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 flex flex-col justify-between h-32 relative overflow-hidden group">
      <Icon size={48} className={`absolute -right-2 -bottom-2 opacity-10 ${color} group-hover:scale-110 transition-transform`} />
      <p className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-500 relative z-10">{label}</p>
      <p className="text-2xl font-black italic tracking-tighter truncate relative z-10">{value}</p>
    </div>
  );
}

function HealthBar({ label, status }: any) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[10px] font-black uppercase tracking-widest text-neutral-600">{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-[9px] font-black uppercase tracking-widest text-emerald-500">{status}</span>
        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
      </div>
    </div>
  );
}

function DetailRow({ label, value }: any) {
  return (
    <div className="flex justify-between items-center py-3 border-b border-white/5">
      <span className="text-[9px] font-black uppercase tracking-widest text-neutral-600">{label}</span>
      <span className="text-[10px] font-bold text-neutral-300">{value}</span>
    </div>
  );
}

