const BLOCK_TAG_RE =
  /<(script|style|svg|html|head|body|think|thinking|thought|reasoning|internal|scratchpad|tool_call|tool_result|function_calls|invoke|parameter|metadata|system)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi;

const AIS_META_RE =
  /\[AIS_METADATA_SECTION_START\][\s\S]*?(?:\[AIS_METADATA_SECTION_END\]|$)/gi;

const FENCED_CODE_RE = /```[\s\S]*?(?:```|$)/g;

const INLINE_HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s+[^<>]*)?\/?>/g;

const JSON_BLOCK_RE = /^\s*[\[{][\s\S]*[\]}]\s*$/;

const CODE_LINE_RE =
  /^\s*(?:import\s+|export\s+|const\s+|let\s+|var\s+|function\s+|async\s+function|class\s+\w+|interface\s+\w+|type\s+\w+\s*=|enum\s+\w+|return\s+|if\s*\(|else\s*\{|for\s*\(|while\s*\(|switch\s*\(|try\s*\{|catch\s*\(|throw\s+|await\s+|def\s+\w+|from\s+\S+\s+import|#!\/|<\?php|\/\/|\/\*|\*\/|\{|\}|\);?$)/i;

const CSS_LINE_RE =
  /^\s*(?:@import|@media|@keyframes|@tailwind|@apply|\.[a-z0-9_-]+\s*\{|#[a-z0-9_-]+\s*\{|[a-z-]+\s*:\s*[^;]+;\s*$)/i;

const SHELL_LINE_RE =
  /^\s*(?:[$#>]\s+|(?:npm|npx|yarn|pnpm|bun|git|curl|wget|grep|rg|sed|awk|ls|cat|mkdir|rm|cp|mv|chmod|tsx|node|python3?|pip|vite|tsc|eslint|docker)\s+)/i;

const STACK_TRACE_RE = /^\s*(?:at\s+[\w$.<>[\]]+\s*\(|Caused by:|Traceback\s*\(|\d+\s*\|\s*)/i;

const METADATA_KV_RE =
  /^\s*"?(?:id|session_?id|message_?id|part_?id|tool_?call_?id|call_?id|step_?id|timestamp|created_?at|updated_?at|status|exit_?code|cwd|directory|file_?path|target_?file|absolute_?path|start_?line|end_?line|tokens?|cost|model_?id|provider_?id|role|type|mime_?type)"?\s*:\s*/i;

const INTERNAL_META_LINE_RE =
  /^\s*(?:\*{0,2}(?:skill check|system prompt|agent_instructions|environment_constraints|communication_style|tool usage|internal reasoning|scratchpad|metadata|debug log|trace)\*{0,2}\s*[:\-]|(?:wait,?\s+let me check|let me double[- ]check (?:the )?(?:rules|instructions|skill)|according to (?:the )?(?:skill|system|instructions)|per (?:the )?instructions|i must follow|blocking requirement)\b)/i;

const INTERNAL_PATH_RE = /(?:\/app\/applet\/|\/skills\/system_skills\/|\/\.aistudio\/artifacts\/)/i;

const UUID_OR_HASH_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

// Dangling heading like "Architecture:" or "Files:" or "Plan:"
const DANGLING_HEADER_RE = /^[\w\s/-]{2,32}:\s*$/;

// Patterns that indicate raw internal scratchpad / planning monologue rather than clean user-facing prose
const SCRATCHPAD_FILE_OR_SPEC_RE =
  /(?:\b[\w.-]+\.(?:html?|css|scss|sass|less|jsx?|tsx?|mjs|cjs|json|py|ts|svg|png|jpe?g|webp|md|yml|yaml|toml|sh|apk)\b|^(?:css|html|js|ts|ui|ux|api|hud|architecture|structure|layout|controls|menu|audio|fonts|styling|backend|frontend|setup|files|steps|plan|notes)\s*:)/i;

const SCRATCHPAD_MONOLOGUE_RE =
  /(?:\b(?:continue|proceed|maybe|perhaps|better self-host|self-host|google fonts|system font stack|let me|let's|i should|i will|i'll|i need to|we need to|we can|then write|copy\s+\S+\s+to|make sure|double check|don't forget)\b|\?\s*(?:$|[A-Z])|\s-\s+[^-]+\s-\s+)/i;

const ENGLISH_TECH_PROSE_RE =
  /\b(?:the|with|and|for|from|into|using|via|canvas|container|overlay|buttons|screen|vendor|style|fonts|files|build|render|create|write|update|check|handle|setup|install)\b/i;

interface PhaseRule {
  id: string;
  pattern: RegExp;
  label: string;
}

const PHASE_RULES: PhaseRule[] = [
  {
    id: 'understand',
    pattern: /\b(request|goal|requirement|user wants|analyze|understand|memahami|menganalisis|kebutuhan|tujuan|konsep)\b/i,
    label: 'Memahami kebutuhan dan konsep proyek.',
  },
  {
    id: 'deps',
    pattern: /\b(vendor|three(?:\.module)?|library|package\.json|npm|install|dependency|dependencies|cdn|asset|font|google fonts|self-host|icon|audio|sound|image|sprite|copy\s+\S+\s+to)\b/i,
    label: 'Menyiapkan library, font, dan aset pendukung.',
  },
  {
    id: 'layout',
    pattern: /\b(architecture|structure|layout|index\.html|html|canvas|container|hud|overlay|menu|screen|sidebar|modal|panel|page|component|ui|tata letak|struktur|halaman|antarmuka)\b/i,
    label: 'Merancang struktur halaman, tata letak, dan antarmuka.',
  },
  {
    id: 'style',
    pattern: /\b(css|scss|tailwind|style|styling|theme|color|palette|neon|cyberpunk|gradient|typography|responsive|mobile|animation|animasi|warna|gaya|tema|tampilan)\b/i,
    label: 'Menata gaya visual, tema warna, dan tipografi.',
  },
  {
    id: 'logic',
    pattern: /\b(controls?|steer|touch|keyboard|input|buttons?|pause|mute|fullscreen|score|distance|speed|physics|collision|game loop|gameplay|state|logic|function|event|interaksi|logika|kontrol)\b/i,
    label: 'Menyiapkan kontrol interaksi dan logika utama.',
  },
  {
    id: 'backend',
    pattern: /\b(api|backend|server|endpoint|route|database|sql|storage|auth|login|fetch|webhook|proxy)\b/i,
    label: 'Mengonfigurasi alur data, API, dan backend.',
  },
  {
    id: 'write',
    pattern: /\b(write files?|create files?|implement|build|generate|coding|menulis|menyusun file|membuat file)\b/i,
    label: 'Menulis dan menyusun file proyek.',
  },
  {
    id: 'verify',
    pattern: /\b(test|verify|check|lint|tsc|compile|debug|fix|error|bug|memeriksa|menguji|perbaikan)\b/i,
    label: 'Memeriksa kesesuaian kode dan memperbaiki kendala.',
  },
];

function isLikelyTechnicalLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;

  if (
    DANGLING_HEADER_RE.test(trimmed) ||
    CODE_LINE_RE.test(trimmed) ||
    CSS_LINE_RE.test(trimmed) ||
    SHELL_LINE_RE.test(trimmed) ||
    STACK_TRACE_RE.test(trimmed) ||
    METADATA_KV_RE.test(trimmed) ||
    INTERNAL_META_LINE_RE.test(trimmed) ||
    INTERNAL_PATH_RE.test(trimmed) ||
    JSON_BLOCK_RE.test(trimmed)
  ) {
    return true;
  }

  // Reject lines dominated by code punctuation ({ } ; => === </>)
  const codeSymbols = (trimmed.match(/[{};=<>\[\]\\|]/g) || []).length;
  if (codeSymbols >= 4 && codeSymbols / trimmed.length > 0.12) {
    return true;
  }

  // Reject long single-token strings (base64, minified code, hashes, URLs)
  if (!trimmed.includes(' ') && trimmed.length > 48) {
    return true;
  }

  return false;
}

function cleanInlineNoise(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/`([^`\n]+)`/g, (_m, inner: string) => {
      const clean = inner.trim();
      if (!clean || clean.length > 32 || /[{};=<>\\]/.test(clean) || INTERNAL_PATH_RE.test(clean)) {
        return '';
      }
      return clean;
    })
    .replace(INLINE_HTML_TAG_RE, ' ')
    .replace(UUID_OR_HASH_RE, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function isRawInternalScratchpad(text: string): boolean {
  if (SCRATCHPAD_FILE_OR_SPEC_RE.test(text)) return true;
  if (SCRATCHPAD_MONOLOGUE_RE.test(text)) return true;

  // Count common English technical prose hits so raw English dev notes don't leak into Indonesian UI
  const englishMatches = text.match(new RegExp(ENGLISH_TECH_PROSE_RE.source, 'gi')) || [];
  if (englishMatches.length >= 2) return true;

  // Incomplete trailing ellipsis or cut-off fragment with quotes
  if (/\.\.\.$/.test(text) || (text.includes('"') && text.includes(':'))) return true;

  return false;
}

function extractCleanPhaseLabels(text: string): string[] {
  const matched: string[] = [];
  for (const rule of PHASE_RULES) {
    if (rule.pattern.test(text)) {
      matched.push(rule.label);
    }
  }
  return matched;
}

function condenseStepText(text: string, maxLength = 190): string {
  const cleaned = text
    .replace(/^[-*•\d.)]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  if (cleaned.length <= maxLength) return cleaned;

  const slice = cleaned.slice(0, maxLength);
  const sentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
  );
  if (sentenceEnd >= 50) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }

  const wordEnd = slice.lastIndexOf(' ');
  if (wordEnd >= 50) {
    return `${slice.slice(0, wordEnd).replace(/[,:;—-]+$/, '').trim()}…`;
  }

  return `${slice.trim()}…`;
}

export function sanitizeThoughtBlocks(rawTexts: string[], maxSteps = 6): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  const pushUnique = (label: string): boolean => {
    const clean = label.trim();
    if (!clean) return false;
    const dedupeKey = clean.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!dedupeKey || seen.has(dedupeKey)) return false;
    seen.add(dedupeKey);
    results.push(clean);
    return results.length >= maxSteps;
  };

  for (const raw of rawTexts) {
    if (!raw || !raw.trim()) continue;

    // 1. Remove large blocks of metadata, fenced code, HTML/SVG/XML/thinking tags
    const stripped = raw
      .replace(AIS_META_RE, '\n')
      .replace(FENCED_CODE_RE, '\n')
      .replace(BLOCK_TAG_RE, '\n');

    // 2. Clean line by line, keeping paragraph boundaries
    const safeLines: string[] = [];
    for (const line of stripped.split('\n')) {
      const cleanedLine = cleanInlineNoise(line);
      if (!cleanedLine || isLikelyTechnicalLine(cleanedLine)) {
        if (safeLines.length > 0 && safeLines[safeLines.length - 1] !== '') {
          safeLines.push('');
        }
        continue;
      }
      safeLines.push(cleanedLine);
    }

    const rebuilt = safeLines.join('\n').trim();
    if (!rebuilt) continue;

    const paragraphs = rebuilt.split(/\n{2,}/);
    for (const para of paragraphs) {
      const singleLine = para.replace(/\s+/g, ' ').trim();
      if (!singleLine || singleLine.length < 10 || DANGLING_HEADER_RE.test(singleLine)) {
        continue;
      }

      if (isRawInternalScratchpad(singleLine)) {
        const phases = extractCleanPhaseLabels(singleLine);
        for (const phaseLabel of phases) {
          if (pushUnique(phaseLabel)) return results;
        }
        continue;
      }

      const condensed = condenseStepText(singleLine);
      if (condensed.length >= 12) {
        if (pushUnique(condensed)) return results;
      }
    }
  }

  return results;
}

export function sanitizeThoughtSummaryLabel(text: string): string {
  if (!text) return '';
  const stripped = text
    .replace(AIS_META_RE, ' ')
    .replace(FENCED_CODE_RE, ' ')
    .replace(BLOCK_TAG_RE, ' ');
  const cleaned = cleanInlineNoise(stripped);
  if (!cleaned || isLikelyTechnicalLine(cleaned)) {
    return 'Menjalankan langkah kerja';
  }
  if (isRawInternalScratchpad(cleaned)) {
    const phases = extractCleanPhaseLabels(cleaned);
    return (phases[0] || 'Menjalankan langkah kerja').replace(/\.$/, '');
  }
  return condenseStepText(cleaned, 100) || 'Menjalankan langkah kerja';
}
