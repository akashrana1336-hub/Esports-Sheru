export enum Page {
  LOGIN = 'login',
  SIGNUP = 'signup',
  HOME = 'home',
  TOURNAMENTS = 'tournaments',
  JOIN_MATCH = 'join_match',
  WALLET = 'wallet',
  ADD_MONEY = 'add_money',
  WITHDRAW = 'withdraw',
  PROFILE = 'profile',
  ADMIN = 'admin',
  ADMIN_USER_PROFILE = 'admin_user_profile',
  ADMIN_EDIT_MATCH = 'admin_edit_match',
  ADMIN_CREATE_MATCH = 'admin_create_match',
  REFERRAL = 'referral',
  PROFILE_DETAILS = 'profile_details',
  GAME_STATS = 'game_stats',
  GAME_MODES = 'game_modes',
  ADMIN_MODES = 'admin_modes',
  LEADERBOARD = 'leaderboard',
  MATCH_DETAILS = 'match_details',
  GIFT_CARD = 'gift_card',
  RULES = 'rules',
  STAFF = 'staff'
}

export interface Game {
  id: string;
  title: string;
  image: string;
  players: number;
}

export interface Tournament {
  id: string;
  displayId?: string;
  matchNumber?: number | string;
  gameId: string;
  gameName?: string;
  title: string;
  image?: string;
  entryFee: number;
  prize: string;
  maxPlayers: number;
  totalSlots: number;
  playersCount: number;
  players: { userId: string; username: string; ign?: string; slot?: number }[]; // array of player objects
  modeDocId?: string;
  modeId?: string;
  mode: string; // solo / duo / squad / custom
  section: string; // battle royale / clash squad / lone wolf / custom
  map: string;
  time: string;
  roomId?: string;
  roomPassword?: string;
  prizeType?: 'perKill' | 'survival';
  perKillAmount?: number;
  winnersCount?: number;
  prizePool?: number;
  prizeDistribution?: Record<number, number>;
  positionWinnersCount?: number;
  positionPrizeDistribution?: Record<number, number>;
  status?: 'upcoming' | 'ongoing' | 'completed' | 'cancelled' | 'active'; // Included active for backward compatibility
  description?: string;
  rules?: string[] | string;
  autoRepeatEnabled?: boolean;
  autoRepeatScheduleId?: string;
  autoRepeatIntervalDays?: number;
  sourceMatchId?: string;
  createdAt?: any;
}

export interface AutoMatchSchedule {
  id: string;
  title: string;
  gameId: string;
  gameName?: string;
  modeDocId?: string;
  modeId?: string;
  mode: string;
  section: string;
  map: string;
  image?: string;
  entryFee: number;
  prize: string;
  prizePool: number;
  maxPlayers: number;
  totalSlots: number;
  prizeType?: 'perKill' | 'survival';
  perKillAmount?: number;
  winnersCount?: number;
  prizeDistribution?: Record<number, number>;
  positionWinnersCount?: number;
  positionPrizeDistribution?: Record<number, number>;
  scheduleTime: string;
  lastScheduledTime: string;
  intervalDays: number;
  isActive: boolean;
  createdBy?: string;
  lastSpawnedMatchId?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface UserStats {
  matchesPlayed: number;
  totalWins: number;
  totalKills: number;
  totalWinnings: number;
}

export interface Wallet {
  deposit: number;
  winnings: number;
  bonus: number;
}

export interface SavedBankDetails {
  accountHolder: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
}

export interface PayoutDetails {
  method: 'bank' | 'upi';
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
}

export interface GiftCard {
  id: string;
  code: string;
  amount: number;
  walletType: 'deposit' | 'bonus';
  maxUses: number;
  usedCount: number;
  redeemedBy?: string[];
  isActive: boolean;
  title?: string;
  createdAt?: any;
}

export interface Transaction {
  id?: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  type: 'deposit' | 'withdraw' | 'withdrawal' | 'win' | 'entry' | 'refund' | 'bonus' | 'referral' | 'gift_card';
  amount: number;
  status: 'completed' | 'pending' | 'failed';
  matchId?: string;
  title?: string;
  payoutMethod?: 'bank' | 'upi';
  payoutDetails?: PayoutDetails;
  adminNote?: string;
  createdAt: any;
}

export interface User {
  id?: string;
  username: string;
  email: string;
  phone: string;
  photoURL?: string;
  referralCode?: string;
  wallet: Wallet;
  isKycVerified: boolean;
  isBanned?: boolean;
  isAdmin?: boolean;
  hideFromLeaderboard?: boolean;
  stats: UserStats;
  gameIGNs?: Record<string, string>;
  ign?: string;
  savedBankDetails?: SavedBankDetails | null;
  savedUpiId?: string;
  referredBy?: string;
  referralClaimed?: boolean;
  referralPromptShown?: boolean;
  lastClaimedGiftCard?: string;
  deviceId?: string;
  registrationIp?: string;
  lastIp?: string;
  ipDocId?: string;
  fcmEnabled?: boolean;
  notificationsEnabled?: boolean;
  createdAt?: any;
}

export interface SecurityIpSettings {
  enabled: boolean;
  maxAccountsPerIp: number;
  updatedAt?: any;
}

export interface IpLimitRecord {
  id: string;
  ip?: string;
  ipMasked?: string;
  ipDocId?: string;
  accountCount: number;
  accountUids?: string[];
  usernames?: string[];
  emails?: string[];
  extraSlotsApproved: number;
  allowUnlimited: boolean;
  isBlocked: boolean;
  pendingRequest?: 'none' | 'pending' | 'approved' | 'rejected';
  lastUserAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface IpAccessRequest {
  id: string;
  ip?: string;
  ipMasked?: string;
  ipDocId: string;
  accountCount: number;
  maxAllowed?: number;
  requestedEmail: string;
  requestedUsername: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface Banner {
  id?: string;
  imageUrl: string;
  redirectUrl?: string;
  type: 'main' | 'offer' | 'freefire';
  order: number;
  isActive: boolean;
  createdAt?: any;
}

export interface PaymentGateway {
  id: string;
  name: string;
  apiKey?: string;
  secretKey?: string;
  merchantId?: string;
  webhookSecret?: string;
  upiId?: string;
  isActive: boolean;
  updatedAt?: any;
}

export type NotificationType =
  | 'tournament'
  | 'room_creds'
  | 'offer'
  | 'alert'
  | 'fairplay'
  | 'wallet'
  | 'deposit'
  | 'withdrawal'
  | 'win'
  | 'refund'
  | 'reward';
export type NotificationAudience = 'all' | 'match' | 'user';

export interface AppNotification {
  id?: string;
  title: string;
  message: string;
  type: NotificationType;
  audience: NotificationAudience;
  amount?: number;
  targetMatchId?: string;
  targetMatchTitle?: string;
  targetUserId?: string;
  targetUsername?: string;
  actionPage?: Page | string;
  actionUrl?: string;
  actionText?: string;
  imageUrl?: string;
  readBy?: string[];
  createdAt?: any;
  createdAtMs?: number;
  createdBy?: string;
}

export interface StaffPermissions {
  viewDashboard: boolean;
  manageMatches: boolean;
  manageUsers: boolean;
  manageWithdrawals: boolean;
  manageNotifications: boolean;
  manageContent: boolean;
}

export interface StaffMember {
  id: string;
  uid: string;
  username: string;
  email: string;
  roleLabel: string;
  isActive: boolean;
  permissions: StaffPermissions;
  addedBy?: string;
  addedByEmail?: string;
  createdAt?: any;
  updatedAt?: any;
}

