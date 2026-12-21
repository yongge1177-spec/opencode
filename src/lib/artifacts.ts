import JSZip from 'jszip';
import type { ChatMessageEntry } from './opencode';
import { stripInlineThoughtTags } from './activityBlocks';
import { downloadTextToDownloads, saveBlobToDownloads } from './nativeDownloads';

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
  if (!Array.isArray(messages)) return [];
  const artifacts: CodeArtifact[] = [];
  const seenKey = new Set<string>();
  let counter = 0;

  for (const entry of messages) {
    if (!entry?.info || entry.info.role !== 'assistant') continue;
    const parts = Array.isArray(entry.parts) ? entry.parts : [];

    for (const part of parts) {
      if (!part) continue;
      if (part.type === 'text' && part.text) {
        const visibleText = stripInlineThoughtTags(part.text);
        const regex = /```([a-zA-Z0-9_+-]*)(?:\s+([^\n]+))?\n([\s\S]*?)```/g;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(visibleText)) !== null) {
          const lang = normalizeLang(match[1] || '');
          if (
            lang === 'horus-ui' ||
            lang === 'horus-palette' ||
            lang === 'horus-files' ||
            lang === 'horus-images'
          ) {
            continue;
          }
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
      } else if (part.type === 'tool' && part.state?.status === 'completed') {
        const toolName = (part.tool || '').toLowerCase();
        const input = part.state?.input || {};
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
          const cleanPath = filePath.replace(/^.*\/sessions\/[^/]+\//, '').replace(/^\.\//, '');
          const filename = cleanPath.split('/').pop() || cleanPath;
          const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() || 'txt' : 'txt';
          const lang = normalizeLang(ext);

          const existingIdx = artifacts.findIndex((a) => a.source === 'tool' && a.title === cleanPath);
          if (existingIdx !== -1) {
            artifacts.splice(existingIdx, 1);
          }

          artifacts.push({
            id: `${entry.info.id}-tool-${part.id}`,
            title: cleanPath,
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

  return artifacts;
}

export function buildPreviewDocument(
  artifact: CodeArtifact,
  siblings: CodeArtifact[] = [],
  baseHref?: string | null,
): string {
  const code = artifact.code.trim();
  if (artifact.language === 'svg' || code.toLowerCase().startsWith('<svg')) {
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${baseHref ? `<base href="${baseHref}" />` : ''}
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
  const cssSiblings = siblings.filter((s) => (s.language === 'css' || s.language === 'scss') && s.id !== artifact.id);
  const jsSiblings = siblings.filter((s) => (s.language === 'js' || s.language === 'mjs') && s.id !== artifact.id);

  if (!/<html/i.test(html)) {
    const cssText = cssSiblings.map((s) => s.code).join('\n');
    const jsText = jsSiblings.map((s) => s.code).join('\n');
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${baseHref ? `<base href="${baseHref}" />` : ''}
    <style>${cssText}</style>
  </head>
  <body>
    ${html}
    ${jsText ? `<script>${jsText}</script>` : ''}
  </body>
</html>`;
  }

  // Inline local <link rel="stylesheet" href="..."> and <script src="..."> matching sibling artifacts
  const findMatch = (list: CodeArtifact[], rawRef: string) => {
    const cleaned = rawRef.replace(/^\.\//, '').replace(/^\/+/, '').split('?')[0];
    const base = cleaned.split('/').pop() || cleaned;
    return list.find((s) => s.title === cleaned || s.filename === base);
  };

  if (cssSiblings.length > 0) {
    html = html.replace(
      /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi,
      (full, href: string) => {
        if (/^https?:\/\//i.test(href)) return full;
        const matched = findMatch(cssSiblings, href);
        return matched ? `<style>\n${matched.code}\n</style>` : full;
      },
    );
  }

  if (jsSiblings.length > 0) {
    html = html.replace(
      /<script\b([^>]*)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
      (full, before: string, src: string, after: string) => {
        if (/^https?:\/\//i.test(src)) return full;
        const matched = findMatch(jsSiblings, src);
        if (!matched) return full;
        const isModule = /\btype=["']module["']/i.test(`${before} ${after}`);
        return `<script${isModule ? ' type="module"' : ''}>\n${matched.code}\n</script>`;
      },
    );
  }

  if (baseHref && !/<base\s/i.test(html)) {
    html = html.replace(
      /\b(src|href|action)=["']\/(?!\/|api\/)([^"']+)["']/gi,
      (_match, attr: string, relPath: string) => `${attr}="./${relPath}"`,
    );
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (headTag) => `${headTag}\n    <base href="${baseHref}" />`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}\n  <head><base href="${baseHref}" /></head>`);
    }
  }

  return html;
}

export function getFileExtBadge(filename: string): { label: string; colorClass: string } {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (ext === 'html' || ext === 'htm') {
    return { label: 'HTML', colorClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400' };
  }
  if (ext === 'css' || ext === 'scss') {
    return { label: 'CSS', colorClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' };
  }
  if (ext === 'js' || ext === 'mjs') {
    return { label: 'JS', colorClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' };
  }
  if (ext === 'ts' || ext === 'tsx' || ext === 'jsx') {
    return { label: ext.toUpperCase(), colorClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400' };
  }
  if (ext === 'json') {
    return { label: 'JSON', colorClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' };
  }
  if (ext === 'py') {
    return { label: 'PY', colorClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400' };
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    return { label: ext.toUpperCase(), colorClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' };
  }
  return { label: (ext || 'FILE').toUpperCase().slice(0, 4), colorClass: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-400' };
}

export async function downloadTextFile(filename: string, content: string): Promise<void> {
  await downloadTextToDownloads(filename, content);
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
  await saveBlobToDownloads(blob, zipName);
}
