import http from 'node:http';
import * as A from '../../horus-antigravity.ts';
http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    console.log('[shim]', req.method, req.url, 'stream=', req.body?.stream, 'tools=', Array.isArray(req.body?.tools) ? req.body.tools.length : 0);
    if (req.url.startsWith('/api/agy/v1/models')) return A.agyModelsHandler(req, res);
    if (req.url.startsWith('/api/agy/v1/chat/completions')) return A.agyChatHandler(req, res, process.env.WS);
    res.statusCode = 404; res.end('no');
  });
}).listen(3000, '127.0.0.1', () => console.log('shim up'));
