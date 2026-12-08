import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import {
  downloadArtifactsAsZip,
  type CodeArtifact,
} from '../lib/artifacts';
import type { ChatMessageEntry, Part } from '../lib/opencode';

interface MessageItemProps {
  entry: ChatMessageEntry;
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

function formatStatusLine(parts: Part[], isStreaming: boolean): { prefix: string; detail: string; hasActivity: boolean } {
  const toolParts = parts.filter((p): p is Extract<Part, { type: 'tool' }> => p.type === 'tool');
  const reasoningParts = parts.filter((p): p is Extract<Part, { type: 'reasoning' }> => p.type === 'reasoning');

  if (toolParts.length === 0 && reasoningParts.length === 0) {
    return { prefix: '', detail: '', hasActivity: false };
  }

  const activeOrLastTool =
    [...toolParts].reverse().find((t) => t.state.status === 'running' || t.state.status === 'pending') ||
    toolParts[toolParts.length - 1];

  if (activeOrLastTool) {
    const name = (activeOrLastTool.tool || '').toLowerCase();
    const input = activeOrLastTool.state.input || {};
    const target =
      typeof input.filePath === 'string'
        ? input.filePath
        : typeof input.path === 'string'
          ? input.path
          : typeof input.command === 'string'
            ? input.command
            : typeof input.pattern === 'string'
              ? input.pattern
              : '';
    const shortTarget = target ? target.split('/').pop() || target : '';
    const running = activeOrLastTool.state.status === 'running' || activeOrLastTool.state.status === 'pending';

    if (name.includes('write') || name.includes('create') || name.includes('edit')) {
      return {
        prefix: running ? 'Writing file' : 'Wrote file',
        detail: shortTarget || 'workspace',
        hasActivity: true,
      };
    }
    if (name.includes('bash') || name.includes('shell') || name.includes('command')) {
      const desc =
        typeof input.description === 'string'
          ? input.description
          : activeOrLastTool.state.status === 'completed' && activeOrLastTool.state.title
            ? activeOrLastTool.state.title
            : shortTarget;
      return {
        prefix: running ? 'Running command' : 'Ran command',
        detail: desc || '',
        hasActivity: true,
      };
    }
    if (name.includes('read') || name.includes('list') || name.includes('glob') || name.includes('grep')) {
      return {
        prefix: running ? 'Reading' : 'Checked',
        detail: shortTarget || 'workspace',
        hasActivity: true,
      };
    }
    return {
      prefix: activeOrLastTool.tool || 'Working',
      detail: shortTarget,
      hasActivity: true,
    };
  }

  return {
    prefix: isStreaming ? 'Thinking' : 'Thoughts',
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
  const messageArtifacts = artifacts.filter((a) => a.messageId === entry.info.id);

  const statusInfo = useMemo(
    () => formatStatusLine(entry.parts, isStreaming),
    [entry.parts, isStreaming],
  );

  if (isUser) {
    const userText = textParts.map((p) => p.text).join('\n').trim();
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        className="flex justify-end"
      >
        <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl bg-[#F4F4F5] dark:bg-zinc-800 px-4 py-2.5 text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100">
          <p className="whitespace-pre-wrap break-words">{userText}</p>
        </div>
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
      {/* Single Clean Inline Status Line (tappable to open Thoughts sheet) */}
      {(statusInfo.hasActivity || isStreaming) && (
        <button
          type="button"
          onClick={() => onOpenThoughts(entry.info.id)}
          className="inline-flex min-h-[36px] max-w-full items-center gap-2.5 py-1 text-left text-[14.5px] text-zinc-500 dark:text-zinc-400 transition-opacity active:opacity-60"
        >
          <DottedSpinner active={isStreaming} />
          <span className="truncate">
            <span>{statusInfo.prefix || 'Thinking'}</span>
            {statusInfo.detail && (
              <span className="ml-1.5 font-mono text-[13.5px] text-zinc-800 dark:text-zinc-200">
                {statusInfo.detail}
              </span>
            )}
          </span>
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
