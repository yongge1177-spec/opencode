import JSZip from 'jszip';
import type { ChatMessageEntry } from './opencode';

export interface CodeArtifact {
  id: string;
  title: string;
  filename: string;
  language: string;
  code: string;
  messageId: string;
  isPreviewable: boolean;
  source: 'codeblock' | 'tool';
}

const PREVIEWABLE_LANGUAGES = new Set(['html', 'htm', 'svg']);
const EXTENSION_BY_LANG: Record<string, string> = {
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  js: 'js',
  javascript: 'js',
  jsx: 'jsx',
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  json: 'json',
  svg: 'svg',
  md: 'md',
  markdown: 'md',
  py: 'py',
  python: 'py',
  sh: 'sh',
  bash: 'sh',
  yaml: 'yaml',
  yml: 'yml',
};

function normalizeLang(raw: string): string {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'javascript') return 'js';
  if (lower === 'typescript') return 'ts';
  if (lower === 'htm') return 'html';
  return lower || 'txt';
}

function inferFilename(code: string, lang: string, index: number, hintTitle?: string): string {
  if (hintTitle && /\.[a-zA-Z0-9]{1,8}$/.test(hintTitle.trim())) {
    return hintTitle.trim().split('/').pop() || hintTitle.trim();
  }

  const firstLine = code.split('\n')[0]?.trim() || '';
  const commentMatch = firstLine.match(/^(?:\/\/|\/\*|#|<!--)\s*([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]{1,8})/);
  if (commentMatch?.[1]) {
    return commentMatch[1].split('/').pop() || commentMatch[1];
  }

  const ext = EXTENSION_BY_LANG[lang] || 'txt';
  if (lang === 'html' || lang === 'htm') {
    return index === 0 ? 'index.html' : `page-${index + 1}.html`;
  }
  if (lang === 'css') return index === 0 ? 'styles.css' : `styles-${index + 1}.css`;
  if (lang === 'js') return index === 0 ? 'app.js' : `script-${index + 1}.js`;
  if (lang === 'svg') return index === 0 ? 'graphic.svg' : `graphic-${index + 1}.svg`;
  return `snippet-${index + 1}.${ext}`;
}

function isPreviewableCode(lang: string, code: string): boolean {
  if (PREVIEWABLE_LANGUAGES.has(lang)) return true;
  const trimmed = code.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<svg')
  );
}

export function extractArtifactsFromMessages(messages: ChatMessageEntry[]): CodeArtifact[] {
  const artifacts: CodeArtifact[] = [];
  const seenKey = new Set<string>();
  let counter = 0;

  for (const entry of messages) {
    if (entry.info.role !== 'assistant') continue;

    for (const part of entry.parts) {
      if (part.type === 'text' && part.text) {
        const regex = /```([a-zA-Z0-9_+-]*)(?:\s+([^\n]+))?\n([\s\S]*?)```/g;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(part.text)) !== null) {
          const lang = normalizeLang(match[1] || '');
          const hintTitle = (match[2] || '').trim();
          const code = match[3] || '';
          if (code.trim().length < 20) continue;

          const filename = inferFilename(code, lang, counter, hintTitle);
          const dedupKey = `${filename}::${code.length}::${code.slice(0, 80)}`;
          if (seenKey.has(dedupKey)) continue;
          seenKey.add(dedupKey);

          artifacts.push({
            id: `${entry.info.id}-cb-${counter}`,
            title: filename,
            filename,
            language: lang,
            code,
            messageId: entry.info.id,
            isPreviewable: isPreviewableCode(lang, code),
            source: 'codeblock',
          });
          counter += 1;
        }
      } else if (part.type === 'tool' && part.state.status === 'completed') {
        const toolName = (part.tool || '').toLowerCase();
        const input = part.state.input || {};
        const filePath =
          typeof input.filePath === 'string'
            ? input.filePath
            : typeof input.path === 'string'
              ? input.path
              : typeof input.file === 'string'
                ? input.file
                : '';
        const content =
          typeof input.content === 'string'
            ? input.content
            : '';

        if ((toolName.includes('write') || toolName.includes('create')) && filePath && content.trim().length > 0) {
          const filename = filePath.split('/').pop() || filePath;
          const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() || 'txt' : 'txt';
          const lang = normalizeLang(ext);
          const dedupKey = `${filename}::${content.length}::${content.slice(0, 80)}`;
          if (!seenKey.has(dedupKey)) {
            seenKey.add(dedupKey);
            artifacts.push({
              id: `${entry.info.id}-tool-${part.id}`,
              title: filename,
              filename,
              language: lang,
              code: content,
              messageId: entry.info.id,
              isPreviewable: isPreviewableCode(lang, content),
              source: 'tool',
            });
            counter += 1;
          }
        }
      }
    }
  }

  return artifacts;
}

export function buildPreviewDocument(artifact: CodeArtifact, siblings: CodeArtifact[] = []): string {
  const code = artifact.code.trim();
  if (artifact.language === 'svg' || code.toLowerCase().startsWith('<svg')) {
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #ffffff;
        padding: 24px;
        box-sizing: border-box;
      }
      svg { max-width: 100%; height: auto; }
    </style>
  </head>
  <body>${code}</body>
</html>`;
  }

  let html = artifact.code;
  const cssSiblings = siblings.filter((s) => s.language === 'css' && s.id !== artifact.id);
  const jsSiblings = siblings.filter((s) => s.language === 'js' && s.id !== artifact.id);

  if (!/<html/i.test(html)) {
    const cssText = cssSiblings.map((s) => s.code).join('\n');
    const jsText = jsSiblings.map((s) => s.code).join('\n');
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>${cssText}</style>
  </head>
  <body>
    ${html}
    ${jsText ? `<script>${jsText}</script>` : ''}
  </body>
</html>`;
  }

  return html;
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function downloadArtifactsAsZip(artifacts: CodeArtifact[], zipName = 'horus-artifacts.zip'): Promise<void> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const item of artifacts) {
    const base = item.filename || 'file.txt';
    const count = usedNames.get(base) || 0;
    usedNames.set(base, count + 1);
    const finalName = count === 0 ? base : base.replace(/(\.[^.]+)?$/, `-${count + 1}$1`);
    zip.file(finalName, item.code);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = zipName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
