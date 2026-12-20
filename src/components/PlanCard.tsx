import { useMemo, useState, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';

export interface PlanCardActions {
  onApprove: () => void;
  onReject: (reason: string) => void;
  disabled?: boolean;
}

/** Kartu PRD: dokumen dipecah per judul "## " menjadi tab, dengan tombol Approve / Reject di bawahnya. */
export function PlanCard({
  content,
  renderBody,
  actions,
}: {
  content: string;
  renderBody: (text: string) => ReactNode;
  actions?: PlanCardActions;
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
  const [decision, setDecision] = useState<'approved' | 'rejected' | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  if (sections.length === 0) return null;
  const current = sections[Math.min(active, sections.length - 1)];

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-3xl border border-zinc-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900">
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white">PRD</span>
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{sections.length} bagian</span>
      </div>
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
      <div className="min-w-0 max-w-full max-h-[60dvh] overflow-y-auto overflow-x-hidden px-4 py-3">{renderBody(current.body.join('\n'))}</div>
      {actions && (
        <div className="border-t border-zinc-100 dark:border-zinc-800 px-4 py-3">
          {decision === 'approved' ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Check className="h-4 w-4" /> Disetujui. Masuk ke mode Build…
            </div>
          ) : decision === 'rejected' ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              <X className="h-4 w-4" /> Ditolak. PRD sedang direvisi…
            </div>
          ) : rejecting ? (
            <div className="space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                autoFocus
                placeholder="Apa yang harus diubah? (fitur, layar, warna, urutan…)"
                className="w-full resize-none rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejecting(false)}
                  className="min-h-[40px] flex-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={actions.disabled || !reason.trim()}
                  onClick={() => {
                    setDecision('rejected');
                    actions.onReject(reason.trim());
                  }}
                  className="min-h-[40px] flex-1 rounded-full bg-zinc-900 dark:bg-white text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                >
                  Kirim revisi
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={actions.disabled}
                onClick={() => setRejecting(true)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full border border-zinc-300 dark:border-zinc-600 text-sm font-semibold text-zinc-800 dark:text-zinc-100 disabled:opacity-40"
              >
                <X className="h-4 w-4" /> Reject
              </button>
              <button
                type="button"
                disabled={actions.disabled}
                onClick={() => {
                  setDecision('approved');
                  actions.onApprove();
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 text-sm font-semibold text-white disabled:opacity-40"
              >
                <Check className="h-4 w-4" /> Approve
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
