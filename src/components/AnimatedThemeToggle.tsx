import { AnimatePresence, motion } from 'motion/react';

interface AnimatedThemeToggleProps {
  theme: 'light' | 'dark';
  onToggle: () => void;
  className?: string;
}

const SUN_RAYS = [
  { x1: 12, y1: 2.2, x2: 12, y2: 4.3 },
  { x1: 12, y1: 19.7, x2: 12, y2: 21.8 },
  { x1: 2.2, y1: 12, x2: 4.3, y2: 12 },
  { x1: 19.7, y1: 12, x2: 21.8, y2: 12 },
  { x1: 5.07, y1: 5.07, x2: 6.56, y2: 6.56 },
  { x1: 17.44, y1: 17.44, x2: 18.93, y2: 18.93 },
  { x1: 18.93, y1: 5.07, x2: 17.44, y2: 6.56 },
  { x1: 6.56, y1: 17.44, x2: 5.07, y2: 18.93 },
];

export function AnimatedThemeToggle({
  theme,
  onToggle,
  className = '',
}: AnimatedThemeToggleProps) {
  const isDark = theme === 'dark';

  return (
    <motion.button
      type="button"
      onClick={onToggle}
      whileHover={{ scale: 1.06 }}
      whileTap={{ scale: 0.88 }}
      transition={{ type: 'spring', stiffness: 440, damping: 20 }}
      aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
      title={isDark ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap'}
      className={`group relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 dark:focus-visible:ring-zinc-700 ${className}`}
    >
      {/* Crisp outline ripple on switch */}
      <AnimatePresence mode="popLayout">
        <motion.span
          key={`ripple-${theme}`}
          aria-hidden="true"
          initial={{ scale: 0.45, opacity: 0.55 }}
          animate={{ scale: 1.65, opacity: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.44, ease: [0.16, 1, 0.3, 1] }}
          className="pointer-events-none absolute inset-0 rounded-full border border-zinc-400/70 dark:border-zinc-500/70"
        />
      </AnimatePresence>

      {/* Pure vector stroke SVG Sun / Crescent Moon */}
      <AnimatePresence mode="wait" initial={false}>
        {isDark ? (
          <motion.span
            key="moon-svg"
            initial={{ rotate: -85, scale: 0.4, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: 85, scale: 0.4, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 18 }}
            className="relative z-10 flex items-center justify-center"
          >
            <motion.svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              animate={{ y: [0, -0.8, 0], rotate: [-4, 4, -4] }}
              transition={{ duration: 4.4, repeat: Infinity, ease: 'easeInOut' }}
            >
              <motion.path
                d="M20.4 13.4A8.5 8.5 0 1 1 10.6 3.6a6.8 6.8 0 0 0 9.8 9.8Z"
                initial={{ pathLength: 0.4 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.38, ease: 'easeOut' }}
              />
              {/* Vector cross sparkle 1 */}
              <motion.path
                d="M17.5 3.2v3M16 4.7h3"
                style={{ transformOrigin: '17.5px 4.7px' }}
                animate={{ scale: [0.75, 1.15, 0.75], opacity: [0.45, 1, 0.45] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              />
              {/* Vector cross sparkle 2 */}
              <motion.path
                d="M20.2 8.2v1.8M19.3 9.1h1.8"
                style={{ transformOrigin: '20.2px 9.1px' }}
                animate={{ scale: [0.7, 1.2, 0.7], opacity: [0.35, 0.95, 0.35] }}
                transition={{ duration: 1.8, delay: 0.5, repeat: Infinity, ease: 'easeInOut' }}
              />
            </motion.svg>
          </motion.span>
        ) : (
          <motion.span
            key="sun-svg"
            initial={{ rotate: 85, scale: 0.4, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: -85, scale: 0.4, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 18 }}
            className="relative z-10 flex items-center justify-center"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <motion.circle
                cx="12"
                cy="12"
                r="4.2"
                style={{ transformOrigin: '12px 12px' }}
                animate={{ scale: [1, 1.1, 1] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
              />
              <motion.g
                style={{ transformOrigin: '12px 12px' }}
                animate={{ rotate: 360 }}
                transition={{ duration: 20, repeat: Infinity, ease: 'linear' }}
              >
                {SUN_RAYS.map((ray, idx) => (
                  <motion.line
                    key={idx}
                    x1={ray.x1}
                    y1={ray.y1}
                    x2={ray.x2}
                    y2={ray.y2}
                    animate={{ opacity: [0.6, 1, 0.6] }}
                    transition={{
                      duration: 2,
                      delay: idx * 0.14,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                  />
                ))}
              </motion.g>
            </svg>
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
