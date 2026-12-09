import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  QrCode,
  RefreshCw,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';

interface MobileLinkSheetProps {
  open: boolean;
  onClose: () => void;
}

interface HealthCheckState {
  status: 'idle' | 'checking' | 'connected' | 'error';
  version?: string;
}

export function MobileLinkSheet({ open, onClose }: MobileLinkSheetProps) {
  const [qrMode, setQrMode] = useState<'apk' | 'web'>('apk');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'server' | 'deep' | 'web' | null>(null);
  const [health, setHealth] = useState<HealthCheckState>({ status: 'idle' });
  const [serverOrigin, setServerOrigin] = useState<string>('');

  const resolvedOrigin = useMemo(() => {
    if (serverOrigin) return serverOrigin;
    if (typeof window !== 'undefined') return window.location.origin;
    return 'http://localhost:3000';
  }, [serverOrigin]);

  const opencodeServerUrl = `${resolvedOrigin}/api/opencode`;
  const deepLinkUrl = `opencode://connect?url=${encodeURIComponent(opencodeServerUrl)}`;
  const webUrl = resolvedOrigin;
  const activeQrTarget = qrMode === 'apk' ? opencodeServerUrl : webUrl;

  const checkConnection = useCallback(async () => {
    setHealth({ status: 'checking' });
    try {
      const [linkRes, healthRes] = await Promise.all([
        fetch('/api/mobile-link').catch(() => null),
        fetch('/api/opencode/global/health'),
      ]);
      if (linkRes?.ok) {
        const linkData = (await linkRes.json()) as { webUrl?: string };
        if (linkData.webUrl) {
          setServerOrigin(linkData.webUrl.replace(/\/+$/, ''));
        }
      }
      if (!healthRes.ok) {
        setHealth({ status: 'error' });
        return;
      }
      const healthData = (await healthRes.json()) as { healthy?: boolean; version?: string };
      setHealth({
        status: healthData.healthy === false ? 'error' : 'connected',
        version: healthData.version,
      });
    } catch {
      setHealth({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void checkConnection();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, checkConnection]);

  useEffect(() => {
    if (!open || !activeQrTarget) return;
    let cancelled = false;
    void QRCode.toDataURL(activeQrTarget, {
      width: 240,
      margin: 2,
      color: {
        dark: '#09090B',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeQrTarget]);

  const handleCopy = (key: 'server' | 'deep' | 'web', text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleShare = async (url: string, title: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // user canceled or unsupported
      }
    }
    handleCopy(url === webUrl ? 'web' : 'server', url);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tautkan ke HP & APK OpenCode"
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
            className="relative z-10 flex max-h-[88dvh] w-full md:max-w-lg flex-col rounded-t-3xl md:rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden"
          >
            {/* Mobile grab handle */}
            <div className="flex justify-center pt-2.5 pb-1 md:hidden">
              <span className="h-1.5 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800/80 px-4 pt-2.5 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold tracking-tight">
                    Tautkan ke HP
                  </h2>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {health.status === 'checking' ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Memeriksa server OpenCode...</span>
                      </>
                    ) : health.status === 'connected' ? (
                      <>
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        <span>
                          Server aktif{health.version ? ` · OpenCode v${health.version}` : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        <span>Server OpenCode siap ditautkan</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup tautan HP"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 active:scale-95 transition-transform"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-safe">
              {/* QR Code Card */}
              <div className="rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 flex flex-col items-center text-center">
                <div className="mb-3 flex items-center gap-1.5 rounded-full bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 p-1">
                  <button
                    type="button"
                    onClick={() => setQrMode('apk')}
                    className={`min-h-[34px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                      qrMode === 'apk'
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    QR APK OpenCode
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrMode('web')}
                    className={`min-h-[34px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                      qrMode === 'web'
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    QR Web HP
                  </button>
                </div>

                {qrDataUrl ? (
                  <div className="rounded-2xl bg-white p-3 shadow-xs border border-zinc-200/70">
                    <img
                      src={qrDataUrl}
                      alt={qrMode === 'apk' ? 'QR Code Server OpenCode' : 'QR Code Web Horus'}
                      className="h-44 w-44 object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-44 w-44 items-center justify-center rounded-2xl bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800">
                    <QrCode className="h-10 w-10 text-zinc-400" />
                  </div>
                )}

                <p className="mt-3 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400 max-w-xs">
                  {qrMode === 'apk'
                    ? 'Scan QR ini dari aplikasi OpenCode di HP atau kamera HP untuk mengambil URL Server OpenCode.'
                    : 'Scan QR ini lewat kamera HP untuk langsung membuka Horus di browser HP.'}
                </p>
              </div>

              {/* OpenCode APK Server URL */}
              <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Link2 className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
                    <span className="font-display text-sm font-semibold">
                      URL Server untuk APK OpenCode
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void checkConnection()}
                    aria-label="Cek ulang koneksi"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${health.status === 'checking' ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 px-3 py-2.5 font-mono text-xs text-zinc-800 dark:text-zinc-200 break-all select-all">
                  {opencodeServerUrl}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('server', opencodeServerUrl)}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
                  >
                    {copiedKey === 'server' ? <Check className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedKey === 'server' ? 'URL Disalin' : 'Salin URL Server'}</span>
                  </button>

                  <a
                    href={deepLinkUrl}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-4 text-xs font-semibold text-zinc-800 dark:text-zinc-100 active:scale-95 transition-transform"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Buka APK</span>
                  </a>
                </div>
              </div>

              {/* Web Horus Link */}
              <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
                  <span className="font-display text-sm font-semibold">
                    Tautan Web Mobile
                  </span>
                </div>

                <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 px-3 py-2.5 font-mono text-xs text-zinc-800 dark:text-zinc-200 break-all select-all">
                  {webUrl}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('web', webUrl)}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 px-4 text-xs font-semibold text-zinc-800 dark:text-zinc-100 active:scale-95 transition-transform"
                  >
                    {copiedKey === 'web' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedKey === 'web' ? 'Tautan Disalin' : 'Salin Tautan Web'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShare(webUrl, 'Horus OpenCode')}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-4 text-xs font-semibold text-zinc-800 dark:text-zinc-100 active:scale-95 transition-transform"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Bagikan</span>
                  </button>
                </div>
              </div>

              {/* Short Guide */}
              <div className="rounded-2xl bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 py-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 space-y-1">
                <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                  Cara menautkan ke APK OpenCode di HP:
                </p>
                <p>1. Salin <strong>URL Server untuk APK OpenCode</strong> di atas atau scan QR Code.</p>
                <p>2. Di aplikasi OpenCode HP, buka menu Server / Remote Connection lalu tempel URL tersebut.</p>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
