import { useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { FileEdit, Lightbulb, Search, Terminal } from 'lucide-react';
import type { ChatMessageEntry, Part } from '../lib/opencode';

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
    return <span key={i}>{chunk}</span>;
  });
}

export function ThoughtsSheet({ entry, isStreaming, onClose }: ThoughtsSheetProps) {
  const timeline = useMemo(() => {
    if (!entry) return { thoughtBlocks: [] as string[], toolRows: [] as GroupedToolRow[] };

    const reasoningTexts: string[] = [];
    const toolParts: Extract<Part, { type: 'tool' }>[] = [];

    for (const part of entry.parts) {
      if (part.type === 'reasoning' && part.text?.trim()) {
        reasoningTexts.push(part.text.trim());
      } else if (part.type === 'tool') {
        toolParts.push(part);
      }
    }

    // Split reasoning into clean scannable paragraphs/bullets
    const thoughtBlocks: string[] = [];
    for (const raw of reasoningTexts) {
      const paragraphs = raw
        .split(/\n{2,}/)
        .map((p) => p.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean);
      for (const p of paragraphs) {
        thoughtBlocks.push(p);
      }
    }

    // Group tool actions cleanly (e.g., Running/Ran 1 commands, Editing 1 files)
    const toolRows: GroupedToolRow[] = [];
    const buckets: Record<'command' | 'edit' | 'read' | 'other', Extract<Part, { type: 'tool' }>[]> = {
      command: [],
      edit: [],
      read: [],
      other: [],
    };

    for (const tool of toolParts) {
      const name = (tool.tool || '').toLowerCase();
      if (name.includes('bash') || name.includes('shell') || name.includes('command')) {
        buckets.command.push(tool);
      } else if (name.includes('write') || name.includes('edit') || name.includes('create') || name.includes('patch')) {
        buckets.edit.push(tool);
      } else if (name.includes('read') || name.includes('list') || name.includes('glob') || name.includes('grep') || name.includes('find')) {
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
        label: `${running ? 'Running' : 'Ran'} ${buckets.command.length} commands`,
      });
    }

    if (buckets.read.length > 0) {
      const running = buckets.read.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'read',
        kind: 'read',
        running,
        label: `${running ? 'Reading' : 'Read'} ${buckets.read.length} files`,
      });
    }

    if (buckets.edit.length > 0) {
      const running = buckets.edit.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'edit',
        kind: 'edit',
        running,
        label: `${running ? 'Editing' : 'Edited'} ${buckets.edit.length} files`,
      });
    }

    if (buckets.other.length > 0) {
      const running = buckets.other.some((t) => t.state.status === 'running' || t.state.status === 'pending');
      toolRows.push({
        key: 'other',
        kind: 'other',
        running,
        label: `${running ? 'Running' : 'Completed'} ${buckets.other.length} steps`,
      });
    }

    return { thoughtBlocks, toolRows };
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
            <div className="flex-1 overflow-y-auto px-6 pb-8 pt-1 space-y-4">
              {timeline.thoughtBlocks.length === 0 && timeline.toolRows.length === 0 ? (
                <div className="flex items-center gap-3 text-[15px] text-zinc-500 dark:text-zinc-400 py-2">
                  <Lightbulb className="h-4.5 w-4.5 shrink-0 text-zinc-500" />
                  <span>{isStreaming ? 'Thinking through the request...' : 'Processed directly.'}</span>
                </div>
              ) : (
                <>
                  {timeline.thoughtBlocks.map((block, idx) => (
                    <div key={idx} className="flex items-start gap-3.5">
                      {idx === 0 ? (
                        <Lightbulb className="mt-0.5 h-4.5 w-4.5 shrink-0 text-zinc-600 dark:text-zinc-300" />
                      ) : (
                        <span className="mt-2 mx-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500 dark:bg-zinc-400" />
                      )}
                      <p className="text-[15px] leading-relaxed text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap break-words">
                        {renderBoldInline(block)}
                      </p>
                    </div>
                  ))}

                  {timeline.toolRows.map((row) => {
                    const Icon =
                      row.kind === 'command'
                        ? Terminal
                        : row.kind === 'edit'
                          ? FileEdit
                          : row.kind === 'read'
                            ? Search
                            : Lightbulb;
                    return (
                      <div
                        key={row.key}
                        className={`flex items-center gap-3.5 text-[15px] ${
                          row.running
                            ? 'text-zinc-400 dark:text-zinc-500'
                            : 'text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <Icon className="h-4.5 w-4.5 shrink-0 opacity-75" />
                        <span>{row.label}</span>
                      </div>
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
