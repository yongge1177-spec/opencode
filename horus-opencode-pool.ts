import { spawn, type ChildProcess } from 'node:child_process';
import { agyProviderConfig } from './horus-agy.ts';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface OpencodeSlotProfile {
  id: number;
  slug: string;
  name: string;
  role: string;
  preferredPort: number;
}

export type OpencodeSlotPhase = 'standby' | 'downloading' | 'booting' | 'ready' | 'retrying';
export type OpencodeTunnelMode = 'auto' | 'custom' | 'off';
export type OpencodeTunnelStatus = 'connected' | 'starting' | 'offline' | 'error';

export interface OpencodeSlotState extends OpencodeSlotProfile {
  rootDir: string;
  xdgDataHome: string;
  xdgStateHome: string;
  xdgConfigHome: string;
  port: number;
  proc: ChildProcess | null;
  isStarting: boolean;
  upstreamReady: boolean;
  warmedUp: boolean;
  phase: OpencodeSlotPhase;
  lastError: string | null;
  consecutiveFailures: number;
  startedAt: number | null;
  lastUsedAt: number;
  tunnelProc: ChildProcess | null;
  tunnelStarting: boolean;
  tunnelDesired: boolean;
  tunnelMode: OpencodeTunnelMode;
  tunnelUrl: string | null;
  customTunnelUrl: string | null;
  tunnelStatus: OpencodeTunnelStatus;
  tunnelLatencyMs: number | null;
  tunnelError: string | null;
  tunnelMetricsPort: number | null;
  tunnelCreatedAt: number | null;
  lastTunnelPingAt: number | null;
  tunnelConsecutivePingFailures: number;
}

export interface OpencodeSlotSummary {
  id: number;
  slug: string;
  name: string;
  role: string;
  port: number;
  status: 'ready' | 'starting' | 'standby';
  phase: OpencodeSlotPhase;
  error: string | null;
  pid: number | null;
  installed: boolean;
  dbExists: boolean;
  dbSizeBytes: number;
  dataDir: string;
  lastUsedAt: number;
  uptimeMs: number;
  tunnelMode: OpencodeTunnelMode;
  tunnelUrl: string | null;
  customTunnelUrl: string | null;
  tunnelStatus: OpencodeTunnelStatus;
  tunnelLatencyMs: number | null;
  tunnelError: string | null;
  lastTunnelPingAt: number | null;
  tunnelKeepAliveActive: boolean;
}

export interface OpencodePoolSummary {
  totalSlots: number;
  installedCount: number;
  activeRunningCount: number;
  activeTunnelCount: number;
  keepAliveIntervalSec: number;
  maxHotSlots: number;
  freeMemMb: number;
  totalMemMb: number;
  slots: OpencodeSlotSummary[];
}

export const OPENCODE_POOL_SIZE = 10;

const SLOT_DEFINITIONS: Array<{ name: string; role: string }> = [
  { name: 'OpenCode 01 · Core', role: 'Engine utama untuk coding umum, web app & chat' },
  { name: 'OpenCode 02 · Frontend', role: 'Khusus antarmuka UI/UX, React & layout Tailwind' },
  { name: 'OpenCode 03 · Backend', role: 'Khusus server Node.js, REST API & database' },
  { name: 'OpenCode 04 · Mobile', role: 'Khusus workflow Acode Android & mobile web' },
  { name: 'OpenCode 05 · Auditor', role: 'Debugging, code review & audit performa' },
  { name: 'OpenCode 06 · Rapid', role: 'Prototyping cepat & eksperimen komponen' },
  { name: 'OpenCode 07 · Fullstack', role: 'Arsitektur aplikasi end-to-end terpadu' },
  { name: 'OpenCode 08 · Security', role: 'Autentikasi, validasi & hardening sistem' },
  { name: 'OpenCode 09 · CLI & Build', role: 'Skrip otomasi, tooling & pipeline build' },
  { name: 'OpenCode 10 · Sandbox', role: 'Ruang uji coba terisolasi untuk tugas bebas' },
];

function resolvePoolRoot(): string {
  const preferred = path.join(os.homedir(), '.cache', 'horus-opencode-pool');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'horus-opencode-pool');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function resolveCloudflaredCacheDir(): string {
  const preferred = path.join(os.homedir(), '.cache', 'horus-cloudflared');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'horus-cloudflared');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function resolveCloudflaredDownloadUrl(): string {
  const arch = os.arch();
  if (arch === 'arm64') {
    return 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64';
  }
  return 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
}

function downloadFileWithRedirects(url: string, destPath: string, redirectsLeft = 6): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { timeout: 60000 }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error('Too many redirects downloading cloudflared'));
          return;
        }
        const nextUrl = new URL(res.headers.location, url).toString();
        void downloadFileWithRedirects(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (!res.statusCode || res.statusCode >= 400) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode || 500} downloading cloudflared`));
        return;
      }
      const tmpPath = `${destPath}.tmp-${process.pid}`;
      const out = fs.createWriteStream(tmpPath);
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => {
          fs.chmodSync(tmpPath, 0o755);
          fs.renameSync(tmpPath, destPath);
          resolve();
        });
      });
      out.on('error', (err) => {
        try {
          fs.rmSync(tmpPath, { force: true });
        } catch {
          // ignore
        }
        reject(err);
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Timeout downloading cloudflared'));
    });
  });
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

async function findAvailablePort(preferredPort: number, host: string, avoidPorts: Set<number>): Promise<number> {
  if (!avoidPorts.has(preferredPort)) {
    try {
      return await tryBindPort(preferredPort, host);
    } catch {
      // fall through to random free port
    }
  }
  return await tryBindPort(0, host);
}

const publicDnsResolver = (() => {
  const resolver = new dns.Resolver();
  try {
    resolver.setServers(['1.1.1.1', '8.8.8.8']);
  } catch {
    // fallback to default if custom servers unsupported
  }
  return resolver;
})();

function resolvePublicHostname(hostname: string): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 3000);
    publicDnsResolver.resolve4(hostname, (err, addresses) => {
      clearTimeout(timer);
      resolve(!err && Array.isArray(addresses) && addresses.length > 0);
    });
  });
}

function safeSymlinkOrCopy(src: string, dest: string, isDir: boolean): void {
  if (!fs.existsSync(src)) return;
  try {
    const stat = fs.lstatSync(dest);
    if (stat.isSymbolicLink() || stat.isFile() || stat.isDirectory()) {
      return;
    }
  } catch {
    // dest does not exist yet
  }
  try {
    fs.symlinkSync(src, dest, isDir ? 'dir' : 'file');
  } catch {
    if (!isDir) {
      try {
        fs.copyFileSync(src, dest);
      } catch {
        // ignore copy error
      }
    }
  }
}

export class OpencodePoolManager {
  private readonly host: string;
  private readonly basePort: number;
  private readonly workspaceRoot: string;
  private readonly serverPort: number;
  private readonly poolRoot: string;
  private readonly tunnelConfigFile: string;
  private readonly ensureBinFn: () => Promise<string>;
  private readonly syncPrimaryToolsFn: () => void;
  private readonly slots = new Map<number, OpencodeSlotState>();
  private readonly maxHotSlots: number;
  private ensureCloudflaredPromise: Promise<string> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private keepaliveInFlight = false;
  private keepaliveIntervalMs = 20_000;
  private isShuttingDown = false;

  constructor(opts: {
    host: string;
    basePort: number;
    workspaceRoot: string;
    serverPort: number;
    ensureOpencodeBin: () => Promise<string>;
    syncPrimaryTools: () => void;
  }) {
    this.host = opts.host;
    this.basePort = opts.basePort;
    this.workspaceRoot = opts.workspaceRoot;
    this.serverPort = opts.serverPort;
    this.ensureBinFn = opts.ensureOpencodeBin;
    this.syncPrimaryToolsFn = opts.syncPrimaryTools;
    this.poolRoot = resolvePoolRoot();
    this.tunnelConfigFile = path.join(this.workspaceRoot, '.horus-slot-tunnels.json');

    const totalMemGb = os.totalmem() / 1024 ** 3;
    this.maxHotSlots = totalMemGb >= 8 ? 6 : 3;

    const homeDir = os.homedir();
    const defaultDataHome = process.env.XDG_DATA_HOME || path.join(homeDir, '.local', 'share');
    const defaultStateHome = process.env.XDG_STATE_HOME || path.join(homeDir, '.local', 'state');
    const defaultConfigHome = process.env.XDG_CONFIG_HOME || path.join(homeDir, '.config');

    const savedCustomTunnels = this.loadSavedCustomTunnels();

    for (let i = 1; i <= OPENCODE_POOL_SIZE; i += 1) {
      const def = SLOT_DEFINITIONS[i - 1];
      const slug = `opencode-${String(i).padStart(2, '0')}`;
      const slotDir = path.join(this.poolRoot, `slot-${String(i).padStart(2, '0')}`);

      const xdgDataHome = i === 1 ? defaultDataHome : path.join(slotDir, 'data');
      const xdgStateHome = i === 1 ? defaultStateHome : path.join(slotDir, 'state');
      const xdgConfigHome = i === 1 ? defaultConfigHome : path.join(slotDir, 'config');
      const customUrl = savedCustomTunnels.get(i) || null;

      this.slots.set(i, {
        id: i,
        slug,
        name: def.name,
        role: def.role,
        preferredPort: this.basePort + (i - 1),
        rootDir: slotDir,
        xdgDataHome,
        xdgStateHome,
        xdgConfigHome,
        port: this.basePort + (i - 1),
        proc: null,
        isStarting: false,
        upstreamReady: false,
        warmedUp: false,
        phase: customUrl ? 'ready' : 'standby',
        lastError: null,
        consecutiveFailures: 0,
        startedAt: null,
        lastUsedAt: i === 1 ? Date.now() : 0,
        tunnelProc: null,
        tunnelStarting: false,
        tunnelDesired: Boolean(customUrl) || i === 1,
        tunnelMode: customUrl ? 'custom' : 'off',
        tunnelUrl: customUrl,
        customTunnelUrl: customUrl,
        tunnelStatus: customUrl ? 'connected' : 'offline',
        tunnelLatencyMs: null,
        tunnelError: null,
        tunnelMetricsPort: null,
        tunnelCreatedAt: null,
        lastTunnelPingAt: null,
        tunnelConsecutivePingFailures: 0,
      });
    }
  }

  private loadSavedCustomTunnels(): Map<number, string> {
    const result = new Map<number, string>();
    try {
      if (fs.existsSync(this.tunnelConfigFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.tunnelConfigFile, 'utf8')) as Record<string, unknown>;
        for (const [k, v] of Object.entries(parsed)) {
          const slotId = Number(k);
          if (slotId >= 1 && slotId <= OPENCODE_POOL_SIZE && typeof v === 'string' && v.trim()) {
            result.set(slotId, v.trim().replace(/\/+$/, ''));
          }
        }
      }
    } catch {
      // ignore invalid tunnel config
    }
    return result;
  }

  private saveCustomTunnels(): void {
    try {
      const obj: Record<string, string> = {};
      for (const slot of this.slots.values()) {
        if (slot.customTunnelUrl) {
          obj[String(slot.id)] = slot.customTunnelUrl;
        }
      }
      fs.mkdirSync(path.dirname(this.tunnelConfigFile), { recursive: true });
      fs.writeFileSync(this.tunnelConfigFile, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
    } catch (err) {
      console.warn('[opencode-pool] Failed to persist slot tunnels:', err);
    }
  }

  public normalizeSlotId(raw: unknown): number {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return 1;
    const rounded = Math.trunc(parsed);
    if (rounded < 1 || rounded > OPENCODE_POOL_SIZE) return 1;
    return rounded;
  }

  public getSlot(slotId: number): OpencodeSlotState {
    return this.slots.get(this.normalizeSlotId(slotId))!;
  }

  public touchSlot(slotId: number): void {
    const slot = this.getSlot(slotId);
    slot.lastUsedAt = Date.now();
  }

  public async ensureCloudflaredBin(): Promise<string> {
    const systemCandidates = ['/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];
    for (const candidate of systemCandidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
    const cacheDir = resolveCloudflaredCacheDir();
    const cachedBin = path.join(cacheDir, 'cloudflared');
    if (fs.existsSync(cachedBin)) {
      return cachedBin;
    }
    if (!this.ensureCloudflaredPromise) {
      this.ensureCloudflaredPromise = (async () => {
        const url = resolveCloudflaredDownloadUrl();
        console.log(`[opencode-pool] Downloading cloudflared from ${url}`);
        await downloadFileWithRedirects(url, cachedBin);
        return cachedBin;
      })().finally(() => {
        this.ensureCloudflaredPromise = null;
      });
    }
    return this.ensureCloudflaredPromise;
  }

  public provisionAllSlots(): void {
    this.syncPrimaryToolsFn();
    const homeDir = os.homedir();
    const primaryConfigOpencode = path.join(homeDir, '.config', 'opencode');
    const primaryDataOpencode = path.join(homeDir, '.local', 'share', 'opencode');
    const primaryAuthFile = path.join(primaryDataOpencode, 'auth.json');

    for (const slot of this.slots.values()) {
      try {
        fs.mkdirSync(slot.rootDir, { recursive: true });
        fs.mkdirSync(path.join(slot.xdgDataHome, 'opencode'), { recursive: true });
        fs.mkdirSync(path.join(slot.xdgStateHome, 'opencode'), { recursive: true });
        fs.mkdirSync(path.join(slot.xdgConfigHome, 'opencode'), { recursive: true });

        if (slot.id > 1) {
          const slotConfigOpencode = path.join(slot.xdgConfigHome, 'opencode');
          safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'opencode.jsonc'), path.join(slotConfigOpencode, 'opencode.jsonc'), false);
          safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'plugins'), path.join(slotConfigOpencode, 'plugins'), true);
          safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'agents'), path.join(slotConfigOpencode, 'agents'), true);
          safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'horus-plugins.json'), path.join(slotConfigOpencode, 'horus-plugins.json'), false);
          if (fs.existsSync(path.join(primaryConfigOpencode, 'node_modules', '@opencode-ai', 'plugin', 'package.json'))) {
            safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'package.json'), path.join(slotConfigOpencode, 'package.json'), false);
            safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'package-lock.json'), path.join(slotConfigOpencode, 'package-lock.json'), false);
            safeSymlinkOrCopy(path.join(primaryConfigOpencode, 'node_modules'), path.join(slotConfigOpencode, 'node_modules'), true);
          }

          const slotDataOpencode = path.join(slot.xdgDataHome, 'opencode');
          if (fs.existsSync(primaryAuthFile)) {
            safeSymlinkOrCopy(primaryAuthFile, path.join(slotDataOpencode, 'auth.json'), false);
          }
        }

        const manifestPath = path.join(slot.rootDir, 'slot-manifest.json');
        if (!fs.existsSync(manifestPath)) {
          fs.writeFileSync(
            manifestPath,
            JSON.stringify(
              {
                id: slot.id,
                slug: slot.slug,
                name: slot.name,
                role: slot.role,
                preferredPort: slot.preferredPort,
                provisionedAt: new Date().toISOString(),
              },
              null,
              2,
            ) + '\n',
            'utf8',
          );
        }
      } catch (err) {
        console.warn(`[opencode-pool] Failed to provision ${slot.slug}:`, err);
      }
    }
  }

  private getUpstreamAuthHeader(): string | undefined {
    const password = process.env.OPENCODE_SERVER_PASSWORD;
    if (!password) return undefined;
    const username = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
    return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
  }

  private warmUpWorkspace(slot: OpencodeSlotState): void {
    if (slot.warmedUp || !slot.proc || slot.proc.exitCode !== null) return;
    slot.warmedUp = true;
    const headers: http.OutgoingHttpHeaders = {};
    const auth = this.getUpstreamAuthHeader();
    if (auth) headers.authorization = auth;

    const req = http.get(
      {
        host: this.host,
        port: slot.port,
        path: `/config?directory=${encodeURIComponent(this.workspaceRoot)}`,
        headers,
        timeout: 15000,
      },
      (res) => {
        res.resume();
      },
    );
    req.on('error', () => {
      slot.warmedUp = false;
    });
    req.on('timeout', () => {
      req.destroy();
    });
  }

  public async checkCustomTunnelHealth(slotId: number): Promise<boolean> {
    const slot = this.getSlot(slotId);
    if (!slot.customTunnelUrl) return false;
    const started = Date.now();
    try {
      const clean = slot.customTunnelUrl.replace(/\/+$/, '');
      const res = await fetch(`${clean}/global/health`, {
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(5500),
      });
      const latency = Math.max(1, Date.now() - started);
      if (!res.ok) {
        slot.tunnelStatus = 'error';
        slot.tunnelLatencyMs = latency;
        slot.tunnelError = `Tunnel merespons HTTP ${res.status}`;
        slot.upstreamReady = false;
        return false;
      }
      slot.tunnelStatus = 'connected';
      slot.tunnelLatencyMs = latency;
      slot.tunnelError = null;
      slot.lastTunnelPingAt = Date.now();
      slot.tunnelConsecutivePingFailures = 0;
      slot.upstreamReady = true;
      slot.phase = 'ready';
      slot.lastError = null;
      return true;
    } catch (err) {
      slot.tunnelStatus = 'error';
      slot.tunnelError = err instanceof Error ? err.message : 'Gagal menjangkau link Cloudflare Tunnel';
      slot.upstreamReady = false;
      return false;
    }
  }

  public checkSlotHealth(slotId: number): Promise<boolean> {
    const slot = this.getSlot(slotId);
    if (slot.customTunnelUrl) {
      return this.checkCustomTunnelHealth(slotId);
    }
    if (!slot.proc || slot.proc.exitCode !== null) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      const headers: http.OutgoingHttpHeaders = {};
      const auth = this.getUpstreamAuthHeader();
      if (auth) headers.authorization = auth;

      const req = http.get(
        {
          host: this.host,
          port: slot.port,
          path: '/global/health',
          headers,
          timeout: 600,
        },
        (res) => {
          res.resume();
          const ok = res.statusCode !== undefined && res.statusCode < 500;
          if (ok) {
            slot.consecutiveFailures = 0;
            slot.upstreamReady = true;
            slot.phase = 'ready';
            slot.lastError = null;
            this.warmUpWorkspace(slot);
          }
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

  private getActiveRunningSlots(): OpencodeSlotState[] {
    return Array.from(this.slots.values()).filter(
      (s) => s.proc !== null && s.proc.exitCode === null && !s.proc.killed,
    );
  }

  private slotHasBusySessions(slot: OpencodeSlotState): Promise<boolean> {
    if (!slot.proc || slot.proc.exitCode !== null || slot.proc.killed) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      const headers: http.OutgoingHttpHeaders = {};
      const auth = this.getUpstreamAuthHeader();
      if (auth) headers.authorization = auth;
      const req = http.get(
        {
          host: this.host,
          port: slot.port,
          path: '/session/status',
          headers,
          timeout: 550,
        },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            try {
              const map = JSON.parse(raw) as Record<string, { type?: string }>;
              const anyBusy = Object.values(map || {}).some((st) => st?.type && st.type !== 'idle');
              resolve(anyBusy);
            } catch {
              resolve(false);
            }
          });
        },
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
  }

  private async evictIfNeeded(targetSlotId: number): Promise<void> {
    const running = this.getActiveRunningSlots().filter((s) => s.id !== targetSlotId);
    const freeMemMb = os.freemem() / (1024 * 1024);

    if (running.length + 1 <= this.maxHotSlots && freeMemMb >= 520) {
      return;
    }

    const candidates = running
      .slice()
      .filter((s) => s.id !== 1 && s.id !== targetSlotId)
      .sort((a, b) => {
        // Keep slots with active desired tunnels alive over plain local slots when possible
        if (a.tunnelDesired !== b.tunnelDesired) {
          return a.tunnelDesired ? 1 : -1;
        }
        return a.lastUsedAt - b.lastUsedAt;
      });
    while (
      candidates.length > 0 &&
      (this.getActiveRunningSlots().filter((s) => s.id !== targetSlotId).length + 1 > this.maxHotSlots ||
        os.freemem() / (1024 * 1024) < 520)
    ) {
      const victim = candidates.shift();
      if (!victim) break;
      if (await this.slotHasBusySessions(victim)) {
        continue;
      }
      console.log(`[opencode-pool] Evicting idle ${victim.slug} (freeMem=${Math.round(os.freemem() / 1024 / 1024)}MB)`);
      await this.stopSlot(victim.id);
    }
  }

  public async startSlot(slotId: number): Promise<void> {
    const slot = this.getSlot(slotId);
    if (slot.customTunnelUrl) {
      await this.checkCustomTunnelHealth(slotId);
      return;
    }
    if (this.isShuttingDown || slot.isStarting) return;
    if (slot.proc && slot.proc.exitCode === null && !slot.proc.killed) {
      return;
    }

    slot.isStarting = true;
    slot.phase = 'downloading';
    slot.lastError = null;
    slot.lastUsedAt = Date.now();

    try {
      this.provisionAllSlots();
      await this.evictIfNeeded(slot.id);
      if (this.isShuttingDown) return;

      const usedPorts = new Set(
        this.getActiveRunningSlots()
          .filter((s) => s.id !== slot.id)
          .map((s) => s.port),
      );
      slot.port = await findAvailablePort(slot.preferredPort, this.host, usedPorts);

      const bin = await this.ensureBinFn();
      if (this.isShuttingDown) return;

      slot.phase = 'booting';
      const args = ['serve', '--port', String(slot.port), '--hostname', this.host];
      if (process.env.APP_URL) {
        args.push('--cors', process.env.APP_URL);
      }

      const startedAt = Date.now();
      slot.startedAt = startedAt;
      console.log(`[opencode-pool] Starting ${slot.slug} on port ${slot.port}`);

      const child = spawn(bin, args, {
        cwd: this.workspaceRoot,
        env: {
          ...process.env,
          XDG_DATA_HOME: slot.xdgDataHome,
          XDG_STATE_HOME: slot.xdgStateHome,
          XDG_CONFIG_HOME: slot.xdgConfigHome,
          OPENCODE_ENABLE_EXA: '1',
          OPENCODE_CONFIG_CONTENT: agyProviderConfig(this.serverPort),
          HORUS_API_BASE: `http://127.0.0.1:${this.serverPort}`,
        },
        stdio: 'inherit',
      });

      slot.proc = child;
      slot.warmedUp = false;

      // Poll health quickly so workspace instance bootstraps & auto-tunnel starts immediately
      void (async () => {
        for (let i = 0; i < 40; i += 1) {
          if (this.isShuttingDown || slot.proc !== child || child.exitCode !== null) break;
          if (await this.checkSlotHealth(slot.id)) {
            if (!slot.customTunnelUrl && !slot.tunnelProc && !slot.tunnelStarting) {
              void this.startSlotTunnel(slot.id, false);
            }
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      })();

      child.on('exit', (code, signal) => {
        console.log(`[opencode-pool] ${slot.slug} exited (code=${code}, signal=${signal})`);
        if (slot.proc === child) {
          slot.proc = null;
        }
        slot.upstreamReady = false;
        slot.warmedUp = false;
        slot.startedAt = null;
        const wasManualStop = slot.phase === 'standby';
        if (!this.isShuttingDown && !wasManualStop) {
          slot.phase = 'retrying';
          const uptimeMs = Date.now() - startedAt;
          slot.consecutiveFailures = uptimeMs < 5000 ? Math.min(slot.consecutiveFailures + 1, 5) : 0;
          if (slot.id === 1) {
            const delayMs = 1500 * Math.pow(2, slot.consecutiveFailures);
            setTimeout(() => {
              void this.startSlot(1);
            }, delayMs);
          } else {
            slot.phase = 'standby';
          }
        } else {
          slot.phase = 'standby';
        }
      });

      child.on('error', (err) => {
        slot.lastError = err instanceof Error ? err.message : String(err);
        console.error(`[opencode-pool] Failed to start ${slot.slug}:`, err);
      });
    } catch (err) {
      slot.lastError = err instanceof Error ? err.message : String(err);
      slot.phase = slot.id === 1 ? 'retrying' : 'standby';
      slot.consecutiveFailures = Math.min(slot.consecutiveFailures + 1, 5);
      console.error(`[opencode-pool] Startup failed for ${slot.slug}: ${slot.lastError}`);
      if (!this.isShuttingDown && slot.id === 1) {
        const delayMs = 2000 * Math.pow(2, slot.consecutiveFailures);
        setTimeout(() => {
          void this.startSlot(1);
        }, delayMs);
      }
    } finally {
      slot.isStarting = false;
    }
  }

  public async stopSlotTunnel(slotId: number, clearDesired = true): Promise<void> {
    const slot = this.getSlot(slotId);
    if (clearDesired) {
      slot.tunnelDesired = false;
    }
    slot.tunnelStarting = false;
    slot.tunnelMetricsPort = null;
    const proc = slot.tunnelProc;
    slot.tunnelProc = null;
    if (!slot.customTunnelUrl) {
      slot.tunnelUrl = null;
      slot.tunnelMode = 'off';
      slot.tunnelStatus = 'offline';
      slot.tunnelLatencyMs = null;
      slot.tunnelCreatedAt = null;
      slot.lastTunnelPingAt = null;
      slot.tunnelConsecutivePingFailures = 0;
    }
    if (!proc || proc.exitCode !== null || proc.killed) return;

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      proc.once('exit', done);
      proc.kill('SIGTERM');
      setTimeout(() => {
        if (proc.exitCode === null) proc.kill('SIGKILL');
        done();
      }, 1500).unref();
    });
  }

  private async checkCloudflaredLocalReady(metricsPort: number | null): Promise<boolean> {
    if (!metricsPort) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${metricsPort}/ready`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { status?: number; readyConnections?: number };
      return data.status === 200 && Number(data.readyConnections || 0) >= 1;
    } catch {
      return false;
    }
  }

  public async pingActiveTunnel(slotId: number): Promise<boolean> {
    const slot = this.getSlot(slotId);
    if (slot.customTunnelUrl) {
      return this.checkCustomTunnelHealth(slotId);
    }
    if (!slot.tunnelUrl || slot.tunnelMode !== 'auto') {
      return false;
    }
    if (!slot.tunnelProc || slot.tunnelProc.exitCode !== null) {
      return false;
    }

    const edgeConnected = await this.checkCloudflaredLocalReady(slot.tunnelMetricsPort);
    const ageMs = slot.tunnelCreatedAt ? Date.now() - slot.tunnelCreatedAt : 999_999;

    // Check public DNS via 1.1.1.1/8.8.8.8 first so we don't poison local resolver cache with NXDOMAIN
    let hostname = '';
    try {
      hostname = new URL(slot.tunnelUrl).hostname;
    } catch {
      return edgeConnected;
    }

    const dnsResolved = hostname ? await resolvePublicHostname(hostname) : false;
    if (!dnsResolved) {
      // cloudflared edge link is alive even while trycloudflare DNS is propagating or rate-limited
      if (edgeConnected) {
        slot.tunnelStatus = 'connected';
        slot.tunnelError = null;
        slot.lastTunnelPingAt = Date.now();
        slot.tunnelConsecutivePingFailures = 0;
        return true;
      }
      if (ageMs > 25_000) {
        slot.tunnelConsecutivePingFailures += 1;
        if (slot.tunnelConsecutivePingFailures >= 3 && slot.tunnelDesired && !slot.tunnelStarting) {
          console.log(`[opencode-pool] ${slot.slug} tunnel edge offline, reconnecting...`);
          slot.tunnelConsecutivePingFailures = 0;
          void this.startSlotTunnel(slot.id, false);
        }
      }
      return false;
    }

    const started = Date.now();
    try {
      const res = await fetch(`${slot.tunnelUrl.replace(/\/+$/, '')}/global/health`, {
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
          'User-Agent': 'Horus-Tunnel-Keepalive/1.0',
        },
        signal: AbortSignal.timeout(7000),
      });
      const latency = Math.max(1, Date.now() - started);
      if (res.status < 500) {
        slot.tunnelStatus = 'connected';
        slot.tunnelLatencyMs = latency;
        slot.tunnelError = null;
        slot.lastTunnelPingAt = Date.now();
        slot.tunnelConsecutivePingFailures = 0;
        return true;
      }
      if (edgeConnected && res.status === 530) {
        // Transient 530 during quick-tunnel edge routing warmup
        slot.tunnelLatencyMs = latency;
        slot.tunnelError = null;
        slot.lastTunnelPingAt = Date.now();
        return true;
      }
      slot.tunnelConsecutivePingFailures += 1;
      slot.tunnelLatencyMs = latency;
      slot.tunnelError = `Keepalive tunnel merespons HTTP ${res.status}`;
    } catch (err) {
      if (edgeConnected) {
        // Local cloudflared tunnel is connected; avoid false failure churn from transient container fetch errors
        slot.tunnelStatus = 'connected';
        slot.tunnelError = null;
        slot.lastTunnelPingAt = Date.now();
        return true;
      }
      slot.tunnelConsecutivePingFailures += 1;
      slot.tunnelError = err instanceof Error ? err.message : 'Keepalive ping timeout';
    }

    if (ageMs > 30_000 && slot.tunnelConsecutivePingFailures >= 3 && slot.tunnelDesired && !slot.tunnelStarting) {
      console.log(`[opencode-pool] ${slot.slug} tunnel reconnecting (${slot.tunnelError})`);
      slot.tunnelConsecutivePingFailures = 0;
      void this.startSlotTunnel(slot.id, false);
    }
    return false;
  }

  public async runKeepaliveCycle(): Promise<void> {
    if (this.isShuttingDown || this.keepaliveInFlight) return;
    this.keepaliveInFlight = true;
    try {
      // Keep Slot 1 (Core & Local Model) always warm & running for published URLs
      const slot1 = this.getSlot(1);
      if ((!slot1.proc || slot1.proc.exitCode !== null || slot1.proc.killed) && !slot1.isStarting) {
        void this.startSlot(1).catch(() => {});
      }

      const pingTasks: Array<Promise<unknown>> = [];
      const recoverIds: number[] = [];
      for (const slot of this.slots.values()) {
        if (slot.customTunnelUrl) {
          pingTasks.push(this.checkCustomTunnelHealth(slot.id));
          continue;
        }
        if (slot.tunnelProc && slot.tunnelProc.exitCode === null && slot.tunnelUrl) {
          pingTasks.push(this.pingActiveTunnel(slot.id));
          continue;
        }
        // Recover auto tunnel if desired and local slot is alive (or slot 1 core)
        if (slot.tunnelDesired && !slot.tunnelStarting && !slot.customTunnelUrl) {
          const localAlive = Boolean(slot.proc && slot.proc.exitCode === null && !slot.proc.killed);
          if (localAlive || slot.id === 1) {
            recoverIds.push(slot.id);
          }
        }
      }
      await Promise.allSettled(pingTasks);
      for (let i = 0; i < recoverIds.length; i += 1) {
        if (this.isShuttingDown) break;
        await this.startSlotTunnel(recoverIds[i], false);
        if (i < recoverIds.length - 1) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    } finally {
      this.keepaliveInFlight = false;
    }
  }

  public startTunnelKeepaliveLoop(intervalMs = 20_000): void {
    this.keepaliveIntervalMs = Math.max(10_000, intervalMs);
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
    }
    this.keepaliveTimer = setInterval(() => {
      void this.runKeepaliveCycle();
    }, this.keepaliveIntervalMs);
    this.keepaliveTimer.unref();
  }

  public async startSlotTunnel(slotId: number, refresh = false): Promise<string | null> {
    const slot = this.getSlot(slotId);
    if (this.isShuttingDown) return null;

    slot.tunnelDesired = true;

    if (slot.customTunnelUrl && !refresh) {
      await this.checkCustomTunnelHealth(slotId);
      return slot.customTunnelUrl;
    }

    if (refresh) {
      slot.customTunnelUrl = null;
      this.saveCustomTunnels();
      await this.stopSlotTunnel(slotId, false);
    }

    if (slot.tunnelProc && slot.tunnelProc.exitCode === null && slot.tunnelUrl && slot.tunnelStatus === 'connected') {
      return slot.tunnelUrl;
    }
    if (slot.tunnelStarting) {
      const waitDeadline = Date.now() + 15000;
      while (slot.tunnelStarting && Date.now() < waitDeadline) {
        await new Promise((r) => setTimeout(r, 250));
      }
      return slot.tunnelUrl;
    }

    slot.tunnelStarting = true;
    slot.tunnelStatus = 'starting';
    slot.tunnelMode = 'auto';
    slot.tunnelError = null;

    try {
      const ready = await this.ensureSlotReady(slot.id, 25000);
      if (!ready || this.isShuttingDown) {
        slot.tunnelStatus = 'error';
        slot.tunnelError = 'Engine OpenCode belum siap untuk tunnel.';
        return null;
      }

      const bin = await this.ensureCloudflaredBin();
      if (this.isShuttingDown) return null;

      await this.stopSlotTunnel(slot.id, false);
      slot.tunnelDesired = true;
      slot.tunnelStarting = true;
      slot.tunnelMode = 'auto';
      slot.tunnelStatus = 'starting';
      slot.tunnelUrl = null;
      slot.tunnelError = null;
      slot.tunnelConsecutivePingFailures = 0;

      const usedMetricsPorts = new Set(
        Array.from(this.slots.values())
          .filter((s) => s.id !== slot.id && s.tunnelMetricsPort !== null)
          .map((s) => s.tunnelMetricsPort as number),
      );
      const metricsPort = await findAvailablePort(20240 + slot.id, '127.0.0.1', usedMetricsPorts);
      slot.tunnelMetricsPort = metricsPort;

      const cfProc = spawn(
        bin,
        [
          'tunnel',
          '--no-autoupdate',
          '--protocol',
          'http2',
          '--retries',
          '15',
          '--metrics',
          `127.0.0.1:${metricsPort}`,
          '--proxy-tcp-keepalive',
          '15s',
          '--proxy-keepalive-timeout',
          '5m',
          '--proxy-keepalive-connections',
          '100',
          '--url',
          `http://${this.host}:${slot.port}`,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      slot.tunnelProc = cfProc;

      const discoveredUrl = await new Promise<string | null>((resolve) => {
        let resolved = false;
        let capturedUrl: string | null = null;
        let registered = false;

        const finish = (url: string | null) => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timer);
          resolve(url);
        };

        const timer = setTimeout(() => {
          finish(capturedUrl);
        }, 16000);

        const handleChunk = (buf: Buffer) => {
          const text = buf.toString('utf8');
          const urlMatch = text.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
          if (urlMatch) {
            capturedUrl = urlMatch[0];
            slot.tunnelUrl = capturedUrl;
          }
          if (text.includes('Registered tunnel connection')) {
            registered = true;
          }
          if (capturedUrl && registered) {
            finish(capturedUrl);
          }
        };

        cfProc.stdout?.on('data', handleChunk);
        cfProc.stderr?.on('data', handleChunk);

        cfProc.on('exit', (code) => {
          const wasActiveProcess = slot.tunnelProc === cfProc;
          if (wasActiveProcess) {
            slot.tunnelProc = null;
            slot.tunnelMetricsPort = null;
            if (slot.tunnelMode === 'auto') {
              slot.tunnelStatus = slot.tunnelDesired ? 'starting' : 'offline';
              if (!slot.tunnelDesired) {
                slot.tunnelUrl = null;
              }
            }
          }
          if (!resolved) {
            slot.tunnelError = `cloudflared exited (${code ?? 'unknown'})`;
            finish(null);
          } else if (
            wasActiveProcess &&
            !this.isShuttingDown &&
            slot.tunnelDesired &&
            slot.tunnelMode === 'auto' &&
            !slot.customTunnelUrl
          ) {
            const delayMs = 2500 * Math.pow(2, Math.min(slot.tunnelConsecutivePingFailures, 3));
            console.log(`[opencode-pool] ${slot.slug} cloudflared exited (code=${code ?? 'unknown'}), reconnecting in ${delayMs}ms`);
            setTimeout(() => {
              if (!this.isShuttingDown && slot.tunnelDesired && !slot.customTunnelUrl && !slot.tunnelProc) {
                void this.startSlotTunnel(slot.id, false);
              }
            }, delayMs).unref();
          }
        });

        cfProc.on('error', (err) => {
          slot.tunnelError = err instanceof Error ? err.message : String(err);
          slot.tunnelStatus = 'error';
          finish(null);
        });
      });

      if (discoveredUrl) {
        slot.tunnelUrl = discoveredUrl;
        slot.tunnelStatus = 'connected';
        slot.tunnelError = null;
        slot.tunnelCreatedAt = Date.now();
        slot.lastTunnelPingAt = Date.now();
        slot.tunnelConsecutivePingFailures = 0;
        console.log(`[opencode-pool] ${slot.slug} Cloudflare Tunnel ready (anti-sleep active): ${discoveredUrl}`);
        // Warm edge route after initial DNS propagation window
        setTimeout(() => {
          if (!this.isShuttingDown && slot.tunnelProc === cfProc) {
            void this.pingActiveTunnel(slot.id);
          }
        }, 6000).unref();
        return discoveredUrl;
      }

      if (!slot.tunnelError) {
        slot.tunnelError = 'Timeout menunggu URL trycloudflare.com';
      }
      slot.tunnelStatus = 'error';
      return null;
    } catch (err) {
      slot.tunnelStatus = 'error';
      slot.tunnelError = err instanceof Error ? err.message : 'Gagal menjalankan cloudflared';
      return null;
    } finally {
      slot.tunnelStarting = false;
    }
  }

  public async setCustomTunnelUrl(
    slotId: number,
    rawUrl: string,
  ): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
    const slot = this.getSlot(slotId);
    const trimmed = rawUrl.trim().replace(/\/+$/, '');

    if (!trimmed) {
      slot.customTunnelUrl = null;
      this.saveCustomTunnels();
      await this.stopSlotTunnel(slotId);
      slot.tunnelMode = 'off';
      slot.tunnelUrl = null;
      slot.tunnelStatus = 'offline';
      slot.tunnelLatencyMs = null;
      slot.tunnelError = null;
      slot.upstreamReady = Boolean(slot.proc && slot.proc.exitCode === null);
      slot.phase = slot.upstreamReady ? 'ready' : 'standby';
      return { ok: true };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, error: 'Format URL tidak valid. Gunakan awalan https://...' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'URL harus diawali https:// atau http://' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host === 'metadata' ||
      host === '0.0.0.0' ||
      ((host === 'localhost' || host === '127.0.0.1' || host === '::1') &&
        (parsed.port === String(this.serverPort) || parsed.port === ''))
    ) {
      return { ok: false, error: 'Alamat host tersebut tidak diizinkan untuk tunnel eksternal.' };
    }

    const started = Date.now();
    const candidates = /\/api\/opencode$/i.test(trimmed)
      ? [trimmed]
      : [trimmed, `${trimmed}/api/opencode`];

    let resolvedUrl: string | null = null;
    let latencyMs = 0;
    let lastErr = 'Endpoint OpenCode tidak merespons.';

    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/global/health`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        });
        latencyMs = Math.max(1, Date.now() - started);
        if (!res.ok) {
          lastErr = `Server merespons HTTP ${res.status}`;
          continue;
        }
        const text = await res.text();
        const data = JSON.parse(text) as { healthy?: boolean; version?: string };
        if (data.healthy === true || typeof data.version === 'string') {
          resolvedUrl = base;
          break;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : lastErr;
      }
    }

    if (!resolvedUrl) {
      return { ok: false, error: lastErr };
    }

    await this.stopSlotTunnel(slotId);
    if (slot.proc) {
      await this.stopSlot(slotId);
    }

    slot.customTunnelUrl = resolvedUrl;
    slot.tunnelMode = 'custom';
    slot.tunnelUrl = resolvedUrl;
    slot.tunnelStatus = 'connected';
    slot.tunnelLatencyMs = latencyMs;
    slot.tunnelError = null;
    slot.upstreamReady = true;
    slot.phase = 'ready';
    slot.lastError = null;
    this.saveCustomTunnels();

    return { ok: true, latencyMs };
  }

  public async stopSlot(slotId: number): Promise<void> {
    const slot = this.getSlot(slotId);
    slot.upstreamReady = false;
    slot.phase = 'standby';
    await this.stopSlotTunnel(slotId);
    const existing = slot.proc;
    if (!existing || existing.exitCode !== null || existing.killed) {
      slot.proc = null;
      slot.startedAt = null;
      return;
    }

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
      }, 2200).unref();
    });

    if (slot.proc === existing) {
      slot.proc = null;
    }
    slot.startedAt = null;
  }

  public async ensureSlotReady(slotId: number, maxWaitMs = 15000): Promise<boolean> {
    const slot = this.getSlot(slotId);
    slot.lastUsedAt = Date.now();

    if (slot.customTunnelUrl) {
      return this.checkCustomTunnelHealth(slotId);
    }

    if (slot.upstreamReady && slot.proc && slot.proc.exitCode === null) {
      return true;
    }

    if (!slot.proc && !slot.isStarting && !this.isShuttingDown) {
      void this.startSlot(slot.id);
    }

    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      if (await this.checkSlotHealth(slot.id)) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  public async restartSlot(slotId: number): Promise<boolean> {
    const slot = this.getSlot(slotId);
    slot.consecutiveFailures = 0;
    if (slot.customTunnelUrl) {
      return this.checkCustomTunnelHealth(slotId);
    }
    await this.stopSlot(slot.id);
    await this.startSlot(slot.id);
    const ready = await this.ensureSlotReady(slot.id, 15000);
    if (ready) {
      void this.startSlotTunnel(slot.id, false);
    }
    return ready;
  }

  public async restartRunningSlots(): Promise<boolean> {
    this.provisionAllSlots();
    const runningIds = this.getActiveRunningSlots().map((s) => s.id);
    if (!runningIds.includes(1) && !this.getSlot(1).customTunnelUrl) {
      runningIds.unshift(1);
    }
    if (runningIds.length === 0) return true;
    const results = await Promise.all(runningIds.map((id) => this.restartSlot(id)));
    return results[0] ?? false;
  }

  public getPoolStatus(): OpencodePoolSummary {
    const now = Date.now();
    const list: OpencodeSlotSummary[] = [];
    let runningCount = 0;
    let tunnelCount = 0;

    for (const slot of this.slots.values()) {
      const isCustom = Boolean(slot.customTunnelUrl);
      const isRunning = isCustom || Boolean(slot.proc && slot.proc.exitCode === null && !slot.proc.killed);
      if (isRunning) runningCount += 1;

      const hasTunnel = Boolean(slot.tunnelUrl && (slot.tunnelStatus === 'connected' || slot.tunnelStatus === 'starting'));
      if (hasTunnel) tunnelCount += 1;

      const dbPath = path.join(slot.xdgDataHome, 'opencode', 'opencode.db');
      let dbExists = false;
      let dbSizeBytes = 0;
      try {
        if (fs.existsSync(dbPath)) {
          dbExists = true;
          dbSizeBytes = fs.statSync(dbPath).size;
        }
      } catch {
        // ignore stat errors
      }

      const status: 'ready' | 'starting' | 'standby' = isCustom
        ? slot.tunnelStatus === 'error'
          ? 'starting'
          : 'ready'
        : isRunning && slot.upstreamReady
          ? 'ready'
          : isRunning || slot.isStarting || slot.phase === 'booting' || slot.phase === 'downloading'
            ? 'starting'
            : 'standby';

      list.push({
        id: slot.id,
        slug: slot.slug,
        name: slot.name,
        role: slot.role,
        port: slot.port,
        status,
        phase: slot.phase,
        error: slot.lastError,
        pid: !isCustom && slot.proc && slot.proc.exitCode === null && slot.proc.pid ? slot.proc.pid : null,
        installed: fs.existsSync(path.join(slot.rootDir, 'slot-manifest.json')),
        dbExists,
        dbSizeBytes,
        dataDir: path.join(slot.xdgDataHome, 'opencode'),
        lastUsedAt: slot.lastUsedAt,
        uptimeMs: !isCustom && isRunning && slot.startedAt ? Math.max(0, now - slot.startedAt) : 0,
        tunnelMode: slot.tunnelMode,
        tunnelUrl: slot.tunnelUrl,
        customTunnelUrl: slot.customTunnelUrl,
        tunnelStatus: slot.tunnelStatus,
        tunnelLatencyMs: slot.tunnelLatencyMs,
        tunnelError: slot.tunnelError,
        lastTunnelPingAt: slot.lastTunnelPingAt,
        tunnelKeepAliveActive: Boolean(
          this.keepaliveTimer &&
            (slot.customTunnelUrl || (slot.tunnelUrl && (slot.tunnelStatus === 'connected' || slot.tunnelDesired))),
        ),
      });
    }

    return {
      totalSlots: OPENCODE_POOL_SIZE,
      installedCount: list.filter((s) => s.installed).length,
      activeRunningCount: runningCount,
      activeTunnelCount: tunnelCount,
      keepAliveIntervalSec: Math.round(this.keepaliveIntervalMs / 1000),
      maxHotSlots: this.maxHotSlots,
      freeMemMb: Math.round(os.freemem() / (1024 * 1024)),
      totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
      slots: list,
    };
  }

  public shutdownAll(forceKill = false): void {
    this.isShuttingDown = true;
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    for (const slot of this.slots.values()) {
      if (slot.tunnelProc && slot.tunnelProc.exitCode === null) {
        try {
          slot.tunnelProc.kill(forceKill ? 'SIGKILL' : 'SIGTERM');
        } catch {
          // ignore
        }
      }
      if (slot.proc && slot.proc.exitCode === null) {
        try {
          slot.proc.kill(forceKill ? 'SIGKILL' : 'SIGTERM');
        } catch {
          // ignore
        }
      }
    }
  }
}
