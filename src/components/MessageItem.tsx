import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, ChevronRight, Clock3, Hammer, Paperclip, Smartphone, Sparkles } from 'lucide-react';
import {
  downloadArtifactsAsZip,
  type CodeArtifact,
} from '../lib/artifacts';
import type { ChatMessageEntry, Part } from '../lib/opencode';
import {
  buildConnectedTimeline,
} from '../lib/thinkingTimeline';
import { TimelineNodeGlyph } from './TimelineIcons';
import {
  ChatImageGallery,
  parseHorusImagesBlock,
  splitImageAlt,
  type ChatImageItem,
} from './ChatImageGallery';
import { collectWebCaptures, WebCaptureCards } from './WebCaptureCards';
import {
  ChatFileDownloads,
  extractGeneratedFilesFromToolParts,
  parseHorusFilesBlock,
  type ChatFileItem,
} from './ChatFileDownloads';
import { PaletteShowcaseCard, UiReferenceCard } from './DesignVisualCards';
import { PluginLogo } from './PluginLogo';
import { PlanCard } from './PlanCard';
import { splitActivityBlocks, normalizeThoughtParts } from '../lib/activityBlocks';

interface MessageItemProps {
  entry: ChatMessageEntry;
  sourceMessageIds?: string[];
  artifacts: CodeArtifact[];
  sessionDirectory?: string | null;
  hasWorkspacePreview?: boolean;
  onOpenArtifact: (artifact: CodeArtifact, mode: 'preview' | 'code') => void;
  onOpenThoughts: (messageId: string, blockIndex?: number) => void;
  isStreaming: boolean;
  onSelectDesignChoice?: (text: string) => void;
  onStartBuildFromPlan?: () => void;
  onRejectPlan?: (reason: string) => void;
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
  | { kind: 'gallery'; items: ChatImageItem[]; key: number }
  | { kind: 'table'; rows: string[][]; key: number };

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

      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) return;
        const last = out[out.length - 1];
        if (last?.kind === 'table') last.rows.push(cells);
        else out.push({ kind: 'table', rows: [cells], key: i });
        return;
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
    <div className="min-w-0 max-w-full overflow-x-hidden space-y-2.5 text-[16px] leading-relaxed text-zinc-900 dark:text-zinc-100">
      {chunks.map((chunk) => {
        if (chunk.kind === 'spacer') return <div key={chunk.key} className="h-1" />;
        if (chunk.kind === 'gallery') return <ChatImageGallery key={chunk.key} items={chunk.items} />;
        if (chunk.kind === 'table') {
          return (
            <div key={chunk.key} className="min-w-0 w-full max-w-full overflow-x-auto rounded-2xl border border-zinc-200/80 dark:border-zinc-700/80">
              <table className="min-w-full text-left text-[13px] leading-snug">
                <tbody>
                  {chunk.rows.map((row, r) => (
                    <tr
                      key={r}
                      className={r === 0 ? 'bg-zinc-100 dark:bg-zinc-800 font-semibold' : 'border-t border-zinc-100 dark:border-zinc-800'}
                    >
                      {row.map((cell, c) => (
                        <td key={c} className="min-w-[110px] px-3 py-2 align-top">
                          {cell.replace(/\*\*|`/g, '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (chunk.kind === 'h4') {
          return (
            <h4 key={chunk.key} className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white pt-1 break-words [overflow-wrap:anywhere]">
              {chunk.text}
            </h4>
          );
        }
        if (chunk.kind === 'h3') {
          return (
            <h3 key={chunk.key} className="font-display text-base font-semibold text-zinc-950 dark:text-white pt-1 break-words [overflow-wrap:anywhere]">
              {chunk.text}
            </h3>
          );
        }
        if (chunk.kind === 'h2') {
          return (
            <h2 key={chunk.key} className="font-display text-lg font-bold text-zinc-950 dark:text-white pt-1 break-words [overflow-wrap:anywhere]">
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
          <div key={chunk.key} className={isBullet ? 'flex min-w-0 max-w-full items-start gap-2.5 pl-1' : 'min-w-0 max-w-full'}>
            {isBullet && (
              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400 dark:bg-zinc-500" />
            )}
            <p className="min-w-0 flex-1 max-w-full break-words [overflow-wrap:anywhere]">
              {inlineParts.map((tok, idx) =>
                typeof tok === 'string' ? (
                  tok
                ) : tok.type === 'bold' ? (
                  <strong key={idx} className="font-semibold text-zinc-950 dark:text-white break-words [overflow-wrap:anywhere]">
                    {tok.val}
                  </strong>
                ) : tok.type === 'link' ? (
                  <a
                    key={idx}
                    href={tok.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-sky-600 dark:text-sky-400 underline decoration-sky-500/40 underline-offset-2 hover:decoration-sky-500 break-words [overflow-wrap:anywhere]"
                  >
                    {tok.label}
                  </a>
                ) : (
                  <code
                    key={idx}
                    className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[13.5px] text-zinc-900 dark:text-zinc-100 break-words [overflow-wrap:anywhere]"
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
    <div className="my-2 min-w-0 w-full max-w-full overflow-hidden rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-950 text-zinc-100">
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
      <pre className="max-w-full overflow-x-auto p-3 font-mono text-xs leading-relaxed">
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
  hasWorkspacePreview = false,
  onOpenArtifact,
  onOpenThoughts,
  isStreaming,
  onSelectDesignChoice,
  onStartBuildFromPlan,
  onRejectPlan,
  showBuildFromPlanButton = false,
  disableInteractiveActions = false,
}: MessageItemProps) {
  const [zipLoading, setZipLoading] = useState(false);
  const safeParts = useMemo(
    () => normalizeThoughtParts(Array.isArray(entry?.parts) ? entry.parts : []),
    [entry?.parts],
  );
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

  const agentActivity = useMemo(
    () => summarizeAgentActivity(safeParts, isStreaming),
    [safeParts, isStreaming],
  );

  // Kalau agent sudah mencari gambar tapi lupa menampilkannya, tampilkan otomatis dari hasil tool
  const assistantText = textParts.map((p) => p.text).join('\n');
  const autoImages: ChatImageItem[] = [];
  if (!isUser && !isStreaming && !/```horus-images|!\[[^\]]*\]\(https?:/i.test(assistantText)) {
    const seen = new Set<string>();
    for (const part of safeParts) {
      if (part.type !== 'tool' || !(part.tool || '').toLowerCase().match(/search_(images|media)/)) continue;
      const output = (part.state as { output?: unknown } | undefined)?.output;
      if (typeof output !== 'string') continue;
      const block = output.match(/```horus-images\n([\s\S]*?)```/);
      if (!block) continue;
      for (const item of parseHorusImagesBlock(block[1])) {
        if (seen.has(item.url) || autoImages.length >= 8) continue;
        seen.add(item.url);
        autoImages.push(item);
      }
    }
  }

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
    const apkMap = new Map<string, { packageName: string; name: string; versionName?: string; icon?: string }>();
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
          horusApks?: Array<{ packageName?: string; name?: string; versionName?: string; icon?: string }>;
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
        if (Array.isArray(meta.horusApks)) {
          for (const ak of meta.horusApks) {
            if (ak?.packageName && ak?.name) {
              apkMap.set(ak.packageName, {
                packageName: ak.packageName,
                name: ak.name,
                versionName: ak.versionName,
                icon: ak.icon,
              });
            }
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

    cleanUserText = cleanUserText.replace(/\[(Gunakan plugin aktif|Panggil & delegasikan ke|Gunakan skill OpenCode|Lampiran tersimpan di|Gunakan tool analyze_file)[\s\S]*?\]/gi, '').trim();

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
    const userApks = Array.from(apkMap.values());

    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        className="flex min-w-0 max-w-full flex-col items-end gap-1.5"
      >
        {(userPlugins.length > 0 || userAgents.length > 0 || userSkills.length > 0 || userApks.length > 0) && (
          <div className="flex min-w-0 max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {userApks.map((apk, idx) => (
              <motion.span
                key={`msg-apk-${apk.packageName}`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.12) }}
                className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 text-xs font-semibold text-indigo-800 dark:text-indigo-200 shadow-xs"
              >
                {apk.icon ? (
                  <img src={apk.icon} alt={apk.name} className="h-3.5 w-3.5 rounded object-cover" />
                ) : (
                  <Smartphone className="h-3 w-3" />
                )}
                <span>#{apk.name}</span>
              </motion.span>
            ))}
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
          <div className="flex min-w-0 max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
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
          <div className="flex min-w-0 max-w-[85%] sm:max-w-[75%] flex-wrap justify-end gap-1.5">
            {displayFiles.map((f, idx) => {
              const sizeStr = formatByteLabel(f.size);
              return (
                <motion.span
                  key={f.key}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.12) }}
                  className="inline-flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-full border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                >
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span className="min-w-0 max-w-[180px] truncate">{f.name}</span>
                  {sizeStr && (
                    <span className="shrink-0 text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                      {sizeStr}
                    </span>
                  )}
                </motion.span>
              );
            })}
          </div>
        )}

        {cleanUserText && (
          <div className="min-w-0 max-w-[85%] sm:max-w-[75%] overflow-hidden rounded-3xl bg-[#F4F4F5] dark:bg-zinc-800 px-4 py-2.5 text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100">
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{cleanUserText}</p>
          </div>
        )}
      </motion.div>
    );
  }

  const blocks = splitActivityBlocks(safeParts);

  const renderTextPart = (part: Extract<Part, { type: 'text' }>) => {
        const segments = parseCodeSegments(part.text || '');
        return (
          <div key={part.id} className="min-w-0 w-full max-w-full space-y-2.5">
            {segments.map((seg, idx) => {
              if (seg.type === 'markdown') {
                const unclosedIdx = seg.content.search(/```horus-(?:ui|palette|images|files|plan)\b/i);
                if (unclosedIdx !== -1) {
                  const before = seg.content.slice(0, unclosedIdx);
                  const tail = seg.content.slice(unclosedIdx);
                  const isImages = /```horus-images\b/i.test(tail);
                  const isFiles = /```horus-files\b/i.test(tail);
                  const isPlan = /^```horus-plan\b/i.test(tail);
                  return (
                    <div key={idx} className="min-w-0 max-w-full space-y-2.5">
                      {before.trim() && <MarkdownBlock text={before} />}
                      <div className="flex items-center gap-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        <DottedSpinner active />
                        <span>
                          {isPlan
                            ? 'Menyusun rencana...'
                            : isFiles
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

              if (seg.language === 'horus-plan') {
                return (
                  <PlanCard
                    key={idx}
                    content={seg.content}
                    renderBody={(body) => <MarkdownBlock text={body} />}
                    actions={
                      showBuildFromPlanButton && onStartBuildFromPlan && onRejectPlan && !isStreaming
                        ? { onApprove: onStartBuildFromPlan, onReject: onRejectPlan, disabled: disableInteractiveActions }
                        : undefined
                    }
                  />
                );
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
  };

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
      className="min-w-0 w-full max-w-full overflow-x-hidden space-y-3"
    >
      {/* Aktivitas dan teks berselang-seling; tiap baris aktivitas hanya berisi tugasnya sendiri */}
      {blocks.map((block, blockPos) => {
        if (block.kind === 'text') return renderTextPart(block.part);

        const isLive = isStreaming && blockPos === blocks.length - 1;
        const nodes = buildConnectedTimeline(block.parts, isLive);
        if (nodes.length === 0) return null;
        const reversed = [...nodes].reverse();
        const node =
          reversed.find((n) => n.running) || reversed.find((n) => n.kind !== 'thought') || reversed[0];

        return (
          <button
            key={`activity-${block.index}`}
            type="button"
            onClick={() => onOpenThoughts(entry.info.id, block.index)}
            className="group flex w-full min-w-0 max-w-full flex-col items-start gap-1 py-0.5 text-left transition-opacity active:opacity-60"
          >
            <div className="inline-flex min-h-[30px] min-w-0 max-w-full items-center gap-2 text-[13.5px] text-zinc-500 dark:text-zinc-400">
              {isLive ? (
                <DottedSpinner active />
              ) : node.kind !== 'thought' ? (
                <TimelineNodeGlyph kind={node.kind} running={false} />
              ) : (
                <Clock3 className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
              )}
              <span className="min-w-0 truncate max-w-full sm:max-w-lg">{node.label}</span>
              {nodes.length > 1 && (
                <span className="shrink-0 text-[11.5px] text-zinc-400 dark:text-zinc-500">+{nodes.length - 1}</span>
              )}
              <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
            </div>
            {isLive && agentActivity.runningNames.length > 0 && (
              <div className="pl-6 flex min-w-0 max-w-full items-center gap-1.5 text-[11.5px] text-zinc-400 dark:text-zinc-500">
                <Bot className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="min-w-0 truncate">
                  {agentActivity.runningNames.slice(0, 3).map((n) => `@${n}`).join(' · ')}
                </span>
              </div>
            )}
          </button>
        );
      })}

      {isStreaming && blocks.length === 0 && (
        <button
          type="button"
          onClick={() => onOpenThoughts(entry.info.id)}
          className="group inline-flex min-h-[40px] items-center gap-2 py-0.5 text-left text-[13.5px] text-zinc-500 dark:text-zinc-400 transition-opacity active:opacity-60"
        >
          <DottedSpinner active />
          <span>Sedang berpikir...</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
        </button>
      )}

      {autoImages.length > 0 && <ChatImageGallery items={autoImages} />}
      {!isUser && <WebCaptureCards items={collectWebCaptures(safeParts)} />}

      {!isStreaming && (entry.info as { error?: { name?: string } }).error?.name === 'MessageAbortedError' && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="inline-flex items-center gap-2 rounded-full bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 text-[12.5px] font-semibold text-zinc-600 dark:text-zinc-300"
        >
          <span className="h-2.5 w-2.5 rounded-[3px] bg-red-500" />
          Berhenti
        </motion.div>
      )}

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
          {(primaryPreview || hasWorkspacePreview) && (
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => onOpenArtifact(primaryPreview || primaryArtifact, 'preview')}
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
      {!isStreaming && showBuildFromPlanButton && onStartBuildFromPlan && !/```horus-plan\b/i.test(assistantText) && (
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
