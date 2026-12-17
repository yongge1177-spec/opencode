import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// BlockList juga menangkap bentuk IPv4-mapped (mis. ::ffff:7f00:1) yang lolos kalau dicek pakai teks
const BLOCKED_NETS = new net.BlockList();
for (const [subnet, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) BLOCKED_NETS.addSubnet(subnet, prefix, 'ipv4');
for (const [subnet, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) BLOCKED_NETS.addSubnet(subnet, prefix, 'ipv6');

export function isBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (!family) return true;
  return BLOCKED_NETS.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

export function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !h ||
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost')
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isBlockedIp(h);
  }
  return false;
}

export async function assertPublicWebUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('Local or private network URLs are blocked.');
  }
  try {
    const records = await dns.lookup(parsed.hostname, { all: true });
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error('Target domain resolves to a private or loopback IP.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private or loopback IP')) {
      throw err;
    }
    // If DNS lookup fails transiently, fetch will handle host resolution safely
  }
  return parsed;
}

export function inferSmartReferer(targetUrl: string): string | undefined {
  try {
    const u = new URL(targetUrl);
    const host = u.hostname.toLowerCase();
    if (host.includes('pinimg.com') || host.includes('pinterest.')) {
      return 'https://www.pinterest.com/';
    }
    if (host.includes('pximg.net')) {
      return 'https://www.pixiv.net/';
    }
    return `${u.origin}/`;
  } catch {
    return undefined;
  }
}

export async function fetchWithSafeRedirects(
  rawUrl: string,
  options?: {
    accept?: string;
    referer?: string;
    timeoutMs?: number;
    maxBytes?: number;
  },
): Promise<{
  finalUrl: string;
  status: number;
  contentType: string;
  buffer: Buffer;
}> {
  let currentUrl = (await assertPublicWebUrl(rawUrl)).toString();
  const timeoutMs = options?.timeoutMs ?? 15000;
  const maxBytes = options?.maxBytes ?? 8 * 1024 * 1024;
  const deadline = Date.now() + timeoutMs;

  for (let hop = 0; hop < 6; hop += 1) {
    const remaining = Math.max(1500, deadline - Date.now());
    const referer = options?.referer || inferSmartReferer(currentUrl);
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_USER_AGENT,
      Accept:
        options?.accept ||
        'text/html,application/xhtml+xml,application/xml;q=0.9,text/css,application/javascript,*/*;q=0.8',
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      'Cache-Control': 'no-cache',
    };
    if (referer) headers.Referer = referer;

    const res = await fetch(currentUrl, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect (${res.status}) without Location header`);
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertPublicWebUrl(nextUrl)).toString();
      continue;
    }

    const contentType = (res.headers.get('content-type') || '').trim();
    const lenHeader = Number(res.headers.get('content-length') || '0');
    if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
      throw new Error(`Response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
    }

    const arr = await res.arrayBuffer();
    if (arr.byteLength > maxBytes) {
      throw new Error(`Response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
    }

    return {
      finalUrl: currentUrl,
      status: res.status,
      contentType,
      buffer: Buffer.from(arr),
    };
  }

  throw new Error('Too many redirects');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function resolveAbsUrl(raw: string | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(?:data:|blob:|javascript:|mailto:|tel:|#)/i.test(trimmed)) {
    return null;
  }
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

function pickBestSrcsetUrl(srcset: string | undefined, baseUrl: string): string | null {
  if (!srcset) return null;
  const candidates = srcset
    .split(',')
    .map((entry) => {
      const parts = entry.trim().split(/\s+/);
      const urlPart = parts[0];
      const desc = parts[1] || '';
      let weight = 1;
      if (desc.endsWith('w')) weight = Number.parseFloat(desc) || 1;
      else if (desc.endsWith('x')) weight = (Number.parseFloat(desc) || 1) * 1000;
      return { urlPart, weight };
    })
    .filter((c) => Boolean(c.urlPart))
    .sort((a, b) => b.weight - a.weight);

  for (const c of candidates) {
    const abs = resolveAbsUrl(c.urlPart, baseUrl);
    if (abs) return abs;
  }
  return null;
}

export function upgradePinterestImageUrl(rawUrl: string): string {
  if (!/i\.pinimg\.com/i.test(rawUrl)) return rawUrl;
  return rawUrl.replace(
    /(https?:\/\/i\.pinimg\.com\/)(?:75x75_RS|136x136|170x|236x|474x|564x)\//i,
    '$1736x/',
  );
}

function extractCssUrls(cssText: string, cssBaseUrl: string): Array<{ url: string; kind: 'font' | 'image' | 'other' }> {
  const results: Array<{ url: string; kind: 'font' | 'image' | 'other' }> = [];
  const seen = new Set<string>();
  const urlRegex = /url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(cssText)) !== null) {
    const raw = match[2];
    const abs = resolveAbsUrl(raw, cssBaseUrl);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    const lower = abs.toLowerCase().split('?')[0];
    let kind: 'font' | 'image' | 'other' = 'other';
    if (/\.(woff2?|ttf|otf|eot)$/.test(lower)) kind = 'font';
    else if (/\.(png|jpe?g|webp|gif|avif|svg|ico)$/.test(lower)) kind = 'image';
    results.push({ url: abs, kind });
  }
  return results;
}

function extractDesignTokens(cssSamples: string[]): {
  colors: string[];
  cssVariables: Array<{ name: string; value: string }>;
  fontFamilies: string[];
} {
  const colorCounts = new Map<string, number>();
  const cssVars = new Map<string, string>();
  const fonts = new Set<string>();

  for (const css of cssSamples) {
    const hexMatches = css.match(/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g) || [];
    for (const hex of hexMatches) {
      const upper = hex.toUpperCase();
      colorCounts.set(upper, (colorCounts.get(upper) || 0) + 1);
    }

    const rgbMatches = css.match(/\brgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi) || [];
    for (const rgb of rgbMatches.slice(0, 40)) {
      colorCounts.set(rgb, (colorCounts.get(rgb) || 0) + 1);
    }

    const varRegex = /(--[a-zA-Z0-9_-]{2,48})\s*:\s*([^;}{]{1,120});/g;
    let vm: RegExpExecArray | null;
    while ((vm = varRegex.exec(css)) !== null && cssVars.size < 45) {
      const name = vm[1].trim();
      const val = vm[2].trim();
      if (name && val && !cssVars.has(name)) {
        cssVars.set(name, val);
      }
    }

    const fontRegex = /font-family\s*:\s*([^;}{]{2,140});/gi;
    let fm: RegExpExecArray | null;
    while ((fm = fontRegex.exec(css)) !== null && fonts.size < 16) {
      const cleaned = fm[1]
        .replace(/!important/gi, '')
        .trim();
      if (cleaned && !cleaned.startsWith('var(')) {
        fonts.add(cleaned);
      }
    }
  }

  const colors = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([c]) => c);

  const cssVariables = Array.from(cssVars.entries()).map(([name, value]) => ({ name, value }));

  return {
    colors,
    cssVariables,
    fontFamilies: Array.from(fonts),
  };
}

function detectWebStack(html: string, $: cheerio.CheerioAPI, scriptUrls: string[], styleUrls: string[]): string[] {
  const stack = new Set<string>();
  const joined = [html.slice(0, 15000), ...scriptUrls, ...styleUrls].join(' ').toLowerCase();

  if ($('#__NEXT_DATA__').length > 0 || joined.includes('/_next/')) stack.add('Next.js');
  if ($('#__NUXT__').length > 0 || joined.includes('/_nuxt/')) stack.add('Nuxt');
  if (joined.includes('react') || $('[data-reactroot]').length > 0) stack.add('React');
  if (joined.includes('vue') || $('[data-v-]').length > 0) stack.add('Vue');
  if (joined.includes('svelte')) stack.add('Svelte');
  if (joined.includes('astro')) stack.add('Astro');
  if (joined.includes('tailwind') || /\b(flex|grid|px-\d|py-\d|bg-zinc|text-slate)\b/.test(html)) {
    stack.add('Tailwind CSS');
  }
  if (joined.includes('bootstrap')) stack.add('Bootstrap');
  if (joined.includes('gsap')) stack.add('GSAP');
  if (joined.includes('three.js') || joined.includes('three.min.js') || joined.includes('three@')) {
    stack.add('Three.js');
  }
  if (joined.includes('framer-motion') || joined.includes('motion')) stack.add('Framer Motion');
  if (joined.includes('shopify') || joined.includes('cdn.shopify.com')) stack.add('Shopify');
  if (joined.includes('wp-content')) stack.add('WordPress');
  if ($('#__PWS_DATA__').length > 0 || joined.includes('pinimg.com')) stack.add('Pinterest');

  return Array.from(stack);
}

function buildDomOutline($: cheerio.CheerioAPI, maxNodes = 80): string {
  const lines: string[] = [];
  const root = $('body').length ? $('body') : $.root();

  function walk(el: cheerio.Cheerio<any>, depth: number): void {
    if (lines.length >= maxNodes || depth > 5) return;
    el.children().each((_idx, child) => {
      if (lines.length >= maxNodes) return;
      if (child.type !== 'tag') return;
      const tag = child.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'path', 'g', 'defs'].includes(tag)) return;

      const $c = $(child);
      const id = $c.attr('id') ? `#${$c.attr('id')}` : '';
      const clsRaw = ($c.attr('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 4);
      const cls = clsRaw.length > 0 ? `.${clsRaw.join('.')}` : '';
      const role = $c.attr('role') ? `[role=${$c.attr('role')}]` : '';
      const directText = $c
        .clone()
        .children()
        .remove()
        .end()
        .text()
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 65);
      const preview = directText ? ` — "${directText}"` : '';
      lines.push(`${'  '.repeat(depth)}<${tag}${id}${cls}${role}>${preview}`);

      if (tag !== 'svg' && $c.children().length > 0) {
        walk($c, depth + 1);
      }
    });
  }

  walk(root, 0);
  return lines.join('\n');
}

export interface InspectWebsiteOptions {
  mode?: 'readable' | 'source' | 'styles_scripts' | 'full';
  selector?: string;
  includeScripts?: boolean;
  maxCssFiles?: number;
  maxJsFiles?: number;
}

export async function inspectWebsite(
  rawUrl: string,
  options: InspectWebsiteOptions = {},
): Promise<string> {
  const mode = options.mode || 'full';
  const fetched = await fetchWithSafeRedirects(rawUrl, { timeoutMs: 18000, maxBytes: 8 * 1024 * 1024 });
  if (fetched.status >= 400) {
    throw new Error(`HTTP ${fetched.status} fetching ${fetched.finalUrl}`);
  }

  const finalUrl = fetched.finalUrl;
  const contentType = fetched.contentType.toLowerCase();
  const rawBody = fetched.buffer.toString('utf8');

  // Direct CSS, JS, JSON, SVG, or plain text file inspection
  if (
    contentType.includes('text/css') ||
    contentType.includes('javascript') ||
    contentType.includes('application/json') ||
    contentType.includes('text/plain') ||
    contentType.includes('image/svg+xml') ||
    /\.(css|js|mjs|ts|tsx|jsx|json|txt|md|svg)(\?|$)/i.test(finalUrl)
  ) {
    const tokens = contentType.includes('css') || finalUrl.endsWith('.css') ? extractDesignTokens([rawBody]) : null;
    const out: string[] = [
      `URL: ${finalUrl}`,
      `Content-Type: ${fetched.contentType || 'text/plain'}`,
      `Size: ${fetched.buffer.length} bytes`,
    ];
    if (tokens && (tokens.colors.length || tokens.cssVariables.length || tokens.fontFamilies.length)) {
      out.push(
        '',
        'CSS Design Tokens:',
        tokens.colors.length ? `- Colors: ${tokens.colors.slice(0, 15).join(', ')}` : '',
        tokens.fontFamilies.length ? `- Fonts: ${tokens.fontFamilies.slice(0, 8).join(' | ')}` : '',
        tokens.cssVariables.length
          ? `- CSS Vars (${tokens.cssVariables.length}): ${tokens.cssVariables
              .slice(0, 15)
              .map((v) => `${v.name}: ${v.value}`)
              .join('; ')}`
          : '',
      );
    }
    out.push('', '--- FILE SOURCE ---', rawBody.slice(0, 32000));
    if (rawBody.length > 32000) {
      out.push(`\n... [Truncated ${rawBody.length - 32000} remaining chars]`);
    }
    return out.filter((l) => l !== undefined).join('\n');
  }

  const $ = cheerio.load(rawBody);
  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';
  const ogImage = resolveAbsUrl(
    $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content'),
    finalUrl,
  );
  const canonical = resolveAbsUrl($('link[rel="canonical"]').attr('href'), finalUrl);

  // If user requested a specific CSS selector
  if (options.selector?.trim()) {
    const matched = $(options.selector.trim());
    const snippets: string[] = [];
    matched.each((idx, el) => {
      if (idx >= 12) return;
      const htmlChunk = $.html(el);
      snippets.push(`[Match ${idx + 1}]\n${htmlChunk.slice(0, 4000)}`);
    });
    return [
      `URL: ${finalUrl}`,
      `Selector: ${options.selector.trim()}`,
      `Matches: ${matched.length}`,
      '',
      snippets.length > 0 ? snippets.join('\n\n') : '(No DOM elements matched this selector)',
    ].join('\n');
  }

  // Extract links
  const links: Array<{ text: string; href: string }> = [];
  const seenHref = new Set<string>();
  $('a[href]').each((_i, el) => {
    if (links.length >= 30) return;
    const abs = resolveAbsUrl($(el).attr('href'), finalUrl);
    if (!abs || seenHref.has(abs)) return;
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    if (label) {
      seenHref.add(abs);
      links.push({ text: label.slice(0, 80), href: abs });
    }
  });

  // Readable text mode
  if (mode === 'readable') {
    const $clone = cheerio.load(rawBody);
    $clone('script, style, noscript, svg').remove();
    const readableText = decodeHtmlEntities($clone('body').text() || $clone.root().text())
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 14000);

    const out = [
      title ? `Title: ${title}` : '',
      description ? `Description: ${description}` : '',
      ogImage ? `OG Image: ${ogImage}` : '',
      `URL: ${finalUrl}`,
      '',
      readableText || '(No readable text extracted)',
    ].filter(Boolean);

    if (links.length > 0) {
      out.push('', 'Links on page:');
      for (const l of links.slice(0, 20)) {
        out.push(`- [${l.text}](${l.href})`);
      }
    }
    return out.join('\n');
  }

  // Collect stylesheets & inline styles
  const styleUrls: string[] = [];
  const seenStyles = new Set<string>();
  $('link[rel]').each((_i, el) => {
    const rel = ($(el).attr('rel') || '').toLowerCase();
    if (rel.includes('stylesheet') || rel === 'preload' && $(el).attr('as') === 'style') {
      const abs = resolveAbsUrl($(el).attr('href'), finalUrl);
      if (abs && !seenStyles.has(abs)) {
        seenStyles.add(abs);
        styleUrls.push(abs);
      }
    }
  });

  const inlineStyles: string[] = [];
  $('style').each((_i, el) => {
    const css = $(el).html()?.trim();
    if (css) inlineStyles.push(css);
  });

  // Collect scripts, inline scripts, hydration data
  const scriptUrls: string[] = [];
  const seenScripts = new Set<string>();
  const inlineScripts: string[] = [];
  const hydrationPayloads: Array<{ label: string; snippet: string }> = [];

  $('script').each((_i, el) => {
    const $s = $(el);
    const src = resolveAbsUrl($s.attr('src'), finalUrl);
    if (src) {
      if (!seenScripts.has(src)) {
        seenScripts.add(src);
        scriptUrls.push(src);
      }
      return;
    }
    const id = $s.attr('id') || '';
    const type = ($s.attr('type') || '').toLowerCase();
    const content = ($s.html() || '').trim();
    if (!content) return;

    if (id === '__NEXT_DATA__' || id === '__PWS_DATA__' || id === '__NUXT_DATA__' || type === 'application/ld+json' || type === 'importmap') {
      hydrationPayloads.push({
        label: id ? `<script id="${id}">` : `<script type="${type}">`,
        snippet: content.slice(0, 4500),
      });
    } else {
      inlineScripts.push(content);
    }
  });

  const stack = detectWebStack(rawBody, $, scriptUrls, styleUrls);

  // Fetch linked CSS & JS in parallel when mode is 'styles_scripts' or 'full'
  const fetchedCssFiles: Array<{ url: string; content: string }> = [];
  const fetchedJsFiles: Array<{ url: string; content: string }> = [];

  if (mode === 'styles_scripts' || mode === 'full') {
    const maxCss = Math.min(options.maxCssFiles ?? 5, 8);
    const maxJs = options.includeScripts === false ? 0 : Math.min(options.maxJsFiles ?? 4, 6);

    const originHost = new URL(finalUrl).hostname;
    const prioritizedJs = [...scriptUrls].sort((a, b) => {
      const aLocal = a.includes(originHost) ? 0 : 1;
      const bLocal = b.includes(originHost) ? 0 : 1;
      return aLocal - bLocal;
    });

    await Promise.all([
      ...styleUrls.slice(0, maxCss).map(async (cssUrl) => {
        try {
          const res = await fetchWithSafeRedirects(cssUrl, {
            accept: 'text/css,*/*;q=0.1',
            referer: finalUrl,
            timeoutMs: 8000,
            maxBytes: 2 * 1024 * 1024,
          });
          if (res.status < 400) {
            fetchedCssFiles.push({ url: cssUrl, content: res.buffer.toString('utf8') });
          }
        } catch {
          // skip failed external stylesheet
        }
      }),
      ...prioritizedJs.slice(0, maxJs).map(async (jsUrl) => {
        try {
          const res = await fetchWithSafeRedirects(jsUrl, {
            accept: 'application/javascript,text/javascript,*/*;q=0.1',
            referer: finalUrl,
            timeoutMs: 8000,
            maxBytes: 2 * 1024 * 1024,
          });
          if (res.status < 400) {
            fetchedJsFiles.push({ url: jsUrl, content: res.buffer.toString('utf8') });
          }
        } catch {
          // skip failed external script
        }
      }),
    ]);
  }

  const allCssTexts = [...inlineStyles, ...fetchedCssFiles.map((f) => f.content)];
  const designTokens = extractDesignTokens(allCssTexts);
  const domOutline = buildDomOutline($, 85);

  const out: string[] = [
    `=== FULL WEBSITE INSPECTION ===`,
    `URL: ${finalUrl}`,
    title ? `Title: ${title}` : '',
    description ? `Description: ${description}` : '',
    canonical ? `Canonical: ${canonical}` : '',
    ogImage ? `OG Image: ${ogImage}` : '',
    stack.length > 0 ? `Detected Tech/Frameworks: ${stack.join(', ')}` : '',
    '',
    '--- DESIGN TOKENS (COLORS, VARS, FONTS) ---',
    `Colors (${designTokens.colors.length}): ${designTokens.colors.join(', ') || 'None detected'}`,
    `Fonts: ${designTokens.fontFamilies.join(' | ') || 'Default browser fonts'}`,
  ];

  if (designTokens.cssVariables.length > 0) {
    out.push(
      `CSS Custom Properties:\n${designTokens.cssVariables
        .slice(0, 25)
        .map((v) => `  ${v.name}: ${v.value}`)
        .join('\n')}`,
    );
  }

  out.push(
    '',
    '--- DOM STRUCTURE OUTLINE ---',
    domOutline || '(Empty body)',
  );

  out.push(
    '',
    `--- LINKED STYLESHEETS (${styleUrls.length}) ---`,
    styleUrls.length > 0 ? styleUrls.map((u, i) => `${i + 1}. ${u}`).join('\n') : '(None)',
    '',
    `--- LINKED SCRIPTS (${scriptUrls.length}) ---`,
    scriptUrls.length > 0 ? scriptUrls.map((u, i) => `${i + 1}. ${u}`).join('\n') : '(None)',
  );

  if (mode === 'source' || mode === 'full') {
    out.push('', '--- RAW HTML (TRUNCATED TO 16KB) ---', rawBody.slice(0, 16000));
  }

  if (inlineStyles.length > 0) {
    const joinedInlineCss = inlineStyles.join('\n\n/* --- next <style> --- */\n\n');
    out.push('', `--- INLINE <STYLE> CSS (${inlineStyles.length} blocks) ---`, joinedInlineCss.slice(0, 10000));
  }

  if (fetchedCssFiles.length > 0) {
    out.push('', '--- EXTERNAL CSS CONTENTS ---');
    for (const cssFile of fetchedCssFiles) {
      out.push(`\n/* FILE: ${cssFile.url} (${cssFile.content.length} chars) */\n${cssFile.content.slice(0, 9000)}`);
    }
  }

  if (hydrationPayloads.length > 0) {
    out.push('', '--- STRUCTURED / HYDRATION DATA (JSON-LD / NEXT / PWS) ---');
    for (const hp of hydrationPayloads.slice(0, 4)) {
      out.push(`\n${hp.label}\n${hp.snippet}`);
    }
  }

  if (inlineScripts.length > 0 && options.includeScripts !== false) {
    const joinedInlineJs = inlineScripts.join('\n\n// --- next <script> ---\n\n');
    out.push('', `--- INLINE JAVASCRIPT (${inlineScripts.length} blocks) ---`, joinedInlineJs.slice(0, 7000));
  }

  if (fetchedJsFiles.length > 0) {
    out.push('', '--- EXTERNAL JAVASCRIPT CONTENTS ---');
    for (const jsFile of fetchedJsFiles) {
      out.push(`\n// FILE: ${jsFile.url} (${jsFile.content.length} chars)\n${jsFile.content.slice(0, 6500)}`);
    }
  }

  if (links.length > 0) {
    out.push('', `--- TOP PAGE LINKS (${links.length}) ---`);
    for (const lnk of links.slice(0, 20)) {
      out.push(`- [${lnk.text}](${lnk.href})`);
    }
  }

  return out.filter((s) => s !== undefined).join('\n').slice(0, 64000);
}

export interface ExtractedAssetItem {
  url: string;
  category: 'image' | 'svg' | 'icon' | 'font' | 'media' | 'stylesheet' | 'script';
  source: string;
  alt?: string;
  suggestedFilename: string;
}

export interface ExtractedAssetsReport {
  pageUrl: string;
  title: string;
  images: ExtractedAssetItem[];
  icons: ExtractedAssetItem[];
  fonts: ExtractedAssetItem[];
  media: ExtractedAssetItem[];
  stylesheets: string[];
  scripts: string[];
  inlineSvgs: Array<{ index: number; label: string; suggestedFilename: string; markup: string }>;
}

function suggestFilenameFromUrl(rawUrl: string, fallbackPrefix: string, fallbackExt: string, idx: number): string {
  try {
    const u = new URL(rawUrl);
    const base = u.pathname.split('/').pop() || '';
    const clean = base.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (clean && /\.[a-z0-9]{2,5}$/i.test(clean)) {
      return clean.slice(0, 64);
    }
  } catch {
    // ignore
  }
  return `${fallbackPrefix}-${idx + 1}.${fallbackExt}`;
}

export async function extractWebAssets(
  rawUrl: string,
  includeCssAssets = true,
): Promise<ExtractedAssetsReport> {
  const fetched = await fetchWithSafeRedirects(rawUrl, { timeoutMs: 18000, maxBytes: 8 * 1024 * 1024 });
  if (fetched.status >= 400) {
    throw new Error(`HTTP ${fetched.status} fetching ${fetched.finalUrl}`);
  }

  const finalUrl = fetched.finalUrl;
  const html = fetched.buffer.toString('utf8');
  const $ = cheerio.load(html);
  const title = $('title').first().text().replace(/\s+/g, ' ').trim();

  const seenUrls = new Set<string>();
  const images: ExtractedAssetItem[] = [];
  const icons: ExtractedAssetItem[] = [];
  const fonts: ExtractedAssetItem[] = [];
  const media: ExtractedAssetItem[] = [];
  const stylesheets: string[] = [];
  const scripts: string[] = [];

  const pushAsset = (
    target: ExtractedAssetItem[],
    raw: string | null | undefined,
    category: ExtractedAssetItem['category'],
    source: string,
    alt?: string,
    fallbackExt = 'png',
    baseForRel = finalUrl,
  ) => {
    let abs = resolveAbsUrl(raw || undefined, baseForRel);
    if (!abs) return;
    if (/i\.pinimg\.com/i.test(abs)) {
      abs = upgradePinterestImageUrl(abs);
    }
    if (seenUrls.has(abs)) return;
    seenUrls.add(abs);
    target.push({
      url: abs,
      category,
      source,
      alt: alt?.trim() || undefined,
      suggestedFilename: suggestFilenameFromUrl(abs, category, fallbackExt, target.length),
    });
  };

  // Meta OG / Twitter images
  pushAsset(images, $('meta[property="og:image"]').attr('content'), 'image', 'og:image', title);
  pushAsset(images, $('meta[name="twitter:image"]').attr('content'), 'image', 'twitter:image', title);

  // Icons & manifests
  $('link[rel]').each((_i, el) => {
    const rel = ($(el).attr('rel') || '').toLowerCase();
    const href = $(el).attr('href');
    if (rel.includes('icon')) {
      pushAsset(icons, href, 'icon', `link:${rel}`, rel, 'png');
    } else if (rel.includes('stylesheet')) {
      const abs = resolveAbsUrl(href, finalUrl);
      if (abs && !stylesheets.includes(abs)) stylesheets.push(abs);
    } else if (rel === 'preload' && $(el).attr('as') === 'font') {
      pushAsset(fonts, href, 'font', 'link:preload-font', undefined, 'woff2');
    }
  });

  // Google Fonts
  $('link[href*="fonts.googleapis.com"], link[href*="use.typekit.net"]').each((_i, el) => {
    pushAsset(fonts, $(el).attr('href'), 'font', 'webfont-stylesheet', 'Web Fonts', 'css');
  });

  // Images: <img>, <picture>, lazy-load attributes
  $('img').each((_i, el) => {
    const $img = $(el);
    const alt = $img.attr('alt') || $img.attr('title') || '';
    const bestSrcset = pickBestSrcsetUrl($img.attr('srcset') || $img.attr('data-srcset'), finalUrl);
    if (bestSrcset) {
      pushAsset(images, bestSrcset, 'image', 'img:srcset', alt);
    }
    for (const attr of ['src', 'data-src', 'data-lazy-src', 'data-original']) {
      const val = $img.attr(attr);
      if (val) pushAsset(images, val, 'image', `img:${attr}`, alt);
    }
  });

  $('picture source').each((_i, el) => {
    const best = pickBestSrcsetUrl($(el).attr('srcset'), finalUrl);
    if (best) pushAsset(images, best, 'image', 'picture:source');
  });

  // Video / Audio
  $('video, audio').each((_i, el) => {
    const $m = $(el);
    const tag = el.tagName.toLowerCase();
    if ($m.attr('poster')) pushAsset(images, $m.attr('poster'), 'image', `${tag}:poster`);
    if ($m.attr('src')) pushAsset(media, $m.attr('src'), 'media', `${tag}:src`, undefined, 'mp4');
    $m.find('source').each((_j, srcEl) => {
      pushAsset(media, $(srcEl).attr('src'), 'media', `${tag}:source`, undefined, 'mp4');
    });
  });

  // Scripts
  $('script[src]').each((_i, el) => {
    const abs = resolveAbsUrl($(el).attr('src'), finalUrl);
    if (abs && !scripts.includes(abs)) scripts.push(abs);
  });

  // Inline SVGs
  const inlineSvgs: ExtractedAssetsReport['inlineSvgs'] = [];
  $('svg').each((idx, el) => {
    if (inlineSvgs.length >= 25) return;
    const $svg = $(el);
    const markup = $.html(el).trim();
    if (markup.length < 40 || markup.length > 40000) return;
    const label =
      $svg.attr('aria-label') ||
      $svg.find('title').first().text().trim() ||
      ($svg.attr('class') || '').split(/\s+/)[0] ||
      `svg-${idx + 1}`;
    const safeStem = label.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || `icon-${idx + 1}`;
    inlineSvgs.push({
      index: idx + 1,
      label: label.slice(0, 60),
      suggestedFilename: `${safeStem.slice(0, 40)}.svg`,
      markup,
    });
  });

  // CSS url(...) from inline styles + style attributes
  $('[style*="url("]').each((_i, el) => {
    const styleVal = $(el).attr('style') || '';
    for (const item of extractCssUrls(styleVal, finalUrl)) {
      if (item.kind === 'font') pushAsset(fonts, item.url, 'font', 'inline-style-url', undefined, 'woff2');
      else pushAsset(images, item.url, item.url.endsWith('.svg') ? 'svg' : 'image', 'inline-style-url');
    }
  });

  $('style').each((_i, el) => {
    for (const item of extractCssUrls($(el).html() || '', finalUrl)) {
      if (item.kind === 'font') pushAsset(fonts, item.url, 'font', 'style-tag-url', undefined, 'woff2');
      else pushAsset(images, item.url, item.url.endsWith('.svg') ? 'svg' : 'image', 'style-tag-url');
    }
  });

  // External CSS url(...) scan
  if (includeCssAssets && stylesheets.length > 0) {
    await Promise.all(
      stylesheets.slice(0, 5).map(async (cssUrl) => {
        try {
          const cssRes = await fetchWithSafeRedirects(cssUrl, {
            accept: 'text/css,*/*;q=0.1',
            referer: finalUrl,
            timeoutMs: 8000,
            maxBytes: 2 * 1024 * 1024,
          });
          if (cssRes.status >= 400) return;
          const cssText = cssRes.buffer.toString('utf8');
          for (const item of extractCssUrls(cssText, cssUrl)) {
            if (item.kind === 'font') {
              pushAsset(fonts, item.url, 'font', 'external-css', undefined, 'woff2', cssUrl);
            } else {
              pushAsset(
                images,
                item.url,
                item.url.endsWith('.svg') ? 'svg' : 'image',
                'external-css',
                undefined,
                'png',
                cssUrl,
              );
            }
          }
        } catch {
          // skip failed css fetch
        }
      }),
    );
  }

  // Extract any direct pinimg URLs embedded in Pinterest hydration JSON scripts
  if (/pinterest\.|pinimg\.com/i.test(html)) {
    const pinRegex = /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x|474x)\/[a-zA-Z0-9_/-]+\.(?:jpg|jpeg|png|webp|gif)/gi;
    const matches = html.match(pinRegex) || [];
    for (const m of matches.slice(0, 40)) {
      pushAsset(images, m, 'image', 'pinterest-pin');
    }
  }

  return {
    pageUrl: finalUrl,
    title,
    images: images.slice(0, 80),
    icons: icons.slice(0, 20),
    fonts: fonts.slice(0, 25),
    media: media.slice(0, 20),
    stylesheets,
    scripts,
    inlineSvgs,
  };
}

export interface InternetImageResult {
  title: string;
  url: string;
  proxyUrl: string;
  thumbnailUrl?: string;
  sourceUrl?: string;
  sourceDomain: string;
  provider: 'pinterest' | 'bing' | 'openverse' | 'wikimedia';
  width?: number;
  height?: number;
}

export interface ImageSearchOptions {
  source?: 'all' | 'pinterest' | 'web' | 'stock';
  limit?: number;
}

function getDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

async function searchBingImagesRaw(
  query: string,
  providerTag: 'pinterest' | 'bing',
  maxItems: number,
): Promise<InternetImageResult[]> {
  const results: InternetImageResult[] = [];
  try {
    const searchUrl = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1&cw=1177&ch=821`;
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return results;
    const html = await res.text();
    const $ = cheerio.load(html);

    $('a.iusc').each((_i, el) => {
      if (results.length >= maxItems) return;
      const mAttr = $(el).attr('m');
      if (!mAttr) return;
      try {
        const meta = JSON.parse(mAttr) as {
          murl?: string;
          turl?: string;
          purl?: string;
          t?: string;
        };
        let imgUrl = meta.murl?.trim();
        if (!imgUrl || !/^https?:\/\//i.test(imgUrl)) return;
        if (isBlockedHostname(new URL(imgUrl).hostname)) return;
        if (/\.svg(\?|$)/i.test(imgUrl)) return;
        imgUrl = upgradePinterestImageUrl(imgUrl);

        const title = (meta.t || $(el).attr('aria-label') || query)
          .replace(/[\uE000-\uF8FF]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 110);

        const sourceUrl = meta.purl?.trim();
        const isPin = /pinterest\.|pinimg\.com/i.test(imgUrl) || /pinterest\./i.test(sourceUrl || '');
        results.push({
          title: title || query,
          url: imgUrl,
          proxyUrl: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
          thumbnailUrl: meta.turl?.trim(),
          sourceUrl,
          sourceDomain: isPin ? 'pinterest.com' : getDomain(sourceUrl || imgUrl),
          provider: isPin ? 'pinterest' : providerTag,
        });
      } catch {
        // ignore malformed metadata json
      }
    });

    // Fallback regex if Bing markup changed
    if (results.length === 0) {
      const murls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&"]+)&quot;/g)].map((m) => m[1]);
      for (const raw of murls.slice(0, maxItems)) {
        const imgUrl = upgradePinterestImageUrl(decodeHtmlEntities(raw));
        if (/\.svg(\?|$)/i.test(imgUrl)) continue;
        results.push({
          title: query,
          url: imgUrl,
          proxyUrl: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
          sourceDomain: getDomain(imgUrl),
          provider: /pinimg\.com/i.test(imgUrl) ? 'pinterest' : providerTag,
        });
      }
    }
  } catch {
    // non-fatal
  }
  return results;
}

async function searchPinterestDirectFallback(query: string, maxItems: number): Promise<InternetImageResult[]> {
  const results: InternetImageResult[] = [];
  try {
    // Also check Exa for pinterest.com URLs and scrape pin pages for high-res images
    const exaRes = await fetch('https://mcp.exa.ai/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'web_search_exa',
          arguments: { query: `site:pinterest.com/pin ${query}`, numResults: 5 },
        },
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!exaRes.ok) return results;
    const raw = await exaRes.text();
    const pinUrls = Array.from(
      new Set((raw.match(/https?:\/\/(?:[a-z]{2}\.)?pinterest\.com\/pin\/[0-9a-zA-Z_-]+/g) || [])),
    ).slice(0, 4);

    await Promise.all(
      pinUrls.map(async (pinUrl) => {
        if (results.length >= maxItems) return;
        try {
          const pinFetch = await fetchWithSafeRedirects(pinUrl, { timeoutMs: 7000, maxBytes: 2 * 1024 * 1024 });
          if (pinFetch.status >= 400) return;
          const html = pinFetch.buffer.toString('utf8');
          const $ = cheerio.load(html);
          const ogImg = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image:src"]').attr('content');
          const pinTitle = $('meta[property="og:title"]').attr('content') || $('title').text().trim() || query;
          if (ogImg && /^https?:\/\//i.test(ogImg)) {
            const cleanUrl = upgradePinterestImageUrl(ogImg.trim());
            results.push({
              title: pinTitle.replace(/\s*\|\s*Pinterest.*$/i, '').slice(0, 110),
              url: cleanUrl,
              proxyUrl: `/api/image-proxy?url=${encodeURIComponent(cleanUrl)}`,
              sourceUrl: pinUrl,
              sourceDomain: 'pinterest.com',
              provider: 'pinterest',
            });
          }
        } catch {
          // ignore individual pin fetch failure
        }
      }),
    );
  } catch {
    // non-fatal
  }
  return results;
}

async function searchOpenverseImages(query: string, maxItems: number): Promise<InternetImageResult[]> {
  const results: InternetImageResult[] = [];
  try {
    const res = await fetch(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.min(maxItems, 10)}&mature=false`,
      {
        headers: { 'User-Agent': 'HorusAgent/2.0' },
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!res.ok) return results;
    const data = (await res.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        thumbnail?: string;
        foreign_landing_url?: string;
        width?: number;
        height?: number;
      }>;
    };
    for (const item of data.results || []) {
      const imgUrl = item.url || item.thumbnail;
      if (!imgUrl || !/^https?:\/\//i.test(imgUrl) || /\.svg(\?|$)/i.test(imgUrl)) continue;
      results.push({
        title: (item.title || query).slice(0, 110),
        url: imgUrl,
        proxyUrl: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
        thumbnailUrl: item.thumbnail,
        sourceUrl: item.foreign_landing_url,
        sourceDomain: getDomain(item.foreign_landing_url || imgUrl),
        provider: 'openverse',
        width: item.width,
        height: item.height,
      });
    }
  } catch {
    // non-fatal
  }
  return results;
}

async function searchWikimediaImages(query: string, maxItems: number): Promise<InternetImageResult[]> {
  const results: InternetImageResult[] = [];
  try {
    const res = await fetch(
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=${Math.min(maxItems, 10)}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=960&format=json`,
      {
        headers: { 'User-Agent': 'HorusAgent/2.0' },
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!res.ok) return results;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              thumburl?: string;
              url?: string;
              mime?: string;
              width?: number;
              height?: number;
              descriptionurl?: string;
            }>;
          }
        >;
      };
    };
    for (const page of Object.values(data.query?.pages || {})) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = (info.mime || '').toLowerCase();
      if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) continue;
      const imgUrl = info.thumburl || info.url;
      if (!imgUrl) continue;
      results.push({
        title: (page.title || query).replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '').slice(0, 110),
        url: imgUrl,
        proxyUrl: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
        sourceUrl: info.descriptionurl,
        sourceDomain: 'commons.wikimedia.org',
        provider: 'wikimedia',
        width: info.width,
        height: info.height,
      });
    }
  } catch {
    // non-fatal
  }
  return results;
}

export async function searchInternetImages(
  rawQuery: string,
  options: ImageSearchOptions = {},
): Promise<InternetImageResult[]> {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!query) return [];

  const source = options.source || 'all';
  const limit = Math.min(Math.max(options.limit || 8, 1), 16);

  const tasks: Array<Promise<InternetImageResult[]>> = [];

  if (source === 'pinterest') {
    const pinQuery = /pinterest/i.test(query) ? query : `${query} pinterest`;
    tasks.push(searchBingImagesRaw(pinQuery, 'pinterest', limit));
    tasks.push(searchPinterestDirectFallback(query, Math.min(limit, 5)));
  } else if (source === 'stock') {
    tasks.push(searchOpenverseImages(query, limit));
    tasks.push(searchWikimediaImages(query, Math.ceil(limit / 2)));
  } else if (source === 'web') {
    tasks.push(searchBingImagesRaw(query, 'bing', limit));
  } else {
    // 'all': combine Pinterest + general Bing web + Openverse/Wikimedia in parallel
    tasks.push(searchBingImagesRaw(`${query} pinterest`, 'pinterest', Math.ceil(limit * 0.6)));
    tasks.push(searchBingImagesRaw(query, 'bing', Math.ceil(limit * 0.6)));
    tasks.push(searchOpenverseImages(query, 4));
    tasks.push(searchWikimediaImages(query, 4));
  }

  const batches = await Promise.all(tasks);
  const combined: InternetImageResult[] = [];
  const seen = new Set<string>();

  // Interleave across providers so results are diverse and high-quality
  const maxBatchLen = Math.max(0, ...batches.map((b) => b.length));
  for (let idx = 0; idx < maxBatchLen && combined.length < limit; idx += 1) {
    for (const batch of batches) {
      const item = batch[idx];
      if (!item) continue;
      const normKey = item.url.split('?')[0].toLowerCase();
      if (seen.has(normKey)) continue;
      seen.add(normKey);
      combined.push(item);
      if (combined.length >= limit) break;
    }
  }

  return combined;
}

export interface WebsiteCrawlPage {
  url: string;
  title: string;
  depth: number;
  status: number;
  contentType: string;
  linksCount: number;
  imagesCount: number;
  headings: string[];
  htmlSnippet: string;
}

export interface WebsiteCrawlReport {
  startUrl: string;
  domain: string;
  totalPages: number;
  pages: WebsiteCrawlPage[];
  allAssets: ExtractedAssetItem[];
  sitemap: Array<{ url: string; title: string; depth: number }>;
}

export async function crawlWebsite(
  rawUrl: string,
  options?: { maxPages?: number; maxDepth?: number },
): Promise<WebsiteCrawlReport> {
  const startParsed = await assertPublicWebUrl(rawUrl);
  const startUrl = startParsed.toString();
  const baseDomain = startParsed.hostname.toLowerCase();
  const maxPages = Math.min(options?.maxPages ?? 12, 25);
  const maxDepth = Math.min(options?.maxDepth ?? 2, 3);

  const visited = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: startUrl, depth: 0 }];
  const pages: WebsiteCrawlPage[] = [];
  const allAssets: ExtractedAssetItem[] = [];
  const assetSeen = new Set<string>();

  while (queue.length > 0 && pages.length < maxPages) {
    const item = queue.shift();
    if (!item) break;
    const { url, depth } = item;
    const norm = url.split('#')[0].replace(/\/$/, '');
    if (visited.has(norm)) continue;
    visited.add(norm);

    try {
      const fetched = await fetchWithSafeRedirects(url, { timeoutMs: 10000, maxBytes: 5 * 1024 * 1024 });
      if (fetched.status >= 400) continue;
      const html = fetched.buffer.toString('utf8');
      const $ = cheerio.load(html);
      const title = $('title').first().text().replace(/\s+/g, ' ').trim() || url;

      const headings: string[] = [];
      $('h1, h2').each((_i, el) => {
        const t = $(el).text().replace(/\s+/g, ' ').trim();
        if (t && headings.length < 8) headings.push(t);
      });

      const pageLinks: string[] = [];
      $('a[href]').each((_i, el) => {
        const href = $(el).attr('href');
        const abs = resolveAbsUrl(href, fetched.finalUrl);
        if (!abs) return;
        try {
          const p = new URL(abs);
          if (p.hostname.toLowerCase().endsWith(baseDomain) && !/^(mailto|tel|javascript):/i.test(abs)) {
            const cleanAbs = abs.split('#')[0].replace(/\/$/, '');
            if (!visited.has(cleanAbs) && !pageLinks.includes(cleanAbs)) {
              pageLinks.push(cleanAbs);
            }
          }
        } catch {
          // ignore
        }
      });

      const pageImages: ExtractedAssetItem[] = [];
      const pushPageAsset = (raw: string | null | undefined, cat: ExtractedAssetItem['category'], src: string) => {
        const abs = resolveAbsUrl(raw ?? undefined, fetched.finalUrl);
        if (!abs) return;
        if (assetSeen.has(abs)) return;
        assetSeen.add(abs);
        const assetItem: ExtractedAssetItem = {
          url: abs,
          category: cat,
          source: src,
          suggestedFilename: suggestFilenameFromUrl(abs, cat, 'png', allAssets.length),
        };
        allAssets.push(assetItem);
        pageImages.push(assetItem);
      };

      $('img').each((_i, el) => {
        pushPageAsset($(el).attr('src'), 'image', 'img');
      });
      $('link[rel*="icon"]').each((_i, el) => {
        pushPageAsset($(el).attr('href'), 'icon', 'favicon');
      });

      pages.push({
        url: fetched.finalUrl,
        title,
        depth,
        status: fetched.status,
        contentType: fetched.contentType,
        linksCount: pageLinks.length,
        imagesCount: pageImages.length,
        headings,
        htmlSnippet: html.slice(0, 3000),
      });

      if (depth < maxDepth) {
        for (const link of pageLinks) {
          if (pages.length + queue.length >= maxPages) break;
          const linkNorm = link.split('#')[0].replace(/\/$/, '');
          if (!visited.has(linkNorm)) {
            queue.push({ url: link, depth: depth + 1 });
          }
        }
      }
    } catch {
      // skip failed page
    }
  }

  const sitemap = pages.map((p) => ({ url: p.url, title: p.title, depth: p.depth }));

  return {
    startUrl,
    domain: baseDomain,
    totalPages: pages.length,
    pages,
    allAssets: allAssets.slice(0, 100),
    sitemap,
  };
}

