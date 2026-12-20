import { useMemo } from 'react';
import type { TimelineCodeLine, TimelineDiffLine } from '../lib/thinkingTimeline';

interface DiffPreviewCardProps {
  mode: 'edit' | 'create';
  diffLines?: TimelineDiffLine[];
  codeLines?: TimelineCodeLine[];
  expanded?: boolean;
}

interface SyntaxToken {
  text: string;
  className: string;
}

const TOKEN_RE =
  /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`|\/\/.*$|\/\*[\s\S]*?\*\/|<\/?[a-zA-Z0-9:-]+|\.[a-zA-Z_-][a-zA-Z0-9_-]*|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s)?\b|\b(?:const|let|var|function|return|import|export|from|if|else|type|interface|async|await|true|false|null)\b|[a-zA-Z_-]+(?=\s*:))/g;

function highlightCodeTokens(line: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({
        text: line.slice(lastIdx, match.index),
        className: 'text-zinc-200',
      });
    }
    const tok = match[0];
    let cls = 'text-zinc-200';
    if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = 'text-amber-300';
    } else if (tok.startsWith('//') || tok.startsWith('/*')) {
      cls = 'text-zinc-500';
    } else if (tok.startsWith('<')) {
      cls = 'text-sky-300';
    } else if (tok.startsWith('.') || tok.startsWith('#')) {
      cls = tok.startsWith('#') ? 'text-sky-300' : 'text-amber-200';
    } else if (/^\d/.test(tok)) {
      cls = 'text-cyan-300';
    } else if (
      /^(?:const|let|var|function|return|import|export|from|if|else|type|interface|async|await|true|false|null)$/.test(
        tok,
      )
    ) {
      cls = 'text-violet-300';
    } else {
      // Property or key before ':'
      cls = 'text-sky-300';
    }
    tokens.push({ text: tok, className: cls });
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < line.length) {
    tokens.push({
      text: line.slice(lastIdx),
      className: 'text-zinc-200',
    });
  }
  if (tokens.length === 0) {
    tokens.push({ text: line || ' ', className: 'text-zinc-200' });
  }
  return tokens;
}

export function DiffPreviewCard({
  mode,
  diffLines,
  codeLines,
  expanded = false,
}: DiffPreviewCardProps) {
  const visibleDiff = useMemo(() => {
    if (!diffLines || diffLines.length === 0) return [];
    return expanded ? diffLines.slice(0, 60) : diffLines.slice(0, 4);
  }, [diffLines, expanded]);

  const visibleCode = useMemo(() => {
    if (!codeLines || codeLines.length === 0) return [];
    return expanded ? codeLines.slice(0, 60) : codeLines.slice(0, 12);
  }, [codeLines, expanded]);

  if (mode === 'edit' && visibleDiff.length > 0) {
    return (
      <div className="mt-2 w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 bg-[#131518] font-mono text-[12px] leading-[1.55] shadow-xs">
        <div className={expanded ? 'max-h-72 overflow-y-auto overflow-x-auto' : 'overflow-x-hidden'}>
          {visibleDiff.map((row, i) => {
            const isDel = row.type === 'del';
            const isAdd = row.type === 'add';
            const rowBg = isDel
              ? 'bg-[#361a1f]'
              : isAdd
                ? 'bg-[#122a1d]'
                : 'bg-transparent';
            const gutterBg = isDel
              ? 'bg-[#442027] text-rose-200/85'
              : isAdd
                ? 'bg-[#163625] text-emerald-200/85'
                : 'bg-[#1b1e23] text-zinc-500';
            const prefix = isDel ? '-' : isAdd ? '+' : '';
            const numLabel = row.lineNum !== undefined ? `${prefix}${row.lineNum}` : prefix || ' ';
            const highlighted = highlightCodeTokens(row.text);

            return (
              <div
                key={`${i}-${row.type}-${row.lineNum ?? 0}`}
                className={`flex items-stretch ${rowBg}`}
              >
                <span
                  className={`w-12 shrink-0 select-none px-2 py-0.5 text-right text-[11px] tabular-nums ${gutterBg}`}
                >
                  {numLabel}
                </span>
                <span
                  className={`min-w-0 flex-1 px-2.5 py-0.5 ${
                    expanded ? 'whitespace-pre' : 'truncate whitespace-pre'
                  }`}
                >
                  {highlighted.map((tok, tIdx) => (
                    <span key={tIdx} className={tok.className}>
                      {tok.text}
                    </span>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (mode === 'create' && visibleCode.length > 0) {
    return (
      <div className="mt-2 w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 bg-[#12261c] font-mono text-[12px] leading-[1.55] shadow-xs">
        <div className={expanded ? 'max-h-80 overflow-y-auto overflow-x-auto' : 'overflow-x-hidden'}>
          {visibleCode.map((row) => {
            const highlighted = highlightCodeTokens(row.text);
            return (
              <div key={row.lineNum} className="flex items-stretch bg-[#12291d]">
                <span className="w-11 shrink-0 select-none bg-[#173324] px-2 py-0.5 text-right text-[11px] tabular-nums text-emerald-200/80">
                  +{row.lineNum}
                </span>
                <span
                  className={`min-w-0 flex-1 px-2.5 py-0.5 ${
                    expanded ? 'whitespace-pre' : 'truncate whitespace-pre'
                  }`}
                >
                  {highlighted.map((tok, tIdx) => (
                    <span key={tIdx} className={tok.className}>
                      {tok.text}
                    </span>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return null;
}
