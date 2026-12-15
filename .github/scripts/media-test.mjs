const base = 'http://127.0.0.1:3000';
const cari = async (body) => {
  const res = await fetch(`${base}/api/agent/search-media`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  console.log('CARI', JSON.stringify(body), res.status, data.results?.length ?? data.error);
  for (const r of (data.results || []).slice(0, 5)) {
    let status = '?';
    try {
      const head = await fetch(r.url, { headers: { Range: 'bytes=0-64', Referer: r.sourceUrl, 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10000) });
      status = `${head.status} ${head.headers.get('content-type')}`;
    } catch (e) { status = e.name; }
    console.log('HASIL', r.type, r.sourceDomain, status, r.url.slice(0, 110));
  }
};
await cari({ query: 'ocean waves', kind: 'video' });
await cari({ query: 'cat', kind: 'gif' });
await cari({ query: 'anime', kind: 'all' });
await cari({ pageUrl: 'https://mixkit.co/free-stock-video/nature/' });
await cari({ pageUrl: 'http://127.0.0.1:3000/' });
const tools = await (await fetch(`${base}/api/opencode/experimental/tool/ids`)).json();
console.log('TOOL', Array.isArray(tools) && tools.includes('search_media'), Array.isArray(tools) && tools.includes('search_images'));
