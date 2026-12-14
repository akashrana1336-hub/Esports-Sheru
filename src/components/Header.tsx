import { Wallet } from 'lucide-react';
import { Page, User } from '../types';
import SafeImage from './SafeImage';
import AppCurrencyBadge from './AppCurrencyBadge';
import { useBranding } from '../context/BrandingContext';
import { formatBalanceNumber } from '../utils/formatBalance';

interface HeaderProps {
  user: User;
  onPageChange: (page: Page) => void;
}

export default function Header({ user, onPageChange }: HeaderProps) {
  const { appName, logoUrl } = useBranding();
  const totalBalance = (user.wallet?.deposit || 0) + (user.wallet?.winnings || 0) + (user.wallet?.bonus || 0);

  return (
    <header className="sticky top-0 z-40 bg-[#07080d]/95 backdrop-blur-md py-2.5 border-b border-white/10">
      <div className="flex items-center justify-between px-4 max-w-lg mx-auto">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => onPageChange(Page.PROFILE)}
            className="w-10 h-10 rounded-xl overflow-hidden shadow-lg cursor-pointer border border-amber-500/30 bg-[#0f131d] p-0.5 shrink-0 active:scale-95 transition-transform"
          >
            <SafeImage
              src={logoUrl}
              alt={appName}
              className="w-full h-full object-contain rounded-lg"
            />
          </button>
          <div className="min-w-0">
            <p className="text-[10px] text-amber-400/90 font-semibold uppercase tracking-wider leading-none mb-0.5">
              Tournament Arena
            </p>
            <h1 className="text-base font-extrabold tracking-tight leading-none text-white truncate">
              {appName}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPageChange(Page.WALLET)}
            className="flex items-center gap-2 bg-[#121722] border border-white/10 px-3 py-1.5 rounded-xl active:scale-95 transition-all shadow-md min-h-[40px]"
          >
            <AppCurrencyBadge size={17} />
            <span className="text-amber-400 font-bold text-sm tabular-nums">
              {formatBalanceNumber(totalBalance)}
            </span>
            <Wallet size={14} className="text-zinc-400" />
          </button>
        </div>
      </div>
    </header>
  );
}
