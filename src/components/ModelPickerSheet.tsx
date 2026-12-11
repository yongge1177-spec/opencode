import { useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, X } from 'lucide-react';
import { HORUS_MODELS } from '../lib/horusRouter';
import { HorusModelAvatar, HorusModelWordmark } from './HorusModelAvatar';
import { HorusTitleImage } from './HorusTitleImage';

interface ModelPickerSheetProps {
  open: boolean;
  onClose: () => void;
  selectedModel: string;
  onSelectModel: (modelValue: string) => void;
}

export function ModelPickerSheet({
  open,
  onClose,
  selectedModel,
  onSelectModel,
}: ModelPickerSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pilih Model Horus"
        >
          {/* Smooth Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-[3px]"
          />

          {/* Bottom-Up Elastic Sheet */}
          <motion.div
            initial={{ y: '100%', scale: 0.96, opacity: 0.6 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: '100%', scale: 0.97, opacity: 0.4 }}
            transition={{ type: 'spring', stiffness: 320, damping: 25, mass: 0.85 }}
            className="relative z-10 flex w-full md:max-w-md flex-col rounded-t-3xl md:rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white/95 dark:bg-[#0D121D]/95 backdrop-blur-xl text-zinc-900 dark:text-zinc-100 shadow-[0_-12px_45px_rgba(0,0,0,0.14)] dark:shadow-[0_-14px_55px_rgba(0,0,0,0.55)] overflow-hidden pb-safe"
          >
            {/* Mobile Grab Handle */}
            <div className="flex justify-center pt-2.5 pb-1 md:hidden">
              <motion.span
                initial={{ width: 28, opacity: 0.4 }}
                animate={{ width: 42, opacity: 1 }}
                transition={{ delay: 0.1, type: 'spring', stiffness: 300, damping: 20 }}
                className="h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700"
              />
            </div>

            {/* Clean Minimal Header */}
            <div className="flex items-center justify-between px-4 pt-2.5 pb-2.5 border-b border-zinc-100 dark:border-zinc-800/80">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Model</span>
                  <HorusTitleImage size="sm" />
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  Pilih model sesuai kebutuhanmu
                </p>
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.06, rotate: 90 }}
                whileTap={{ scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                onClick={onClose}
                aria-label="Tutup pilihan model"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-800/90 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="h-4.5 w-4.5" />
              </motion.button>
            </div>

            {/* 3 Visible Horus Models + Smooth Scroll for 4th */}
            <div className="max-h-[260px] overflow-y-auto px-3.5 py-3 space-y-2.5">
              {HORUS_MODELS.map((spec, idx) => {
                const isSelected = selectedModel === spec.id;

                return (
                  <motion.button
                    key={spec.id}
                    type="button"
                    initial={{ opacity: 0, y: 24, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      delay: 0.05 + idx * 0.055,
                      type: 'spring',
                      stiffness: 340,
                      damping: 21,
                    }}
                    whileHover={{ scale: 1.018, y: -2 }}
                    whileTap={{ scale: 0.965 }}
                    onClick={() => {
                      onSelectModel(spec.id);
                      onClose();
                    }}
                    className={`group relative flex min-h-[74px] w-full items-center gap-3.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? `${spec.activeBorderClass} ${spec.activeBgClass}`
                        : 'border-zinc-200/75 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-zinc-900/55 hover:bg-zinc-100/80 dark:hover:bg-zinc-900'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="horus-sheet-active-outline"
                        transition={{ type: 'spring', stiffness: 400, damping: 26 }}
                        className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-black/5 dark:ring-white/10"
                      />
                    )}

                    <HorusModelAvatar
                      modelId={spec.id}
                      size="md"
                      active={isSelected}
                      interactive
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <HorusModelWordmark
                          name={spec.name}
                          modelId={spec.id}
                          className="text-[14.5px] text-zinc-950 dark:text-white"
                        />
                        <AnimatePresence>
                          {isSelected && (
                            <motion.span
                              initial={{ scale: 0.25, rotate: -40, opacity: 0 }}
                              animate={{ scale: 1, rotate: 0, opacity: 1 }}
                              exit={{ scale: 0.25, rotate: 40, opacity: 0 }}
                              transition={{ type: 'spring', stiffness: 480, damping: 20 }}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </div>

                      <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {spec.subtitle}
                      </p>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
