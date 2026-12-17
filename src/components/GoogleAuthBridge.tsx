import { useState } from 'react';
import { signInForAppHandoff } from '../lib/firebase';

/**
 * Halaman ini dibuka di browser HP (bukan di dalam APK). Login Google berjalan normal di sini,
 * lalu hasilnya dikirim balik ke APK lewat tautan horus-auth://callback.
 */
export function GoogleAuthBridge() {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [backLink, setBackLink] = useState('');

  const start = async () => {
    setState('busy');
    setMessage('');
    try {
      const { idToken, accessToken } = await signInForAppHandoff();
      const link = `horus-auth://callback?id_token=${encodeURIComponent(idToken)}&access_token=${encodeURIComponent(accessToken)}`;
      setBackLink(link);
      setState('done');
      window.location.href = link;
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error ? error.message : 'Login gagal');
    }
  };

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-white px-6 text-center text-zinc-900 dark:bg-[#0B0F17] dark:text-zinc-100">
      <h1 className="font-display text-xl font-semibold">Masuk ke Horus dengan Google</h1>
      {state === 'done' ? (
        <>
          <p className="max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
            Berhasil. Kalau app Horus tidak terbuka sendiri, tekan tombol di bawah.
          </p>
          <a
            href={backLink}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white"
          >
            Kembali ke Horus
          </a>
        </>
      ) : (
        <>
          <p className="max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
            Pilih akun Google-mu. Setelah itu kamu dikembalikan ke app Horus.
          </p>
          <button
            type="button"
            disabled={state === 'busy'}
            onClick={() => void start()}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-zinc-900 px-6 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900"
          >
            {state === 'busy' ? 'Membuka Google…' : 'Masuk dengan Google'}
          </button>
        </>
      )}
      {message && <p className="max-w-sm text-sm text-red-600 dark:text-red-400">{message}</p>}
    </main>
  );
}
