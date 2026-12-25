import { Download, ImagePlus, Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { Part } from '../lib/opencode';

export interface WebCapture {
  type: 'image' | 'video' | 'apk' | 'apk-form';
  folder?: string;
  iconPath?: string;
  dir: string;
  path: string;
  title: string;
  url: string;
}

export function collectWebCaptures(parts: Part[]): WebCapture[] {
  const out: WebCapture[] = [];
  for (const part of parts) {
    if (part.type !== 'tool' || !/web_(screenshot|record)|build_apk/.test(part.tool || '')) continue;
    const output = (part.state as { output?: unknown } | undefined)?.output;
    if (typeof output !== 'string') continue;
    const line = output.match(/^HORUS_CAPTURE (\{.*\})$/m);
    if (!line) continue;
    try {
      out.push(JSON.parse(line[1]) as WebCapture);
    } catch {
      // output terpotong: lewati
    }
  }
  return out;
}

export function WebCaptureCards({ items }: { items: WebCapture[] }) {
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3">
      {items.map((item) => {
        const src = `/api/workspace/file?dir=${encodeURIComponent(item.dir)}&path=${encodeURIComponent(item.path)}`;
        if (item.type === 'apk-form') return <ApkFormCard key={item.path} item={item} />;
        if (item.type === 'apk') {
          return (
            <a
              key={item.path}
              href={`${src}&download=1`}
              download={item.path.split('/').pop()}
              className="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2.5"
            >
              <img src="/assets/file-icons/apk.png" alt="" className="h-9 w-9" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-zinc-800 dark:text-zinc-100">
                {item.path.split('/').pop()}
              </span>
              <Download className="h-4 w-4 text-zinc-500" />
            </a>
          );
        }
        return (
          <figure
            key={item.path}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
          >
            {item.type === 'video' ? (
              <video src={src} controls playsInline preload="metadata" className="block max-h-[420px] w-full bg-black" />
            ) : (
              <div className="max-h-[420px] overflow-y-auto">
                <img src={src} alt={`Screenshot ${item.title}`} loading="lazy" className="block w-full" />
              </div>
            )}
            <figcaption className="flex items-center gap-2 px-3 py-2">
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-600 dark:text-zinc-300"
              >
                {item.title}
              </a>
              <a
                href={`${src}&download=1`}
                aria-label="Unduh"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"
              >
                <Download className="h-3.5 w-3.5" />
              </a>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

// Potong tengah jadi persegi 192px supaya pas untuk ikon APK dan ekspor ke PNG
async function toIconDataUrl(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192);
  return canvas.toDataURL('image/png');
}

function ApkFormCard({ item }: { item: WebCapture }) {
  const storageKey = `horus-${item.path}`;
  const [name, setName] = useState(item.title || 'App Saya');
  const [icon, setIcon] = useState('');
  const [usePresetIcon, setUsePresetIcon] = useState(Boolean(item.iconPath));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [built, setBuilt] = useState(() => localStorage.getItem(storageKey) || '');

  const presetIconUrl =
    usePresetIcon && item.iconPath
      ? `/api/workspace/file?dir=${encodeURIComponent(item.dir)}&path=${encodeURIComponent(item.iconPath)}`
      : '';

  const pickIcon = async (file?: File) => {
    if (!file) return;
    try {
      setError('');
      setUsePresetIcon(false);
      setIcon(await toIconDataUrl(file));
    } catch {
      setError('Gambar itu tidak bisa dibaca, coba gambar lain.');
    }
  };

  const build = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/workspace/make-apk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dir: item.dir,
          folder: item.folder,
          url: item.url,
          name: name.trim(),
          icon: icon ? icon.split(',')[1] : undefined,
          iconPath: !icon && usePresetIcon ? item.iconPath : undefined,
        }),
      });
      const data = (await res.json()) as { path?: string; error?: string };
      if (!res.ok || !data.path) throw new Error(data.error || 'Gagal membuat APK');
      localStorage.setItem(storageKey, data.path);
      setBuilt(data.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat APK');
    } finally {
      setBusy(false);
    }
  };

  const fileName = built.split('/').pop() || '';
  const shownIcon = icon || presetIconUrl;
  return (
    <div className="w-full max-w-sm space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3.5">
      <p className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-100">Buat APK</p>
      <div className="flex items-center gap-3">
        <label className="flex h-16 w-16 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 text-zinc-500">
          {shownIcon ? <img src={shownIcon} alt="Ikon aplikasi" className="h-full w-full object-cover" /> : <ImagePlus className="h-5 w-5" />}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => void pickIcon(e.target.files?.[0])} />
        </label>
        <label className="min-w-0 flex-1 text-[11px] text-zinc-500">
          Nama aplikasi
          <input
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-[14px] text-zinc-900 dark:text-zinc-100"
          />
        </label>
      </div>
      <p className="text-[11px] text-zinc-500">
        {presetIconUrl && !icon
          ? 'Ikon asli APK terisi otomatis. Ketuk kotak ikon bila ingin ganti dari galeri.'
          : 'Ketuk kotak ikon untuk memilih gambar dari galeri.'}
      </p>
      {error && <p className="text-[12px] text-red-500">{error}</p>}
      <button
        type="button"
        onClick={() => void build()}
        disabled={busy || !name.trim()}
        className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full bg-zinc-900 dark:bg-white text-[13px] font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? 'Sedang membuat APK' : built ? 'Buat ulang APK' : 'Buat APK'}
      </button>
      {built && !busy && (
        <a
          href={`/api/workspace/file?dir=${encodeURIComponent(item.dir)}&path=${encodeURIComponent(built)}&download=1`}
          download={fileName}
          className="flex items-center justify-center gap-2 rounded-full border border-zinc-300 dark:border-zinc-700 py-2 text-[13px] font-semibold text-zinc-800 dark:text-zinc-100"
        >
          <Download className="h-4 w-4" />
          Download {fileName}
        </a>
      )}
    </div>
  );
}
