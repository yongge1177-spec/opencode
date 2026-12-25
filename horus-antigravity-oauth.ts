import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ANTIGRAVITY_HOSTED_CALLBACK = 'https://antigravity.google/oauth-callback';

interface AntigravityQuotaGroup {
  remainingFraction?: number;
  resetTime?: string;
  remainingFractionResetTime?: string;
  modelCount?: number;
}

export interface AntigravityStoredAccount {
  id?: string;
  email?: string;
  refreshToken: string;
  projectId?: string;
  managedProjectId?: string;
  addedAt: number;
  lastUsed: number;
  enabled?: boolean;
  rateLimitResetTimes?: Record<string, number>;
  cachedQuota?: Record<string, AntigravityQuotaGroup>;
  cachedQuotaUpdatedAt?: number;
}

interface AccountsStorageFile {
  version: number;
  accounts: AntigravityStoredAccount[];
  activeIndex: number;
  activeIndexByFamily?: {
    claude?: number;
    gemini?: number;
  };
}

interface PendingOAuthSession {
  id: string;
  url: string;
  state: string;
  verifier: string;
  projectId: string;
  redirectUri: string;
  createdAt: number;
}

interface LoadedInternals {
  constants: {
    ANTIGRAVITY_CLIENT_ID: string;
    ANTIGRAVITY_CLIENT_SECRET: string;
    ANTIGRAVITY_SCOPES: string[];
    ANTIGRAVITY_REDIRECT_URI: string;
    ANTIGRAVITY_ENDPOINT: string;
    ANTIGRAVITY_ENDPOINT_PROD: string;
    ANTIGRAVITY_DEFAULT_PROJECT_ID: string;
    ANTIGRAVITY_PROVIDER_ID: string;
    GEMINI_CLI_HEADERS: Record<string, string>;
    getAntigravityUserAgent: () => string;
    getAntigravityHeaders: () => Record<string, string>;
    getRandomizedHeaders: (style: string, model?: string) => Record<string, string>;
  };
  auth: {
    calculateTokenExpiry: (requestTimeMs: number, expiresInSeconds: number) => number;
  };
  storage: {
    getStoragePath: () => string;
    loadAccounts: () => Promise<AccountsStorageFile | null>;
    saveAccounts: (storage: AccountsStorageFile) => Promise<void>;
    saveAccountsReplace: (storage: AccountsStorageFile) => Promise<void>;
    clearAccounts: () => Promise<void>;
  };
  plugin: {
    persistAccountPool: (results: Array<Record<string, unknown>>, replaceAll?: boolean) => Promise<void>;
  };
  token: {
    refreshAccessToken: (
      auth: { type: 'oauth'; refresh: string; access?: string; expires?: number },
      client: unknown,
      providerId: string,
    ) => Promise<{ type: 'oauth'; refresh: string; access: string; expires: number } | undefined>;
  };
  project: {
    ensureProjectContext: (auth: {
      type: 'oauth';
      refresh: string;
      access?: string;
      expires?: number;
    }) => Promise<{
      auth: { type: 'oauth'; refresh: string; access?: string; expires?: number };
      effectiveProjectId: string;
    }>;
  };
  quota: {
    checkAccountsQuota: (
      accounts: AntigravityStoredAccount[],
      client: unknown,
      providerId?: string,
      options?: Record<string, unknown>,
    ) => Promise<
      Array<{
        index: number;
        email?: string;
        status: string;
        error?: string;
        quota?: {
          groups?: Record<string, AntigravityQuotaGroup>;
          modelCount?: number;
          models?: Record<string, { displayName?: string; disabled?: boolean; selectable?: boolean }>;
        };
        geminiCliQuota?: {
          models?: Array<{ modelId: string; remainingFraction?: number; resetTime?: string }>;
        };
        updatedAccount?: AntigravityStoredAccount;
      }>
    >;
  };
}

let internalsPromise: Promise<LoadedInternals> | null = null;

async function getInternals(): Promise<LoadedInternals> {
  if (!internalsPromise) {
    internalsPromise = (async () => {
      const base = path.resolve(process.cwd(), 'node_modules', 'opencode-antigravity-auth', 'dist', 'src');
      const loadMod = (rel: string) => import(pathToFileURL(path.join(base, rel)).href);
      const [constants, auth, storage, plugin, token, project, quota] = await Promise.all([
        loadMod('constants.js'),
        loadMod('plugin/auth.js'),
        loadMod('plugin/storage.js'),
        loadMod('plugin.js'),
        loadMod('plugin/token.js'),
        loadMod('plugin/project.js'),
        loadMod('plugin/quota.js'),
      ]);
      return { constants, auth, storage, plugin, token, project, quota } as LoadedInternals;
    })();
  }
  return internalsPromise;
}

const dummyClient = {
  tui: {
    showToast: async () => {},
  },
  auth: {
    set: async () => {},
  },
};

const pendingSessions = new Map<string, PendingOAuthSession>();
let latestSessionId = '';
const accessTokenCache = new Map<string, { access: string; expires: number; projectId: string }>();
let discoveredModelsCache: string[] = [];

// Instant auto-rotation state: per-(accountKey::model) cooldown timestamp (ms)
const rateLimitCooldowns = new Map<string, number>();
let rotationCount = 0;
let lastRotationAt = 0;
let lastRotationEmail = '';

function accountKeyOf(account: AntigravityStoredAccount): string {
  return (account.id || account.email || account.refreshToken.slice(-16) || 'default').toLowerCase();
}

function cooldownKey(account: AntigravityStoredAccount, model: string): string {
  return `${accountKeyOf(account)}::${model.toLowerCase()}`;
}

function isPairCooling(account: AntigravityStoredAccount, model: string, now = Date.now()): boolean {
  const memUntil = rateLimitCooldowns.get(cooldownKey(account, model)) || 0;
  if (memUntil > now) return true;
  if (memUntil > 0 && memUntil <= now) rateLimitCooldowns.delete(cooldownKey(account, model));
  const diskUntil = account.rateLimitResetTimes?.[model] || account.rateLimitResetTimes?.['*'] || 0;
  return diskUntil > now;
}

function parseRetryDelayMs(status: number, errBody: string, retryAfterHeader: string | null): number {
  if (retryAfterHeader) {
    const asSec = Number(retryAfterHeader.trim());
    if (Number.isFinite(asSec) && asSec > 0) return Math.min(Math.max(asSec * 1000, 15_000), 60 * 60 * 1000);
    const asDate = Date.parse(retryAfterHeader);
    if (Number.isFinite(asDate) && asDate > Date.now()) {
      return Math.min(Math.max(asDate - Date.now(), 15_000), 60 * 60 * 1000);
    }
  }
  const delayMatch = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(errBody);
  if (delayMatch) {
    const sec = Number(delayMatch[1]);
    if (Number.isFinite(sec) && sec > 0) return Math.min(Math.max(sec * 1000, 15_000), 60 * 60 * 1000);
  }
  if (/quota|daily|per\s*day|billing|exceeded.*day/i.test(errBody)) return 15 * 60 * 1000;
  if (status === 429) return 60 * 1000;
  if (status === 503) return 40 * 1000;
  if (status >= 500) return 15 * 1000;
  return 0;
}

function markPairCooldown(account: AntigravityStoredAccount, model: string, ms: number): void {
  if (ms <= 0) return;
  const until = Date.now() + ms;
  rateLimitCooldowns.set(cooldownKey(account, model), until);
  // Keep disk record lightweight (fire-and-forget)
  void (async () => {
    try {
      const internals = await getInternals();
      const loaded = await internals.storage.loadAccounts();
      if (!loaded || !Array.isArray(loaded.accounts)) return;
      const target = loaded.accounts.find((a) => accountKeyOf(a) === accountKeyOf(account));
      if (!target) return;
      target.rateLimitResetTimes = { ...(target.rateLimitResetTimes || {}), [model]: until };
      await internals.storage.saveAccounts(loaded);
    } catch {
      // non-fatal
    }
  })();
}

function clearPairCooldown(account: AntigravityStoredAccount, model: string): void {
  rateLimitCooldowns.delete(cooldownKey(account, model));
}

function persistActiveRotation(newEmail: string | undefined, newRefreshToken: string): void {
  void (async () => {
    try {
      const internals = await getInternals();
      const loaded = await internals.storage.loadAccounts();
      if (!loaded || !Array.isArray(loaded.accounts) || loaded.accounts.length === 0) return;
      const idx = loaded.accounts.findIndex(
        (a) => a.refreshToken === newRefreshToken || (newEmail && a.email === newEmail),
      );
      if (idx >= 0 && idx !== loaded.activeIndex) {
        loaded.activeIndex = idx;
        loaded.accounts[idx].lastUsed = Date.now();
        await internals.storage.saveAccounts(loaded);
      }
    } catch {
      // non-fatal
    }
  })();
}

export interface AntigravityRotationStats {
  coolingPairs: number;
  rotations: number;
  lastRotationAt: number;
  lastRotationEmail: string;
  nextResetAt: number | null;
}

export function getAntigravityRotationStats(): AntigravityRotationStats {
  const now = Date.now();
  let coolingPairs = 0;
  let nextResetAt: number | null = null;
  for (const [k, until] of rateLimitCooldowns.entries()) {
    if (until <= now) {
      rateLimitCooldowns.delete(k);
    } else {
      coolingPairs++;
      if (nextResetAt === null || until < nextResetAt) nextResetAt = until;
    }
  }
  return {
    coolingPairs,
    rotations: rotationCount,
    lastRotationAt,
    lastRotationEmail,
    nextResetAt,
  };
}

const PENDING_OAUTH_TTL_MS = 20 * 60 * 1000;

async function getPendingFilePath(): Promise<string> {
  const internals = await getInternals();
  return path.join(path.dirname(internals.storage.getStoragePath()), 'horus-pending-oauth.json');
}

async function savePendingToDisk(): Promise<void> {
  try {
    const filePath = await getPendingFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload = {
      latestSessionId,
      sessions: Array.from(pendingSessions.values()),
    };
    fs.writeFileSync(filePath, JSON.stringify(payload), { mode: 0o600 });
  } catch {
    // non-fatal
  }
}

async function restorePendingFromDisk(): Promise<void> {
  if (pendingSessions.size > 0) return;
  try {
    const filePath = await getPendingFilePath();
    if (!fs.existsSync(filePath)) return;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      latestSessionId?: string;
      sessions?: PendingOAuthSession[];
    };
    const cutoff = Date.now() - PENDING_OAUTH_TTL_MS;
    if (Array.isArray(raw.sessions)) {
      for (const s of raw.sessions) {
        if (s?.id && s.verifier && s.createdAt >= cutoff) {
          pendingSessions.set(s.id, s);
        }
      }
    }
    if (raw.latestSessionId && pendingSessions.has(raw.latestSessionId)) {
      latestSessionId = raw.latestSessionId;
    }
  } catch {
    // ignore corrupt pending cache
  }
}

function prunePendingSessions(): void {
  const cutoff = Date.now() - PENDING_OAUTH_TTL_MS;
  for (const [id, sess] of pendingSessions.entries()) {
    if (sess.createdAt < cutoff) {
      pendingSessions.delete(id);
    }
  }
}

function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function decodeStatePayload(state: string): { verifier?: string; projectId?: string } {
  try {
    const json = Buffer.from(state, 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as { verifier?: unknown; projectId?: unknown };
    return {
      verifier: typeof parsed.verifier === 'string' ? parsed.verifier : undefined,
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId : undefined,
    };
  } catch {
    return {};
  }
}

export async function startAntigravityOAuth(projectId = ''): Promise<{
  url: string;
  state: string;
  method: 'code';
  instructions: string;
}> {
  await restorePendingFromDisk();
  prunePendingSessions();

  const internals = await getInternals();
  const pkce = generatePkcePair();
  const state = Buffer.from(
    JSON.stringify({
      verifier: pkce.verifier,
      projectId: projectId || '',
      nonce: crypto.randomBytes(8).toString('hex'),
    }),
    'utf8',
  ).toString('base64url');

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', internals.constants.ANTIGRAVITY_CLIENT_ID);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', ANTIGRAVITY_HOSTED_CALLBACK);
  authUrl.searchParams.set('scope', internals.constants.ANTIGRAVITY_SCOPES.join(' '));
  authUrl.searchParams.set('code_challenge', pkce.challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');

  const url = authUrl.toString();
  const id = crypto.randomUUID();
  pendingSessions.set(id, {
    id,
    url,
    state,
    verifier: pkce.verifier,
    projectId: projectId || '',
    redirectUri: ANTIGRAVITY_HOSTED_CALLBACK,
    createdAt: Date.now(),
  });
  latestSessionId = id;
  await savePendingToDisk();

  return {
    url,
    state,
    method: 'code',
    instructions:
      'Buka halaman login Google di atas, pilih akunmu, lalu salin kode otorisasi dari halaman Google Antigravity dan tempel di bawah.',
  };
}

export function cancelAntigravityOAuth(): void {
  pendingSessions.clear();
  latestSessionId = '';
  void savePendingToDisk();
}

function parseCallbackInput(
  rawInput: string,
  fallbackState: string,
): { code: string; state: string; explicitLocalhost: boolean } | { error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { error: 'Kode otorisasi tidak boleh kosong.' };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const oauthErr = parsed.searchParams.get('error');
      if (oauthErr) {
        return { error: `Google OAuth dibatalkan atau gagal: ${oauthErr}` };
      }
      const code = parsed.searchParams.get('code')?.trim() || '';
      const state = parsed.searchParams.get('state')?.trim() || fallbackState;
      const explicitLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (!code) return { error: 'Parameter "code" tidak ditemukan di URL tersebut.' };
      if (!state) return { error: 'Sesi login tidak ditemukan. Klik tombol login Google ulang.' };
      return { code, state, explicitLocalhost };
    } catch {
      return { error: 'Format URL callback tidak valid.' };
    }
  }

  if (trimmed.includes('code=')) {
    try {
      const params = new URLSearchParams(trimmed.replace(/^\?/, ''));
      const code = params.get('code')?.trim() || '';
      const state = params.get('state')?.trim() || fallbackState;
      if (code && state) return { code, state, explicitLocalhost: false };
    } catch {
      // fall through
    }
  }

  if (!fallbackState) {
    return {
      error: 'Sesi login belum dimulai atau kedaluwarsa. Klik tombol login Google dulu.',
    };
  }

  // Handle copy-pasted URL-encoded code like "4%2F0A..."
  let normalizedCode = trimmed;
  if (normalizedCode.includes('%2F') || normalizedCode.includes('%2f')) {
    try {
      normalizedCode = decodeURIComponent(normalizedCode);
    } catch {
      // keep raw
    }
  }
  return { code: normalizedCode, state: fallbackState, explicitLocalhost: false };
}

async function fetchHostedProjectId(accessToken: string, internals: LoadedInternals): Promise<string> {
  try {
    const url = `${internals.constants.ANTIGRAVITY_ENDPOINT}/v1internal:loadCodeAssist`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'User-Agent': internals.constants.getAntigravityUserAgent(),
      },
      body: JSON.stringify({
        metadata: {
          ideType: 'ANTIGRAVITY',
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return '';
    const data = (await response.json()) as {
      cloudaicompanionProject?: string | { id?: string };
    };
    if (typeof data.cloudaicompanionProject === 'string' && data.cloudaicompanionProject) {
      return data.cloudaicompanionProject;
    }
    if (
      data.cloudaicompanionProject &&
      typeof data.cloudaicompanionProject === 'object' &&
      typeof data.cloudaicompanionProject.id === 'string'
    ) {
      return data.cloudaicompanionProject.id;
    }
  } catch {
    // non-fatal; resolved later via ensureProjectContext / default project
  }
  return '';
}

export async function completeAntigravityOAuth(rawInput: string): Promise<{
  ok: boolean;
  email?: string;
  projectId?: string;
  models?: string[];
  error?: string;
}> {
  await restorePendingFromDisk();
  prunePendingSessions();

  const activeSession = latestSessionId ? pendingSessions.get(latestSessionId) : undefined;
  const fallbackState = activeSession?.state || '';
  const parsed = parseCallbackInput(rawInput, fallbackState);
  if ('error' in parsed) {
    return { ok: false, error: parsed.error };
  }

  const internals = await getInternals();
  const matchedSession =
    Array.from(pendingSessions.values()).find((s) => s.state === parsed.state) || activeSession;
  const decodedState = decodeStatePayload(parsed.state);
  const verifier = matchedSession?.verifier || decodedState.verifier || '';
  const projectId = matchedSession?.projectId || decodedState.projectId || '';
  if (!verifier) {
    return { ok: false, error: 'Sesi PKCE sudah kedaluwarsa. Klik ulang Login Antigravity.' };
  }

  const redirectUri = parsed.explicitLocalhost
    ? internals.constants.ANTIGRAVITY_REDIRECT_URI
    : matchedSession?.redirectUri || ANTIGRAVITY_HOSTED_CALLBACK;

  const startTime = Date.now();
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Accept: '*/*',
      'User-Agent': internals.constants.GEMINI_CLI_HEADERS['User-Agent'] || 'google-api-nodejs-client/9.15.1',
    },
    body: new URLSearchParams({
      client_id: internals.constants.ANTIGRAVITY_CLIENT_ID,
      client_secret: internals.constants.ANTIGRAVITY_CLIENT_SECRET,
      code: parsed.code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    let errDetail = errText;
    try {
      const parsedErr = JSON.parse(errText) as { error_description?: string; error?: string };
      errDetail = parsedErr.error_description || parsedErr.error || errText;
    } catch {
      // keep raw
    }
    return {
      ok: false,
      error: `Pertukaran kode otorisasi gagal: ${errDetail || `HTTP ${tokenRes.status}`}`,
    };
  }

  const tokenPayload = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenPayload.access_token || !tokenPayload.refresh_token) {
    return {
      ok: false,
      error: 'Google tidak mengembalikan refresh token. Coba login ulang dan setujui semua izin.',
    };
  }

  let email: string | undefined;
  try {
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v1/userinfo?alt=json', {
      headers: {
        Authorization: `Bearer ${tokenPayload.access_token}`,
        'User-Agent': internals.constants.GEMINI_CLI_HEADERS['User-Agent'] || 'google-api-nodejs-client/9.15.1',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (userInfoRes.ok) {
      const userInfo = (await userInfoRes.json()) as { email?: string };
      email = userInfo.email;
    }
  } catch {
    // optional email
  }

  let effectiveProject = projectId;
  if (!effectiveProject) {
    effectiveProject = await fetchHostedProjectId(tokenPayload.access_token, internals);
  }

  const exchanged = {
    type: 'success' as const,
    refresh: `${tokenPayload.refresh_token}|${effectiveProject || ''}`,
    access: tokenPayload.access_token,
    expires: internals.auth.calculateTokenExpiry(startTime, tokenPayload.expires_in ?? 3600),
    email,
    projectId: effectiveProject || '',
  };

  await internals.plugin.persistAccountPool([exchanged as unknown as Record<string, unknown>], false);

  if (matchedSession) pendingSessions.delete(matchedSession.id);
  if (latestSessionId === matchedSession?.id) latestSessionId = '';
  await savePendingToDisk();

  const resolvedProject = effectiveProject || internals.constants.ANTIGRAVITY_DEFAULT_PROJECT_ID;
  accessTokenCache.set(tokenPayload.refresh_token, {
    access: exchanged.access,
    expires: exchanged.expires,
    projectId: resolvedProject,
  });

  // Refresh quota & model list inline so UI sees live quota immediately
  const status = await getAntigravityOAuthStatus(true).catch(() => null);
  return {
    ok: true,
    email,
    projectId: resolvedProject,
    models: status?.availableModels || [],
  };
}

export interface AntigravityQuotaSummary {
  geminiFlashPct: number | null;
  geminiProPct: number | null;
  claudePct: number | null;
  resetTime?: string;
}

export interface AntigravityOAuthStatus {
  connected: boolean;
  source: 'opencode-antigravity-auth' | 'none';
  activeEmail: string | null;
  accountCount: number;
  accounts: Array<{
    email: string;
    projectId?: string;
    enabled: boolean;
    quotaGroups?: Record<string, AntigravityQuotaGroup>;
  }>;
  quotaSummary: AntigravityQuotaSummary | null;
  availableModels: string[];
  storagePath: string;
}

function summarizeQuotaGroups(groups?: Record<string, AntigravityQuotaGroup>): AntigravityQuotaSummary | null {
  if (!groups || Object.keys(groups).length === 0) return null;
  const toPct = (g?: AntigravityQuotaGroup) =>
    typeof g?.remainingFraction === 'number' && Number.isFinite(g.remainingFraction)
      ? Math.round(g.remainingFraction * 100)
      : null;

  const flash = groups['gemini-flash'];
  const pro = groups['gemini-pro'];
  const claude = groups.claude;
  const resetTime = flash?.resetTime || pro?.resetTime || claude?.resetTime;
  return {
    geminiFlashPct: toPct(flash),
    geminiProPct: toPct(pro),
    claudePct: toPct(claude),
    resetTime,
  };
}

async function readAccountsSafe(): Promise<{ storagePath: string; accounts: AntigravityStoredAccount[]; activeIndex: number }> {
  const internals = await getInternals();
  const storagePath = internals.storage.getStoragePath();
  try {
    const loaded = await internals.storage.loadAccounts();
    if (loaded && Array.isArray(loaded.accounts)) {
      return {
        storagePath,
        accounts: loaded.accounts,
        activeIndex: typeof loaded.activeIndex === 'number' ? loaded.activeIndex : 0,
      };
    }
  } catch {
    if (fs.existsSync(storagePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(storagePath, 'utf8')) as AccountsStorageFile;
        if (Array.isArray(raw.accounts)) {
          return {
            storagePath,
            accounts: raw.accounts,
            activeIndex: typeof raw.activeIndex === 'number' ? raw.activeIndex : 0,
          };
        }
      } catch {
        // ignore invalid file
      }
    }
  }
  return { storagePath, accounts: [], activeIndex: 0 };
}

export async function getAntigravityOAuthStatus(refreshQuota = false): Promise<AntigravityOAuthStatus> {
  const internals = await getInternals();
  const { storagePath, accounts, activeIndex } = await readAccountsSafe();
  const enabledAccounts = accounts.filter((a) => a && a.enabled !== false && a.refreshToken);

  if (enabledAccounts.length === 0) {
    return {
      connected: false,
      source: 'none',
      activeEmail: null,
      accountCount: 0,
      accounts: [],
      quotaSummary: null,
      availableModels: [],
      storagePath,
    };
  }

  let latestGroups: Record<string, AntigravityQuotaGroup> | undefined =
    enabledAccounts[Math.min(activeIndex, enabledAccounts.length - 1)]?.cachedQuota;

  if (refreshQuota) {
    try {
      const results = await internals.quota.checkAccountsQuota(
        enabledAccounts,
        dummyClient,
        internals.constants.ANTIGRAVITY_PROVIDER_ID,
        {
          onAccountUpdated: async (acc: AntigravityStoredAccount, updated: AntigravityStoredAccount) => {
            acc.refreshToken = updated.refreshToken;
            acc.projectId = updated.projectId;
            acc.managedProjectId = updated.managedProjectId;
          },
        },
      );
      const modelSet = new Set<string>();
      for (const r of results) {
        const target = enabledAccounts[r.index];
        if (target && r.quota?.groups) {
          target.cachedQuota = r.quota.groups;
          target.cachedQuotaUpdatedAt = Date.now();
          if (!latestGroups) latestGroups = r.quota.groups;
        }
        if (r.quota?.models) {
          for (const [mId, meta] of Object.entries(r.quota.models)) {
            if (!meta?.disabled) modelSet.add(mId);
          }
        }
        if (r.geminiCliQuota?.models) {
          for (const gm of r.geminiCliQuota.models) {
            if (gm.modelId) modelSet.add(gm.modelId);
          }
        }
      }
      if (modelSet.size > 0) {
        discoveredModelsCache = Array.from(modelSet);
      }
      const current = await internals.storage.loadAccounts();
      if (current) {
        await internals.storage.saveAccounts({
          ...current,
          accounts: enabledAccounts,
        });
      }
    } catch {
      // non-fatal quota refresh failure
    }
  }

  const activeAcc = enabledAccounts[Math.min(activeIndex, enabledAccounts.length - 1)] || enabledAccounts[0];
  return {
    connected: true,
    source: 'opencode-antigravity-auth',
    activeEmail: activeAcc?.email || 'Akun Google Antigravity',
    accountCount: enabledAccounts.length,
    accounts: enabledAccounts.map((acc) => ({
      email: acc.email || 'Akun Google',
      projectId: acc.managedProjectId || acc.projectId,
      enabled: acc.enabled !== false,
      quotaGroups: acc.cachedQuota,
    })),
    quotaSummary: summarizeQuotaGroups(activeAcc?.cachedQuota || latestGroups),
    availableModels:
      discoveredModelsCache.length > 0
        ? discoveredModelsCache
        : ['gemini-3-flash', 'gemini-2.5-flash', 'gemini-3.1-pro', 'gemini-3-pro'],
    storagePath,
  };
}

export async function disconnectAntigravityOAuth(email?: string): Promise<{ ok: boolean; remaining: number }> {
  const internals = await getInternals();
  if (!email) {
    await internals.storage.clearAccounts();
    accessTokenCache.clear();
    discoveredModelsCache = [];
    cancelAntigravityOAuth();
    return { ok: true, remaining: 0 };
  }

  const current = await internals.storage.loadAccounts();
  if (!current) return { ok: true, remaining: 0 };
  const remainingAccounts = current.accounts.filter((a) => (a.email || '').toLowerCase() !== email.toLowerCase());
  if (remainingAccounts.length === 0) {
    await internals.storage.clearAccounts();
    accessTokenCache.clear();
    discoveredModelsCache = [];
    return { ok: true, remaining: 0 };
  }
  await internals.storage.saveAccountsReplace({
    version: 4,
    accounts: remainingAccounts,
    activeIndex: 0,
    activeIndexByFamily: { claude: 0, gemini: 0 },
  });
  return { ok: true, remaining: remainingAccounts.length };
}

async function resolveAccountAuth(account: AntigravityStoredAccount): Promise<{
  accessToken: string;
  projectId: string;
}> {
  const internals = await getInternals();
  const cached = accessTokenCache.get(account.refreshToken);
  if (cached && cached.expires > Date.now() + 90_000) {
    return { accessToken: cached.access, projectId: cached.projectId };
  }

  const baseProject = account.managedProjectId || account.projectId || '';
  const refreshString = baseProject ? `${account.refreshToken}|${baseProject}` : account.refreshToken;
  const refreshed = await internals.token.refreshAccessToken(
    { type: 'oauth', refresh: refreshString },
    dummyClient,
    internals.constants.ANTIGRAVITY_PROVIDER_ID,
  );
  if (!refreshed?.access) {
    throw new Error('Gagal memperbarui token Antigravity. Silakan login ulang.');
  }

  let effectiveProject = baseProject;
  if (!effectiveProject) {
    try {
      const ctx = await internals.project.ensureProjectContext(refreshed);
      effectiveProject = ctx.effectiveProjectId || internals.constants.ANTIGRAVITY_DEFAULT_PROJECT_ID;
    } catch {
      effectiveProject = internals.constants.ANTIGRAVITY_DEFAULT_PROJECT_ID;
    }
  }

  accessTokenCache.set(account.refreshToken, {
    access: refreshed.access,
    expires: refreshed.expires,
    projectId: effectiveProject,
  });

  return { accessToken: refreshed.access, projectId: effectiveProject };
}

function extractCandidateParts(payload: Record<string, unknown>): { text: string; thoughts: string[] } {
  const response = (payload.response && typeof payload.response === 'object' ? payload.response : payload) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return { text: '', thoughts: [] };

  const thoughts = parts
    .filter((p) => Boolean(p.thought) && typeof p.text === 'string')
    .map((p) => (p.text || '').trim())
    .filter(Boolean);

  const nonThought = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text || '')
    .join('')
    .trim();

  if (nonThought) {
    return { text: nonThought, thoughts };
  }

  return {
    text: parts
      .filter((p) => typeof p.text === 'string')
      .map((p) => p.text || '')
      .join('')
      .trim(),
    thoughts,
  };
}

export interface AntigravityGenerateInput {
  systemInstruction?: string;
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }>;
  preferredModels?: string[];
  jsonMode?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  googleSearch?: boolean;
  disableThinking?: boolean;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  thinkingBudget?: number;
  timeoutMs?: number;
}

export async function generateWithAntigravityQuota(input: AntigravityGenerateInput): Promise<{
  text: string;
  thoughts: string[];
  model: string;
  email: string;
  rotated?: boolean;
}> {
  const internals = await getInternals();
  const { accounts, activeIndex } = await readAccountsSafe();
  const enabled = accounts.filter((a) => a && a.enabled !== false && a.refreshToken);
  if (enabled.length === 0) {
    const err = new Error('Akun Google Antigravity belum terhubung. Masuk dulu lewat kode otorisasi.') as Error & {
      code?: string;
    };
    err.code = 'ANTIGRAVITY_NOT_CONNECTED';
    throw err;
  }

  const startIdx = activeIndex % enabled.length;
  // Rotate starting at activeIndex
  const orderedAccounts = [
    ...enabled.slice(startIdx),
    ...enabled.slice(0, startIdx),
  ];

  const defaultOrder = input.disableThinking
    ? ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash', 'gemini-3.1-pro', 'gemini-3-pro']
    : ['gemini-3-flash', 'gemini-2.5-flash', 'gemini-3.1-pro', 'gemini-3-pro', 'gemini-2.5-flash-lite'];
  const requestedModels = input.preferredModels?.length
    ? [...input.preferredModels, ...defaultOrder]
    : defaultOrder;
  const modelList = Array.from(
    new Set(
      requestedModels.filter((m) =>
        discoveredModelsCache.length > 0
          ? discoveredModelsCache.includes(m) || m === 'gemini-2.5-flash' || m === 'gemini-3-flash'
          : true,
      ),
    ),
  );
  if (modelList.length === 0) {
    modelList.push('gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash', 'gemini-3.1-pro');
  }

  const now = Date.now();
  let lastError = 'Permintaan ke Antigravity gagal.';
  let skippedCooling = 0;
  let totalAttempts = 0;
  let sawLimit = false;
  const startAccountEmail = orderedAccounts[0]?.email || '';
  const sessionId = `horus-ag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  // Pass 0 skips cooling (account, model) pairs immediately in 0ms.
  // If every single pair is cooling down, don't stall waiting for tens of minutes: throw ALL_ANTIGRAVITY_LIMITED
  // so caller can spill over straight to 9Router / GEMINI_API_KEY.
  for (const account of orderedAccounts) {
    // Check quickly if this account has at least one healthy model before refreshing OAuth token
    const healthyModels = modelList.filter((m) => !isPairCooling(account, m, now));
    if (healthyModels.length === 0) {
      skippedCooling += modelList.length;
      sawLimit = true;
      continue;
    }

    let auth: { accessToken: string; projectId: string };
    try {
      auth = await resolveAccountAuth(account);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      continue;
    }

    for (const model of healthyModels) {
      const endpoints: Array<{ url: string; style: 'antigravity' | 'gemini-cli' }> = [
        { url: `${internals.constants.ANTIGRAVITY_ENDPOINT}/v1internal:generateContent`, style: 'antigravity' },
      ];
      if (!model.includes('claude')) {
        endpoints.push({
          url: `${internals.constants.ANTIGRAVITY_ENDPOINT_PROD}/v1internal:generateContent`,
          style: 'gemini-cli',
        });
      }

      let modelRateLimited = false;
      for (const ep of endpoints) {
        if (modelRateLimited) break;
        const isGeminiThinkingModel = /gemini-(?:2\.5|3)/i.test(model);
        const thinkingModes = input.disableThinking
          ? (isGeminiThinkingModel ? ['off', 'plain'] : ['plain'])
          : isGeminiThinkingModel
            ? (input.jsonMode ? ['budget', 'plain'] : ['thoughts', 'plain'])
            : ['plain'];

        for (const tMode of thinkingModes) {
          totalAttempts++;
          const generationConfig: Record<string, unknown> = {
            temperature: input.temperature ?? 0.65,
          };
          if (input.maxOutputTokens) generationConfig.maxOutputTokens = input.maxOutputTokens;
          if (input.jsonMode) generationConfig.responseMimeType = 'application/json';
          if (tMode === 'off') {
            if (/gemini-2\.5/i.test(model)) {
              generationConfig.thinkingConfig = { thinkingBudget: 0 };
            } else if (/gemini-3/i.test(model)) {
              generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
            }
          } else if (tMode === 'budget') {
            if (/gemini-2\.5/i.test(model)) {
              generationConfig.thinkingConfig = { thinkingBudget: input.thinkingBudget ?? 1024 };
            } else if (/gemini-3/i.test(model)) {
              const lvl = (input.thinkingLevel || 'medium').toUpperCase();
              generationConfig.thinkingConfig = { thinkingLevel: lvl };
            }
          } else if (tMode === 'thoughts') {
            generationConfig.thinkingConfig = { includeThoughts: true };
          }

          const innerRequest: Record<string, unknown> = {
            contents: input.contents,
            generationConfig,
            sessionId,
          };
          if (input.systemInstruction) {
            innerRequest.systemInstruction = { parts: [{ text: input.systemInstruction }] };
          }
          if (input.googleSearch) {
            innerRequest.tools = [{ googleSearch: {} }];
          }

          const wrappedBody = {
            project: auth.projectId,
            model,
            userAgent: ep.style === 'gemini-cli' ? 'gemini-cli' : 'antigravity',
            requestId: `horus-${crypto.randomBytes(6).toString('hex')}`,
            request: innerRequest,
          };

          const headers =
            ep.style === 'gemini-cli'
              ? internals.constants.getRandomizedHeaders('gemini-cli', model)
              : internals.constants.getAntigravityHeaders();

          try {
            const res = await fetch(ep.url, {
              method: 'POST',
              headers: {
                ...headers,
                Authorization: `Bearer ${auth.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(wrappedBody),
              signal: AbortSignal.timeout(input.timeoutMs ?? 25000),
            });

            if (!res.ok) {
              const errBody = await res.text().catch(() => '');
              lastError = `Antigravity HTTP ${res.status}: ${errBody.slice(0, 220)}`;
              if (res.status === 401 || res.status === 403) {
                accessTokenCache.delete(account.refreshToken);
                markPairCooldown(account, model, 5 * 60 * 1000);
                modelRateLimited = true;
                break;
              }
              if (res.status === 429 || /RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(errBody)) {
                sawLimit = true;
                const delayMs = parseRetryDelayMs(res.status, errBody, res.headers.get('retry-after'));
                markPairCooldown(account, model, delayMs);
                modelRateLimited = true;
                break;
              }
              if (res.status === 503 || res.status >= 500) {
                const delayMs = parseRetryDelayMs(res.status, errBody, res.headers.get('retry-after'));
                markPairCooldown(account, model, delayMs);
                break; // try next endpoint immediately
              }
              if (res.status === 400 && tMode !== 'plain') {
                continue;
              }
              break;
            }

            const payload = (await res.json()) as Record<string, unknown>;
            const extracted = extractCandidateParts(payload);
            if (extracted.text) {
              clearPairCooldown(account, model);
              const rotated =
                (account.email || '') !== startAccountEmail || skippedCooling > 0 || totalAttempts > 1;
              if (rotated) {
                rotationCount++;
                lastRotationAt = Date.now();
                lastRotationEmail = account.email || 'Antigravity';
                persistActiveRotation(account.email, account.refreshToken);
              }
              return {
                text: extracted.text,
                thoughts: extracted.thoughts,
                model,
                email: account.email || 'Antigravity',
                rotated,
              };
            }
            lastError = 'Antigravity mengembalikan respons kosong.';
            break;
          } catch (err) {
            lastError = err instanceof Error ? err.message : String(err);
            break;
          }
        }
      }
    }
  }

  const finalErr = new Error(
    sawLimit
      ? 'Semua akun & model Antigravity sedang kena limit sementara. Otomatis alih ke fallback…'
      : lastError,
  ) as Error & { code?: string };
  if (sawLimit || skippedCooling > 0) {
    finalErr.code = 'ALL_ANTIGRAVITY_LIMITED';
  }
  throw finalErr;
}
