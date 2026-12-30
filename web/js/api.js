// Verbindung zum Server. Im Demo-Modus antwortet stattdessen ein nachgestellter Cluster im Browser.
export const demo = 'demo' in document.documentElement.dataset || new URLSearchParams(location.search).has('demo');
const fake = demo && import('./demo.js');

/** Vorschaubild des Bildschirms einer VM. */
export async function blob(path) {
  if (demo) { const [, , ns, name] = path.split('/'); return (await import('./demo-screen.js')).shot(ns, name); }
  const r = await fetch(`/api${path}`); if (!r.ok) throw new Error(`Fehler ${r.status}`); return r.blob();
}
let seen = {}; // letzte Antwort je Adresse, damit der Server Unverändertes nicht erneut schickt
export async function api(method, path, body) {
  if (demo) return structuredClone(await (await fake).handle(method, path, body || {}));
  let r;
  try {
    r = await fetch(`/api${path}`, { method, headers: { 'x-tvm': '1', ...(method === 'GET' && seen[path] && { 'if-none-match': seen[path].etag }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
  } catch { throw Object.assign(new Error('Der Server antwortet nicht. Prüfe die Verbindung zum Cluster.'), { status: 0 }); }
  if (r.status === 304 && seen[path]) return structuredClone(seen[path].out);
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || `Fehler ${r.status}`), { status: r.status });
  const etag = method === 'GET' && ['/state', '/disks', '/prepare', '/backup'].includes(path) && r.headers.get('etag');
  if (etag) { seen[path] = { etag, out }; return structuredClone(out); }
  if (path === '/logout' || path === '/login') seen = {};
  return out;
}
