// Länger laufende Node-Aktionen: räumen, neu starten, herunterfahren, aktualisieren.
import { get, post, merge, url, ownNamespace, kube } from './k8s.js';
import { state, invalidate } from './state.js';
import * as talos from './talos.js';

export const jobs = [];
const RELEASE = 'talosvirtmanager.io/uncordon-after-boot';
const wait = ms => new Promise(r => setTimeout(r, ms));
const conflict = m => Object.assign(new Error(m), { status: 409 });
const self = process.env.POD_NAME;

export const cordon = (node, on, annotations) => merge(url('node', null, node), { spec: { unschedulable: on || null }, ...(annotations && { metadata: { annotations } }) });

export function start(node, title, work, after = () => {}, extra = {}) {
  if (jobs.some(j => j.node === node && j.status === 'running')) throw conflict('Auf diesem Node läuft bereits eine Aktion.');
  const job = { id: crypto.randomUUID(), node, title, status: 'running', started: new Date().toISOString(), log: '', ...extra };
  const log = t => { job.log = (job.log + (t.endsWith('\n') ? t : `${t}\n`)).slice(-20_000); };
  jobs.unshift(job); trim();
  work(log, job).then(() => { job.status = 'done'; }, e => { job.status = 'failed'; log(`Fehler: ${e.message}`); })
    .finally(() => { job.ended = new Date().toISOString(); job.cancellable = false; invalidate(); after(); });
  return job;
}

/** Die letzten 20 bleiben sichtbar. Laufende Arbeiten fallen nie heraus, auch wenn es mehr sind. */
function trim() {
  for (let i = jobs.length - 1; i >= 0 && jobs.length > 20; i--) if (jobs[i].status !== 'running') jobs.splice(i, 1);
}
export function cancel(id) {
  const j = jobs.find(x => x.id === id);
  if (!j?.cancellable || j.status !== 'running') throw conflict('Diese Aktion lässt sich nicht mehr abbrechen.');
  j.cancelled = true; j.log += 'Wird abgebrochen.\n'; return {};
}

export function evictable(p) {
  return !['Succeeded', 'Failed'].includes(p.status?.phase) && !p.metadata.annotations?.['kubernetes.io/config.mirror'] &&
    !(p.metadata.ownerReferences || []).some(o => o.kind === 'DaemonSet') && !(p.metadata.namespace === ownNamespace && p.metadata.name === self);
}
async function drain(node, log) {
  await cordon(node, true);
  log('Node nimmt keine neuen Aufgaben mehr an.');
  const end = Date.now() + 10 * 60_000;
  let before = -1;
  for (;;) {
    const pods = (await get(`/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${node}`)}`)).items.filter(evictable);
    if (!pods.length) return log('Alle Aufgaben sind verschoben.');
    if (pods.length !== before) log(`Noch ${pods.length} Aufgaben: ${pods.slice(0, 6).map(p => p.metadata.name).join(', ')}${pods.length > 6 ? ' …' : ''}`);
    before = pods.length;
    if (Date.now() > end) throw new Error('Nach 10 Minuten laufen noch Aufgaben auf dem Node. Der Node bleibt gesperrt, es wurde nichts neu gestartet.');
    await Promise.all(pods.filter(p => !p.metadata.deletionTimestamp).map(p => post(url('pod', p.metadata.namespace, p.metadata.name, 'eviction'), {
      apiVersion: 'policy/v1', kind: 'Eviction', metadata: { name: p.metadata.name, namespace: p.metadata.namespace },
    // 429 heißt: noch nicht jetzt. Bei VMs stößt genau das die Live-Migration an.
    }).catch(e => { if (![404, 409, 429].includes(e.status)) throw e; })));
    await wait(4000);
  }
}
export const startDrain = node => start(node, 'Räumen', log => drain(node, log));

async function find(name) {
  const s = await state(), n = s.nodes.find(x => x.name === name);
  if (!n) throw Object.assign(new Error('Node nicht gefunden.'), { status: 404 });
  return { n, s };
}
/** Steuerungs-Nodes nur einzeln neu starten, sonst verliert etcd die Mehrheit. */
function protectEtcd(n, s) {
  if (!n.controlPlane) return;
  const others = s.nodes.filter(x => x.controlPlane && x.name !== n.name);
  const bad = others.find(x => !x.ready || jobs.some(j => j.node === x.name && j.status === 'running' && j.down));
  if (bad) throw conflict(`${bad.name} ist gerade nicht verfügbar. Es darf immer nur ein Steuerungs-Node gleichzeitig ausfallen.`);
}
async function awaitBoot(name, boot, log) {
  log('Warte, bis der Node wieder da ist.');
  for (const end = Date.now() + 20 * 60_000; Date.now() < end; await wait(5000)) {
    try {
      const o = await get(url('node', null, name));
      if (o.status.nodeInfo.bootID !== boot && o.status.conditions.some(c => c.type === 'Ready' && c.status === 'True')) return log('Node ist wieder bereit.');
    } catch { /* API kann beim Neustart eines Steuerungs-Nodes kurz fehlen */ }
  }
  throw new Error('Der Node hat sich nach 20 Minuten nicht zurückgemeldet.');
}
export async function power(name, action, opts = {}) {
  const { n, s } = await find(name);
  if (!talos.available()) throw conflict('Der Zugriff auf die Talos-API ist noch nicht freigeschaltet. Die Anleitung steht unter „Einstellungen“.');
  if (!n.ready && !opts.force) throw conflict('Der Node ist nicht bereit.');
  protectEtcd(n, s);
  const args = action === 'upgrade' ? opts.args || talos.upgradeArgs(n.talos, opts) : null;
  const single = s.nodes.length === 1;
  return start(name, { reboot: 'Neustart', shutdown: 'Herunterfahren', upgrade: opts.title || 'Talos-Upgrade' }[action], async log => {
    if (!single && opts.drain !== false) {
      // Merker am Node: Freigabe klappt auch dann, wenn diese App selbst mit neu startet.
      if (!n.cordoned) await cordon(name, true, { [RELEASE]: n.boot });
      await drain(name, log);
    }
    if (action === 'reboot') { await talos.reboot(n.ip); log('Neustart ausgelöst.'); }
    if (action === 'shutdown') { await talos.shutdown(n.ip); return log('Herunterfahren ausgelöst.'); }
    if (action === 'upgrade') { log('Upgrade startet.'); await talos.upgrade(n.ip, args, log); }
    await awaitBoot(name, n.boot, log);
    await opts.verify?.(log);
  }, opts.after, { down: true });
}

/** Für Anfragen aus der Oberfläche: nur bekannte Felder weitergeben. */
export const powerFrom = (name, action, b) => power(name, action, { version: b.version, image: b.image, drain: b.drain, force: b.force === true });

/** Regelmäßig: neu gestartete Nodes freigeben und den Talos-Zugang anlegen, sobald er erlaubt ist. */
export async function reconcile() {
  for (const n of (await get(url('node'))).items) {
    const mark = n.metadata.annotations?.[RELEASE];
    if (mark && mark !== n.status.nodeInfo.bootID && n.status.conditions.some(c => c.type === 'Ready' && c.status === 'True')) await cordon(n.metadata.name, false, { [RELEASE]: null });
  }
  if (!talos.available()) {
    await kube('POST', url('talosaccess', ownNamespace), {
      apiVersion: 'talos.dev/v1alpha1', kind: 'ServiceAccount', metadata: { name: 'talosvirtmanager-talos', namespace: ownNamespace }, spec: { roles: ['os:admin'] },
    }).catch(e => { if (![404, 409].includes(e.status)) throw e; });
  }
}
