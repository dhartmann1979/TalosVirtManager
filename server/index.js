import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as auth from './auth.js';
import { routes } from './actions.js';
import { invalidate, fresh } from './state.js';
import { reconcile } from './jobs.js';
import { step } from './prepare.js';
import * as backup from './backup.js';
import * as update from './update.js';
import { upgrade } from './console.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(root, 'web'), MODULES = path.join(root, 'node_modules');
// Nur diese Bibliotheken sind von außen lesbar.
const VENDOR = { novnc: '@novnc/novnc', xterm: '@xterm/xterm', 'xterm-fit': '@xterm/addon-fit', 'xterm-search': '@xterm/addon-search', exo: '@fontsource/exo-2', plex: '@fontsource/ibm-plex-sans', logos: 'simple-icons/icons' };
const TYPES = { '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const log = o => console.log(JSON.stringify({ time: new Date().toISOString(), ...o }));

const table = Object.entries(routes).map(([key, fn]) => {
  const [method, pattern] = key.split(' '), names = [];
  return { method, fn, names, re: new RegExp(`^/api${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`) };
});

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  const parts = []; let size = 0;
  for await (const d of req) { if ((size += d.length) > 1 << 20) throw Object.assign(new Error('Anfrage ist zu groß.'), { status: 413 }); parts.push(d); }
  if (!size) return {};
  let b; try { b = JSON.parse(Buffer.concat(parts)); } catch { /* unten */ }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw Object.assign(new Error('Ungültige Anfrage.'), { status: 400 });
  return b;
}
const gzip = promisify(zlib.gzip), files = new Map();
const tag = d => `"${crypto.createHash('sha1').update(d).digest('base64url')}"`;
const same = (req, etag) => (req.headers['if-none-match'] || '').replace(/^W\//, '') === etag;
/** Antwort komprimiert und nur, wenn sich etwas geändert hat. */
async function reply(req, res, body, headers) {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(body), etag = tag(data);
  res.setHeader('etag', etag); res.setHeader('vary', 'accept-encoding');
  if (same(req, etag)) { res.writeHead(304, { 'cache-control': headers['cache-control'] }); return res.end(); }
  const zip = data.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { ...headers, ...(zip && { 'content-encoding': 'gzip' }) });
  res.end(zip ? await gzip(data, { level: 4 }) : data);
}
async function asset(req, pathname, res) {
  const vendor = /^\/vendor\/([a-z-]+)\/(.+)$/.exec(pathname);
  if (vendor && !Object.hasOwn(VENDOR, vendor[1])) return send(res, 404, { error: 'Nicht gefunden.' });
  const base = vendor ? path.join(MODULES, VENDOR[vendor[1]]) : WEB;
  const file = path.normalize(path.join(base, vendor ? vendor[2] : pathname === '/' ? 'index.html' : pathname)), type = TYPES[path.extname(file)];
  if (!file.startsWith(base + path.sep) || !type) return send(res, 404, { error: 'Nicht gefunden.' });
  let f = files.get(file);
  if (!f) {
    // Dateien ändern sich im Container nie: einmal lesen und komprimieren.
    let data; try { data = await fs.readFile(file); } catch { return send(res, 404, { error: 'Nicht gefunden.' }); }
    f = { data, etag: tag(data), zip: data.length > 1400 ? await gzip(data, { level: 9 }) : null };
    if (process.env.NODE_ENV === 'production') files.set(file, f);
  }
  const headers = { 'content-type': type, etag: f.etag, vary: 'accept-encoding', 'cache-control': vendor ? 'max-age=86400' : 'no-cache' };
  if (same(req, f.etag)) { res.writeHead(304, headers); return res.end(); }
  const zip = f.zip && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { ...headers, ...(zip && { 'content-encoding': 'gzip' }) }); res.end(zip ? f.zip : f.data);
}

async function handle(req, res) {
  res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('cross-origin-opener-policy', 'same-origin');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  const u = new URL(req.url, 'http://x'), ip = req.socket.remoteAddress;
  if (u.pathname === '/healthz') return send(res, 200, { ok: true });
  if (!u.pathname.startsWith('/api/')) return req.method === 'GET' ? asset(req, u.pathname, res) : send(res, 405, { error: 'Nicht erlaubt.' });
  // Eigener Header plus SameSite=Strict: fremde Seiten können keine Aktionen auslösen.
  if (req.method !== 'GET' && req.headers['x-tvm'] !== '1') return send(res, 403, { error: 'Anfrage abgelehnt.' });

  if (u.pathname === '/api/login' && req.method === 'POST') {
    if (auth.throttled(ip)) return send(res, 429, { error: 'Zu viele Versuche. Warte eine Minute.' });
    const ok = auth.verify((await readBody(req)).password);
    log({ event: 'login', ok, ip });
    if (!ok) { auth.failed(ip); return send(res, 401, { error: 'Das Passwort stimmt nicht.' }); }
    auth.succeeded(ip);
    return send(res, 200, {}, { 'set-cookie': auth.cookie() });
  }
  if (!auth.valid(req)) return send(res, 401, { error: 'Bitte anmelden.' });
  if (u.pathname === '/api/logout' && req.method === 'POST') { auth.logout(req); return send(res, 200, {}, { 'set-cookie': auth.clearCookie }); }

  for (const r of table) {
    const hit = r.method === req.method && r.re.exec(u.pathname);
    if (!hit) continue;
    const p = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(hit[i + 1])]));
    // Namen landen in API-Pfaden: nur zulassen, was Kubernetes als Namen erlaubt.
    if (Object.values(p).some(v => v !== '-' && !/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(v) || v.includes('..'))) return send(res, 400, { error: 'Ungültiger Name.' });
    const body = req.method === 'GET' ? {} : await readBody(req);
    const out = await r.fn(p, body, u.searchParams);
    if (req.method !== 'GET') { invalidate(); log({ event: 'action', method: req.method, path: u.pathname, ip }); }
    if (Buffer.isBuffer(out)) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return res.end(out); }
    if (req.method === 'GET') return reply(req, res, JSON.stringify(out ?? {}), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return send(res, 200, out ?? {});
  }
  send(res, 404, { error: 'Nicht gefunden.' });
}

function onRequest(req, res) {
  handle(req, res).catch(e => {
    const status = e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500) log({ event: 'error', path: req.url.split('?')[0], message: e.message });
    // Ein 401 der Kubernetes-API darf nicht wie eine abgelaufene Anmeldung aussehen.
    if (!res.headersSent) send(res, status === 401 ? 502 : status, { error: e instanceof URIError ? 'Ungültige Adresse.' : e.message });
  });
}

for (let i = 1; ; i++) {
  try { await auth.init(); break; } catch (e) {
    log({ event: 'start', message: e.message, attempt: i });
    if (i === 30) process.exit(1);
    await new Promise(r => setTimeout(r, 2000));
  }
}
const plain = process.env.INSECURE_HTTP === '1';
let cert = await auth.tls();
const srv = plain ? http.createServer(onRequest) : https.createServer({ ...cert, minVersion: 'TLSv1.2' }, onRequest);
srv.on('upgrade', (req, socket, head) => upgrade(req, socket, head, log));
const port = Number(process.env.PORT || 8443);
srv.listen(port, () => log({ event: 'ready', port, tls: !plain }));
// Erneuerte Zertifikate ohne Neustart übernehmen.
if (!plain) setInterval(async () => { try { const c = await auth.tls(); if (c.cert !== cert.cert) { srv.setSecureContext({ ...c, minVersion: 'TLSv1.2' }); cert = c; log({ event: 'certificate' }); } } catch (e) { log({ event: 'certificate', message: e.message }); } }, 600_000).unref();
// Dauert ein Durchgang länger als der Abstand, fällt der nächste aus.
let ticking = false;
const tick = () => { if (ticking) return; ticking = true; reconcile().then(step).then(backup.tick).then(update.tick).catch(e => log({ event: 'reconcile', message: e.message })).finally(() => { ticking = false; }); };
tick(); setInterval(tick, 20_000);
// Auch ohne offene Seite messen, damit die Graphen beim Öffnen schon Verlauf zeigen.
setInterval(() => fresh(14_000).catch(() => {}), 15_000).unref();
process.on('SIGTERM', () => { srv.close(() => process.exit(0)); srv.closeAllConnections(); setTimeout(() => process.exit(0), 3000).unref(); });
