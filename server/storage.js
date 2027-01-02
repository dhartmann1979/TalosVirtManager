// Externer Speicher (iSCSI, NFS) und Festplatten bestehender VMs.
// Kubernetes bindet iSCSI und NFS selbst ein: ein PersistentVolume je Anschluss, dazu das Volume für VM oder App.
import { get, list, post, merge, del, url, KubeError } from './k8s.js';
import { state, isSystem } from './state.js';
import { InputError, MANAGED, name as label, int } from './manifests.js';
import * as talos from './talos.js';

const fail = m => { throw new InputError(m); };
const conflict = m => new KubeError(409, m);
const PV = '/api/v1/persistentvolumes', KIND = 'talosvirtmanager.io/external', PREFIX = 'tvm-ext-';
const HOST = /^([a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:]+\])$/i;
const IQN = /^(iqn\.\d{4}-\d{2}\.[a-z0-9.-]+(:[\w.:-]+)?|eui\.[0-9a-f]{16}|naa\.[0-9a-f]{16,32})$/i;
const gone = e => { if (e.status !== 404) throw e; };

/** Formular zu PersistentVolume, Volume und (bei CHAP) Zugangsdaten. */
export function external(b) {
  const name = label(b.name), ns = label(b.ns, 'Bereich'), size = int(b.size, 1, 1048576, 'Größe in GB');
  if (name.length > 50) fail('Name: höchstens 50 Zeichen.');
  if (isSystem(ns)) fail('Systembereiche sind gesperrt.');
  let source, mode = 'Filesystem', access, secret;
  if (b.kind === 'iscsi') {
    const m = /^(\[[0-9a-f:]+\]|[^:[\]]+)(?::(\d{1,5}))?$/i.exec(String(b.portal || '').trim());
    if (!m || !HOST.test(m[1]) || Number(m[2] || 3260) > 65535) fail('Portal: Name oder IP-Adresse des NAS, bei Bedarf mit Port.');
    if (!IQN.test(b.iqn || '')) fail('Ziel (IQN): so wie das NAS es anzeigt, zum Beispiel iqn.2000-01.com.synology:nas.vm1.');
    if (!['vm', 'app'].includes(b.use)) fail('Verwendung auswählen.');
    const fsType = b.fsType || 'ext4'; if (!['ext4', 'xfs'].includes(fsType)) fail('Dateisystem auswählen.');
    source = { iscsi: { targetPortal: `${m[1]}:${m[2] || 3260}`, iqn: b.iqn, lun: int(b.lun || 0, 0, 255, 'LUN'), ...(b.use === 'app' && { fsType }) } };
    // Als Blockgerät braucht die VM kein Dateisystem und kann im laufenden Betrieb umziehen.
    if (b.use === 'vm') mode = 'Block';
    access = b.use === 'vm' ? 'ReadWriteMany' : 'ReadWriteOnce';
    if (b.user || b.password) {
      if (!b.user || !b.password) fail('CHAP: Benutzername und Passwort zusammen angeben.');
      secret = { apiVersion: 'v1', kind: 'Secret', metadata: { generateName: `${name}-chap-`, namespace: ns, labels: MANAGED }, type: 'kubernetes.io/iscsi-chap', stringData: { 'node.session.auth.username': String(b.user), 'node.session.auth.password': String(b.password) } };
      Object.assign(source.iscsi, { chapAuthSession: true, chapAuthDiscovery: false });
    }
  } else if (b.kind === 'nfs') {
    if (!HOST.test(b.host || '')) fail('Server: Name oder IP-Adresse angeben.');
    if (!/^\/[\w.\-/]*$/.test(b.path || '') || b.path.includes('..')) fail('Pfad: zum Beispiel /volume1/daten. Leer- und Sonderzeichen sind nicht möglich.');
    source = { nfs: { server: b.host, path: b.path } }; access = 'ReadWriteMany';
  } else fail('Art auswählen.');
  const pvName = `${PREFIX}${ns}-${name}`.slice(0, 253), capacity = `${size}Gi`, meta = { labels: { ...MANAGED, [KIND]: b.kind } };
  return {
    secret,
    pv: { apiVersion: 'v1', kind: 'PersistentVolume', metadata: { name: pvName, ...meta }, spec: { capacity: { storage: capacity }, accessModes: [access], volumeMode: mode, persistentVolumeReclaimPolicy: 'Retain', storageClassName: '', claimRef: { namespace: ns, name }, ...source } },
    pvc: { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name, namespace: ns, ...meta }, spec: { accessModes: [access], volumeMode: mode, storageClassName: '', volumeName: pvName, resources: { requests: { storage: capacity } } } },
  };
}
export async function add(b) {
  const o = external(b), ns = o.pvc.metadata.namespace, name = o.pvc.metadata.name;
  if (await get(url('volume', ns, name)).then(() => true, e => { gone(e); return false; })) throw conflict(`Das Volume „${name}“ gibt es schon.`);
  await post(url('namespace'), { apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns, labels: MANAGED } }).catch(e => { if (e.status !== 409) throw e; });
  if (o.secret) { const s = await post(url('secret', ns), o.secret); o.pv.spec.iscsi.secretRef = { name: s.metadata.name, namespace: ns }; }
  await post(PV, o.pv);
  try { await post(url('volume', ns), o.pvc); } catch (e) { await del(`${PV}/${o.pv.metadata.name}`).catch(() => {}); throw e; }
  return {};
}
export async function overview() {
  const [pvs, s] = await Promise.all([list(PV), state()]);
  return { items: (pvs || []).filter(p => p.metadata.labels?.[KIND] && !p.metadata.deletionTimestamp).map(p => {
    const { claimRef: c = {}, iscsi, nfs, capacity, volumeMode } = p.spec;
    return { id: p.metadata.name, kind: p.metadata.labels[KIND], ns: c.namespace, name: c.name, size: parseInt(capacity.storage, 10) * 2 ** 30, use: volumeMode === 'Block' ? 'vm' : 'app', phase: p.status?.phase,
      source: iscsi ? `${iscsi.targetPortal}, ${iscsi.iqn}, LUN ${iscsi.lun}` : `${nfs.server}:${nfs.path}`, usedBy: s.volumes.find(v => v.ns === c.namespace && v.name === c.name)?.usedBy || [] };
  }) };
}
/** Trennt den Anschluss. Die Daten auf dem NAS bleiben. */
export async function remove(id) {
  const item = (await overview()).items.find(x => x.id === id);
  if (!item) throw new KubeError(404, 'Diesen Anschluss gibt es nicht mehr.');
  if (item.usedBy.length) throw conflict(`Noch verwendet von ${item.usedBy.join(', ')}. Dort zuerst trennen.`);
  await del(url('volume', item.ns, item.name)).catch(gone);
  await del(`${PV}/${id}`).catch(gone);
  return {};
}
/** Kennung je Node, die das NAS für den Zugriff erlauben muss. */
export async function initiators() {
  const s = await state();
  if (!s.setup.talosReady) return { nodes: [] };
  return { nodes: await Promise.all(s.nodes.map(async n => {
    const [iqn, ext] = await Promise.all([talos.read(n.ip, '/etc/iscsi/initiatorname.iscsi').then(t => /InitiatorName=(\S+)/.exec(t)?.[1] || null, () => null), talos.resources(n.ip, 'extensions').catch(() => null)]);
    return { name: n.name, iqn, ready: ext ? ext.some(e => e.spec.metadata.name === 'iscsi-tools') : null };
  })) };
}

// ---------- Festplatten einer VM ----------
const claimOf = v => v.dataVolume?.name || v.persistentVolumeClaim?.claimName;
/** Hängt ein vorhandenes Volume an oder legt eine neue, leere Festplatte an. Wirkt nach dem nächsten Neustart. */
export async function attach(ns, name, b) {
  const vm = await get(url('vm', ns, name)), spec = vm.spec.template.spec, volumes = spec.volumes || [], disks = spec.domain.devices.disks || [];
  const bus = disks.find(d => d.disk)?.disk.bus || 'virtio', change = {};
  let claim = b.claim;
  if (claim) {
    const s = await state(), v = s.volumes.find(x => x.ns === ns && x.name === claim);
    if (!v) fail('Dieses Volume gibt es in diesem Bereich nicht.');
    if (v.usedBy.length || volumes.some(x => claimOf(x) === claim)) throw conflict(`Das Volume wird schon von ${v.usedBy.join(', ') || name} verwendet.`);
    volumes.push({ name: claim.replace(/\./g, '-').slice(0, 63), persistentVolumeClaim: { claimName: claim } });
  } else {
    const size = int(b.size, 1, 65536, 'Größe in GB'), s = await state();
    const first = vm.spec.dataVolumeTemplates?.[0]?.spec.storage || {}, cls = b.storageClass ? label(b.storageClass, 'Speicherklasse') : first.storageClassName;
    let i = 2; while (s.volumes.some(x => x.ns === ns && x.name === `${name}-disk${i}`) || volumes.some(x => claimOf(x) === `${name}-disk${i}` || x.name === `disk${i}`)) i++;
    claim = `${name}-disk${i}`;
    change.dataVolumeTemplates = [...(vm.spec.dataVolumeTemplates || []), { metadata: { name: claim, labels: MANAGED }, spec: { source: { blank: {} }, storage: { resources: { requests: { storage: `${size}Gi` } }, accessModes: first.accessModes || ['ReadWriteOnce'], ...(first.volumeMode && { volumeMode: first.volumeMode }), ...(cls && { storageClassName: cls }) } } }];
    volumes.push({ name: `disk${i}`, dataVolume: { name: claim } });
  }
  disks.push({ name: volumes.at(-1).name, disk: { bus } });
  change.template = { spec: { volumes, domain: { devices: { disks } } } };
  return merge(url('vm', ns, name), { metadata: { resourceVersion: vm.metadata.resourceVersion }, spec: change });
}
/** Trennt eine Festplatte oder wirft die ISO aus. Das Volume bleibt erhalten. */
export async function detach(ns, name, disk) {
  const vm = await get(url('vm', ns, name)), spec = vm.spec.template.spec, devices = spec.domain.devices;
  const d = (devices.disks || []).find(x => x.name === disk), v = (spec.volumes || []).find(x => x.name === disk);
  if (!d || !v) throw new KubeError(404, 'Diese Festplatte gibt es an der VM nicht.');
  if (d.bootOrder === 1) throw conflict('Die Systemfestplatte bleibt an der VM.');
  const claim = claimOf(v);
  if (!claim) fail('Dieser Datenträger lässt sich nicht trennen.');
  const templates = vm.spec.dataVolumeTemplates || [], own = templates.some(t => t.metadata.name === claim);
  await merge(url('vm', ns, name), { metadata: { resourceVersion: vm.metadata.resourceVersion }, spec: {
    ...(own && { dataVolumeTemplates: templates.filter(t => t.metadata.name !== claim) }),
    template: { spec: { volumes: spec.volumes.filter(x => x !== v), domain: { devices: { disks: devices.disks.filter(x => x !== d) } } } } } });
  // Sonst löschte Kubernetes die Festplatte später zusammen mit der VM.
  if (own) await merge(url('datavolume', ns, claim), { metadata: { ownerReferences: null } }).catch(gone);
  return {};
}
