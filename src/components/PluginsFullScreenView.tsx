import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  LogIn,
  LogOut,
  Plus,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { MascotEmptyState } from './MascotEmptyState';
import { PluginLogo } from './PluginLogo';
import type { OpenCodeCatalogPluginItem } from './ExtensionsSheet';

const PLUGIN_CATEGORIES = [
  'All',
  'Aktif',
  'Design & Editing',
  'Backend & DB',
  'Code & Git',
  'Auth & Pay',
  'Infra & Deploy',
  'API & Testing',
] as const;

interface PluginsFullScreenViewProps {
  open: boolean;
  onClose: () => void;
  onUsePlugin?: (pluginId: string, pluginName: string) => void;
}

export function PluginsFullScreenView({
  open,
  onClose,
  onUsePlugin,
}: PluginsFullScreenViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [catalog, setCatalog] = useState<OpenCodeCatalogPluginItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedPlugin, setSelectedPlugin] = useState<OpenCodeCatalogPluginItem | null>(null);
  const [configValues, setConfigValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [oauthSetupHint, setOauthSetupHint] = useState<{
    pluginId: string;
    providerName: string;
    callbackUrl: string;
    requiredEnv: string[];
  } | null>(null);

  const fetchCatalog = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/opencode-ext/plugins');
      if (res.ok) {
        const data = await res.json();
        if (data.catalog) {
          setCatalog(data.catalog);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void fetchCatalog();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onMessage = async (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      const data = event.data as { type?: string; provider?: string; error?: string } | null;
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthSetupHint(null);
        setFeedback(`Akun ${data.provider || 'plugin'} berhasil login & terhubung!`);
        const res = await fetch('/api/opencode-ext/plugins');
        if (res.ok) {
          const updated = (await res.json()) as { catalog?: OpenCodeCatalogPluginItem[] };
          if (updated.catalog) {
            setCatalog(updated.catalog);
            setSelectedPlugin((curr) =>
              curr ? updated.catalog!.find((p) => p.id === curr.id) || curr : curr,
            );
          }
        }
        setTimeout(() => setFeedback(null), 3500);
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        setFeedback(data.error || 'Login OAuth gagal atau dibatalkan.');
        setTimeout(() => setFeedback(null), 3500);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [open]);

  const installedPlugins = useMemo(() => catalog.filter((p) => p.enabled || p.configured), [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((p) => {
      if (activeCategory === 'Aktif' && !p.enabled) return false;
      if (activeCategory !== 'All' && activeCategory !== 'Aktif' && p.category !== activeCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [catalog, searchQuery, activeCategory]);

  const openPluginDetail = (plugin: OpenCodeCatalogPluginItem) => {
    const initial: Record<string, string> = {};
    for (const f of plugin.configFields) {
      initial[f.key] = f.value || '';
    }
    setConfigValues(initial);
    setOauthSetupHint(null);
    setSelectedPlugin(plugin);
  };

  const handleToggleInstall = async (plugin: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    setFeedback(null);
    const nextEnabled = !plugin.enabled;
    try {
      const res = await fetch('/api/opencode-ext/plugins/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: plugin.id,
          enabled: nextEnabled,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugin?: OpenCodeCatalogPluginItem;
        catalog?: OpenCodeCatalogPluginItem[];
      };
      if (res.ok && data.ok) {
        if (data.catalog) {
          setCatalog(data.catalog);
        } else {
          setCatalog((prev) =>
            prev.map((p) => (p.id === plugin.id ? { ...p, enabled: nextEnabled } : p)),
          );
        }
        if (nextEnabled) {
          onUsePlugin?.(plugin.id, plugin.name);
        }
        setFeedback(nextEnabled ? `Plugin ${plugin.name} berhasil diinstal!` : `Plugin ${plugin.name} dinonaktifkan.`);
      } else {
        setFeedback('Gagal memperbarui status plugin.');
      }
    } catch {
      setFeedback('Terjadi kesalahan jaringan.');
    } finally {
      setSaving(false);
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  const handleSaveConfig = async (pluginId: string) => {
    setSaving(true);
    try {
      const res = await fetch('/api/opencode-ext/plugins/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: pluginId,
          enabled: true,
          config: configValues,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugin?: OpenCodeCatalogPluginItem;
        catalog?: OpenCodeCatalogPluginItem[];
      };
      if (res.ok && data.ok) {
        if (data.catalog) {
          setCatalog(data.catalog);
        }
        if (data.plugin) {
          setSelectedPlugin(data.plugin);
        }
        setFeedback('Konfigurasi & kredensial berhasil disimpan!');
      } else {
        setFeedback('Gagal menyimpan konfigurasi.');
      }
    } catch {
      setFeedback('Kesalahan jaringan.');
    } finally {
      setSaving(false);
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  const handleOAuthLogin = async (plugin: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    setOauthSetupHint(null);
    try {
      const params = new URLSearchParams({ origin: window.location.origin });
      const res = await fetch(`/api/oauth/${encodeURIComponent(plugin.id)}/url?${params.toString()}`);
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string;
        providerName?: string;
        callbackUrl?: string;
        requiredEnv?: string[];
        error?: string;
      };
      if (!res.ok) {
        setFeedback(data.error || 'Gagal menyiapkan login OAuth.');
        return;
      }
      if (!data.configured || !data.url) {
        setOauthSetupHint({
          pluginId: plugin.id,
          providerName: data.providerName || plugin.name,
          callbackUrl: data.callbackUrl || `${window.location.origin}/api/oauth/${plugin.id}/callback`,
          requiredEnv: data.requiredEnv || [],
        });
        return;
      }
      const popup = window.open(data.url, `oauth_${plugin.id}`, 'width=600,height=720');
      if (!popup) {
        setFeedback('Popup diblokir browser. Izinkan popup untuk login.');
      }
    } catch {
      setFeedback('Kesalahan jaringan saat memulai OAuth.');
    } finally {
      setSaving(false);
    }
  };

  const handleOAuthDisconnect = async (plugin: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/oauth/${encodeURIComponent(plugin.id)}/disconnect`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugin?: OpenCodeCatalogPluginItem;
        catalog?: OpenCodeCatalogPluginItem[];
      };
      if (res.ok && data.ok) {
        if (data.catalog) setCatalog(data.catalog);
        if (data.plugin) setSelectedPlugin(data.plugin);
        setFeedback(`Koneksi akun ${plugin.name} diputus.`);
      } else {
        setFeedback('Gagal memutuskan koneksi akun.');
      }
    } catch {
      setFeedback('Kesalahan jaringan.');
    } finally {
      setSaving(false);
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="plugins-fullscreen"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', stiffness: 360, damping: 34 }}
          className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100 overflow-hidden font-sans"
        >
          {/* Top Sticky Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-[#0B0F17]/80 backdrop-blur-md">
            <div className="flex items-center gap-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition-colors"
              >
                <ArrowLeft className="h-5 w-5" />
              </motion.button>
              <h1 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
                Plugin
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  if (navigator.share) {
                    navigator.share({ title: 'Horus Plugins', url: window.location.href }).catch(() => {});
                  } else {
                    navigator.clipboard.writeText(window.location.href);
                    setFeedback('Tautan disalin ke clipboard!');
                    setTimeout(() => setFeedback(null), 2500);
                  }
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition-colors"
              >
                <Share2 className="h-5 w-5" />
              </motion.button>
            </div>
          </div>

          {/* Feedback Banner */}
          <AnimatePresence>
            {feedback && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden bg-emerald-600 text-white"
              >
                <div className="px-4 py-2 text-center text-sm font-medium">
                  {feedback}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6 pb-28">
            {/* Installed Row */}
            <AnimatePresence initial={false}>
              {installedPlugins.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                      Sudah Terinstal
                    </span>
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                      {installedPlugins.length} aktif
                    </span>
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none">
                    {installedPlugins.map((plugin, idx) => (
                      <motion.button
                        key={plugin.id}
                        type="button"
                        initial={{ opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: Math.min(idx * 0.03, 0.18), type: 'spring', stiffness: 420, damping: 28 }}
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.94 }}
                        onClick={() => openPluginDetail(plugin)}
                        className="flex flex-col items-center gap-2 flex-shrink-0 group"
                      >
                        <div className="h-16 w-16 rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform overflow-hidden relative">
                          <PluginLogo id={plugin.id} className="h-9 w-9" />
                          <div className="absolute top-1 right-1 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-zinc-900" />
                        </div>
                        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 max-w-[64px] truncate">
                          {plugin.name}
                        </span>
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Search Bar & Category Chips */}
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="absolute left-4 top-3.5 h-5 w-5 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari plugin (Figma, Canva, CapCut, GitHub, Supabase...)"
                  className="w-full h-12 pl-12 pr-4 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white placeholder:text-zinc-400 text-sm transition-shadow focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {PLUGIN_CATEGORIES.map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <motion.button
                      key={cat}
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setActiveCategory(cat)}
                      className={`relative min-h-[34px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'text-white dark:text-zinc-900'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border border-zinc-200/80 dark:border-zinc-800'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="plugins-fs-category-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                        />
                      )}
                      <span className="relative z-10">{cat === 'All' ? 'Semua' : cat}</span>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Catalog Sections */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                  {activeCategory === 'All' ? 'Populer & Direkomendasikan' : `Kategori: ${activeCategory}`}
                </span>
                <span className="text-xs text-zinc-500 tabular-nums">{filteredCatalog.length} plugin</span>
              </div>

              {loading ? (
                <div className="py-12 text-center text-sm text-zinc-500">Memuat katalog plugin...</div>
              ) : filteredCatalog.length === 0 ? (
                <MascotEmptyState
                  variant="search"
                  title="Plugin-nya nggak ketemu nih.."
                  subtitle="Coba cari kata kunci lain ya."
                />
              ) : (
                <div className="space-y-3">
                  {filteredCatalog.map((plugin, idx) => (
                    <motion.div
                      key={plugin.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        delay: Math.min(idx * 0.025, 0.2),
                        duration: 0.2,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.99 }}
                      onClick={() => openPluginDetail(plugin)}
                      className="flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 hover:border-emerald-500/50 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-12 w-12 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center flex-shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                          <PluginLogo id={plugin.id} className="h-7 w-7" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-zinc-900 dark:text-white truncate">
                              {plugin.name}
                            </span>
                            {plugin.enabled && (
                              <motion.span
                                initial={{ scale: 0.8, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                className="text-[10px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold px-1.5 py-0.5 rounded-full"
                              >
                                Terinstal
                              </motion.span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {plugin.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleInstall(plugin);
                          }}
                          disabled={saving}
                          className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors ${
                            plugin.enabled
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-emerald-500 hover:text-white'
                          }`}
                          title={plugin.enabled ? 'Kelola / Nonaktifkan' : 'Instal Plugin'}
                        >
                          <AnimatePresence mode="wait" initial={false}>
                            <motion.span
                              key={plugin.enabled ? 'chk' : 'pls'}
                              initial={{ scale: 0.5, rotate: -45, opacity: 0 }}
                              animate={{ scale: 1, rotate: 0, opacity: 1 }}
                              exit={{ scale: 0.5, rotate: 45, opacity: 0 }}
                              transition={{ duration: 0.14 }}
                              className="inline-flex"
                            >
                              {plugin.enabled ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                            </motion.span>
                          </AnimatePresence>
                        </motion.button>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Plugin Detail Bottom Sheet / Modal */}
          <AnimatePresence>
            {selectedPlugin && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setSelectedPlugin(null)}
                className="absolute inset-0 z-50 bg-black/50 backdrop-blur-xs flex flex-col justify-end"
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 32, stiffness: 360 }}
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-[90dvh] w-full bg-white dark:bg-[#0B0F17] rounded-t-3xl border-t border-zinc-200 dark:border-zinc-800 flex flex-col overflow-hidden shadow-2xl"
                >
                  {/* Modal Header */}
                  <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                        <PluginLogo id={selectedPlugin.id} className="h-7 w-7" />
                      </div>
                      <div>
                        <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                          {selectedPlugin.name}
                        </h2>
                        <span className="text-xs text-zinc-500">{selectedPlugin.category}</span>
                      </div>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={() => setSelectedPlugin(null)}
                      className="h-10 w-10 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 transition-colors"
                    >
                      <X className="h-5 w-5" />
                    </motion.button>
                  </div>

                  {/* Modal Scrollable Body */}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-white mb-1">Deskripsi</h3>
                      <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                        {selectedPlugin.description}
                      </p>
                    </div>

                    {/* Example prompts / skills */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">Contoh Penggunaan Agent</h3>
                      <div className="space-y-2">
                        <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 flex items-start justify-between gap-3">
                          <p className="text-xs text-blue-900 dark:text-blue-200 font-medium">
                            @{selectedPlugin.name} Hubungkan ke backend & buatkan endpoint migrasi data otomatis dengan skema terbaru.
                          </p>
                          <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                        </div>
                      </div>
                    </div>

                    {/* OAuth Account Login if supported */}
                    {selectedPlugin.oauthSupported && (
                      <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                        <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3.5">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                              {selectedPlugin.oauthConnected
                                ? `Terhubung ke ${selectedPlugin.name}`
                                : `Login Resmi ${selectedPlugin.name}`}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                              {selectedPlugin.oauthConnected
                                ? selectedPlugin.oauthAccount || 'Sesi aktif'
                                : `Hubungkan akun ${selectedPlugin.name} via popup OAuth resmi.`}
                            </p>
                          </div>
                          {selectedPlugin.oauthConnected ? (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.95 }}
                              disabled={saving}
                              onClick={() => void handleOAuthDisconnect(selectedPlugin)}
                              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 text-xs font-semibold text-red-600 dark:text-red-300"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              <span>Putuskan</span>
                            </motion.button>
                          ) : (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.95 }}
                              disabled={saving}
                              onClick={() => void handleOAuthLogin(selectedPlugin)}
                              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900"
                            >
                              <LogIn className="h-3.5 w-3.5" />
                              <span>Login {selectedPlugin.name}</span>
                            </motion.button>
                          )}
                        </div>

                        <AnimatePresence>
                          {oauthSetupHint?.pluginId === selectedPlugin.id && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                                <p className="font-semibold">
                                  Tambahkan Secrets {oauthSetupHint.requiredEnv.join(' & ')} dan daftarkan Callback URL ini:
                                </p>
                                <div className="flex items-center gap-2">
                                  <code className="flex-1 truncate rounded-lg bg-white/80 dark:bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px]">
                                    {oauthSetupHint.callbackUrl}
                                  </code>
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.95 }}
                                    onClick={() => {
                                      void navigator.clipboard.writeText(oauthSetupHint.callbackUrl);
                                      setFeedback('Callback URL disalin!');
                                      setTimeout(() => setFeedback(null), 2000);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-2.5 py-1.5 text-[11px] font-medium"
                                  >
                                    <Copy className="h-3 w-3" />
                                    Salin
                                  </motion.button>
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}

                    {/* Config fields if any */}
                    {selectedPlugin.configFields && selectedPlugin.configFields.length > 0 && (
                      <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center justify-between">
                          <span>Kredensial & Konfigurasi</span>
                          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-normal">Tersimpan aman</span>
                        </h3>
                        <div className="space-y-3">
                          {selectedPlugin.configFields.map((field) => (
                            <div key={field.key} className="space-y-1">
                              <label className="flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300">
                                <span>{field.label}</span>
                                {field.hasValue && (
                                  <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                                    Tersimpan ({field.maskedValue})
                                  </span>
                                )}
                              </label>
                              <input
                                type={field.secret ? 'password' : 'text'}
                                placeholder={
                                  field.hasValue && field.secret
                                    ? `Isi baru untuk ganti (${field.maskedValue})`
                                    : field.placeholder
                                }
                                value={configValues[field.key] ?? ''}
                                onChange={(e) =>
                                  setConfigValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                                className="w-full h-10 px-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white"
                              />
                            </div>
                          ))}
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.98 }}
                            onClick={() => void handleSaveConfig(selectedPlugin.id)}
                            disabled={saving}
                            className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors flex items-center justify-center gap-2"
                          >
                            Simpan Kredensial Plugin
                          </motion.button>
                        </div>
                      </div>
                    )}

                    {/* Meta details */}
                    <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                      <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800/50">
                        <span>Pengembang</span>
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">Horus Cloud Ecosystem</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800/50">
                        <span>Situs web</span>
                        <a href={selectedPlugin.docsUrl} target="_blank" rel="noreferrer" className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1 hover:underline">
                          <span>{selectedPlugin.docsUrl || 'www.opencode.dev'}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800/50">
                        <span>Versi</span>
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">1.19.6</span>
                      </div>
                    </div>
                  </div>

                  {/* Sticky Bottom CTA */}
                  <div className="p-4 bg-white dark:bg-[#0B0F17] border-t border-zinc-200 dark:border-zinc-800">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => {
                        void handleToggleInstall(selectedPlugin);
                        setSelectedPlugin(null);
                      }}
                      className={`w-full h-12 rounded-2xl font-display font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-lg ${
                        selectedPlugin.enabled
                          ? 'bg-red-600 hover:bg-red-700 text-white'
                          : 'bg-black dark:bg-white text-white dark:text-black hover:opacity-90'
                      }`}
                    >
                      {selectedPlugin.enabled ? 'Copot / Nonaktifkan Plugin' : 'Instal plugin'}
                    </motion.button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
