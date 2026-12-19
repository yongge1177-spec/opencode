import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  MessageCircle,
  QrCode,
  RefreshCw,
  Smartphone,
  SmilePlus,
  Upload,
  X,
} from 'lucide-react';

interface WaStickerItem {
  id: string;
  label: string;
  source: 'wa' | 'upload' | 'stickerly';
  imageUrl?: string;
}

export interface WaChatPreview {
  jid: string;
  buyerName: string;
  phone: string;
  lastMessage: string;
  lastReply: string;
  updatedAt: string;
}

export interface WaStatusState {
  status: 'disconnected' | 'connecting' | 'pairing' | 'qr' | 'connected' | 'error';
  mode: 'pairing' | 'qr';
  pairingCode: string | null;
  qrDataUrl: string | null;
  phoneNumber: string | null;
  connectedJid: string | null;
  connectedName: string | null;
  hasSavedSession?: boolean;
  savedPhone?: string | null;
  savedName?: string | null;
  lastConnectedAt?: string | null;
  reconnectAttempts?: number;
  sessionSaved?: boolean;
  agentEnabled: boolean;
  autoProcess: boolean;
  ownerReviewBeforeSend: boolean;
  previewTunnelUrl: string | null;
  lastError: string | null;
  recentChats: WaChatPreview[];
}

export function WhatsAppLinkTab({
  onOpenDashboard,
  onOpenAdmin,
}: {
  onOpenDashboard?: () => void;
  onOpenAdmin?: () => void;
}) {
  const [waState, setWaState] = useState<WaStatusState | null>(null);
  const [mode, setMode] = useState<'pairing' | 'qr'>('pairing');
  const [phoneInput, setPhoneInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showRelinkForm, setShowRelinkForm] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [stickers, setStickers] = useState<WaStickerItem[]>([]);
  const [stickerBusy, setStickerBusy] = useState(false);
  const [stickerlyInput, setStickerlyInput] = useState('');
  const [stickerlyBusy, setStickerlyBusy] = useState(false);
  const [stickerNote, setStickerNote] = useState<string | null>(null);
  const stickerInputRef = useRef<HTMLInputElement | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/status');
      if (!res.ok) return;
      const data = (await res.json()) as WaStatusState;
      setWaState(data);
    } catch {
      // ignore transient poll errors
    }
  }, []);

  const fetchStickers = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/stickers');
      if (!res.ok) return;
      const data = (await res.json()) as { stickers?: WaStickerItem[] };
      if (Array.isArray(data.stickers)) setStickers(data.stickers);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    void fetchStickers();
    const intervalMs =
      waState?.status === 'connecting' || waState?.status === 'pairing' || waState?.status === 'qr'
        ? 1800
        : 5000;
    const timer = window.setInterval(() => {
      void fetchStatus();
      void fetchStickers();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [fetchStatus, fetchStickers, waState?.status]);

  const handleUploadSticker = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStickerNote(null);
    setErrorMsg(null);
    const allowedMimes = ['image/webp', 'image/png', 'image/jpeg', 'image/jpg', 'image/gif'];
    const isWebpExt = file.name.toLowerCase().endsWith('.webp');
    if (!allowedMimes.includes(file.type) && !isWebpExt) {
      setErrorMsg('Pilih file berformat WebP, PNG, JPG, atau GIF.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Ukuran file stiker maksimal 5 MB.');
      return;
    }
    setStickerBusy(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/whatsapp/stickers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataBase64: typeof reader.result === 'string' ? reader.result : '',
            mimeType: file.type || (isWebpExt ? 'image/webp' : 'image/png'),
            label: file.name.replace(/\.(webp|png|jpe?g|gif)$/i, '').slice(0, 32) || 'Stiker',
          }),
        });
        const data = (await res.json()) as { stickers?: WaStickerItem[]; error?: string };
        if (!res.ok) {
          setErrorMsg(data.error || 'Gagal mengunggah stiker.');
          return;
        }
        if (Array.isArray(data.stickers)) setStickers(data.stickers);
        setStickerNote('Stiker tersimpan.');
      } catch {
        setErrorMsg('Gagal mengunggah stiker.');
      } finally {
        setStickerBusy(false);
      }
    };
    reader.onerror = () => {
      setErrorMsg('Gagal membaca file stiker.');
      setStickerBusy(false);
    };
    reader.readAsDataURL(file);
  };

  const handleRenameSticker = async (id: string, nextLabel: string) => {
    const cleaned = nextLabel.trim();
    if (!cleaned) return;
    try {
      const res = await fetch(`/api/whatsapp/stickers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: cleaned }),
      });
      const data = (await res.json()) as { stickers?: WaStickerItem[] };
      if (res.ok && Array.isArray(data.stickers)) setStickers(data.stickers);
    } catch {
      // ignore
    }
  };

  const handleDeleteSticker = async (id: string) => {
    try {
      const res = await fetch(`/api/whatsapp/stickers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { stickers?: WaStickerItem[] };
      if (res.ok && Array.isArray(data.stickers)) setStickers(data.stickers);
    } catch {
      // ignore
    }
  };

  const handleImportStickerly = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = stickerlyInput.trim();
    if (!q) {
      setErrorMsg('Tempel link/kode Sticker.ly atau ketik kata kunci (contoh: meme indo).');
      return;
    }
    setErrorMsg(null);
    setStickerNote(null);
    setStickerlyBusy(true);
    try {
      const res = await fetch('/api/whatsapp/stickers/stickerly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queryOrUrl: q, limit: 6 }),
      });
      const data = (await res.json()) as {
        added?: number;
        packName?: string;
        stickers?: WaStickerItem[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengambil stiker dari Sticker.ly.');
        return;
      }
      if (Array.isArray(data.stickers)) setStickers(data.stickers);
      setStickerlyInput('');
      setStickerNote(`Berhasil impor ${data.added ?? 0} stiker dari pack "${data.packName || 'Sticker.ly'}".`);
    } catch {
      setErrorMsg('Gagal menghubungi server Sticker.ly.');
    } finally {
      setStickerlyBusy(false);
    }
  };

  const handleConnect = async (e?: React.FormEvent, opts?: { forceReset?: boolean }) => {
    e?.preventDefault();
    setErrorMsg(null);
    if (mode === 'pairing' && phoneInput.replace(/\D/g, '').length < 8) {
      setErrorMsg('Masukkan nomor WhatsApp yang valid, contoh 6281234567890.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          phoneNumber: phoneInput.trim(),
          forceReset: Boolean(opts?.forceReset),
        }),
      });
      const data = (await res.json()) as WaStatusState & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memulai koneksi WhatsApp.');
      } else {
        setWaState(data);
        setShowRelinkForm(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Koneksi gagal.');
    } finally {
      setBusy(false);
    }
  };

  const handleResumeSession = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'resume' }),
      });
      const data = (await res.json()) as WaStatusState & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menyambung ulang sesi tersimpan.');
      } else {
        setWaState(data);
        setShowRelinkForm(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyambung ulang.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setErrorMsg(null);
    setConfirmLogout(false);
    try {
      const res = await fetch('/api/whatsapp/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetAuth: true }),
      });
      const data = (await res.json()) as WaStatusState;
      setWaState(data);
      setShowRelinkForm(false);
    } catch {
      setErrorMsg('Gagal memutus sesi WhatsApp.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (
    field: 'agentEnabled' | 'autoProcess' | 'ownerReviewBeforeSend',
    value: boolean,
  ) => {
    try {
      const res = await fetch('/api/whatsapp/toggle-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
      if (res.ok) {
        const data = (await res.json()) as WaStatusState;
        setWaState(data);
      }
    } catch {
      // ignore
    }
  };

  const handleCopyCode = async () => {
    if (!waState?.pairingCode) return;
    try {
      await navigator.clipboard.writeText(waState.pairingCode.replace(/-/g, ''));
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const isConnected = waState?.status === 'connected';
  const statusLabel =
    waState?.status === 'connected'
      ? 'Terhubung'
      : waState?.status === 'pairing'
        ? 'Masukkan Kode di WhatsApp'
        : waState?.status === 'qr'
          ? 'Scan QR di WhatsApp'
          : waState?.status === 'connecting'
            ? 'Menghubungkan...'
            : 'Belum Terhubung';

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-5 text-zinc-900 dark:text-zinc-100">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">Tautan WhatsApp</h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {statusLabel}
            {isConnected && waState?.connectedName ? ` · ${waState.connectedName}` : ''}
          </p>
        </div>

        {(onOpenAdmin || onOpenDashboard) && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
              >
                WhatsApp Admin
              </button>
            )}
            {onOpenDashboard && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
              >
                Buka Dashboard
              </button>
            )}
          </div>
        )}
      </div>

      {/* Error Banner */}
      {(errorMsg || waState?.lastError) && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg || waState?.lastError}
        </div>
      )}

      {/* Connection Surface */}
      {!isConnected ? (
        waState?.hasSavedSession && !showRelinkForm ? (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  {waState.status === 'connecting' ? (
                    <RefreshCw className="h-5 w-5 animate-spin" />
                  ) : (
                    <MessageCircle className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {waState.savedName || 'Sesi WhatsApp Tersimpan'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums truncate">
                    {waState.savedPhone || waState.phoneNumber || 'Nomor tersimpan'}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    {waState.status === 'connecting'
                      ? `Menyambung ulang otomatis tanpa kode pairing${
                          (waState.reconnectAttempts || 0) > 0 ? ` (percobaan ${waState.reconnectAttempts})` : ''
                        }...`
                      : 'Sesi masih tersimpan — langsung sambung ulang tanpa perlu masukin kode.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy || waState.status === 'connecting'}
                  onClick={() => void handleResumeSession()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy || waState.status === 'connecting' ? 'animate-spin' : ''}`} />
                  <span>{waState.status === 'connecting' ? 'Menyambungkan...' : 'Hubungkan Ulang'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowRelinkForm(true);
                    setErrorMsg(null);
                  }}
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700/60 whitespace-nowrap"
                >
                  Ganti Nomor
                </button>
              </div>
            </div>
          </div>
        ) : (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-4">
          {waState?.hasSavedSession && showRelinkForm && (
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Meminta kode/QR baru akan mengganti sesi tersimpan ({waState.savedPhone || waState.savedName}).
              </span>
              <button
                type="button"
                onClick={() => setShowRelinkForm(false)}
                className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 underline underline-offset-2 shrink-0"
              >
                Batal
              </button>
            </div>
          )}

          {/* Method Switch */}
          <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800/80 p-1 gap-1">
            <button
              type="button"
              onClick={() => setMode('pairing')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                mode === 'pairing'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Kode Pairing</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('qr')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                mode === 'qr'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>Scan QR</span>
            </button>
          </div>

          {mode === 'pairing' ? (
            <form onSubmit={(e) => void handleConnect(e, { forceReset: Boolean(waState?.hasSavedSession) })} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="Nomor WhatsApp (cth: 6281234567890)"
                  className="h-11 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 text-sm font-mono tabular-nums placeholder:font-sans placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white px-5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50 whitespace-nowrap"
                >
                  {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Smartphone className="h-3.5 w-3.5" />}
                  <span>Minta Kode</span>
                </button>
              </div>

              {waState?.pairingCode && (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 py-5 px-4">
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Buka WhatsApp → Perangkat Tertaut → Tautkan dengan nomor telepon
                  </span>
                  <div className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.22em] tabular-nums text-zinc-900 dark:text-white">
                    {waState.pairingCode}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                  >
                    {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedCode ? 'Tersalin' : 'Salin Kode'}</span>
                  </button>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConnect(undefined, { forceReset: Boolean(waState?.hasSavedSession) })}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white px-5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
              >
                {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />}
                <span>Tampilkan QR Code</span>
              </button>

              {waState?.qrDataUrl && (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white py-5 px-4">
                  <img
                    src={waState.qrDataUrl}
                    alt="QR Code WhatsApp"
                    className="h-52 w-52 rounded-lg object-contain"
                  />
                  <span className="text-xs text-zinc-600">Scan dari WhatsApp → Perangkat Tertaut</span>
                </div>
              )}
            </div>
          )}
        </div>
        )
      ) : (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{waState.connectedName || 'WhatsApp Aktif'}</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums truncate">
                  {waState.phoneNumber || waState.connectedJid?.split('@')[0]}
                </p>
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                  Sesi tersimpan otomatis · sambung ulang sendiri jika koneksi sempat turun
                </p>
              </div>
            </div>

            {confirmLogout ? (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Hapus sesi?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmLogout(false)}
                  className="inline-flex min-h-[36px] items-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex min-h-[36px] items-center rounded-xl bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Ya, Keluar
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmLogout(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Putuskan</span>
              </button>
            )}
          </div>

          <div className="h-px bg-zinc-200/70 dark:bg-zinc-800" />

          {/* Clean Operational Toggle */}
          <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5">
            <div>
              <span className="block text-xs font-semibold">AI Balas & Terima Order Otomatis</span>
              <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                Negosiasi santai di WhatsApp lalu rangkum fitur klien ke Dashboard
              </span>
            </div>
            <input
              type="checkbox"
              checked={waState.agentEnabled}
              onChange={(e) => void handleToggle('agentEnabled', e.target.checked)}
              className="h-4 w-4 shrink-0 accent-zinc-900 dark:accent-white"
            />
          </label>
        </div>
      )}

      {/* Owner's Sticker Collection for Human-like AI Agent Replies */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              <SmilePlus className="h-3.5 w-3.5 text-zinc-500" />
              <span>Stiker AI Agent</span>
              <span className="font-mono text-[11px] font-normal text-zinc-400 tabular-nums">
                {stickers.length}/50
              </span>
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              AI agent otomatis ambil stiker WebP asli dari Sticker.ly saat diminta. Kamu juga bisa simpan pack favorit di sini.
            </p>
          </div>
          <input
            ref={stickerInputRef}
            type="file"
            accept="image/webp,image/png,image/jpeg,image/gif,.webp"
            onChange={handleUploadSticker}
            className="hidden"
          />
          <button
            type="button"
            disabled={stickerBusy}
            onClick={() => stickerInputRef.current?.click()}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
          >
            {stickerBusy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            <span>Unggah</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleImportStickerly(e)} className="flex items-center gap-2">
          <input
            type="text"
            value={stickerlyInput}
            onChange={(e) => setStickerlyInput(e.target.value)}
            placeholder="Link/kode Sticker.ly atau kata kunci (cth: meme indo)"
            disabled={stickerlyBusy}
            className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={stickerlyBusy || !stickerlyInput.trim()}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-[#0B0F17] dark:bg-zinc-100 px-3 text-xs font-semibold text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50"
          >
            {stickerlyBusy && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
            <span>Ambil Sticker.ly</span>
          </button>
        </form>

        {stickerNote && (
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{stickerNote}</p>
        )}

        {stickers.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
            AI agent sudah langsung ambil stiker dari Sticker.ly. Opsional: impor pack di atas biar tersimpan di sini.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {stickers.map((stk) => (
              <div
                key={stk.id}
                className="relative flex flex-col items-center gap-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-2.5"
              >
                <button
                  type="button"
                  onClick={() => void handleDeleteSticker(stk.id)}
                  aria-label="Hapus stiker"
                  className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-red-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <img
                  src={stk.imageUrl}
                  alt={stk.label}
                  className="h-16 w-16 object-contain"
                />
                <input
                  type="text"
                  defaultValue={stk.label}
                  placeholder="Label (cth: ok, ketawa)"
                  onBlur={(e) => {
                    if (e.target.value.trim() && e.target.value.trim() !== stk.label) {
                      void handleRenameSticker(stk.id, e.target.value);
                    }
                  }}
                  className="w-full rounded-lg bg-zinc-100 dark:bg-zinc-900 px-2 py-1 text-center text-[11px] font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Buyer Chats */}
      {waState?.recentChats && waState.recentChats.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Percakapan Terbaru</h3>
          <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            {waState.recentChats.map((chat) => (
              <div key={chat.jid} className="p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold truncate">{chat.buyerName}</span>
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">{chat.phone}</span>
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 line-clamp-1">Pembeli: {chat.lastMessage}</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1">Agent: {chat.lastReply}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
