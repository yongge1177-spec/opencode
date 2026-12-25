import crypto from 'node:crypto';
import type express from 'express';

export interface SyncedPhoneApk {
  packageName: string;
  name: string;
  versionName?: string;
  versionCode?: number;
  isSystem?: boolean;
  isSelf?: boolean;
  sizeBytes?: number;
  splitCount?: number;
  icon?: string;
}

export interface DeviceBridgeSession {
  clientId: string;
  res: express.Response;
  platform: 'android' | 'web';
  storageGranted: boolean;
  sdkInt: number;
  rootPath: string;
  deviceLabel: string;
  connectedAt: number;
  lastSeenAt: number;
  heartbeatTimer: ReturnType<typeof setInterval>;
}

interface PendingDeviceCommand {
  requestId: string;
  clientId: string;
  action: string;
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const SAFE_CLIENT_ID_RE = /^[a-zA-Z0-9._-]{3,80}$/;
export const SAFE_APK_PACKAGE_RE = /^[a-zA-Z0-9._-]{2,140}$/;

const activeDevices = new Map<string, DeviceBridgeSession>();
const syncedApkStore = new Map<string, { updatedAt: number; apks: SyncedPhoneApk[] }>();
const pendingCommands = new Map<string, PendingDeviceCommand>();

export function sanitizeDeviceClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return SAFE_CLIENT_ID_RE.test(trimmed) ? trimmed : null;
}

export function sanitizePhonePath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\0/g, '').trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/[\\/]+/).filter(Boolean);
  if (parts.some((p) => p === '..')) {
    throw new Error('Path tidak boleh mengandung segmen traversal (..)');
  }
  return cleaned;
}

export function registerDeviceSse(params: {
  clientId: string;
  res: express.Response;
  platform?: string;
  storageGranted?: boolean;
  sdkInt?: number;
  rootPath?: string;
  deviceLabel?: string;
}): void {
  const existing = activeDevices.get(params.clientId);
  if (existing) {
    clearInterval(existing.heartbeatTimer);
    try {
      existing.res.end();
    } catch {
      // ignore closed stream
    }
  }

  const res = params.res;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const heartbeatTimer = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeatTimer);
    }
  }, 22000);

  const session: DeviceBridgeSession = {
    clientId: params.clientId,
    res,
    platform: params.platform === 'android' ? 'android' : 'web',
    storageGranted: Boolean(params.storageGranted),
    sdkInt: Number(params.sdkInt) || 0,
    rootPath: typeof params.rootPath === 'string' && params.rootPath ? params.rootPath : '/storage/emulated/0',
    deviceLabel: typeof params.deviceLabel === 'string' && params.deviceLabel ? params.deviceLabel : 'Android Phone',
    connectedAt: Date.now(),
    lastSeenAt: Date.now(),
    heartbeatTimer,
  };

  activeDevices.set(params.clientId, session);
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, clientId: params.clientId })}\n\n`);

  res.on('close', () => {
    clearInterval(heartbeatTimer);
    const current = activeDevices.get(params.clientId);
    if (current && current.res === res) {
      activeDevices.delete(params.clientId);
    }
    for (const [reqId, pending] of pendingCommands.entries()) {
      if (pending.clientId === params.clientId) {
        clearTimeout(pending.timer);
        pendingCommands.delete(reqId);
        pending.reject(new Error('Koneksi jembatan perangkat terputus saat memproses perintah.'));
      }
    }
  });
}

export function updateDeviceHeartbeat(params: {
  clientId: string;
  storageGranted?: boolean;
  sdkInt?: number;
  rootPath?: string;
}): void {
  const session = activeDevices.get(params.clientId);
  if (!session) return;
  session.lastSeenAt = Date.now();
  if (typeof params.storageGranted === 'boolean') session.storageGranted = params.storageGranted;
  if (typeof params.sdkInt === 'number' && params.sdkInt > 0) session.sdkInt = params.sdkInt;
  if (typeof params.rootPath === 'string' && params.rootPath) session.rootPath = params.rootPath;
}

export function resolveDeviceCommand(params: {
  requestId: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}): boolean {
  const pending = pendingCommands.get(params.requestId);
  if (!pending) return false;
  clearTimeout(pending.timer);
  pendingCommands.delete(params.requestId);
  if (params.ok) {
    pending.resolve(params.data);
  } else {
    pending.reject(new Error(params.error || 'Perintah ke HP gagal dijalankan.'));
  }
  return true;
}

export function pickActiveDevice(preferredClientId?: string): DeviceBridgeSession | null {
  if (preferredClientId && activeDevices.has(preferredClientId)) {
    return activeDevices.get(preferredClientId) || null;
  }
  let best: DeviceBridgeSession | null = null;
  for (const session of activeDevices.values()) {
    if (!best) {
      best = session;
      continue;
    }
    if (session.platform === 'android' && best.platform !== 'android') {
      best = session;
      continue;
    }
    if (session.lastSeenAt > best.lastSeenAt) {
      best = session;
    }
  }
  return best;
}

export async function dispatchDeviceCommand<T = unknown>(
  action: 'list_files' | 'read_file' | 'upload_file' | 'list_apks' | 'pull_apk' | 'inspect_app_ui',
  params: Record<string, unknown>,
  options?: { clientId?: string; timeoutMs?: number },
): Promise<T> {
  const device = pickActiveDevice(options?.clientId);
  if (!device) {
    throw new Error(
      'Belum ada HP Android Horus yang terhubung ke jembatan perangkat saat ini. Pastikan aplikasi Horus di HP sedang terbuka.',
    );
  }
  if (device.platform !== 'android') {
    throw new Error('Perangkat yang terhubung bukan aplikasi APK Horus Android.');
  }

  const requestId = `dev_${crypto.randomUUID()}`;
  const timeoutMs = Math.max(5000, Math.min(120000, options?.timeoutMs || 35000));

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingCommands.delete(requestId);
      reject(new Error(`Timeout menunggu respons dari HP untuk perintah "${action}".`));
    }, timeoutMs);

    pendingCommands.set(requestId, {
      requestId,
      clientId: device.clientId,
      action,
      resolve: (data) => resolve(data as T),
      reject,
      timer,
    });

    try {
      device.res.write(
        `event: cmd\ndata: ${JSON.stringify({ requestId, action, params })}\n\n`,
      );
      device.lastSeenAt = Date.now();
    } catch (err) {
      clearTimeout(timer);
      pendingCommands.delete(requestId);
      reject(err instanceof Error ? err : new Error('Gagal mengirim perintah ke HP'));
    }
  });
}

export function syncDeviceApks(clientId: string, rawApks: unknown[]): SyncedPhoneApk[] {
  const cleanList: SyncedPhoneApk[] = [];
  for (const row of rawApks.slice(0, 500)) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const pkg = typeof item.packageName === 'string' ? item.packageName.trim() : '';
    if (!SAFE_APK_PACKAGE_RE.test(pkg)) continue;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 120) : pkg;
    const icon =
      typeof item.icon === 'string' && item.icon.startsWith('data:image/') && item.icon.length <= 45000
        ? item.icon
        : undefined;
    cleanList.push({
      packageName: pkg,
      name,
      versionName: typeof item.versionName === 'string' ? item.versionName.slice(0, 48) : '',
      versionCode: typeof item.versionCode === 'number' ? item.versionCode : undefined,
      isSystem: Boolean(item.isSystem),
      isSelf: Boolean(item.isSelf),
      sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : undefined,
      splitCount: typeof item.splitCount === 'number' ? item.splitCount : undefined,
      icon,
    });
  }
  syncedApkStore.set(clientId, { updatedAt: Date.now(), apks: cleanList });
  return cleanList;
}

export function getSyncedDeviceApks(clientId?: string): {
  updatedAt: number | null;
  apks: SyncedPhoneApk[];
  clientId: string | null;
} {
  if (clientId && syncedApkStore.has(clientId)) {
    const entry = syncedApkStore.get(clientId)!;
    return { updatedAt: entry.updatedAt, apks: entry.apks, clientId };
  }
  let latestClient: string | null = null;
  let latestEntry: { updatedAt: number; apks: SyncedPhoneApk[] } | null = null;
  for (const [cid, entry] of syncedApkStore.entries()) {
    if (!latestEntry || entry.updatedAt > latestEntry.updatedAt) {
      latestEntry = entry;
      latestClient = cid;
    }
  }
  return {
    updatedAt: latestEntry?.updatedAt || null,
    apks: latestEntry?.apks || [],
    clientId: latestClient,
  };
}

export function getDeviceBridgeSummary(clientId?: string): {
  connected: boolean;
  androidConnected: boolean;
  storageGranted: boolean;
  rootPath: string;
  deviceLabel: string | null;
  clientId: string | null;
  syncedApkCount: number;
} {
  const dev = pickActiveDevice(clientId);
  const synced = getSyncedDeviceApks(clientId || dev?.clientId);
  return {
    connected: Boolean(dev),
    androidConnected: Boolean(dev && dev.platform === 'android'),
    storageGranted: Boolean(dev?.storageGranted),
    rootPath: dev?.rootPath || '/storage/emulated/0',
    deviceLabel: dev?.deviceLabel || null,
    clientId: dev?.clientId || null,
    syncedApkCount: synced.apks.length,
  };
}
