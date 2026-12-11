import { motion } from 'motion/react';

interface HorusTitleImageProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  className?: string;
}

const SIZE_CONFIGS = {
  xs: {
    height: 'h-4',
    width: 'w-auto max-w-[60px]',
  },
  sm: {
    height: 'h-5',
    width: 'w-auto max-w-[80px]',
  },
  md: {
    height: 'h-6 sm:h-7',
    width: 'w-auto max-w-[105px] sm:max-w-[125px]',
  },
  lg: {
    height: 'h-8 sm:h-9',
    width: 'w-auto max-w-[130px] sm:max-w-[155px]',
  },
  hero: {
    height: 'h-10 sm:h-14',
    width: 'w-auto max-w-[180px] sm:max-w-[240px]',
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
      title="horus"
    >
      <img
        src="/assets/horus-wordmark-light.png"
        alt="horus"
        draggable={false}
        referrerPolicy="no-referrer"
        className={`${cfg.height} ${cfg.width} object-contain drop-shadow-xs transition-opacity`}
      />
    </motion.div>
  );
}
