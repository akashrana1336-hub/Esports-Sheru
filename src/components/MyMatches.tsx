import React from 'react';
import { RefreshCw, Calendar, Check } from 'lucide-react';
import { motion } from 'motion/react';
import { Page, Tournament } from '../types';

interface MyMatchesProps {
  matches?: Tournament[];
  joinedMatchIds?: string[];
  onPageChange: (page: Page, param?: string) => void;
}

export default function MyMatches({ onPageChange }: MyMatchesProps) {
  const cards = [
    {
      id: 'ongoing',
      title: 'Ongoing',
      type: 'ongoing',
      actionParam: 'all?status=ongoing'
    },
    {
      id: 'upcoming',
      title: 'Upcoming',
      type: 'upcoming',
      actionParam: 'all?status=upcoming'
    },
    {
      id: 'completed',
      title: 'Completed',
      type: 'completed',
      actionParam: 'all?status=completed'
    }
  ];

  return (
    <section className="px-4 mt-3.5">
      <h3 className="text-center text-xs sm:text-sm font-bold text-white tracking-wide mb-2">
        My Matches
      </h3>

      <div className="grid grid-cols-3 gap-2.5">
        {cards.map((card) => (
          <motion.div
            key={card.id}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => onPageChange(Page.TOURNAMENTS, card.actionParam)}
            className="bg-white rounded-2xl py-3 px-2 text-center cursor-pointer shadow-md hover:shadow-lg transition-all flex flex-col items-center justify-center gap-1.5 border border-slate-100 group select-none active:bg-slate-50"
          >
            {card.type === 'ongoing' && (
              <div className="w-9 h-9 rounded-full bg-[#E0F7F6] flex items-center justify-center text-[#2DD4BF] group-hover:rotate-180 transition-transform duration-500">
                <RefreshCw size={18} className="stroke-[2.8] text-[#14B8A6]" />
              </div>
            )}

            {card.type === 'upcoming' && (
              <div className="w-9 h-9 rounded-xl bg-[#2DD4BF] flex items-center justify-center text-white shadow-xs">
                <Calendar size={18} className="stroke-[2.5]" />
              </div>
            )}

            {card.type === 'completed' && (
              <div className="w-9 h-9 rounded-xl bg-[#10B981] flex items-center justify-center text-white shadow-xs">
                <Check size={20} className="stroke-[3]" />
              </div>
            )}

            <span className="text-xs font-bold text-[#0f172a] tracking-tight leading-none">
              {card.title}
            </span>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
