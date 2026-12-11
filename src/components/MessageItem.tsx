import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, ChevronRight, Hammer, Paperclip, Sparkles } from 'lucide-react';
import {
  downloadArtifactsAsZip,
  type CodeArtifact,
} from '../lib/artifacts';
import type { ChatMessageEntry, Part } from '../lib/opencode';
import {
  ChatImageGallery,
  parseHorusImagesBlock,
  splitImageAlt,
  type ChatImageItem,
} from './ChatImageGallery';
import {
  ChatFileDownloads,
  extractGeneratedFilesFromToolParts,
  parseHorusFilesBlock,
  type ChatFileItem,
} from './ChatFileDownloads';
import { PaletteShowcaseCard, UiReferenceCard } from './DesignVisualCards';
import { PluginLogo } from './PluginLogo';

interface MessageItemProps {
  entry: ChatMessageEntry;
  sourceMessageIds?: string[];
  artifacts: CodeArtifact[];
  sessionDirectory?: string | null;
  onOpenArtifact: (artifact: CodeArtifact, mode: 'preview' | 'code') => void;
  onOpenThoughts: (messageId: string) => void;
  isStreaming: boolean;
  onSelectDesignChoice?: (text: string) => void;
  onStartBuildFromPlan?: () => void;
  showBuildFromPlanButton?: boolean;
  disableInteractiveActions?: boolean;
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

type InlineToken =
  | string
  | { type: 'bold' | 'code'; val: string }
  | { type: 'link'; label: string; href: string };

function renderInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) tokens.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push({ type: 'bold', val: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push({ type: 'code', val: token.slice(1, -1) });
    } else if (match[2] && match[3]) {
      tokens.push({ type: 'link', label: match[2], href: match[3] });
    }
    last = match.index + token.length;
  }

  if (last < text.length) tokens.push(text.slice(last));
  return tokens;
}

const STANDALONE_MD_IMAGE_RE = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)\s*$/;
const INLINE_MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;

type MarkdownChunk =
  | { kind: 'spacer'; key: number }
  | { kind: 'h2' | 'h3' | 'h4'; text: string; key: number }
  | { kind: 'line'; raw: string; trimmed: string; key: number }
  | { kind: 'gallery'; items: ChatImageItem[]; key: number };

function MarkdownBlock({ text }: { text: string }) {
  const chunks = useMemo<MarkdownChunk[]>(() => {
    const lines = text.split('\n');
    const out: MarkdownChunk[] = [];
    let pendingImages: ChatImageItem[] = [];

    const flushImages = (keyBase: number) => {
      if (pendingImages.length > 0) {
        out.push({ kind: 'gallery', items: pendingImages, key: keyBase });
        pendingImages = [];
      }
    };

    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (!trimmed) {
        if (pendingImages.length > 0) {
          // Keep grouping images across single blank lines
          return;
        }
        out.push({ kind: 'spacer', key: i });
        return;
      }

      const singleImg = STANDALONE_MD_IMAGE_RE.exec(trimmed);
      if (singleImg) {
        const meta = splitImageAlt(singleImg[1], singleImg[2]);
        pendingImages.push({
          title: meta.title,
          url: singleImg[2],
          source: meta.source,
          description: meta.description || undefined,
        });
        return;
      }

      // Check if a line contains multiple markdown images together
      const inlineImages = [...trimmed.matchAll(INLINE_MD_IMAGE_RE)];
      if (inlineImages.length > 0) {
        const leftover = trimmed.replace(INLINE_MD_IMAGE_RE, '').trim();
        for (const m of inlineImages) {
          const meta = splitImageAlt(m[1], m[2]);
          pendingImages.push({
            title: meta.title,
            url: m[2],
            source: meta.source,
            description: meta.description || undefined,
          });
        }
        if (!leftover) return;
        flushImages(i * 1000 + 1);
      } else {
        flushImages(i * 1000 + 1);
      }

      if (trimmed.startsWith('### ')) {
        out.push({ kind: 'h4', text: trimmed.slice(4), key: i });
      } else if (trimmed.startsWith('## ')) {
        out.push({ kind: 'h3', text: trimmed.slice(3), key: i });
      } else if (trimmed.startsWith('# ')) {
        out.push({ kind: 'h2', text: trimmed.slice(2), key: i });
      } else {
        out.push({ kind: 'line', raw: line, trimmed, key: i });
      }
    });

    flushImages(lines.length * 1000 + 99);
    return out;
  }, [text]);

  return (
    <div className="space-y-2.5 text-[16px] leading-relaxed text-zinc-900 dark:text-zinc-100">
      {chunks.map((chunk) => {
        if (chunk.kind === 'spacer') return <div key={chunk.key} className="h-1" />;
        if (chunk.kind === 'gallery') return <ChatImageGallery key={chunk.key} items={chunk.items} />;
        if (chunk.kind === 'h4') {
          return (
            <h4 key={chunk.key} className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white pt-1">
              {chunk.text}
            </h4>
          );
        }
        if (chunk.kind === 'h3') {
          return (
            <h3 key={chunk.key} className="font-display text-base font-semibold text-zinc-950 dark:text-white pt-1">
              {chunk.text}
            </h3>
          );
        }
        if (chunk.kind === 'h2') {
          return (
            <h2 key={chunk.key} className="font-display text-lg font-bold text-zinc-950 dark:text-white pt-1">
              {chunk.text}
            </h2>
          );
        }
        if (chunk.kind !== 'line') return null;

        const isBullet = /^[-*•]\s+/.test(chunk.trimmed);
        const rawContent = (isBullet ? chunk.trimmed.replace(/^[-*•]\s+/, '') : chunk.raw)
          .replace(INLINE_MD_IMAGE_RE, '')
          .trim();
        if (!rawContent) return null;
        const inlineParts = renderInlineMarkdown(rawContent);

        return (
          <div key={chunk.key} className={isBullet ? 'flex items-start gap-2.5 pl-1' : ''}>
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
                ) : tok.type === 'link' ? (
                  <a
                    key={idx}
                    href={tok.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-sky-600 dark:text-sky-400 underline decoration-sky-500/40 underline-offset-2 hover:decoration-sky-500"
                  >
                    {tok.label}
                  </a>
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
  if (name.includes('inspect_website')) {
    return {
      prefix: running ? 'Inspecting site' : 'Inspected site',
      detail: shortTarget || 'HTML/CSS/JS',
    };
  }
  if (name.includes('extract_web_assets')) {
    return {
      prefix: running ? 'Extracting assets' : 'Extracted assets',
      detail: shortTarget || 'web',
    };
  }
  if (name.includes('search_images')) {
    return {
      prefix: running ? 'Searching images' : 'Found images',
      detail: shortTarget || 'web',
    };
  }
  if (name.includes('webfetch') || name.includes('browse_read')) {
    return {
      prefix: running ? 'Browsing' : 'Read page',
      detail: shortTarget || 'web',
    };
  }
  if (name.includes('fetch_assets_batch') || name.includes('fetch_asset')) {
    return {
      prefix: running ? 'Fetching assets' : 'Saved assets',
      detail: shortTarget || 'assets',
    };
  }
  if (name.includes('blender')) {
    return {
      prefix: running ? 'Building 3D model' : 'Built 3D model',
      detail: typeof input.outputName === 'string' && input.outputName ? input.outputName : 'Blender 5.0',
    };
  }
  if (name.includes('share_files')) {
    return {
      prefix: running ? 'Preparing files' : 'Prepared files',
      detail: 'download',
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
  if (name === 'question' || name.includes('question')) {
    const questionsArr = Array.isArray(input.questions) ? input.questions : [];
    const firstQ = questionsArr[0] as { header?: string; question?: string } | undefined;
    const detail = firstQ?.header || firstQ?.question || '';
    return {
      prefix: running ? 'Waiting for your answer' : 'Asked question',
      detail,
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

interface AgentActivitySummary {
  totalAgents: number;
  workingCount: number;
  doneCount: number;
  runningNames: string[];
  isCodingDirect: boolean;
}

function summarizeAgentActivity(parts: Part[], isStreaming: boolean): AgentActivitySummary {
  const toolParts = parts.filter((p): p is Extract<Part, { type: 'tool' }> => p.type === 'tool');
  const taskTools = toolParts.filter((t) => {
    const n = (t.tool || '').toLowerCase();
    return n === 'task' || n.includes('subagent') || n.endsWith('_task');
  });

  let workingCount = 0;
  let doneCount = 0;
  const runningNameSet = new Set<string>();

  for (const t of taskTools) {
    const input = t.state.input || {};
    const rawName =
      typeof input.subagent_type === 'string'
        ? input.subagent_type
        : typeof input.agent === 'string'
          ? input.agent
          : '';
    const cleanName = rawName.trim().replace(/^@/, '');
    if (t.state.status === 'running' || t.state.status === 'pending') {
      workingCount += 1;
      if (cleanName) runningNameSet.add(cleanName);
    } else {
      doneCount += 1;
    }
  }

  const isCodingDirect =
    isStreaming &&
    taskTools.length === 0 &&
    toolParts.some((t) => {
      if (t.state.status !== 'running' && t.state.status !== 'pending') return false;
      const n = (t.tool || '').toLowerCase();
      return (
        n.includes('write') ||
        n.includes('edit') ||
        n.includes('patch') ||
        n.includes('create') ||
        n.includes('bash') ||
        n.includes('capcut')
      );
    });

  return {
    totalAgents: taskTools.length,
    workingCount,
    doneCount,
    runningNames: Array.from(runningNameSet),
    isCodingDirect,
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
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={handleCopy}
          className="text-zinc-300 hover:text-white py-0.5"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={copied ? 'copied' : 'copy'}
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.12 }}
              className="inline-block"
            >
              {copied ? 'Disalin' : 'Salin'}
            </motion.span>
          </AnimatePresence>
        </motion.button>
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
  sessionDirectory,
  onOpenArtifact,
  onOpenThoughts,
  isStreaming,
  onSelectDesignChoice,
  onStartBuildFromPlan,
  showBuildFromPlanButton = false,
  disableInteractiveActions = false,
}: MessageItemProps) {
  const [zipLoading, setZipLoading] = useState(false);
  const safeParts = Array.isArray(entry?.parts) ? entry.parts : [];
  const entryId = entry?.info?.id || '';
  const isUser = entry?.info?.role === 'user';
  const textParts = safeParts.filter(
    (p): p is Extract<Part, { type: 'text' }> => p?.type === 'text' && Boolean(p.text) && !p.synthetic,
  );
  const idSet = useMemo(
    () => new Set(sourceMessageIds && sourceMessageIds.length > 0 ? sourceMessageIds : entryId ? [entryId] : []),
    [sourceMessageIds, entryId],
  );
  const messageArtifacts = artifacts.filter((a) => idSet.has(a.messageId));

  const statusInfo = useMemo(
    () => formatStatusLine(safeParts, isStreaming),
    [safeParts, isStreaming],
  );
  const agentActivity = useMemo(
    () => summarizeAgentActivity(safeParts, isStreaming),
    [safeParts, isStreaming],
  );

  if (isUser) {
    const rawUserText = textParts.map((p) => p.text).join('\n').trim();
    const fileParts = safeParts.filter(
      (p): p is Extract<Part, { type: 'file' }> => p?.type === 'file',
    );
    const imageFiles = fileParts.filter((f) => f.mime?.startsWith('image/') && f.url);
    const otherFiles = fileParts.filter((f) => !f.mime?.startsWith('image/'));

    const pluginMap = new Map<string, { id: string; name: string }>();
    const agentSet = new Set<string>();
    const skillSet = new Set<string>();
    const metaFiles: Array<{ name: string; size?: number }> = [];
    const legacyUploadNames: string[] = [];

    const formatByteLabel = (bytes?: number): string => {
      if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
      if (bytes < 1024) return `${bytes} B`;
      const kb = bytes / 1024;
      if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
      const mb = kb / 1024;
      return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
    };

    for (const part of entry.parts) {
      if (part.type === 'agent' && 'name' in part && typeof part.name === 'string') {
        agentSet.add(part.name);
      }
      if (part.type === 'text' && 'metadata' in part && part.metadata && typeof part.metadata === 'object') {
        const meta = part.metadata as {
          horusPlugins?: Array<{ id?: string; name?: string }>;
          horusAgents?: string[];
          horusSkills?: string[];
          horusFiles?: Array<{ name?: string; size?: number }>;
        };
        if (Array.isArray(meta.horusPlugins)) {
          for (const pl of meta.horusPlugins) {
            if (pl?.id && pl?.name) {
              pluginMap.set(pl.id, { id: pl.id, name: pl.name });
            }
          }
        }
        if (Array.isArray(meta.horusAgents)) {
          for (const ag of meta.horusAgents) {
            if (typeof ag === 'string' && ag) agentSet.add(ag);
          }
        }
        if (Array.isArray(meta.horusSkills)) {
          for (const sk of meta.horusSkills) {
            if (typeof sk === 'string' && sk) skillSet.add(sk);
          }
        }
        if (Array.isArray(meta.horusFiles)) {
          for (const f of meta.horusFiles) {
            if (f?.name && typeof f.name === 'string') {
              metaFiles.push({
                name: f.name,
                size: typeof f.size === 'number' ? f.size : undefined,
              });
            }
          }
        }
      }
    }

    let cleanUserText = rawUserText;

    // Strip legacy [Gunakan plugin aktif: ...] and extract plugin chips
    cleanUserText = cleanUserText.replace(
      /\[Gunakan plugin aktif:\s*([^\].]+?)(?:\.\s*Baca panduan[\s\S]*?)?\]\s*/gi,
      (_m, listStr: string) => {
        for (const item of listStr.split(',')) {
          const match = /([^(]+?)\s*\(id:\s*([^)]+)\)/i.exec(item.trim());
          if (match) {
            const name = match[1].trim();
            const id = match[2].trim().toLowerCase();
            if (id && name) pluginMap.set(id, { id, name });
          }
        }
        return '';
      },
    );

    // Strip legacy [Panggil & delegasikan ke subagent spesialis via task tool: ...]
    cleanUserText = cleanUserText.replace(
      /\[Panggil & delegasikan ke subagent spesialis via task tool:\s*([^\]]+)\]\s*/gi,
      (_m, listStr: string) => {
        for (const item of listStr.split(',')) {
          const clean = item.trim().replace(/^@/, '');
          if (clean) agentSet.add(clean);
        }
        return '';
      },
    );

    // Strip legacy [Gunakan skill OpenCode: ...]
    cleanUserText = cleanUserText.replace(
      /\[Gunakan skill OpenCode:\s*([^\]]+)\]\s*/gi,
      (_m, listStr: string) => {
        for (const item of listStr.split(',')) {
          const clean = item.trim();
          if (clean) skillSet.add(clean);
        }
        return '';
      },
    );

    // Strip legacy [Lampiran tersimpan di workspace: ...]
    cleanUserText = cleanUserText.replace(
      /\s*\[Lampiran tersimpan di workspace:\s*([^\]]+)\]\s*/gi,
      (_m, listStr: string) => {
        for (const item of listStr.split(',')) {
          const clean = item.trim().split('/').pop() || item.trim();
          if (clean) legacyUploadNames.push(clean);
        }
        return '';
      },
    );

    cleanUserText = cleanUserText.trim();

    const displayFilesMap = new Map<string, { key: string; name: string; size?: number }>();
    for (const mf of metaFiles) {
      const k = mf.name.trim().toLowerCase();
      if (k && !displayFilesMap.has(k)) {
        displayFilesMap.set(k, { key: `meta-${k}`, name: mf.name, size: mf.size });
      }
    }
    for (const f of otherFiles) {
      const name = f.filename || 'File';
      const k = name.trim().toLowerCase();
      if (!displayFilesMap.has(k)) {
        displayFilesMap.set(k, { key: f.id, name });
      }
    }
    for (const name of legacyUploadNames) {
      const k = name.trim().toLowerCase();
      if (k && !displayFilesMap.has(k) && !imageFiles.some((img) => (img.filename || '').toLowerCase() === k)) {
        displayFilesMap.set(k, { key: `legacy-${k}`, name });
      }
    }
    const displayFiles = Array.from(displayFilesMap.values());

    const userPlugins = Array.from(pluginMap.values());
    const userAgents = Array.from(agentSet);
    const userSkills = Array.from(skillSet);

    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        className="flex flex-col items-end gap-1.5"
      >
        {(userPlugins.length > 0 || userAgents.length > 0 || userSkills.length > 0) && (
          <div className="flex max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {userPlugins.map((pl, idx) => (
              <motion.span
                key={`msg-pl-${pl.id}`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.12) }}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100 shadow-xs"
              >
                <PluginLogo id={pl.id} className="h-3.5 w-3.5" />
                <span>{pl.name}</span>
              </motion.span>
            ))}
            {userAgents.map((ag, idx) => (
              <motion.span
                key={`msg-ag-${ag}`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.12) }}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
              >
                <Bot className="h-3 w-3" />
                <span>@{ag}</span>
              </motion.span>
            ))}
            {userSkills.map((sk, idx) => (
              <motion.span
                key={`msg-sk-${sk}`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.12) }}
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-2.5 py-1 text-xs font-semibold text-white dark:text-zinc-900"
              >
                <Sparkles className="h-3 w-3" />
                <span>{sk}</span>
              </motion.span>
            ))}
          </div>
        )}

        {imageFiles.length > 0 && (
          <div className="flex max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {imageFiles.map((img, idx) => (
              <motion.img
                key={img.id}
                src={img.url}
                alt={img.filename || 'Lampiran gambar'}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.04, 0.14) }}
                className="max-h-48 max-w-[210px] rounded-2xl border border-zinc-200/70 dark:border-zinc-800 object-cover shadow-xs"
              />
            ))}
          </div>
        )}

        {displayFiles.length > 0 && (
          <div className="flex max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {displayFiles.map((f, idx) => {
              const sizeStr = formatByteLabel(f.size);
              return (
                <motion.span
                  key={f.key}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.12) }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                >
                  <Paperclip className="h-3.5 w-3.5 text-zinc-400" />
                  <span className="max-w-[180px] truncate">{f.name}</span>
                  {sizeStr && (
                    <span className="text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                      {sizeStr}
                    </span>
                  )}
                </motion.span>
              );
            })}
          </div>
        )}

        {cleanUserText && (
          <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl bg-[#F4F4F5] dark:bg-zinc-800 px-4 py-2.5 text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100">
            <p className="whitespace-pre-wrap break-words">{cleanUserText}</p>
          </div>
        )}
      </motion.div>
    );
  }

  const downloadFiles = useMemo(() => {
    const merged = new Map<string, ChatFileItem>();
    for (const part of textParts) {
      const regex = /```horus-files[^\n]*\n([\s\S]*?)```/gi;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part.text || '')) !== null) {
        for (const item of parseHorusFilesBlock(m[1] || '')) {
          merged.set(item.path, item);
        }
      }
    }
    for (const item of extractGeneratedFilesFromToolParts(safeParts)) {
      const existing = merged.get(item.path);
      if (!existing) {
        merged.set(item.path, item);
      } else if (!existing.size && item.size) {
        merged.set(item.path, { ...existing, size: item.size });
      }
    }
    return Array.from(merged.values());
  }, [textParts, safeParts]);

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
      {/* Single Clean Inline Status Line + Calm Live Agent Count */}
      {(statusInfo.hasActivity || isStreaming) && (
        <button
          type="button"
          onClick={() => onOpenThoughts(entry.info.id)}
          className="group flex max-w-full flex-col items-start gap-1 py-1 text-left transition-opacity active:opacity-60"
        >
          <div className="inline-flex min-h-[32px] max-w-full flex-wrap items-center gap-2 text-[14.5px] text-zinc-500 dark:text-zinc-400">
            <DottedSpinner active={isStreaming} />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={`${statusInfo.prefix}-${statusInfo.detail}`}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.14 }}
                className="truncate max-w-[230px] sm:max-w-xs"
              >
                <span>{statusInfo.prefix || 'Thinking'}</span>
                {statusInfo.detail && (
                  <span className="ml-1.5 font-mono text-[13.5px] text-zinc-800 dark:text-zinc-200">
                    {statusInfo.detail}
                  </span>
                )}
              </motion.span>
            </AnimatePresence>

            {agentActivity.totalAgents > 0 ? (
              <motion.span
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16 }}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 px-2.5 py-0.5 text-[11.5px] font-medium text-zinc-700 dark:text-zinc-300"
              >
                <span className="relative flex h-2 w-2 items-center justify-center">
                  {(agentActivity.workingCount > 0 || isStreaming) && (
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 animate-horus-pulse-ring" />
                  )}
                  <span
                    className={`relative h-1.5 w-1.5 rounded-full ${
                      agentActivity.workingCount > 0 || isStreaming
                        ? 'bg-emerald-500'
                        : 'bg-zinc-400 dark:bg-zinc-500'
                    }`}
                  />
                </span>
                <span>
                  {agentActivity.totalAgents} {agentActivity.totalAgents === 1 ? 'agent' : 'agents'}
                </span>
                <span className="text-zinc-300 dark:text-zinc-700">·</span>
                <span
                  className={
                    agentActivity.workingCount > 0
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }
                >
                  {agentActivity.workingCount > 0
                    ? `${agentActivity.workingCount} working`
                    : isStreaming
                      ? `${agentActivity.doneCount} done`
                      : 'done'}
                </span>
              </motion.span>
            ) : (
              agentActivity.isCodingDirect && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.16 }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 px-2.5 py-0.5 text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
                >
                  <span className="relative flex h-2 w-2 items-center justify-center">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 animate-horus-pulse-ring" />
                    <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  <span>Working</span>
                </motion.span>
              )
            )}

            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
          </div>

          <AnimatePresence>
            {isStreaming && agentActivity.runningNames.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="pl-6 flex items-center gap-1.5 text-[11.5px] text-zinc-400 dark:text-zinc-500"
              >
                <Bot className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="truncate">
                  {agentActivity.runningNames.slice(0, 3).map((n) => `@${n}`).join(' · ')}
                  {agentActivity.runningNames.length > 3
                    ? ` +${agentActivity.runningNames.length - 3}`
                    : ''}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </button>
      )}

      {/* Clean Assistant Text */}
      {textParts.map((part) => {
        const segments = parseCodeSegments(part.text || '');
        return (
          <div key={part.id} className="space-y-2.5">
            {segments.map((seg, idx) => {
              if (seg.type === 'markdown') {
                const unclosedIdx = seg.content.search(/```horus-(?:ui|palette|images|files)\b/i);
                if (unclosedIdx !== -1) {
                  const before = seg.content.slice(0, unclosedIdx);
                  const tail = seg.content.slice(unclosedIdx);
                  const isImages = /```horus-images\b/i.test(tail);
                  const isFiles = /```horus-files\b/i.test(tail);
                  return (
                    <div key={idx} className="space-y-2.5">
                      {before.trim() && <MarkdownBlock text={before} />}
                      <div className="flex items-center gap-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        <DottedSpinner active />
                        <span>
                          {isFiles
                            ? 'Menyiapkan file hasil untuk didownload...'
                            : isImages
                              ? 'Menyiapkan galeri gambar referensi...'
                              : 'Menyiapkan referensi visual UI & palet warna...'}
                        </span>
                      </div>
                    </div>
                  );
                }
                if (!seg.content.trim()) return null;
                return <MarkdownBlock key={idx} text={seg.content} />;
              }

              if (seg.language === 'horus-files') {
                // Rendered cleanly once at the end of the assistant message via ChatFileDownloads
                return null;
              }

              if (seg.language === 'horus-images') {
                const galleryItems = parseHorusImagesBlock(seg.content, seg.hintTitle);
                if (galleryItems.length === 0) return null;
                return (
                  <ChatImageGallery
                    key={idx}
                    items={galleryItems}
                    hintTitle={seg.hintTitle}
                  />
                );
              }

              if (seg.language === 'horus-ui') {
                return (
                  <UiReferenceCard
                    key={idx}
                    rawContent={seg.content}
                    hintTitle={seg.hintTitle}
                    onSelectReference={onSelectDesignChoice}
                    disabled={disableInteractiveActions}
                  />
                );
              }

              if (seg.language === 'horus-palette') {
                return (
                  <PaletteShowcaseCard
                    key={idx}
                    rawContent={seg.content}
                    hintTitle={seg.hintTitle}
                    onSelectPalette={onSelectDesignChoice}
                    disabled={disableInteractiveActions}
                  />
                );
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

      {/* Downloadable Output Files (3D Models .glb/.blend/.obj/.stl, Renders, Exports) at the end of chat */}
      {!isStreaming && downloadFiles.length > 0 && (
        <ChatFileDownloads items={downloadFiles} sessionDirectory={sessionDirectory} />
      )}

      {/* Minimal Pill Row ONLY when build artifacts are ready (no heavy cards) */}
      {!isStreaming && primaryArtifact && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="flex flex-wrap items-center gap-2 pt-0.5"
        >
          {primaryPreview && (
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => onOpenArtifact(primaryPreview, 'preview')}
              className="min-h-[38px] rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900"
            >
              Preview
            </motion.button>
          )}
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => onOpenArtifact(primaryArtifact, 'code')}
            className="min-h-[38px] rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
          >
            Artifacts ({messageArtifacts.length})
          </motion.button>
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.95 }}
            disabled={zipLoading}
            onClick={() => void handleZip()}
            className="min-h-[38px] rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 disabled:opacity-50"
          >
            {zipLoading ? 'ZIP...' : 'ZIP'}
          </motion.button>
        </motion.div>
      )}

      {/* 1-Tap Execute Build from Plan Mode */}
      {!isStreaming && showBuildFromPlanButton && onStartBuildFromPlan && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="pt-1"
        >
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.95 }}
            disabled={disableInteractiveActions}
            onClick={onStartBuildFromPlan}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 shadow-xs disabled:opacity-40"
          >
            <Hammer className="h-3.5 w-3.5" />
            <span>Mulai Build Sesuai Rencana Ini</span>
          </motion.button>
        </motion.div>
      )}
    </motion.div>
  );
}
