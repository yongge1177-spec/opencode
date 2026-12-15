import { fetchWithSafeRedirects } from '../../horus-web-tools.ts';
const urls = {
  bing: 'https://www.bing.com/images/async?q=cat&count=20&qft=+filterui:photo-animatedgif&adlt=strict',
  bing2: 'https://www.bing.com/images/search?q=cat+gif&qft=+filterui:photo-animatedgif&form=IRFLTR&first=1',
  wiki: 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=filemime%3Aimage%2Fgif%20cat&prop=imageinfo&iiprop=url%7Csize',
};
for (const [n, u] of Object.entries(urls)) {
  try {
    const r = await fetchWithSafeRedirects(u, { timeoutMs: 15000 });
    const t = r.buffer.toString('utf8');
    console.log('DBG', n, r.status, t.length, 'iusc', (t.match(/class="iusc"/g) || []).length, 'murl', (t.match(/murl/g) || []).length, 'gif', (t.match(/\.gif/gi) || []).length);
    if (n === 'wiki') console.log('DBG', t.slice(0, 600));
    else console.log('DBG', (t.match(/murl&quot;:&quot;.{0,120}/g) || []).slice(0, 3).join(' | '));
  } catch (e) { console.log('DBG', n, e.message); }
}
