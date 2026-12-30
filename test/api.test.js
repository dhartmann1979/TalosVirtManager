// Startet einen echten kube-apiserver (envtest) samt RBAC und prüft die App mit genau den Rechten aus deploy/install.yaml.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { parseAllDocuments, stringify } from 'yaml';

const BIN = process.env.ENVTEST; if (!BIN) throw new Error('ENVTEST muss auf den Ordner mit etcd, kube-apiserver und kubectl zeigen.');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvm-')), procs = [], calls = [];
const f = n => path.join(dir, n), API = 26443, ETCD = 22379, FRONT = 26444, APP = 28443;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (bin, args) => { const p = spawn(bin, args, { stdio: ['ignore', fs.openSync(f(`${path.basename(bin)}.log`), 'a'), fs.openSync(f(`${path.basename(bin)}.log`), 'a')] }); procs.push(p); return p; };
const kubectl = (args, input) => execFileSync(path.join(BIN, 'kubectl'), ['--server', `https://127.0.0.1:${API}`, '--insecure-skip-tls-verify', '--token', 'admin', ...args], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, HOME: dir, NO_PROXY: '127.0.0.1', HTTPS_PROXY: '' } });
const apply = o => kubectl(['apply', '--server-side', '-f', '-'], [].concat(o).map(x => stringify(x)).join('---\n'));

let cookie = '', app, output = '';
function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port: APP, method, path: `/api${p}`, rejectUnauthorized: false, headers: { cookie, ...(method !== 'GET' && { 'x-tvm': '1' }), ...headers } }, res => {
      let d = ''; res.on('data', x => { d += x; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d && JSON.parse(d) }));
    });
    req.on('error', reject); req.end(body && JSON.stringify(body));
  });
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]}: ${JSON.stringify(r.body)}`); return r.body; };
const state = async () => { await sleep(1600); return ok('GET', '/state'); };

before(async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  fs.writeFileSync(f('sa.key'), privateKey.export({ type: 'pkcs8', format: 'pem' })); fs.writeFileSync(f('sa.pub'), publicKey.export({ type: 'spki', format: 'pem' }));
  fs.writeFileSync(f('tokens.csv'), 'admin,admin,admin,system:masters\n');
  run(path.join(BIN, 'etcd'), ['--data-dir', f('etcd'), '--listen-client-urls', `http://127.0.0.1:${ETCD}`, '--advertise-client-urls', `http://127.0.0.1:${ETCD}`, '--listen-peer-urls', 'http://127.0.0.1:0', '--unsafe-no-fsync']);
  run(path.join(BIN, 'kube-apiserver'), ['--etcd-servers', `http://127.0.0.1:${ETCD}`, '--secure-port', String(API), '--bind-address', '127.0.0.1', '--cert-dir', f('certs'), '--authorization-mode', 'RBAC', '--token-auth-file', f('tokens.csv'),
    '--service-account-key-file', f('sa.pub'), '--service-account-signing-key-file', f('sa.key'), '--service-account-issuer', 'https://test', '--service-cluster-ip-range', '10.96.0.0/16', '--disable-admission-plugins', 'ServiceAccount']);
  for (let i = 0; ; i++) { try { kubectl(['get', '--raw', '/readyz']); break; } catch (e) { if (i > 60) throw e; await sleep(500); } }

  const crd = (group, version, plural, kind, status = true) => ({
    apiVersion: 'apiextensions.k8s.io/v1', kind: 'CustomResourceDefinition', metadata: { name: `${plural}.${group}` },
    spec: { group, scope: 'Namespaced', names: { plural, kind, singular: kind.toLowerCase() }, versions: [{ name: version, served: true, storage: true, schema: { openAPIV3Schema: { type: 'object', 'x-kubernetes-preserve-unknown-fields': true } }, ...(status && { subresources: { status: {} } }) }] },
  });
  apply([crd('kubevirt.io', 'v1', 'virtualmachines', 'VirtualMachine'), crd('kubevirt.io', 'v1', 'virtualmachineinstances', 'VirtualMachineInstance'), crd('kubevirt.io', 'v1', 'virtualmachineinstancemigrations', 'VirtualMachineInstanceMigration'),
    crd('cdi.kubevirt.io', 'v1beta1', 'datavolumes', 'DataVolume'), crd('snapshot.kubevirt.io', 'v1beta1', 'virtualmachinesnapshots', 'VirtualMachineSnapshot'), crd('snapshot.kubevirt.io', 'v1beta1', 'virtualmachinerestores', 'VirtualMachineRestore'),
    crd('talos.dev', 'v1alpha1', 'serviceaccounts', 'ServiceAccount')]);
  kubectl(['apply', '-f', '-'], fs.readFileSync(new URL('../deploy/install.yaml', import.meta.url)));
  apply([
    { apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass', metadata: { name: 'schnell', annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' } }, provisioner: 'test/x', allowVolumeExpansion: true },
    { apiVersion: 'v1', kind: 'Node', metadata: { name: 'node-a', labels: { 'node-role.kubernetes.io/control-plane': '' } } },
  ]);
  kubectl(['patch', 'node', 'node-a', '--subresource=status', '--type=merge', '-p', JSON.stringify({ status: { capacity: { cpu: '8', memory: '32Gi' }, allocatable: { cpu: '8', memory: '31Gi', 'devices.kubevirt.io/kvm': '1k' }, addresses: [{ type: 'InternalIP', address: '10.0.0.5' }], conditions: [{ type: 'Ready', status: 'True', lastHeartbeatTime: new Date().toISOString(), lastTransitionTime: new Date().toISOString(), reason: 'x', message: 'x' }], nodeInfo: { osImage: 'Talos (v1.14.9)', bootID: 'boot-1', kubeletVersion: 'v1.36.0', kernelVersion: '6.18', architecture: 'amd64', containerRuntimeVersion: 'x', kubeProxyVersion: '', machineID: '', systemUUID: '', operatingSystem: 'linux' } } })]);

  // Vorgeschalteter Proxy: beantwortet die KubeVirt-Unterressourcen, alles andere geht zum echten API-Server.
  const front = http.createServer((q, s) => {
    if (q.url.startsWith('/apis/subresources.kubevirt.io')) { calls.push(`${q.method} ${q.url}`); s.end('{}'); return; }
    q.pipe(https.request({ host: '127.0.0.1', port: API, method: q.method, path: q.url, headers: q.headers, rejectUnauthorized: false }, r => { s.writeHead(r.statusCode, r.headers); r.pipe(s); }));
  });
  front.on('upgrade', (q, sock) => {
    calls.push(`UPGRADE ${q.url} ${q.headers['sec-websocket-protocol']}`);
    const accept = crypto.createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: plain.kubevirt.io\r\n\r\n`);
    sock.write(Buffer.concat([Buffer.from([0x82, 12]), Buffer.from('RFB 003.008\n')]));
  });
  await new Promise(r => front.listen(FRONT, r)); procs.push({ kill: () => { front.close(); front.closeAllConnections(); } });

  const token = kubectl(['-n', 'talos-virt-manager', 'create', 'token', 'talosvirtmanager']).trim();
  app = spawn(process.execPath, ['server/index.js'], { cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH, KUBE_SERVER: `http://127.0.0.1:${FRONT}`, KUBE_TOKEN: token, POD_NAMESPACE: 'talos-virt-manager', PORT: APP, TALOSCONFIG: '/nirgends' } });
  app.stdout.on('data', d => { output += d; }); app.stderr.on('data', d => { output += d; }); procs.push(app);
  for (let i = 0; !output.includes('"ready"'); i++) { if (i > 60) throw new Error(output); await sleep(250); }
}, { timeout: 120_000 });
after(() => { procs.reverse().forEach(p => p.kill('SIGKILL')); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

test('Anmeldung schützt alles', async () => {
  assert.equal((await call('GET', '/state')).status, 401);
  assert.equal((await call('POST', '/login', { password: 'falsch' })).status, 401);
  assert.equal((await call('POST', '/login', { password: 'x' }, { 'x-tvm': '' })).status, 403);
  const pw = Buffer.from(kubectl(['-n', 'talos-virt-manager', 'get', 'secret', 'talosvirtmanager-admin', '-o', 'jsonpath={.data.password}']), 'base64').toString();
  assert.equal(pw.length, 20);
  const r = await call('POST', '/login', { password: pw });
  assert.equal(r.status, 200); assert.match(r.headers['set-cookie'][0], /Secure; HttpOnly; SameSite=Strict/);
  cookie = r.headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('GET', '/state', null, { cookie: `${cookie}0` })).status, 401);
  assert.ok(!output.includes(pw), 'Passwort darf nicht im Log stehen');
});
test('Cluster lesen und Talos-Zugang automatisch anlegen', async () => {
  const s = await state();
  assert.equal(s.nodes[0].talos, 'v1.14.9'); assert.ok(s.nodes[0].ready && s.nodes[0].kvm); assert.deepEqual([s.setup.kubevirt, s.setup.cdi, s.setup.defaultClass, s.setup.talosReady], [true, true, true, false]);
  assert.match(kubectl(['-n', 'talos-virt-manager', 'get', 'serviceaccounts.talos.dev', '-o', 'yaml']), /os:admin/);
});
test('VM anlegen, steuern, ändern, sichern, löschen', async () => {
  await ok('POST', '/vms', { name: 'web01', ns: 'vms', source: 'image', image: 'debian13', cores: 2, memory: 4, disk: 20, password: 'x' });
  let v = (await state()).vms[0];
  assert.deepEqual([v.name, v.cores, v.memory, v.os], ['web01', 2, 4 * 2 ** 30, 'Debian 13']);
  assert.match(kubectl(['-n', 'vms', 'get', 'secret', 'web01-cloudinit', '-o', 'yaml']), /ownerReferences:[\s\S]*VirtualMachine/);
  assert.equal((await call('POST', '/vms', { name: 'web01', ns: 'vms', source: 'image', image: 'debian13', cores: 2, memory: 4, disk: 20, password: 'x' })).status, 409);
  assert.match(kubectl(['-n', 'vms', 'get', 'secret']), /web01-cloudinit/, 'Secret der bestehenden VM bleibt');
  await ok('POST', '/vms/vms/web01/stop', { force: true }); await ok('POST', '/vms/vms/web01/pause', {});
  assert.deepEqual(calls.slice(-2), ['PUT /apis/subresources.kubevirt.io/v1/namespaces/vms/virtualmachines/web01/stop', 'PUT /apis/subresources.kubevirt.io/v1/namespaces/vms/virtualmachineinstances/web01/pause']);
  await ok('POST', '/vms/vms/web01/resize', { cores: 4, memory: 8 }); await ok('POST', '/vms/vms/web01/migrate', {}); await ok('POST', '/vms/vms/web01/snapshot', { snapshot: 'vor-update' });
  v = (await state()).vms[0]; assert.deepEqual([v.cores, v.memory, v.snapshots[0].name, v.migrating], [4, 8 * 2 ** 30, 'vor-update', true]);
  assert.equal((await call('POST', '/vms/vms/web01/restore', { snapshot: 'vor-update' })).status, 409);
  kubectl(['-n', 'vms', 'patch', 'virtualmachine', 'web01', '--subresource=status', '--type=merge', '-p', '{"status":{"printableStatus":"Stopped"}}']);
  await sleep(1600); await ok('POST', '/vms/vms/web01/restore', { snapshot: 'vor-update' });
  assert.match((await ok('GET', '/yaml/vm/vms/web01')).yaml, /kind: VirtualMachine/);
  await ok('DELETE', '/snapshots/vms/vor-update'); await ok('DELETE', '/vms/vms/web01');
});
test('Bildschirm wird durchgereicht, aber nur mit Anmeldung und eigener Herkunft', async () => {
  const connect = headers => new Promise((resolve, reject) => {
    const q = https.request({ host: '127.0.0.1', port: APP, path: '/api/vnc/vms/web01', rejectUnauthorized: false, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-protocol': 'plain.kubevirt.io', ...headers } });
    q.on('upgrade', (r, s, head) => { const done = d => { s.destroy(); resolve(d.toString('latin1')); }; head.length ? done(head) : s.once('data', done); });
    q.on('response', r => { r.resume(); resolve(r.statusCode); }); q.on('error', reject); q.end();
  });
  assert.match(await connect({ cookie, origin: `https://127.0.0.1:${APP}` }), /RFB 003\.008/);
  assert.equal(await connect({ cookie, origin: 'https://boese.example' }), 403);
  assert.equal(await connect({ origin: `https://127.0.0.1:${APP}` }), 403);
});
test('App mit Volume, Dienst und Ingress', async () => {
  await ok('POST', '/apps', { name: 'wiki', ns: 'apps', image: 'nginx:1.29', replicas: 1, port: 80, expose: 'NodePort', volumeSize: 5, volumePath: '/data', env: [{ name: 'A', value: 'b' }] });
  let s = await state(); const a = s.apps.find(x => x.name === 'wiki');
  assert.equal(a.want, 1); assert.deepEqual(s.services.find(x => x.name === 'wiki').targets, ['wiki']); assert.ok(s.volumes.some(x => x.name === 'wiki-daten'));
  await ok('POST', '/apps/deployment/apps/wiki/scale', { replicas: 3 }); await ok('POST', '/apps/deployment/apps/wiki/restart', {}); await ok('POST', '/apps/deployment/apps/wiki/image', { container: 'wiki', image: 'nginx:1.30' });
  s = await state(); assert.equal(s.apps.find(x => x.name === 'wiki').want, 3); assert.equal(s.apps.find(x => x.name === 'wiki').images[0].image, 'nginx:1.30');
  await ok('POST', '/services', { name: 'wiki2', ns: 'apps', type: 'ClusterIP', port: 8080, targetPort: 80, target: 'deployment/wiki' });
  await ok('POST', '/ingresses', { name: 'wiki', ns: 'apps', host: 'wiki.example.com', service: 'wiki', port: 80 });
  s = await state(); assert.equal(s.ingresses[0].rules[0].host, 'wiki.example.com'); assert.deepEqual(s.services.find(x => x.name === 'wiki2').targets, ['wiki']);
  // Namenskonflikt beim Dienst: alles bereits Angelegte wird zurückgenommen.
  await ok('POST', '/services', { name: 'halb', ns: 'apps', type: 'ClusterIP', port: 1, target: 'deployment/wiki' });
  assert.equal((await call('POST', '/apps', { name: 'halb', ns: 'apps', image: 'x', port: 80, expose: 'ClusterIP' })).status, 409);
  assert.ok(!(await state()).apps.some(x => x.name === 'halb'));
  for (const p of ['/ingresses/apps/wiki', '/services/apps/wiki2', '/apps/deployment/apps/wiki']) await ok('DELETE', p);
});
test('Volumes', async () => {
  await ok('POST', '/volumes', { name: 'daten', ns: 'apps', size: 10, storageClass: 'schnell' });
  await state();
  assert.equal((await call('POST', '/volumes/apps/daten/expand', { size: 5 })).status, 400);
  await ok('DELETE', '/volumes/apps/daten');
});
test('Nodes sperren, räumen und nach Neustart freigeben', async () => {
  await ok('POST', '/nodes/node-a/cordon', {}); assert.ok((await state()).nodes[0].cordoned);
  await ok('POST', '/nodes/node-a/uncordon', {});
  await ok('POST', '/nodes/node-a/drain', {}); await sleep(1500);
  assert.equal((await state()).jobs[0].status, 'done');
  const r = await call('POST', '/nodes/node-a/reboot', {}); assert.equal(r.status, 409); assert.match(r.body.error, /Einrichtung/);
  kubectl(['annotate', 'node', 'node-a', 'talosvirtmanager.io/uncordon-after-boot=boot-0']);
  for (let i = 0; i < 25 && (await state()).nodes[0].cordoned; i++);
  assert.equal((await state()).nodes[0].cordoned, false);
});
test('Fremde Pfade und Selbstzerstörung sind gesperrt', async () => {
  assert.equal((await call('DELETE', '/apps/deployment/talos-virt-manager/talosvirtmanager')).status, 400);
  assert.equal((await call('GET', '/yaml/secret/talos-virt-manager/talosvirtmanager-admin')).status, 400);
  assert.equal((await call('GET', '/logs/x/..%2F..%2Fsecrets')).status, 400);
});
test('Passwort ändern beendet alte Sitzungen', async () => {
  const pw = Buffer.from(kubectl(['-n', 'talos-virt-manager', 'get', 'secret', 'talosvirtmanager-admin', '-o', 'jsonpath={.data.password}']), 'base64').toString();
  await ok('POST', '/password', { old: pw, next: 'ein neues langes Passwort' });
  assert.equal((await call('GET', '/state')).status, 401);
  assert.equal((await call('POST', '/login', { password: pw })).status, 401);
  assert.equal((await call('POST', '/login', { password: 'ein neues langes Passwort' })).status, 200);
  assert.equal(kubectl(['-n', 'talos-virt-manager', 'get', 'secret', 'talosvirtmanager-admin', '-o', 'jsonpath={.data.password}']), '');
});
