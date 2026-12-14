import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MessageSquare, Send, Mail, X, ShieldCheck, ChevronRight } from 'lucide-react';
import { useBranding } from '../context/BrandingContext';

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SupportModal({ isOpen, onClose }: SupportModalProps) {
  const { support, appName } = useBranding();

  const allOptions = [
    {
      id: 'whatsapp',
      enabled: support.whatsappEnabled !== false && Boolean(support.whatsapp?.trim()),
      label: 'WhatsApp',
      icon: MessageSquare,
      color: 'bg-[#25D366]',
      link: support.whatsapp || 'https://wa.me/',
      desc: 'Instant chat support',
    },
    {
      id: 'telegram',
      enabled: support.telegramEnabled !== false && Boolean(support.telegram?.trim()),
      label: 'Telegram',
      icon: Send,
      color: 'bg-[#0088cc]',
      link: support.telegram || 'https://t.me/',
      desc: 'Official community & helpdesk',
    },
    {
      id: 'email',
      enabled: support.emailEnabled !== false && Boolean(support.email?.trim()),
      label: 'Email',
      icon: Mail,
      color: 'bg-amber-600',
      link: `mailto:${support.email || 'support@sheruesports.com'}`,
      desc: 'Account & payment queries',
    },
  ];

  const liveOptions = allOptions.filter((opt) => opt.enabled);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 md:p-5">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className="relative w-full max-w-lg bg-[#0f131d] rounded-t-[2rem] p-6 pb-10 border-t border-white/10 flex flex-col max-h-[80vh] overflow-hidden"
          >
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-lg font-extrabold tracking-tight text-white leading-none">
                  {appName} <span className="text-amber-400">Support</span>
                </h3>
                <p className="text-xs text-zinc-400 mt-1">Choose a live channel to reach us</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
                aria-label="Close Support"
              >
                <X size={20} />
              </button>
            </div>

            <div className="overflow-y-auto no-scrollbar space-y-4">
              {liveOptions.length === 0 ? (
                <div className="p-6 rounded-2xl bg-black/40 border border-white/10 text-center space-y-2">
                  <ShieldCheck size={24} className="text-zinc-500 mx-auto" />
                  <p className="text-sm font-bold text-white">Support channels are currently offline</p>
                  <p className="text-xs text-zinc-400">Please check back shortly.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {liveOptions.map((opt) => (
                    <a
                      key={opt.id}
                      href={opt.link}
                      target="_blank"
                      rel="noreferrer"
                      className="p-4 bg-[#161b28] border border-white/10 rounded-2xl flex items-center justify-between group active:scale-[0.98] transition-all hover:border-amber-500/40"
                    >
                      <div className="flex items-center gap-4">
                        <div className={`w-11 h-11 rounded-xl ${opt.color} flex items-center justify-center text-white shadow-md`}>
                          <opt.icon size={20} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-white">{opt.label}</h4>
                          <p className="text-xs text-zinc-400">{opt.desc}</p>
                        </div>
                      </div>
                      <div className="w-9 h-9 rounded-xl bg-black/40 flex items-center justify-center text-zinc-400 group-hover:text-amber-400 transition-colors">
                        <ChevronRight size={18} />
                      </div>
                    </a>
                  ))}
                </div>
              )}

              <div className="p-4 bg-black/35 rounded-2xl border border-white/5">
                <p className="text-xs text-zinc-400 leading-relaxed text-center">
                  For deposit or withdrawal queries, include your registered username and transaction ID for faster help.
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
