import type { Part } from './opencode';

type ToolPart = Extract<Part, { type: 'tool' }>;

// Host bawaan halaman (skema, font, CDN pustaka) yang bukan "situs yang dikunjungi"
const IGNORED_HOSTS = /(^|\.)(w3\.org|schema\.org|gstatic\.com|googleapis\.com|localhost)$/i;

function toHost(raw: string): string {
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (!host.includes('.') || /^[\d.]+$/.test(host) || IGNORED_HOSTS.test(host)) return '';
    return host;
  } catch {
    return '';
  }
}

/** Kumpulkan domain unik yang dicari/dibuka oleh sekelompok tool web. */
export function collectWebSites(tools: ToolPart[]): string[] {
  const hosts = new Set<string>();

  for (const tool of tools) {
    const state = tool.state as { input?: unknown; output?: unknown } | undefined;
    const input = JSON.stringify(state?.input ?? {});
    let urls = input.match(/https?:\/\/[^\s"'<>\\)\]]+/g) || [];

    // Tool pencarian tidak punya URL di input, jadi ambil dari hasilnya
    if (urls.length === 0 && /search/i.test(tool.tool || '') && typeof state?.output === 'string') {
      urls = state.output.match(/https?:\/\/[^\s"'<>\\)\]]+/g) || [];
    }

    for (const url of urls) {
      const host = toHost(url);
      if (host) hosts.add(host);
    }
  }

  return [...hosts];
}
