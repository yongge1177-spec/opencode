import type { Part } from './opencode';

export type ActivityBlock =
  | { kind: 'text'; part: Extract<Part, { type: 'text' }> }
  | { kind: 'activity'; index: number; parts: Part[] };

const THINK_TAG_RE = /<(think|thinking|thought)>([\s\S]*?)(?:<\/\1>|$)/gi;

export function stripInlineThoughtTags(text: string): string {
  if (!text || !/<(?:think|thinking|thought)>/i.test(text)) return text;
  return text.replace(THINK_TAG_RE, '').trim();
}

export function normalizeThoughtParts(parts: Part[]): Part[] {
  const out: Part[] = [];

  for (const part of parts) {
    if (!part) continue;
    if (part.type !== 'text' || part.synthetic || !part.text) {
      out.push(part);
      continue;
    }

    const raw = part.text;
    if (!/<(?:think|thinking|thought)>/i.test(raw)) {
      out.push(part);
      continue;
    }

    const regex = new RegExp(THINK_TAG_RE.source, 'gi');
    let lastIdx = 0;
    let chunkIdx = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(raw)) !== null) {
      const before = raw.slice(lastIdx, match.index).trim();
      if (before) {
        out.push({
          ...part,
          id: `${part.id}-txt-${chunkIdx}`,
          text: before,
        });
        chunkIdx += 1;
      }

      const innerThought = (match[2] || '').trim();
      if (innerThought) {
        out.push({
          id: `${part.id}-think-${chunkIdx}`,
          sessionID: part.sessionID,
          messageID: part.messageID,
          type: 'reasoning',
          text: innerThought,
          time: { start: Date.now() },
        } as Part);
        chunkIdx += 1;
      }

      lastIdx = match.index + match[0].length;
    }

    const after = raw.slice(lastIdx).trim();
    if (after) {
      out.push({
        ...part,
        id: chunkIdx === 0 ? part.id : `${part.id}-txt-${chunkIdx}`,
        text: after,
      });
    }
  }

  return out;
}

/** Pecah pesan sesuai urutan: aktivitas → teks → aktivitas, supaya tiap baris punya tugasnya sendiri. */
export function splitActivityBlocks(parts: Part[]): ActivityBlock[] {
  const normalized = normalizeThoughtParts(parts);
  const blocks: ActivityBlock[] = [];
  let index = 0;

  for (const part of normalized) {
    if (part.type === 'text') {
      if (part.text?.trim() && !part.synthetic) blocks.push({ kind: 'text', part });
      continue;
    }
    if (part.type !== 'reasoning' && part.type !== 'tool') continue;

    const last = blocks[blocks.length - 1];
    if (last?.kind === 'activity') last.parts.push(part);
    else blocks.push({ kind: 'activity', index: index++, parts: [part] });
  }

  return blocks;
}
