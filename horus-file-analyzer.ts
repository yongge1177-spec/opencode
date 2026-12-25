import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import * as cheerio from 'cheerio';
import * as exifr from 'exifr';
import { fileTypeFromBuffer } from 'file-type';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractFormFields, extractLinks, extractOutline, extractText, getMeta } from 'unpdf';
import * as XLSX from 'xlsx';

const execFileAsync = promisify(execFile);

const OPENCODE_INLINE_MAX_BYTES = 18 * 1024 * 1024;
const BLOCKED_FILENAMES = new Set(['.env', '.env.local', '.env.production', '.env.development']);

export interface FileAnalysisMeta {
  filePath: string;
  filename: string;
  extension: string;
  mime: string;
  category:
    | 'image'
    | 'svg'
    | 'pdf'
    | 'word'
    | 'spreadsheet'
    | 'presentation'
    | 'ebook'
    | 'archive'
    | 'database'
    | 'audio'
    | 'video'
    | 'markup'
    | 'text'
    | 'binary';
  sizeBytes: number;
  sha256: string;
  aiEnhanced: boolean;
  aiModel?: string;
}

export interface FileAnalysisResult {
  meta: FileAnalysisMeta;
  report: string;
}

type ModalityKind = 'image' | 'pdf' | 'audio' | 'video';

interface OpenCodeModelCandidate {
  providerID: string;
  modelID: string;
}

interface OpenCodeProviderPayload {
  connected?: string[];
  all?: Array<{
    id: string;
    models?: Record<
      string,
      {
        id?: string;
        status?: string;
        cost?: { input?: number; output?: number };
        capabilities?: {
          attachment?: boolean;
          input?: {
            text?: boolean;
            audio?: boolean;
            image?: boolean;
            video?: boolean;
            pdf?: boolean;
          };
        };
      }
    >;
  }>;
}

const MODALITY_PREFERENCE: Record<ModalityKind, OpenCodeModelCandidate[]> = {
  image: [
    { providerID: 'opencode', modelID: 'mimo-v2.6-flash-free' },
    { providerID: 'opencode', modelID: 'nemotron-3.5-super-vl-free' },
    { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' },
    { providerID: 'opencode', modelID: 'muse-ember-1.1-free' },
  ],
  pdf: [
    { providerID: 'opencode', modelID: 'muse-ember-1.1-free' },
    { providerID: 'opencode', modelID: 'subq-savant-1.4-free' },
  ],
  audio: [{ providerID: 'opencode', modelID: 'mimo-v2.6-flash-free' }],
  video: [
    { providerID: 'opencode', modelID: 'mimo-v2.6-flash-free' },
    { providerID: 'opencode', modelID: 'muse-ember-1.1-free' },
  ],
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function isBlockedRelativePath(relPath: string): boolean {
  const parts = relPath.split(/[\\/]+/).filter(Boolean);
  for (const part of parts) {
    if (part === 'node_modules' || part === '.git') return true;
    if (part !== '.env.example' && (BLOCKED_FILENAMES.has(part) || part.startsWith('.env.'))) {
      return true;
    }
  }
  return false;
}

export function resolveSafeWorkspaceFile(baseDir: string, inputPath: string): { absPath: string; relPath: string } {
  const resolvedBase = path.resolve(baseDir);
  const cleaned = inputPath.trim().replace(/^\/+/, '');
  if (!cleaned) {
    throw new Error('filePath is required.');
  }
  const absPath = path.resolve(resolvedBase, cleaned);
  if (absPath !== resolvedBase && !absPath.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error(`Access denied outside workspace: ${inputPath}`);
  }
  const relPath = path.relative(resolvedBase, absPath).replace(/\\/g, '/');
  if (isBlockedRelativePath(relPath)) {
    throw new Error(`Access to protected path is blocked: ${relPath}`);
  }
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${relPath}`);
  }
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${relPath}`);
  }
  return { absPath, relPath };
}

function looksLikeUtf8Text(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  if (sample.length === 0) return true;
  let nullBytes = 0;
  let controlBytes = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b === 0) nullBytes += 1;
    else if (b < 32 && b !== 9 && b !== 10 && b !== 13) controlBytes += 1;
  }
  if (nullBytes > 0) return false;
  return controlBytes / sample.length < 0.05;
}

function extractPrintableStrings(buf: Buffer, minLen = 5, maxStrings = 120): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const slice = buf.subarray(0, Math.min(buf.length, 512 * 1024));

  let curr = '';
  for (let i = 0; i < slice.length; i += 1) {
    const c = slice[i];
    if ((c >= 32 && c <= 126) || c === 9) {
      curr += String.fromCharCode(c);
    } else {
      if (curr.trim().length >= minLen) {
        const s = curr.trim().slice(0, 180);
        if (!seen.has(s)) {
          seen.add(s);
          out.push(s);
          if (out.length >= maxStrings) return out;
        }
      }
      curr = '';
    }
  }
  if (curr.trim().length >= minLen && out.length < maxStrings) {
    const s = curr.trim().slice(0, 180);
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }

  let u16 = '';
  for (let i = 0; i + 1 < slice.length; i += 2) {
    const lo = slice[i];
    const hi = slice[i + 1];
    if (hi === 0 && lo >= 32 && lo <= 126) {
      u16 += String.fromCharCode(lo);
    } else {
      if (u16.trim().length >= minLen) {
        const s = u16.trim().slice(0, 180);
        if (!seen.has(s)) {
          seen.add(s);
          out.push(s);
          if (out.length >= maxStrings) return out;
        }
      }
      u16 = '';
    }
  }

  return out;
}

function parseImageDimensions(buf: Buffer, ext: string, mime: string): { width?: number; height?: number } {
  try {
    if (buf.length >= 24 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (
      buf.length >= 10 &&
      (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')
    ) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
      return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
    }
    if (buf.length >= 30 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X' && buf.length >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const b0 = buf[21];
        const b1 = buf[22];
        const b2 = buf[23];
        const b3 = buf[24];
        const w = 1 + (((b1 & 0x3f) << 8) | b0);
        const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        return { width: w, height: h };
      }
    }
    if ((mime === 'image/jpeg' || ext === '.jpg' || ext === '.jpeg') && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 8 < buf.length) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        }
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
        } else {
          const segLen = buf.readUInt16BE(offset + 2);
          if (segLen < 2) break;
          offset += 2 + segLen;
        }
      }
    }
  } catch {
    // ignore malformed image header
  }
  return {};
}

function stripRtf(raw: string): string {
  let text = raw
    .replace(/\{\\\*(?:[^{}]|\{[^{}]*\})*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|fldinst)(?:[^{}]|\{[^{}]*\})*\}/gi, ' ')
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex: string) => Buffer.from(hex, 'hex').toString('latin1'))
    .replace(/\\u(-?\d+)\??/g, (_m, codeStr: string) => {
      const code = Number(codeStr);
      const normalized = code < 0 ? code + 65536 : code;
      return Number.isFinite(normalized) ? String.fromCharCode(normalized) : '';
    })
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '');
  text = text.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

function parseTarEntries(tarBuf: Buffer): Array<{ name: string; size: number; type: string }> {
  const entries: Array<{ name: string; size: number; type: string }> = [];
  let offset = 0;
  while (offset + 512 <= tarBuf.length && entries.length < 200) {
    const header = tarBuf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = prefix ? `${prefix}/${rawName}` : rawName;
    const sizeOct = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOct || '0', 8) || 0;
    const typeFlag = String.fromCharCode(header[156] || 48);
    if (fullName) {
      entries.push({
        name: fullName,
        size,
        type: typeFlag === '5' ? 'dir' : 'file',
      });
    }
    const blocks = Math.ceil(size / 512);
    offset += 512 + blocks * 512;
  }
  return entries;
}

async function resolveOpencodeCandidates(params: {
  opencodeBaseUrl: string;
  headers: Record<string, string>;
  modality: ModalityKind;
}): Promise<OpenCodeModelCandidate[]> {
  const preferred = [...MODALITY_PREFERENCE[params.modality]];
  const seen = new Set(preferred.map((m) => `${m.providerID}/${m.modelID}`));

  try {
    const res = await fetch(`${params.opencodeBaseUrl}/provider`, {
      headers: params.headers,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return preferred;
    const data = (await res.json()) as OpenCodeProviderPayload;
    const connectedSet = new Set(data.connected || []);
    const dynamicCandidates: OpenCodeModelCandidate[] = [];

    for (const provider of data.all || []) {
      if (!connectedSet.has(provider.id)) continue;
      for (const [key, model] of Object.entries(provider.models || {})) {
        if (model.status === 'deprecated') continue;
        const modelID = model.id || key;
        const input = model.capabilities?.input;
        const supportsModality = Boolean(input?.[params.modality]);
        if (!supportsModality) continue;
        const fullKey = `${provider.id}/${modelID}`;
        if (!seen.has(fullKey)) {
          seen.add(fullKey);
          dynamicCandidates.push({ providerID: provider.id, modelID });
        }
      }
    }

    // Filter preferred list to models that actually exist on connected providers if available
    const availableKeys = new Set<string>();
    for (const provider of data.all || []) {
      if (!connectedSet.has(provider.id)) continue;
      for (const [key, model] of Object.entries(provider.models || {})) {
        availableKeys.add(`${provider.id}/${model.id || key}`);
      }
    }

    const filteredPreferred =
      availableKeys.size > 0
        ? preferred.filter((c) => availableKeys.has(`${c.providerID}/${c.modelID}`))
        : preferred;

    return [...filteredPreferred, ...dynamicCandidates];
  } catch {
    return preferred;
  }
}

async function analyzeWithOpencode(params: {
  opencodeBaseUrl?: string;
  opencodeAuthHeader?: string;
  buf: Buffer;
  mime: string;
  filename: string;
  modality: ModalityKind;
  prompt: string;
}): Promise<{ text: string; model: string } | null> {
  if (!params.opencodeBaseUrl) return null;
  if (params.buf.length > OPENCODE_INLINE_MAX_BYTES) return null;

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.opencodeAuthHeader) {
    baseHeaders.Authorization = params.opencodeAuthHeader;
  }

  const candidates = await resolveOpencodeCandidates({
    opencodeBaseUrl: params.opencodeBaseUrl,
    headers: baseHeaders,
    modality: params.modality,
  });

  if (candidates.length === 0) return null;

  const dataUrl = `data:${params.mime};base64,${params.buf.toString('base64')}`;

  for (const candidate of candidates.slice(0, 3)) {
    let sessionId = '';
    try {
      const createRes = await fetch(`${params.opencodeBaseUrl}/session`, {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify({ title: `horus-file-analysis-${Date.now()}` }),
        signal: AbortSignal.timeout(8000),
      });
      if (!createRes.ok) continue;
      const session = (await createRes.json()) as { id?: string };
      sessionId = session.id || '';
      if (!sessionId) continue;

      const msgRes = await fetch(`${params.opencodeBaseUrl}/session/${encodeURIComponent(sessionId)}/message`, {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify({
          model: candidate,
          system:
            'You are Horus File Vision & Media Analyst running inside OpenCode. Analyze the attached file directly and accurately without calling tools.',
          tools: {},
          parts: [
            {
              type: 'file',
              mime: params.mime,
              filename: params.filename,
              url: dataUrl,
            },
            {
              type: 'text',
              text: params.prompt,
            },
          ],
        }),
        signal: AbortSignal.timeout(45000),
      });

      if (!msgRes.ok) continue;
      const msgData = (await msgRes.json()) as {
        parts?: Array<{ type?: string; text?: string }>;
      };
      const text = (msgData.parts || [])
        .filter((p) => p?.type === 'text' && typeof p.text === 'string' && p.text.trim())
        .map((p) => p.text!.trim())
        .join('\n\n')
        .trim();

      if (text) {
        return {
          text,
          model: `${candidate.providerID}/${candidate.modelID}`,
        };
      }
    } catch {
      // try next OpenCode multimodal candidate
    } finally {
      if (sessionId) {
        void fetch(`${params.opencodeBaseUrl}/session/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: baseHeaders,
        }).catch(() => undefined);
      }
    }
  }

  return null;
}

export async function analyzeWorkspaceFile(params: {
  baseDir: string;
  filePath: string;
  question?: string;
  maxChars?: number;
  offsetLine?: number;
  opencodeBaseUrl?: string;
  opencodeAuthHeader?: string;
}): Promise<FileAnalysisResult> {
  const { absPath, relPath } = resolveSafeWorkspaceFile(params.baseDir, params.filePath);
  const filename = path.basename(absPath);
  const ext = path.extname(filename).toLowerCase();
  const maxChars = Math.min(Math.max(Number(params.maxChars) || 32000, 1000), 100000);
  const offsetLine = Math.max(Number(params.offsetLine) || 1, 1);

  const stat = fs.statSync(absPath);
  const sizeBytes = stat.size;
  const buf = sizeBytes <= 60 * 1024 * 1024 ? fs.readFileSync(absPath) : fs.readFileSync(absPath).subarray(0, 8 * 1024 * 1024);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

  const detected = await fileTypeFromBuffer(buf.subarray(0, Math.min(buf.length, 64 * 1024))).catch(() => undefined);
  let mime = detected?.mime || '';
  if (!mime) {
    if (ext === '.svg') mime = 'image/svg+xml';
    else if (ext === '.csv') mime = 'text/csv';
    else if (ext === '.tsv') mime = 'text/tab-separated-values';
    else if (ext === '.json') mime = 'application/json';
    else if (ext === '.md') mime = 'text/markdown';
    else if (ext === '.html' || ext === '.htm') mime = 'text/html';
    else if (ext === '.xml') mime = 'application/xml';
    else if (ext === '.rtf') mime = 'application/rtf';
    else if (ext === '.pdf') mime = 'application/pdf';
    else if (ext === '.docx') mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (ext === '.xlsx') mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    else if (ext === '.pptx') mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    else if (looksLikeUtf8Text(buf)) mime = 'text/plain';
    else mime = 'application/octet-stream';
  }

  let aiEnhanced = false;
  let aiModel: string | undefined;
  const sections: string[] = [];

  const finalize = (category: FileAnalysisMeta['category'], bodyText: string): FileAnalysisResult => {
    const header = [
      `=== FILE ANALYSIS: ${relPath} ===`,
      `Name: ${filename}`,
      `Category: ${category} | MIME: ${mime} | Extension: ${ext || '(none)'}`,
      `Size: ${formatBytes(sizeBytes)} (${sizeBytes} bytes) | SHA256(short): ${sha256}`,
      aiModel ? `OpenCode Vision/Media Model: ${aiModel}` : '',
      '',
    ]
      .filter((line, idx, arr) => line !== '' || (idx === arr.length - 1))
      .join('\n');
    const combined = `${header}${bodyText}`;
    const report =
      combined.length > maxChars
        ? `${combined.slice(0, maxChars)}\n\n... [Truncated at ${maxChars} chars; pass larger maxChars or offsetLine to inspect further]`
        : combined;
    return {
      meta: {
        filePath: relPath,
        filename,
        extension: ext,
        mime,
        category,
        sizeBytes,
        sha256,
        aiEnhanced,
        ...(aiModel ? { aiModel } : {}),
      },
      report,
    };
  };

  // 1. SVG
  if (ext === '.svg' || mime === 'image/svg+xml') {
    const rawSvg = buf.toString('utf8');
    const $ = cheerio.load(rawSvg, { xmlMode: true });
    const svgEl = $('svg').first();
    const width = svgEl.attr('width') || '-';
    const height = svgEl.attr('height') || '-';
    const viewBox = svgEl.attr('viewBox') || '-';
    const textNodes = $('text, tspan')
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);
    const counts = {
      path: $('path').length,
      rect: $('rect').length,
      circle: $('circle').length,
      polygon: $('polygon, polyline').length,
      text: $('text').length,
      g: $('g').length,
    };
    const colors = Array.from(new Set(rawSvg.match(/#[0-9a-fA-F]{3,8}\b/g) || [])).slice(0, 20);
    sections.push(
      `SVG Dimensions: width=${width}, height=${height}, viewBox=${viewBox}`,
      `Elements: ${JSON.stringify(counts)}`,
      colors.length > 0 ? `Hex Colors: ${colors.join(', ')}` : '',
      textNodes.length > 0 ? `Visible SVG Text:\n${textNodes.join('\n')}` : '',
      '',
      'Source XML:',
      rawSvg,
    );
    return finalize('svg', sections.filter(Boolean).join('\n'));
  }

  // 2. Raster Images
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif|heic)$/i.test(ext)) {
    const dims = parseImageDimensions(buf, ext, mime);
    if (dims.width && dims.height) {
      sections.push(`Dimensions: ${dims.width} x ${dims.height} px`);
    }
    try {
      const exifData = await exifr.parse(buf, { gps: true, xmp: true, icc: false });
      if (exifData && typeof exifData === 'object' && Object.keys(exifData).length > 0) {
        const picked: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(exifData).slice(0, 25)) {
          if (v instanceof Uint8Array || Buffer.isBuffer(v)) continue;
          picked[k] = v;
        }
        if (Object.keys(picked).length > 0) {
          sections.push(`EXIF / Metadata:\n${JSON.stringify(picked, null, 2)}`);
        }
      }
    } catch {
      // ignore non-exif images
    }

    const visionPrompt = params.question?.trim()
      ? `Analyze this image thoroughly to answer: "${params.question.trim()}". Also transcribe all visible text (OCR), UI layout, tables, numbers, diagrams, colors, and objects.`
      : 'Analyze this image thoroughly: 1) Describe everything visible (subjects, UI/design layout, charts, diagrams, objects, colors). 2) Transcribe ALL visible text (OCR) accurately. 3) Summarize key details or data shown.';

    const visionRes = await analyzeWithOpencode({
      opencodeBaseUrl: params.opencodeBaseUrl,
      opencodeAuthHeader: params.opencodeAuthHeader,
      buf,
      mime: mime.startsWith('image/') ? mime : 'image/png',
      filename,
      modality: 'image',
      prompt: visionPrompt,
    });
    if (visionRes) {
      aiEnhanced = true;
      aiModel = visionRes.model;
      sections.push('', `=== OPENCODE VISUAL & OCR ANALYSIS (${visionRes.model}) ===`, visionRes.text);
    }

    return finalize('image', sections.filter(Boolean).join('\n'));
  }

  // 3. PDF
  if (mime === 'application/pdf' || ext === '.pdf') {
    let totalPages = 0;
    let extractedPages: string[] = [];

    try {
      const pdfBytes = new Uint8Array(buf);
      const [metaRes, textRes, linksRes, outlineRes, formRes] = await Promise.allSettled([
        getMeta(pdfBytes),
        extractText(pdfBytes, { mergePages: false }),
        extractLinks(pdfBytes),
        extractOutline(pdfBytes),
        extractFormFields(pdfBytes),
      ]);

      if (metaRes.status === 'fulfilled' && metaRes.value?.info) {
        const info = metaRes.value.info as unknown as Record<string, unknown>;
        const cleanInfo = Object.fromEntries(
          Object.entries(info).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== ''),
        );
        if (Object.keys(cleanInfo).length > 0) {
          sections.push(`PDF Metadata: ${JSON.stringify(cleanInfo)}`);
        }
      }

      if (textRes.status === 'fulfilled') {
        totalPages = textRes.value.totalPages || 0;
        extractedPages = Array.isArray(textRes.value.text)
          ? textRes.value.text
          : typeof textRes.value.text === 'string'
            ? [textRes.value.text]
            : [];
        sections.push(`Total Pages: ${totalPages}`);
      }

      if (outlineRes.status === 'fulfilled' && Array.isArray(outlineRes.value) && outlineRes.value.length > 0) {
        const titles = outlineRes.value
          .slice(0, 20)
          .map((item) => (typeof item?.title === 'string' ? `- ${item.title}` : ''))
          .filter(Boolean);
        if (titles.length > 0) {
          sections.push('', 'Document Outline / TOC:', ...titles);
        }
      }

      if (formRes.status === 'fulfilled' && Array.isArray(formRes.value) && formRes.value.length > 0) {
        sections.push('', `Form Fields (${formRes.value.length}): ${JSON.stringify(formRes.value.slice(0, 25))}`);
      }

      if (linksRes.status === 'fulfilled' && Array.isArray(linksRes.value) && linksRes.value.length > 0) {
        const uniqueLinks = Array.from(new Set(linksRes.value.map((l) => String(l)).filter(Boolean))).slice(0, 20);
        if (uniqueLinks.length > 0) {
          sections.push('', `Embedded Links (${uniqueLinks.length}):`, ...uniqueLinks.map((u) => `- ${u}`));
        }
      }

      const fullText = extractedPages
        .map((pageTxt, idx) => `--- Page ${idx + 1} ---\n${pageTxt.trim()}`)
        .join('\n\n')
        .trim();

      const selectableChars = extractedPages.join('').replace(/\s+/g, '').length;
      if (selectableChars > 0) {
        sections.push('', '=== EXTRACTED PDF TEXT ===', fullText);
      }

      if (selectableChars < 40 || params.question?.trim()) {
        const pdfPrompt = params.question?.trim()
          ? `Analyze this PDF document and answer: "${params.question.trim()}". Extract key tables, figures, scanned text (OCR), and structured details.`
          : 'This PDF appears scanned or image-heavy. Perform complete OCR and summarize all text, headings, tables, and visual diagrams page by page.';
        const aiPdf = await analyzeWithOpencode({
          opencodeBaseUrl: params.opencodeBaseUrl,
          opencodeAuthHeader: params.opencodeAuthHeader,
          buf,
          mime: 'application/pdf',
          filename,
          modality: 'pdf',
          prompt: pdfPrompt,
        });
        if (aiPdf) {
          aiEnhanced = true;
          aiModel = aiPdf.model;
          sections.push('', `=== OPENCODE MULTIMODAL PDF ANALYSIS (${aiPdf.model}) ===`, aiPdf.text);
        }
      }
    } catch (err) {
      sections.push(`PDF extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }

    return finalize('pdf', sections.filter(Boolean).join('\n'));
  }

  // 4. Word & Rich Documents (.docx, .doc, .odt, .rtf)
  if (
    ext === '.docx' ||
    ext === '.docm' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    try {
      const zip = await JSZip.loadAsync(buf);
      const coreFile = zip.file('docProps/core.xml');
      if (coreFile) {
        const coreXml = await coreFile.async('text');
        const $core = cheerio.load(coreXml, { xmlMode: true });
        const metaObj = {
          title: $core('dc\\:title, title').text().trim() || undefined,
          creator: $core('dc\\:creator, creator').text().trim() || undefined,
          lastModifiedBy: $core('cp\\:lastModifiedBy, lastModifiedBy').text().trim() || undefined,
          created: $core('dcterms\\:created, created').text().trim() || undefined,
          modified: $core('dcterms\\:modified, modified').text().trim() || undefined,
        };
        const cleanMeta = Object.fromEntries(Object.entries(metaObj).filter(([, v]) => Boolean(v)));
        if (Object.keys(cleanMeta).length > 0) {
          sections.push(`DOCX Metadata: ${JSON.stringify(cleanMeta)}`);
        }
      }

      const mediaFiles = Object.keys(zip.files).filter((k) => k.startsWith('word/media/'));
      if (mediaFiles.length > 0) {
        sections.push(`Embedded Media (${mediaFiles.length}): ${mediaFiles.slice(0, 15).join(', ')}`);
      }

      const [rawRes, htmlRes] = await Promise.all([
        mammoth.extractRawText({ buffer: buf }),
        mammoth.convertToHtml({ buffer: buf }),
      ]);

      const $doc = cheerio.load(htmlRes.value || '');
      const headings = $doc('h1, h2, h3')
        .map((_, el) => `${el.tagName.toUpperCase()}: ${$doc(el).text().trim()}`)
        .get()
        .filter(Boolean);
      if (headings.length > 0) {
        sections.push('', 'Headings:', ...headings.slice(0, 30));
      }

      const tables = $doc('table');
      if (tables.length > 0) {
        sections.push('', `Tables Found: ${tables.length}`);
        tables.slice(0, 5).each((tIdx, tbl) => {
          const rows: string[] = [];
          $doc(tbl)
            .find('tr')
            .slice(0, 25)
            .each((rIdx, tr) => {
              const cells = $doc(tr)
                .find('th, td')
                .map((_, cell) => $doc(cell).text().replace(/\s+/g, ' ').trim())
                .get();
              rows.push(`| ${cells.join(' | ')} |`);
              if (rIdx === 0) {
                rows.push(`| ${cells.map(() => '---').join(' | ')} |`);
              }
            });
          if (rows.length > 0) {
            sections.push(`\nTable #${tIdx + 1}:`, ...rows);
          }
        });
      }

      const commentsFile = zip.file('word/comments.xml');
      if (commentsFile) {
        const cXml = await commentsFile.async('text');
        const $c = cheerio.load(cXml, { xmlMode: true });
        const comments = $c('w\\:comment, comment')
          .map((_, el) => {
            const author = $c(el).attr('w:author') || 'Author';
            const txt = $c(el).text().trim();
            return txt ? `- [${author}]: ${txt}` : '';
          })
          .get()
          .filter(Boolean);
        if (comments.length > 0) {
          sections.push('', 'Comments:', ...comments.slice(0, 20));
        }
      }

      const wordCount = (rawRes.value || '').trim().split(/\s+/).filter(Boolean).length;
      sections.push('', `Word Count: ${wordCount}`, '', '=== DOCUMENT TEXT ===', rawRes.value.trim());
    } catch (err) {
      sections.push(`DOCX extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('word', sections.filter(Boolean).join('\n'));
  }

  if (ext === '.odt' || mime === 'application/vnd.oasis.opendocument.text') {
    try {
      const zip = await JSZip.loadAsync(buf);
      const contentXml = await zip.file('content.xml')?.async('text');
      if (contentXml) {
        const $ = cheerio.load(contentXml, { xmlMode: true });
        const blocks = $('text\\:h, text\\:p, h, p')
          .map((_, el) => $(el).text().trim())
          .get()
          .filter(Boolean);
        sections.push('=== ODT DOCUMENT TEXT ===', blocks.join('\n\n'));
      }
    } catch (err) {
      sections.push(`ODT extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('word', sections.join('\n'));
  }

  if (ext === '.rtf' || mime === 'application/rtf' || buf.subarray(0, 5).toString('ascii') === '{\\rtf') {
    const cleaned = stripRtf(buf.toString('latin1'));
    sections.push('=== RTF DOCUMENT TEXT ===', cleaned);
    return finalize('word', sections.join('\n'));
  }

  if (ext === '.doc' || mime === 'application/msword') {
    const strings = extractPrintableStrings(buf, 6, 300);
    sections.push(
      'Legacy binary .doc detected (OLE2). Extracted readable text segments:',
      '',
      strings.join('\n'),
    );
    return finalize('word', sections.join('\n'));
  }

  // 5. Spreadsheets & CSV/TSV
  if (
    /\.(xlsx|xls|xlsm|xlsb|ods|csv|tsv)$/i.test(ext) ||
    mime.includes('spreadsheet') ||
    mime === 'text/csv'
  ) {
    try {
      const workbook = XLSX.read(buf, { type: 'buffer', cellFormula: true, cellDates: true });
      sections.push(`Sheet Count: ${workbook.SheetNames.length} (${workbook.SheetNames.join(', ')})`);

      for (const sheetName of workbook.SheetNames.slice(0, 12)) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        const nonEmptyRows = rows.filter((r) => Array.isArray(r) && r.some((c) => String(c).trim() !== ''));
        const maxCols = nonEmptyRows.reduce((m, r) => Math.max(m, r.length), 0);
        const formulaCount = Object.values(sheet).filter(
          (cell) => cell && typeof cell === 'object' && 'f' in cell && Boolean((cell as { f?: string }).f),
        ).length;

        sections.push(
          '',
          `--- Sheet: "${sheetName}" (${nonEmptyRows.length} non-empty rows x ${maxCols} cols, ${formulaCount} formulas) ---`,
        );

        const previewRows = nonEmptyRows.slice(0, 60);
        if (previewRows.length > 0) {
          const colLimit = Math.min(maxCols || 1, 20);
          previewRows.forEach((row, rIdx) => {
            const cells = Array.from({ length: colLimit }, (_, cIdx) =>
              String(row[cIdx] ?? '')
                .replace(/\r?\n/g, ' ')
                .replace(/\|/g, '\\|')
                .slice(0, 80),
            );
            sections.push(`| ${cells.join(' | ')} |`);
            if (rIdx === 0) {
              sections.push(`| ${cells.map(() => '---').join(' | ')} |`);
            }
          });
          if (nonEmptyRows.length > 60) {
            sections.push(`... [${nonEmptyRows.length - 60} more rows omitted]`);
          }
        }
      }
    } catch (err) {
      sections.push(`Spreadsheet extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('spreadsheet', sections.join('\n'));
  }

  // 6. Presentations (.pptx, .odp)
  if (
    ext === '.pptx' ||
    ext === '.odp' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    try {
      const zip = await JSZip.loadAsync(buf);
      if (ext === '.odp') {
        const contentXml = await zip.file('content.xml')?.async('text');
        if (contentXml) {
          const $ = cheerio.load(contentXml, { xmlMode: true });
          const pages = $('draw\\:page, page');
          sections.push(`Slides: ${pages.length}`);
          pages.each((idx, page) => {
            const texts = $(page)
              .find('text\\:p, p')
              .map((_, p) => $(p).text().trim())
              .get()
              .filter(Boolean);
            sections.push(`\n--- Slide ${idx + 1} ---`, ...texts);
          });
        }
      } else {
        const slidePaths = Object.keys(zip.files)
          .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
          .sort((a, b) => {
            const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
            const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
            return na - nb;
          });
        sections.push(`Total Slides: ${slidePaths.length}`);

        for (const sPath of slidePaths.slice(0, 60)) {
          const slideNum = sPath.match(/slide(\d+)\.xml/i)?.[1] || '?';
          const sXml = await zip.file(sPath)?.async('text');
          if (!sXml) continue;
          const $s = cheerio.load(sXml, { xmlMode: true });
          const paragraphs = $s('a\\:p, p')
            .map((_, p) =>
              $s(p)
                .find('a\\:t, t')
                .map((__, t) => $s(t).text())
                .get()
                .join('')
                .trim(),
            )
            .get()
            .filter(Boolean);

          const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
          let notesText = '';
          const nXml = await zip.file(notesPath)?.async('text');
          if (nXml) {
            const $n = cheerio.load(nXml, { xmlMode: true });
            notesText = $n('a\\:t, t')
              .map((_, t) => $n(t).text())
              .get()
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
          }

          sections.push(`\n--- Slide ${slideNum} ---`, ...(paragraphs.length > 0 ? paragraphs : ['(No text on slide)']));
          if (notesText && !/^\d+$/.test(notesText)) {
            sections.push(`[Speaker Notes]: ${notesText}`);
          }
        }
      }
    } catch (err) {
      sections.push(`Presentation extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('presentation', sections.join('\n'));
  }

  // 7. EPUB Ebook
  if (ext === '.epub' || mime === 'application/epub+zip') {
    try {
      const zip = await JSZip.loadAsync(buf);
      const htmlEntries = Object.keys(zip.files)
        .filter((k) => /\.(x?html?|xml)$/i.test(k) && !k.startsWith('META-INF/'))
        .sort();
      sections.push(`EPUB Sections: ${htmlEntries.length}`);
      for (const entryPath of htmlEntries.slice(0, 20)) {
        const rawHtml = await zip.file(entryPath)?.async('text');
        if (!rawHtml) continue;
        const $ = cheerio.load(rawHtml);
        $('script, style').remove();
        const txt = $('body').text().replace(/\s+/g, ' ').trim();
        if (txt) {
          sections.push(`\n--- ${entryPath} ---`, txt.slice(0, 2500));
        }
      }
    } catch (err) {
      sections.push(`EPUB extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('ebook', sections.join('\n'));
  }

  // 8. Archives (.zip, .apk, .jar, .aab, .tar, .gz, .tgz)
  if (
    /\.(zip|apk|jar|aab|ipa|war|xpi)$/i.test(ext) ||
    mime === 'application/zip' ||
    mime === 'application/vnd.android.package-archive'
  ) {
    try {
      const zip = await JSZip.loadAsync(buf);
      const entries = Object.values(zip.files);
      const filesOnly = entries.filter((e) => !e.dir);
      sections.push(`Archive Entries: ${entries.length} total (${filesOnly.length} files)`);

      if (ext === '.apk' || zip.file('AndroidManifest.xml')) {
        const apkSummary = await inspectApkArchive(zip, filesOnly);
        sections.push('', apkSummary.report);
      }

      sections.push(
        '',
        'Entry Tree (top 120):',
        ...entries.slice(0, 120).map((e) => `- ${e.dir ? '[DIR] ' : ''}${e.name}`),
      );

      for (const keyName of ['package.json', 'manifest.json', 'pubspec.yaml', 'README.md', 'readme.md', 'capacitor.config.json']) {
        const hit = zip.file(keyName) || entries.find((e) => !e.dir && e.name.endsWith(`/${keyName}`));
        if (hit) {
          const content = await hit.async('text');
          sections.push('', `--- ${hit.name} ---`, content.slice(0, 4000));
        }
      }
    } catch (err) {
      sections.push(`Archive extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('archive', sections.join('\n'));
  }

  if (/\.(tar|gz|tgz)$/i.test(ext) || mime === 'application/gzip' || mime === 'application/x-tar') {
    try {
      let rawBuf = buf;
      if (ext === '.gz' || ext === '.tgz' || mime === 'application/gzip') {
        rawBuf = zlib.gunzipSync(buf);
      }
      if (ext === '.tar' || ext === '.tgz' || rawBuf.subarray(257, 262).toString('ascii') === 'ustar') {
        const tarEntries = parseTarEntries(rawBuf);
        sections.push(
          `TAR Entries (${tarEntries.length}):`,
          ...tarEntries.slice(0, 120).map((e) => `- [${e.type}] ${e.name} (${formatBytes(e.size)})`),
        );
      } else if (looksLikeUtf8Text(rawBuf)) {
        sections.push('=== DECOMPRESSED GZIP TEXT ===', rawBuf.toString('utf8').slice(0, maxChars));
      } else {
        sections.push(`Decompressed binary size: ${formatBytes(rawBuf.length)}`);
      }
    } catch (err) {
      sections.push(`TAR/GZ extraction error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('archive', sections.join('\n'));
  }

  // 9. SQLite Database
  if (
    /\.(db|sqlite|sqlite3)$/i.test(ext) ||
    mime === 'application/x-sqlite3' ||
    buf.subarray(0, 15).toString('ascii') === 'SQLite format 3'
  ) {
    try {
      const pyScript = `
import json, sqlite3, sys
db_path = sys.argv[1]
conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
cur = conn.cursor()
objects = cur.execute("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").fetchall()
out = {"objects": []}
for typ, name, sql in objects[:30]:
    info = {"type": typ, "name": name, "sql": sql}
    if typ in ("table", "view"):
        try:
            cnt = cur.execute(f'SELECT COUNT(*) FROM "{name.replace(chr(34), chr(34)*2)}"').fetchone()[0]
            rows = cur.execute(f'SELECT * FROM "{name.replace(chr(34), chr(34)*2)}" LIMIT 8').fetchall()
            cols = [d[0] for d in (cur.description or [])]
            info["rowCount"] = cnt
            info["columns"] = cols
            info["sampleRows"] = [[str(v)[:120] if v is not None else None for v in r] for r in rows]
        except Exception as e:
            info["error"] = str(e)
    out["objects"].append(info)
print(json.dumps(out, indent=2, ensure_ascii=False))
`;
      const { stdout } = await execFileAsync('python3', ['-c', pyScript, absPath], {
        timeout: 10000,
        maxBuffer: 2 * 1024 * 1024,
      });
      sections.push('=== SQLITE DATABASE INSPECTION ===', stdout);
    } catch (err) {
      sections.push(`SQLite inspection error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return finalize('database', sections.join('\n'));
  }

  // 10. Audio & Video
  if (
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    /\.(mp3|wav|m4a|ogg|flac|aac|opus|wma|mp4|mov|webm|mkv|avi|m4v)$/i.test(ext)
  ) {
    const isVideo = mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(ext);
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', absPath],
        { timeout: 15000, maxBuffer: 2 * 1024 * 1024 },
      );
      sections.push('=== MEDIA METADATA (FFPROBE) ===', stdout.slice(0, 12000));
    } catch (err) {
      sections.push(`ffprobe note: ${err instanceof Error ? err.message : String(err)}`);
    }

    const mediaPrompt = params.question?.trim()
      ? params.question.trim()
      : isVideo
        ? 'Summarize this video chronologically: describe scenes, visual text on screen, actions, and transcribe any spoken dialogue.'
        : 'Transcribe all speech accurately and summarize the key points, speaker tone, and audio content.';

    const aiMedia = await analyzeWithOpencode({
      opencodeBaseUrl: params.opencodeBaseUrl,
      opencodeAuthHeader: params.opencodeAuthHeader,
      buf,
      mime: mime !== 'application/octet-stream' ? mime : isVideo ? 'video/mp4' : 'audio/mpeg',
      filename,
      modality: isVideo ? 'video' : 'audio',
      prompt: mediaPrompt,
    });
    if (aiMedia) {
      aiEnhanced = true;
      aiModel = aiMedia.model;
      sections.push('', `=== OPENCODE AUDIO/VIDEO ANALYSIS (${aiMedia.model}) ===`, aiMedia.text);
    }

    return finalize(isVideo ? 'video' : 'audio', sections.filter(Boolean).join('\n'));
  }

  // 11. HTML / XML Markup
  if (ext === '.html' || ext === '.htm' || ext === '.xml' || mime === 'text/html' || mime === 'application/xml') {
    const raw = buf.toString('utf8');
    const $ = cheerio.load(raw, { xmlMode: ext === '.xml' });
    const title = $('title').first().text().trim();
    const headings = $('h1, h2, h3')
      .map((_, el) => `${el.tagName.toUpperCase()}: ${$(el).text().replace(/\s+/g, ' ').trim()}`)
      .get()
      .filter(Boolean)
      .slice(0, 25);
    if (title) sections.push(`Title: ${title}`);
    if (headings.length > 0) sections.push('Headings:', ...headings);
    sections.push('', '=== RAW SOURCE ===', raw);
    return finalize('markup', sections.join('\n'));
  }

  // 12. Plain Text, Code, JSON, YAML, Logs, Config
  if (mime.startsWith('text/') || mime === 'application/json' || looksLikeUtf8Text(buf)) {
    const raw = buf.toString('utf8');
    const allLines = raw.split(/\r?\n/);
    const startIdx = Math.min(offsetLine - 1, Math.max(allLines.length - 1, 0));
    const sliceLines = allLines.slice(startIdx, startIdx + 400);

    if (ext === '.json' || mime === 'application/json') {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          sections.push(`JSON Type: Array (${parsed.length} items)`);
        } else if (parsed && typeof parsed === 'object') {
          sections.push(`JSON Top Keys: ${Object.keys(parsed as Record<string, unknown>).slice(0, 40).join(', ')}`);
        }
      } catch {
        sections.push('JSON Note: Invalid JSON syntax');
      }
    }

    sections.push(
      `Total Lines: ${allLines.length} (showing lines ${startIdx + 1}..${startIdx + sliceLines.length})`,
      '',
      ...sliceLines.map((line, i) => `${startIdx + i + 1}: ${line}`),
    );
    return finalize('text', sections.join('\n'));
  }

  // 13. Generic Binary Fallback
  let fileCliDesc = '';
  try {
    const { stdout } = await execFileAsync('file', ['-b', absPath], { timeout: 5000 });
    fileCliDesc = stdout.trim();
  } catch {
    // ignore
  }
  const hexHeader = Array.from(buf.subarray(0, 128))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
  const strings = extractPrintableStrings(buf, 5, 100);

  sections.push(
    fileCliDesc ? `System File Signature: ${fileCliDesc}` : '',
    `First 128 bytes (hex): ${hexHeader}`,
    '',
    strings.length > 0 ? `Extracted Printable Strings (${strings.length}):\n${strings.join('\n')}` : '(No printable strings found)',
  );
  return finalize('binary', sections.filter(Boolean).join('\n'));
}

export interface DecodedApkManifest {
  packageName: string;
  versionName: string;
  versionCode: string;
  minSdk: string;
  targetSdk: string;
  appName: string;
  permissions: string[];
  activities: string[];
  services: string[];
  receivers: string[];
  providers: string[];
  rawStrings: string[];
}

export interface AndroidResourceEntry {
  id: number;
  idHex: string;
  type: string;
  name: string;
  value?: string;
  colorHex?: string;
  dimen?: string;
  styleParent?: string;
  styleAttrs?: Record<string, string>;
}

export interface AndroidResourceIndex {
  packageName: string;
  byId: Map<number, AndroidResourceEntry>;
  colors: Array<{ name: string; hex: string }>;
  strings: Array<{ name: string; value: string }>;
  dimens: Array<{ name: string; value: string }>;
  styles: Array<{ name: string; attrs: Record<string, string> }>;
}

function readU8Len(buf: Buffer, offset: number): { len: number; bytes: number } {
  const b0 = buf[offset] ?? 0;
  if ((b0 & 0x80) !== 0) {
    const b1 = buf[offset + 1] ?? 0;
    return { len: ((b0 & 0x7f) << 8) | b1, bytes: 2 };
  }
  return { len: b0, bytes: 1 };
}

function readU16Len(buf: Buffer, offset: number): { len: number; bytes: number } {
  const v0 = buf.readUInt16LE(offset);
  if ((v0 & 0x8000) !== 0) {
    const v1 = buf.readUInt16LE(offset + 2);
    return { len: ((v0 & 0x7fff) << 16) | v1, bytes: 4 };
  }
  return { len: v0, bytes: 2 };
}

function readStringPoolChunk(buf: Buffer, pos: number, limitEnd?: number): string[] {
  const strings: string[] = [];
  if (pos + 28 > buf.length) return strings;
  const chunkType = buf.readUInt16LE(pos);
  if (chunkType !== 0x0001) return strings;
  const headerSize = buf.readUInt16LE(pos + 2);
  const chunkSize = buf.readUInt32LE(pos + 4);
  const chunkEnd = Math.min(pos + chunkSize, limitEnd ?? buf.length, buf.length);
  const stringCount = buf.readUInt32LE(pos + 8);
  const flags = buf.readUInt32LE(pos + 16);
  const stringsStart = buf.readUInt32LE(pos + 20);
  const isUtf8 = (flags & 0x100) !== 0;
  const offsetsBase = pos + (headerSize || 28);
  const dataBase = pos + stringsStart;

  for (let i = 0; i < stringCount && offsetsBase + i * 4 + 4 <= chunkEnd; i += 1) {
    const strOff = buf.readUInt32LE(offsetsBase + i * 4);
    const absStr = dataBase + strOff;
    if (absStr >= chunkEnd) {
      strings.push('');
      continue;
    }
    try {
      if (isUtf8) {
        const c1 = readU8Len(buf, absStr);
        const b1 = readU8Len(buf, absStr + c1.bytes);
        const start = absStr + c1.bytes + b1.bytes;
        const end = Math.min(start + b1.len, chunkEnd);
        strings.push(buf.subarray(start, end).toString('utf8'));
      } else {
        const u16 = readU16Len(buf, absStr);
        const start = absStr + u16.bytes;
        const end = Math.min(start + u16.len * 2, chunkEnd);
        strings.push(buf.subarray(start, end).toString('utf16le'));
      }
    } catch {
      strings.push('');
    }
  }
  return strings;
}

function decodeComplexFloat(raw: number): number {
  const mantissa = raw >> 8;
  const radix = (raw >> 4) & 0x3;
  const shifts = [1, 1 / 128, 1 / 32768, 1 / 8388608];
  return mantissa * (shifts[radix] || 1);
}

function formatAndroidDimension(raw: number): string {
  const units = ['px', 'dp', 'sp', 'pt', 'in', 'mm'];
  const unit = units[raw & 0xf] || 'dp';
  const val = decodeComplexFloat(raw);
  const rounded = Math.abs(val - Math.round(val)) < 0.01 ? String(Math.round(val)) : val.toFixed(1);
  return `${rounded}${unit}`;
}

function formatAndroidFraction(raw: number): string {
  const unit = (raw & 0xf) === 1 ? '%p' : '%';
  const val = decodeComplexFloat(raw) * 100;
  return `${val.toFixed(1).replace(/\.0$/, '')}${unit}`;
}

function formatAndroidColor(valType: number, rawUint: number): string {
  let a = 255;
  let r = 0;
  let g = 0;
  let b = 0;
  if (valType === 0x1e || valType === 0x1f) {
    a = valType === 0x1f ? 255 : ((rawUint >> 12) & 0xf) * 17;
    r = ((rawUint >> 8) & 0xf) * 17;
    g = ((rawUint >> 4) & 0xf) * 17;
    b = (rawUint & 0xf) * 17;
  } else {
    a = valType === 0x1d ? 255 : (rawUint >>> 24) & 0xff;
    r = (rawUint >>> 16) & 0xff;
    g = (rawUint >>> 8) & 0xff;
    b = rawUint & 0xff;
  }
  const hexRgb = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  if (a === 255) return hexRgb;
  const alphaHex = a.toString(16).padStart(2, '0').toUpperCase();
  return `#${alphaHex}${hexRgb.slice(1)}`;
}

function decodeResourceValue(
  valType: number,
  valDataSigned: number,
  globalStrings: string[],
  resIndex?: AndroidResourceIndex,
  depth = 0,
): { text: string; colorHex?: string; dimen?: string } {
  const rawUint = valDataSigned >>> 0;
  if (valType === 0x03) {
    const str = rawUint < globalStrings.length ? globalStrings[rawUint] : '';
    return { text: str };
  }
  if (valType >= 0x1c && valType <= 0x1f) {
    const hex = formatAndroidColor(valType, rawUint);
    return { text: hex, colorHex: hex };
  }
  if (valType === 0x05) {
    const d = formatAndroidDimension(valDataSigned);
    return { text: d, dimen: d };
  }
  if (valType === 0x06) {
    return { text: formatAndroidFraction(valDataSigned) };
  }
  if (valType === 0x10) {
    return { text: String(valDataSigned) };
  }
  if (valType === 0x11) {
    return { text: `0x${rawUint.toString(16)}` };
  }
  if (valType === 0x12) {
    return { text: valDataSigned !== 0 ? 'true' : 'false' };
  }
  if (valType === 0x01 || valType === 0x02) {
    const prefix = valType === 0x02 ? '?' : '@';
    if (resIndex && depth < 3) {
      const hit = resIndex.byId.get(rawUint);
      if (hit) {
        const refName = `${prefix}${hit.type}/${hit.name}`;
        if (hit.colorHex) return { text: `${refName} (${hit.colorHex})`, colorHex: hit.colorHex };
        if (hit.dimen) return { text: `${refName} (${hit.dimen})`, dimen: hit.dimen };
        if (hit.value && !hit.value.startsWith('@res/')) {
          return { text: `${refName} (${hit.value.slice(0, 80)})` };
        }
        return { text: refName };
      }
    }
    return { text: `${prefix}res/0x${rawUint.toString(16)}` };
  }
  if (valType === 0x04) {
    const fbuf = Buffer.allocUnsafe(4);
    fbuf.writeInt32LE(valDataSigned, 0);
    return { text: String(Number(fbuf.readFloatLE(0).toFixed(3))) };
  }
  return { text: rawUint ? `0x${rawUint.toString(16)}` : '' };
}

function parseAndroidResourceTable(buf: Buffer): AndroidResourceIndex | undefined {
  if (buf.length < 16 || buf.readUInt16LE(0) !== 0x0002) return undefined;

  const index: AndroidResourceIndex = {
    packageName: '',
    byId: new Map(),
    colors: [],
    strings: [],
    dimens: [],
    styles: [],
  };

  let globalStrings: string[] = [];
  const headerSize = buf.readUInt16LE(2) || 12;
  let pos = headerSize;

  while (pos + 8 <= buf.length) {
    const chunkType = buf.readUInt16LE(pos);
    const subHeaderSize = buf.readUInt16LE(pos + 2);
    const chunkSize = buf.readUInt32LE(pos + 4);
    if (chunkSize < 8 || pos + chunkSize > buf.length) break;

    if (chunkType === 0x0001) {
      globalStrings = readStringPoolChunk(buf, pos, pos + chunkSize);
    } else if (chunkType === 0x0200 && pos + 284 <= buf.length) {
      const pkgId = buf.readUInt32LE(pos + 8) & 0xff;
      const pkgNameRaw = buf.subarray(pos + 12, pos + 268).toString('utf16le').replace(/\0.*$/, '');
      if (pkgNameRaw && !index.packageName) index.packageName = pkgNameRaw;

      const typeStringsOff = buf.readUInt32LE(pos + 268);
      const keyStringsOff = buf.readUInt32LE(pos + 276);
      const typeStrings = typeStringsOff > 0 ? readStringPoolChunk(buf, pos + typeStringsOff, pos + chunkSize) : [];
      const keyStrings = keyStringsOff > 0 ? readStringPoolChunk(buf, pos + keyStringsOff, pos + chunkSize) : [];

      let subPos = pos + (subHeaderSize || 284);
      const pkgEnd = pos + chunkSize;

      while (subPos + 8 <= pkgEnd) {
        const sType = buf.readUInt16LE(subPos);
        const sHeaderSize = buf.readUInt16LE(subPos + 2);
        const sSize = buf.readUInt32LE(subPos + 4);
        if (sSize < 8 || subPos + sSize > pkgEnd) break;

        if (sType === 0x0201 && subPos + 20 <= pkgEnd) {
          const typeId = buf[subPos + 8];
          const entryCount = buf.readUInt32LE(subPos + 12);
          const entriesStart = buf.readUInt32LE(subPos + 16);
          const typeName = typeStrings[typeId - 1] || `type${typeId}`;
          const offsetsBase = subPos + sHeaderSize;
          const entriesBase = subPos + entriesStart;
          const typeEnd = subPos + sSize;

          for (let i = 0; i < entryCount && offsetsBase + i * 4 + 4 <= typeEnd; i += 1) {
            const entryOff = buf.readUInt32LE(offsetsBase + i * 4);
            if (entryOff === 0xffffffff) continue;
            const entryAbs = entriesBase + entryOff;
            if (entryAbs + 8 > typeEnd) continue;

            const entryFlags = buf.readUInt16LE(entryAbs + 2);
            const keyIdx = buf.readInt32LE(entryAbs + 4);
            const resName = (keyIdx >= 0 && keyIdx < keyStrings.length ? keyStrings[keyIdx] : '') || `res_${i}`;
            const resId = (((pkgId & 0xff) << 24) | ((typeId & 0xff) << 16) | (i & 0xffff)) >>> 0;

            if ((entryFlags & 0x0001) === 0) {
              if (entryAbs + 16 > typeEnd) continue;
              const valType = buf[entryAbs + 11];
              const valData = buf.readInt32LE(entryAbs + 12);
              const decoded = decodeResourceValue(valType, valData, globalStrings);

              const existing = index.byId.get(resId);
              if (!existing || (!existing.value && decoded.text) || (!existing.colorHex && decoded.colorHex)) {
                index.byId.set(resId, {
                  id: resId,
                  idHex: `0x${resId.toString(16)}`,
                  type: typeName,
                  name: resName,
                  value: decoded.text,
                  colorHex: decoded.colorHex,
                  dimen: decoded.dimen,
                });
              }
            } else {
              // Complex / Style / Array bag entry
              if (entryAbs + 16 > typeEnd) continue;
              const parentIdent = buf.readUInt32LE(entryAbs + 8);
              const mapCount = Math.min(buf.readUInt32LE(entryAbs + 12), 40);
              const attrs: Record<string, string> = {};
              for (let m = 0; m < mapCount; m += 1) {
                const mapAbs = entryAbs + 16 + m * 12;
                if (mapAbs + 12 > typeEnd) break;
                const attrIdent = buf.readUInt32LE(mapAbs);
                const mValType = buf[mapAbs + 7];
                const mValData = buf.readInt32LE(mapAbs + 8);
                const decoded = decodeResourceValue(mValType, mValData, globalStrings);
                if (decoded.text) {
                  attrs[`0x${attrIdent.toString(16)}`] = decoded.text;
                }
              }
              if (!index.byId.has(resId)) {
                index.byId.set(resId, {
                  id: resId,
                  idHex: `0x${resId.toString(16)}`,
                  type: typeName,
                  name: resName,
                  styleParent: parentIdent ? `0x${parentIdent.toString(16)}` : undefined,
                  styleAttrs: attrs,
                });
              }
            }
          }
        }

        subPos += sSize;
      }
    }

    pos += chunkSize;
  }

  // Resolve references across color/dimen/style maps & build curated lists
  const colorSeen = new Set<string>();
  const stringSeen = new Set<string>();
  const dimenSeen = new Set<string>();

  for (const entry of index.byId.values()) {
    if (entry.colorHex && !colorSeen.has(entry.name)) {
      colorSeen.add(entry.name);
      index.colors.push({ name: entry.name, hex: entry.colorHex });
    } else if (entry.type === 'string' && entry.value && !entry.value.startsWith('@res/') && !stringSeen.has(entry.name)) {
      stringSeen.add(entry.name);
      index.strings.push({ name: entry.name, value: entry.value });
    } else if (entry.type === 'dimen' && entry.dimen && !dimenSeen.has(entry.name)) {
      dimenSeen.add(entry.name);
      index.dimens.push({ name: entry.name, value: entry.dimen });
    } else if (entry.type === 'style' && entry.styleAttrs && Object.keys(entry.styleAttrs).length > 0) {
      const resolvedAttrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(entry.styleAttrs)) {
        const attrNum = Number.parseInt(k, 16);
        const attrEntry = Number.isFinite(attrNum) ? index.byId.get(attrNum) : undefined;
        const attrLabel = attrEntry ? attrEntry.name : WELL_KNOWN_ANDROID_ATTRS.get(attrNum) || k;
        let resolvedVal = v;
        if (v.startsWith('@res/0x')) {
          const refNum = Number.parseInt(v.slice(5), 16);
          const refEntry = Number.isFinite(refNum) ? index.byId.get(refNum) : undefined;
          if (refEntry) {
            resolvedVal = refEntry.colorHex
              ? `@${refEntry.type}/${refEntry.name} (${refEntry.colorHex})`
              : refEntry.value
                ? `@${refEntry.type}/${refEntry.name} (${refEntry.value.slice(0, 60)})`
                : `@${refEntry.type}/${refEntry.name}`;
          }
        }
        resolvedAttrs[attrLabel] = resolvedVal;
      }
      if (index.styles.length < 40) {
        index.styles.push({ name: entry.name, attrs: resolvedAttrs });
      }
    }
  }

  return index;
}

const WELL_KNOWN_ANDROID_ATTRS = new Map<number, string>([
  [0x01010002, 'icon'],
  [0x01010003, 'name'],
  [0x0101000e, 'enabled'],
  [0x01010030, 'colorForeground'],
  [0x01010031, 'colorBackground'],
  [0x01010036, 'textColorPrimary'],
  [0x01010038, 'textColorSecondary'],
  [0x01010054, 'windowBackground'],
  [0x01010095, 'textSize'],
  [0x01010096, 'typeface'],
  [0x01010097, 'textStyle'],
  [0x01010098, 'textColor'],
  [0x010100af, 'gravity'],
  [0x010100c4, 'orientation'],
  [0x010100d0, 'id'],
  [0x010100d4, 'background'],
  [0x010100d5, 'padding'],
  [0x010100d6, 'paddingLeft'],
  [0x010100d7, 'paddingTop'],
  [0x010100d8, 'paddingRight'],
  [0x010100d9, 'paddingBottom'],
  [0x010100f4, 'layout_width'],
  [0x010100f5, 'layout_height'],
  [0x010100f6, 'layout_margin'],
  [0x01010119, 'src'],
  [0x0101014f, 'text'],
  [0x01010150, 'hint'],
  [0x01010155, 'width'],
  [0x01010159, 'height'],
  [0x010101a5, 'color'],
  [0x010101a8, 'radius'],
  [0x0101031e, 'windowLightStatusBar'],
  [0x01010405, 'pathData'],
  [0x01010406, 'strokeColor'],
  [0x01010407, 'strokeWidth'],
  [0x01010408, 'fillColor'],
  [0x01010409, 'fillAlpha'],
  [0x01010433, 'colorPrimary'],
  [0x01010434, 'colorPrimaryDark'],
  [0x01010435, 'colorAccent'],
  [0x01010451, 'statusBarColor'],
  [0x01010452, 'navigationBarColor'],
  [0x010104e0, 'viewportWidth'],
  [0x010104e1, 'viewportHeight'],
]);

function escapeXmlAttr(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function decompileAndroidBinaryXml(
  buf: Buffer,
  resIndex?: AndroidResourceIndex,
): { xmlText: string; manifest: DecodedApkManifest; hexColors: string[] } {
  const manifest: DecodedApkManifest = {
    packageName: '',
    versionName: '',
    versionCode: '',
    minSdk: '',
    targetSdk: '',
    appName: '',
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    rawStrings: [],
  };
  const hexColors = new Set<string>();

  if (buf.length < 16 || buf.readUInt16LE(0) !== 0x0003) {
    const fallbackText = looksLikeUtf8Text(buf) ? buf.toString('utf8') : '';
    manifest.rawStrings = extractPrintableStrings(buf, 4, 80);
    return { xmlText: fallbackText, manifest, hexColors: [] };
  }

  let strings: string[] = [];
  let resourceIds: number[] = [];
  const nsPrefixMap = new Map<string, string>();
  const xmlLines: string[] = ['<?xml version="1.0" encoding="utf-8"?>'];
  const openTags: string[] = [];
  let pos = buf.readUInt16LE(2) || 8;
  let declaredRootNs = false;

  while (pos + 8 <= buf.length) {
    const chunkType = buf.readUInt16LE(pos);
    const headerSize = buf.readUInt16LE(pos + 2);
    const chunkSize = buf.readUInt32LE(pos + 4);
    if (chunkSize < 8 || pos + chunkSize > buf.length) break;

    if (chunkType === 0x0001 && pos + 28 <= buf.length) {
      strings = readStringPoolChunk(buf, pos, pos + chunkSize);
      manifest.rawStrings = strings.filter(Boolean).slice(0, 120);
    } else if (chunkType === 0x0180) {
      // RES_XML_RESOURCE_MAP_TYPE
      const count = Math.floor((chunkSize - (headerSize || 8)) / 4);
      resourceIds = [];
      for (let i = 0; i < count; i += 1) {
        resourceIds.push(buf.readUInt32LE(pos + (headerSize || 8) + i * 4));
      }
    } else if (chunkType === 0x0100 && pos + 24 <= buf.length) {
      // RES_XML_START_NAMESPACE_TYPE
      const prefixIdx = buf.readInt32LE(pos + 16);
      const uriIdx = buf.readInt32LE(pos + 20);
      const prefix = prefixIdx >= 0 && prefixIdx < strings.length ? strings[prefixIdx] : 'android';
      const uri = uriIdx >= 0 && uriIdx < strings.length ? strings[uriIdx] : '';
      if (uri) nsPrefixMap.set(uri, prefix || 'android');
    } else if (chunkType === 0x0102 && pos + 36 <= buf.length) {
      // RES_XML_START_ELEMENT_TYPE
      const nsIdx = buf.readInt32LE(pos + 16);
      const nameIdx = buf.readInt32LE(pos + 20);
      const attrStart = buf.readUInt16LE(pos + 24);
      const attrSize = buf.readUInt16LE(pos + 26) || 20;
      const attrCount = buf.readUInt16LE(pos + 28);
      const rawTag = (nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : '') || 'node';
      const tagNs = nsIdx >= 0 && nsIdx < strings.length ? nsPrefixMap.get(strings[nsIdx]) : '';
      const tagName = tagNs ? `${tagNs}:${rawTag}` : rawTag;

      const attrs: Record<string, string> = {};
      const attrStrings: string[] = [];
      if (!declaredRootNs && nsPrefixMap.size > 0) {
        declaredRootNs = true;
        for (const [uri, pfx] of nsPrefixMap.entries()) {
          attrStrings.push(`xmlns:${pfx}="${escapeXmlAttr(uri)}"`);
        }
      }

      const attrBase = pos + 16 + attrStart;
      for (let a = 0; a < attrCount; a += 1) {
        const off = attrBase + a * attrSize;
        if (off + 20 > pos + chunkSize) break;
        const attrNsIdx = buf.readInt32LE(off);
        const attrNameIdx = buf.readInt32LE(off + 4);
        const rawValIdx = buf.readInt32LE(off + 8);
        const valType = buf[off + 15] || 0;
        const valData = buf.readInt32LE(off + 16);

        let attrName = (attrNameIdx >= 0 && attrNameIdx < strings.length ? strings[attrNameIdx] : '') || '';
        if (!attrName && attrNameIdx >= 0 && attrNameIdx < resourceIds.length) {
          const rid = resourceIds[attrNameIdx];
          attrName = WELL_KNOWN_ANDROID_ATTRS.get(rid) || resIndex?.byId.get(rid)?.name || `attr_${rid.toString(16)}`;
        }
        if (!attrName) continue;

        let prefix = '';
        if (attrNsIdx >= 0 && attrNsIdx < strings.length) {
          const nsUri = strings[attrNsIdx];
          prefix = nsPrefixMap.get(nsUri) || (nsUri.includes('schemas.android.com/apk/res/android') ? 'android' : 'app');
        }

        let valStr = '';
        if (rawValIdx >= 0 && rawValIdx < strings.length && valType === 0x03) {
          valStr = strings[rawValIdx];
        } else {
          const decoded = decodeResourceValue(valType, valData, strings, resIndex);
          valStr = decoded.text;
          if (decoded.colorHex) hexColors.add(decoded.colorHex);
        }

        // Special friendly enums for layout_width / layout_height / orientation
        if ((attrName === 'layout_width' || attrName === 'layout_height') && (valStr === '-1' || valStr === '-2')) {
          valStr = valStr === '-1' ? 'match_parent' : 'wrap_content';
        } else if (attrName === 'orientation' && (valStr === '0' || valStr === '1')) {
          valStr = valStr === '1' ? 'vertical' : 'horizontal';
        }

        attrs[attrName] = valStr;
        const fullAttr = prefix ? `${prefix}:${attrName}` : attrName;
        attrStrings.push(`${fullAttr}="${escapeXmlAttr(valStr)}"`);
      }

      const indent = '  '.repeat(openTags.length);
      if (attrStrings.length <= 2) {
        xmlLines.push(`${indent}<${tagName}${attrStrings.length ? ` ${attrStrings.join(' ')}` : ''}>`);
      } else {
        xmlLines.push(`${indent}<${tagName}`);
        attrStrings.forEach((as, idx) => {
          const endBracket = idx === attrStrings.length - 1 ? '>' : '';
          xmlLines.push(`${indent}    ${as}${endBracket}`);
        });
      }
      openTags.push(tagName);

      if (rawTag === 'manifest') {
        if (attrs.package) manifest.packageName = attrs.package;
        if (attrs.versionName) manifest.versionName = attrs.versionName;
        if (attrs.versionCode) manifest.versionCode = attrs.versionCode;
      } else if (rawTag === 'uses-sdk') {
        if (attrs.minSdkVersion) manifest.minSdk = attrs.minSdkVersion;
        if (attrs.targetSdkVersion) manifest.targetSdk = attrs.targetSdkVersion;
      } else if (rawTag === 'uses-permission' || rawTag === 'uses-permission-sdk-23') {
        if (attrs.name && !manifest.permissions.includes(attrs.name)) manifest.permissions.push(attrs.name);
      } else if (rawTag === 'application') {
        if (attrs.label) {
          const cleanLabel = attrs.label.replace(/^@string\/[^()]+ \((.+)\)$/, '$1');
          if (!cleanLabel.startsWith('@res/')) manifest.appName = cleanLabel;
        }
      } else if (rawTag === 'activity' || rawTag === 'activity-alias') {
        if (attrs.name && !manifest.activities.includes(attrs.name)) manifest.activities.push(attrs.name);
      } else if (rawTag === 'service') {
        if (attrs.name && !manifest.services.includes(attrs.name)) manifest.services.push(attrs.name);
      } else if (rawTag === 'receiver') {
        if (attrs.name && !manifest.receivers.includes(attrs.name)) manifest.receivers.push(attrs.name);
      } else if (rawTag === 'provider') {
        if (attrs.name && !manifest.providers.includes(attrs.name)) manifest.providers.push(attrs.name);
      }
    } else if (chunkType === 0x0103) {
      // RES_XML_END_ELEMENT_TYPE
      const closing = openTags.pop();
      if (closing) {
        const indent = '  '.repeat(openTags.length);
        const lastIdx = xmlLines.length - 1;
        if (lastIdx >= 0 && xmlLines[lastIdx].endsWith('>') && !xmlLines[lastIdx].includes(`</`)) {
          // Compact empty leaf elements to />
          const trimmedTag = xmlLines[lastIdx].trimStart();
          if (trimmedTag.startsWith(`<${closing}`)) {
            xmlLines[lastIdx] = xmlLines[lastIdx].slice(0, -1) + ' />';
            pos += chunkSize;
            continue;
          }
        }
        xmlLines.push(`${indent}</${closing}>`);
      }
    } else if (chunkType === 0x0104 && pos + 24 <= buf.length) {
      const dataIdx = buf.readInt32LE(pos + 16);
      const cdata = dataIdx >= 0 && dataIdx < strings.length ? strings[dataIdx] : '';
      if (cdata.trim()) {
        xmlLines.push(`${'  '.repeat(openTags.length)}${cdata.trim()}`);
      }
    }

    pos += chunkSize;
  }

  return {
    xmlText: xmlLines.join('\n'),
    manifest,
    hexColors: Array.from(hexColors),
  };
}

function decodeAndroidBinaryXml(buf: Buffer, resIndex?: AndroidResourceIndex): DecodedApkManifest {
  return decompileAndroidBinaryXml(buf, resIndex).manifest;
}

function extractColorToken(val: string | undefined): string {
  if (!val) return '';
  const m = val.match(/#[0-9a-fA-F]{6,8}/);
  if (!m) return '';
  const raw = m[0].toUpperCase();
  if (raw.length === 9) {
    const a = parseInt(raw.slice(1, 3), 16);
    if (a === 255) return `#${raw.slice(3)}`;
    if (a === 0) return 'none';
    const r = parseInt(raw.slice(3, 5), 16);
    const g = parseInt(raw.slice(5, 7), 16);
    const b = parseInt(raw.slice(7, 9), 16);
    return `rgba(${r},${g},${b},${(a / 255).toFixed(2)})`;
  }
  return raw;
}

function androidVectorXmlToSvg(xmlText: string): string | null {
  if (!/<vector\b/i.test(xmlText)) return null;
  const $ = cheerio.load(xmlText, { xmlMode: true });
  const vec = $('vector').first();
  if (!vec.length) return null;

  const numOnly = (v: string | undefined, fallback: number): number => {
    if (!v) return fallback;
    const n = Number.parseFloat(v.replace(/[a-zA-Z%]+$/, ''));
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };

  const w = numOnly(vec.attr('android:width') || vec.attr('width'), 24);
  const h = numOnly(vec.attr('android:height') || vec.attr('height'), 24);
  const vw = numOnly(vec.attr('android:viewportWidth') || vec.attr('viewportWidth'), w);
  const vh = numOnly(vec.attr('android:viewportHeight') || vec.attr('viewportHeight'), h);

  const pathNodes = $('path');
  if (pathNodes.length === 0) return null;

  const svgPaths: string[] = [];
  pathNodes.each((_, el) => {
    const $p = $(el);
    const d = $p.attr('android:pathData') || $p.attr('pathData') || '';
    if (!d) return;
    const fillRaw = extractColorToken($p.attr('android:fillColor') || $p.attr('fillColor'));
    const strokeRaw = extractColorToken($p.attr('android:strokeColor') || $p.attr('strokeColor'));
    const strokeW = $p.attr('android:strokeWidth') || $p.attr('strokeWidth');
    const fillAlpha = $p.attr('android:fillAlpha') || $p.attr('fillAlpha');
    const fillRule = ($p.attr('android:fillType') || $p.attr('fillType') || '').toLowerCase();

    const attrs = [`d="${escapeXmlAttr(d)}"`];
    attrs.push(`fill="${fillRaw || (strokeRaw ? 'none' : 'currentColor')}"`);
    if (strokeRaw) attrs.push(`stroke="${strokeRaw}"`);
    if (strokeW) attrs.push(`stroke-width="${escapeXmlAttr(strokeW)}"`);
    if (fillAlpha) attrs.push(`fill-opacity="${escapeXmlAttr(fillAlpha)}"`);
    if (fillRule === 'evenodd') attrs.push(`fill-rule="evenodd"`);
    svgPaths.push(`  <path ${attrs.join(' ')} />`);
  });

  if (svgPaths.length === 0) return null;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${vw} ${vh}">`,
    ...svgPaths,
    '</svg>',
  ].join('\n');
}

interface DexInspectionSummary {
  dexFiles: string[];
  frameworks: string[];
  nativeAbis: string[];
  isHybridWeb: boolean;
  hybridWebRoot: string;
  apiUrls: string[];
  appPackages: string[];
  uiScreens: string[];
  uiRoutes: string[];
  dexHexColors: string[];
}

async function inspectApkArchive(
  zip: JSZip,
  filesOnly: JSZip.JSZipObject[],
  resIndex?: AndroidResourceIndex,
): Promise<{ manifest: DecodedApkManifest | null; dex: DexInspectionSummary; report: string }> {
  let manifest: DecodedApkManifest | null = null;
  const manifestFile = zip.file('AndroidManifest.xml');
  if (manifestFile) {
    try {
      const amBuf = await manifestFile.async('nodebuffer');
      manifest = decodeAndroidBinaryXml(amBuf, resIndex);
    } catch {
      manifest = null;
    }
  }

  const allPaths = filesOnly.map((e) => e.name);
  const dexFiles = allPaths.filter((p) => /^classes\d*\.dex$/i.test(p)).sort();
  const nativeAbis = Array.from(
    new Set(
      allPaths
        .map((p) => /^lib\/([^/]+)\//i.exec(p)?.[1] || '')
        .filter(Boolean),
    ),
  );
  const webIndex = allPaths.find((p) => /^assets\/(?:www|public|web)\/index\.html$/i.test(p));
  const flutterAssets = allPaths.some((p) => p.startsWith('assets/flutter_assets/'));
  const reactNativeBundle = allPaths.some((p) => p === 'assets/index.android.bundle');
  const unityData = allPaths.some((p) => p.startsWith('assets/bin/Data/'));

  const frameworks = new Set<string>();
  if (webIndex) frameworks.add('Hybrid WebView (Capacitor / Cordova / HTML5)');
  if (flutterAssets) frameworks.add('Flutter');
  if (reactNativeBundle) frameworks.add('React Native');
  if (unityData) frameworks.add('Unity 3D');

  const urlSet = new Set<string>();
  const pkgSet = new Set<string>();
  const screenSet = new Set<string>();
  const routeSet = new Set<string>();
  const hexSet = new Set<string>();

  const urlRe = /https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s"'<>\\)]*)?/g;
  const classRe = /L([a-zA-Z0-9_]+(?:\/[a-zA-Z0-9_]+){1,4})\/([A-Z][A-Za-z0-9_$]*);/g;
  const hexRe = /#[0-9a-fA-F]{6}\b/g;
  const ignoredPrefixes = [
    'android/', 'androidx/', 'java/', 'javax/', 'kotlin/', 'kotlinx/',
    'dalvik/', 'org/intellij/', 'org/jetbrains/', 'com/google/android/material',
    'com/google/gson', 'okhttp3/', 'okio/', 'retrofit2/', 'com/google/firebase/',
    'com/google/android/gms/',
  ];

  for (const dexName of dexFiles.slice(0, 4)) {
    const f = zip.file(dexName);
    if (!f) continue;
    try {
      const dexBuf = await f.async('nodebuffer');
      const slice = dexBuf.subarray(0, Math.min(dexBuf.length, 4 * 1024 * 1024)).toString('latin1');
      if (slice.includes('com/getcapacitor')) frameworks.add('Capacitor');
      if (slice.includes('org/apache/cordova')) frameworks.add('Cordova');
      if (slice.includes('androidx/compose')) frameworks.add('Jetpack Compose');
      if (slice.includes('com/google/firebase')) frameworks.add('Firebase');
      if (slice.includes('com/google/android/gms/ads')) frameworks.add('Google AdMob');
      if (slice.includes('okhttp3/') || slice.includes('retrofit2/')) frameworks.add('OkHttp / Retrofit API');

      let m: RegExpExecArray | null;
      urlRe.lastIndex = 0;
      while ((m = urlRe.exec(slice)) !== null && urlSet.size < 40) {
        const u = m[0].slice(0, 140);
        if (!/schemas\.android\.com|w3\.org|apache\.org|xmlns|ns\.adobe\.com/i.test(u)) {
          urlSet.add(u);
        }
      }

      classRe.lastIndex = 0;
      while ((m = classRe.exec(slice)) !== null && (pkgSet.size < 40 || screenSet.size < 60)) {
        const rawPkg = m[1];
        const clsName = m[2];
        if (!ignoredPrefixes.some((p) => rawPkg.startsWith(p))) {
          if (pkgSet.size < 40) pkgSet.add(rawPkg.replace(/\//g, '.'));
          if (
            screenSet.size < 60 &&
            /(?:Activity|Fragment|Screen|Page|Dialog|BottomSheet|Tab|ViewModel|NavGraph|Home|Profile|Dashboard|Login|Wallet|Checkout|Detail)s?$/i.test(clsName)
          ) {
            screenSet.add(`${rawPkg.replace(/\//g, '.')}.${clsName}`);
          }
        }
      }

      hexRe.lastIndex = 0;
      while ((m = hexRe.exec(slice)) !== null && hexSet.size < 30) {
        const hex = m[0].toUpperCase();
        if (hex !== '#000000' && hex !== '#FFFFFF') hexSet.add(hex);
      }
    } catch {
      // ignore oversized dex slice error
    }
  }

  // Scan React Native JS/Hermes bundle or Flutter libapp.so for UI screens, routes, hex colors
  if (reactNativeBundle) {
    const rnObj = zip.file('assets/index.android.bundle');
    if (rnObj) {
      try {
        const rnBuf = await rnObj.async('nodebuffer');
        const rnTxt = rnBuf.subarray(0, Math.min(rnBuf.length, 3 * 1024 * 1024)).toString('latin1');
        let m: RegExpExecArray | null;
        hexRe.lastIndex = 0;
        while ((m = hexRe.exec(rnTxt)) !== null && hexSet.size < 40) {
          hexSet.add(m[0].toUpperCase());
        }
        const rnScreenRe = /\b([A-Z][A-Za-z0-9]{2,32}(?:Screen|Page|Tab|Modal|Stack|Navigator))\b/g;
        while ((m = rnScreenRe.exec(rnTxt)) !== null && screenSet.size < 50) {
          screenSet.add(m[1]);
        }
      } catch {
        // ignore
      }
    }
  }

  const libAppEntry = filesOnly.find((e) => /^lib\/[^/]+\/libapp\.so$/i.test(e.name));
  if (libAppEntry) {
    try {
      const appSoBuf = await libAppEntry.async('nodebuffer');
      const soTxt = appSoBuf.subarray(0, Math.min(appSoBuf.length, 4 * 1024 * 1024)).toString('latin1');
      let m: RegExpExecArray | null;
      const flRouteRe = /\/[a-z][a-z0-9_-]{2,28}(?:\/[a-z0-9_-]{1,24}){0,2}/g;
      while ((m = flRouteRe.exec(soTxt)) !== null && routeSet.size < 35) {
        const r = m[0];
        if (!/^\/(dev|proc|sys|etc|data|system|usr|tmp|lib|asset|package)\b/i.test(r)) {
          routeSet.add(r);
        }
      }
      const flScreenRe = /\b([A-Z][A-Za-z0-9]{2,32}(?:Screen|Page|View|Widget|Dialog|Sheet|Tab))\b/g;
      while ((m = flScreenRe.exec(soTxt)) !== null && screenSet.size < 50) {
        screenSet.add(m[1]);
      }
    } catch {
      // ignore
    }
  }

  if (frameworks.size === 0) frameworks.add('Native Android (Java / Kotlin)');

  const hybridWebRoot = webIndex ? webIndex.replace(/\/index\.html$/i, '') : '';
  const dexSummary: DexInspectionSummary = {
    dexFiles,
    frameworks: Array.from(frameworks),
    nativeAbis,
    isHybridWeb: Boolean(webIndex),
    hybridWebRoot,
    apiUrls: Array.from(urlSet),
    appPackages: Array.from(pkgSet),
    uiScreens: Array.from(screenSet),
    uiRoutes: Array.from(routeSet),
    dexHexColors: Array.from(hexSet),
  };

  const lines: string[] = ['=== DEEP ANDROID APK INSPECTION ==='];
  if (manifest) {
    if (manifest.packageName) lines.push(`Package Name: ${manifest.packageName}`);
    if (manifest.appName) lines.push(`App Label: ${manifest.appName}`);
    if (manifest.versionName || manifest.versionCode) {
      lines.push(`Version: ${manifest.versionName || '-'} (code ${manifest.versionCode || '-'})`);
    }
    if (manifest.minSdk || manifest.targetSdk) {
      lines.push(`SDK Levels: minSdk=${manifest.minSdk || '?'} / targetSdk=${manifest.targetSdk || '?'}`);
    }
    if (manifest.permissions.length > 0) {
      lines.push(`Permissions (${manifest.permissions.length}):`, ...manifest.permissions.slice(0, 35).map((p) => `- ${p}`));
    }
    if (manifest.activities.length > 0) {
      lines.push(`Activities / Screens (${manifest.activities.length}):`, ...manifest.activities.slice(0, 35).map((a) => `- ${a}`));
    }
    if (manifest.services.length > 0) {
      lines.push(`Services (${manifest.services.length}): ${manifest.services.slice(0, 12).join(', ')}`);
    }
  }
  lines.push(`Detected Stack / Frameworks: ${dexSummary.frameworks.join(', ')}`);
  if (dexSummary.dexFiles.length > 0) lines.push(`DEX Files: ${dexSummary.dexFiles.join(', ')}`);
  if (dexSummary.nativeAbis.length > 0) lines.push(`Native ABIs: ${dexSummary.nativeAbis.join(', ')}`);
  if (dexSummary.isHybridWeb) {
    lines.push(`Hybrid Web Bundle Detected: ${dexSummary.hybridWebRoot}/index.html (can be extracted & cloned directly!)`);
  }
  if (dexSummary.uiScreens.length > 0) {
    lines.push(`Detected UI Screens / Components (${dexSummary.uiScreens.length}):`, ...dexSummary.uiScreens.slice(0, 25).map((s) => `- ${s}`));
  }
  if (dexSummary.uiRoutes.length > 0) {
    lines.push(`Detected Navigation Routes:`, ...dexSummary.uiRoutes.slice(0, 20).map((r) => `- ${r}`));
  }
  if (dexSummary.appPackages.length > 0) {
    lines.push(`Main Code Packages (top ${Math.min(20, dexSummary.appPackages.length)}):`, ...dexSummary.appPackages.slice(0, 20).map((p) => `- ${p}`));
  }
  if (dexSummary.apiUrls.length > 0) {
    lines.push(`Discovered URLs / Endpoints (top ${Math.min(20, dexSummary.apiUrls.length)}):`, ...dexSummary.apiUrls.slice(0, 20).map((u) => `- ${u}`));
  }

  return { manifest, dex: dexSummary, report: lines.join('\n') };
}

export async function extractApkForCloning(params: {
  baseDir: string;
  apkPath: string;
  extractDirName?: string;
}): Promise<{
  extractDirRel: string;
  blueprintRel: string;
  uiGuideRel: string;
  tokensRel: string;
  manifest: DecodedApkManifest | null;
  dex: DexInspectionSummary;
  extractedFiles: string[];
  decompiledLayouts: string[];
  convertedSvgs: string[];
  hybridEntryRel?: string;
  iconRel?: string;
  report: string;
}> {
  const { absPath } = resolveSafeWorkspaceFile(params.baseDir, params.apkPath);
  const resolvedBase = path.resolve(params.baseDir);
  const buf = fs.readFileSync(absPath);
  const zip = await JSZip.loadAsync(buf);
  const entries = Object.values(zip.files);
  const filesOnly = entries.filter((e) => !e.dir);

  // Parse resources.arsc first so manifest + layouts + vector XMLs resolve @color/@string/@dimen/@drawable!
  let resIndex: AndroidResourceIndex | undefined;
  const arscFile = zip.file('resources.arsc');
  if (arscFile) {
    try {
      const arscBuf = await arscFile.async('nodebuffer');
      resIndex = parseAndroidResourceTable(arscBuf);
    } catch {
      resIndex = undefined;
    }
  }

  const inspected = await inspectApkArchive(zip, filesOnly, resIndex);
  const rawPkg =
    params.extractDirName?.trim() ||
    inspected.manifest?.packageName ||
    resIndex?.packageName ||
    path.basename(absPath, path.extname(absPath));
  const safePkgStem = rawPkg.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '') || 'apk-app';
  const extractDirRel = `phone-apks/${safePkgStem}-extracted`;
  const extractRoot = path.resolve(resolvedBase, extractDirRel);
  if (!extractRoot.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Invalid APK extraction target path');
  }
  fs.mkdirSync(extractRoot, { recursive: true });

  // Also load sibling split_config.*.apk files in phone-apks/ (Android App Bundles store xxhdpi drawables, fonts, or libapp.so in splits!)
  const splitZips: Array<{ name: string; zip: JSZip; files: JSZip.JSZipObject[] }> = [];
  const phoneApksDir = path.dirname(absPath);
  if (fs.existsSync(phoneApksDir)) {
    const baseStem = path.basename(absPath, '.apk');
    const siblings = fs.readdirSync(phoneApksDir).filter((f) => f.endsWith('.apk') && f !== path.basename(absPath) && (f.startsWith(`${baseStem}-`) || f.startsWith(`${safePkgStem}-`)));
    for (const sib of siblings.slice(0, 4)) {
      try {
        const sBuf = fs.readFileSync(path.join(phoneApksDir, sib));
        const sZip = await JSZip.loadAsync(sBuf);
        splitZips.push({
          name: sib,
          zip: sZip,
          files: Object.values(sZip.files).filter((e) => !e.dir),
        });
      } catch {
        // skip unreadable split
      }
    }
  }

  // If resources.arsc was missing in base or we got Flutter/RN assets in splits, try split resources.arsc too
  if (!resIndex) {
    for (const sz of splitZips) {
      const sArsc = sz.zip.file('resources.arsc');
      if (sArsc) {
        try {
          resIndex = parseAndroidResourceTable(await sArsc.async('nodebuffer'));
          break;
        } catch {
          // ignore
        }
      }
    }
  }

  const extractedFiles: string[] = [];
  const decompiledLayouts: string[] = [];
  const decompiledMenus: string[] = [];
  const convertedSvgs: string[] = [];
  const fontFiles: string[] = [];
  const layoutSummaries: Array<{ file: string; rootTag: string; texts: string[]; colors: string[]; widgets: string[] }> = [];
  const extraHexColors = new Set<string>(inspected.dex.dexHexColors);

  let totalWrittenBytes = 0;
  const MAX_TOTAL_BYTES = 70 * 1024 * 1024;
  const MAX_EXTRACT_FILES = 360;

  const isUsefulAsset = (entryName: string): boolean => {
    if (inspected.dex.isHybridWeb && entryName.startsWith(`${inspected.dex.hybridWebRoot}/`)) return true;
    if (entryName.startsWith('assets/') && /\.(png|webp|jpg|jpeg|svg|json|ttf|otf|woff2?|html|css|js|txt|md)$/i.test(entryName)) return true;
    if (entryName === 'AndroidManifest.xml') return true;
    if (/^res\/(?:layout|menu|navigation|font|mipmap|drawable|color|values)[^/]*\/.+\.(png|webp|jpg|jpeg|svg|json|xml|ttf|otf)$/i.test(entryName)) {
      return true;
    }
    return false;
  };

  const allSourceEntries: JSZip.JSZipObject[] = [
    ...filesOnly,
    ...splitZips.flatMap((s) => s.files),
  ];

  // Prioritize manifests, layouts, menus, icons, fonts, hybrid web before generic drawables
  allSourceEntries.sort((a, b) => {
    const score = (n: string) => {
      if (n === 'AndroidManifest.xml') return 0;
      if (n.startsWith('res/layout') || n.startsWith('res/menu') || n.startsWith('res/navigation')) return 1;
      if (inspected.dex.isHybridWeb && n.startsWith(`${inspected.dex.hybridWebRoot}/`)) return 1;
      if (n.startsWith('res/font') || /\.(ttf|otf|woff2?)$/i.test(n)) return 2;
      if (/ic_launcher|logo|brand|splash|banner|avatar/i.test(n)) return 3;
      if (n.startsWith('assets/')) return 4;
      if (n.startsWith('res/drawable') && n.endsWith('.xml')) return 5;
      return 6;
    };
    return score(a.name) - score(b.name);
  });

  const writtenSet = new Set<string>();

  for (const entry of allSourceEntries) {
    if (extractedFiles.length >= MAX_EXTRACT_FILES || totalWrittenBytes >= MAX_TOTAL_BYTES) break;
    if (!isUsefulAsset(entry.name)) continue;

    const cleanEntryRel = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanEntryRel || cleanEntryRel.split('/').some((seg) => seg === '..')) continue;
    if (writtenSet.has(cleanEntryRel)) continue;

    const dest = path.resolve(extractRoot, cleanEntryRel);
    if (!dest.startsWith(`${extractRoot}${path.sep}`)) continue;

    try {
      const content = await entry.async('nodebuffer');
      if (totalWrittenBytes + content.length > MAX_TOTAL_BYTES) continue;

      const isBinaryXml =
        cleanEntryRel.endsWith('.xml') &&
        content.length >= 16 &&
        content.readUInt16LE(0) === 0x0003;

      if (isBinaryXml) {
        const decompiled = decompileAndroidBinaryXml(content, resIndex);
        decompiled.hexColors.forEach((c) => extraHexColors.add(c));

        const decompRel = `${extractDirRel}/decompiled/${cleanEntryRel}`;
        const decompAbs = path.resolve(resolvedBase, decompRel);
        fs.mkdirSync(path.dirname(decompAbs), { recursive: true });
        fs.writeFileSync(decompAbs, decompiled.xmlText, 'utf8');
        totalWrittenBytes += Buffer.byteLength(decompiled.xmlText, 'utf8');
        extractedFiles.push(decompRel);
        writtenSet.add(cleanEntryRel);

        if (cleanEntryRel.startsWith('res/layout')) {
          decompiledLayouts.push(decompRel);
          const $l = cheerio.load(decompiled.xmlText, { xmlMode: true });
          const rootEl = $l('*').first();
          const rootTag = (rootEl[0] && 'tagName' in rootEl[0] ? rootEl[0].tagName : '') || 'View';
          const texts = Array.from(
            new Set(
              decompiled.xmlText
                .match(/android:text="([^"]+)"/g)
                ?.map((m) => m.slice(14, -1).replace(/^@string\/[^()]+ \((.+)\)$/, '$1'))
                .filter((t) => t && !t.startsWith('@res/')) || [],
            ),
          ).slice(0, 12);
          const widgets = Array.from(
            new Set(
              $l('*')
                .map((_, el) => ('tagName' in el ? el.tagName.split('.').pop() || el.tagName : ''))
                .get()
                .filter(Boolean),
            ),
          ).slice(0, 14);
          layoutSummaries.push({
            file: decompRel,
            rootTag,
            texts,
            colors: decompiled.hexColors.slice(0, 8),
            widgets,
          });
        } else if (cleanEntryRel.startsWith('res/menu') || cleanEntryRel.startsWith('res/navigation')) {
          decompiledMenus.push(decompRel);
        } else if (cleanEntryRel.startsWith('res/drawable')) {
          const svg = androidVectorXmlToSvg(decompiled.xmlText);
          if (svg && convertedSvgs.length < 90) {
            const svgName = `${path.basename(cleanEntryRel, '.xml')}.svg`;
            const svgRel = `${extractDirRel}/decompiled/svg/${svgName}`;
            const svgAbs = path.resolve(resolvedBase, svgRel);
            fs.mkdirSync(path.dirname(svgAbs), { recursive: true });
            fs.writeFileSync(svgAbs, svg, 'utf8');
            convertedSvgs.push(svgRel);
            extractedFiles.push(svgRel);
          }
        }
      } else {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content);
        totalWrittenBytes += content.length;
        extractedFiles.push(`${extractDirRel}/${cleanEntryRel}`);
        writtenSet.add(cleanEntryRel);
        if (/\.(ttf|otf|woff2?)$/i.test(cleanEntryRel)) {
          fontFiles.push(`${extractDirRel}/${cleanEntryRel}`);
        }
      }
    } catch {
      // skip corrupt zip entry
    }
  }

  // Try Flutter AssetManifest / FontManifest
  let flutterManifestNote = '';
  const fontManifestRel = extractedFiles.find((f) => f.endsWith('flutter_assets/FontManifest.json'));
  if (fontManifestRel) {
    try {
      const fm = fs.readFileSync(path.resolve(resolvedBase, fontManifestRel), 'utf8');
      flutterManifestNote = `Flutter FontManifest.json:\n${fm.slice(0, 2000)}`;
    } catch {
      // ignore
    }
  }

  let hybridEntryRel: string | undefined;
  if (inspected.dex.isHybridWeb) {
    const candidate = `${extractDirRel}/${inspected.dex.hybridWebRoot}/index.html`;
    if (extractedFiles.includes(candidate)) hybridEntryRel = candidate;
  }

  const iconCandidate =
    extractedFiles.find((f) => /mipmap-xxxhdpi\/ic_launcher_round\.(png|webp)$/i.test(f)) ||
    extractedFiles.find((f) => /mipmap-xxxhdpi\/ic_launcher\.(png|webp)$/i.test(f)) ||
    extractedFiles.find((f) => /ic_launcher_round\.(png|webp)$/i.test(f)) ||
    extractedFiles.find((f) => /ic_launcher\.(png|webp)$/i.test(f)) ||
    extractedFiles.find((f) => /mipmap-[^/]*xxxhdpi\/.*\.(png|webp)$/i.test(f));

  const mergedColors: Array<{ name: string; hex: string }> = [
    ...(resIndex?.colors || []),
  ];
  const colorHexSeen = new Set(mergedColors.map((c) => c.hex.toUpperCase()));
  for (const hx of extraHexColors) {
    if (!colorHexSeen.has(hx.toUpperCase()) && mergedColors.length < 120) {
      colorHexSeen.add(hx.toUpperCase());
      mergedColors.push({ name: `extracted_${mergedColors.length + 1}`, hex: hx });
    }
  }

  // Pick important brand/theme colors first
  const priorityColors = [
    ...mergedColors.filter((c) => /primary|accent|brand|bg|background|surface|card|text|button|tab|nav|status|theme|green|blue|purple|orange|red/i.test(c.name)),
    ...mergedColors.filter((c) => !/primary|accent|brand|bg|background|surface|card|text|button|tab|nav|status|theme|green|blue|purple|orange|red/i.test(c.name)),
  ].slice(0, 65);

  const meaningfulStrings = (resIndex?.strings || [])
    .filter((s) => {
      const val = s.value.trim();
      return val.length >= 2 && val.length <= 120 && !/^https?:\/\//i.test(val) && !/%[0-9]*\$?[sd]/.test(s.name);
    })
    .slice(0, 180);

  const designTokens = {
    appName: inspected.manifest?.appName || resIndex?.strings.find((s) => s.name === 'app_name')?.value || safePkgStem,
    packageName: inspected.manifest?.packageName || resIndex?.packageName || safePkgStem,
    versionName: inspected.manifest?.versionName || '',
    frameworks: inspected.dex.frameworks,
    iconRel: iconCandidate || null,
    fonts: fontFiles.slice(0, 30),
    colors: priorityColors,
    themeStyles: (resIndex?.styles || []).filter((s) => /Theme|AppTheme/i.test(s.name)).slice(0, 15),
    dimens: (resIndex?.dimens || []).slice(0, 60),
    strings: meaningfulStrings,
    decompiledLayouts: decompiledLayouts.slice(0, 80),
    decompiledMenus: decompiledMenus.slice(0, 30),
    convertedSvgs: convertedSvgs.slice(0, 90),
    uiScreens: inspected.dex.uiScreens.slice(0, 40),
    uiRoutes: inspected.dex.uiRoutes.slice(0, 30),
  };

  const tokensRel = `${extractDirRel}/decompiled/design-tokens.json`;
  fs.mkdirSync(path.dirname(path.resolve(resolvedBase, tokensRel)), { recursive: true });
  fs.writeFileSync(path.resolve(resolvedBase, tokensRel), JSON.stringify(designTokens, null, 2), 'utf8');

  const uiGuideLines: string[] = [
    `# UI Design System, Colors & Copy: ${designTokens.appName}`,
    '',
    '## 1. Exact Color Palette (from resources.arsc & layouts)',
    ...(priorityColors.length > 0
      ? priorityColors.map((c) => `- \`${c.name}\`: **${c.hex}**`)
      : ['- (No named color tokens extracted; inspect screenshots/layouts)']),
    '',
    '## 2. App Themes & Surface Attributes',
    ...(designTokens.themeStyles.length > 0
      ? designTokens.themeStyles.slice(0, 8).flatMap((st) => [
          `### ${st.name}`,
          ...Object.entries(st.attrs).slice(0, 14).map(([k, v]) => `- \`${k}\`: ${v}`),
        ])
      : ['- (No explicit AppTheme style bag parsed)']),
    '',
    '## 3. Dimensions, Radii & Typography Sizes',
    ...(designTokens.dimens.length > 0
      ? designTokens.dimens.slice(0, 40).map((d) => `- \`${d.name}\`: ${d.value}`)
      : ['- (Use mobile standard 14–16px padding, 12–16px card corners, or read decompiled layouts)']),
    '',
    ...(fontFiles.length > 0 ? ['## 4. Extracted Font Files', ...fontFiles.map((f) => `- ${f}`), ''] : []),
    ...(flutterManifestNote ? ['## Flutter Manifest', flutterManifestNote, ''] : []),
    '## 5. Decompiled Screen Layouts (`decompiled/res/layout/*.xml`)',
    ...(layoutSummaries.length > 0
      ? layoutSummaries.slice(0, 45).map((ls) =>
          `- **${ls.file}** (root \`<${ls.rootTag}>\`)\n  - Widgets: ${ls.widgets.join(', ') || '-'}${ls.texts.length ? `\n  - Labels: "${ls.texts.join('", "')}"` : ''}${ls.colors.length ? `\n  - Colors: ${ls.colors.join(', ')}` : ''}`,
        )
      : ['- (No binary XML layouts found — likely Jetpack Compose / Flutter / React Native / Hybrid; inspect `uiScreens`, `assets/`, or call `device_inspect_app_ui` for live screenshot!)']),
    '',
    '## 6. Decompiled Menus & Navigation (`decompiled/res/menu`, `navigation`)',
    ...(decompiledMenus.length > 0 ? decompiledMenus.map((m) => `- ${m}`) : ['- (None found)']),
    '',
    `## 7. Ready-to-Use Vector SVG Icons (${convertedSvgs.length})`,
    ...(convertedSvgs.length > 0 ? convertedSvgs.slice(0, 60).map((s) => `- ${s}`) : ['- (Check PNG/WebP icons under `res/drawable*` and `res/mipmap*`)']),
    '',
    `## 8. App Copy & UI Labels (${meaningfulStrings.length} shown)`,
    ...meaningfulStrings.map((s) => `- \`${s.name}\`: "${s.value.replace(/\r?\n/g, ' ')}"`),
  ];

  const uiGuideRel = `${extractDirRel}/decompiled/UI_COPY_AND_COLORS.md`;
  fs.writeFileSync(path.resolve(resolvedBase, uiGuideRel), uiGuideLines.join('\n'), 'utf8');

  const blueprintLines: string[] = [
    `# APK Clone Blueprint: ${designTokens.appName}`,
    '',
    `- **Package Name**: ${designTokens.packageName}`,
    `- **Version**: ${inspected.manifest?.versionName || '-'} (code ${inspected.manifest?.versionCode || '-'})`,
    `- **Frameworks**: ${inspected.dex.frameworks.join(', ')}`,
    `- **APK Path**: ${params.apkPath}`,
    `- **Design System & Strings**: ${uiGuideRel}`,
    `- **Structured Tokens JSON**: ${tokensRel}`,
    hybridEntryRel ? `- **Extracted Hybrid Web Entry**: ${hybridEntryRel}` : '',
    iconCandidate ? `- **Extracted Launcher Icon**: ${iconCandidate}` : '',
    splitZips.length > 0 ? `- **Merged Split APKs**: ${splitZips.map((s) => s.name).join(', ')}` : '',
    '',
    '## 100% Visual Replica Instructions (Mandatory)',
    '1. Read `decompiled/UI_COPY_AND_COLORS.md` and `decompiled/design-tokens.json` FIRST to get exact brand hex colors, theme backgrounds, strings, tab labels, and typography.',
    decompiledLayouts.length > 0
      ? `2. Read the decompiled layout XMLs (e.g. \`${decompiledLayouts.slice(0, 5).join('`, `')}\`) and menus (\`${decompiledMenus.slice(0, 3).join('`, `') || 'none'}\`) to mirror the exact component hierarchy, card layout, top app bar, bottom navigation tabs, and spacing.`
      : '2. For Flutter / Jetpack Compose / React Native apps without XML layouts, inspect extracted `assets/`, `decompiled/svg/*.svg`, `uiScreens`, AND call `device_inspect_app_ui` (if phone connected) to capture the real running app screenshot + UI view bounds!',
    '3. Copy and reuse the real extracted icons (`decompiled/svg/*.svg`, `res/drawable*/`, `res/mipmap*/`), logos, and fonts into your cloned app project instead of substituting generic icons.',
    '4. Verify the clone visually using `run_app_preview` + `web_screenshot` (mobile viewport), inspect the captured screenshot, and refine until the UI looks 100% identical to the cloned APK.',
    '5. When ready to install on Android, call `build_apk` with `iconPath` set to the extracted icon PNG.',
    '',
    '## Summary Report',
    inspected.report,
    '',
    `## Extracted & Decompiled Assets (${extractedFiles.length} files)`,
    ...extractedFiles.slice(0, 120).map((f) => `- ${f}`),
  ].filter((l) => l !== '');

  const blueprintRel = `${extractDirRel}/CLONE_BLUEPRINT.md`;
  fs.writeFileSync(path.resolve(resolvedBase, blueprintRel), blueprintLines.join('\n'), 'utf8');

  return {
    extractDirRel,
    blueprintRel,
    uiGuideRel,
    tokensRel,
    manifest: inspected.manifest,
    dex: inspected.dex,
    extractedFiles,
    decompiledLayouts,
    convertedSvgs,
    hybridEntryRel,
    iconRel: iconCandidate,
    report: [
      inspected.report,
      '',
      `Blueprint & Decompiled UI extracted to: ${extractDirRel}/`,
      `- Blueprint: ${blueprintRel}`,
      `- Colors, Theme, Layouts & Copy: ${uiGuideRel}`,
      `- Design Tokens JSON: ${tokensRel}`,
      `- Decompiled XML Layouts: ${decompiledLayouts.length} | Converted SVG Icons: ${convertedSvgs.length} | Fonts: ${fontFiles.length}`,
      hybridEntryRel ? `- Hybrid HTML5 entry ready: ${hybridEntryRel}` : '',
      iconCandidate ? `- Icon asset: ${iconCandidate}` : '',
      `Total extracted/decompiled files: ${extractedFiles.length}`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}


