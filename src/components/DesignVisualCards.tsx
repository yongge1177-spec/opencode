import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Expand, Palette, Sparkles, X } from 'lucide-react';

export interface PaletteOptionItem {
  name: string;
  mood?: string;
  colors: string[];
}

export interface UiReferenceSpec {
  title: string;
  style?: string;
  palette: string[];
  html: string;
}

export function extractHexColors(text: string): string[] {
  const matches = text.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  const valid = matches.filter((hex) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(hex));
  return Array.from(new Set(valid.map((h) => h.toUpperCase()))).slice(0, 6);
}

function parsePaletteBlock(raw: string, hintTitle?: string): PaletteOptionItem[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const items: PaletteOptionItem[] = [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const name = typeof obj.name === 'string' ? obj.name.trim() : hintTitle || 'Palet Warna';
      const mood =
        typeof obj.mood === 'string'
          ? obj.mood.trim()
          : typeof obj.description === 'string'
            ? obj.description.trim()
            : '';
      const rawColors = Array.isArray(obj.colors)
        ? obj.colors
        : Array.isArray(obj.palette)
          ? obj.palette
          : [];
      const colors = rawColors
        .map((c) => String(c).trim())
        .filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c));
      if (colors.length > 0) {
        items.push({ name, mood, colors });
      }
    }
    if (items.length > 0) return items;
  } catch {
    // Fallback line parser: "Name | #111111, #222222 | Mood"
  }

  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  const parsedLines: PaletteOptionItem[] = [];
  for (const line of lines) {
    const colors = extractHexColors(line);
    if (colors.length === 0) continue;
    const parts = line.split('|').map((p) => p.trim());
    const cleanName = (parts[0] || hintTitle || 'Palet Warna')
      .replace(/#[0-9a-fA-F]{3,8}\b/g, '')
      .replace(/^[-*•\d.]+\s*/, '')
      .trim();
    const mood = parts.length >= 3 ? parts.slice(2).join(' · ') : '';
    parsedLines.push({
      name: cleanName || `Palet ${parsedLines.length + 1}`,
      mood,
      colors,
    });
  }
  return parsedLines;
}

function parseUiReferenceBlock(raw: string, hintTitle?: string): UiReferenceSpec | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const html = typeof obj.html === 'string' ? obj.html : '';
      if (html.trim()) {
        const title = typeof obj.title === 'string' ? obj.title.trim() : hintTitle || 'Referensi UI';
        const style = typeof obj.style === 'string' ? obj.style.trim() : '';
        const palette = Array.isArray(obj.palette)
          ? obj.palette.map((c) => String(c).trim()).filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c))
          : extractHexColors(html);
        return { title, style, palette, html };
      }
    } catch {
      // fall through to HTML mode
    }
  }

  const hintParts = (hintTitle || '').split('|').map((s) => s.trim()).filter(Boolean);
  const title = hintParts[0] || 'Referensi UI';
  let style = '';
  let palette: string[] = [];

  for (const part of hintParts.slice(1)) {
    const hexes = extractHexColors(part);
    if (hexes.length > 0) {
      palette = hexes;
    } else if (!style) {
      style = part;
    }
  }

  if (palette.length === 0) {
    palette = extractHexColors(trimmed);
  }

  return {
    title,
    style,
    palette,
    html: trimmed,
  };
}

function wrapMockupHtml(fragmentOrDoc: string): string {
  const lower = fragmentOrDoc.trimStart().toLowerCase();
  if (lower.startsWith('<!doctype') || lower.startsWith('<html')) {
    return fragmentOrDoc;
  }
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        min-height: 100%;
        font-family: 'Plus Jakarta Sans', 'DM Sans', system-ui, -apple-system, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
    </style>
  </head>
  <body>
    ${fragmentOrDoc}
  </body>
</html>`;
}

export function PaletteShowcaseCard({
  rawContent,
  hintTitle,
  onSelectPalette,
  disabled,
}: {
  rawContent: string;
  hintTitle?: string;
  onSelectPalette?: (text: string) => void;
  disabled?: boolean;
}) {
  const palettes = useMemo(() => parsePaletteBlock(rawContent, hintTitle), [rawContent, hintTitle]);
  const [pickedName, setPickedName] = useState<string | null>(null);

  if (palettes.length === 0) return null;

  return (
    <div className="my-2.5 grid min-w-0 max-w-full grid-cols-1 sm:grid-cols-2 gap-2.5">
      {palettes.map((pal, idx) => {
        const isPicked = pickedName === pal.name;
        return (
          <motion.div
            key={`${pal.name}-${idx}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: Math.min(idx * 0.04, 0.16) }}
            whileHover={{ y: -2 }}
            className={`overflow-hidden rounded-2xl border transition-colors ${
              isPicked
                ? 'border-zinc-900 dark:border-white ring-1 ring-zinc-900 dark:ring-white bg-white dark:bg-zinc-900'
                : 'border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90'
            }`}
          >
            {/* Color Swatch Strip */}
            <div className="flex h-14 w-full overflow-hidden border-b border-zinc-100 dark:border-zinc-800">
              {pal.colors.map((hex, cIdx) => (
                <div
                  key={`${hex}-${cIdx}`}
                  style={{ backgroundColor: hex }}
                  className="flex-1 hover:flex-[1.35] h-full relative group transition-all duration-200"
                  title={hex}
                />
              ))}
            </div>

            <div className="p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Palette className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <h4 className="truncate font-display text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                      {pal.name}
                    </h4>
                  </div>
                  {pal.mood && (
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">
                      {pal.mood}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {pal.colors.map((hex, cIdx) => (
                  <span
                    key={`${hex}-chip-${cIdx}`}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 font-mono text-[10.5px] text-zinc-700 dark:text-zinc-300"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/10"
                      style={{ backgroundColor: hex }}
                    />
                    {hex}
                  </span>
                ))}
              </div>

              {onSelectPalette && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={disabled}
                  onClick={() => {
                    setPickedName(pal.name);
                    onSelectPalette(
                      `Saya pilih palet warna "${pal.name}" (${pal.colors.join(', ')}).`,
                    );
                  }}
                  className={`flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors disabled:opacity-50 ${
                    isPicked
                      ? 'bg-emerald-600 text-white'
                      : 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                  }`}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={isPicked ? 'picked' : 'pick'}
                      initial={{ opacity: 0, scale: 0.85 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.85 }}
                      transition={{ duration: 0.14 }}
                      className="inline-flex items-center gap-1.5"
                    >
                      {isPicked && <Check className="h-3.5 w-3.5" />}
                      <span>{isPicked ? 'Palet Dipilih' : 'Pilih Palet Ini'}</span>
                    </motion.span>
                  </AnimatePresence>
                </motion.button>
              )}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

export function UiReferenceCard({
  rawContent,
  hintTitle,
  onSelectReference,
  disabled,
}: {
  rawContent: string;
  hintTitle?: string;
  onSelectReference?: (text: string) => void;
  disabled?: boolean;
}) {
  const spec = useMemo(() => parseUiReferenceBlock(rawContent, hintTitle), [rawContent, hintTitle]);
  const [expanded, setExpanded] = useState(false);
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const wrappedHtml = useMemo(() => (spec ? wrapMockupHtml(spec.html) : ''), [spec]);

  if (!spec) return null;

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="my-2.5 min-w-0 max-w-full overflow-hidden rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs"
      >
        {/* Scaled Live Visual Mockup */}
        <div
          onClick={() => setExpanded(true)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setExpanded(true);
            }
          }}
          aria-label={`Perbesar referensi UI ${spec.title}`}
          className="group relative h-48 w-full cursor-pointer overflow-hidden border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950"
        >
          <iframe
            title={`Referensi ${spec.title}`}
            srcDoc={wrappedHtml}
            sandbox=""
            className="pointer-events-none h-[200%] w-[200%] origin-top-left scale-50 group-hover:scale-[0.515] transition-transform duration-300 border-0 bg-white"
          />
          <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-zinc-900/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md transition-transform group-hover:scale-105">
            <Expand className="h-3 w-3" />
            <span>Perbesar</span>
          </span>
        </div>

        {/* Metadata & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
                {spec.title}
              </span>
              {spec.style && (
                <span className="shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300">
                  {spec.style}
                </span>
              )}
            </div>
            {spec.palette.length > 0 && (
              <div className="mt-1.5 flex items-center gap-1.5">
                {spec.palette.slice(0, 5).map((hex, i) => (
                  <span
                    key={`${hex}-${i}`}
                    className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20"
                    style={{ backgroundColor: hex }}
                    title={hex}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setExpanded(true)}
              className="min-h-[36px] rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200"
            >
              Lihat
            </motion.button>
            {onSelectReference && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                disabled={disabled}
                onClick={() => {
                  setPicked(true);
                  const palSuffix =
                    spec.palette.length > 0 ? ` dengan palet ${spec.palette.join(', ')}` : '';
                  onSelectReference(
                    `Saya pilih referensi UI "${spec.title}"${palSuffix}.`,
                  );
                }}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  picked
                    ? 'bg-emerald-600 text-white'
                    : 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                }`}
              >
                {picked ? <Check className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>{picked ? 'Dipilih' : 'Pilih UI Ini'}</span>
              </motion.button>
            )}
          </div>
        </div>
      </motion.div>

      <AnimatePresence>
        {expanded &&
          createPortal(
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-0 z-[100] flex flex-col bg-white dark:bg-[#0B0F17]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {spec.title}
                  </span>
                  {spec.palette.length > 0 && (
                    <div className="hidden sm:flex items-center gap-1">
                      {spec.palette.slice(0, 5).map((hex, i) => (
                        <span
                          key={`${hex}-modal-${i}`}
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {onSelectReference && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      disabled={disabled}
                      onClick={() => {
                        setPicked(true);
                        setExpanded(false);
                        const palSuffix =
                          spec.palette.length > 0 ? ` dengan palet ${spec.palette.join(', ')}` : '';
                        onSelectReference(
                          `Saya pilih referensi UI "${spec.title}"${palSuffix}.`,
                        );
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Pilih UI Ini</span>
                    </motion.button>
                  )}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => setExpanded(false)}
                    aria-label="Tutup preview referensi"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"
                  >
                    <X className="h-4 w-4" />
                  </motion.button>
                </div>
              </div>
              <div className="flex-1 overflow-auto bg-zinc-100 dark:bg-zinc-950 p-3 flex justify-center">
                <iframe
                  title={`Full Referensi ${spec.title}`}
                  srcDoc={wrappedHtml}
                  sandbox=""
                  className="h-full w-full max-w-[430px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white shadow-sm"
                />
              </div>
            </motion.div>,
            document.body,
          )}
      </AnimatePresence>
    </>
  );
}
