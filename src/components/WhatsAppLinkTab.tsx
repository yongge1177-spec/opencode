import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  MessageCircle,
  QrCode,
  RefreshCw,
  Smartphone,
} from 'lucide-react';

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
  agentEnabled: boolean;
  autoProcess: boolean;
  ownerReviewBeforeSend: boolean;
  previewTunnelUrl: string | null;
  lastError: string | null;
  recentChats: WaChatPreview[];
}

export function WhatsAppLinkTab({
  onOpenDashboard,
}: {
  onOpenDashboard?: () => void;
}) {
  const [waState, setWaState] = useState<WaStatusState | null>(null);
  const [mode, setMode] = useState<'pairing' | 'qr'>('pairing');
  const [phoneInput, setPhoneInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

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

  useEffect(() => {
    void fetchStatus();
    const intervalMs =
      waState?.status === 'connecting' || waState?.status === 'pairing' || waState?.status === 'qr'
        ? 1800
        : 5000;
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [fetchStatus, waState?.status]);

  const handleConnect = async (e?: React.FormEvent) => {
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
        body: JSON.stringify({ mode, phoneNumber: phoneInput.trim() }),
      });
      const data = (await res.json()) as WaStatusState & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memulai koneksi WhatsApp.');
      } else {
        setWaState(data);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Koneksi gagal.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/whatsapp/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetAuth: true }),
      });
      const data = (await res.json()) as WaStatusState;
      setWaState(data);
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

      {/* Error Banner */}
      {(errorMsg || waState?.lastError) && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg || waState?.lastError}
        </div>
      )}

      {/* Connection Surface */}
      {!isConnected ? (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-4">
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
            <form onSubmit={handleConnect} className="space-y-3">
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
                onClick={() => void handleConnect()}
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
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleDisconnect}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Putuskan</span>
            </button>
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
