// Cari model gratis mana yang benar-benar menjawab, dan berapa lama
import fs from 'node:fs';
const base = 'http://127.0.0.1:4096';
const dir = process.cwd() + '/workspace/phone-agent';
fs.mkdirSync(dir, { recursive: true });
const q = '?directory=' + encodeURIComponent(dir);
const headers = { 'Content-Type': 'application/json' };
const json = async (p, o = {}, ms = 60000) => (await fetch(base + p, { headers, signal: AbortSignal.timeout(ms), ...o })).json();

for (const path of ['/config/providers', '/config/providers' + q, '/config/providers' + q]) {
  const t = Date.now();
  try { await json(path, {}, 240000); console.log('GET', path, 'ok', Date.now() - t, 'ms'); }
  catch (e) { console.log('GET', path, e.message, Date.now() - t, 'ms'); }
}
const cfg = await json('/config/providers' + q);
const models = [];
for (const p of cfg.providers || []) for (const id of Object.keys(p.models || {})) models.push({ providerID: p.id, modelID: id });
console.log('models', models.map((m) => m.providerID + '/' + m.modelID).join(' '), 'default', JSON.stringify(cfg.default));

async function attempt(model, extra) {
  const t = Date.now();
  let line = `${model.providerID}/${model.modelID} ${JSON.stringify(extra)}`;
  try {
    const { id } = await json('/session' + q, { method: 'POST', body: JSON.stringify({ title: 't' }) });
    const data = await json(`/session/${id}/message${q}`, {
      method: 'POST',
      body: JSON.stringify({ model, system: 'Reply with exactly one JSON object {"action":"home"}', parts: [{ type: 'text', text: 'go' }], ...extra }),
    }, 40000);
    line += ' -> ' + (data.info?.error ? JSON.stringify(data.info.error).slice(0, 250) : JSON.stringify((data.parts || []).filter((x) => x.type === 'text').map((x) => x.text)).slice(0, 150));
  } catch (e) {
    line += ' -> ' + e.message;
  }
  console.log(line, `(${Math.round((Date.now() - t) / 1000)}s)`);
}
const ds = { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' };
await attempt(ds, {});
await attempt(ds, { tools: { '*': false } });
await attempt(ds, { tools: { '*': false } });
await attempt(ds, {});
await attempt({ providerID: 'opencode', modelID: 'big-pickle' }, {});
await attempt({ providerID: 'opencode', modelID: 'big-pickle' }, { tools: { '*': false } });
