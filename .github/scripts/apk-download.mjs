const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = pages.find((p) => p.type === 'page');
console.log('halaman', page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener('open', ok));
let id = 0;
const run = (expression) =>
  new Promise((ok) => {
    const mine = ++id;
    ws.addEventListener('message', function on(e) {
      const m = JSON.parse(e.data);
      if (m.id !== mine) return;
      ws.removeEventListener('message', on);
      ok(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description);
    });
    ws.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
// 1) plugin native langsung
console.log('plugin', await run(`window.Capacitor.nativePromise('HorusNative','saveFile',{filename:'tes-plugin.txt',data:btoa('halo'),mimeType:'text/plain'}).then(JSON.stringify)`));
// 2) tautan download biasa di halaman (butuh kode web terbaru sudah online)
console.log('tautan', await run(`(() => { const a = document.createElement('a'); a.href = '/api/health'; a.download = 'tes-tautan.json'; document.body.appendChild(a); a.click(); return 'diklik'; })()`));
ws.close();
