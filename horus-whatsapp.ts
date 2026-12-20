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
  downloadContentFromMessage,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  getBinaryNodeChild,
  getBinaryNodeChildren,
  normalizeMessageContent,
  proto,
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
  isAdmin?: boolean;
}

export interface WaPushMemberResult {
  phoneNumber: string;
  jid: string;
  groupJid: string;
  groupName: string;
  status: 'added' | 'invited' | 'already' | 'failed';
  message: string;
}

export interface WaPushSummary {
  total: number;
  added: number;
  invited: number;
  dmInvited?: number;
  already: number;
  failed: number;
}

export interface WaPushPoolEntry {
  phone: string;
  jid: string;
  checkedAt: string;
  lastUsedAt?: string;
  lastOutcome?: 'added' | 'invited' | 'already' | 'failed';
  addedCount?: number;
  invitedCount?: number;
  failCount?: number;
  skipUntil?: string;
}

export interface WaPushRecord {
  id: string;
  timestamp: string;
  groupJids: string[];
  groupNames: string[];
  totalRequested: number;
  summary: WaPushSummary;
  results: WaPushMemberResult[];
  error?: string;
}

export interface WaPushTarget {
  phone: string;
  jid: string;
  lid?: string;
}

export interface WaPushCheckpoint {
  id: string;
  mode: 'group' | 'manual';
  groupJids: string[];
  groupNames: string[];
  remainingByGroup: Array<{
    groupJid: string;
    groupName: string;
    targets: WaPushTarget[];
  }>;
  summary: WaPushSummary;
  results: WaPushMemberResult[];
  delayMs: number;
  batchSize?: number;
  batchRestSec?: number;
  autoInviteOn403?: boolean;
  totalRemaining: number;
  stoppedReason?: string;
  updatedAt: string;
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

export interface WaFoundChannel {
  code: string;
  inviteUrl: string;
  jid: string;
  name: string;
  description: string;
  subscribersCount: number;
  verified: boolean;
  alreadyFollowed: boolean;
}

export interface WaFollowChannelResult {
  input: string;
  jid?: string;
  name?: string;
  status: 'followed' | 'already' | 'failed';
  error?: string;
}

export interface WaChannelPost {
  id: string;
  text: string;
  timestamp: number;
  imageBase64?: string;
  imageMimeType?: string;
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
  hasSavedSession: boolean;
  savedPhone: string | null;
  savedName: string | null;
  lastConnectedAt: string | null;
  reconnectAttempts: number;
  sessionSaved: boolean;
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
  private readonly credsBackupFile: string;
  private readonly sessionMetaFile: string;
  private manualDisconnect = false;
  private loggedOutByWhatsApp = false;
  private pairingRequested = false;
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private connectPromise: Promise<WaPublicStatus> | null = null;
  private socketGeneration = 0;
  private lastConnectedAt: string | null = null;
  private savedName: string | null = null;
  private savedPhone: string | null = null;
  private saveCredsChain: Promise<void> = Promise.resolve();
  private lastCredsBackupAt = 0;

  private projects: WaProjectRecord[] = [];
  private broadcasts: WaBroadcastRecord[] = [];
  private stickers: WaStickerRecord[] = [];
  private channels: WaChannelRecord[] = [];
  private seenChannelJids = new Set<string>();
  private recentStickerlyUrls: string[] = [];
  private pushHistoryFile: string;
  private pushCheckpointFile: string;
  private activeWaPoolFile: string;
  private hlrStatsFile: string;
  private pushHistory: WaPushRecord[] = [];
  private pushCheckpoint: WaPushCheckpoint | null = null;
  private activeWaPool: WaPushPoolEntry[] = [];
  private activeWaClusters: string[] = [];
  private hlrStats = new Map<string, { checked: number; found: number }>();
  private pushCancelRequested = false;
  public activePushProgress: {
    running: boolean;
    phase: 'idle' | 'checking' | 'adding' | 'inviting' | 'cooldown' | 'done' | 'stopped' | 'error';
    current: number;
    total: number;
    checkedCount: number;
    activeFound: number;
    poolReused: number;
    skippedExisting: number;
    dmInvited: number;
    rateLimitHits: number;
    cooldownSec: number;
    cooldownReason?: string;
    currentPhone?: string;
    currentGroupName?: string;
    summary: WaPushSummary;
    recentResults: WaPushMemberResult[];
    error?: string;
  } = {
    running: false,
    phase: 'idle',
    current: 0,
    total: 0,
    checkedCount: 0,
    activeFound: 0,
    poolReused: 0,
    skippedExisting: 0,
    dmInvited: 0,
    rateLimitHits: 0,
    cooldownSec: 0,
    summary: { total: 0, added: 0, invited: 0, dmInvited: 0, already: 0, failed: 0 },
    recentResults: [],
  };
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
    this.pushHistoryFile = path.resolve(this.projectsRoot, 'push-history.json');
    this.pushCheckpointFile = path.resolve(this.projectsRoot, 'push-checkpoint.json');
    this.activeWaPoolFile = path.resolve(this.projectsRoot, 'active-wa-pool.json');
    this.hlrStatsFile = path.resolve(this.projectsRoot, 'hlr-stats.json');
    this.credsBackupFile = path.resolve(this.projectsRoot, 'wa-creds-backup.json');
    this.sessionMetaFile = path.resolve(this.projectsRoot, 'wa-session-meta.json');
    fs.mkdirSync(this.authDir, { recursive: true });
    fs.mkdirSync(this.projectsRoot, { recursive: true });
    this.loadSettings();
    this.loadProjects();
    this.loadBuyerSessions();
    this.loadBroadcasts();
    this.loadPushHistory();
    this.loadPushCheckpoint();
    this.loadActiveWaPool();
    this.loadHlrStats();
    this.loadStickers();
    this.loadChannels();
    this.loadSessionMeta();
    this.startBroadcastScheduler();
    this.startConnectionWatchdog();

    // Auto-resume existing WhatsApp session (with .bak & backup recovery if creds.json was interrupted)
    const recoveredCreds = this.readValidRegisteredCreds();
    if (recoveredCreds) {
      const mePhone = jidToPhone(recoveredCreds.me?.id || '');
      if (mePhone && !this.targetPhoneNumber) this.targetPhoneNumber = mePhone;
      if (mePhone && !this.savedPhone) this.savedPhone = mePhone;
      if (recoveredCreds.me?.name && !this.savedName) this.savedName = recoveredCreds.me.name;
      if (recoveredCreds.me?.id && !this.connectedJid) this.connectedJid = recoveredCreds.me.id;
      void this.connect({ mode: 'resume' }).catch((err) => {
        console.warn('[whatsapp] Auto-resume failed:', err);
      });
    }
  }

  private loadSessionMeta(): void {
    try {
      if (!fs.existsSync(this.sessionMetaFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.sessionMetaFile, 'utf8')) as {
        phone?: string;
        name?: string;
        jid?: string;
        lastConnectedAt?: string;
      };
      if (raw?.phone) {
        this.savedPhone = raw.phone;
        if (!this.targetPhoneNumber) this.targetPhoneNumber = raw.phone;
      }
      if (raw?.name) this.savedName = raw.name;
      if (raw?.jid) this.connectedJid = raw.jid;
      if (raw?.lastConnectedAt) this.lastConnectedAt = raw.lastConnectedAt;
    } catch {
      // ignore corrupt meta
    }
  }

  private saveSessionMeta(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.sessionMetaFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            phone: this.savedPhone || this.targetPhoneNumber || null,
            name: this.savedName || this.connectedName || null,
            jid: this.connectedJid || null,
            lastConnectedAt: this.lastConnectedAt || null,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
        'utf8',
      );
      fs.renameSync(tmp, this.sessionMetaFile);
    } catch {
      // ignore
    }
  }

  private readValidRegisteredCreds(): { registered?: boolean; me?: { id?: string; name?: string } } | null {
    const credsPath = path.join(this.authDir, 'creds.json');
    const bakPath = path.join(this.authDir, 'creds.json.bak');
    const candidates = [credsPath, bakPath, this.credsBackupFile];

    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      try {
        const rawText = fs.readFileSync(filePath, 'utf8');
        if (!rawText.trim()) continue;
        const parsed = JSON.parse(rawText) as { registered?: boolean; me?: { id?: string; name?: string } };
        if (parsed?.registered) {
          // Self-heal primary creds.json if loaded from .bak or backup mirror
          if (filePath !== credsPath) {
            try {
              fs.mkdirSync(this.authDir, { recursive: true });
              const tmp = `${credsPath}.restore.tmp`;
              fs.writeFileSync(tmp, rawText, 'utf8');
              fs.renameSync(tmp, credsPath);
              console.log(`[whatsapp] Restored creds.json from ${path.basename(filePath)}`);
            } catch {
              // ignore restore write failure
            }
          }
          return parsed;
        }
      } catch {
        // try next candidate
      }
    }
    return null;
  }

  private backupRegisteredCreds(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastCredsBackupAt < 15_000) return;
    const credsPath = path.join(this.authDir, 'creds.json');
    if (!fs.existsSync(credsPath)) return;
    try {
      const rawText = fs.readFileSync(credsPath, 'utf8');
      if (!rawText.trim()) return;
      const parsed = JSON.parse(rawText) as { registered?: boolean };
      if (!parsed?.registered) return;
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.credsBackupFile}.tmp`;
      fs.writeFileSync(tmp, rawText, 'utf8');
      fs.renameSync(tmp, this.credsBackupFile);
      this.lastCredsBackupAt = now;
    } catch {
      // ignore
    }
  }

  private hasSavedSession(): boolean {
    if (this.loggedOutByWhatsApp) return false;
    return Boolean(this.readValidRegisteredCreds());
  }

  private clearSavedAuthFiles(): void {
    fs.rmSync(this.authDir, { recursive: true, force: true });
    fs.mkdirSync(this.authDir, { recursive: true });
    try {
      if (fs.existsSync(this.credsBackupFile)) fs.unlinkSync(this.credsBackupFile);
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(this.sessionMetaFile)) fs.unlinkSync(this.sessionMetaFile);
    } catch {
      // ignore
    }
    this.savedName = null;
    this.savedPhone = null;
    this.lastConnectedAt = null;
  }

  private startConnectionWatchdog(): void {
    if (this.watchdogTimer) return;
    this.watchdogTimer = setInterval(() => {
      if (this.manualDisconnect || this.loggedOutByWhatsApp) return;
      if (this.status === 'connected' || this.status === 'connecting' || this.status === 'pairing' || this.status === 'qr') {
        return;
      }
      if (this.connectPromise || this.reconnectTimer) return;
      if (!this.hasSavedSession()) return;
      console.log('[whatsapp] Watchdog detected dropped saved session — attempting auto-reconnect...');
      void this.connect({ mode: 'resume' }).catch(() => {});
    }, 45_000);
    this.watchdogTimer.unref();
  }

  public pauseForShutdown(): void {
    this.manualDisconnect = true;
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.backupRegisteredCreds(true);
    this.saveSessionMeta();
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore close error on shutdown
      }
      this.sock = null;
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
    const savedCreds = this.loggedOutByWhatsApp ? null : this.readValidRegisteredCreds();
    const hasSaved = Boolean(savedCreds);
    const derivedPhone = this.savedPhone || this.targetPhoneNumber || jidToPhone(savedCreds?.me?.id || '') || null;
    const derivedName = this.savedName || this.connectedName || savedCreds?.me?.name || null;
    return {
      status: this.status,
      mode: this.connectMode,
      pairingCode: this.pairingCode,
      qrDataUrl: this.qrDataUrl,
      phoneNumber: derivedPhone,
      connectedJid: this.connectedJid,
      connectedName: this.connectedName,
      hasSavedSession: hasSaved,
      savedPhone: hasSaved ? derivedPhone : null,
      savedName: hasSaved ? derivedName : null,
      lastConnectedAt: this.lastConnectedAt,
      reconnectAttempts: this.reconnectAttempts,
      sessionSaved: hasSaved,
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

  public async connect(options: {
    mode: 'pairing' | 'qr' | 'resume';
    phoneNumber?: string;
    forceReset?: boolean;
  }): Promise<WaPublicStatus> {
    if (this.connectPromise && !options.forceReset) {
      return this.connectPromise;
    }
    const run = this.connectInternal(options);
    this.connectPromise = run;
    try {
      return await run;
    } finally {
      if (this.connectPromise === run) {
        this.connectPromise = null;
      }
    }
  }

  private async connectInternal(options: {
    mode: 'pairing' | 'qr' | 'resume';
    phoneNumber?: string;
    forceReset?: boolean;
  }): Promise<WaPublicStatus> {
    this.manualDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const forceReset = Boolean(options.forceReset);
    const savedCreds = forceReset ? null : this.readValidRegisteredCreds();
    const isRegistered = Boolean(savedCreds);
    const requestedMode = options.mode === 'resume' ? (isRegistered ? 'qr' : 'pairing') : options.mode === 'qr' ? 'qr' : 'pairing';
    const cleanPhone = sanitizePhoneNumber(options.phoneNumber || '');

    if (options.mode === 'resume' && !isRegistered) {
      this.status = 'disconnected';
      throw new Error('Belum ada sesi WhatsApp tersimpan. Silakan tautkan dengan kode pairing atau QR.');
    }

    if (requestedMode === 'pairing' && !isRegistered && (!cleanPhone || cleanPhone.length < 8)) {
      throw new Error('Masukkan nomor WhatsApp aktif (contoh: 6281234567890) untuk membuat kode pairing.');
    }

    // Increment generation BEFORE closing old socket so stale close events cannot trigger duplicate reconnects
    this.socketGeneration += 1;
    const myGeneration = this.socketGeneration;

    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore close error
      }
      this.sock = null;
    }

    if (forceReset) {
      this.loggedOutByWhatsApp = false;
      this.reconnectAttempts = 0;
      this.clearSavedAuthFiles();
    } else if (!isRegistered) {
      // Only wipe incomplete unregistered auth when explicitly starting a new pairing/QR attempt
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
      this.loggedOutByWhatsApp = false;
    }

    this.connectMode = requestedMode;
    if (cleanPhone) {
      this.targetPhoneNumber = cleanPhone;
    } else if (savedCreds?.me?.id && !this.targetPhoneNumber) {
      this.targetPhoneNumber = jidToPhone(savedCreds.me.id);
    }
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
      markOnlineOnConnect: false,
      keepAliveIntervalMs: 25_000,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      retryRequestDelayMs: 500,
      maxMsgRetryCount: 5,
      generateHighQualityLinkPreview: false,
      fireInitQueries: true,
    });

    this.sock = sock;

    // Serialize creds saves so rapid pre-key/session updates never race, and mirror registered creds to backup
    sock.ev.on('creds.update', () => {
      this.saveCredsChain = this.saveCredsChain
        .then(() => saveCreds())
        .then(() => {
          if (sock.authState.creds.registered) {
            this.backupRegisteredCreds(false);
          }
        })
        .catch(() => {});
    });

    sock.ev.on('connection.update', async (update) => {
      if (this.sock !== sock || this.socketGeneration !== myGeneration) return;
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
              const rawMsg = err instanceof Error ? err.message : 'Gagal meminta kode pairing';
              this.lastError = this.isRateLimitText(rawMsg)
                ? 'WhatsApp sedang membatasi permintaan kode pairing (rate-overlimit). Tunggu beberapa menit atau gunakan tautan QR Code.'
                : rawMsg;
              this.status = 'error';
            }
          }
        } else {
          // If we already have a registered session, avoid overwriting status with a QR code prematurely
          if (sock.authState.creds.registered) {
            return;
          }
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
        this.loggedOutByWhatsApp = false;
        this.pairingCode = null;
        this.qrDataUrl = null;
        this.lastError = null;
        this.reconnectAttempts = 0;
        this.lastConnectedAt = new Date().toISOString();
        this.connectedJid = sock.user?.id || null;
        this.connectedName = sock.user?.name || this.targetPhoneNumber || jidToPhone(sock.user?.id || '');
        this.savedName = this.connectedName;
        if (sock.user?.id) {
          const phone = jidToPhone(sock.user.id);
          if (phone) {
            this.targetPhoneNumber = phone;
            this.savedPhone = phone;
          }
        }
        // Flush creds backup & session metadata immediately on stable open
        void this.saveCredsChain.then(() => {
          this.backupRegisteredCreds(true);
          this.saveSessionMeta();
        });
        console.log(`[whatsapp] Connected as ${this.connectedName} (${this.connectedJid})`);
        void this.refreshChannels().catch((err) => {
          console.warn('[whatsapp] Initial channels auto-fetch failed:', err);
        });
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
          ?.statusCode;
        const errMsg = lastDisconnect?.error instanceof Error ? lastDisconnect.error.message : '';
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (this.manualDisconnect) {
          this.status = 'disconnected';
          return;
        }

        if (isLoggedOut) {
          console.warn(`[whatsapp] Session logged out by WhatsApp (401): ${errMsg || 'loggedOut'}`);
          this.loggedOutByWhatsApp = true;
          this.clearSavedAuthFiles();
          this.status = 'disconnected';
          this.connectedJid = null;
          this.connectedName = null;
          this.pairingCode = null;
          this.qrDataUrl = null;
          this.reconnectAttempts = 0;
          this.lastError = 'Perangkat dikeluarkan dari WhatsApp HP. Silakan tautkan ulang.';
          return;
        }

        // Preserve saved auth on ALL non-401 disconnects (408 timeout, 428 closed, 440 replaced, 500, 503, 515 restartRequired)
        const registeredNow = Boolean(sock.authState.creds.registered || this.readValidRegisteredCreds());
        if (registeredNow || statusCode === DisconnectReason.restartRequired) {
          this.reconnectAttempts += 1;
          let delayMs: number;
          if (statusCode === DisconnectReason.restartRequired) {
            delayMs = 1000;
          } else if (statusCode === DisconnectReason.connectionReplaced) {
            // Wait longer on conflict (440) to avoid aggressive kick-loops
            delayMs = Math.min(35_000, 12_000 + this.reconnectAttempts * 3_000);
          } else {
            delayMs = Math.min(45_000, Math.round(2500 * Math.pow(1.45, Math.min(this.reconnectAttempts - 1, 8))));
          }
          this.status = 'connecting';
          this.lastError =
            statusCode === DisconnectReason.restartRequired
              ? null
              : `Koneksi sempat terputus (kode ${statusCode ?? 'jaringan'}). Menyambung ulang otomatis (${Math.round(delayMs / 1000)} dtk)...`;
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (this.manualDisconnect || this.loggedOutByWhatsApp) return;
            void this.connect({ mode: 'resume' }).catch(() => {});
          }, delayMs);
          this.reconnectTimer.unref();
          return;
        }

        this.status = 'error';
        this.lastError = `Koneksi terputus (kode ${statusCode ?? 'unknown'}). Coba hubungkan ulang.`;
      }
    });

    // Capture recent owner stickers AND owned channels synced on connect/reconnect
    sock.ev.on('messaging-history.set', ({ chats, messages }) => {
      if (this.sock !== sock || this.socketGeneration !== myGeneration) return;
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
    this.socketGeneration += 1;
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
      this.loggedOutByWhatsApp = true;
      this.clearSavedAuthFiles();
      this.connectedJid = null;
      this.connectedName = null;
      this.targetPhoneNumber = null;
    }
    this.reconnectAttempts = 0;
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
    const myPhone = (this.targetPhoneNumber || jidToPhone(this.connectedJid || '')).replace(/\D/g, '');
    const myJidBase = (this.connectedJid || this.sock.user?.id || '').split(':')[0].split('@')[0];
    const myLidBase = ((this.sock.user as { lid?: string } | undefined)?.lid || '').split(':')[0].split('@')[0];

    return Object.values(participating)
      .filter((g) => Boolean(g?.id && g.id.endsWith('@g.us')))
      .map((g) => {
        const participants = Array.isArray(g.participants) ? g.participants : [];
        const me = participants.find((p) => {
          const pId = String(p?.id || '').split(':')[0].split('@')[0];
          const pPhone = String((p as { phoneNumber?: string })?.phoneNumber || '').split(':')[0].split('@')[0].replace(/\D/g, '');
          const pLid = String((p as { lid?: string })?.lid || '').split(':')[0].split('@')[0];
          return (
            (myJidBase && pId === myJidBase) ||
            (myPhone && (pId === myPhone || pPhone === myPhone)) ||
            (myLidBase && (pId === myLidBase || pLid === myLidBase))
          );
        });
        const isAdmin = Boolean(me && (me.admin === 'admin' || me.admin === 'superadmin'));
        return {
          jid: g.id,
          name: (g.subject || 'Grup Tanpa Nama').trim(),
          participantCount: participants.length,
          isAnnounce: Boolean(g.announce),
          isAdmin,
        };
      })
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

  public async listFollowedChannels(): Promise<
    Array<{
      jid: string;
      name: string;
      description: string;
      inviteUrl?: string;
      subscribersCount: number;
      verified: boolean;
      role: string;
    }>
  > {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }

    const byJid = new Map<
      string,
      {
        jid: string;
        name: string;
        description: string;
        inviteUrl?: string;
        subscribersCount: number;
        verified: boolean;
        role: string;
      }
    >();

    try {
      const subscribed = await this.fetchSubscribedNewsletters();
      for (const item of subscribed) {
        const summary = this.extractChannelMetadataSummary(item);
        if (!summary) continue;
        byJid.set(summary.jid, {
          jid: summary.jid,
          name: summary.name,
          description: summary.description,
          inviteUrl: summary.inviteCode ? `https://whatsapp.com/channel/${summary.inviteCode}` : undefined,
          subscribersCount: summary.subscribersCount,
          verified: summary.verified,
          role: summary.role,
        });
      }
    } catch {
      // fall through to cached channels
    }

    // Also include any owned/admin channels already known locally
    for (const ch of this.channels) {
      if (!byJid.has(ch.jid)) {
        byJid.set(ch.jid, {
          jid: ch.jid,
          name: ch.name,
          description: ch.description,
          inviteUrl: ch.inviteUrl,
          subscribersCount: ch.subscribersCount,
          verified: ch.verified,
          role: ch.role,
        });
      }
    }

    // Sort followed (non-owned) channels first so picking another channel as source is effortless
    return Array.from(byJid.values()).sort((a, b) => {
      const aOwn = a.role === 'OWNER' || a.role === 'ADMIN' ? 1 : 0;
      const bOwn = b.role === 'OWNER' || b.role === 'ADMIN' ? 1 : 0;
      if (aOwn !== bOwn) return aOwn - bOwn;
      return a.name.localeCompare(b.name, 'id');
    });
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

  private extractChannelInviteCodes(text: string): string[] {
    const codes = new Set<string>();
    const re = /whatsapp\.com\/channel\/([A-Za-z0-9_-]{16,40})/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[1]) codes.add(m[1]);
    }
    return Array.from(codes);
  }

  private extractChannelMetadataSummary(raw: unknown): {
    jid: string;
    name: string;
    description: string;
    inviteCode?: string;
    subscribersCount: number;
    verified: boolean;
    role: string;
  } | null {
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
    if (rawId && !rawId.includes('@')) rawId = `${rawId}@newsletter`;
    if (!rawId || !rawId.endsWith('@newsletter')) return null;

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
    const verified = String(thread?.verification || meta?.verification || '').toUpperCase() === 'VERIFIED';
    const role = String(meta?.viewer_metadata?.role || (meta as any)?.role || 'GUEST').toUpperCase();

    return {
      jid: rawId,
      name: String(rawName).trim().slice(0, 100) || 'Saluran WhatsApp',
      description: String(rawDesc).trim().slice(0, 240),
      inviteCode,
      subscribersCount: Number.isFinite(subsRaw) ? Math.max(0, Math.floor(subsRaw)) : 0,
      verified,
      role,
    };
  }

  public async discoverChannels(opts: {
    query?: string;
    count?: number;
  }): Promise<{ channels: WaFoundChannel[]; searchedQueries: string[]; rawLinksFound: number }> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }

    const desiredCount = Math.max(1, Math.min(25, Math.floor(Number(opts.count) || 5)));
    const topic = (opts.query || '').trim().slice(0, 600);

    const randomTopics = [
      'addon minecraft mcpe',
      'informasi indonesia',
      'berita teknologi',
      'tips belajar coding',
      'motivasi edukasi',
      'hiburan meme indonesia',
      'game mobile legends',
      'resep kuliner',
      'lowongan kerja',
      'promo diskon',
    ];

    const shuffled = [...randomTopics].sort(() => Math.random() - 0.5);
    const searchedQueries =
      topic && this.extractChannelInviteCodes(topic).length === 0
        ? [
            `"whatsapp.com/channel" ${topic}`,
            `saluran whatsapp ${topic} whatsapp.com/channel`,
          ]
        : [
            `"whatsapp.com/channel" ${shuffled[0]}`,
            `"whatsapp.com/channel" saluran whatsapp ${shuffled[1]}`,
            `link saluran whatsapp ${shuffled[2]} whatsapp.com/channel`,
          ];

    const followedJids = new Set<string>();
    try {
      const subscribed = await this.fetchSubscribedNewsletters();
      for (const item of subscribed) {
        const summary = this.extractChannelMetadataSummary(item);
        if (summary?.jid) followedJids.add(summary.jid);
      }
    } catch {
      // non-fatal
    }

    const candidateCodes = new Set<string>();
    const directoryUrls = new Set<string>();

    // Allow pasting one or multiple direct whatsapp.com/channel/... links
    for (const directCode of this.extractChannelInviteCodes(topic)) {
      candidateCodes.add(directCode);
    }

    if (candidateCodes.size === 0) {
      for (const q of searchedQueries) {
        try {
          const searchText = await phoneWebSearch(q);
          for (const code of this.extractChannelInviteCodes(searchText)) {
            candidateCodes.add(code);
          }
          for (const url of this.extractDirectoryUrls(searchText)) {
            directoryUrls.add(url);
          }
        } catch {
          // continue
        }
      }

      const pageList = Array.from(directoryUrls).slice(0, 5);
      for (const pageUrl of pageList) {
        if (candidateCodes.size >= desiredCount * 5) break;
        try {
          const page = await fetchWithSafeRedirects(pageUrl, {
            accept: 'text/html,*/*',
            timeoutMs: 9000,
            maxBytes: 1.5 * 1024 * 1024,
          });
          const html = page.buffer.toString('utf8');
          for (const code of this.extractChannelInviteCodes(html)) {
            candidateCodes.add(code);
          }
        } catch {
          // skip unreachable directory page
        }
      }
    }

    const allCodes = Array.from(candidateCodes).sort(() => Math.random() - 0.5);
    const verified: WaFoundChannel[] = [];
    const seenJids = new Set<string>();
    const maxToVerify = Math.min(allCodes.length, Math.max(desiredCount * 4, 30));

    for (let i = 0; i < maxToVerify && verified.length < desiredCount; i += 1) {
      const code = allCodes[i];
      try {
        if (!this.sock || this.status !== 'connected') break;
        const meta = await this.sock.newsletterMetadata('invite', code);
        const summary = this.extractChannelMetadataSummary(meta);
        if (!summary || seenJids.has(summary.jid)) continue;
        seenJids.add(summary.jid);
        const alreadyFollowed =
          followedJids.has(summary.jid) ||
          summary.role === 'SUBSCRIBER' ||
          summary.role === 'ADMIN' ||
          summary.role === 'OWNER';
        if (alreadyFollowed && allCodes.length > desiredCount) continue;
        verified.push({
          code: summary.inviteCode || code,
          inviteUrl: `https://whatsapp.com/channel/${summary.inviteCode || code}`,
          jid: summary.jid,
          name: summary.name,
          description: summary.description,
          subscribersCount: summary.subscribersCount,
          verified: summary.verified,
          alreadyFollowed,
        });
      } catch {
        // invalid or expired channel link — skip
      }
      if (i < maxToVerify - 1 && verified.length < desiredCount) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }

    return {
      channels: verified,
      searchedQueries: this.extractChannelInviteCodes(topic).length > 0 ? [] : searchedQueries,
      rawLinksFound: allCodes.length,
    };
  }

  public async followChannelsBatch(
    rawInputs: string[],
    delayMs = 2000,
  ): Promise<{ results: WaFollowChannelResult[]; followedCount: number }> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }

    const cleanInputs = Array.from(
      new Set(
        (Array.isArray(rawInputs) ? rawInputs : [])
          .map((x) => (typeof x === 'string' ? x.trim() : ''))
          .filter((x) => Boolean(this.extractChannelIdentifier(x))),
      ),
    ).slice(0, 25);

    if (cleanInputs.length === 0) {
      throw new Error('Tidak ada link atau ID saluran WhatsApp yang valid.');
    }

    const safeDelay = Math.max(1500, Math.min(15000, Math.floor(Number(delayMs) || 2000)));
    const results: WaFollowChannelResult[] = [];
    let followedCount = 0;

    for (let i = 0; i < cleanInputs.length; i += 1) {
      const input = cleanInputs[i];
      const ident = this.extractChannelIdentifier(input);
      if (!ident) {
        results.push({ input, status: 'failed', error: 'Format link atau ID saluran tidak valid.' });
        continue;
      }

      try {
        if (!this.sock || this.status !== 'connected') {
          throw new Error('Koneksi WhatsApp terputus.');
        }

        let targetJid = ident.type === 'jid' ? ident.key : '';
        let channelName = '';
        let alreadyRole = '';

        const meta = await this.sock.newsletterMetadata(ident.type, ident.key);
        const summary = this.extractChannelMetadataSummary(meta);
        if (summary) {
          targetJid = summary.jid;
          channelName = summary.name;
          alreadyRole = summary.role;
        }

        if (!targetJid || !targetJid.endsWith('@newsletter')) {
          results.push({ input, status: 'failed', error: 'Saluran tidak ditemukan atau link tidak aktif.' });
          continue;
        }

        if (alreadyRole === 'SUBSCRIBER' || alreadyRole === 'ADMIN' || alreadyRole === 'OWNER') {
          results.push({ input, jid: targetJid, name: channelName || undefined, status: 'already' });
          continue;
        }

        await this.sock.newsletterFollow(targetJid);
        followedCount += 1;
        results.push({
          input,
          jid: targetJid,
          name: channelName || undefined,
          status: 'followed',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/already|conflict|409/i.test(msg)) {
          results.push({ input, status: 'already' });
        } else if (/rate|overlimit|429|forbidden|403|blocked/i.test(msg)) {
          results.push({
            input,
            status: 'failed',
            error: 'Dibatasi WhatsApp sementara. Berhenti otomatis agar akun tetap aman.',
          });
          break;
        } else {
          results.push({
            input,
            status: 'failed',
            error: /404|not-found|gone|410/i.test(msg)
              ? 'Saluran tidak ditemukan atau sudah dihapus.'
              : 'Gagal mengikuti saluran ini.',
          });
        }
      }

      if (i < cleanInputs.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, safeDelay));
      }
    }

    return { results, followedCount };
  }

  private async downloadNewsletterImage(
    imgMsg: proto.Message.IImageMessage,
  ): Promise<{ base64: string; mimeType: string } | null> {
    const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    const rawMime = (imgMsg.mimetype || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const safeMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(rawMime)
      ? rawMime === 'image/jpg'
        ? 'image/jpeg'
        : rawMime
      : 'image/jpeg';

    // 1. Encrypted image (has mediaKey)
    if (imgMsg.mediaKey && imgMsg.mediaKey.length > 0 && (imgMsg.directPath || imgMsg.url)) {
      try {
        const stream = await downloadContentFromMessage(
          {
            mediaKey: imgMsg.mediaKey,
            directPath: imgMsg.directPath,
            url: imgMsg.url,
          },
          'image',
        );
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of stream) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > MAX_IMAGE_BYTES) return null;
          chunks.push(buf);
        }
        const full = Buffer.concat(chunks);
        if (full.length > 0) {
          return { base64: full.toString('base64'), mimeType: safeMime };
        }
      } catch {
        // fall through to unencrypted direct download
      }
    }

    // 2. Unencrypted newsletter image on WhatsApp media CDN (mmg.whatsapp.net)
    try {
      let targetUrl: URL | null = null;
      if (typeof imgMsg.directPath === 'string' && imgMsg.directPath.startsWith('/') && !imgMsg.directPath.startsWith('//')) {
        targetUrl = new URL(`https://mmg.whatsapp.net${imgMsg.directPath}`);
      } else if (typeof imgMsg.url === 'string' && imgMsg.url.startsWith('https://')) {
        const parsed = new URL(imgMsg.url);
        if (parsed.protocol === 'https:' && parsed.hostname.toLowerCase().endsWith('.whatsapp.net')) {
          targetUrl = parsed;
        }
      }
      if (targetUrl) {
        const res = await fetch(targetUrl.toString(), {
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
          const len = Number(res.headers.get('content-length') || 0);
          if (len <= MAX_IMAGE_BYTES && (!ct || ct.startsWith('image/') || ct === 'application/octet-stream')) {
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > 0 && buf.length <= MAX_IMAGE_BYTES) {
              const resolvedMime = ct.startsWith('image/') ? ct : safeMime;
              if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(resolvedMime)) {
                return { base64: buf.toString('base64'), mimeType: resolvedMime };
              }
            }
          }
        }
      }
    } catch {
      // fall through to embedded thumbnail
    }

    // 3. Fallback to embedded thumbnail if reasonably crisp (>= 2KB)
    if (imgMsg.jpegThumbnail && imgMsg.jpegThumbnail.length >= 2048 && imgMsg.jpegThumbnail.length <= MAX_IMAGE_BYTES) {
      return {
        base64: Buffer.from(imgMsg.jpegThumbnail).toString('base64'),
        mimeType: 'image/jpeg',
      };
    }

    return null;
  }

  public async fetchChannelPosts(
    input: string,
    count = 15,
  ): Promise<{
    channel: { jid: string; name: string; subscribersCount: number; inviteUrl?: string };
    posts: WaChannelPost[];
  }> {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    const ident = this.extractChannelIdentifier(input);
    if (!ident) {
      throw new Error('Tempel link saluran (whatsapp.com/channel/...), kode undangan, atau ID @newsletter yang valid.');
    }
    const meta = await this.sock.newsletterMetadata(ident.type, ident.key);
    const summary = this.extractChannelMetadataSummary(meta);
    if (!summary) {
      throw new Error('Saluran WhatsApp sumber tidak ditemukan.');
    }

    const safeCount = Math.max(1, Math.min(30, Math.floor(Number(count) || 15)));
    const rawNode = await this.sock.newsletterFetchMessages(summary.jid, safeCount, 0, 0);

    const updatesNode = getBinaryNodeChild(rawNode, 'message_updates');
    const messageNodes = updatesNode
      ? getBinaryNodeChildren(updatesNode, 'message')
      : getBinaryNodeChildren(rawNode, 'message');

    const posts: WaChannelPost[] = [];
    for (const msgNode of messageNodes) {
      const plaintextNode = getBinaryNodeChild(msgNode, 'plaintext');
      if (!plaintextNode?.content) continue;
      try {
        const rawContent = plaintextNode.content;
        const contentBuf =
          typeof rawContent === 'string'
            ? Buffer.from(rawContent, 'binary')
            : rawContent instanceof Uint8Array
              ? Buffer.from(rawContent)
              : null;
        if (!contentBuf) continue;
        const decoded = proto.Message.decode(contentBuf);
        const normalized = normalizeMessageContent(decoded);
        if (!normalized) continue;

        const imgMsg = normalized.imageMessage;
        const text = (
          imgMsg?.caption ||
          normalized.videoMessage?.caption ||
          normalized.documentMessage?.caption ||
          normalized.extendedTextMessage?.text ||
          normalized.conversation ||
          ''
        ).trim();

        if (!text && !imgMsg) continue;

        let imageBase64: string | undefined;
        let imageMimeType: string | undefined;
        if (imgMsg) {
          const downloaded = await this.downloadNewsletterImage(imgMsg);
          if (downloaded) {
            imageBase64 = downloaded.base64;
            imageMimeType = downloaded.mimeType;
          }
        }

        const id = String(msgNode.attrs?.message_id || msgNode.attrs?.server_id || `${Date.now()}-${posts.length}`);
        const tsRaw = Number(msgNode.attrs?.t || 0);
        const timestamp = Number.isFinite(tsRaw) && tsRaw > 0 ? tsRaw : Math.floor(Date.now() / 1000);

        posts.push({
          id,
          text,
          timestamp,
          ...(imageBase64 ? { imageBase64, imageMimeType } : {}),
        });
      } catch {
        // skip undecodable message node
      }
    }

    return {
      channel: {
        jid: summary.jid,
        name: summary.name,
        subscribersCount: summary.subscribersCount,
        inviteUrl: summary.inviteCode ? `https://whatsapp.com/channel/${summary.inviteCode}` : undefined,
      },
      posts,
    };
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

  // ── Push Anggota Grup (Nomor Random Aktif / Custom) ──
  private loadPushHistory(): void {
    try {
      if (!fs.existsSync(this.pushHistoryFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.pushHistoryFile, 'utf8'));
      if (Array.isArray(raw)) {
        this.pushHistory = raw.filter((item): item is WaPushRecord => Boolean(item && item.id && item.summary));
      }
    } catch {
      this.pushHistory = [];
    }
  }

  private savePushHistory(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.pushHistoryFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.pushHistory.slice(0, 50), null, 2), 'utf8');
      fs.renameSync(tmp, this.pushHistoryFile);
    } catch (err) {
      console.warn('[whatsapp] Gagal menyimpan riwayat push:', err);
    }
  }

  public listPushHistory(): WaPushRecord[] {
    return this.pushHistory.slice(0, 30);
  }

  public deletePushHistory(id: string): boolean {
    const idx = this.pushHistory.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    this.pushHistory.splice(idx, 1);
    this.savePushHistory();
    return true;
  }

  private loadActiveWaPool(): void {
    try {
      if (!fs.existsSync(this.activeWaPoolFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.activeWaPoolFile, 'utf8'));
      if (Array.isArray(raw)) {
        this.activeWaPool = raw
          .filter(
            (item): item is WaPushPoolEntry =>
              Boolean(item && typeof item.phone === 'string' && typeof item.jid === 'string' && item.jid.includes('@')),
          )
          .slice(0, 3000);
        // Seed recent active HLR clusters from saved pool so future scans immediately hit dense blocks
        const clusterSet = new Set<string>();
        for (const item of this.activeWaPool.slice(0, 150)) {
          if (item.phone.length >= 11) {
            clusterSet.add(item.phone.slice(0, -2));
          }
        }
        this.activeWaClusters = Array.from(clusterSet).slice(0, 120);
      }
    } catch {
      this.activeWaPool = [];
    }
  }

  private loadHlrStats(): void {
    try {
      if (!fs.existsSync(this.hlrStatsFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.hlrStatsFile, 'utf8')) as Record<
        string,
        { checked: number; found: number }
      >;
      if (raw && typeof raw === 'object') {
        for (const [prefix, st] of Object.entries(raw)) {
          if (
            typeof prefix === 'string' &&
            st &&
            typeof st.checked === 'number' &&
            typeof st.found === 'number'
          ) {
            this.hlrStats.set(prefix, { checked: st.checked, found: st.found });
          }
        }
      }
    } catch {
      this.hlrStats.clear();
    }
  }

  private saveHlrStats(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const obj: Record<string, { checked: number; found: number }> = {};
      for (const [k, v] of this.hlrStats.entries()) {
        obj[k] = v;
      }
      const tmp = `${this.hlrStatsFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmp, this.hlrStatsFile);
    } catch {
      // ignore
    }
  }

  private saveActiveWaPool(): void {
    try {
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.activeWaPoolFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.activeWaPool.slice(0, 3000)), 'utf8');
      fs.renameSync(tmp, this.activeWaPoolFile);
    } catch (err) {
      console.warn('[whatsapp] Gagal menyimpan pool nomor aktif:', err);
    }
  }

  private addToActiveWaPool(phone: string, jid: string): boolean {
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) return false;
    const baseJid = `${jid.split('@')[0].split(':')[0]}@s.whatsapp.net`;
    const now = new Date().toISOString();

    // Enqueue HLR neighbor cluster (same block except last 2 digits) for dense hit rate
    if (cleanPhone.length >= 11) {
      const cluster = cleanPhone.slice(0, -2);
      if (!this.activeWaClusters.includes(cluster)) {
        this.activeWaClusters.unshift(cluster);
        if (this.activeWaClusters.length > 200) this.activeWaClusters.pop();
      }
    }

    const existing = this.activeWaPool.find((p) => p.phone === cleanPhone);
    if (existing) {
      existing.checkedAt = now;
      return false;
    }
    this.activeWaPool.unshift({ phone: cleanPhone, jid: baseJid, checkedAt: now });
    if (this.activeWaPool.length > 3000) this.activeWaPool.length = 3000;
    return true;
  }

  private updatePoolOutcome(phone: string, outcome: 'added' | 'invited' | 'already' | 'failed'): boolean {
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone) return false;
    const entry = this.activeWaPool.find((p) => p.phone === cleanPhone);
    if (!entry) return false;
    const nowMs = Date.now();
    entry.lastUsedAt = new Date(nowMs).toISOString();
    entry.lastOutcome = outcome;
    if (outcome === 'added') {
      entry.addedCount = (entry.addedCount || 0) + 1;
      entry.skipUntil = undefined;
    } else if (outcome === 'invited') {
      entry.invitedCount = (entry.invitedCount || 0) + 1;
      // Privacy-locked (403) accounts: cool down for 7 days so random push doesn't waste quota
      entry.skipUntil = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();
    } else if (outcome === 'failed') {
      entry.failCount = (entry.failCount || 0) + 1;
      if (entry.failCount >= 2) {
        entry.skipUntil = new Date(nowMs + 3 * 24 * 60 * 60 * 1000).toISOString();
      }
    }
    return true;
  }

  public getPoolStats() {
    const nowIso = new Date().toISOString();
    let ready = 0;
    let added = 0;
    let privacy403 = 0;
    let failed = 0;
    for (const p of this.activeWaPool) {
      const skipped = Boolean(p.skipUntil && p.skipUntil > nowIso);
      if (!skipped) ready += 1;
      if ((p.addedCount || 0) > 0 || p.lastOutcome === 'added') added += 1;
      if ((p.invitedCount || 0) > 0 || p.lastOutcome === 'invited') privacy403 += 1;
      if ((p.failCount || 0) >= 2) failed += 1;
    }
    return {
      total: this.activeWaPool.length,
      ready,
      added,
      privacy403,
      failed,
    };
  }

  private loadPushCheckpoint(): void {
    try {
      if (!fs.existsSync(this.pushCheckpointFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.pushCheckpointFile, 'utf8')) as WaPushCheckpoint;
      if (raw && Array.isArray(raw.remainingByGroup) && raw.totalRemaining > 0) {
        this.pushCheckpoint = raw;
      }
    } catch {
      this.pushCheckpoint = null;
    }
  }

  private savePushCheckpoint(cp: WaPushCheckpoint | null): void {
    this.pushCheckpoint = cp;
    try {
      if (!cp || cp.totalRemaining <= 0) {
        if (fs.existsSync(this.pushCheckpointFile)) fs.unlinkSync(this.pushCheckpointFile);
        return;
      }
      fs.mkdirSync(this.projectsRoot, { recursive: true });
      const tmp = `${this.pushCheckpointFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(cp), 'utf8');
      fs.renameSync(tmp, this.pushCheckpointFile);
    } catch {
      // ignore
    }
  }

  public clearPushCheckpoint(): boolean {
    const had = Boolean(this.pushCheckpoint);
    this.savePushCheckpoint(null);
    return had;
  }

  private getPublicCheckpoint() {
    if (!this.pushCheckpoint || this.pushCheckpoint.totalRemaining <= 0) return null;
    return {
      id: this.pushCheckpoint.id,
      mode: this.pushCheckpoint.mode,
      groupNames: this.pushCheckpoint.groupNames,
      totalRemaining: this.pushCheckpoint.totalRemaining,
      summary: this.pushCheckpoint.summary,
      stoppedReason: this.pushCheckpoint.stoppedReason,
      updatedAt: this.pushCheckpoint.updatedAt,
    };
  }

  public getPushStatus() {
    return {
      progress: this.activePushProgress,
      history: this.listPushHistory(),
      activePoolCount: this.activeWaPool.length,
      poolStats: this.getPoolStats(),
      checkpoint: this.getPublicCheckpoint(),
    };
  }

  public stopPush(): boolean {
    if (!this.activePushProgress.running) return false;
    this.pushCancelRequested = true;
    return true;
  }

  private isConnectionErrorText(text: string): boolean {
    return /\b(connection closed|connection lost|stream errored|not connected|socket|econnreset|etimedout|epipe|websocket|precondition required|503|428|515|408)\b/i.test(
      text,
    );
  }

  private async waitForConnected(maxWaitMs = 90_000): Promise<boolean> {
    if (this.sock && this.status === 'connected') return true;
    if (this.pushCancelRequested || this.manualDisconnect || this.loggedOutByWhatsApp) return false;

    const prevPhase = this.activePushProgress.phase;
    const prevReason = this.activePushProgress.cooldownReason;
    const deadline = Date.now() + maxWaitMs;
    let kickedResume = false;

    this.activePushProgress.phase = 'cooldown';
    while (Date.now() < deadline) {
      if (this.pushCancelRequested || this.manualDisconnect || this.loggedOutByWhatsApp) {
        this.activePushProgress.cooldownSec = 0;
        this.activePushProgress.cooldownReason = undefined;
        return false;
      }
      if (this.sock && this.status === 'connected') {
        this.activePushProgress.cooldownSec = 0;
        this.activePushProgress.cooldownReason = prevReason;
        this.activePushProgress.phase = prevPhase === 'cooldown' ? 'adding' : prevPhase;
        return true;
      }
      if (!kickedResume && this.status !== 'connecting' && this.hasSavedSession() && !this.connectPromise) {
        kickedResume = true;
        void this.connect({ mode: 'resume' }).catch(() => {});
      }
      const leftSec = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
      this.activePushProgress.cooldownReason = 'Menunggu WhatsApp tersambung ulang';
      this.activePushProgress.cooldownSec = leftSec;
      await new Promise((r) => setTimeout(r, 500));
    }

    this.activePushProgress.cooldownSec = 0;
    this.activePushProgress.cooldownReason = undefined;
    return Boolean(this.sock && this.status === 'connected');
  }

  private async sleepWithCancel(ms: number): Promise<boolean> {
    const endAt = Date.now() + Math.max(0, ms);
    while (Date.now() < endAt) {
      if (this.pushCancelRequested || this.manualDisconnect || this.loggedOutByWhatsApp) return false;
      const chunk = Math.min(250, endAt - Date.now());
      await new Promise((r) => setTimeout(r, chunk));
    }
    if (this.pushCancelRequested || this.manualDisconnect || this.loggedOutByWhatsApp) return false;
    if (!this.sock || this.status !== 'connected') {
      return this.waitForConnected(90_000);
    }
    return true;
  }

  private async runPushCooldown(seconds: number, reason: string): Promise<boolean> {
    const totalSec = Math.max(1, Math.round(seconds));
    this.activePushProgress.phase = 'cooldown';
    this.activePushProgress.cooldownReason = reason;
    for (let left = totalSec; left > 0; left -= 1) {
      if (this.pushCancelRequested || this.manualDisconnect || this.loggedOutByWhatsApp) {
        this.activePushProgress.cooldownSec = 0;
        this.activePushProgress.cooldownReason = undefined;
        return false;
      }
      this.activePushProgress.cooldownSec = left;
      await new Promise((r) => setTimeout(r, 1000));
    }
    this.activePushProgress.cooldownSec = 0;
    this.activePushProgress.cooldownReason = undefined;
    if (this.pushCancelRequested || this.manualDisconnect || this.loggedOutByWhatsApp) return false;
    if (!this.sock || this.status !== 'connected') {
      return this.waitForConnected(90_000);
    }
    return true;
  }

  private isRateLimitText(text: string): boolean {
    return /\b(429|rate[-_\s]?overlimit|overlimit|too many requests|throttl|timed?\s?out|temporarily unavailable|resource[-_\s]?exhausted)\b/i.test(
      text,
    );
  }

  private generateSmartIdCandidates(
    count: number,
    used: Set<string>,
    prefixFilter?: string,
    prefixStats?: Map<string, { checked: number; found: number }>,
  ): Array<{ phone: string; prefix: string }> {
    // High-density Indonesian operator prefixes paired with their standard real total lengths (including 62)
    const weightedSpecs: Array<{ prefix: string; lengths: number[]; weight: number }> = [
      { prefix: '62812', lengths: [12, 13], weight: 10 },
      { prefix: '62813', lengths: [12, 13], weight: 10 },
      { prefix: '62821', lengths: [12, 13], weight: 9 },
      { prefix: '62822', lengths: [12, 13], weight: 8 },
      { prefix: '62823', lengths: [13], weight: 6 },
      { prefix: '62852', lengths: [12, 13], weight: 8 },
      { prefix: '62853', lengths: [12, 13], weight: 7 },
      { prefix: '62851', lengths: [13], weight: 6 },
      { prefix: '62811', lengths: [11, 12], weight: 4 },
      { prefix: '62857', lengths: [12, 13], weight: 9 },
      { prefix: '62856', lengths: [12, 13], weight: 8 },
      { prefix: '62858', lengths: [12, 13], weight: 6 },
      { prefix: '62815', lengths: [12], weight: 6 },
      { prefix: '62816', lengths: [12], weight: 5 },
      { prefix: '62877', lengths: [12, 13], weight: 8 },
      { prefix: '62878', lengths: [12, 13], weight: 8 },
      { prefix: '62817', lengths: [12], weight: 6 },
      { prefix: '62818', lengths: [12], weight: 6 },
      { prefix: '62819', lengths: [12], weight: 6 },
      { prefix: '62859', lengths: [12, 13], weight: 5 },
      { prefix: '62895', lengths: [13], weight: 7 },
      { prefix: '62896', lengths: [13], weight: 8 },
      { prefix: '62897', lengths: [13], weight: 6 },
      { prefix: '62898', lengths: [13], weight: 6 },
      { prefix: '62899', lengths: [13], weight: 5 },
      { prefix: '62831', lengths: [13], weight: 6 },
      { prefix: '62838', lengths: [13], weight: 7 },
      { prefix: '62881', lengths: [13], weight: 5 },
      { prefix: '62882', lengths: [13], weight: 6 },
      { prefix: '62888', lengths: [12, 13], weight: 4 },
    ];

    const cleanPrefix = (prefixFilter || '').replace(/\D/g, '');
    const normalizedFilter = cleanPrefix
      ? cleanPrefix.startsWith('0')
        ? `62${cleanPrefix.slice(1)}`
        : cleanPrefix.startsWith('62')
          ? cleanPrefix
          : `62${cleanPrefix}`
      : '';

    const activePoolSpecs = normalizedFilter
      ? [{ prefix: normalizedFilter, lengths: normalizedFilter.length >= 6 ? [12, 13] : [12, 13], weight: 10 }]
      : weightedSpecs;

    // Adaptive prefix weighting based on live hit rate
    const pickSpec = () => {
      let totalW = 0;
      const scores = activePoolSpecs.map((spec) => {
        const st = prefixStats?.get(spec.prefix);
        let boost = 1;
        if (st && st.checked >= 6) {
          const rate = st.found / st.checked;
          boost = Math.max(0.4, Math.min(2.6, 0.7 + rate * 4));
        }
        const w = spec.weight * boost;
        totalW += w;
        return { spec, w };
      });
      let r = Math.random() * totalW;
      for (const s of scores) {
        r -= s.w;
        if (r <= 0) return s.spec;
      }
      return scores[0].spec;
    };

    const matchingClusters = normalizedFilter
      ? this.activeWaClusters.filter((c) => c.startsWith(normalizedFilter))
      : this.activeWaClusters;

    const out: Array<{ phone: string; prefix: string }> = [];
    let guard = 0;

    // Strategy 1: ~65% neighbor scan around proven active HLR blocks (significantly higher hit rate)
    const clusterTarget = matchingClusters.length > 0 ? Math.ceil(count * 0.65) : 0;
    while (out.length < clusterTarget && guard < count * 12) {
      guard += 1;
      const cluster = matchingClusters[Math.floor(Math.random() * Math.min(matchingClusters.length, 40))];
      const tail = String(Math.floor(Math.random() * 100)).padStart(2, '0');
      const phone = `${cluster}${tail}`;
      if (used.has(phone)) continue;
      used.add(phone);
      out.push({ phone, prefix: phone.slice(0, 5) });
    }

    // Strategy 2: Weighted high-density Indonesian operator prefixes with exact lengths
    while (out.length < count && guard < count * 20) {
      guard += 1;
      const spec = pickSpec();
      const targetLen = spec.lengths[Math.floor(Math.random() * spec.lengths.length)];
      const remainingLen = Math.max(1, targetLen - spec.prefix.length);
      let suffix = '';
      for (let i = 0; i < remainingLen; i += 1) {
        suffix += String(Math.floor(Math.random() * 10));
      }
      const phone = `${spec.prefix}${suffix}`;
      if (used.has(phone)) continue;
      used.add(phone);
      out.push({ phone, prefix: spec.prefix });
    }

    return out;
  }

  private normalizeManualPhone(raw: string): string | null {
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 16) return null;
    if (digits.startsWith('0')) return `62${digits.slice(1)}`;
    if (digits.startsWith('8')) return `62${digits}`;
    return digits;
  }

  private resolveLidToPhoneFromAuth(lidRaw: string): string | null {
    const cleanLid = String(lidRaw || '').split(':')[0].split('@')[0].replace(/\D/g, '');
    if (!cleanLid) return null;
    try {
      const revFile = path.join(this.authDir, `lid-mapping-${cleanLid}_reverse.json`);
      if (!fs.existsSync(revFile)) return null;
      const raw = fs.readFileSync(revFile, 'utf8').trim();
      if (!raw) return null;
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed === 'string') {
        const digits = parsed.replace(/\D/g, '');
        return digits.length >= 8 ? digits : null;
      }
      if (parsed && typeof parsed === 'object') {
        const candidate = String(
          (parsed as { pn?: string; phoneNumber?: string; jid?: string }).pn ||
            (parsed as { phoneNumber?: string }).phoneNumber ||
            (parsed as { jid?: string }).jid ||
            '',
        )
          .split('@')[0]
          .split(':')[0]
          .replace(/\D/g, '');
        return candidate.length >= 8 ? candidate : null;
      }
    } catch {
      // ignore missing/corrupt mapping file
    }
    return null;
  }

  public async previewPushFromGroups(input: {
    groupJids: string[];
    sourceGroupJids: string[];
    sourceLimit?: number;
    indonesiaOnly?: boolean;
  }) {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    const cleanTargetJids = Array.from(
      new Set(
        (Array.isArray(input.groupJids) ? input.groupJids : []).filter(
          (j) => typeof j === 'string' && j.endsWith('@g.us'),
        ),
      ),
    );
    const cleanSourceJids = Array.from(
      new Set(
        (Array.isArray(input.sourceGroupJids) ? input.sourceGroupJids : []).filter(
          (j) => typeof j === 'string' && j.endsWith('@g.us'),
        ),
      ),
    );
    if (cleanSourceJids.length === 0) throw new Error('Pilih minimal 1 grup sumber dulu.');

    const sock = this.sock;
    const participating = await sock.groupFetchAllParticipating();
    const getFreshMeta = async (gJid: string) => {
      try {
        if (this.sock && this.status === 'connected') return await this.sock.groupMetadata(gJid);
      } catch {
        // fallback to bulk participating map
      }
      return participating[gJid];
    };

    const myPhone = (this.targetPhoneNumber || jidToPhone(this.connectedJid || '')).replace(/\D/g, '');
    const myJidBase = (this.connectedJid || sock.user?.id || '').split(':')[0].split('@')[0];
    const myLidBase = ((sock.user as { lid?: string } | undefined)?.lid || '').split(':')[0].split('@')[0];
    const lidMapper = (
      sock.signalRepository as { lidMapping?: { getPNForLID?: (lid: string) => Promise<string | null> } } | undefined
    )?.lidMapping;

    const sourceLimit =
      typeof input.sourceLimit === 'number' && Number.isFinite(input.sourceLimit) && input.sourceLimit > 0
        ? Math.max(1, Math.min(2000, Math.floor(input.sourceLimit)))
        : 0;
    const indonesiaOnly = Boolean(input.indonesiaOnly);

    const uniqueMembers: Array<
      WaPushTarget & { isRealPhone: boolean; isId62: boolean; isAdminInSource: boolean }
    > = [];
    const seenKeys = new Set<string>();
    const seenJids = new Set<string>();
    let totalRawMembers = 0;
    let realPhoneCount = 0;
    let lidOnlyCount = 0;
    let id62Count = 0;

    for (const srcJid of cleanSourceJids) {
      const srcMeta = await getFreshMeta(srcJid);
      const participants = Array.isArray(srcMeta?.participants) ? srcMeta.participants : [];
      totalRawMembers += participants.length;
      for (const p of participants) {
        const rawId = String(p?.id || '');
        const idBase = rawId.split(':')[0].split('@')[0];
        const isLidId = rawId.endsWith('@lid');
        const rawPhoneAttr = String((p as { phoneNumber?: string })?.phoneNumber || '')
          .split(':')[0]
          .split('@')[0]
          .replace(/\D/g, '');
        const rawLidAttr = String((p as { lid?: string })?.lid || '')
          .split(':')[0]
          .split('@')[0]
          .replace(/\D/g, '');
        let phoneDigits = rawPhoneAttr || (!isLidId ? idBase.replace(/\D/g, '') : '');
        const lidDigits = rawLidAttr || (isLidId ? idBase.replace(/\D/g, '') : '');
        if (!phoneDigits && lidDigits) {
          const fromDisk = this.resolveLidToPhoneFromAuth(lidDigits);
          if (fromDisk) {
            phoneDigits = fromDisk;
          } else if (lidMapper?.getPNForLID) {
            try {
              const mapped = await lidMapper.getPNForLID(`${lidDigits}@lid`);
              if (mapped) {
                const digits = String(mapped).split('@')[0].split(':')[0].replace(/\D/g, '');
                if (digits.length >= 8) phoneDigits = digits;
              }
            } catch {
              // ignore
            }
          }
        }
        if (
          (myPhone && phoneDigits && phoneDigits === myPhone) ||
          (myJidBase && (idBase === myJidBase || phoneDigits === myJidBase)) ||
          (myLidBase && (idBase === myLidBase || lidDigits === myLidBase))
        ) {
          continue;
        }
        if (indonesiaOnly && (!phoneDigits || !phoneDigits.startsWith('62'))) continue;

        const targetJid = phoneDigits ? `${phoneDigits}@s.whatsapp.net` : lidDigits ? `${lidDigits}@lid` : '';
        if (!targetJid) continue;
        const kp = phoneDigits ? `pn:${phoneDigits}` : '';
        const kl = lidDigits ? `lid:${lidDigits}` : '';
        if ((kp && seenKeys.has(kp)) || (kl && seenKeys.has(kl)) || seenJids.has(targetJid)) continue;
        seenJids.add(targetJid);
        if (kp) seenKeys.add(kp);
        if (kl) seenKeys.add(kl);
        if (phoneDigits) {
          realPhoneCount += 1;
          if (phoneDigits.startsWith('62')) id62Count += 1;
        } else {
          lidOnlyCount += 1;
        }
        const isAdminInSource = p.admin === 'admin' || p.admin === 'superadmin';
        uniqueMembers.push({
          phone: phoneDigits || lidDigits,
          jid: targetJid,
          ...(lidDigits ? { lid: lidDigits } : {}),
          isRealPhone: Boolean(phoneDigits),
          isId62: Boolean(phoneDigits && phoneDigits.startsWith('62')),
          isAdminInSource,
        });
      }
    }

    const targets: Array<{
      jid: string;
      name: string;
      participantCount: number;
      isAdmin: boolean;
      alreadyInTarget: number;
      readyToAdd: number;
    }> = [];
    const warnings: string[] = [];
    let totalReadyToAdd = 0;

    const memberAlreadyCount = new Map<string, number>();
    for (const tJid of cleanTargetJids) {
      const tMeta = await getFreshMeta(tJid);
      const tName = (tMeta?.subject || 'Grup WhatsApp').trim();
      const tParticipants = Array.isArray(tMeta?.participants) ? tMeta.participants : [];
      const existingKeys = new Set<string>();
      let isAdmin = false;
      for (const ep of tParticipants) {
        const eId = String(ep?.id || '');
        const eBase = eId.split(':')[0].split('@')[0];
        const ePn = String((ep as { phoneNumber?: string })?.phoneNumber || '')
          .split(':')[0]
          .split('@')[0]
          .replace(/\D/g, '');
        const eLid = String((ep as { lid?: string })?.lid || '')
          .split(':')[0]
          .split('@')[0]
          .replace(/\D/g, '');
        if (eBase) existingKeys.add(eBase);
        if (ePn) existingKeys.add(ePn);
        if (eLid) existingKeys.add(eLid);
        const isMe =
          (myPhone && (ePn === myPhone || eBase === myPhone)) ||
          (myJidBase && eBase === myJidBase) ||
          (myLidBase && (eBase === myLidBase || eLid === myLidBase));
        if (isMe && (ep.admin === 'admin' || ep.admin === 'superadmin')) {
          isAdmin = true;
        }
      }
      let alreadyInTarget = 0;
      for (const m of uniqueMembers) {
        const pBase = m.jid.split(':')[0].split('@')[0];
        if (existingKeys.has(pBase) || existingKeys.has(m.phone) || Boolean(m.lid && existingKeys.has(m.lid))) {
          alreadyInTarget += 1;
          memberAlreadyCount.set(m.jid, (memberAlreadyCount.get(m.jid) || 0) + 1);
        }
      }
      const remaining = Math.max(0, uniqueMembers.length - alreadyInTarget);
      const readyToAdd = sourceLimit > 0 ? Math.min(remaining, sourceLimit) : remaining;
      totalReadyToAdd += readyToAdd;
      if (!isAdmin) {
        warnings.push(`Nomor kamu bukan Admin di "${tName}" — WhatsApp akan menolak tambah anggota (401).`);
      }
      targets.push({
        jid: tJid,
        name: tName,
        participantCount: tParticipants.length,
        isAdmin,
        alreadyInTarget,
        readyToAdd,
      });
    }

    const members = uniqueMembers
      .map((m) => {
        const alreadyInCount = memberAlreadyCount.get(m.jid) || 0;
        const alreadyInAllTargets = cleanTargetJids.length > 0 && alreadyInCount >= cleanTargetJids.length;
        return {
          phone: m.phone,
          jid: m.jid,
          ...(m.lid ? { lid: m.lid } : {}),
          isRealPhone: m.isRealPhone,
          isId62: m.isId62,
          isAdminInSource: m.isAdminInSource,
          alreadyInCount,
          alreadyInAllTargets,
        };
      })
      .sort((a, b) => {
        if (a.alreadyInAllTargets !== b.alreadyInAllTargets) return a.alreadyInAllTargets ? 1 : -1;
        if (a.isRealPhone !== b.isRealPhone) return a.isRealPhone ? -1 : 1;
        if (a.isId62 !== b.isId62) return a.isId62 ? -1 : 1;
        return a.phone.localeCompare(b.phone);
      });

    if (cleanTargetJids.length === 0) {
      totalReadyToAdd = members.length;
    }

    if (uniqueMembers.length === 0) {
      warnings.push(
        indonesiaOnly
          ? 'Tidak ada nomor Indonesia (+62) yang terbaca dari grup sumber. Matikan filter +62 untuk mengambil semua.'
          : 'Daftar anggota grup sumber tidak terbaca (kosong atau dibatasi privasi).',
      );
    } else if (lidOnlyCount > 0) {
      warnings.push(
        `${lidOnlyCount} anggota hanya memiliki ID privasi (@lid) — sistem akan tetap mencoba fallback otomatis.`,
      );
    }

    return {
      sourceSummary: {
        sourceGroupCount: cleanSourceJids.length,
        totalRawMembers,
        uniqueCandidates: uniqueMembers.length,
        realPhoneCount,
        lidOnlyCount,
        id62Count,
      },
      targets,
      members,
      hasNonAdminTarget: targets.some((t) => !t.isAdmin),
      totalReadyToAdd,
      warnings,
    };
  }

  public startPushMembers(input: {
    groupJids: string[];
    targetCount?: number;
    mode?: 'random' | 'manual' | 'group';
    manualNumbers?: string;
    sourceGroupJids?: string[];
    sourceLimit?: number;
    indonesiaOnly?: boolean;
    prefixFilter?: string;
    delayMs?: number;
    batchSize?: number;
    batchRestSec?: number;
    autoInviteOn403?: boolean;
    targetMode?: 'attempted' | 'added';
    selectedTargets?: WaPushTarget[];
  }) {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    if (this.activePushProgress.running) {
      throw new Error('Proses push masih berjalan. Tunggu selesai atau klik Hentikan dulu.');
    }

    const cleanGroupJids = Array.from(
      new Set(
        (Array.isArray(input.groupJids) ? input.groupJids : []).filter(
          (j) => typeof j === 'string' && j.endsWith('@g.us'),
        ),
      ),
    );
    if (cleanGroupJids.length === 0) {
      throw new Error('Pilih minimal 1 grup tujuan.');
    }

    const mode: 'random' | 'manual' | 'group' =
      input.mode === 'manual' ? 'manual' : input.mode === 'group' ? 'group' : 'random';
    let manualList: string[] = [];
    let cleanSourceGroupJids: string[] = [];
    const sourceLimit =
      typeof input.sourceLimit === 'number' && Number.isFinite(input.sourceLimit) && input.sourceLimit > 0
        ? Math.max(1, Math.min(2000, Math.floor(input.sourceLimit)))
        : 0; // 0 = all members
    const indonesiaOnly = Boolean(input.indonesiaOnly);
    const batchSize =
      typeof input.batchSize === 'number' && Number.isFinite(input.batchSize) && input.batchSize > 0
        ? Math.max(5, Math.min(50, Math.floor(input.batchSize)))
        : 0;
    const batchRestSec =
      typeof input.batchRestSec === 'number' && Number.isFinite(input.batchRestSec)
        ? Math.max(20, Math.min(300, Math.floor(input.batchRestSec)))
        : 60;
    const autoInviteOn403 = Boolean(input.autoInviteOn403);
    const targetMode: 'attempted' | 'added' = input.targetMode === 'added' ? 'added' : 'attempted';

    const cleanSelectedTargets: WaPushTarget[] = Array.isArray(input.selectedTargets)
      ? input.selectedTargets
          .filter(
            (t): t is WaPushTarget =>
              Boolean(
                t &&
                  typeof t.phone === 'string' &&
                  typeof t.jid === 'string' &&
                  (t.jid.endsWith('@s.whatsapp.net') || t.jid.endsWith('@lid')),
              ),
          )
          .map((t) => ({
            phone: t.phone.replace(/\D/g, '') || t.jid.split('@')[0],
            jid: t.jid,
            ...(typeof t.lid === 'string' && t.lid ? { lid: t.lid.replace(/\D/g, '') } : {}),
          }))
      : [];

    if (mode === 'manual') {
      const tokens = String(input.manualNumbers || '')
        .split(/[\s,;|\n]+/)
        .map((t) => this.normalizeManualPhone(t))
        .filter((x): x is string => Boolean(x));
      manualList = Array.from(new Set(tokens));
      if (manualList.length === 0) {
        throw new Error('Masukkan minimal 1 nomor WhatsApp yang valid.');
      }
    } else if (mode === 'group') {
      cleanSourceGroupJids = Array.from(
        new Set(
          (Array.isArray(input.sourceGroupJids) ? input.sourceGroupJids : []).filter(
            (j) => typeof j === 'string' && j.endsWith('@g.us'),
          ),
        ),
      );
      if (cleanSelectedTargets.length === 0) {
        if (cleanSourceGroupJids.length === 0) {
          throw new Error('Pilih minimal 1 grup sumber atau centang daftar nomor untuk dipush.');
        }
        const hasDistinctSource = cleanSourceGroupJids.some((s) => !cleanGroupJids.includes(s));
        if (!hasDistinctSource) {
          throw new Error('Pilih grup sumber yang berbeda dari grup tujuan.');
        }
      }
    }

    const targetPerGroup =
      mode === 'manual'
        ? manualList.length
        : mode === 'group'
          ? cleanSelectedTargets.length > 0
            ? cleanSelectedTargets.length
            : sourceLimit || 0
          : Math.max(1, Math.min(500, Math.floor(Number(input.targetCount) || 10)));
    const delayMs = Math.max(1500, Math.min(12000, Math.floor(Number(input.delayMs) || 2500)));
    const totalGoal = targetPerGroup * cleanGroupJids.length;

    // Starting a brand-new job replaces any old checkpoint
    this.savePushCheckpoint(null);
    this.pushCancelRequested = false;
    this.activePushProgress = {
      running: true,
      phase: 'checking',
      current: 0,
      total: totalGoal,
      checkedCount: 0,
      activeFound: 0,
      poolReused: 0,
      skippedExisting: 0,
      dmInvited: 0,
      rateLimitHits: 0,
      cooldownSec: 0,
      summary: { total: totalGoal, added: 0, invited: 0, dmInvited: 0, already: 0, failed: 0 },
      recentResults: [],
    };

    void this.runPushJob({
      groupJids: cleanGroupJids,
      targetPerGroup,
      mode,
      manualList,
      sourceGroupJids: cleanSourceGroupJids,
      sourceLimit,
      indonesiaOnly,
      prefixFilter: input.prefixFilter,
      delayMs,
      batchSize,
      batchRestSec,
      autoInviteOn403,
      targetMode,
      selectedTargets: cleanSelectedTargets.length > 0 ? cleanSelectedTargets : undefined,
    });

    return this.getPushStatus();
  }

  public retryPushHistory(historyId: string, kind: 'failed' | 'invited_dm') {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    if (this.activePushProgress.running) {
      throw new Error('Proses push masih berjalan. Tunggu selesai atau klik Hentikan dulu.');
    }
    const record = this.pushHistory.find((h) => h.id === historyId);
    if (!record) throw new Error('Riwayat push tidak ditemukan.');

    const byGroup = new Map<string, { groupJid: string; groupName: string; targets: WaPushTarget[] }>();
    const seen = new Set<string>();
    for (const r of record.results) {
      const match =
        kind === 'failed'
          ? r.status === 'failed' &&
            !/bukan admin/i.test(r.message) &&
            !/tidak ditemukan/i.test(r.message)
          : r.status === 'invited';
      if (!match) continue;
      const key = `${r.groupJid}|${r.phoneNumber}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = byGroup.get(r.groupJid) || {
        groupJid: r.groupJid,
        groupName: r.groupName,
        targets: [],
      };
      entry.targets.push({
        phone: r.phoneNumber,
        jid: r.jid || `${r.phoneNumber}@s.whatsapp.net`,
      });
      byGroup.set(r.groupJid, entry);
    }

    const prequeuedByGroup = Array.from(byGroup.values());
    const total = prequeuedByGroup.reduce((acc, g) => acc + g.targets.length, 0);
    if (total === 0) {
      throw new Error(
        kind === 'failed'
          ? 'Tidak ada anggota gagal yang bisa diulang pada riwayat ini.'
          : 'Tidak ada anggota privasi (403) yang perlu dikirim link undangan pada riwayat ini.',
      );
    }

    this.savePushCheckpoint(null);
    this.pushCancelRequested = false;
    this.activePushProgress = {
      running: true,
      phase: kind === 'invited_dm' ? 'inviting' : 'adding',
      current: 0,
      total,
      checkedCount: total,
      activeFound: total,
      poolReused: 0,
      skippedExisting: 0,
      dmInvited: 0,
      rateLimitHits: 0,
      cooldownSec: 0,
      summary: { total, added: 0, invited: 0, dmInvited: 0, already: 0, failed: 0 },
      recentResults: [],
    };

    void this.runPushJob({
      groupJids: prequeuedByGroup.map((g) => g.groupJid),
      targetPerGroup: 0,
      mode: 'manual',
      manualList: [],
      sourceGroupJids: [],
      sourceLimit: 0,
      indonesiaOnly: false,
      delayMs: 3000,
      batchSize: 15,
      batchRestSec: 60,
      autoInviteOn403: kind === 'invited_dm',
      targetMode: 'attempted',
      prequeuedByGroup,
      dmInviteOnly: kind === 'invited_dm',
    });

    return this.getPushStatus();
  }

  public resumePushCheckpoint() {
    if (!this.sock || this.status !== 'connected') {
      throw this.makeNotConnectedError();
    }
    if (this.activePushProgress.running) {
      throw new Error('Proses push masih berjalan.');
    }
    const cp = this.pushCheckpoint;
    if (!cp || cp.totalRemaining <= 0 || cp.remainingByGroup.length === 0) {
      throw new Error('Tidak ada progres push tersimpan untuk dilanjutkan.');
    }

    this.pushCancelRequested = false;
    this.activePushProgress = {
      running: true,
      phase: 'adding',
      current: cp.results.length,
      total: cp.summary.total,
      checkedCount: cp.summary.total,
      activeFound: cp.totalRemaining,
      poolReused: 0,
      skippedExisting: 0,
      dmInvited: cp.summary.dmInvited || 0,
      rateLimitHits: 0,
      cooldownSec: 0,
      summary: { ...cp.summary, dmInvited: cp.summary.dmInvited || 0 },
      recentResults: cp.results.slice(-25).reverse(),
    };

    void this.runPushJob({
      groupJids: cp.groupJids,
      targetPerGroup: 0,
      mode: cp.mode,
      manualList: [],
      sourceGroupJids: [],
      sourceLimit: 0,
      indonesiaOnly: false,
      delayMs: cp.delayMs || 2500,
      batchSize: cp.batchSize || 0,
      batchRestSec: cp.batchRestSec || 60,
      autoInviteOn403: Boolean(cp.autoInviteOn403),
      targetMode: 'attempted',
      resumeFrom: cp,
    });

    return this.getPushStatus();
  }

  private async runPushJob(opts: {
    groupJids: string[];
    targetPerGroup: number;
    mode: 'random' | 'manual' | 'group';
    manualList: string[];
    sourceGroupJids: string[];
    sourceLimit: number;
    indonesiaOnly: boolean;
    prefixFilter?: string;
    delayMs: number;
    batchSize?: number;
    batchRestSec?: number;
    autoInviteOn403?: boolean;
    targetMode?: 'attempted' | 'added';
    prequeuedByGroup?: Array<{ groupJid: string; groupName: string; targets: WaPushTarget[] }>;
    dmInviteOnly?: boolean;
    selectedTargets?: WaPushTarget[];
    resumeFrom?: WaPushCheckpoint;
  }): Promise<void> {
    const allResults: WaPushMemberResult[] = opts.resumeFrom ? [...opts.resumeFrom.results] : [];
    const groupNames: string[] = opts.resumeFrom ? [...opts.resumeFrom.groupNames] : [];
    const summary: WaPushSummary = opts.resumeFrom
      ? { ...opts.resumeFrom.summary }
      : {
          total: opts.targetPerGroup * opts.groupJids.length,
          added: 0,
          invited: 0,
          already: 0,
          failed: 0,
        };
    let stoppedReason: string | undefined;

    try {
      const sock = this.sock;
      if (!sock || this.status !== 'connected') {
        throw this.makeNotConnectedError();
      }

      const participating = await sock.groupFetchAllParticipating();
      const myPhone = (this.targetPhoneNumber || jidToPhone(this.connectedJid || '')).replace(/\D/g, '');
      const usedPhones = new Set<string>();
      if (myPhone) usedPhones.add(myPhone);

      const cleanPrefixFilter = (opts.prefixFilter || '').replace(/\D/g, '');
      const normalizedFilter = cleanPrefixFilter
        ? cleanPrefixFilter.startsWith('0')
          ? `62${cleanPrefixFilter.slice(1)}`
          : cleanPrefixFilter.startsWith('62')
            ? cleanPrefixFilter
            : `62${cleanPrefixFilter}`
        : '';

      // Seed adaptive HLR prefix learning from persistent cross-session stats
      const prefixStats = new Map<string, { checked: number; found: number }>();
      for (const [k, v] of this.hlrStats.entries()) {
        prefixStats.set(k, { ...v });
      }
      const inviteLinkCache = new Map<string, string | null>();
      const getGroupInviteLink = async (gJid: string): Promise<string | null> => {
        if (inviteLinkCache.has(gJid)) return inviteLinkCache.get(gJid) ?? null;
        try {
          if (!this.sock || this.status !== 'connected') return null;
          const code = await this.sock.groupInviteCode(gJid);
          const url = code ? `https://chat.whatsapp.com/${code}` : null;
          inviteLinkCache.set(gJid, url);
          return url;
        } catch {
          inviteLinkCache.set(gJid, null);
          return null;
        }
      };

      let checkBatchSize = 15; // Safer initial batch size to prevent over-limit
      let checkRateLimitStreak = 0;
      let addRateLimitStreak = 0;
      let dynamicDelayMultiplier = 1;
      let totalAddsAttempted = 0;
      let poolDirty = false;
      let hlrDirty = false;
      const batchSize = opts.batchSize && opts.batchSize > 0 ? opts.batchSize : 0;
      const batchRestSec = opts.batchRestSec && opts.batchRestSec > 0 ? opts.batchRestSec : 60;

      const pushResult = (entry: WaPushMemberResult) => {
        allResults.push(entry);
        summary[entry.status] += 1;
        this.activePushProgress.summary = { ...summary };
        this.activePushProgress.current = allResults.length;
        this.activePushProgress.recentResults = allResults.slice(-25).reverse();
        if (this.updatePoolOutcome(entry.phoneNumber, entry.status)) {
          poolDirty = true;
        }
      };

      const recordOutcomeFromWa = (
        phone: string,
        jid: string,
        groupJid: string,
        groupName: string,
        code: string,
      ) => {
        if (code === '200') {
          pushResult({ phoneNumber: phone, jid, groupJid, groupName, status: 'added', message: 'Berhasil ditambahkan' });
        } else if (code === '403') {
          pushResult({
            phoneNumber: phone,
            jid,
            groupJid,
            groupName,
            status: 'invited',
            message: 'Privasi membatasi undangan',
          });
        } else if (code === '409') {
          pushResult({ phoneNumber: phone, jid, groupJid, groupName, status: 'already', message: 'Sudah jadi anggota' });
        } else if (code === '401') {
          pushResult({ phoneNumber: phone, jid, groupJid, groupName, status: 'failed', message: 'Bukan admin grup' });
        } else if (code === '408') {
          pushResult({ phoneNumber: phone, jid, groupJid, groupName, status: 'failed', message: 'Baru saja keluar grup' });
        } else if (code === '404') {
          pushResult({ phoneNumber: phone, jid, groupJid, groupName, status: 'failed', message: 'Nomor tidak ditemukan' });
        } else if (code === '429') {
          pushResult({ phoneNumber: phone, jid, groupJid, groupName, status: 'failed', message: 'Limit sementara (429)' });
        } else {
          pushResult({
            phoneNumber: phone,
            jid,
            groupJid,
            groupName,
            status: 'failed',
            message: `Gagal (kode ${code})`,
          });
        }
      };

      // Helper to fetch FRESH group metadata (fallback to participating cache)
      const getFreshGroupMeta = async (gJid: string) => {
        try {
          if (this.sock && this.status === 'connected') {
            return await this.sock.groupMetadata(gJid);
          }
        } catch {
          // fallback to bulk participating map
        }
        return participating[gJid];
      };

      // Pre-populate verifiedPool: from resume checkpoint, harvested source groups (group), or persistent activeWaPool (random)
      const verifiedPool: WaPushTarget[] = [];
      const seenVerifiedJids = new Set<string>();
      const seenMemberKeys = new Set<string>();
      const resumeGroupQueue: Array<{ groupJid: string; groupName: string; targets: WaPushTarget[] }> = [];

      const myJidBase = (this.connectedJid || sock.user?.id || '').split(':')[0].split('@')[0];
      const myLidBase = ((sock.user as { lid?: string } | undefined)?.lid || '').split(':')[0].split('@')[0];

      if (opts.resumeFrom) {
        for (const entry of opts.resumeFrom.remainingByGroup) {
          resumeGroupQueue.push({
            groupJid: entry.groupJid,
            groupName: entry.groupName,
            targets: [...entry.targets],
          });
        }
      } else if (opts.prequeuedByGroup && opts.prequeuedByGroup.length > 0) {
        for (const entry of opts.prequeuedByGroup) {
          resumeGroupQueue.push({
            groupJid: entry.groupJid,
            groupName: entry.groupName,
            targets: [...entry.targets],
          });
        }
      } else if (opts.mode === 'group') {
        this.activePushProgress.phase = 'checking';
        const hasExactSelectedTargets = Array.isArray(opts.selectedTargets) && opts.selectedTargets.length > 0;
        if (hasExactSelectedTargets) {
          for (const t of opts.selectedTargets!) {
            if (seenVerifiedJids.has(t.jid)) continue;
            if (myPhone && t.phone === myPhone) continue;
            seenVerifiedJids.add(t.jid);
            verifiedPool.push({
              phone: t.phone,
              jid: t.jid,
              ...(t.lid ? { lid: t.lid } : {}),
            });
            if (t.jid.endsWith('@s.whatsapp.net') && this.addToActiveWaPool(t.phone, t.jid)) {
              poolDirty = true;
            }
          }
        } else {
          const lidMapper = (
            sock.signalRepository as { lidMapping?: { getPNForLID?: (lid: string) => Promise<string | null> } } | undefined
          )?.lidMapping;

          for (const srcJid of opts.sourceGroupJids) {
            const srcMeta = await getFreshGroupMeta(srcJid);
            const srcParticipants = Array.isArray(srcMeta?.participants) ? srcMeta.participants : [];
          for (const p of srcParticipants) {
            const rawId = String(p?.id || '');
            const idBase = rawId.split(':')[0].split('@')[0];
            const isLidId = rawId.endsWith('@lid');
            const rawPhoneAttr = String((p as { phoneNumber?: string })?.phoneNumber || '')
              .split(':')[0]
              .split('@')[0]
              .replace(/\D/g, '');
            const rawLidAttr = String((p as { lid?: string })?.lid || '')
              .split(':')[0]
              .split('@')[0]
              .replace(/\D/g, '');

            let phoneDigits = rawPhoneAttr || (!isLidId ? idBase.replace(/\D/g, '') : '');
            const lidDigits = rawLidAttr || (isLidId ? idBase.replace(/\D/g, '') : '');

            // Try resolving @lid to real phone number so groupParticipantsUpdate & pool stay clean
            if (!phoneDigits && lidDigits) {
              const fromDisk = this.resolveLidToPhoneFromAuth(lidDigits);
              if (fromDisk) {
                phoneDigits = fromDisk;
              } else if (lidMapper?.getPNForLID) {
                try {
                  const mapped = await lidMapper.getPNForLID(`${lidDigits}@lid`);
                  if (mapped) {
                    const digits = String(mapped).split('@')[0].split(':')[0].replace(/\D/g, '');
                    if (digits.length >= 8) phoneDigits = digits;
                  }
                } catch {
                  // fallback to @lid below
                }
              }
            }

            // Skip our own account
            if (
              (myPhone && phoneDigits && phoneDigits === myPhone) ||
              (myJidBase && (idBase === myJidBase || phoneDigits === myJidBase)) ||
              (myLidBase && (idBase === myLidBase || lidDigits === myLidBase))
            ) {
              continue;
            }

            // Optional safer filter: only Indonesian (+62) phone numbers
            if (opts.indonesiaOnly && (!phoneDigits || !phoneDigits.startsWith('62'))) {
              continue;
            }

            const targetJid = phoneDigits
              ? `${phoneDigits}@s.whatsapp.net`
              : lidDigits
                ? `${lidDigits}@lid`
                : '';
            if (!targetJid) continue;

            const keyPhone = phoneDigits ? `pn:${phoneDigits}` : '';
            const keyLid = lidDigits ? `lid:${lidDigits}` : '';
            if ((keyPhone && seenMemberKeys.has(keyPhone)) || (keyLid && seenMemberKeys.has(keyLid))) {
              continue;
            }
            if (seenVerifiedJids.has(targetJid)) continue;

            seenVerifiedJids.add(targetJid);
            if (keyPhone) seenMemberKeys.add(keyPhone);
            if (keyLid) seenMemberKeys.add(keyLid);

            verifiedPool.push({
              phone: phoneDigits || lidDigits,
              jid: targetJid,
              ...(lidDigits ? { lid: lidDigits } : {}),
            });

            if (phoneDigits && this.addToActiveWaPool(phoneDigits, `${phoneDigits}@s.whatsapp.net`)) {
              poolDirty = true;
            }
          }
        }
        }

        // Prioritize real @s.whatsapp.net phone numbers first (highest WhatsApp add success rate), +62 first
        verifiedPool.sort((a, b) => {
          const aPn = a.jid.endsWith('@s.whatsapp.net') ? 0 : 1;
          const bPn = b.jid.endsWith('@s.whatsapp.net') ? 0 : 1;
          if (aPn !== bPn) return aPn - bPn;
          const aId = a.phone.startsWith('62') ? 0 : 1;
          const bId = b.phone.startsWith('62') ? 0 : 1;
          return aId - bId;
        });

        if (poolDirty) {
          this.saveActiveWaPool();
          poolDirty = false;
        }

        this.activePushProgress.checkedCount = verifiedPool.length;
        this.activePushProgress.activeFound = verifiedPool.length;

        // Build per-target-group queues excluding members ALREADY inside each target group
        let exactTotal = 0;
        let totalSkippedExisting = 0;
        for (const tJid of opts.groupJids) {
          const tMeta = await getFreshGroupMeta(tJid);
          const tName = (tMeta?.subject || 'Grup WhatsApp').trim();
          const existingKeys = new Set<string>();
          if (Array.isArray(tMeta?.participants)) {
            for (const ep of tMeta.participants) {
              const eId = String(ep?.id || '');
              const eBase = eId.split(':')[0].split('@')[0];
              const ePn = String((ep as { phoneNumber?: string })?.phoneNumber || '')
                .split(':')[0]
                .split('@')[0]
                .replace(/\D/g, '');
              const eLid = String((ep as { lid?: string })?.lid || '')
                .split(':')[0]
                .split('@')[0]
                .replace(/\D/g, '');
              if (eBase) existingKeys.add(eBase);
              if (ePn) existingKeys.add(ePn);
              if (eLid) existingKeys.add(eLid);
            }
          }
          const filtered = verifiedPool.filter((m) => {
            const pBase = m.jid.split(':')[0].split('@')[0];
            const already = existingKeys.has(pBase) || existingKeys.has(m.phone) || Boolean(m.lid && existingKeys.has(m.lid));
            if (already) totalSkippedExisting += 1;
            return !already;
          });
          const sliced =
            !hasExactSelectedTargets && opts.sourceLimit > 0 ? filtered.slice(0, opts.sourceLimit) : filtered;
          resumeGroupQueue.push({ groupJid: tJid, groupName: tName, targets: sliced });
          exactTotal += sliced.length;
        }

        summary.total = exactTotal;
        this.activePushProgress.total = exactTotal;
        this.activePushProgress.skippedExisting = totalSkippedExisting;
        this.activePushProgress.summary = { ...summary };

        if (exactTotal === 0) {
          if (verifiedPool.length === 0 && opts.indonesiaOnly) {
            stoppedReason =
              'Tidak ada nomor Indonesia (+62) yang terbaca dari grup sumber. Matikan centang "Hanya nomor Indonesia (+62)" lalu coba lagi.';
          } else if (verifiedPool.length === 0) {
            stoppedReason =
              'Daftar anggota grup sumber tidak bisa diambil (kosong atau dibatasi privasi WhatsApp). Klik muat ulang grup lalu coba lagi.';
          } else {
            stoppedReason = `Semua ${totalSkippedExisting} anggota yang terbaca dari grup sumber sudah ada di grup tujuan.`;
          }
        }
      } else if (opts.mode === 'random' && this.activeWaPool.length > 0) {
        const nowIso = new Date().toISOString();
        const sortedPool = [...this.activeWaPool]
          .filter((p) => !normalizedFilter || p.phone.startsWith(normalizedFilter))
          .filter((p) => !p.skipUntil || p.skipUntil <= nowIso)
          .sort((a, b) => {
            // Prioritize fresh unused numbers first, then ones that previously succeeded, then oldest used
            const aUnused = a.lastUsedAt ? 1 : 0;
            const bUnused = b.lastUsedAt ? 1 : 0;
            if (aUnused !== bUnused) return aUnused - bUnused;
            const aGood = (a.addedCount || 0) > 0 ? 0 : 1;
            const bGood = (b.addedCount || 0) > 0 ? 0 : 1;
            if (aGood !== bGood) return aGood - bGood;
            return (a.lastUsedAt || '').localeCompare(b.lastUsedAt || '');
          });

        for (const p of sortedPool) {
          if (usedPhones.has(p.phone)) continue;
          usedPhones.add(p.phone);
          seenVerifiedJids.add(p.jid);
          verifiedPool.push({ phone: p.phone, jid: p.jid });
          this.activePushProgress.poolReused += 1;
          if (verifiedPool.length >= opts.targetPerGroup * opts.groupJids.length) break;
        }
        this.activePushProgress.activeFound = verifiedPool.length;
      }

      const ensureVerifiedTargets = async (needed: number) => {
        if (opts.mode === 'group') return;
        if (opts.mode === 'manual') {
          if (verifiedPool.length > 0) return;
          this.activePushProgress.phase = 'checking';
          for (let i = 0; i < opts.manualList.length; i += 15) {
            if (this.pushCancelRequested || !this.sock || this.status !== 'connected') break;
            const batch = opts.manualList.slice(i, i + 15);
            try {
              const checked = (await this.sock.onWhatsApp(...batch)) || [];
              this.activePushProgress.checkedCount += batch.length;
              for (const item of checked) {
                if (item?.exists && item.jid) {
                  const p = item.jid.split('@')[0].split(':')[0];
                  const baseJid = `${p}@s.whatsapp.net`;
                  if (!seenVerifiedJids.has(baseJid)) {
                    seenVerifiedJids.add(baseJid);
                    verifiedPool.push({ phone: p, jid: baseJid });
                    this.activePushProgress.activeFound = verifiedPool.length;
                    if (this.addToActiveWaPool(p, baseJid)) poolDirty = true;
                  }
                }
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (this.isRateLimitText(msg)) {
                this.activePushProgress.rateLimitHits += 1;
                const ok = await this.runPushCooldown(10, 'Jeda cek nomor (over-limit WA)');
                if (!ok) break;
                i -= 15; // retry same batch
                continue;
              }
              for (const p of batch) {
                const baseJid = `${p}@s.whatsapp.net`;
                if (!seenVerifiedJids.has(baseJid)) {
                  seenVerifiedJids.add(baseJid);
                  verifiedPool.push({ phone: p, jid: baseJid });
                }
              }
            }
          }
          if (poolDirty) {
            this.saveActiveWaPool();
            poolDirty = false;
          }
          return;
        }

        const maxCheckBudget = Math.max(needed * 30, 500);
        let checkedForNeed = 0;
        let consecutiveEmpty = 0;

        while (
          verifiedPool.length < needed &&
          checkedForNeed < maxCheckBudget &&
          !this.pushCancelRequested
        ) {
          if (!this.sock || this.status !== 'connected') {
            const reconnected = await this.waitForConnected(90_000);
            if (!reconnected || !this.sock) break;
          }
          this.activePushProgress.phase = 'checking';
          const wantNow = Math.max(6, Math.min(checkBatchSize, (needed - verifiedPool.length) * 3));
          const candidateEntries = this.generateSmartIdCandidates(
            wantNow,
            usedPhones,
            opts.prefixFilter,
            prefixStats,
          );
          if (candidateEntries.length === 0) break;

          const phoneToPrefix = new Map<string, string>();
          const candidates = candidateEntries.map((c) => {
            phoneToPrefix.set(c.phone, c.prefix);
            const st = prefixStats.get(c.prefix) || { checked: 0, found: 0 };
            st.checked += 1;
            prefixStats.set(c.prefix, st);
            const globalSt = this.hlrStats.get(c.prefix) || { checked: 0, found: 0 };
            globalSt.checked += 1;
            this.hlrStats.set(c.prefix, globalSt);
            hlrDirty = true;
            return c.phone;
          });

          checkedForNeed += candidates.length;
          this.activePushProgress.checkedCount += candidates.length;

          try {
            const res = (await this.sock.onWhatsApp(...candidates)) || [];
            checkRateLimitStreak = 0;
            let foundThisBatch = 0;

            for (const item of res) {
              if (item?.exists && item.jid) {
                const phone = item.jid.split('@')[0].split(':')[0];
                const baseJid = `${phone}@s.whatsapp.net`;
                const pref = phoneToPrefix.get(phone) || phone.slice(0, 5);
                const st = prefixStats.get(pref) || { checked: 1, found: 0 };
                st.found += 1;
                prefixStats.set(pref, st);
                const globalSt = this.hlrStats.get(pref) || { checked: 1, found: 0 };
                globalSt.found += 1;
                this.hlrStats.set(pref, globalSt);
                hlrDirty = true;

                if (!seenVerifiedJids.has(baseJid)) {
                  seenVerifiedJids.add(baseJid);
                  verifiedPool.push({ phone, jid: baseJid });
                  this.activePushProgress.activeFound = verifiedPool.length;
                  foundThisBatch += 1;
                  if (this.addToActiveWaPool(phone, baseJid)) poolDirty = true;
                }
              }
            }

            if (hlrDirty && checkedForNeed % 30 < candidates.length) {
              this.saveHlrStats();
              hlrDirty = false;
            }

            if (foundThisBatch > 0) {
              consecutiveEmpty = 0;
              if (poolDirty) {
                this.saveActiveWaPool();
                poolDirty = false;
              }
            } else {
              consecutiveEmpty += 1;
            }

            // Gently step batch size back up when healthy
            if (checkBatchSize < 15 && consecutiveEmpty < 2) {
              checkBatchSize += 1;
            }

            // Natural jittered delay between onWhatsApp queries to stay well below over-limit
            if (verifiedPool.length < needed && !this.pushCancelRequested) {
              const jitter = 950 + Math.floor(Math.random() * 750);
              const ok = await this.sleepWithCancel(jitter);
              if (!ok) break;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : '';
            checkRateLimitStreak += 1;
            this.activePushProgress.rateLimitHits += 1;
            // Shrink batch size aggressively to stop hitting over-limit
            checkBatchSize = Math.max(6, Math.floor(checkBatchSize * 0.6));
            const backoffSec = Math.min(45, 5 * Math.pow(1.75, checkRateLimitStreak - 1));
            const reason = this.isRateLimitText(msg)
              ? 'Jeda anti over-limit cek nomor'
              : 'Menunggu koneksi WhatsApp stabil';
            const ok = await this.runPushCooldown(backoffSec, reason);
            if (!ok) break;
          }
        }
      };

      const isQueueMode =
        opts.mode === 'group' || Boolean(opts.resumeFrom) || Boolean(opts.prequeuedByGroup?.length);
      const checkpointId = opts.resumeFrom?.id || `push-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

      const persistCheckpoint = (gIdx: number, nextTargetIdx: number, reason?: string) => {
        if (!isQueueMode || opts.dmInviteOnly) return;
        const remaining: Array<{ groupJid: string; groupName: string; targets: WaPushTarget[] }> = [];
        for (let gi = gIdx; gi < resumeGroupQueue.length; gi += 1) {
          const entry = resumeGroupQueue[gi];
          const slice = gi === gIdx ? entry.targets.slice(nextTargetIdx) : entry.targets;
          if (slice.length > 0) {
            remaining.push({ groupJid: entry.groupJid, groupName: entry.groupName, targets: slice });
          }
        }
        const totalRemaining = remaining.reduce((acc, r) => acc + r.targets.length, 0);
        if (totalRemaining <= 0) {
          this.savePushCheckpoint(null);
          return;
        }
        this.savePushCheckpoint({
          id: checkpointId,
          mode: opts.mode === 'manual' ? 'manual' : 'group',
          groupJids: opts.groupJids,
          groupNames: groupNames.length > 0 ? groupNames : resumeGroupQueue.map((r) => r.groupName),
          remainingByGroup: remaining,
          summary: { ...summary },
          results: allResults.slice(0, 500),
          delayMs: opts.delayMs,
          batchSize,
          batchRestSec,
          autoInviteOn403: Boolean(opts.autoInviteOn403),
          totalRemaining,
          stoppedReason: reason,
          updatedAt: new Date().toISOString(),
        });
      };

      // Build uniform list of group jobs to iterate
      const groupLoopEntries = isQueueMode
        ? resumeGroupQueue
        : opts.groupJids.map((gJid) => ({
            groupJid: gJid,
            groupName: (participating[gJid]?.subject || 'Grup WhatsApp').trim(),
            targets: [] as WaPushTarget[],
          }));

      for (let gi = 0; gi < groupLoopEntries.length; gi += 1) {
        if (this.pushCancelRequested || stoppedReason) break;
        const connected = await this.waitForConnected(90_000);
        if (!connected || !this.sock) {
          stoppedReason = this.loggedOutByWhatsApp
            ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
            : 'Koneksi WhatsApp terputus lebih dari 90 detik.';
          persistCheckpoint(gi, 0, stoppedReason);
          break;
        }

        const entry = groupLoopEntries[gi];
        const groupJid = entry.groupJid;
        const gMeta = await getFreshGroupMeta(groupJid);
        const groupName = (gMeta?.subject || entry.groupName || 'Grup WhatsApp').trim();
        if (!groupNames.includes(groupName)) groupNames.push(groupName);
        this.activePushProgress.currentGroupName = groupName;

        const existingKeys = new Set<string>();
        if (Array.isArray(gMeta?.participants)) {
          for (const p of gMeta.participants) {
            const pId = String(p?.id || '');
            const pBase = pId.split(':')[0].split('@')[0];
            const pPhone = String((p as { phoneNumber?: string })?.phoneNumber || '')
              .split(':')[0]
              .split('@')[0]
              .replace(/\D/g, '');
            const pLid = String((p as { lid?: string })?.lid || '')
              .split(':')[0]
              .split('@')[0]
              .replace(/\D/g, '');
            if (pId) existingKeys.add(pId.split(':')[0]);
            if (pBase) existingKeys.add(pBase);
            if (pPhone) existingKeys.add(pPhone);
            if (pLid) existingKeys.add(pLid);
          }
        }

        const activeTargets = isQueueMode ? entry.targets : verifiedPool;
        const effectiveTargetForGroup = isQueueMode ? activeTargets.length : opts.targetPerGroup;

        let attemptedForGroup = 0;
        let addedForGroup = 0;
        let poolIndex = 0;
        let abortedForDisconnect = false;
        const requireAddedTarget = !isQueueMode && opts.mode === 'random' && opts.targetMode === 'added';
        const maxAttemptsForGroup = requireAddedTarget
          ? Math.max(effectiveTargetForGroup * 4, effectiveTargetForGroup + 20)
          : effectiveTargetForGroup;

        const hasMoreWorkForGroup = () =>
          requireAddedTarget
            ? addedForGroup < effectiveTargetForGroup && attemptedForGroup < maxAttemptsForGroup
            : attemptedForGroup < effectiveTargetForGroup;

        // Helper: send a batch of JIDs in one single groupParticipantsUpdate call
        const runAddBatch = async (
          rawBatch: Array<{ target: WaPushTarget; jidToTry: string; triedLid: boolean }>,
          basePoolIndex: number,
        ): Promise<{ groupAdminAborted: boolean; aborted: boolean }> => {
          let pending = [...rawBatch];
          let groupAdminAborted = false;
          let aborted = false;
          const privacy403Targets: Array<{ target: WaPushTarget; jid: string }> = [];
          const lidFallback: Array<{ target: WaPushTarget; jidToTry: string; triedLid: boolean }> = [];

          for (let attempt = 0; attempt < 4 && pending.length > 0 && !this.pushCancelRequested; attempt += 1) {
            if (!this.sock || this.status !== 'connected') {
              const reconnected = await this.waitForConnected(90_000);
              if (!reconnected || !this.sock) {
                stoppedReason = this.loggedOutByWhatsApp
                  ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
                  : 'Koneksi WhatsApp terputus lebih dari 90 detik.';
                persistCheckpoint(gi, basePoolIndex, stoppedReason);
                aborted = true;
                break;
              }
            }

            this.activePushProgress.phase = 'adding';
            this.activePushProgress.currentPhone = `${pending.length} nomor sekaligus`;

            const jidsToSend = pending.map((item) => item.jidToTry);
            try {
              const resp = await this.sock.groupParticipantsUpdate(groupJid, jidsToSend, 'add');
              const respMap = new Map<string, string>();
              if (Array.isArray(resp)) {
                for (const r of resp) {
                  const rawKey = String(r?.jid || '');
                  const normKey = rawKey.split(':')[0];
                  const baseKey = normKey.split('@')[0];
                  const code = String(r?.status || '200');
                  if (normKey) respMap.set(normKey, code);
                  if (baseKey) respMap.set(baseKey, code);
                }
              }

              const retry429: Array<{ target: WaPushTarget; jidToTry: string; triedLid: boolean }> = [];

              for (const item of pending) {
                const fullKey = item.jidToTry.split(':')[0];
                const baseKey = fullKey.split('@')[0];
                const statusCode =
                  respMap.get(fullKey) ||
                  respMap.get(baseKey) ||
                  (Array.isArray(resp) && resp.length === 1 && pending.length === 1
                    ? String(resp[0]?.status || '200')
                    : '500');

                if (
                  (statusCode === '400' || statusCode === '404') &&
                  !item.triedLid &&
                  item.target.lid &&
                  item.jidToTry !== `${item.target.lid}@lid`
                ) {
                  lidFallback.push({
                    target: item.target,
                    jidToTry: `${item.target.lid}@lid`,
                    triedLid: true,
                  });
                  continue;
                }

                if (statusCode === '429' && attempt < 3) {
                  retry429.push(item);
                  continue;
                }

                attemptedForGroup += 1;
                totalAddsAttempted += 1;

                if (statusCode === '403' && opts.autoInviteOn403 && item.jidToTry.endsWith('@s.whatsapp.net')) {
                  privacy403Targets.push({ target: item.target, jid: item.jidToTry });
                  continue;
                }

                recordOutcomeFromWa(item.target.phone, item.jidToTry, groupJid, groupName, statusCode);
                if (statusCode === '200') addedForGroup += 1;
                if (statusCode === '200' || statusCode === '409') {
                  existingKeys.add(baseKey);
                  existingKeys.add(item.target.phone);
                  if (item.target.lid) existingKeys.add(item.target.lid);
                }
                if (statusCode === '401') {
                  groupAdminAborted = true;
                  stoppedReason = `Nomor kamu bukan admin di grup "${groupName}".`;
                }
              }

              if (retry429.length > 0 && !groupAdminAborted && !this.pushCancelRequested) {
                addRateLimitStreak += 1;
                this.activePushProgress.rateLimitHits += 1;
                dynamicDelayMultiplier = Math.min(2.8, dynamicDelayMultiplier + 0.35);
                const cd = Math.min(45, 10 * (attempt + 1));
                const ok = await this.runPushCooldown(
                  cd,
                  `Limit tambah ${retry429.length} anggota (429) · coba ulang ${attempt + 2}/4`,
                );
                if (!ok) {
                  if (!this.pushCancelRequested) {
                    stoppedReason = this.loggedOutByWhatsApp
                      ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
                      : 'Koneksi terputus saat menunggu jeda limit.';
                    persistCheckpoint(gi, basePoolIndex, stoppedReason);
                    aborted = true;
                  }
                  pending = [];
                  break;
                }
                pending = retry429;
                continue;
              }

              addRateLimitStreak = Math.max(0, addRateLimitStreak - 1);
              pending = [];
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Gagal menambah anggota';
              const isOverLimit = this.isRateLimitText(msg);
              const isConnDrop = this.isConnectionErrorText(msg);

              if (isConnDrop && attempt < 3) {
                const reconnected = await this.waitForConnected(90_000);
                if (!reconnected || !this.sock) {
                  stoppedReason = this.loggedOutByWhatsApp
                    ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
                    : 'Koneksi WhatsApp terputus lebih dari 90 detik.';
                  persistCheckpoint(gi, basePoolIndex, stoppedReason);
                  aborted = true;
                  pending = [];
                  break;
                }
                continue;
              }

              if (isOverLimit && attempt < 3) {
                addRateLimitStreak += 1;
                this.activePushProgress.rateLimitHits += 1;
                dynamicDelayMultiplier = Math.min(2.8, dynamicDelayMultiplier + 0.35);
                const cd = Math.min(45, 10 * Math.pow(1.8, addRateLimitStreak - 1));
                const ok = await this.runPushCooldown(cd, `Jeda anti over-limit WA · coba ulang ${attempt + 2}/4`);
                if (!ok) {
                  if (!this.pushCancelRequested) {
                    stoppedReason = this.loggedOutByWhatsApp
                      ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
                      : 'Koneksi terputus saat menunggu jeda limit.';
                    persistCheckpoint(gi, basePoolIndex, stoppedReason);
                    aborted = true;
                  }
                  pending = [];
                  break;
                }
                continue;
              }

              const codeMatch = msg.match(/\b(401|403|404|408|409|429|500)\b/);
              for (const item of pending) {
                attemptedForGroup += 1;
                totalAddsAttempted += 1;
                if (codeMatch) {
                  recordOutcomeFromWa(item.target.phone, item.jidToTry, groupJid, groupName, codeMatch[1]);
                  if (codeMatch[1] === '401') {
                    groupAdminAborted = true;
                    stoppedReason = `Nomor kamu bukan admin di grup "${groupName}".`;
                  }
                } else {
                  pushResult({
                    phoneNumber: item.target.phone,
                    jid: item.jidToTry,
                    groupJid,
                    groupName,
                    status: 'failed',
                    message: isOverLimit ? 'Limit sementara WA' : msg.slice(0, 80),
                  });
                }
              }
              pending = [];
            }
          }

          // Run LID fallback as one grouped batch if any phone JID returned 400/404
          if (lidFallback.length > 0 && !groupAdminAborted && !aborted && !this.pushCancelRequested) {
            const lidRes = await runAddBatch(lidFallback, basePoolIndex);
            if (lidRes.groupAdminAborted) groupAdminAborted = true;
            if (lidRes.aborted) aborted = true;
          }

          // Optional DM invites for numbers blocked by privacy 403
          if (privacy403Targets.length > 0 && !this.pushCancelRequested && !aborted) {
            const inviteUrl = await getGroupInviteLink(groupJid);
            this.activePushProgress.phase = 'inviting';
            for (const pItem of privacy403Targets) {
              if (this.pushCancelRequested) break;
              if (inviteUrl && this.sock && this.status === 'connected') {
                try {
                  await this.sock.sendMessage(pItem.jid, {
                    text: `Halo, kamu diundang bergabung ke grup WhatsApp *${groupName}*:\n${inviteUrl}`,
                  });
                  summary.dmInvited = (summary.dmInvited || 0) + 1;
                  this.activePushProgress.dmInvited = summary.dmInvited;
                  pushResult({
                    phoneNumber: pItem.target.phone,
                    jid: pItem.jid,
                    groupJid,
                    groupName,
                    status: 'invited',
                    message: 'Privasi — link undangan dikirim via DM',
                  });
                  await this.sleepWithCancel(1200 + Math.floor(Math.random() * 800));
                  continue;
                } catch {
                  // fall back to standard invited outcome below
                }
              }
              recordOutcomeFromWa(pItem.target.phone, pItem.jid, groupJid, groupName, '403');
            }
          }

          return { groupAdminAborted, aborted };
        };

        // DM-invite-only mode stays per-contact (WhatsApp requires 1 message per recipient)
        if (opts.dmInviteOnly) {
          while (hasMoreWorkForGroup() && !this.pushCancelRequested) {
            if (!isQueueMode && poolIndex >= activeTargets.length) {
              if (opts.mode === 'manual') break;
              const remaining = Math.max(1, effectiveTargetForGroup - attemptedForGroup);
              await ensureVerifiedTargets(activeTargets.length + remaining);
              if (poolIndex >= activeTargets.length) {
                stoppedReason = 'Stok nomor aktif baru habis sementara. Coba lagi nanti.';
                break;
              }
            }
            if (isQueueMode && poolIndex >= activeTargets.length) break;
            if (!this.sock || this.status !== 'connected') {
              const reconnected = await this.waitForConnected(90_000);
              if (!reconnected || !this.sock) {
                stoppedReason = this.loggedOutByWhatsApp
                  ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
                  : 'Koneksi WhatsApp terputus lebih dari 90 detik.';
                persistCheckpoint(gi, poolIndex, stoppedReason);
                abortedForDisconnect = true;
                break;
              }
            }

            const target = activeTargets[poolIndex];
            poolIndex += 1;
            const targetBase = target.jid.split(':')[0].split('@')[0];
            if (
              existingKeys.has(target.jid.split(':')[0]) ||
              existingKeys.has(targetBase) ||
              existingKeys.has(target.phone) ||
              (target.lid && existingKeys.has(target.lid))
            ) {
              pushResult({
                phoneNumber: target.phone,
                jid: target.jid,
                groupJid,
                groupName,
                status: 'already',
                message: 'Sudah jadi anggota',
              });
              attemptedForGroup += 1;
              continue;
            }

            this.activePushProgress.phase = 'inviting';
            this.activePushProgress.currentPhone = target.phone;
            const inviteUrl = await getGroupInviteLink(groupJid);
            if (!inviteUrl) {
              stoppedReason = `Gagal mengambil link undangan grup "${groupName}". Pastikan nomor kamu masih Admin.`;
              abortedForDisconnect = true;
              break;
            }
            try {
              const dmJid = target.jid.endsWith('@s.whatsapp.net')
                ? target.jid
                : `${target.phone}@s.whatsapp.net`;
              await this.sock.sendMessage(dmJid, {
                text: `Halo, kamu diundang bergabung ke grup WhatsApp *${groupName}*:\n${inviteUrl}`,
              });
              summary.dmInvited = (summary.dmInvited || 0) + 1;
              this.activePushProgress.dmInvited = summary.dmInvited;
              pushResult({
                phoneNumber: target.phone,
                jid: dmJid,
                groupJid,
                groupName,
                status: 'invited',
                message: 'Link undangan dikirim via DM',
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Gagal kirim DM';
              pushResult({
                phoneNumber: target.phone,
                jid: target.jid,
                groupJid,
                groupName,
                status: 'failed',
                message: `DM gagal: ${msg.slice(0, 60)}`,
              });
            }
            attemptedForGroup += 1;
            totalAddsAttempted += 1;
            if (hasMoreWorkForGroup()) {
              const ok = await this.sleepWithCancel(2600 + Math.floor(Math.random() * 1800));
              if (!ok) {
                abortedForDisconnect = true;
                break;
              }
            }
          }
        } else {
          // Two-phase flow: (1) Scan & separate ALL eligible vs already/skipped first, (2) add all eligible at once!
          const maxChunk = batchSize > 0 ? Math.min(batchSize, 100) : 100;

          while (hasMoreWorkForGroup() && !this.pushCancelRequested && !abortedForDisconnect) {
            this.activePushProgress.phase = 'checking';

            // Make sure ALL needed targets are verified via onWhatsApp BEFORE any add happens
            if (!isQueueMode && poolIndex >= activeTargets.length) {
              if (opts.mode === 'manual') break;
              const remainingNeed = requireAddedTarget
                ? Math.max(1, effectiveTargetForGroup - addedForGroup)
                : Math.max(1, effectiveTargetForGroup - attemptedForGroup);
              await ensureVerifiedTargets(activeTargets.length + remainingNeed);
              if (poolIndex >= activeTargets.length) {
                stoppedReason = 'Stok nomor aktif baru habis sementara. Coba lagi nanti.';
                break;
              }
            }

            if (this.pushCancelRequested) {
              persistCheckpoint(gi, poolIndex, 'Dihentikan oleh pengguna.');
              break;
            }

            const eligibleBatch: Array<{ target: WaPushTarget; jidToTry: string; triedLid: boolean }> = [];
            const batchStartIdx = poolIndex;
            const seenInBatch = new Set<string>();
            const remainingCap = requireAddedTarget
              ? Math.max(1, effectiveTargetForGroup - addedForGroup)
              : Math.max(1, effectiveTargetForGroup - attemptedForGroup);

            while (poolIndex < activeTargets.length && eligibleBatch.length < remainingCap) {
              const target = activeTargets[poolIndex];
              poolIndex += 1;
              const fullKey = target.jid.split(':')[0];
              const baseKey = fullKey.split('@')[0];

              if (
                existingKeys.has(fullKey) ||
                existingKeys.has(baseKey) ||
                existingKeys.has(target.phone) ||
                (target.lid && existingKeys.has(target.lid)) ||
                seenInBatch.has(baseKey) ||
                seenInBatch.has(target.phone)
              ) {
                if (opts.mode === 'manual' || isQueueMode) {
                  pushResult({
                    phoneNumber: target.phone,
                    jid: target.jid,
                    groupJid,
                    groupName,
                    status: 'already',
                    message: 'Sudah jadi anggota',
                  });
                  attemptedForGroup += 1;
                } else {
                  this.activePushProgress.skippedExisting = (this.activePushProgress.skippedExisting || 0) + 1;
                }
                continue;
              }

              seenInBatch.add(baseKey);
              seenInBatch.add(target.phone);
              const poolEntry = this.activeWaPool.find((p) => p.phone === target.phone);
              if (poolEntry) {
                poolEntry.lastUsedAt = new Date().toISOString();
                poolDirty = true;
              }
              eligibleBatch.push({ target, jidToTry: target.jid, triedLid: false });
            }

            if (eligibleBatch.length === 0) {
              if (isQueueMode || opts.mode === 'manual') break;
              continue;
            }

            if (poolDirty) {
              this.saveActiveWaPool();
              poolDirty = false;
            }

            // Now add ALL eligible members together in batch (one shot up to 100, or user kloter size)
            let groupAdminAborted = false;
            for (let ci = 0; ci < eligibleBatch.length && !this.pushCancelRequested; ci += maxChunk) {
              const chunk = eligibleBatch.slice(ci, ci + maxChunk);
              const res = await runAddBatch(chunk, batchStartIdx + ci);
              if (res.aborted) {
                abortedForDisconnect = true;
                break;
              }
              if (res.groupAdminAborted) {
                groupAdminAborted = true;
                break;
              }

              if (isQueueMode) persistCheckpoint(gi, poolIndex);
              if (poolDirty) {
                this.saveActiveWaPool();
                poolDirty = false;
              }

              if (ci + maxChunk < eligibleBatch.length && !this.pushCancelRequested) {
                const restSec = batchSize > 0 ? batchRestSec : 5;
                const ok = await this.runPushCooldown(
                  restSec,
                  batchSize > 0
                    ? `Istirahat kloter selesai (anti-401)`
                    : `Jeda singkat sebelum batch berikutnya`,
                );
                if (!ok) {
                  if (this.pushCancelRequested) {
                    persistCheckpoint(gi, poolIndex, 'Dihentikan oleh pengguna.');
                  } else {
                    stoppedReason = this.loggedOutByWhatsApp
                      ? 'Sesi WhatsApp dikeluarkan oleh WhatsApp (401). Tautkan ulang lalu klik Lanjutkan Push.'
                      : 'Koneksi WhatsApp terputus saat istirahat batch.';
                    persistCheckpoint(gi, poolIndex, stoppedReason);
                    abortedForDisconnect = true;
                  }
                  break;
                }
              }
            }

            if (abortedForDisconnect || groupAdminAborted) break;
            if (isQueueMode && poolIndex >= activeTargets.length) break;
            if (opts.mode === 'manual' && poolIndex >= activeTargets.length) break;
          }
        }

        if (abortedForDisconnect) break;
      }

      if (poolDirty) {
        this.saveActiveWaPool();
      }
      if (hlrDirty) {
        this.saveHlrStats();
      }

      const completedCleanly = !this.pushCancelRequested && !stoppedReason;
      if (completedCleanly && isQueueMode) {
        this.savePushCheckpoint(null);
      }

      const finalPhase: 'done' | 'stopped' | 'error' = this.pushCancelRequested
        ? 'stopped'
        : stoppedReason
          ? 'error'
          : 'done';

      this.activePushProgress = {
        ...this.activePushProgress,
        running: false,
        phase: finalPhase,
        cooldownSec: 0,
        cooldownReason: undefined,
        currentPhone: undefined,
        error: stoppedReason,
        summary: { ...summary },
      };

      const shouldRecordHistory = summary.total > 0 || allResults.length > 0 || Boolean(stoppedReason);
      if (shouldRecordHistory) {
        const record: WaPushRecord = {
          id: checkpointId,
          timestamp: new Date().toISOString(),
          groupJids: opts.groupJids,
          groupNames,
          totalRequested: summary.total,
          summary: { ...summary },
          results: allResults.slice(0, 300),
          ...(stoppedReason ? { error: stoppedReason } : {}),
        };
        this.pushHistory.unshift(record);
        this.savePushHistory();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Proses push berhenti karena kendala koneksi.';
      this.activePushProgress = {
        ...this.activePushProgress,
        running: false,
        phase: 'error',
        cooldownSec: 0,
        cooldownReason: undefined,
        error: msg,
        currentPhone: undefined,
      };
    } finally {
      this.pushCancelRequested = false;
    }
  }
}
