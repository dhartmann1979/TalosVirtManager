import { external } from '../server/storage.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ajv from 'ajv';
import * as m from '../server/manifests.js';
import { qty, build } from '../server/state.js';
import { redact, parseServices, upgradeArgs } from '../server/talos.js';
import { evictable } from '../server/jobs.js';
import * as jobs from '../server/jobs.js';
import { memo } from '../server/memo.js';
import { limited } from '../server/talos.js';
import * as disks from '../server/disks.js';
import { missing as needs, schematic, modules, lacking } from '../server/prepare.js';
import { parseStream } from '../server/talos.js';

import { strokes, missing, typeText, LAYOUTS } from '../web/js/keys.js';
import { closeFrame } from '../server/console.js';
import * as backup from '../server/backup.js';

const schema = JSON.parse(fs.readFileSync(new URL('./fixtures/kubevirt-1.10.schema.json', import.meta.url)));
const ajv = new Ajv({ strict: false, allErrors: true }); ajv.addSchema(schema, 'kv');
const check = (type, o) => { const v = ajv.getSchema(`kv#/definitions/${type}`); assert.ok(v(o), JSON.stringify(v.errors)); };
const base = { name: 'web01', ns: 'vms', source: 'image', image: 'ubuntu2404', cores: 2, memory: 4, disk: 20, password: 'geheim' };

test('VM-Vorlagen entsprechen dem KubeVirt-Schema', () => {
  check('v1.VirtualMachine', m.vm(base).vm);
  check('v1.VirtualMachine', m.vm({ ...base, storageClass: 'longhorn', shared: true, start: false }).vm);
  check('v1.VirtualMachine', m.vm({ ...base, source: 'iso', windows: true, url: 'https://example.com/win.iso' }).vm);
  check('v1.VirtualMachine', m.vm({ ...base, source: 'iso', url: 'https://example.com/x.iso' }).vm);
  for (const image of ['ubuntu2404', 'debian13']) for (const desktop of ['xfce', 'gnome']) check('v1.VirtualMachine', m.vm({ ...base, image, desktop, disk: 40, clipboard: true }).vm);
  check('v1.VirtualMachine', m.vm({ ...base, source: 'url', url: 'https://example.com/x.qcow2' }).vm);
});
test('Passwörter stehen nur im Secret, nie in der VM', () => {
  const { vm, secret } = m.vm({ ...base, password: 'a"b\n- c: d' });
  assert.ok(!JSON.stringify(vm).includes('a\\"b'));
  assert.equal(JSON.parse(secret.stringData.userdata.replace('#cloud-config\n', '')).password, 'a"b\n- c: d');
});
test('Ungültige Eingaben werden abgelehnt', () => {
  for (const bad of [{ name: 'Web 01' }, { name: '../x' }, { cores: 0 }, { cores: '' }, { disk: 5 }, { password: '' }, { source: 'url', url: 'file:///etc/passwd' }, { sshKeys: 'quatsch' }]) {
    assert.throws(() => m.vm({ ...base, ...bad }), m.InputError, JSON.stringify(bad));
  }
  assert.throws(() => m.app({ name: 'a', ns: 'b', image: 'nginx', replicas: 2, volumeSize: 5, volumePath: '/data' }), /nur eine Instanz/);
  assert.throws(() => m.ingress({ name: 'a', ns: 'b', host: 'kein host', service: 'a', port: 80 }), m.InputError);
});
test('Kubernetes-Mengen', () => {
  assert.equal(qty('500m'), 0.5); assert.equal(qty('4Gi'), 4 * 2 ** 30); assert.equal(qty('1e3'), 1000); assert.equal(qty(undefined), 0); assert.equal(qty('250000000n'), 0.25);
});
test('Leerer Cluster ohne KubeVirt ergibt ein gültiges Modell', () => {
  const none = Object.fromEntries('nodes pods namespaces pvcs services deployments statefulsets daemonsets ingresses classes ingressClasses events'.split(' ').map(k => [k, []]));
  const s = build({ ...none, version: {}, metrics: null, vms: null, vmis: null, dvs: null, migrations: null, snapshots: null, restores: null, snapshotClasses: null, talosApi: null });
  assert.deepEqual(s.vms, []); assert.equal(s.setup.kubevirt, false); assert.equal(s.setup.storage, false);
});
test('Talos-Konfiguration: Geheimnisse werden verborgen', () => {
  const r = redact({ machine: { token: 't', type: 'worker', ca: { crt: 'c', key: 'k' }, files: [{ path: '/x', content: 'geheim' }], env: { A: 'b' }, registries: { config: { r: { auth: { username: 'u', password: 'p' } } } } }, cluster: { aescbcEncryptionSecret: 's', secretboxEncryptionSecret: 'x', inlineManifests: [{ name: 'n', contents: 'geheim' }] } });
  assert.ok(!/geheim|"(t|k|b|u|p|s|x)"/.test(JSON.stringify(r)), JSON.stringify(r));
  assert.equal(r.machine.type, 'worker'); assert.equal(r.machine.ca.crt, 'c');
});
test('Ausgabe von talosctl services', () => {
  const [a, b] = parseServices('NODE       SERVICE   STATE     HEALTH   LAST CHANGE   LAST EVENT\n10.0.0.1   apid      Running   OK       2h3m ago      Health check successful\n10.0.0.1   udevd     Running   ?        2h ago        Started task\n');
  assert.deepEqual(a, { id: 'apid', state: 'Running', health: 'OK', since: '2h3m ago', event: 'Health check successful' }); assert.equal(b.health, '?');
});
test('Upgrade-Regeln', () => {
  assert.deepEqual(upgradeArgs('v1.14.9', { version: '1.15.0' }), ['--talos-version', '1.15.0']);
  assert.throws(() => upgradeArgs('v1.14.9', { version: '1.16.0' }), /höchstens auf 1\.15/);
  assert.throws(() => upgradeArgs('v1.13.2', { version: '1.14.0' }), /Installer-Image/);
  assert.throws(() => upgradeArgs('v1.14.9', { version: '1.15.0 --force' }), m.InputError);
  assert.throws(() => upgradeArgs('v1.14.9', { image: '--talosconfig=/x' }), m.InputError);
});
test('Räumen lässt DaemonSets, statische Pods und fertige Pods stehen', () => {
  const pod = (meta = {}, phase = 'Running') => ({ metadata: { name: 'p', namespace: 'x', ...meta }, status: { phase } });
  assert.ok(evictable(pod())); assert.ok(!evictable(pod({}, 'Succeeded')));
  assert.ok(!evictable(pod({ ownerReferences: [{ kind: 'DaemonSet' }] }))); assert.ok(!evictable(pod({ annotations: { 'kubernetes.io/config.mirror': 'x' } })));
});
test('Text eintippen: deutsche Belegung mit Umschalt, AltGr und Tottasten', async () => {
  assert.deepEqual(strokes('zZ@^é', 'de').map(x => x.map(([k, l]) => `${k}/${l}`).join('+')), ['KeyY/0', 'KeyY/1', 'KeyQ/2', 'Backquote/0+Space/0', 'Equal/0+KeyE/0']);
  assert.deepEqual(strokes('z@', 'us').map(x => x[0].slice(0, 2)), [['KeyZ', 0], ['Digit2', 1]]);
  assert.deepEqual(missing('aß漢', 'us'), ['ß', '漢']); assert.deepEqual(missing('Zeile 1\n\tß€', 'de'), []);
  for (const id in LAYOUTS) assert.deepEqual(missing(Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''), id), [], id);
  const log = [], down = new Set();
  await typeText((code, on) => { log.push(code); if (on) down.add(code); else down.delete(code); }, 'A@b\r\n', 'de', { delay: 0 });
  assert.equal(down.size, 0, 'am Ende ist keine Taste mehr gedrückt'); assert.equal(log.filter(x => x === 'Enter').length, 2);
  const stop = new AbortController(); await typeText((c, on) => { if (on) down.add(c); else down.delete(c); }, 'ABCDEF', 'de', { delay: 0, signal: stop.signal, progress: () => stop.abort() }); assert.equal(down.size, 0, 'auch nach Abbruch nicht');
});
test('Close-Frame bleibt gültig, auch bei langen Texten mit Umlauten', () => {
  const f = closeFrame(4001, 'ü'.repeat(100)); assert.equal(f[1], f.length - 2); assert.ok(f.length <= 127); assert.equal(f.readUInt16BE(2), 4001); assert.ok(!f.subarray(4).toString().includes('\ufffd'));
});
test('Grafische Oberfläche: Pakete, Neustart, Grenzen', () => {
  const v = m.vm({ ...base, image: 'debian13', desktop: 'gnome', disk: 40, clipboard: true }), c = JSON.parse(v.secret.stringData.userdata.replace('#cloud-config\n', ''));
  assert.ok(c.packages.includes('task-gnome-desktop') && c.packages.includes('spice-vdagent')); assert.equal(c.power_state.mode, 'reboot'); assert.equal(c.keyboard.layout, 'de');
  assert.match(v.vm.spec.dataVolumeTemplates[0].spec.source.http.url, /debian-13-generic-amd64/);
  assert.throws(() => m.vm({ ...base, desktop: 'xfce', disk: 10 }), /25/); assert.throws(() => m.vm({ ...base, desktop: 'xfce', disk: 40, password: '', sshKeys: 'ssh-ed25519 AAAA x' }), /Passwort/); assert.throws(() => m.vm({ ...base, image: 'alma10', desktop: 'xfce', disk: 40 }), /keine fertige/);
});
test('Hook-Skript ergänzt den Kanal genau einmal und lässt alles andere unverändert', async () => {
  const { execFileSync } = await import('node:child_process'), run = x => execFileSync('sh', ['-c', m.CLIP_SCRIPT, 'hook', '--vmi', '{}', '--domain', x]).toString();
  const xml = '<domain><devices><a/></devices><x>100% $HOME `id` \\n "q"</x></domain>', out = run(xml);
  assert.match(out, /com\.redhat\.spice\.0/); assert.equal(out.replace(/<channel type='qemu-vdagent'>.*?<\/channel>/, ''), xml); assert.equal(run(out), out); assert.equal(run('<domain/>'), '<domain/>');
});
const meta = (id, at = '2026-01-01T00:00:00Z') => ({ id, created: at, updated: at });
const disk = (id, o = {}, at) => ({ metadata: meta(id, at), spec: { dev_path: `/dev/${id}`, size: 1e12, serial: `S-${id}`, transport: 'sata', bus_path: '/pci0000:00/x', ...o } });
const look = (d, { found = [], volumes = [], system = 'sda', lh, paths = [] } = {}) => disks.model({ disks: d, system: [{ spec: { diskID: system } }], found, volumes }, lh, paths).disks;
test('Laufwerke: fremde und virtuelle Platten werden nie zum Löschen angeboten', () => {
  const d = look([disk('sda'), disk('sdb', { transport: 'iscsi' }), disk('sdc', { bus_path: '/platform/host7/session1/target7:0:0/7:0:0:1' }), disk('sdd', { model: 'VIRTUAL-DISK' }), disk('rbd0'), disk('loop0', { readonly: true }), disk('dm-0', { device_mapper_kind: 'crypt', secondary_disks: ['sdg'] }), disk('sr0', { cdrom: true }), disk('sde'), disk('sdf'), disk('sdg'), disk('sdh')],
    { found: [{ metadata: meta('sde'), spec: { name: 'bluestore' } }, { metadata: meta('sdf1'), spec: { name: 'xfs', parent: 'sdf', dev_path: '/dev/sdf1' } }], volumes: [{ metadata: meta('EPHEMERAL'), spec: { phase: 'ready', type: 'partition', location: '/dev/sdf1', parentLocation: '/dev/sdf' } }] });
  assert.deepEqual(d.map(x => [x.dev, x.state]), [['sda', 'system'], ['sde', 'protected'], ['sdf', 'protected'], ['sdg', 'protected'], ['sdh', 'free']]);
});
test('Laufwerke: Daten, gezogen, wieder gesteckt', () => {
  const vol = { metadata: meta('u-a', '2026-01-02T00:00:00Z'), spec: { phase: 'ready', type: 'partition', location: '/dev/sdb1', parentLocation: '/dev/sdb', size: 5 } }, opt = { volumes: [vol] };
  assert.equal(look([disk('sda'), disk('sdb')], opt)[1].state, 'used'); assert.equal(look([disk('sda'), disk('sdb', {}, '2026-01-03T00:00:00Z')], opt)[1].state, 'stale');
  assert.deepEqual(look([disk('sda')], opt)[1].state, 'missing'); assert.equal(look([disk('sda')], opt)[1].volume.name, 'a');
  const x = look([disk('sdb')], { found: [{ metadata: meta('sdb'), spec: { name: 'ext4', label: 'ALT' } }] })[0]; assert.deepEqual([x.state, x.content], ['data', 'ext4']);
});
test('Laufwerke: Auswahlregel ist eindeutig und maskiert', () => {
  const a = { wwid: 'naa.1', serial: 'X' }, b = { wwid: 'naa.1', serial: 'Y"z' }, c = { serial: 'X', symlinks: ['/dev/disk/by-id/usb-1'] }, all = [a, b, c, {}];
  assert.equal(disks.selector({ wwid: 'naa.9' }, [{ wwid: 'naa.9' }]), 'disk.wwid == "naa.9"'); assert.equal(disks.selector(b, all), 'disk.serial == "Y\\"z"');
  assert.equal(disks.selector(c, all), '"/dev/disk/by-id/usb-1" in disk.symlinks'); assert.equal(disks.selector({}, all), null);
});
test('local-path: eigener Eintrag übernimmt die Standardpfade', () => {
  const j = '{"nodePathMap":[{"node":"DEFAULT_PATH_FOR_NON_LISTED_NODES","paths":["/opt/x"]}],"y":1}', plus = disks.editPaths(j, 'n1', '/var/mnt/a', true);
  assert.deepEqual(JSON.parse(plus).nodePathMap[1], { node: 'n1', paths: ['/opt/x', '/var/mnt/a'] }); assert.deepEqual(JSON.parse(disks.editPaths(plus, 'n1', '/var/mnt/a', false)).nodePathMap[1].paths, ['/opt/x']); assert.equal(disks.editPaths(j, 'n1', '/a', false), j);
});
test('Laufwerke: wer nutzt den Pfad noch', () => {
  const pv = (path, node) => ({ metadata: { name: 'pv' }, spec: { local: { path }, claimRef: { name: 'daten' }, nodeAffinity: { required: { nodeSelectorTerms: [{ matchExpressions: [{ values: [node] }] }] } } } }), pod = { metadata: { name: 'p' }, spec: { nodeName: 'n1', volumes: [{ hostPath: { path: '/var/mnt/a/x' } }] }, status: {} };
  assert.deepEqual(disks.users('/var/mnt/a', 'n1', [pv('/var/mnt/a/1', 'n1'), pv('/var/mnt/a/1', 'n2'), pv('/var/mnt/ab', 'n1')], [pod]), ['daten', 'p']);
});
test('Ausgabe von talosctl mit mehreren JSON-Dokumenten', () => {
  assert.deepEqual(parseStream('{\n    "a": {\n        "b": 1\n    }\n}\n{\n    "a": 2\n}\n'), [{ a: { b: 1 } }, { a: 2 }]); assert.deepEqual(parseStream(''), []);
});
const ext = (name, extraInfo) => ({ spec: { metadata: { name, extraInfo } } });
test('Node-Vorbereitung: alte und neue Talos-Konfiguration', () => {
  const want = { folder: true, certs: true, extensions: true }, old = needs({ docs: [{ machine: { kubelet: { image: 'x' } } }], ext: [ext('iscsi-tools')] }, want, 'v1.14.9'), neu = needs({ docs: [{ machine: {} }, { kind: 'KubeletConfig', image: 'x' }], ext: [] }, want, 'v1.15.0');
  assert.deepEqual(old.extensions, ['util-linux-tools']); assert.deepEqual(old.patches[1], { machine: { kubelet: { extraArgs: { 'rotate-server-certificates': 'true' } } } }); assert.equal(neu.patches[1].kind, 'KubeletConfig');
  assert.equal(needs({ docs: [{ machine: {} }], ext: [] }, want, 'v1.11.2').patches[0].machine.kubelet.extraMounts[0].destination, '/var/mnt/longhorn');
  const done = needs({ docs: [{ machine: {} }, { kind: 'KubeletConfig', extraArgs: { 'rotate-server-certificates': true } }, { kind: 'UserVolumeConfig', name: 'longhorn' }], ext: [ext('iscsi-tools'), ext('util-linux-tools')] }, want, 'v1.15.0'); assert.deepEqual(done, { patches: [], extensions: [] });
});
test('Bauplan: vorhandene Erweiterungen und Kernel-Optionen bleiben', () => {
  const s = schematic([ext('schematic', 'customization:\n  extraKernelArgs: [quiet]\n  systemExtensions:\n    officialExtensions: [siderolabs/intel-ucode]\n'), ext('intel-ucode')], ['iscsi-tools']);
  assert.match(s, /quiet/); assert.match(s, /intel-ucode[\s\S]*iscsi-tools/); assert.throws(() => schematic([ext('nvidia')], ['iscsi-tools']), /von Hand/); assert.match(schematic([], ['iscsi-tools']), /siderolabs\/iscsi-tools/);
});
test('Auslastung einer VM kommt vom laufenden Pod', () => {
  const pod = (name, node, phase) => ({ metadata: { namespace: 'vms', name, uid: name, labels: { 'kubevirt.io': 'virt-launcher', 'vm.kubevirt.io/name': 'a' } }, spec: { nodeName: node, containers: [] }, status: { phase } }), none = { pvcs: [], deployments: [], statefulsets: [], daemonsets: [], nodes: [], classes: [], services: [], ingresses: [], events: [], ingressClasses: [], namespaces: [] };
  const usage = (name, cpu, memory) => ({ metadata: { namespace: 'vms', name }, containers: [{ usage: { cpu, memory } }, { usage: { cpu: '100m', memory: '0' } }] }), vm = m.vm({ ...base, name: 'a' }).vm;
  const s = build({ ...none, vms: [vm], vmis: [{ metadata: { namespace: 'vms', name: 'a' }, spec: {}, status: { nodeName: 'n2' } }], pods: [pod('alt', 'n1', 'Running'), pod('neu', 'n2', 'Running')], podMetrics: [usage('alt', '2', '1Gi'), usage('neu', '400m', '2Gi')] });
  assert.deepEqual(s.vms[0].use, { cpu: 0.5, mem: 2 * 2 ** 30 }); assert.equal(build({ ...none, vms: [vm], pods: [] }).vms[0].use, undefined);
});
test('Version steht überall gleich', () => {
  const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), v = JSON.parse(read('package.json')).version;
  assert.ok(read('deploy/install.yaml').includes(`talosvirtmanager:${v}\n`), 'deploy/install.yaml'); assert.ok(read('docs/GEDAECHTNIS.md').includes(`Version ${v}`), 'docs/GEDAECHTNIS.md');
});
test('Rechte: Secrets sind clusterweit weder lesbar noch änderbar', () => {
  const rules = fs.readFileSync(new URL('../deploy/install.yaml', import.meta.url), 'utf8').split('kind: ClusterRole\n')[1].split('---')[0].split('\n').filter(l => /resources: \[.*secrets/.test(l));
  // Zweite Regel: nur dieses eine Secret löschen (Zugang zum Backup-Ziel), nie lesen.
  assert.deepEqual(rules.map(r => r.trim()).sort(), ['- { apiGroups: [""], resources: [secrets], resourceNames: [talosvirtmanager-backup], verbs: [delete] }', '- { apiGroups: [""], resources: [secrets], verbs: [create] }']);
});

test('Backup-Ziel: Adressen und Zugangsdaten', () => {
  assert.deepEqual(backup.target({ kind: 'nfs', host: 'nas.lan', path: '/volume1/backup' }), { url: 'nfs://nas.lan:/volume1/backup', data: null });
  assert.deepEqual(backup.target({ kind: 'smb', host: '10.0.0.9', path: '/sicherung$/vms/', user: 'u', password: 'p' }), { url: 'cifs://10.0.0.9/sicherung$/vms', data: { CIFS_USERNAME: 'u', CIFS_PASSWORD: 'p' } });
  const s3 = backup.target({ kind: 's3', bucket: 'mein-bucket', folder: 'a/b', endpoint: 'http://minio.lan:9000', key: 'k', secret: 's', hosted: true });
  assert.equal(s3.url, 's3://mein-bucket@us-east-1/a/b/'); assert.deepEqual(s3.data, { AWS_ACCESS_KEY_ID: 'k', AWS_SECRET_ACCESS_KEY: 's', AWS_ENDPOINTS: 'http://minio.lan:9000', VIRTUAL_HOSTED_STYLE: 'true' });
  for (const bad of [{ kind: 'nfs', host: 'x/y', path: '/a' }, { kind: 'nfs', host: 'x', path: '/a?nfsOptions=x' }, { kind: 'nfs', host: 'x', path: '/../a' }, { kind: 'smb', host: 'x', path: 'a,b', user: 'u', password: 'p' }, { kind: 'smb', host: 'x', path: 'a', user: 'u' }, { kind: 's3', bucket: 'A', key: 'k', secret: 's' }, { kind: 's3', bucket: 'abc', key: 'k', secret: 's', endpoint: 'ftp://x' }, { kind: 'x' }]) assert.throws(() => backup.target(bad), m.InputError, JSON.stringify(bad));
});
test('Backup: VM beschreiben und wieder aufbauen, ohne Zugangsdaten und fremde Hooks', () => {
  const { vm } = m.vm({ ...base, clipboard: true }), t = vm.spec.template;
  t.metadata.annotations[m.HOOK] = JSON.stringify([{ image: 'boese/hook' }, ...JSON.parse(t.metadata.annotations[m.HOOK])]);
  t.spec.volumes.find(v => v.cloudInitNoCloud).cloudInitNoCloud = { userData: 'password: geheim' }; t.spec.volumes.push({ name: 'host', hostDisk: { path: '/etc', type: 'Disk' } }); t.spec.domain.devices.disks.push({ name: 'host', disk: {} });
  const def = backup.unpack(backup.pack(backup.describe(vm, { spec: { domain: { firmware: { uuid: 'abc-1' } } }, status: { interfaces: [{ name: 'default', mac: '02:00:00:00:00:01' }] } })));
  assert.ok(!JSON.stringify(def).includes('geheim')); assert.deepEqual(def.disks, ['web01-system']);
  // Manipuliertes Backup: hostDisk und Annotationen kommen trotzdem nicht durch.
  def.spec.template.spec.volumes.push({ name: 'host', hostDisk: { path: '/', type: 'Disk' } }); def.spec.template.metadata.annotations = { [m.HOOK]: '[{"image":"boese/hook"}]' };
  const same = backup.rebuild(def, { name: 'web01', ns: 'vms', claims: { 'web01-system': 'web01-system' } }), text = JSON.stringify(same.vm);
  check('v1.VirtualMachine', same.vm); assert.ok(!/boese|hostDisk|dataVolume/.test(text)); assert.match(text, /talosvirtmanager-clipboard/); assert.match(text, /abc-1/); assert.match(text, /02:00:00:00:00:01/); assert.equal(same.vm.spec.runStrategy, 'Halted');
  assert.equal(same.secret.metadata.name, 'web01-cloudinit'); assert.match(same.secret.stringData.userdata, /"users": \[\]/);
  const copy = backup.rebuild(def, { name: 'neu', ns: 'vms', claims: { 'web01-system': 'neu-system' }, copy: true }); assert.deepEqual(copy.vm.spec.template.metadata.labels, { 'kubevirt.io/domain': 'neu' }); assert.match(JSON.stringify(copy.vm), /"claimName":"neu-system"/);
  const iso = backup.describe(m.vm({ ...base, source: 'iso', url: 'https://example.com/x.iso' }).vm); assert.deepEqual(iso.disks, ['web01-system']); assert.equal(iso.spec.template.spec.domain.devices.disks.length, 1);
});
test('Backup-Zeitplan: Sommerzeit, Wochentag, Nachholen, Wiederholen', () => {
  const p = { ...backup.plan({ on: true, every: 'day', time: '02:30', tz: 'Europe/Berlin', keep: 7 }), since: '2026-01-01T00:00:00Z' }, iso = t => new Date(t).toISOString();
  assert.equal(iso(backup.term(p, -1, Date.parse('2026-07-10T12:00Z'))), '2026-07-10T00:30:00.000Z'); assert.equal(iso(backup.term(p, 1, Date.parse('2026-01-10T12:00Z'))), '2026-01-11T01:30:00.000Z');
  assert.equal(iso(backup.term(p, -1, Date.parse('2026-01-10T00:00Z'))), '2026-01-09T01:30:00.000Z');
  assert.equal(iso(backup.term({ ...p, every: 'week', weekday: 0 }, 1, Date.parse('2026-12-30T12:00Z'))), '2027-01-03T01:30:00.000Z');
  for (const bad of [{ time: '25:00' }, { tz: 'Mars/Nord' }, { keep: 0 }, { every: 'x' }, { skip: ['../x'] }]) assert.throws(() => backup.plan({ on: true, every: 'day', time: '02:00', tz: 'UTC', keep: 1, ...bad }), m.InputError);
  const now = Date.parse('2026-05-05T05:00Z'), last = Date.parse('2026-05-05T00:30Z'), item = { key: 'vm/a/b', exists: true, created: '2026-01-02T00:00:00Z', sets: [] }, d = { longhorn: true, target: { ready: true }, me: 'c', plan: p, last, items: [item] };
  assert.equal(backup.due(d, new Map(), now), item); assert.equal(backup.due(d, new Map([['vm/a/b', { due: last, at: now - 60_000, count: 1 }]]), now), null, 'nach einem Fehler erst später'); assert.equal(backup.due(d, new Map([['vm/a/b', { due: last, at: now - 2e6, count: 3 }]]), now), null, 'höchstens drei Versuche');
  item.sets = [{ cluster: 'c', state: 'done', at: '2026-05-05T00:31:00Z' }]; assert.equal(backup.due(d, new Map(), now), null); item.sets[0].cluster = 'fremd'; assert.equal(backup.due(d, new Map(), now), item);
  assert.equal(backup.due({ ...d, items: [{ ...item, created: '2026-05-05T03:00:00Z' }] }, new Map(), now), null, 'neue VM wartet auf den nächsten Termin'); assert.equal(backup.due({ ...d, target: { ready: false } }, new Map(), now), null);
});
test('Backups zusammenfassen und nur eigene, überzählige löschen', () => {
  const T = k => `talosvirtmanager.io/${k}`, one = (id, i, count, state, at, extra = {}) => ({ metadata: { name: `tvm-${id}-${i}` }, spec: { snapshotName: `tvm-${id}-${i}`, labels: { [T('set')]: id, [T('type')]: 'vm', [T('ns')]: 'vms', [T('name')]: 'a', [T('claim')]: `d${i}`, [T('count')]: String(count), [T('by')]: 'auto', [T('at')]: at, [T('cluster')]: 'c', ...extra } }, status: { state, size: '10', volumeName: `pvc-${i}` } });
  const { sets, foreign } = backup.collect([one('1'.repeat(12), 0, 2, 'Completed', '2026-01-01'), one('1'.repeat(12), 1, 2, 'Completed', '2026-01-01'), one('2'.repeat(12), 0, 2, 'Completed', '2026-01-02'), one('3'.repeat(12), 0, 1, 'Completed', '2026-01-03'), one('4'.repeat(12), 0, 1, 'InProgress', '2026-01-04'), one('5'.repeat(12), 0, 1, 'Completed', '2025-01-01', { [T('cluster')]: 'anderer' }), one('6'.repeat(12), 0, 1, 'Completed', '2025-01-01', { [T('by')]: 'hand' }), { metadata: { name: 'x' }, spec: {} }]);
  assert.equal(foreign, 1); assert.deepEqual(sets.map(s => [s.id[0], s.state]), [['4', 'running'], ['3', 'done'], ['2', 'partial'], ['1', 'done'], ['5', 'done'], ['6', 'done']]);
  assert.deepEqual(backup.outdated(sets, 1, 'c').map(s => s.id[0]), ['1', '2']); assert.deepEqual(backup.outdated(sets, 0, 'c').map(s => s.id[0]), ['2'], 'ohne Zeitplan bleiben gelungene Backups');
  const old = '2026-01-01T00:00:00Z', snap = (id, i = 0, c = old) => ({ metadata: { name: `tvm-${id.repeat(12)}-${i}`, creationTimestamp: c }, spec: { volume: `pvc-${i}` } });
  assert.deepEqual(backup.spare([snap('1'), snap('3', 0, '2026-01-03T00:00:00Z'), snap('4', 0, '2026-01-04T00:00:00Z'), { metadata: { name: 'von-hand', creationTimestamp: old }, spec: { volume: 'pvc-0' } }], sets).map(s => s.metadata.name[4]), ['1']);
});

test('Katalog: Mindestwerte gelten, Adressen und Versionen werden richtig gewählt', async () => {
  const { vm } = await import('../server/manifests.js');
  const { SOURCES } = await import('../server/catalog.js');
  const base = { name: 'a', ns: 'vms', source: 'image', image: 'fedora', resolved: 'https://example.com/f.qcow2', cores: 1, memory: 2, disk: 10, password: 'x' };
  assert.ok(vm(base).vm);
  assert.throws(() => vm({ ...base, memory: 1 }), /mindestens 2 GB/);
  assert.equal(SOURCES.debian[1]('ab  debian-13.9.0-amd64-netinst.iso\ncd  debian-13.10.0-amd64-netinst.iso\nef  debian-edu-14.0.0-amd64-netinst.iso'), 'https://cdimage.debian.org/debian-cd/current/amd64/iso-cd/debian-13.10.0-amd64-netinst.iso');
  assert.equal(SOURCES.ubuntu[1]('x *ubuntu-26.04-desktop-amd64.iso\ny *ubuntu-26.04.1-desktop-amd64.iso'), 'https://releases.ubuntu.com/resolute/ubuntu-26.04.1-desktop-amd64.iso');
});

test('Aktualisierung: nur neuere Versionen, Image-Tausch nur bei sonst gleichem Manifest', async () => {
  const { newer, shape } = await import('../server/update.js');
  assert.ok(newer('0.10.0', '0.9.1')); assert.ok(!newer('0.8.0', '0.8.0')); assert.ok(!newer('abc', '0.8.0'));
  const m = (v, verb) => `rules: [${verb}]\n---\nimage: ghcr.io/dhartmann1979/talosvirtmanager:${v}\n`;
  assert.equal(shape(m('0.8.0', 'get')), shape(m('0.9.0', 'get')));
  assert.notEqual(shape(m('0.8.0', 'get')), shape(m('0.9.0', 'patch')));
});

test('Neueste Datei wird aus den Listen der Hersteller gelesen', async () => {
  const { SOURCES } = await import('../server/catalog.js');
  assert.equal(SOURCES.cachyos[1]('<a href="../">..</a><a href="261122/">261122/</a><a href="261123/">261123/</a>'), 'https://mirror.cachyos.org/ISO/desktop/261123/cachyos-desktop-linux-261123.iso');
  assert.equal(SOURCES.freebsd[1]('<a href="14.5/">x</a><a href="15.2/">x</a>'), 'https://download.freebsd.org/releases/amd64/amd64/ISO-IMAGES/15.2/FreeBSD-15.2-RELEASE-amd64-disc1.iso');
  assert.match(SOURCES.mint[1]('<a href="22.3/">x</a><a href="27/">x</a>'), /27\/linuxmint-27-cinnamon-64bit\.iso$/);
  const page = '<a href="https://go.microsoft.com/fwlink/?linkid=1&amp;clcid=0x409" aria-label="Download ISO 64-bit (en-US)">a</a><a aria-label="Download ISO 64-bit (de-DE)" href="https://go.microsoft.com/fwlink/?linkid=2&amp;clcid=0x409">b</a>';
  assert.equal(SOURCES.win2025[1](page), 'https://go.microsoft.com/fwlink/?linkid=2&clcid=0x409');
  assert.match(SOURCES.win2025[2], /^https:\/\/go\.microsoft\.com\/fwlink/);
});

test('Katalog-App mit Zusatzdienst und Unterordnern, Windows aus dem Katalog', async () => {
  const m = await import('../server/manifests.js');
  const out = m.app({ name: 'paperless', ns: 'apps', catalog: 'paperless', image: 'ghcr.io/paperless-ngx/paperless-ngx:latest', port: 8000, memory: 1024, volumeSize: 20 });
  const spec = out.find(([k]) => k === 'deployment')[1].spec.template.spec;
  assert.equal(spec.enableServiceLinks, false);
  assert.deepEqual(spec.containers.map(c => c.name), ['paperless', 'redis']);
  assert.ok(spec.containers[0].volumeMounts.some(v => v.subPath === 'media' && v.mountPath === '/usr/src/paperless/media'));
  const { vm } = m.vm({ name: 'w', ns: 'vms', source: 'iso', image: 'win11', url: 'https://example.com/w.iso', cores: 4, memory: 8, disk: 80 });
  assert.ok(vm.spec.template.spec.domain.devices.tpm);
});

test('Updates: Image zerlegen, neues Image erkennen, Talos nur eine Nebenversion weiter', async () => {
  const v = await import('../server/versions.js');
  assert.deepEqual([v.parseImage('nginx').host, v.parseImage('nginx').repo, v.parseImage('nginx').tag], ['registry-1.docker.io', 'library/nginx', 'latest']);
  assert.equal(v.parseImage('ghcr.io/a/b:1@sha256:x').digest, 'sha256:x');
  for (const own of ['localhost:5000/x', '10.0.0.5:5000/x', 'registry.lan/x', 'reg.default.svc/x']) assert.equal(v.parseImage(own), null, own);
  const apps = [{ kind: 'deployment', ns: 'a', name: 'n', images: [{ container: 'n', image: 'nginx:stable', running: 'sha256:alt' }] }];
  const [u] = await v.appUpdates(apps, false, async () => 'sha256:neu');
  assert.equal(u.state, 'newer'); assert.equal(u.containers[0].target, 'nginx:stable@sha256:neu');
  assert.equal((await v.appUpdates(apps, false, async () => 'sha256:alt'))[0].state, 'current');
  assert.equal((await v.appUpdates(apps, false, async () => null))[0].state, 'unknown');
  const r = ['v1.14.2', 'v1.14.0', 'v1.13.9', 'v1.13.1', 'v1.12.4'];
  assert.equal(v.talosTarget('v1.12.4', r), '1.13.9'); assert.equal(v.talosTarget('v1.14.0', r), '1.14.2'); assert.equal(v.talosTarget('v1.14.2', r), null);
});

test('Apps öffnen: Ingress vor eigener Adresse vor Node-Port, Datenbanken ohne Link', async () => {
  const { openUrl, hasWeb } = await import('../web/js/openurl.js');
  const a = { ns: 'apps', name: 'web', images: [{ image: 'nginx' }], ports: [80] };
  const svc = (type, port, more = {}) => ({ ns: 'apps', name: 'web', type, targets: ['web'], external: [], ports: [{ port, node: type === 'ClusterIP' ? undefined : 30080, protocol: 'TCP' }], ...more });
  const S = (services, ingresses = []) => ({ services, ingresses, nodes: [{ ready: true, ip: '192.0.2.10' }] });
  assert.equal(openUrl(a, S([svc('NodePort', 80)])), 'http://192.0.2.10:30080');
  assert.equal(openUrl(a, S([svc('LoadBalancer', 8443, { external: ['192.0.2.20'] })])), 'https://192.0.2.20:8443');
  assert.equal(openUrl({ ...a, images: [{ image: 'lscr.io/linuxserver/code-server' }] }, S([svc('NodePort', 8443)])), 'http://192.0.2.10:30080');
  assert.equal(openUrl(a, S([svc('ClusterIP', 80)], [{ ns: 'apps', tls: true, address: [], rules: [{ host: 'web.example.com', path: '/', service: 'web' }] }])), 'https://web.example.com/');
  assert.equal(openUrl(a, S([svc('ClusterIP', 80)])), undefined);
  assert.equal(openUrl(a, S([svc('NodePort', 5432)])), undefined);
  assert.equal(hasWeb({ ports: [5432] }), false);
  // Die Freigabe mit eigener IP geht vor Webadresse und internem Namen.
  const { shares } = await import('../web/js/openurl.js');
  const both = [svc('ClusterIP', 80), svc('LoadBalancer', 8080, { name: 'web-web', external: ['192.0.2.30'] })];
  assert.equal(openUrl(a, S(both, [{ ns: 'apps', tls: true, address: [], rules: [{ host: 'web.example.com', path: '/', service: 'web' }] }])), 'http://192.0.2.30:8080');
  assert.deepEqual(shares(a, both).map(s => s.name), ['web-web']);
});

test('Talos-Update: alle Erweiterungen des Nodes müssen für die Zielversion vorhanden sein', () => {
  const ext = (name, extraInfo) => ({ spec: { metadata: { name, extraInfo } } });
  const list = [ext('schematic', 'customization:\n  systemExtensions:\n    officialExtensions: [siderolabs/iscsi-tools, siderolabs/nvidia]\n'), ext('nvidia'), ext('iscsi-tools'), ext('modules.dep')];
  assert.deepEqual(modules(list), ['iscsi-tools', 'nvidia']);
  assert.deepEqual(lacking(schematic(list, []), [{ name: 'siderolabs/iscsi-tools' }]), ['siderolabs/nvidia']);
});

test('Eigene Adresse per DHCP: nur mit kube-vip, mit eigener Klasse', () => {
  const f = { name: 'web', ns: 'apps', type: 'LoadBalancer', port: 80 }, sel = { app: 'web' };
  const s = m.service({ ...f, dhcp: true }, sel);
  assert.equal(s.metadata.annotations['kube-vip.io/loadbalancerIPs'], '0.0.0.0'); assert.equal(s.spec.loadBalancerClass, 'kube-vip.io/kube-vip-class');
  assert.equal(m.service(f, sel).spec.loadBalancerClass, undefined);
  assert.equal(m.service({ ...f, type: 'NodePort', dhcp: true }, sel).spec.loadBalancerClass, undefined);
});

test('Externer Speicher: iSCSI für VMs als Blockgerät, unsinnige Angaben werden abgelehnt', () => {
  const b = { kind: 'iscsi', use: 'vm', name: 'a', ns: 'vms', size: 10, portal: '192.0.2.10', iqn: 'iqn.2000-01.com.example:a' };
  const o = external(b);
  assert.equal(o.pvc.spec.volumeMode, 'Block'); assert.equal(o.pv.spec.iscsi.targetPortal, '192.0.2.10:3260'); assert.equal(o.pv.spec.persistentVolumeReclaimPolicy, 'Retain'); assert.equal(o.secret, undefined);
  for (const bad of [{ iqn: 'x' }, { portal: 'a b' }, { ns: 'kube-system' }, { user: 'nur' }, { kind: 'nfs', host: 'h', path: '/../x' }]) assert.throws(() => external({ ...b, ...bad }));
});

test('Merker: ein Durchgang zur Zeit, nach einer Änderung neu', async () => {
  let runs = 0, done;
  const get = memo(() => new Promise(r => { const n = ++runs; done = () => r(n); }), 60_000);
  const a = get(), b = get(); assert.equal(a, b); done(); assert.equal(await a, 1); assert.equal(await get(), 1);
  get.forget(); const c = get(), finishOld = done; get.forget(); const d = get(); done(); finishOld();
  assert.deepEqual([await c, await d, await get()], [2, 3, 3]);
});
test('Laufende Arbeiten bleiben in der Liste, auch wenn es mehr als 20 sind', () => {
  for (let i = 0; i < 25; i++) jobs.start(`n${i}`, 'Test', () => new Promise(() => {}));
  assert.equal(jobs.jobs.length, 25); jobs.jobs.length = 0;
});
test('talosctl: höchstens drei Aufrufe zugleich, alle kommen dran', async () => {
  let now = 0, most = 0;
  const work = async i => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 5)); now--; if (i === 2) throw new Error('x'); return i; };
  const out = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => limited(() => work(i))));
  assert.equal(most, 3); assert.equal(out.filter(o => o.status === 'fulfilled').length, 9);
});
