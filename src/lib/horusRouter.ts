import type { ModelOption } from './opencode';

export type HorusModelId =
  | 'horus/auto'
  | 'horus/lite'
  | 'horus/coder'
  | 'horus/analyst';

export type HorusRouteIntent =
  | 'audio_video'
  | 'document'
  | 'vision'
  | 'coding'
  | 'reasoning'
  | 'fast';

export interface HorusModelSpec {
  id: HorusModelId;
  name: string;
  shortLabel: string;
  subtitle: string;
  roleLabel: string;
  mascotSrc: string;
  mascotDarkSrc: string;
  accentColor: string;
  tierTextClass: string;
  tierInvertedTextClass: string;
  glowClass: string;
  activeBorderClass: string;
  activeBgClass: string;
}

export const HORUS_MODELS: HorusModelSpec[] = [
  {
    id: 'horus/auto',
    name: 'Horus ULTRA',
    shortLabel: 'Horus ULTRA',
    subtitle: 'Otomatis pilih AI paling pas per tugas & lampiran',
    roleLabel: 'Ultra Router',
    mascotSrc: '/assets/models/horus-auto.png',
    mascotDarkSrc: '/assets/models/horus-auto-dark.png',
    accentColor: '#F59E0B',
    tierTextClass: 'text-amber-500 dark:text-amber-400',
    tierInvertedTextClass: 'text-amber-400 dark:text-amber-600',
    glowClass: 'bg-amber-500/20 dark:bg-amber-400/22',
    activeBorderClass: 'border-amber-500/60 dark:border-amber-400/60',
    activeBgClass: 'bg-amber-50/75 dark:bg-amber-950/30',
  },
  {
    id: 'horus/lite',
    name: 'Horus LITE',
    shortLabel: 'Horus LITE',
    subtitle: 'Kilat untuk chat cepat, ringkasan & edit ringan',
    roleLabel: 'Fast Engine',
    mascotSrc: '/assets/models/horus-lite.png',
    mascotDarkSrc: '/assets/models/horus-lite-dark.png',
    accentColor: '#10B981',
    tierTextClass: 'text-emerald-600 dark:text-emerald-400',
    tierInvertedTextClass: 'text-emerald-400 dark:text-emerald-600',
    glowClass: 'bg-emerald-500/18 dark:bg-emerald-400/20',
    activeBorderClass: 'border-emerald-500/60 dark:border-emerald-400/60',
    activeBgClass: 'bg-emerald-50/75 dark:bg-emerald-950/35',
  },
  {
    id: 'horus/coder',
    name: 'Horus MAX',
    shortLabel: 'Horus MAX',
    subtitle: 'Tenaga penuh untuk web, arsitektur kode & debugging',
    roleLabel: 'Max Power',
    mascotSrc: '/assets/models/horus-coder.png',
    mascotDarkSrc: '/assets/models/horus-coder-dark.png',
    accentColor: '#2563EB',
    tierTextClass: 'text-blue-600 dark:text-blue-400',
    tierInvertedTextClass: 'text-blue-400 dark:text-blue-600',
    glowClass: 'bg-blue-500/18 dark:bg-blue-400/20',
    activeBorderClass: 'border-blue-500/60 dark:border-blue-400/60',
    activeBgClass: 'bg-blue-50/75 dark:bg-blue-950/35',
  },
  {
    id: 'horus/analyst',
    name: 'Horus ANALYST',
    shortLabel: 'Horus ANALYST',
    subtitle: 'Bedah gambar, PDF, Office, audio/video & riset',
    roleLabel: 'Multimodal',
    mascotSrc: '/assets/models/horus-analyst.png',
    mascotDarkSrc: '/assets/models/horus-analyst-dark.png',
    accentColor: '#8B5CF6',
    tierTextClass: 'text-violet-600 dark:text-violet-400',
    tierInvertedTextClass: 'text-violet-400 dark:text-violet-600',
    glowClass: 'bg-violet-500/18 dark:bg-violet-400/20',
    activeBorderClass: 'border-violet-500/60 dark:border-violet-400/60',
    activeBgClass: 'bg-violet-50/75 dark:bg-violet-950/35',
  },
];

export function isHorusModelId(value: string): value is HorusModelId {
  return HORUS_MODELS.some((m) => m.id === value);
}

export function getHorusModelSpec(value: string): HorusModelSpec | null {
  return HORUS_MODELS.find((m) => m.id === value) || null;
}

export interface RouteAttachmentHint {
  name: string;
  mime: string;
  isImage?: boolean;
}

export interface HorusRouteContext {
  prompt?: string;
  mode?: 'build' | 'fast' | 'plan' | 'automation';
  attachments?: RouteAttachmentHint[];
  hasAgentOrPluginTags?: boolean;
  excludeKeys?: string[];
}

export interface HorusRouteResult {
  tier: HorusModelSpec | null;
  intent: HorusRouteIntent;
  intentLabel: string;
  primary: ModelOption | null;
  fallbacks: ModelOption[];
}

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|avi|m4v)$/i;
const DOC_EXT_RE = /\.(pdf|docx?|odt|rtf|xlsx?|xls|ods|csv|pptx?|odp|epub|db|sqlite)$/i;
const ARCHIVE_OR_PKG_EXT_RE = /\.(zip|apk|jar|tar|gz|tgz)$/i;
const APP_CODE_EXT_RE = /\.(html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|json|sh|sql|yaml|yml)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|svg|ico|heic|avif)$/i;

const RUN_APP_PROMPT_RE =
  /\b(jalanin|jalankan|jalan|run|start|serve|execute|eksekusi|preview|pratinjau|buka|live|test app|coba app)\b/i;

const CODING_PROMPT_RE =
  /\b(build|buat|buatkan|bikin|bikinin|code|koding|ngoding|coding|fix|perbaiki|debug|error|bug|crash|html|css|js|ts|tsx|jsx|react|vite|next|node|express|python|sql|sqlite|postgres|api|endpoint|backend|frontend|ui|ux|component|komponen|website|web|landing|dashboard|game|aplikasi|app|refactor|deploy|script|regex|jalanin|jalankan|run|preview|eksekusi)\b/i;

const VISION_PROMPT_RE =
  /\b(gambar|foto|image|screenshot|ss|desain|mockup|ui clone|clone ui|ocr|baca teks di gambar|lihat gambar|warna|palet|logo|ikon|icon)\b/i;

const ANALYSIS_PROMPT_RE =
  /\b(analisis|analisa|analyze|bedah|review|audit|bandingkan|compare|rangkum|ringkas|summarize|summary|pdf|word|docx|excel|xlsx|csv|pptx|epub|apk|zip|dokumen|laporan|report|riset|research|jelaskan secara detail|arsitektur|plan|rencana|strategi)\b/i;

export function classifyTaskIntent(ctx: HorusRouteContext): HorusRouteIntent {
  const attachments = ctx.attachments || [];
  const prompt = (ctx.prompt || '').trim();

  const hasAudioVideo = attachments.some((a) => {
    const mime = (a.mime || '').toLowerCase();
    return (
      mime.startsWith('audio/') ||
      mime.startsWith('video/') ||
      AUDIO_EXT_RE.test(a.name) ||
      VIDEO_EXT_RE.test(a.name)
    );
  });
  if (hasAudioVideo) return 'audio_video';

  const hasAppCodeOrRunIntent =
    attachments.some((a) => APP_CODE_EXT_RE.test(a.name)) ||
    (RUN_APP_PROMPT_RE.test(prompt) &&
      attachments.some((a) => APP_CODE_EXT_RE.test(a.name) || ARCHIVE_OR_PKG_EXT_RE.test(a.name)));
  if (hasAppCodeOrRunIntent) return 'coding';

  const hasDocument = attachments.some((a) => {
    const mime = (a.mime || '').toLowerCase();
    return (
      mime === 'application/pdf' ||
      mime.includes('word') ||
      mime.includes('spreadsheet') ||
      mime.includes('excel') ||
      mime.includes('presentation') ||
      mime.includes('zip') ||
      mime.includes('android.package') ||
      DOC_EXT_RE.test(a.name) ||
      ARCHIVE_OR_PKG_EXT_RE.test(a.name)
    );
  });
  if (hasDocument) return 'document';

  const hasImage = attachments.some(
    (a) => a.isImage || (a.mime || '').toLowerCase().startsWith('image/') || IMAGE_EXT_RE.test(a.name),
  );
  if (hasImage) return 'vision';
  if (VISION_PROMPT_RE.test(prompt) && !CODING_PROMPT_RE.test(prompt)) {
    return 'vision';
  }
  if (ANALYSIS_PROMPT_RE.test(prompt) && (ctx.mode === 'plan' || !CODING_PROMPT_RE.test(prompt))) {
    return 'reasoning';
  }
  if (
    CODING_PROMPT_RE.test(prompt) ||
    ctx.mode === 'automation' ||
    ctx.hasAgentOrPluginTags ||
    (ctx.mode === 'build' && prompt.length >= 160)
  ) {
    return 'coding';
  }
  if (ctx.mode === 'plan') {
    return 'reasoning';
  }
  if (prompt.length > 260) {
    return 'reasoning';
  }
  return 'fast';
}

export function getIntentLabel(intent: HorusRouteIntent): string {
  switch (intent) {
    case 'audio_video':
      return 'Audio / Video';
    case 'document':
      return 'Dokumen & Data';
    case 'vision':
      return 'Visi & Gambar';
    case 'coding':
      return 'Coding & Build';
    case 'reasoning':
      return 'Analisis Mendalam';
    case 'fast':
    default:
      return 'Respon Cepat';
  }
}

function modelKey(opt: ModelOption): string {
  return `${opt.providerID}/${opt.modelID}`;
}

const NON_CHAT_MODEL_RE =
  /(whisper|orpheus|prompt-guard|safeguard|qwen-image|magpie-tts|studiovoice|bevformer|sparsedrive|synthetic-video|lyria|toolcall|embedding)/i;
const COPILOT_FREE_ENABLED_RE = /^(gpt-4o|gpt-4\.1|gpt-4o-mini|gpt-5\.4-nano)/i;

function scoreCandidate(
  opt: ModelOption,
  tierId: HorusModelId,
  intent: HorusRouteIntent,
  needs: { image: boolean; pdf: boolean; audio: boolean; video: boolean; workspaceTool: boolean },
  mode?: HorusRouteContext['mode'],
): number {
  const id = `${opt.providerID}/${opt.modelID}`.toLowerCase();
  const rawModelId = opt.modelID.toLowerCase();
  const caps = opt.capabilities;
  let score = 0;

  // Never auto-route to audio-only / TTS / guardrail / image-gen / embedding models
  if (NON_CHAT_MODEL_RE.test(rawModelId)) {
    score -= 1500;
  }

  // Avoid known payment-blocked or rate-limit-broken models during auto-routing
  if (opt.providerID === 'sambanova') {
    score -= 1000;
  }
  if (opt.providerID === 'openrouter' && !opt.isFree) {
    score -= 900;
  }
  if (opt.providerID === 'github-copilot' && !COPILOT_FREE_ENABLED_RE.test(rawModelId)) {
    score -= 900;
  }
  if (opt.providerID === 'nvidia' && /kimi-k3\.1-pro|llama-3\.1-8b/.test(rawModelId)) {
    score -= 450;
  }
  if (opt.providerID === 'openrouter' && /(gemma-4|lfm-3)/.test(rawModelId)) {
    score -= 220;
  }

  // Hard capability alignment for attached media (non-image files are handled via workspace tools!)
  if (needs.audio && !caps.audio) score -= 220;
  if (needs.video && !caps.video) score -= 180;
  if (needs.image && !caps.image) score -= 450;
  if (needs.pdf && !caps.pdf && !caps.toolcall) score -= 160;
  if (needs.workspaceTool && !caps.toolcall) score -= 500;

  // Base reliability & tool readiness
  if (caps.toolcall) score += needs.workspaceTool ? 220 : 55;
  if (opt.status === 'active') score += 25;
  if (opt.status === 'beta') score -= 12;
  if (opt.providerID === 'opencode' && opt.isFree) score += 160;
  if (opt.providerID === 'groq' && /gpt-oss-120b|qwen3\.8|gpt-oss-20b/.test(rawModelId)) {
    score += 110;
  }
  if (opt.providerID === 'github-copilot' && COPILOT_FREE_ENABLED_RE.test(rawModelId)) {
    score += 95;
  }
  if (opt.providerID === 'openrouter' && opt.isFree) {
    score += 75;
  }
  if (opt.providerID === 'pollinations') {
    score -= !caps.toolcall ? 60 : 0;
  }
  if (opt.providerID === '9router' && caps.toolcall) {
    score += 40;
  }
  if (opt.contextLimit >= 1_000_000) score += 16;

  // High-capability models (only boosted when not penalized above)
  const isClaudeStrong = /claude.*(sonnet|opus)/.test(id);
  const isOpenAIStrong = /gpt-4o|gpt-4\.1|gpt-5|gpt-6|o3|o4|codex/.test(id);
  const isGeminiStrong = /gemini.*(pro|flash|2\.5|3)/.test(id);

  // Determine effective scoring goal
  const effectiveIntent: HorusRouteIntent =
    tierId === 'horus/coder'
      ? needs.audio || needs.video
        ? intent
        : 'coding'
      : tierId === 'horus/analyst'
        ? needs.audio || needs.video
          ? 'audio_video'
          : needs.pdf
            ? 'document'
            : needs.image
              ? 'vision'
              : 'reasoning'
        : tierId === 'horus/lite'
          ? needs.audio || needs.video || needs.image || needs.pdf
            ? intent
            : 'fast'
          : intent;

  if (effectiveIntent === 'audio_video') {
    if (caps.audio) score += 260;
    if (caps.video) score += 190;
    if (id.includes('mimo-v2.6-flash')) score += 120;
    if (id.includes('muse-ember')) score += 80;
    if (isGeminiStrong) score += 140;
  } else if (effectiveIntent === 'document') {
    if (caps.pdf) score += 220;
    if (caps.image) score += 60;
    if (id.includes('muse-ember')) score += 130;
    if (id.includes('subq-savant')) score += 105;
    if (id.includes('mimo-v2.6-flash')) score += 90;
    if (id.includes('nemotron-3.5-super-vl')) score += 85;
    if (isGeminiStrong || isClaudeStrong || isOpenAIStrong) score += 135;
  } else if (effectiveIntent === 'vision') {
    if (caps.image) score += 220;
    if (id.includes('mimo-v2.6-flash')) score += 120;
    if (id.includes('nemotron-3.5-super-vl')) score += 110;
    if (id.includes('muse-ember')) score += 95;
    if (id.includes('deepseek-v4.1-flash')) score += 90;
    if (id.includes('hy4-flash')) score += 75;
    if (isGeminiStrong || isClaudeStrong || isOpenAIStrong) score += 130;
  } else if (effectiveIntent === 'coding') {
    if (isClaudeStrong) score += 180;
    if (isOpenAIStrong) score += 165;
    if (isGeminiStrong) score += 140;
    if (id.includes('deepseek-v4.1-flash')) score += 140;
    if (id.includes('mimo-v2.6-flash')) score += 120;
    if (id.includes('nemotron-3.5-super-vl')) score += 115;
    if (id.includes('qwen') && id.includes('coder')) score += 135;
    if (id.includes('muse-ember')) score += 95;
    if (id.includes('hy4-flash')) score += 85;
    if (id.includes('flint') || id.includes('iceman')) score += 70;
    if (id.includes('lightning')) score += 50;
    if (id.includes('big-pickle')) score += 20;
  } else if (effectiveIntent === 'reasoning') {
    if (caps.reasoning) score += 60;
    if (isClaudeStrong || isGeminiStrong || isOpenAIStrong) score += 155;
    if (id.includes('nemotron-3.5-super-vl')) score += 135;
    if (id.includes('muse-ember')) score += 125;
    if (id.includes('mimo-v2.6-flash')) score += 115;
    if (id.includes('deepseek-v4.1-flash')) score += 105;
    if (id.includes('subq-savant')) score += 90;
  } else {
    // fast
    if (id.includes('nemotron-3.5-lightning')) score += 145;
    if (id.includes('deepseek-v4.1-flash')) score += 130;
    if (id.includes('mimo-v2.6-flash')) score += 125;
    if (id.includes('hy4-flash')) score += 115;
    if (id.includes('flash') || id.includes('mini') || id.includes('haiku') || id.includes('nano')) score += 95;
    if (isGeminiStrong && id.includes('flash')) score += 135;
  }

  if (mode === 'plan') {
    if (caps.reasoning || isClaudeStrong || isGeminiStrong || isOpenAIStrong) score += 180;
  }

  return score;
}

export function resolveHorusRoute(
  selectedModel: string,
  modelOptions: ModelOption[],
  ctx: HorusRouteContext = {},
): HorusRouteResult {
  const excluded = new Set(ctx.excludeKeys || []);
  const available = modelOptions.filter((m) => !excluded.has(modelKey(m)));
  const pool = available.length > 0 ? available : modelOptions;

  const intent = classifyTaskIntent(ctx);
  const intentLabel = getIntentLabel(intent);
  const tier = getHorusModelSpec(selectedModel);

  if (!tier || (ctx.mode === 'build' && selectedModel !== 'horus/auto')) {
    const direct =
      pool.find((m) => modelKey(m) === selectedModel) ||
      pool[0] ||
      null;
    const fallbacks = pool
      .filter((m) => !direct || modelKey(m) !== modelKey(direct))
      .slice(0, 3);
    return {
      tier: null,
      intent,
      intentLabel,
      primary: direct,
      fallbacks,
    };
  }

  const attachments = ctx.attachments || [];
  const needs = {
    image:
      attachments.some((a) => a.isImage || (a.mime || '').toLowerCase().startsWith('image/') || IMAGE_EXT_RE.test(a.name)),
    pdf: attachments.some(
      (a) => (a.mime || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(a.name),
    ),
    audio: attachments.some(
      (a) => (a.mime || '').toLowerCase().startsWith('audio/') || AUDIO_EXT_RE.test(a.name),
    ),
    video: attachments.some(
      (a) => (a.mime || '').toLowerCase().startsWith('video/') || VIDEO_EXT_RE.test(a.name),
    ),
    workspaceTool: attachments.some(
      (a) => !(a.isImage || (a.mime || '').toLowerCase().startsWith('image/') || IMAGE_EXT_RE.test(a.name)),
    ),
  };

  const ranked = [...pool].sort(
    (a, b) =>
      scoreCandidate(b, tier.id, intent, needs, ctx.mode) -
      scoreCandidate(a, tier.id, intent, needs, ctx.mode),
  );

  return {
    tier,
    intent,
    intentLabel,
    primary: ranked[0] || null,
    fallbacks: ranked.slice(1, 5),
  };
}
