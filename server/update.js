// Aktualisierung aus den GitHub-Veröffentlichungen. Die App tauscht nur ihr eigenes Image aus.
// Ändert eine Version mehr am Manifest (etwa Rechte), ist der Installer nötig: Rechte gibt sich die App nie selbst.
import fs from 'node:fs';
import { parseAllDocuments } from 'yaml';
import { get, post, merge, kube, url, ownNamespace, KubeError } from './k8s.js';
import { jobs } from './jobs.js';

export const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;
const REPO = 'dhartmann1979/TalosVirtManager', IMAGE = 'ghcr.io/dhartmann1979/talosvirtmanager', NAME = 'talosvirtmanager', CONFIG = 'talosvirtmanager-update';
const HOUR = 3600_000;
const conflict = m => new KubeError(409, m);

export function newer(a, b) {
  const p = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number), x = p(a), y = p(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** Manifest ohne die Versionsnummer im Image: Nur wenn das gleich bleibt, reicht ein Image-Tausch. */
export const shape = text => JSON.stringify(parseAllDocuments(text).map(d => d.toJS()).filter(Boolean),
  (k, v) => k === 'image' && typeof v === 'string' && v.startsWith(`${IMAGE}:`) ? IMAGE : v);

async function fetchOk(address, options = {}) {
  let r;
  try { r = await fetch(address, { ...options, signal: AbortSignal.timeout(20_000), headers: { 'user-agent': NAME, ...options.headers } }); } catch { throw new KubeError(502, 'GitHub ist nicht erreichbar. Braucht der Cluster einen Proxy oder ist der Internetzugang gesperrt?'); }
  if (!r.ok) throw new KubeError(502, r.status === 403 || r.status === 429 ? 'GitHub nimmt gerade keine Anfragen an. Versuche es in einer Stunde.' : `GitHub antwortet mit Fehler ${r.status}.`);
  return r;
}
const manifest = async v => (await fetchOk(`https://github.com/${REPO}/releases/download/v${v}/install.yaml`)).text();

let found = null, checkedAt = 0, problem = '';
async function check(force) {
  if (!force && Date.now() - checkedAt < 6 * HOUR) return;
  checkedAt = Date.now(); problem = '';
  try {
    const r = await (await fetchOk(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } })).json();
    const version = String(r.tag_name || '').replace(/^v/, '');
    if (!newer(version, VERSION)) { found = null; return; }
    const [now, next] = await Promise.all([manifest(VERSION), manifest(version)]);
    if (!next.includes(`image: ${IMAGE}:${version}\n`)) throw conflict('Die Veröffentlichung passt nicht zu ihrer Versionsnummer.');
    found = { version, installer: shape(now) !== shape(next), notes: `https://github.com/${REPO}/releases/tag/v${version}` };
  } catch (e) { problem = e.message; }
}

const configUrl = url('configmap', ownNamespace, CONFIG);
const gone = e => { if (e.status !== 404) throw e; return null; };
let auto; // undefined: noch nicht gelesen
async function readAuto() {
  // Ab Werk an, ausgeschaltet wird nur auf ausdrücklichen Wunsch.
  if (auto === undefined) auto = (await get(configUrl).catch(gone))?.data?.auto !== 'false';
  return auto;
}
export async function setAuto(b) {
  const data = { auto: String(b.auto === true) };
  await merge(configUrl, { data }).catch(e => { gone(e); return post(url('configmap', ownNamespace), { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: CONFIG, namespace: ownNamespace }, data }); });
  auto = b.auto === true; return {};
}

let installing = '';
/** Für den Zustand: laufende Version und die, die gerade eingespielt wird. */
export const running = () => ({ app: VERSION, updating: installing });
export async function overview(force = false) {
  await check(force);
  return { current: VERSION, latest: found?.version || null, installer: found?.installer || false, notes: found?.notes || null, auto: await readAuto(), installing, error: problem };
}

/** Vor dem Tausch prüfen, ob das Image wirklich ladbar ist: Beim Tausch läuft kurz keine App. */
async function available(version) {
  const repo = IMAGE.replace('ghcr.io/', '');
  const { token } = await (await fetchOk(`https://ghcr.io/token?scope=repository:${repo}:pull`)).json();
  await fetchOk(`https://ghcr.io/v2/${repo}/manifests/${version}`, { method: 'HEAD', headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.oci.image.index.v1+json' } });
}
// notice: Beim automatischen Update erst ankündigen, damit offene Seiten warten statt einen Fehler zu melden.
export async function install(notice = 0) {
  await check(true);
  if (problem) throw conflict(problem);
  if (!found) throw conflict('Es gibt keine neuere Version.');
  if (found.installer) throw conflict('Diese Version braucht neue Einstellungen im Cluster. Führe dafür den Installer aus.');
  if (jobs.some(j => j.status === 'running')) throw conflict('Warte, bis die laufenden Arbeiten fertig sind.');
  const { version } = found;
  await available(version);
  installing = version;
  try {
    if (notice) await new Promise(done => setTimeout(done, notice));
    await kube('PATCH', url('deployment', ownNamespace, NAME), { spec: { template: { spec: { containers: [{ name: NAME, image: `${IMAGE}:${version}` }] } } } }, { type: 'application/strategic-merge-patch+json' });
  } catch (e) { installing = ''; throw e; }
  return { version };
}

let triedAt = 0;
export async function tick() {
  if (installing || process.env.UPDATE_AUTO === '0' || !(await readAuto())) return;
  await check(false);
  // Nach einem Fehlschlag erst in einer Stunde wieder.
  if (found && !found.installer && !jobs.some(j => j.status === 'running') && Date.now() - triedAt > HOUR) { triedAt = Date.now(); await install(8000); }
}
