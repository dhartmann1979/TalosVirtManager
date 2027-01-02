// Ein Admin-Konto. Passwort, Sitzungsschlüssel und Zertifikat liegen in einem Secret im eigenen Namespace.
import crypto from 'node:crypto';
import { get, post, merge, url, ownNamespace } from './k8s.js';
import { InputError } from './manifests.js';

const NAME = 'talosvirtmanager-admin', HOURS = 12;
let secret = {};
const b64 = s => Buffer.from(s, 'base64').toString();
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const same = (a, b) => { const h = x => crypto.createHash('sha256').update(x).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

export async function init() {
  const path = url('secret', ownNamespace, NAME);
  let s;
  try { s = await get(path); } catch (e) {
    if (e.status !== 404) throw e;
    const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const until = new Date(); until.setFullYear(until.getFullYear() + 5);
    const { default: selfsigned } = await import('selfsigned');
    const cert = await selfsigned.generate([{ name: 'commonName', value: 'TalosVirtManager' }], { keyType: 'ec', curve: 'P-256', algorithm: 'sha256', notAfterDate: until });
    await post(url('secret', ownNamespace), {
      apiVersion: 'v1', kind: 'Secret', type: 'Opaque', metadata: { name: NAME, namespace: ownNamespace },
      stringData: {
        password: Array.from({ length: 20 }, () => abc[crypto.randomInt(abc.length)]).join(''),
        sessionKey: crypto.randomBytes(32).toString('hex'), 'tls.crt': cert.cert, 'tls.key': cert.private,
      },
    }).catch(x => { if (x.status !== 409) throw x; });
    s = await get(path);
  }
  secret = Object.fromEntries(Object.entries(s.data).map(([k, v]) => [k, b64(v)]));
  if (!secret.sessionKey || !(secret.password || secret.passwordHash)) throw new Error(`Secret ${NAME} ist unvollständig. Lösche es, dann wird es neu angelegt.`);
}
/** Eigenes Zertifikat aus dem Secret „talosvirtmanager-tls“, sonst das selbst erstellte. */
export async function tls() {
  const own = await get(url('secret', ownNamespace, 'talosvirtmanager-tls')).then(s => ({ cert: b64(s.data['tls.crt']), key: b64(s.data['tls.key']) }), () => null);
  if (own) try { if (new crypto.X509Certificate(own.cert).checkPrivateKey(crypto.createPrivateKey(own.key))) return own; } catch { /* unbrauchbar */ }
  return { cert: secret['tls.crt'], key: secret['tls.key'] };
}

export function verify(pw) {
  if (typeof pw !== 'string' || !pw || pw.length > 200) return false;
  if (secret.passwordHash) { const [salt, h] = secret.passwordHash.split(':'); return same(hash(pw, salt), h); }
  return same(pw, secret.password);
}
export async function changePassword(old, next) {
  if (!verify(old)) throw new InputError('Das aktuelle Passwort stimmt nicht.');
  if (typeof next !== 'string' || next.length < 12 || next.length > 200) throw new InputError('Das neue Passwort braucht mindestens 12 Zeichen.');
  const salt = crypto.randomBytes(16).toString('hex'), sessionKey = crypto.randomBytes(32).toString('hex');
  await merge(url('secret', ownNamespace, NAME), { stringData: { passwordHash: `${salt}:${hash(next, salt)}`, sessionKey }, data: { password: null } });
  secret = { ...secret, password: undefined, passwordHash: `${salt}:${hash(next, salt)}`, sessionKey };
}

const COOKIE = /(?:^|;\s*)__Host-tvm=(\d+)\.([0-9a-f]+)\.([0-9a-f]+)/;
const sign = v => crypto.createHmac('sha256', secret.sessionKey).update(v).digest('hex');
export function cookie() {
  const v = `${Date.now() + HOURS * 3600_000}.${crypto.randomBytes(8).toString('hex')}`;
  return `__Host-tvm=${v}.${sign(v)}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${HOURS * 3600}`;
}
const ended = new Map();
export function logout(req) { const c = COOKIE.exec(req.headers.cookie || ''); if (c) { for (const [k, t] of ended) if (t < Date.now()) ended.delete(k); ended.set(c[2], Number(c[1])); } }
export const clearCookie = '__Host-tvm=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0';
export function valid(req) {
  const c = COOKIE.exec(req.headers.cookie || '');
  return Boolean(c) && Number(c[1]) > Date.now() && !ended.has(c[2]) && same(sign(`${c[1]}.${c[2]}`), c[3]);
}

const fails = new Map();
export function throttled(ip) { const f = fails.get(ip); return f && f.count >= 10 && Date.now() - f.at < 60_000; }
export function failed(ip) {
  if (fails.size > 5000) fails.clear();
  const f = fails.get(ip); fails.set(ip, { count: f && Date.now() - f.at < 60_000 ? f.count + 1 : 1, at: Date.now() });
}
export const succeeded = ip => fails.delete(ip);
