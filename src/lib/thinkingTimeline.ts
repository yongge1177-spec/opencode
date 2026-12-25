import type { Part } from './opencode';
import { extractStructuredThoughtSteps, sanitizeThoughtSummaryLabel } from './sanitizeThoughts';
import { collectWebSites } from './webSources';

export type TimelineNodeKind =
  | 'thought'
  | 'agent'
  | 'edit'
  | 'create'
  | 'read'
  | 'command'
  | 'web'
  | '3d'
  | 'batch'
  | 'taskDone'
  | 'other';

export interface TimelineDiffLine {
  type: 'add' | 'del' | 'ctx';
  lineNum?: number;
  text: string;
}

export interface TimelineCodeLine {
  lineNum: number;
  text: string;
}

export interface ConnectedTimelineNode {
  id: string;
  kind: TimelineNodeKind;
  phase: string;
  label: string;
  detail?: string;
  running: boolean;
  agentName?: string;
  filePath?: string;
  fileName?: string;
  isImageFile?: boolean;
  diffLines?: TimelineDiffLine[];
  codeLines?: TimelineCodeLine[];
  commandText?: string;
  outputPreview?: string;
  expandable?: boolean;
  sites?: string[];
}

type ToolPart = Extract<Part, { type: 'tool' }>;

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|svg|gif)$/i;

function extractRawFilePath(input: Record<string, unknown>): string {
  const candidates = [input.filePath, input.path, input.target_file, input.filename];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return '';
}

function extractShortTarget(input: Record<string, unknown>): string {
  const raw =
    extractRawFilePath(input) ||
    (typeof input.url === 'string'
      ? input.url
      : typeof input.query === 'string'
        ? input.query
        : typeof input.outputName === 'string'
          ? input.outputName
          : typeof input.command === 'string'
            ? input.command
            : typeof input.pattern === 'string'
              ? input.pattern
              : '');
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/^https?:\/\//i, '').split('/')[0] || '';
  }
  return raw.split('/').pop() || raw;
}

function parseUnifiedDiff(diffText: string): TimelineDiffLine[] {
  const lines = diffText.split('\n');
  const out: TimelineDiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  let inHunk = false;

  for (const raw of lines) {
    const hunkMatch = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(raw);
    if (hunkMatch) {
      oldLine = Number(hunkMatch[1]) || 1;
      newLine = Number(hunkMatch[2]) || 1;
      inHunk = true;
      continue;
    }
    if (!inHunk && (raw.startsWith('---') || raw.startsWith('+++') || raw.startsWith('diff ') || raw.startsWith('index '))) {
      continue;
    }
    if (raw.startsWith('-') && !raw.startsWith('---')) {
      out.push({ type: 'del', lineNum: oldLine, text: raw.slice(1) });
      oldLine += 1;
    } else if (raw.startsWith('+') && !raw.startsWith('+++')) {
      out.push({ type: 'add', lineNum: newLine, text: raw.slice(1) });
      newLine += 1;
    } else if (inHunk && !raw.startsWith('\\')) {
      const content = raw.startsWith(' ') ? raw.slice(1) : raw;
      out.push({ type: 'ctx', lineNum: newLine, text: content });
      oldLine += 1;
      newLine += 1;
    }
    if (out.length >= 60) break;
  }
  return out;
}

function extractDiffLinesFromTool(toolPart: ToolPart): TimelineDiffLine[] {
  const input = (toolPart.state?.input || {}) as Record<string, unknown>;
  const meta =
    toolPart.state && 'metadata' in toolPart.state && toolPart.state.metadata
      ? (toolPart.state.metadata as Record<string, unknown>)
      : {};

  // 1. Real unified diff in metadata
  if (typeof meta.diff === 'string' && meta.diff.trim()) {
    const parsed = parseUnifiedDiff(meta.diff);
    if (parsed.length > 0) return parsed;
  }

  // 2. Patch string in input
  if (typeof input.patch === 'string' && input.patch.trim()) {
    const parsed = parseUnifiedDiff(input.patch);
    if (parsed.length > 0) return parsed;
  }

  // 3. oldString / newString (OpenCode edit tool)
  const buildFromPair = (oldStr: string, newStr: string, baseLine = 1): TimelineDiffLine[] => {
    const oldLines = oldStr.split('\n');
    const newLines = newStr.split('\n');
    const out: TimelineDiffLine[] = [];

    // Trim shared prefix/suffix to spotlight actual changed lines + up to 1 context line
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < oldLines.length - prefix &&
      suffix < newLines.length - prefix &&
      oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
    ) {
      suffix += 1;
    }

    const delSlice = oldLines.slice(prefix, oldLines.length - suffix);
    const addSlice = newLines.slice(prefix, newLines.length - suffix);
    const startNum = baseLine + prefix;

    if (delSlice.length === 0 && addSlice.length === 0) {
      newLines.slice(0, 6).forEach((text, idx) => {
        out.push({ type: 'ctx', lineNum: baseLine + idx, text });
      });
      return out;
    }

    delSlice.slice(0, 20).forEach((text, idx) => {
      out.push({ type: 'del', lineNum: startNum + idx, text });
    });
    addSlice.slice(0, 20).forEach((text, idx) => {
      out.push({ type: 'add', lineNum: startNum + idx, text });
    });
    if (suffix > 0) {
      const ctxText = newLines[newLines.length - suffix];
      if (ctxText !== undefined) {
        out.push({ type: 'ctx', lineNum: startNum + addSlice.length, text: ctxText });
      }
    }
    return out;
  };

  const oldStr =
    typeof input.oldString === 'string'
      ? input.oldString
      : typeof input.old_string === 'string'
        ? input.old_string
        : typeof input.oldText === 'string'
          ? input.oldText
          : '';
  const newStr =
    typeof input.newString === 'string'
      ? input.newString
      : typeof input.new_string === 'string'
        ? input.new_string
        : typeof input.newText === 'string'
          ? input.newText
          : '';

  if (oldStr || newStr) {
    const startLine =
      typeof input.startLine === 'number' && input.startLine > 0 ? input.startLine : 1;
    return buildFromPair(oldStr, newStr, startLine);
  }

  // 4. edits array
  if (Array.isArray(input.edits) && input.edits.length > 0) {
    const first = input.edits[0] as Record<string, unknown>;
    if (first && typeof first === 'object') {
      const o = typeof first.oldText === 'string' ? first.oldText : typeof first.oldString === 'string' ? first.oldString : '';
      const n = typeof first.newText === 'string' ? first.newText : typeof first.newString === 'string' ? first.newString : '';
      if (o || n) return buildFromPair(o, n, 1);
    }
  }

  return [];
}

function extractCodeLinesFromTool(toolPart: ToolPart): TimelineCodeLine[] {
  const input = (toolPart.state?.input || {}) as Record<string, unknown>;
  const content =
    typeof input.content === 'string'
      ? input.content
      : typeof input.text === 'string'
        ? input.text
        : typeof input.code === 'string'
          ? input.code
          : '';
  if (!content.trim()) return [];
  return content
    .split('\n')
    .slice(0, 60)
    .map((text, idx) => ({ lineNum: idx + 1, text }));
}

function classifyToolKind(toolName: string): TimelineNodeKind {
  const name = toolName.toLowerCase();
  if (name === 'task' || name.includes('subagent') || name.endsWith('_task')) return 'agent';
  if (name.includes('todowrite') || name === 'todo' || name === 'plan') return 'other';
  if (name.includes('blender') || name.includes('ai_3d')) return '3d';
  if (name.includes('bash') || name.includes('shell') || name.includes('command')) return 'command';
  if (name === 'write' || name.includes('write_file') || name.includes('create_file') || name.includes('write_to_file')) {
    return 'create';
  }
  if (
    name.includes('edit') ||
    name.includes('patch') ||
    name.includes('replace') ||
    name.includes('write') ||
    name.includes('create') ||
    name.includes('fetch_asset')
  ) {
    return 'edit';
  }
  if (
    name.includes('websearch') ||
    name.includes('browse_') ||
    name.includes('inspect_website') ||
    name.includes('crawl_website') ||
    name.includes('extract_web_assets') ||
    name.includes('search_images') ||
    name.includes('search_media') ||
    name.includes('webfetch') ||
    name.includes('web_screenshot') ||
    name.includes('web_record')
  ) {
    return 'web';
  }
  if (
    name.includes('read') ||
    name.includes('list') ||
    name.includes('glob') ||
    name.includes('grep') ||
    name.includes('find') ||
    name.includes('analyze_file') ||
    name.includes('backend_plugins') ||
    name.includes('check_web_project')
  ) {
    return 'read';
  }
  return 'other';
}

function getToolOutputText(toolPart: ToolPart): string {
  if (toolPart.state?.status === 'completed' && typeof toolPart.state.output === 'string') {
    return toolPart.state.output.trim();
  }
  if (toolPart.state?.status === 'error' && typeof toolPart.state.error === 'string') {
    return toolPart.state.error.trim();
  }
  return '';
}

function looksLikeRawShell(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (
    /^(?:\/|\.\.?\/|(?:curl|wget|mkdir|rm|cp|mv|ls|cat|head|tail|find|grep|rg|sed|awk|npm|npx|yarn|pnpm|bun|git|node|tsx|python3?|pip|vite|tsc|eslint|chmod|echo|export|cd)\b)/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (/https?:\/\/|&&|\|\||[|><]|\s-[a-zA-Z]{1,4}\b|--[a-z-]+/i.test(trimmed)) {
    return true;
  }
  return false;
}

function extractPackageNamesFromInstall(cmd: string): string {
  const match = /\b(?:npm|yarn|pnpm|bun)\s+(?:install|add|i)\s+([^\n|&;]+)/i.exec(cmd)
    || /\bpip3?\s+install\s+([^\n|&;]+)/i.exec(cmd);
  if (!match) return '';
  const pkgs = match[1]
    .trim()
    .split(/\s+/)
    .filter((tok) => tok && !tok.startsWith('-'))
    .slice(0, 3);
  return pkgs.join(', ');
}

function extractFontFamilyFromCmd(cmd: string): string {
  const m = /family=([A-Za-z0-9+_-]+)/i.exec(cmd);
  if (m && m[1]) {
    return decodeURIComponent(m[1].replace(/\+/g, ' ')).split(':')[0].trim();
  }
  const fileMatch = /([A-Za-z0-9_-]+\.(?:woff2?|ttf|otf))/i.exec(cmd);
  return fileMatch ? fileMatch[1] : '';
}

function extractScriptOrTargetFromCmd(cmd: string): string {
  const fileMatch = /\b([A-Za-z0-9_.-]+\.(?:mjs|cjs|js|ts|py|sh|html|css|json))\b/i.exec(cmd);
  if (fileMatch) return fileMatch[1];
  const urlMatch = /https?:\/\/[^\s"'`]+/i.exec(cmd);
  if (urlMatch) {
    try {
      const u = new URL(urlMatch[0]);
      const last = u.pathname.split('/').filter(Boolean).pop();
      return last && last.length <= 36 ? last : u.hostname;
    } catch {
      return '';
    }
  }
  return '';
}

function humanizeBashCommand(rawCmd: string, rawDesc: string, running: boolean): string {
  const cleanDesc = rawDesc.trim();
  if (cleanDesc && !looksLikeRawShell(cleanDesc)) {
    const sanitized = sanitizeThoughtSummaryLabel(cleanDesc);
    if (sanitized) return sanitized;
    return cleanDesc.length > 96 ? `${cleanDesc.slice(0, 93)}...` : cleanDesc;
  }

  const cmd = rawCmd.toLowerCase();
  if (/fonts\.googleapis|fonts\.gstatic|\.woff2?|\.ttf|\.otf/.test(cmd)) {
    const fontName = extractFontFamilyFromCmd(rawCmd);
    if (fontName) {
      return running ? `Mengunduh font ${fontName}` : `Font ${fontName} disiapkan`;
    }
    return running ? 'Mengunduh font proyek' : 'Font proyek disiapkan';
  }

  const pkgs = extractPackageNamesFromInstall(rawCmd);
  if (pkgs) {
    return running ? `Menginstal ${pkgs}` : `Terpasang: ${pkgs}`;
  }

  if (/\b(curl|wget)\b/.test(cmd)) {
    const dlTarget = extractScriptOrTargetFromCmd(rawCmd);
    if (dlTarget) {
      return running ? `Mengunduh ${dlTarget}` : `${dlTarget} diunduh`;
    }
    return running ? 'Mengunduh sumber daya proyek' : 'Sumber daya proyek diunduh';
  }

  if (/\b(npm|yarn|pnpm|bun)\s+run\s+([a-z0-9:_-]+)/i.test(cmd)) {
    const scriptName = /\b(?:npm|yarn|pnpm|bun)\s+run\s+([a-z0-9:_-]+)/i.exec(rawCmd)?.[1] || 'build';
    return running ? `Menjalankan ${scriptName}` : `${scriptName} selesai dijalankan`;
  }

  if (/\b(tsc|vite\s+build|eslint)\b/.test(cmd)) {
    return running ? 'Memeriksa tipe & build kode' : 'Tipe & build kode diperiksa';
  }

  if (/\b(vitest|jest|pytest|playwright)\b|\b(npm|yarn|pnpm|bun)\s+test\b/.test(cmd)) {
    return running ? 'Menjalankan pengujian proyek' : 'Pengujian proyek selesai';
  }

  if (/\bmkdir\b/.test(cmd)) {
    const dirMatch = /\bmkdir(?:\s+-[a-z]+)*\s+([^\s&|;]+)/i.exec(rawCmd);
    const dirName = dirMatch?.[1]?.split('/').filter(Boolean).pop();
    if (dirName) {
      return running ? `Menyiapkan folder ${dirName}` : `Folder ${dirName} dibuat`;
    }
    return running ? 'Menyiapkan struktur folder' : 'Struktur folder dibuat';
  }

  if (/\b(node|tsx|python3?)\b/.test(cmd)) {
    const scriptTarget = extractScriptOrTargetFromCmd(rawCmd);
    if (scriptTarget) {
      return running ? `Menjalankan ${scriptTarget}` : `${scriptTarget} selesai dijalankan`;
    }
    return running ? 'Menjalankan skrip proyek' : 'Skrip proyek selesai';
  }

  if (/\b(ls|find|tree|grep|rg|cat|head|tail|wc|file|identify)\b/.test(cmd)) {
    const targetFile = extractScriptOrTargetFromCmd(rawCmd);
    if (targetFile) {
      return running ? `Memeriksa ${targetFile}` : `${targetFile} diperiksa`;
    }
    return running ? 'Memeriksa isi workspace' : 'Isi workspace diperiksa';
  }

  if (/\b(cp|mv|rm|chmod|unzip|tar)\b/.test(cmd)) {
    const targetFile = extractScriptOrTargetFromCmd(rawCmd);
    if (targetFile) {
      return running ? `Mengelola ${targetFile}` : `${targetFile} diperbarui`;
    }
    return running ? 'Mengelola file workspace' : 'File workspace diperbarui';
  }

  if (/\bgit\b/.test(cmd)) {
    return running ? 'Memeriksa status git' : 'Status git diperiksa';
  }

  const fallbackTarget = extractScriptOrTargetFromCmd(rawCmd);
  if (fallbackTarget) {
    return running ? `Memproses ${fallbackTarget}` : `${fallbackTarget} selesai diproses`;
  }
  return running ? 'Menjalankan perintah proyek' : 'Perintah proyek selesai';
}

function describeToolNode(
  toolPart: ToolPart,
  kind: TimelineNodeKind,
  running: boolean,
): Omit<ConnectedTimelineNode, 'id' | 'kind' | 'running'> {
  const name = (toolPart.tool || '').toLowerCase();
  const input = (toolPart.state?.input || {}) as Record<string, unknown>;
  const meta =
    toolPart.state && 'metadata' in toolPart.state && toolPart.state.metadata
      ? (toolPart.state.metadata as Record<string, unknown>)
      : {};
  const isError = toolPart.state?.status === 'error';
  const filePath = extractRawFilePath(input);
  const target = extractShortTarget(input);
  const outputText = getToolOutputText(toolPart);
  const outputPreview = outputText ? outputText.slice(0, 1200) : undefined;

  if (kind === 'agent') {
    const rawAgent =
      typeof input.subagent_type === 'string'
        ? input.subagent_type
        : typeof input.agent === 'string'
          ? input.agent
          : 'agent';
    const desc =
      typeof input.description === 'string'
        ? input.description
        : toolPart.state?.status === 'completed' && toolPart.state?.title
          ? toolPart.state.title
          : '';
    const liveStep =
      typeof meta.liveStep === 'string' && meta.liveStep.trim()
        ? sanitizeThoughtSummaryLabel(meta.liveStep)
        : '';
    const subStepsPreview =
      typeof meta.subStepsPreview === 'string' && meta.subStepsPreview.trim()
        ? meta.subStepsPreview.trim()
        : '';
    const agentLabel = rawAgent.replace(/^@/, '');
    const cleanDesc = sanitizeThoughtSummaryLabel(desc) || `Mengerjakan tugas dengan ${agentLabel}`;
    const labelWithLive =
      running && liveStep && liveStep.toLowerCase() !== cleanDesc.toLowerCase()
        ? `${cleanDesc.replace(/\.$/, '')} · ${liveStep}`
        : isError
          ? `Gagal: ${cleanDesc.replace(/\.$/, '')}`
          : running
            ? cleanDesc
            : `Selesai: ${cleanDesc.replace(/\.$/, '')}`;
    const combinedPreview =
      subStepsPreview && outputPreview
        ? `${subStepsPreview}\n\n${outputPreview}`.slice(0, 1200)
        : outputPreview || subStepsPreview || undefined;
    return {
      phase: isError ? 'Error' : running ? 'Agent' : 'Tugas selesai',
      label: labelWithLive,
      agentName: agentLabel,
      outputPreview: combinedPreview,
      expandable: Boolean(combinedPreview),
    };
  }

  if (name.includes('todowrite') || name === 'todo') {
    const rawTodos = Array.isArray(input.todos)
      ? (input.todos as Array<{ content?: string; status?: string }>)
      : [];
    const activeTodo = rawTodos.find((t) => t?.status === 'in_progress') || rawTodos[0];
    const doneCount = rawTodos.filter((t) => t?.status === 'completed').length;
    const activeText = activeTodo?.content ? sanitizeThoughtSummaryLabel(activeTodo.content) : '';
    const planLabel =
      rawTodos.length > 0
        ? activeText
          ? `Rencana (${doneCount}/${rawTodos.length}): ${activeText}`
          : `Menyusun rencana kerja (${rawTodos.length} langkah)`
        : running
          ? 'Menyusun rencana kerja...'
          : 'Rencana kerja diperbarui';
    return {
      phase: running ? 'Planning' : 'Planned',
      label: planLabel,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('run_app_preview')) {
    return {
      phase: isError ? 'Error' : running ? 'Launching' : 'Preview Ready',
      label: isError
        ? 'Gagal menjalankan preview aplikasi'
        : running
          ? 'Menjalankan server preview aplikasi'
          : 'Server preview aplikasi siap',
      detail: target || undefined,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('extract_archive')) {
    return {
      phase: isError ? 'Error' : running ? 'Extracting' : 'Extracted',
      label: isError
        ? `Gagal mengekstrak ${target || 'arsip'}`
        : running
          ? `Mengekstrak ${target || 'arsip'}`
          : `${target || 'Arsip'} diekstrak`,
      detail: target || undefined,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (kind === '3d') {
    const out = typeof input.outputName === 'string' && input.outputName ? input.outputName : 'model 3D';
    const engineTag = name.includes('generate_ai_3d')
      ? input.engine === 'trellis'
        ? 'TRELLIS.2'
        : input.engine === 'hunyuan3d'
          ? 'Hunyuan3D'
          : 'AI 3D'
      : 'Blender';
    return {
      phase: isError ? 'Error' : running ? '3D Build' : 'Built 3D',
      label: isError
        ? `Gagal membuat ${out} (${engineTag})`
        : running
          ? `Membuat ${out} (${engineTag})`
          : `${out} selesai dibuat (${engineTag})`,
      detail: out,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (kind === 'create') {
    const codeLines = extractCodeLinesFromTool(toolPart);
    const fname = target || 'file';
    return {
      phase: isError ? 'Error' : running ? 'Creating' : 'File dibuat',
      label: isError ? `Gagal membuat ${fname}` : running ? `Membuat ${fname}` : `${fname} dibuat`,
      detail: fname,
      filePath: filePath || undefined,
      fileName: fname,
      isImageFile: IMAGE_EXT_RE.test(fname),
      codeLines: codeLines.length > 0 ? codeLines : undefined,
      expandable: codeLines.length > 0 || Boolean(outputPreview),
      outputPreview,
    };
  }

  if (kind === 'edit') {
    if (name.includes('fetch_asset')) {
      return {
        phase: isError ? 'Error' : running ? 'Assets' : 'Aset disimpan',
        label: isError
          ? 'Gagal mengunduh aset visual'
          : running
            ? 'Mengunduh aset visual pendukung'
            : 'Menyimpan aset visual ke workspace',
        detail: target || undefined,
        expandable: Boolean(outputPreview),
        outputPreview,
      };
    }
    const diffLines = extractDiffLinesFromTool(toolPart);
    const fname = target || 'file';
    return {
      phase: isError ? 'Error' : running ? 'Editing' : 'File diedit',
      label: isError ? `Gagal mengedit ${fname}` : running ? `Mengedit ${fname}` : `${fname} diedit`,
      detail: fname,
      filePath: filePath || undefined,
      fileName: fname,
      isImageFile: IMAGE_EXT_RE.test(fname),
      diffLines: diffLines.length > 0 ? diffLines : undefined,
      expandable: diffLines.length > 0 || Boolean(outputPreview),
      outputPreview,
    };
  }

  if (kind === 'command') {
    const rawCmd = typeof input.command === 'string' ? input.command.trim() : '';
    const desc =
      typeof input.description === 'string' && input.description.trim()
        ? input.description.trim()
        : toolPart.state?.status === 'completed' && toolPart.state?.title
          ? toolPart.state.title.trim()
          : '';
    const baseLabel = humanizeBashCommand(rawCmd, desc, running);
    return {
      phase: isError ? 'Error' : running ? 'Running' : 'Command',
      label: isError ? `Gagal: ${baseLabel}` : baseLabel,
      commandText: rawCmd || undefined,
      outputPreview,
      expandable: Boolean(rawCmd || outputPreview),
    };
  }

  if (name.includes('check_web_project')) {
    return {
      phase: isError ? 'Error' : running ? 'Checking' : 'Verified',
      label: isError
        ? 'Pemeriksaan proyek menemukan kendala'
        : running
          ? 'Memeriksa struktur & kode proyek'
          : 'Struktur proyek diperiksa',
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('analyze_file')) {
    const fname = target || 'lampiran';
    return {
      phase: isError ? 'Error' : running ? 'Reading' : 'Dibaca',
      label: isError
        ? `Gagal menganalisis ${fname}`
        : running
          ? `Menganalisis ${fname}`
          : `${fname} dianalisis`,
      filePath: filePath || undefined,
      fileName: fname,
      isImageFile: IMAGE_EXT_RE.test(fname),
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('backend_plugins')) {
    return {
      phase: running ? 'Reading' : 'Plugins',
      label: running ? 'Memeriksa daftar plugin backend' : 'Daftar plugin diperiksa',
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('build_apk')) {
    return {
      phase: isError ? 'Error' : running ? 'Building' : 'APK',
      label: isError
        ? 'Gagal menyiapkan form APK'
        : running
          ? 'Menyiapkan form APK'
          : 'Form APK siap diisi',
      detail: target || undefined,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('device_list_files')) {
    const dirLabel = typeof input.dir === 'string' && input.dir ? input.dir : 'Penyimpanan HP';
    return {
      phase: isError ? 'Error' : running ? 'Phone' : 'File HP',
      label: isError
        ? `Gagal membaca folder ${dirLabel}`
        : running
          ? `Memindai file di ${dirLabel}`
          : `Daftar file ${dirLabel} dibaca`,
      detail: dirLabel,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('device_read_file')) {
    const rawP = typeof input.phonePath === 'string' ? input.phonePath.split('/').pop() || input.phonePath : 'file HP';
    return {
      phase: isError ? 'Error' : running ? 'Phone' : 'Dibaca',
      label: isError
        ? `Gagal membaca ${rawP} dari HP`
        : running
          ? `Mengambil ${rawP} dari HP`
          : `${rawP} diambil dari HP`,
      detail: rawP,
      fileName: rawP,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('device_list_apks')) {
    return {
      phase: isError ? 'Error' : running ? 'Phone' : 'APK HP',
      label: isError
        ? 'Gagal memeriksa daftar APK di HP'
        : running
          ? 'Memeriksa APK terpasang di HP'
          : 'Daftar APK di HP dibaca',
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('device_pull_apk')) {
    const pkg = typeof input.packageName === 'string' ? input.packageName : 'APK';
    return {
      phase: isError ? 'Error' : running ? 'Cloning' : 'APK Siap',
      label: isError
        ? `Gagal menarik ${pkg}`
        : running
          ? `Menarik & membongkar UI APK ${pkg}`
          : `UI & aset APK ${pkg} siap di-clone`,
      detail: pkg,
      fileName: `${pkg}.apk`,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (name.includes('device_inspect_app_ui')) {
    const pkg = typeof input.packageName === 'string' && input.packageName ? input.packageName : 'aplikasi';
    return {
      phase: isError ? 'Error' : running ? 'Inspect UI' : 'Layar Dibaca',
      label: isError
        ? `Gagal menangkap layar ${pkg}`
        : running
          ? `Menangkap tampilan & layout ${pkg} di HP`
          : `Tampilan layar ${pkg} siap ditiru`,
      detail: pkg,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (kind === 'web') {
    if (name.includes('web_screenshot') || name.includes('web_record')) {
      const video = name.includes('web_record');
      return {
        phase: isError ? 'Error' : running ? (video ? 'Recording' : 'Capturing') : 'Web',
        label: isError
          ? `Gagal ${video ? 'merekam' : 'mengambil screenshot'} web`
          : running
            ? video
              ? 'Merekam halaman web'
              : 'Mengambil screenshot web'
            : video
              ? 'Rekaman web siap'
              : 'Screenshot web siap',
        detail: target || undefined,
        outputPreview,
        expandable: Boolean(outputPreview),
      };
    }
    if (name.includes('search_images') || name.includes('search_media')) {
      const isMedia = name.includes('search_media');
      return {
        phase: isError ? 'Error' : running ? 'Searching' : isMedia ? 'Media' : 'Gambar',
        label: isError
          ? `Gagal mencari ${isMedia ? 'media' : 'gambar'} referensi`
          : running
            ? `Mencari ${isMedia ? 'GIF/video' : 'gambar & ikon'} referensi`
            : `Referensi ${isMedia ? 'media' : 'gambar & ikon'} disiapkan`,
        detail: target || undefined,
        outputPreview,
        expandable: Boolean(outputPreview),
      };
    }
    if (name.includes('inspect_website') || name.includes('crawl_website') || name.includes('extract_web_assets')) {
      return {
        phase: isError ? 'Error' : running ? 'Inspecting' : 'Web',
        label: isError
          ? `Gagal memeriksa ${target || 'referensi web'}`
          : running
            ? 'Memeriksa referensi tampilan web'
            : `${target || 'Referensi web'} diperiksa`,
        detail: target || undefined,
        outputPreview,
        expandable: Boolean(outputPreview),
      };
    }
    return {
      phase: isError ? 'Error' : running ? 'Searching' : 'Web',
      label: isError
        ? `Gagal mencari ${target || 'referensi online'}`
        : running
          ? 'Mencari referensi online'
          : `${target || 'Referensi web'} dibaca`,
      detail: target || undefined,
      outputPreview,
      expandable: Boolean(outputPreview),
    };
  }

  if (kind === 'read') {
    const fname = target || 'file';
    const isListLike = name.includes('list') || name.includes('glob') || name.includes('grep') || name.includes('find');
    return {
      phase: isError ? 'Error' : running ? 'Reading' : 'Dibaca',
      label: isError
        ? `Gagal membaca ${fname}`
        : isListLike
          ? running
            ? `Memindai ${fname}`
            : `${fname} diperiksa`
          : running
            ? `Membaca ${fname}`
            : `${fname} dibaca`,
      detail: fname,
      filePath: filePath || undefined,
      fileName: fname,
      isImageFile: !isListLike && IMAGE_EXT_RE.test(fname),
      outputPreview,
      expandable: Boolean(outputPreview || (filePath && IMAGE_EXT_RE.test(fname))),
    };
  }

  if (name.includes('share_files')) {
    return {
      phase: running ? 'Preparing' : 'Siap',
      label: running ? 'Menyiapkan file unduhan' : 'File unduhan disiapkan',
    };
  }

  if (name.includes('question')) {
    return {
      phase: running ? 'Waiting' : 'Konfirmasi',
      label: running ? 'Menunggu pilihan dari kamu' : 'Mengajukan konfirmasi langkah',
    };
  }

  const rawToolLabel = target
    ? isError
      ? `Gagal memproses ${target}`
      : running
        ? `Memproses ${target}`
        : `${target} selesai diproses`
    : isError
      ? `Gagal menjalankan ${name || 'proses'}`
      : running
        ? `Menjalankan ${name || 'proses'}`
        : `${name || 'Proses'} selesai`;
  return {
    phase: isError ? 'Error' : running ? 'Working' : 'Selesai',
    label: rawToolLabel,
    detail: target || undefined,
    outputPreview,
    expandable: Boolean(outputPreview),
  };
}

export function buildConnectedTimeline(parts: Part[], isStreaming: boolean): ConnectedTimelineNode[] {
  const nodes: ConnectedTimelineNode[] = [];
  const seenThoughtKeys = new Set<string>();

  const pushNode = (node: ConnectedTimelineNode) => {
    const clean = node.label.trim();
    if (!clean) return;
    if (node.kind === 'thought') {
      const k = clean.toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (k && seenThoughtKeys.has(k)) {
        if (!node.running) return;
        const lastIdx = nodes.length - 1;
        if (lastIdx >= 0 && nodes[lastIdx]?.kind === 'thought') {
          nodes[lastIdx] = { ...nodes[lastIdx], running: true };
          return;
        }
      }
      if (k) seenThoughtKeys.add(k);
    }
    nodes.push({ ...node, label: clean });
  };

  let i = 0;
  while (i < parts.length) {
    const part = parts[i];
    if (!part) {
      i += 1;
      continue;
    }

    if (part.type === 'reasoning') {
      const reasoningChunk: string[] = [];
      const firstId = part.id || `r-${i}`;
      while (i < parts.length && parts[i]?.type === 'reasoning') {
        const rp = parts[i] as Extract<Part, { type: 'reasoning' }>;
        if (rp.text?.trim()) reasoningChunk.push(rp.text.trim());
        i += 1;
      }

      const isLatestPart = i >= parts.length;
      const running = isStreaming && isLatestPart;
      const extractedSteps = extractStructuredThoughtSteps(reasoningChunk, 8);
      const steps =
        extractedSteps.length > 0
          ? extractedSteps
          : reasoningChunk.length > 0
            ? [running ? 'Sedang berpikir...' : 'Memikirkan langkahnya']
            : [];

      steps.forEach((step, idx) => {
        pushNode({
          id: `${firstId}-${idx}`,
          kind: 'thought',
          phase: 'Thinking',
          label: step,
          running: running && idx === steps.length - 1,
        });
      });
      continue;
    }

    if (part.type === 'tool') {
      const kind = classifyToolKind(part.tool || '');

      if (kind === 'agent') {
        const running = part.state?.status === 'running' || part.state?.status === 'pending';
        const info = describeToolNode(part, kind, running);
        pushNode({
          id: part.id || `ag-${i}`,
          kind: running ? 'agent' : 'taskDone',
          ...info,
          running,
        });
        i += 1;
        continue;
      }

      // Group consecutive web searches or directory scans to keep timeline crisp,
      // while keeping individual file edits, file creations, image reads, and commands distinct!
      if (kind === 'web') {
        const group: ToolPart[] = [part];
        let j = i + 1;
        while (j < parts.length && parts[j]?.type === 'tool') {
          const nextTool = parts[j] as ToolPart;
          if (classifyToolKind(nextTool.tool || '') === 'web') {
            group.push(nextTool);
            j += 1;
          } else {
            break;
          }
        }
        const running = group.some((t) => t.state?.status === 'running' || t.state?.status === 'pending');
        const sites = collectWebSites(group);
        const siteLabel = sites.length > 0
          ? (running ? `Mencari di web · ${sites.length} situs` : `Menjelajahi ${sites.length} situs`)
          : '';
        if (group.length === 1) {
          const info = describeToolNode(group[0], kind, running);
          pushNode({
            id: group[0].id || `tool-${i}`,
            kind,
            ...info,
            label: siteLabel || info.label,
            sites,
            running,
          });
        } else {
          pushNode({
            id: group[0].id || `tool-${i}`,
            kind: 'web',
            phase: running ? 'Searching' : 'Web',
            label: siteLabel || `Menyiapkan ${group.length} referensi web & aset`,
            sites,
            running,
          });
        }
        i = j;
        continue;
      }

      // For consecutive file edits/creations, render each file card individually,
      // then synthesize a clean 'Selesai menyimpan ...' batch summary node right after!
      if (kind === 'create' || kind === 'edit') {
        const batchFiles: string[] = [];
        let hasCreated = false;
        let hasEdited = false;
        let anyRunning = false;
        let j = i;

        while (j < parts.length && parts[j]?.type === 'tool') {
          const tp = parts[j] as ToolPart;
          const tk = classifyToolKind(tp.tool || '');
          if (tk !== 'create' && tk !== 'edit') break;

          const running = tp.state?.status === 'running' || tp.state?.status === 'pending';
          if (running) anyRunning = true;
          if (tk === 'create') hasCreated = true;
          if (tk === 'edit') hasEdited = true;

          const info = describeToolNode(tp, tk, running);
          pushNode({
            id: tp.id || `tool-${j}`,
            kind: tk,
            ...info,
            running,
          });
          if (info.fileName && !batchFiles.includes(info.fileName)) {
            batchFiles.push(info.fileName);
          }
          j += 1;
        }

        if (!anyRunning && batchFiles.length >= 2) {
          const fileListLabel =
            batchFiles.length <= 3
              ? batchFiles.join(', ')
              : `${batchFiles.slice(0, 2).join(', ')} +${batchFiles.length - 2} file`;
          pushNode({
            id: `batch-${i}-${j}`,
            kind: 'batch',
            phase: 'Selesai',
            label:
              hasCreated && !hasEdited
                ? 'Selesai menambahkan file'
                : `Selesai menyimpan ${fileListLabel}`,
            running: false,
          });
        }

        i = j;
        continue;
      }

      // Single read / command / 3d / other
      const running = part.state?.status === 'running' || part.state?.status === 'pending';
      const info = describeToolNode(part, kind, running);
      pushNode({
        id: part.id || `tool-${i}`,
        kind,
        ...info,
        running,
      });
      i += 1;
      continue;
    }

    i += 1;
  }

  // While streaming, keep an active terminal node when writing final answer or starting
  if (isStreaming) {
    const hasRunningNode = nodes.some((n) => n.running);
    if (!hasRunningNode) {
      let lastNonTextIdx = -1;
      for (let k = parts.length - 1; k >= 0; k -= 1) {
        if (parts[k]?.type === 'tool' || parts[k]?.type === 'reasoning') {
          lastNonTextIdx = k;
          break;
        }
      }
      const trailing = lastNonTextIdx === -1 ? parts : parts.slice(lastNonTextIdx + 1);
      const writingAnswer = trailing.some(
        (p) => p?.type === 'text' && !p.synthetic && Boolean(p.text?.trim()),
      );
      if (writingAnswer && nodes.length > 0) {
        pushNode({
          id: 'writing-final-response',
          kind: 'thought',
          phase: 'Writing',
          label: 'Menulis jawaban...',
          running: true,
        });
      } else if (nodes.length === 0) {
        pushNode({
          id: 'initial-thinking',
          kind: 'thought',
          phase: 'Thinking',
          label: 'Sedang berpikir...',
          running: true,
        });
      }
    }
  }

  return nodes;
}

/**
 * Generates dynamic concise sheet title like:
 * "Mengedit 2 file, membuat 2 file dan ..."
 */
export function buildTimelineSheetTitle(
  nodes: ConnectedTimelineNode[],
  isStreaming: boolean,
): string {
  const editedFiles = new Set<string>();
  const createdFiles = new Set<string>();
  const readFiles = new Set<string>();
  let commandCount = 0;
  let webCount = 0;
  let agentCount = 0;
  let threeDCount = 0;
  const meaningfulThoughts: string[] = [];

  for (const n of nodes) {
    if (n.kind === 'edit') editedFiles.add(n.fileName || n.id);
    else if (n.kind === 'create') createdFiles.add(n.fileName || n.id);
    else if (n.kind === 'read') readFiles.add(n.fileName || n.id);
    else if (n.kind === 'command') commandCount += 1;
    else if (n.kind === 'web') webCount += 1;
    else if (n.kind === 'agent' || n.kind === 'taskDone') agentCount += 1;
    else if (n.kind === '3d') threeDCount += 1;
    else if (
      n.kind === 'thought' &&
      n.label &&
      n.label !== 'Sedang berpikir...' &&
      n.label !== 'Memikirkan langkahnya' &&
      n.label !== 'Menulis jawaban...'
    ) {
      meaningfulThoughts.push(n.label);
    }
  }

  const segments: string[] = [];
  if (editedFiles.size > 0) segments.push(`Mengedit ${editedFiles.size} file`);
  if (createdFiles.size > 0) {
    segments.push(`${segments.length > 0 ? 'membuat' : 'Membuat'} ${createdFiles.size} file`);
  }
  if (threeDCount > 0 && segments.length < 2) {
    segments.push(`${segments.length > 0 ? 'membuat' : 'Membuat'} ${threeDCount} model 3D`);
  }
  if (agentCount > 0 && segments.length < 2) {
    segments.push(`${segments.length > 0 ? 'menjalankan' : 'Menjalankan'} ${agentCount} subagent`);
  }
  if (webCount > 0 && segments.length < 2) {
    segments.push(`${segments.length > 0 ? 'menjelajahi' : 'Menjelajahi'} ${webCount} sumber web`);
  }
  if (readFiles.size > 0 && segments.length < 2) {
    segments.push(`${segments.length > 0 ? 'membaca' : 'Membaca'} ${readFiles.size} file`);
  }
  if (commandCount > 0 && segments.length < 2) {
    segments.push(
      `${segments.length > 0 ? 'menjalankan' : 'Menjalankan'} ${commandCount} perintah`,
    );
  }

  if (segments.length === 0) {
    if (meaningfulThoughts.length > 0) {
      return isStreaming
        ? meaningfulThoughts[meaningfulThoughts.length - 1]
        : `Proses berpikir (${meaningfulThoughts.length} langkah)`;
    }
    return isStreaming ? 'Sedang berpikir...' : 'Ringkasan';
  }

  const hasMore =
    (editedFiles.size > 0 && (createdFiles.size > 0 || commandCount > 0 || readFiles.size > 0 || webCount > 0)) ||
    nodes.length >= 6;

  if (segments.length >= 2) {
    return hasMore ? `${segments[0]}, ${segments[1]} dan ...` : `${segments[0]} dan ${segments[1]}`;
  }
  return hasMore && isStreaming ? `${segments[0]}...` : segments[0];
}
