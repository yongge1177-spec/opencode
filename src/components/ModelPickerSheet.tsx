import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Cpu, LogOut, Search, Sparkles, User as UserIcon, X } from 'lucide-react';
import type { User } from 'firebase/auth';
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
  googleUser?: User | null;
  onGoogleLogin?: () => void;
  onGoogleLogout?: () => void;
  googleAuthLoading?: boolean;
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
  googleUser,
  onGoogleLogin,
  onGoogleLogout,
  googleAuthLoading = false,
}: ModelPickerSheetProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'horus' | 'direct'>('all');

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setActiveTab('all');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredHorusModels = useMemo(() => {
    if (hideHorusTiers) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return HORUS_MODELS;
    return HORUS_MODELS.filter(
      (m) => m.name.toLowerCase().includes(q) || m.subtitle.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
  }, [hideHorusTiers, searchQuery]);

  const filteredDirectModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...modelOptions].sort((a, b) => {
      const aPollinations = a.providerID === 'pollinations' ? 0 : 1;
      const bPollinations = b.providerID === 'pollinations' ? 0 : 1;
      if (aPollinations !== bPollinations) return aPollinations - bPollinations;
      if (a.providerID !== b.providerID) return a.providerName.localeCompare(b.providerName);
      if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
      return a.modelName.localeCompare(b.modelName);
    });

    return sorted.filter((m) => {
      if (!q) return true;
      return (
        m.modelName.toLowerCase().includes(q) ||
        m.modelID.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        m.providerID.toLowerCase().includes(q)
      );
    });
  }, [modelOptions, searchQuery]);

  const displayName = googleUser?.displayName || googleUser?.email?.split('@')[0] || '';
  const photoUrl = googleUser?.photoURL;

  return (
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 z-[60] flex items-end md:items-center justify-center md:p-4 ${
            forceDark ? 'dark' : ''
          }`}
          role="dialog"
          aria-modal="true"
          aria-label="Pilih Model AI"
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
                    {hideHorusTiers ? 'Pilih Model AI' : 'Pilih Model'}
                  </span>
                  {!hideHorusTiers && <HorusTitleImage size="sm" />}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {hideHorusTiers
                    ? 'Model AI langsung untuk pembuatan 3D realtime'
                    : 'Pilih router cerdas Horus atau model langsung'}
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

            {/* Google Account Widget inside Provider Picker */}
            {onGoogleLogin && onGoogleLogout && (
              <div className="px-3.5 pt-3">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
                  {googleUser ? (
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={displayName}
                          className="h-8 w-8 rounded-full object-cover ring-1 ring-blue-500/40 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white font-bold text-xs shrink-0">
                          {displayName.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate text-zinc-900 dark:text-white">
                          {displayName}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {googleUser.email}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onGoogleLogout}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 transition-colors"
                      >
                        <LogOut className="h-3 w-3" />
                        <span>Keluar</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 w-full">
                      <div className="flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                          <UserIcon className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                            Akun Cloud &amp; Sync
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Login Google untuk simpan data
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={googleAuthLoading}
                        onClick={onGoogleLogin}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
                      >
                        {googleAuthLoading ? (
                          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                          <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24">
                            <path
                              fill="#4285F4"
                              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.27-2.09 3.665-5.17 3.665-9.12z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.13C3.26 21.36 7.33 24 12 24z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.13z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.13c.95-2.83 3.6-4.96 6.72-4.96z"
                            />
                          </svg>
                        )}
                        <span>Login Google</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Filter Tabs & Search Bar */}
            <div className="px-3.5 pt-3 pb-2 space-y-2 border-b border-zinc-100 dark:border-zinc-800/80">
              {!hideHorusTiers && modelOptions.length > 0 && (
                <div className="flex items-center gap-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800/60 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('all')}
                    className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === 'all'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('horus')}
                    className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === 'horus'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    Router Horus ({filteredHorusModels.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('direct')}
                    className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === 'direct'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    Akun &amp; API ({filteredDirectModels.length})
                  </button>
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari model (mis. Horus Auto, Qwen, Claude, GPT)..."
                  className="h-9 w-full rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 pl-8 pr-3 text-xs placeholder:text-zinc-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Scrollable Unified Models List */}
            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
              {/* Horus Tiers Section */}
              {!hideHorusTiers && (activeTab === 'all' || activeTab === 'horus') && filteredHorusModels.length > 0 && (
                <div className="space-y-2">
                  {activeTab === 'all' && (
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Router Cerdas Horus
                      </span>
                    </div>
                  )}
                  <div className="space-y-2">
                    {filteredHorusModels.map((spec, idx) => {
                      const isSelected = selectedModel === spec.id;

                      return (
                        <motion.button
                          key={spec.id}
                          type="button"
                          initial={{ opacity: 0, y: 12, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{
                            delay: Math.min(idx * 0.03, 0.2),
                            type: 'spring',
                            stiffness: 360,
                            damping: 24,
                          }}
                          whileHover={{ scale: 1.012, y: -1 }}
                          whileTap={{ scale: 0.975 }}
                          onClick={() => {
                            onSelectModel(spec.id);
                            onClose();
                          }}
                          className={`group relative flex min-h-[56px] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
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
                                className="text-[13.5px] font-semibold text-zinc-950 dark:text-white"
                              />
                              <AnimatePresence>
                                {isSelected && (
                                  <motion.span
                                    initial={{ scale: 0.25, rotate: -40, opacity: 0 }}
                                    animate={{ scale: 1, rotate: 0, opacity: 1 }}
                                    exit={{ scale: 0.25, rotate: 40, opacity: 0 }}
                                    transition={{ type: 'spring', stiffness: 480, damping: 20 }}
                                    className="flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                                  >
                                    <Check className="h-3 w-3" />
                                  </motion.span>
                                )}
                              </AnimatePresence>
                            </div>

                            <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                              {spec.subtitle}
                            </p>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Direct / Connected Models Section */}
              {(activeTab === 'all' || activeTab === 'direct') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Model Langsung / Akun ({filteredDirectModels.length})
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
                        Kelola Provider
                      </button>
                    )}
                  </div>

                  {filteredDirectModels.length === 0 ? (
                    <p className="py-4 text-center text-xs text-zinc-400">
                      Tidak ada model yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {filteredDirectModels.map((opt, idx) => {
                        const key = `${opt.providerID}/${opt.modelID}`;
                        const isSelected = selectedModel === key;
                        const isLuna = opt.providerID === 'pollinations' && opt.modelID === 'openai-fast';
                        const isQwenLocal = opt.providerID === 'local';

                        return (
                          <motion.button
                            key={key}
                            type="button"
                            initial={{ opacity: 0, y: 12, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{
                              delay: Math.min(idx * 0.02, 0.2),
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
                                : isLuna || isQwenLocal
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
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
