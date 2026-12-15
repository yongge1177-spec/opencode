// Cari GIF dan video: dari kata kunci, atau ambil semua media di sebuah halaman web publik
import * as cheerio from 'cheerio';
import { fetchWithSafeRedirects } from './horus-web-tools.ts';

export type MediaKind = 'gif' | 'video' | 'all';

export interface MediaResult {
  title: string;
  url: string;
  type: 'gif' | 'video';
  sourceUrl: string;
  sourceDomain: string;
}

const MEDIA_PATH = /\.(gif|mp4|webm)$/i;

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function toResult(raw: string | undefined, base: string, title: string, sourceUrl = base): MediaResult | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim(), base);
    if (!/^https?:$/.test(url.protocol) || !MEDIA_PATH.test(url.pathname)) return null;
    return {
      title: title.replace(/\s+/g, ' ').trim().slice(0, 100),
      url: url.toString(),
      type: /\.gif$/i.test(url.pathname) ? 'gif' : 'video',
      sourceUrl,
      sourceDomain: domainOf(sourceUrl),
    };
  } catch {
    return null;
  }
}

async function getText(url: string, accept?: string): Promise<{ text: string; finalUrl: string; contentType: string }> {
  const res = await fetchWithSafeRedirects(url, { accept, timeoutMs: 12000, maxBytes: 6 * 1024 * 1024 });
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  return { text: res.buffer.toString('utf8'), finalUrl: res.finalUrl, contentType: res.contentType };
}

export async function extractPageMedia(pageUrl: string): Promise<MediaResult[]> {
  const page = await getText(pageUrl);
  const $ = cheerio.load(page.text);
  const title = $('title').first().text() || domainOf(page.finalUrl);
  const out: MediaResult[] = [];
  const add = (raw: string | undefined, label?: string) => {
    const item = toResult(raw, page.finalUrl, label || title);
    if (item) out.push(item);
  };
  $('meta[property^="og:video"], meta[property="og:image"], meta[name="twitter:player:stream"]').each((_, el) => add($(el).attr('content')));
  $('video, video source').each((_, el) => {
    add($(el).attr('src'));
    add($(el).attr('data-src'));
  });
  $('img').each((_, el) => {
    add($(el).attr('src'), $(el).attr('alt'));
    add($(el).attr('data-src'), $(el).attr('alt'));
  });
  $('a[href]').each((_, el) => add($(el).attr('href')));
  // alamat media yang hanya ada di dalam JSON/script halaman
  const inline = page.text.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').match(/https?:\/\/[^\s"'<>\\)]+\.(?:gif|mp4|webm)(?:\?[^\s"'<>\\)]*)?/gi);
  for (const raw of inline || []) add(raw);
  return out;
}

async function bingGifs(query: string): Promise<MediaResult[]> {
  const url = `https://www.bing.com/images/search?q=${encodeURIComponent(`${query} gif`)}&qft=+filterui:photo-animatedgif&form=IRFLTR&first=1&adlt=strict`;
  const { text } = await getText(url);
  const $ = cheerio.load(text);
  const out: MediaResult[] = [];
  $('a.iusc').each((_, el) => {
    try {
      const meta = JSON.parse($(el).attr('m') || '{}') as { murl?: string; purl?: string; t?: string };
      const item = toResult(meta.murl, url, meta.t || query, meta.purl || meta.murl);
      if (item?.type === 'gif') out.push(item);
    } catch {
      // entri rusak: lewati
    }
  });
  return out;
}

async function wikimedia(query: string, filter: string): Promise<MediaResult[]> {
  const api =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=10' +
    `&gsrsearch=${encodeURIComponent(`${filter} ${query}`)}&prop=imageinfo&iiprop=url%7Csize`;
  const { text } = await getText(api, 'application/json');
  const data = JSON.parse(text) as {
    query?: { pages?: Record<string, { title: string; imageinfo?: Array<{ url: string; descriptionurl: string; size: number }> }> };
  };
  return Object.values(data.query?.pages || {}).flatMap((p) => {
    const info = p.imageinfo?.[0];
    if (!info || info.size > 15 * 1024 * 1024) return [];
    const item = toResult(info.url, api, p.title.replace(/^File:|\.\w+$/g, ''), info.descriptionurl);
    return item ? [item] : [];
  });
}

// Video stok gratis
async function mixkit(query: string): Promise<MediaResult[]> {
  const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) return [];
  return (await extractPageMedia(`https://mixkit.co/free-stock-video/${slug}/`)).filter((m) => m.type === 'video');
}

export async function searchMedia(options: { query?: string; pageUrl?: string; kind?: MediaKind; limit?: number }): Promise<MediaResult[]> {
  const kind = options.kind || 'all';
  const limit = Math.min(Math.max(options.limit || 8, 1), 16);
  const query = (options.query || '').replace(/\s+/g, ' ').trim().slice(0, 120);

  let batches: MediaResult[][];
  if (options.pageUrl) {
    batches = [await extractPageMedia(options.pageUrl)];
  } else {
    if (!query) return [];
    const tasks: Array<Promise<MediaResult[]>> = [];
    if (kind !== 'video') tasks.push(bingGifs(query), wikimedia(query, 'filemime:image/gif'));
    if (kind !== 'gif') tasks.push(mixkit(query), wikimedia(query, 'filetype:video'));
    // satu sumber gagal tidak menggagalkan yang lain
    batches = (await Promise.allSettled(tasks)).map((r) => {
      if (r.status === 'fulfilled') return r.value;
      console.warn('[horus-media]', r.reason instanceof Error ? r.reason.message : r.reason);
      return [];
    });
  }

  const out: MediaResult[] = [];
  const seen = new Set<string>();
  const longest = Math.max(0, ...batches.map((b) => b.length));
  for (let i = 0; i < longest && out.length < limit; i += 1) {
    for (const batch of batches) {
      const item = batch[i];
      if (!item || out.length >= limit || seen.has(item.url) || (kind !== 'all' && item.type !== kind)) continue;
      seen.add(item.url);
      out.push(item);
    }
  }
  return out;
}
