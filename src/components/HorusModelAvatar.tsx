import { motion } from 'motion/react';
import type { HorusModelId } from '../lib/horusRouter';
import { getHorusModelSpec } from '../lib/horusRouter';

interface HorusModelAvatarProps {
  modelId: HorusModelId | string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  active?: boolean;
  interactive?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<HorusModelAvatarProps['size']>, string> = {
  xs: 'h-5 w-5',
  sm: 'h-6 w-6',
  md: 'h-12 w-12',
  lg: 'h-14 w-14',
};

export function HorusModelAvatar({
  modelId,
  size = 'md',
  active = false,
  interactive = true,
  className = '',
}: HorusModelAvatarProps) {
  const spec = getHorusModelSpec(modelId) || getHorusModelSpec('horus/auto')!;
  const sizeCls = SIZE_CLASSES[size];

  const idleMotion = !interactive
    ? {}
    : spec.id === 'horus/auto'
      ? {
          y: [0, -4, 0.5, 0],
          rotate: [-2.5, 2.5, -1, -2.5],
          scale: [1, 1.04, 0.99, 1],
          transition: { duration: 3.1, repeat: Infinity, ease: 'easeInOut' as const },
        }
      : spec.id === 'horus/lite'
        ? {
            y: [0, -4.5, 0, -2, 0],
            x: [0, 2, -0.5, 0],
            rotate: [-4, 2.5, -2, -4],
            scale: [1, 1.05, 0.98, 1],
            transition: { duration: 2.1, repeat: Infinity, ease: 'easeInOut' as const },
          }
        : spec.id === 'horus/coder'
          ? {
              y: [0, -3.2, 0.5, -1.8, 0],
              rotate: [-1.8, 1.8, -1.8],
              scale: [1, 1.045, 0.99, 1.03, 1],
              transition: { duration: 2.6, repeat: Infinity, ease: 'easeInOut' as const },
            }
          : {
              y: [0, -3.5, 0],
              rotate: [-3.5, 3.5, -3.5],
              scale: [1, 1.04, 1],
              transition: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' as const },
            };

  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center select-none ${sizeCls} ${className}`}>
      {active && (size === 'md' || size === 'lg') && (
        <motion.span
          aria-hidden="true"
          animate={{ scale: [0.88, 1.18, 0.88], opacity: [0.5, 0.92, 0.5] }}
          transition={{ duration: 2.1, repeat: Infinity, ease: 'easeInOut' }}
          className={`pointer-events-none absolute inset-0 rounded-full blur-md ${spec.glowClass}`}
        />
      )}
      <motion.span
        animate={idleMotion}
        whileHover={
          interactive
            ? {
                scale: 1.18,
                y: -3,
                rotate: spec.id === 'horus/lite' ? -8 : 6,
                transition: { type: 'spring', stiffness: 420, damping: 14 },
              }
            : undefined
        }
        className="relative z-10 inline-flex h-full w-full items-center justify-center pointer-events-none"
      >
        <img
          src={spec.mascotSrc}
          alt={spec.name}
          draggable={false}
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain pointer-events-none drop-shadow-[0_3px_8px_rgba(0,0,0,0.16)]"
        />
      </motion.span>
    </span>
  );
}

interface HorusModelWordmarkProps {
  name: string;
  modelId?: HorusModelId | string;
  inverted?: boolean;
  className?: string;
}

export function HorusModelWordmark({
  name,
  modelId,
  inverted = false,
  className = '',
}: HorusModelWordmarkProps) {
  const parts = name.trim().split(/\s+/);
  const first = parts[0] || '';
  const rest = parts.slice(1).join(' ');
  const isHorusPrefix = first.toLowerCase() === 'horus';
  const spec = modelId ? getHorusModelSpec(modelId) : null;
  const tierColorCls = spec
    ? inverted
      ? spec.tierInvertedTextClass
      : spec.tierTextClass
    : '';

  return (
    <span className={`inline-flex items-center gap-1.5 truncate leading-none ${className}`}>
      {isHorusPrefix ? (
        <>
          <span className="relative -mt-0.5 inline-flex shrink-0 items-center justify-center">
            <img
              src="/assets/horus-title-custom.png"
              alt="HORUS"
              draggable={false}
              referrerPolicy="no-referrer"
              className={`h-5 w-auto object-contain transition-opacity duration-300 ${
                inverted ? 'opacity-0 dark:opacity-100' : 'opacity-100 dark:opacity-0'
              }`}
            />
            <img
              src="/assets/horus-title-custom-dark.png"
              alt=""
              aria-hidden="true"
              draggable={false}
              referrerPolicy="no-referrer"
              className={`pointer-events-none absolute inset-0 h-5 w-auto object-contain transition-opacity duration-300 ${
                inverted ? 'opacity-100 dark:opacity-0' : 'opacity-0 dark:opacity-100'
              }`}
            />
          </span>
          {rest && (
            <span
              className={`font-[Montserrat,sans-serif] text-[11px] font-black uppercase tracking-wider ${tierColorCls}`}
            >
              {rest}
            </span>
          )}
        </>
      ) : (
        <span className="font-[Montserrat,sans-serif] font-black uppercase tracking-tight">
          {name}
        </span>
      )}
    </span>
  );
}

