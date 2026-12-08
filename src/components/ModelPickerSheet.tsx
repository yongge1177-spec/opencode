import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Cpu, Search, X } from 'lucide-react';
import type { ModelOption } from '../lib/opencode';
import { BrandLogo, getBrandMeta, type BrandId } from './BrandLogo';

interface ModelPickerSheetProps {
  open: boolean;
  onClose: () => void;
  models: ModelOption[];
  selectedModel: string;
  onSelectModel: (modelValue: string) => void;
  onOpenProviders: () => void;
}

export function ModelPickerSheet({
  open,
  onClose,
  models,
  selectedModel,
  onSelectModel,
  onOpenProviders,
}: ModelPickerSheetProps) {
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<string>('all');

  useEffect(() => {
    if (!open) {
      setSearch('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filterChips = useMemo(() => {
    const brandMap = new Map<BrandId, { key: string; label: string; brand: BrandId; count: number }>();
    for (const m of models) {
      const existing = brandMap.get(m.brand);
      if (existing) {
        existing.count += 1;
      } else {
        brandMap.set(m.brand, {
          key: `brand:${m.brand}`,
          label: getBrandMeta(m.brand).label,
          brand: m.brand,
          count: 1,
        });
      }
    }
    return Array.from(brandMap.values()).sort((a, b) => b.count - a.count);
  }, [models]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (activeFilter.startsWith('brand:')) {
        const targetBrand = activeFilter.slice(6);
        if (m.brand !== targetBrand) return false;
      }
      if (!q) return true;
      const brandLabel = getBrandMeta(m.brand).label.toLowerCase();
      return (
        m.modelName.toLowerCase().includes(q) ||
        m.modelID.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        brandLabel.includes(q)
      );
    });
  }, [models, activeFilter, search]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pilih Model AI"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.96 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="relative z-10 flex max-h-[85dvh] md:max-h-[78dvh] w-full md:max-w-lg flex-col rounded-t-3xl md:rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden"
          >
            {/* Mobile grab handle */}
            <div className="flex justify-center pt-2.5 pb-1 md:hidden">
              <span className="h-1.5 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-4 pt-2.5 pb-2">
              <div>
                <h2 className="font-display text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Pilih Model AI
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {models.length} model tersedia dari provider aktif
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup pilihan model"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 active:scale-95 transition-transform"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Search Input */}
            <div className="px-4 pb-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari Claude, GPT, Gemini, DeepSeek, Grok..."
                  className="h-11 w-full rounded-2xl bg-[#F4F4F5] dark:bg-zinc-900 pl-10 pr-9 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-300 dark:focus:ring-zinc-700"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Brand Filter Tabs */}
            {filterChips.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-4 pb-2.5 border-b border-zinc-100 dark:border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => setActiveFilter('all')}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    activeFilter === 'all'
                      ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                      : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  Semua
                </button>
                {filterChips.map((chip) => {
                  const active = activeFilter === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setActiveFilter(chip.key)}
                      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                          : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <BrandLogo brand={chip.brand} className="h-3.5 w-3.5 shrink-0" />
                      <span>{chip.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Model List */}
            <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-1">
              {filteredModels.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-400">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    {models.length === 0
                      ? 'Belum ada model aktif'
                      : 'Model tidak ditemukan'}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {models.length === 0
                      ? 'Hubungkan OpenCode Console, GitHub Copilot, atau API Key di menu Providers.'
                      : 'Coba kata kunci lain atau pilih filter Semua.'}
                  </p>
                </div>
              ) : (
                filteredModels.map((opt) => {
                  const val = `${opt.providerID}/${opt.modelID}`;
                  const isSelected = val === selectedModel;
                  const brandMeta = getBrandMeta(opt.brand);

                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        onSelectModel(val);
                        onClose();
                      }}
                      className={`flex min-h-[58px] w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors active:scale-[0.99] ${
                        isSelected
                          ? 'bg-[#F0F0F2] dark:bg-zinc-800/90'
                          : 'hover:bg-[#F7F7F8] dark:hover:bg-zinc-900/70'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100">
                          <BrandLogo brand={opt.brand} className="h-5 w-5" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14.5px] font-medium text-zinc-900 dark:text-zinc-100">
                            {opt.modelName}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            <span>{brandMeta.label}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 truncate">
                              <BrandLogo brand={opt.providerBrand} className="h-3 w-3 shrink-0" />
                              <span className="truncate">{opt.providerName}</span>
                            </span>
                            {opt.isFree && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                  Free
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {isSelected && (
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900">
                          <Check className="h-4 w-4" />
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer Action */}
            <div className="border-t border-zinc-100 dark:border-zinc-800/80 px-4 py-3 pb-safe bg-white dark:bg-[#0B0F17]">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProviders();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-xs font-semibold text-zinc-800 dark:text-zinc-200 active:scale-[0.98] transition-transform"
              >
                <Cpu className="h-4 w-4" />
                <span>Kelola Provider & Login Akun</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
