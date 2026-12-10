type ChatIconVariant = 'bubble' | 'code' | 'web' | 'game' | 'alert' | 'spark';

const ICON_ASSETS: Record<ChatIconVariant, { src: string; alt: string }> = {
  bubble: { src: '/assets/chat-icons/bubble.png', alt: 'Obrolan' },
  code: { src: '/assets/chat-icons/code.png', alt: 'Kode & Sistem' },
  web: { src: '/assets/chat-icons/web.png', alt: 'Web & Aplikasi' },
  game: { src: '/assets/chat-icons/game.png', alt: 'Game & Hiburan' },
  alert: { src: '/assets/chat-icons/alert.png', alt: 'Debug & Perbaikan' },
  spark: { src: '/assets/chat-icons/spark.png', alt: 'Ide & AI' },
};

const TOPIC_RULES: { keywords: RegExp; variant: ChatIconVariant }[] = [
  {
    keywords: /\b(bug|fix|error|debug|crash|perbaiki|rusak|gagal|issue|exception|warning|urgent|alert)\b/i,
    variant: 'alert',
  },
  {
    keywords: /\b(game|unity|godot|rpg|puzzle|tetris|snake|arcade|catur|chess|skor|player|html5|main)\b/i,
    variant: 'game',
  },
  {
    keywords:
      /\b(web|website|html|css|landing|portfolio|react|next|vite|frontend|halaman|situs|ui|ux|desain|design|logo|ikon|maskot|figma|apk|android|ios|mobile|flutter)\b/i,
    variant: 'web',
  },
  {
    keywords:
      /\b(code|kode|script|terminal|bash|cli|python|typescript|javascript|rust|golang|fungsi|program|api|backend|server|db|database|sql|postgres|firebase|supabase|auth|login|endpoint)\b/i,
    variant: 'code',
  },
  {
    keywords:
      /\b(ai|bot|agent|llm|gemini|gpt|prompt|otomasi|otomatis|horus|model|ide|idea|rocket|cepat|data|chart|grafik|dashboard|toko|shop|kasir|buat|bikin|build)\b/i,
    variant: 'spark',
  },
  {
    keywords: /\b(chat|halo|hai|tanya|diskusi|cerita|tulis|catatan|note|docs|readme|ringkas|belajar)\b/i,
    variant: 'bubble',
  },
];

const FALLBACK_VARIANTS: ChatIconVariant[] = ['bubble', 'spark', 'web', 'code', 'game'];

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
