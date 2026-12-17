import { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  Check,
  Cloud,
  Copy,
  Database,
  Globe,
  Link2,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Square,
  Unplug,
  X,
} from 'lucide-react';
import {
  connectRemoteOpencodeApi,
  disconnectRemoteOpencodeApi,
  fetchOpencodeConnector,
  fetchOpencodePool,
  restartOpencodeSlotApi,
  setOpencodeSlotTunnelUrlApi,
  startAllSlotTunnelsApi,
  startOpencodeSlotApi,
  startOpencodeSlotTunnelApi,
  stopOpencodeSlotApi,
  stopOpencodeSlotTunnelApi,
  testOpencodeConnectorApi,
  type OpencodePoolSlot,
  type OpencodePoolSummary,
  type RemoteOpencodeConnectorStatus,
} from '../lib/opencode';

interface OpencodePoolModalProps {
  open: boolean;
  onClose: () => void;
  activeSlot: number;
  onSelectSlot: (slotId: number) => Promise<void> | void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function OpencodePoolModal({
  open,
  onClose,
  activeSlot,
  onSelectSlot,
}: OpencodePoolModalProps) {
  const [pool, setPool] = useState<OpencodePoolSummary | null>(null);
  const [connector, setConnector] = useState<RemoteOpencodeConnectorStatus | null>(null);
  const [remoteUrlInput, setRemoteUrlInput] = useState('');
  const [remoteLabelInput, setRemoteLabelInput] = useState('VPS / Tunnel OpenCode');
  const [connectorBusy, setConnectorBusy] = useState(false);
  const [connectorMsg, setConnectorMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [startingAllTunnels, setStartingAllTunnels] = useState(false);
  const [busySlot, setBusySlot] = useState<number | null>(null);
  const [tunnelBusySlot, setTunnelBusySlot] = useState<number | null>(null);
  const [copiedTunnelSlot, setCopiedTunnelSlot] = useState<number | null>(null);
  const [editingCustomSlot, setEditingCustomSlot] = useState<number | null>(null);
  const [customUrlDrafts, setCustomUrlDrafts] = useState<Record<number, string>>({});
  const [slotTunnelMsg, setSlotTunnelMsg] = useState<Record<number, { type: 'ok' | 'err'; text: string }>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      const [data, conn] = await Promise.all([fetchOpencodePool(), fetchOpencodeConnector()]);
      setPool(data);
      setConnector(conn);
      if (conn.url) {
        setRemoteUrlInput((prev) => (prev ? prev : conn.url));
      }
      if (conn.label) {
        setRemoteLabelInput((prev) => (prev === 'VPS / Tunnel OpenCode' ? conn.label : prev));
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar OpenCode');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadPool();
    const timer = window.setInterval(() => {
      void loadPool();
    }, 5000);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose, loadPool]);

  const handleTestConnector = async () => {
    if (!remoteUrlInput.trim()) {
      setConnectorMsg({ type: 'err', text: 'Masukkan URL server OpenCode terlebih dahulu.' });
      return;
    }
    setConnectorBusy(true);
    setConnectorMsg(null);
    try {
      const res = await testOpencodeConnectorApi(remoteUrlInput.trim());
      if (res.ok) {
        setConnectorMsg({
          type: 'ok',
          text: `Terhubung (${res.latencyMs} ms${res.version ? ` · v${res.version}` : ''})`,
        });
      } else {
        setConnectorMsg({ type: 'err', text: res.error || 'Gagal menjangkau server OpenCode.' });
      }
    } catch (err) {
      setConnectorMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menguji koneksi.',
      });
    } finally {
      setConnectorBusy(false);
    }
  };

  const handleConnectRemote = async () => {
    if (!remoteUrlInput.trim()) {
      setConnectorMsg({ type: 'err', text: 'Masukkan URL server OpenCode terlebih dahulu.' });
      return;
    }
    setConnectorBusy(true);
    setConnectorMsg(null);
    try {
      const res = await connectRemoteOpencodeApi(remoteUrlInput.trim(), remoteLabelInput.trim());
      if (!res.ok) {
        setConnectorMsg({ type: 'err', text: res.error || 'Gagal menyambungkan server OpenCode.' });
      } else {
        setConnectorMsg({
          type: 'ok',
          text: `Konektor eksternal aktif (${res.latencyMs ?? 0} ms). Semua chat diarahkan ke server ini.`,
        });
        await loadPool();
      }
    } catch (err) {
      setConnectorMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyambungkan server.',
      });
    } finally {
      setConnectorBusy(false);
    }
  };

  const handleDisconnectRemote = async () => {
    setConnectorBusy(true);
    setConnectorMsg(null);
    try {
      await disconnectRemoteOpencodeApi();
      setConnectorMsg({ type: 'ok', text: 'Kembali ke engine OpenCode lokal di container ini.' });
      await loadPool();
    } catch (err) {
      setConnectorMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memutus konektor eksternal.',
      });
    } finally {
      setConnectorBusy(false);
    }
  };

  const handleCopyServeCommand = async () => {
    const cmd = 'npx -y opencode-ai serve --port 4096 --hostname 0.0.0.0 & cloudflared tunnel --url http://127.0.0.1:4096';
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleStartAllTunnels = async () => {
    setStartingAllTunnels(true);
    setErrorMsg(null);
    try {
      const res = await startAllSlotTunnelsApi();
      setPool(res.pool);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyiapkan tunnel OpenCode');
    } finally {
      setStartingAllTunnels(false);
    }
  };

  const handleUseSlot = async (slot: OpencodePoolSlot) => {
    setBusySlot(slot.id);
    setErrorMsg(null);
    try {
      await onSelectSlot(slot.id);
      await loadPool();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Gagal mengaktifkan ${slot.name}`);
    } finally {
      setBusySlot(null);
    }
  };

  const handleStart = async (slotId: number) => {
    setBusySlot(slotId);
    setErrorMsg(null);
    try {
      const res = await startOpencodeSlotApi(slotId);
      setPool(res.pool);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyalakan OpenCode');
    } finally {
      setBusySlot(null);
    }
  };

  const handleStop = async (slotId: number) => {
    setBusySlot(slotId);
    setErrorMsg(null);
    try {
      const res = await stopOpencodeSlotApi(slotId);
      setPool(res.pool);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghentikan OpenCode');
    } finally {
      setBusySlot(null);
    }
  };

  const handleRestart = async (slotId: number) => {
    setBusySlot(slotId);
    setErrorMsg(null);
    try {
      const res = await restartOpencodeSlotApi(slotId);
      setPool(res.pool);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal me-restart OpenCode');
    } finally {
      setBusySlot(null);
    }
  };

  const handleStartOrRefreshTunnel = async (slot: OpencodePoolSlot, refresh: boolean) => {
    setTunnelBusySlot(slot.id);
    setSlotTunnelMsg((prev) => {
      const next = { ...prev };
      delete next[slot.id];
      return next;
    });
    try {
      const res = await startOpencodeSlotTunnelApi(slot.id, refresh);
      setPool(res.pool);
      if (res.ok && res.tunnelUrl) {
        setSlotTunnelMsg((prev) => ({
          ...prev,
          [slot.id]: { type: 'ok', text: 'Link tunnel Cloudflare baru siap dipakai.' },
        }));
      } else {
        setSlotTunnelMsg((prev) => ({
          ...prev,
          [slot.id]: { type: 'err', text: res.error || 'Gagal membuat link tunnel Cloudflare.' },
        }));
      }
    } catch (err) {
      setSlotTunnelMsg((prev) => ({
        ...prev,
        [slot.id]: {
          type: 'err',
          text: err instanceof Error ? err.message : 'Gagal menjalankan tunnel Cloudflare.',
        },
      }));
    } finally {
      setTunnelBusySlot(null);
    }
  };

  const handleStopTunnel = async (slotId: number) => {
    setTunnelBusySlot(slotId);
    try {
      const res = await stopOpencodeSlotTunnelApi(slotId);
      setPool(res.pool);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghentikan tunnel');
    } finally {
      setTunnelBusySlot(null);
    }
  };

  const handleCopyTunnelUrl = async (slotId: number, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTunnelSlot(slotId);
      window.setTimeout(() => {
        setCopiedTunnelSlot((curr) => (curr === slotId ? null : curr));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleCustomEditor = (slot: OpencodePoolSlot) => {
    if (editingCustomSlot === slot.id) {
      setEditingCustomSlot(null);
      return;
    }
    setCustomUrlDrafts((prev) => ({
      ...prev,
      [slot.id]: slot.customTunnelUrl ?? prev[slot.id] ?? '',
    }));
    setEditingCustomSlot(slot.id);
  };

  const handleSaveCustomTunnel = async (slotId: number, clear = false) => {
    const rawUrl = clear ? '' : (customUrlDrafts[slotId] || '').trim();
    setTunnelBusySlot(slotId);
    setSlotTunnelMsg((prev) => {
      const next = { ...prev };
      delete next[slotId];
      return next;
    });
    try {
      const res = await setOpencodeSlotTunnelUrlApi(slotId, rawUrl);
      setPool(res.pool);
      if (res.ok) {
        setEditingCustomSlot(null);
        setSlotTunnelMsg((prev) => ({
          ...prev,
          [slotId]: {
            type: 'ok',
            text: clear
              ? 'Link kustom dihapus. Slot kembali ke mode lokal/auto tunnel.'
              : `Link Cloudflare Tunnel terhubung${res.latencyMs ? ` (${res.latencyMs} ms)` : ''}.`,
          },
        }));
      } else {
        setSlotTunnelMsg((prev) => ({
          ...prev,
          [slotId]: { type: 'err', text: res.error || 'Link Cloudflare Tunnel tidak merespons.' },
        }));
      }
    } catch (err) {
      setSlotTunnelMsg((prev) => ({
        ...prev,
        [slotId]: {
          type: 'err',
          text: err instanceof Error ? err.message : 'Gagal menyimpan link tunnel.',
        },
      }));
    } finally {
      setTunnelBusySlot(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="opencode-pool-fullscreen"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          className="fixed inset-0 z-50 overflow-y-auto bg-white text-zinc-950"
          role="dialog"
          aria-modal="true"
          aria-label="10 Engine OpenCode"
        >
          {/* Sticky Top Bar */}
          <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
            <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-8">
              <button
                type="button"
                onClick={onClose}
                className="flex min-h-[44px] items-center gap-2 rounded-xl pr-3 text-sm font-semibold text-zinc-900 transition-colors hover:text-zinc-600"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white">
                  <ArrowLeft className="h-4 w-4" />
                </span>
                <span>Kembali</span>
              </button>

              <span className="font-display text-sm font-bold tracking-tight text-zinc-950 sm:text-base">
                10 Engine OpenCode
              </span>

              <button
                type="button"
                onClick={() => void loadPool()}
                disabled={loading}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:border-zinc-950 disabled:opacity-60"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>
          </header>

          <main className="mx-auto max-w-5xl bg-white px-4 pb-20 pt-6 sm:px-8 sm:pt-8">
            {/* Summary Header */}
            <section className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-7">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-zinc-950">
                    <Server className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="font-display text-xl font-extrabold tracking-tight text-zinc-950 sm:text-2xl">
                      Cluster 10 OpenCode + Tunnel Cloudflare
                    </h1>
                    <p className="mt-1 text-sm font-medium text-zinc-600">
                      Setiap slot OpenCode punya port, database sesi, dan link tunnel Cloudflare berbeda-beda (`*.trycloudflare.com` atau link sendiri).
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-zinc-700">
                  <span className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
                    Terpasang: {pool?.installedCount ?? 10} / {pool?.totalSlots ?? 10}
                  </span>
                  <span className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
                    Aktif: {pool?.activeRunningCount ?? 1} / {pool?.maxHotSlots ?? 3} proses
                  </span>
                  <span className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
                    Tunnel: {pool?.activeTunnelCount ?? 0} / {pool?.totalSlots ?? 10}
                  </span>
                  <span className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-emerald-800">
                    Anti-Tidur: {pool?.keepAliveIntervalSec ?? 20}d
                  </span>
                  <span className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
                    Dipakai: #{String(activeSlot).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    disabled={startingAllTunnels}
                    onClick={() => void handleStartAllTunnels()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-60"
                  >
                    <Cloud className={`h-3.5 w-3.5 ${startingAllTunnels ? 'animate-pulse' : ''}`} />
                    <span>{startingAllTunnels ? 'Membuat Tunnel...' : 'Nyalakan Tunnel'}</span>
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="mt-4 rounded-2xl border border-red-200 bg-white px-4 py-3 text-xs font-semibold text-red-600">
                  {errorMsg}
                </div>
              )}
            </section>

            {/* Global Remote OpenCode Connector Card */}
            <section className="mt-5 rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-zinc-950">
                    <Globe className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-extrabold tracking-tight text-zinc-950">
                        Konektor Global OpenCode (Opsional)
                      </h2>
                      <span
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                          connector?.active
                            ? 'border-zinc-950 bg-zinc-950 text-white'
                            : 'border-zinc-200 bg-white text-zinc-600'
                        }`}
                      >
                        {connector?.active
                          ? `Remote Global Aktif${connector.lastLatencyMs ? ` · ${connector.lastLatencyMs} ms` : ''}`
                          : 'Per-Slot Terisolasi'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-zinc-600">
                      Jika ingin memakai 1 tunnel Cloudflare berbeda per slot, atur di masing-masing kartu di bawah. Bagian ini khusus untuk mengarahkan semua slot sekaligus ke 1 server.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-600">
                    URL Server OpenCode Global
                  </label>
                  <input
                    type="url"
                    value={remoteUrlInput}
                    onChange={(e) => setRemoteUrlInput(e.target.value)}
                    placeholder="https://opencode-kamu.trycloudflare.com"
                    className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-950 outline-none transition-colors focus:border-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-600">
                    Nama Engine
                  </label>
                  <input
                    type="text"
                    value={remoteLabelInput}
                    onChange={(e) => setRemoteLabelInput(e.target.value)}
                    placeholder="VPS / PC Rumah"
                    className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-950 outline-none transition-colors focus:border-zinc-950"
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={connectorBusy}
                    onClick={() => void handleTestConnector()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:border-zinc-950 disabled:opacity-60"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    <span>Tes Latensi</span>
                  </button>

                  <button
                    type="button"
                    disabled={connectorBusy}
                    onClick={() => void handleConnectRemote()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-60"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>{connectorBusy ? 'Menyambungkan...' : 'Sambungkan Global'}</span>
                  </button>

                  {connector?.active && (
                    <button
                      type="button"
                      disabled={connectorBusy}
                      onClick={() => void handleDisconnectRemote()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:border-zinc-950 disabled:opacity-60"
                    >
                      <Unplug className="h-3.5 w-3.5" />
                      <span>Pakai Per-Slot</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyServeCommand()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 font-mono text-[11px] font-semibold text-zinc-700 transition-colors hover:border-zinc-950"
                >
                  {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedCmd ? 'Perintah disalin' : 'Salin serve + cloudflared'}</span>
                </button>
              </div>

              {connectorMsg && (
                <div
                  className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    connectorMsg.type === 'ok'
                      ? 'border-zinc-300 bg-white text-zinc-900'
                      : 'border-red-200 bg-white text-red-600'
                  }`}
                >
                  {connectorMsg.text}
                </div>
              )}
            </section>

            {/* 10 OpenCode Instances Grid */}
            <section className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
              {(pool?.slots || []).map((slot, index) => {
                const isSelected = activeSlot === slot.id;
                const isSlotBusy = busySlot === slot.id;
                const isTunnelBusy = tunnelBusySlot === slot.id;
                const isEditingCustom = editingCustomSlot === slot.id;
                const isCustomTunnel = slot.tunnelMode === 'custom' && Boolean(slot.customTunnelUrl);
                const msg = slotTunnelMsg[slot.id];

                const statusLabel =
                  slot.status === 'ready'
                    ? isCustomTunnel
                      ? 'Tunnel Terhubung'
                      : 'Berjalan'
                    : slot.status === 'starting'
                      ? 'Menyalakan...'
                      : 'Siaga (Standby)';

                const tunnelBadgeText =
                  slot.tunnelStatus === 'connected'
                    ? `${isCustomTunnel ? 'Tunnel Sendiri' : 'Cloudflare Tunnel'}${slot.tunnelLatencyMs ? ` · ${slot.tunnelLatencyMs} ms` : ''}`
                    : slot.tunnelStatus === 'starting'
                      ? 'Menyiapkan Tunnel...'
                      : slot.tunnelStatus === 'error'
                        ? 'Tunnel Bermasalah'
                        : 'Tunnel Belum Aktif';

                return (
                  <motion.div
                    key={slot.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: index * 0.03, ease: EASE_OUT_EXPO }}
                    className={`rounded-2xl border bg-white p-5 transition-colors ${
                      isSelected ? 'border-zinc-950 shadow-sm' : 'border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-display text-xs font-extrabold ${
                            isSelected
                              ? 'border-zinc-950 bg-zinc-950 text-white'
                              : 'border-zinc-300 bg-white text-zinc-950'
                          }`}
                        >
                          {String(slot.id).padStart(2, '0')}
                        </span>

                        <div className="min-w-0">
                          <h2 className="truncate font-display text-base font-bold text-zinc-950">
                            {slot.name}
                          </h2>
                          <p className="mt-0.5 text-xs font-medium text-zinc-600">
                            {slot.role}
                          </p>
                        </div>
                      </div>

                      <span className="shrink-0 font-mono text-xs font-semibold text-zinc-500">
                        {isCustomTunnel ? 'CLOUDFLARE' : `:${slot.port}`}
                      </span>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-semibold text-zinc-600">
                      <span className="inline-flex items-center gap-1.5 text-zinc-900">
                        <Activity className="h-3.5 w-3.5" />
                        <span>{statusLabel}</span>
                      </span>
                      <span className="text-zinc-300">·</span>
                      <span className="inline-flex items-center gap-1.5">
                        <Database className="h-3.5 w-3.5" />
                        <span>
                          {slot.dbExists
                            ? `DB ${(slot.dbSizeBytes / 1024).toFixed(0)} KB`
                            : 'DB Terpisah Siap'}
                        </span>
                      </span>
                      {slot.pid && (
                        <>
                          <span className="text-zinc-300">·</span>
                          <span className="font-mono">PID {slot.pid}</span>
                        </>
                      )}
                    </div>

                    {/* Cloudflare Tunnel Per-Slot Section */}
                    <div className="mt-3.5 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-zinc-900">
                          <Cloud
                            className={`h-3.5 w-3.5 ${
                              slot.tunnelStatus === 'connected'
                                ? 'text-emerald-600'
                                : slot.tunnelStatus === 'starting'
                                  ? 'animate-pulse text-amber-600'
                                  : slot.tunnelStatus === 'error'
                                    ? 'text-red-600'
                                    : 'text-zinc-400'
                            }`}
                          />
                          <span>{tunnelBadgeText}</span>
                          {slot.tunnelKeepAliveActive && slot.tunnelStatus === 'connected' && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              Anti-Tidur
                            </span>
                          )}
                        </span>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isTunnelBusy}
                            onClick={() => void handleStartOrRefreshTunnel(slot, Boolean(slot.tunnelUrl))}
                            title={slot.tunnelUrl ? 'Buat link tunnel Cloudflare baru' : 'Buat tunnel Cloudflare otomatis'}
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] font-semibold text-zinc-800 transition-colors hover:border-zinc-950 disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${isTunnelBusy ? 'animate-spin' : ''}`} />
                            <span>{slot.tunnelUrl ? 'Ganti Link' : 'Buat Tunnel'}</span>
                          </button>

                          {slot.tunnelStatus === 'connected' && !isCustomTunnel && (
                            <button
                              type="button"
                              disabled={isTunnelBusy}
                              onClick={() => void handleStopTunnel(slot.id)}
                              title="Matikan tunnel"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition-colors hover:border-zinc-950 disabled:opacity-50"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isTunnelBusy}
                            onClick={() => handleToggleCustomEditor(slot)}
                            title="Pasang link Cloudflare Tunnel sendiri untuk slot ini"
                            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                              isEditingCustom || isCustomTunnel
                                ? 'border-zinc-950 bg-zinc-950 text-white'
                                : 'border-zinc-200 bg-white text-zinc-800 hover:border-zinc-950'
                            }`}
                          >
                            <Link2 className="h-3 w-3" />
                            <span>Custom</span>
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5">
                        {slot.tunnelUrl ? (
                          <>
                            <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-zinc-900 select-all">
                              {slot.tunnelUrl}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyTunnelUrl(slot.id, slot.tunnelUrl!)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-semibold text-zinc-700 hover:border-zinc-950"
                            >
                              {copiedTunnelSlot === slot.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" />
                                  <span>Disalin</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Salin</span>
                                </>
                              )}
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] font-medium text-zinc-500">
                            {isTunnelBusy || slot.tunnelStatus === 'starting'
                              ? 'Sedang membuat link *.trycloudflare.com...'
                              : 'Klik "Buat Tunnel" atau "Custom" untuk link Cloudflare khusus slot ini.'}
                          </span>
                        )}
                      </div>

                      {isEditingCustom && (
                        <div className="mt-2.5 space-y-2 border-t border-zinc-200 pt-2.5">
                          <input
                            type="url"
                            value={customUrlDrafts[slot.id] ?? ''}
                            onChange={(e) =>
                              setCustomUrlDrafts((prev) => ({ ...prev, [slot.id]: e.target.value }))
                            }
                            placeholder={`https://slot-${slot.id}.trycloudflare.com`}
                            className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 font-mono text-[11px] text-zinc-950 outline-none focus:border-zinc-950"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isTunnelBusy}
                              onClick={() => void handleSaveCustomTunnel(slot.id, false)}
                              className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-zinc-950 px-3 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                            >
                              {isTunnelBusy ? 'Menyambung...' : 'Simpan Link Tunnel'}
                            </button>
                            {isCustomTunnel && (
                              <button
                                type="button"
                                disabled={isTunnelBusy}
                                onClick={() => void handleSaveCustomTunnel(slot.id, true)}
                                className="inline-flex h-8 items-center justify-center rounded-lg border border-zinc-300 bg-white px-2.5 text-[11px] font-semibold text-zinc-800 hover:border-zinc-950 disabled:opacity-50"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {(msg || slot.tunnelError) && (
                        <p
                          className={`mt-1.5 text-[11px] font-medium ${
                            msg?.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {msg ? msg.text : slot.tunnelError}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-200 pt-3.5">
                      <motion.button
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        disabled={isSlotBusy}
                        onClick={() => void handleUseSlot(slot)}
                        className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          isSelected
                            ? 'bg-zinc-950 text-white hover:bg-zinc-800'
                            : 'border border-zinc-300 bg-white text-zinc-950 hover:border-zinc-950'
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" />}
                        <span>
                          {isSlotBusy
                            ? 'Menyiapkan Engine...'
                            : isSelected
                              ? 'Sedang Dipakai'
                              : 'Pakai Engine Ini'}
                        </span>
                      </motion.button>

                      <div className="flex items-center gap-1.5">
                        {slot.status === 'standby' ? (
                          <button
                            type="button"
                            disabled={isSlotBusy}
                            onClick={() => void handleStart(slot.id)}
                            title="Nyalakan engine ini"
                            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-900 transition-colors hover:border-zinc-950 disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isSlotBusy || isSelected || isCustomTunnel}
                            onClick={() => void handleStop(slot.id)}
                            title={
                              isCustomTunnel
                                ? 'Gunakan tombol Reset di kotak Tunnel'
                                : isSelected
                                  ? 'Engine yang sedang dipakai tidak dihentikan'
                                  : 'Jadikan standby'
                            }
                            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-900 transition-colors hover:border-zinc-950 disabled:opacity-40"
                          >
                            <Square className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isSlotBusy}
                          onClick={() => void handleRestart(slot.id)}
                          title="Restart engine ini"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-900 transition-colors hover:border-zinc-950 disabled:opacity-50"
                        >
                          <RotateCcw className={`h-3.5 w-3.5 ${isSlotBusy ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </section>
          </main>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
