import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
  Plus,
  Search,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { PluginLogo } from './PluginLogo';
import type { OpenCodeCatalogPluginItem } from './ExtensionsSheet';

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
  const [selectedCategoryDropdown, setSelectedCategoryDropdown] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [catalog, setCatalog] = useState<OpenCodeCatalogPluginItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedPlugin, setSelectedPlugin] = useState<OpenCodeCatalogPluginItem | null>(null);
  const [configuringId, setConfiguringId] = useState<string | null>(null);
  const [configValues, setConfigValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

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

  const installedPlugins = useMemo(() => catalog.filter((p) => p.enabled || p.configured), [catalog]);
  const popularPlugins = useMemo(() => catalog.filter((p) => !p.enabled), [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((p) => {
      if (activeCategory === 'Aktif' && !p.enabled) return false;
      if (activeCategory !== 'All' && activeCategory !== 'Aktif' && p.category !== activeCategory) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);
    });
  }, [catalog, searchQuery, activeCategory]);

  const handleToggleInstall = async (plugin: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    setFeedback(null);
    const nextEnabled = !plugin.enabled;
    try {
      const res = await fetch('/api/opencode-ext/plugins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle',
          pluginId: plugin.id,
          enabled: nextEnabled,
        }),
      });
      if (res.ok) {
        setCatalog((prev) =>
          prev.map((p) => (p.id === plugin.id ? { ...p, enabled: nextEnabled, configured: nextEnabled ? true : p.configured } : p))
        );
        onUsePlugin?.(plugin.id, plugin.name);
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
      const res = await fetch('/api/opencode-ext/plugins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'configure',
          pluginId,
          config: configValues,
        }),
      });
      if (res.ok) {
        setCatalog((prev) =>
          prev.map((p) => (p.id === pluginId ? { ...p, configured: true, enabled: true } : p))
        );
        setConfiguringId(null);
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

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 30 }}
        className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100 overflow-hidden font-sans"
      >
        {/* Top Sticky Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-[#0B0F17]/80 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <h1 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
              Plugin
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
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
            </button>
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-center text-sm font-medium animate-fadeIn">
            {feedback}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6 pb-28">
          {/* Installed Row */}
          {installedPlugins.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                  Sudah Terinstal
                </span>
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                  {installedPlugins.length} aktif
                </span>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none">
                {installedPlugins.map((plugin) => (
                  <button
                    key={plugin.id}
                    type="button"
                    onClick={() => setSelectedPlugin(plugin)}
                    className="flex flex-col items-center gap-2 flex-shrink-0 group"
                  >
                    <div className="h-16 w-16 rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform overflow-hidden relative">
                      <PluginLogo id={plugin.id} className="h-9 w-9" />
                      <div className="absolute top-1 right-1 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-zinc-900" />
                    </div>
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 max-w-[64px] truncate">
                      {plugin.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-4 top-3.5 h-5 w-5 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari plugin (GitHub, Supabase, Firebase...)"
              className="w-full h-12 pl-12 pr-4 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white placeholder:text-zinc-400 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Catalog Sections */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                {activeCategory === 'All' ? 'Populer & Direkomendasikan' : `Kategori: ${activeCategory}`}
              </span>
              <span className="text-xs text-zinc-500">{filteredCatalog.length} plugin</span>
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-zinc-500">Memuat katalog plugin...</div>
            ) : filteredCatalog.length === 0 ? (
              <div className="py-12 text-center text-sm text-zinc-500">Tidak ada plugin ditemukan.</div>
            ) : (
              <div className="space-y-3">
                {filteredCatalog.map((plugin) => (
                  <div
                    key={plugin.id}
                    onClick={() => setSelectedPlugin(plugin)}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 hover:border-emerald-500/50 transition-all cursor-pointer group"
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
                            <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold px-1.5 py-0.5 rounded-full">
                              Terinstal
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {plugin.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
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
                        {plugin.enabled ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Plugin Detail Bottom Sheet / Modal */}
        {selectedPlugin && (
          <div className="absolute inset-0 z-50 bg-black/50 backdrop-blur-xs flex flex-col justify-end animate-fadeIn">
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 250 }}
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
                <button
                  type="button"
                  onClick={() => setSelectedPlugin(null)}
                  className="h-10 w-10 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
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
                          <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                            {field.label}
                          </label>
                          <input
                            type={field.secret ? 'password' : 'text'}
                            placeholder={field.placeholder}
                            defaultValue={field.maskedValue || field.value}
                            onChange={(e) =>
                              setConfigValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            className="w-full h-10 px-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white"
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => void handleSaveConfig(selectedPlugin.id)}
                        disabled={saving}
                        className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors flex items-center justify-center gap-2"
                      >
                        Simpan Kredensial Plugin
                      </button>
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
                <button
                  type="button"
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
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
