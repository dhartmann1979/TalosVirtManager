import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ajv from 'ajv';
import * as m from '../server/manifests.js';
import { qty, build } from '../server/state.js';
import { redact, parseServices, upgradeArgs } from '../server/talos.js';
import { evictable } from '../server/jobs.js';

const schema = JSON.parse(fs.readFileSync(new URL('./fixtures/kubevirt-1.10.schema.json', import.meta.url)));
const ajv = new Ajv({ strict: false, allErrors: true }); ajv.addSchema(schema, 'kv');
const check = (type, o) => { const v = ajv.getSchema(`kv#/definitions/${type}`); assert.ok(v(o), JSON.stringify(v.errors)); };
const base = { name: 'web01', ns: 'vms', source: 'image', image: 'ubuntu2404', cores: 2, memory: 4, disk: 20, password: 'geheim' };

test('VM-Vorlagen entsprechen dem KubeVirt-Schema', () => {
  check('v1.VirtualMachine', m.vm(base).vm);
  check('v1.VirtualMachine', m.vm({ ...base, storageClass: 'longhorn', shared: true, start: false }).vm);
  check('v1.VirtualMachine', m.vm({ ...base, source: 'iso', windows: true, url: 'https://example.com/win.iso' }).vm);
  check('v1.VirtualMachine', m.vm({ ...base, source: 'iso', url: 'https://example.com/x.iso' }).vm);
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
