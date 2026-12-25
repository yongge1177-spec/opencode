import { spawn, execFile, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface LocalNineRouterRuntime {
  adminPassword: string;
  jwtSecret: string;
  localApiKey?: string;
}

export interface NineRouterConnectionSummary {
  id: string;
  provider: string;
  name: string;
  isActive: boolean;
  testStatus?: string;
}

export interface NineRouterComboSummary {
  id: string;
  name: string;
  models: string[];
}

export interface LocalNineRouterStatus {
  installed: boolean;
  running: boolean;
  starting: boolean;
  installing: boolean;
  version: string | null;
  port: number;
  baseURL: string;
  hasLocalApiKey: boolean;
  connectionCount: number;
  comboCount: number;
  catalogCount: number;
  connections: NineRouterConnectionSummary[];
  combos: NineRouterComboSummary[];
  activeModelIds: string[];
  error?: string;
}

const PROVIDER_PREFIX_ALIASES: Record<string, string[]> = {
  openai: ['openai', 'oa'],
  anthropic: ['anthropic', 'claude', 'cc'],
  claude: ['claude', 'anthropic', 'cc'],
  gemini: ['gemini', 'google', 'gc'],
  google: ['gemini', 'google', 'gc'],
  openrouter: ['openrouter', 'or'],
  groq: ['groq'],
  deepseek: ['deepseek', 'ds'],
  mistral: ['mistral'],
  xai: ['xai', 'grok'],
  nvidia: ['nvidia', 'nv'],
  cerebras: ['cerebras', 'cb'],
  together: ['together'],
  fireworks: ['fireworks'],
  cohere: ['cohere'],
  perplexity: ['perplexity', 'pplx'],
  qwen: ['qwen', 'alicode', 'alicode-intl'],
  moonshot: ['moonshot', 'kimi'],
  minimax: ['minimax'],
  zhipu: ['zhipu', 'glm', 'zai'],
  ollama: ['ollama', 'ollama-local'],
  'ollama-local': ['ollama-local', 'ollama'],
  chutes: ['chutes', 'ch'],
  blackbox: ['blackbox', 'bb'],
};

const SAFE_PROVIDER_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const SAFE_COMBO_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,79}$/;
const SAFE_MODEL_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]{0,159}$/;

function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

function writeJsonSecure(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore chmod failure on unsupported filesystems
  }
}

export class LocalNineRouterManager {
  public readonly installDir: string;
  public readonly dataDir: string;
  public readonly runtimeFile: string;
  public readonly port: number;
  public readonly host = '127.0.0.1';
  public readonly baseURL: string;

  private child: ChildProcess | null = null;
  private isStarting = false;
  private isInstalling = false;
  private startPromise: Promise<boolean> | null = null;
  private sessionCookie: string | null = null;
  private lastError: string | undefined = undefined;
  private lastCatalogCount = 0;
  private runtimeCache: LocalNineRouterRuntime | null = null;
  private isStopping = false;

  constructor(options?: { port?: number; baseDir?: string }) {
    const rawPort = Number(options?.port ?? process.env.NINEROUTER_PORT ?? 20128);
    this.port = Number.isFinite(rawPort) && rawPort > 1024 && rawPort < 65536 ? Math.trunc(rawPort) : 20128;
    this.baseURL = `http://${this.host}:${this.port}/v1`;
    this.installDir = options?.baseDir || path.join(os.homedir(), '.local', 'share', 'horus-9router');
    this.dataDir = path.join(this.installDir, 'data');
    this.runtimeFile = path.join(this.installDir, 'runtime.json');
  }

  private getServerJsPath(): string {
    return path.join(this.installDir, 'node_modules', '9router', 'app', 'server.js');
  }

  private getPackageJsonPath(): string {
    return path.join(this.installDir, 'node_modules', '9router', 'package.json');
  }

  public isInstalled(): boolean {
    return fs.existsSync(this.getServerJsPath());
  }

  public getInstalledVersion(): string | null {
    try {
      const pkgPath = this.getPackageJsonPath();
      if (!fs.existsSync(pkgPath)) return null;
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
      return typeof pkg.version === 'string' ? pkg.version : null;
    } catch {
      return null;
    }
  }

  private loadOrCreateRuntime(): LocalNineRouterRuntime {
    if (this.runtimeCache) return this.runtimeCache;
    try {
      if (fs.existsSync(this.runtimeFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.runtimeFile, 'utf8')) as Partial<LocalNineRouterRuntime>;
        if (parsed.adminPassword && parsed.jwtSecret) {
          this.runtimeCache = {
            adminPassword: String(parsed.adminPassword),
            jwtSecret: String(parsed.jwtSecret),
            localApiKey: typeof parsed.localApiKey === 'string' ? parsed.localApiKey : undefined,
          };
          return this.runtimeCache;
        }
      }
    } catch {
      // recreate below
    }
    const fresh: LocalNineRouterRuntime = {
      adminPassword: crypto.randomBytes(18).toString('base64url'),
      jwtSecret: crypto.randomBytes(32).toString('hex'),
    };
    writeJsonSecure(this.runtimeFile, fresh);
    this.runtimeCache = fresh;
    return fresh;
  }

  private saveRuntime(next: LocalNineRouterRuntime): void {
    this.runtimeCache = next;
    writeJsonSecure(this.runtimeFile, next);
  }

  public getLocalApiKey(): string | undefined {
    return this.loadOrCreateRuntime().localApiKey || undefined;
  }

  public async isHealthy(timeoutMs = 1500): Promise<boolean> {
    try {
      const res = await fetch(`http://${this.host}:${this.port}/api/health`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async ensureInstalled(): Promise<void> {
    if (this.isInstalled()) return;
    this.isInstalling = true;
    try {
      ensureDir(this.installDir);
      await execFileAsync(
        'npm',
        ['--prefix', this.installDir, 'install', '--no-audit', '--no-fund', '9router@latest'],
        { timeout: 120_000 },
      );
      if (!this.isInstalled()) {
        throw new Error('Instalasi 9Router selesai tetapi file server tidak ditemukan.');
      }
    } finally {
      this.isInstalling = false;
    }
  }

  private async loginInternal(): Promise<string | null> {
    const rt = this.loadOrCreateRuntime();
    try {
      await fetch(`http://${this.host}:${this.port}/api/init`, {
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});

      const loginRes = await fetch(`http://${this.host}:${this.port}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: rt.adminPassword }),
        signal: AbortSignal.timeout(6000),
      });
      if (!loginRes.ok) return null;

      const setCookies =
        typeof (loginRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
          ? (loginRes.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
          : [loginRes.headers.get('set-cookie')].filter((x): x is string => Boolean(x));
      const cookieHeader = setCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
      if (!cookieHeader) return null;
      this.sessionCookie = cookieHeader;
      return cookieHeader;
    } catch {
      return null;
    }
  }

  private async adminFetch(apiPath: string, init?: RequestInit): Promise<Response> {
    let cookie = this.sessionCookie;
    if (!cookie) {
      cookie = await this.loginInternal();
    }
    const headers: Record<string, string> = {
      ...(init?.headers as Record<string, string> | undefined),
      ...(cookie ? { Cookie: cookie } : {}),
    };
    let res = await fetch(`http://${this.host}:${this.port}${apiPath}`, {
      ...init,
      headers,
      signal: init?.signal ?? AbortSignal.timeout(10_000),
    });
    if (res.status === 401) {
      cookie = await this.loginInternal();
      if (cookie) {
        headers.Cookie = cookie;
        res = await fetch(`http://${this.host}:${this.port}${apiPath}`, {
          ...init,
          headers,
          signal: init?.signal ?? AbortSignal.timeout(10_000),
        });
      }
    }
    return res;
  }

  private async ensureLocalApiKey(): Promise<string | undefined> {
    const rt = this.loadOrCreateRuntime();
    try {
      const listRes = await this.adminFetch('/api/keys');
      if (listRes.ok) {
        const listJson = (await listRes.json()) as {
          keys?: Array<{ id?: string; key?: string; name?: string }>;
        };
        const keys = Array.isArray(listJson.keys) ? listJson.keys : [];
        const existing =
          keys.find((k) => k.key && k.key === rt.localApiKey) ||
          keys.find((k) => k.name === 'Horus Local' && k.key);
        if (existing?.key) {
          if (rt.localApiKey !== existing.key) {
            this.saveRuntime({ ...rt, localApiKey: existing.key });
          }
          return existing.key;
        }
      }
      const createRes = await this.adminFetch('/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Horus Local' }),
      });
      if (createRes.ok) {
        const created = (await createRes.json()) as { key?: string; apiKey?: string };
        const key = created.key || created.apiKey;
        if (key) {
          this.saveRuntime({ ...rt, localApiKey: key });
          return key;
        }
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Gagal menyiapkan API key 9Router.';
    }
    return rt.localApiKey;
  }

  public async start(): Promise<boolean> {
    if (this.isStopping) return false;
    if (await this.isHealthy(1200)) {
      await this.ensureLocalApiKey();
      this.lastError = undefined;
      return true;
    }
    if (this.startPromise) {
      return this.startPromise;
    }
    this.isStarting = true;
    this.lastError = undefined;

    this.startPromise = (async () => {
      try {
        await this.ensureInstalled();
        ensureDir(this.dataDir);
        const rt = this.loadOrCreateRuntime();
        const serverJs = this.getServerJsPath();

        if (this.child && !this.child.killed) {
          try {
            this.child.kill('SIGTERM');
          } catch {
            // ignore
          }
          this.child = null;
        }

        const child = spawn(process.execPath, [serverJs], {
          env: {
            ...process.env,
            PORT: String(this.port),
            HOSTNAME: this.host,
            DATA_DIR: this.dataDir,
            JWT_SECRET: rt.jwtSecret,
            INITIAL_PASSWORD: rt.adminPassword,
            NODE_ENV: 'production',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        this.child = child;
        this.sessionCookie = null;

        child.stdout?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trim();
          if (text && /ready|error|driver:/i.test(text)) {
            console.log(`[9router] ${text.split('\n')[0]}`);
          }
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trim();
          if (text && !/better-sqlite3/i.test(text)) {
            console.warn(`[9router] ${text.split('\n')[0]}`);
          }
        });
        child.on('exit', (code) => {
          if (this.child === child) {
            this.child = null;
            this.sessionCookie = null;
          }
          if (!this.isStopping && code !== 0 && code !== null) {
            this.lastError = `Proses 9Router berhenti (kode ${code}).`;
          }
        });

        let ready = false;
        for (let i = 0; i < 40; i += 1) {
          if (this.isStopping) break;
          if (await this.isHealthy(1000)) {
            ready = true;
            break;
          }
          if (!this.child) break;
          await new Promise((r) => setTimeout(r, 350));
        }

        if (!ready) {
          this.lastError = 'Server 9Router gagal merespons di port lokal.';
          return false;
        }

        await this.ensureLocalApiKey();
        this.lastError = undefined;
        return true;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : 'Gagal menjalankan 9Router bawaan.';
        return false;
      } finally {
        this.isStarting = false;
        this.startPromise = null;
      }
    })();

    return this.startPromise;
  }

  public stop(): void {
    this.isStopping = true;
    this.sessionCookie = null;
    if (this.child && !this.child.killed) {
      const target = this.child;
      this.child = null;
      try {
        target.kill('SIGTERM');
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          if (!target.killed) target.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 2000).unref();
    }
  }

  public async listConnections(): Promise<NineRouterConnectionSummary[]> {
    try {
      const res = await this.adminFetch('/api/providers');
      if (!res.ok) return [];
      const data = (await res.json()) as {
        connections?: Array<{
          id?: string;
          provider?: string;
          name?: string;
          isActive?: boolean;
          testStatus?: string;
        }>;
      };
      return (Array.isArray(data.connections) ? data.connections : [])
        .filter((c) => c && typeof c.id === 'string' && typeof c.provider === 'string')
        .map((c) => ({
          id: c.id!,
          provider: c.provider!,
          name: (typeof c.name === 'string' && c.name.trim()) || c.provider!,
          isActive: c.isActive !== false,
          testStatus: typeof c.testStatus === 'string' ? c.testStatus : undefined,
        }));
    } catch {
      return [];
    }
  }

  public async addApiKeyConnection(
    provider: string,
    apiKey: string,
    name?: string,
  ): Promise<{ ok: true; connection: NineRouterConnectionSummary } | { ok: false; error: string }> {
    const cleanProvider = provider.trim().toLowerCase();
    const cleanKey = apiKey.trim();
    if (!SAFE_PROVIDER_RE.test(cleanProvider)) {
      return { ok: false, error: 'ID provider tidak valid.' };
    }
    if (!cleanKey) {
      return { ok: false, error: 'API key tidak boleh kosong.' };
    }
    const ok = await this.start();
    if (!ok) {
      return { ok: false, error: this.lastError || '9Router bawaan belum siap.' };
    }
    try {
      const res = await this.adminFetch('/api/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: cleanProvider,
          apiKey: cleanKey,
          name: (name || '').trim() || cleanProvider.toUpperCase(),
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        let msg = `Gagal menambah provider (HTTP ${res.status}).`;
        try {
          const j = JSON.parse(text) as { error?: string };
          if (j.error) msg = j.error;
        } catch {
          // ignore
        }
        return { ok: false, error: msg };
      }
      const parsed = JSON.parse(text) as {
        connection?: { id?: string; provider?: string; name?: string; isActive?: boolean; testStatus?: string };
        id?: string;
        provider?: string;
        name?: string;
      };
      const conn = parsed.connection || parsed;
      return {
        ok: true,
        connection: {
          id: String(conn.id || `${cleanProvider}-${Date.now()}`),
          provider: String(conn.provider || cleanProvider),
          name: String(conn.name || name || cleanProvider),
          isActive: true,
        },
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Gagal menghubungi 9Router.' };
    }
  }

  public async deleteConnection(id: string): Promise<boolean> {
    const cleanId = id.trim();
    if (!cleanId || /[/?#]/.test(cleanId)) return false;
    try {
      const res = await this.adminFetch(`/api/providers/${encodeURIComponent(cleanId)}`, {
        method: 'DELETE',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async listCombos(): Promise<NineRouterComboSummary[]> {
    try {
      const res = await this.adminFetch('/api/combos');
      if (!res.ok) return [];
      const data = (await res.json()) as {
        combos?: Array<{ id?: string; name?: string; models?: unknown }>;
      };
      return (Array.isArray(data.combos) ? data.combos : [])
        .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string')
        .map((c) => ({
          id: c.id!,
          name: c.name!,
          models: Array.isArray(c.models)
            ? c.models.map((m) => (typeof m === 'string' ? m : String((m as { model?: string; id?: string })?.model || (m as { id?: string })?.id || ''))).filter(Boolean)
            : [],
        }));
    } catch {
      return [];
    }
  }

  public async createCombo(
    name: string,
    models: string[],
  ): Promise<{ ok: true; combo: NineRouterComboSummary } | { ok: false; error: string }> {
    const cleanName = name.trim();
    if (!SAFE_COMBO_NAME_RE.test(cleanName)) {
      return { ok: false, error: 'Nama combo hanya boleh huruf, angka, titik, strip, atau garis bawah.' };
    }
    const cleanModels = models.map((m) => m.trim()).filter((m) => SAFE_MODEL_ID_RE.test(m)).slice(0, 20);
    if (cleanModels.length === 0) {
      return { ok: false, error: 'Isi minimal satu model ID untuk combo.' };
    }
    const ok = await this.start();
    if (!ok) {
      return { ok: false, error: this.lastError || '9Router bawaan belum siap.' };
    }
    try {
      const res = await this.adminFetch('/api/combos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, models: cleanModels }),
      });
      const text = await res.text();
      if (!res.ok) {
        let msg = `Gagal membuat combo (HTTP ${res.status}).`;
        try {
          const j = JSON.parse(text) as { error?: string };
          if (j.error) msg = j.error;
        } catch {
          // ignore
        }
        return { ok: false, error: msg };
      }
      const parsed = JSON.parse(text) as { combo?: { id?: string; name?: string; models?: string[] }; id?: string };
      return {
        ok: true,
        combo: {
          id: String(parsed.combo?.id || parsed.id || cleanName),
          name: cleanName,
          models: cleanModels,
        },
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Gagal membuat combo 9Router.' };
    }
  }

  public async deleteCombo(id: string): Promise<boolean> {
    const cleanId = id.trim();
    if (!cleanId || /[/?#]/.test(cleanId)) return false;
    try {
      const res = await this.adminFetch(`/api/combos/${encodeURIComponent(cleanId)}`, {
        method: 'DELETE',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async getActiveModelIds(
    connections?: NineRouterConnectionSummary[],
    combos?: NineRouterComboSummary[],
  ): Promise<{ activeModelIds: string[]; catalogCount: number }> {
    const apiKey = this.getLocalApiKey();
    if (!apiKey) {
      return { activeModelIds: [], catalogCount: this.lastCatalogCount };
    }
    const conns = connections ?? (await this.listConnections());
    const cmbs = combos ?? (await this.listCombos());
    const activePrefixes = new Set<string>();
    for (const c of conns) {
      if (!c.isActive) continue;
      const p = c.provider.toLowerCase();
      activePrefixes.add(p);
      for (const alias of PROVIDER_PREFIX_ALIASES[p] || []) {
        activePrefixes.add(alias.toLowerCase());
      }
    }

    const comboNames = cmbs.map((c) => c.name).filter((n) => SAFE_MODEL_ID_RE.test(n));
    let catalogIds: string[] = [];
    try {
      const res = await fetch(`${this.baseURL}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string; owned_by?: string }> };
        const data = Array.isArray(json.data) ? json.data : [];
        this.lastCatalogCount = data.length;
        catalogIds = data
          .filter((item) => {
            if (!item?.id || !SAFE_MODEL_ID_RE.test(item.id)) return false;
            const prefix = item.id.includes('/') ? item.id.split('/')[0].toLowerCase() : '';
            const owner = (item.owned_by || '').toLowerCase();
            return activePrefixes.has(prefix) || activePrefixes.has(owner);
          })
          .map((item) => item.id!);
      }
    } catch {
      // ignore transient error
    }

    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of [...comboNames, ...catalogIds]) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= 120) break;
    }
    return { activeModelIds: out, catalogCount: this.lastCatalogCount };
  }

  public async getStatus(): Promise<LocalNineRouterStatus> {
    const installed = this.isInstalled();
    const running = await this.isHealthy(1200);
    let connections: NineRouterConnectionSummary[] = [];
    let combos: NineRouterComboSummary[] = [];
    let activeModelIds: string[] = [];
    let catalogCount = this.lastCatalogCount;

    if (running) {
      await this.ensureLocalApiKey();
      [connections, combos] = await Promise.all([this.listConnections(), this.listCombos()]);
      const active = await this.getActiveModelIds(connections, combos);
      activeModelIds = active.activeModelIds;
      catalogCount = active.catalogCount;
    }

    return {
      installed,
      running,
      starting: this.isStarting,
      installing: this.isInstalling,
      version: this.getInstalledVersion(),
      port: this.port,
      baseURL: this.baseURL,
      hasLocalApiKey: Boolean(this.getLocalApiKey()),
      connectionCount: connections.length,
      comboCount: combos.length,
      catalogCount,
      connections,
      combos,
      activeModelIds,
      error: this.lastError,
    };
  }
}

export function createLocalNineRouterManager(options?: { port?: number; baseDir?: string }): LocalNineRouterManager {
  return new LocalNineRouterManager(options);
}
