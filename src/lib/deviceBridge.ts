import { Capacitor, registerPlugin } from '@capacitor/core';

export interface PhoneApkItem {
  packageName: string;
  name: string;
  versionName?: string;
  versionCode?: number;
  isSystem?: boolean;
  isSelf?: boolean;
  sizeBytes?: number;
  splitCount?: number;
  icon?: string;
  source?: 'android' | 'synced' | 'local-file';
  localFile?: File;
}

export interface PhoneFileEntry {
  name: string;
  path: string;
  relativePath: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  mimeType: string;
}

export interface StoragePermissionStatus {
  granted: boolean;
  sdkInt: number;
  needsAllFilesAccess: boolean;
  rootPath: string;
}

interface HorusNativeDevicePlugin {
  getStoragePermissionStatus(): Promise<StoragePermissionStatus>;
  requestStoragePermission(): Promise<{ granted: boolean; openedSettings?: boolean }>;
  listDeviceFiles(opts: {
    dir?: string;
    query?: string;
    limit?: number;
    recursive?: boolean;
  }): Promise<{
    permissionGranted: boolean;
    rootPath: string;
    currentDir: string;
    relativeDir: string;
    totalFound: number;
    returned: number;
    items: PhoneFileEntry[];
  }>;
  readDeviceFileText(opts: { path: string; maxBytes?: number }): Promise<{
    name: string;
    path: string;
    relativePath: string;
    size: number;
    truncated: boolean;
    isBinary: boolean;
    mimeType: string;
    content: string;
  }>;
  uploadDeviceFile(opts: {
    path: string;
    serverUrl: string;
    sessionDir: string;
    folder?: string;
    fileName?: string;
  }): Promise<{
    ok: boolean;
    phonePath: string;
    relativePhonePath: string;
    uploaded: {
      name: string;
      relativePath: string;
      mime: string;
      size: number;
    };
  }>;
  listInstalledApks(opts: {
    query?: string;
    includeSystem?: boolean;
    includeIcons?: boolean;
    limit?: number;
  }): Promise<{
    total: number;
    returned: number;
    apks: PhoneApkItem[];
  }>;
  uploadInstalledApk(opts: {
    packageName: string;
    serverUrl: string;
    sessionDir: string;
  }): Promise<{
    ok: boolean;
    packageName: string;
    appName: string;
    versionName: string;
    sizeBytes: number;
    splitCount: number;
    uploadedApk: {
      name: string;
      relativePath: string;
      mime: string;
      size: number;
    };
    uploadedIcon?: {
      name: string;
      relativePath: string;
      mime: string;
      size: number;
    };
  }>;
  inspectInstalledAppUi(opts: {
    packageName?: string;
    serverUrl: string;
    sessionDir: string;
  }): Promise<{
    ok: boolean;
    packageName: string;
    activePackage: string;
    screenWidth: number;
    screenHeight: number;
    uiTree: string;
    warning?: string;
    uploadedScreenshot?: {
      name: string;
      relativePath: string;
      mime: string;
      size: number;
    };
  }>;
}

const HorusNative = registerPlugin<HorusNativeDevicePlugin>('HorusNative');

const CLIENT_ID_STORAGE_KEY = 'horus-device-client-id';

export function isNativeAndroidPhone(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getDeviceClientId(): string {
  if (typeof window === 'undefined') return 'horus-dev-server';
  const existing = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
  if (existing && /^[a-zA-Z0-9._-]{3,80}$/.test(existing)) return existing;
  const fresh =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `horus-${crypto.randomUUID().slice(0, 12)}`
      : `horus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  localStorage.setItem(CLIENT_ID_STORAGE_KEY, fresh);
  return fresh;
}

function getServerBaseUrl(): string {
  if (typeof window === 'undefined') return 'http://127.0.0.1:3000';
  return window.location.origin.replace(/\/+$/, '');
}

export async function getPhoneStorageStatus(): Promise<StoragePermissionStatus> {
  if (!isNativeAndroidPhone()) {
    return {
      granted: false,
      sdkInt: 0,
      needsAllFilesAccess: false,
      rootPath: '/storage/emulated/0',
    };
  }
  return HorusNative.getStoragePermissionStatus();
}

export async function requestPhoneStoragePermission(): Promise<{ granted: boolean; openedSettings?: boolean }> {
  if (!isNativeAndroidPhone()) {
    return { granted: false, openedSettings: false };
  }
  const res = await HorusNative.requestStoragePermission();
  void syncHeartbeat();
  return res;
}

export async function listPhoneFiles(opts: {
  dir?: string;
  query?: string;
  limit?: number;
  recursive?: boolean;
}) {
  return HorusNative.listDeviceFiles(opts);
}

export async function uploadPhoneFileToWorkspace(opts: {
  phonePath: string;
  sessionDir: string;
  folder?: string;
}) {
  return HorusNative.uploadDeviceFile({
    path: opts.phonePath,
    serverUrl: getServerBaseUrl(),
    sessionDir: opts.sessionDir,
    folder: opts.folder || 'phone-files',
  });
}

let cachedNativeApks: { fetchedAt: number; includeSystem: boolean; apks: PhoneApkItem[] } | null = null;

export async function listPhoneInstalledApks(opts?: {
  query?: string;
  includeSystem?: boolean;
  forceRefresh?: boolean;
}): Promise<{ apks: PhoneApkItem[]; source: 'android' | 'synced' }> {
  const includeSystem = Boolean(opts?.includeSystem);
  const query = (opts?.query || '').trim().toLowerCase();

  if (isNativeAndroidPhone()) {
    const cacheValid =
      !opts?.forceRefresh &&
      cachedNativeApks &&
      Date.now() - cachedNativeApks.fetchedAt < 45000 &&
      (cachedNativeApks.includeSystem || !includeSystem);

    let fullList: PhoneApkItem[];
    if (cacheValid && cachedNativeApks) {
      fullList = cachedNativeApks.apks;
    } else {
      const res = await HorusNative.listInstalledApks({
        includeSystem: true,
        includeIcons: true,
        limit: 350,
      });
      fullList = (res.apks || []).map((a) => ({ ...a, source: 'android' as const }));
      cachedNativeApks = { fetchedAt: Date.now(), includeSystem: true, apks: fullList };

      // Sinkronkan katalog ringan ke server agar AI Agent & web fallback punya daftar APK terbaru
      void fetch('/api/device/sync-apks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: getDeviceClientId(),
          apks: fullList.map((a) => ({
            packageName: a.packageName,
            name: a.name,
            versionName: a.versionName,
            versionCode: a.versionCode,
            isSystem: a.isSystem,
            isSelf: a.isSelf,
            sizeBytes: a.sizeBytes,
            splitCount: a.splitCount,
            icon: a.icon,
          })),
        }),
      }).catch(() => {});
    }

    const filtered = fullList.filter((a) => {
      if (a.isSystem && !includeSystem) return false;
      if (query && !a.name.toLowerCase().includes(query) && !a.packageName.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
    return { apks: filtered, source: 'android' };
  }

  // Fallback web/desktop: baca daftar APK terakhir yang tersinkron dari HP user (bila ada)
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (includeSystem) params.set('includeSystem', '1');
  const res = await fetch(`/api/device/apks?${params.toString()}`).catch(() => null);
  if (res?.ok) {
    const data = (await res.json()) as { apks?: PhoneApkItem[] };
    return {
      apks: (data.apks || []).map((a) => ({ ...a, source: 'synced' as const })),
      source: 'synced',
    };
  }
  return { apks: [], source: 'synced' };
}

export async function exportPhoneApkToWorkspace(opts: {
  apk: PhoneApkItem;
  sessionDir: string;
}): Promise<{
  apkPath: string;
  iconPath?: string;
  extractDirRel?: string;
  blueprintRel?: string;
  uiGuideRel?: string;
  tokensRel?: string;
  hybridEntryRel?: string;
  decompiledLayoutsCount?: number;
  convertedSvgsCount?: number;
  report?: string;
}> {
  let apkRel = '';
  let iconRel: string | undefined;

  if (opts.apk.localFile) {
    const params = new URLSearchParams({
      dir: opts.sessionDir,
      folder: 'phone-apks',
      name: `${opts.apk.packageName || opts.apk.localFile.name.replace(/\.apk$/i, '')}.apk`,
      mime: 'application/vnd.android.package-archive',
    });
    const upRes = await fetch(`/api/workspace/upload-stream?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: opts.apk.localFile,
    });
    if (!upRes.ok) {
      throw new Error(`Gagal mengunggah APK "${opts.apk.name}".`);
    }
    const upData = (await upRes.json()) as { uploaded?: { relativePath: string } };
    apkRel = upData.uploaded?.relativePath || '';
  } else if (isNativeAndroidPhone()) {
    const pulled = await HorusNative.uploadInstalledApk({
      packageName: opts.apk.packageName,
      serverUrl: getServerBaseUrl(),
      sessionDir: opts.sessionDir,
    });
    apkRel = pulled.uploadedApk?.relativePath || '';
    iconRel = pulled.uploadedIcon?.relativePath;
  } else {
    throw new Error(
      `APK "${opts.apk.name}" hanya bisa ditarik langsung saat membuka Horus dari aplikasi Android (atau pilih file .apk manual).`,
    );
  }

  if (!apkRel) {
    throw new Error(`APK "${opts.apk.name}" gagal disimpan ke workspace.`);
  }

  const extRes = await fetch('/api/workspace/extract-apk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      directory: opts.sessionDir,
      apkPath: apkRel,
      extractDirName: opts.apk.packageName,
    }),
  }).catch(() => null);

  if (extRes?.ok) {
    const extData = (await extRes.json()) as {
      extractDirRel?: string;
      blueprintRel?: string;
      uiGuideRel?: string;
      tokensRel?: string;
      hybridEntryRel?: string;
      decompiledLayouts?: string[];
      convertedSvgs?: string[];
      iconRel?: string;
      report?: string;
    };
    return {
      apkPath: apkRel,
      iconPath: iconRel || extData.iconRel,
      extractDirRel: extData.extractDirRel,
      blueprintRel: extData.blueprintRel,
      uiGuideRel: extData.uiGuideRel,
      tokensRel: extData.tokensRel,
      hybridEntryRel: extData.hybridEntryRel,
      decompiledLayoutsCount: extData.decompiledLayouts?.length,
      convertedSvgsCount: extData.convertedSvgs?.length,
      report: extData.report,
    };
  }

  return { apkPath: apkRel, iconPath: iconRel };
}

async function syncHeartbeat() {
  if (!isNativeAndroidPhone()) return;
  try {
    const st = await HorusNative.getStoragePermissionStatus();
    await fetch('/api/device/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: getDeviceClientId(),
        storageGranted: st.granted,
        sdkInt: st.sdkInt,
        rootPath: st.rootPath,
      }),
    });
  } catch {
    // ignore transient network error
  }
}

export function startDeviceBridge(): () => void {
  if (typeof window === 'undefined' || !isNativeAndroidPhone()) {
    return () => undefined;
  }

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  const clientId = getDeviceClientId();

  const postResult = async (requestId: string, ok: boolean, data?: unknown, error?: string) => {
    try {
      await fetch('/api/device/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, ok, data, error }),
      });
    } catch {
      // ignore network failure during result post
    }
  };

  const handleServerCommand = async (raw: string) => {
    let parsed: { requestId?: string; action?: string; params?: Record<string, unknown> };
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch {
      return;
    }
    const requestId = parsed.requestId;
    const action = parsed.action;
    const params = parsed.params || {};
    if (!requestId || !action) return;

    try {
      if (action === 'list_files') {
        const res = await HorusNative.listDeviceFiles({
          dir: typeof params.dir === 'string' ? params.dir : '',
          query: typeof params.query === 'string' ? params.query : '',
          limit: typeof params.limit === 'number' ? params.limit : 80,
          recursive: Boolean(params.recursive),
        });
        await postResult(requestId, true, res);
        return;
      }

      if (action === 'read_file') {
        const res = await HorusNative.readDeviceFileText({
          path: String(params.path || ''),
          maxBytes: typeof params.maxBytes === 'number' ? params.maxBytes : 240000,
        });
        await postResult(requestId, true, res);
        return;
      }

      if (action === 'upload_file') {
        const res = await HorusNative.uploadDeviceFile({
          path: String(params.path || ''),
          serverUrl: getServerBaseUrl(),
          sessionDir: String(params.sessionDir || ''),
          folder: typeof params.folder === 'string' ? params.folder : 'phone-files',
        });
        await postResult(requestId, true, res);
        return;
      }

      if (action === 'list_apks') {
        const res = await HorusNative.listInstalledApks({
          query: typeof params.query === 'string' ? params.query : '',
          includeSystem: Boolean(params.includeSystem),
          includeIcons: Boolean(params.includeIcons),
          limit: typeof params.limit === 'number' ? params.limit : 220,
        });
        await postResult(requestId, true, res);
        return;
      }

      if (action === 'pull_apk') {
        const res = await HorusNative.uploadInstalledApk({
          packageName: String(params.packageName || ''),
          serverUrl: getServerBaseUrl(),
          sessionDir: String(params.sessionDir || ''),
        });
        await postResult(requestId, true, res);
        return;
      }

      if (action === 'inspect_app_ui') {
        const res = await HorusNative.inspectInstalledAppUi({
          packageName: typeof params.packageName === 'string' ? params.packageName : '',
          serverUrl: getServerBaseUrl(),
          sessionDir: String(params.sessionDir || ''),
        });
        await postResult(requestId, true, res);
        return;
      }

      await postResult(requestId, false, undefined, `Perintah tidak dikenal: ${action}`);
    } catch (err) {
      await postResult(requestId, false, undefined, err instanceof Error ? err.message : String(err));
    }
  };

  const connect = async () => {
    if (closed) return;
    let storageGranted = false;
    let sdkInt = 0;
    let rootPath = '/storage/emulated/0';
    try {
      const st = await HorusNative.getStoragePermissionStatus();
      storageGranted = st.granted;
      sdkInt = st.sdkInt;
      rootPath = st.rootPath;
    } catch {
      // ignore
    }

    const qs = new URLSearchParams({
      clientId,
      platform: 'android',
      storageGranted: storageGranted ? '1' : '0',
      sdkInt: String(sdkInt),
      rootPath,
      deviceLabel: 'Android HP',
    });

    es = new EventSource(`/api/device/events?${qs.toString()}`);
    es.addEventListener('cmd', (ev) => {
      if (ev instanceof MessageEvent && typeof ev.data === 'string') {
        void handleServerCommand(ev.data);
      }
    });
    es.onerror = () => {
      es?.close();
      es = null;
      if (!closed && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          void connect();
        }, 3500);
      }
    };
  };

  void connect();
  // Pre-sync daftar APK user di latar belakang agar # dan device_list_apks instan
  void listPhoneInstalledApks({ includeSystem: true }).catch(() => {});

  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      void syncHeartbeat();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', onVisibility);
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    es?.close();
    es = null;
  };
}
