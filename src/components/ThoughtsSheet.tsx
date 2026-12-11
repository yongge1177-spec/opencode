import { useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Bot, Check, FileEdit, Lightbulb, Search, Terminal } from 'lucide-react';
import type { ChatMessageEntry, Part } from '../lib/opencode';
import { sanitizeThoughtBlocks, sanitizeThoughtSummaryLabel } from '../lib/sanitizeThoughts';

interface ThoughtsSheetProps {
  entry: ChatMessageEntry | null;
  isStreaming: boolean;
  onClose: () => void;
}

interface GroupedToolRow {
  key: string;
  kind: 'command' | 'edit' | 'read' | 'other';
  running: boolean;
  label: string;
}

interface AgentTaskRow {
  key: string;
  name: string;
  desc: string;
  running: boolean;
}

function renderBoldInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((chunk, i) => {
    if (chunk.startsWith('**') && chunk.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-zinc-900 dark:text-white">
          {chunk.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{chunk.replace(/\*\*/g, '')}</span>;
  });
}

export function ThoughtsSheet({ entry, isStreaming, onClose }: ThoughtsSheetProps) {
  const timeline = useMemo(() => {
    if (!entry || !Array.isArray(entry.parts)) {
      return {
        thoughtBlocks: [] as string[],
        toolRows: [] as GroupedToolRow[],
        agentRows: [] as AgentTaskRow[],
      };
    }

    const reasoningTexts: string[] = [];
    const toolParts: Extract<Part, { type: 'tool' }>[] = [];

    for (const part of entry.parts) {
      if (!part) continue;
      if (part.type === 'reasoning' && part.text?.trim()) {
        reasoningTexts.push(part.text.trim());
      } else if (part.type === 'tool') {
        toolParts.push(part);
      }
    }

    const thoughtBlocks = sanitizeThoughtBlocks(reasoningTexts, 6);

    const agentRows: AgentTaskRow[] = [];
    const toolRows: GroupedToolRow[] = [];
    const buckets: Record<'command' | 'edit' | 'read' | 'other', Extract<Part, { type: 'tool' }>[]> = {
      command: [],
      edit: [],
      read: [],
      other: [],
    };

    for (const tool of toolParts) {
      const name = (tool.tool || '').toLowerCase();
      if (name === 'task' || name.includes('subagent') || name.endsWith('_task')) {
        const input = tool.state?.input || {};
        const subagent =
          typeof input.subagent_type === 'string'
            ? input.subagent_type
            : typeof input.agent === 'string'
              ? input.agent
              : 'agent';
        const rawDesc =
          typeof input.description === 'string'
            ? input.description
            : tool.state.status === 'completed' && tool.state.title
              ? tool.state.title
              : 'Menjalankan tugas';
        agentRows.push({
          key: tool.id,
          name: subagent.replace(/^@/, ''),
          desc: sanitizeThoughtSummaryLabel(rawDesc),
          running: tool.state.status === 'running' || tool.state.status === 'pending',
        });
      } else if (name.includes('bash') || name.includes('shell') || name.includes('command')) {
        buckets.command.push(tool);
      } else if (
        name.includes('write') ||
        name.includes('edit') ||
        name.includes('create') ||
        name.includes('patch') ||
        name.includes('fetch_asset')
      ) {
        buckets.edit.push(tool);
      } else if (
        name.includes('read') ||
        name.includes('list') ||
        name.includes('glob') ||
        name.includes('grep') ||
        name.includes('find') ||
        name.includes('inspect_website') ||
        name.includes('extract_web_assets') ||
        name.includes('browse_') ||
        name.includes('search_images') ||
        name.includes('websearch') ||
        name.includes('webfetch')
      ) {
        buckets.read.push(tool);
      } else {
        buckets.other.push(tool);
      }
    }

    if (buckets.command.length > 0) {
      const running = buckets.command.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'command',
        kind: 'command',
        running,
        label: `${running ? 'Sedang menjalankan' : 'Menjalankan'} ${buckets.command.length} perintah`,
      });
    }

    if (buckets.read.length > 0) {
      const running = buckets.read.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'read',
        kind: 'read',
        running,
        label: `${running ? 'Sedang membaca' : 'Membaca'} ${buckets.read.length} file`,
      });
    }

    if (buckets.edit.length > 0) {
      const running = buckets.edit.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'edit',
        kind: 'edit',
        running,
        label: `${running ? 'Sedang mengedit' : 'Mengedit'} ${buckets.edit.length} file`,
      });
    }

    if (buckets.other.length > 0) {
      const running = buckets.other.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'other',
        kind: 'other',
        running,
        label: `${running ? 'Sedang memproses' : 'Menyelesaikan'} ${buckets.other.length} langkah`,
      });
    }

    if (
      reasoningTexts.length > 0 &&
      thoughtBlocks.length === 0 &&
      toolRows.length === 0 &&
      agentRows.length === 0
    ) {
      thoughtBlocks.push('Menyiapkan struktur dan logika implementasi.');
    }

    return { thoughtBlocks, toolRows, agentRows };
  }, [entry]);

  return (
    <AnimatePresence>
      {entry && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/35"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="relative z-10 flex max-h-[78dvh] w-full max-w-xl flex-col rounded-t-[28px] bg-white dark:bg-[#111622] shadow-2xl"
          >
            {/* Grab Handle */}
            <div className="flex justify-center pt-3 pb-1.5">
              <span className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            {/* Centered Title matching reference */}
            <div className="px-6 pt-1 pb-3 text-center">
              <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                Thoughts
              </h2>
            </div>

            {/* Scrollable Clean Vertical Timeline */}
            <div className="flex-1 overflow-y-auto px-6 pb-10 pt-1 space-y-4">
              {timeline.thoughtBlocks.length === 0 &&
              timeline.toolRows.length === 0 &&
              timeline.agentRows.length === 0 ? (
                <div className="flex items-center gap-3 text-[15px] text-zinc-500 dark:text-zinc-400 py-2">
                  <Lightbulb className="h-4.5 w-4.5 shrink-0 text-zinc-500" />
                  <span>{isStreaming ? 'Sedang memikirkan langkah terbaik...' : 'Diproses secara langsung.'}</span>
                </div>
              ) : (
                <>
                  {timeline.agentRows.length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        <span>Agents Activity</span>
                        <span>
                          {timeline.agentRows.filter((a) => a.running).length > 0
                            ? `${timeline.agentRows.filter((a) => a.running).length} working · ${timeline.agentRows.length} total`
                            : `${timeline.agentRows.length} done`}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {timeline.agentRows.map((ag, idx) => (
                          <motion.div
                            key={ag.key}
                            initial={{ opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: Math.min(idx * 0.03, 0.18), duration: 0.18 }}
                            className="flex items-center justify-between gap-2.5 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Bot className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
                                @{ag.name}
                              </span>
                              <span className="truncate text-zinc-500 dark:text-zinc-400">
                                {ag.desc}
                              </span>
                            </div>
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                ag.running
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                              }`}
                            >
                              {ag.running ? (
                                <>
                                  <span className="relative flex h-2 w-2 items-center justify-center">
                                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 animate-horus-pulse-ring" />
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  </span>
                                  Working
                                </>
                              ) : (
                                <>
                                  <Check className="h-2.5 w-2.5" />
                                  Done
                                </>
                              )}
                            </span>
                          </motion.div>
                        ))}
                      </div>
                    </motion.div>
                  )}

                  {timeline.thoughtBlocks.map((block, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(idx * 0.035, 0.2), duration: 0.2 }}
                      className="flex items-start gap-3.5"
                    >
                      {idx === 0 ? (
                        <Lightbulb className="mt-0.5 h-4.5 w-4.5 shrink-0 text-zinc-600 dark:text-zinc-300" />
                      ) : (
                        <span className="mt-2 mx-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500 dark:bg-zinc-400" />
                      )}
                      <p className="text-[15px] leading-relaxed text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap break-words">
                        {renderBoldInline(block)}
                      </p>
                    </motion.div>
                  ))}

                  {timeline.toolRows.map((row, idx) => {
                    const Icon =
                      row.kind === 'command'
                        ? Terminal
                        : row.kind === 'edit'
                          ? FileEdit
                          : row.kind === 'read'
                            ? Search
                            : Lightbulb;
                    return (
                      <motion.div
                        key={row.key}
                        initial={{ opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: Math.min(idx * 0.03, 0.16), duration: 0.18 }}
                        className={`flex items-center gap-3.5 text-[15px] ${
                          row.running
                            ? 'text-zinc-400 dark:text-zinc-500'
                            : 'text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <Icon className="h-4.5 w-4.5 shrink-0 opacity-75" />
                        <span>{row.label}</span>
                      </motion.div>
                    );
                  })}
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
