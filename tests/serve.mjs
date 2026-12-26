// dist on 127.0.0.1, with the headers that public/_headers gives it online.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const DIST = path.join(import.meta.dirname, '../dist'), TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
export function serve() {
  const asked = [];
  const server = http.createServer((request, reply) => {
    asked.push(request.url);
    const url = decodeURIComponent(request.url.split('?')[0]), file = path.join(DIST, path.normalize(url === '/' ? '/index.html' : url)), type = TYPES[path.extname(file)];
    if (!type || !file.startsWith(DIST + path.sep) || !fs.existsSync(file)) return reply.writeHead(404).end();
    reply.writeHead(200, { 'content-type': type, 'cache-control': /^\/(assets|finder)\//.test(url) ? 'public, max-age=31536000, immutable' : 'no-cache', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' });
    fs.createReadStream(file).pipe(reply);
  });
  return new Promise(ready => server.listen(0, '127.0.0.1', () => ready({ server, asked: what => asked.filter(url => what.test(url)).length, origin: `http://127.0.0.1:${server.address().port}` })));
}
