type ChatIconVariant =
  | 'bubble'
  | 'code'
  | 'web'
  | 'game'
  | 'alert'
  | 'spark'
  | 'design'
  | 'media'
  | 'notes'
  | 'threeD'
  | 'data';

const ICON_ASSETS: Record<ChatIconVariant, { src: string; alt: string }> = {
  bubble: { src: '/assets/chat-icons/bubble.png', alt: 'Obrolan' },
  code: { src: '/assets/chat-icons/code.png', alt: 'Kode & Sistem' },
  web: { src: '/assets/chat-icons/web.png', alt: 'Web & Aplikasi' },
  game: { src: '/assets/chat-icons/game.png', alt: 'Game & Hiburan' },
  alert: { src: '/assets/chat-icons/alert.png', alt: 'Debug & Perbaikan' },
  spark: { src: '/assets/chat-icons/spark.png', alt: 'Ide & AI' },
  design: { src: '/assets/chat-icons/design.png', alt: 'Desain & UI' },
  media: { src: '/assets/chat-icons/media.png', alt: 'Video & Audio' },
  notes: { src: '/assets/chat-icons/notes.png', alt: 'Catatan & Dokumen' },
  threeD: { src: '/assets/file-icons/3d.png', alt: '3D & Blender' },
  data: { src: '/assets/file-icons/data.png', alt: 'Database & Data' },
};

const TOPIC_RULES: { keywords: RegExp; variant: ChatIconVariant }[] = [
  {
    keywords: /\b(bug|fix|error|debug|crash|perbaiki|rusak|gagal|issue|exception|warning|urgent|alert)\b/i,
    variant: 'alert',
  },
  {
    keywords: /\b(3d|blender|glb|gltf|obj|stl|fbx|mesh|three\.?js|render|sculpt|model 3d)\b/i,
    variant: 'threeD',
  },
  {
    keywords: /\b(game|unity|godot|rpg|puzzle|tetris|snake|arcade|catur|chess|skor|player|main)\b/i,
    variant: 'game',
  },
  {
    keywords: /\b(video|vidio|capcut|audio|musik|mp4|mp3|film|edit|klip|suara|animasi|tiktok|reels)\b/i,
    variant: 'media',
  },
  {
    keywords: /\b(ui|ux|desain|design|logo|ikon|icon|maskot|figma|canva|warna|palet|ilustrasi|gambar|foto|banner)\b/i,
    variant: 'design',
  },
  {
    keywords: /\b(db|database|sql|postgres|firebase|supabase|mongo|redis|excel|csv|json|data|tabel|analytics|dashboard)\b/i,
    variant: 'data',
  },
  {
    keywords: /\b(catatan|note|notes|tugas|todo|task|checklist|rencana|plan|pdf|docx|word|docs|readme|ringkas|dokumen)\b/i,
    variant: 'notes',
  },
  {
    keywords:
      /\b(web|website|html|css|landing|portfolio|react|next|vite|frontend|halaman|situs|apk|android|ios|mobile|flutter|toko|shop|kasir)\b/i,
    variant: 'web',
  },
  {
    keywords:
      /\b(code|kode|script|terminal|bash|cli|python|typescript|javascript|rust|golang|fungsi|program|api|backend|server|auth|login|endpoint)\b/i,
    variant: 'code',
  },
  {
    keywords:
      /\b(ai|bot|agent|llm|gemini|gpt|prompt|otomasi|otomatis|horus|model|ide|idea|rocket|cepat|buat|bikin|build)\b/i,
    variant: 'spark',
  },
  {
    keywords: /\b(chat|halo|hai|tanya|diskusi|cerita|tulis|belajar)\b/i,
    variant: 'bubble',
  },
];

const FALLBACK_VARIANTS: ChatIconVariant[] = [
  'bubble',
  'spark',
  'web',
  'code',
  'game',
  'design',
  'notes',
  'media',
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function resolveChatIconVariant(sessionId: string, title?: string): ChatIconVariant {
  const normalized = (title || '').trim();
  if (normalized) {
    for (const rule of TOPIC_RULES) {
      if (rule.keywords.test(normalized)) {
        return rule.variant;
      }
    }
  }
  const index = hashString(sessionId || normalized || 'horus') % FALLBACK_VARIANTS.length;
  return FALLBACK_VARIANTS[index];
}

interface ConversationIconProps {
  sessionId: string;
  title?: string;
  isActive?: boolean;
}

export function ConversationIcon({ sessionId, title, isActive = false }: ConversationIconProps) {
  const variant = resolveChatIconVariant(sessionId, title);
  const asset = ICON_ASSETS[variant];

  return (
    <span
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-3 ${
        isActive ? 'scale-105' : ''
      }`}
    >
      <img
        src={asset.src}
        alt={asset.alt}
        referrerPolicy="no-referrer"
        className="h-9 w-9 object-contain select-none drop-shadow-sm"
        draggable={false}
      />
    </span>
  );
}
