import { useMemo, useState, type ReactNode } from 'react';

/** Kartu "Rencana": blueprint dipecah per judul "## " menjadi tab supaya chat tetap rapi. */
export function PlanCard({
  content,
  renderBody,
}: {
  content: string;
  renderBody: (text: string) => ReactNode;
}) {
  const sections = useMemo(() => {
    const out: Array<{ title: string; body: string[] }> = [];
    for (const line of content.split('\n')) {
      const heading = line.match(/^##\s+(.+)$/);
      if (heading) {
        out.push({ title: heading[1].replace(/\*\*/g, '').trim(), body: [] });
        continue;
      }
      if (out.length === 0) {
        if (!line.trim()) continue;
        out.push({ title: 'Ringkasan', body: [] });
      }
      out[out.length - 1].body.push(line);
    }
    return out;
  }, [content]);

  const [active, setActive] = useState(0);
  if (sections.length === 0) return null;
  const current = sections[Math.min(active, sections.length - 1)];

  return (
    <div className="min-w-0 overflow-hidden rounded-3xl border border-zinc-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900">
      <div className="px-4 pt-3 font-display text-[15px] font-semibold text-zinc-950 dark:text-white">Rencana</div>
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar border-b border-zinc-100 dark:border-zinc-800 px-4 py-2.5">
        {sections.map((section, i) => (
          <button
            key={`${section.title}-${i}`}
            type="button"
            onClick={() => setActive(i)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              i === active
                ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            {section.title}
          </button>
        ))}
      </div>
      <div className="max-h-[60dvh] overflow-y-auto px-4 py-3">{renderBody(current.body.join('\n'))}</div>
    </div>
  );
}
