import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT) || 3000;
const PREFERRED_OPENCODE_PORT = Number(process.env.OPENCODE_PORT) || 4096;
const OPENCODE_HOST = '127.0.0.1';
const IS_PROD = process.env.NODE_ENV === 'production';
const WORKSPACE_ROOT = path.resolve(process.cwd(), 'workspace');
const SESSIONS_ROOT = path.resolve(WORKSPACE_ROOT, 'sessions');
fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
fs.mkdirSync(SESSIONS_ROOT, { recursive: true });

let opencodePort = PREFERRED_OPENCODE_PORT;
let opencodeProc: ChildProcess | null = null;
let isShuttingDown = false;
let isStartingOpencode = false;
let consecutiveFailures = 0;
let upstreamReady = false;

function resolveOpencodeBin(): string {
  const candidates = [
    path.resolve(process.cwd(), 'node_modules/.bin/opencode'),
    '/usr/local/bin/opencode',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return 'opencode';
}

function tryBindPort(port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', (err) => {
      tester.close();
      reject(err);
    });
    tester.listen(port, host, () => {
      const addr = tester.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      tester.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(boundPort);
      });
    });
  });
}

async function findAvailablePort(preferredPort: number): Promise<number> {
  try {
    return await tryBindPort(preferredPort, OPENCODE_HOST);
  } catch {
    return await tryBindPort(0, OPENCODE_HOST);
  }
}

async function startOpencodeServer(): Promise<void> {
  if (isShuttingDown || isStartingOpencode || opencodeProc) return;
  isStartingOpencode = true;

  try {
    opencodePort = await findAvailablePort(PREFERRED_OPENCODE_PORT);
    if (isShuttingDown) return;

    const bin = resolveOpencodeBin();
    const args = [
      'serve',
      '--port',
      String(opencodePort),
      '--hostname',
      OPENCODE_HOST,
    ];

    if (process.env.APP_URL) {
      args.push('--cors', process.env.APP_URL);
    }

    const startedAt = Date.now();
    console.log(`[opencode-proxy] Starting: ${bin} ${args.join(' ')}`);
    const child = spawn(bin, args, {
      cwd: WORKSPACE_ROOT,
      env: process.env,
      stdio: 'inherit',
    });

    opencodeProc = child;

    child.on('exit', (code, signal) => {
      console.log(`[opencode-proxy] opencode exited (code=${code}, signal=${signal})`);
      if (opencodeProc === child) {
        opencodeProc = null;
      }
      upstreamReady = false;
      if (!isShuttingDown) {
        const uptimeMs = Date.now() - startedAt;
        consecutiveFailures = uptimeMs < 5000 ? Math.min(consecutiveFailures + 1, 5) : 0;
        const delayMs = 1500 * Math.pow(2, consecutiveFailures);
        setTimeout(() => {
          void startOpencodeServer();
        }, delayMs);
      }
    });

    child.on('error', (err) => {
      console.error('[opencode-proxy] Failed to start opencode:', err);
    });
  } finally {
    isStartingOpencode = false;
  }
}

function getUpstreamAuthHeader(): string | undefined {
  const password = process.env.OPENCODE_SERVER_PASSWORD;
  if (!password) return undefined;
  const username = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

function checkUpstreamReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const headers: http.OutgoingHttpHeaders = {};
    const auth = getUpstreamAuthHeader();
    if (auth) headers.authorization = auth;

    const req = http.get(
      {
        host: OPENCODE_HOST,
        port: opencodePort,
        path: '/global/health',
        headers,
        timeout: 500,
      },
      (res) => {
        res.resume();
        const ok = res.statusCode !== undefined && res.statusCode < 500;
        if (ok) consecutiveFailures = 0;
        resolve(ok);
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForUpstream(maxWaitMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (await checkUpstreamReady()) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function ensureUpstreamReady(maxWaitMs = 10000): Promise<boolean> {
  if (upstreamReady) {
    return true;
  }
  const ok = await waitForUpstream(maxWaitMs);
  if (ok) {
    upstreamReady = true;
  }
  return ok;
}

function buildUpstreamHeaders(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const nextHeaders: http.OutgoingHttpHeaders = { ...headers };
  const originalHost = headers.host;
  nextHeaders.host = `${OPENCODE_HOST}:${opencodePort}`;
  if (originalHost) {
    nextHeaders['x-forwarded-host'] = originalHost;
  }
  if (!nextHeaders['x-forwarded-proto']) {
    nextHeaders['x-forwarded-proto'] = 'https';
  }
  const auth = getUpstreamAuthHeader();
  if (auth) {
    nextHeaders.authorization = auth;
  }
  return nextHeaders;
}

function proxyToOpencode(req: http.IncomingMessage, res: http.ServerResponse, targetPath: string): void {
  const forward = (bufferedBody?: Buffer, ended = false) => {
    const proxyReq = http.request(
      {
        host: OPENCODE_HOST,
        port: opencodePort,
        path: targetPath || '/',
        method: req.method,
        headers: buildUpstreamHeaders(req.headers),
      },
      (proxyRes) => {
        const contentType = proxyRes.headers['content-type'] || '';
        const outHeaders: http.OutgoingHttpHeaders = { ...proxyRes.headers };
        delete outHeaders['www-authenticate'];

        if (typeof contentType === 'string' && contentType.includes('text/event-stream')) {
          outHeaders['cache-control'] = 'no-cache, no-transform';
          outHeaders['x-accel-buffering'] = 'no';
          res.writeHead(proxyRes.statusCode || 200, outHeaders);
          res.flushHeaders?.();
          proxyRes.on('data', (chunk) => {
            res.write(chunk);
          });
          proxyRes.on('end', () => {
            if (!res.writableEnded) res.end();
          });
          return;
        }

        res.writeHead(proxyRes.statusCode || 200, outHeaders);
        proxyRes.pipe(res);
      },
    );

    proxyReq.on('error', (err) => {
      console.error('[opencode-proxy] HTTP proxy error:', err.message);
      upstreamReady = false;
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
      }
      if (!res.writableEnded) {
        res.end(JSON.stringify({ error: 'OpenCode upstream unavailable' }));
      }
    });

    res.on('close', () => {
      if (!res.writableEnded) {
        proxyReq.destroy();
      }
    });

    if (bufferedBody !== undefined) {
      if (bufferedBody.length > 0) {
        proxyReq.write(bufferedBody);
      }
      if (ended) {
        proxyReq.end();
      } else {
        req.pipe(proxyReq);
      }
    } else {
      req.pipe(proxyReq);
    }
  };

  if (upstreamReady) {
    forward();
    return;
  }

  const chunks: Buffer[] = [];
  let reqEnded = false;
  const onData = (chunk: Buffer) => chunks.push(chunk);
  const onEnd = () => {
    reqEnded = true;
  };
  req.on('data', onData);
  req.on('end', onEnd);

  void ensureUpstreamReady(12000).then((ready) => {
    req.off('data', onData);
    req.off('end', onEnd);
    if (!ready) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'OpenCode engine is starting up. Please retry shortly.' }));
      return;
    }
    forward(Buffer.concat(chunks), reqEnded);
  });
}

async function bootstrap(): Promise<void> {
  void startOpencodeServer();

  const app = express();

  const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '.cache']);

  function isBlockedFile(name: string): boolean {
    if (name === '.env.example') return false;
    return name === '.env' || name.startsWith('.env.');
  }

  function resolveSessionBaseDir(rawDir: unknown): string | null {
    if (typeof rawDir !== 'string' || !rawDir.trim()) {
      return null;
    }
    const trimmed = rawDir.trim();
    const resolved = path.resolve(trimmed);
    if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(`${WORKSPACE_ROOT}${path.sep}`)) {
      return null;
    }
    const rel = path.relative(WORKSPACE_ROOT, resolved);
    const parts = rel ? rel.split(path.sep) : [];
    if (parts.some((p) => IGNORED_DIRS.has(p) || isBlockedFile(p))) {
      return null;
    }
    return resolved;
  }

  function resolveSafePath(baseDir: string, relInput: string): string | null {
    const cleaned = relInput.replace(/^\/+/, '');
    const resolved = path.resolve(baseDir, cleaned);
    if (resolved !== baseDir && !resolved.startsWith(`${baseDir}${path.sep}`)) {
      return null;
    }
    const parts = path.relative(baseDir, resolved).split(path.sep);
    if (parts.some((p) => IGNORED_DIRS.has(p) || isBlockedFile(p))) {
      return null;
    }
    return resolved;
  }

  function resolvePreviewBaseFromKey(dirKey: string): string | null {
    if (dirKey === 'root') {
      return WORKSPACE_ROOT;
    }
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(dirKey)) {
      return null;
    }
    const candidate = path.resolve(SESSIONS_ROOT, dirKey);
    if (!candidate.startsWith(`${SESSIONS_ROOT}${path.sep}`)) {
      return null;
    }
    return candidate;
  }

  function collectFilesRecursive(dir: string, baseRel: string, zip: JSZip, maxFiles = 1500): number {
    let count = 0;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (count >= maxFiles) break;
      if (IGNORED_DIRS.has(entry.name) || isBlockedFile(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = baseRel ? `${baseRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        // Never include sessions/ subfolder when zipping legacy WORKSPACE_ROOT
        if (dir === WORKSPACE_ROOT && entry.name === 'sessions') continue;
        count += collectFilesRecursive(fullPath, relPath, zip, maxFiles - count);
      } else if (entry.isFile()) {
        const stat = fs.statSync(fullPath);
        if (stat.size <= 10 * 1024 * 1024) {
          zip.file(relPath, fs.readFileSync(fullPath));
          count += 1;
        }
      }
    }
    return count;
  }

  function listHtmlFilesRecursive(dir: string, baseRel = ''): string[] {
    const results: string[] = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name) || isBlockedFile(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = baseRel ? `${baseRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (dir === WORKSPACE_ROOT && entry.name === 'sessions') continue;
        results.push(...listHtmlFilesRecursive(fullPath, relPath));
      } else if (entry.isFile() && /\.(html?|svg)$/i.test(entry.name)) {
        results.push(relPath);
      }
    }
    return results;
  }

  app.get('/api/health', async (_req, res) => {
    const ready = await checkUpstreamReady();
    res.json({
      status: ready ? 'ready' : 'starting',
      workspace: WORKSPACE_ROOT,
      opencodePort,
    });
  });

  app.post('/api/workspace/session-dir', (_req, res) => {
    try {
      const dirKey = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const directory = path.resolve(SESSIONS_ROOT, dirKey);
      fs.mkdirSync(directory, { recursive: true });
      res.json({ dirKey, directory });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create chat workspace directory',
      });
    }
  });

  app.delete('/api/workspace/session-dir', (req, res) => {
    try {
      const target = resolveSessionBaseDir(req.query.dir);
      if (!target || target === WORKSPACE_ROOT || target === SESSIONS_ROOT) {
        res.status(400).json({ error: 'Invalid session directory' });
        return;
      }
      if (!target.startsWith(`${SESSIONS_ROOT}${path.sep}`)) {
        res.status(403).json({ error: 'Cannot delete non-session directory' });
        return;
      }
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete session directory',
      });
    }
  });

  app.get('/api/workspace/html-files', (req, res) => {
    try {
      const baseDir = resolveSessionBaseDir(req.query.dir);
      if (!baseDir || !fs.existsSync(baseDir)) {
        res.json({ files: [] });
        return;
      }
      const files = listHtmlFilesRecursive(baseDir);
      res.json({ files });
    } catch {
      res.json({ files: [] });
    }
  });

  app.get('/api/workspace/download-zip', async (req, res) => {
    try {
      const baseDir = resolveSessionBaseDir(req.query.dir);
      if (!baseDir || !fs.existsSync(baseDir)) {
        res.status(404).json({ error: 'Chat workspace directory not found' });
        return;
      }
      const rawSubpath = typeof req.query.path === 'string' ? req.query.path : '';
      const targetDir = resolveSafePath(baseDir, rawSubpath);
      if (!targetDir || !fs.existsSync(targetDir)) {
        res.status(404).json({ error: 'Target path not found' });
        return;
      }

      const zip = new JSZip();
      const stat = fs.statSync(targetDir);
      const customName =
        typeof req.query.name === 'string' && req.query.name.trim()
          ? req.query.name.trim().replace(/[^a-zA-Z0-9._-]/g, '_')
          : '';
      const archiveName = customName
        ? (customName.endsWith('.zip') ? customName : `${customName}.zip`)
        : rawSubpath
          ? `${path.basename(targetDir).replace(/[^a-zA-Z0-9._-]/g, '_')}.zip`
          : 'horus-project.zip';

      if (stat.isFile()) {
        zip.file(path.basename(targetDir), fs.readFileSync(targetDir));
      } else {
        collectFilesRecursive(targetDir, '', zip);
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${archiveName}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create ZIP archive',
      });
    }
  });

  app.get('/api/workspace/preview-dir/:dirKey/*', (req, res) => {
    const dirKey = req.params.dirKey || '';
    const baseDir = resolvePreviewBaseFromKey(dirKey);
    if (!baseDir || !fs.existsSync(baseDir)) {
      res.status(404).send('Preview workspace not found');
      return;
    }
    const reqPath = (req.params as Record<string, string>)[0] || 'index.html';
    const safeFile = resolveSafePath(baseDir, reqPath);
    if (!safeFile || !fs.existsSync(safeFile) || !fs.statSync(safeFile).isFile()) {
      res.status(404).send('Preview file not found');
      return;
    }
    res.sendFile(safeFile);
  });

  app.get('/api/workspace/preview/*', (req, res) => {
    const reqPath = (req.params as Record<string, string>)[0] || 'index.html';
    const safeFile = resolveSafePath(WORKSPACE_ROOT, reqPath);
    if (!safeFile || !fs.existsSync(safeFile) || !fs.statSync(safeFile).isFile()) {
      res.status(404).send('Preview file not found');
      return;
    }
    res.sendFile(safeFile);
  });

  app.use('/api/opencode', (req, res) => {
    const targetPath = req.url && req.url.length > 0 ? req.url : '/';
    proxyToOpencode(req, res, targetPath);
  });

  const server = http.createServer(app);

  server.on('upgrade', (req, clientSocket, head) => {
    const url = req.url || '/';
    if (!url.startsWith('/api/opencode')) {
      return;
    }
    const targetPath = url.replace(/^\/api\/opencode/, '') || '/';
    void ensureUpstreamReady(10000).then((ready) => {
      if (!ready) {
        clientSocket.destroy();
        return;
      }
      const upstreamSocket = net.connect(opencodePort, OPENCODE_HOST, () => {
        const headers = buildUpstreamHeaders(req.headers);
        let rawRequest = `${req.method || 'GET'} ${targetPath} HTTP/${req.httpVersion}\r\n`;
        for (const [key, value] of Object.entries(headers)) {
          if (value === undefined) continue;
          if (Array.isArray(value)) {
            for (const item of value) {
              rawRequest += `${key}: ${item}\r\n`;
            }
          } else {
            rawRequest += `${key}: ${value}\r\n`;
          }
        }
        rawRequest += '\r\n';
        upstreamSocket.write(rawRequest);
        if (head.length > 0) {
          upstreamSocket.write(head);
        }
        upstreamSocket.pipe(clientSocket);
        clientSocket.pipe(upstreamSocket);
      });

      upstreamSocket.on('error', () => clientSocket.destroy());
      clientSocket.on('error', () => upstreamSocket.destroy());
    });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  function shutdown(): void {
    isShuttingDown = true;
    if (opencodeProc) {
      opencodeProc.kill('SIGTERM');
    }
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGHUP', shutdown);
  process.on('exit', () => {
    if (opencodeProc) {
      opencodeProc.kill('SIGKILL');
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[opencode-web] Server listening on http://0.0.0.0:${PORT}`);
  });
}

void bootstrap();
