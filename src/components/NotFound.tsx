import React from 'react';
import { motion } from 'motion/react';
import { Home, Compass, Music, BookOpen, Calendar, ArrowLeft } from 'lucide-react';

interface NotFoundProps {
  onNavigateHome: () => void;
  onNavigateTab?: (tab: string) => void;
}

export default function NotFound({ onNavigateHome, onNavigateTab }: NotFoundProps) {
  const popularLinks = [
    { id: 'songs', label: 'Worship Songs', icon: Music },
    { id: 'teachings', label: 'Apostolic Teachings', icon: BookOpen },
    { id: 'meetings', label: 'Conferences & Meetings', icon: Calendar },
  ];

  return (
    <section className="min-h-[75vh] flex items-center justify-center py-20 px-4 sm:px-6 lg:px-8 bg-[#F7F5F0]" id="not-found-view">
      <div className="max-w-xl mx-auto text-center">
        {/* Subtle badge */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EFEAE1] border border-[#E4DCD0] text-[#A36B3B] text-[11px] font-mono uppercase tracking-widest font-semibold mb-6"
        >
          <Compass className="h-3.5 w-3.5 text-[#A36B3B]" />
          <span>404 · Page Not Found</span>
        </motion.div>

        {/* Big visual number */}
        <motion.h1
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="font-cinzel font-black text-6xl sm:text-7xl md:text-8xl text-[#141416] tracking-tight leading-none mb-4"
        >
          404
        </motion.h1>

        {/* Title */}
        <motion.h2
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.15 }}
          className="font-display font-bold text-xl sm:text-2xl text-[#141416] mb-4"
        >
          Sanctuary Page Relocated or Not Found
        </motion.h2>

        {/* Message */}
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="text-xs sm:text-sm text-[#54575E] leading-relaxed max-w-md mx-auto mb-8"
        >
          The page or resource you are looking for may have been archived, updated, or does not exist at this address.
        </motion.p>

        {/* Action Button */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.25 }}
          className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-10"
        >
          <button
            onClick={onNavigateHome}
            className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-[#A36B3B] hover:bg-[#8D5A30] text-white text-xs font-bold uppercase tracking-wider transition-all duration-200 shadow-lg shadow-[#A36B3B]/20 flex items-center justify-center gap-2 cursor-pointer"
            id="btn-notfound-home"
          >
            <Home className="h-4 w-4" />
            <span>Return to Sanctuary</span>
          </button>
        </motion.div>

        {/* Helpful navigation suggestions */}
        {onNavigateTab && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, delay: 0.3 }}
            className="pt-8 border-t border-[#E4DCD0]"
          >
            <p className="text-[10px] font-mono uppercase tracking-widest text-[#8A8E96] font-semibold mb-4">
              Explore Our Core Offerings
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {popularLinks.map(link => {
                const Icon = link.icon;
                return (
                  <button
                    key={link.id}
                    onClick={() => onNavigateTab(link.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4DCD0] bg-white hover:bg-[#EFEAE1] text-[#141416] text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Icon className="h-3.5 w-3.5 text-[#A36B3B]" />
                    <span>{link.label}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </div>
    </section>
  );
}
