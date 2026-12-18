import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import JSZip from 'jszip';
import pino from 'pino';
import QRCode from 'qrcode';
import { captureWeb, resolvePublicHost, type HostResolver } from './horus-browser.ts';

export type WaConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'pairing'
  | 'qr'
  | 'connected'
  | 'error';

export type WaProjectStatus = 'pending' | 'proses' | 'selesai';
export type WaHostingStatus = 'belum' | 'sudah';

export interface WaProjectRecord {
  id: string;
  buyerName: string;
  buyerPhone: string;
  buyerJid: string;
  projectName: string;
  features: string[];
  designBrief?: string;
  revisionNote?: string | null;
  revisionPoints?: string[] | null;
  revisionUpdatedAt?: string | null;
  summary?: string;
  status: WaProjectStatus;
  cloudflareUrl: string | null;
  previewSentToBuyer?: boolean;
  sourceSessionDir?: string | null;
  sourceSessionTitle?: string | null;
  hostingStatus: WaHostingStatus;
  hostingUrl: string;
  zipSent: boolean;
  clientApprovedFinal: boolean;
  buildError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaChatPreview {
  jid: string;
  buyerName: string;
  phone: string;
  lastMessage: string;
  lastReply: string;
  updatedAt: string;
}

export interface WaPublicStatus {
  status: WaConnectionStatus;
  mode: 'pairing' | 'qr';
  pairingCode: string | null;
  qrDataUrl: string | null;
  phoneNumber: string | null;
  connectedJid: string | null;
  connectedName: string | null;
  agentEnabled: boolean;
  autoProcess: boolean;
  ownerReviewBeforeSend: boolean;
  previewTunnelUrl: string | null;
  lastError: string | null;
  recentChats: WaChatPreview[];
}

export interface WaEngineDeps {
  workspaceRoot: string;
  ensureUpstreamReady: (maxWaitMs: number, slotId: number) => Promise<boolean>;
  getOpencodeBaseUrl: () => string;
  getAuthHeader: () => string | undefined;
  ensureCloudflaredBin: () => Promise<string>;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const INTERNAL_TAG_RE =
  /\[\[(?:APPROVE_PROJECT|CLIENT_OK|REVISE_PROJECT|SEND_ZIP|SEND_IMAGE):[\s\S]*?\]\]/g;

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function sanitizePhoneNumber(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

function jidToPhone(jid: string): string {
  return (jid || '').split('@')[0]?.split(':')[0]?.replace(/\D/g, '') || '';
}

function findAvailablePort(startPort: number): Promise<number> {
  return new Promise((resolve) => {
    const tryPort = (port: number) => {
      const srv = net.createServer();
      srv.unref();
      srv.once('error', () => tryPort(port + 1));
      srv.listen(port, '127.0.0.1', () => {
        srv.close(() => resolve(port));
      });
    };
    tryPort(startPort);
  });
}

function toSafeSlug(name: string): string {
  const clean = (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || 'horus-project';
}

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  retries = 3,
  delayMs = 1000,
): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, init);
      return res;
    } catch (err) {
      if (i === retries - 1) throw err;
      await new Promise((r) => setTimeout(r, delayMs * Math.pow(2, i)));
    }
  }
  throw new Error('Max retries reached');
}

export class WhatsAppAgentService {
  private readonly authDir: string;
  private readonly projectsRoot: string;
  private readonly projectsDbFile: string;
  private readonly buyerSessionsDbFile: string;
  private readonly settingsDbFile: string;
  private readonly deps: WaEngineDeps;

  private sock: WASocket | null = null;
  private status: WaConnectionStatus = 'disconnected';
  private connectMode: 'pairing' | 'qr' = 'pairing';
  private pairingCode: string | null = null;
  private qrDataUrl: string | null = null;
  private targetPhoneNumber: string | null = null;
  private connectedJid: string | null = null;
  private connectedName: string | null = null;
  private agentEnabled = true;
  private autoProcess = false;
  private ownerReviewBeforeSend = false;
  private lastError: string | null = null;
  private manualDisconnect = false;
  private pairingRequested = false;
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;

  private projects: WaProjectRecord[] = [];
  private buyerSessionIds = new Map<string, string>();
  private buyerQueue = new Map<string, Promise<void>>();
  private recentChats: WaChatPreview[] = [];
  private processingQueue = new Set<string>();

  // Isolated preview server + Cloudflare tunnel for buyer projects
  private previewServer: http.Server | null = null;
  private previewPort: number | null = null;
  private tunnelProc: ChildProcess | null = null;
  private previewTunnelUrl: string | null = null;
  private tunnelStartPromise: Promise<string | null> | null = null;

  constructor(deps: WaEngineDeps) {
    this.deps = deps;
    this.authDir = path.resolve(deps.workspaceRoot, '.whatsapp-auth');
    this.projectsRoot = path.resolve(deps.workspaceRoot, 'wa-projects');
    this.projectsDbFile = path.resolve(this.projectsRoot, 'projects.json');
    this.buyerSessionsDbFile = path.resolve(this.projectsRoot, 'buyer-sessions.json');
    this.settingsDbFile = path.resolve(this.projectsRoot, 'settings.json');
    fs.mkdirSync(this.authDir, { recursive: true });
    fs.mkdirSync(this.projectsRoot, { recursive: true });
    this.loadSettings();
    this.loadProjects();
    this.loadBuyerSessions();

    // Auto-resume existing WhatsApp session if credentials were already registered
    const credsFile = path.join(this.authDir, 'creds.json');
    if (fs.existsSync(credsFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(credsFile, 'utf8')) as { registered?: boolean };
        if (parsed?.registered) {
          void this.connect({ mode: 'qr' }).catch((err) => {
            console.warn('[whatsapp] Auto-resume failed:', err);
          });
        }
      } catch {
        // ignore corrupt creds on boot
      }
    }
  }

  private loadSettings(): void {
    try {
      if (!fs.existsSync(this.settingsDbFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.settingsDbFile, 'utf8')) as {
        agentEnabled?: boolean;
        autoProcess?: boolean;
        ownerReviewBeforeSend?: boolean;
      };
      if (typeof raw?.agentEnabled === 'boolean') this.agentEnabled = raw.agentEnabled;
      if (typeof raw?.autoProcess === 'boolean') this.autoProcess = raw.autoProcess;
      if (typeof raw?.ownerReviewBeforeSend === 'boolean') {
        this.ownerReviewBeforeSend = raw.ownerReviewBeforeSend;
      }
    } catch {
      // ignore corrupt settings
    }
  }

  private saveSettings(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.settingsDbFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            agentEnabled: this.agentEnabled,
            autoProcess: this.autoProcess,
            ownerReviewBeforeSend: this.ownerReviewBeforeSend,
          },
          null,
          2,
        ),
        'utf8',
      );
      fs.renameSync(tmp, this.settingsDbFile);
    } catch {
      // ignore
    }
  }

  private loadBuyerSessions(): void {
    try {
      if (!fs.existsSync(this.buyerSessionsDbFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.buyerSessionsDbFile, 'utf8')) as unknown;
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [jid, sid] of Object.entries(raw as Record<string, unknown>)) {
          if (typeof jid === 'string' && typeof sid === 'string' && sid) {
            this.buyerSessionIds.set(jid, sid);
          }
        }
      }
    } catch {
      // ignore
    }
  }

  private saveBuyerSessions(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.buyerSessionsDbFile}.tmp`;
      const obj = Object.fromEntries(this.buyerSessionIds.entries());
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmp, this.buyerSessionsDbFile);
    } catch {
      // ignore
    }
  }

  private enqueueForBuyer<T>(jid: string, task: () => Promise<T>): Promise<T> {
    const prev = this.buyerQueue.get(jid) || Promise.resolve();
    const run = prev.catch(() => {}).then(task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.buyerQueue.set(jid, tail);
    return run;
  }

  private loadProjects(): void {
    try {
      if (!fs.existsSync(this.projectsDbFile)) {
        this.projects = [];
        return;
      }
      const raw = JSON.parse(fs.readFileSync(this.projectsDbFile, 'utf8')) as unknown;
      if (Array.isArray(raw)) {
        this.projects = raw.filter((item): item is WaProjectRecord => Boolean(item && typeof item.id === 'string'));
      }
    } catch {
      this.projects = [];
    }
  }

  private saveProjects(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.projectsDbFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.projects, null, 2), 'utf8');
      fs.renameSync(tmp, this.projectsDbFile);
    } catch (err) {
      console.error('[whatsapp] Failed saving projects:', err);
    }
  }

  public getProjectDir(projectId: string): string | null {
    if (!VALID_ID_RE.test(projectId)) return null;
    const resolved = path.resolve(this.projectsRoot, projectId);
    if (!resolved.startsWith(`${this.projectsRoot}${path.sep}`)) return null;
    return resolved;
  }

  public getStatus(): WaPublicStatus {
    return {
      status: this.status,
      mode: this.connectMode,
      pairingCode: this.pairingCode,
      qrDataUrl: this.qrDataUrl,
      phoneNumber: this.targetPhoneNumber,
      connectedJid: this.connectedJid,
      connectedName: this.connectedName,
      agentEnabled: this.agentEnabled,
      autoProcess: this.autoProcess,
      ownerReviewBeforeSend: this.ownerReviewBeforeSend,
      previewTunnelUrl: this.previewTunnelUrl,
      lastError: this.lastError,
      recentChats: this.recentChats.slice(0, 8),
    };
  }

  public listProjects(): WaProjectRecord[] {
    return [...this.projects].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  public getProject(id: string): WaProjectRecord | null {
    return this.projects.find((p) => p.id === id) || null;
  }

  public setAgentEnabled(enabled: boolean): void {
    this.agentEnabled = Boolean(enabled);
    this.saveSettings();
  }

  public setAutoProcess(enabled: boolean): void {
    this.autoProcess = Boolean(enabled);
    this.saveSettings();
  }

  public setOwnerReviewBeforeSend(enabled: boolean): void {
    this.ownerReviewBeforeSend = Boolean(enabled);
    this.saveSettings();
  }

  public async connect(options: { mode: 'pairing' | 'qr'; phoneNumber?: string }): Promise<WaPublicStatus> {
    this.manualDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const mode = options.mode === 'qr' ? 'qr' : 'pairing';
    const cleanPhone = sanitizePhoneNumber(options.phoneNumber || '');

    if (mode === 'pairing' && (!cleanPhone || cleanPhone.length < 8)) {
      const credsExists = fs.existsSync(path.join(this.authDir, 'creds.json'));
      if (!credsExists) {
        throw new Error('Masukkan nomor WhatsApp aktif (contoh: 6281234567890) untuk membuat kode pairing.');
      }
    }

    // Close existing socket without resetting auth unless explicitly changing mode before registration
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore close error
      }
      this.sock = null;
    }

    // If not registered yet and switching pairing/phone, reset incomplete auth folder so pairing triggers cleanly
    const credsPath = path.join(this.authDir, 'creds.json');
    let isRegistered = false;
    if (fs.existsSync(credsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf8')) as { registered?: boolean };
        isRegistered = Boolean(parsed?.registered);
      } catch {
        isRegistered = false;
      }
    }
    if (!isRegistered) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
    }

    this.connectMode = mode;
    if (cleanPhone) this.targetPhoneNumber = cleanPhone;
    this.pairingCode = null;
    this.qrDataUrl = null;
    this.lastError = null;
    this.pairingRequested = false;
    this.status = 'connecting';

    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    let version: [number, number, number] | undefined;
    try {
      const fetched = await fetchLatestBaileysVersion();
      version = fetched.version;
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: true,
    });

    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      if (this.sock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        if (this.connectMode === 'pairing' && this.targetPhoneNumber && !sock.authState.creds.registered) {
          if (!this.pairingRequested) {
            this.pairingRequested = true;
            try {
              const rawCode = await sock.requestPairingCode(this.targetPhoneNumber);
              const formatted = rawCode.length === 8 ? `${rawCode.slice(0, 4)}-${rawCode.slice(4)}` : rawCode;
              this.pairingCode = formatted;
              this.status = 'pairing';
              this.qrDataUrl = null;
              this.lastError = null;
            } catch (err) {
              this.lastError = err instanceof Error ? err.message : 'Gagal meminta kode pairing';
              this.status = 'error';
            }
          }
        } else {
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
            this.status = 'qr';
            this.pairingCode = null;
            this.lastError = null;
          } catch (err) {
            this.lastError = err instanceof Error ? err.message : 'Gagal membuat QR Code';
            this.status = 'error';
          }
        }
      }

      if (connection === 'open') {
        this.status = 'connected';
        this.pairingCode = null;
        this.qrDataUrl = null;
        this.lastError = null;
        this.reconnectAttempts = 0;
        this.connectedJid = sock.user?.id || null;
        this.connectedName = sock.user?.name || this.targetPhoneNumber || jidToPhone(sock.user?.id || '');
        if (!this.targetPhoneNumber && sock.user?.id) {
          this.targetPhoneNumber = jidToPhone(sock.user.id);
        }
        console.log(`[whatsapp] Connected as ${this.connectedName} (${this.connectedJid})`);
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
          ?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (this.manualDisconnect) {
          this.status = 'disconnected';
          return;
        }

        if (isLoggedOut) {
          fs.rmSync(this.authDir, { recursive: true, force: true });
          fs.mkdirSync(this.authDir, { recursive: true });
          this.status = 'disconnected';
          this.connectedJid = null;
          this.connectedName = null;
          this.pairingCode = null;
          this.qrDataUrl = null;
          this.lastError = 'Sesi WhatsApp keluar. Silakan tautkan ulang.';
          return;
        }

        // Restart required (515) right after pairing or QR scan is expected in Baileys
        const registeredNow = Boolean(sock.authState.creds.registered);
        if (registeredNow || statusCode === DisconnectReason.restartRequired) {
          if (this.reconnectAttempts < 6) {
            this.reconnectAttempts += 1;
            const delayMs = statusCode === DisconnectReason.restartRequired ? 1000 : Math.min(12000, this.reconnectAttempts * 2500);
            this.status = 'connecting';
            this.reconnectTimer = setTimeout(() => {
              void this.connect({ mode: this.connectMode, phoneNumber: this.targetPhoneNumber || undefined }).catch(() => {});
            }, delayMs);
            this.reconnectTimer.unref();
            return;
          }
        }

        this.status = 'error';
        this.lastError = `Koneksi terputus (kode ${statusCode ?? 'unknown'}). Coba hubungkan ulang.`;
      }
    });

    sock.ev.on('messages.upsert', (event) => {
      if (this.sock !== sock) return;
      if (event.type !== 'notify') return;
      for (const msg of event.messages) {
        if (!msg.key || msg.key.fromMe) continue;
        const jid = msg.key.remoteJid || '';
        if (
          !jid ||
          jid === 'status@broadcast' ||
          jid.endsWith('@g.us') ||
          jid.endsWith('@newsletter') ||
          jid.endsWith('@broadcast')
        ) {
          continue;
        }
        const text =
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          msg.message?.imageMessage?.caption ||
          msg.message?.videoMessage?.caption ||
          '';
        const hasImage = Boolean(msg.message?.imageMessage);
        if (!text.trim() && !hasImage) continue;
        const pushName = (msg.pushName || '').trim() || jidToPhone(jid);
        const promptBody = text.trim() || '(Pembeli mengirim gambar)';
        void this.handleIncomingMessage(jid, pushName, promptBody, hasImage ? msg : undefined);
      }
    });

    // Wait briefly up to 4.5s so the initial pairingCode or QR is ready immediately in the HTTP response
    const deadline = Date.now() + 4500;
    while (Date.now() < deadline) {
      const currentStatus = this.getStatus().status;
      if (this.pairingCode || this.qrDataUrl || currentStatus === 'connected' || currentStatus === 'error') {
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    return this.getStatus();
  }

  public async disconnect(resetAuth = true): Promise<WaPublicStatus> {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        if (resetAuth) {
          await this.sock.logout().catch(() => {});
        }
        this.sock.end(undefined);
      } catch {
        // ignore
      }
      this.sock = null;
    }
    if (resetAuth) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
      this.connectedJid = null;
      this.connectedName = null;
      this.targetPhoneNumber = null;
    }
    this.pairingCode = null;
    this.qrDataUrl = null;
    this.lastError = null;
    this.status = 'disconnected';
    return this.getStatus();
  }

  private async ensureStaticPreviewServer(): Promise<number> {
    if (this.previewServer && this.previewPort) return this.previewPort;
    const port = await findAvailablePort(3190);

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      const pathname = decodeURIComponent(reqUrl.pathname);

      // Expected route: /p/:projectId/...
      const match = pathname.match(/^\/p\/([a-zA-Z0-9_-]{3,80})(?:\/(.*))?$/);
      if (!match) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const projectId = match[1];
      let relPath = (match[2] || '').replace(/^\/+/, '');
      if (!relPath) relPath = 'index.html';

      const projectDir = this.getProjectDir(projectId);
      if (!projectDir || !fs.existsSync(projectDir)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Project not found');
        return;
      }

      let target = path.resolve(projectDir, relPath);
      if (!target.startsWith(`${projectDir}${path.sep}`) && target !== projectDir) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        target = path.join(target, 'index.html');
      }

      if (!fs.existsSync(target)) {
        const indexFallback = path.join(projectDir, 'index.html');
        if (fs.existsSync(indexFallback) && !path.extname(relPath)) {
          target = indexFallback;
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('File not found');
          return;
        }
      }

      const ext = path.extname(target).toLowerCase();
      const mime = MIME_MAP[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(target).pipe(res);
    });

    await new Promise<void>((resolve) => {
      server.listen(port, '127.0.0.1', () => resolve());
    });

    this.previewServer = server;
    this.previewPort = port;
    return port;
  }

  public async ensurePreviewTunnel(): Promise<string | null> {
    if (this.previewTunnelUrl && this.tunnelProc && this.tunnelProc.exitCode === null) {
      return this.previewTunnelUrl;
    }
    if (this.tunnelStartPromise) return this.tunnelStartPromise;

    this.tunnelStartPromise = (async () => {
      try {
        const port = await this.ensureStaticPreviewServer();
        const bin = await this.deps.ensureCloudflaredBin();

        if (this.tunnelProc) {
          try {
            this.tunnelProc.kill('SIGTERM');
          } catch {
            // ignore
          }
          this.tunnelProc = null;
        }

        const metricsPort = await findAvailablePort(20285);
        const proc = spawn(
          bin,
          [
            'tunnel',
            '--no-autoupdate',
            '--protocol',
            'http2',
            '--retries',
            '12',
            '--metrics',
            `127.0.0.1:${metricsPort}`,
            '--url',
            `http://127.0.0.1:${port}`,
          ],
          { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        this.tunnelProc = proc;

        const url = await new Promise<string | null>((resolve) => {
          let done = false;
          let foundUrl: string | null = null;
          let registered = false;

          const finish = (u: string | null) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(u);
          };

          const timer = setTimeout(() => finish(foundUrl), 16000);
          const onData = (buf: Buffer) => {
            const text = buf.toString('utf8');
            const m = text.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
            if (m) {
              foundUrl = m[0];
              this.previewTunnelUrl = foundUrl;
            }
            if (text.includes('Registered tunnel connection')) {
              registered = true;
            }
            if (foundUrl && registered) finish(foundUrl);
          };

          proc.stdout?.on('data', onData);
          proc.stderr?.on('data', onData);
          proc.once('exit', () => {
            if (this.tunnelProc === proc) {
              this.tunnelProc = null;
              this.previewTunnelUrl = null;
            }
            finish(foundUrl);
          });
        });

        this.previewTunnelUrl = url;
        return url;
      } catch (err) {
        console.error('[whatsapp] Preview tunnel failed:', err);
        return null;
      } finally {
        this.tunnelStartPromise = null;
      }
    })();

    return this.tunnelStartPromise;
  }

  private async runOpenCodeSessionTurn(opts: {
    sessionId: string;
    directory: string;
    promptText: string;
    systemPrompt?: string;
    timeoutMs?: number;
    typingJid?: string;
  }): Promise<string> {
    const base = this.deps.getOpencodeBaseUrl();
    const auth = this.deps.getAuthHeader();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = auth;
    const dirQuery = encodeURIComponent(opts.directory);

    let beforeCount = 0;
    try {
      const preRes = await fetch(`${base}/session/${opts.sessionId}/message?directory=${dirQuery}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (preRes.status === 404 || preRes.status === 410) {
        throw new Error(`SESSION_NOT_FOUND_${preRes.status}`);
      }
      if (preRes.ok) {
        const preData = (await preRes.json()) as unknown;
        if (Array.isArray(preData)) beforeCount = preData.length;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('SESSION_NOT_FOUND_')) throw err;
    }

    const promptBody: Record<string, unknown> = {
      parts: [{ type: 'text', text: opts.promptText }],
    };
    if (opts.systemPrompt) {
      promptBody.system = opts.systemPrompt;
    }

    let promptRes: Response;
    try {
      promptRes = await fetchWithRetry(`${base}/session/${opts.sessionId}/prompt_async?directory=${dirQuery}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(promptBody),
        signal: AbortSignal.timeout(35_000),
      }, 3, 1200);
    } catch (netErr) {
      throw new Error(`OpenCode connection error (socket hang up / timeout): ${netErr instanceof Error ? netErr.message : 'network error'}`);
    }
    if (promptRes.status === 404 || promptRes.status === 410) {
      throw new Error(`SESSION_NOT_FOUND_${promptRes.status}`);
    }
    if (!promptRes.ok) {
      const errBody = await promptRes.text().catch(() => '');
      throw new Error(
        `OpenCode gagal memulai proses (${promptRes.status})${errBody ? `: ${errBody.slice(0, 200)}` : ''}`,
      );
    }

    const timeoutMs = opts.timeoutMs ?? 240_000;
    const deadline = Date.now() + timeoutMs;
    let sawBusy = false;
    let lastTypingAt = 0;
    const repliedPerms = new Set<string>();

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 900));

      if (opts.typingJid && this.sock && this.status === 'connected' && Date.now() - lastTypingAt > 6500) {
        lastTypingAt = Date.now();
        void this.sock.sendPresenceUpdate('composing', opts.typingJid).catch(() => {});
      }

      // Auto-approve workspace permissions scoped strictly to this autonomous WA session
      try {
        const permRes = await fetch(`${base}/permission?directory=${dirQuery}`, {
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        if (permRes.ok) {
          const perms = (await permRes.json()) as Array<{ id?: string; sessionID?: string }>;
          if (Array.isArray(perms)) {
            for (const perm of perms) {
              if (perm?.id && perm.sessionID === opts.sessionId && !repliedPerms.has(perm.id)) {
                repliedPerms.add(perm.id);
                void fetch(`${base}/permission/${encodeURIComponent(perm.id)}/reply?directory=${dirQuery}`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ reply: 'always' }),
                  signal: AbortSignal.timeout(10_000),
                }).catch(() => {});
              }
            }
          }
        }
      } catch {
        // ignore transient permission poll error
      }

      let sessionType: string | undefined;
      try {
        const statusRes = await fetch(`${base}/session/status?directory=${dirQuery}`, {
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        if (statusRes.ok) {
          const statusMap = (await statusRes.json()) as Record<string, { type?: string }>;
          sessionType = statusMap?.[opts.sessionId]?.type;
          if (sessionType && sessionType !== 'idle') {
            sawBusy = true;
          }
        }
      } catch {
        // ignore transient status poll error
      }

      let msgs: Array<{
        info?: {
          role?: string;
          time?: { completed?: number };
          error?: { data?: { message?: string }; name?: string };
        };
        parts?: Array<{ type?: string; text?: string }>;
      }> = [];
      try {
        const msgsRes = await fetch(`${base}/session/${opts.sessionId}/message?directory=${dirQuery}`, {
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        if (msgsRes.ok) {
          const parsed = (await msgsRes.json()) as unknown;
          if (Array.isArray(parsed)) {
            msgs = parsed;
          }
        }
      } catch {
        // ignore transient message poll error
      }

      const newMsgs = msgs.slice(beforeCount);
      const newAssistantMsgs = newMsgs.filter((m) => m.info?.role === 'assistant');
      const lastNewAssistant = newAssistantMsgs[newAssistantMsgs.length - 1];
      const isIdleNow =
        sessionType === 'idle' ||
        (!sessionType && (sawBusy || Boolean(lastNewAssistant?.info?.time?.completed)));

      if (isIdleNow && lastNewAssistant && lastNewAssistant.info?.time?.completed) {
        const lastText = (lastNewAssistant.parts || [])
          .filter((p) => p.type === 'text')
          .map((p) => p.text || '')
          .join('\n')
          .trim();
        const fallbackText =
          lastText ||
          newAssistantMsgs
            .flatMap((m) => m.parts || [])
            .filter((p) => p.type === 'text')
            .map((p) => p.text || '')
            .join('\n')
            .trim();

        if (!fallbackText && lastNewAssistant.info?.error) {
          const errMsg =
            lastNewAssistant.info.error.data?.message ||
            lastNewAssistant.info.error.name ||
            'OpenCode mengalami error saat memproses';
          throw new Error(errMsg);
        }

        return fallbackText;
      }
    }

    void fetch(`${base}/session/${opts.sessionId}/abort?directory=${dirQuery}`, {
      method: 'POST',
      headers,
    }).catch(() => {});
    throw new Error('Waktu pemrosesan AI habis sebelum selesai');
  }

  private async createBuyerSession(jid: string, buyerName: string): Promise<string> {
    const base = this.deps.getOpencodeBaseUrl();
    const auth = this.deps.getAuthHeader();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = auth;
    const dirQuery = encodeURIComponent(this.deps.workspaceRoot);

    const sessionRes = await fetch(`${base}/session?directory=${dirQuery}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: `WA: ${buyerName} (${jidToPhone(jid)})` }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!sessionRes.ok) {
      throw new Error(`Gagal membuat sesi chat OpenCode (${sessionRes.status})`);
    }
    const sessionData = (await sessionRes.json()) as { id?: string };
    const sessionId = sessionData?.id;
    if (!sessionId) throw new Error('Gagal membuat sesi chat OpenCode');
    this.buyerSessionIds.set(jid, sessionId);
    this.saveBuyerSessions();
    return sessionId;
  }

  private async askBuyerAgentSession(opts: {
    jid: string;
    buyerName: string;
    promptText: string;
    systemPrompt: string;
    timeoutMs?: number;
    typing?: boolean;
  }): Promise<string> {
    const ready = await this.deps.ensureUpstreamReady(45000, 1);
    if (!ready) throw new Error('OpenCode engine belum siap');

    let sessionId = this.buyerSessionIds.get(opts.jid);
    if (!sessionId) {
      sessionId = await this.createBuyerSession(opts.jid, opts.buyerName);
    }

    try {
      return await this.runOpenCodeSessionTurn({
        sessionId,
        directory: this.deps.workspaceRoot,
        promptText: opts.promptText,
        systemPrompt: opts.systemPrompt,
        timeoutMs: opts.timeoutMs ?? 240_000,
        typingJid: opts.typing ? opts.jid : undefined,
      });
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('SESSION_NOT_FOUND_')) {
        this.buyerSessionIds.delete(opts.jid);
        this.saveBuyerSessions();
        const freshSessionId = await this.createBuyerSession(opts.jid, opts.buyerName);
        return await this.runOpenCodeSessionTurn({
          sessionId: freshSessionId,
          directory: this.deps.workspaceRoot,
          promptText: opts.promptText,
          systemPrompt: opts.systemPrompt,
          timeoutMs: opts.timeoutMs ?? 240_000,
          typingJid: opts.typing ? opts.jid : undefined,
        });
      }
      throw err;
    }
  }

  private async getBuyerConversationDigest(jid: string): Promise<string> {
    const sessionId = this.buyerSessionIds.get(jid);
    if (!sessionId) return '';
    try {
      const ready = await this.deps.ensureUpstreamReady(15000, 1);
      if (!ready) return '';
      const base = this.deps.getOpencodeBaseUrl();
      const auth = this.deps.getAuthHeader();
      const headers: Record<string, string> = {};
      if (auth) headers.Authorization = auth;
      const dirQuery = encodeURIComponent(this.deps.workspaceRoot);

      const res = await fetch(`${base}/session/${sessionId}/message?directory=${dirQuery}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return '';
      const msgs = (await res.json()) as Array<{
        info?: { role?: string };
        parts?: Array<{ type?: string; text?: string }>;
      }>;
      if (!Array.isArray(msgs) || msgs.length === 0) return '';

      const lines: string[] = [];
      for (const m of msgs.slice(-16)) {
        const role = m.info?.role === 'user' ? 'Klien' : 'Developer';
        const rawText = (m.parts || [])
          .filter((p) => p.type === 'text')
          .map((p) => p.text || '')
          .join(' ')
          .replace(INTERNAL_TAG_RE, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!rawText || rawText.startsWith('(Kejadian internal:')) continue;
        lines.push(`${role}: ${rawText.slice(0, 320)}`);
      }
      return lines.join('\n').slice(-3200);
    } catch {
      return '';
    }
  }

  private buildBuyerSystemPrompt(buyerName: string, jid: string, phone: string): string {
    const buyerProjects = this.projects.filter(
      (p) => p.buyerJid === jid || p.buyerPhone === phone,
    );
    const activeOrder = buyerProjects.find(
      (p) => p.status === 'proses' || p.status === 'pending',
    );
    const targetOrder = activeOrder || buyerProjects[0];
    const recentProjectsInfo = buyerProjects
      .slice(0, 3)
      .map(
        (p) =>
          `- ${p.id}: "${p.projectName}" (status=${p.status}, zipSent=${p.zipSent ? 'ya' : 'belum'}${p.cloudflareUrl ? `, url=${p.cloudflareUrl}` : ''}${p.sourceSessionDir ? `, zipReady=ya` : ''})`,
      )
      .join('\n');

    const basePersona = `Kamu bukan asisten AI dan bukan bot CS. Kamu developer freelance / admin web manusia beneran yang lagi bales chat WhatsApp klien langsung dari HP.

CARA NGETIK WAJIB (BIAR 100% KAYA ORANG ASLI NGETIK DI WA):
1. DILARANG pakai format Markdown apapun: JANGAN pakai **tebal**, JANGAN pakai *miring*, JANGAN pakai bullet (- / •) atau numbering list (1. 2. 3.), JANGAN pakai tanda strip panjang (—). Ketik plain text biasa aja kayak orang ngetik di WA.
2. Balas SINGKAT & NATURAL: cukup 1–3 kalimat pendek per pesan. Jangan pernah ngirim esai panjang atau ceramah kecuali klien memang maksa nanya detail banget. Kalau mau misahin 2 pikiran singkat biar berasa chat beneran, pisahin pakai pemisah baris \`\\n---\\n\` (maksimal 2 bubble aja).
3. DILARANG frasa bot/AI: haram hukumnya bilang "Tentu!", "Baik kak, terima kasih telah menghubungi...", "Berikut beberapa opsi...", "Saya siap membantu", "Ada lagi yang bisa dibantu?". Langsung nyambung aja kayak orang ngobrol: "siap kak", "boleh bgt", "bentar ya", "aman", "iya bisa kok", "gimana kira2?".
4. Ikuti gaya bahasa klien: kalau klien santai / huruf kecil / pake "aku-kamu" atau "gue-lo" atau "mas/kak/bro", ikuti dengan wajar & luwes (tanda baca santai aja, nggak usah kaku tiap kalimat dikasih titik).
5. Jangan pernah sebut kata "tag", "JSON", "dashboard", "prompt", "sistem otomatis", atau mengaku sebagai AI.

INFO HARGA & PAKET RESMI:
- Harga pembuatan website: Rp 20.000 (20k), SUDAH TERMASUK FREE HOSTING.
- Kalau klien tanya harga, tarif, atau nanya soal hosting, jawab santai & jelas bahwa harganya Rp 20.000 (20k) dan sudah termasuk free hosting.

ALUR KERJA PROYEK KAMU:
- Tugasmu di chat ini HANYA ngobrol, negosiasi, menerima orderan, dan merangkum semua fitur atau revisi yang klien mau supaya bisa langsung dikerjain (kamu BUKAN yang ngerjain langsung detik itu juga di chat).
- Sambil ngobrol santai, pastiin kamu tau: ini web/app tentang apa, nama brand/usahanya, fitur apa aja yang dimau, sama gaya tampilan/warna kesukaan klien (gausah nanya sekaligus kayak formulir, selipin santai aja di obrolan).
- Nanti kalau preview link trycloudflare.com sudah dikirim ke klien, kamu temenin klien ngecek hasilnya dan catat lengkap kalau ada revisi atau langsung kirim ZIP kalau klien udah oke dan file ZIP-nya sudah siap.

AKSI TERSEMBUNYI (tulis diam-diam di baris paling akhir HANYA kalau kondisinya pas, jangan disebut di chat):
- Kirim gambar ke klien (misalnya contoh referensi/desain/gambar dari file workspace/URL/generate AI):
  [[SEND_IMAGE:{"path":"relative/path.png","caption":"..."}]] atau [[SEND_IMAGE:{"url":"https://...","caption":"..."}]] atau [[SEND_IMAGE:{"generate":"English prompt","caption":"..."}]]
- Kirim ulang file ZIP proyek atau file/folder workspace kalau klien minta & file-nya tersedia:
  [[SEND_ZIP:{"projectId":"ID_PROYEK","caption":"..."}]] atau [[SEND_ZIP:{"path":"relative/path","fileName":"paket.zip","caption":"..."}]]${
    recentProjectsInfo ? `\n\nORDER KLIEN INI YANG TERCATAT:\n${recentProjectsInfo}` : ''
  }`;

    if (targetOrder) {
      const previewStatus = targetOrder.cloudflareUrl
        ? `link preview sudah dikirim: ${targetOrder.cloudflareUrl}`
        : 'proyek sedang dikerjakan, link preview belum dikirim';
      const clientOkRule =
        targetOrder.status !== 'selesai'
          ? `- Kalau link preview sudah dikasih & klien bilang sudah cocok / oke / fix / acc / minta file jadinya, balas santai di chat lalu taruh di baris paling akhir:\n[[CLIENT_OK:{"projectId":"${targetOrder.id}"}]]\n`
          : '';
      return `${basePersona}

ORDER TERCATAT KLIEN INI:
- ID: ${targetOrder.id}
- Nama: ${targetOrder.buyerName}
- Proyek: ${targetOrder.projectName}
- Status: ${targetOrder.status} (${previewStatus})
- ZIP: ${targetOrder.zipSent ? 'sudah dikirim' : targetOrder.sourceSessionDir ? 'siap dikirim' : 'belum disiapkan'}

ATURAN LANJUTAN ORDER (diam-diam di baris paling akhir HANYA jika pas):
${clientOkRule}- Kalau klien minta REVISI / ubahan / perbaikan / tambah fitur pada proyek "${targetOrder.projectName}" (baik masih dikerjakan, setelah cek preview, maupun yang sudah selesai), tanggepin santai ("oke siap aku catat dulu ya revisinya") lalu WAJIB rangkum jelas poin-poin revisinya di baris paling akhir:
[[REVISE_PROJECT:{"projectId":"${targetOrder.id}","revision":"rangkuman singkat keseluruhan revisi","points":["Poin revisi spesifik 1","Poin revisi spesifik 2"]}]]
- Hanya jika klien jelas-jelas mau pesan WEBSITE/PROYEK BARU terpisah dari proyek di atas dan sudah deal, balas santai lalu taruh di baris paling akhir:
[[APPROVE_PROJECT:{"buyerName":"Nama Klien","projectName":"Nama Proyek Baru","features":["Fitur 1","Fitur 2"],"designBrief":"Ringkasan gaya desain, warna, brand, detail penting"}]]`;
    }

    return `${basePersona}

KONDISI SAAT INI:
Klien (${buyerName}) belum punya proyek aktif.
Ngobrol & negosiasi santai dulu (kalau tanya harga, infoin 20k sudah free hosting). JANGAN langsung deal pas baru nanya-nanya.
Hanya kalau klien udah bener-bener fix / deal / gas / sepakat mau order, balas santai kayak manusia beneran (bilang langsung dicatat & mulai dikerjain, nanti dikabari pas link preview-nya udah jadi), lalu di baris paling akhir WAJIB rangkum lengkap semua fitur & catatan klien ke tag ini:
[[APPROVE_PROJECT:{"buyerName":"Nama Klien","projectName":"Nama Proyek","features":["Fitur spesifik 1","Fitur spesifik 2","Fitur spesifik 3"],"designBrief":"Ringkasan gaya desain, warna, brand, harga/konten penting yang dibahas klien"}]]`;
  }

  private sanitizeHumanWaText(raw: string): string {
    return (raw || '')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/__([^_\n]+)__/g, '$1')
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,!?)])/g, '$1$2')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
      .replace(/^\s*[-*•]\s+/gm, '')
      .replace(/^\s*\d+[.)]\s+(?=[A-Za-z])/gm, '')
      .replace(/—/g, ', ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private splitHumanWaBubbles(raw: string): string[] {
    const cleaned = this.sanitizeHumanWaText(raw);
    if (!cleaned) return [];
    const explicit = cleaned
      .split(/\n\s*---\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (explicit.length > 1) return explicit.slice(0, 3);
    return [cleaned];
  }

  private async sendWaText(jid: string, text: string): Promise<void> {
    if (!this.sock || this.status !== 'connected') return;
    const bubbles = this.splitHumanWaBubbles(text);
    for (let i = 0; i < bubbles.length; i += 1) {
      if (i > 0) {
        void this.sock.sendPresenceUpdate('composing', jid).catch(() => {});
        const delayMs = Math.min(1300, Math.max(550, bubbles[i].length * 14));
        await new Promise((r) => setTimeout(r, delayMs));
      }
      await this.sock.sendMessage(jid, { text: bubbles[i] });
    }
  }

  private resolveSafeWorkspacePath(rawPath: string, buyerJid?: string): string | null {
    const cleaned = (rawPath || '').trim().replace(/^\.\//, '').replace(/^\/+/, '');
    if (!cleaned) return null;
    const rootResolved = path.resolve(this.deps.workspaceRoot);
    const candidate = path.resolve(rootResolved, cleaned);
    if (
      (candidate === rootResolved || candidate.startsWith(`${rootResolved}${path.sep}`)) &&
      !candidate.startsWith(`${this.authDir}${path.sep}`) &&
      candidate !== this.authDir &&
      fs.existsSync(candidate)
    ) {
      return candidate;
    }

    // Fallback: check inside buyer's latest project folder if buyerJid was provided
    if (buyerJid) {
      const phone = jidToPhone(buyerJid);
      const buyerProject = this.projects.find(
        (p) => p.buyerJid === buyerJid || p.buyerPhone === phone,
      );
      if (buyerProject) {
        const projectDir = this.getProjectDir(buyerProject.id);
        if (projectDir) {
          const inProj = path.resolve(projectDir, cleaned);
          if (inProj.startsWith(`${projectDir}${path.sep}`) && fs.existsSync(inProj)) {
            return inProj;
          }
        }
      }
    }
    return null;
  }

  private async convertSvgBufferToPng(svgBuffer: Buffer): Promise<Buffer> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'horus-wa-svg-'));
    const inFile = path.join(tmpDir, 'in.svg');
    const outFile = path.join(tmpDir, 'out.png');
    try {
      fs.writeFileSync(inFile, svgBuffer);
      await new Promise<void>((resolve, reject) => {
        execFile(
          'convert',
          ['-background', 'none', '-density', '200', inFile, outFile],
          { timeout: 15_000 },
          (err) => (err ? reject(err) : resolve()),
        );
      });
      if (!fs.existsSync(outFile)) throw new Error('SVG conversion produced no PNG');
      return fs.readFileSync(outFile);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  private async fetchPublicImageBuffer(imageUrl: string): Promise<Buffer> {
    const parsed = new URL(imageUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Hanya URL gambar http/https yang diizinkan');
    }
    await resolvePublicHost(parsed.hostname);

    const res = await fetch(parsed.href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(25_000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; HorusMediaFetcher/1.0)',
        Accept: 'image/*,*/*;q=0.8',
      },
    });
    if (!res.ok) {
      throw new Error(`Gagal mengunduh gambar (${res.status})`);
    }
    const finalParsed = new URL(res.url || parsed.href);
    await resolvePublicHost(finalParsed.hostname);

    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > 15 * 1024 * 1024) {
      throw new Error('Ukuran gambar tidak valid atau melebihi 15MB');
    }
    const buf = Buffer.from(ab);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('svg') || buf.subarray(0, 200).toString('utf8').includes('<svg')) {
      return await this.convertSvgBufferToPng(buf);
    }
    return buf;
  }

  private async generateAiImageBuffer(prompt: string): Promise<Buffer> {
    const cleanPrompt = prompt.trim().slice(0, 500);
    if (!cleanPrompt) throw new Error('Prompt gambar kosong');
    const encoded = encodeURIComponent(cleanPrompt);
    const candidates = [
      `https://image.pollinations.ai/prompt/${encoded}?nologo=true&width=1024&height=1024`,
      `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024`,
    ];
    let lastErr: unknown = null;
    for (const url of candidates) {
      try {
        return await this.fetchPublicImageBuffer(url);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Gagal membuat gambar AI');
  }

  public async captureProjectScreenshotBuffer(
    projectId: string,
    device: 'desktop' | 'mobile' = 'desktop',
  ): Promise<Buffer | null> {
    const projectDir = this.getProjectDir(projectId);
    if (!projectDir || !fs.existsSync(path.join(projectDir, 'index.html'))) return null;

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'horus-wa-shot-'));
    try {
      const port = await this.ensureStaticPreviewServer();
      const loopbackResolver: HostResolver = async (hostname) => {
        if (hostname === '127.0.0.1' || hostname === 'localhost') return '127.0.0.1';
        throw new Error('Only local preview host allowed');
      };
      const result = await captureWeb(
        {
          url: `http://127.0.0.1:${port}/p/${projectId}/`,
          kind: 'screenshot',
          device,
          outDir: tmpOut,
        },
        loopbackResolver,
      );
      const preferred =
        result.files.find((f) => f.endsWith('-view.jpg')) ||
        result.files.find((f) => f.endsWith('.jpg') || f.endsWith('.png'));
      if (!preferred) return null;
      const absShot = path.join(tmpOut, preferred);
      return fs.existsSync(absShot) ? fs.readFileSync(absShot) : null;
    } catch {
      return null;
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  }

  public async sendImageToJid(opts: {
    jid: string;
    path?: string;
    url?: string;
    generate?: string;
    projectId?: string;
    device?: 'desktop' | 'mobile';
    caption?: string;
  }): Promise<void> {
    if (!this.sock || this.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung');
    }

    let imgBuffer: Buffer | null = null;
    if (opts.projectId) {
      imgBuffer = await this.captureProjectScreenshotBuffer(
        opts.projectId,
        opts.device === 'mobile' ? 'mobile' : 'desktop',
      );
      if (!imgBuffer) {
        throw new Error('Screenshot browser proyek belum tersedia');
      }
    } else if (opts.path) {
      const target = this.resolveSafeWorkspacePath(opts.path, opts.jid);
      if (!target || !fs.statSync(target).isFile()) {
        throw new Error(`File gambar tidak ditemukan: ${opts.path}`);
      }
      const ext = path.extname(target).toLowerCase();
      const rawBuf = fs.readFileSync(target);
      if (ext === '.svg') {
        imgBuffer = await this.convertSvgBufferToPng(rawBuf);
      } else if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
        imgBuffer = rawBuf;
      } else {
        throw new Error(`Format file bukan gambar: ${ext || 'unknown'}`);
      }
    } else if (opts.url) {
      imgBuffer = await this.fetchPublicImageBuffer(opts.url);
    } else if (opts.generate) {
      imgBuffer = await this.generateAiImageBuffer(opts.generate);
    } else {
      throw new Error('Sumber gambar tidak lengkap');
    }

    await this.sock.sendMessage(opts.jid, {
      image: imgBuffer,
      ...(opts.caption?.trim() ? { caption: opts.caption.trim().slice(0, 1000) } : {}),
    });
  }

  public async sendZipToJid(opts: {
    jid: string;
    projectId?: string;
    path?: string;
    fileName?: string;
    caption?: string;
    markFinalIfProject?: boolean;
  }): Promise<void> {
    if (!this.sock || this.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung');
    }

    const phone = jidToPhone(opts.jid);
    const resolvedProjectId =
      opts.projectId ||
      (!opts.path
        ? this.projects.find((p) => {
            if (p.buyerJid !== opts.jid && p.buyerPhone !== phone) return false;
            const d = this.getProjectDir(p.id);
            return Boolean(d && fs.existsSync(path.join(d, 'index.html')));
          })?.id
        : undefined);

    if (resolvedProjectId) {
      const zipResult = await this.buildProjectZipBuffer(resolvedProjectId);
      if (!zipResult) throw new Error('File proyek belum tersedia untuk dikirim sebagai ZIP');
      const finalFileName = opts.fileName?.trim()
        ? `${toSafeSlug(opts.fileName.replace(/\.zip$/i, ''))}.zip`
        : zipResult.fileName;

      await this.sock.sendMessage(opts.jid, {
        document: zipResult.buffer,
        mimetype: 'application/zip',
        fileName: finalFileName,
        ...(opts.caption?.trim() ? { caption: opts.caption.trim().slice(0, 1000) } : {}),
      });

      const proj = this.getProject(resolvedProjectId);
      if (proj) {
        proj.zipSent = true;
        if (opts.markFinalIfProject !== false) {
          proj.status = 'selesai';
          proj.clientApprovedFinal = true;
        }
        proj.updatedAt = new Date().toISOString();
        this.saveProjects();
      }
      return;
    }

    if (!opts.path) {
      throw new Error('Path folder/file atau ID proyek wajib diisi untuk mengirim ZIP');
    }

    const target = this.resolveSafeWorkspacePath(opts.path, opts.jid);
    if (!target) {
      throw new Error(`File/folder tidak ditemukan: ${opts.path}`);
    }

    const stat = fs.statSync(target);
    let buffer: Buffer;
    let fileName: string;

    if (stat.isFile() && path.extname(target).toLowerCase() === '.zip') {
      buffer = fs.readFileSync(target);
      fileName = opts.fileName?.trim() || path.basename(target);
    } else {
      const zip = new JSZip();
      if (stat.isFile()) {
        zip.file(path.basename(target), fs.readFileSync(target));
        fileName =
          opts.fileName?.trim() || `${toSafeSlug(path.parse(target).name || 'horus-file')}.zip`;
      } else {
        const walk = (dir: string, relBase = '') => {
          const entries = fs.readdirSync(dir, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const abs = path.join(dir, entry.name);
            const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
              walk(abs, rel);
            } else if (entry.isFile()) {
              zip.file(rel, fs.readFileSync(abs));
            }
          }
        };
        walk(target);
        fileName =
          opts.fileName?.trim() || `${toSafeSlug(path.basename(target) || 'horus-bundle')}.zip`;
      }
      buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    }

    if (!fileName.toLowerCase().endsWith('.zip')) {
      fileName = `${fileName}.zip`;
    }

    await this.sock.sendMessage(opts.jid, {
      document: buffer,
      mimetype: 'application/zip',
      fileName,
      ...(opts.caption?.trim() ? { caption: opts.caption.trim().slice(0, 1000) } : {}),
    });
  }

  public async sendDirectMessage(opts: {
    target: string;
    message: string;
  }): Promise<{ jid: string; recipient: string; phone: string }> {
    const rawTarget = (opts.target || '').trim();
    const text = (opts.message || '').trim();
    if (!rawTarget) throw new Error('Tujuan WhatsApp belum diisi.');
    if (!text) throw new Error('Isi pesan WhatsApp kosong.');

    // Resolve recipient JID from recent chats, projects, or raw phone number
    let matchedJid = '';
    let recipientName = rawTarget;
    const lowered = rawTarget.toLowerCase();

    const fromChat = this.recentChats.find(
      (c) =>
        c.jid === rawTarget ||
        (c.buyerName && c.buyerName.toLowerCase().includes(lowered)) ||
        (c.phone && c.phone.includes(rawTarget.replace(/\D/g, '') || '__none__')),
    );
    if (fromChat) {
      matchedJid = fromChat.jid;
      recipientName = fromChat.buyerName || fromChat.phone || rawTarget;
    }

    if (!matchedJid) {
      const fromProject = this.projects.find(
        (p) =>
          p.buyerJid === rawTarget ||
          (p.buyerName && p.buyerName.toLowerCase().includes(lowered)) ||
          (p.buyerPhone && p.buyerPhone.includes(rawTarget.replace(/\D/g, '') || '__none__')),
      );
      if (fromProject) {
        matchedJid = fromProject.buyerJid;
        recipientName = fromProject.buyerName || fromProject.buyerPhone || rawTarget;
      }
    }

    if (!matchedJid) {
      const digits = sanitizePhoneNumber(rawTarget);
      if (digits.length >= 8 && digits.length <= 16) {
        matchedJid = `${digits}@s.whatsapp.net`;
        recipientName = digits;
      }
    }

    const phone = matchedJid ? jidToPhone(matchedJid) : sanitizePhoneNumber(rawTarget);

    if (!this.sock || this.status !== 'connected') {
      const err = new Error(
        'WhatsApp belum terhubung di Horus. Hubungkan dulu lewat menu WhatsApp, atau gunakan tautan langsung.',
      ) as Error & { code?: string; phone?: string };
      err.code = 'WA_NOT_CONNECTED';
      err.phone = phone;
      throw err;
    }

    if (!matchedJid) {
      throw new Error(`Kontak "${rawTarget}" belum ditemukan. Sebutkan nomor WhatsApp lengkapnya.`);
    }

    await this.sock.sendMessage(matchedJid, { text: text.slice(0, 3000) });
    return { jid: matchedJid, recipient: recipientName, phone };
  }

  private resolveSafeZipSourceDir(dirPath?: string | null): string | null {
    if (!dirPath || typeof dirPath !== 'string') return null;
    const trimmed = dirPath.trim();
    if (!trimmed) return null;
    const rootResolved = path.resolve(this.deps.workspaceRoot);
    const candidate = path.isAbsolute(trimmed)
      ? path.resolve(trimmed)
      : path.resolve(rootResolved, trimmed.replace(/^\.\//, ''));
    if (
      (candidate === rootResolved || candidate.startsWith(`${rootResolved}${path.sep}`)) &&
      !candidate.startsWith(`${this.authDir}${path.sep}`) &&
      candidate !== this.authDir &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isDirectory()
    ) {
      return candidate;
    }
    return null;
  }

  public async buildProjectZipBuffer(
    projectId: string,
    sessionDirOverride?: string,
  ): Promise<{ buffer: Buffer; fileName: string } | null> {
    const project = this.getProject(projectId);
    if (!project) return null;

    const sourceDir =
      this.resolveSafeZipSourceDir(sessionDirOverride) ||
      this.resolveSafeZipSourceDir(project.sourceSessionDir) ||
      this.getProjectDir(projectId);

    if (!sourceDir || !fs.existsSync(sourceDir)) return null;

    const zip = new JSZip();
    let fileCount = 0;
    const walk = (dir: string, relBase = '') => {
      if (fileCount >= 1800) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
        const abs = path.join(dir, entry.name);
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(abs, rel);
        } else if (entry.isFile()) {
          zip.file(rel, fs.readFileSync(abs));
          fileCount += 1;
          if (fileCount >= 1800) return;
        }
      }
    };
    walk(sourceDir);
    if (fileCount === 0) return null;

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    return {
      buffer,
      fileName: `${toSafeSlug(project.projectName)}.zip`,
    };
  }

  public async sendProjectZipToBuyer(
    projectId: string,
    skipBuyerQueue = false,
    sessionDirOverride?: string,
  ): Promise<WaProjectRecord> {
    const project = this.getProject(projectId);
    if (!project) throw new Error('Proyek tidak ditemukan');

    if (sessionDirOverride) {
      const safeDir = this.resolveSafeZipSourceDir(sessionDirOverride);
      if (!safeDir) throw new Error('Folder sesi chat tidak valid');
      project.sourceSessionDir = safeDir;
    }

    const zipResult = await this.buildProjectZipBuffer(projectId, sessionDirOverride);
    if (!zipResult) {
      throw new Error('Pilih sesi chat proyek terlebih dahulu agar file ZIP bisa dibuat.');
    }

    if (this.sock && this.status === 'connected' && project.buyerJid) {
      let caption = `ini file zip ${project.projectName} ya kak`;
      try {
        const phone = jidToPhone(project.buyerJid);
        const generateCaption = () =>
          this.askBuyerAgentSession({
            jid: project.buyerJid,
            buyerName: project.buyerName,
            systemPrompt: this.buildBuyerSystemPrompt(project.buyerName, project.buyerJid, phone),
            promptText: `(Kejadian internal: sekarang kamu ngirim file ZIP final ${zipResult.fileName} untuk proyek "${project.projectName}" ke WhatsApp klien. Tulis satu caption singkat banget & natural kayak manusia asli di WA, tanpa markdown/bullet, tanpa tag.)`,
            timeoutMs: 60_000,
          });

        const aiCaption = skipBuyerQueue
          ? await generateCaption()
          : await this.enqueueForBuyer(project.buyerJid, generateCaption);
        const cleanCaption = this.sanitizeHumanWaText(aiCaption.replace(INTERNAL_TAG_RE, ''));
        if (cleanCaption) caption = cleanCaption;
      } catch {
        // keep casual fallback caption
      }

      await this.sock.sendMessage(project.buyerJid, {
        document: zipResult.buffer,
        mimetype: 'application/zip',
        fileName: zipResult.fileName,
        caption,
      });
    }

    project.status = 'selesai';
    project.clientApprovedFinal = true;
    project.zipSent = true;
    project.updatedAt = new Date().toISOString();
    this.saveProjects();
    return project;
  }

  private normalizeProjectEntryRoot(projectDir: string): void {
    const rootIndex = path.join(projectDir, 'index.html');
    if (fs.existsSync(rootIndex)) return;
    for (const candidateDir of ['dist', 'public', 'build', 'src']) {
      const subDir = path.join(projectDir, candidateDir);
      const subIndex = path.join(subDir, 'index.html');
      if (fs.existsSync(subIndex)) {
        const entries = fs.readdirSync(subDir, { withFileTypes: true });
        for (const entry of entries) {
          const srcPath = path.join(subDir, entry.name);
          const dstPath = path.join(projectDir, entry.name);
          if (!fs.existsSync(dstPath)) {
            fs.cpSync(srcPath, dstPath, { recursive: true });
          }
        }
        return;
      }
    }
  }

  private auditGeneratedProject(projectDir: string): { ok: boolean; issues: string[] } {
    this.normalizeProjectEntryRoot(projectDir);
    const issues: string[] = [];
    const indexFile = path.join(projectDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
      issues.push('File index.html belum dibuat di root folder proyek.');
      return { ok: false, issues };
    }

    const html = fs.readFileSync(indexFile, 'utf8');
    if (html.trim().length < 1800) {
      issues.push('Konten index.html terlalu tipis/minimal. Lengkapi seluruh section halaman agar kaya konten dan siap produksi.');
    }

    const cssFile = path.join(projectDir, 'styles.css');
    const jsFile = path.join(projectDir, 'app.js');
    const css = fs.existsSync(cssFile) ? fs.readFileSync(cssFile, 'utf8') : '';
    const js = fs.existsSync(jsFile) ? fs.readFileSync(jsFile, 'utf8') : '';
    const combinedStyles = `${html}\n${css}`;
    const combinedScripts = `${html}\n${js}`;

    if (/(?:href|src)=["']\/(?:styles\.css|app\.js|assets\/)/i.test(html)) {
      issues.push('Ditemukan path absolut "/..." di HTML (harus diganti relatif "./styles.css", "./app.js", "./assets/...") agar preview subpath berfungsi.');
    }

    if (/(?:images\.unsplash\.com|via\.placeholder\.com|placeholder\.com|picsum\.photos)/i.test(html + css + js)) {
      issues.push('Ditemukan URL gambar eksternal rawan error (unsplash/placeholder/picsum). Ganti dengan SVG inline kustom, Canvas, atau visual CSS murni.');
    }

    if (/lorem ipsum|john doe|jane doe|acme corp/i.test(html)) {
      issues.push('Masih ada teks placeholder generik (Lorem Ipsum / John Doe / Acme). Ganti seluruhnya dengan copy Bahasa Indonesia asli sesuai proyek.');
    }

    if (!fs.existsSync(cssFile) && !/<style[\s>]/i.test(html)) {
      issues.push('Tidak ditemukan styles.css maupun style stylesheet.');
    }

    if (!/@keyframes\s+/i.test(combinedStyles)) {
      issues.push('Belum ada CSS @keyframes untuk animasi penuh (hero entrance, ambient motion, micro-interaction). Wajib ditambahkan.');
    }

    if (!/prefers-reduced-motion/i.test(combinedStyles)) {
      issues.push('Belum ada @media (prefers-reduced-motion: reduce) pada stylesheet.');
    }

    if (!/IntersectionObserver|data-reveal|scroll/i.test(`${combinedStyles}\n${combinedScripts}`)) {
      issues.push('Belum ada animasi scroll-reveal berbasis IntersectionObserver untuk memunculkan section secara dinamis saat di-scroll.');
    }

    if (fs.existsSync(jsFile)) {
      if (js.trim().length < 250) {
        issues.push('File app.js masih terlalu kosong; tambahkan logika interaktif nyata (filter/tab/kalkulator/modal/menu mobile/scroll reveal).');
      }
      try {
        new vm.Script(js, { filename: 'app.js' });
      } catch (syntaxErr) {
        issues.push(
          `Syntax error di app.js: ${syntaxErr instanceof Error ? syntaxErr.message : 'invalid JS'}`,
        );
      }
      if (/\balert\s*\(|\bconfirm\s*\(|\bprompt\s*\(/i.test(js)) {
        issues.push('Hindari window.alert/confirm/prompt di app.js; gunakan toast atau modal UI kustom.');
      }
    } else if (!/<script[\s>]/i.test(html)) {
      issues.push('Belum ada script JS interaktif (app.js) untuk animasi scroll dan kontrol interaktif.');
    }

    return { ok: issues.length === 0, issues };
  }

  public async sendPreviewToBuyer(
    projectId: string,
    opts?: { url?: string; revisionNote?: string },
  ): Promise<WaProjectRecord> {
    const project = this.getProject(projectId);
    if (!project) throw new Error('Proyek tidak ditemukan');

    let finalUrl = (opts?.url || project.cloudflareUrl || '').trim();
    if (finalUrl && !/^https?:\/\//i.test(finalUrl) && !finalUrl.startsWith('/')) {
      finalUrl = `https://${finalUrl}`;
    }
    if (!finalUrl) {
      throw new Error('Masukkan link Try Cloudflare / preview terlebih dahulu.');
    }

    project.cloudflareUrl = finalUrl.slice(0, 500);
    project.status = 'proses';
    project.revisionNote = null;
    project.revisionPoints = null;
    project.revisionUpdatedAt = null;
    project.updatedAt = new Date().toISOString();

    if (this.sock && this.status === 'connected' && project.buyerJid) {
      let previewMessage = `ini previewnya ya kak, coba cek dulu: ${project.cloudflareUrl}`;
      try {
        const phone = jidToPhone(project.buyerJid);
        const aiMsg = await this.enqueueForBuyer(project.buyerJid, () =>
          this.askBuyerAgentSession({
            jid: project.buyerJid,
            buyerName: project.buyerName,
            systemPrompt: this.buildBuyerSystemPrompt(project.buyerName, project.buyerJid, phone),
            promptText: `(Kejadian internal: pengerjaan/revisi proyek "${project.projectName}" untuk ${project.buyerName} sudah selesai dan kamu baru dapat link preview Cloudflare-nya: ${project.cloudflareUrl}. Kabari ${project.buyerName} langsung di WhatsApp dengan gaya chat manusia beneran yang santai & singkat (maksimal 2 kalimat, tanpa markdown/bullet), sertakan link ${project.cloudflareUrl} persis apa adanya, dan ajak cek apakah udah sesuai atau ada yang mau diubah. Jangan pakai tag apapun.)`,
            timeoutMs: 90_000,
            typing: true,
          }),
        );
        const cleanAiMsg = this.sanitizeHumanWaText(aiMsg.replace(INTERNAL_TAG_RE, ''));
        if (cleanAiMsg) {
          previewMessage = cleanAiMsg.includes(project.cloudflareUrl)
            ? cleanAiMsg
            : `${cleanAiMsg}\n${project.cloudflareUrl}`;
        }
      } catch {
        // use casual fallback
      }
      await this.sendWaText(project.buyerJid, previewMessage);
      project.previewSentToBuyer = true;
    }

    project.updatedAt = new Date().toISOString();
    this.saveProjects();
    return project;
  }

  public async processProjectWithAI(projectId: string, revisionNote?: string): Promise<WaProjectRecord> {
    const project = this.getProject(projectId);
    if (!project) throw new Error('Proyek tidak ditemukan');
    if (this.processingQueue.has(projectId)) return project;

    const projectDir = this.getProjectDir(projectId);
    if (!projectDir) throw new Error('ID proyek tidak valid');
    fs.mkdirSync(projectDir, { recursive: true });

    this.processingQueue.add(projectId);
    project.status = 'proses';
    project.buildError = null;
    project.updatedAt = new Date().toISOString();
    this.saveProjects();

    const ready = await this.deps.ensureUpstreamReady(45000, 1);
    if (!ready) {
      project.buildError = 'OpenCode engine belum siap';
      project.updatedAt = new Date().toISOString();
      this.saveProjects();
      this.processingQueue.delete(projectId);
      throw new Error('OpenCode engine belum siap');
    }

    const base = this.deps.getOpencodeBaseUrl();
    const auth = this.deps.getAuthHeader();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = auth;
    const dirQuery = encodeURIComponent(projectDir);

    let buildSessionId: string | null = null;

    try {
      const chatDigest = project.buyerJid
        ? await this.getBuyerConversationDigest(project.buyerJid)
        : '';

      const featureList =
        project.features.length > 0
          ? project.features.map((f, i) => `${i + 1}. ${f}`).join('\n')
          : '1. Landing page interaktif, showcase produk/layanan, dan alur konversi WhatsApp';

      const briefSection = project.designBrief
        ? `\nRingkasan Brief & Gaya yang Disepakati:\n${project.designBrief}`
        : '';
      const chatSection = chatDigest
        ? `\nKonteks Negosiasi WhatsApp Terakhir (gunakan nama brand, harga, produk, nuansa warna, & detail asli dari obrolan ini):\n${chatDigest}`
        : '';
      const revisionText = revisionNote
        ? `\n\nREVISI WAJIB DARI KLIEN (prioritas tertinggi — edit file yang sudah ada di folder kerja dan pertahankan yang sudah bagus):\n${revisionNote}`
        : '';

      const buildPrompt = `Kamu adalah Principal Creative Front-End Engineer & UI Designer kelas studio (bukan pembuat template generik).
Tugasmu: bangun/revisi aplikasi web lengkap yang benar-benar siap memukau klien "${project.buyerName}" untuk proyek "${project.projectName}".

FITUR WAJIB:
${featureList}${briefSection}${chatSection}${revisionText}

STANDAR KUALITAS STUDIO (MUTLAK — JANGAN DILANGGAR):
1. ANTI-SLOP KERAS:
   - DILARANG gradien ungu/biru generik AI (#6366f1 / #8b5cf6), glassmorphism murahan di semua card, layout klise "Hero tengah + 3 kotak sejajar", atau nama/teks dummy ("Lorem Ipsum", "John Doe", "Acme").
   - DILARANG memakai emoji (🚀, 🔥, ✨, 💎, dll.) sebagai ikon UI. Gunakan custom inline crisp SVG (<svg stroke-width="1.75">) yang tajam.
   - DILARANG URL gambar eksternal (unsplash.com, picsum, placeholder.com) karena sering gagal/terblokir. Bangun visual kaya memakai custom SVG scene/ilustrasi, HTML5 Canvas, atau CSS layered visual cards yang artistik.
   - Gunakan pasangan Google Fonts berkarakter yang sesuai domain bisnis lewat <link> di <head> (misal: Plus Jakarta Sans + Fraunces, Outfit + DM Sans, Cormorant Garamond + Manrope, atau JetBrains Mono tabular-nums untuk angka/harga).
   - Terapkan disiplin warna 60-30-10 dengan palet autentik sesuai bidang usaha klien dan kontras WCAG AA minimal 4.5:1.
   - Navbar atas wajib rapi 1 baris: Wordmark kiri — maksimal 4-5 nav link 1 baris — 1 tombol CTA utama + drawer menu mobile yang berfungsi penuh.
2. FULL ANIMASI WAJIB (SMOOTH 60FPS):
   - Hero Choreographed Entrance: saat pertama dimuat, headline (text-wrap: balance), deskripsi, CTA, dan visual hero masuk bertahap (@keyframes + cubic-bezier(0.22, 1, 0.36, 1)) disertai elemen visual yang hidup (ambient mesh motion / floating SVG / interactive parallax / marquee atau canvas halus). Pastikan elemen di atas lipatan layar (above-the-fold) langsung tampil tanpa bug opacity: 0.
   - Scroll-Triggered Reveal (IntersectionObserver): beri atribut [data-reveal] + stagger delay pada section, grid bento, item layanan/produk, testimoni, dan timeline agar terasa sangat hidup saat di-scroll. Sertakan fallback timer di JS agar elemen tidak pernah terjebak tersembunyi.
   - Micro-Interactions Taktil: efek hover lift halus, sheen/ripple pada tombol CTA, garis bawah animasi pada nav link, transisi tab/filter yang mulus, counter angka bergerak saat terlihat, dan modal/drawer/toast beranimasi.
   - Aksesibilitas: hanya animasikan transform & opacity (GPU compositor) dan sertakan @media (prefers-reduced-motion: reduce).
3. INTERAKTIVITAS NYATA (app.js):
   - Seluruh tombol, filter/tab kategori, pencarian, kalkulator harga/keranjang/simulasi, FAQ accordion, dan form pemesanan/konsultasi harus benar-benar bekerja di app.js dengan umpan balik UI nyata (toast/modal, BUKAN window.alert).
   - Copywriting wajib Bahasa Indonesia natural, persuasif, profesional, dan akurat sesuai bisnis klien.
4. STRUKTUR FILE & PREVIEW SUBPATH:
   - Tulis langsung di root folder kerja saat ini: ./index.html, ./styles.css, dan ./app.js dalam satu alur kerja langsung tanpa riset internet yang tidak perlu.
   - WAJIB gunakan path relatif ("./styles.css", "./app.js"), DILARANG path "/..." agar bekerja sempurna di subpath preview Cloudflare.`;

      const sessionRes = await fetch(`${base}/session?directory=${dirQuery}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: `Build: ${project.projectName}` }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!sessionRes.ok) {
        throw new Error(`Gagal membuat sesi OpenCode (${sessionRes.status})`);
      }
      const sessionData = (await sessionRes.json()) as { id?: string };
      if (!sessionData?.id) throw new Error('Gagal membuat sesi OpenCode');
      buildSessionId = sessionData.id;

      try {
        await this.runOpenCodeSessionTurn({
          sessionId: buildSessionId,
          directory: projectDir,
          promptText: buildPrompt,
          timeoutMs: 600_000,
        });
      } catch (aiErr) {
        const quickAudit = this.auditGeneratedProject(projectDir);
        if (!quickAudit.ok) throw aiErr;
        console.warn('[whatsapp] AI turn exited with warning after writing valid index.html:', aiErr);
      }

      // Phase 2: Programmatic QA audit + automatic repair & animation polish pass
      let audit = this.auditGeneratedProject(projectDir);
      if (!audit.ok) {
        const repairPrompt = `Lakukan audit kualitas & perbaikan langsung pada file ./index.html, ./styles.css, dan ./app.js di folder kerja saat ini.
Ditemukan kekurangan berikut yang WAJIB segera diperbaiki sebelum dikirim ke klien:
${audit.issues.map((issue, idx) => `${idx + 1}. ${issue}`).join('\n')}

Periksa juga responsivitas mobile & desktop (375px - 1440px), hapus teks generik/slop jika masih ada, pastikan seluruh animasi (@keyframes entrance, scroll-reveal IntersectionObserver dengan failsafe visible, hover micro-interaction, prefers-reduced-motion) dan fungsi interaktif di app.js berjalan mulus tanpa error.`;

        try {
          await this.runOpenCodeSessionTurn({
            sessionId: buildSessionId,
            directory: projectDir,
            promptText: repairPrompt,
            timeoutMs: 300_000,
          });
        } catch (repairErr) {
          console.warn('[whatsapp] QA repair turn warning:', repairErr);
        }
        audit = this.auditGeneratedProject(projectDir);
      }

      const indexFile = path.join(projectDir, 'index.html');
      if (!fs.existsSync(indexFile) || fs.readFileSync(indexFile, 'utf8').trim().length < 500) {
        throw new Error(
          audit.issues[0] || 'Hasil build belum menghasilkan index.html yang layak dikirim ke klien.',
        );
      }

      const tunnelOrigin = await this.ensurePreviewTunnel();
      const cloudflareUrl = tunnelOrigin
        ? `${tunnelOrigin}/p/${project.id}/`
        : `/api/wa-projects/preview/${project.id}/`;

      project.cloudflareUrl = cloudflareUrl;
      project.status = 'proses';
      project.buildError = audit.ok ? null : audit.issues.slice(0, 2).join(' · ');
      if (this.ownerReviewBeforeSend) {
        project.previewSentToBuyer = false;
      }
      project.updatedAt = new Date().toISOString();
      this.saveProjects();

      if (!this.ownerReviewBeforeSend) {
        await this.sendPreviewToBuyer(project.id, { revisionNote });
      }

      return this.getProject(project.id) || project;
    } catch (err) {
      project.buildError = err instanceof Error ? err.message : 'Gagal membuat proyek';
      project.updatedAt = new Date().toISOString();
      this.saveProjects();
      throw err;
    } finally {
      this.processingQueue.delete(projectId);
      if (buildSessionId) {
        void fetch(`${base}/session/${buildSessionId}?directory=${dirQuery}`, {
          method: 'DELETE',
          headers,
        }).catch(() => {});
      }
    }
  }

  public createManualProject(input: {
    buyerName: string;
    buyerPhone: string;
    projectName: string;
    features: string[];
    designBrief?: string;
  }): WaProjectRecord {
    const now = new Date().toISOString();
    const id = `prj_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const cleanPhone = sanitizePhoneNumber(input.buyerPhone) || '00000000';
    const record: WaProjectRecord = {
      id,
      buyerName: input.buyerName.trim().slice(0, 120),
      buyerPhone: cleanPhone.slice(0, 40),
      buyerJid: `${cleanPhone}@s.whatsapp.net`,
      projectName: input.projectName.trim().slice(0, 160),
      features: input.features.map((f) => f.trim()).filter(Boolean).slice(0, 20),
      ...(input.designBrief?.trim()
        ? { designBrief: input.designBrief.trim().slice(0, 1200) }
        : {}),
      status: 'pending',
      cloudflareUrl: null,
      previewSentToBuyer: false,
      hostingStatus: 'belum',
      hostingUrl: '',
      zipSent: false,
      clientApprovedFinal: false,
      createdAt: now,
      updatedAt: now,
    };
    this.projects.unshift(record);
    this.saveProjects();
    return record;
  }

  public updateProject(
    id: string,
    patch: {
      status?: WaProjectStatus;
      hostingStatus?: WaHostingStatus;
      hostingUrl?: string;
      cloudflareUrl?: string;
      sourceSessionDir?: string | null;
      sourceSessionTitle?: string | null;
      revisionNote?: string | null;
    },
  ): WaProjectRecord {
    const project = this.getProject(id);
    if (!project) throw new Error('Proyek tidak ditemukan');

    if (patch.status && ['pending', 'proses', 'selesai'].includes(patch.status)) {
      project.status = patch.status;
    }
    if (patch.hostingStatus && ['belum', 'sudah'].includes(patch.hostingStatus)) {
      project.hostingStatus = patch.hostingStatus;
    }
    if (typeof patch.hostingUrl === 'string') {
      project.hostingUrl = patch.hostingUrl.trim().slice(0, 500);
    }
    if (typeof patch.cloudflareUrl === 'string') {
      project.cloudflareUrl = patch.cloudflareUrl.trim().slice(0, 500) || null;
    }
    if (patch.sourceSessionDir !== undefined) {
      if (patch.sourceSessionDir === null || patch.sourceSessionDir === '') {
        project.sourceSessionDir = null;
      } else {
        const safe = this.resolveSafeZipSourceDir(patch.sourceSessionDir);
        if (!safe) throw new Error('Folder sesi chat tidak valid');
        project.sourceSessionDir = safe;
      }
    }
    if (patch.sourceSessionTitle !== undefined) {
      project.sourceSessionTitle = patch.sourceSessionTitle
        ? patch.sourceSessionTitle.trim().slice(0, 160)
        : null;
    }
    if (patch.revisionNote !== undefined) {
      project.revisionNote = patch.revisionNote ? patch.revisionNote.trim().slice(0, 600) : null;
    }
    project.updatedAt = new Date().toISOString();
    this.saveProjects();
    return project;
  }

  public deleteProject(id: string): boolean {
    const idx = this.projects.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    this.projects.splice(idx, 1);
    this.saveProjects();
    const dir = this.getProjectDir(id);
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  private async handleIncomingMessage(
    jid: string,
    pushName: string,
    text: string,
    incomingMediaMsg?: WAMessage,
  ): Promise<void> {
    if (!this.agentEnabled) return;
    const phone = jidToPhone(jid);

    await this.enqueueForBuyer(jid, async () => {
      try {
        if (this.sock && this.status === 'connected') {
          void this.sock.sendPresenceUpdate('composing', jid).catch(() => {});
        }

        let promptForAi = text;
        if (incomingMediaMsg?.message?.imageMessage) {
          try {
            const mediaBuf = await downloadMediaMessage(incomingMediaMsg, 'buffer', {});
            if (Buffer.isBuffer(mediaBuf) && mediaBuf.length > 0 && mediaBuf.length <= 12 * 1024 * 1024) {
              const uploadsDir = path.resolve(this.deps.workspaceRoot, 'wa-uploads');
              fs.mkdirSync(uploadsDir, { recursive: true });
              const fileName = `wa_${phone || 'buyer'}_${Date.now()}.jpg`;
              const absPath = path.join(uploadsDir, fileName);
              fs.writeFileSync(absPath, mediaBuf);
              promptForAi = `${text}\n\n[Klien melampirkan gambar referensi yang tersimpan di: wa-uploads/${fileName}. Kamu boleh memakai tool read/analyze_file pada wa-uploads/${fileName} jika perlu melihat detail gambar tersebut.]`;
            }
          } catch (dlErr) {
            console.warn('[whatsapp] Failed downloading incoming buyer image:', dlErr);
          }
        }

        const buyerOrders = this.projects.filter(
          (p) => p.buyerJid === jid || p.buyerPhone === phone,
        );
        const activeOrder =
          buyerOrders.find((p) => p.status === 'proses' || p.status === 'pending') ||
          buyerOrders[0];

        const rawReply = await this.askBuyerAgentSession({
          jid,
          buyerName: pushName,
          systemPrompt: this.buildBuyerSystemPrompt(pushName, jid, phone),
          promptText: promptForAi,
          timeoutMs: 240_000,
          typing: true,
        });

        // Parse control tags
        const approveMatch = rawReply.match(/\[\[APPROVE_PROJECT:([\s\S]*?)\]\]/);
        const clientOkMatch = rawReply.match(/\[\[CLIENT_OK:([\s\S]*?)\]\]/);
        const reviseMatch = rawReply.match(/\[\[REVISE_PROJECT:([\s\S]*?)\]\]/);
        const sendImageMatches = Array.from(rawReply.matchAll(/\[\[SEND_IMAGE:([\s\S]*?)\]\]/g));
        const sendZipMatches = Array.from(rawReply.matchAll(/\[\[SEND_ZIP:([\s\S]*?)\]\]/g));

        const cleanReply = this.sanitizeHumanWaText(rawReply.replace(INTERNAL_TAG_RE, ''));

        if (cleanReply) {
          await this.sendWaText(jid, cleanReply);
        }

        this.upsertRecentChat({
          jid,
          buyerName: pushName,
          phone,
          lastMessage: text,
          lastReply: cleanReply || 'Diproses',
          updatedAt: new Date().toISOString(),
        });

        // Dispatch requested images from AI agent
        for (const match of sendImageMatches.slice(0, 5)) {
          if (!match[1]) continue;
          try {
            const parsed = JSON.parse(match[1]) as {
              path?: string;
              url?: string;
              generate?: string;
              prompt?: string;
              projectId?: string;
              device?: 'desktop' | 'mobile';
              caption?: string;
            };
            await this.sendImageToJid({
              jid,
              path: parsed.path,
              url: parsed.url,
              generate: parsed.generate || parsed.prompt,
              projectId: parsed.projectId,
              device: parsed.device,
              caption: parsed.caption,
            });
          } catch (imgErr) {
            console.error('[whatsapp] Failed SEND_IMAGE action:', imgErr);
          }
        }

        // Dispatch requested ZIP bundles from AI agent
        for (const match of sendZipMatches.slice(0, 3)) {
          if (!match[1]) continue;
          try {
            const parsed = JSON.parse(match[1]) as {
              projectId?: string;
              path?: string;
              fileName?: string;
              caption?: string;
            };
            await this.sendZipToJid({
              jid,
              projectId: parsed.projectId,
              path: parsed.path,
              fileName: parsed.fileName,
              caption: parsed.caption,
              markFinalIfProject: false,
            });
          } catch (zipErr) {
            console.error('[whatsapp] Failed SEND_ZIP action:', zipErr);
          }
        }

        if (approveMatch?.[1]) {
          try {
            const parsed = JSON.parse(approveMatch[1]) as {
              buyerName?: string;
              projectName?: string;
              features?: string[];
              designBrief?: string;
            };
            const now = new Date().toISOString();
            const newProject: WaProjectRecord = {
              id: `prj_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
              buyerName: (parsed.buyerName || pushName || 'Pembeli').slice(0, 120),
              buyerPhone: phone || '00000000',
              buyerJid: jid,
              projectName: (parsed.projectName || 'Proyek Custom').slice(0, 160),
              features: Array.isArray(parsed.features)
                ? parsed.features.map((f) => String(f)).filter(Boolean).slice(0, 20)
                : [],
              ...(typeof parsed.designBrief === 'string' && parsed.designBrief.trim()
                ? { designBrief: parsed.designBrief.trim().slice(0, 1200) }
                : {}),
              status: 'pending',
              cloudflareUrl: null,
              previewSentToBuyer: false,
              hostingStatus: 'belum',
              hostingUrl: '',
              zipSent: false,
              clientApprovedFinal: false,
              createdAt: now,
              updatedAt: now,
            };
            this.projects.unshift(newProject);
            this.saveProjects();
          } catch (err) {
            console.error('[whatsapp] Failed parsing APPROVE_PROJECT JSON:', err);
          }
        } else if (clientOkMatch?.[1] && activeOrder) {
          activeOrder.clientApprovedFinal = true;
          activeOrder.updatedAt = new Date().toISOString();
          this.saveProjects();
          try {
            const zipBuf = await this.buildProjectZipBuffer(activeOrder.id);
            if (zipBuf) {
              await this.sendProjectZipToBuyer(activeOrder.id, true);
            }
          } catch (err) {
            console.error('[whatsapp] Failed sending final ZIP on client OK:', err);
          }
        } else if (reviseMatch?.[1] && activeOrder) {
          let revText = text;
          let revPoints: string[] = [];
          let targetOrder = activeOrder;
          try {
            const parsed = JSON.parse(reviseMatch[1]) as {
              projectId?: string;
              revision?: string;
              points?: unknown[];
            };
            if (parsed.projectId) {
              const explicitMatch = this.projects.find(
                (p) =>
                  p.id === parsed.projectId &&
                  (p.buyerJid === jid || p.buyerPhone === phone),
              );
              if (explicitMatch) targetOrder = explicitMatch;
            }
            if (typeof parsed.revision === 'string' && parsed.revision.trim()) {
              revText = parsed.revision.trim();
            }
            if (Array.isArray(parsed.points)) {
              revPoints = parsed.points
                .map((x) => String(x || '').trim())
                .filter(Boolean)
                .slice(0, 15);
            }
          } catch {
            // fallback to user text
          }
          if (revPoints.length === 0 && revText.trim()) {
            revPoints = revText
              .split(/\n|;+/)
              .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
              .filter(Boolean)
              .slice(0, 15);
          }
          targetOrder.revisionNote = revText.trim().slice(0, 800);
          targetOrder.revisionPoints = revPoints.length > 0 ? revPoints : [targetOrder.revisionNote];
          targetOrder.revisionUpdatedAt = new Date().toISOString();
          targetOrder.status = 'pending';
          targetOrder.updatedAt = new Date().toISOString();
          this.saveProjects();
        }
      } catch (err) {
        console.error('[whatsapp] Incoming message handler error:', err);
      }
    });
  }

  private upsertRecentChat(item: WaChatPreview): void {
    const filtered = this.recentChats.filter((c) => c.jid !== item.jid);
    filtered.unshift(item);
    this.recentChats = filtered.slice(0, 15);
  }
}
