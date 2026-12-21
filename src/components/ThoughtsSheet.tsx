import { normalizeThoughtParts, splitActivityBlocks } from '../lib/activityBlocks';
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronRight, X } from 'lucide-react';
import type { ChatMessageEntry } from '../lib/opencode';
import {
  buildConnectedTimeline,
  buildTimelineSheetTitle,
  type ConnectedTimelineNode,
} from '../lib/thinkingTimeline';
import { buildWorkspaceFileUrl } from './ChatFileDownloads';
import { DiffPreviewCard } from './DiffPreviewCard';
import { Office3DView } from './Office3DView';
import { TimelineNodeGlyph } from './TimelineIcons';

interface ThoughtsSheetProps {
  entry: ChatMessageEntry | null;
  isStreaming: boolean;
  sessionDirectory?: string | null;
  blockIndex?: number;
  onClose: () => void;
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

function ImageThumb({
  filePath,
  fileName,
  sessionDirectory,
  large = false,
}: {
  filePath: string;
  fileName?: string;
  sessionDirectory?: string | null;
  large?: boolean;
}) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  const src = buildWorkspaceFileUrl(filePath, sessionDirectory, false);
  return (
    <img
      src={src}
      alt={fileName || 'Preview gambar'}
      referrerPolicy="no-referrer"
      onError={() => setHidden(true)}
      className={
        large
          ? 'mt-2 max-h-48 w-auto max-w-full rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 bg-zinc-100 dark:bg-zinc-900 object-contain'
          : 'h-11 w-[68px] shrink-0 rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 bg-zinc-100 dark:bg-zinc-900 object-cover'
      }
    />
  );
}

function SiteIcons({ sites }: { sites: string[] }) {
  const shown = sites.slice(0, 6);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {shown.map((site) => (
        <a
          key={site}
          href={`https://${site}`}
          target="_blank"
          rel="noreferrer"
          className="flex max-w-[160px] items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 py-1 pl-1.5 pr-2.5 text-[11.5px] text-zinc-600 dark:text-zinc-300"
        >
          <img
            src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(site)}&sz=64`}
            alt=""
            referrerPolicy="no-referrer"
            className="h-4 w-4 shrink-0 rounded-full bg-white"
          />
          <span className="truncate">{site}</span>
        </a>
      ))}
      {sites.length > shown.length && (
        <span className="text-[11.5px] text-zinc-500 dark:text-zinc-400">+{sites.length - shown.length}</span>
      )}
    </div>
  );
}

function TimelineRow({
  node,
  idx,
  isLast,
  sessionDirectory,
}: {
  node: ConnectedTimelineNode;
  idx: number;
  isLast: boolean;
  sessionDirectory?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);

  const isToolLike = node.kind !== 'thought';
  const showChevron = Boolean(
    node.expandable ||
      (node.kind === 'edit' && node.diffLines?.length) ||
      (node.kind === 'create' && node.codeLines?.length) ||
      node.kind === 'command' ||
      node.kind === 'read',
  );

  const hasExtraDetail = Boolean(
    node.commandText ||
      node.outputPreview ||
      (node.isImageFile && node.filePath),
  );

  const canToggle = showChevron && (hasExtraDetail || node.diffLines?.length || node.codeLines?.length);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        delay: Math.min(idx * 0.025, 0.16),
        duration: 0.16,
      }}
      className="flex min-w-0 items-stretch gap-3.5"
    >
      {/* Left Rail: SVG Icon / Dot + Connecting Vertical Line */}
      <div className="flex w-6 shrink-0 flex-col items-center">
        <div className="mt-[2px] shrink-0">
          <TimelineNodeGlyph kind={node.kind} running={node.running} />
        </div>
        {!isLast && (
          <span className="mt-1.5 mb-1 w-[1.5px] flex-1 rounded-full bg-zinc-200 dark:bg-zinc-700/80" />
        )}
      </div>

      {/* Right Column: Title, Thumbnail/Chevron, Diff/Code Card & Expandable Output */}
      <div className={`min-w-0 flex-1 ${isLast ? 'pb-1' : 'pb-5'}`}>
        {canToggle ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="group flex w-full items-center justify-between gap-2.5 text-left transition-opacity active:opacity-70"
          >
            <div className="min-w-0 flex-1">
              <p
                className={`text-[15px] leading-snug break-words [overflow-wrap:anywhere] ${
                  node.running
                    ? 'font-semibold text-zinc-950 dark:text-white'
                    : isToolLike
                      ? 'font-medium text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-700 dark:text-zinc-200'
                }`}
              >
                {node.agentName && (
                  <span className="mr-1.5 font-mono text-[12px] font-semibold text-sky-600 dark:text-sky-400">
                    @{node.agentName}
                  </span>
                )}
                {renderBoldInline(node.label)}
              </p>
            </div>

            {node.isImageFile && node.filePath && !expanded && (
              <ImageThumb
                filePath={node.filePath}
                fileName={node.fileName}
                sessionDirectory={sessionDirectory}
              />
            )}

            <ChevronRight
              className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-150 ${
                expanded ? 'rotate-90 text-zinc-600 dark:text-zinc-200' : 'group-hover:translate-x-0.5'
              }`}
            />
          </button>
        ) : (
          <div className="flex min-w-0 items-start justify-between gap-2">
            <p
              className={`min-w-0 flex-1 text-[14.5px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                node.running
                  ? 'font-medium text-zinc-950 dark:text-white'
                  : isToolLike
                    ? 'font-medium text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              {node.agentName && (
                <span className="mr-1.5 font-mono text-[12px] font-semibold text-sky-600 dark:text-sky-400">
                  @{node.agentName}
                </span>
              )}
              {renderBoldInline(node.label)}
            </p>
          </div>
        )}

        {node.sites && node.sites.length > 0 && <SiteIcons sites={node.sites} />}

        {/* Inline Diff / Code Card for Edit & Create File Steps */}
        {node.kind === 'edit' && node.diffLines && node.diffLines.length > 0 && (
          <DiffPreviewCard mode="edit" diffLines={node.diffLines} expanded={expanded} />
        )}
        {node.kind === 'create' && node.codeLines && node.codeLines.length > 0 && (
          <DiffPreviewCard mode="create" codeLines={node.codeLines} expanded={expanded} />
        )}

        {/* Expanded Detail Panel for Commands, Reads, Image Previews, and Outputs */}
        <AnimatePresence initial={false}>
          {expanded && hasExtraDetail && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              className="mt-2 space-y-2"
            >
              {node.isImageFile && node.filePath && (
                <ImageThumb
                  filePath={node.filePath}
                  fileName={node.fileName}
                  sessionDirectory={sessionDirectory}
                  large
                />
              )}

              {(node.commandText || (node.outputPreview && node.kind !== 'edit' && node.kind !== 'create')) && (
                <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 bg-[#131518] p-2.5 font-mono text-[11.5px] leading-relaxed text-zinc-200">
                  {node.commandText && (
                    <div className="text-sky-300 whitespace-pre-wrap break-all [overflow-wrap:anywhere]">
                      $ {node.commandText}
                    </div>
                  )}
                  {node.outputPreview && (
                    <pre
                      className={`max-h-48 max-w-full overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-zinc-300 ${
                        node.commandText ? 'mt-2 border-t border-zinc-800 pt-2' : ''
                      }`}
                    >
                      {node.outputPreview}
                    </pre>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export function ThoughtsSheet({
  entry,
  blockIndex,
  isStreaming,
  sessionDirectory,
  onClose,
}: ThoughtsSheetProps) {
  const [viewTab, setViewTab] = useState<'office' | 'timeline'>('office');
  const entryId = entry?.info?.id || '';

  useEffect(() => {
    if (entryId) {
      setViewTab('office');
    }
  }, [entryId, blockIndex]);

  const nodes = useMemo(() => {
    if (!entry || !Array.isArray(entry.parts)) return [];
    if (blockIndex === undefined) {
      return buildConnectedTimeline(normalizeThoughtParts(entry.parts), isStreaming);
    }
    const blocks = splitActivityBlocks(entry.parts);
    const at = blocks.findIndex((b) => b.kind === 'activity' && b.index === blockIndex);
    const block = blocks[at];
    if (!block || block.kind !== 'activity') return [];
    return buildConnectedTimeline(block.parts, isStreaming && at === blocks.length - 1);
  }, [entry, isStreaming, blockIndex]);

  const sheetTitle = useMemo(
    () => buildTimelineSheetTitle(nodes, isStreaming),
    [nodes, isStreaming],
  );

  const displayNodes: ConnectedTimelineNode[] =
    nodes.length > 0
      ? nodes
      : [
          {
            id: 'fallback',
            kind: 'thought',
            phase: 'Thinking',
            label: isStreaming ? 'Sedang berpikir...' : 'Diproses secara langsung.',
            running: isStreaming,
          },
        ];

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
            className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.85 }}
            className="relative z-10 flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] bg-white dark:bg-[#1A1B1E] text-zinc-900 dark:text-zinc-100 shadow-2xl"
          >
            {/* Grab Handle */}
            <div className="flex justify-center pt-3 pb-1">
              <span className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-600/80" />
            </div>

            {/* Header with Close X on left & Dynamic Summary Title */}
            <div className="flex items-center justify-between gap-2 px-3 pt-0.5 pb-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={onClose}
                aria-label="Tutup ringkasan"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
              >
                <X className="h-5 w-5" />
              </motion.button>
              <h2 className="font-display text-center text-[16px] font-semibold leading-snug tracking-tight text-zinc-900 dark:text-zinc-100 text-balance line-clamp-2">
                {sheetTitle}
              </h2>
              <span className="w-11 shrink-0" aria-hidden="true" />
            </div>

            {/* Clean Segmented Switcher: Kantor AI vs Log Langkah */}
            <div className="px-4 pb-3">
              <div
                className="grid grid-cols-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/70 p-1"
                role="tablist"
                aria-label="Tampilan proses berpikir"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewTab === 'office'}
                  onClick={() => setViewTab('office')}
                  className={`min-h-[38px] rounded-[10px] text-xs font-semibold transition-colors ${
                    viewTab === 'office'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Kantor AI
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewTab === 'timeline'}
                  onClick={() => setViewTab('timeline')}
                  className={`min-h-[38px] rounded-[10px] text-xs font-semibold transition-colors ${
                    viewTab === 'timeline'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Log Langkah ({displayNodes.length})
                </button>
              </div>
            </div>

            {/* Content Area */}
            <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 pb-8 pt-1">
              {viewTab === 'office' ? (
                <Office3DView nodes={displayNodes} isStreaming={isStreaming} />
              ) : (
                <div className="flex flex-col">
                  {displayNodes.map((node, idx) => (
                    <TimelineRow
                      key={node.id}
                      node={node}
                      idx={idx}
                      isLast={idx === displayNodes.length - 1}
                      sessionDirectory={sessionDirectory}
                    />
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
