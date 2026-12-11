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
      sections.push(
        '',
        'Entry Tree (top 100):',
        ...entries.slice(0, 100).map((e) => `- ${e.dir ? '[DIR] ' : ''}${e.name}`),
      );

      for (const keyName of ['package.json', 'manifest.json', 'pubspec.yaml', 'README.md', 'readme.md']) {
        const hit = zip.file(keyName) || entries.find((e) => !e.dir && e.name.endsWith(`/${keyName}`));
        if (hit) {
          const content = await hit.async('text');
          sections.push('', `--- ${hit.name} ---`, content.slice(0, 4000));
        }
      }

      const androidManifest = zip.file('AndroidManifest.xml');
      if (androidManifest) {
        const amBuf = await androidManifest.async('nodebuffer');
        const amStrings = extractPrintableStrings(amBuf, 4, 80);
        sections.push('', '--- AndroidManifest.xml (extracted strings) ---', amStrings.join('\n'));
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
