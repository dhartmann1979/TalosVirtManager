// Backup auf NAS (NFS, SMB) oder S3. Longhorn überträgt die Daten, diese Datei bündelt Festplatten zu einem Backup,
// legt die Einstellungen der VM dazu, führt den Zeitplan aus und stellt wieder her.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { get, list, post, put, merge, del, url, virtSub, ownNamespace } from './k8s.js';
import { state, isSystem } from './state.js';
import { InputError, MANAGED, name as label, int, HOOK, hasClip, clipAnnotation } from './manifests.js';
import { start, jobs } from './jobs.js';
import { memo } from './memo.js';

const fail = m => { throw new InputError(m); };
const conflict = m => Object.assign(new Error(m), { status: 409 });
const wait = ms => new Promise(r => setTimeout(r, ms));
const LH = '/apis/longhorn.io/v1beta2/namespaces/longhorn-system', LONGHORN = 'driver.longhorn.io';
const lh = (kind, n) => `${LH}/${kind}${n ? `/${encodeURIComponent(n)}` : ''}`;
const SNAP = '/apis/snapshot.storage.k8s.io/v1', content = n => `${SNAP}/volumesnapshotcontents${n ? `/${n}` : ''}`, snapOf = (ns, n) => `${SNAP}/namespaces/${encodeURIComponent(ns)}/volumesnapshots${n ? `/${n}` : ''}`;
const SECRET = 'talosvirtmanager-backup', CONFIG = 'talosvirtmanager-backup', SECRETS = '/api/v1/namespaces/longhorn-system/secrets';
const L = k => `talosvirtmanager.io/${k}`;
const gone = e => { if (e.status !== 404) throw e; };

// ---------- Ziel ----------
const HOST = /^([a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:]+\])$/i;
/** Formular zu Longhorn-Adresse und Zugangsdaten. */
export function target(b) {
  const text = (v, what) => { const s = String(v ?? '').trim(); if (!s || /[\r\n]/.test(s)) fail(`${what} angeben.`); return s; };
  if (b.kind === 'none') return { url: '', data: null };
  if (b.kind === 'nfs') {
    if (!HOST.test(b.host || '')) fail('Server: Name oder IP-Adresse angeben.');
    if (!/^\/[\w.\-/]*$/.test(b.path || '') || b.path.includes('..')) fail('Freigabe: Pfad angeben, zum Beispiel /volume1/backup. Leer- und Sonderzeichen sind nicht möglich.');
    const opt = String(b.options || '').trim(); if (opt && !/^[a-z0-9_]+(=[a-z0-9.]+)?(,[a-z0-9_]+(=[a-z0-9.]+)?)*$/i.test(opt)) fail('NFS-Optionen: zum Beispiel nfsvers=4.1,soft,timeo=600.');
    return { url: `nfs://${b.host}:${b.path}${opt ? `?nfsOptions=${opt}` : ''}`, data: null };
  }
  if (b.kind === 'smb') {
    if (!HOST.test(b.host || '')) fail('Server: Name oder IP-Adresse angeben.');
    const share = String(b.path || '').replace(/^\/+|\/+$/g, '');
    if (!/^[\w.\-$][\w.\-/$]*$/.test(share) || share.includes('..')) fail('Freigabe: Namen angeben, zum Beispiel backup. Leer- und Sonderzeichen sind nicht möglich.');
    return { url: `cifs://${b.host}/${share}`, data: { CIFS_USERNAME: text(b.user, 'Benutzername'), CIFS_PASSWORD: text(b.password, 'Passwort') } };
  }
  if (b.kind === 's3') {
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b.bucket || '')) fail('Bucket: gültigen Namen angeben.');
    const region = b.region || 'us-east-1'; if (!/^[a-z0-9-]{2,40}$/.test(region)) fail('Region: zum Beispiel eu-central-1.');
    const folder = String(b.folder || '').replace(/^\/+|\/+$/g, ''); if (folder && (!/^[\w.\-/]+$/.test(folder) || folder.includes('..'))) fail('Ordner: nur Buchstaben, Ziffern, Punkt, Strich und Schrägstrich.');
    let endpoint; if (b.endpoint) { try { endpoint = new URL(b.endpoint); } catch { /* unten */ } if (!endpoint || !/^https?:$/.test(endpoint.protocol) || endpoint.pathname !== '/' || endpoint.username || endpoint.search) fail('Adresse des Anbieters: zum Beispiel https://s3.example.com, ohne Pfad.'); }
    if (b.cert && !/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(b.cert.trim())) fail('Zertifikat: im PEM-Format einfügen.');
    return { url: `s3://${b.bucket}@${region}/${folder ? `${folder}/` : ''}`, data: {
      AWS_ACCESS_KEY_ID: text(b.key, 'Zugriffsschlüssel'), AWS_SECRET_ACCESS_KEY: text(b.secret, 'Geheimer Schlüssel'),
      ...(endpoint && { AWS_ENDPOINTS: endpoint.origin }), ...(b.hosted === true && { VIRTUAL_HOSTED_STYLE: 'true' }), ...(b.cert && { AWS_CERT: b.cert.trim() }) } };
  }
  return fail('Ziel auswählen.');
}
const busy = () => jobs.some(j => j.status === 'running' && /^(Backup|Wiederherstellung)$/.test(j.title));
export async function setTarget(b) {
  const t = target(b);
  if (busy()) throw conflict('Gerade läuft ein Backup oder eine Wiederherstellung. Warte, bis sie fertig ist.');
  await get(lh('backuptargets', 'default')).catch(e => { throw e.status === 404 ? conflict('Backups brauchen Longhorn. Der Installer richtet es ein.') : e; });
  // Löschen und neu anlegen statt ändern: So braucht die App kein Recht, Zugangsdaten zu lesen.
  await del(`${SECRETS}/${SECRET}`).catch(gone);
  if (t.data) await post(SECRETS, { apiVersion: 'v1', kind: 'Secret', metadata: { name: SECRET, namespace: 'longhorn-system', labels: MANAGED }, type: 'Opaque', stringData: t.data });
  await merge(lh('backuptargets', 'default'), { spec: { backupTargetURL: t.url, credentialSecret: t.data ? SECRET : '', pollInterval: '5m0s', syncRequestedAt: stamp() } });
  forget(); return {};
}
const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
export async function sync() { await merge(lh('backuptargets', 'default'), { spec: { syncRequestedAt: stamp() } }); forget(); return {}; }

// ---------- Beschreibung einer VM ----------
export const pack = o => zlib.gzipSync(JSON.stringify(o), { level: 9 }).toString('base64url');
export const unpack = s => JSON.parse(zlib.gunzipSync(Buffer.from(s, 'base64url'), { maxOutputLength: 1 << 20 }).toString());
const claimOf = v => v.dataVolume?.name || v.persistentVolumeClaim?.claimName;
const CLOUD = ['cloudInitNoCloud', 'cloudInitConfigDrive'];

/** Alles, was die VM ausmacht, ohne Zugangsdaten. ISO-Dateien bleiben draußen. */
export function describe(vm, vmi) {
  const spec = structuredClone(vm.spec), t = spec.template, d = t.spec.domain, disks = [];
  for (const k of ['dataVolumeTemplates', 'running', 'runStrategy']) delete spec[k];
  if (spec.instancetype) delete spec.instancetype.revisionName;
  if (spec.preference) delete spec.preference.revisionName;
  const cd = new Set((d.devices?.disks || []).filter(x => x.cdrom).map(x => x.name)); let cloud;
  t.spec.volumes = (t.spec.volumes || []).flatMap(v => {
    const claim = claimOf(v), ci = CLOUD.find(k => v[k]);
    if (claim && !cd.has(v.name)) { disks.push(claim); return [{ name: v.name, persistentVolumeClaim: { claimName: claim } }]; }
    if (ci) { cloud = ci; return [{ name: v.name, [ci]: {} }]; }
    return claim || v.hostDisk ? [] : [v];
  });
  const left = new Set(t.spec.volumes.map(v => v.name));
  if (d.devices?.disks) d.devices.disks = d.devices.disks.filter(x => left.has(x.name));
  // Gleiche Kennung und Netzwerkadresse: Windows bleibt aktiviert, Linux findet sein Netzwerk wieder.
  const uuid = vmi?.spec?.domain?.firmware?.uuid; if (uuid) d.firmware = { ...d.firmware, uuid };
  for (const i of d.devices?.interfaces || []) { const mac = vmi?.status?.interfaces?.find(x => x.name === i.name)?.mac; if (i.masquerade && mac) i.macAddress ||= mac; }
  t.metadata = { labels: t.metadata?.labels || {}, clip: hasClip(t.metadata?.annotations) };
  return { v: 1, spec, disks, cloud, os: vm.metadata.annotations?.[L('os')] || vmi?.status?.guestOSInfo?.prettyName };
}
/** Baut aus der Beschreibung wieder eine VM. Fremde Hooks und Pfade vom Node werden nie übernommen: Wer auf das NAS schreiben darf, soll damit nichts im Cluster starten. */
export function rebuild(def, { name, ns, claims, copy }) {
  const spec = structuredClone(def.spec), t = spec.template, d = t.spec.domain, own = Boolean(t.metadata?.labels?.['kubevirt.io/domain']);
  t.metadata = { labels: { ...(!copy && t.metadata?.labels), ...((own || copy) && { 'kubevirt.io/domain': name }) }, ...(t.metadata?.clip && { annotations: { [HOOK]: clipAnnotation(null, true) } }) };
  delete t.metadata.labels['vm.kubevirt.io/name'];
  t.spec.volumes = (t.spec.volumes || []).filter(v => !v.hostDisk).map(v => {
    const c = claimOf(v), ci = CLOUD.find(k => v[k]);
    if (c) return { name: v.name, persistentVolumeClaim: { claimName: claims[c] || fail('Das Backup ist unvollständig.') } };
    return ci ? { name: v.name, [ci]: { secretRef: { name: `${name}-cloudinit` } } } : v;
  });
  const left = new Set(t.spec.volumes.map(v => v.name));
  if (d.devices?.disks) d.devices.disks = d.devices.disks.filter(x => left.has(x.name));
  if (copy) { delete t.spec.hostname; for (const i of d.devices?.interfaces || []) if (!i.masquerade) delete i.macAddress; }
  for (const k of ['dataVolumeTemplates', 'running']) delete spec[k];
  // Neutrale cloud-init-Daten: Das System ist fertig eingerichtet, Benutzer, Schlüssel und Paketquellen bleiben, wie sie sind.
  const calm = { users: [], ssh_deletekeys: false, disable_root: false, preserve_hostname: true, locale: false, package_update: false, apt: { preserve_sources_list: true } };
  return {
    vm: { apiVersion: 'kubevirt.io/v1', kind: 'VirtualMachine', metadata: { name, namespace: ns, labels: MANAGED, ...(def.os && { annotations: { [L('os')]: String(def.os) } }) }, spec: { ...spec, runStrategy: 'Halted' } },
    secret: def.cloud ? { apiVersion: 'v1', kind: 'Secret', metadata: { name: `${name}-cloudinit`, namespace: ns, labels: MANAGED }, type: 'Opaque', stringData: { userdata: `#cloud-config\n${JSON.stringify(calm, null, 1)}\n` } } : null,
  };
}

// ---------- Zeitplan ----------
const DAY = 86400_000;
function local(t, tz) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map(x => [x.type, Number(x.value)])); return p; }
function moment(y, m, d, h, mi, tz) { const want = Date.UTC(y, m - 1, d, h, mi); let t = want; for (let i = 0; i < 2; i++) { const p = local(t, tz); t += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); } return t; }
/** Letzter (dir -1) oder nächster (dir 1) Termin des Zeitplans. Sommerzeit ist berücksichtigt. */
export function term(s, dir, now = Date.now()) {
  const p = local(now, s.tz), [h, mi] = s.time.split(':').map(Number);
  for (let i = -1; i <= 8; i++) {
    const day = new Date(Date.UTC(p.year, p.month - 1, p.day) + dir * i * DAY);
    if (s.every === 'week' && day.getUTCDay() !== s.weekday) continue;
    const t = moment(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, mi, s.tz);
    if (dir < 0 ? t <= now : t > now) return t;
  }
  return null;
}
export function plan(b) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '')) fail('Uhrzeit angeben.');
  if (!['day', 'week'].includes(b.every)) fail('Rhythmus auswählen.');
  try { new Intl.DateTimeFormat('de', { timeZone: b.tz || 'x' }); } catch { fail('Unbekannte Zeitzone.'); }
  const skip = [].concat(b.skip || []); if (skip.length > 2000 || skip.some(k => !/^(vm|volume)\/[a-z0-9-]{1,63}\/[a-z0-9.-]{1,253}$/.test(k))) fail('Auswahl ist ungültig.');
  return { on: b.on === true, every: b.every, weekday: int(b.weekday ?? 0, 0, 6, 'Wochentag'), time: b.time, tz: b.tz, keep: int(b.keep, 1, 365, 'Anzahl der Backups'), skip, since: new Date().toISOString() };
}
const configUrl = url('configmap', ownNamespace, CONFIG);
let schedule; // undefined: noch nicht gelesen
async function readPlan() {
  if (schedule !== undefined) return schedule;
  const c = await get(configUrl).catch(gone);
  try { schedule = c ? JSON.parse(c.data.plan) : null; } catch { schedule = null; }
  return schedule;
}
export async function setPlan(b) {
  const s = plan(b), o = { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: CONFIG, namespace: ownNamespace, labels: MANAGED }, data: { plan: JSON.stringify(s) } };
  await merge(configUrl, { data: o.data }).catch(e => { gone(e); return post(url('configmap', ownNamespace), o); });
  schedule = s; tried.clear(); idle = { term: 0, at: 0 }; forget(); return {};
}

// ---------- Stand ----------
/** Longhorn-Backups zu vollständigen Ständen zusammenfassen. */
export function collect(backups) {
  const sets = new Map(); let foreign = 0;
  for (const b of backups) {
    const l = { ...b.spec?.labels, ...b.status?.labels }, id = l[L('set')];
    if (!id || !['vm', 'volume'].includes(l[L('type')]) || !l[L('name')]) { foreign++; continue; }
    if (!sets.has(id)) sets.set(id, { id, type: l[L('type')], ns: l[L('ns')], name: l[L('name')], at: l[L('at')], by: l[L('by')], cluster: l[L('cluster')], count: Number(l[L('count')]) || 1, parts: [] });
    sets.get(id).parts.push({ backup: b.metadata.name, volume: b.status?.volumeName || b.metadata.labels?.['backup-volume'], claim: l[L('claim')], def: l[L('def')], state: b.status?.state || '', progress: b.status?.progress || 0, size: Number(b.status?.size) || 0, volumeSize: b.status?.volumeSize, sent: Number(b.status?.newlyUploadDataSize) || 0, error: b.status?.error, deleting: Boolean(b.metadata.deletionTimestamp), snapshot: b.spec?.snapshotName || b.status?.snapshotName });
  }
  for (const s of sets.values()) {
    const p = s.parts, bad = p.find(x => ['Error', 'Unknown'].includes(x.state)), done = p.filter(x => x.state === 'Completed').length;
    s.state = p.some(x => x.deleting) ? 'deleting' : bad ? 'bad' : done >= s.count ? 'done' : p.length < s.count && done === p.length ? 'partial' : 'running';
    s.error = bad?.error; s.size = p.reduce((a, x) => a + x.size, 0); s.sent = p.reduce((a, x) => a + x.sent, 0); s.progress = Math.round(p.reduce((a, x) => a + (x.state === 'Completed' ? 100 : x.progress), 0) / s.count);
  }
  return { sets: [...sets.values()].sort((a, b) => String(b.at).localeCompare(String(a.at))), foreign };
}
let cluster;
const clusterId = async () => cluster ||= (await get(url('namespace', null, 'kube-system'))).metadata.uid;
const cached = memo(load, 4000);
export const forget = () => cached.forget();
const read = fresh => { if (fresh) cached.forget(); return cached(); };
async function load() {
  const [s, t, backups, volumes, p, me] = await Promise.all([state(), get(lh('backuptargets', 'default')).catch(gone), list(lh('backups')), list(lh('volumes')), readPlan(), clusterId()]);
  if (!t || backups === null) return { longhorn: false, items: [], sets: [], plan: p };
  const { sets, foreign } = collect(backups), on = new Set((volumes || []).map(v => v.metadata.name)), at = v => on.has(v?.pv);
  const vol = (ns, n) => s.volumes.find(v => v.ns === ns && v.name === n), items = new Map();
  const add = o => items.set(`${o.type}/${o.ns}/${o.name}`, { ...o, key: `${o.type}/${o.ns}/${o.name}`, sets: [] });
  for (const v of s.vms) {
    const disks = v.disks.filter(d => !d.iso), bad = disks.filter(d => !at(vol(v.ns, d.claim)));
    add({ type: 'vm', ns: v.ns, name: v.name, created: v.created, exists: true, size: disks.reduce((a, d) => a + d.size, 0), reason: !disks.length ? 'Hat keine Festplatte.' : bad.length ? `„${bad[0].claim}“ liegt nicht in Longhorn oder ist noch nicht bereit.` : null });
  }
  const taken = new Set(s.vms.flatMap(v => v.disks.map(d => `${v.ns}/${d.claim}`)));
  for (const v of s.volumes) if (!v.system && !v.temporary && !taken.has(`${v.ns}/${v.name}`)) add({ type: 'volume', ns: v.ns, name: v.name, created: v.created, exists: true, size: v.size, usedBy: v.usedBy, reason: at(v) ? null : 'Liegt nicht in Longhorn oder ist noch nicht bereit.' });
  for (const x of sets) { const k = `${x.type}/${x.ns}/${x.name}`; if (!items.has(k)) add({ type: x.type, ns: x.ns, name: x.name, exists: false, size: x.size }); items.get(k).sets.push(x); }
  const cond = (t.status?.conditions || []).find(c => c.type === 'Unavailable' && c.status === 'True');
  return {
    longhorn: true, foreign, me, sets, plan: p, last: p?.on ? term(p, -1) : null, next: p?.on ? term(p, 1) : null, items: [...items.values()], volumes: on,
    target: { url: t.spec.backupTargetURL || '', ready: Boolean(t.status?.available), error: t.spec.backupTargetURL && !t.status?.available ? cond?.message : undefined, synced: t.status?.lastSyncedAt },
  };
}
const kindOf = u => ({ nfs: 'nfs', cifs: 'smb', s3: 's3', azblob: 'azure' })[u.split(':')[0]] || null;
export async function overview() {
  const d = await read(); if (!d.longhorn) return { longhorn: false, items: [] };
  return { longhorn: true, foreign: d.foreign, plan: d.plan, next: d.next, target: { ...d.target, kind: kindOf(d.target.url) },
    items: d.items.map(i => ({ ...i, planned: Boolean(d.plan?.on && i.exists && !i.reason && !d.plan.skip.includes(i.key)), sets: i.sets.map(({ parts, cluster: c, ...x }) => ({ ...x, foreign: c !== d.me })) })) };
}

// ---------- Sichern ----------
const title = i => `${i.type === 'vm' ? 'VM' : 'Volume'} ${i.name} (${i.ns})`;
const targetReady = d => { if (!d.longhorn) throw conflict('Backups brauchen Longhorn. Der Installer richtet es ein.'); if (!d.target.url) throw conflict('Richte zuerst ein Ziel für die Backups ein.'); if (!d.target.ready) throw conflict('Das Backup-Ziel ist gerade nicht erreichbar.'); };
export async function run(b, by = 'hand') {
  const d = await read(true); targetReady(d);
  const item = d.items.find(i => i.key === `${b.type}/${b.ns}/${b.name}` && i.exists); if (!item) throw Object.assign(new Error('Nicht gefunden.'), { status: 404 });
  if (item.reason) throw conflict(item.reason);
  if (item.sets.some(s => s.state === 'running')) throw conflict('Davon läuft gerade schon ein Backup.');
  return start(title(item), 'Backup', (log, job) => save(item, by, d.me, log, job), forget, { cancellable: true });
}
async function save(item, by, me, log, job) {
  const id = crypto.randomBytes(6).toString('hex'), { ns, name } = item; let def, claims, vmi;
  if (item.type === 'vm') {
    const vm = await get(url('vm', ns, name)); vmi = await get(url('vmi', ns, name)).catch(gone);
    def = describe(vm, vmi); claims = def.disks;
  } else { def = { v: 1 }; claims = [name]; }
  const pvcs = []; def.pvc = {};
  for (const c of claims) { const p = await get(url('volume', ns, c)); if (!p.spec.volumeName) throw new Error(`„${c}“ hat noch keinen Speicher.`); pvcs.push(p); def.pvc[c] = { mode: p.spec.volumeMode, access: p.spec.accessModes, class: p.spec.storageClassName }; }
  const packed = pack(def); if (packed.length > 100_000) throw new Error('Die Einstellungen der VM sind zu umfangreich für ein Backup.');
  const at = new Date().toISOString(), parts = pvcs.map((p, i) => ({ name: `tvm-${id}-${i}`, volume: p.spec.volumeName, claim: p.metadata.name }));
  const drop = async () => { for (const p of parts) { await del(lh('backups', p.name)).catch(gone); await del(lh('snapshots', p.name)).catch(gone); } };
  const cancelled = () => { if (job.cancelled) throw new Error('Abgebrochen. Frühere Backups sind unverändert.'); };
  try {
    // Mit Gast-Agent hält das System kurz inne und schreibt alles weg. Der Schutz löst sich nach einer Minute von selbst.
    const agent = vmi?.status?.phase === 'Running' && vmi.status.conditions?.some(c => c.type === 'AgentConnected' && c.status === 'True') && !vmi.status.conditions.some(c => c.type === 'Paused' && c.status === 'True');
    let frozen = false; if (agent) frozen = await put(virtSub('virtualmachineinstances', ns, name, 'freeze'), { unfreezeTimeout: '1m0s' }).then(() => true, e => { log(`Anhalten der Dateisysteme abgelehnt: ${e.message}`); return false; });
    if (vmi) log(frozen ? 'Dateisysteme sind kurz angehalten, der Stand ist sauber.' : agent ? 'Der Stand entspricht dem nach einem Stromausfall.' : 'Ohne Gast-Agent entspricht der Stand dem nach einem Stromausfall.');
    const ready = async ms => { const todo = new Set(parts.map(p => p.name)); for (const end = Date.now() + ms; todo.size && Date.now() < end; await wait(1000)) for (const n of todo) { const s = await get(lh('snapshots', n)); if (s.status?.error) throw new Error(`Snapshot: ${s.status.error}`); if (s.status?.creationTime) todo.delete(n); } return !todo.size; };
    let ok;
    try {
      await Promise.all(parts.map(p => post(lh('snapshots'), { apiVersion: 'longhorn.io/v1beta2', kind: 'Snapshot', metadata: { name: p.name, namespace: 'longhorn-system' }, spec: { volume: p.volume, createSnapshot: true } })));
      ok = await ready(frozen ? 45_000 : 600_000);
    } finally { if (frozen) await put(virtSub('virtualmachineinstances', ns, name, 'unfreeze')).catch(() => log('Die VM läuft spätestens nach einer Minute von selbst weiter.')); }
    if (!ok && !(await ready(600_000))) throw new Error('Longhorn hat den Stand nach 10 Minuten nicht festgehalten.');
    cancelled(); log(`Stand festgehalten, ${parts.length === 1 ? 'eine Festplatte' : `${parts.length} Festplatten`}. Übertragung startet.`);
    for (const p of parts) await post(lh('backups'), { apiVersion: 'longhorn.io/v1beta2', kind: 'Backup', metadata: { name: p.name, namespace: 'longhorn-system', labels: { 'backup-volume': p.volume } }, spec: { snapshotName: p.name, labels: {
      [L('set')]: id, [L('type')]: item.type, [L('ns')]: ns, [L('name')]: name, [L('claim')]: p.claim, [L('count')]: String(parts.length), [L('by')]: by, [L('at')]: at, [L('cluster')]: me, [L('def')]: packed } } });
    let before = 0;
    for (const end = Date.now() + 3 * DAY; ; await wait(4000)) {
      cancelled();
      const now = []; for (const p of parts) now.push((await get(lh('backups', p.name))).status || {});
      const bad = now.find(x => ['Error', 'Unknown'].includes(x.state)); if (bad) throw new Error(bad.error || 'Longhorn meldet einen Fehler bei der Übertragung.');
      if (now.every(x => x.state === 'Completed')) break;
      const pc = Math.round(now.reduce((a, x) => a + (x.state === 'Completed' ? 100 : x.progress || 0), 0) / now.length); if (pc >= before + 10) { log(`${pc} % übertragen.`); before = pc; }
      if (Date.now() > end) throw new Error('Nach drei Tagen ist die Übertragung noch nicht fertig.');
    }
  } catch (e) { job.cancellable = false; if (job.cancelled) await drop(); throw e; }
  job.cancellable = false; log('Backup ist vollständig.'); await tidy().catch(e => log(`Aufräumen: ${e.message}`));
}
/** Welche Stände dürfen weg? Nur eigene, automatisch erstellte über der gewünschten Anzahl und fehlgeschlagene vor einem gelungenen. */
export function outdated(sets, keep, me) {
  const out = [];
  for (const g of Map.groupBy(sets.filter(s => s.cluster === me), s => `${s.type}/${s.ns}/${s.name}`).values()) {
    const good = g.filter(s => s.state === 'done');
    if (keep) out.push(...good.filter(s => s.by === 'auto').slice(keep));
    out.push(...g.filter(s => ['bad', 'partial'].includes(s.state) && good.length && good[0].at > s.at));
  }
  return out;
}
/** Snapshots im Cluster: je Volume bleibt nur der jüngste gesicherte, darauf baut das nächste Backup auf. */
export function spare(snapshots, sets, now = Date.now()) {
  const parts = new Map(sets.flatMap(s => s.parts.map(p => [p.snapshot, p.state]))), age = s => now - Date.parse(s.metadata.creationTimestamp), out = [];
  for (const g of Map.groupBy(snapshots.filter(s => /^tvm-[0-9a-f]{12}-\d+$/.test(s.metadata.name)), s => s.spec.volume).values()) {
    const sorted = g.sort((a, b) => age(a) - age(b)), newest = sorted.find(s => parts.get(s.metadata.name) === 'Completed');
    out.push(...sorted.filter(s => s !== newest && age(s) > 3600_000 * (parts.has(s.metadata.name) || newest ? 0.25 : 24) && !['', 'New', 'Pending', 'InProgress'].includes(parts.get(s.metadata.name))));
  }
  return out;
}
async function tidy() {
  const d = await read(true); if (!d.longhorn || !d.target.ready) return;
  for (const s of outdated(d.sets, d.plan?.on ? d.plan.keep : 0, d.me)) for (const p of s.parts) await del(lh('backups', p.backup)).catch(gone);
  for (const s of spare(await list(lh('snapshots')) || [], d.sets)) await del(lh('snapshots', s.metadata.name)).catch(gone);
}
const find = (d, id) => d.sets.find(s => s.id === id) || (() => { throw Object.assign(new Error('Dieses Backup gibt es nicht mehr.'), { status: 404 }); })();
export async function remove(id) {
  const d = await read(true); targetReady(d); const s = find(d, id);
  if (busy()) throw conflict('Gerade läuft ein Backup oder eine Wiederherstellung. Warte, bis sie fertig ist.');
  for (const p of s.parts) await del(lh('backups', p.backup)).catch(gone);
  forget(); return {};
}

// ---------- Wiederherstellen ----------
export function pickClass(want, classes, forVm) {
  const ok = classes.filter(c => c.provisioner === LONGHORN && !c.late);
  return ok.find(c => c.name === want) || (forVm && ok.find(c => c.forVms)) || ok.find(c => c.default) || ok[0] || fail('Zum Wiederherstellen braucht der Cluster eine Speicherklasse von Longhorn.');
}
export async function restore(b) {
  const d = await read(true); targetReady(d); const set = find(d, b.id);
  if (set.state !== 'done') throw conflict('Dieses Backup ist nicht vollständig.');
  const ns = label(b.ns, 'Bereich'), name = set.type === 'vm' || b.name !== set.name ? label(b.name) : set.name, s = await state();
  if (isSystem(ns)) fail('In Systembereiche wird nicht wiederhergestellt.');
  if (set.type === 'vm' && name.length > 50) fail('Name: höchstens 50 Zeichen.');
  let def; try { def = unpack(set.parts.find(p => p.def).def); } catch { throw conflict('Die Beschreibung in diesem Backup ist beschädigt.'); }
  const copy = name !== set.name || ns !== set.ns, claims = {};
  for (const p of set.parts) claims[p.claim] = set.type === 'volume' ? name : name === set.name ? p.claim : p.claim.startsWith(`${set.name}-`) ? name + p.claim.slice(set.name.length) : `${name}-${p.claim}`.slice(0, 63).replace(/[^a-z0-9]+$/, '');
  if (new Set(Object.values(claims)).size !== set.parts.length) fail('Mit diesem Namen lassen sich die Festplatten nicht eindeutig benennen.');
  if (set.type === 'vm' && s.vms.some(v => v.ns === ns && v.name === name)) throw conflict(`Die VM „${name}“ gibt es schon. Wähle einen anderen Namen oder lösche sie zuerst.`);
  const there = s.volumes.filter(v => v.ns === ns && Object.values(claims).includes(v.name)), replace = set.type === 'volume' && b.replace === true && there.length > 0;
  if (there.length && !replace) throw conflict(`Das Volume „${there[0].name}“ gibt es schon.`);
  if (replace) { if (there[0].usedBy.length) throw conflict(`Das Volume wird noch von ${there[0].usedBy.join(', ')} verwendet. Halte die App zuerst an.`); if (b.confirm !== name) fail(`Bestätige das Ersetzen mit „${name}“.`); }
  const disks = set.parts.map(p => { const o = def.pvc?.[p.claim] || {}, c = pickClass(o.class, s.classes, set.type === 'vm'), many = (o.access || []).includes('ReadWriteMany') && (o.mode !== 'Block' || c.migratable); return { ...p, to: claims[p.claim], class: c.name, mode: o.mode === 'Block' ? 'Block' : 'Filesystem', access: many ? 'ReadWriteMany' : 'ReadWriteOnce' }; });
  if (disks.some(x => !/^\d+$/.test(x.volumeSize || '') || !x.volume)) throw conflict('Longhorn hat die Angaben zu diesem Backup noch nicht vollständig eingelesen. Versuche es gleich noch einmal.');
  const built = set.type === 'vm' ? rebuild(def, { name, ns, claims, copy }) : null;
  return start(title({ type: set.type, name, ns }), 'Wiederherstellung', (log, job) => bring({ set, disks, built, ns, name, replace, boot: b.start === true }, log, job), forget, { cancellable: !replace });
}
async function bring({ set, disks, built, ns, name, replace, boot }, log, job) {
  const undo = [], temp = []; let made;
  const clean = async l => { for (const p of l.splice(0).reverse()) await del(p.path, p.uid && { preconditions: { uid: p.uid }, propagationPolicy: 'Background' }).catch(() => {}); };
  try {
    await post(url('namespace'), { apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns, labels: MANAGED } }).catch(e => { if (e.status !== 409) throw e; });
    if (replace) {
      log('Das bisherige Volume wird entfernt.'); await del(url('volume', ns, name)).catch(gone);
      for (const end = Date.now() + 180_000; await get(url('volume', ns, name)).then(() => true, e => { gone(e); return false; }); await wait(2000)) if (Date.now() > end) throw new Error('Das bisherige Volume wird noch verwendet und ließ sich nicht entfernen.');
    }
    for (const [i, x] of disks.entries()) {
      const n = `tvm-${crypto.randomBytes(4).toString('hex')}-${i}`;
      // Retain ist wichtig: Beim Aufräumen darf das Backup auf dem Ziel nicht mitgelöscht werden.
      await post(content(), { apiVersion: 'snapshot.storage.k8s.io/v1', kind: 'VolumeSnapshotContent', metadata: { name: n, labels: MANAGED }, spec: { driver: LONGHORN, deletionPolicy: 'Retain', source: { snapshotHandle: `bak://${x.volume}/${x.backup}` }, volumeSnapshotRef: { name: n, namespace: ns } } });
      temp.push({ path: content(n) });
      await post(snapOf(ns), { apiVersion: 'snapshot.storage.k8s.io/v1', kind: 'VolumeSnapshot', metadata: { name: n, namespace: ns, labels: MANAGED }, spec: { source: { volumeSnapshotContentName: n } } });
      temp.push({ path: snapOf(ns, n) });
      const pvc = await post(url('volume', ns), { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: x.to, namespace: ns, labels: MANAGED }, spec: { storageClassName: x.class, volumeMode: x.mode, accessModes: [x.access], resources: { requests: { storage: x.volumeSize } }, dataSource: { apiGroup: 'snapshot.storage.k8s.io', kind: 'VolumeSnapshot', name: n } } });
      undo.push({ path: url('volume', ns, x.to), uid: pvc.metadata.uid });
    }
    if (built) {
      if (hasClip(built.vm.spec.template.metadata.annotations)) await clip(ns);
      made = await post(url('vm', ns), built.vm); undo.push({ path: url('vm', ns, name), uid: made.metadata.uid });
      const ownerReferences = [{ apiVersion: 'kubevirt.io/v1', kind: 'VirtualMachine', name, uid: made.metadata.uid }];
      if (built.secret) await post(url('secret', ns), { ...built.secret, metadata: { ...built.secret.metadata, ownerReferences } });
      // Wie bei neu angelegten VMs gehören die Festplatten der VM.
      for (const x of disks) await merge(url('volume', ns, x.to), { metadata: { ownerReferences } });
    }
    log(`Daten werden vom Ziel geladen (${disks.length === 1 ? 'eine Festplatte' : `${disks.length} Festplatten`}).`);
    const todo = new Set(disks.map(x => x.to)), begun = Date.now(); let bound = false;
    for (; todo.size; await wait(4000)) {
      if (job.cancelled) throw new Error('Abgebrochen.');
      const vols = Object.fromEntries((await list(lh('volumes')) || []).map(v => [v.metadata.name, v]));
      for (const n of todo) {
        const p = await get(url('volume', ns, n)), v = vols[p.spec.volumeName]; if (!v) continue;
        const bad = (v.status?.conditions || []).find(c => c.type === 'Restore' && c.status === 'False' && c.reason && /fail/i.test(c.reason)); if (bad) throw new Error(`Longhorn konnte „${n}“ nicht laden: ${bad.message || bad.reason}`);
        if (p.status?.phase === 'Bound') bound = true;
        if (p.status?.phase === 'Bound' && v.status?.restoreInitiated && !v.status.restoreRequired) { todo.delete(n); log(`„${n}“ ist geladen.`); }
      }
      if (!bound && Date.now() - begun > 900_000) throw new Error('Longhorn hat nach 15 Minuten noch nicht begonnen. Prüfe den freien Platz unter „Speicher“.');
      if (Date.now() - begun > 3 * DAY) throw new Error('Nach drei Tagen sind die Daten noch nicht geladen.');
    }
    job.cancellable = false;
  } catch (e) {
    job.cancellable = false; await clean(temp); await clean(undo);
    throw new Error(`${e.message} ${replace ? 'Das Volume fehlt jetzt. Das Backup ist unverändert, starte die Wiederherstellung erneut.' : 'Bereits Angelegtes wurde entfernt, das Backup ist unverändert.'}`);
  }
  await clean(temp);
  if (built && boot) { await put(virtSub('virtualmachines', ns, name, 'start')); log('Die VM startet.'); }
  log('Wiederherstellung ist fertig.');
}
let clip = async () => {};
export const useClip = f => { clip = f; };

// ---------- Automatik ----------
const tried = new Map(); let ticking = false, tidied = 0;
/** Was ist jetzt fällig? Verpasste Termine werden nachgeholt, solange kein neuer ansteht. */
export function due(d, attempts, now = Date.now()) {
  const p = d.plan; if (!p?.on || !d.longhorn || !d.target.ready || !d.last || d.last < Date.parse(p.since)) return null;
  return d.items.find(i => {
    if (!i.exists || i.reason || p.skip.includes(i.key) || Date.parse(i.created) > d.last) return false;
    if (i.sets.some(s => s.cluster === d.me && ['done', 'running'].includes(s.state) && Date.parse(s.at) >= d.last)) return false;
    const a = attempts.get(i.key); return !a || a.due !== d.last || (a.count < 3 && now - a.at > 1800_000);
  }) || null;
}
// Steht zum letzten Termin nichts mehr an, reicht ein Blick alle fünf Minuten: Der Stand dafür liest den ganzen Cluster.
let idle = { term: 0, at: 0 };
export async function tick() {
  const p = await readPlan();
  if (ticking || !p?.on || busy()) return;
  const last = term(p, -1);
  if (idle.term === last && Date.now() - idle.at < 300_000) return;
  ticking = true;
  try {
    const d = await read(), i = due(d, tried);
    if (!i && d.longhorn && d.target.ready) idle = { term: last, at: Date.now() };
    if (i) { const a = tried.get(i.key); tried.set(i.key, { due: d.last, at: Date.now(), count: a?.due === d.last ? a.count + 1 : 1 }); await run(i, 'auto'); } else if (Date.now() - tidied > 3600_000) { tidied = Date.now(); await tidy(); }
  } finally { ticking = false; }
}
