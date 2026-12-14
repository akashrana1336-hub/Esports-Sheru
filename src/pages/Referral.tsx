import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Users,
  Gift,
  Share2,
  Copy,
  CheckCircle2,
  Award,
  Link as LinkIcon,
  Sparkles,
  History,
} from 'lucide-react';
import { Page, User } from '../types';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { doc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { useBranding } from '../context/BrandingContext';
import AppCurrencyBadge from '../components/AppCurrencyBadge';
import SafeImage from '../components/SafeImage';
import { formatBalanceNumber, getUserReferralCode } from '../utils/formatBalance';

interface ReferredUserEntry {
  id: string;
  username: string;
  photoURL?: string;
  referralClaimed: boolean;
  createdAtMs: number;
}

interface ReferralPageProps {
  user: User;
  onPageChange: (page: Page) => void;
}

export default function ReferralPage({ user, onPageChange }: ReferralPageProps) {
  const { appName } = useBranding();
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [appSettings, setAppSettings] = useState<any>(null);
  const [referredUsers, setReferredUsers] = useState<ReferredUserEntry[]>([]);

  const referredCount = referredUsers.length;

  const totalBalance =
    (user?.wallet?.deposit || 0) + (user?.wallet?.winnings || 0) + (user?.wallet?.bonus || 0);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'appSettings', 'referral_support'),
      (snap) => {
        if (snap.exists()) {
          setAppSettings(snap.data());
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'appSettings/referral_support');
      }
    );
    return () => unsub();
  }, []);

  const referralCode = getUserReferralCode(user.username, user.id || auth.currentUser?.uid, user.referralCode);

  useEffect(() => {
    const codes = Array.from(
      new Set(
        [referralCode, referralCode.toUpperCase(), referralCode.toLowerCase(), user.username].filter(Boolean)
      )
    );
    if (codes.length === 0) return;

    const q = query(collection(db, 'users'), where('referredBy', 'in', codes.slice(0, 10)));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const toMs = (ts: any) =>
          typeof ts?.toMillis === 'function'
            ? ts.toMillis()
            : typeof ts?.seconds === 'number'
            ? ts.seconds * 1000
            : 0;
        const rows: ReferredUserEntry[] = snap.docs.map((d) => {
          const data = d.data() as any;
          return {
            id: d.id,
            username: data.username || 'Player',
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
            referralClaimed: data.referralClaimed === true,
            createdAtMs: toMs(data.createdAt),
          };
        });
        rows.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setReferredUsers(rows);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'users');
      }
    );
    return () => unsub();
  }, [referralCode, user.username]);

  const rawConfiguredBase = (appSettings?.referral?.baseUrl || '').trim().replace(/\/$/, '');
  const isStalePreviewUrl =
    !rawConfiguredBase ||
    rawConfiguredBase.includes('ais-dev') ||
    rawConfiguredBase.includes('ais-pre') ||
    rawConfiguredBase.includes('localhost');
  const shareOrigin = isStalePreviewUrl ? window.location.origin : rawConfiguredBase;
  const referralLink = `${shareOrigin}/invite/${encodeURIComponent(referralCode)}`;

  const handleCopy = (text: string, kind: 'code' | 'link') => {
    navigator.clipboard.writeText(text);
    setCopiedType(kind);
    setTimeout(() => setCopiedType(null), 2000);
  };

  const refReward = Number(appSettings?.referral?.perReferralReward || 0);
  const rewardType = appSettings?.referral?.rewardType || 'bonus';
  const newUserReward = Number(appSettings?.referral?.newUserReward || 0);

  const handleShare = async () => {
    const shareText = `Join ${appName} with my invite code ${referralCode}${
      newUserReward > 0 ? ` to get ${formatBalanceNumber(newUserReward)} instant bonus` : ''
    }!`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${appName} App Invite`,
          text: shareText,
          url: referralLink,
        });
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          handleCopy(referralLink, 'link');
        }
      }
    } else {
      handleCopy(referralLink, 'link');
    }
  };

  return (
    <div className="min-h-[100dvh] pb-20 max-w-lg mx-auto bg-[#070a12] text-white select-none">
      {/* Compact Header */}
      <header className="sticky top-0 z-30 bg-[#0d1424]/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onPageChange(Page.HOME)}
            className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white active:scale-95 transition-all"
            aria-label="Back to Home"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-white leading-none">
              Refer &amp; <span className="text-amber-400">Earn</span>
            </h1>
            <p className="text-[10px] font-semibold text-zinc-400 mt-0.5">
              Invite squad &amp; earn instant rewards
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onPageChange(Page.WALLET)}
          className="bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 transition-colors"
        >
          <AppCurrencyBadge size={16} />
          <span className="text-xs font-black text-white tabular-nums">
            {formatBalanceNumber(totalBalance)}
          </span>
        </button>
      </header>

      <div className="px-4 pt-3.5 space-y-3">
        {/* Hero Card */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#2b1449] via-[#3a1665] to-[#1a1647] border border-purple-400/25 shadow-xl"
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-amber-300 mb-1">
                <Sparkles size={11} /> Squad Invite Bonus
              </span>
              <h2 className="text-xl sm:text-2xl font-black italic text-white uppercase leading-tight">
                Invite Friends, Earn{' '}
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <AppCurrencyBadge size={18} />
                  {formatBalanceNumber(refReward)}
                </span>
              </h2>
              <p className="text-[11px] font-medium text-purple-100/80 mt-1">
                Get {formatBalanceNumber(refReward)} ({rewardType === 'both' ? 'deposit + bonus' : rewardType}) per friend • Friend gets {formatBalanceNumber(newUserReward)}
              </p>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/15 flex items-center justify-center shrink-0">
              <Gift className="text-amber-300" size={22} />
            </div>
          </div>

          {/* Live Stats Bar */}
          <div className="grid grid-cols-2 gap-2 mb-3">
            <div className="bg-black/30 border border-white/10 rounded-xl px-3 py-2 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase text-zinc-300">Friends Joined</span>
              <span className="text-sm font-black text-white tabular-nums">{referredCount}</span>
            </div>
            <div className="bg-black/30 border border-white/10 rounded-xl px-3 py-2 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase text-zinc-300">Total Earned</span>
              <span className="inline-flex items-center gap-1 text-sm font-black text-amber-300 tabular-nums">
                <AppCurrencyBadge size={13} />
                {formatBalanceNumber(referredCount * refReward)}
              </span>
            </div>
          </div>

          {/* Unique Code + Copy */}
          <div className="bg-black/35 border border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2 mb-2">
            <div className="min-w-0">
              <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-400 block">
                Your Unique Invite Code
              </span>
              <span className="text-sm font-black tracking-widest text-white select-all">
                {referralCode}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(referralCode, 'code')}
              className="px-3 py-1.5 bg-white text-purple-900 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 active:scale-95 transition-transform shrink-0"
            >
              {copiedType === 'code' ? <CheckCircle2 size={13} /> : <Copy size={13} />}
              <span>{copiedType === 'code' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Clean Unique Invite Link */}
          <div className="bg-black/35 border border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2">
              <LinkIcon size={14} className="text-amber-300 shrink-0" />
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-zinc-200 truncate block">
                  {referralLink}
                </span>
                <span className="text-[9px] text-purple-200/80 block">
                  Opens official App Download website with latest APK &amp; auto-applied bonus
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(referralLink, 'link')}
              className="px-3 py-1.5 bg-amber-400 text-black rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 active:scale-95 transition-transform shrink-0"
            >
              {copiedType === 'link' ? <CheckCircle2 size={13} /> : <Copy size={13} />}
              <span>{copiedType === 'link' ? 'Copied' : 'Link'}</span>
            </button>
          </div>
        </motion.div>

        {/* Share CTA */}
        <button
          type="button"
          onClick={handleShare}
          className="w-full h-12 bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-105 text-black rounded-2xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-[0.98] transition-all"
        >
          <Share2 size={17} />
          <span>Share Unique Invite Link</span>
        </button>

        {/* Compact 3-Step Guide */}
        <section className="grid grid-cols-3 gap-2">
          <div className="p-3 bg-[#0e1526] border border-white/10 rounded-xl text-center">
            <div className="w-8 h-8 rounded-lg bg-purple-500/15 text-purple-400 flex items-center justify-center mx-auto mb-1.5">
              <Share2 size={15} />
            </div>
            <p className="text-[10px] font-black uppercase text-white">1. Share Link</p>
            <p className="text-[9px] text-zinc-400 mt-0.5 leading-tight">
              Send unique invite link
            </p>
          </div>

          <div className="p-3 bg-[#0e1526] border border-white/10 rounded-xl text-center">
            <div className="w-8 h-8 rounded-lg bg-blue-500/15 text-blue-400 flex items-center justify-center mx-auto mb-1.5">
              <Users size={15} />
            </div>
            <p className="text-[10px] font-black uppercase text-white">2. Friend Joins</p>
            <p className="text-[9px] text-zinc-400 mt-0.5 leading-tight">
              Gets {formatBalanceNumber(newUserReward)} bonus
            </p>
          </div>

          <div className="p-3 bg-[#0e1526] border border-white/10 rounded-xl text-center">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center mx-auto mb-1.5">
              <Award size={15} />
            </div>
            <p className="text-[10px] font-black uppercase text-white">3. Earn Instant</p>
            <p className="text-[9px] text-zinc-400 mt-0.5 leading-tight">
              You get {formatBalanceNumber(refReward)}
            </p>
          </div>
        </section>

        {/* New Registration History */}
        <section className="p-4 bg-[#0e1526] border border-white/10 rounded-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History size={15} className="text-amber-400" />
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                New Registration History
              </h3>
            </div>
            <span className="text-[10px] font-bold text-zinc-400 tabular-nums">
              {referredUsers.length} {referredUsers.length === 1 ? 'Friend' : 'Friends'}
            </span>
          </div>

          {referredUsers.length === 0 ? (
            <div className="py-6 px-3 rounded-xl bg-black/25 border border-dashed border-white/10 text-center">
              <Users size={22} className="mx-auto mb-1.5 text-zinc-600" />
              <p className="text-xs font-bold text-zinc-300">No friend registrations yet</p>
              <p className="text-[10px] text-zinc-500 mt-0.5">
                Share your invite link above — new signups will appear here live.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto no-scrollbar pr-0.5">
              {referredUsers.map((refUser) => {
                const joinedLabel = refUser.createdAtMs
                  ? new Date(refUser.createdAtMs).toLocaleString([], {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Registered recently';
                return (
                  <div
                    key={refUser.id}
                    className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#090e1c] border border-white/5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {refUser.photoURL ? (
                        <div className="w-9 h-9 rounded-full overflow-hidden border border-white/15 shrink-0 bg-black">
                          <SafeImage src={refUser.photoURL} alt={refUser.username} className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-purple-600/25 border border-purple-400/30 flex items-center justify-center text-xs font-black uppercase text-purple-200 shrink-0">
                          {refUser.username.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{refUser.username}</p>
                        <p className="text-[10px] text-zinc-400">{joinedLabel}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border ${
                          refUser.referralClaimed
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                        }`}
                      >
                        {refUser.referralClaimed ? 'Credited' : 'Pending'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Fair Rules Notice */}
        <div className="px-3.5 py-2.5 bg-[#0e1526] border border-white/10 rounded-xl text-[10px] text-zinc-400 flex items-center justify-between">
          <span>One account per device • Instant credit • Unlimited invites</span>
        </div>
      </div>
    </div>
  );
}
