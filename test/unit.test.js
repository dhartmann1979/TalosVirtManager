import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ajv from 'ajv';
import * as m from '../server/manifests.js';
import { qty, build } from '../server/state.js';
import { redact, parseServices, upgradeArgs } from '../server/talos.js';
import { evictable } from '../server/jobs.js';

import { strokes, missing, typeText, LAYOUTS } from '../web/js/keys.js';
import { closeFrame } from '../server/console.js';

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
