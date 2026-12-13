import type { Part } from './opencode';

export type ActivityBlock =
  | { kind: 'text'; part: Extract<Part, { type: 'text' }> }
  | { kind: 'activity'; index: number; parts: Part[] };

/** Pecah pesan sesuai urutan: aktivitas → teks → aktivitas, supaya tiap baris punya tugasnya sendiri. */
export function splitActivityBlocks(parts: Part[]): ActivityBlock[] {
  const blocks: ActivityBlock[] = [];
  let index = 0;

  for (const part of parts) {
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
