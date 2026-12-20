import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '.cache', '__MACOSX']);
const MAX_ARCHIVE_FILES = 2500;
const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
const MAX_ACTIVE_PREVIEWS = 6;
const IDLE_TTL_MS = 30 * 60 * 1000;
const MAX_LOG_LINES = 250;

export function isBlockedSecretFile(name: string): boolean {
  if (name === '.env.example') return false;
  return name === '.env' || name.startsWith('.env.');
}

export function resolveSafeWorkspacePath(baseDir: string, relInput: string): string | null {
  const cleaned = relInput.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(`${baseDir}${path.sep}`)) {
    return null;
  }
  const rel = path.relative(baseDir, resolved);
  const parts = rel ? rel.split(path.sep) : [];
  if (parts.some((p) => IGNORED_DIRS.has(p) || isBlockedSecretFile(p))) {
    return null;
  }
  return resolved;
}

function buildSanitizedChildEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HOME: process.env.HOME || '/tmp',
    TMPDIR: process.env.TMPDIR || '/tmp',
    LANG: process.env.LANG || 'C.UTF-8',
    LC_ALL: process.env.LC_ALL || 'C.UTF-8',
    NODE_ENV: 'development',
    PYTHONUNBUFFERED: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    ...extra,
  };
}

function sanitizeArchiveRelPath(rawEntryName: string): string | null {
  const normalized = rawEntryName.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) return null;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((p) => p === '..' || p === '.' || IGNORED_DIRS.has(p) || isBlockedSecretFile(p))) {
    return null;
  }
  return parts.join('/');
}

function stripSingleWrapperFolder(paths: string[]): string | null {
  if (paths.length === 0) return null;
  const firstSegments = new Set(
    paths
      .map((p) => p.split('/'))
      .filter((segs) => segs.length > 1)
      .map((segs) => segs[0]),
  );
  if (firstSegments.size !== 1) return null;
  const onlyRoot = Array.from(firstSegments)[0];
  const allHaveWrapper = paths.every((p) => p.startsWith(`${onlyRoot}/`));
  return allHaveWrapper ? onlyRoot : null;
}

function listProjectEntries(dir: string): {
  projectType: string;
  entries: string[];
  fileCount: number;
} {
  const entries: string[] = [];
  let fileCount = 0;

  const walk = (curr: string, rel: string, depth: number) => {
    if (depth > 4 || entries.length >= 120) return;
    const list = fs.readdirSync(curr, { withFileTypes: true });
    for (const ent of list) {
      if (IGNORED_DIRS.has(ent.name) || isBlockedSecretFile(ent.name) || ent.name.startsWith('.')) {
        continue;
      }
      const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(path.join(curr, ent.name), nextRel, depth + 1);
      } else if (ent.isFile()) {
        fileCount += 1;
        if (entries.length < 120) entries.push(nextRel);
      }
    }
  };
  if (fs.existsSync(dir)) {
    walk(dir, '', 0);
  }

  const hasFile = (name: string) => entries.includes(name);
  let projectType = 'files';
  if (hasFile('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (allDeps.vite) projectType = 'vite';
      else if (allDeps.next) projectType = 'nextjs';
      else if (allDeps.express || allDeps.fastify || allDeps.hono || pkg.scripts?.start || pkg.scripts?.dev) {
        projectType = 'node-app';
      } else {
        projectType = 'node-package';
      }
    } catch {
      projectType = 'node-package';
    }
  } else if (hasFile('app.py') || hasFile('main.py') || hasFile('server.py') || entries.some((e) => e.endsWith('.py'))) {
    projectType = 'python';
  } else if (entries.some((e) => /\.(html?)$/i.test(e))) {
    projectType = 'static-web';
  } else if (entries.some((e) => /\.(tsx|jsx)$/i.test(e))) {
    projectType = 'react-component';
  }

  return { projectType, entries, fileCount };
}

export async function extractWorkspaceArchive(params: {
  baseDir: string;
  archivePath: string;
  targetDir?: string;
}): Promise<{
  destinationRel: string;
  destinationAbs: string;
  fileCount: number;
  files: string[];
  projectType: string;
  report: string;
}> {
  const { baseDir, archivePath, targetDir } = params;
  const archiveAbs = resolveSafeWorkspacePath(baseDir, archivePath);
  if (!archiveAbs || !fs.existsSync(archiveAbs) || !fs.statSync(archiveAbs).isFile()) {
    throw new Error(`Archive not found: ${archivePath}`);
  }

  const lower = archiveAbs.toLowerCase();
  const baseStem = path
    .basename(archiveAbs)
    .replace(/\.(tar\.gz|tgz|tar\.bz2|zip|tar|gz)$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'app';

  let destRel = (targetDir || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!destRel) {
    destRel = `apps/${baseStem}`;
    let idx = 2;
    while (fs.existsSync(path.join(baseDir, destRel))) {
      destRel = `apps/${baseStem}-${idx}`;
      idx += 1;
    }
  }

  const destAbs =
    destRel === '.'
      ? baseDir
      : resolveSafeWorkspacePath(baseDir, destRel);
  if (!destAbs) {
    throw new Error(`Invalid target extraction directory: ${destRel}`);
  }
  fs.mkdirSync(destAbs, { recursive: true });

  const extractedFiles: string[] = [];

  if (lower.endsWith('.zip') || lower.endsWith('.apk') || lower.endsWith('.jar')) {
    const zipBuffer = fs.readFileSync(archiveAbs);
    const zip = await JSZip.loadAsync(zipBuffer);
    const rawEntries: Array<{ cleanRel: string; entry: JSZip.JSZipObject }> = [];

    for (const [entryName, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      if (rawEntries.length >= MAX_ARCHIVE_FILES) break;
      const cleanRel = sanitizeArchiveRelPath(entryName);
      if (!cleanRel) continue;
      rawEntries.push({ cleanRel, entry });
    }

    const wrapper = stripSingleWrapperFolder(rawEntries.map((r) => r.cleanRel));
    let totalBytes = 0;

    for (const item of rawEntries) {
      const relOut = wrapper ? item.cleanRel.slice(wrapper.length + 1) : item.cleanRel;
      if (!relOut) continue;
      const outAbs = resolveSafeWorkspacePath(destAbs, relOut);
      if (!outAbs) continue;
      const content = await item.entry.async('nodebuffer');
      totalBytes += content.length;
      if (totalBytes > MAX_ARCHIVE_BYTES) {
        throw new Error('Archive exceeds maximum safe extracted size limit (250 MB).');
      }
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      fs.writeFileSync(outAbs, content);
      extractedFiles.push(relOut);
    }
  } else if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar')) {
    const pyScript = [
      'import os, sys, tarfile, json',
      'arch, dest, max_files, max_bytes = sys.argv[1], os.path.abspath(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])',
      'ignored = {"node_modules", ".git", "dist", ".next", ".cache", "__MACOSX"}',
      'valid = []',
      'with tarfile.open(arch, "r:*") as tf:',
      '    for m in tf.getmembers():',
      '        if not m.isfile(): continue',
      '        if len(valid) >= max_files: break',
      '        rel = m.name.replace("\\\\", "/").lstrip("/")',
      '        while rel.startswith("./"): rel = rel[2:]',
      '        parts = [p for p in rel.split("/") if p]',
      '        if not parts or any(p in ("..", ".") or p in ignored or (p != ".env.example" and (p == ".env" or p.startswith(".env."))) for p in parts):',
      '            continue',
      '        valid.append((m, "/".join(parts)))',
      'roots = {p.split("/")[0] for _, p in valid if "/" in p}',
      'strip = len(roots) == 1 and all(p.startswith(next(iter(roots)) + "/") for _, p in valid)',
      'prefix = (next(iter(roots)) + "/") if strip else ""',
      'out_files = []',
      'total = 0',
      'with tarfile.open(arch, "r:*") as tf:',
      '    for m, rel in valid:',
      '        final_rel = rel[len(prefix):] if prefix else rel',
      '        if not final_rel: continue',
      '        target = os.path.abspath(os.path.join(dest, final_rel))',
      '        if target != dest and not target.startswith(dest + os.sep): continue',
      '        total += m.size',
      '        if total > max_bytes: raise RuntimeError("Archive exceeds 250 MB uncompressed limit")',
      '        os.makedirs(os.path.dirname(target), exist_ok=True)',
      '        f = tf.extractfile(m)',
      '        if f is None: continue',
      '        with open(target, "wb") as out_f:',
      '            out_f.write(f.read())',
      '        out_files.append(final_rel)',
      'print(json.dumps(out_files))',
    ].join('\n');

    const { stdout } = await execFileAsync(
      'python3',
      ['-c', pyScript, archiveAbs, destAbs, String(MAX_ARCHIVE_FILES), String(MAX_ARCHIVE_BYTES)],
      {
        timeout: 45_000,
        maxBuffer: 10 * 1024 * 1024,
        env: buildSanitizedChildEnv(),
      },
    );
    const parsed = JSON.parse(stdout.trim() || '[]') as string[];
    extractedFiles.push(...parsed);
  } else if (lower.endsWith('.gz')) {
    const outName = path.basename(archiveAbs).replace(/\.gz$/i, '') || 'extracted.out';
    const outAbs = resolveSafeWorkspacePath(destAbs, outName);
    if (!outAbs) throw new Error('Invalid .gz output filename');
    const pyScript = [
      'import gzip, shutil, sys',
      'with gzip.open(sys.argv[1], "rb") as src, open(sys.argv[2], "wb") as dst:',
      '    shutil.copyfileobj(src, dst)',
    ].join('\n');
    await execFileAsync('python3', ['-c', pyScript, archiveAbs, outAbs], {
      timeout: 30_000,
      env: buildSanitizedChildEnv(),
    });
    extractedFiles.push(outName);
  } else {
    throw new Error(`Unsupported archive format for "${path.basename(archiveAbs)}". Supported: .zip, .tar, .tgz, .tar.gz, .gz`);
  }

  const info = listProjectEntries(destAbs);
  const relDisplay = destRel === '.' ? '.' : destRel;
  const reportLines = [
    `Extracted "${archivePath}" into "${relDisplay}" (${extractedFiles.length} file(s)).`,
    `Detected project type: ${info.projectType}`,
    'Key files:',
    ...extractedFiles.slice(0, 60).map((f) => `- ${relDisplay === '.' ? f : `${relDisplay}/${f}`}`),
    ...(extractedFiles.length > 60 ? [`... and ${extractedFiles.length - 60} more file(s)`] : []),
  ];

  return {
    destinationRel: relDisplay,
    destinationAbs: destAbs,
    fileCount: extractedFiles.length,
    files: extractedFiles,
    projectType: info.projectType,
    report: reportLines.join('\n'),
  };
}

export interface ActiveAppPreview {
  dirKey: string;
  baseDir: string;
  appRoot: string;
  kind: 'proxy' | 'html' | 'react' | 'terminal-wrapper';
  entryPath: string;
  port?: number;
  proc?: ChildProcess;
  command?: string;
  logs: string[];
  outputHtml?: string;
  startedAt: number;
  lastAccessedAt: number;
  status: 'starting' | 'running' | 'exited';
  exitCode?: number | null;
}

async function allocateFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate local port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForHttpServer(port: number, proc: ChildProcess, timeoutMs = 25_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null || proc.killed) {
      return false;
    }
    const ok = await new Promise<boolean>((resolve) => {
      const req = http.get(
        {
          hostname: '127.0.0.1',
          port,
          path: '/',
          timeout: 1200,
        },
        (res) => {
          res.resume();
          resolve(true);
        },
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTerminalOutputHtml(params: {
  title: string;
  command: string;
  exitCode: number | null;
  output: string;
  extraFiles?: string[];
  dirKey?: string;
}): string {
  const ok = params.exitCode === 0 || params.exitCode === null;
  const mediaLinks = (params.extraFiles || [])
    .filter((f) => /\.(html?|svg|png|jpe?g|webp)$/i.test(f))
    .slice(0, 6);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(params.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: #0b0f17;
      color: #e4e4e7;
    }
    .card {
      max-width: 820px;
      margin: 0 auto;
      border-radius: 16px;
      border: 1px solid #27272a;
      background: #111827;
      overflow: hidden;
      box-shadow: 0 12px 32px rgba(0,0,0,0.35);
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-bottom: 1px solid #1f2937;
      background: #0f172a;
    }
    .title { font-weight: 700; font-size: 14px; color: #f4f4f5; }
    .cmd { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; color: #94a3b8; margin-top: 2px; }
    .badge {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      background: ${ok ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.18)'};
      color: ${ok ? '#34d399' : '#f87171'};
      white-space: nowrap;
    }
    pre {
      margin: 0;
      padding: 16px;
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 13px;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 75vh;
      overflow: auto;
      color: #e2e8f0;
    }
    .outputs {
      padding: 12px 16px;
      border-top: 1px solid #1f2937;
      display: grid;
      gap: 10px;
    }
    .outputs img {
      max-width: 100%;
      border-radius: 10px;
      background: #fff;
    }
    .outputs a {
      color: #38bdf8;
      font-size: 13px;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <div class="title">${escapeHtmlText(params.title)}</div>
        <div class="cmd">$ ${escapeHtmlText(params.command)}</div>
      </div>
      <div class="badge">${ok ? `Exit ${params.exitCode ?? 0}` : `Error (${params.exitCode})`}</div>
    </div>
    <pre>${escapeHtmlText(params.output || '(Program finished with no console output)')}</pre>
    ${
      mediaLinks.length > 0 && params.dirKey
        ? `<div class="outputs">${mediaLinks
            .map((f) => {
              const url = `/api/workspace/preview-dir/${encodeURIComponent(params.dirKey!)}/${f}`;
              if (/\.(png|jpe?g|webp|svg)$/i.test(f)) {
                return `<div><div style="font-size:12px;color:#94a3b8;margin-bottom:4px;">${escapeHtmlText(f)}</div><img src="${url}" alt="${escapeHtmlText(f)}" /></div>`;
              }
              return `<a href="${url}">${escapeHtmlText(f)}</a>`;
            })
            .join('')}</div>`
        : ''
    }
  </div>
</body>
</html>`;
}

function resolveBin(name: string): string {
  const localBin = path.resolve(process.cwd(), 'node_modules', '.bin', name);
  if (fs.existsSync(localBin)) return localBin;
  return name;
}

export class AppRunnerRegistry {
  private readonly previews = new Map<string, ActiveAppPreview>();

  constructor() {
    setInterval(() => {
      const now = Date.now();
      for (const [key, item] of this.previews.entries()) {
        if (item.proc && now - item.lastAccessedAt > IDLE_TTL_MS) {
          this.stop(key);
        }
      }
    }, 60_000).unref();
  }

  get(dirKey: string): ActiveAppPreview | undefined {
    const item = this.previews.get(dirKey);
    if (item) {
      item.lastAccessedAt = Date.now();
    }
    return item;
  }

  stop(dirKey: string): boolean {
    const existing = this.previews.get(dirKey);
    if (!existing) return false;
    if (existing.proc && existing.proc.exitCode === null && !existing.proc.killed) {
      try {
        existing.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      const p = existing.proc;
      setTimeout(() => {
        if (p.exitCode === null && !p.killed) {
          try {
            p.kill('SIGKILL');
          } catch {
            // ignore
          }
        }
      }, 1500).unref();
    }
    this.previews.delete(dirKey);
    return true;
  }

  shutdownAll(): void {
    for (const key of Array.from(this.previews.keys())) {
      this.stop(key);
    }
  }

  private evictIfNeeded(): void {
    const running = Array.from(this.previews.values())
      .filter((p) => Boolean(p.proc))
      .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    while (running.length >= MAX_ACTIVE_PREVIEWS) {
      const oldest = running.shift();
      if (oldest) {
        this.stop(oldest.dirKey);
      }
    }
  }

  async runAppPreview(params: {
    dirKey: string;
    baseDir: string;
    targetPath?: string;
  }): Promise<{
    previewFile: string;
    kind: ActiveAppPreview['kind'];
    port?: number;
    report: string;
  }> {
    const { dirKey, baseDir } = params;
    let rawTarget = (params.targetPath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');

    if (!rawTarget || rawTarget === '.') {
      const info = listProjectEntries(baseDir);
      const preferred =
        info.entries.find((e) => e === 'package.json') ||
        info.entries.find((e) => e === 'index.html') ||
        info.entries.find((e) => /^(app|main|server)\.(py|ts|js)$/i.test(e)) ||
        info.entries.find((e) => /\.(zip|tar\.gz|tgz|tar)$/i.test(e)) ||
        info.entries.find((e) => /\.(html?|tsx|jsx|py|ts|js)$/i.test(e)) ||
        '.';
      rawTarget = preferred;
    }

    let resolvedTarget =
      rawTarget === '.' ? baseDir : resolveSafeWorkspacePath(baseDir, rawTarget);
    if (!resolvedTarget || !fs.existsSync(resolvedTarget)) {
      throw new Error(`Target file/folder not found in workspace: "${rawTarget}"`);
    }

    // Auto-extract if targetPath is an archive!
    const targetStat = fs.statSync(resolvedTarget);
    if (
      targetStat.isFile() &&
      /\.(zip|tar\.gz|tgz|tar)$/i.test(resolvedTarget)
    ) {
      const relArch = path.relative(baseDir, resolvedTarget).replace(/\\/g, '/');
      const extracted = await extractWorkspaceArchive({
        baseDir,
        archivePath: relArch,
      });
      resolvedTarget = extracted.destinationAbs;
      rawTarget = extracted.destinationRel;
    }

    const isDir = fs.statSync(resolvedTarget).isDirectory();
    const appRoot = isDir ? resolvedTarget : path.dirname(resolvedTarget);
    const relFromBase = (abs: string) => path.relative(baseDir, abs).replace(/\\/g, '/') || '.';

    // Stop previous runtime for this workspace
    this.stop(dirKey);

    // Inspect directory if target is a directory
    if (isDir) {
      const pkgPath = path.join(appRoot, 'package.json');
      if (fs.existsSync(pkgPath)) {
        return await this.startNodeOrViteProject({ dirKey, baseDir, appRoot });
      }
      const pyEntry = ['app.py', 'main.py', 'server.py', 'run.py'].find((n) =>
        fs.existsSync(path.join(appRoot, n)),
      );
      if (pyEntry) {
        return await this.startPythonApp({
          dirKey,
          baseDir,
          appRoot,
          entryAbs: path.join(appRoot, pyEntry),
        });
      }
      const indexHtml = ['index.html', 'index.htm'].find((n) =>
        fs.existsSync(path.join(appRoot, n)),
      );
      if (indexHtml) {
        const relHtml = relFromBase(path.join(appRoot, indexHtml));
        const item: ActiveAppPreview = {
          dirKey,
          baseDir,
          appRoot,
          kind: 'html',
          entryPath: relHtml,
          logs: [],
          startedAt: Date.now(),
          lastAccessedAt: Date.now(),
          status: 'running',
        };
        this.previews.set(dirKey, item);
        return {
          previewFile: relHtml,
          kind: 'html',
          report: `Static web preview active for "${relHtml}". Preview panel is ready!`,
        };
      }
      const reactEntry = ['src/main.tsx', 'src/main.jsx', 'src/App.tsx', 'src/App.jsx', 'App.tsx', 'App.jsx']
        .map((r) => path.join(appRoot, r))
        .find((full) => fs.existsSync(full) && fs.statSync(full).isFile());
      if (reactEntry) {
        const relReact = relFromBase(reactEntry);
        const item: ActiveAppPreview = {
          dirKey,
          baseDir,
          appRoot,
          kind: 'react',
          entryPath: relReact,
          logs: [],
          startedAt: Date.now(),
          lastAccessedAt: Date.now(),
          status: 'running',
        };
        this.previews.set(dirKey, item);
        return {
          previewFile: '__horus_app_preview__.html',
          kind: 'react',
          report: `React/TSX preview active for "${relReact}". Open Preview tab to see it live!`,
        };
      }
      // Single arbitrary runnable file inside directory
      const filesHere = fs.readdirSync(appRoot).filter((f) => /\.(html?|tsx|jsx|py|js|ts|mjs)$/i.test(f));
      if (filesHere.length > 0) {
        return await this.runAppPreview({
          dirKey,
          baseDir,
          targetPath: relFromBase(path.join(appRoot, filesHere[0])),
        });
      }
      throw new Error(`No runnable web, Node, Python, or React entry file found in "${rawTarget}".`);
    }

    // Target is a single file
    const ext = path.extname(resolvedTarget).toLowerCase();
    const relFile = relFromBase(resolvedTarget);

    if (ext === '.html' || ext === '.htm' || ext === '.svg') {
      const item: ActiveAppPreview = {
        dirKey,
        baseDir,
        appRoot,
        kind: 'html',
        entryPath: relFile,
        logs: [],
        startedAt: Date.now(),
        lastAccessedAt: Date.now(),
        status: 'running',
      };
      this.previews.set(dirKey, item);
      return {
        previewFile: relFile,
        kind: 'html',
        report: `HTML preview active for "${relFile}". User can view and interact with it in the Preview tab.`,
      };
    }

    if (ext === '.tsx' || ext === '.jsx') {
      const item: ActiveAppPreview = {
        dirKey,
        baseDir,
        appRoot,
        kind: 'react',
        entryPath: relFile,
        logs: [],
        startedAt: Date.now(),
        lastAccessedAt: Date.now(),
        status: 'running',
      };
      this.previews.set(dirKey, item);
      return {
        previewFile: '__horus_app_preview__.html',
        kind: 'react',
        report: `React component "${relFile}" is compiled and ready in Preview (__horus_app_preview__.html).`,
      };
    }

    if (ext === '.py') {
      return await this.startPythonApp({
        dirKey,
        baseDir,
        appRoot,
        entryAbs: resolvedTarget,
      });
    }

    if (ext === '.js' || ext === '.mjs' || ext === '.cjs' || ext === '.ts') {
      const code = fs.readFileSync(resolvedTarget, 'utf8');
      const isServerScript = /\b(createServer|express|fastify|koa|hono|Bun\.serve|\.listen\s*\()/i.test(code);
      if (isServerScript) {
        return await this.startSingleNodeServer({
          dirKey,
          baseDir,
          appRoot,
          entryAbs: resolvedTarget,
        });
      }
      const isDomBrowserScript = /\b(document\.|window\.|getElementById|querySelector|canvas|requestAnimationFrame|THREE\.|p5)/i.test(
        code,
      );
      if (isDomBrowserScript) {
        const hostHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <base href="/api/workspace/preview-dir/${encodeURIComponent(dirKey)}/" />
  <title>${escapeHtmlText(path.basename(relFile))}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { margin: 0; min-height: 100vh; font-family: system-ui, sans-serif; }
  </style>
</head>
<body>
  <div id="root"></div>
  <div id="app"></div>
  <canvas id="canvas"></canvas>
  <script>
    window.addEventListener('error', (e) => {
      const pre = document.createElement('pre');
      pre.style.cssText = 'margin:16px;padding:12px;border-radius:10px;background:#fef2f2;color:#b91c1c;font-family:monospace;white-space:pre-wrap;';
      pre.textContent = 'Runtime error: ' + (e.message || e.error);
      document.body.appendChild(pre);
    });
  </script>
  <script type="module" src="./${relFile.replace(/\.ts$/i, '.ts')}"></script>
</body>
</html>`;
        const item: ActiveAppPreview = {
          dirKey,
          baseDir,
          appRoot,
          kind: 'terminal-wrapper',
          entryPath: relFile,
          outputHtml: hostHtml,
          logs: [],
          startedAt: Date.now(),
          lastAccessedAt: Date.now(),
          status: 'running',
        };
        this.previews.set(dirKey, item);
        return {
          previewFile: '__horus_runtime_preview__.html',
          kind: 'terminal-wrapper',
          report: `Browser script "${relFile}" is wired for live execution in Preview!`,
        };
      }

      // Otherwise execute as CLI Node/TS script and render console output in Preview
      return await this.runCliAndRenderPreview({
        dirKey,
        baseDir,
        appRoot,
        entryAbs: resolvedTarget,
        cmd: ext === '.ts' ? resolveBin('tsx') : process.execPath,
        args: [resolvedTarget],
        displayCmd: `${ext === '.ts' ? 'tsx' : 'node'} ${path.basename(resolvedTarget)}`,
      });
    }

    // Fallback: if sibling package.json / index.html exists in same folder
    if (fs.existsSync(path.join(appRoot, 'package.json')) || fs.existsSync(path.join(appRoot, 'index.html'))) {
      return await this.runAppPreview({
        dirKey,
        baseDir,
        targetPath: relFromBase(appRoot),
      });
    }

    throw new Error(`File "${relFile}" (${ext || 'unknown'}) is not a directly executable app format.`);
  }

  private async startNodeOrViteProject(params: {
    dirKey: string;
    baseDir: string;
    appRoot: string;
  }): Promise<{ previewFile: string; kind: ActiveAppPreview['kind']; port?: number; report: string }> {
    const { dirKey, baseDir, appRoot } = params;
    const pkgPath = path.join(appRoot, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      main?: string;
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const installLogs: string[] = [];

    if (!fs.existsSync(path.join(appRoot, 'node_modules')) && Object.keys(deps).length > 0) {
      try {
        const { stdout, stderr } = await execFileAsync(
          'npm',
          ['install', '--no-audit', '--no-fund', '--prefer-offline'],
          {
            cwd: appRoot,
            timeout: 120_000,
            maxBuffer: 8 * 1024 * 1024,
            env: buildSanitizedChildEnv(),
          },
        );
        if (stdout) installLogs.push(stdout.slice(-800));
        if (stderr) installLogs.push(stderr.slice(-800));
      } catch (err) {
        installLogs.push(`npm install warning: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const port = await allocateFreeLoopbackPort();
    const proxyBase = `/api/workspace/app-proxy/${encodeURIComponent(dirKey)}/`;
    const serverEntries = ['server.ts', 'server.js', 'app.js', 'index.js', 'src/server.ts', 'src/index.ts'].find(
      (f) => fs.existsSync(path.join(appRoot, f)),
    );

    let bin = '';
    let args: string[] = [];
    let displayCmd = '';

    if (deps.vite && !serverEntries) {
      const localVite = path.join(appRoot, 'node_modules', '.bin', 'vite');
      bin = fs.existsSync(localVite) ? localVite : resolveBin('vite');
      args = ['--port', String(port), '--host', '127.0.0.1', '--strictPort', '--base', proxyBase];
      displayCmd = `vite --port ${port} --base ${proxyBase}`;
    } else if (serverEntries) {
      const fullEntry = path.join(appRoot, serverEntries);
      bin = serverEntries.endsWith('.ts') ? resolveBin('tsx') : process.execPath;
      args = [fullEntry];
      displayCmd = `${serverEntries.endsWith('.ts') ? 'tsx' : 'node'} ${serverEntries}`;
    } else if (pkg.scripts?.start) {
      bin = 'npm';
      args = ['run', 'start'];
      displayCmd = 'npm run start';
    } else if (pkg.scripts?.dev) {
      bin = 'npm';
      args = ['run', 'dev'];
      displayCmd = 'npm run dev';
    } else if (pkg.main && fs.existsSync(path.join(appRoot, pkg.main))) {
      bin = pkg.main.endsWith('.ts') ? resolveBin('tsx') : process.execPath;
      args = [path.join(appRoot, pkg.main)];
      displayCmd = `node ${pkg.main}`;
    } else if (fs.existsSync(path.join(appRoot, 'index.html'))) {
      const relHtml = path.relative(baseDir, path.join(appRoot, 'index.html')).replace(/\\/g, '/');
      const item: ActiveAppPreview = {
        dirKey,
        baseDir,
        appRoot,
        kind: 'html',
        entryPath: relHtml,
        logs: installLogs,
        startedAt: Date.now(),
        lastAccessedAt: Date.now(),
        status: 'running',
      };
      this.previews.set(dirKey, item);
      return {
        previewFile: relHtml,
        kind: 'html',
        report: `Opened static site "${relHtml}" in Preview.`,
      };
    } else {
      throw new Error('Could not determine start command or entry file in package.json.');
    }

    try {
      return await this.spawnHttpService({
        dirKey,
        baseDir,
        appRoot,
        entryRel: path.relative(baseDir, appRoot).replace(/\\/g, '/') || '.',
        port,
        bin,
        args,
        displayCmd,
        initialLogs: installLogs,
      });
    } catch (spawnErr) {
      if (deps.vite && !serverEntries) {
        const reactFallback = ['src/main.tsx', 'src/main.jsx', 'src/App.tsx', 'src/App.jsx', 'App.tsx', 'App.jsx']
          .map((r) => path.join(appRoot, r))
          .find((full) => fs.existsSync(full) && fs.statSync(full).isFile());
        if (reactFallback) {
          const relReact = path.relative(baseDir, reactFallback).replace(/\\/g, '/');
          this.previews.set(dirKey, {
            dirKey,
            baseDir,
            appRoot,
            kind: 'react',
            entryPath: relReact,
            logs: installLogs,
            startedAt: Date.now(),
            lastAccessedAt: Date.now(),
            status: 'running',
          });
          return {
            previewFile: '__horus_app_preview__.html',
            kind: 'react',
            report: `Vite server unavailable, launched React/TSX live bundle fallback for "${relReact}" in Preview!`,
          };
        }
        if (fs.existsSync(path.join(appRoot, 'index.html'))) {
          const relHtml = path.relative(baseDir, path.join(appRoot, 'index.html')).replace(/\\/g, '/');
          this.previews.set(dirKey, {
            dirKey,
            baseDir,
            appRoot,
            kind: 'html',
            entryPath: relHtml,
            logs: installLogs,
            startedAt: Date.now(),
            lastAccessedAt: Date.now(),
            status: 'running',
          });
          return {
            previewFile: relHtml,
            kind: 'html',
            report: `Opened fallback static preview "${relHtml}" in Preview.`,
          };
        }
      }
      throw spawnErr;
    }
  }

  private async startSingleNodeServer(params: {
    dirKey: string;
    baseDir: string;
    appRoot: string;
    entryAbs: string;
  }): Promise<{ previewFile: string; kind: ActiveAppPreview['kind']; port?: number; report: string }> {
    const port = await allocateFreeLoopbackPort();
    const isTs = params.entryAbs.endsWith('.ts');
    const bin = isTs ? resolveBin('tsx') : process.execPath;
    return await this.spawnHttpService({
      dirKey: params.dirKey,
      baseDir: params.baseDir,
      appRoot: params.appRoot,
      entryRel: path.relative(params.baseDir, params.entryAbs).replace(/\\/g, '/'),
      port,
      bin,
      args: [params.entryAbs],
      displayCmd: `${isTs ? 'tsx' : 'node'} ${path.basename(params.entryAbs)}`,
    });
  }

  private async startPythonApp(params: {
    dirKey: string;
    baseDir: string;
    appRoot: string;
    entryAbs: string;
  }): Promise<{ previewFile: string; kind: ActiveAppPreview['kind']; port?: number; report: string }> {
    const { dirKey, baseDir, appRoot, entryAbs } = params;
    const relEntry = path.relative(baseDir, entryAbs).replace(/\\/g, '/');
    const code = fs.readFileSync(entryAbs, 'utf8');

    const isStreamlit = /\b(import\s+streamlit|from\s+streamlit)\b/.test(code);
    const isFastApiOrUvicorn = /\b(FastAPI\s*\(|uvicorn\.run|Starlette\s*\()/.test(code);
    const isWebApp =
      isStreamlit ||
      isFastApiOrUvicorn ||
      /\b(Flask\s*\(|app\.run\s*\(|HTTPServer|ThreadingHTTPServer|gradio|gr\.Interface|gr\.Blocks|bottle|tornado|aiohttp\.web)\b/.test(
        code,
      );

    if (!isWebApp) {
      return await this.runCliAndRenderPreview({
        dirKey,
        baseDir,
        appRoot,
        entryAbs,
        cmd: 'python3',
        args: [entryAbs],
        displayCmd: `python3 ${path.basename(entryAbs)}`,
      });
    }

    const port = await allocateFreeLoopbackPort();
    const proxyBase = `/api/workspace/app-proxy/${encodeURIComponent(dirKey)}`;

    if (isStreamlit) {
      return await this.spawnHttpService({
        dirKey,
        baseDir,
        appRoot,
        entryRel: relEntry,
        port,
        bin: 'python3',
        args: [
          '-m',
          'streamlit',
          'run',
          entryAbs,
          '--server.port',
          String(port),
          '--server.address',
          '127.0.0.1',
          '--server.headless',
          'true',
          '--browser.gatherUsageStats',
          'false',
          '--server.baseUrlPath',
          proxyBase,
        ],
        displayCmd: `python3 -m streamlit run ${path.basename(entryAbs)} --server.port ${port}`,
      });
    }

    // Universal Python web bootstrap: forces Flask / HTTPServer / uvicorn / Gradio to bind cleanly to 127.0.0.1:<port>
    const pyWrapper = [
      'import os, sys, runpy, http.server, socketserver',
      'entry = os.path.abspath(sys.argv[1])',
      'port = int(sys.argv[2])',
      'os.environ["PORT"] = str(port)',
      'os.environ["HOST"] = "127.0.0.1"',
      'os.environ["FLASK_RUN_PORT"] = str(port)',
      'os.environ["FLASK_RUN_HOST"] = "127.0.0.1"',
      'os.environ["GRADIO_SERVER_PORT"] = str(port)',
      'os.environ["GRADIO_SERVER_NAME"] = "127.0.0.1"',
      'orig_http_init = socketserver.TCPServer.__init__',
      'def patched_tcp_init(self, server_address, RequestHandlerClass, bind_and_activate=True):',
      '    return orig_http_init(self, ("127.0.0.1", port), RequestHandlerClass, bind_and_activate)',
      'socketserver.TCPServer.__init__ = patched_tcp_init',
      'try:',
      '    import flask',
      '    def patched_flask_run(self, host=None, port=None, debug=None, load_dotenv=True, **options):',
      '        options.pop("use_reloader", None)',
      '        return orig_flask_run(self, host="127.0.0.1", port=int(os.environ["PORT"]), debug=False, use_reloader=False, load_dotenv=load_dotenv, **options)',
      '    orig_flask_run = flask.Flask.run',
      '    flask.Flask.run = patched_flask_run',
      'except Exception: pass',
      'try:',
      '    import uvicorn',
      '    orig_uv_run = uvicorn.run',
      '    def patched_uv_run(app, *a, **kw):',
      '        kw["host"] = "127.0.0.1"',
      '        kw["port"] = int(os.environ["PORT"])',
      '        return orig_uv_run(app, *a, **kw)',
      '    uvicorn.run = patched_uv_run',
      'except Exception: pass',
      'sys.path.insert(0, os.path.dirname(entry))',
      'sys.argv = [entry]',
      'runpy.run_path(entry, run_name="__main__")',
    ].join('\n');

    return await this.spawnHttpService({
      dirKey,
      baseDir,
      appRoot,
      entryRel: relEntry,
      port,
      bin: 'python3',
      args: ['-c', pyWrapper, entryAbs, String(port)],
      displayCmd: `python3 ${path.basename(entryAbs)} (port ${port})`,
    });
  }

  private async runCliAndRenderPreview(params: {
    dirKey: string;
    baseDir: string;
    appRoot: string;
    entryAbs: string;
    cmd: string;
    args: string[];
    displayCmd: string;
  }): Promise<{ previewFile: string; kind: ActiveAppPreview['kind']; report: string }> {
    const relEntry = path.relative(params.baseDir, params.entryAbs).replace(/\\/g, '/');
    let stdout = '';
    let stderr = '';
    let exitCode: number | null = 0;

    try {
      const res = await execFileAsync(params.cmd, params.args, {
        cwd: params.appRoot,
        timeout: 25_000,
        maxBuffer: 4 * 1024 * 1024,
        env: buildSanitizedChildEnv(),
      });
      stdout = res.stdout || '';
      stderr = res.stderr || '';
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
      stdout = e.stdout || '';
      stderr = e.stderr || e.message || 'Execution failed';
      exitCode = typeof e.code === 'number' ? e.code : 1;
    }

    const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
    const extraFiles = fs
      .readdirSync(params.appRoot)
      .filter((f) => /\.(html?|svg|png|jpe?g|webp)$/i.test(f))
      .map((f) => path.relative(params.baseDir, path.join(params.appRoot, f)).replace(/\\/g, '/'));

    const outputHtml = buildTerminalOutputHtml({
      title: `Output: ${relEntry}`,
      command: params.displayCmd,
      exitCode,
      output: combined,
      extraFiles,
      dirKey: params.dirKey,
    });

    const item: ActiveAppPreview = {
      dirKey: params.dirKey,
      baseDir: params.baseDir,
      appRoot: params.appRoot,
      kind: 'terminal-wrapper',
      entryPath: relEntry,
      outputHtml,
      logs: combined ? combined.split('\n').slice(-MAX_LOG_LINES) : [],
      startedAt: Date.now(),
      lastAccessedAt: Date.now(),
      status: 'exited',
      exitCode,
    };
    this.previews.set(params.dirKey, item);

    return {
      previewFile: '__horus_runtime_preview__.html',
      kind: 'terminal-wrapper',
      report: [
        `Executed "${relEntry}" (exit code ${exitCode}). Output rendered in Preview (__horus_runtime_preview__.html).`,
        combined ? `\nConsole Output:\n${combined.slice(0, 3000)}` : '',
      ].join(''),
    };
  }

  private async spawnHttpService(params: {
    dirKey: string;
    baseDir: string;
    appRoot: string;
    entryRel: string;
    port: number;
    bin: string;
    args: string[];
    displayCmd: string;
    initialLogs?: string[];
  }): Promise<{ previewFile: string; kind: ActiveAppPreview['kind']; port: number; report: string }> {
    this.evictIfNeeded();
    const { dirKey, baseDir, appRoot, entryRel, port, bin, args, displayCmd, initialLogs = [] } = params;

    const logs: string[] = [...initialLogs];
    const pushLogs = (chunk: Buffer) => {
      const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
      logs.push(...lines);
      if (logs.length > MAX_LOG_LINES) {
        logs.splice(0, logs.length - MAX_LOG_LINES);
      }
    };

    const child = spawn(bin, args, {
      cwd: appRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildSanitizedChildEnv({
        PORT: String(port),
        HOST: '127.0.0.1',
        HOSTNAME: '127.0.0.1',
      }),
    });

    child.stdout?.on('data', pushLogs);
    child.stderr?.on('data', pushLogs);

    const entry: ActiveAppPreview = {
      dirKey,
      baseDir,
      appRoot,
      kind: 'proxy',
      entryPath: entryRel,
      port,
      proc: child,
      command: displayCmd,
      logs,
      startedAt: Date.now(),
      lastAccessedAt: Date.now(),
      status: 'starting',
      exitCode: null,
    };

    child.on('exit', (code) => {
      entry.status = 'exited';
      entry.exitCode = code;
    });

    this.previews.set(dirKey, entry);

    const ready = await waitForHttpServer(port, child, 25_000);
    if (!ready) {
      const recentLogs = logs.slice(-25).join('\n') || '(no logs emitted)';
      if (child.exitCode === null && !child.killed) {
        this.stop(dirKey);
      } else {
        this.previews.delete(dirKey);
      }
      throw new Error(
        `App server "${displayCmd}" failed to become ready on internal port ${port}.\nLogs:\n${recentLogs}`,
      );
    }

    entry.status = 'running';
    return {
      previewFile: '__horus_runtime_preview__.html',
      kind: 'proxy',
      port,
      report: [
        `App running live in Preview via internal port ${port}!`,
        `Entry: ${entryRel}`,
        `Command: ${displayCmd}`,
        `Proxy URL: /api/workspace/app-proxy/${encodeURIComponent(dirKey)}/`,
        logs.length > 0 ? `Recent logs:\n${logs.slice(-8).join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
}

export function rewriteProxiedAppHtml(rawHtml: string, dirKey: string): string {
  const proxyBase = `/api/workspace/app-proxy/${encodeURIComponent(dirKey)}/`;
  let html = rawHtml.replace(
    /\b(src|href|action)=["']\/(?!\/|api\/)([^"']*)["']/gi,
    (_m, attr: string, rest: string) => `${attr}="./${rest}"`,
  );
  if (!/<base\s/i.test(html)) {
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (tag) => `${tag}\n  <base href="${proxyBase}" />`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html[^>]*>/i, (tag) => `${tag}\n<head><base href="${proxyBase}" /></head>`);
    } else {
      html = `<base href="${proxyBase}" />\n${html}`;
    }
  }
  return html;
}
