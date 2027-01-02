import { SYSTEMS, ISOS } from './catalog.js';
// Nachgestellter Cluster für die Vorschau. Alle Namen und Werte sind erfunden.
const G = 2 ** 30, M = 2 ** 20, now = Date.now(), at = min => new Date(now - min * 60_000).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));
const fail = m => { throw Object.assign(new Error(m), { status: 400 }); };
const IMAGES = [{ id: 'ubuntu2404', label: 'Ubuntu 24.04 LTS', user: 'ubuntu', min: 10, desktop: true }, { id: 'debian13', label: 'Debian 13', user: 'debian', min: 10, desktop: true }, { id: 'alma10', label: 'AlmaLinux 10', user: 'almalinux', min: 10 }];

const node = (name, ip, controlPlane, cpu, mem) => ({ name, ip, controlPlane, ready: true, cordoned: false, pressure: [], talos: 'v1.14.9', os: 'Talos (v1.14.9)', kubelet: 'v1.36.2', kernel: '6.18.70-talos', arch: 'amd64', cpu: { total: cpu, used: 0 }, mem: { total: mem * G, used: 0 }, measured: true, pods: 0, kvm: true, created: at(90000), blocks: [] });
const vm = (name, os, cores, mem, disk, nodeName, ip, status = 'Running', extra = {}) => ({ ns: 'vms', name, os, cores, memory: mem * G, status, paused: false, migrating: false, node: status === 'Running' ? nodeName : undefined, home: nodeName, ip: status === 'Running' ? ip : undefined, agent: status === 'Running', migratable: true, use: status === 'Running' ? { cpu: cores * (0.08 + name.length % 5 * 0.09), mem: mem * G * (0.35 + name.length % 4 * 0.14) } : undefined, restartRequired: false, clipboard: false, clipboardActive: false, restoring: false, created: at(40000), disks: [{ name: 'system', claim: `${name}-system`, size: disk * G, phase: 'Succeeded' }], snapshots: [], ...extra });
const app = (name, ns, image, want, nodes, mem, port, extra = {}) => ({ kind: 'deployment', ns, name, system: false, want, ready: want, created: at(30000), images: [{ container: name, image }], env: [], ports: port ? [port] : [], mem: mem * M, pods: nodes.map((n, i) => pod(name, n, i)), ...extra });
const pod = (name, n) => ({ name: `${name}-${Math.random().toString(36).slice(2, 7)}`, node: n, phase: 'Running', ready: true, restarts: 0, containers: [name], created: at(500) });
const vol = (name, ns, size, usedBy, cls = 'longhorn', shared = true) => ({ ns, name, system: false, phase: 'Bound', class: cls, size: size * G, shared, expandable: true, usedBy, created: at(30000) });
const svc = (name, ns, type, port, nodePort, targets, external = []) => ({ ns, name, system: false, type, ip: `10.96.${port % 250}.${name.length * 7}`, external, ports: [{ port, target: port, node: nodePort, protocol: 'TCP' }], targets, created: at(30000) });

const S = {
  version: 'v1.36.2', namespaces: ['apps', 'default', 'vms'], ingressClasses: ['traefik'], jobs: [],
  nodes: [node('talos-01', '192.168.10.11', true, 12, 32), node('talos-02', '192.168.10.12', true, 16, 64), node('talos-03', '192.168.10.13', true, 16, 64)],
  vms: [
    vm('fileserver', 'Debian GNU/Linux 13 (trixie)', 4, 16, 400, 'talos-02', '10.244.2.18', 'Running', { snapshots: [{ name: 'fileserver-vor-update', ready: true, created: at(2900) }] }),
    vm('win-buero', 'Windows Server 2025', 4, 12, 120, 'talos-03', '10.244.3.7', 'Running', { clipboard: true, clipboardActive: true, migratable: false, migrateReason: 'Festplatte ist nur von einem Node aus nutzbar.' }),
    vm('homeassistant', 'Home Assistant OS', 2, 4, 32, 'talos-01', '10.244.1.22'),
    vm('testlabor', 'Ubuntu 24.04 LTS', 2, 8, 60, 'talos-03', '', 'Stopped', { snapshots: [{ name: 'testlabor-sauber', ready: true, created: at(12000) }] }),
  ],
  apps: [
    app('nextcloud', 'apps', 'nextcloud:32-apache', 2, ['talos-02', 'talos-03'], 2048, 80), app('postgres', 'apps', 'postgres:18', 1, ['talos-02'], 4096, 5432, { kind: 'statefulset', env: [{ name: 'POSTGRES_DB', value: 'nextcloud' }, { name: 'POSTGRES_PASSWORD', value: 'x' }] }),
    app('vaultwarden', 'apps', 'vaultwarden/server:1.35.2', 1, ['talos-01'], 512, 80), app('grafana', 'apps', 'grafana/grafana:12.4.0', 1, ['talos-03'], 1024, 3000),
    app('paperless', 'apps', 'ghcr.io/paperless-ngx/paperless-ngx:2.21', 1, ['talos-01'], 2048, 8000, { ready: 0, problem: { reason: 'ImagePullBackOff', message: 'Back-off pulling image "ghcr.io/paperless-ngx/paperless-ngx:2.21": not found' } }),
    app('coredns', 'kube-system', 'registry.k8s.io/coredns/coredns:v1.14.4', 2, ['talos-01', 'talos-02'], 70, 53, { system: true }), app('longhorn-manager', 'longhorn-system', 'longhornio/longhorn-manager:v1.11.0', 3, ['talos-01', 'talos-02', 'talos-03'], 300, 9500, { system: true, kind: 'daemonset' }),
  ],
  volumes: [vol('fileserver-system', 'vms', 400, ['fileserver']), vol('win-buero-system', 'vms', 120, ['win-buero'], 'lokal', false), vol('homeassistant-system', 'vms', 32, ['homeassistant']), vol('testlabor-system', 'vms', 60, ['testlabor']), vol('nextcloud-daten', 'apps', 200, ['nextcloud']), vol('postgres-daten', 'apps', 20, ['postgres']), vol('altes-archiv', 'apps', 50, [])],
  classes: [{ name: 'longhorn', provisioner: 'driver.longhorn.io', expandable: true, default: true }, { name: 'longhorn-vm', provisioner: 'driver.longhorn.io', expandable: true, default: false, forVms: true, migratable: true }, { name: 'lokal', provisioner: 'rancher.io/local-path', expandable: false, default: false }],
  services: [svc('nextcloud', 'apps', 'ClusterIP', 80, undefined, ['nextcloud']), svc('postgres', 'apps', 'ClusterIP', 5432, undefined, ['postgres']), svc('grafana', 'apps', 'NodePort', 3000, 31300, ['grafana']), svc('homeassistant', 'vms', 'LoadBalancer', 8123, 30812, ['homeassistant'], ['192.168.10.50']), svc('win-rdp', 'vms', 'NodePort', 3389, 30389, ['win-buero'])],
  ingresses: [{ ns: 'apps', name: 'cloud', class: 'traefik', tls: true, address: ['192.168.10.51'], rules: [{ host: 'cloud.example.com', path: '/', service: 'nextcloud', port: 80 }], created: at(20000) }],
  events: [{ at: at(3), count: 14, reason: 'Failed', message: 'Image "ghcr.io/paperless-ngx/paperless-ngx:2.21" wurde nicht gefunden.', ns: 'apps', kind: 'Pod', name: 'paperless' }, { at: at(47), count: 1, reason: 'Unhealthy', message: 'Readiness probe failed: connection refused', ns: 'apps', kind: 'Pod', name: 'grafana' }],
  setup: { kubevirt: true, dhcp: true, cdi: true, snapshots: true, snapshotClass: true, sidecar: true, kvm: true, storage: true, defaultClass: true, metrics: true, talosApi: true, talosReady: true, longhorn: true },
};
S.volumes.find(v => v.class === 'lokal').expandable = false;

function place() {
  for (const n of S.nodes) {
    const b = S.vms.filter(v => v.node === n.name).map(v => ({ type: 'vm', ns: v.ns, name: v.name, mem: v.memory + 0.3 * G }));
    for (const a of S.apps) if (!a.system) { const c = a.pods.filter(p => p.node === n.name).length; if (c) b.push({ type: 'app', ns: a.ns, name: a.name, mem: a.mem * c }); }
    b.sort((x, y) => (x.type === 'app') - (y.type === 'app') || y.mem - x.mem); b.push({ type: 'system', ns: '', name: 'System', mem: 2.6 * G });
    n.blocks = b; n.mem.used = b.reduce((a, x) => a + x.mem, 0) * 0.82; n.cpu.used = Math.min(n.cpu.total, 0.6 + b.length * 0.45);
  }
}
const freest = (except) => S.nodes.filter(n => n.ready && !n.cordoned && n.name !== except).sort((a, b) => a.mem.used / a.mem.total - b.mem.used / b.mem.total)[0]?.name;
const later = (ms, fn) => setTimeout(() => { fn(); place(); }, ms);
const boot = v => { v.status = 'Starting'; later(3500, () => { v.status = 'Running'; v.node = freest() || S.nodes[0].name; v.ip = `10.244.${S.nodes.findIndex(n => n.name === v.node) + 1}.${20 + S.vms.indexOf(v)}`; v.agent = true; v.use = { cpu: v.cores * 0.2, mem: v.memory * 0.4 }; v.restartRequired = false; v.clipboardActive = v.clipboard; }); };
const halt = v => { v.status = 'Stopping'; v.use = undefined; v.paused = false; later(2500, () => { v.status = 'Stopped'; v.node = v.ip = undefined; v.agent = false; }); };
function evacuate(n, log) {
  n.cordoned = true; log('Node nimmt keine neuen Aufgaben mehr an.');
  for (const v of S.vms.filter(x => x.node === n.name)) { if (v.migratable) { v.migrating = true; later(2500, () => { v.migrating = false; v.node = freest(n.name); }); } else halt(v); }
  for (const a of S.apps) for (const p of a.pods) if (p.node === n.name && a.kind !== 'daemonset') p.node = freest(n.name);
  later(3500, () => log('Alle Aufgaben sind verschoben.'));
}
function job(n, title, run) {
  const j = { id: crypto.randomUUID?.() || String(Math.random()), node: n.name, title, status: 'running', started: new Date().toISOString(), log: '' };
  S.jobs.unshift(j); run(t => { j.log += `${t}\n`; }, () => { j.status = 'done'; j.ended = new Date().toISOString(); });
}
// Laufwerke
const drv = (dev, kind, size, model, serial, state, volume) => ({ dev, kind, size: size * 1e9, model, serial, state, usb: kind === 'USB', ...(volume && { volume }) });
const dvol = (name, kind, size, used, extra) => ({ name, phase: 'ready', path: `/var/mnt/${name}`, use: { kind, key: name, max: size * 0.95e9, free: (size * 0.95 - used) * 1e9, scheduled: used * 1e9, replicas: used ? 4 : 0, evicting: false, active: true, ...extra } });
const DISKS = { ready: true, longhorn: true, local: true, nodes: [
  { name: 'talos-01', known: true, disks: [drv('sda', 'SSD', 250, 'Beispiel SSD 250', 'S1-0001', 'system'), drv('nvme0n1', 'NVMe', 1000, 'Beispiel NVMe 1T', 'N1-1001', 'used', dvol('nvme-1', 'longhorn', 1000, 412))] },
  { name: 'talos-02', known: true, disks: [drv('sda', 'SSD', 250, 'Beispiel SSD 250', 'S1-0002', 'system'), drv('nvme0n1', 'NVMe', 1000, 'Beispiel NVMe 1T', 'N1-1002', 'used', dvol('nvme-1', 'longhorn', 1000, 655)), drv('nvme1n1', 'NVMe', 4000, 'Beispiel NVMe 4T', 'N4-7734', 'free')] },
  { name: 'talos-03', known: true, disks: [drv('sda', 'SSD', 250, 'Beispiel SSD 250', 'S1-0003', 'system'), drv('nvme0n1', 'NVMe', 1000, 'Beispiel NVMe 1T', 'N1-1003', 'used', dvol('nvme-1', 'longhorn', 1000, 530)), { ...drv('sdb', 'HDD', 8000, 'Beispiel HDD 8T', 'H8-2210', 'data'), content: 'ntfs, Alte Sicherung' }] },
] };
const pools = () => { for (const n of DISKS.nodes) n.pool = n.disks.reduce((a, d) => d.volume?.use.kind === 'longhorn' ? { max: a.max + d.volume.use.max, free: a.free + d.volume.use.free } : a, { max: 0, free: 0 }); return DISKS; };
function diskJob(n, p, b) {
  const act = p[3], d = n.disks.find(x => act === 'remove' ? x.volume?.name === p[2] : x.dev === p[2]), node = { name: n.name };
  if (act === 'add') {
    if (!/^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$/.test(b.name || '')) fail('Name: Kleinbuchstaben, Ziffern und Bindestriche, höchstens 30 Zeichen.');
    if (n.disks.some(x => x.volume?.name === b.name)) fail('Diesen Namen gibt es auf dem Node schon.');
    if (d.state === 'data' && b.confirm !== d.dev) fail(`Auf der Platte sind Daten. Bestätige das Löschen mit „${d.dev}“.`);
    return job(node, 'Platte einbinden', (log, done) => {
      if (d.state === 'data') log(`${d.dev} wird gelöscht.`); log('Talos richtet die Platte ein.'); Object.assign(d, { state: 'used', volume: { ...dvol(b.name, b.target, d.size / 1e9, 0), phase: 'waiting' } });
      later(3500, () => { d.volume.phase = 'ready'; log(`Bereit unter ${d.volume.path}.`); if (b.target === 'longhorn') log('Longhorn nutzt die Platte.'); done(); });
    });
  }
  return job(node, 'Platte entfernen', (log, done) => {
    const j = S.jobs[0], u = d.volume.use, end = () => { delete d.volume; d.state = b.wipe ? 'free' : 'data'; d.content = 'xfs'; log('Die Platte kann jetzt gezogen werden.'); j.cancellable = false; done(); };
    if (u.kind !== 'longhorn') return later(2000, end);
    j.cancellable = true; u.evicting = true; log('Longhorn verschiebt die Daten auf andere Platten.');
    const t = setInterval(() => { if (j.cancelled) { clearInterval(t); u.evicting = false; j.cancellable = false; log('Abgebrochen. Die Platte wird wieder normal genutzt.'); j.status = 'failed'; j.ended = new Date().toISOString(); } else if (u.replicas > 0) { u.replicas--; log(u.replicas ? `Noch ${u.replicas} Kopien auf der Platte.` : 'Alle Kopien sind verschoben.'); } else { clearInterval(t); end(); } }, 1800);
  });
}
// Backups
const night = d => { const t = new Date(now - d * 86400_000); t.setHours(2, 30, 0, 0); if (t > now) t.setDate(t.getDate() - 1); return t.toISOString(); };
const stand = (size, days, by = 'auto') => ({ id: Math.random().toString(16).slice(2, 14).padEnd(12, '0'), at: by === 'auto' ? night(days) : at(days * 1440 + 200), by, count: 1, state: 'done', size: size * G, sent: size * G * 0.03, progress: 100, foreign: false });
const PLAN = { on: true, every: 'day', weekday: 0, time: '02:30', tz: 'Europe/Berlin', keep: 7, skip: [] };
const BK = { target: { url: 'nfs://nas.example.com:/volume1/backup', kind: 'nfs', ready: true, synced: at(2) }, plan: PLAN, sets: {
  'vm/vms/fileserver': [...[0, 1, 2, 3, 4, 5, 6].map(d => stand(212, d)), stand(198, 20, 'hand')], 'vm/vms/homeassistant': [0, 1, 2, 3, 4, 5, 6].map(d => stand(9, d)), 'volume/apps/nextcloud-daten': [0, 1, 2, 3, 4, 5, 6].map(d => stand(84, d)), 'volume/apps/postgres-daten': [0, 1, 2, 3, 4, 5, 6].map(d => stand(6, d)), 'vm/vms/alter-webserver': [stand(18, 34, 'hand')],
} };
function backups() {
  const items = [...S.vms.map(v => ({ type: 'vm', ns: v.ns, name: v.name, created: v.created, size: v.disks.reduce((a, d) => a + d.size, 0), reason: v.disks.some(d => S.volumes.find(x => x.ns === v.ns && x.name === d.claim)?.class === 'lokal') ? 'Die Festplatte liegt nicht in Longhorn.' : null })),
    ...S.volumes.filter(x => !S.vms.some(v => v.ns === x.ns && v.disks.some(d => d.claim === x.name))).map(x => ({ type: 'volume', ns: x.ns, name: x.name, created: x.created, size: x.size, usedBy: x.usedBy, reason: x.class === 'lokal' ? 'Liegt nicht in Longhorn.' : null }))].map(i => ({ ...i, exists: true, key: `${i.type}/${i.ns}/${i.name}` }));
  for (const [key, l] of Object.entries(BK.sets)) if (l.length && !items.some(i => i.key === key)) { const [type, ns, n] = key.split('/'); items.push({ type, ns, name: n, key, exists: false, size: l[0].size }); }
  let next = null; if (BK.plan?.on) { const [hh, mm] = BK.plan.time.split(':'), t = new Date(); t.setHours(hh, mm, 0, 0); while (t <= new Date() || (BK.plan.every === 'week' && t.getDay() !== Number(BK.plan.weekday))) t.setDate(t.getDate() + 1); next = t.getTime(); }
  return { longhorn: true, foreign: 0, plan: BK.plan, next, target: BK.target, items: BK.target.url ? items.map(i => ({ ...i, planned: Boolean(BK.plan?.on && i.exists && !i.reason && !BK.plan.skip.includes(i.key)), sets: BK.sets[i.key] || [] })) : items.map(i => ({ ...i, sets: [] })) };
}
function backupCall(method, p, b) {
  if (method === 'GET') return backups();
  if (method === 'DELETE') { for (const k of Object.keys(BK.sets)) BK.sets[k] = BK.sets[k].filter(s => s.id !== p[2]); return {}; }
  if (p[1] === 'plan') { BK.plan = b; return {}; } if (p[1] === 'sync') return {};
  if (p[1] === 'target') {
    if (b.kind === 'none') { BK.target = { url: '', ready: false }; return {}; }
    if (b.kind !== 's3' && (!b.host || !b.path)) fail('Server und Freigabe angeben.'); if (b.kind === 's3' && (!b.bucket || !b.key || !b.secret)) fail('Bucket und beide Schlüssel angeben.');
    BK.target = { url: b.kind === 'nfs' ? `nfs://${b.host}:${b.path}` : b.kind === 'smb' ? `cifs://${b.host}/${b.path}` : `s3://${b.bucket}@${b.region || 'us-east-1'}/${b.folder ? `${b.folder}/` : ''}`, kind: b.kind, ready: false }; later(3000, () => { BK.target.ready = true; BK.target.synced = new Date().toISOString(); }); return {};
  }
  const titled = (type, o) => ({ name: `${type === 'vm' ? 'VM' : 'Volume'} ${o.name} (${o.ns})` });
  if (p[1] === 'run') {
    const key = `${b.type}/${b.ns}/${b.name}`, i = backups().items.find(x => x.key === key), s = { ...stand(i.size / G * 0.5, 0, 'hand'), at: new Date().toISOString(), state: 'running', progress: 0 }; (BK.sets[key] ||= []).unshift(s);
    job(titled(b.type, b), 'Backup', (log, done) => { log('Stand festgehalten. Übertragung startet.'); const t = setInterval(() => { s.progress += 20; if (s.progress < 100) return log(`${s.progress} % übertragen.`); clearInterval(t); s.state = 'done'; log('Backup ist vollständig.'); done(); }, 1500); }); return {};
  }
  const [key, s] = Object.entries(BK.sets).flatMap(([k, l]) => l.map(x => [k, x])).find(([, x]) => x.id === b.id), type = key.split('/')[0]; ns(b.ns);
  if (b.replace) { const v = S.volumes.find(x => x.ns === b.ns && x.name === b.name); if (v.usedBy.length) fail(`Das Volume wird noch von ${v.usedBy.join(', ')} verwendet. Halte die App zuerst an.`); if (b.confirm !== b.name) fail(`Bestätige das Ersetzen mit „${b.name}“.`); } else fresh(type === 'vm' ? S.vms : S.volumes, b);
  const old = S.vms.find(v => key === `vm/${v.ns}/${v.name}`); let made;
  if (type === 'vm') { made = vm(b.name, old?.os || 'Ubuntu 24.04 LTS', old?.cores || 2, (old?.memory || 4 * G) / G, Math.ceil(s.size / G * 1.6), '', '', 'Stopped', { ns: b.ns, created: new Date().toISOString() }); S.vms.push(made); S.volumes.push({ ...vol(`${b.name}-system`, b.ns, Math.ceil(s.size / G * 1.6), [b.name], 'longhorn-vm'), created: made.created }); } else if (!b.replace) S.volumes.push({ ...vol(b.name, b.ns, Math.ceil(s.size / G * 1.6), []), created: new Date().toISOString() });
  job(titled(type, b), 'Wiederherstellung', (log, done) => { log('Daten werden vom Ziel geladen.'); later(6000, () => { if (made && b.start) boot(made); log('Wiederherstellung ist fertig.'); done(); }); }); return {};
}
const need = (o, w) => o || fail(`${w} nicht gefunden.`);
const name = v => /^[a-z0-9]([-a-z0-9]{0,48}[a-z0-9])?$/.test(v || '') ? v : fail('Name: nur Kleinbuchstaben, Ziffern und Bindestriche, höchstens 50 Zeichen.');
const ns = v => { name(v); if (!S.namespaces.includes(v)) S.namespaces = [...S.namespaces, v].sort(); return v; };
const fresh = (list, b) => { name(b.name); if (list.some(o => o.name === b.name && o.ns === b.ns)) fail(`„${b.name}“ gibt es in diesem Bereich schon.`); };
place();

const UPD = { current: '0.12.0', latest: null, installer: false, notes: null, auto: true, installing: '', error: '' };
const EXT = [{ id: 'tvm-ext-apps-medien', kind: 'nfs', ns: 'apps', name: 'medien', size: 2000 * 2 ** 30, use: 'app', phase: 'Bound', source: 'nas.example.com:/volume1/medien', usedBy: [] }];
function storageCall(method, p, b) {
  if (p[1] === 'initiators') return { nodes: S.nodes.map((n, i) => ({ name: n.name, iqn: `iqn.2005-03.org.open-iscsi:${n.name}`, ready: i < 2 })) };
  if (method === 'GET') return { items: EXT.map(x => ({ ...x, usedBy: S.volumes.find(v => v.ns === x.ns && v.name === x.name)?.usedBy || x.usedBy })) };
  if (method === 'DELETE') { const i = EXT.findIndex(x => x.id === p[1]), x = EXT[i]; EXT.splice(i, 1); S.volumes = S.volumes.filter(v => !(v.ns === x.ns && v.name === x.name)); return {}; }
  ns(b.ns); fresh(S.volumes, b);
  if (b.kind === 'iscsi' && (!b.portal || !/^(iqn|eui|naa)\./.test(b.iqn || '') || !b.size)) fail('Portal, Ziel (IQN) und Größe angeben.');
  if (b.kind === 'nfs' && (!b.host || !b.path)) fail('Server und Pfad angeben.');
  const x = { id: `tvm-ext-${b.ns}-${b.name}`, kind: b.kind, ns: b.ns, name: b.name, size: b.size * 2 ** 30, use: b.use === 'vm' ? 'vm' : 'app', phase: 'Bound', source: b.kind === 'iscsi' ? `${b.portal}, ${b.iqn}, LUN ${b.lun || 0}` : `${b.host}:${b.path}`, usedBy: [] };
  EXT.push(x); S.volumes.push({ ns: b.ns, name: b.name, system: false, phase: 'Bound', size: x.size, shared: true, expandable: false, usedBy: [], created: new Date().toISOString() }); return {};
}
function diskCall(method, p, b) {
  const v = need(S.vms.find(x => x.ns === p[1] && x.name === p[2]), 'VM');
  if (method === 'DELETE') { const d = need(v.disks.find(x => x.name === p[4]), 'Festplatte'), vol = S.volumes.find(x => x.ns === v.ns && x.name === d.claim); v.disks = v.disks.filter(x => x !== d); if (vol) vol.usedBy = []; }
  else {
    const claim = b.claim || `${v.name}-disk${v.disks.length + 1}`; let vol = S.volumes.find(x => x.ns === v.ns && x.name === claim);
    if (b.claim && !vol) fail('Dieses Volume gibt es in diesem Bereich nicht.');
    if (!vol) { vol = { ns: v.ns, name: claim, system: false, phase: 'Bound', size: b.size * 2 ** 30, shared: false, expandable: true, usedBy: [], created: new Date().toISOString() }; S.volumes.push(vol); }
    vol.usedBy = [v.name]; v.disks.push({ name: claim, claim, size: vol.size });
  }
  if (v.status !== 'Stopped') v.restartRequired = true;
  return {};
}
export async function handle(method, url, b) {
  await wait(120);
  const [path] = url.split('?'), p = path.slice(1).split('/');
  if (path === '/state') return { ...S, jobs: S.jobs.map(j => ({ ...j, log: j.log.trim().split('\n').pop() })) };
  if (path === '/history') {
    const since = Number(new URLSearchParams(url.split('?')[1]).get('since')) || 0, now = Date.now(), samples = [];
    for (let t = Math.max(since + 5000, now - 3600_000); t <= now; t += 5000) samples.push({ t, nodes: Object.fromEntries(S.nodes.map((n, i) => { const w = 1 + 0.18 * Math.sin(t / 23_000 + i * 2) + 0.07 * Math.sin(t / 7000 + i); return [n.name, [n.cpu.used * w, n.cpu.total, n.mem.used * (1 + (w - 1) / 5), n.mem.total]]; })), vms: Object.fromEntries(S.vms.filter(v => v.use).map((v, i) => { const w = 1 + 0.35 * Math.sin(t / 41_000 + i * 3) + 0.15 * Math.sin(t / 9000 + i); return [`${v.ns}/${v.name}`, [v.use.cpu * w, v.cores, v.use.mem * (1 + (w - 1) / 8), v.memory]]; })) });
    return { now, samples };
  }
  if (path === '/update/auto') { UPD.auto = b.auto; return {}; }
  if (path === '/update') return { ...UPD };
  if (path === '/prepare') return { ready: true, nodes: S.nodes.map(n => ({ name: n.name, config: false, restart: false })), rollout: null };
  if (path.startsWith('/talos/versions')) return { latest: '1.15.0', nodes: S.nodes.map(n => ({ name: n.name, version: n.talos, target: n.talos === 'v1.15.0' ? null : '1.15.0', modules: n.modules || ['iscsi-tools', 'qemu-guest-agent', 'util-linux-tools'] })) };
  if (path.startsWith('/apps/updates')) return { apps: S.apps.filter(a => !a.system).map((a, i) => ({ kind: a.kind, ns: a.ns, name: a.name, state: i === 0 && !a.updated ? 'newer' : 'current', containers: a.images })) };
  if (path === '/internet') return { hosts: [{ host: 'github.com', ok: true }] };
  if (path.startsWith('/images/')) return { url: SYSTEMS[path.slice(8)]?.url || ISOS[path.slice(8)]?.url || 'https://example.com/beispiel-in-der-demo.iso' };
  if (path === '/images') return [...Object.entries(SYSTEMS), ...Object.entries(ISOS)].map(([id, i]) => ({ id, label: i.label, user: i.user, min: i.min, rec: i.rec, iso: id in ISOS, windows: Boolean(i.windows), desktop: /^(ubuntu|debian)/.test(id) }));
  if (path === '/disks') return pools();
  if (p[0] === 'backup') return backupCall(method, p, b);
  if (p[0] === 'storage') return storageCall(method, p, b);
  if (p[0] === 'vms' && p[3] === 'disks') return diskCall(method, p, b);
  if (p[0] === 'disks') { if (S.jobs.some(j => j.node === p[1] && j.status === 'running')) fail('Auf diesem Node läuft bereits eine Aktion.'); diskJob(DISKS.nodes.find(n => n.name === p[1]), p, b); return {}; }
  if (p[0] === 'jobs' && method === 'GET') return { text: S.jobs.find(j => j.id === p[1])?.log || '' };
  if (p[0] === 'jobs') { S.jobs.find(j => j.id === p[1]).cancelled = true; return {}; }
  if (path === '/password') return fail('In der Demo gibt es kein Konto.');
  if (p[0] === 'yaml') { const o = [...S.vms, ...S.apps, ...S.volumes, ...S.services].find(x => x.ns === p[2] && x.name === p[3]); return { yaml: `# Beispielausgabe der Demo\nkind: ${p[1]}\nmetadata:\n  name: ${o.name}\n  namespace: ${o.ns}\n` }; }
  if (p[0] === 'logs') return { text: Array.from({ length: 14 }, (_, i) => `${at(14 - i).slice(0, 19)}  INFO  Anfrage ${1040 + i} in ${12 + i * 3 % 40} ms beantwortet`).join('\n') };
  if (p[0] === 'vms') {
    if (p.length === 1) {
      fresh(S.vms, b); ns(b.ns);
      const os = b.source === 'image' ? IMAGES.find(i => i.id === b.image).label : b.windows ? 'Windows' : 'Eigenes Abbild';
      if (b.source !== 'image' && !/^https?:\/\/./.test(b.url)) fail('Gültige Adresse angeben.');
      if (b.source !== 'iso' && !b.password && !b.sshKeys) fail('Passwort oder SSH-Schlüssel angeben, sonst kommst du nicht in die VM.');
      const v = vm(b.name, os, +b.cores, +b.memory, +b.disk, '', '', 'Provisioning', { ns: b.ns, clipboard: Boolean(b.clipboard), desktop: b.desktop, created: new Date().toISOString(), migratable: b.shared });
      Object.assign(v.disks[0], { phase: 'ImportInProgress', progress: 0 }); S.vms.push(v); S.volumes.push({ ...vol(v.disks[0].claim, b.ns, +b.disk, [v.name], b.storageClass || 'longhorn', b.shared), created: v.created });
      const t = setInterval(() => { v.disks[0].progress += 17; if (v.disks[0].progress >= 100) { clearInterval(t); v.disks[0].progress = undefined; v.disks[0].phase = 'Succeeded'; if (b.start) boot(v); else v.status = 'Stopped'; } }, 900);
      return {};
    }
    const v = need(S.vms.find(x => x.ns === p[1] && x.name === p[2]), 'VM');
    if (method === 'DELETE') { S.vms = S.vms.filter(x => x !== v); if (url.includes('keepDisks')) S.volumes.forEach(x => { x.usedBy = x.usedBy.filter(u => u !== v.name); }); else S.volumes = S.volumes.filter(x => !v.disks.some(d => d.claim === x.name && x.ns === v.ns)); place(); return {}; }
    ({
      start: () => boot(v), stop: () => halt(v), restart: () => boot(v), pause: () => { v.paused = true; }, unpause: () => { v.paused = false; },
      migrate: () => { const to = freest(v.node) || fail('Kein anderer Node ist frei.'); v.migrating = true; later(4000, () => { v.migrating = false; v.node = to; }); },
      resize: () => { v.cores = +b.cores; v.memory = +b.memory * G; v.restartRequired = v.status === 'Running'; },
      clipboard: () => { v.clipboard = b.on; v.restartRequired = v.status === 'Running' && v.clipboard !== v.clipboardActive; },
      snapshot: () => { const s = { name: name(b.snapshot), ready: false, created: new Date().toISOString() }; v.snapshots.unshift(s); later(2500, () => { s.ready = true; }); },
      restore: () => { v.restoring = true; later(3000, () => { v.restoring = false; }); },
    })[p[3]](); place(); return {};
  }
  if (p[0] === 'snapshots') { S.vms.forEach(v => { v.snapshots = v.snapshots.filter(s => s.name !== p[2]); }); return {}; }
  if (p[0] === 'apps') {
    if (p.length === 1) {
      fresh(S.apps, b); if (!b.image) fail('Image: gültigen Namen angeben, zum Beispiel nginx:1.29.'); ns(b.ns);
      const a = app(b.name, b.ns, b.image, +b.replicas, [], +b.memory, +b.port, { ready: 0, created: new Date().toISOString(), env: b.env.filter(e => e.name) }); S.apps.push(a);
      if (b.volumeSize) S.volumes.push(vol(`${b.name}-daten`, b.ns, +b.volumeSize, [b.name])); if (b.port && b.expose !== 'none') S.services.push(svc(b.name, b.ns, b.expose, +b.port, 30000 + Math.floor(Math.random() * 2700), [b.name], b.expose === 'LoadBalancer' ? ['192.168.10.52'] : []));
      later(3000, () => { a.pods = Array.from({ length: a.want }, () => pod(a.name, freest())); a.ready = a.want; }); return {};
    }
    const a = need(S.apps.find(x => x.kind === p[1] && x.ns === p[2] && x.name === p[3]), 'App');
    if (method === 'DELETE') { S.apps = S.apps.filter(x => x !== a); S.volumes.forEach(x => { x.usedBy = x.usedBy.filter(u => u !== a.name); }); S.services.forEach(x => { x.targets = x.targets.filter(u => u !== a.name); }); place(); return {}; }
    if (p[4] === 'scale') a.want = +b.replicas; if (p[4] === 'image') a.images[0].image = b.image;
    a.ready = 0; if (p[4] !== 'restart' || !a.problem) { a.problem = undefined; later(2500, () => { a.pods = Array.from({ length: a.want }, () => pod(a.name, freest())); a.ready = a.want; }); }
    return {};
  }
  if (p[0] === 'nodes') {
    const n = need(S.nodes.find(x => x.name === p[1]), 'Node');
    n.modules ||= ['iscsi-tools', 'qemu-guest-agent', 'util-linux-tools'];
    if (p[2] === 'modules' && method === 'GET') return { version: n.talos, installed: n.modules, available: [['amd-ucode', 'Aktueller Microcode für AMD-Prozessoren'], ['intel-ucode', 'Aktueller Microcode für Intel-Prozessoren'], ['i915', 'Treiber für Intel-Grafik'], ['nvidia-container-toolkit-production', 'NVIDIA-Grafikkarten in Apps nutzen'], ['tailscale', 'VPN-Zugang zum Node'], ['nfs-utils', 'NFS-Freigaben einbinden'], ['zfs', 'ZFS-Dateisystem'], ['thunderbolt', 'Thunderbolt-Geräte']].map(([name, text]) => ({ name, text })) };
    if (p[2] === 'modules') { job(n, 'Module einspielen', (log, done) => later(4000, () => { n.modules = [...n.modules, ...b.modules]; log('Alle Erweiterungen sind da.'); done(); })); return {}; }
    if (p[2] === 'services') return ['apid', 'auditd', 'containerd', 'cri', 'dashboard', 'etcd', 'kubelet', 'machined', 'trustd', 'udevd'].map(id => ({ id, state: 'Running', health: 'OK', since: 'vor 9 Tagen', event: 'Health check successful' }));
    if (p[2] === 'dmesg') return { text: '[talos] booting Talos v1.14.9\n[talos] service[apid](Running): Health check successful\n[talos] service[etcd](Running): Health check successful\n[talos] service[kubelet](Running): Health check successful' };
    if (p[2] === 'config') return { text: 'version: v1alpha1\nmachine:\n  type: controlplane\n  token: (verborgen)\n  install:\n    disk: /dev/nvme0n1\n  features:\n    kubernetesTalosAPIAccess:\n      enabled: true\ncluster:\n  clusterName: zuhause\n  secret: (verborgen)\n' };
    if (p[2] === 'patch') return b.patch ? { text: b.dryRun ? `Prüfung ohne Übernahme:\n\n${b.patch.split('\n').map(l => `+ ${l}`).join('\n')}\n\nKein Neustart nötig.` : 'Übernommen.' } : fail('Änderung als YAML eingeben.');
    if (p[2] === 'cordon' || p[2] === 'uncordon') { n.cordoned = p[2] === 'cordon'; return {}; }
    if (p[2] === 'upgrade' && !/^v?1\.(14|15)\.\d+$/.test(b.version)) fail('Zielversion im Format 1.15.0 angeben, höchstens eine Nebenversion weiter.');
    if (S.jobs.some(j => j.status === 'running')) fail('Es darf immer nur ein Steuerungs-Node gleichzeitig ausfallen.');
    job(n, { drain: 'Räumen', reboot: 'Neustart', shutdown: 'Herunterfahren', upgrade: 'Talos-Upgrade' }[p[2]], (log, done) => {
      evacuate(n, log); if (p[2] === 'drain') return later(4000, done);
      later(5000, () => { n.ready = false; log(p[2] === 'upgrade' ? `Talos ${b.version} ist installiert, Neustart.` : 'Neustart ausgelöst.'); });
      if (p[2] === 'shutdown') return later(5500, done);
      later(11000, () => { n.ready = true; n.cordoned = false; if (p[2] === 'upgrade') n.talos = `v${b.version.replace(/^v/, '')}`; log('Node ist wieder bereit.'); done(); });
    });
    return {};
  }
  const store = { volumes: 'volumes', services: 'services', ingresses: 'ingresses' }[p[0]];
  if (method === 'DELETE') { S[store] = S[store].filter(x => !(x.ns === p[1] && x.name === p[2])); return {}; }
  if (p[0] === 'volumes' && p[3] === 'expand') { const v = S.volumes.find(x => x.ns === p[1] && x.name === p[2]); if (b.size * G <= v.size) fail('Volumes lassen sich nur vergrößern.'); v.size = b.size * G; return {}; }
  if (p[0] === 'volumes') { fresh(S.volumes, b); ns(b.ns); S.volumes.push({ ...vol(b.name, b.ns, +b.size, [], b.storageClass || 'longhorn', b.shared), created: new Date().toISOString() }); }
  if (p[0] === 'services' && p.length === 3 && method === 'POST') {
    const x = need(S.services.find(s => s.ns === p[1] && s.name === p[2]), 'Freigabe');
    x.external = b.type === 'LoadBalancer' ? x.external.length ? x.external : ['192.168.10.54'] : [];
    x.type = b.type; x.ports = [{ port: +b.port, target: +(b.targetPort || b.port), node: b.type === 'ClusterIP' ? undefined : x.ports[0].node || 30777, protocol: b.protocol }]; return {};
  }
  if (p[0] === 'services') { fresh(S.services, b); S.services.push({ ...svc(b.name, b.ns, b.type, +b.port, 30000 + Math.floor(Math.random() * 2700), [b.target.split('/')[1]], b.type === 'LoadBalancer' ? ['192.168.10.53'] : []), created: new Date().toISOString() }); }
  if (p[0] === 'ingresses') { if (!/\..+/.test(b.host)) fail('Adresse: vollständigen Namen angeben, zum Beispiel app.example.com.'); S.ingresses.push({ ns: b.ns, name: b.name, class: 'traefik', tls: Boolean(b.tlsSecret), address: [], rules: [{ host: b.host, path: '/', service: b.service, port: b.port }], created: new Date().toISOString() }); }
  return {};
}
