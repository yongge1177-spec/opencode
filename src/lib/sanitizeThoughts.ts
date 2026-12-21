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
  /^\s*(?:[$#>]\s+|(?:npm|npx|yarn|pnpm|bun|git|curl|wget|grep|rg|sed|awk|ls|cat|mkdir|rm|cp|mv|chmod|tsx|node|python3?|pip3?|vite|tsc|eslint|docker)\s+)/i;

const STACK_TRACE_RE = /^\s*(?:at\s+[\w$.<>[\]]+\s*\(|Caused by:|Traceback\s*\(|\d+\s*\|\s*)/i;

const METADATA_KV_RE =
  /^\s*"?(?:id|session_?id|message_?id|part_?id|tool_?call_?id|call_?id|step_?id|timestamp|created_?at|updated_?at|status|exit_?code|cwd|directory|file_?path|target_?file|absolute_?path|start_?line|end_?line|tokens?|cost|model_?id|provider_?id|role|type|mime_?type)"?\s*:\s*/i;

const INTERNAL_META_LINE_RE =
  /^\s*(?:\*{0,2}(?:skill check|system prompt|agent_instructions|environment_constraints|communication_style|tool usage|internal reasoning|scratchpad|metadata|debug log|trace|relevant|structured reasoning flow|deep engineering|strict zero-ai-slop|workspace preview guarantee|asset & media rules)\*{0,2}\s*[:\-]|(?:wait,?\s+let me check|let me double[- ]check (?:the )?(?:rules|instructions|skill)|according to (?:the )?(?:skill|system|instructions)|per (?:the )?instructions|i must follow|blocking requirement)\b)/i;

const INTERNAL_PATH_RE = /(?:\/app\/applet\/|\/skills\/system_skills\/|\/\.aistudio\/artifacts\/|horus-agent-spec)/i;

const UUID_OR_HASH_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

// Standalone dangling label with no content like "Architecture:" or "Files:"
const DANGLING_HEADER_RE = /^[\w\s/-]{2,32}:\s*$/;

// Pure coordinate/numeric-only snippet like "y=170..230" or "~32x38"
const PURE_MEASUREMENT_RE = /^(?:[xywh]\s*=\s*[\d.\-~]+|[\d.]+\s*x\s*[\d.]+|~?\d+px|\d+(?:\.\d+)?\s*(?:khz|hz|ms|s))$/i;

function isLikelyTechnicalLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;

  if (
    DANGLING_HEADER_RE.test(trimmed) ||
    PURE_MEASUREMENT_RE.test(trimmed) ||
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
  if (codeSymbols >= 4 && codeSymbols / trimmed.length > 0.14) {
    return true;
  }

  // Reject long single-token strings (base64, minified code, hashes, raw URLs)
  if (!trimmed.includes(' ') && trimmed.length > 48) {
    return true;
  }

  return false;
}

function cleanInlineNoise(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/https?:\/\/([^\s/]+)[^\s)]*/gi, '$1')
    .replace(/`([^`\n]+)`/g, (_m, inner: string) => {
      const clean = inner.trim();
      if (!clean || clean.length > 36 || /[{};=<>\\]/.test(clean) || INTERNAL_PATH_RE.test(clean)) {
        return '';
      }
      return clean;
    })
    .replace(INLINE_HTML_TAG_RE, ' ')
    .replace(UUID_OR_HASH_RE, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\s*(?:=>|->)\s*/g, ' — ')
    .replace(/:\s*$/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function polishFlexibleThought(text: string): string {
  let out = text
    // Strip noisy micro coordinate ranges / gain tokens while keeping the real subject words intact
    .replace(/\b[xywh]\s*=\s*[\d.\-~]+\b/gi, '')
    .replace(/\bgain\s+\.?\d+(?:\.\d+)?\b/gi, '')
    .replace(/\b~?\d{1,4}\s*x\s*\d{1,4}\b/gi, '')
    .replace(/\b\d+(?:\.\d+)?\s*(?:->|—)\s*\d+(?:\.\d+)?\b/g, '')
    // Clean up extra punctuation left by removed numeric tokens
    .replace(/\(\s*\)/g, '')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/^[,;—\-\s]+|[,;—\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!out) return '';
  // Capitalize first letter cleanly for readable timeline presentation
  out = out.charAt(0).toUpperCase() + out.slice(1);
  return out;
}

function condenseStepText(text: string, maxLength = 155): string {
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
  if (sentenceEnd >= 48) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }

  const wordEnd = slice.lastIndexOf(' ');
  if (wordEnd >= 48) {
    return `${slice.slice(0, wordEnd).replace(/[,:;—-]+$/, '').trim()}…`;
  }

  return `${slice.trim()}…`;
}

function splitLongProseBlock(block: string): string[] {
  const normalized = block.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 165) return [normalized];

  const sentences = normalized
    .split(/(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Ý0-9"'([])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (sentences.length <= 1) return [normalized];
  return sentences.slice(0, 4);
}

export function sanitizeThoughtBlocks(rawTexts: string[], maxSteps = 8): string[] {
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

    // 1. Strip metadata envelopes, fenced code, and raw XML/HTML/script blocks
    const stripped = raw
      .replace(AIS_META_RE, '\n')
      .replace(FENCED_CODE_RE, '\n')
      .replace(BLOCK_TAG_RE, '\n');

    // 2. Preserve natural paragraphs, headings, and bullets dynamically without replacing with locked templates
    const safeBlocks: string[] = [];
    let currentParagraph: string[] = [];

    const flushParagraph = () => {
      if (currentParagraph.length > 0) {
        safeBlocks.push(currentParagraph.join(' '));
        currentParagraph = [];
      }
    };

    for (const rawLine of stripped.split('\n')) {
      const trimmedRaw = rawLine.trim();
      const isBulletOrNumber = /^(?:[-*•]+|\d+[.)])\s+/.test(trimmedRaw);
      const isBoldHeading = /^\*\*[^*]{4,80}\*\*[:.]?\s*$/.test(trimmedRaw);
      const isMdHeading = /^#{1,4}\s+/.test(trimmedRaw);

      const cleanedLine = cleanInlineNoise(
        rawLine.replace(/^\s*(?:[-*•]+|\d+[.)])\s+/, '').replace(/\*\*/g, ''),
      );

      if (!cleanedLine || isLikelyTechnicalLine(cleanedLine)) {
        flushParagraph();
        continue;
      }

      if (isBulletOrNumber || isBoldHeading || isMdHeading) {
        flushParagraph();
        safeBlocks.push(cleanedLine);
      } else {
        currentParagraph.push(cleanedLine);
      }
    }
    flushParagraph();

    for (const block of safeBlocks) {
      for (const unit of splitLongProseBlock(block)) {
        const polished = polishFlexibleThought(unit);
        if (!polished || polished.length < 10 || DANGLING_HEADER_RE.test(polished)) {
          continue;
        }
        // Require at least 2 real words so stray fragments never slip in
        if (polished.split(/\s+/).length < 2) continue;

        const condensed = condenseStepText(polished, 155);
        if (condensed.length >= 10) {
          if (pushUnique(condensed)) return results;
        }
      }
    }
  }

  return results;
}

export function extractStructuredThoughtSteps(rawTexts: string[], maxSteps = 8): string[] {
  const combined = rawTexts.filter(Boolean).join('\n\n').trim();
  if (!combined) return [];

  const stripped = combined
    .replace(AIS_META_RE, '\n')
    .replace(FENCED_CODE_RE, '\n')
    .replace(BLOCK_TAG_RE, '\n');

  const lines = stripped.split('\n');
  const sections: Array<{ heading?: string; body: string[] }> = [];
  let current: { heading?: string; body: string[] } = { body: [] };

  const pushCurrent = () => {
    if (current.heading || current.body.length > 0) {
      sections.push(current);
    }
    current = { body: [] };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Standalone bold or markdown heading: "## Analisis", "**Rancangan State:**"
    const standaloneMatch = /^(?:\*\*([^*]{3,80})\*\*[:.]?|#{1,4}\s+(.{3,80}))$/.exec(trimmed);
    if (standaloneMatch) {
      const title = sanitizeThoughtSummaryLabel((standaloneMatch[1] || standaloneMatch[2] || '').trim());
      if (title) {
        pushCurrent();
        current.heading = title;
        continue;
      }
    }

    // 2. Inline lead-in heading: "- **Desain UI**: menggunakan layout asimetris..." or "**Arsitektur:** ..."
    const inlineLeadMatch = /^(?:[-*•]+|\d+[.)])?\s*\*\*([^*]{3,60})\*\*\s*[:—-]\s+(.+)$/.exec(trimmed);
    if (inlineLeadMatch) {
      const title = sanitizeThoughtSummaryLabel(inlineLeadMatch[1].trim());
      const rest = inlineLeadMatch[2].trim();
      if (title) {
        pushCurrent();
        current.heading = title;
        if (rest) current.body.push(rest);
        continue;
      }
    }

    current.body.push(rawLine);
  }
  pushCurrent();

  const hasStructuredHeadings = sections.some((s) => Boolean(s.heading));
  if (!hasStructuredHeadings) {
    return sanitizeThoughtBlocks(rawTexts, maxSteps);
  }

  const out: string[] = [];
  const seen = new Set<string>();

  const pushStep = (step: string): boolean => {
    const clean = step.trim();
    if (!clean) return false;
    const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    out.push(clean);
    return out.length >= maxSteps;
  };

  for (const sec of sections) {
    const bodySteps = sec.body.length > 0 ? sanitizeThoughtBlocks([sec.body.join('\n')], 3) : [];
    if (sec.heading) {
      const firstBody = bodySteps[0];
      const headingKey = sec.heading.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const firstKey = firstBody ? firstBody.toLowerCase().replace(/[^a-z0-9]+/g, '') : '';
      const distinctInsight =
        firstBody && firstKey && !firstKey.startsWith(headingKey) && !headingKey.startsWith(firstKey);

      const leadLabel = distinctInsight
        ? condenseStepText(`${sec.heading} — ${firstBody.charAt(0).toLowerCase()}${firstBody.slice(1)}`, 155)
        : sec.heading;
      if (pushStep(leadLabel)) return out;

      const extraStartIdx = distinctInsight ? 1 : 0;
      for (let idx = extraStartIdx; idx < bodySteps.length; idx += 1) {
        if (pushStep(bodySteps[idx])) return out;
      }
    } else {
      for (const b of bodySteps) {
        if (pushStep(b)) return out;
      }
    }
  }

  return out.length > 0 ? out : sanitizeThoughtBlocks(rawTexts, maxSteps);
}

export function sanitizeThoughtSummaryLabel(text: string): string {
  if (!text) return '';
  const stripped = text
    .replace(AIS_META_RE, ' ')
    .replace(FENCED_CODE_RE, ' ')
    .replace(BLOCK_TAG_RE, ' ');
  const cleaned = cleanInlineNoise(stripped);
  if (!cleaned || isLikelyTechnicalLine(cleaned)) {
    return '';
  }
  const polished = polishFlexibleThought(cleaned);
  if (!polished) return '';
  return condenseStepText(polished, 110);
}
