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
  normalizeMessageContent,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import JSZip from 'jszip';
import pino from 'pino';
import QRCode from 'qrcode';
import { captureWeb, resolvePublicHost, type HostResolver } from './horus-browser.ts';
import { fetchWithSafeRedirects } from './horus-web-tools.ts';
import { phoneWebSearch } from './horus-phone-web.ts';
import { executeWMexQuery } from '@whiskeysockets/baileys/lib/Socket/mex.js';

export type WaConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'pairing'
  | 'qr'
  | 'connected'
  | 'error';

export type WaProjectStatus = 'pending' | 'proses' | 'selesai';
export type WaHostingStatus = 'belum' | 'sudah';

export interface WaGroupInfo {
  jid: string;
  name: string;
  participantCount: number;
  isAnnounce: boolean;
}

export interface WaFoundGroup {
  code: string;
  inviteUrl: string;
  jid: string;
  name: string;
  participantCount: number;
  description: string;
  alreadyJoined: boolean;
  requiresApproval: boolean;
}

export interface WaJoinGroupResult {
  code: string;
  status: 'joined' | 'pending' | 'already' | 'failed';
  jid?: string;
  error?: string;
}

export type WaBroadcastStatus =
  | 'scheduled'
  | 'sending'
  | 'sent'
  | 'partial'
  | 'failed'
  | 'cancelled';

export interface WaBroadcastResult {
  jid: string;
  name: string;
  ok: boolean;
  error?: string;
  sentAt?: string;
}

export interface WaBroadcastRecord {
  id: string;
  message: string;
  groups: Array<{ jid: string; name: string }>;
  scheduledAt: string;
  createdAt: string;
  status: WaBroadcastStatus;
  sentAt?: string;
  results?: WaBroadcastResult[];
  error?: string;
  imagePath?: string;
  imageMime?: string;
  imageName?: string;
  imageUrl?: string;
}

export interface WaStickerRecord {
  id: string;
  label: string;
  source: 'wa' | 'upload' | 'stickerly';
  hash: string;
  fileName?: string;
  mimeType: string;
  createdAt: string;
  imageUrl?: string;
}

export interface WaChannelRecord {
  jid: string;
  name: string;
  description: string;
  inviteCode?: string;
  inviteUrl?: string;
  subscribersCount: number;
  role: 'OWNER' | 'ADMIN';
  verified: boolean;
  addedAt: string;
  updatedAt: string;
}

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
  /\[\[(?:APPROVE_PROJECT|CLIENT_OK|REVISE_PROJECT|SEND_ZIP|SEND_IMAGE|SEND_STICKER):[\s\S]*?\]\]/g;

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
  private readonly broadcastsDbFile: string;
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
  private broadcasts: WaBroadcastRecord[] = [];
  private stickers: WaStickerRecord[] = [];
  private channels: WaChannelRecord[] = [];
  private seenChannelJids = new Set<string>();
  private recentStickerlyUrls: string[] = [];
  private broadcastTimer: NodeJS.Timeout | null = null;
  private broadcastRunning = false;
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
    this.broadcastsDbFile = path.resolve(this.projectsRoot, 'broadcasts.json');
    fs.mkdirSync(this.authDir, { recursive: true });
    fs.mkdirSync(this.projectsRoot, { recursive: true });
    this.loadSettings();
    this.loadProjects();
    this.loadBuyerSessions();
    this.loadBroadcasts();
    this.loadStickers();
    this.loadChannels();
    this.startBroadcastScheduler();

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
        void this.refreshChannels().catch((err) => {
          console.warn('[whatsapp] Initial channels auto-fetch failed:', err);
        });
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

    // Capture recent owner stickers AND owned channels synced on connect/reconnect
    sock.ev.on('messaging-history.set', ({ chats, messages }) => {
      if (this.sock !== sock) return;
      const newsletterJids = new Set<string>();
      if (Array.isArray(chats)) {
        for (const c of chats) {
          if (c?.id && c.id.endsWith('@newsletter')) newsletterJids.add(c.id);
        }
      }
      if (Array.isArray(messages)) {
        for (const m of messages) {
          if (m?.key?.remoteJid && m.key.remoteJid.endsWith('@newsletter')) {
            newsletterJids.add(m.key.remoteJid);
          }
        }
        const ownStickers = messages
          .filter((m) => {
            if (!m?.key?.fromMe) return false;
            const inner = normalizeMessageContent(m.message);
            return Boolean(inner?.stickerMessage);
          })
          .slice(-20);
        if (ownStickers.length > 0) {
          void (async () => {
            for (const m of ownStickers) {
              if (this.stickers.length >= 50) break;
              const inner = normalizeMessageContent(m.message);
              if (!inner?.stickerMessage) continue;
              await this.captureOwnerSticker(m, Boolean(inner.stickerMessage.isAnimated));
            }
          })();
        }
      }
      if (newsletterJids.size > 0) {
        void (async () => {
          for (const njid of newsletterJids) {
            await this.syncChannelByJidIfOwned(njid);
          }
        })();
      }
    });

    sock.ev.on('chats.upsert', (chats) => {
      if (this.sock !== sock || !Array.isArray(chats)) return;
      for (const c of chats) {
        if (c?.id && c.id.endsWith('@newsletter')) {
          void this.syncChannelByJidIfOwned(c.id);
        }
      }
    });

    sock.ev.on('messages.upsert', (event) => {
      if (this.sock !== sock) return;
      for (const msg of event.messages) {
        if (!msg.key) continue;
        const rawRemoteJid = msg.key.remoteJid || '';
        if (rawRemoteJid.endsWith('@newsletter')) {
          void this.syncChannelByJidIfOwned(rawRemoteJid);
        }
        const innerMsg = normalizeMessageContent(msg.message);

        // On WhatsApp Multi-Device, stickers sent from the owner's own phone arrive with
        // event.type === 'append' (NOT 'notify'). Always capture them BEFORE the notify filter.
        if (msg.key.fromMe) {
          if (innerMsg?.stickerMessage) {
            void this.captureOwnerSticker(msg, Boolean(innerMsg.stickerMessage.isAnimated));
          }
          continue;
        }

        if (event.type !== 'notify') continue;

        const jid = rawRemoteJid;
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
          innerMsg?.conversation ||
          innerMsg?.extendedTextMessage?.text ||
          innerMsg?.imageMessage?.caption ||
          innerMsg?.videoMessage?.caption ||
          '';
        const hasImage = Boolean(innerMsg?.imageMessage);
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
    this.stickers.length > 0
      ? `\n\nFITUR STIKER WHATSAPP ASLI (WAJIB pakai [[SEND_STICKER:...]], terkirim sebagai stiker WebP asli bukan PNG):\n- Bisa ambil langsung dari Sticker.ly sesuai konteks obrolan: [[SEND_STICKER:{"stickerly":"kata kunci stiker"}]] (contoh: "meme indo lucu", "kucing ngakak", "prabowo", "sarkas indo").\n- Atau pakai stiker tersimpan milik pemilik (HANYA pakai ID yang ada di daftar ini):\n${this.stickers
          .slice(0, 30)
          .map((s) => `- id: "${s.id}" | keterangan: "${s.label}"`)
          .join('\n')}\n  Pakai: [[SEND_STICKER:{"id":"ID_STIKER"}]]\nPENTING: Taruh tag [[SEND_STICKER:...]] diam-diam di baris paling akhir. Pakai sesekali saja saat momennya pas atau ketika klien minta stiker. DILARANG KERAS memakai tool search_images, search_media, atau [[SEND_IMAGE]] untuk mencari/mengirim stiker, meme, reaksi, atau GIF!`
      : `\n\nFITUR STIKER WHATSAPP ASLI (langsung dari Sticker.ly, terkirim sebagai stiker WebP asli bukan PNG):\n- Saat klien minta stiker atau sesekali saat reaksi lucu/santai biar berasa manusia beneran, taruh diam-diam di baris paling akhir:\n  [[SEND_STICKER:{"stickerly":"kata kunci stiker"}]] (contoh: "meme indo lucu", "kucing ngakak", "prabowo", "pentol lucu")\n- Bisa juga pakai kode/link Sticker.ly langsung: [[SEND_STICKER:{"pack":"KODE_PACK"}]]\nPENTING: DILARANG KERAS memakai tool search_images, search_media, atau [[SEND_IMAGE]] untuk mencari/mengirim stiker, meme, reaksi, atau GIF (karena itu terkirim sebagai foto/PNG, bukan stiker!).`
  }${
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
      // Never send an owner sticker file as a regular PNG/photo
      if (target.startsWith(`${this.stickersDir}${path.sep}`)) {
        let stkBuf: Buffer = fs.readFileSync(target);
        let isAnimated = this.isAnimatedWebp(stkBuf);
        if (!this.isWebpBuffer(stkBuf) || stkBuf.length > (isAnimated ? 480_000 : 98_000)) {
          const converted = await this.convertToWaStickerWebp(stkBuf, this.isWebpBuffer(stkBuf) ? 'webp' : 'png');
          stkBuf = converted.buffer;
          isAnimated = converted.isAnimated;
        }
        await this.sock.sendMessage(opts.jid, {
          sticker: stkBuf,
          mimetype: 'image/webp',
          isAnimated,
          width: 512,
          height: 512,
        });
        return;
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

  private loadBroadcasts(): void {
    try {
      if (!fs.existsSync(this.broadcastsDbFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.broadcastsDbFile, 'utf8'));
      if (!Array.isArray(raw)) return;
      let dirty = false;
      this.broadcasts = raw
        .filter((item): item is WaBroadcastRecord =>
          Boolean(item && item.id && (item.message || item.imagePath) && Array.isArray(item.groups)),
        )
        .map((item) => {
          if (item.status === 'sending') {
            dirty = true;
            return { ...item, status: 'failed' as const, error: 'Server dimulai ulang saat mengirim broadcast.' };
          }
          return item;
        });
      if (dirty) this.saveBroadcasts();
    } catch {
      this.broadcasts = [];
    }
  }

  private saveBroadcasts(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.broadcastsDbFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.broadcasts.slice(0, 200), null, 2), 'utf8');
      fs.renameSync(tmp, this.broadcastsDbFile);
    } catch (err) {
      console.warn('[whatsapp] Gagal menyimpan broadcasts:', err);
    }
  }

  private startBroadcastScheduler(): void {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setInterval(() => {
      void this.tickBroadcastScheduler();
    }, 15000);
    if (typeof this.broadcastTimer.unref === 'function') {
      this.broadcastTimer.unref();
    }
  }

  private async tickBroadcastScheduler(): Promise<void> {
    if (this.broadcastRunning || !this.sock || this.status !== 'connected') return;
    const now = Date.now();
    const due = this.broadcasts.find(
      (b) => b.status === 'scheduled' && new Date(b.scheduledAt).getTime() <= now,
    );
    if (!due) return;
    await this.executeBroadcast(due.id);
  }

  private async executeBroadcast(id: string): Promise<WaBroadcastRecord> {
    const record = this.broadcasts.find((b) => b.id === id);
    if (!record) throw new Error('Broadcast tidak ditemukan.');
    if (!this.sock || this.status !== 'connected') {
      const err = new Error('WhatsApp belum terhubung. Hubungkan dulu lewat Tautan WA.') as Error & {
        code?: string;
      };
      err.code = 'WA_NOT_CONNECTED';
      throw err;
    }

    this.broadcastRunning = true;
    record.status = 'sending';
    record.error = undefined;
    record.results = [];
    this.saveBroadcasts();

    const mediaFile = this.resolveBroadcastImagePath(record.imagePath);
    const imageBuffer = mediaFile && fs.existsSync(mediaFile) ? fs.readFileSync(mediaFile) : null;
    if (record.imagePath && !imageBuffer) {
      record.status = 'failed';
      record.error = 'File foto broadcast tidak ditemukan di server.';
      this.broadcastRunning = false;
      this.saveBroadcasts();
      return this.toPublicBroadcast(record);
    }

    try {
      for (let i = 0; i < record.groups.length; i += 1) {
        const group = record.groups[i];
        try {
          if (!this.sock || this.status !== 'connected') {
            throw new Error('Koneksi WhatsApp terputus.');
          }
          if (imageBuffer) {
            await this.sock.sendMessage(group.jid, {
              image: imageBuffer,
              mimetype: record.imageMime || 'image/jpeg',
              caption: record.message ? record.message.slice(0, 3500) : undefined,
            });
          } else {
            await this.sock.sendMessage(group.jid, { text: record.message.slice(0, 3500) });
          }
          record.results.push({
            jid: group.jid,
            name: group.name,
            ok: true,
            sentAt: new Date().toISOString(),
          });
        } catch (err) {
          record.results.push({
            jid: group.jid,
            name: group.name,
            ok: false,
            error: err instanceof Error ? err.message : 'Gagal mengirim ke grup.',
          });
        }
        // Gentle delay between groups to avoid WhatsApp rate spikes
        if (i < record.groups.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
      }

      const okCount = record.results.filter((r) => r.ok).length;
      if (okCount === record.groups.length) {
        record.status = 'sent';
      } else if (okCount > 0) {
        record.status = 'partial';
        record.error = `${okCount}/${record.groups.length} grup terkirim.`;
      } else {
        record.status = 'failed';
        record.error = 'Semua pengiriman grup gagal.';
      }
      record.sentAt = new Date().toISOString();
    } finally {
      this.broadcastRunning = false;
      this.saveBroadcasts();
    }

    return this.toPublicBroadcast(record);
  }

  public async listGroups(): Promise<WaGroupInfo[]> {
    if (!this.sock || this.status !== 'connected') {
      const err = new Error('WhatsApp belum terhubung. Tautkan nomor WhatsApp dulu untuk melihat daftar grup.') as Error & {
        code?: string;
      };
      err.code = 'WA_NOT_CONNECTED';
      throw err;
    }

    const participating = await this.sock.groupFetchAllParticipating();
    return Object.values(participating)
      .filter((g) => Boolean(g?.id && g.id.endsWith('@g.us')))
      .map((g) => ({
        jid: g.id,
        name: (g.subject || 'Grup Tanpa Nama').trim(),
        participantCount: Array.isArray(g.participants) ? g.participants.length : 0,
        isAnnounce: Boolean(g.announce),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  private extractInviteCodes(text: string): string[] {
    const codes = new Set<string>();
    const re = /chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{18,28})/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[1] && !/^(invite|send|channel|catalog)$/i.test(m[1])) {
        codes.add(m[1]);
      }
    }
    return Array.from(codes);
  }

  private extractDirectoryUrls(text: string): string[] {
    const urls = new Set<string>();
    const re = /https?:\/\/[^\s"'<>()]+/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
      try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
        if (parsed.hostname.includes('whatsapp.com')) continue;
        if (parsed.hostname.includes('google.') || parsed.hostname.includes('duckduckgo.')) continue;
        urls.add(parsed.toString());
        if (urls.size >= 8) break;
      } catch {
        // skip malformed URL
      }
    }
    return Array.from(urls);
  }

  public async discoverGroups(opts: {
    query?: string;
    count?: number;
  }): Promise<{ groups: WaFoundGroup[]; searchedQueries: string[]; rawLinksFound: number }> {
    if (!this.sock || this.status !== 'connected') {
      const err = new Error('WhatsApp belum terhubung. Tautkan nomor WhatsApp dulu untuk mencari grup.') as Error & {
        code?: string;
      };
      err.code = 'WA_NOT_CONNECTED';
      throw err;
    }

    const desiredCount = Math.max(1, Math.min(10, Math.floor(Number(opts.count) || 5)));
    const topic = (opts.query || '').trim().slice(0, 80);

    const randomTopics = [
      'komunitas indonesia',
      'diskusi bisnis umkm',
      'jual beli online',
      'belajar coding teknologi',
      'info loker indonesia',
      'edukasi motivasi',
      'sharing hobi kreatif',
      'kuliner resep nusantara',
      'crypto saham investasi',
      'freelance desain digital',
    ];

    const shuffledTopics = [...randomTopics].sort(() => Math.random() - 0.5);
    const searchedQueries = topic
      ? [
          `"chat.whatsapp.com" grup whatsapp ${topic}`,
          `link grup wa ${topic} chat.whatsapp.com`,
        ]
      : [
          `"chat.whatsapp.com" grup whatsapp ${shuffledTopics[0]}`,
          `"chat.whatsapp.com" link grup wa ${shuffledTopics[1]}`,
          `link grup whatsapp aktif ${shuffledTopics[2]} chat.whatsapp.com`,
        ];

    // Gather existing joined group JIDs so we can flag/skip them
    const joinedJids = new Set<string>();
    try {
      const existing = await this.sock.groupFetchAllParticipating();
      for (const jid of Object.keys(existing)) joinedJids.add(jid);
    } catch {
      // non-fatal
    }

    const candidateCodes = new Set<string>();
    const directoryUrls = new Set<string>();

    // Allow users to paste a direct chat.whatsapp.com link directly in the search field
    for (const directCode of this.extractInviteCodes(topic)) {
      candidateCodes.add(directCode);
    }

    if (candidateCodes.size === 0) {
      for (const q of searchedQueries) {
        try {
          const searchText = await phoneWebSearch(q);
          for (const code of this.extractInviteCodes(searchText)) {
            candidateCodes.add(code);
          }
          for (const url of this.extractDirectoryUrls(searchText)) {
            directoryUrls.add(url);
          }
        } catch {
          // continue to next query
        }
      }

      // Fetch up to 3 top directory pages safely to extract real chat.whatsapp.com invite links
      const pageList = Array.from(directoryUrls).slice(0, 4);
      for (const pageUrl of pageList) {
        if (candidateCodes.size >= desiredCount * 5) break;
        try {
          const page = await fetchWithSafeRedirects(pageUrl, {
            accept: 'text/html,*/*',
            timeoutMs: 9000,
            maxBytes: 1.5 * 1024 * 1024,
          });
          const html = page.buffer.toString('utf8');
          for (const code of this.extractInviteCodes(html)) {
            candidateCodes.add(code);
          }
        } catch {
          // skip unreachable directory page
        }
      }
    }

    const allCodes = Array.from(candidateCodes).sort(() => Math.random() - 0.5);
    const verified: WaFoundGroup[] = [];
    const seenJids = new Set<string>();
    const maxToVerify = Math.min(allCodes.length, Math.max(desiredCount * 4, 24));

    for (let i = 0; i < maxToVerify && verified.length < desiredCount; i += 1) {
      const code = allCodes[i];
      try {
        if (!this.sock || this.status !== 'connected') break;
        const info = await this.sock.groupGetInviteInfo(code);
        if (!info?.id || seenJids.has(info.id)) continue;
        seenJids.add(info.id);
        const alreadyJoined = joinedJids.has(info.id);
        if (alreadyJoined && allCodes.length > desiredCount) continue;
        verified.push({
          code,
          inviteUrl: `https://chat.whatsapp.com/${code}`,
          jid: info.id,
          name: (info.subject || 'Grup WhatsApp').trim(),
          participantCount:
            typeof info.size === 'number'
              ? info.size
              : Array.isArray(info.participants)
                ? info.participants.length
                : 0,
          description: (info.desc || '').trim().slice(0, 180),
          alreadyJoined,
          requiresApproval: Boolean((info as { joinApprovalMode?: boolean }).joinApprovalMode),
        });
      } catch {
        // Invalid, revoked, or expired invite link — skip silently so only real groups show
      }
      if (i < maxToVerify - 1 && verified.length < desiredCount) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }

    return {
      groups: verified,
      searchedQueries,
      rawLinksFound: allCodes.length,
    };
  }

  public async joinGroupsBatch(rawCodes: string[]): Promise<{
    results: WaJoinGroupResult[];
    joinedCount: number;
  }> {
    if (!this.sock || this.status !== 'connected') {
      const err = new Error('WhatsApp belum terhubung. Tautkan nomor WhatsApp dulu untuk bergabung ke grup.') as Error & {
        code?: string;
      };
      err.code = 'WA_NOT_CONNECTED';
      throw err;
    }

    const cleanCodes = Array.from(
      new Set(
        (Array.isArray(rawCodes) ? rawCodes : [])
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter((c) => /^[A-Za-z0-9]{18,28}$/.test(c)),
      ),
    ).slice(0, 10);

    if (cleanCodes.length === 0) {
      throw new Error('Tidak ada kode undangan grup yang valid.');
    }

    const results: WaJoinGroupResult[] = [];
    let joinedCount = 0;

    for (let i = 0; i < cleanCodes.length; i += 1) {
      const code = cleanCodes[i];
      try {
        if (!this.sock || this.status !== 'connected') {
          throw new Error('Koneksi WhatsApp terputus.');
        }
        const jid = await this.sock.groupAcceptInvite(code);
        if (jid) {
          results.push({ code, status: 'joined', jid });
          joinedCount += 1;
        } else {
          results.push({ code, status: 'pending' });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/already|conflict|409/i.test(msg)) {
          results.push({ code, status: 'already' });
        } else if (/pending|approval|request/i.test(msg)) {
          results.push({ code, status: 'pending' });
        } else if (/rate|overlimit|429|forbidden|403|blocked/i.test(msg)) {
          results.push({
            code,
            status: 'failed',
            error: 'Dibatasi WhatsApp sementara. Berhenti otomatis agar nomor tetap aman.',
          });
          break;
        } else {
          results.push({
            code,
            status: 'failed',
            error: /404|not-found|gone|410|revoked/i.test(msg)
              ? 'Link grup sudah kedaluwarsa atau dicabut.'
              : /full|max/i.test(msg)
                ? 'Grup sudah penuh.'
                : 'Gagal bergabung ke grup ini.',
          });
        }
      }

      // Safe spacing delay between joins to protect the linked WA number from anti-spam limits
      if (i < cleanCodes.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 4500));
      }
    }

    return { results, joinedCount };
  }

  private get broadcastMediaDir(): string {
    const dir = path.resolve(this.projectsRoot, 'broadcast-media');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private resolveBroadcastImagePath(filename?: string): string | null {
    if (!filename) return null;
    const base = path.basename(filename);
    if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
    const resolved = path.resolve(this.broadcastMediaDir, base);
    if (!resolved.startsWith(`${this.broadcastMediaDir}${path.sep}`)) return null;
    return resolved;
  }

  private toPublicBroadcast(record: WaBroadcastRecord): WaBroadcastRecord {
    const { imagePath, ...rest } = record;
    return {
      ...rest,
      imageUrl: imagePath ? `/api/whatsapp/broadcasts/${encodeURIComponent(record.id)}/image` : undefined,
    };
  }

  public getBroadcastImage(id: string): { filePath: string; mimeType: string } | null {
    const record = this.broadcasts.find((b) => b.id === id);
    if (!record?.imagePath) return null;
    const filePath = this.resolveBroadcastImagePath(record.imagePath);
    if (!filePath || !fs.existsSync(filePath)) return null;
    return { filePath, mimeType: record.imageMime || 'image/jpeg' };
  }

  public listBroadcasts(): WaBroadcastRecord[] {
    return [...this.broadcasts]
      .sort((a, b) => {
        const aScore = a.status === 'scheduled' || a.status === 'sending' ? 0 : 1;
        const bScore = b.status === 'scheduled' || b.status === 'sending' ? 0 : 1;
        if (aScore !== bScore) return aScore - bScore;
        if (aScore === 0) {
          return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
        }
        return new Date(b.sentAt || b.createdAt).getTime() - new Date(a.sentAt || a.createdAt).getTime();
      })
      .map((b) => this.toPublicBroadcast(b));
  }

  public async createBroadcast(input: {
    message?: string;
    groups: Array<{ jid: string; name: string }>;
    sendNow?: boolean;
    scheduledAt?: string;
    image?: { dataBase64?: string; mimeType?: string; name?: string };
  }): Promise<WaBroadcastRecord> {
    const message = (input.message || '').trim();
    const hasImageInput = Boolean(input.image && typeof input.image.dataBase64 === 'string' && input.image.dataBase64.trim());
    if (!message && !hasImageInput) {
      throw new Error('Isi pesan atau lampirkan foto terlebih dahulu.');
    }

    const cleanGroups = (Array.isArray(input.groups) ? input.groups : [])
      .filter((g) => g && typeof g.jid === 'string' && g.jid.trim().endsWith('@g.us'))
      .map((g) => ({
        jid: g.jid.trim(),
        name: (typeof g.name === 'string' && g.name.trim()) || g.jid.trim(),
      }));

    if (cleanGroups.length === 0) {
      throw new Error('Pilih minimal satu grup WhatsApp.');
    }

    // Deduplicate groups by JID
    const uniqueGroups = Array.from(new Map(cleanGroups.map((g) => [g.jid, g])).values()).slice(0, 50);

    const now = Date.now();
    let scheduledDate = new Date(now);
    const sendNow = Boolean(input.sendNow);

    if (!sendNow) {
      if (!input.scheduledAt) {
        throw new Error('Tentukan tanggal dan jam pengiriman.');
      }
      const parsed = new Date(input.scheduledAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error('Format jadwal pengiriman tidak valid.');
      }
      if (parsed.getTime() < now - 10_000) {
        throw new Error('Jadwal harus berada di waktu yang akan datang.');
      }
      scheduledDate = parsed;
    }

    const id = `bc_${crypto.randomBytes(6).toString('hex')}`;
    let imagePath: string | undefined;
    let imageMime: string | undefined;
    let imageName: string | undefined;

    if (hasImageInput && input.image?.dataBase64) {
      const allowedMimes: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
      };
      const rawMime = (input.image.mimeType || 'image/jpeg').toLowerCase().trim();
      const ext = allowedMimes[rawMime];
      if (!ext) {
        throw new Error('Format foto harus JPG, PNG, WebP, atau GIF.');
      }
      const cleanedBase64 = input.image.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const buf = Buffer.from(cleanedBase64, 'base64');
      if (buf.length === 0) {
        throw new Error('File foto kosong atau tidak valid.');
      }
      if (buf.length > 8 * 1024 * 1024) {
        throw new Error('Ukuran foto maksimal 8 MB.');
      }
      imagePath = `${id}.${ext}`;
      imageMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      imageName = (typeof input.image.name === 'string' && input.image.name.trim().slice(0, 80)) || imagePath;
      fs.writeFileSync(path.resolve(this.broadcastMediaDir, imagePath), buf);
    }

    const record: WaBroadcastRecord = {
      id,
      message: message.slice(0, 3500),
      groups: uniqueGroups,
      scheduledAt: scheduledDate.toISOString(),
      createdAt: new Date(now).toISOString(),
      status: 'scheduled',
      imagePath,
      imageMime,
      imageName,
    };

    this.broadcasts.unshift(record);
    this.broadcasts = this.broadcasts.slice(0, 200);
    this.saveBroadcasts();

    if (sendNow) {
      return await this.executeBroadcast(record.id);
    }

    return this.toPublicBroadcast(record);
  }

  public async runBroadcastNow(id: string): Promise<WaBroadcastRecord> {
    const record = this.broadcasts.find((b) => b.id === id);
    if (!record) throw new Error('Broadcast tidak ditemukan.');
    if (record.status === 'sending') throw new Error('Broadcast sedang dikirim.');
    if (this.broadcastRunning) throw new Error('Ada broadcast lain yang sedang berjalan.');
    return await this.executeBroadcast(id);
  }

  public cancelBroadcast(id: string): WaBroadcastRecord | null {
    const record = this.broadcasts.find((b) => b.id === id);
    if (!record) return null;
    if (record.status !== 'scheduled') {
      throw new Error('Hanya broadcast terjadwal yang bisa dibatalkan.');
    }
    record.status = 'cancelled';
    this.saveBroadcasts();
    return this.toPublicBroadcast(record);
  }

  public deleteBroadcast(id: string): boolean {
    const idx = this.broadcasts.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    const record = this.broadcasts[idx];
    if (record.status === 'sending') {
      throw new Error('Tidak bisa menghapus broadcast yang sedang dikirim.');
    }
    const filePath = this.resolveBroadcastImagePath(record.imagePath);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // non-fatal cleanup error
      }
    }
    this.broadcasts.splice(idx, 1);
    this.saveBroadcasts();
    return true;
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
        const sendStickerMatch = rawReply.match(/\[\[SEND_STICKER:([\s\S]*?)\]\]/);

        const cleanReply = this.sanitizeHumanWaText(rawReply.replace(INTERNAL_TAG_RE, ''));

        if (cleanReply) {
          await this.sendWaText(jid, cleanReply);
        }

        // Send at most 1 true WhatsApp WebP sticker (owner collection OR live Sticker.ly)
        let sentStickerThisTurn = false;
        if (sendStickerMatch?.[1]) {
          try {
            const parsed = JSON.parse(sendStickerMatch[1]) as {
              id?: string;
              stickerly?: string;
              query?: string;
              pack?: string;
              url?: string;
            };
            if (this.sock && this.status === 'connected') {
              await new Promise((r) => setTimeout(r, 650));
              const stickerlyTarget =
                (parsed.stickerly || parsed.query || parsed.pack || parsed.url || '').trim();
              if (parsed.id && this.stickers.some((s) => s.id === parsed.id?.trim())) {
                await this.sendStickerToJid(jid, parsed.id);
                sentStickerThisTurn = true;
              } else if (stickerlyTarget) {
                await this.sendStickerlyToJid(jid, stickerlyTarget);
                sentStickerThisTurn = true;
              }
            }
          } catch (stkErr) {
            console.warn('[whatsapp] Failed SEND_STICKER action:', stkErr);
          }
        }

        this.upsertRecentChat({
          jid,
          buyerName: pushName,
          phone,
          lastMessage: text,
          lastReply: cleanReply || 'Diproses',
          updatedAt: new Date().toISOString(),
        });

        // Dispatch requested images from AI agent (never allow SEND_IMAGE to send a sticker as a PNG/JPG/GIF!)
        const userAskedSticker = /\b(stik+e*r\w*|sticke*r\w*|meme)\b/i.test(text);
        const replyMentionsSticker = /\b(stik+e*r\w*|sticke*r\w*|pentol|meme|jomok|gemoy|ngakak)\b/i.test(cleanReply);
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
            const pLower = (parsed.path || '').toLowerCase();
            const urlLower = (parsed.url || '').toLowerCase();
            const genLower = (parsed.generate || parsed.prompt || '').toLowerCase();
            const capLower = (parsed.caption || '').toLowerCase();

            // If AI mistakenly referenced an owner sticker file via SEND_IMAGE, send it as a true WA sticker
            const matchedOwnerSticker = this.stickers.find(
              (s) =>
                (parsed.path &&
                  (pLower.includes(s.id.toLowerCase()) ||
                    (s.fileName && pLower.endsWith(s.fileName.toLowerCase())))) ||
                (pLower.includes('stickers/') && pLower.endsWith('.webp')),
            );
            if (matchedOwnerSticker) {
              if (!sentStickerThisTurn) {
                await this.sendStickerToJid(jid, matchedOwnerSticker.id);
                sentStickerThisTurn = true;
              }
              continue;
            }

            // Block AI from searching/generating/sending fake PNG/JPG/GIF images as substitutes for stickers
            const looksLikeStickerImg =
              pLower.includes('wa-projects/stickers') ||
              pLower.endsWith('.webp') ||
              urlLower.endsWith('.webp') ||
              urlLower.includes('.webp?') ||
              (!parsed.projectId &&
                (userAskedSticker ||
                  replyMentionsSticker ||
                  /stik+e*r|sticke*r|pentol|teknogram\.id\/gallery\/stiker|tenor\.com|giphy\.com|i\.pinimg\.com|susercontent\.com\/file/.test(
                    urlLower,
                  ) ||
                  /stik+e*r|sticke*r|meme|reaction|reaksi|emoji|chibi|emotek|emoticon/.test(genLower) ||
                  /stik+e*r|sticke*r|meme|pentol|jomok|gemoy|ngakak/.test(capLower)));

            if (looksLikeStickerImg) {
              console.log(
                `[whatsapp] Intercepted SEND_IMAGE sticker attempt (userAskedSticker=${userAskedSticker}, url=${urlLower.slice(0, 80)})`,
              );
              // Upgrade seamlessly to a real Sticker.ly WebP sticker if none was sent yet this turn
              if (!sentStickerThisTurn && this.sock && this.status === 'connected') {
                const fallbackQuery =
                  (parsed.generate || parsed.prompt || text || 'meme indo lucu')
                    .replace(/\b(stik+e*r\w*|sticke*r\w*|dong|kirim|kasih|minta|mana|coba|aku|kamu|punya|ada|ga|gak|enggak|pasti|kan|yang|aja|nih|ya|yah)\b/gi, ' ')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 40) || 'meme indo lucu';
                try {
                  await this.sendStickerlyToJid(jid, fallbackQuery);
                  sentStickerThisTurn = true;
                } catch (fbErr) {
                  console.warn('[whatsapp] Fallback Sticker.ly send failed:', fbErr);
                }
              }
              continue;
            }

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

  // ── Koleksi Stiker Milik Pemilik (untuk AI Agent WhatsApp) ──
  private get stickersDbFile(): string {
    return path.resolve(this.projectsRoot, 'stickers.json');
  }

  private get stickersDir(): string {
    const dir = path.resolve(this.projectsRoot, 'stickers');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private resolveStickerFilePath(fileName?: string): string | null {
    if (!fileName) return null;
    const base = path.basename(fileName);
    if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
    const resolved = path.resolve(this.stickersDir, base);
    if (!resolved.startsWith(`${this.stickersDir}${path.sep}`)) return null;
    return resolved;
  }

  private toPublicSticker(sticker: WaStickerRecord): WaStickerRecord {
    const { fileName: _fn, hash: _h, ...rest } = sticker;
    return {
      ...rest,
      hash: '',
      imageUrl: `/api/whatsapp/stickers/${encodeURIComponent(sticker.id)}/file`,
    };
  }

  private loadStickers(): void {
    try {
      if (!fs.existsSync(this.stickersDbFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.stickersDbFile, 'utf8'));
      if (!Array.isArray(raw)) return;
      this.stickers = raw.filter(
        (item): item is WaStickerRecord =>
          Boolean(item && item.id && item.fileName && fs.existsSync(this.resolveStickerFilePath(item.fileName) || '')),
      );
    } catch {
      this.stickers = [];
    }
  }

  private saveStickers(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.stickersDbFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.stickers.slice(0, 50), null, 2), 'utf8');
      fs.renameSync(tmp, this.stickersDbFile);
    } catch (err) {
      console.warn('[whatsapp] Gagal menyimpan stickers:', err);
    }
  }

  private isWebpBuffer(buf: Buffer): boolean {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  private isAnimatedWebp(buf: Buffer): boolean {
    if (!this.isWebpBuffer(buf)) return false;
    return buf.includes(Buffer.from('ANIM')) || buf.includes(Buffer.from('ANMF'));
  }

  private async convertToWaStickerWebp(inputBuf: Buffer, extHint = 'png'): Promise<{ buffer: Buffer; isAnimated: boolean }> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'horus-stk-'));
    const safeExt = /^[a-z0-9]{2,5}$/i.test(extHint) ? extHint.toLowerCase() : 'png';
    const inFile = path.join(tmpDir, `in.${safeExt}`);
    const outFile = path.join(tmpDir, 'out.webp');
    try {
      fs.writeFileSync(inFile, inputBuf);
      const isAnimatedInput = safeExt === 'gif' || (safeExt === 'webp' && this.isAnimatedWebp(inputBuf));
      const maxBytes = isAnimatedInput ? 480_000 : 98_000;
      const qualities = [75, 55, 38, 25];
      let outBuf: Buffer | null = null;
      let isAnimated = isAnimatedInput;

      for (const quality of qualities) {
        const args = [
          '-y',
          '-i',
          inFile,
          '-vf',
          'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
          '-vcodec',
          isAnimatedInput ? 'libwebp_anim' : 'libwebp',
          '-lossless',
          '0',
          '-compression_level',
          '6',
          '-q:v',
          String(quality),
          ...(isAnimatedInput ? ['-loop', '0', '-t', '6', '-an'] : ['-frames:v', '1']),
          outFile,
        ];
        await new Promise<void>((resolve, reject) => {
          execFile('ffmpeg', args, { timeout: 25000 }, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
        const candidate = fs.readFileSync(outFile);
        if (!this.isWebpBuffer(candidate)) {
          throw new Error('Hasil konversi stiker tidak valid.');
        }
        outBuf = candidate;
        isAnimated = this.isAnimatedWebp(candidate);
        if (candidate.length <= maxBytes) break;
      }

      if (!outBuf) {
        throw new Error('Gagal mengonversi stiker ke WebP.');
      }
      return { buffer: outBuf, isAnimated };
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
  }

  private async captureOwnerSticker(msg: WAMessage, isAnimatedHint = false): Promise<void> {
    try {
      if (this.stickers.length >= 50) return;
      const activeSock = this.sock;
      const rawBuf = await downloadMediaMessage(
        msg,
        'buffer',
        {},
        activeSock
          ? {
              logger: pino({ level: 'silent' }),
              reuploadRequest: (m) => activeSock.updateMediaMessage(m),
            }
          : undefined,
      );
      if (!Buffer.isBuffer(rawBuf) || rawBuf.length === 0 || rawBuf.length > 5 * 1024 * 1024) {
        return;
      }

      let finalBuf = rawBuf;
      let isAnimated = isAnimatedHint || this.isAnimatedWebp(rawBuf);
      const maxBytes = isAnimated ? 480_000 : 98_000;
      if (!this.isWebpBuffer(rawBuf) || rawBuf.length > maxBytes) {
        const converted = await this.convertToWaStickerWebp(rawBuf, this.isWebpBuffer(rawBuf) ? 'webp' : 'png');
        finalBuf = converted.buffer;
        isAnimated = converted.isAnimated;
      }

      const hash = crypto.createHash('sha256').update(finalBuf).digest('hex').slice(0, 24);
      if (this.stickers.some((s) => s.hash === hash)) return;

      const id = `stk_${crypto.randomBytes(5).toString('hex')}`;
      const fileName = `${id}.webp`;
      const absPath = path.resolve(this.stickersDir, fileName);
      fs.writeFileSync(absPath, finalBuf);

      const record: WaStickerRecord = {
        id,
        label: `Stiker ${this.stickers.length + 1}`,
        source: 'wa',
        hash,
        fileName,
        mimeType: 'image/webp',
        createdAt: new Date().toISOString(),
      };
      this.stickers.unshift(record);
      this.saveStickers();
      console.log(
        `[whatsapp] Saved owner sticker ${id} from WA (animated=${isAnimated}, bytes=${finalBuf.length})`,
      );
    } catch (err) {
      console.warn('[whatsapp] Gagal menyimpan stiker pemilik:', err);
    }
  }

  public listStickers(): WaStickerRecord[] {
    return this.stickers.map((s) => this.toPublicSticker(s));
  }

  public getStickerFile(id: string): { filePath: string; mimeType: string } | null {
    const found = this.stickers.find((s) => s.id === id);
    if (!found?.fileName) return null;
    const filePath = this.resolveStickerFilePath(found.fileName);
    if (!filePath || !fs.existsSync(filePath)) return null;
    return { filePath, mimeType: 'image/webp' };
  }

  public async addUploadedSticker(input: {
    dataBase64: string;
    label?: string;
    mimeType?: string;
  }): Promise<WaStickerRecord> {
    if (this.stickers.length >= 50) {
      throw new Error('Koleksi stiker sudah penuh (maksimal 50 stiker).');
    }
    const rawMime = (input.mimeType || 'image/webp').toLowerCase().trim();
    const extMap: Record<string, string> = {
      'image/webp': 'webp',
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/gif': 'gif',
    };
    const extHint = extMap[rawMime];
    if (!extHint) {
      throw new Error('Format file harus WebP, PNG, JPG, atau GIF.');
    }

    const cleanedBase64 = (input.dataBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const rawBuf = Buffer.from(cleanedBase64, 'base64');
    if (rawBuf.length === 0) throw new Error('File stiker kosong.');
    if (rawBuf.length > 5 * 1024 * 1024) throw new Error('Ukuran file maksimal 5 MB.');

    // Always normalize to compliant WhatsApp 512x512 WebP sticker (<98 KB static / <480 KB animated)
    let finalBuf: Buffer;
    const isAnimRaw = this.isAnimatedWebp(rawBuf);
    const maxRawBytes = isAnimRaw ? 480_000 : 98_000;
    if (this.isWebpBuffer(rawBuf) && rawBuf.length <= maxRawBytes) {
      finalBuf = rawBuf;
    } else {
      const converted = await this.convertToWaStickerWebp(rawBuf, extHint);
      finalBuf = converted.buffer;
    }

    const hash = crypto.createHash('sha256').update(finalBuf).digest('hex').slice(0, 24);
    const existing = this.stickers.find((s) => s.hash === hash);
    if (existing) {
      throw new Error('Stiker ini sudah ada di koleksi kamu.');
    }

    const id = `stk_${crypto.randomBytes(5).toString('hex')}`;
    const fileName = `${id}.webp`;
    fs.writeFileSync(path.resolve(this.stickersDir, fileName), finalBuf);

    const record: WaStickerRecord = {
      id,
      label: (input.label || `Stiker ${this.stickers.length + 1}`).trim().slice(0, 48) || `Stiker ${this.stickers.length + 1}`,
      source: 'upload',
      hash,
      fileName,
      mimeType: 'image/webp',
      createdAt: new Date().toISOString(),
    };
    this.stickers.unshift(record);
    this.saveStickers();
    return this.toPublicSticker(record);
  }

  public updateStickerLabel(id: string, label: string): WaStickerRecord | null {
    const found = this.stickers.find((s) => s.id === id);
    if (!found) return null;
    found.label = label.trim().slice(0, 48) || found.label;
    this.saveStickers();
    return this.toPublicSticker(found);
  }

  public deleteSticker(id: string): boolean {
    const idx = this.stickers.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    const removed = this.stickers[idx];
    const filePath = this.resolveStickerFilePath(removed.fileName);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // non-fatal cleanup error
      }
    }
    this.stickers.splice(idx, 1);
    this.saveStickers();
    return true;
  }

  private async sendStickerToJid(jid: string, stickerId: string): Promise<void> {
    if (!this.sock || this.status !== 'connected') return;
    const found = this.stickers.find((s) => s.id === stickerId.trim());
    if (!found?.fileName) return;
    const filePath = this.resolveStickerFilePath(found.fileName);
    if (!filePath || !fs.existsSync(filePath)) return;

    let buffer: Buffer = fs.readFileSync(filePath);
    let isAnimated = this.isAnimatedWebp(buffer);
    const maxBytes = isAnimated ? 480_000 : 98_000;

    // Guarantee true WhatsApp WebP sticker format (512x512, within WA size limits)
    if (!this.isWebpBuffer(buffer) || buffer.length > maxBytes) {
      const converted = await this.convertToWaStickerWebp(buffer, this.isWebpBuffer(buffer) ? 'webp' : 'png');
      buffer = converted.buffer;
      isAnimated = converted.isAnimated;
      fs.writeFileSync(filePath, buffer);
    }

    await this.sock.sendMessage(jid, {
      sticker: buffer,
      mimetype: 'image/webp',
      isAnimated,
      width: 512,
      height: 512,
    });
    console.log(`[whatsapp] Sent owner sticker ${found.id} to ${jid} (animated=${isAnimated}, bytes=${buffer.length})`);
  }

  // ── Sticker.ly Direct Search, Fetch & Pack Import ──
  private extractStickerlyPackCode(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const urlMatch = trimmed.match(/sticker\.ly\/s\/([A-Za-z0-9]{4,12})/i);
    if (urlMatch?.[1]) return urlMatch[1].toUpperCase();
    // Bare pack code (e.g. "58OA9K", "DVXAZH") — exclude lowercase Indonesian search words
    if (/^[A-Z0-9]{5,10}$/.test(trimmed)) return trimmed;
    return null;
  }

  private isAllowedStickerlyMediaUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host !== 'stickerly.pstatic.net' && !host.endsWith('.pstatic.net')) return false;
      if (!parsed.pathname.startsWith('/sticker_pack/')) return false;
      return true;
    } catch {
      return false;
    }
  }

  private async fetchStickerlyMediaBuffer(url: string): Promise<{ buffer: Buffer; extHint: string }> {
    let currentUrl = url;
    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop += 1) {
      if (!this.isAllowedStickerlyMediaUrl(currentUrl)) {
        throw new Error('URL media Sticker.ly tidak valid.');
      }
      res = await fetch(currentUrl, {
        redirect: 'manual',
        headers: { 'User-Agent': 'androidapp.stickerly/3.17.0' },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error('Redirect Sticker.ly tanpa tujuan.');
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      break;
    }
    if (!res || !res.ok) {
      throw new Error(`Gagal mengunduh media Sticker.ly (${res?.status ?? 'err'}).`);
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > 4 * 1024 * 1024) {
      throw new Error('Ukuran stiker Sticker.ly terlalu besar.');
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      throw new Error('File stiker Sticker.ly tidak valid.');
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    const pathLower = new URL(currentUrl).pathname.toLowerCase();
    let extHint = 'png';
    if (ctype.includes('webp') || pathLower.endsWith('.webp')) extHint = 'webp';
    else if (ctype.includes('gif') || pathLower.endsWith('.gif')) extHint = 'gif';
    else if (ctype.includes('jpeg') || ctype.includes('jpg') || pathLower.endsWith('.jpg') || pathLower.endsWith('.jpeg')) extHint = 'jpg';
    return { buffer, extHint };
  }

  private async fetchStickerlyPack(packCode: string): Promise<{
    code: string;
    name: string;
    isAnimated: boolean;
    urls: string[];
  } | null> {
    if (!/^[A-Za-z0-9]{4,12}$/.test(packCode)) return null;
    try {
      const res = await fetch(`https://api.sticker.ly/v4/stickerPack/${encodeURIComponent(packCode)}`, {
        headers: {
          'User-Agent': 'androidapp.stickerly/3.17.0',
          'Accept-Encoding': 'identity',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        result?: {
          name?: string;
          isAnimated?: boolean;
          resourceUrlPrefix?: string;
          stickers?: Array<{ fileName?: string }>;
        };
      };
      const result = data?.result;
      if (!result?.resourceUrlPrefix || !Array.isArray(result.stickers) || result.stickers.length === 0) {
        return null;
      }
      const urls = result.stickers
        .map((s) => `${result.resourceUrlPrefix}${s?.fileName || ''}`)
        .filter((u) => this.isAllowedStickerlyMediaUrl(u))
        .slice(0, 24);
      if (urls.length === 0) return null;
      return {
        code: packCode.toUpperCase(),
        name: (result.name || `Sticker.ly ${packCode}`).trim().slice(0, 48),
        isAnimated: Boolean(result.isAnimated),
        urls,
      };
    } catch {
      return null;
    }
  }

  private async searchStickerlyPacks(keyword: string, limit = 5): Promise<string[]> {
    const cleaned = keyword.replace(/\s+/g, ' ').trim().slice(0, 60) || 'meme indo lucu';
    const codes = new Set<string>();
    const queries = [`site:sticker.ly/s/ ${cleaned}`, `sticker.ly/s/ ${cleaned}`];
    for (const q of queries) {
      if (codes.size >= limit) break;
      try {
        const text = await phoneWebSearch(q);
        for (const match of text.matchAll(/https?:\/\/(?:www\.)?sticker\.ly\/s\/([A-Za-z0-9]{4,12})/gi)) {
          if (match[1]) codes.add(match[1].toUpperCase());
          if (codes.size >= limit) break;
        }
      } catch {
        // try next query
      }
    }
    return Array.from(codes);
  }

  private async fetchRandomStickerlyWebp(queryOrPack: string): Promise<{
    buffer: Buffer;
    isAnimated: boolean;
    packName: string;
    packCode: string;
  }> {
    const directCode = this.extractStickerlyPackCode(queryOrPack);
    const candidateCodes = directCode
      ? [directCode]
      : await this.searchStickerlyPacks(queryOrPack, 5);

    if (candidateCodes.length === 0) {
      // Final fallback to popular Indonesian meme pack search
      const fallbackCodes = await this.searchStickerlyPacks('meme indo lucu', 4);
      candidateCodes.push(...fallbackCodes);
    }

    for (const code of candidateCodes.slice(0, 4)) {
      const pack = await this.fetchStickerlyPack(code);
      if (!pack || pack.urls.length === 0) continue;

      const freshPool = pack.urls.filter((u) => !this.recentStickerlyUrls.includes(u));
      const pool = freshPool.length > 0 ? freshPool : pack.urls;
      const chosenUrl = pool[Math.floor(Math.random() * pool.length)];

      try {
        const { buffer: rawBuf, extHint } = await this.fetchStickerlyMediaBuffer(chosenUrl);
        let finalBuf = rawBuf;
        let isAnimated = pack.isAnimated || this.isAnimatedWebp(rawBuf);
        const maxBytes = isAnimated ? 480_000 : 98_000;
        if (!this.isWebpBuffer(rawBuf) || rawBuf.length > maxBytes) {
          const converted = await this.convertToWaStickerWebp(rawBuf, extHint);
          finalBuf = converted.buffer;
          isAnimated = converted.isAnimated;
        }
        this.recentStickerlyUrls.push(chosenUrl);
        if (this.recentStickerlyUrls.length > 40) {
          this.recentStickerlyUrls.splice(0, this.recentStickerlyUrls.length - 40);
        }
        return { buffer: finalBuf, isAnimated, packName: pack.name, packCode: pack.code };
      } catch {
        continue;
      }
    }

    throw new Error('Stiker Sticker.ly tidak ditemukan untuk kata kunci tersebut.');
  }

  private async sendStickerlyToJid(jid: string, queryOrPack: string): Promise<void> {
    if (!this.sock || this.status !== 'connected') return;
    const { buffer, isAnimated, packName, packCode } = await this.fetchRandomStickerlyWebp(queryOrPack);
    await this.sock.sendMessage(jid, {
      sticker: buffer,
      mimetype: 'image/webp',
      isAnimated,
      width: 512,
      height: 512,
    });
    console.log(
      `[whatsapp] Sent Sticker.ly sticker (${packCode} "${packName}") to ${jid} (animated=${isAnimated}, bytes=${buffer.length})`,
    );
  }

  public async importStickerlyPack(
    queryOrUrl: string,
    limit = 6,
  ): Promise<{ packName: string; packCode: string; added: number; stickers: WaStickerRecord[] }> {
    const cleaned = (queryOrUrl || '').trim();
    if (!cleaned) {
      throw new Error('Masukkan link/kode pack Sticker.ly atau kata kunci pencarian.');
    }
    if (this.stickers.length >= 50) {
      throw new Error('Koleksi stiker sudah penuh (maksimal 50 stiker).');
    }

    const directCode = this.extractStickerlyPackCode(cleaned);
    const candidateCodes = directCode ? [directCode] : await this.searchStickerlyPacks(cleaned, 4);
    if (candidateCodes.length === 0) {
      throw new Error('Pack Sticker.ly tidak ditemukan. Coba kata kunci lain atau tempel link sticker.ly/s/...');
    }

    const cap = Math.min(10, Math.max(1, Math.floor(limit)));
    for (const code of candidateCodes) {
      const pack = await this.fetchStickerlyPack(code);
      if (!pack) continue;

      let added = 0;
      for (const url of pack.urls) {
        if (added >= cap || this.stickers.length >= 50) break;
        try {
          const { buffer: rawBuf, extHint } = await this.fetchStickerlyMediaBuffer(url);
          let finalBuf = rawBuf;
          const isAnim = pack.isAnimated || this.isAnimatedWebp(rawBuf);
          const maxBytes = isAnim ? 480_000 : 98_000;
          if (!this.isWebpBuffer(rawBuf) || rawBuf.length > maxBytes) {
            const converted = await this.convertToWaStickerWebp(rawBuf, extHint);
            finalBuf = converted.buffer;
          }
          const hash = crypto.createHash('sha256').update(finalBuf).digest('hex').slice(0, 24);
          if (this.stickers.some((s) => s.hash === hash)) continue;

          const id = `stk_${crypto.randomBytes(5).toString('hex')}`;
          const fileName = `${id}.webp`;
          fs.writeFileSync(path.resolve(this.stickersDir, fileName), finalBuf);
          this.stickers.unshift({
            id,
            label: `${pack.name} #${added + 1}`.slice(0, 48),
            source: 'stickerly',
            hash,
            fileName,
            mimeType: 'image/webp',
            createdAt: new Date().toISOString(),
          });
          added += 1;
        } catch {
          continue;
        }
      }

      if (added > 0) {
        this.saveStickers();
        return {
          packName: pack.name,
          packCode: pack.code,
          added,
          stickers: this.listStickers(),
        };
      }
    }

    throw new Error('Gagal mengambil stiker dari Sticker.ly (mungkin pack kosong atau sudah tersimpan semua).');
  }

  // ── Saluran WhatsApp Milik Pemilik (Newsletter) ──
  private get channelsDbFile(): string {
    return path.resolve(this.projectsRoot, 'channels.json');
  }

  private loadChannels(): void {
    try {
      if (!fs.existsSync(this.channelsDbFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.channelsDbFile, 'utf8'));
      if (!Array.isArray(raw)) return;
      this.channels = raw.filter(
        (item): item is WaChannelRecord =>
          Boolean(
            item &&
              typeof item.jid === 'string' &&
              item.jid.endsWith('@newsletter') &&
              (item.role === 'OWNER' || item.role === 'ADMIN'),
          ),
      );
    } catch {
      this.channels = [];
    }
  }

  private saveChannels(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.channelsDbFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.channels.slice(0, 50), null, 2), 'utf8');
      fs.renameSync(tmp, this.channelsDbFile);
    } catch (err) {
      console.warn('[whatsapp] Gagal menyimpan channels:', err);
    }
  }

  private extractChannelIdentifier(input: string): { type: 'invite' | 'jid'; key: string } | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    if (/^\d{8,30}@newsletter$/i.test(trimmed)) {
      return { type: 'jid', key: trimmed.toLowerCase() };
    }
    const urlMatch = trimmed.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]{8,48})/i);
    if (urlMatch?.[1]) {
      return { type: 'invite', key: urlMatch[1] };
    }
    if (/^[A-Za-z0-9_-]{14,48}$/.test(trimmed)) {
      return { type: 'invite', key: trimmed };
    }
    return null;
  }

  private parseChannelMetadata(raw: unknown): {
    record: WaChannelRecord | null;
    role: string;
  } {
    const meta = raw as {
      id?: string;
      jid?: string;
      name?: string;
      description?: string;
      invite?: string;
      subscribers?: number;
      verification?: string;
      thread_metadata?: {
        name?: { text?: string } | string;
        description?: { text?: string } | string;
        invite?: string;
        subscribers_count?: string | number;
        verification?: string;
      };
      viewer_metadata?: { role?: string };
    } | null;

    let rawId = meta?.id || (meta as any)?.jid || (meta as any)?.newsletter_jid || '';
    if (rawId && !rawId.includes('@')) {
      rawId = `${rawId}@newsletter`;
    }
    if (!rawId || !rawId.endsWith('@newsletter')) {
      return { record: null, role: 'GUEST' };
    }
    const roleRaw = String(
      meta?.viewer_metadata?.role ||
        (meta as any)?.role ||
        (meta as any)?.viewerRole ||
        (meta as any)?.membership ||
        '',
    ).toUpperCase();
    const isOwner = roleRaw === 'OWNER' || roleRaw === 'CREATOR';
    const isAdmin = isOwner || roleRaw === 'ADMIN' || roleRaw === 'SUPERADMIN';
    if (!isAdmin) {
      return { record: null, role: roleRaw || 'GUEST' };
    }
    const role: 'OWNER' | 'ADMIN' = isOwner ? 'OWNER' : 'ADMIN';

    const thread = meta?.thread_metadata;
    const rawName =
      typeof thread?.name === 'string'
        ? thread.name
        : thread?.name?.text || meta?.name || (meta as any)?.subject || 'Saluran WhatsApp';
    const rawDesc =
      typeof thread?.description === 'string'
        ? thread.description
        : thread?.description?.text || meta?.description || '';
    const inviteCode = (thread?.invite || meta?.invite || (meta as any)?.inviteCode || '').trim() || undefined;
    const subsRaw = Number(thread?.subscribers_count ?? meta?.subscribers ?? (meta as any)?.subscribersCount ?? 0);
    const verified =
      String(thread?.verification || meta?.verification || '').toUpperCase() === 'VERIFIED';
    const now = new Date().toISOString();
    const existing = this.channels.find((c) => c.jid === rawId);

    return {
      role,
      record: {
        jid: rawId,
        name: String(rawName).trim().slice(0, 100) || 'Saluran WhatsApp',
        description: String(rawDesc).trim().slice(0, 500),
        inviteCode,
        inviteUrl: inviteCode ? `https://whatsapp.com/channel/${inviteCode}` : undefined,
        subscribersCount: Number.isFinite(subsRaw) ? Math.max(0, Math.floor(subsRaw)) : 0,
        role,
        verified,
        addedAt: existing?.addedAt || now,
        updatedAt: now,
      },
    };
  }

  private async syncChannelByJidIfOwned(jid: string): Promise<void> {
    if (!this.sock || this.status !== 'connected' || !jid.endsWith('@newsletter')) return;
    if (this.seenChannelJids.has(jid)) return;
    this.seenChannelJids.add(jid);
    try {
      const meta = await this.sock.newsletterMetadata('jid', jid);
      const { record } = this.parseChannelMetadata(meta);
      if (!record) return;
      const idx = this.channels.findIndex((c) => c.jid === record.jid);
      if (idx >= 0) this.channels[idx] = record;
      else this.channels.unshift(record);
      this.saveChannels();
      console.log(`[whatsapp] Auto-detected owned channel "${record.name}" (${record.jid}, role=${record.role})`);
    } catch {
      // non-fatal metadata lookup error
    }
  }

  private makeNotConnectedError(): Error & { code: string } {
    const err = new Error('WhatsApp belum terhubung. Tautkan nomor kamu dulu.') as Error & { code: string };
    err.code = 'WA_NOT_CONNECTED';
    return err;
  }

  public lastMexDebug?: { qid?: string; rawType?: string; error?: string; count?: number };

  private async fetchSubscribedNewsletters(): Promise<unknown[]> {
    if (!this.sock || this.status !== 'connected') return [];
    const sockAny = this.sock as any;
    const queryIds = ['6388546374527196', '6630990490272927'];
    const varOptions = [{}, { fetch_viewer_metadata: true }];

    for (const qid of queryIds) {
      for (const variables of varOptions) {
        try {
          const raw = await executeWMexQuery(
            variables,
            qid,
            '',
            sockAny.query,
            sockAny.generateMessageTag,
          );
          if (raw && typeof raw === 'object') {
            const list =
              (raw as any).xwa2_newsletter_subscribed ||
              (raw as any).xwa2_newsletter_subscribed_v2 ||
              (raw as any).newsletters ||
              (raw as any).result ||
              (Array.isArray(raw) ? raw : []);
            if (Array.isArray(list) && list.length > 0) {
              this.lastMexDebug = { qid, rawType: typeof raw, count: list.length };
              return list;
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.lastMexDebug = { qid, error: msg };
        }
      }
    }
    return [];
  }

  public listChannels(): WaChannelRecord[] {
    return [...this.channels];
  }

  public async refreshChannels(): Promise<WaChannelRecord[]> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }

    // 1. Fetch all newsletters subscribed by this WhatsApp account
    try {
      const discovered = await this.fetchSubscribedNewsletters();
      for (const item of discovered) {
        const { record } = this.parseChannelMetadata(item);
        if (record) {
          const idx = this.channels.findIndex((c) => c.jid === record.jid);
          if (idx >= 0) this.channels[idx] = record;
          else this.channels.unshift(record);
        }
      }
    } catch (err) {
      console.warn('[whatsapp] fetchSubscribedNewsletters failed:', err);
    }

    // 2. Refresh metadata for all owned channels
    const next: WaChannelRecord[] = [];
    for (const ch of this.channels) {
      try {
        const meta = await this.sock.newsletterMetadata('jid', ch.jid);
        const { record } = this.parseChannelMetadata(meta);
        if (record) next.push(record);
      } catch {
        // Keep existing record on transient network error
        next.push(ch);
      }
    }
    this.channels = next;
    this.saveChannels();
    return this.listChannels();
  }

  public async linkOwnedChannel(input: string): Promise<WaChannelRecord> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    const ident = this.extractChannelIdentifier(input);
    if (!ident) {
      throw new Error('Tempel link saluran (whatsapp.com/channel/...), kode undangan, atau ID @newsletter yang valid.');
    }
    const meta = await this.sock.newsletterMetadata(ident.type, ident.key);
    if (!meta) {
      throw new Error('Saluran WhatsApp tidak ditemukan.');
    }
    const { record, role } = this.parseChannelMetadata(meta);
    if (!record) {
      throw new Error(
        `Akun WhatsApp kamu bukan pemilik atau admin di saluran ini (status: ${role.toLowerCase()}).`,
      );
    }
    const idx = this.channels.findIndex((c) => c.jid === record.jid);
    if (idx >= 0) this.channels[idx] = record;
    else this.channels.unshift(record);
    this.saveChannels();
    return record;
  }

  public async createChannel(name: string, description?: string): Promise<WaChannelRecord> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    const cleanName = (name || '').trim().slice(0, 100);
    if (!cleanName) {
      throw new Error('Nama saluran wajib diisi.');
    }
    const cleanDesc = (description || '').trim().slice(0, 500);
    const created = await this.sock.newsletterCreate(cleanName, cleanDesc || undefined);
    if (!created?.id) {
      throw new Error('Gagal membuat saluran WhatsApp.');
    }
    const now = new Date().toISOString();
    const record: WaChannelRecord = {
      jid: created.id,
      name: created.name || cleanName,
      description: created.description || cleanDesc,
      inviteCode: created.invite || undefined,
      inviteUrl: created.invite ? `https://whatsapp.com/channel/${created.invite}` : undefined,
      subscribersCount: created.subscribers ?? 0,
      role: 'OWNER',
      verified: String(created.verification || '').toUpperCase() === 'VERIFIED',
      addedAt: now,
      updatedAt: now,
    };
    this.channels = [record, ...this.channels.filter((c) => c.jid !== record.jid)];
    this.saveChannels();
    return record;
  }

  public async updateChannel(
    jid: string,
    patch: { name?: string; description?: string },
  ): Promise<WaChannelRecord> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    const idx = this.channels.findIndex((c) => c.jid === jid);
    if (idx === -1) {
      throw new Error('Saluran tidak ditemukan di daftar saluran milik kamu.');
    }
    const current = this.channels[idx];
    const nextName = typeof patch.name === 'string' ? patch.name.trim().slice(0, 100) : '';
    const nextDesc =
      typeof patch.description === 'string' ? patch.description.trim().slice(0, 500) : undefined;

    if (nextName && nextName !== current.name) {
      await this.sock.newsletterUpdateName(jid, nextName);
      current.name = nextName;
    }
    if (nextDesc !== undefined && nextDesc !== current.description) {
      await this.sock.newsletterUpdateDescription(jid, nextDesc);
      current.description = nextDesc;
    }
    current.updatedAt = new Date().toISOString();
    this.channels[idx] = current;
    this.saveChannels();
    return current;
  }

  public unlinkChannel(jid: string): boolean {
    const before = this.channels.length;
    this.channels = this.channels.filter((c) => c.jid !== jid);
    if (this.channels.length === before) return false;
    this.saveChannels();
    return true;
  }

  public async postToChannels(input: {
    jids: string[];
    message?: string;
    image?: { dataBase64?: string; mimeType?: string; name?: string };
  }): Promise<{
    results: Array<{ jid: string; name: string; ok: boolean; error?: string }>;
  }> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    const allowedMap = new Map(this.channels.map((c) => [c.jid, c]));
    const targets = Array.from(new Set((input.jids || []).filter((id) => id && allowedMap.has(id))));
    if (targets.length === 0) {
      throw new Error('Pilih minimal 1 saluran milik kamu.');
    }
    const text = (input.message || '').trim().slice(0, 4000);

    let imgBuf: Buffer | null = null;
    if (input.image?.dataBase64) {
      const mime = (input.image.mimeType || 'image/jpeg').toLowerCase().trim();
      if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) {
        throw new Error('Format foto harus JPG, PNG, WebP, atau GIF.');
      }
      const cleanedB64 = input.image.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const buf = Buffer.from(cleanedB64, 'base64');
      if (buf.length === 0) throw new Error('File foto kosong.');
      if (buf.length > 8 * 1024 * 1024) throw new Error('Ukuran foto maksimal 8 MB.');
      imgBuf = buf;
    }

    if (!text && !imgBuf) {
      throw new Error('Isi pesan atau pilih foto untuk diposting ke saluran.');
    }

    const results: Array<{ jid: string; name: string; ok: boolean; error?: string }> = [];
    for (let i = 0; i < targets.length; i += 1) {
      const targetJid = targets[i];
      const info = allowedMap.get(targetJid)!;
      try {
        if (imgBuf) {
          await this.sock.sendMessage(targetJid, {
            image: imgBuf,
            ...(text ? { caption: text } : {}),
          });
        } else {
          await this.sock.sendMessage(targetJid, { text });
        }
        results.push({ jid: targetJid, name: info.name, ok: true });
      } catch (err) {
        results.push({
          jid: targetJid,
          name: info.name,
          ok: false,
          error: err instanceof Error ? err.message : 'Gagal mengirim ke saluran.',
        });
      }
      if (i < targets.length - 1) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    return { results };
  }
}
