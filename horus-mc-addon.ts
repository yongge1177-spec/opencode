import crypto from 'node:crypto';

export type McAddonCategory = 'random' | 'mod' | 'resourcepack' | 'shader' | 'datapack';

export interface McAddonItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  edition: 'Java Edition' | 'Bedrock Edition';
  kindLabel: string;
  projectType: string;
  mcVersions: string;
  fileName: string;
  fileSizeBytes: number;
  sizeLabel: string;
  downloadUrl: string;
  directUrl: string;
  projectUrl: string;
  imageUrl: string | null;
  imageData?: { dataBase64: string; mimeType: string; name?: string };
  linkSource: 'mediafire' | 'modrinth' | 'channel';
  sourceChannel?: string;
  author: string;
  downloads: number;
}

export interface McAddonJobItemResult {
  id: string;
  title: string;
  edition: string;
  sizeLabel: string;
  mcVersions: string;
  linkSource: 'mediafire' | 'modrinth' | 'channel';
  downloadUrl: string;
  ok: boolean;
  error?: string;
  sentAt: string;
}

export interface McAddonJobState {
  running: boolean;
  stopRequested: boolean;
  total: number;
  processed: number;
  sent: number;
  failed: number;
  currentTitle: string;
  currentStage: string;
  credit: string;
  category: McAddonCategory;
  targetJids: string[];
  delaySec: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  mediafireConfigured: boolean;
  results: McAddonJobItemResult[];
}

export type ChannelPosterFn = (input: {
  jids: string[];
  message?: string;
  image?: { dataBase64?: string; mimeType?: string; name?: string };
}) => Promise<{ results: Array<{ jid: string; name: string; ok: boolean; error?: string }> }>;

const ALLOWED_MODRINTH_API = 'api.modrinth.com';
const ALLOWED_MODRINTH_CDN = 'cdn.modrinth.com';
const ALLOWED_MEDIAFIRE_HOST = 'www.mediafire.com';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_ADDON_UPLOAD_BYTES = 25 * 1024 * 1024;
const USER_AGENT = 'HorusXeiiAddonShare/1.0 (https://modrinth.com)';

const RANDOM_KEYWORDS = [
  'magic',
  'weapon',
  'armor',
  'sword',
  'mob',
  'dungeon',
  'biome',
  'furniture',
  'food',
  'tech',
  'space',
  'dragon',
  'shader',
  'pack',
  'tool',
  'world',
  'nether',
  'end',
  'animal',
  'boss',
  'craft',
  'adventure',
  'structure',
  'survival',
  'realistic',
  'minimal',
  'medieval',
  'fantasy',
  'utility',
  'map',
];

function assertAllowedHttpsUrl(rawUrl: string, allowedHosts: string[]): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Hanya tautan HTTPS yang diizinkan.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.includes(host)) {
    throw new Error(`Host tidak diizinkan: ${host}`);
  }
  return parsed;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Tidak diketahui';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function sanitizeCaptionField(value: string, maxLen: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function sanitizeCredit(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.replace(/[\r\n]+/g, ' ').trim() : '';
  return cleaned ? cleaned.slice(0, 60) : 'xeii.addon';
}

export function normalizeCategory(raw: unknown): McAddonCategory {
  if (raw === 'mod' || raw === 'resourcepack' || raw === 'shader' || raw === 'datapack') {
    return raw;
  }
  return 'random';
}

function getKindLabel(projectType: string): string {
  switch (projectType) {
    case 'mod':
      return 'Mod';
    case 'resourcepack':
      return 'Resource Pack';
    case 'shader':
      return 'Shader';
    case 'datapack':
      return 'Data Pack';
    default:
      return 'Addon';
  }
}

export function formatAddonCaption(addon: McAddonItem, rawCredit: string): string {
  const credit = sanitizeCredit(rawCredit);
  const title = sanitizeCaptionField(addon.title, 90);
  const desc = sanitizeCaptionField(addon.description, 220) || 'Addon seru untuk menambah pengalaman bermain Minecraft.';
  const versions = sanitizeCaptionField(addon.mcVersions, 60) || 'Multi-versi';
  const size = sanitizeCaptionField(addon.sizeLabel, 30);
  const linkLabel =
    addon.linkSource === 'mediafire'
      ? 'MediaFire'
      : addon.linkSource === 'modrinth'
        ? 'Download Langsung'
        : 'Download';

  return [
    `*${title}*`,
    '━━━━━━━━━━━━━━━━━━',
    `${desc}`,
    '',
    '*Info Addon:*',
    `• Jenis: ${addon.edition} (${addon.kindLabel})`,
    `• Versi MC: ${versions}`,
    `• Ukuran: ${size}`,
    `• Kredit: ${credit}`,
    '',
    `*Link ${linkLabel}:*`,
    addon.downloadUrl,
    '━━━━━━━━━━━━━━━━━━',
    `Kredit: ${credit}`,
  ].join('\n');
}

function isSafeHttpsExternal(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.includes(':')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function stripDecor(raw: string): string {
  return raw
    .replace(/[*_~`]+/g, '')
    .replace(/[━═─—–\-_=|]{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseChannelPostToAddon(
  post: {
    id: string;
    text: string;
    timestamp: number;
    imageBase64?: string;
    imageMimeType?: string;
  },
  sourceChannelName: string,
): McAddonItem | null {
  const rawText = (post.text || '').trim();
  if (!rawText && !post.imageBase64) return null;

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Extract download URL (prefer known file hosts first)
  const urlMatches = rawText.match(/https:\/\/[^\s<>()"'`]+/gi) || [];
  const cleanedUrls = urlMatches
    .map((u) => u.replace(/[.,;:!?)\]]+$/, ''))
    .filter((u) => isSafeHttpsExternal(u) && !/whatsapp\.com\/channel\//i.test(u));

  const preferredHostRe =
    /(mediafire\.com|modrinth\.com|curseforge\.com|mcpedl\.com|drive\.google\.com|mega\.nz|sfile\.mobi|pixeldrain\.com|gofile\.io|dropbox\.com|linkvertise\.com|lootdest\.org|loot-link\.com|work\.ink|direct-link\.net)/i;
  const downloadUrl = cleanedUrls.find((u) => preferredHostRe.test(u)) || cleanedUrls[0] || '';
  if (!downloadUrl) return null;

  const linkSource: 'mediafire' | 'modrinth' | 'channel' = /mediafire\.com/i.test(downloadUrl)
    ? 'mediafire'
    : /modrinth\.com/i.test(downloadUrl)
      ? 'modrinth'
      : 'channel';

  // Detect title (first meaningful non-URL, non-separator, non-label line)
  let title = '';
  let titleIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const cleaned = stripDecor(lines[i]);
    if (!cleaned || /^https?:\/\//i.test(cleaned)) continue;
    if (/^(kredit|credit|link|download|versi|version|ukuran|size|jenis|type|info)\s*:/i.test(cleaned)) continue;
    if (cleaned.length >= 2) {
      title = cleaned.slice(0, 90);
      titleIdx = i;
      break;
    }
  }
  if (!title) title = 'Minecraft Addon';

  // Detect edition
  const lower = rawText.toLowerCase();
  const isJava = /\b(java edition|java|fabric|forge|neoforge|quilt|\.jar)\b/i.test(lower);
  const isBedrock = /\b(bedrock edition|bedrock|mcpe|mcbe|pocket edition|\.mcaddon|\.mcpack|\.mcworld|addon)\b/i.test(
    lower,
  );
  const edition: 'Java Edition' | 'Bedrock Edition' = isJava && !isBedrock ? 'Java Edition' : 'Bedrock Edition';

  let kindLabel = edition === 'Java Edition' ? 'Mod' : 'Addon';
  if (/shader/i.test(lower)) kindLabel = 'Shader';
  else if (/resource\s*pack|texture\s*pack/i.test(lower)) kindLabel = 'Texture Pack';
  else if (/data\s*pack/i.test(lower)) kindLabel = 'Data Pack';
  else if (/\bmap\b|world|\.mcworld/i.test(lower)) kindLabel = 'Map';
  else if (/\bmod\b/i.test(lower) && edition === 'Java Edition') kindLabel = 'Mod';

  // Detect Minecraft version
  const verMatch = rawText.match(/1\.\d{1,2}(?:\.\d{1,2})?(?:\s*[-–~]\s*1\.\d{1,2}(?:\.\d{1,2})?)?/);
  const mcVersions = verMatch ? verMatch[0].replace(/\s+/g, ' ').trim() : 'Terbaru';

  // Detect file size
  const sizeMatch = rawText.match(/\b(\d{1,4}(?:[.,]\d{1,2})?\s*(?:KB|MB|GB))\b/i);
  const sizeLabel = sizeMatch ? sizeMatch[1].toUpperCase().replace(/\s+/, ' ') : 'Tidak diketahui';

  // Extract short description from remaining descriptive lines (skip URLs, credits, metadata labels)
  const descParts: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (i === titleIdx) continue;
    const rawLine = lines[i];
    if (/https?:\/\//i.test(rawLine)) continue;
    const cleaned = stripDecor(rawLine);
    if (!cleaned || cleaned.length < 6) continue;
    if (/^[•\-*]\s*(jenis|versi|ukuran|kredit|credit|size|version|support|type|author|pembuat)\b/i.test(rawLine)) {
      continue;
    }
    if (/^(kredit|credit|link|download|versi|version|ukuran|size|jenis|type|info addon|support|by|cr)\s*[:\-]?/i.test(cleaned)) {
      continue;
    }
    descParts.push(cleaned);
    if (descParts.join(' ').length >= 190) break;
  }
  const description =
    sanitizeCaptionField(descParts.join(' '), 220) || 'Addon seru pilihan untuk menambah pengalaman bermain Minecraft.';

  const safeImageMime =
    post.imageMimeType && ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(post.imageMimeType)
      ? post.imageMimeType
      : 'image/jpeg';

  return {
    id: `ch-${post.id}`,
    slug: post.id,
    title,
    description,
    edition,
    kindLabel,
    projectType: 'channel-repost',
    mcVersions,
    fileName: `${title.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60) || 'addon'}.zip`,
    fileSizeBytes: 0,
    sizeLabel,
    downloadUrl,
    directUrl: downloadUrl,
    projectUrl: downloadUrl,
    imageUrl: null,
    ...(post.imageBase64
      ? {
          imageData: {
            dataBase64: post.imageBase64,
            mimeType: safeImageMime,
            name: 'channel-addon-cover',
          },
        }
      : {}),
    linkSource,
    sourceChannel: sourceChannelName.slice(0, 80),
    author: sourceChannelName.slice(0, 60),
    downloads: 0,
  };
}

export function isMediaFireConfigured(): boolean {
  const appId = (process.env.MEDIAFIRE_APP_ID || '').trim();
  const apiKey = (process.env.MEDIAFIRE_API_KEY || '').trim();
  const email = (process.env.MEDIAFIRE_EMAIL || '').trim();
  const password = (process.env.MEDIAFIRE_PASSWORD || '').trim();
  return Boolean(appId && apiKey && email && password);
}

let cachedMfSession: { token: string; expiresAt: number } | null = null;

async function getMediaFireSessionToken(): Promise<string> {
  if (cachedMfSession && Date.now() < cachedMfSession.expiresAt) {
    return cachedMfSession.token;
  }
  const appId = (process.env.MEDIAFIRE_APP_ID || '').trim();
  const apiKey = (process.env.MEDIAFIRE_API_KEY || '').trim();
  const email = (process.env.MEDIAFIRE_EMAIL || '').trim();
  const password = (process.env.MEDIAFIRE_PASSWORD || '').trim();
  if (!appId || !apiKey || !email || !password) {
    throw new Error('Kredensial MediaFire belum diatur di server.');
  }

  const signature = crypto
    .createHash('sha1')
    .update(`${email}${password}${appId}${apiKey}`)
    .digest('hex');

  const url = assertAllowedHttpsUrl(
    `https://${ALLOWED_MEDIAFIRE_HOST}/api/1.5/user/get_session_token.php`,
    [ALLOWED_MEDIAFIRE_HOST],
  );
  url.searchParams.set('email', email);
  url.searchParams.set('password', password);
  url.searchParams.set('application_id', appId);
  url.searchParams.set('signature', signature);
  url.searchParams.set('response_format', 'json');

  const res = await fetch(url.toString(), {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`MediaFire auth gagal (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    response?: { result?: string; message?: string; session_token?: string };
  };
  const token = data.response?.session_token;
  if (data.response?.result !== 'Success' || !token) {
    throw new Error(data.response?.message || 'Gagal mendapatkan sesi MediaFire.');
  }
  cachedMfSession = { token, expiresAt: Date.now() + 8 * 60 * 1000 };
  return token;
}

async function fetchCdnBuffer(rawUrl: string, maxBytes: number): Promise<{ buffer: Buffer; mimeType: string }> {
  const safeUrl = assertAllowedHttpsUrl(rawUrl, [ALLOWED_MODRINTH_CDN]);
  const res = await fetch(safeUrl.toString(), {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new Error(`Gagal mengunduh file dari CDN (HTTP ${res.status}).`);
  }
  const lenHeader = Number(res.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error(`Ukuran file melebihi batas (${formatBytes(maxBytes)}).`);
  }
  const arr = await res.arrayBuffer();
  const buffer = Buffer.from(arr);
  if (buffer.length === 0) throw new Error('File yang diunduh kosong.');
  if (buffer.length > maxBytes) {
    throw new Error(`Ukuran file melebihi batas (${formatBytes(maxBytes)}).`);
  }
  const mimeType = (res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  return { buffer, mimeType };
}

async function uploadBufferToMediaFire(buffer: Buffer, rawFileName: string): Promise<string> {
  const fileName = rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'addon.zip';
  const token = await getMediaFireSessionToken();

  const uploadUrl = assertAllowedHttpsUrl(
    `https://${ALLOWED_MEDIAFIRE_HOST}/api/1.5/upload/simple.php`,
    [ALLOWED_MEDIAFIRE_HOST],
  );
  uploadUrl.searchParams.set('session_token', token);
  uploadUrl.searchParams.set('response_format', 'json');
  uploadUrl.searchParams.set('action_on_duplicate', 'keep');

  const uploadRes = await fetch(uploadUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'x-filename': fileName,
      'x-filesize': String(buffer.length),
    },
    body: new Uint8Array(buffer),
    signal: AbortSignal.timeout(90000),
  });

  if (!uploadRes.ok) {
    throw new Error(`Upload MediaFire gagal (HTTP ${uploadRes.status}).`);
  }

  const uploadJson = (await uploadRes.json()) as {
    response?: {
      result?: string;
      message?: string;
      doupload?: { result?: string; key?: string; description?: string };
    };
  };
  const key = uploadJson.response?.doupload?.key;
  if (uploadJson.response?.result !== 'Success' || !key) {
    throw new Error(uploadJson.response?.doupload?.description || uploadJson.response?.message || 'Upload MediaFire ditolak.');
  }

  for (let attempt = 0; attempt < 15; attempt += 1) {
    await new Promise((r) => setTimeout(r, 1500));
    const pollUrl = assertAllowedHttpsUrl(
      `https://${ALLOWED_MEDIAFIRE_HOST}/api/1.5/upload/poll_upload.php`,
      [ALLOWED_MEDIAFIRE_HOST],
    );
    pollUrl.searchParams.set('session_token', token);
    pollUrl.searchParams.set('key', key);
    pollUrl.searchParams.set('response_format', 'json');

    const pollRes = await fetch(pollUrl.toString(), {
      signal: AbortSignal.timeout(15000),
    });
    if (!pollRes.ok) continue;
    const pollJson = (await pollRes.json()) as {
      response?: {
        doupload?: {
          status?: string | number;
          quickkey?: string;
          fileerror?: string | number;
        };
      };
    };
    const du = pollJson.response?.doupload;
    const statusNum = Number(du?.status || 0);
    if (statusNum === 99 && du?.quickkey) {
      return `https://www.mediafire.com/file/${encodeURIComponent(du.quickkey)}/${encodeURIComponent(fileName)}/file`;
    }
    if (du?.fileerror && Number(du.fileerror) !== 0) {
      throw new Error(`MediaFire gagal memproses file (kode ${du.fileerror}).`);
    }
  }

  throw new Error('Waktu tunggu konfirmasi upload MediaFire habis.');
}

interface ModrinthHit {
  project_id: string;
  slug: string;
  project_type: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url?: string | null;
  gallery?: string[];
  versions?: string[];
}

interface ModrinthVersion {
  game_versions?: string[];
  files?: Array<{
    url: string;
    filename: string;
    size: number;
    primary?: boolean;
  }>;
}

const recentSharedIds = new Set<string>();

function rememberSharedId(id: string): void {
  recentSharedIds.add(id);
  while (recentSharedIds.size > 300) {
    const oldest = recentSharedIds.values().next().value;
    if (!oldest) break;
    recentSharedIds.delete(oldest);
  }
}

export async function fetchRandomMinecraftAddons(input: {
  count: number;
  category?: McAddonCategory;
  excludeIds?: string[];
}): Promise<McAddonItem[]> {
  const targetCount = Math.max(1, Math.min(30, Math.floor(Number(input.count) || 1)));
  const category = normalizeCategory(input.category);
  const excluded = new Set<string>([...recentSharedIds, ...(input.excludeIds || [])]);
  const picked = new Map<string, McAddonItem>();

  const projectTypes: string[] =
    category === 'random'
      ? ['mod', 'resourcepack', 'shader', 'datapack']
      : [category];

  for (let round = 0; round < 6 && picked.size < targetCount; round += 1) {
    const chosenType = projectTypes[Math.floor(Math.random() * projectTypes.length)];
    const keyword = RANDOM_KEYWORDS[Math.floor(Math.random() * RANDOM_KEYWORDS.length)];
    const offset = Math.floor(Math.random() * 80);

    const searchUrl = assertAllowedHttpsUrl(
      `https://${ALLOWED_MODRINTH_API}/v2/search`,
      [ALLOWED_MODRINTH_API],
    );
    searchUrl.searchParams.set('query', round < 3 ? keyword : '');
    searchUrl.searchParams.set('limit', '20');
    searchUrl.searchParams.set('offset', String(round < 3 ? offset % 40 : Math.floor(Math.random() * 200)));
    searchUrl.searchParams.set('index', Math.random() < 0.65 ? 'downloads' : 'relevance');
    searchUrl.searchParams.set('facets', JSON.stringify([[`project_type:${chosenType}`]]));

    let hits: ModrinthHit[] = [];
    try {
      const res = await fetch(searchUrl.toString(), {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { hits?: ModrinthHit[] };
      hits = Array.isArray(data.hits) ? data.hits : [];
    } catch {
      continue;
    }

    // Shuffle hits for genuine randomness
    for (let i = hits.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [hits[i], hits[j]] = [hits[j], hits[i]];
    }

    for (const hit of hits) {
      if (picked.size >= targetCount) break;
      if (!hit?.project_id || picked.has(hit.project_id) || excluded.has(hit.project_id)) continue;

      try {
        const verUrl = assertAllowedHttpsUrl(
          `https://${ALLOWED_MODRINTH_API}/v2/project/${encodeURIComponent(hit.project_id)}/version`,
          [ALLOWED_MODRINTH_API],
        );
        const verRes = await fetch(verUrl.toString(), {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(12000),
        });
        if (!verRes.ok) continue;
        const versions = (await verRes.json()) as ModrinthVersion[];
        const latest = Array.isArray(versions) ? versions.find((v) => v.files && v.files.length > 0) : null;
        if (!latest || !latest.files?.length) continue;

        const file = latest.files.find((f) => f.primary) || latest.files[0];
        if (!file?.url) continue;
        // Validate download URL host
        assertAllowedHttpsUrl(file.url, [ALLOWED_MODRINTH_CDN]);

        const rawImage = hit.icon_url || (Array.isArray(hit.gallery) && hit.gallery[0]) || null;
        let safeImage: string | null = null;
        if (rawImage) {
          try {
            safeImage = assertAllowedHttpsUrl(rawImage, [ALLOWED_MODRINTH_CDN]).toString();
          } catch {
            safeImage = null;
          }
        }

        const rawVersions = Array.isArray(latest.game_versions) && latest.game_versions.length
          ? latest.game_versions
          : Array.isArray(hit.versions)
            ? hit.versions
            : [];
        const versionText = rawVersions.length === 0
          ? 'Terbaru'
          : rawVersions.length <= 3
            ? rawVersions.join(', ')
            : `${rawVersions[0]} - ${rawVersions[rawVersions.length - 1]}`;

        picked.set(hit.project_id, {
          id: hit.project_id,
          slug: hit.slug,
          title: sanitizeCaptionField(hit.title, 90),
          description: sanitizeCaptionField(hit.description, 240),
          edition: 'Java Edition',
          kindLabel: getKindLabel(hit.project_type),
          projectType: hit.project_type,
          mcVersions: versionText,
          fileName: file.filename || `${hit.slug}.jar`,
          fileSizeBytes: Number(file.size) || 0,
          sizeLabel: formatBytes(Number(file.size) || 0),
          downloadUrl: file.url,
          directUrl: file.url,
          projectUrl: `https://modrinth.com/${hit.project_type}/${encodeURIComponent(hit.slug)}`,
          imageUrl: safeImage,
          linkSource: 'modrinth',
          author: hit.author || 'Creator',
          downloads: Number(hit.downloads) || 0,
        });
      } catch {
        // skip broken entry and try next
      }
    }
  }

  return Array.from(picked.values());
}

async function fetchImageData(imageUrl: string | null): Promise<{ dataBase64: string; mimeType: string; name: string } | undefined> {
  if (!imageUrl) return undefined;
  try {
    const { buffer, mimeType } = await fetchCdnBuffer(imageUrl, MAX_IMAGE_BYTES);
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType)) {
      return undefined;
    }
    return {
      dataBase64: buffer.toString('base64'),
      mimeType,
      name: 'addon-cover',
    };
  } catch {
    return undefined;
  }
}

export class McAddonShareManager {
  private postToChannels: ChannelPosterFn;
  private state: McAddonJobState = this.emptyState();

  constructor(postToChannels: ChannelPosterFn) {
    this.postToChannels = postToChannels;
  }

  private emptyState(): McAddonJobState {
    return {
      running: false,
      stopRequested: false,
      total: 0,
      processed: 0,
      sent: 0,
      failed: 0,
      currentTitle: '',
      currentStage: '',
      credit: 'xeii.addon',
      category: 'random',
      targetJids: [],
      delaySec: 5,
      startedAt: null,
      finishedAt: null,
      error: null,
      mediafireConfigured: isMediaFireConfigured(),
      results: [],
    };
  }

  public getState(): McAddonJobState {
    return {
      ...this.state,
      mediafireConfigured: isMediaFireConfigured(),
      results: [...this.state.results],
    };
  }

  public stop(): boolean {
    if (!this.state.running) return false;
    this.state.stopRequested = true;
    this.state.currentStage = 'Menghentikan setelah item saat ini…';
    return true;
  }

  public async start(input: {
    jids: string[];
    count: number;
    category?: McAddonCategory;
    credit?: string;
    delaySec?: number;
    addons?: McAddonItem[];
  }): Promise<McAddonJobState> {
    if (this.state.running) {
      throw new Error('Proses share addon masih berjalan. Tunggu selesai atau tekan Berhenti.');
    }
    const targetJids = Array.from(new Set((input.jids || []).filter((j) => typeof j === 'string' && j.endsWith('@newsletter'))));
    if (targetJids.length === 0) {
      throw new Error('Pilih minimal 1 saluran WhatsApp tujuan.');
    }
    const count = Math.max(1, Math.min(30, Math.floor(Number(input.count) || 1)));
    const category = normalizeCategory(input.category);
    const credit = sanitizeCredit(input.credit);
    const delaySec = Math.max(3, Math.min(60, Math.floor(Number(input.delaySec) || 5)));

    this.state = {
      running: true,
      stopRequested: false,
      total: count,
      processed: 0,
      sent: 0,
      failed: 0,
      currentTitle: '',
      currentStage: 'Mencari addon random…',
      credit,
      category,
      targetJids,
      delaySec,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      mediafireConfigured: isMediaFireConfigured(),
      results: [],
    };

    const providedAddons = Array.isArray(input.addons) && input.addons.length > 0
      ? input.addons.slice(0, count).filter((item) => item && typeof item.id === 'string' && typeof item.directUrl === 'string')
      : [];

    void this.runJob({ count, category, credit, delaySec, targetJids, providedAddons });
    return this.getState();
  }

  private async runJob(opts: {
    count: number;
    category: McAddonCategory;
    credit: string;
    delaySec: number;
    targetJids: string[];
    providedAddons: McAddonItem[];
  }): Promise<void> {
    try {
      let addons: McAddonItem[] = [];
      let hasChannelReposts = false;
      for (const item of opts.providedAddons) {
        if (item.sourceChannel) {
          if (isSafeHttpsExternal(item.directUrl)) {
            hasChannelReposts = true;
            addons.push(item);
          }
          continue;
        }
        try {
          assertAllowedHttpsUrl(item.directUrl, [ALLOWED_MODRINTH_CDN]);
          addons.push(item);
        } catch {
          // ignore untrusted item
        }
      }
      if (!hasChannelReposts && addons.length < opts.count) {
        this.state.currentStage = `Mengambil ${opts.count - addons.length} addon random dari Modrinth…`;
        const fetched = await fetchRandomMinecraftAddons({
          count: opts.count - addons.length,
          category: opts.category,
          excludeIds: addons.map((a) => a.id),
        });
        addons = [...addons, ...fetched];
      }

      if (addons.length === 0) {
        throw new Error('Tidak menemukan addon yang valid saat ini. Coba ulangi beberapa saat lagi.');
      }

      this.state.total = addons.length;
      const mfReady = isMediaFireConfigured();

      for (let i = 0; i < addons.length; i += 1) {
        if (this.state.stopRequested) break;
        const addon = addons[i];
        this.state.currentTitle = addon.title;
        const isChannelItem = Boolean(addon.sourceChannel);
        let finalAddon: McAddonItem = {
          ...addon,
          downloadUrl: addon.directUrl,
          linkSource: isChannelItem ? addon.linkSource : 'modrinth',
        };

        try {
          if (!isChannelItem && mfReady && addon.fileSizeBytes > 0 && addon.fileSizeBytes <= MAX_ADDON_UPLOAD_BYTES) {
            this.state.currentStage = `Upload ke MediaFire (${i + 1}/${addons.length})…`;
            try {
              const { buffer } = await fetchCdnBuffer(addon.directUrl, MAX_ADDON_UPLOAD_BYTES);
              const mfUrl = await uploadBufferToMediaFire(buffer, addon.fileName);
              finalAddon = { ...finalAddon, downloadUrl: mfUrl, linkSource: 'mediafire' };
            } catch {
              // Fallback safely to real direct link if MediaFire upload fails for this file
            }
          }

          this.state.currentStage = isChannelItem
            ? `Mengirim ulang ke saluran (${i + 1}/${addons.length})…`
            : `Mengunduh gambar & mengirim ke saluran (${i + 1}/${addons.length})…`;

          let image: { dataBase64: string; mimeType: string; name?: string } | undefined;
          if (
            finalAddon.imageData?.dataBase64 &&
            finalAddon.imageData.dataBase64.length <= Math.ceil(MAX_IMAGE_BYTES * 1.38)
          ) {
            const mime = finalAddon.imageData.mimeType || 'image/jpeg';
            if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) {
              image = {
                dataBase64: finalAddon.imageData.dataBase64,
                mimeType: mime,
                name: finalAddon.imageData.name || 'addon-cover',
              };
            }
          } else {
            image = await fetchImageData(finalAddon.imageUrl);
          }

          const caption = formatAddonCaption(finalAddon, opts.credit);

          const postResult = await this.postToChannels({
            jids: opts.targetJids,
            message: caption,
            ...(image ? { image } : {}),
          });

          const anyOk = postResult.results.some((r) => r.ok);
          const firstErr = postResult.results.find((r) => !r.ok)?.error;
          if (anyOk) {
            this.state.sent += 1;
            rememberSharedId(addon.id);
          } else {
            this.state.failed += 1;
          }

          this.state.results.unshift({
            id: addon.id,
            title: finalAddon.title,
            edition: finalAddon.edition,
            sizeLabel: finalAddon.sizeLabel,
            mcVersions: finalAddon.mcVersions,
            linkSource: finalAddon.linkSource,
            downloadUrl: finalAddon.downloadUrl,
            ok: anyOk,
            ...(anyOk ? {} : { error: firstErr || 'Gagal mengirim ke saluran.' }),
            sentAt: new Date().toISOString(),
          });
        } catch (err) {
          this.state.failed += 1;
          this.state.results.unshift({
            id: addon.id,
            title: finalAddon.title,
            edition: finalAddon.edition,
            sizeLabel: finalAddon.sizeLabel,
            mcVersions: finalAddon.mcVersions,
            linkSource: finalAddon.linkSource,
            downloadUrl: finalAddon.downloadUrl,
            ok: false,
            error: err instanceof Error ? err.message : 'Gagal memproses addon.',
            sentAt: new Date().toISOString(),
          });
        }

        this.state.processed = i + 1;
        if (i < addons.length - 1 && !this.state.stopRequested) {
          this.state.currentStage = `Jeda ${opts.delaySec} detik sebelum addon berikutnya…`;
          await new Promise((r) => setTimeout(r, opts.delaySec * 1000));
        }
      }
    } catch (err) {
      this.state.error = err instanceof Error ? err.message : 'Gagal menjalankan share addon Minecraft.';
    } finally {
      this.state.running = false;
      this.state.currentTitle = '';
      this.state.currentStage = this.state.stopRequested ? 'Dihentikan' : 'Selesai';
      this.state.finishedAt = new Date().toISOString();
    }
  }
}
