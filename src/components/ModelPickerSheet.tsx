import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Cpu, Search, X } from 'lucide-react';
import { HORUS_MODELS } from '../lib/horusRouter';
import type { ModelOption } from '../lib/opencode';
import { BrandLogo } from './BrandLogo';
import { HorusModelWordmark } from './HorusModelAvatar';
import { HorusTitleImage } from './HorusTitleImage';

interface ModelPickerSheetProps {
  open: boolean;
  onClose: () => void;
  selectedModel: string;
  onSelectModel: (modelValue: string) => void;
  modelOptions?: ModelOption[];
  onOpenProviders?: () => void;
  forceDark?: boolean;
  hideHorusTiers?: boolean;
}

export function ModelPickerSheet({
  open,
  onClose,
  selectedModel,
  onSelectModel,
  modelOptions = [],
  onOpenProviders,
  forceDark = false,
  hideHorusTiers = false,
}: ModelPickerSheetProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeProviderFilter, setActiveProviderFilter] = useState<string>('all');

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setActiveProviderFilter('all');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const connectedProviders = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; brand: ModelOption['brand'] }>();
    for (const m of modelOptions) {
      const existing = map.get(m.providerID);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(m.providerID, {
          id: m.providerID,
          name: m.providerName,
          count: 1,
          brand: m.providerBrand,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.id === 'pollinations') return -1;
      if (b.id === 'pollinations') return 1;
      if (a.id !== 'opencode' && b.id === 'opencode') return -1;
      if (a.id === 'opencode' && b.id !== 'opencode') return 1;
      return a.name.localeCompare(b.name);
    });
  }, [modelOptions]);

  const directModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...modelOptions].sort((a, b) => {
      const aPollinations = a.providerID === 'pollinations' ? 0 : 1;
      const bPollinations = b.providerID === 'pollinations' ? 0 : 1;
      if (aPollinations !== bPollinations) return aPollinations - bPollinations;
      const aExternalAccount = a.providerID !== 'opencode' ? 0 : 1;
      const bExternalAccount = b.providerID !== 'opencode' ? 0 : 1;
      if (aExternalAccount !== bExternalAccount) return aExternalAccount - bExternalAccount;
      if (a.providerID !== b.providerID) return a.providerName.localeCompare(b.providerName);
      if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
      return a.modelName.localeCompare(b.modelName);
    });

    return sorted.filter((m) => {
      if (activeProviderFilter !== 'all' && m.providerID !== activeProviderFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.modelName.toLowerCase().includes(q) ||
        m.modelID.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        m.providerID.toLowerCase().includes(q)
      );
    });
  }, [modelOptions, searchQuery, activeProviderFilter]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 z-[60] flex items-end md:items-center justify-center md:p-4 ${
            forceDark ? 'dark' : ''
          }`}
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
            className="relative z-10 flex max-h-[85dvh] w-full md:max-w-md flex-col rounded-t-3xl md:rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white/95 dark:bg-[#0D121D]/95 backdrop-blur-xl text-zinc-900 dark:text-zinc-100 shadow-[0_-12px_45px_rgba(0,0,0,0.14)] dark:shadow-[0_-14px_55px_rgba(0,0,0,0.55)] overflow-hidden pb-safe"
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
                  <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {hideHorusTiers ? 'Pilih Model AI' : 'Model'}
                  </span>
                  {!hideHorusTiers && <HorusTitleImage size="sm" />}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {hideHorusTiers
                    ? 'Model AI langsung untuk pembuatan 3D realtime'
                    : 'Pilih router otomatis atau semua model terhubung'}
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

            {/* Scrollable Models List */}
            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
              {/* Smart Horus Tiers (hidden in 3D Lab when hideHorusTiers=true) */}
              {!hideHorusTiers && (
              <div className="space-y-2.5">
                {HORUS_MODELS.map((spec, idx) => {
                  const isSelected = selectedModel === spec.id;

                  return (
                    <motion.button
                      key={spec.id}
                      type="button"
                      initial={{ opacity: 0, y: 18, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        delay: 0.04 + idx * 0.04,
                        type: 'spring',
                        stiffness: 340,
                        damping: 22,
                      }}
                      whileHover={{ scale: 1.015, y: -1 }}
                      whileTap={{ scale: 0.965 }}
                      onClick={() => {
                        onSelectModel(spec.id);
                        onClose();
                      }}
                      className={`group relative flex min-h-[60px] w-full items-center gap-3 rounded-2xl border px-4 py-2.5 text-left transition-colors ${
                        isSelected
                          ? `${spec.activeBorderClass} ${spec.activeBgClass}`
                          : 'border-zinc-200/75 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-zinc-900/55 hover:bg-zinc-100/80 dark:hover:bg-zinc-900'
                      }`}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId={forceDark ? 'horus-sheet-active-outline-lab' : 'horus-sheet-active-outline'}
                          transition={{ type: 'spring', stiffness: 400, damping: 26 }}
                          className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-black/5 dark:ring-white/10"
                        />
                      )}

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
              )}

              {/* ALL Direct Connected Models (GPT-6 Luna Free + Every Logged-in OAuth & API Key Model) */}
              {modelOptions.length > 0 && (
                <div className={`${hideHorusTiers ? '' : 'pt-1 border-t border-zinc-100 dark:border-zinc-800/80'} space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2 px-1 pt-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Semua Model Akun &amp; API Key ({directModels.length}/{modelOptions.length})
                    </span>
                    {onOpenProviders && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenProviders();
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:underline"
                      >
                        <Cpu className="h-3 w-3" />
                        Login Akun
                      </button>
                    )}
                  </div>

                  {/* Provider filter chips when multiple providers are connected */}
                  {connectedProviders.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={() => setActiveProviderFilter('all')}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          activeProviderFilter === 'all'
                            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        Semua ({modelOptions.length})
                      </button>
                      {connectedProviders.map((prov) => {
                        const active = activeProviderFilter === prov.id;
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            onClick={() => setActiveProviderFilter(prov.id)}
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              active
                                ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            <BrandLogo brand={prov.brand} className="h-3 w-3" />
                            <span>{prov.name}</span>
                            <span className="opacity-70">({prov.count})</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {modelOptions.length > 6 && (
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari model (mis. GPT-6 Luna, Claude, Grok)..."
                        className="h-9 w-full rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 pl-8 pr-3 text-xs placeholder:text-zinc-400 focus:outline-none"
                      />
                    </div>
                  )}

                  {directModels.length === 0 ? (
                    <p className="py-4 text-center text-xs text-zinc-400">
                      Tidak ada model yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {directModels.map((opt, idx) => {
                        const key = `${opt.providerID}/${opt.modelID}`;
                        const isSelected = selectedModel === key;
                        const isLuna = opt.providerID === 'pollinations' && opt.modelID === 'openai-fast';

                        return (
                          <motion.button
                            key={key}
                            type="button"
                            initial={{ opacity: 0, y: 12, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{
                              delay: Math.min(idx * 0.025, 0.25),
                              type: 'spring',
                              stiffness: 360,
                              damping: 24,
                            }}
                            whileHover={{ scale: 1.012, y: -1 }}
                            whileTap={{ scale: 0.975 }}
                            onClick={() => {
                              onSelectModel(key);
                              onClose();
                            }}
                            className={`flex min-h-[56px] w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors ${
                              isSelected
                                ? 'border-sky-500/60 dark:border-sky-400/60 bg-sky-50/70 dark:bg-sky-950/30 shadow-xs'
                                : isLuna
                                  ? 'border-emerald-200/90 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/35'
                                  : 'border-zinc-200/70 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-900/45 hover:bg-zinc-100/70 dark:hover:bg-zinc-900'
                            }`}
                          >
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
                              <BrandLogo brand={opt.brand} className="h-4.5 w-4.5" />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                                  {opt.modelName}
                                </span>
                                {opt.isFree && (
                                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    Gratis
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                {opt.providerName}
                                {isLuna ? ' · Tanpa API Key' : ''}
                              </p>
                            </div>

                            <AnimatePresence>
                              {isSelected && (
                                <motion.span
                                  initial={{ scale: 0.3, rotate: -35, opacity: 0 }}
                                  animate={{ scale: 1, rotate: 0, opacity: 1 }}
                                  exit={{ scale: 0.3, opacity: 0 }}
                                  transition={{ type: 'spring', stiffness: 460, damping: 20 }}
                                  className="flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                                >
                                  <Check className="h-3 w-3" />
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </motion.button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {hideHorusTiers && modelOptions.length === 0 && (
                <div className="rounded-2xl border border-zinc-200/70 dark:border-zinc-800/80 bg-zinc-50 dark:bg-zinc-900/50 p-5 text-center space-y-2">
                  <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    Belum ada model AI yang terhubung.
                  </p>
                  {onOpenProviders && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenProviders();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 py-1.5 text-xs font-semibold text-white dark:text-zinc-900"
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      Hubungkan Provider
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
