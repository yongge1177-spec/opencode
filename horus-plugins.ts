import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type PluginCatalogCategory =
  | 'Design & Editing'
  | 'Backend & DB'
  | 'Code & Git'
  | 'Auth & Pay'
  | 'Infra & Deploy'
  | 'API & Testing';

export interface PluginConfigField {
  key: string;
  label: string;
  placeholder: string;
  secret?: boolean;
}

export interface HorusCatalogPluginDef {
  id: string;
  name: string;
  category: PluginCatalogCategory;
  description: string;
  packages: string[];
  docsUrl: string;
  defaultEnabled: boolean;
  configFields: PluginConfigField[];
  guidance: string;
}

export const HORUS_PLUGINS_STATE_FILE = path.join(os.homedir(), '.config', 'opencode', 'horus-plugins.json');
export const HORUS_BACKEND_PLUGIN_FILE = path.join(
  os.homedir(),
  '.config',
  'opencode',
  'plugins',
  'horus-backend.ts',
);

export const HORUS_PLUGIN_CATALOG: HorusCatalogPluginDef[] = [
  {
    id: 'figma',
    name: 'Figma',
    category: 'Design & Editing',
    description: 'Akses file desain Figma, design tokens, komponen UI, ekspor SVG/PNG & inspeksi layer via Figma API.',
    packages: ['figma-api'],
    docsUrl: 'https://www.figma.com/developers/api',
    defaultEnabled: true,
    configFields: [
      { key: 'accessToken', label: 'Figma Personal Access Token (Opsional)', placeholder: 'figd_...', secret: true },
      { key: 'fileKey', label: 'Default File Key (Opsional)', placeholder: 'Contoh: aBcDeF123456' },
    ],
    guidance:
      'Gunakan Figma REST API (`https://api.figma.com/v1/files/:key`) via tool `backend_service_request` bila token dikonfigurasi, atau ubah spesifikasi desain, token warna, tipografi, dan komponen UI menjadi kode React + Tailwind yang presisi.',
  },
  {
    id: 'canva',
    name: 'Canva',
    category: 'Design & Editing',
    description: 'Desain grafis, template media sosial, brand kit, aset & autofill desain via Canva Connect API.',
    packages: ['@canva/design'],
    docsUrl: 'https://www.canva.dev/docs/connect/',
    defaultEnabled: true,
    configFields: [
      { key: 'accessToken', label: 'Canva Connect Access Token (Opsional)', placeholder: 'cnv_...', secret: true },
      { key: 'brandTemplateId', label: 'Brand Template ID (Opsional)', placeholder: 'DAG...' },
    ],
    guidance:
      'Gunakan Canva Connect API (`https://api.canva.com/rest/v1/...`) via `backend_service_request` bila token tersedia, atau bangun editor grafis berbasis kanvas (template, teks, layer, stiker, ekspor PNG/PDF).',
  },
  {
    id: 'capcut',
    name: 'CapCut',
    category: 'Design & Editing',
    description: 'Editor video multi-track & pemroses video nyata (potong klip, ubah rasio 9:16/16:9/1:1, filter warna, teks overlay, kecepatan, audio & ekspor MP4).',
    packages: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
    docsUrl: 'https://www.capcut.com',
    defaultEnabled: true,
    configFields: [],
    guidance:
      'Gunakan tool `capcut_video_edit` untuk langsung mengedit file video yang diunggah di workspace (inspect, trim, aspect_ratio 9:16/16:9/1:1/4:5, filter warna, speed, overlay_text, mute, extract_audio, concat) dan simpan hasilnya di `exports/`. Untuk aplikasi web, bangun UI editor timeline ala CapCut.',
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'Code & Git',
    description: 'Repositori, Pull Request, Issues, GitHub Actions & pencarian kode via API langsung.',
    packages: ['@octokit/rest'],
    docsUrl: 'https://docs.github.com/rest',
    defaultEnabled: true,
    configFields: [
      { key: 'token', label: 'Personal Access Token', placeholder: 'ghp_... atau github_pat_...', secret: true },
      { key: 'defaultOwner', label: 'Username / Org Default', placeholder: 'username-github' },
    ],
    guidance:
      'Gunakan tool `github_api` untuk memeriksa repo, file, issue, atau PR. Untuk proyek web, dukung GitHub OAuth / Actions workflow CI/CD.',
  },
  {
    id: 'supabase',
    name: 'Supabase',
    category: 'Backend & DB',
    description: 'Database Postgres, Auth, Row Level Security (RLS), Storage & Edge Functions.',
    packages: ['@supabase/supabase-js'],
    docsUrl: 'https://supabase.com/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'url', label: 'Project URL', placeholder: 'https://xxxxx.supabase.co' },
      { key: 'anonKey', label: 'Anon / Publishable Key', placeholder: 'eyJ... atau sb_publishable_...', secret: true },
      { key: 'serviceKey', label: 'Service Role Key (Opsional)', placeholder: 'sb_secret_...', secret: true },
    ],
    guidance:
      'Gunakan `@supabase/supabase-js` dan buat schema SQL + kebijakan RLS yang aman. Jika URL/Key tersedia, cek tabel/schema via `supabase_api`.',
  },
  {
    id: 'firebase',
    name: 'Firebase',
    category: 'Backend & DB',
    description: 'Cloud Firestore, Firebase Auth, Security Rules, Cloud Functions & Hosting.',
    packages: ['firebase', 'firebase-admin'],
    docsUrl: 'https://firebase.google.com/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'projectId', label: 'Project ID', placeholder: 'my-app-12345' },
      { key: 'apiKey', label: 'Web API Key', placeholder: 'AIzaSy...', secret: true },
    ],
    guidance:
      'Gunakan Firebase v10+ modular SDK (`firebase/app`, `firebase/auth`, `firebase/firestore`), sertakan `firestore.rules` yang ketat, dan gunakan `firebase_api` untuk cek Firestore REST bila projectId disetel.',
  },
  {
    id: 'postgresql',
    name: 'PostgreSQL',
    category: 'Backend & DB',
    description: 'Database relasional SQL, migrasi skema, indeks, trigger & query parameter aman.',
    packages: ['pg', 'postgres'],
    docsUrl: 'https://www.postgresql.org/docs/',
    defaultEnabled: true,
    configFields: [
      { key: 'connectionUrl', label: 'Connection String (Opsional)', placeholder: 'postgresql://user:pass@host:5432/db', secret: true },
    ],
    guidance:
      'Selalu gunakan parameterized query (anti SQL injection), foreign key yang jelas, indeks untuk kolom filter/sort, dan skema `.sql` terpisah.',
  },
  {
    id: 'prisma',
    name: 'Prisma ORM',
    category: 'Backend & DB',
    description: 'Skema database type-safe (`schema.prisma`), relasi, migrasi & Prisma Client.',
    packages: ['@prisma/client', 'prisma'],
    docsUrl: 'https://www.prisma.io/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'databaseUrl', label: 'DATABASE_URL (Opsional)', placeholder: 'postgresql://...', secret: true },
    ],
    guidance:
      'Susun `prisma/schema.prisma` secara bersih dengan relasi eksplisit, index, dan singleton PrismaClient untuk mencegah kehabisan koneksi.',
  },
  {
    id: 'drizzle',
    name: 'Drizzle ORM',
    category: 'Backend & DB',
    description: 'TypeScript SQL ORM super ringan untuk Postgres, SQLite, Turso & Edge runtime.',
    packages: ['drizzle-orm', 'drizzle-kit'],
    docsUrl: 'https://orm.drizzle.team/docs/overview',
    defaultEnabled: true,
    configFields: [],
    guidance:
      'Pisahkan skema tabel di `src/db/schema.ts` dan instance koneksi di `src/db/index.ts` dengan query builder Drizzle yang type-safe.',
  },
  {
    id: 'neon',
    name: 'Neon Postgres',
    category: 'Backend & DB',
    description: 'Serverless PostgreSQL dengan auto-scaling, branching database & HTTP driver.',
    packages: ['@neondatabase/serverless'],
    docsUrl: 'https://neon.tech/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'apiKey', label: 'Neon API Key (Opsional)', placeholder: 'napi_...', secret: true },
      { key: 'databaseUrl', label: 'Pooler URL (Opsional)', placeholder: 'postgresql://...@ep-...neon.tech/neondb', secret: true },
    ],
    guidance:
      'Gunakan `@neondatabase/serverless` dengan HTTP/WebSocket driver untuk serverless & edge endpoint, serta tool `backend_service_request` jika API key tersedia.',
  },
  {
    id: 'turso',
    name: 'Turso libSQL',
    category: 'Backend & DB',
    description: 'Edge SQLite ultra-cepat berbasis libSQL untuk aplikasi full-stack modern.',
    packages: ['@libsql/client'],
    docsUrl: 'https://docs.turso.tech',
    defaultEnabled: true,
    configFields: [
      { key: 'url', label: 'Database URL', placeholder: 'libsql://db-org.turso.io' },
      { key: 'authToken', label: 'Auth Token', placeholder: 'eyJ...', secret: true },
    ],
    guidance:
      'Gunakan `@libsql/client` dengan prepared statements dan dukung embedded/HTTP edge database.',
  },
  {
    id: 'mongodb',
    name: 'MongoDB',
    category: 'Backend & DB',
    description: 'Database dokumen NoSQL, Mongoose ODM, aggregation pipeline & Atlas.',
    packages: ['mongodb', 'mongoose'],
    docsUrl: 'https://www.mongodb.com/docs/',
    defaultEnabled: true,
    configFields: [
      { key: 'uri', label: 'MongoDB URI (Opsional)', placeholder: 'mongodb+srv://...', secret: true },
    ],
    guidance:
      'Buat model/skema terpisah dengan validasi field, indeks unik, dan koneksi singleton aman di backend.',
  },
  {
    id: 'redis',
    name: 'Redis',
    category: 'Backend & DB',
    description: 'In-memory cache, session store, rate limiter, pub/sub & background job queue.',
    packages: ['ioredis', 'redis'],
    docsUrl: 'https://redis.io/docs/',
    defaultEnabled: true,
    configFields: [
      { key: 'url', label: 'Redis URL (Opsional)', placeholder: 'redis://default:pass@host:6379', secret: true },
    ],
    guidance:
      'Terapkan TTL yang jelas pada cache key, sliding-window rate limiting untuk API sensitif, dan pola queue yang andal.',
  },
  {
    id: 'upstash',
    name: 'Upstash',
    category: 'Backend & DB',
    description: 'Serverless REST Redis, Rate Limit SDK & QStash async background jobs.',
    packages: ['@upstash/redis', '@upstash/ratelimit', '@upstash/qstash'],
    docsUrl: 'https://upstash.com/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'restUrl', label: 'REST URL', placeholder: 'https://....upstash.io' },
      { key: 'restToken', label: 'REST Token', placeholder: 'AX...', secret: true },
    ],
    guidance:
      'Gunakan `@upstash/redis` over HTTP sehingga kompatibel dengan serverless/Edge tanpa koneksi TCP persisten.',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    category: 'Auth & Pay',
    description: 'Checkout pembayaran, langganan SaaS, invoice & verifikasi signature webhook.',
    packages: ['stripe'],
    docsUrl: 'https://docs.stripe.com/api',
    defaultEnabled: true,
    configFields: [
      { key: 'secretKey', label: 'Stripe Secret Key (Opsional)', placeholder: 'sk_test_... atau rk_test_...', secret: true },
    ],
    guidance:
      'Selalu simpan Stripe Secret Key di server-side (`process.env`), verifikasi webhook via `stripe.webhooks.constructEvent`, dan gunakan `backend_service_request` jika key disetel.',
  },
  {
    id: 'clerk',
    name: 'Clerk Auth',
    category: 'Auth & Pay',
    description: 'Autentikasi siap pakai, OAuth sosial, session JWT, organisasi & user webhook.',
    packages: ['@clerk/backend', '@clerk/clerk-react'],
    docsUrl: 'https://clerk.com/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'publishableKey', label: 'Publishable Key', placeholder: 'pk_test_...' },
      { key: 'secretKey', label: 'Secret Key (Opsional)', placeholder: 'sk_test_...', secret: true },
    ],
    guidance:
      'Validasi session token di server-side middleware memakai `@clerk/backend` dan sinkronkan profil user via webhook Svix.',
  },
  {
    id: 'resend',
    name: 'Resend',
    category: 'Auth & Pay',
    description: 'API pengiriman email transaksional, OTP & template React Email.',
    packages: ['resend', '@react-email/components'],
    docsUrl: 'https://resend.com/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'apiKey', label: 'Resend API Key (Opsional)', placeholder: 're_...', secret: true },
    ],
    guidance:
      'Kirim email hanya dari rute backend server-side menggunakan `resend` SDK dengan penanganan error dan idempotency key.',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    category: 'Infra & Deploy',
    description: 'Cloudflare Workers, D1 SQLite, R2 Object Storage, KV & Turnstile anti-bot.',
    packages: ['hono', 'wrangler'],
    docsUrl: 'https://developers.cloudflare.com',
    defaultEnabled: true,
    configFields: [
      { key: 'accountId', label: 'Account ID (Opsional)', placeholder: '32-char hex account id' },
      { key: 'apiToken', label: 'API Token (Opsional)', placeholder: 'Cloudflare API Token', secret: true },
    ],
    guidance:
      'Gunakan Hono + `wrangler.toml` untuk Cloudflare Workers/Pages, bindings D1/R2/KV yang jelas, dan Turnstile di form publik.',
  },
  {
    id: 'vercel',
    name: 'Vercel',
    category: 'Infra & Deploy',
    description: 'Serverless API routes, Edge Middleware, Vercel Blob & konfigurasi `vercel.json`.',
    packages: ['@vercel/blob', '@vercel/kv'],
    docsUrl: 'https://vercel.com/docs',
    defaultEnabled: true,
    configFields: [
      { key: 'token', label: 'Vercel Token (Opsional)', placeholder: 'Vercel Personal Token', secret: true },
    ],
    guidance:
      'Siapkan API routes bersih, konfigurasi rewrite/headers di `vercel.json`, dan env var template di `.env.example`.',
  },
  {
    id: 'railway',
    name: 'Railway',
    category: 'Infra & Deploy',
    description: 'Deploy backend Node/Python, worker, cron & managed Postgres/Redis.',
    packages: [],
    docsUrl: 'https://docs.railway.com',
    defaultEnabled: true,
    configFields: [
      { key: 'token', label: 'Railway API Token (Opsional)', placeholder: 'Railway Token', secret: true },
    ],
    guidance:
      'Sertakan healthcheck `/api/health`, listen pada `process.env.PORT || 3000` dengan host `0.0.0.0`, serta skrip `start` produksi.',
  },
  {
    id: 'docker',
    name: 'Docker',
    category: 'Infra & Deploy',
    description: 'Dockerfile multi-stage, `docker-compose.yml` (app + DB + Redis) & `.dockerignore`.',
    packages: [],
    docsUrl: 'https://docs.docker.com',
    defaultEnabled: true,
    configFields: [],
    guidance:
      'Buat Dockerfile multi-stage non-root yang ramping, `.dockerignore` rapi, dan `docker-compose.yml` dengan healthcheck service.',
  },
  {
    id: 'sentry',
    name: 'Sentry',
    category: 'API & Testing',
    description: 'Pemantauan error realtime, stack trace backend/frontend & performance tracing.',
    packages: ['@sentry/node', '@sentry/react'],
    docsUrl: 'https://docs.sentry.io',
    defaultEnabled: true,
    configFields: [
      { key: 'dsn', label: 'Sentry DSN (Opsional)', placeholder: 'https://...@sentry.io/...' },
      { key: 'authToken', label: 'Auth Token (Opsional)', placeholder: 'sntrys_...', secret: true },
    ],
    guidance:
      'Inisialisasi Sentry di entry backend dan error boundary React tanpa pernah mencatat data rahasia/password user.',
  },
  {
    id: 'graphql',
    name: 'GraphQL',
    category: 'API & Testing',
    description: 'Skema GraphQL, resolver modular, DataLoader anti N+1 & GraphQL Yoga/Apollo.',
    packages: ['graphql', 'graphql-yoga'],
    docsUrl: 'https://graphql.org/learn/',
    defaultEnabled: true,
    configFields: [],
    guidance:
      'Pisahkan `schema.graphql`, resolvers, context auth, dan DataLoader untuk mencegah masalah query N+1.',
  },
  {
    id: 'playwright',
    name: 'Playwright',
    category: 'API & Testing',
    description: 'Pengujian E2E browser otomatis, verifikasi tampilan HP/desktop & screenshot.',
    packages: ['@playwright/test', 'playwright'],
    docsUrl: 'https://playwright.dev/docs/intro',
    defaultEnabled: true,
    configFields: [],
    guidance:
      'Tulis skrip test E2E di `tests/` untuk mengecek render UI, klik tombol, error konsol, dan responsivitas layar HP & desktop.',
  },
];

export interface PersistedPluginsState {
  enabledIds: string[];
  configs: Record<string, Record<string, string>>;
}

export interface CatalogPluginView {
  id: string;
  name: string;
  category: PluginCatalogCategory;
  description: string;
  packages: string[];
  docsUrl: string;
  enabled: boolean;
  configured: boolean;
  oauthSupported: boolean;
  oauthConnected: boolean;
  oauthAccount: string;
  configFields: Array<
    PluginConfigField & {
      hasValue: boolean;
      maskedValue: string;
      value: string;
    }
  >;
}

export const OAUTH_SUPPORTED_PLUGIN_IDS = new Set(['figma', 'canva', 'github']);

function maskSecret(val: string): string {
  const s = val.trim();
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function readHorusPluginsState(): PersistedPluginsState {
  const validIds = new Set(HORUS_PLUGIN_CATALOG.map((p) => p.id));
  const defaultEnabled = HORUS_PLUGIN_CATALOG.filter((p) => p.defaultEnabled).map((p) => p.id);

  if (!fs.existsSync(HORUS_PLUGINS_STATE_FILE)) {
    const initial: PersistedPluginsState = {
      enabledIds: defaultEnabled,
      configs: {},
    };
    writeHorusPluginsState(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(HORUS_PLUGINS_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedPluginsState>;
    const enabledIds = Array.isArray(parsed.enabledIds)
      ? parsed.enabledIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
      : defaultEnabled;
    const configs: Record<string, Record<string, string>> = {};
    if (parsed.configs && typeof parsed.configs === 'object') {
      for (const [pluginId, fields] of Object.entries(parsed.configs)) {
        if (!validIds.has(pluginId) || !fields || typeof fields !== 'object') continue;
        const cleanFields: Record<string, string> = {};
        for (const [k, v] of Object.entries(fields)) {
          if (typeof v === 'string' && v.trim()) {
            cleanFields[k] = v.trim();
          }
        }
        configs[pluginId] = cleanFields;
      }
    }
    return { enabledIds: Array.from(new Set(enabledIds)), configs };
  } catch {
    return { enabledIds: defaultEnabled, configs: {} };
  }
}

export function writeHorusPluginsState(state: PersistedPluginsState): void {
  fs.mkdirSync(path.dirname(HORUS_PLUGINS_STATE_FILE), { recursive: true });
  fs.writeFileSync(HORUS_PLUGINS_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

export function listHorusCatalogPlugins(): CatalogPluginView[] {
  const state = readHorusPluginsState();
  const enabledSet = new Set(state.enabledIds);

  return HORUS_PLUGIN_CATALOG.map((def) => {
    const saved = state.configs[def.id] || {};
    const fields = def.configFields.map((f) => {
      const raw = saved[f.key] || '';
      const hasValue = Boolean(raw);
      return {
        ...f,
        hasValue,
        maskedValue: f.secret ? maskSecret(raw) : raw,
        value: f.secret ? '' : raw,
      };
    });
    const configured = fields.some((f) => f.hasValue);
    const oauthSupported = OAUTH_SUPPORTED_PLUGIN_IDS.has(def.id);
    const oauthAccount = (saved.oauthAccount || '').trim();
    const oauthConnected = oauthSupported && Boolean(saved.oauthConnected === 'true' || oauthAccount);

    return {
      id: def.id,
      name: def.name,
      category: def.category,
      description: def.description,
      packages: def.packages,
      docsUrl: def.docsUrl,
      enabled: enabledSet.has(def.id),
      configured,
      oauthSupported,
      oauthConnected,
      oauthAccount,
      configFields: fields,
    };
  });
}

export function setHorusCatalogPluginState(params: {
  id: string;
  enabled?: boolean;
  config?: Record<string, string>;
}): CatalogPluginView | null {
  const def = HORUS_PLUGIN_CATALOG.find((p) => p.id === params.id);
  if (!def) return null;

  const state = readHorusPluginsState();
  const nextSet = new Set(state.enabledIds);
  if (params.enabled === true) {
    nextSet.add(def.id);
  } else if (params.enabled === false) {
    nextSet.delete(def.id);
  }

  if (params.config && typeof params.config === 'object') {
    const prevFields = { ...(state.configs[def.id] || {}) };
    const allowedFieldMap = new Map(def.configFields.map((f) => [f.key, f]));
    for (const [key, rawVal] of Object.entries(params.config)) {
      const fieldDef = allowedFieldMap.get(key);
      if (!fieldDef || typeof rawVal !== 'string') continue;
      const trimmed = rawVal.trim();
      if (!trimmed) {
        if (!fieldDef.secret) {
          delete prevFields[key];
        }
        continue;
      }
      if (trimmed.includes('••••')) continue;
      prevFields[key] = trimmed;
    }
    state.configs[def.id] = prevFields;
  }

  state.enabledIds = Array.from(nextSet);
  writeHorusPluginsState(state);
  return listHorusCatalogPlugins().find((p) => p.id === def.id) || null;
}

export function savePluginOAuthCredentials(params: {
  id: string;
  tokenField: string;
  accessToken: string;
  refreshToken?: string;
  accountLabel?: string;
}): CatalogPluginView | null {
  const def = HORUS_PLUGIN_CATALOG.find((p) => p.id === params.id);
  if (!def) return null;

  const state = readHorusPluginsState();
  const nextSet = new Set(state.enabledIds);
  nextSet.add(def.id);

  const prevFields = { ...(state.configs[def.id] || {}) };
  prevFields[params.tokenField] = params.accessToken.trim();
  if (params.refreshToken) {
    prevFields.oauthRefreshToken = params.refreshToken.trim();
  }
  prevFields.oauthConnected = 'true';
  prevFields.oauthAccount = (params.accountLabel || `${def.name} Account`).trim();

  state.configs[def.id] = prevFields;
  state.enabledIds = Array.from(nextSet);
  writeHorusPluginsState(state);
  return listHorusCatalogPlugins().find((p) => p.id === def.id) || null;
}

export function clearPluginOAuthCredentials(id: string, tokenField: string): CatalogPluginView | null {
  const def = HORUS_PLUGIN_CATALOG.find((p) => p.id === id);
  if (!def) return null;

  const state = readHorusPluginsState();
  const prevFields = { ...(state.configs[def.id] || {}) };
  delete prevFields[tokenField];
  delete prevFields.oauthRefreshToken;
  delete prevFields.oauthConnected;
  delete prevFields.oauthAccount;

  state.configs[def.id] = prevFields;
  writeHorusPluginsState(state);
  return listHorusCatalogPlugins().find((p) => p.id === def.id) || null;
}

export function ensureHorusBackendPlugin(): void {
  readHorusPluginsState();
  fs.mkdirSync(path.dirname(HORUS_BACKEND_PLUGIN_FILE), { recursive: true });

  const catalogMeta = JSON.stringify(
    HORUS_PLUGIN_CATALOG.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      packages: p.packages,
      docsUrl: p.docsUrl,
      guidance: p.guidance,
    })),
    null,
    2,
  );

  const pluginSource = `import type { Plugin } from "@opencode-ai/plugin";
import { tool } from "@opencode-ai/plugin";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const STATE_FILE = path.join(os.homedir(), ".config", "opencode", "horus-plugins.json");

const CATALOG = ${catalogMeta};

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    }
  } catch {
    // ignore
  }
  return { enabledIds: CATALOG.map((c) => c.id), configs: {} };
}

const ALLOWED_SERVICE_HOSTS = {
  figma: ["api.figma.com"],
  canva: ["api.canva.com"],
  github: ["api.github.com"],
  supabase: [],
  firebase: ["firestore.googleapis.com", "identitytoolkit.googleapis.com"],
  stripe: ["api.stripe.com"],
  vercel: ["api.vercel.com"],
  cloudflare: ["api.cloudflare.com"],
  resend: ["api.resend.com"],
  neon: ["console.neon.tech"],
  sentry: ["sentry.io"],
  upstash: [],
  clerk: ["api.clerk.com"],
  railway: ["backboard.railway.com"],
};

export default (async () => {
  return {
    tool: {
      backend_plugins_list: tool({
        description:
          "Inspect all active Horus backend/cloud plugins (GitHub, Supabase, Firebase, PostgreSQL, Prisma, Stripe, Cloudflare, Vercel, Redis, etc.), installed npm recommendations, and whether credentials/project URLs are configured.",
        args: {
          pluginId: tool.schema.string().optional().describe("Optional filter for a specific plugin id like 'supabase' or 'firebase'"),
        },
        async execute(args) {
          const state = loadState();
          const enabled = new Set(Array.isArray(state.enabledIds) ? state.enabledIds : []);
          const configs = state.configs || {};
          const list = CATALOG
            .filter((item) => !args.pluginId || item.id === args.pluginId.toLowerCase())
            .map((item) => {
              const cfg = configs[item.id] || {};
              const configuredKeys = Object.keys(cfg).filter((k) => Boolean(cfg[k]));
              return {
                id: item.id,
                name: item.name,
                category: item.category,
                active: enabled.has(item.id),
                packages: item.packages,
                docsUrl: item.docsUrl,
                guidance: item.guidance,
                configuredFields: configuredKeys,
                projectUrl: cfg.url || cfg.restUrl || undefined,
                projectId: cfg.projectId || cfg.accountId || cfg.fileKey || cfg.brandTemplateId || undefined,
                defaultOwner: cfg.defaultOwner || undefined,
              };
            });
          return JSON.stringify({ activeCount: list.filter((x) => x.active).length, plugins: list }, null, 2);
        },
      }),

      github_api: tool({
        description:
          "Call the live GitHub REST API (repositories, branches, file contents, issues, PRs, code search). Automatically uses the saved GitHub token from Horus Plugins if configured.",
        args: {
          endpoint: tool.schema.string().describe("GitHub API path, e.g. '/repos/vercel/next.js' or '/search/repositories?q=svelte'"),
          method: tool.schema.enum(["GET", "POST", "PATCH"]).optional().describe("HTTP method (default GET)"),
          bodyJson: tool.schema.string().optional().describe("Optional JSON body string for POST/PATCH"),
        },
        async execute(args) {
          const state = loadState();
          const cfg = (state.configs && state.configs.github) || {};
          const cleanPath = args.endpoint.startsWith("/") ? args.endpoint : "/" + args.endpoint;
          const url = "https://api.github.com" + cleanPath;
          const headers = {
            "User-Agent": "HorusAgent/1.0",
            Accept: "application/vnd.github+json",
          };
          if (cfg.token) {
            headers["Authorization"] = "Bearer " + cfg.token;
          }
          if (args.bodyJson) {
            headers["Content-Type"] = "application/json";
          }
          const res = await fetch(url, {
            method: args.method || "GET",
            headers,
            body: args.bodyJson || undefined,
            signal: AbortSignal.timeout(15000),
          });
          const text = await res.text();
          return "HTTP " + res.status + "\\n" + text.slice(0, 14000);
        },
      }),

      supabase_api: tool({
        description:
          "Inspect or query a configured Supabase project via its REST API (e.g. '/rest/v1/' OpenAPI schema or '/rest/v1/todos?select=*&limit=10'). Uses Project URL and Key saved in Horus Plugins unless explicitly overridden.",
        args: {
          path: tool.schema.string().describe("Supabase REST path starting with /rest/v1/ or /auth/v1/health"),
          method: tool.schema.enum(["GET", "POST", "PATCH"]).optional().describe("HTTP method (default GET)"),
          bodyJson: tool.schema.string().optional().describe("Optional JSON payload"),
          projectUrl: tool.schema.string().optional().describe("Optional override Supabase project URL"),
        },
        async execute(args) {
          const state = loadState();
          const cfg = (state.configs && state.configs.supabase) || {};
          const baseUrl = (args.projectUrl || cfg.url || "").trim().replace(/\\/+$/, "");
          const key = (cfg.serviceKey || cfg.anonKey || "").trim();
          if (!baseUrl) {
            return "Supabase Project URL belum dikonfigurasi. User dapat mengisinya di menu + -> Plugin -> Supabase -> Config, atau buatkan kode Supabase client + SQL migration secara lokal.";
          }
          const parsed = new URL(baseUrl);
          if (parsed.protocol !== "https:") {
            throw new Error("Supabase URL must use https://");
          }
          const targetPath = args.path.startsWith("/") ? args.path : "/" + args.path;
          const headers = { Accept: "application/json" };
          if (key) {
            headers["apikey"] = key;
            headers["Authorization"] = "Bearer " + key;
          }
          if (args.bodyJson) {
            headers["Content-Type"] = "application/json";
          }
          const res = await fetch(baseUrl + targetPath, {
            method: args.method || "GET",
            headers,
            body: args.bodyJson || undefined,
            signal: AbortSignal.timeout(15000),
          });
          const text = await res.text();
          return "HTTP " + res.status + "\\n" + text.slice(0, 14000);
        },
      }),

      firebase_api: tool({
        description:
          "Inspect Firestore REST documents/collections for a configured Firebase project (or verify Firebase configuration saved in Horus Plugins).",
        args: {
          collectionPath: tool.schema.string().describe("Firestore document/collection path under documents/, e.g. 'posts' or 'users/demo'"),
          projectId: tool.schema.string().optional().describe("Optional override Firebase Project ID"),
        },
        async execute(args) {
          const state = loadState();
          const cfg = (state.configs && state.configs.firebase) || {};
          const pid = (args.projectId || cfg.projectId || "").trim();
          if (!pid) {
            return "Firebase Project ID belum dikonfigurasi di Plugin -> Firebase -> Config. Buatkan implementasi modular Firebase + firestore.rules terlebih dahulu dan instruksikan user memasukkan Project ID jika ingin koneksi live.";
          }
          const cleanDoc = args.collectionPath.replace(/^\\/+/, "");
          const url = new URL("https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(pid) + "/databases/(default)/documents/" + cleanDoc);
          if (cfg.apiKey) {
            url.searchParams.set("key", cfg.apiKey);
          }
          const res = await fetch(url.toString(), { signal: AbortSignal.timeout(15000) });
          const text = await res.text();
          return "HTTP " + res.status + "\\n" + text.slice(0, 14000);
        },
      }),

      backend_service_request: tool({
        description:
          "Make an authenticated HTTPS request to an active plugin's official API (Figma, Canva, Stripe, Vercel, Cloudflare, Resend, Neon, Sentry, Clerk, Railway, or configured Upstash REST URL) using credentials saved safely in Horus Plugins.",
        args: {
          pluginId: tool.schema.enum(["figma", "canva", "stripe", "vercel", "cloudflare", "resend", "neon", "sentry", "clerk", "railway", "upstash"]).describe("Backend or design plugin id"),
          url: tool.schema.string().describe("Full official HTTPS API URL for that service"),
          method: tool.schema.enum(["GET", "POST"]).optional().describe("HTTP method (default GET)"),
          bodyJson: tool.schema.string().optional().describe("Optional JSON body"),
        },
        async execute(args) {
          const state = loadState();
          const cfg = (state.configs && state.configs[args.pluginId]) || {};
          const parsed = new URL(args.url);
          if (parsed.protocol !== "https:") {
            throw new Error("Only https:// URLs are allowed");
          }
          const allowed = ALLOWED_SERVICE_HOSTS[args.pluginId] || [];
          if (args.pluginId === "upstash") {
            const savedHost = cfg.restUrl ? new URL(cfg.restUrl).hostname : "";
            if (!savedHost || parsed.hostname !== savedHost) {
              throw new Error("Upstash host must match configured restUrl.");
            }
          } else if (!allowed.some((h) => parsed.hostname === h || parsed.hostname.endsWith("." + h))) {
            throw new Error("Hostname " + parsed.hostname + " is not allowed for plugin " + args.pluginId);
          }

          const token = cfg.accessToken || cfg.secretKey || cfg.apiKey || cfg.apiToken || cfg.token || cfg.authToken || cfg.restToken || "";
          if (!token) {
            return "Credential untuk plugin " + args.pluginId + " belum diisi di menu + -> Plugin -> Config. Tetap bisa membuatkan kode integrasi SDK yang lengkap dengan .env.example.";
          }

          const headers = {
            Accept: "application/json",
          };
          if (args.pluginId === "figma" && token.startsWith("figd_")) {
            headers["X-Figma-Token"] = token;
          } else {
            headers["Authorization"] = "Bearer " + token;
          }
          if (args.bodyJson) {
            headers["Content-Type"] = "application/json";
          }
          const res = await fetch(parsed.toString(), {
            method: args.method || "GET",
            headers,
            body: args.bodyJson || undefined,
            signal: AbortSignal.timeout(15000),
          });
          const text = await res.text();
          return "HTTP " + res.status + "\\n" + text.slice(0, 14000);
        },
      }),

      capcut_video_edit: tool({
        description:
          "Edit real video/audio files inside the workspace using FFmpeg (CapCut plugin): inspect metadata, trim clip, change aspect ratio (9:16, 16:9, 1:1, 4:5), apply color filter, adjust playback speed, overlay text caption, mute, extract audio MP3, or concatenate clips.",
        args: {
          action: tool.schema
            .enum(["inspect", "trim", "aspect_ratio", "filter", "speed", "overlay_text", "mute", "extract_audio", "concat"])
            .describe("Video editing action to perform"),
          inputPath: tool.schema.string().describe("Relative workspace path to input media (e.g. 'uploads/video.mp4')"),
          concatPaths: tool.schema.array(tool.schema.string()).optional().describe("Additional relative video paths for 'concat'"),
          outputName: tool.schema.string().optional().describe("Optional output filename inside 'exports/' (without path traversal)"),
          startSec: tool.schema.number().optional().describe("Start time in seconds for 'trim'"),
          durationSec: tool.schema.number().optional().describe("Clip duration in seconds for 'trim'"),
          aspectRatio: tool.schema.enum(["9:16", "16:9", "1:1", "4:5"]).optional().describe("Target ratio for 'aspect_ratio'"),
          filterPreset: tool.schema
            .enum(["grayscale", "vibrant", "warm", "cool", "cinematic", "vintage", "blur"])
            .optional()
            .describe("Color filter preset for 'filter'"),
          speedFactor: tool.schema.number().optional().describe("Playback speed multiplier (0.5 to 4.0) for 'speed'"),
          overlayText: tool.schema.string().optional().describe("Caption text for 'overlay_text'"),
          textPosition: tool.schema.enum(["top", "center", "bottom"]).optional().describe("Text vertical position"),
        },
        async execute(args, context) {
          const baseDir = path.resolve((context && (context.directory || context.worktree)) || process.cwd());
          const resolveSafe = (rel) => {
            const cleaned = String(rel || "").replace(/^\\/+/, "");
            const abs = path.resolve(baseDir, cleaned);
            if (abs !== baseDir && !abs.startsWith(baseDir + path.sep)) {
              throw new Error("Path outside workspace is not allowed: " + rel);
            }
            return abs;
          };

          const inputAbs = resolveSafe(args.inputPath);
          if (!fs.existsSync(inputAbs)) {
            throw new Error("Input file not found: " + args.inputPath);
          }

          if (args.action === "inspect") {
            const { stdout } = await execFileAsync(
              "ffprobe",
              ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", inputAbs],
              { timeout: 30000, maxBuffer: 2 * 1024 * 1024 },
            );
            return stdout.slice(0, 14000);
          }

          const exportsDir = path.resolve(baseDir, "exports");
          fs.mkdirSync(exportsDir, { recursive: true });
          const defaultExt = args.action === "extract_audio" ? ".mp3" : ".mp4";
          const rawOutName = path.basename(String(args.outputName || ("capcut-" + args.action + "-" + Date.now() + defaultExt))).replace(/[^a-zA-Z0-9._-]/g, "_");
          const safeOutName = rawOutName.includes(".") ? rawOutName : rawOutName + defaultExt;
          const outputAbs = resolveSafe("exports/" + safeOutName);

          const ffArgs = ["-y"];
          let tempTextFile = null;

          try {
            if (args.action === "trim") {
              const start = Math.max(0, Number(args.startSec || 0));
              ffArgs.push("-ss", String(start), "-i", inputAbs);
              if (args.durationSec && Number(args.durationSec) > 0) {
                ffArgs.push("-t", String(Number(args.durationSec)));
              }
              ffArgs.push("-c:v", "libx264", "-preset", "fast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", outputAbs);
            } else if (args.action === "aspect_ratio") {
              const dims = {
                "9:16": [1080, 1920],
                "16:9": [1920, 1080],
                "1:1": [1080, 1080],
                "4:5": [1080, 1350],
              }[args.aspectRatio || "9:16"];
              const vf = "scale=" + dims[0] + ":" + dims[1] + ":force_original_aspect_ratio=decrease,pad=" + dims[0] + ":" + dims[1] + ":(ow-iw)/2:(oh-ih)/2:black,setsar=1";
              ffArgs.push("-i", inputAbs, "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", outputAbs);
            } else if (args.action === "filter") {
              const preset = args.filterPreset || "vibrant";
              const vfMap = {
                grayscale: "hue=s=0",
                vibrant: "eq=saturation=1.45:contrast=1.08",
                warm: "colorbalance=rs=0.12:gs=0.04:bs=-0.10",
                cool: "colorbalance=rs=-0.10:gs=0.02:bs=0.14",
                cinematic: "eq=contrast=1.18:saturation=0.92,colorbalance=rs=-0.04:bs=0.06",
                vintage: "curves=vintage,eq=contrast=0.95",
                blur: "boxblur=6:1",
              };
              ffArgs.push("-i", inputAbs, "-vf", vfMap[preset], "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-c:a", "copy", "-movflags", "+faststart", outputAbs);
            } else if (args.action === "speed") {
              const spd = Math.min(4, Math.max(0.5, Number(args.speedFactor || 1.5)));
              const pts = (1 / spd).toFixed(4);
              const atempoFilter = spd <= 2 ? "atempo=" + spd.toFixed(2) : "atempo=2.0,atempo=" + (spd / 2).toFixed(2);
              ffArgs.push("-i", inputAbs, "-filter_complex", "[0:v]setpts=" + pts + "*PTS[v];[0:a]" + atempoFilter + "[a]", "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "fast", "-c:a", "aac", "-movflags", "+faststart", outputAbs);
            } else if (args.action === "overlay_text") {
              const caption = String(args.overlayText || "").trim() || "CapCut Edit";
              tempTextFile = path.join(exportsDir, ".caption_" + Date.now() + ".txt");
              fs.writeFileSync(tempTextFile, caption, "utf8");
              const yExpr = args.textPosition === "top" ? "h*0.12" : args.textPosition === "center" ? "(h-text_h)/2" : "h*0.82";
              const escapedFile = tempTextFile.replace(/\\\\/g, "/").replace(/:/g, "\\\\:");
              const vf = "drawtext=textfile='" + escapedFile + "':fontcolor=white:fontsize=44:borderw=3:bordercolor=black:x=(w-text_w)/2:y=" + yExpr;
              ffArgs.push("-i", inputAbs, "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-c:a", "copy", "-movflags", "+faststart", outputAbs);
            } else if (args.action === "mute") {
              ffArgs.push("-i", inputAbs, "-c:v", "copy", "-an", "-movflags", "+faststart", outputAbs);
            } else if (args.action === "extract_audio") {
              ffArgs.push("-i", inputAbs, "-vn", "-c:a", "libmp3lame", "-q:a", "2", outputAbs);
            } else if (args.action === "concat") {
              const extraPaths = Array.isArray(args.concatPaths) ? args.concatPaths.map(resolveSafe) : [];
              const allClips = [inputAbs, ...extraPaths].filter((p) => fs.existsSync(p));
              if (allClips.length < 2) {
                throw new Error("Provide at least 2 existing clips (inputPath + concatPaths) for concat.");
              }
              tempTextFile = path.join(exportsDir, ".concat_" + Date.now() + ".txt");
              fs.writeFileSync(tempTextFile, allClips.map((p) => "file '" + p.replace(/'/g, "'\\\\''") + "'").join("\\n"), "utf8");
              ffArgs.push("-f", "concat", "-safe", "0", "-i", tempTextFile, "-c", "copy", "-movflags", "+faststart", outputAbs);
            }

            await execFileAsync("ffmpeg", ffArgs, { timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
            const stat = fs.statSync(outputAbs);
            return JSON.stringify({
              ok: true,
              action: args.action,
              outputPath: "exports/" + safeOutName,
              sizeBytes: stat.size,
            }, null, 2);
          } finally {
            if (tempTextFile && fs.existsSync(tempTextFile)) {
              try { fs.unlinkSync(tempTextFile); } catch {}
            }
          }
        },
      }),
    },
  };
}) satisfies Plugin;
`;

  if (!fs.existsSync(HORUS_BACKEND_PLUGIN_FILE) || fs.readFileSync(HORUS_BACKEND_PLUGIN_FILE, 'utf8') !== pluginSource) {
    fs.writeFileSync(HORUS_BACKEND_PLUGIN_FILE, pluginSource, 'utf8');
  }
}
