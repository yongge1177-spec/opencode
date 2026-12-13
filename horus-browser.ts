// Screenshot & rekam halaman web memakai Chromium lewat DevTools Protocol (tanpa paket npm tambahan).
// Semua lalu lintas Chromium dipaksa lewat proxy lokal yang menolak alamat internal/privat.
import { spawn, type ChildProcess } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { isBlockedHostname, isBlockedIp } from './horus-web-tools.ts';

export type HostResolver = (hostname: string) => Promise<string>;

export interface CaptureOptions {
  url: string;
  kind: 'screenshot' | 'record';
  device?: 'mobile' | 'desktop';
  seconds?: number;
  outDir: string;
}

export interface CaptureResult {
  files: string[];
  title: string;
  finalUrl: string;
  details: {
    text: string;
    images: string[];
    videos: string[];
    fonts: string[];
    colors: string[];
    inlineSvgCount: number;
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const resolvePublicHost: HostResolver = async (hostname) => {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) throw new Error('Alamat lokal/internal diblokir.');
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0 || records.some((r) => isBlockedIp(r.address))) {
    throw new Error('Domain mengarah ke alamat internal, diblokir.');
  }
  return records[0].address;
};

export async function startFilterProxy(resolve: HostResolver) {
  const sockets = new Set<net.Socket>();
  const track = (s: net.Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
    s.on('error', () => s.destroy());
  };
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '');
      if (u.protocol !== 'http:') throw new Error('protocol');
      const ip = await resolve(u.hostname);
      const upstream = http.request(
        { host: ip, port: u.port || 80, method: req.method, path: u.pathname + u.search, headers: req.headers },
        (up) => {
          res.writeHead(up.statusCode || 502, up.headers);
          up.pipe(res);
        },
      );
      upstream.on('error', () => res.destroy());
      req.pipe(upstream);
    } catch {
      res.writeHead(403).end('Blocked');
    }
  });
  server.on('connection', track);
  server.on('connect', async (req, client: net.Socket, head: Buffer) => {
    try {
      const target = new URL(`http://${req.url}`);
      const ip = await resolve(target.hostname);
      const upstream = net.connect(Number(target.port || 80), ip, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      track(upstream);
      upstream.on('close', () => client.destroy());
      client.on('close', () => upstream.destroy());
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    port: (server.address() as net.AddressInfo).port,
    close: () => {
      for (const s of sockets) s.destroy();
      server.close();
    },
  };
}

function findChromium(): string {
  const candidates = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('Chromium belum terpasang di server.');
  return found;
}

function connectCdp(wsUrl: string) {
  const ws = new WebSocket(wsUrl);
  let nextId = 0;
  const pending = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  const waiters = new Map<string, () => void>();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p?.fail(new Error(msg.error.message));
      else p?.ok(msg.result);
    } else if (msg.method) {
      waiters.get(msg.method)?.();
    }
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) p.fail(new Error('Browser berhenti.'));
    pending.clear();
  });
  return {
    ready: new Promise<void>((ok, fail) => {
      ws.addEventListener('open', () => ok());
      ws.addEventListener('error', () => fail(new Error('Gagal terhubung ke browser.')));
    }),
    send(method: string, params: object = {}, sessionId?: string): Promise<any> {
      const id = ++nextId;
      return new Promise((ok, fail) => {
        pending.set(id, { ok, fail });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
      });
    },
    waitFor: (method: string) => new Promise<void>((ok) => waiters.set(method, ok)),
    close: () => ws.close(),
  };
}

const PAGE_DETAILS = `(() => {
  const abs = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
  const images = new Set(), videos = new Set(), fonts = new Set(), colors = new Map();
  document.querySelectorAll('img').forEach((i) => { const u = abs(i.currentSrc || i.src); if (u) images.add(u); });
  document.querySelectorAll('video, video source').forEach((v) => { const u = v.getAttribute('src'); if (u && abs(u)) videos.add(abs(u)); });
  Array.from(document.querySelectorAll('body, body *')).slice(0, 1500).forEach((el) => {
    const s = getComputedStyle(el);
    const bg = /url\\(["']?([^"')]+)["']?\\)/.exec(s.backgroundImage);
    if (bg && abs(bg[1])) images.add(abs(bg[1]));
    fonts.add(s.fontFamily.split(',')[0].replace(/["']/g, '').trim());
    for (const c of [s.color, s.backgroundColor]) if (c && c !== 'rgba(0, 0, 0, 0)') colors.set(c, (colors.get(c) || 0) + 1);
  });
  return {
    text: (document.body ? document.body.innerText : '').slice(0, 5000),
    images: Array.from(images).slice(0, 40),
    videos: Array.from(videos).slice(0, 10),
    fonts: Array.from(fonts).filter(Boolean).slice(0, 8),
    colors: Array.from(colors).sort((a, b) => b[1] - a[1]).slice(0, 10).map((c) => c[0]),
    inlineSvgCount: document.querySelectorAll('svg').length,
  };
})()`;

function runFfmpeg(args: string[]) {
  return new Promise<void>((ok, fail) => {
    const child = spawn('ffmpeg', args, { stdio: 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
    child.on('error', () => fail(new Error('FFmpeg belum terpasang di server.')));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) ok();
      else fail(new Error('Gagal menyusun video.'));
    });
  });
}

async function runCapture(opts: CaptureOptions, resolve: HostResolver): Promise<CaptureResult> {
  const target = new URL(opts.url.trim());
  if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('Hanya URL http/https.');
  await resolve(target.hostname);

  const executable = findChromium();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'horus-web-'));
  const proxy = await startFilterProxy(resolve);
  let chrome: ChildProcess | undefined;
  let cdp: ReturnType<typeof connectCdp> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  try {
    chrome = spawn(
      executable,
      [
        '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio',
        '--hide-scrollbars', '--no-first-run', '--disable-quic', '--disable-extensions',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        `--proxy-server=http://127.0.0.1:${proxy.port}`, '--proxy-bypass-list=<-loopback>',
        `--user-data-dir=${tmp}/profile`, '--remote-debugging-port=0', 'about:blank',
      ],
      // Sengaja tanpa env server: halaman asing tidak boleh bisa menjangkau API key
      { stdio: ['ignore', 'ignore', 'pipe'], env: { PATH: process.env.PATH || '', HOME: tmp } },
    );
    const child = chrome;
    watchdog = setTimeout(() => child.kill('SIGKILL'), 75000);
    const wsUrl = await new Promise<string>((ok, fail) => {
      let log = '';
      const timer = setTimeout(() => fail(new Error('Browser tidak mau menyala.')), 20000);
      child.on('error', (err) => fail(err));
      child.on('exit', () => fail(new Error('Browser berhenti saat dinyalakan.')));
      child.stderr?.on('data', (chunk) => {
        log = (log + chunk).slice(-4000);
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(log);
        if (m) {
          clearTimeout(timer);
          ok(m[1]);
        }
      });
    });

    cdp = connectCdp(wsUrl);
    await cdp.ready;
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method: string, params?: object) => cdp!.send(method, params, sessionId);
    const evaluate = async (expression: string) =>
      (await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;

    const mobile = opts.device !== 'desktop';
    const record = opts.kind === 'record';
    const width = mobile ? 390 : 1280;
    const height = mobile ? 844 : 800;
    await page('Page.enable');
    await page('Emulation.setDeviceMetricsOverride', {
      width, height, mobile, deviceScaleFactor: mobile ? (record ? 1.5 : 2) : 1,
    });
    await page('Emulation.setUserAgentOverride', {
      userAgent: mobile
        ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    });

    const loaded = cdp.waitFor('Page.loadEventFired');
    const nav = await page('Page.navigate', { url: target.href });
    if (nav.errorText) throw new Error(`Halaman tidak bisa dibuka (${nav.errorText}).`);
    await Promise.race([loaded, sleep(20000)]);
    await sleep(1500);

    // Gulir sekali supaya gambar lazy-load ikut termuat
    await evaluate(`(async () => {
      for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 8000); y += innerHeight) {
        scrollTo({ top: y, behavior: 'instant' });
        await new Promise((r) => setTimeout(r, 150));
      }
      scrollTo({ top: 0, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 400));
    })()`);

    const title = String((await evaluate('document.title')) || target.hostname);
    const finalUrl = String((await evaluate('location.href')) || target.href);
    // Redirect ke alamat internal hanya menghasilkan halaman tolakan proxy: laporkan sebagai gagal
    await resolve(new URL(finalUrl).hostname);
    const details = (await evaluate(PAGE_DETAILS)) as CaptureResult['details'];

    fs.mkdirSync(opts.outDir, { recursive: true });
    const slug = target.hostname.replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').slice(0, 40);
    const base = `${slug}-${mobile ? 'hp' : 'desktop'}-${Date.now()}`;
    const shot = async (file: string, params: object) => {
      const { data } = await page('Page.captureScreenshot', { format: 'jpeg', quality: 80, ...params });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    };

    if (!record) {
      const full = Number(await evaluate('document.documentElement.scrollHeight')) || height;
      const clipHeight = Math.min(Math.max(full, height), mobile ? 4000 : 6000);
      await shot(path.join(opts.outDir, `${base}.jpg`), {
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height: clipHeight, scale: 1 },
      });
      await shot(path.join(opts.outDir, `${base}-view.jpg`), {});
      return { files: [`${base}.jpg`, `${base}-view.jpg`], title, finalUrl, details };
    }

    const seconds = Math.min(Math.max(Number(opts.seconds) || 8, 3), 20);
    const frames: Array<{ file: string; at: number }> = [];
    const start = Date.now();
    while (Date.now() - start < seconds * 1000 && frames.length < 400) {
      const at = (Date.now() - start) / 1000;
      // Diam sebentar di awal (animasi pembuka), lalu gulir halus ke bawah
      const t = Math.min(Math.max((at / seconds - 0.15) / 0.75, 0), 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      await evaluate(`scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) * ${eased}, behavior: 'instant' })`);
      const file = path.join(tmp, `f${frames.length}.jpg`);
      await shot(file, {});
      frames.push({ file, at });
      await sleep(30);
    }
    const list = frames
      .map((f, i) => `file '${f.file}'\nduration ${Math.max((frames[i + 1]?.at ?? seconds) - f.at, 0.03).toFixed(3)}`)
      .concat(`file '${frames[frames.length - 1].file}'`)
      .join('\n');
    fs.writeFileSync(path.join(tmp, 'list.txt'), list);
    await runFfmpeg([
      '-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'),
      '-vf', 'fps=20,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-preset', 'veryfast', '-crf', '28', '-movflags', '+faststart', '-t', String(seconds),
      path.join(opts.outDir, `${base}.mp4`),
    ]);
    return { files: [`${base}.mp4`], title, finalUrl, details };
  } finally {
    if (watchdog) clearTimeout(watchdog);
    cdp?.close();
    if (chrome && chrome.exitCode === null) {
      const exited = new Promise((r) => chrome!.once('exit', r));
      chrome.kill('SIGKILL');
      await Promise.race([exited, sleep(2000)]);
    }
    proxy.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}

// Satu browser dalam satu waktu supaya RAM server tidak jebol
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

export function captureWeb(opts: CaptureOptions, resolve: HostResolver = resolvePublicHost): Promise<CaptureResult> {
  if (waiting >= 3) return Promise.reject(new Error('Browser sedang sibuk, coba sebentar lagi.'));
  waiting += 1;
  const job = queue.then(() => runCapture(opts, resolve));
  queue = job.catch(() => {}).finally(() => (waiting -= 1));
  return job;
}
