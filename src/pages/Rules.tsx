import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ShieldCheck,
  Sword,
  Shield,
  Target,
  Star,
  AlertTriangle,
  Headphones,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Page } from '../types';
import SupportModal from '../components/SupportModal';

interface RulesPageProps {
  onPageChange: (page: Page, id?: string) => void;
}

interface RuleSectionDoc {
  id: string;
  title: string;
  category?: string;
  rules: string[];
}

const DEFAULT_SECTIONS: RuleSectionDoc[] = [
  {
    id: 'fair_play',
    title: 'Rules & Fair Play',
    category: 'Platform Policy',
    rules: [
      'Zero Tolerance for Hacks: Aimbots, wallhacks, ESP, config/data scripts, GFX tools, or modified APKs result in an instant permanent ban and prize forfeiture.',
      'Mobile & Tablet Only: PC emulators, keyboard-mouse adapters, and external triggers are strictly prohibited unless explicitly permitted in the contest title.',
      'One Account Per Player: Multiple accounts on the same device to farm referral bonuses or occupy extra slots are strictly forbidden.',
      'Exact In-Game Name (IGN) & UID: Register using your exact case-sensitive IGN/UID. Unregistered or mismatched accounts may be removed without refund.',
      'Slot Discipline: Sit strictly in your booked slot inside the custom room. Swapping or occupying someone else’s slot may lead to kick or disqualification.',
      'Room ID & Password Secrecy: Credentials unlock 10–15 minutes before match time. Sharing Room ID/Password with non-joined users causes immediate disqualification.',
      'Screenshot & Score Verification: Capture a clear screenshot of the final scoreboard and kill count immediately after match completion for prize claims or disputes.',
      '100% Automatic Cancellation Refund: If Admin cancels any match due to technical or room issues, 100% of your entry fee is automatically refunded to your wallet.',
      'Conduct & Admin Decision: Toxic abuse, teaming with opponents, or intentional glitch/bug abuse leads to disqualification. Admin rulings are final.'
    ],
  },
  {
    id: 'battle_royale',
    title: 'Battle Royale',
    category: 'Game Mode',
    rules: [
      'Mobile & tablet devices only; no emulators, aimbots, scripts, or cheating apps allowed.',
      'Minimum ID Level 40+ is required for fair competitive matchmaking.',
      'Teaming with enemies in Solo, Duo, or Squad matches leads to immediate disqualification without refund.',
      'Join the custom room 10 minutes before match time and take your confirmed slot.',
      'Late entry after the room starts is not allowed and non-refundable.',
      'Bug or glitch exploitation (map-under hiding, wall-clipping) voids kills and placement prizes.',
      'Screenshot of the final match scorecard is mandatory for any prize verification or dispute.'
    ],
  },
  {
    id: 'clash_squad',
    title: 'Clash Squad',
    category: 'Game Mode',
    rules: [
      'Standard Clash Squad tournament rules apply alongside match-specific notes.',
      'Join your confirmed team side (Team A / Team B) using your exact registered IGN.',
      'Intentional AFK, friendly sabotage, or rooftop/out-of-zone glitching leads to immediate forfeiture.',
      'Follow weapon, character skill, and grenade restrictions listed on the Match Details card.',
      'Mobile & tablet devices only — no emulators or third-party injectors permitted.',
      'Capture the final match result screenshot immediately after victory; Admin decision is final.'
    ],
  },
  {
    id: 'lone_wolf',
    title: 'Lone Wolf',
    category: 'Game Mode',
    rules: [
      '1v1 / 2v2 fair skill duel — strictly no hacking, teaming, or config scripts.',
      'Mobile & tablet devices only; PC emulators are strictly barred.',
      'Follow duel weapon/headshot settings specified in match details.',
      'Do not stall rounds intentionally or hide outside playable duel boundaries.',
      'Join the room at least 5 minutes prior to match start and save victory screenshot for verification.'
    ],
  },
  {
    id: 'custom_room',
    title: 'Custom Room',
    category: 'Special Event',
    rules: [
      'Carefully check room presets in Match Details (Limited Ammo, Gun Restrictions, Headshot Only, etc.).',
      'Enter using your registered IGN/UID only and do not invite unauthorized spectators.',
      'Sharing Room ID/Password outside joined squadmates leads to permanent disqualification.',
      'All winnings are verified from the final match lobby before wallet payout.'
    ],
  },
];

function getSectionIcon(idOrTitle: string) {
  const s = idOrTitle.toLowerCase();
  if (s.includes('fair')) return <ShieldCheck size={16} className="text-emerald-400 shrink-0" />;
  if (s.includes('clash') || s.includes('4v4')) return <Shield size={16} className="text-sky-400 shrink-0" />;
  if (s.includes('lone') || s.includes('wolf') || s.includes('1v1') || s.includes('2v2')) {
    return <Target size={16} className="text-rose-400 shrink-0" />;
  }
  if (s.includes('sniper') || s.includes('custom')) return <Star size={16} className="text-amber-400 shrink-0" />;
  return <Sword size={16} className="text-amber-400 shrink-0" />;
}

export default function RulesPage({ onPageChange }: RulesPageProps) {
  const navigate = useNavigate();
  const [firestoreDocs, setFirestoreDocs] = useState<Record<string, RuleSectionDoc>>({});
  const [loading, setLoading] = useState(true);
  const [activeTabId, setActiveTabId] = useState<string>('fair_play');
  const [isSupportOpen, setIsSupportOpen] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'gameRules'),
      (snapshot) => {
        const next: Record<string, RuleSectionDoc> = {};
        snapshot.docs.forEach((d) => {
          const data = d.data() as any;
          const cleanRules = Array.isArray(data.rules)
            ? data.rules.map((r: any) => String(r).trim()).filter(Boolean)
            : [];
          next[d.id] = {
            id: d.id,
            title: String(data.title || data.type || d.id.replace(/_/g, ' ')),
            category: data.category ? String(data.category) : undefined,
            rules: cleanRules,
          };
        });
        setFirestoreDocs(next);
        setLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'gameRules');
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const sections = useMemo<RuleSectionDoc[]>(() => {
    const map = new Map<string, RuleSectionDoc>();

    // Seed defaults first
    DEFAULT_SECTIONS.forEach((def) => {
      map.set(def.id, def);
    });

    // Override / merge with Firestore docs
    (Object.values(firestoreDocs) as RuleSectionDoc[]).forEach((docItem) => {
      // Map 'rules_and_fair_play' alias into 'fair_play' if needed
      const canonicalId = docItem.id === 'rules_and_fair_play' ? 'fair_play' : docItem.id;
      const existing = map.get(canonicalId);
      if (docItem.rules.length > 0) {
        map.set(canonicalId, {
          ...docItem,
          id: canonicalId,
          title: canonicalId === 'fair_play' ? 'Rules & Fair Play' : docItem.title,
        });
      } else if (!existing) {
        map.set(canonicalId, docItem);
      }
    });

    const list = Array.from(map.values());
    list.sort((a, b) => {
      if (a.id === 'fair_play') return -1;
      if (b.id === 'fair_play') return 1;
      const order = ['battle_royale', 'clash_squad', 'lone_wolf'];
      const ia = order.indexOf(a.id);
      const ib = order.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.title.localeCompare(b.title);
    });
    return list;
  }, [firestoreDocs]);

  const activeSection = sections.find((s) => s.id === activeTabId) || sections[0];

  return (
    <div className="min-h-[100dvh] bg-[#070e20] text-white pb-32 max-w-lg mx-auto select-none">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 bg-[#0a1835]/95 backdrop-blur-md border-b border-[#142850] px-4 py-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (window.history.length > 1) {
              navigate(-1);
            } else {
              onPageChange(Page.HOME);
            }
          }}
          className="min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-xl text-white hover:bg-white/5 active:scale-95 transition-all"
          aria-label="Go back"
        >
          <ChevronLeft size={24} className="stroke-[2.5]" />
        </button>

        <div className="text-center flex-1 min-w-0">
          <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-white truncate">
            Rules &amp; Fair Play
          </h1>
          <p className="text-[10px] font-semibold text-amber-400/90 tracking-wide">
            Official Arena Integrity Guidelines
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsSupportOpen(true)}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-amber-400 active:scale-95 transition-all"
          aria-label="Contact Support"
        >
          <Headphones size={18} />
        </button>
      </header>

      <div className="px-4 pt-4 space-y-4">
        {/* Highlight Fair Play Banner */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f2247] via-[#0b1834] to-[#081226] border border-amber-500/25 p-4 shadow-xl"
        >
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="text-sm font-black uppercase tracking-wide text-white">
                  100% Fair Play Arena
                </h2>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                  Anti-Cheat Active
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Every contest is monitored for hacks, scripts, teaming, and emulators. Cancelled matches automatically refund 100% of your entry fee.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Scrollable Category Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {sections.map((sec) => {
            const isActive = activeSection?.id === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveTabId(sec.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-extrabold tracking-wide whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-lg shadow-amber-500/25'
                    : 'bg-[#0c1a36] text-slate-300 border-white/10 hover:border-white/20 hover:text-white'
                }`}
              >
                {getSectionIcon(sec.id === 'fair_play' ? 'fair' : sec.title)}
                <span>{sec.title}</span>
              </button>
            );
          })}
        </div>

        {/* Active Rules Card */}
        <div className="rounded-2xl bg-[#0b162e] border border-[#1a2f58] overflow-hidden shadow-xl">
          <div className="px-4 py-3.5 bg-[#0f1f40] border-b border-[#1a2f58] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                {getSectionIcon(activeSection?.id || '')}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black uppercase tracking-tight text-white truncate">
                  {activeSection?.title || 'Rules & Fair Play'}
                </h3>
                <p className="text-[10px] font-semibold text-slate-400">
                  {activeSection?.category || 'Tournament Regulations'} · {activeSection?.rules.length || 0} Rules
                </p>
              </div>
            </div>
          </div>

          <div className="p-4">
            {loading && !activeSection?.rules.length ? (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400">
                <Loader2 size={24} className="animate-spin text-amber-400 mb-2" />
                <span className="text-xs font-bold uppercase tracking-wider">Loading rules...</span>
              </div>
            ) : !activeSection || activeSection.rules.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-xs">
                No rules configured for this category yet.
              </div>
            ) : (
              <ol className="space-y-3">
                {activeSection.rules.map((rule, idx) => (
                  <li
                    key={`${activeSection.id}_${idx}`}
                    className="flex items-start gap-3 p-3 rounded-xl bg-[#081124] border border-white/5"
                  >
                    <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <p className="text-xs sm:text-[13px] text-slate-200 leading-relaxed font-medium">
                      {rule}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        {/* Fair Play Guarantee & Dispute Notice */}
        <div className="rounded-2xl bg-[#0b162e] border border-[#1a2f58] p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-400">
            <AlertTriangle size={16} className="shrink-0" />
            <h4 className="text-xs font-black uppercase tracking-wider">
              Violation &amp; Refund Summary
            </h4>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-[#081124] border border-white/5 flex items-start gap-2">
              <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              <span className="text-slate-300 leading-snug">
                Admin match cancellation issues automatic 100% wallet refund.
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#081124] border border-white/5 flex items-start gap-2">
              <CheckCircle2 size={15} className="text-amber-400 shrink-0 mt-0.5" />
              <span className="text-slate-300 leading-snug">
                Need help? Report suspicious players within 30 minutes of match end.
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onPageChange(Page.TOURNAMENTS)}
              className="flex-1 min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider transition-colors"
            >
              Browse Matches
            </button>
            <button
              type="button"
              onClick={() => setIsSupportOpen(true)}
              className="flex-1 min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
            >
              <Headphones size={15} />
              <span>Report Issue</span>
            </button>
          </div>
        </div>
      </div>

      <SupportModal isOpen={isSupportOpen} onClose={() => setIsSupportOpen(false)} />
    </div>
  );
}
