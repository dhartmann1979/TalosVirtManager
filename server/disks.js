// Datenträger der Nodes: erkennen, einbinden, auslagern, entfernen.
// Talos formatiert und bindet ein (UserVolumeConfig), Longhorn oder local-path nutzen den Platz danach.
import { get, list, merge, url } from './k8s.js';
import { state } from './state.js';
import { InputError } from './manifests.js';
import * as talos from './talos.js';
import { start } from './jobs.js';

const fail = m => { throw new InputError(m); };
const conflict = m => Object.assign(new Error(m), { status: 409 });
const wait = ms => new Promise(r => setTimeout(r, ms));
const LH = '/apis/longhorn.io/v1beta2/namespaces/longhorn-system/nodes';
const LOCAL = '/api/v1/namespaces/local-path-storage/configmaps/local-path-config';
const ROOT = '/var/mnt/', GI = 2 ** 30;

// Nur echte, lokale Laufwerke. Longhorn-, Ceph- und iSCSI-Volumes erscheinen auf dem Node auch als „Platte“:
// Sie zu löschen würde die Daten einer VM vernichten.
const LOCAL_DISK = /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|hd[a-z]|nvme\d+n\d+|mmcblk\d+)$/;
export const isLocal = d => LOCAL_DISK.test(d.id) && !d.readonly && !d.cdrom && !d.device_mapper_kind && d.size > 0 &&
  d.transport !== 'iscsi' && !/\/session\d+\//.test(`${d.bus_path}/`) && !/^VIRTUAL-DISK/i.test(d.model || '');
const FOREIGN = { ceph_bluestore: 'Ceph', bluestore: 'Ceph', zfs_member: 'ZFS', zfs: 'ZFS', lvm2_member: 'LVM', lvm2: 'LVM', 'lvm2-pv': 'LVM', linux_raid_member: 'RAID', linux_raid: 'RAID', drbd: 'DRBD', mpath_member: 'Multipath' };

const literal = s => JSON.stringify(s);
/** Eindeutige Auswahlregel für eine Platte. sdb kann nach einem Neustart eine andere Platte sein. */
export function selector(d, all) {
  const once = k => d[k] && /^[\x20-\x7e]+$/.test(d[k]) && all.filter(x => x[k] === d[k]).length === 1;
  if (once('wwid')) return `disk.wwid == ${literal(d.wwid)}`;
  if (once('serial')) return `disk.serial == ${literal(d.serial)}`;
  const link = (d.symlinks || []).find(s => s.startsWith('/dev/disk/by-id/')) || (d.symlinks || []).find(s => s.startsWith('/dev/disk/by-path/'));
  return link && /^[\w/.:+@-]+$/.test(link) ? `${literal(link)} in disk.symlinks` : null;
}

/** Baut die Übersicht eines Nodes aus den vier Talos-Listen. */
export function model({ disks, system, found, volumes }, lh, localPaths) {
  const all = disks.map(d => ({ id: d.metadata.id, created: d.metadata.created, ...d.spec }));
  const vols = volumes.map(v => ({ id: v.metadata.id, updated: v.metadata.updated, ...v.spec }));
  const sys = system[0]?.spec.diskID, pools = Object.entries(lh?.spec?.disks || {});
  const use = name => {
    const path = ROOT + name, hit = pools.find(([, p]) => p.path?.replace(/\/$/, '') === path);
    if (hit) {
      const s = lh.status?.diskStatus?.[hit[0]] || {}, bad = (s.conditions || []).find(c => c.type === 'Ready' && c.status === 'False');
      return { kind: 'longhorn', key: hit[0], max: s.storageMaximum || 0, free: s.storageAvailable || 0, scheduled: s.storageScheduled || 0, replicas: Object.keys(s.scheduledReplica || {}).length + Object.keys(s.scheduledBackingImage || {}).length, evicting: Boolean(hit[1].evictionRequested), active: Boolean(hit[1].allowScheduling), problem: bad?.message };
    }
    return localPaths.includes(path) ? { kind: 'local' } : { kind: 'mount' };
  };
  const user = v => ({ name: v.id.slice(2), phase: v.phase, error: v.errorMessage, path: ROOT + v.id.slice(2), use: use(v.id.slice(2)) });
  const out = all.filter(isLocal).map(d => {
    const dev = d.dev_path, parts = found.map(f => ({ id: f.metadata.id, ...f.spec })).filter(f => f.parent === d.id || f.parent_dev_path === dev), own = found.find(f => f.metadata.id === d.id)?.spec;
    const mine = vols.filter(v => v.location && (v.location === dev || v.parentLocation === dev || parts.some(p => p.dev_path === v.location)));
    const names = [own?.name, ...parts.map(p => p.name)].filter(Boolean), member = names.map(n => FOREIGN[String(n).toLowerCase()]).find(Boolean) || (all.some(o => (o.secondary_disks || []).includes(d.id)) ? 'RAID oder LVM' : null);
    const volume = mine.find(v => v.id.startsWith('u-'));
    const base = { dev: d.id, size: d.size, model: d.model, serial: d.serial, wwid: d.wwid, kind: d.transport === 'nvme' || /^nvme/.test(d.id) ? 'NVMe' : d.transport === 'usb' ? 'USB' : d.rotational ? 'HDD' : 'SSD', usb: d.transport === 'usb' };
    if (d.id === sys) return { ...base, state: 'system' };
    if (volume) {
      // Gezogen und wieder gesteckt: Talos hält den alten Zustand fest, das Dateisystem ist aber weg.
      const stale = volume.phase === 'ready' && Date.parse(d.created) > Date.parse(volume.updated) + 1000;
      return { ...base, state: volume.phase === 'failed' ? 'failed' : stale ? 'stale' : 'used', volume: user(volume) };
    }
    if (mine.length) return { ...base, state: 'protected', by: 'Talos' };
    if (member) return { ...base, state: 'protected', by: member };
    if (names.length || parts.length) return { ...base, state: 'data', content: [...new Set([own?.name, ...parts.flatMap(p => [p.label || p.partition_label, p.name])].filter(Boolean))].slice(0, 6).join(', ') || 'Partitionen' };
    return { ...base, state: 'free' };
  });
  const seen = new Set(out.map(d => d.volume?.name).filter(Boolean));
  for (const v of vols.filter(v => v.id.startsWith('u-') && ['disk', 'partition'].includes(v.type) && !seen.has(v.id.slice(2)))) out.push({ dev: '', state: 'missing', size: v.size || 0, volume: user(v) });
  return { disks: out, raw: all };
}

let cache, cachedAt = 0;
export const forget = () => { cachedAt = 0; };
async function read(fresh) {
  if (!fresh && cache && Date.now() - cachedAt < 8000) return cache;
  cachedAt = Date.now();
  cache = load().catch(e => { cachedAt = 0; throw e; });
  return cache;
}
async function load() {
  const s = await state(), nodes = s.nodes.filter(n => n.ready && n.ip);
  const [lh, local] = await Promise.all([list(LH), get(LOCAL).catch(e => { if ([403, 404].includes(e.status)) return null; throw e; })]);
  // Je Node einzeln: Fragt man mehrere zusammen und einer fehlt, liefert talosctl gar nichts.
  // Höchstens zwei gleichzeitig, jeder Aufruf braucht spürbar Arbeitsspeicher.
  const res = {}, queue = [...nodes], work = async () => {
    for (let n; (n = queue.shift());) {
      try { const r = {}; for (const [k, type] of [['disks', 'disks'], ['system', 'systemdisk'], ['found', 'discoveredvolumes'], ['volumes', 'volumestatus']]) r[k] = await talos.resources(n.ip, type); res[n.name] = r; } catch (e) { res[n.name] = { error: e.message }; }
    }
  };
  await Promise.all([work(), work()]);
  const paths = node => { try { const m = JSON.parse(local.data['config.json']).nodePathMap; return (m.find(x => x.node === node) || m.find(x => x.node === DEFAULT))?.paths || []; } catch { return []; } };
  return {
    longhorn: lh !== null, local: local !== null,
    nodes: s.nodes.map(n => {
      const r = res[n.name], known = Boolean(r?.disks), lhn = (lh || []).find(x => x.metadata.name === n.name);
      const pool = Object.values(lhn?.status?.diskStatus || {}).reduce((a, d) => ({ max: a.max + (d.storageMaximum || 0), free: a.free + (d.storageAvailable || 0) }), { max: 0, free: 0 });
      return { name: n.name, ip: n.ip, known, error: r?.error, pool: lhn ? pool : null, ...(known ? model(r, lhn, local ? paths(n.name) : []) : { disks: [], raw: [] }) };
    }),
  };
}
const DEFAULT = 'DEFAULT_PATH_FOR_NON_LISTED_NODES';
export async function overview() {
  if (!talos.available()) return { ready: false, nodes: [] };
  const d = await read(); return { ready: true, ...d, nodes: d.nodes.map(({ raw, ...n }) => n) };
}
async function node(name) {
  const n = (await read(true)).nodes.find(x => x.name === name);
  if (!n?.known) throw conflict('Der Node antwortet gerade nicht auf Anfragen zu seinen Datenträgern.');
  return n;
}
async function until(check, ms, step = 3000) { for (const end = Date.now() + ms; ; await wait(step)) { const v = await check(); if (v) return v; if (Date.now() > end) return null; } }

/** Löschen, bis Talos nichts mehr erkennt. Unter einer Partitionstabelle kann noch ein älteres Dateisystem liegen. */
async function erase(ip, dev) {
  for (let i = 0; i < 5; i++) {
    await talos.wipe(ip, dev); await wait(3000);
    const left = (await talos.resources(ip, 'discoveredvolumes')).filter(f => f.metadata.id === dev ? f.spec.name : f.spec.parent === dev || f.spec.parent_dev_path === `/dev/${dev}`);
    if (!left.length) return;
  }
  throw new Error('Auf der Platte sind nach dem Löschen noch Daten erkennbar. Es wurde nichts eingebunden.');
}

export function volumeDoc(name, match) {
  return `apiVersion: v1alpha1\nkind: UserVolumeConfig\nname: ${name}\nprovisioning:\n  diskSelector:\n    match: ${JSON.stringify(match)}\n  minSize: 1GiB\n  grow: true\nfilesystem:\n  type: xfs\n`;
}
const deleteDoc = name => `apiVersion: v1alpha1\nkind: UserVolumeConfig\nname: ${name}\n$patch: delete\n`;

/** local-path: Pfad für einen Node ergänzen oder entfernen. Ohne eigenen Eintrag gelten die Standardpfade weiter. */
export function editPaths(json, nodeName, path, add) {
  const c = JSON.parse(json), map = c.nodePathMap ||= []; let e = map.find(x => x.node === nodeName);
  if (!e) { if (!add) return json; e = { node: nodeName, paths: [...(map.find(x => x.node === DEFAULT)?.paths || [])] }; map.push(e); }
  e.paths = e.paths.filter(p => p !== path); if (add) e.paths.push(path);
  return JSON.stringify(c, null, 2);
}
const patchLocal = async (n, path, add) => { const c = await get(LOCAL); await merge(LOCAL, { data: { 'config.json': editPaths(c.data['config.json'], n, path, add) } }); };
async function patchLonghorn(n, disks) {
  // Longhorn lehnt Änderungen kurz ab, solange es die vorige noch verarbeitet.
  for (let i = 1; ; i++) { try { return await merge(`${LH}/${encodeURIComponent(n)}`, { spec: { disks } }); } catch (e) { if (i >= 12 || !/sync/i.test(e.message)) throw e; await wait(5000); } }
}

function pick(n, dev, b) {
  const d = n.disks.find(x => x.dev === dev), raw = n.raw.find(x => x.id === dev);
  // Zwischen Anzeige und Klick kann umgesteckt worden sein.
  if (!d || String(d.serial || '') !== String(b.serial || '') || d.size !== b.size) throw conflict('An diesem Anschluss steckt inzwischen eine andere Platte. Prüfe die Anzeige und versuche es erneut.');
  if (!['free', 'data'].includes(d.state)) throw conflict('Diese Platte ist in Benutzung.');
  if (d.state === 'data' && b.confirm !== dev) fail(`Auf der Platte sind Daten. Bestätige das Löschen mit „${dev}“.`);
  return { d, raw };
}
export async function add(name, dev, b) {
  const n = await node(name), { d, raw } = pick(n, dev, b), all = await read(), vol = b.name;
  if (!/^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$/.test(vol || '')) fail('Name: Kleinbuchstaben, Ziffern und Bindestriche, höchstens 30 Zeichen.');
  if (n.disks.some(x => x.volume?.name === vol)) fail('Diesen Namen gibt es auf dem Node schon.');
  if (!['longhorn', 'local', 'mount'].includes(b.target) || (b.target === 'longhorn' && !n.pool) || (b.target === 'local' && !all.local)) fail('Verwendung auswählen.');
  const v = /^v1\.(\d+)/.exec((await state()).nodes.find(x => x.name === name).talos || '');
  if (v && Number(v[1]) < 10) throw conflict('Dafür braucht der Node mindestens Talos 1.10. Aktualisiere ihn zuerst.');
  const match = selector(raw, n.raw); if (!match) throw conflict('Die Platte meldet keine eindeutige Kennung und lässt sich deshalb nicht sicher einbinden.');
  const doc = volumeDoc(vol, match), path = ROOT + vol;
  await talos.patch(n.ip, doc, true);
  return start(name, 'Platte einbinden', async log => {
    if (d.state === 'data') { log(`${dev} wird gelöscht.`); await erase(n.ip, dev); }
    log('Talos richtet die Platte ein.'); await talos.patch(n.ip, doc, false, 'no-reboot');
    const st = async () => (await talos.resources(n.ip, 'volumestatus').catch(() => [])).find(x => x.metadata.id === `u-${vol}`)?.spec;
    const r = await until(async () => { const s = await st(); return ['ready', 'failed'].includes(s?.phase) && s; }, 180_000);
    if (r?.phase !== 'ready') {
      await talos.patch(n.ip, deleteDoc(vol), false, 'no-reboot').catch(e => log(e.message));
      throw new Error(`Talos konnte die Platte nicht einrichten${r?.errorMessage ? `: ${r.errorMessage}` : '.'} Die Änderung ist zurückgenommen.`);
    }
    log(`Bereit unter ${path}.`);
    if (b.target === 'local') { await patchLocal(name, path, true); log('Neue lokale Volumes können diese Platte jetzt nutzen.'); }
    if (b.target === 'longhorn') {
      await patchLonghorn(name, { [vol]: { path, diskType: 'filesystem', allowScheduling: true, evictionRequested: false, storageReserved: Math.min(Math.round(d.size * 0.05), 50 * GI), tags: [] } });
      log('Longhorn prüft die Platte.');
      const ok = await until(async () => (await get(`${LH}/${encodeURIComponent(name)}`)).status?.diskStatus?.[vol]?.conditions?.find(c => c.type === 'Ready' && c.status === 'True'), 180_000);
      if (!ok) throw new Error('Die Platte ist eingebunden, aber Longhorn meldet sie noch nicht als bereit. Prüfe die Meldung an der Platte.');
      log('Longhorn nutzt die Platte.');
    }
  }, forget);
}
export async function wipe(name, dev, b) {
  const n = await node(name), { d } = pick(n, dev, b); if (d.state !== 'data') fail('Die Platte ist schon leer.');
  await erase(n.ip, dev); forget(); return {};
}

/** Wer nutzt den Pfad noch? Berücksichtigt lokale Volumes und Pods mit direktem Zugriff. */
export function users(path, nodeName, pvs, pods) {
  const inside = p => p === path || p?.startsWith(`${path}/`), onNode = pv => { const v = pv.spec.nodeAffinity?.required?.nodeSelectorTerms?.flatMap(t => [...(t.matchExpressions || []), ...(t.matchFields || [])]).flatMap(e => e.values || []); return !v?.length || v.includes(nodeName); };
  return [...pvs.filter(p => inside(p.spec.local?.path || p.spec.hostPath?.path) && onNode(p)).map(p => p.spec.claimRef?.name || p.metadata.name),
    ...pods.filter(p => p.spec.nodeName === nodeName && !['Succeeded', 'Failed'].includes(p.status?.phase) && (p.spec.volumes || []).some(v => inside(v.hostPath?.path))).map(p => p.metadata.name)];
}
export async function remove(name, vol, b) {
  const n = await node(name), d = n.disks.find(x => x.volume?.name === vol); if (!d) throw Object.assign(new Error('Datenträger nicht gefunden.'), { status: 404 });
  const u = d.volume.use, path = d.volume.path, gone = d.state === 'missing';
  const used = users(path, name, await list('/api/v1/persistentvolumes') || [], (await get(`/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${name}`)}`)).items);
  if (used.length && !(gone && b.force)) throw conflict(`Der Datenträger wird noch verwendet: ${[...new Set(used)].slice(0, 5).join(', ')}.`);
  if (gone && u.kind === 'longhorn' && u.replicas && !b.force) throw conflict('Longhorn führt auf dieser Platte noch Kopien. Stecke sie wieder ein oder bestätige, dass sie verloren ist.');
  return start(name, 'Platte entfernen', async (log, job) => {
    if (u.kind === 'longhorn') {
      const at = `${LH}/${encodeURIComponent(name)}`;
      await patchLonghorn(name, { [u.key]: { allowScheduling: false, evictionRequested: true } });
      log('Longhorn verschiebt die Daten auf andere Platten.'); let before = -1;
      const ok = await until(async () => {
        if (job.cancelled) { await patchLonghorn(name, { [u.key]: { allowScheduling: true, evictionRequested: false } }); throw new Error('Abgebrochen. Die Platte wird wieder normal genutzt.'); }
        const s = (await get(at)).status?.diskStatus?.[u.key] || {}, left = Object.keys(s.scheduledReplica || {}).length + Object.keys(s.scheduledBackingImage || {}).length;
        if (left !== before) { log(left ? `Noch ${left} Kopien auf der Platte.` : 'Alle Kopien sind verschoben.'); before = left; }
        return !left && !s.storageScheduled;
      }, 24 * 3600_000, 5000);
      if (!ok) throw new Error('Nach 24 Stunden liegen noch Daten auf der Platte. Es fehlt vermutlich Platz auf anderen Platten oder Nodes.');
      job.cancellable = false; await patchLonghorn(name, { [u.key]: null });
    }
    job.cancellable = false;
    if (u.kind === 'local') await patchLocal(name, path, false);
    log('Talos hängt die Platte aus.'); await talos.patch(n.ip, deleteDoc(vol), false, 'no-reboot');
    const off = await until(async () => { const r = await talos.resources(n.ip, 'volumestatus').catch(() => null); return r && !r.some(x => x.metadata.id === `u-${vol}`); }, 120_000);
    if (!off) throw new Error('Talos konnte die Platte nicht aushängen. Starte den Node neu, danach ist sie frei.');
    if (b.wipe && !gone) { await wait(2000); await erase(n.ip, d.dev); log('Der Inhalt ist gelöscht.'); }
    log(gone ? 'Eintrag entfernt.' : 'Die Platte kann jetzt gezogen werden.');
  }, forget, { cancellable: u.kind === 'longhorn' });
}
