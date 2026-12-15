import * as cheerio from 'cheerio';
import { fetchWithSafeRedirects } from './horus-web-tools.ts';

// Dikerjakan di server supaya layar HP pemilik tidak perlu disentuh.
export async function phoneWebSearch(query: string): Promise<string> {
  const q = query.slice(0, 200);
  try {
    const res = await fetch('https://mcp.exa.ai/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'web_search_exa', arguments: { query: q, numResults: 6 } },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const raw = await res.text();
      for (const line of raw.split('\n').filter((l) => l.startsWith('data:'))) {
        try {
          const parsed = JSON.parse(line.slice(5).trim()) as { result?: { content?: Array<{ text?: string }> } };
          const text = parsed.result?.content?.map((c) => c.text || '').join('\n').trim();
          if (text) return text.slice(0, 3500);
        } catch {
          // coba baris berikutnya
        }
      }
    }
  } catch {
    // jatuh ke DuckDuckGo
  }
  try {
    const ddg = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1`, {
      signal: AbortSignal.timeout(10000),
    });
    if (ddg.ok) {
      const data = (await ddg.json()) as { AbstractText?: string; AbstractURL?: string; RelatedTopics?: Array<{ Text?: string; FirstURL?: string }> };
      const lines: string[] = [];
      if (data.AbstractText) lines.push(`${data.AbstractText} (${data.AbstractURL || ''})`);
      for (const t of (data.RelatedTopics || []).slice(0, 6)) if (t.Text && t.FirstURL) lines.push(`- ${t.Text} (${t.FirstURL})`);
      if (lines.length) return lines.join('\n').slice(0, 3500);
    }
  } catch {
    // tidak ada hasil
  }
  return 'Tidak ada hasil pencarian. Coba kata kunci lain, atau cari lewat Chrome di HP.';
}

export async function phoneWebRead(url: string): Promise<string> {
  const page = await fetchWithSafeRedirects(url.slice(0, 500), { accept: 'text/html,*/*', timeoutMs: 15000, maxBytes: 2 * 1024 * 1024 });
  const $ = cheerio.load(page.buffer.toString('utf8'));
  $('script,style,noscript,svg,nav,footer,header,form').remove();
  const title = $('title').first().text().trim();
  const text = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 3500);
  return `${page.finalUrl}\n${title}\n${text}`;
}
