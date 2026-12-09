import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import {
  buildAgentMarkdown,
  ensureHorusBuiltinAgents,
  listHorusAgents,
  OPENCODE_AGENTS_DIR,
  sanitizeAgentSlug,
} from './horus-agents';
import {
  ensureHorusBackendPlugin,
  listHorusCatalogPlugins,
  setHorusCatalogPluginState,
} from './horus-plugins';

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
      env: {
        ...process.env,
        OPENCODE_ENABLE_EXA: '1',
      },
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

async function restartOpencodeEngine(): Promise<boolean> {
  upstreamReady = false;
  consecutiveFailures = 0;

  const existing = opencodeProc;
  if (existing && existing.exitCode === null && !existing.killed) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      existing.once('exit', done);
      existing.kill('SIGTERM');
      setTimeout(() => {
        if (existing.exitCode === null) {
          existing.kill('SIGKILL');
        }
        done();
      }, 2500).unref();
    });
  }

  opencodeProc = null;
  await startOpencodeServer();
  return ensureUpstreamReady(15000);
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

function applyCorsHeaders(
  req: http.IncomingMessage,
  headers: http.OutgoingHttpHeaders,
): http.OutgoingHttpHeaders {
  const origin = req.headers.origin;
  headers['access-control-allow-origin'] = origin || '*';
  headers['access-control-allow-methods'] = 'GET, HEAD, PUT, PATCH, POST, DELETE, OPTIONS';
  headers['access-control-allow-headers'] =
    (typeof req.headers['access-control-request-headers'] === 'string' &&
      req.headers['access-control-request-headers']) ||
    'Content-Type, Authorization, x-opencode-directory, X-Requested-With';
  headers['access-control-max-age'] = '86400';
  if (origin) {
    headers['access-control-allow-credentials'] = 'true';
    headers['vary'] = 'Origin';
  }
  return headers;
}

function proxyToOpencode(req: http.IncomingMessage, res: http.ServerResponse, targetPath: string): void {
  if (req.method === 'OPTIONS') {
    const corsHeaders = applyCorsHeaders(req, {});
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }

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
        const outHeaders: http.OutgoingHttpHeaders = applyCorsHeaders(req, { ...proxyRes.headers });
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

function ensureHorusBuiltinTools(): void {
  try {
    const configDir = path.join(os.homedir(), '.config', 'opencode');
    const pluginsDir = path.join(configDir, 'plugins');
    const configFile = path.join(configDir, 'opencode.jsonc');
    fs.mkdirSync(pluginsDir, { recursive: true });

    const pluginPath = path.join(pluginsDir, 'horus-tools.ts');
    const pluginSource = `import fs from "node:fs";
import path from "node:path";
import { type Plugin, tool } from "@opencode-ai/plugin";

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "0.0.0.0" || h === "::1" || h.endsWith(".local")) {
    return true;
  }
  if (/^(10\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2\\d|3[01])\\.)/.test(h)) {
    return true;
  }
  return false;
}

function assertPublicUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new Error("Local or private network URLs are blocked.");
  }
  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function htmlToReadableText(html: string): { title: string; description: string; text: string; links: Array<{ text: string; href: string }> } {
  const titleMatch = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);

  const links: Array<{ text: string; href: string }> = [];
  const seenHref = new Set<string>();
  const linkRegex = /<a\\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\\s\\S]*?)<\\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(html)) !== null && links.length < 25) {
    const href = m[1].trim();
    const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\\s+/g, " ").trim();
    if (href && label && !href.startsWith("javascript:") && !seenHref.has(href)) {
      seenHref.add(href);
      links.push({ text: label.slice(0, 80), href });
    }
  }

  const stripped = html
    .replace(/<script[\\s\\S]*?<\\/script>/gi, " ")
    .replace(/<style[\\s\\S]*?<\\/style>/gi, " ")
    .replace(/<noscript[\\s\\S]*?<\\/noscript>/gi, " ")
    .replace(/<svg[\\s\\S]*?<\\/svg>/gi, " ")
    .replace(/<\\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, "\\n")
    .replace(/<[^>]+>/g, " ");

  const text = decodeHtmlEntities(stripped)
    .replace(/[ \\t]+/g, " ")
    .replace(/\\n{3,}/g, "\\n\\n")
    .trim();

  return {
    title: decodeHtmlEntities((titleMatch?.[1] || "").replace(/\\s+/g, " ").trim()),
    description: decodeHtmlEntities((descMatch?.[1] || "").trim()),
    text: text.slice(0, 12000),
    links,
  };
}

export default (async () => {
  return {
    tool: {
      browse_search: tool({
        description:
          "Search the live internet for up-to-date information, documentation, libraries, APIs, news, or code examples. Returns titles, URLs, and snippets.",
        args: {
          query: tool.schema.string().describe("Search query"),
          numResults: tool.schema.number().optional().describe("Number of results (1-10, default 5)"),
        },
        async execute(args) {
          const count = Math.min(Math.max(args.numResults || 5, 1), 10);
          try {
            const exaRes = await fetch("https://mcp.exa.ai/mcp", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/event-stream",
              },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/call",
                params: {
                  name: "web_search_exa",
                  arguments: { query: args.query, numResults: count },
                },
              }),
              signal: AbortSignal.timeout(15000),
            });
            if (exaRes.ok) {
              const raw = await exaRes.text();
              const dataLines = raw
                .split("\\n")
                .filter((line) => line.startsWith("data:"))
                .map((line) => line.slice(5).trim());
              for (const line of dataLines) {
                try {
                  const parsed = JSON.parse(line) as { result?: { content?: Array<{ text?: string }> } };
                  const text = parsed.result?.content?.map((c) => c.text || "").join("\\n").trim();
                  if (text) return text.slice(0, 14000);
                } catch {
                  // try next line
                }
              }
              if (raw.trim() && !raw.startsWith("event:")) {
                return raw.slice(0, 14000);
              }
            }
          } catch {
            // fallback below
          }

          const ddgRes = await fetch(
            "https://api.duckduckgo.com/?q=" + encodeURIComponent(args.query) + "&format=json&no_html=1",
            { signal: AbortSignal.timeout(10000) },
          );
          if (ddgRes.ok) {
            const ddg = (await ddgRes.json()) as {
              Heading?: string;
              AbstractText?: string;
              AbstractURL?: string;
              RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
            };
            const lines: string[] = [];
            if (ddg.AbstractText) {
              lines.push(\`\${ddg.Heading || args.query}: \${ddg.AbstractText} (\${ddg.AbstractURL || ""})\`);
            }
            for (const topic of (ddg.RelatedTopics || []).slice(0, count)) {
              if (topic.Text && topic.FirstURL) {
                lines.push(\`- \${topic.Text} (\${topic.FirstURL})\`);
              }
            }
            if (lines.length > 0) return lines.join("\\n");
          }

          const rssRes = await fetch(
            "https://news.google.com/rss/search?q=" + encodeURIComponent(args.query) + "&hl=en-US&gl=US&ceid=US:en",
            { signal: AbortSignal.timeout(10000) },
          );
          if (rssRes.ok) {
            const xml = await rssRes.text();
            const items = [...xml.matchAll(/<item>[\\s\\S]*?<title>([\\s\\S]*?)<\\/title>[\\s\\S]*?<link>([\\s\\S]*?)<\\/link>/g)];
            if (items.length > 0) {
              return items
                .slice(0, count)
                .map((m, idx) => \`\${idx + 1}. \${decodeHtmlEntities(m[1].trim())} — \${m[2].trim()}\`)
                .join("\\n");
            }
          }

          return "No live search results returned for: " + args.query;
        },
      }),

      browse_read: tool({
        description:
          "Browse and read any public webpage, documentation URL, JSON API, or raw file. Extracts page title, readable text, and outbound links so you can follow links across sites.",
        args: {
          url: tool.schema.string().describe("Full http:// or https:// URL to visit"),
          includeLinks: tool.schema.boolean().optional().describe("Include extracted links from the page (default true)"),
        },
        async execute(args) {
          const parsedUrl = assertPublicUrl(args.url);
          const res = await fetch(parsedUrl.toString(), {
            headers: {
              "User-Agent": "Mozilla/5.0 (compatible; HorusAgent/1.0)",
              Accept: "text/html,application/json,text/plain,*/*",
            },
            redirect: "follow",
            signal: AbortSignal.timeout(15000),
          });
          if (!res.ok) {
            throw new Error(\`HTTP \${res.status} fetching \${parsedUrl.toString()}\`);
          }
          const contentType = res.headers.get("content-type") || "";
          const raw = await res.text();
          if (contentType.includes("application/json") || contentType.includes("text/plain") || contentType.includes("markdown")) {
            return raw.slice(0, 14000);
          }
          const extracted = htmlToReadableText(raw);
          const out: string[] = [];
          if (extracted.title) out.push(\`Title: \${extracted.title}\`);
          if (extracted.description) out.push(\`Description: \${extracted.description}\`);
          out.push(\`URL: \${res.url || parsedUrl.toString()}\`);
          out.push("", extracted.text || "(No readable text extracted)");
          if (args.includeLinks !== false && extracted.links.length > 0) {
            out.push("", "Links on page:");
            for (const lnk of extracted.links.slice(0, 15)) {
              try {
                const abs = new URL(lnk.href, res.url || parsedUrl.toString()).toString();
                out.push(\`- [\${lnk.text}](\${abs})\`);
              } catch {
                // ignore malformed href
              }
            }
          }
          return out.join("\\n");
        },
      }),

      search_packages: tool({
        description:
          "Search live npm packages or GitHub repositories, and inspect latest package versions, CDN URLs (esm.sh / jsDelivr), and README summaries.",
        args: {
          query: tool.schema.string().describe("Package name or search keywords"),
          source: tool.schema.enum(["npm", "github"]).optional().describe("Registry to search (default npm)"),
        },
        async execute(args) {
          const source = args.source || "npm";
          if (source === "github") {
            const res = await fetch(
              "https://api.github.com/search/repositories?q=" + encodeURIComponent(args.query) + "&per_page=5",
              { headers: { "User-Agent": "HorusAgent/1.0" }, signal: AbortSignal.timeout(10000) },
            );
            if (!res.ok) throw new Error(\`GitHub search failed: HTTP \${res.status}\`);
            const data = (await res.json()) as {
              items?: Array<{ full_name: string; description?: string; stargazers_count: number; html_url: string }>;
            };
            return (data.items || [])
              .map((repo) => \`- \${repo.full_name} (★ \${repo.stargazers_count}): \${repo.description || ""} [\${repo.html_url}]\`)
              .join("\\n") || "No repositories found.";
          }

          const exactRes = await fetch("https://registry.npmjs.org/" + encodeURIComponent(args.query.trim()) + "/latest", {
            signal: AbortSignal.timeout(8000),
          });
          if (exactRes.ok) {
            const pkg = (await exactRes.json()) as {
              name: string;
              version: string;
              description?: string;
              homepage?: string;
            };
            return [
              \`Package: \${pkg.name}@\${pkg.version}\`,
              \`Description: \${pkg.description || "-"}\`,
              \`CDN (ESM): https://esm.sh/\${pkg.name}@\${pkg.version}\`,
              \`CDN (jsDelivr): https://cdn.jsdelivr.net/npm/\${pkg.name}@\${pkg.version}\`,
              pkg.homepage ? \`Homepage: \${pkg.homepage}\` : "",
            ]
              .filter(Boolean)
              .join("\\n");
          }

          const searchRes = await fetch(
            "https://registry.npmjs.org/-/v1/search?text=" + encodeURIComponent(args.query) + "&size=6",
            { signal: AbortSignal.timeout(10000) },
          );
          if (!searchRes.ok) throw new Error(\`npm search failed: HTTP \${searchRes.status}\`);
          const searchData = (await searchRes.json()) as {
            objects?: Array<{ package: { name: string; version: string; description?: string } }>;
          };
          return (searchData.objects || [])
            .map((o) => \`- \${o.package.name}@\${o.package.version}: \${o.package.description || ""} (https://esm.sh/\${o.package.name})\`)
            .join("\\n") || "No npm packages found.";
        },
      }),

      fetch_asset: tool({
        description:
          "Download an image, SVG icon, font, or JSON asset from a public URL (or fetch a Lucide icon by specifying iconName like 'rocket' or 'sparkles') directly into the current workspace's assets/ folder.",
        args: {
          url: tool.schema.string().optional().describe("Public http(s) URL of the asset to download"),
          iconName: tool.schema.string().optional().describe("Optional Lucide icon name (e.g. 'sparkles', 'rocket', 'heart')"),
          filename: tool.schema.string().describe("Target filename inside assets/, e.g. 'hero.jpg' or 'icon.svg'"),
        },
        async execute(args, context) {
          const safeName = path.basename(args.filename).replace(/[^a-zA-Z0-9._-]/g, "_");
          if (!safeName || safeName.startsWith(".env")) {
            throw new Error("Invalid asset filename.");
          }
          const targetUrl = args.iconName
            ? \`https://unpkg.com/lucide-static@latest/icons/\${encodeURIComponent(args.iconName.trim().toLowerCase())}.svg\`
            : args.url;
          if (!targetUrl) {
            throw new Error("Provide either url or iconName.");
          }
          const parsedUrl = assertPublicUrl(targetUrl);
          const res = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(15000) });
          if (!res.ok) throw new Error(\`Failed to download asset: HTTP \${res.status}\`);
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 10 * 1024 * 1024) throw new Error("Asset exceeds 10 MB limit.");
          const assetsDir = path.resolve(context.directory, "assets");
          fs.mkdirSync(assetsDir, { recursive: true });
          const outPath = path.join(assetsDir, safeName);
          fs.writeFileSync(outPath, buf);
          return \`Saved asset to assets/\${safeName} (\${buf.length} bytes). Reference it in HTML/CSS/JS as "./assets/\${safeName}".\`;
        },
      }),

      check_web_project: tool({
        description:
          "Verify the current workspace's separated web files (HTML, CSS, JS, TSX) to make sure linked stylesheets, scripts, and local assets exist and have no broken relative paths.",
        args: {},
        async execute(_args, context) {
          const baseDir = context.directory;
          if (!fs.existsSync(baseDir)) return "Workspace directory is empty.";
          const files: string[] = [];
          const walk = (dir: string, rel = "") => {
            for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
              if (ent.name === "node_modules" || ent.name === ".git") continue;
              const nextRel = rel ? \`\${rel}/\${ent.name}\` : ent.name;
              const full = path.join(dir, ent.name);
              if (ent.isDirectory()) walk(full, nextRel);
              else files.push(nextRel);
            }
          };
          walk(baseDir);

          const issues: string[] = [];
          for (const f of files.filter((n) => /\\.(html?)$/i.test(n))) {
            const html = fs.readFileSync(path.join(baseDir, f), "utf8");
            const refs = [...html.matchAll(/\\b(?:src|href)=["']([^"']+)["']/gi)].map((m) => m[1]);
            for (const ref of refs) {
              if (ref.startsWith("//") || /^(https?:|data:|mailto:|tel:|#)/i.test(ref)) continue;
              const cleanRef = ref.split("?")[0].split("#")[0].replace(/^\\/+/, "");
              const resolved = path.resolve(path.dirname(path.join(baseDir, f)), cleanRef);
              const rootResolved = path.resolve(baseDir, cleanRef);
              if (!fs.existsSync(resolved) && !fs.existsSync(rootResolved)) {
                issues.push(\`\${f}: missing linked file "\${ref}"\`);
              }
            }
          }

          return JSON.stringify(
            {
              fileCount: files.length,
              files,
              issues,
              ok: issues.length === 0,
            },
            null,
            2,
          );
        },
      }),
    },
  };
}) satisfies Plugin;
`;

    if (!fs.existsSync(pluginPath) || fs.readFileSync(pluginPath, 'utf8') !== pluginSource) {
      fs.writeFileSync(pluginPath, pluginSource, 'utf8');
    }

    let cfg: Record<string, unknown> = { $schema: 'https://opencode.ai/config.json' };
    if (fs.existsSync(configFile)) {
      const raw = fs.readFileSync(configFile, 'utf8').replace(/,\s*([}\]])/g, '$1');
      try {
        cfg = JSON.parse(raw || '{}') as Record<string, unknown>;
      } catch {
        cfg = { $schema: 'https://opencode.ai/config.json' };
      }
    }
    if (!cfg.$schema) cfg.$schema = 'https://opencode.ai/config.json';
    const currentPerm =
      cfg.permission && typeof cfg.permission === 'object' && !Array.isArray(cfg.permission)
        ? { ...(cfg.permission as Record<string, unknown>) }
        : {};
    let changed = false;
    if (!currentPerm.webfetch) {
      currentPerm.webfetch = 'allow';
      changed = true;
    }
    if (!currentPerm.websearch) {
      currentPerm.websearch = 'allow';
      changed = true;
    }
    if (changed || !fs.existsSync(configFile)) {
      cfg.permission = currentPerm;
      fs.writeFileSync(configFile, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
    }
  } catch (err) {
    console.warn('[opencode-proxy] Failed to provision built-in tools:', err);
  }
}

async function bootstrap(): Promise<void> {
  ensureHorusBuiltinTools();
  ensureHorusBuiltinAgents();
  ensureHorusBackendPlugin();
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

  app.get('/api/mobile-link', async (req, res) => {
    const ready = await checkUpstreamReady();
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = typeof forwardedProto === 'string' ? forwardedProto.split(',')[0].trim() : req.protocol || 'https';
    const forwardedHost = req.headers['x-forwarded-host'];
    const host = typeof forwardedHost === 'string' ? forwardedHost.split(',')[0].trim() : req.get('host');
    const origin = process.env.APP_URL || (host ? `${proto}://${host}` : `http://localhost:${PORT}`);
    const cleanOrigin = origin.replace(/\/+$/, '');
    res.json({
      ready,
      webUrl: cleanOrigin,
      opencodeUrl: `${cleanOrigin}/api/opencode`,
      healthUrl: `${cleanOrigin}/api/opencode/global/health`,
      deepLink: `opencode://connect?url=${encodeURIComponent(`${cleanOrigin}/api/opencode`)}`,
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

  function detectReactEntryFile(baseDir: string): string | null {
    const candidates = [
      'src/main.tsx',
      'src/main.jsx',
      'main.tsx',
      'main.jsx',
      'src/App.tsx',
      'src/App.jsx',
      'App.tsx',
      'App.jsx',
    ];
    for (const rel of candidates) {
      const full = resolveSafePath(baseDir, rel);
      if (full && fs.existsSync(full) && fs.statSync(full).isFile()) {
        return rel;
      }
    }
    return null;
  }

  app.get('/api/workspace/html-files', (req, res) => {
    try {
      const baseDir = resolveSessionBaseDir(req.query.dir);
      if (!baseDir || !fs.existsSync(baseDir)) {
        res.json({ files: [] });
        return;
      }
      const allFound = listHtmlFilesRecursive(baseDir);
      const htmlOnly = allFound.filter((f) => /\.(html?)$/i.test(f));
      const nonUploadSvgs = allFound.filter((f) => /\.svg$/i.test(f) && !f.startsWith('uploads/'));

      const ordered = [
        ...htmlOnly.sort((a, b) => {
          if (a === 'index.html') return -1;
          if (b === 'index.html') return 1;
          if (a.endsWith('/index.html') && !b.endsWith('/index.html')) return -1;
          if (!a.endsWith('/index.html') && b.endsWith('/index.html')) return 1;
          return a.localeCompare(b);
        }),
        ...nonUploadSvgs,
      ];

      if (htmlOnly.length === 0 && detectReactEntryFile(baseDir)) {
        ordered.unshift('__horus_app_preview__.html');
      }

      res.json({ files: ordered });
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

  function rewriteHtmlForPreview(rawHtml: string, dirKey: string): string {
    const baseHref = `/api/workspace/preview-dir/${encodeURIComponent(dirKey)}/`;
    let html = rawHtml.replace(
      /\b(src|href)=["']\/(?!\/|api\/)([^"']+)["']/gi,
      (_match, attr: string, relPath: string) => `${attr}="./${relPath}"`,
    );
    if (!/<base\s/i.test(html)) {
      if (/<head[^>]*>/i.test(html)) {
        html = html.replace(/<head[^>]*>/i, (headTag) => `${headTag}\n    <base href="${baseHref}" />`);
      } else if (/<html[^>]*>/i.test(html)) {
        html = html.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}\n  <head><base href="${baseHref}" /></head>`);
      }
    }
    return html;
  }

  async function bundleWorkspaceScript(baseDir: string, entryFile: string): Promise<string> {
    const exts = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.css', '.json', '/index.tsx', '/index.ts', '/index.jsx', '/index.js'];

    const resolverPlugin: esbuild.Plugin = {
      name: 'horus-workspace-resolver',
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          if (args.kind === 'entry-point') {
            return { path: entryFile };
          }
          if (args.path.startsWith('http://') || args.path.startsWith('https://')) {
            return { path: args.path, external: true };
          }
          if (args.path.startsWith('.') || args.path.startsWith('/')) {
            const importerDir = args.importer ? path.dirname(args.importer) : baseDir;
            const rawTarget = args.path.startsWith('/')
              ? path.resolve(baseDir, args.path.replace(/^\/+/, ''))
              : path.resolve(importerDir, args.path);

            for (const ext of exts) {
              const candidate = `${rawTarget}${ext}`;
              if (
                (candidate === baseDir || candidate.startsWith(`${baseDir}${path.sep}`)) &&
                fs.existsSync(candidate) &&
                fs.statSync(candidate).isFile()
              ) {
                if (candidate.endsWith('.css')) {
                  return { path: candidate, namespace: 'css-inline' };
                }
                return { path: candidate };
              }
            }
            return { path: rawTarget, external: true };
          }

          if (args.path === 'react' || args.path.startsWith('react/')) {
            const sub = args.path === 'react' ? '' : args.path.slice('react'.length);
            return { path: `https://esm.sh/react@19${sub}`, external: true };
          }
          if (args.path === 'react-dom' || args.path.startsWith('react-dom/')) {
            const sub = args.path === 'react-dom' ? '' : args.path.slice('react-dom'.length);
            return { path: `https://esm.sh/react-dom@19${sub}`, external: true };
          }
          return { path: `https://esm.sh/${args.path}?deps=react@19,react-dom@19`, external: true };
        });

        build.onLoad({ filter: /.*/, namespace: 'css-inline' }, (args) => {
          const cssContent = fs.readFileSync(args.path, 'utf8');
          const js = `
            const styleEl = document.createElement('style');
            styleEl.textContent = ${JSON.stringify(cssContent)};
            document.head.appendChild(styleEl);
            export default ${JSON.stringify(cssContent)};
          `;
          return { contents: js, loader: 'js' };
        });
      },
    };

    const result = await esbuild.build({
      entryPoints: [entryFile],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      jsx: 'automatic',
      target: ['es2020'],
      plugins: [resolverPlugin],
    });

    return result.outputFiles?.[0]?.text || '';
  }

  app.get('/api/workspace/preview-dir/:dirKey/*', async (req, res) => {
    const dirKey = req.params.dirKey || '';
    const baseDir = resolvePreviewBaseFromKey(dirKey);
    if (!baseDir || !fs.existsSync(baseDir)) {
      res.status(404).send('Preview workspace not found');
      return;
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const reqPath = (req.params as Record<string, string>)[0] || 'index.html';

    if (reqPath === '__horus_app_preview__.html') {
      const reactEntry = detectReactEntryFile(baseDir);
      if (!reactEntry) {
        res.status(404).send('No React/TSX entry file found');
        return;
      }
      const isMainEntry = /(?:^|\/)main\.(tsx|jsx)$/i.test(reactEntry);
      const baseHref = `/api/workspace/preview-dir/${encodeURIComponent(dirKey)}/`;
      const autoCss = ['src/index.css', 'src/styles.css', 'styles.css', 'index.css'].find((p) => {
        const f = resolveSafePath(baseDir, p);
        return Boolean(f && fs.existsSync(f));
      });

      const bootHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <base href="${baseHref}" />
    <title>Preview</title>
    <script src="https://cdn.tailwindcss.com"></script>
    ${autoCss ? `<link rel="stylesheet" href="./${autoCss}" />` : ''}
  </head>
  <body>
    <div id="root"></div>
    <script type="module">
      ${
        isMainEntry
          ? `import "./${reactEntry}";`
          : `import React from "https://esm.sh/react@19";
      import { createRoot } from "https://esm.sh/react-dom@19/client";
      import * as Mod from "./${reactEntry}";
      const Comp = Mod.default || Mod.App || Object.values(Mod).find((v) => typeof v === 'function');
      const rootEl = document.getElementById('root');
      if (Comp && rootEl && !rootEl.hasChildNodes()) {
        createRoot(rootEl).render(React.createElement(Comp));
      }`
      }
    </script>
  </body>
</html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(bootHtml);
      return;
    }

    const safeFile = resolveSafePath(baseDir, reqPath);
    if (!safeFile || !fs.existsSync(safeFile) || !fs.statSync(safeFile).isFile()) {
      res.status(404).send('Preview file not found');
      return;
    }

    if (/\.(html?)$/i.test(safeFile)) {
      const rawHtml = fs.readFileSync(safeFile, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(rewriteHtmlForPreview(rawHtml, dirKey));
      return;
    }

    if (/\.(tsx?|jsx)$/i.test(safeFile)) {
      try {
        const bundled = await bundleWorkspaceScript(baseDir, safeFile);
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(bundled);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to compile preview module';
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(`document.body.innerHTML = '<pre style="padding:16px;font-family:monospace;color:#dc2626;white-space:pre-wrap;">' + ${JSON.stringify(msg)} + '</pre>';`);
      }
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

  const jsonParser = express.json({ limit: '25mb' });

  const OPENCODE_CONFIG_DIR = path.join(os.homedir(), '.config', 'opencode');
  const OPENCODE_CONFIG_FILE = path.join(OPENCODE_CONFIG_DIR, 'opencode.jsonc');
  const OPENCODE_CONFIG_JSON = path.join(OPENCODE_CONFIG_DIR, 'opencode.json');
  const OPENCODE_SKILLS_DIR = path.join(OPENCODE_CONFIG_DIR, 'skills');
  const OPENCODE_PLUGINS_DIR = path.join(OPENCODE_CONFIG_DIR, 'plugins');

  function getActiveConfigPath(): string {
    if (fs.existsSync(OPENCODE_CONFIG_FILE)) return OPENCODE_CONFIG_FILE;
    if (fs.existsSync(OPENCODE_CONFIG_JSON)) return OPENCODE_CONFIG_JSON;
    return OPENCODE_CONFIG_FILE;
  }

  function stripJsonCommentsAndTrailingCommas(raw: string): string {
    let out = '';
    let inString = false;
    let escape = false;
    let inLineComment = false;
    let inBlockComment = false;
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      const next = raw[i + 1];
      if (inLineComment) {
        if (ch === '\n') {
          inLineComment = false;
          out += ch;
        }
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i += 1;
        }
        continue;
      }
      if (inString) {
        out += ch;
        if (escape) {
          escape = false;
        } else if (ch === '\\') {
          escape = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        out += ch;
        continue;
      }
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 1;
        continue;
      }
      out += ch;
    }
    return out.replace(/,\s*([}\]])/g, '$1');
  }

  function readOpencodeConfig(): { filePath: string; rawText: string; data: Record<string, unknown> } {
    const filePath = getActiveConfigPath();
    if (!fs.existsSync(filePath)) {
      return {
        filePath,
        rawText: '',
        data: { $schema: 'https://opencode.ai/config.json' },
      };
    }
    const rawText = fs.readFileSync(filePath, 'utf8');
    const cleaned = stripJsonCommentsAndTrailingCommas(rawText);
    const parsed = JSON.parse(cleaned || '{}') as Record<string, unknown>;
    if (!parsed.$schema) {
      parsed.$schema = 'https://opencode.ai/config.json';
    }
    return { filePath, rawText, data: parsed };
  }

  function writeOpencodeConfig(filePath: string, data: Record<string, unknown>): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  }

  function sanitizeSkillSlug(input: string): string {
    return input
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
  }

  function parseSkillFrontmatter(markdown: string): { name?: string; description?: string; body: string } {
    const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!match) {
      return { body: markdown };
    }
    const yaml = match[1];
    const body = match[2] || '';
    const nameMatch = yaml.match(/^name:\s*(.+)$/m);
    const descMatch = yaml.match(/^description:\s*(.+)$/m);
    const unquote = (val?: string) => (val || '').trim().replace(/^["']|["']$/g, '');
    return {
      name: unquote(nameMatch?.[1]),
      description: unquote(descMatch?.[1]),
      body: body.trim(),
    };
  }

  function buildSkillMarkdown(name: string, description: string, body: string): string {
    const safeDesc = description.replace(/\r?\n/g, ' ').replace(/"/g, '\\"').trim();
    return `---\nname: ${name}\ndescription: "${safeDesc}"\n---\n\n${body.trim()}\n`;
  }

  app.post('/api/workspace/upload', jsonParser, (req, res) => {
    try {
      const body = (req.body || {}) as {
        directory?: string;
        folder?: string;
        files?: Array<{ name?: string; mime?: string; base64?: string }>;
      };

      const baseDir = resolveSessionBaseDir(body.directory);
      if (!baseDir) {
        res.status(400).json({ error: 'Invalid chat workspace directory' });
        return;
      }
      fs.mkdirSync(baseDir, { recursive: true });

      const folderRaw = typeof body.folder === 'string' && body.folder.trim() ? body.folder.trim() : 'uploads';
      const safeFolder = folderRaw.replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
      const targetFolder = path.resolve(baseDir, safeFolder);
      if (!targetFolder.startsWith(`${baseDir}${path.sep}`) && targetFolder !== baseDir) {
        res.status(400).json({ error: 'Invalid upload folder' });
        return;
      }
      fs.mkdirSync(targetFolder, { recursive: true });

      const incoming = Array.isArray(body.files) ? body.files : [];
      if (incoming.length === 0) {
        res.status(400).json({ error: 'No files provided' });
        return;
      }

      const dirKey = baseDir.startsWith(`${SESSIONS_ROOT}${path.sep}`)
        ? path.basename(baseDir)
        : 'root';

      const uploaded: Array<{
        name: string;
        relativePath: string;
        fullPath: string;
        mime: string;
        size: number;
        previewUrl: string;
      }> = [];

      for (const item of incoming.slice(0, 12)) {
        const rawName = path.basename(String(item.name || 'file.bin')).replace(/[^a-zA-Z0-9._-]/g, '_');
        if (!rawName || isBlockedFile(rawName)) continue;

        const base64Raw = String(item.base64 || '');
        const commaIdx = base64Raw.indexOf(',');
        const pureBase64 = commaIdx >= 0 ? base64Raw.slice(commaIdx + 1) : base64Raw;
        const buffer = Buffer.from(pureBase64, 'base64');
        if (buffer.length > 20 * 1024 * 1024) continue;

        const ext = path.extname(rawName);
        const stem = ext ? rawName.slice(0, -ext.length) : rawName;
        let finalName = rawName;
        let counter = 1;
        while (fs.existsSync(path.join(targetFolder, finalName))) {
          finalName = `${stem}-${counter}${ext}`;
          counter += 1;
        }

        const fullPath = path.join(targetFolder, finalName);
        fs.writeFileSync(fullPath, buffer);
        const relativePath = `${safeFolder}/${finalName}`;
        uploaded.push({
          name: finalName,
          relativePath,
          fullPath,
          mime: String(item.mime || 'application/octet-stream'),
          size: buffer.length,
          previewUrl: `/api/workspace/preview-dir/${encodeURIComponent(dirKey)}/${relativePath}`,
        });
      }

      res.json({ uploaded });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to upload files',
      });
    }
  });

  app.get('/api/opencode-ext/skills', async (_req, res) => {
    try {
      const customSkills: Array<{
        name: string;
        description: string;
        content: string;
        location: string;
        custom: boolean;
      }> = [];

      if (fs.existsSync(OPENCODE_SKILLS_DIR)) {
        const entries = fs.readdirSync(OPENCODE_SKILLS_DIR, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const skillFile = path.join(OPENCODE_SKILLS_DIR, entry.name, 'SKILL.md');
          if (!fs.existsSync(skillFile)) continue;
          const raw = fs.readFileSync(skillFile, 'utf8');
          const parsed = parseSkillFrontmatter(raw);
          customSkills.push({
            name: parsed.name || entry.name,
            description: parsed.description || 'Custom OpenCode skill',
            content: parsed.body || raw,
            location: skillFile,
            custom: true,
          });
        }
      }

      let liveSkills: Array<{ name: string; description: string; location: string; content?: string }> = [];
      try {
        const upstreamRes = await fetch(`http://${OPENCODE_HOST}:${opencodePort}/skill`);
        if (upstreamRes.ok) {
          liveSkills = (await upstreamRes.json()) as Array<{
            name: string;
            description: string;
            location: string;
            content?: string;
          }>;
        }
      } catch {
        // ignore if opencode is restarting
      }

      const customNames = new Set(customSkills.map((s) => s.name));
      const merged = [
        ...customSkills,
        ...liveSkills
          .filter((s) => !customNames.has(s.name))
          .map((s) => ({
            name: s.name,
            description: s.description || '',
            content: s.content || '',
            location: s.location || '<built-in>',
            custom: false,
          })),
      ];

      res.json({ skills: merged });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list skills',
      });
    }
  });

  app.post('/api/opencode-ext/skills', jsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        name?: string;
        description?: string;
        content?: string;
        rawMarkdown?: string;
        fallbackName?: string;
      };

      let finalName = sanitizeSkillSlug(body.name || '');
      let finalDesc = (body.description || '').trim();
      let finalBody = (body.content || '').trim();

      if (body.rawMarkdown && body.rawMarkdown.trim()) {
        const parsed = parseSkillFrontmatter(body.rawMarkdown);
        if (!finalName) {
          finalName = sanitizeSkillSlug(parsed.name || body.fallbackName || `skill-${Date.now()}`);
        }
        if (!finalDesc) {
          finalDesc = parsed.description || `Use when working with ${finalName}.`;
        }
        if (!finalBody) {
          finalBody = parsed.body || body.rawMarkdown.trim();
        }
      }

      if (!finalName) {
        res.status(400).json({ error: 'Nama skill wajib diisi (huruf kecil & tanda hubung).' });
        return;
      }
      if (!finalDesc) {
        finalDesc = `Use when the user asks for ${finalName.replace(/-/g, ' ')}.`;
      }
      if (!finalBody) {
        res.status(400).json({ error: 'Isi instruksi skill wajib diisi.' });
        return;
      }

      const skillDir = path.join(OPENCODE_SKILLS_DIR, finalName);
      fs.mkdirSync(skillDir, { recursive: true });
      const skillFile = path.join(skillDir, 'SKILL.md');
      fs.writeFileSync(skillFile, buildSkillMarkdown(finalName, finalDesc, finalBody), 'utf8');

      const restarted = await restartOpencodeEngine();
      res.json({
        ok: true,
        restarted,
        skill: {
          name: finalName,
          description: finalDesc,
          content: finalBody,
          location: skillFile,
          custom: true,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan skill',
      });
    }
  });

  app.delete('/api/opencode-ext/skills/:name', async (req, res) => {
    try {
      const slug = sanitizeSkillSlug(req.params.name || '');
      if (!slug) {
        res.status(400).json({ error: 'Invalid skill name' });
        return;
      }
      const targetDir = path.resolve(OPENCODE_SKILLS_DIR, slug);
      if (!targetDir.startsWith(`${OPENCODE_SKILLS_DIR}${path.sep}`)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (fs.existsSync(targetDir)) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
      const restarted = await restartOpencodeEngine();
      res.json({ ok: true, restarted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus skill',
      });
    }
  });

  app.get('/api/opencode-ext/plugins', (_req, res) => {
    try {
      const { data } = readOpencodeConfig();
      const configuredPlugins = Array.isArray(data.plugin)
        ? data.plugin.map((entry, index) => ({
            id: typeof entry === 'string' ? entry : Array.isArray(entry) ? String(entry[0]) : `plugin-${index}`,
            label: typeof entry === 'string' ? entry : JSON.stringify(entry),
            kind: 'npm' as const,
          }))
        : [];

      const localFiles: Array<{ id: string; label: string; kind: 'file'; filename: string; code: string }> = [];
      if (fs.existsSync(OPENCODE_PLUGINS_DIR)) {
        for (const entry of fs.readdirSync(OPENCODE_PLUGINS_DIR, { withFileTypes: true })) {
          if (!entry.isFile() || !/\.(ts|js|mjs)$/i.test(entry.name)) continue;
          const filePath = path.join(OPENCODE_PLUGINS_DIR, entry.name);
          localFiles.push({
            id: entry.name,
            label: entry.name,
            kind: 'file',
            filename: entry.name,
            code: fs.readFileSync(filePath, 'utf8'),
          });
        }
      }

      const mcpServers: Array<{ id: string; label: string; kind: 'mcp'; detail: string }> = [];
      if (data.mcp && typeof data.mcp === 'object' && !Array.isArray(data.mcp)) {
        for (const [key, val] of Object.entries(data.mcp as Record<string, Record<string, unknown>>)) {
          if (!val || typeof val !== 'object') continue;
          const detail =
            val.type === 'remote'
              ? String(val.url || 'remote')
              : Array.isArray(val.command)
                ? (val.command as string[]).join(' ')
                : 'local';
          mcpServers.push({ id: key, label: key, kind: 'mcp', detail });
        }
      }

      res.json({
        plugins: [...configuredPlugins, ...localFiles],
        mcpServers,
        catalog: listHorusCatalogPlugins(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load plugins',
      });
    }
  });

  app.post('/api/opencode-ext/plugins/catalog', jsonParser, (req, res) => {
    try {
      const body = (req.body || {}) as {
        id?: string;
        enabled?: boolean;
        config?: Record<string, string>;
      };
      const id = String(body.id || '').trim().toLowerCase();
      if (!id) {
        res.status(400).json({ error: 'ID plugin tidak valid.' });
        return;
      }
      const updated = setHorusCatalogPluginState({
        id,
        enabled: body.enabled,
        config: body.config,
      });
      if (!updated) {
        res.status(404).json({ error: 'Plugin tidak ditemukan di katalog.' });
        return;
      }
      res.json({ ok: true, plugin: updated, catalog: listHorusCatalogPlugins() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui plugin katalog',
      });
    }
  });

  app.post('/api/opencode-ext/plugins', jsonParser, async (req, res) => {
    const body = (req.body || {}) as {
      kind?: 'npm' | 'file' | 'mcp';
      spec?: string;
      filename?: string;
      code?: string;
      name?: string;
      mcpType?: 'local' | 'remote';
      url?: string;
      command?: string;
    };

    const kind = body.kind || 'npm';
    const { filePath, rawText, data } = readOpencodeConfig();
    const hadExistingFile = fs.existsSync(filePath);
    let createdFilePath: string | null = null;

    const rollback = () => {
      if (createdFilePath && fs.existsSync(createdFilePath)) {
        fs.rmSync(createdFilePath, { force: true });
      }
      if (hadExistingFile) {
        fs.writeFileSync(filePath, rawText, 'utf8');
      } else if (fs.existsSync(filePath)) {
        fs.rmSync(filePath, { force: true });
      }
    };

    try {
      if (kind === 'npm') {
        const spec = (body.spec || '').trim();
        if (!spec || /[\s"'<>]/.test(spec)) {
          res.status(400).json({ error: 'Nama paket plugin tidak valid.' });
          return;
        }
        const currentList = Array.isArray(data.plugin) ? [...data.plugin] : [];
        if (!currentList.includes(spec)) {
          currentList.push(spec);
        }
        data.plugin = currentList;
        writeOpencodeConfig(filePath, data);
      } else if (kind === 'file') {
        const rawFilename = path.basename((body.filename || 'custom-plugin.ts').trim()).replace(/[^a-zA-Z0-9._-]/g, '-');
        const finalName = /\.(ts|js|mjs)$/i.test(rawFilename) ? rawFilename : `${rawFilename}.ts`;
        const code = (body.code || '').trim();
        if (!code) {
          res.status(400).json({ error: 'Kode plugin wajib diisi.' });
          return;
        }
        fs.mkdirSync(OPENCODE_PLUGINS_DIR, { recursive: true });
        createdFilePath = path.join(OPENCODE_PLUGINS_DIR, finalName);
        fs.writeFileSync(createdFilePath, `${code}\n`, 'utf8');
      } else if (kind === 'mcp') {
        const serverName = sanitizeSkillSlug(body.name || '');
        if (!serverName) {
          res.status(400).json({ error: 'Nama MCP server wajib diisi.' });
          return;
        }
        const currentMcp =
          data.mcp && typeof data.mcp === 'object' && !Array.isArray(data.mcp)
            ? { ...(data.mcp as Record<string, unknown>) }
            : {};

        if (body.mcpType === 'remote') {
          const url = (body.url || '').trim();
          if (!/^https?:\/\//i.test(url)) {
            res.status(400).json({ error: 'URL MCP harus diawali http:// atau https://' });
            return;
          }
          currentMcp[serverName] = { type: 'remote', url, enabled: true };
        } else {
          const cmdParts = (body.command || '').trim().split(/\s+/).filter(Boolean);
          if (cmdParts.length === 0) {
            res.status(400).json({ error: 'Command MCP lokal wajib diisi (misal: npx -y @modelcontextprotocol/server-filesystem .)' });
            return;
          }
          currentMcp[serverName] = { type: 'local', command: cmdParts, enabled: true };
        }
        data.mcp = currentMcp;
        writeOpencodeConfig(filePath, data);
      }

      const restarted = await restartOpencodeEngine();
      if (!restarted) {
        rollback();
        await restartOpencodeEngine();
        res.status(400).json({
          error: 'Konfigurasi plugin ditolak OpenCode dan otomatis dikembalikan agar chat tetap aman.',
        });
        return;
      }

      res.json({ ok: true, restarted });
    } catch (err) {
      rollback();
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memasang plugin',
      });
    }
  });

  app.delete('/api/opencode-ext/plugins', jsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as { kind?: 'npm' | 'file' | 'mcp'; id?: string };
      const id = String(body.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'Missing plugin identifier' });
        return;
      }

      if (body.kind === 'file') {
        const safeName = path.basename(id);
        const target = path.resolve(OPENCODE_PLUGINS_DIR, safeName);
        if (target.startsWith(`${OPENCODE_PLUGINS_DIR}${path.sep}`) && fs.existsSync(target)) {
          fs.rmSync(target, { force: true });
        }
      } else if (body.kind === 'mcp') {
        const { filePath, data } = readOpencodeConfig();
        if (data.mcp && typeof data.mcp === 'object' && !Array.isArray(data.mcp)) {
          const nextMcp = { ...(data.mcp as Record<string, unknown>) };
          delete nextMcp[id];
          data.mcp = nextMcp;
          writeOpencodeConfig(filePath, data);
        }
      } else {
        const { filePath, data } = readOpencodeConfig();
        if (Array.isArray(data.plugin)) {
          data.plugin = data.plugin.filter((entry) => {
            const entryId = typeof entry === 'string' ? entry : Array.isArray(entry) ? String(entry[0]) : '';
            return entryId !== id;
          });
          writeOpencodeConfig(filePath, data);
        }
      }

      const restarted = await restartOpencodeEngine();
      res.json({ ok: true, restarted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus plugin',
      });
    }
  });

  app.get('/api/opencode-ext/agents', (_req, res) => {
    try {
      res.json({ agents: listHorusAgents() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list agents',
      });
    }
  });

  app.post('/api/opencode-ext/agents', jsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        name?: string;
        description?: string;
        prompt?: string;
        model?: string;
      };
      const slug = sanitizeAgentSlug(body.name || '');
      const description = (body.description || '').trim();
      const prompt = (body.prompt || '').trim();
      if (!slug) {
        res.status(400).json({ error: 'Nama agent wajib diisi (huruf kecil & tanda hubung).' });
        return;
      }
      if (!prompt) {
        res.status(400).json({ error: 'Instruksi agent wajib diisi.' });
        return;
      }
      const finalDesc = description || `Specialist agent for ${slug.replace(/-/g, ' ')}.`;
      fs.mkdirSync(OPENCODE_AGENTS_DIR, { recursive: true });
      const filePath = path.join(OPENCODE_AGENTS_DIR, `${slug}.md`);
      fs.writeFileSync(
        filePath,
        buildAgentMarkdown({
          description: finalDesc,
          mode: 'subagent',
          model: body.model,
          prompt,
        }),
        'utf8',
      );
      const restarted = await restartOpencodeEngine();
      res.json({ ok: true, restarted, name: slug });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan agent',
      });
    }
  });

  app.delete('/api/opencode-ext/agents/:name', async (req, res) => {
    try {
      const slug = sanitizeAgentSlug(req.params.name || '');
      if (!slug) {
        res.status(400).json({ error: 'Invalid agent name' });
        return;
      }
      const target = path.resolve(OPENCODE_AGENTS_DIR, `${slug}.md`);
      if (!target.startsWith(`${OPENCODE_AGENTS_DIR}${path.sep}`)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (fs.existsSync(target)) {
        fs.rmSync(target, { force: true });
      }
      const restarted = await restartOpencodeEngine();
      res.json({ ok: true, restarted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus agent',
      });
    }
  });

  app.post('/api/opencode-ext/agents/reset', async (_req, res) => {
    try {
      ensureHorusBuiltinAgents(true);
      const restarted = await restartOpencodeEngine();
      res.json({ ok: true, restarted, agents: listHorusAgents() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reset agents',
      });
    }
  });

  app.post('/api/opencode-ext/restart', async (_req, res) => {
    try {
      const restarted = await restartOpencodeEngine();
      res.json({ ok: restarted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to restart OpenCode',
      });
    }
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
        allowedHosts: true,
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
