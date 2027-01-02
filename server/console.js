// Bild- und Textkonsole einer VM: WebSocket zur KubeVirt-API durchreichen, dazu Vorschaubilder.
import crypto from 'node:crypto';
import { kube, options, rawRequest, virtSub, KubeError } from './k8s.js';
import * as auth from './auth.js';

// Eigene Close-Codes, damit die Oberfläche den Grund kennt. Ein abgelehnter WebSocket verrät im Browser sonst nichts.
export const BUSY = 4001, TAKEN = 4002, UNAVAILABLE = 4004;
const active = new Map();

/** Close-Frame vom Server (unmaskiert). Der Text darf höchstens 123 Bytes lang sein. */
export function closeFrame(code, reason = '') {
  let text = Buffer.from(reason).subarray(0, 123);
  while (text.length && Buffer.from(text.toString()).length !== text.length) text = text.subarray(0, -1);
  const f = Buffer.alloc(4 + text.length);
  f[0] = 0x88; f[1] = 2 + text.length; f.writeUInt16BE(code, 2); text.copy(f, 4);
  return f;
}
const switching = (accept, protocol) => `HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nsec-websocket-accept: ${accept}\r\n${protocol ? `sec-websocket-protocol: ${protocol}\r\n` : ''}\r\n`;

export function upgrade(req, socket, head, log) {
  const refuse = s => socket.end(`HTTP/1.1 ${s}\r\nConnection: close\r\n\r\n`);
  socket.on('error', () => {});
  const m = /^\/api\/(vnc|console)\/([a-z0-9-]+)\/([a-z0-9][a-z0-9.-]*)(\?keep=1)?$/.exec(req.url), h = req.headers;
  if (!m || m[3].includes('..')) return refuse('404 Not Found');
  let origin; try { origin = new URL(h.origin).host; } catch { /* fehlt */ }
  if (!auth.valid(req) || origin !== h.host) return refuse('403 Forbidden');
  const wsKey = h['sec-websocket-key'];
  if (typeof wsKey !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(wsKey)) return refuse('400 Bad Request');

  const [, type, ns, name, keep] = m, id = `${type}/${ns}/${name}`;
  const tell = (code, reason) => {
    const accept = crypto.createHash('sha1').update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    const protocol = String(h['sec-websocket-protocol'] || '').split(',')[0].trim();
    socket.write(switching(accept, /^[\w.-]+$/.test(protocol) ? protocol : ''));
    socket.end(closeFrame(code, reason));
  };
  // Je VM und Konsole ist nur eine Sitzung möglich. Wiederverbinden (keep) verdrängt niemanden.
  const old = active.get(id);
  if (old && keep) return tell(BUSY, 'Konsole ist bereits geöffnet');
  const session = { kick: () => {} };
  active.set(id, session);
  const free = () => { if (active.get(id) === session) active.delete(id); };
  old?.kick();

  const up = rawRequest(options('GET', virtSub('virtualmachineinstances', ns, name, type) + (type === 'vnc' && keep ? '?preserveSession=true' : ''), {
    connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': wsKey,
    ...(h['sec-websocket-protocol'] && { 'sec-websocket-protocol': h['sec-websocket-protocol'] }),
  }));
  socket.on('close', () => { free(); up.destroy(); });
  up.on('upgrade', (r, remote, first) => {
    if (socket.destroyed || active.get(id) !== session) { remote.destroy(); if (!socket.destroyed) tell(TAKEN, 'Konsole wurde woanders geöffnet'); return; }
    socket.write(switching(r.headers['sec-websocket-accept'], r.headers['sec-websocket-protocol']));
    if (first.length) socket.write(first);
    if (head.length) remote.write(head);
    for (const s of [socket, remote]) { s.setTimeout(0); s.setNoDelay(true); s.setKeepAlive(true, 30_000); }
    // Vor dem eigenen Close-Frame die Durchleitung lösen, sonst landet er mitten in einem fremden Frame.
    // Ein angefangener Frame ist dabei möglich, dann beendet der Browser die Verbindung ohne Code.
    session.kick = () => { remote.unpipe(socket); remote.destroy(); socket.end(closeFrame(TAKEN, 'Konsole wurde woanders geöffnet')); };
    remote.on('error', () => socket.destroy()); socket.on('close', () => remote.destroy()); remote.on('close', () => { free(); if (!socket.writableEnded) socket.destroy(); });
    remote.pipe(socket, { end: false }); socket.pipe(remote);
    log({ event: 'console', type, vm: `${ns}/${name}` });
  });
  up.on('response', r => {
    const parts = []; r.on('data', d => { if (parts.length < 20) parts.push(d); });
    r.on('end', () => {
      free();
      const text = Buffer.concat(parts).toString(); let reason = text; try { reason = JSON.parse(text).message || text; } catch { /* Klartext */ }
      if (r.statusCode === 503 || /active vnc connection/i.test(text)) tell(BUSY, 'Konsole ist bereits geöffnet'); else tell(UNAVAILABLE, reason.trim() || `Fehler ${r.statusCode}`);
    });
  });
  up.on('error', () => { free(); if (!socket.destroyed) tell(UNAVAILABLE, 'Kubernetes ist nicht erreichbar'); });
  up.end();
}

const shots = new Map();
/** PNG des aktuellen Bildschirms, höchstens alle vier Sekunden neu. Stört eine offene Konsole nicht. */
export function screenshot(ns, name) {
  const id = `${ns}/${name}`, now = Date.now(), hit = shots.get(id);
  if (hit && now - hit.at < 4000) return hit.data;
  const data = kube('GET', virtSub('virtualmachineinstances', ns, name, 'vnc/screenshot'), undefined, { binary: true }).then(b => {
    if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47) throw new KubeError(502, 'Kein Bild erhalten.');
    return b;
  });
  const entry = { at: now, data };
  data.catch(() => { if (shots.get(id) === entry) shots.delete(id); });
  shots.set(id, entry);
  setTimeout(() => { if (shots.get(id) === entry) shots.delete(id); }, 60_000).unref();
  return data;
}
