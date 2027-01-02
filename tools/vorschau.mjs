// Vorschau mit nachgestelltem Cluster: npm run demo, dann http://localhost:8099/?demo
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), LIB = { xterm: '@xterm/xterm', 'xterm-fit': '@xterm/addon-fit', 'xterm-search': '@xterm/addon-search', poppins: '@fontsource/poppins', logos: 'simple-icons/icons' };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
http.createServer(async (q, s) => {
  const p = new URL(q.url, 'http://x').pathname, v = /^\/vendor\/([a-z-]+)\/(.+)$/.exec(p), base = v && LIB[v[1]] ? path.join(root, 'node_modules', LIB[v[1]]) : path.join(root, 'web');
  const file = path.join(base, v ? v[2] : p === '/' ? 'index.html' : p);
  try { if (!file.startsWith(base + path.sep)) throw 0; const d = await fs.readFile(file); s.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); s.end(d); } catch { s.writeHead(404); s.end(); }
}).listen(8099, '127.0.0.1', () => console.log('http://localhost:8099/?demo'));
