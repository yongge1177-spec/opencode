// Uji ujung-ke-ujung: plugin asli + tiruan API Acode (file di memori) + server Horus asli
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright';

const SERVER = 'http://127.0.0.1:3000/';
const host = http.createServer((q, r) => r.end('<div id=host style="height:700px"></div>')).listen(5555);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => console.log('CONSOLE', m.text().slice(0, 300)));
page.on('request', (r) => /workspace|\/session/.test(r.url()) && console.log('REQ', r.method(), r.url()));
page.on('response', (r) => /workspace|\/session/.test(r.url()) && console.log('RES', r.status(), r.url()));
await page.goto('http://localhost:5555/');
await page.evaluate((server) => {
  localStorage.setItem('horus-server', server);
  const files = { 'root/index.html': '<h1>lama</h1>', 'root/src/a.js': 'var a = 1;' };
  window.files = files;
  window.addedFolder = [{ url: 'root' }];
  window.editorManager = { activeFile: { filename: 'a.js', uri: 'root/src/a.js', session: { getValue: () => files['root/src/a.js'] } } };
  window.log = [];
  window.toast = (t) => log.push(t);
  const fsOp = async (url) => ({
    lsDir: async () => {
      const seen = {};
      for (const k of Object.keys(files)) {
        if (!k.startsWith(url + '/')) continue;
        const rest = k.slice(url.length + 1).split('/');
        seen[rest[0]] = { name: rest[0], url: `${url}/${rest[0]}`, isDirectory: rest.length > 1 };
      }
      return Object.values(seen);
    },
    readFile: async () => files[url],
    writeFile: async (c) => { files[url] = c; },
    createFile: async (n, c) => { files[`${url}/${n}`] = c; },
    createDirectory: async (n) => `${url}/${n}`,
  });
  window.acode = {
    setPluginInit: (i, f) => (window.init = f),
    setPluginUnmount() {},
    addIcon() {},
    require: (n) => (n === 'fsOperation' ? fsOp : n === 'commands' ? { addCommand: (c) => (window.cmd = c) } : { add() {} }),
  };
}, SERVER);
await page.addScriptTag({ content: fs.readFileSync('acode-plugin/main.js', 'utf8') });
await page.evaluate(() => { const el = document.getElementById('host'); el.show = () => {}; init('file:///x', el); cmd.exec(); });
const app = page.frameLocator('iframe');
await app.locator('textarea').first().waitFor({ state: 'attached', timeout: 60000 }).catch(async (e) => { await page.screenshot({ path: 'acode-ui.png' }); throw e; });
await page.waitForTimeout(3000);
const toasts = async (n) => { await page.waitForFunction((c) => log.length >= c, n, { timeout: 40000 }); return page.evaluate(() => log.at(-1)); };

await page.frames()[1].evaluate(() => window.addEventListener('message', (e) => console.log('MSG', e.origin, e.source === window.parent, JSON.stringify(e.data).slice(0, 120))));
await page.click('text=Kirim folder');
console.log('1', await toasts(1));
await page.waitForTimeout(3000);
await page.click('text=Kirim file');
console.log('2', await toasts(2));

// Tiru hasil kerja agent: ubah satu file & buat satu file baru di folder chat
const root = 'workspace/sessions';
const dir = `${root}/${fs.readdirSync(root).find((d) => fs.existsSync(`${root}/${d}/src/a.js`))}`;
console.log('file di server', fs.readdirSync(dir, { recursive: true }).join(','));
fs.writeFileSync(`${dir}/index.html`, '<h1>baru</h1>');
fs.mkdirSync(`${dir}/css`);
fs.writeFileSync(`${dir}/css/style.css`, 'body{}');

await page.click('text=Ambil hasil');
await page.locator('text=Terapkan').waitFor({ timeout: 40000 });
console.log('sebelum Terapkan', await page.evaluate(() => files['root/index.html']));
await page.screenshot({ path: 'acode-ui.png' });
await page.click('text=Terapkan');
console.log('3', await toasts(3));
const after = await page.evaluate(() => files);
console.log('sesudah', JSON.stringify(after), 'error', errors);
if (after['root/index.html'] !== '<h1>baru</h1>' || after['root/css/style.css'] !== 'body{}') throw new Error('GAGAL');
console.log('LULUS');
await browser.close();
host.close();
