// Neue Versionen: Talos aus den GitHub-Veröffentlichungen, Apps über die Prüfsumme in der Registry.
import { KubeError } from './k8s.js';

const HOUR = 3600_000, ACCEPT = 'application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json,application/vnd.oci.image.manifest.v1+json';
const req = (address, options = {}) => fetch(address, { ...options, signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'talosvirtmanager', ...options.headers } });

/** Image-Name zerlegen. null für Adressen im eigenen Netz: Dorthin fragt die App nicht von selbst. */
export function parseImage(image) {
  const [named, digest] = String(image).split('@'), slash = named.lastIndexOf('/'), colon = named.indexOf(':', slash + 1);
  const ref = colon < 0 ? named : named.slice(0, colon), tag = colon < 0 ? 'latest' : named.slice(colon + 1), parts = ref.split('/');
  let host = 'registry-1.docker.io';
  if (parts.length > 1 && /[.:]|^localhost$/.test(parts[0])) host = parts.shift(); else if (parts.length === 1) parts.unshift('library');
  if (host === 'docker.io') host = 'registry-1.docker.io';
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(host) || /\.(local|internal|lan|svc|home|arpa|localhost)$/i.test(host)) return null;
  return { host, repo: parts.join('/'), tag, ref, digest: digest || null, named: colon < 0 ? `${ref}:latest` : named };
}

const cache = new Map();
/** Prüfsumme, auf die ein Tag gerade zeigt. */
export async function remoteDigest(p, force) {
  const key = `${p.host}/${p.repo}:${p.tag}`, hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < 6 * HOUR) return hit.digest;
  const address = `https://${p.host}/v2/${p.repo}/manifests/${p.tag}`, head = auth => req(address, { method: 'HEAD', headers: { accept: ACCEPT, ...(auth && { authorization: auth }) } });
  let r = await head();
  if (r.status === 401) {
    const w = Object.fromEntries([...(r.headers.get('www-authenticate') || '').matchAll(/(\w+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    if (!w.realm?.startsWith('https://')) return null;
    const q = new URLSearchParams({ ...(w.service && { service: w.service }), scope: w.scope || `repository:${p.repo}:pull` });
    const t = await (await req(`${w.realm}?${q}`)).json();
    r = await head(`Bearer ${t.token || t.access_token}`);
  }
  const digest = r.ok ? r.headers.get('docker-content-digest') : null;
  if (digest) cache.set(key, { digest, at: Date.now() });
  return digest;
}

/** Je App: gibt es zum selben Tag ein neueres Image? */
export async function appUpdates(apps, force, ask = remoteDigest) {
  const out = [];
  for (const a of apps.filter(x => !x.system)) {
    const containers = [];
    for (const i of a.images) {
      const p = parseImage(i.image), now = p?.digest || i.running;
      const next = p && now ? await ask(p, force).catch(() => null) : null;
      containers.push({ container: i.container, image: p?.named || i.image, state: !next ? 'unknown' : next === now ? 'current' : 'newer', ...(next && next !== now && { target: `${p.named}@${next}` }) });
    }
    const states = containers.map(c => c.state);
    out.push({ kind: a.kind, ns: a.ns, name: a.name, containers, state: states.includes('newer') ? 'newer' : states.includes('unknown') ? 'unknown' : 'current' });
  }
  return out;
}

const parts = v => /^v?1\.(\d+)\.(\d+)$/.exec(v || '')?.slice(1).map(Number);
/** Nächstes sinnvolles Ziel: höchstens eine Nebenversion weiter. */
export function talosTarget(current, releases) {
  const now = parts(current); if (!now) return null;
  const all = releases.map(parts).filter(Boolean), pick = minor => all.filter(v => v[0] === minor).sort((a, b) => b[1] - a[1])[0];
  const next = pick(now[0] + 1), same = pick(now[0]);
  const v = next || (same && same[1] > now[1] ? same : null);
  return v ? `1.${v[0]}.${v[1]}` : null;
}
let talos = null, talosAt = 0;
export async function talosReleases(force) {
  if (!force && talos && Date.now() - talosAt < 6 * HOUR) return talos;
  let r;
  try { r = await req('https://api.github.com/repos/siderolabs/talos/releases?per_page=60', { headers: { accept: 'application/vnd.github+json' } }); } catch { /* unten */ }
  if (!r?.ok) throw new KubeError(502, 'Die Talos-Versionen lassen sich gerade nicht abfragen. Braucht der Cluster einen Proxy oder ist GitHub gesperrt?');
  talos = (await r.json()).filter(x => !x.draft && !x.prerelease).map(x => String(x.tag_name)); talosAt = Date.now();
  return talos;
}
export async function talosOverview(nodes, force) {
  const releases = await talosReleases(force), latest = releases.map(parts).filter(Boolean).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0];
  return { latest: latest ? `1.${latest[0]}.${latest[1]}` : null, nodes: nodes.map(n => ({ name: n.name, version: n.talos || null, target: talosTarget(n.talos, releases) })) };
}

/** Erreicht der Cluster die Quellen, aus denen er lädt? Jede Antwort zählt als erreichbar. */
export async function internet() {
  const hosts = ['github.com', 'factory.talos.dev', 'registry-1.docker.io', 'ghcr.io', 'cloud-images.ubuntu.com'];
  return { hosts: await Promise.all(hosts.map(async host => ({ host, ok: await req(`https://${host}/`, { method: 'HEAD', redirect: 'manual' }).then(() => true, () => false) }))) };
}
