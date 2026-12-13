import { Download } from 'lucide-react';
import type { Part } from '../lib/opencode';

export interface WebCapture {
  type: 'image' | 'video';
  dir: string;
  path: string;
  title: string;
  url: string;
}

export function collectWebCaptures(parts: Part[]): WebCapture[] {
  const out: WebCapture[] = [];
  for (const part of parts) {
    if (part.type !== 'tool' || !/web_(screenshot|record)/.test(part.tool || '')) continue;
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
    <div className="flex flex-col gap-3">
      {items.map((item) => {
        const src = `/api/workspace/file?dir=${encodeURIComponent(item.dir)}&path=${encodeURIComponent(item.path)}`;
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
