import { motion } from 'motion/react';

export type MascotVariant = 'files' | 'preview' | 'search' | 'sleepy';

const MASCOT_SRC: Record<MascotVariant, string> = {
  files: '/assets/mascots/cat-files.png',
  preview: '/assets/mascots/cat-preview.png',
  search: '/assets/mascots/cat-search.png',
  sleepy: '/assets/mascots/cat-sleepy.png',
};

interface MascotEmptyStateProps {
  variant: MascotVariant;
  title: string;
  subtitle?: string;
  compact?: boolean;
  className?: string;
}

export function MascotEmptyState({
  variant,
  title,
  subtitle,
  compact = false,
  className = '',
}: MascotEmptyStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className={`flex flex-col items-center justify-center text-center select-none ${
        compact ? 'px-3 py-5' : 'px-6 py-10'
      } ${className}`}
    >
      <img
        src={MASCOT_SRC[variant]}
        alt={title}
        referrerPolicy="no-referrer"
        draggable={false}
        className={`object-contain pointer-events-none animate-horus-float dark:drop-shadow-[0_4px_14px_rgba(148,163,184,0.14)] ${
          compact ? 'h-16 w-16' : 'h-24 w-24'
        }`}
      />
      <p
        className={`font-display font-semibold text-zinc-800 dark:text-zinc-100 ${
          compact ? 'mt-2 text-xs' : 'mt-3 text-[15px]'
        }`}
      >
        {title}
      </p>
      {subtitle && (
        <p
          className={`max-w-[240px] leading-relaxed text-zinc-500 dark:text-zinc-400 ${
            compact ? 'mt-0.5 text-[11px]' : 'mt-1 text-xs'
          }`}
        >
          {subtitle}
        </p>
      )}
    </motion.div>
  );
}
