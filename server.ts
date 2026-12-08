import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 3000;
const OPENCODE_PORT = 4096;
const OPENCODE_HOST = '127.0.0.1';

let opencodeProc: ChildProcess | null = null;
let isShuttingDown = false;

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

function startOpencodeServer(): void {
  if (isShuttingDown) return;

  const bin = resolveOpencodeBin();
  const args = [
    'serve',
    '--port',
    String(OPENCODE_PORT),
    '--hostname',
    OPENCODE_HOST,
  ];

  if (process.env.APP_URL) {
    args.push('--cors', process.env.APP_URL);
  }

  console.log(`[opencode-proxy] Starting: ${bin} ${args.join(' ')}`);
  const child = spawn(bin, args, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  });

  opencodeProc = child;

  child.on('exit', (code, signal) => {
    console.log(`[opencode-proxy] opencode exited (code=${code}, signal=${signal})`);
    opencodeProc = null;
    if (!isShuttingDown) {
      setTimeout(startOpencodeServer, 1500);
    }
  });

  child.on('error', (err) => {
    console.error('[opencode-proxy] Failed to start opencode:', err);
  });
}

function checkUpstreamReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: OPENCODE_HOST,
        port: OPENCODE_PORT,
        path: '/global/health',
        timeout: 500,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode !== undefined && res.statusCode < 500);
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

const PREVIEW_PATCH_SCRIPT = `(function () {
  if (typeof window === 'undefined') return;

  window.addEventListener(
    'error',
    function (event) {
      if (
        event &&
        typeof event.message === 'string' &&
        event.message.indexOf('ResizeObserver loop') !== -1
      ) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );

  var NativeResizeObserver = window.ResizeObserver;
  if (typeof NativeResizeObserver === 'function') {
    window.ResizeObserver = function PatchedResizeObserver(callback) {
      var rafId = 0;
      var disconnected = false;
      var pending = new Map();
      var observerInstance = new NativeResizeObserver(function (entries, observer) {
        if (disconnected) return;
        for (var i = 0; i < entries.length; i++) {
          pending.set(entries[i].target, entries[i]);
        }
        if (!rafId) {
          rafId = window.requestAnimationFrame(function () {
            rafId = 0;
            if (disconnected || pending.size === 0) return;
            var batch = Array.from(pending.values());
            pending.clear();
            callback(batch, observer);
          });
        }
      });

      var origObserve = observerInstance.observe.bind(observerInstance);
      observerInstance.observe = function (target, options) {
        disconnected = false;
        return origObserve(target, options);
      };

      var origUnobserve = observerInstance.unobserve.bind(observerInstance);
      observerInstance.unobserve = function (target) {
        pending.delete(target);
        return origUnobserve(target);
      };

      var origDisconnect = observerInstance.disconnect.bind(observerInstance);
      observerInstance.disconnect = function () {
        disconnected = true;
        pending.clear();
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        return origDisconnect();
      };

      return observerInstance;
    };
    window.ResizeObserver.prototype = NativeResizeObserver.prototype;
  }
})();`;

function buildUpstreamHeaders(
  headers: http.IncomingHttpHeaders,
  method?: string,
): http.OutgoingHttpHeaders {
  const nextHeaders: http.OutgoingHttpHeaders = { ...headers };
  const originalHost = headers.host;
  nextHeaders.host = `${OPENCODE_HOST}:${OPENCODE_PORT}`;
  if (originalHost) {
    nextHeaders['x-forwarded-host'] = originalHost;
  }
  if (!nextHeaders['x-forwarded-proto']) {
    nextHeaders['x-forwarded-proto'] = 'https';
  }
  if (
    method === 'GET' &&
    typeof headers.accept === 'string' &&
    headers.accept.includes('text/html')
  ) {
    delete nextHeaders['accept-encoding'];
  }
  return nextHeaders;
}

let upstreamReady = false;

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

const server = http.createServer((req, res) => {
  if (req.url === '/__preview-patch.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(PREVIEW_PATCH_SCRIPT);
    return;
  }

  const forwardRequest = (bufferedBody?: Buffer, ended = false) => {
    const proxyReq = http.request(
      {
        host: OPENCODE_HOST,
        port: OPENCODE_PORT,
        path: req.url || '/',
        method: req.method,
        headers: buildUpstreamHeaders(req.headers, req.method),
      },
      (proxyRes) => {
        const contentType = proxyRes.headers['content-type'] || '';
        const contentEncoding = proxyRes.headers['content-encoding'];
        const shouldInjectHtml =
          typeof contentType === 'string' &&
          contentType.includes('text/html') &&
          !contentEncoding;

        if (shouldInjectHtml) {
          const htmlChunks: Buffer[] = [];
          proxyRes.on('data', (chunk: Buffer) => htmlChunks.push(chunk));
          proxyRes.on('end', () => {
            const rawHtml = Buffer.concat(htmlChunks).toString('utf8');
            const injectedHtml = rawHtml.replace(
              /(<head[^>]*>)/i,
              '$1<script src="/__preview-patch.js"></script>',
            );
            const outHeaders: http.OutgoingHttpHeaders = { ...proxyRes.headers };
            outHeaders['content-length'] = String(Buffer.byteLength(injectedHtml, 'utf8'));
            res.writeHead(proxyRes.statusCode || 200, outHeaders);
            res.end(injectedHtml);
          });
          return;
        }

        res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );

    proxyReq.on('error', (err) => {
      console.error('[opencode-proxy] HTTP proxy error:', err.message);
      upstreamReady = false;
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain' });
      }
      if (!res.writableEnded) {
        res.end('Bad Gateway');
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
    forwardRequest();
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

  void ensureUpstreamReady(10000).then((ready) => {
    req.off('data', onData);
    req.off('end', onEnd);
    if (!ready) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#111;color:#eee;"><h2>OpenCode sedang memulai...</h2><p>Refresh halaman ini dalam beberapa detik.</p><script>setTimeout(()=>location.reload(),2000)</script></body></html>',
      );
      return;
    }
    forwardRequest(Buffer.concat(chunks), reqEnded);
  });
});

server.on('upgrade', (req, clientSocket, head) => {
  const upstreamSocket = net.connect(OPENCODE_PORT, OPENCODE_HOST, () => {
    const headers = buildUpstreamHeaders(req.headers);
    let rawRequest = `${req.method || 'GET'} ${req.url || '/'} HTTP/${req.httpVersion}\r\n`;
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

  upstreamSocket.on('error', () => {
    clientSocket.destroy();
  });
  clientSocket.on('error', () => {
    upstreamSocket.destroy();
  });
});

function shutdown(): void {
  isShuttingDown = true;
  if (opencodeProc) {
    opencodeProc.kill('SIGTERM');
  }
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

startOpencodeServer();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[opencode-proxy] Preview server listening on http://0.0.0.0:${PORT}`);
});
