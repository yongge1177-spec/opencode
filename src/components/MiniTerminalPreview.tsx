import { useEffect, useRef, useMemo } from 'react';
import type { ChatMessageEntry, Part } from '../lib/opencode';
import { stripInlineThoughtTags } from '../lib/activityBlocks';
import { extractStructuredThoughtSteps } from '../lib/sanitizeThoughts';

interface MiniTerminalPreviewProps {
  messages: ChatMessageEntry[];
  isBusy: boolean;
  mode: string;
  selectedModel: string;
  sessionId: string | null;
}

interface StreamLine {
  text: string;
  tone: 'cmd' | 'key' | 'val' | 'code' | 'muted' | 'ok';
}

function classifyLineTone(line: string): StreamLine['tone'] {
  const trimmed = line.trim();
  if (trimmed.startsWith('$') || trimmed.startsWith('>')) return 'cmd';
  if (trimmed.startsWith('"') && trimmed.includes(':')) return 'key';
  if (trimmed.startsWith('{') || trimmed.startsWith('}') || trimmed.startsWith('[') || trimmed.startsWith(']')) {
    return 'muted';
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('#')) return 'muted';
  if (trimmed.includes('ok') || trimmed.includes('done') || trimmed.includes('completed')) return 'ok';
  if (
    trimmed.startsWith('import ') ||
    trimmed.startsWith('export ') ||
    trimmed.startsWith('const ') ||
    trimmed.startsWith('function ') ||
    trimmed.startsWith('return ') ||
    trimmed.startsWith('<')
  ) {
    return 'code';
  }
  return 'val';
}

function buildDynamicLines(
  messages: ChatMessageEntry[],
  mode: string,
  selectedModel: string,
  sessionId: string | null,
): StreamLine[] {
  const lines: StreamLine[] = [];

  const recentMessages = Array.isArray(messages) ? messages.slice(-4) : [];
  for (const msg of recentMessages) {
    if (!msg?.info || msg.info.role !== 'assistant') continue;
    const msgParts = Array.isArray(msg.parts) ? msg.parts : [];
    for (const part of msgParts) {
      if (part?.type === 'tool') {
        const toolPart = part as Extract<Part, { type: 'tool' }>;
        const toolName = (toolPart.tool || 'tool').toLowerCase();
        const input = (toolPart.state?.input || {}) as Record<string, unknown>;
        const status = toolPart.state?.status || 'running';

        if (toolName === 'bash' || toolName.includes('exec') || toolName.includes('command')) {
          const cmd = typeof input.command === 'string' ? input.command : toolName;
          lines.push({ text: `$ ${cmd}`, tone: 'cmd' });
          if (status === 'completed' && 'output' in toolPart.state && typeof toolPart.state.output === 'string') {
            const outLines = toolPart.state.output
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean)
              .slice(-3);
            for (const ol of outLines) {
              lines.push({ text: ol, tone: classifyLineTone(ol) });
            }
          }
        } else if (
          toolName.includes('write') ||
          toolName.includes('edit') ||
          toolName.includes('patch') ||
          toolName.includes('create')
        ) {
          const filePath =
            typeof input.filePath === 'string'
              ? input.filePath
              : typeof input.path === 'string'
                ? input.path
                : 'workspace';
          lines.push({ text: `$ edit ${filePath.split('/').pop() || filePath}`, tone: 'cmd' });
          const rawCode =
            typeof input.content === 'string'
              ? input.content
              : typeof input.newString === 'string'
                ? input.newString
                : typeof input.patch === 'string'
                  ? input.patch
                  : '';
          if (rawCode) {
            const codeLines = rawCode
              .split('\n')
              .map((l) => l.trimEnd())
              .filter((l) => l.trim().length > 0)
              .slice(-5);
            for (const cl of codeLines) {
              lines.push({ text: cl.trim(), tone: classifyLineTone(cl) });
            }
          } else {
            lines.push({ text: `{"file":"${filePath.split('/').pop()}","status":"${status}"}`, tone: 'key' });
          }
        } else {
          const jsonPreview = JSON.stringify(
            {
              tool: toolPart.tool,
              status,
              ...Object.fromEntries(Object.entries(input).slice(0, 2)),
            },
            null,
            2,
          )
            .split('\n')
            .slice(0, 5);
          for (const jl of jsonPreview) {
            lines.push({ text: jl, tone: classifyLineTone(jl) });
          }
        }
      } else if (part.type === 'reasoning') {
        const text = (part as Extract<Part, { type: 'reasoning' }>).text || '';
        const chunks = extractStructuredThoughtSteps([text], 3);
        if (chunks.length > 0) {
          lines.push({ text: '# reasoning', tone: 'muted' });
          for (const c of chunks) {
            lines.push({ text: c, tone: 'val' });
          }
        }
      } else if (part.type === 'text' && !part.synthetic) {
        const text = stripInlineThoughtTags(part.text || '');
        const chunks = text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-4);
        for (const c of chunks) {
          lines.push({ text: c, tone: classifyLineTone(c) });
        }
      }
    }
  }

  if (lines.length === 0) {
    const modelShort = selectedModel.split('/').pop() || 'horus';
    const sidShort = sessionId ? sessionId.slice(0, 10) : 'new';
    const initJson = [
      '{',
      `  "mode": "${mode}",`,
      `  "model": "${modelShort}",`,
      `  "session": "${sidShort}",`,
      '  "env": "sandbox",',
      '  "status": "working"',
      '}',
    ];
    for (const jl of initJson) {
      lines.push({ text: jl, tone: classifyLineTone(jl) });
    }
  }

  return lines.slice(-18);
}

const TONE_CLASS: Record<StreamLine['tone'], string> = {
  cmd: 'text-amber-300',
  key: 'text-sky-300',
  val: 'text-zinc-200',
  code: 'text-emerald-300',
  muted: 'text-zinc-500',
  ok: 'text-emerald-400',
};

export function MiniTerminalPreview({
  messages,
  isBusy,
  mode,
  selectedModel,
  sessionId,
}: MiniTerminalPreviewProps) {
  const lines = useMemo(
    () => buildDynamicLines(messages, mode, selectedModel, sessionId),
    [messages, mode, selectedModel, sessionId],
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: 'smooth',
    });
  }, [lines.length]);

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 w-full bg-zinc-950 px-1.5 py-1 overflow-hidden font-mono text-[5.5px] leading-[1.32] select-none"
    >
      <div className="flex flex-col justify-end min-h-full space-y-[1px]">
        {lines.map((line, index) => {
          const isLast = index === lines.length - 1;
          return (
            <div
              key={`${index}-${line.text.slice(0, 12)}`}
              className={`truncate whitespace-pre ${TONE_CLASS[line.tone]}`}
            >
              {line.text}
              {isLast && isBusy && (
                <span className="inline-block w-[3px] h-[6px] ml-[1px] align-middle bg-emerald-400 animate-pulse" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
