import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Gamepad2,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search,
  Shuffle,
  Square,
  X,
} from 'lucide-react';

type McAddonCategory = 'random' | 'mod' | 'resourcepack' | 'shader' | 'datapack';
type AddonSourceMode = 'modrinth' | 'channel';

interface WaChannelLite {
  jid: string;
  name: string;
  subscribersCount: number;
  role: 'OWNER' | 'ADMIN';
}

interface FollowedChannelLite {
  jid: string;
  name: string;
  description: string;
  inviteUrl?: string;
  subscribersCount: number;
  verified: boolean;
  role: string;
}

interface McAddonItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  edition: 'Java Edition' | 'Bedrock Edition';
  kindLabel: string;
  projectType: string;
  mcVersions: string;
  fileName: string;
  fileSizeBytes: number;
  sizeLabel: string;
  downloadUrl: string;
  directUrl: string;
  projectUrl: string;
  imageUrl: string | null;
  imageData?: { dataBase64: string; mimeType: string; name?: string };
  linkSource: 'mediafire' | 'modrinth' | 'channel';
  sourceChannel?: string;
  author: string;
  downloads: number;
}

interface McAddonJobResult {
  id: string;
  title: string;
  edition: string;
  sizeLabel: string;
  mcVersions: string;
  linkSource: 'mediafire' | 'modrinth' | 'channel';
  downloadUrl: string;
  ok: boolean;
  error?: string;
  sentAt: string;
}

interface McAddonJobState {
  running: boolean;
  stopRequested: boolean;
  total: number;
  processed: number;
  sent: number;
  failed: number;
  currentTitle: string;
  currentStage: string;
  credit: string;
  category: McAddonCategory;
  targetJids: string[];
  delaySec: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  mediafireConfigured: boolean;
  results: McAddonJobResult[];
}

const CATEGORIES: Array<{ id: McAddonCategory; label: string }> = [
  { id: 'random', label: 'Random (Semua)' },
  { id: 'mod', label: 'Java Mod' },
  { id: 'resourcepack', label: 'Resource Pack' },
  { id: 'shader', label: 'Shader' },
  { id: 'datapack', label: 'Data Pack' },
];

const COUNT_PRESETS = [1, 3, 5, 10, 20];
const DELAY_PRESETS = [3, 5, 10, 15];

function isSafeHttps(url?: string | null): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function getSafePreviewImage(item: McAddonItem): string | null {
  if (isSafeHttps(item.imageUrl)) return item.imageUrl;
  const data = item.imageData;
  if (
    data?.dataBase64 &&
    ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(data.mimeType) &&
    /^[A-Za-z0-9+/=\s]+$/.test(data.dataBase64)
  ) {
    return `data:${data.mimeType};base64,${data.dataBase64}`;
  }
  return null;
}

export function MinecraftAddonTool({
  channels,
  channelsLoading,
  onRefreshChannels,
  isConnected,
  onOpenWhatsAppLink,
}: {
  channels: WaChannelLite[];
  channelsLoading: boolean;
  onRefreshChannels: () => void;
  isConnected: boolean;
  onOpenWhatsAppLink?: () => void;
}) {
  const [selectedJids, setSelectedJids] = useState<string[]>([]);
  const [sourceMode, setSourceMode] = useState<AddonSourceMode>('modrinth');
  const [sourceChannelInput, setSourceChannelInput] = useState<string>('');
  const [sourceChannelName, setSourceChannelName] = useState<string | null>(null);
  const [followedChannels, setFollowedChannels] = useState<FollowedChannelLite[]>([]);
  const [followedLoading, setFollowedLoading] = useState(false);
  const [followedLoaded, setFollowedLoaded] = useState(false);
  const [showManualLink, setShowManualLink] = useState(false);
  const [selectedPreviewIds, setSelectedPreviewIds] = useState<string[]>([]);
  const [category, setCategory] = useState<McAddonCategory>('random');
  const [countInput, setCountInput] = useState<string>('10');
  const [delaySec, setDelaySec] = useState<number>(5);
  const [credit, setCredit] = useState<string>('xeii.addon');
  const [previewItems, setPreviewItems] = useState<McAddonItem[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [mediafireConfigured, setMediafireConfigured] = useState(false);
  const [job, setJob] = useState<McAddonJobState | null>(null);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const count = useMemo(() => {
    const n = Math.floor(Number(countInput) || 1);
    return Math.max(1, Math.min(30, n));
  }, [countInput]);

  useEffect(() => {
    if (channels.length > 0 && selectedJids.length === 0) {
      setSelectedJids([channels[0].jid]);
    }
  }, [channels, selectedJids.length]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/mc-addon/status');
      if (!res.ok) return;
      const data = (await res.json()) as { mediafireConfigured: boolean; job: McAddonJobState };
      setMediafireConfigured(Boolean(data.mediafireConfigured));
      if (data.job) setJob(data.job);
    } catch {
      // ignore transient polling errors
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (!job?.running) return;
    const timer = setInterval(() => void fetchStatus(), 1800);
    return () => clearInterval(timer);
  }, [job?.running, fetchStatus]);

  const fetchFollowedChannels = useCallback(async () => {
    if (!isConnected) return;
    setFollowedLoading(true);
    try {
      const res = await fetch('/api/whatsapp/channels/followed');
      const data = (await res.json()) as { channels?: FollowedChannelLite[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar saluran yang diikuti.');
      const list = data.channels || [];
      setFollowedChannels(list);
      setFollowedLoaded(true);
      setSourceChannelInput((prev) => {
        if (prev) return prev;
        const firstOther = list.find((c) => !selectedJids.includes(c.jid));
        return firstOther?.jid || list[0]?.jid || '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar saluran yang diikuti.');
    } finally {
      setFollowedLoading(false);
    }
  }, [isConnected, selectedJids]);

  useEffect(() => {
    if (sourceMode === 'channel' && isConnected && !followedLoaded && !followedLoading) {
      void fetchFollowedChannels();
    }
  }, [sourceMode, isConnected, followedLoaded, followedLoading, fetchFollowedChannels]);

  const toggleChannel = (jid: string) => {
    setSelectedJids((prev) => (prev.includes(jid) ? prev.filter((id) => id !== jid) : [...prev, jid]));
  };

  const togglePreviewId = (id: string) => {
    setSelectedPreviewIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handlePreview = async () => {
    setError(null);
    setNotice(null);
    setPreviewLoading(true);
    setSourceChannelName(null);
    try {
      if (sourceMode === 'channel') {
        if (!isConnected) {
          throw new Error('Hubungkan WhatsApp dulu agar bisa mengambil postingan dari saluran lain.');
        }
        if (!sourceChannelInput.trim()) {
          throw new Error('Pilih salah satu saluran sumber terlebih dahulu.');
        }
        const res = await fetch('/api/mc-addon/from-channel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: sourceChannelInput.trim(),
            count,
          }),
        });
        const data = (await res.json()) as {
          channel?: { name: string };
          totalPostsFetched?: number;
          addons?: McAddonItem[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Gagal mengambil addon dari saluran.');
        const list = data.addons || [];
        setPreviewItems(list);
        setSelectedPreviewIds(list.map((i) => i.id));
        setSourceChannelName(data.channel?.name || 'Saluran Sumber');
        if (list.length === 0) {
          setNotice(
            `Membaca ${data.totalPostsFetched || 0} postingan dari ${data.channel?.name || 'saluran'}, tapi belum ada postingan yang berisi link download addon.`,
          );
        } else {
          setNotice(
            `Berhasil mengambil ${list.length} addon (beserta gambar) dari "${data.channel?.name || 'saluran'}" untuk diformat ulang.`,
          );
        }
      } else {
        const res = await fetch('/api/mc-addon/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            count,
            category,
            excludeIds: previewItems.map((item) => item.id),
          }),
        });
        const data = (await res.json()) as {
          addons?: McAddonItem[];
          mediafireConfigured?: boolean;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Gagal mengambil addon random.');
        const list = data.addons || [];
        setMediafireConfigured(Boolean(data.mediafireConfigured));
        setPreviewItems(list);
        setSelectedPreviewIds(list.map((i) => i.id));
        setNotice(`Berhasil mengambil ${list.length} addon random untuk dicek.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil daftar addon.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleStart = async (usePreviewBatch: boolean) => {
    setError(null);
    setNotice(null);
    if (!isConnected) {
      setError('Hubungkan WhatsApp terlebih dahulu agar bisa posting ke saluran.');
      return;
    }
    if (selectedJids.length === 0) {
      setError('Pilih minimal 1 saluran WhatsApp tujuan.');
      return;
    }
    const chosenItems =
      usePreviewBatch && previewItems.length > 0
        ? previewItems.filter((item) => selectedPreviewIds.includes(item.id))
        : [];

    if (sourceMode === 'channel' && chosenItems.length === 0) {
      setError('Ambil dulu postingan dari saluran sumber lalu centang minimal 1 addon untuk di-upload ulang.');
      return;
    }

    setStarting(true);
    try {
      const res = await fetch('/api/mc-addon/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jids: selectedJids,
          count: chosenItems.length > 0 ? chosenItems.length : count,
          category,
          credit: credit.trim() || 'xeii.addon',
          delaySec,
          ...(chosenItems.length > 0 ? { addons: chosenItems } : {}),
        }),
      });
      const data = (await res.json()) as { job?: McAddonJobState; error?: string };
      if (!res.ok) throw new Error(data.error || 'Gagal memulai upload addon.');
      if (data.job) setJob(data.job);
      setNotice('Upload otomatis ke saluran dimulai.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai upload addon.');
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    setStopping(true);
    try {
      const res = await fetch('/api/mc-addon/stop', { method: 'POST' });
      const data = (await res.json()) as { job?: McAddonJobState };
      if (data.job) setJob(data.job);
    } catch {
      // ignore
    } finally {
      setStopping(false);
    }
  };

  const sampleAddon = previewItems[0] || {
    title: 'Better Combat',
    description: 'Menambah animasi ayunan senjata dan gaya bertarung yang lebih seru.',
    edition: 'Java Edition',
    kindLabel: 'Mod',
    mcVersions: '1.20.1 - 1.21.4',
    sizeLabel: '1.84 MB',
    downloadUrl: mediafireConfigured ? 'https://www.mediafire.com/file/...' : 'https://cdn.modrinth.com/...',
    linkSource: mediafireConfigured ? 'mediafire' : 'modrinth',
  };

  const previewCaption = [
    `*${sampleAddon.title}*`,
    '━━━━━━━━━━━━━━━━━━',
    sampleAddon.description,
    '',
    '*Info Addon:*',
    `• Jenis: ${sampleAddon.edition} (${sampleAddon.kindLabel})`,
    `• Versi MC: ${sampleAddon.mcVersions}`,
    `• Ukuran: ${sampleAddon.sizeLabel}`,
    `• Kredit: ${credit.trim() || 'xeii.addon'}`,
    '',
    `*Link ${sampleAddon.linkSource === 'mediafire' ? 'MediaFire' : sampleAddon.linkSource === 'modrinth' ? 'Download Langsung' : 'Download'}:*`,
    sampleAddon.downloadUrl,
    '━━━━━━━━━━━━━━━━━━',
    `Kredit: ${credit.trim() || 'xeii.addon'}`,
  ].join('\n');

  const progressPct = job && job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;

  return (
    <div className="space-y-4 min-w-0 max-w-full overflow-x-hidden">
      {/* Status Banner */}
      {error && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          <span className="min-w-0 break-words">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Tutup error">
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <span className="min-w-0 break-words">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Tutup pesan">
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}

      {/* MediaFire Connection Info */}
      <div
        className={`rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${
          mediafireConfigured
            ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
            : 'border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
        }`}
      >
        {mediafireConfigured
          ? 'MediaFire aktif di server — file addon otomatis di-upload ke MediaFire sebelum dikirim ke saluran.'
          : 'MediaFire belum terhubung di server. Sementara link otomatis memakai tautan unduh langsung dari Modrinth (asli & aktif). Untuk auto-upload ke MediaFire, atur kredensial MediaFire di Settings > Secrets server.'}
      </div>

      {/* Saluran Tujuan */}
      <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="h-4 w-4 shrink-0 text-zinc-600 dark:text-zinc-400" />
            <h3 className="text-xs font-semibold">Pilih Saluran Tujuan</h3>
          </div>
          <button
            type="button"
            onClick={onRefreshChannels}
            disabled={channelsLoading}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-[11px] font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${channelsLoading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        {!isConnected ? (
          <div className="rounded-xl bg-[#F9F9FA] dark:bg-zinc-800/50 p-3 text-xs text-zinc-600 dark:text-zinc-300 flex flex-wrap items-center justify-between gap-2">
            <span>WhatsApp belum terhubung. Tautkan dulu untuk menampilkan saluran milikmu.</span>
            {onOpenWhatsAppLink && (
              <button
                type="button"
                onClick={onOpenWhatsAppLink}
                className="rounded-lg bg-zinc-900 dark:bg-white px-3 py-1.5 text-[11px] font-semibold text-white dark:text-zinc-900"
              >
                Hubungkan WA
              </button>
            )}
          </div>
        ) : channels.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Belum ada saluran ditemukan. Buat atau hubungkan saluran di tab Admin &gt; Saluran, lalu tekan Segarkan.
          </p>
        ) : (
          <div className="grid gap-2">
            {channels.map((ch) => {
              const checked = selectedJids.includes(ch.jid);
              return (
                <button
                  key={ch.jid}
                  type="button"
                  onClick={() => toggleChannel(ch.jid)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors min-w-0 ${
                    checked
                      ? 'border-zinc-900 dark:border-white bg-zinc-900/5 dark:bg-white/10'
                      : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{ch.name}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {ch.subscribersCount.toLocaleString('id-ID')} pengikut · {ch.role === 'OWNER' ? 'Pemilik' : 'Admin'}
                    </p>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      checked
                        ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                        : 'border-zinc-300 dark:border-zinc-700'
                    }`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Konfigurasi Share Addon */}
      <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-4 min-w-0">
        <div className="flex items-center gap-2">
          <Gamepad2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-xs font-semibold">Pengaturan Auto Share Addon Minecraft</h3>
        </div>

        {/* Mode Sumber Addon */}
        <div className="grid grid-cols-2 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setSourceMode('modrinth');
              setPreviewItems([]);
              setSelectedPreviewIds([]);
              setSourceChannelName(null);
            }}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
              sourceMode === 'modrinth'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            Modrinth Random
          </button>
          <button
            type="button"
            onClick={() => {
              setSourceMode('channel');
              setPreviewItems([]);
              setSelectedPreviewIds([]);
              setSourceChannelName(null);
            }}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
              sourceMode === 'channel'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            Dari Saluran Lain
          </button>
        </div>

        {/* Input Sumber sesuai Mode */}
        {sourceMode === 'modrinth' ? (
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              Jenis Addon (sumber random Modrinth)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors border ${
                    category === cat.id
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Pilih Saluran Sumber
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualLink((v) => !v)}
                  className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  {showManualLink ? 'Tutup link' : 'Link manual'}
                </button>
                <button
                  type="button"
                  onClick={() => void fetchFollowedChannels()}
                  disabled={followedLoading || !isConnected}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 text-[11px] font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${followedLoading ? 'animate-spin' : ''}`} />
                  <span>Segarkan</span>
                </button>
              </div>
            </div>

            {!isConnected ? (
              <div className="rounded-xl bg-[#F9F9FA] dark:bg-zinc-800/50 p-3 text-xs text-zinc-600 dark:text-zinc-300">
                Hubungkan WhatsApp dulu untuk melihat daftar saluran yang kamu ikuti.
              </div>
            ) : followedLoading && followedChannels.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl bg-[#F9F9FA] dark:bg-zinc-800/50 p-3 text-xs text-zinc-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Memuat daftar saluran yang kamu ikuti…</span>
              </div>
            ) : followedChannels.length === 0 ? (
              <p className="rounded-xl bg-[#F9F9FA] dark:bg-zinc-800/50 p-3 text-xs text-zinc-500 dark:text-zinc-400">
                Belum ada saluran yang diikuti. Ikuti dulu lewat tab <strong>Push Saluran</strong> atau pakai link manual di atas.
              </p>
            ) : (
              <div className="grid gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                {followedChannels.map((ch) => {
                  const active = sourceChannelInput === ch.jid;
                  const roleLabel =
                    ch.role === 'OWNER' ? 'Pemilik' : ch.role === 'ADMIN' ? 'Admin' : 'Diikuti';
                  return (
                    <button
                      key={ch.jid}
                      type="button"
                      onClick={() => {
                        setSourceChannelInput(ch.jid);
                        setShowManualLink(false);
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors min-w-0 ${
                        active
                          ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-500/10'
                          : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{ch.name}</p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {ch.subscribersCount.toLocaleString('id-ID')} pengikut · {roleLabel}
                        </p>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          active
                            ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-zinc-950'
                            : 'border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {showManualLink && (
              <input
                type="text"
                value={sourceChannelInput}
                onChange={(e) => setSourceChannelInput(e.target.value)}
                placeholder="https://whatsapp.com/channel/... atau ID @newsletter"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400"
              />
            )}
          </div>
        )}

        {/* Jumlah & Jeda */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5 min-w-0">
            <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              Jumlah Addon (1–30)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {COUNT_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCountInput(String(n))}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                    count === n
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {n}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={30}
                value={countInput}
                onChange={(e) => setCountInput(e.target.value)}
                className="w-16 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent px-2.5 py-1.5 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-zinc-400"
                aria-label="Jumlah addon custom"
              />
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              Jeda Antar Postingan
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DELAY_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setDelaySec(sec)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                    delaySec === sec
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {sec}d
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Kredit */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
            Kredit Postingan
          </label>
          <input
            type="text"
            maxLength={60}
            value={credit}
            onChange={(e) => setCredit(e.target.value)}
            placeholder="xeii.addon"
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400"
          />
        </div>

        {/* Tombol Aksi */}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handlePreview()}
            disabled={previewLoading || Boolean(job?.running) || (sourceMode === 'channel' && !isConnected)}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
          >
            {previewLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : sourceMode === 'channel' ? (
              <Search className="h-3.5 w-3.5" />
            ) : (
              <Shuffle className="h-3.5 w-3.5" />
            )}
            <span>
              {sourceMode === 'channel'
                ? `Ambil ${count} dari Saluran`
                : `Preview ${count} Random`}
            </span>
          </button>

          {job?.running ? (
            <button
              type="button"
              onClick={() => void handleStop()}
              disabled={stopping}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" />
              <span>{stopping ? 'Menghentikan…' : 'Berhenti'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStart(previewItems.length > 0)}
              disabled={
                starting ||
                !isConnected ||
                selectedJids.length === 0 ||
                (sourceMode === 'channel' && selectedPreviewIds.length === 0)
              }
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-45"
            >
              {starting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>
                {previewItems.length > 0
                  ? `Upload ${selectedPreviewIds.length} Addon`
                  : `Auto Upload ${count} Addon`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Progress Job Aktif */}
      {job && (job.running || job.processed > 0 || job.error) && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold">
              {job.running ? 'Sedang Upload ke Saluran…' : job.stopRequested ? 'Upload Dihentikan' : 'Upload Selesai'}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
              {job.processed}/{job.total} · Berhasil {job.sent} · Gagal {job.failed}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
            <div
              className={`h-full transition-all duration-300 ${job.failed > 0 && job.sent === 0 ? 'bg-red-500' : 'bg-emerald-500'}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {(job.currentTitle || job.currentStage) && (
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 break-words">
              {job.currentStage}
              {job.currentTitle ? ` · ${job.currentTitle}` : ''}
            </p>
          )}
          {job.error && <p className="text-xs text-red-600 dark:text-red-400 break-words">{job.error}</p>}
          {job.results.length > 0 && (
            <div className="max-h-60 overflow-y-auto space-y-1.5 pt-1">
              {job.results.map((r) => (
                <div
                  key={`${r.id}-${r.sentAt}`}
                  className="flex items-start justify-between gap-2 rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-800/40 px-3 py-2 text-xs min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{r.title}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words">
                      {r.edition} · MC {r.mcVersions} · {r.sizeLabel} ·{' '}
                      <span className={r.ok ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-red-600 dark:text-red-400 font-medium'}>
                        {r.ok
                          ? `Terkirim (${r.linkSource === 'mediafire' ? 'MediaFire' : r.linkSource === 'modrinth' ? 'Modrinth' : 'Saluran'})`
                          : r.error || 'Gagal'}
                      </span>
                    </p>
                  </div>
                  {isSafeHttps(r.downloadUrl) && (
                    <a
                      href={r.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 rounded-lg border border-zinc-200 dark:border-zinc-700 p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                      title="Buka tautan download"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Preview Format Caption */}
      <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-2 min-w-0">
        <p className="text-xs font-semibold">Contoh Format Postingan Saluran</p>
        <pre className="whitespace-pre-wrap break-words rounded-xl bg-[#F9F9FA] dark:bg-zinc-950 p-3 text-[11.5px] leading-relaxed font-sans text-zinc-700 dark:text-zinc-300 overflow-x-hidden">
          {previewCaption}
        </pre>
      </div>

      {/* Daftar Addon Preview */}
      {previewItems.length > 0 && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold">
              Daftar Preview ({selectedPreviewIds.length}/{previewItems.length} dipilih)
              {sourceChannelName ? ` · ${sourceChannelName}` : ''}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setSelectedPreviewIds(
                    selectedPreviewIds.length === previewItems.length
                      ? []
                      : previewItems.map((i) => i.id),
                  )
                }
                className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:underline"
              >
                {selectedPreviewIds.length === previewItems.length ? 'Lepas semua' : 'Pilih semua'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewItems([]);
                  setSelectedPreviewIds([]);
                  setSourceChannelName(null);
                }}
                className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              >
                Reset
              </button>
            </div>
          </div>
          <div className="grid gap-2.5">
            {previewItems.map((item) => {
              const checked = selectedPreviewIds.includes(item.id);
              const imgSrc = getSafePreviewImage(item);
              return (
                <div
                  key={item.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-2.5 min-w-0 transition-colors ${
                    checked
                      ? 'border-zinc-900 dark:border-white bg-zinc-900/5 dark:bg-white/10'
                      : 'border-zinc-200/70 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => togglePreviewId(item.id)}
                    className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      checked
                        ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                        : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                    }`}
                    aria-label={`Pilih ${item.title}`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                  </button>
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={item.title}
                      className="h-12 w-12 shrink-0 rounded-lg object-cover border border-zinc-200/60 dark:border-zinc-700"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-500">
                      <Gamepad2 className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-semibold truncate">{item.title}</p>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-300 line-clamp-2 break-words">
                      {item.description}
                    </p>
                    <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 break-words">
                      {item.edition} ({item.kindLabel}) · MC {item.mcVersions} · {item.sizeLabel}
                      {item.imageData ? ' · Gambar ikut' : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
