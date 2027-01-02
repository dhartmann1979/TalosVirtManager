// Nodes für Longhorn und Messwerte vorbereiten: Systemerweiterungen, Datenordner, Kubelet-Zertifikate.
// Der Auftrag steht in einer ConfigMap. So geht es auch weiter, wenn der Node mit dieser App selbst neu startet.
import https from 'node:https';
import { parse, parseAllDocuments, stringify } from 'yaml';
import { get, list, post, merge, del, url, ownNamespace } from './k8s.js';
import { state } from './state.js';
import * as talos from './talos.js';
import { jobs, power, start } from './jobs.js';

export const NAME = 'talosvirtmanager-rollout', NEED = ['iscsi-tools', 'util-linux-tools'];
const conflict = m => Object.assign(new Error(m), { status: 409 });

/** Was fehlt diesem Node? docs = Dokumente der Maschinenkonfiguration, ext = installierte Erweiterungen. */
export function missing({ docs, ext }, want, version) {
  const v1 = docs.find(d => d.machine) || {}, minor = Number(/^v1\.(\d+)/.exec(version || '')?.[1] || 0), kubelet = docs.find(d => d.kind === 'KubeletConfig');
  const patches = [];
  if (want.folder && !docs.some(d => d.kind === 'UserVolumeConfig' && d.name === 'longhorn') && !(v1.machine?.kubelet?.extraMounts || []).some(m => m.destination === '/var/mnt/longhorn')) {
    patches.push(minor >= 12 ? { apiVersion: 'v1alpha1', kind: 'UserVolumeConfig', name: 'longhorn', volumeType: 'directory' }
      : { machine: { kubelet: { extraMounts: [{ destination: '/var/mnt/longhorn', type: 'bind', source: '/var/mnt/longhorn', options: ['bind', 'rshared', 'rw'] }] } } });
  }
  const args = kubelet?.extraArgs || v1.machine?.kubelet?.extraArgs || {};
  if (want.certs && String(args['rotate-server-certificates']) !== 'true') {
    const extraArgs = { 'rotate-server-certificates': 'true' };
    // Ab Talos 1.15 stehen die Kubelet-Einstellungen in einem eigenen Dokument. Beides zusammen lehnt Talos ab.
    patches.push(kubelet ? { apiVersion: 'v1alpha1', kind: 'KubeletConfig', extraArgs } : { machine: { kubelet: { extraArgs } } });
  }
  const names = ext.map(e => e.spec.metadata.name);
  return { patches, extensions: want.extensions ? NEED.filter(n => !names.includes(n)) : [] };
}

/** Bauplan (Schematic) des Nodes um die fehlenden Erweiterungen ergänzen, alles Vorhandene bleibt. */
export function schematic(ext, add) {
  const own = ext.find(e => e.spec.metadata.name === 'schematic'), others = ext.filter(e => !['schematic', 'modules.dep'].includes(e.spec.metadata.name));
  if (!own?.spec.metadata.extraInfo && others.length) throw conflict('Dieser Node hat Erweiterungen, deren Bauplan unbekannt ist. Sie gingen beim Einspielen verloren. Ergänze Module deshalb von Hand.');
  const s = parse(own?.spec.metadata.extraInfo || '') || {}, c = s.customization ||= {}, x = c.systemExtensions ||= {};
  x.officialExtensions = [...new Set([...(x.officialExtensions || []), ...add.map(n => `siderolabs/${n}`)])].sort();
  return stringify(s);
}
/** Beim Image Factory anmelden, liefert die Kennung des Bauplans. */
function register(host, body) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host, path: '/schematics', method: 'POST', headers: { 'content-type': 'application/yaml', 'content-length': Buffer.byteLength(body) }, timeout: 30_000 }, res => {
      let d = ''; res.on('data', x => { if (d.length < 1e5) d += x; }); res.on('end', () => { let id; try { id = JSON.parse(d).id; } catch { /* unten */ } if (/^[0-9a-f]{64}$/.test(id || '')) resolve(id); else reject(new Error(`${host} hat den Bauplan nicht angenommen (${res.statusCode}).`)); });
    });
    req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung'))); req.on('error', e => reject(new Error(`${host} ist nicht erreichbar: ${e.message}. Der Cluster braucht dafür Internetzugang.`))); req.end(body);
  });
}
/** Die Image Factory, von der der Node stammt. */
async function factoryHost(n) {
  const minor = Number(/^v1\.(\d+)/.exec(n.talos || '')?.[1] || 0);
  const api = minor >= 14 ? (await talos.resources(n.ip, 'imagefactoryschematics.runtime.talos.dev').catch(() => []))[0]?.spec?.apiUrl : '';
  try { const u = new URL(api); if (u.protocol === 'https:') return u.host; } catch { /* Standard */ }
  return 'factory.talos.dev';
}
const offeredModules = (host, v) => fetch(`https://${host}/version/v${v}/extensions/official`, { signal: AbortSignal.timeout(20_000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
/** Installierte Systemerweiterungen, ohne die internen Einträge. */
export const modules = ext => ext.map(e => e.spec.metadata.name).filter(n => !['schematic', 'modules.dep'].includes(n)).sort();
/** Welche Erweiterungen aus dem Bauplan gibt es für die Zielversion nicht? */
export const lacking = (body, offered) => (parse(body).customization?.systemExtensions?.officialExtensions || []).filter(n => !offered.some(o => o.name === n));

// target: Zielversion. Ohne sie bleibt die laufende Version (nur Erweiterungen ergänzen).
async function upgradeArgs(n, ext, add, target) {
  const now = /^v(\d+\.\d+\.\d+.*)$/.exec(n.talos || '')?.[1]; if (!now) throw conflict('Die Talos-Version des Nodes ist unbekannt.');
  const v = target || now, minor = Number(now.split('.')[1]), one = async t => (await talos.resources(n.ip, t))[0]?.spec || {};
  const host = await factoryHost(n);
  const body = schematic(ext, add);
  if (target) {
    const offered = await offeredModules(host, v);
    if (!Array.isArray(offered)) throw conflict(`${host} nennt gerade keine Erweiterungen für ${v}. Es wurde nichts geändert.`);
    const gone = lacking(body, offered);
    if (gone.length) throw conflict(`Für ${v} fehlt: ${gone.join(', ')}. Es wurde nichts geändert.`);
  }
  const id = await register(host, body);
  if (minor >= 14) return ['--schematic-id', id, '--image-factory-host', host, '--talos-version', v];
  const platform = String((await one('platformmetadata')).platform || 'metal').toLowerCase(), secure = (await one('securitystate')).secureBoot === true;
  if (!/^[a-z0-9-]+$/.test(platform)) throw conflict('Die Plattform des Nodes ist unbekannt.');
  return ['--image', `${host}/${platform}-installer${secure ? '-secureboot' : ''}/${id}:v${v}`];
}

async function findNode(name) {
  const n = (await state()).nodes.find(x => x.name === name);
  if (!n) throw Object.assign(new Error('Node nicht gefunden.'), { status: 404 });
  return n;
}
/** Nach dem Neustart nachsehen, ob alle erwarteten Erweiterungen da sind. */
const verifyModules = (n, expected) => async log => {
  let now;
  for (let i = 0; i < 12 && !now; i++) now = await talos.resources(n.ip, 'extensions').then(modules, () => new Promise(done => setTimeout(done, 5000)));
  if (!now) return log('Die Erweiterungen ließen sich nicht nachprüfen.');
  const gone = expected.filter(x => !now.includes(x));
  if (gone.length) throw new Error(`Nach dem Neustart fehlen: ${gone.join(', ')}.`);
  log(expected.length ? `Alle Erweiterungen sind da: ${expected.join(', ')}.` : 'Der Node hat keine Erweiterungen.');
};
/** Talos aktualisieren und dabei alle Systemerweiterungen mitnehmen. */
export async function talosUpgrade(name, b) {
  const n = await findNode(name);
  talos.checkStep(n.talos, b.version);
  const ext = await talos.resources(n.ip, 'extensions');
  const args = await upgradeArgs(n, ext, [], b.version.replace(/^v/, ''));
  return power(name, 'upgrade', { args, verify: verifyModules(n, modules(ext)), drain: b.drain, force: b.force === true, after: forget });
}
/** Installierte und für die laufende Version angebotene Module eines Nodes. */
export async function moduleOverview(name) {
  const n = await findNode(name), v = /^v(.+)$/.exec(n.talos || '')?.[1];
  const installed = modules(await talos.resources(n.ip, 'extensions'));
  const offered = v && await offeredModules(await factoryHost(n), v);
  if (!Array.isArray(offered)) throw conflict('Die Liste der Module ist gerade nicht abrufbar. Braucht der Cluster einen Proxy?');
  return { version: n.talos, installed, available: offered.map(o => ({ name: String(o.name).replace('siderolabs/', ''), text: String(o.description || '').trim().split('\n')[0].slice(0, 160) })) };
}
/** Gewählte Module einspielen: gleiche Talos-Version, vorhandene Module bleiben. */
export async function addModules(name, b) {
  const add = Array.isArray(b.modules) ? [...new Set(b.modules)] : [];
  if (!add.length || add.some(x => typeof x !== 'string' || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(x))) throw Object.assign(new Error('Wähle mindestens ein Modul.'), { status: 400 });
  const n = await findNode(name), v = /^v(.+)$/.exec(n.talos || '')?.[1];
  if (!v) throw conflict('Die Talos-Version des Nodes ist unbekannt.');
  const ext = await talos.resources(n.ip, 'extensions');
  const args = await upgradeArgs(n, ext, add, v);
  return power(name, 'upgrade', { args, title: 'Module einspielen', verify: verifyModules(n, [...modules(ext), ...add]), after: forget });
}

async function wanted() {
  const s = await state();
  return { s, extensions: s.setup.longhorn, folder: s.classes.some(c => c.name === 'longhorn-vm' && c.managed), certs: s.apps.some(a => a.name === 'kubelet-serving-cert-approver' && a.ready > 0) };
}
const inspect = async (n, want) => { const [docs, ext] = [await talos.machineConfig(n.ip), await talos.resources(n.ip, 'extensions')]; return { ext, ...missing({ docs, ext }, want, n.talos) }; };

let cache, cachedAt = 0;
export const forget = () => { cachedAt = 0; };
export async function overview() {
  if (!talos.available()) return { ready: false, nodes: [] };
  if (cache && Date.now() - cachedAt < 30_000) return cache;
  const want = await wanted(), nodes = [];
  if (want.extensions || want.folder || want.certs) for (const n of want.s.nodes) {
    const r = n.ready ? await inspect(n, want).catch(e => ({ error: e.message })) : { error: 'Node ist nicht erreichbar.' };
    nodes.push({ name: n.name, error: r.error, config: (r.patches || []).length > 0, restart: (r.extensions || []).length > 0 });
  }
  const r = await get(url('configmap', ownNamespace, NAME)).then(c => c.data, e => { if (e.status === 404) return null; throw e; });
  cachedAt = Date.now(); cache = { ready: true, nodes, rollout: r && { state: r.state, message: r.message || '' } };
  return cache;
}
const mark = async data => { forget(); await merge(url('configmap', ownNamespace, NAME), { data }); };
export async function begin() {
  if (!talos.available()) throw conflict('Der Zugriff auf die Talos-API ist noch nicht freigeschaltet.');
await stop(); await post(url('configmap', ownNamespace), { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: NAME, namespace: ownNamespace }, data: { state: 'running', message: '' } });
  forget(); step().catch(() => {}); return {};
}
export async function stop() { await del(url('configmap', ownNamespace, NAME)).catch(e => { if (e.status !== 404) throw e; }); forget(); return {}; }

async function handle(n, r, data) {
  if (r.patches.length) {
    return start(n.name, 'Node vorbereiten', async log => {
      for (const p of r.patches) { log(p.kind === 'UserVolumeConfig' || p.machine?.kubelet?.extraMounts ? 'Ordner für Longhorn anlegen.' : 'Zertifikate für Messwerte einschalten.'); await talos.patch(n.ip, stringify(p), false, 'no-reboot'); }
      log('Fertig.');
    }, forget);
  }
  const key = `versucht.${n.name}`;
  // Dauerhaft gemerkt: Sonst würde ein Node, bei dem es nie klappt, immer wieder neu gestartet.
  if (data[key]) throw new Error('Die Erweiterungen fehlen auch nach dem Einspielen. Prüfe das Protokoll des Nodes.');
  const args = await upgradeArgs(n, r.ext, r.extensions);
  if ((await list('/apis/longhorn.io/v1beta2/volumes') || []).some(v => v.status?.robustness === 'degraded')) return; // Longhorn stellt gerade Kopien wieder her
  await mark({ [key]: '1' });
  return power(n.name, 'upgrade', { args, title: 'Erweiterungen einspielen', after: forget });
}
let busy = false;
/** Ein Schritt des Auftrags: höchstens ein Node zugleich, und nur wenn alle Nodes gesund sind. */
export async function step() {
  if (busy || !talos.available()) return;
  busy = true;
  try {
    const c = await get(url('configmap', ownNamespace, NAME)).catch(e => { if (e.status === 404) return null; throw e; });
    if (c?.data?.state !== 'running' || jobs.some(j => j.status === 'running')) return;
    const failed = jobs.find(j => ['Node vorbereiten', 'Erweiterungen einspielen'].includes(j.title) && j.status === 'failed' && !j.seen);
    if (failed) { failed.seen = true; return void await mark({ state: 'failed', message: `${failed.node}: ${failed.log.trim().split('\n').pop()}` }); }
    const want = await wanted(); if (want.s.nodes.some(n => !n.ready)) return;
    const open = [];
    for (const n of want.s.nodes) { const r = await inspect(n, want); if (r.patches.length || r.extensions.length) open.push({ n, r }); }
    if (!open.length) return void await stop();
    // Erst alles ohne Neustart, danach Arbeits-Nodes, zuletzt die Steuerung.
    open.sort((a, b) => (b.r.patches.length > 0) - (a.r.patches.length > 0) || a.n.controlPlane - b.n.controlPlane);
    await handle(open[0].n, open[0].r, c.data).catch(e => mark({ state: 'failed', message: `${open[0].n.name}: ${e.message}` }));
  } finally { busy = false; }
}
