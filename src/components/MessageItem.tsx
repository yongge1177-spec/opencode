import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, Paperclip } from 'lucide-react';
import {
  downloadArtifactsAsZip,
  type CodeArtifact,
} from '../lib/artifacts';
import type { ChatMessageEntry, Part } from '../lib/opencode';

interface MessageItemProps {
  entry: ChatMessageEntry;
  sourceMessageIds?: string[];
  artifacts: CodeArtifact[];
  onOpenArtifact: (artifact: CodeArtifact, mode: 'preview' | 'code') => void;
  onOpenThoughts: (messageId: string) => void;
  isStreaming: boolean;
}

interface TextSegment {
  type: 'markdown' | 'code';
  content: string;
  language?: string;
  hintTitle?: string;
}

function parseCodeSegments(raw: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)(?:\s+([^\n]+))?\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      segments.push({
        type: 'markdown',
        content: raw.slice(lastIdx, match.index),
      });
    }
    segments.push({
      type: 'code',
      language: (match[1] || 'text').toLowerCase(),
      hintTitle: (match[2] || '').trim(),
      content: match[3] || '',
    });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < raw.length) {
    segments.push({
      type: 'markdown',
      content: raw.slice(lastIdx),
    });
  }

  return segments;
}

function renderInlineMarkdown(text: string): (string | { type: 'bold' | 'code'; val: string })[] {
  const tokens: (string | { type: 'bold' | 'code'; val: string })[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) tokens.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push({ type: 'bold', val: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push({ type: 'code', val: token.slice(1, -1) });
    }
    last = match.index + token.length;
  }

  if (last < text.length) tokens.push(text.slice(last));
  return tokens;
}

function MarkdownBlock({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-2.5 text-[16px] leading-relaxed text-zinc-900 dark:text-zinc-100">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;

        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white pt-1">
              {trimmed.slice(4)}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={i} className="font-display text-base font-semibold text-zinc-950 dark:text-white pt-1">
              {trimmed.slice(3)}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={i} className="font-display text-lg font-bold text-zinc-950 dark:text-white pt-1">
              {trimmed.slice(2)}
            </h2>
          );
        }

        const isBullet = /^[-*•]\s+/.test(trimmed);
        const content = isBullet ? trimmed.replace(/^[-*•]\s+/, '') : line;
        const inlineParts = renderInlineMarkdown(content);

        return (
          <div key={i} className={isBullet ? 'flex items-start gap-2.5 pl-1' : ''}>
            {isBullet && (
              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400 dark:bg-zinc-500" />
            )}
            <p className="break-words">
              {inlineParts.map((tok, idx) =>
                typeof tok === 'string' ? (
                  tok
                ) : tok.type === 'bold' ? (
                  <strong key={idx} className="font-semibold text-zinc-950 dark:text-white">
                    {tok.val}
                  </strong>
                ) : (
                  <code
                    key={idx}
                    className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[13.5px] text-zinc-900 dark:text-zinc-100"
                  >
                    {tok.val}
                  </code>
                ),
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function isSubstantialCodeBlock(lang: string, content: string): boolean {
  const lines = content.split('\n').length;
  return (
    lines >= 6 ||
    ['html', 'htm', 'css', 'svg', 'tsx', 'jsx', 'js', 'ts', 'json'].includes(lang)
  );
}

function describeTool(toolPart: Extract<Part, { type: 'tool' }>, running: boolean): { prefix: string; detail: string } {
  const name = (toolPart.tool || '').toLowerCase();
  const input = toolPart.state.input || {};
  const target =
    typeof input.filePath === 'string'
      ? input.filePath
      : typeof input.path === 'string'
        ? input.path
        : typeof input.url === 'string'
          ? input.url
          : typeof input.query === 'string'
            ? input.query
            : typeof input.filename === 'string'
              ? input.filename
              : typeof input.command === 'string'
                ? input.command
                : typeof input.pattern === 'string'
                  ? input.pattern
                  : '';
  const shortTarget = target
    ? /^https?:\/\//i.test(target)
      ? target.replace(/^https?:\/\//i, '').split('/')[0]
      : target.split('/').pop() || target
    : '';

  if (name === 'task' || name.includes('subagent') || name.endsWith('_task')) {
    const subagent =
      typeof input.subagent_type === 'string'
        ? input.subagent_type
        : typeof input.agent === 'string'
          ? input.agent
          : '';
    const desc =
      typeof input.description === 'string'
        ? input.description
        : toolPart.state.status === 'completed' && toolPart.state.title
          ? toolPart.state.title
          : '';
    const tag = subagent ? `@${subagent.replace(/^@/, '')}` : '';
    return {
      prefix: running ? 'Delegating' : 'Agent done',
      detail: tag && desc ? `${tag} · ${desc}` : tag || desc || 'subagent',
    };
  }
  if (name.includes('search_packages')) {
    return {
      prefix: running ? 'Checking package' : 'Checked package',
      detail: shortTarget || 'npm',
    };
  }
  if (name.includes('websearch') || name.includes('browse_search')) {
    return {
      prefix: running ? 'Searching web' : 'Searched web',
      detail: shortTarget || '',
    };
  }
  if (name.includes('webfetch') || name.includes('browse_read')) {
    return {
      prefix: running ? 'Browsing' : 'Read page',
      detail: shortTarget || 'web',
    };
  }
  if (name.includes('fetch_asset')) {
    return {
      prefix: running ? 'Fetching asset' : 'Saved asset',
      detail: shortTarget || 'assets',
    };
  }
  if (name.includes('check_web_project')) {
    return {
      prefix: running ? 'Verifying project' : 'Verified project',
      detail: '',
    };
  }
  if (name.includes('write') || name.includes('create') || name.includes('edit') || name.includes('patch')) {
    return {
      prefix: running ? 'Writing file' : 'Wrote file',
      detail: shortTarget || 'workspace',
    };
  }
  if (name.includes('bash') || name.includes('shell') || name.includes('command')) {
    const desc =
      typeof input.description === 'string'
        ? input.description
        : toolPart.state.status === 'completed' && toolPart.state.title
          ? toolPart.state.title
          : shortTarget;
    return {
      prefix: running ? 'Running command' : 'Ran command',
      detail: desc || '',
    };
  }
  if (name.includes('read') || name.includes('list') || name.includes('glob') || name.includes('grep')) {
    return {
      prefix: running ? 'Reading' : 'Checked',
      detail: shortTarget || 'workspace',
    };
  }
  return {
    prefix: toolPart.tool || 'Working',
    detail: shortTarget,
  };
}

function formatStatusLine(parts: Part[], isStreaming: boolean): { prefix: string; detail: string; hasActivity: boolean } {
  const toolParts = parts.filter((p): p is Extract<Part, { type: 'tool' }> => p.type === 'tool');
  const reasoningParts = parts.filter((p): p is Extract<Part, { type: 'reasoning' }> => p.type === 'reasoning');

  if (toolParts.length === 0 && reasoningParts.length === 0) {
    return {
      prefix: isStreaming ? 'Thinking' : '',
      detail: '',
      hasActivity: isStreaming,
    };
  }

  const runningTool = [...toolParts]
    .reverse()
    .find((t) => t.state.status === 'running' || t.state.status === 'pending');

  if (runningTool) {
    const { prefix, detail } = describeTool(runningTool, true);
    return { prefix, detail, hasActivity: true };
  }

  if (isStreaming) {
    // Find what phase is currently happening after the last completed tool
    let lastToolIdx = -1;
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      if (parts[i].type === 'tool') {
        lastToolIdx = i;
        break;
      }
    }
    const trailingParts = lastToolIdx === -1 ? parts : parts.slice(lastToolIdx + 1);
    const hasTrailingText = trailingParts.some(
      (p) => p.type === 'text' && !p.synthetic && Boolean(p.text?.trim()),
    );
    if (hasTrailingText) {
      return { prefix: 'Writing response', detail: '', hasActivity: true };
    }
    return { prefix: 'Thinking', detail: '', hasActivity: true };
  }

  // Completed turn: highlight the most meaningful completed action (prefer file writes/edits)
  const lastWriteTool = [...toolParts].reverse().find((t) => {
    const n = (t.tool || '').toLowerCase();
    return n.includes('write') || n.includes('create') || n.includes('edit') || n.includes('patch');
  });
  const summaryTool = lastWriteTool || toolParts[toolParts.length - 1];
  if (summaryTool) {
    const { prefix, detail } = describeTool(summaryTool, false);
    return { prefix, detail, hasActivity: true };
  }

  return {
    prefix: 'Thoughts',
    detail: '',
    hasActivity: true,
  };
}

function DottedSpinner({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-block h-4 w-4 shrink-0 rounded-full border-2 border-dotted ${
        active
          ? 'border-zinc-700 dark:border-zinc-200 animate-spin'
          : 'border-zinc-400 dark:border-zinc-500'
      }`}
      aria-hidden="true"
    />
  );
}

function InlineSnippet({ segment }: { segment: TextSegment }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(segment.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2 overflow-hidden rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-950 text-zinc-100">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-zinc-800 text-[11px] font-mono text-zinc-400">
        <span>{segment.language || 'text'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="text-zinc-300 hover:text-white py-0.5"
        >
          {copied ? 'Disalin' : 'Salin'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
        <code>{segment.content}</code>
      </pre>
    </div>
  );
}

export function MessageItem({
  entry,
  sourceMessageIds,
  artifacts,
  onOpenArtifact,
  onOpenThoughts,
  isStreaming,
}: MessageItemProps) {
  const [zipLoading, setZipLoading] = useState(false);
  const isUser = entry.info.role === 'user';
  const textParts = entry.parts.filter(
    (p): p is Extract<Part, { type: 'text' }> => p.type === 'text' && Boolean(p.text) && !p.synthetic,
  );
  const idSet = useMemo(
    () => new Set(sourceMessageIds && sourceMessageIds.length > 0 ? sourceMessageIds : [entry.info.id]),
    [sourceMessageIds, entry.info.id],
  );
  const messageArtifacts = artifacts.filter((a) => idSet.has(a.messageId));

  const statusInfo = useMemo(
    () => formatStatusLine(entry.parts, isStreaming),
    [entry.parts, isStreaming],
  );

  if (isUser) {
    const userText = textParts.map((p) => p.text).join('\n').trim();
    const fileParts = entry.parts.filter(
      (p): p is Extract<Part, { type: 'file' }> => p.type === 'file',
    );
    const imageFiles = fileParts.filter((f) => f.mime?.startsWith('image/') && f.url);
    const otherFiles = fileParts.filter((f) => !f.mime?.startsWith('image/'));

    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        className="flex flex-col items-end gap-1.5"
      >
        {imageFiles.length > 0 && (
          <div className="flex max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {imageFiles.map((img) => (
              <img
                key={img.id}
                src={img.url}
                alt={img.filename || 'Lampiran gambar'}
                className="max-h-48 max-w-[210px] rounded-2xl border border-zinc-200/70 dark:border-zinc-800 object-cover shadow-xs"
              />
            ))}
          </div>
        )}

        {otherFiles.length > 0 && (
          <div className="flex max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {otherFiles.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                <Paperclip className="h-3.5 w-3.5 text-zinc-400" />
                <span className="max-w-[180px] truncate">{f.filename || 'File'}</span>
              </span>
            ))}
          </div>
        )}

        {userText && (
          <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl bg-[#F4F4F5] dark:bg-zinc-800 px-4 py-2.5 text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100">
            <p className="whitespace-pre-wrap break-words">{userText}</p>
          </div>
        )}
      </motion.div>
    );
  }

  const primaryPreview = messageArtifacts.find((a) => a.isPreviewable) || null;
  const primaryArtifact = primaryPreview || messageArtifacts[0] || null;

  const handleZip = async () => {
    if (messageArtifacts.length === 0) return;
    setZipLoading(true);
    try {
      await downloadArtifactsAsZip(messageArtifacts, 'horus-build.zip');
    } finally {
      setZipLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className="space-y-3"
    >
      {/* Single Clean Inline Status Line (updates in-place, tappable to open Thoughts sheet) */}
      {(statusInfo.hasActivity || isStreaming) && (
        <button
          type="button"
          onClick={() => onOpenThoughts(entry.info.id)}
          className="inline-flex min-h-[36px] max-w-full items-center gap-2.5 py-1 text-left text-[14.5px] text-zinc-500 dark:text-zinc-400 transition-opacity active:opacity-60"
        >
          <DottedSpinner active={isStreaming} />
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={`${statusInfo.prefix}-${statusInfo.detail}`}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.14 }}
              className="truncate"
            >
              <span>{statusInfo.prefix || 'Thinking'}</span>
              {statusInfo.detail && (
                <span className="ml-1.5 font-mono text-[13.5px] text-zinc-800 dark:text-zinc-200">
                  {statusInfo.detail}
                </span>
              )}
            </motion.span>
          </AnimatePresence>
          <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
        </button>
      )}

      {/* Clean Assistant Text */}
      {textParts.map((part) => {
        const segments = parseCodeSegments(part.text || '');
        return (
          <div key={part.id} className="space-y-2.5">
            {segments.map((seg, idx) => {
              if (seg.type === 'markdown') {
                if (!seg.content.trim()) return null;
                return <MarkdownBlock key={idx} text={seg.content} />;
              }

              // Hide huge raw code walls from chat; keep available in Preview/Artifacts
              if (isSubstantialCodeBlock(seg.language || '', seg.content)) {
                return null;
              }

              return <InlineSnippet key={idx} segment={seg} />;
            })}
          </div>
        );
      })}

      {/* Minimal Pill Row ONLY when build artifacts are ready (no heavy cards) */}
      {!isStreaming && primaryArtifact && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {primaryPreview && (
            <button
              type="button"
              onClick={() => onOpenArtifact(primaryPreview, 'preview')}
              className="min-h-[38px] rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
            >
              Preview
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenArtifact(primaryArtifact, 'code')}
            className="min-h-[38px] rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 active:scale-95 transition-transform"
          >
            Artifacts ({messageArtifacts.length})
          </button>
          <button
            type="button"
            disabled={zipLoading}
            onClick={() => void handleZip()}
            className="min-h-[38px] rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 active:scale-95 transition-transform disabled:opacity-50"
          >
            {zipLoading ? 'ZIP...' : 'ZIP'}
          </button>
        </div>
      )}
    </motion.div>
  );
}
