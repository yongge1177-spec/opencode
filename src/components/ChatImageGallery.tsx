import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Expand, ExternalLink, ImageOff, X } from 'lucide-react';

export interface ChatImageItem {
  title: string;
  url: string;
  source?: string;
  sourceUrl?: string;
  description?: string;
}

function getDomainLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function splitImageAlt(rawAlt: string, url: string): { title: string; source: string; description: string } {
  const cleaned = rawAlt.trim();
  if (!cleaned) {
    return { title: '', source: getDomainLabel(url), description: '' };
  }
  const parts = cleaned.split('|').map((s) => s.trim());
  if (parts.length >= 3) {
    return {
      title: parts[0],
      source: parts[1] || getDomainLabel(url),
      description: parts.slice(2).join(' · '),
    };
  }
  if (parts.length === 2) {
    const second = parts[1];
    const looksLikeDomain = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(second) || /pinterest/i.test(second);
    return {
      title: parts[0],
      source: looksLikeDomain ? second : getDomainLabel(url),
      description: looksLikeDomain ? '' : second,
    };
  }
  return {
    title: cleaned,
    source: getDomainLabel(url),
    description: '',
  };
}

export function parseHorusImagesBlock(raw: string, hintTitle?: string): ChatImageItem[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).images)
        ? ((parsed as Record<string, unknown>).images as unknown[])
        : parsed && typeof parsed === 'object'
          ? [parsed]
          : [];

    const out: ChatImageItem[] = [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const url = typeof obj.url === 'string' ? obj.url.trim() : '';
      if (!/^https?:\/\//i.test(url)) continue;
      const title =
        typeof obj.title === 'string' && obj.title.trim()
          ? obj.title.trim()
          : typeof obj.alt === 'string' && obj.alt.trim()
            ? obj.alt.trim()
            : hintTitle || '';
      const source =
        typeof obj.source === 'string' && obj.source.trim()
          ? obj.source.trim()
          : getDomainLabel(url);
      const sourceUrl = typeof obj.sourceUrl === 'string' ? obj.sourceUrl.trim() : undefined;
      const description = typeof obj.description === 'string' ? obj.description.trim() : undefined;
      out.push({ title, url, source, sourceUrl, description });
    }
    if (out.length > 0) return out;
  } catch {
    // Fallback pipe-separated lines: Title | https://... | source | description
  }

  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  const items: ChatImageItem[] = [];
  for (const line of lines) {
    const parts = line.split('|').map((p) => p.trim());
    const urlPart = parts.find((p) => /^https?:\/\//i.test(p));
    if (!urlPart) continue;
    const title = parts[0] && parts[0] !== urlPart ? parts[0] : hintTitle || '';
    const extra = parts.filter((p) => p !== urlPart && p !== title);
    items.push({
      title,
      url: urlPart,
      source: extra[0] || getDomainLabel(urlPart),
      description: extra[1] || undefined,
    });
  }
  return items;
}

function buildInitialSrc(url: string): string {
  const trimmed = url.trim();
  if (/i\.pinimg\.com/i.test(trimmed)) {
    return `/api/image-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

const isVideoUrl = (url: string) => /\.(mp4|webm)(\?|$)/i.test(url);

export function ChatImageGallery({
  items,
  hintTitle,
}: {
  items: ChatImageItem[];
  hintTitle?: string;
}) {
  const [zoomed, setZoomed] = useState<ChatImageItem & { activeSrc: string } | null>(null);
  const [loadedMap, setLoadedMap] = useState<Record<string, boolean>>({});
  const [proxyRetryMap, setProxyRetryMap] = useState<Record<string, boolean>>({});
  const [failedMap, setFailedMap] = useState<Record<string, boolean>>({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const normalizedItems = useMemo(
    () =>
      items
        .filter((it) => /^https?:\/\//i.test(it.url))
        .slice(0, 12),
    [items],
  );

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomed]);

  if (normalizedItems.length === 0) return null;

  const isMulti = normalizedItems.length >= 2;

  const handleCopy = (url: string) => {
    void navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl((curr) => (curr === url ? null : curr)), 1600);
  };

  return (
    <div className="my-2.5 min-w-0 max-w-full space-y-2">
      {hintTitle && (
        <p className="font-display text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
          {hintTitle}
        </p>
      )}

      <div
        className={`grid gap-3 ${
          isMulti ? 'grid-cols-2' : 'grid-cols-1 max-w-md'
        }`}
      >
        {normalizedItems.map((item, idx) => {
          const key = `${idx}-${item.url}`;
          const initialSrc = buildInitialSrc(item.url);
          const proxyUrl = `/api/image-proxy?url=${encodeURIComponent(item.url)}`;
          const useProxy = Boolean(proxyRetryMap[key]);
          const activeSrc = useProxy ? proxyUrl : initialSrc;
          const isLoaded = Boolean(loadedMap[key]);
          const isFailed = Boolean(failedMap[key]);
          const sourceLabel = item.source || getDomainLabel(item.sourceUrl || item.url);

          return (
            <motion.div
              key={key}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(idx * 0.04, 0.2) }}
              className="flex min-w-0 flex-col gap-1.5"
            >
              {isFailed ? (
                <a
                  href={item.sourceUrl || item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/80 p-4 text-center ${
                    isMulti ? 'aspect-[4/3]' : 'aspect-[16/10]'
                  }`}
                >
                  <ImageOff className="h-5 w-5 text-zinc-400" />
                  <span className="line-clamp-2 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    {item.title || 'Buka gambar di sumber'}
                  </span>
                </a>
              ) : isVideoUrl(item.url) ? (
                <video
                  src={item.url}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => setFailedMap((prev) => ({ ...prev, [key]: true }))}
                  className={`w-full rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-black ${
                    isMulti ? 'aspect-[4/3]' : 'aspect-[16/10]'
                  }`}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setZoomed({ ...item, activeSrc })}
                  className={`group relative w-full overflow-hidden rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 text-left ${
                    isMulti ? 'aspect-[4/3]' : 'aspect-[16/10]'
                  }`}
                >
                  {!isLoaded && (
                    <div className="absolute inset-0 animate-pulse bg-zinc-200/70 dark:bg-zinc-800/70" />
                  )}
                  <img
                    src={activeSrc}
                    alt={item.title || 'Referensi gambar'}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    onLoad={() => setLoadedMap((prev) => ({ ...prev, [key]: true }))}
                    onError={() => {
                      if (!useProxy && activeSrc !== proxyUrl) {
                        setProxyRetryMap((prev) => ({ ...prev, [key]: true }));
                      } else {
                        setFailedMap((prev) => ({ ...prev, [key]: true }));
                        setLoadedMap((prev) => ({ ...prev, [key]: true }));
                      }
                    }}
                    className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                      isLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <span className="pointer-events-none absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                    <Expand className="h-3.5 w-3.5" />
                  </span>
                </button>
              )}

              {(item.title || sourceLabel || item.description) && (
                <div className="px-0.5 space-y-0.5">
                  {item.title && (
                    <p className="line-clamp-2 font-display text-[13.5px] font-semibold leading-snug text-zinc-950 dark:text-white">
                      {item.title}
                    </p>
                  )}
                  {item.description && (
                    <p className="line-clamp-2 text-[12.5px] leading-snug text-zinc-600 dark:text-zinc-300">
                      {item.description}
                    </p>
                  )}
                  <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                    {sourceLabel && <span className="truncate">{sourceLabel}</span>}
                    {sourceLabel && (item.sourceUrl || item.url) && <span aria-hidden="true">·</span>}
                    <a
                      href={item.sourceUrl || item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 font-medium text-zinc-700 dark:text-zinc-300 hover:underline"
                    >
                      <span>Sumber</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </div>
              )}
            </motion.div>
          );
        })}
      </div>

      <AnimatePresence>
        {zoomed &&
          createPortal(
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setZoomed(null)}
              className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
            >
              <button
                type="button"
                onClick={() => setZoomed(null)}
                aria-label="Tutup gambar"
                className="fixed top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>

              <motion.div
                initial={{ scale: 0.94, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.94, opacity: 0 }}
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[88dvh] max-w-3xl flex-col items-center gap-3"
              >
                <img
                  src={zoomed.activeSrc}
                  alt={zoomed.title || 'Preview gambar'}
                  referrerPolicy="no-referrer"
                  className="max-h-[68dvh] w-auto rounded-2xl object-contain shadow-2xl"
                />
                {(zoomed.title || zoomed.description) && (
                  <div className="max-w-lg text-center space-y-0.5">
                    {zoomed.title && (
                      <p className="text-sm font-semibold text-white">{zoomed.title}</p>
                    )}
                    {zoomed.description && (
                      <p className="text-xs text-zinc-300">{zoomed.description}</p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopy(zoomed.url)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/15 px-4 text-xs font-medium text-white hover:bg-white/25 transition-colors"
                  >
                    {copiedUrl === zoomed.url ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>URL Disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Salin URL Gambar</span>
                      </>
                    )}
                  </button>
                  <a
                    href={zoomed.sourceUrl || zoomed.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Buka Sumber</span>
                  </a>
                </div>
              </motion.div>
            </motion.div>,
            document.body,
          )}
      </AnimatePresence>
    </div>
  );
}
