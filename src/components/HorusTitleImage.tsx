import { motion } from 'motion/react';

interface HorusTitleImageProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  className?: string;
}

const SIZE_CONFIGS = {
  xs: {
    height: 'h-5',
    width: 'w-auto',
  },
  sm: {
    height: 'h-7',
    width: 'w-auto',
  },
  md: {
    height: 'h-8 sm:h-9',
    width: 'w-auto',
  },
  lg: {
    height: 'h-10 sm:h-11',
    width: 'w-auto',
  },
  hero: {
    height: 'h-14 sm:h-16',
    width: 'w-auto max-w-[230px] sm:max-w-[280px]',
  },
};

export function HorusTitleImage({
  size = 'md',
  className = '',
}: HorusTitleImageProps) {
  const cfg = SIZE_CONFIGS[size];

  return (
    <motion.div
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
      className={`relative inline-flex items-center justify-center select-none cursor-pointer ${className}`}
      title="HORUS"
    >
      <span className="relative inline-flex items-center justify-center">
        <img
          src="/assets/horus-title-custom.png"
          alt="HORUS"
          draggable={false}
          referrerPolicy="no-referrer"
          className={`${cfg.height} ${cfg.width} object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.08)] transition-opacity duration-300 opacity-100 dark:opacity-0`}
        />
        <img
          src="/assets/horus-title-custom-dark.png"
          alt=""
          aria-hidden="true"
          draggable={false}
          referrerPolicy="no-referrer"
          className={`pointer-events-none absolute inset-0 ${cfg.height} ${cfg.width} object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.08)] transition-opacity duration-300 opacity-0 dark:opacity-100`}
        />
      </span>
    </motion.div>
  );
}
