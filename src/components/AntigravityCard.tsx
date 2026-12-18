import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, LogIn } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface AgyStatus {
  installed: boolean;
  installing: boolean;
  version: string;
  error: string;
  log?: string;
  signedIn: boolean | null;
  signInDetail: string;
}

/** Kartu Providers untuk Antigravity (agy): login dengan akun Google, lalu pilih model "Antigravity" di chat. */
export function AntigravityCard({ onConnected }: { onConnected: () => void }) {
  const [status, setStatus] = useState<AgyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (check: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/antigravity/status${check ? '?check=1' : ''}`);
      setStatus((await res.json()) as AgyStatus);
    } catch {
      setError('Server tidak terjangkau.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!status?.installing) return;
    const timer = setTimeout(() => void load(false), 4000);
    return () => clearTimeout(timer);
  }, [status, load]);

  const startLogin = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/antigravity/login/start', { method: 'POST' });
      const data = (await res.json()) as { url?: string; alreadySignedIn?: boolean; error?: string };
      if (data.alreadySignedIn) {
        setMessage('Sudah login. Pilih model Antigravity di chat.');
        void load(true);
        onConnected();
      } else if (data.url) {
        setUrl(data.url);
      } else {
        setError(data.error || 'Login gagal dimulai.');
      }
    } catch {
      setError('Server tidak terjangkau.');
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/antigravity/login/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (data.ok) {
        setUrl('');
        setCode('');
        setMessage('Terhubung. Pilih model Antigravity di chat.');
        await load(false);
        onConnected();
      } else {
        setError(data.error || 'Kode ditolak.');
      }
    } catch {
      setError('Server tidak terjangkau.');
    } finally {
      setBusy(false);
    }
  };

  const connected = status?.signedIn === true;

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <BrandLogo brand="antigravity" className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white">Antigravity (agy)</div>
          <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Masuk dengan akun Google, lalu pakai sebagai model di chat. Jatahnya ikut akun Google-mu.
          </div>
        </div>
        {connected && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <Check className="h-3.5 w-3.5" /> Terhubung
          </span>
        )}
      </div>

      {!status ? (
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Memeriksa…
        </div>
      ) : !status.installed ? (
        <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
          {status.installing ? (
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> agy sedang dipasang di server…
            </div>
          ) : (
            <>
              <div>{status.error ? `Pemasangan gagal: ${status.error}` : 'agy belum terpasang di server.'}</div>
              {status.log && (
                <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-100 dark:bg-zinc-800 p-2 text-[10px] leading-snug text-zinc-600 dark:text-zinc-300">
                  {status.log.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').slice(-700)}
                </pre>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await fetch('/api/antigravity/install', { method: 'POST' });
                    await new Promise((r) => setTimeout(r, 1200));
                  } catch {
                    setError('Server tidak terjangkau.');
                  }
                  setBusy(false);
                  void load(false);
                }}
                className="min-h-[44px] rounded-full bg-zinc-900 dark:bg-white px-5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
              >
                {busy ? 'Memasang…' : 'Pasang sekarang'}
              </button>
            </>
          )}
        </div>
      ) : url ? (
        <div className="space-y-2">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-zinc-900 dark:bg-white text-sm font-semibold text-white dark:text-zinc-900"
          >
            <ExternalLink className="h-4 w-4" /> Buka halaman login Google
          </a>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Masuk dengan akun Google, lalu salin kode yang muncul dan tempel di bawah.
          </div>
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={2}
            placeholder="Tempel kode otorisasi di sini"
            className="w-full resize-none rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                void fetch('/api/antigravity/login/cancel', { method: 'POST' });
                setUrl('');
                setCode('');
              }}
              className="min-h-[40px] flex-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy || !code.trim()}
              onClick={() => void sendCode()}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 text-xs font-semibold text-white disabled:opacity-40"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Kirim kode
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void startLogin()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-zinc-900 dark:bg-white px-5 text-sm font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
            {connected ? 'Masuk ulang' : 'Login dengan Google'}
          </button>
          {!connected && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void load(true)}
              className="min-h-[44px] rounded-full border border-zinc-300 dark:border-zinc-600 px-4 text-xs font-semibold text-zinc-700 dark:text-zinc-200 disabled:opacity-40"
            >
              Cek status login
            </button>
          )}
        </div>
      )}

      {status?.installed && status.signedIn === false && !url && status.signInDetail && (
        <div className="text-xs text-zinc-500 dark:text-zinc-400">Belum login: {status.signInDetail}</div>
      )}
      {message && <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{message}</div>}
      {error && <div className="text-xs font-medium text-red-600 dark:text-red-400">{error}</div>}
    </div>
  );
}
