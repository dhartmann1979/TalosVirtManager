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

  const crd = (group, version, plural, kind, status = true, scope = 'Namespaced') => ({
    apiVersion: 'apiextensions.k8s.io/v1', kind: 'CustomResourceDefinition', metadata: { name: `${plural}.${group}`, annotations: { 'api-approved.kubernetes.io': 'https://example.com/test' } },
    spec: { group, scope, names: { plural, kind, singular: kind.toLowerCase() }, versions: [{ name: version, served: true, storage: true, schema: { openAPIV3Schema: { type: 'object', 'x-kubernetes-preserve-unknown-fields': true } }, ...(status && { subresources: { status: {} } }) }] },
  });
  apply([crd('kubevirt.io', 'v1', 'virtualmachines', 'VirtualMachine'), crd('kubevirt.io', 'v1', 'kubevirts', 'KubeVirt'), crd('kubevirt.io', 'v1', 'virtualmachineinstances', 'VirtualMachineInstance'), crd('kubevirt.io', 'v1', 'virtualmachineinstancemigrations', 'VirtualMachineInstanceMigration'),
    crd('cdi.kubevirt.io', 'v1beta1', 'datavolumes', 'DataVolume'), crd('snapshot.kubevirt.io', 'v1beta1', 'virtualmachinesnapshots', 'VirtualMachineSnapshot'), crd('snapshot.kubevirt.io', 'v1beta1', 'virtualmachinerestores', 'VirtualMachineRestore'),
    ...[['nodes', 'Node'], ['volumes', 'Volume'], ['backuptargets', 'BackupTarget'], ['backups', 'Backup'], ['snapshots', 'Snapshot']].map(x => crd('longhorn.io', 'v1beta2', ...x)), crd('snapshot.storage.k8s.io', 'v1', 'volumesnapshots', 'VolumeSnapshot'), crd('snapshot.storage.k8s.io', 'v1', 'volumesnapshotcontents', 'VolumeSnapshotContent', true, 'Cluster'), crd('snapshot.storage.k8s.io', 'v1', 'volumesnapshotclasses', 'VolumeSnapshotClass', false, 'Cluster'), crd('talos.dev', 'v1alpha1', 'serviceaccounts', 'ServiceAccount')]);
  kubectl(['apply', '-f', '-'], fs.readFileSync(new URL('../deploy/install.yaml', import.meta.url)));
  apply([
    { apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'kubevirt' } }, { apiVersion: 'kubevirt.io/v1', kind: 'KubeVirt', metadata: { name: 'kubevirt', namespace: 'kubevirt' }, spec: { configuration: { developerConfiguration: { featureGates: ['Snapshot', 'Sidecar'] } } } },
    { apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass', metadata: { name: 'schnell', annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' } }, provisioner: 'test/x', allowVolumeExpansion: true },
    { apiVersion: 'v1', kind: 'Node', metadata: { name: 'node-a', labels: { 'node-role.kubernetes.io/control-plane': '' } } },
  ]);
  kubectl(['patch', 'node', 'node-a', '--subresource=status', '--type=merge', '-p', JSON.stringify({ status: { capacity: { cpu: '8', memory: '32Gi' }, allocatable: { cpu: '8', memory: '31Gi', 'devices.kubevirt.io/kvm': '1k' }, addresses: [{ type: 'InternalIP', address: '10.0.0.5' }], conditions: [{ type: 'Ready', status: 'True', lastHeartbeatTime: new Date().toISOString(), lastTransitionTime: new Date().toISOString(), reason: 'x', message: 'x' }], nodeInfo: { osImage: 'Talos (v1.14.9)', bootID: 'boot-1', kubeletVersion: 'v1.36.0', kernelVersion: '6.18', architecture: 'amd64', containerRuntimeVersion: 'x', kubeProxyVersion: '', machineID: '', systemUUID: '', operatingSystem: 'linux' } } })]);

  // Vorgeschalteter Proxy: beantwortet die KubeVirt-Unterressourcen, alles andere geht zum echten API-Server.
  const front = http.createServer((q, s) => {
    if (q.url.startsWith('/apis/subresources.kubevirt.io')) {
      if (!/\*\/\*/.test(q.headers.accept || '*/*')) { s.statusCode = 406; s.end('406: Not Acceptable'); return; } // wie das echte KubeVirt
      calls.push(`${q.method} ${q.url}`); s.end(q.url.endsWith('/screenshot') ? Buffer.from('89504e470d0a1a0a00', 'hex') : '{}'); return; }
    q.pipe(https.request({ host: '127.0.0.1', port: API, method: q.method, path: q.url, headers: q.headers, rejectUnauthorized: false }, r => { s.writeHead(r.statusCode, r.headers); r.pipe(s); }));
  });
  front.on('upgrade', (q, sock) => {
    calls.push(`UPGRADE ${q.url} ${q.headers['sec-websocket-protocol']}`);
    if (!/\*\/\*/.test(q.headers.accept || '*/*')) { sock.end('HTTP/1.1 406 Not Acceptable\r\nContent-Length: 0\r\n\r\n'); return; }
    if (q.url.includes('/besetzt/')) { sock.end('HTTP/1.1 503 Service Unavailable\r\nContent-Length: 38\r\n\r\nActive VNC connection. Request denied.'); return; }
    const accept = crypto.createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: plain.kubevirt.io\r\n\r\n`);
    sock.write(Buffer.concat([Buffer.from([0x82, 12]), Buffer.from('RFB 003.008\n')]));
  });
  await new Promise(r => front.listen(FRONT, r)); procs.push({ kill: () => { front.close(); front.closeAllConnections(); } });

  const token = kubectl(['-n', 'talos-virt-manager', 'create', 'token', 'talosvirtmanager']).trim();
  app = spawn(process.execPath, ['server/index.js'], { cwd: new URL('..', import.meta.url), env: { UPDATE_AUTO: '0', PATH: process.env.PATH, KUBE_SERVER: `http://127.0.0.1:${FRONT}`, KUBE_TOKEN: token, POD_NAMESPACE: 'talos-virt-manager', PORT: APP, TALOSCONFIG: f('talosconfig'), TALOSCTL: new URL('./fixtures/talosctl.mjs', import.meta.url).pathname } });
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
test('Zwischenablage je VM ein- und ausschalten, fremde Hooks bleiben', async () => {
  await ok('POST', '/vms', { name: 'pc01', ns: 'vms', source: 'image', image: 'debian13', desktop: 'xfce', clipboard: true, cores: 2, memory: 4, disk: 40, password: 'x' });
  await ok('POST', '/vms', { name: 'pc02', ns: 'vms', source: 'image', image: 'ubuntu2404', cores: 2, memory: 4, disk: 20, password: 'x' });
  assert.match(kubectl(['-n', 'vms', 'get', 'configmap', 'talosvirtmanager-clipboard', '-o', 'yaml']), /qemu-vdagent/);
  let s = await state(); assert.equal(s.setup.sidecar, true); assert.deepEqual(s.vms.map(v => [v.name, v.clipboard]), [['pc01', true], ['pc02', false]]);
  const H = 'hooks.kubevirt.io/hookSidecars', read = () => JSON.parse(kubectl(['-n', 'vms', 'get', 'virtualmachine', 'pc02', '-o', 'json'])).spec.template.metadata.annotations?.[H];
  kubectl(['-n', 'vms', 'patch', 'virtualmachine', 'pc02', '--type=merge', '-p', JSON.stringify({ spec: { template: { metadata: { annotations: { [H]: '[{"image":"eigener"}]' } } } } })]);
  await ok('POST', '/vms/vms/pc02/clipboard', { on: true }); await ok('POST', '/vms/vms/pc02/clipboard', { on: true });
  assert.deepEqual(JSON.parse(read()).map(x => x.image || x.configMap.name), ['eigener', 'talosvirtmanager-clipboard']);
  await ok('POST', '/vms/vms/pc02/clipboard', { on: false }); assert.equal(read(), '[{"image":"eigener"}]');
  await ok('POST', '/vms/vms/pc01/clipboard', { on: false }); assert.equal((await state()).vms[0].clipboard, false);
  for (const n of ['pc01', 'pc02']) await ok('DELETE', `/vms/vms/${n}`);
});
test('Konsolen: Anmeldung, Herkunft, Belegung und Übernahme', async () => {
  const own = { cookie, origin: `https://127.0.0.1:${APP}` };
  const open = (p, headers = own) => new Promise((resolve, reject) => {
    const q = https.request({ host: '127.0.0.1', port: APP, path: `/api/${p}`, rejectUnauthorized: false, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-protocol': 'plain.kubevirt.io', ...headers } });
    q.on('upgrade', (r, s, head) => { const c = { s, data: head, code: () => (c.data.at(-1) === undefined ? 0 : c.data.lastIndexOf(0x88) < 0 ? 0 : c.data.readUInt16BE(c.data.lastIndexOf(0x88) + 2)) }; s.on('data', d => { c.data = Buffer.concat([c.data, d]); }); s.on('error', () => {}); setTimeout(() => resolve(c), 250); });
    q.on('response', r => { r.resume(); resolve(r.statusCode); }); q.on('error', reject); q.end();
  });
  assert.equal(await open('vnc/vms/web01', { cookie, origin: 'https://boese.example' }), 403);
  assert.equal(await open('console/vms/web01', { origin: own.origin }), 403);
  assert.equal(await open('exec/vms/web01'), 404);
  const a = await open('vnc/vms/web01?keep=1'); assert.match(a.data.toString('latin1'), /RFB 003\.008/);
  assert.match(calls.at(-1), /virtualmachineinstances\/web01\/vnc\?preserveSession=true plain\.kubevirt\.io/);
  const b = await open('vnc/vms/web01?keep=1'); assert.equal(b.code(), 4001, 'Wiederverbinden verdrängt niemanden');
  const t = await open('console/vms/web01?keep=1'); assert.match(calls.at(-1), /web01\/console plain/); assert.equal(t.code(), 0, 'Text und Bild gleichzeitig');
  const c = await open('vnc/vms/web01'); assert.match(c.data.toString('latin1'), /RFB/); assert.equal(a.code(), 4002, 'alte Sitzung erfährt den Grund');
  c.s.destroy(); t.s.destroy(); await sleep(200);
  const d = await open('vnc/vms/web01?keep=1'); assert.match(d.data.toString('latin1'), /RFB/, 'nach dem Schließen wieder frei'); d.s.destroy();
  assert.equal((await open('vnc/vms/besetzt?keep=1')).code(), 4001, 'fremde Sitzung, zum Beispiel virtctl');
});
test('Vorschaubild kommt als PNG und wird kurz zwischengespeichert', async () => {
  const get = () => new Promise(r => https.get({ host: '127.0.0.1', port: APP, path: '/api/screenshot/vms/web01', rejectUnauthorized: false, headers: { cookie } }, x => { x.resume(); r(x); }));
  const n = calls.length; assert.equal((await get()).headers['content-type'], 'image/png'); await get(); assert.equal(calls.length, n + 1);
});
test('Bibliotheken: nur die freigegebenen sind lesbar', async () => {
  const code = p => new Promise(r => https.get({ host: '127.0.0.1', port: APP, path: p, rejectUnauthorized: false }, x => { x.resume(); r(x.statusCode); }));
  assert.equal(await code('/vendor/xterm/lib/xterm.mjs'), 200); for (const file of ['/favicon.ico', '/icon.svg', '/apple-touch-icon.png', '/logo-breit.svg', '/vendor/exo/files/exo-2-latin-800-italic.woff2']) assert.equal(await code(file), 200, file); assert.equal(await code('/vendor/plex/files/ibm-plex-sans-latin-400-normal.woff2'), 200); assert.equal(await code('/vendor/yaml/dist/index.js'), 404); assert.equal(await code('/vendor/xterm/%2e%2e/%2e%2e/yaml/dist/index.js'), 404);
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
  // Das kube-vip-Manifest aus dem Installer nimmt der API-Server an, und danach fragt „Eigene Adresse“ per DHCP an.
  const dhcp = fs.readFileSync(new URL('../install.sh', import.meta.url), 'utf8').split("dhcp_manifest() {\n  cat <<'Y'\n")[1].split('\nY\n')[0];
  apply(parseAllDocuments(dhcp).map(d => d.toJS()));
  await sleep(1600); assert.equal((await state()).setup.dhcp, true);
  await ok('POST', '/apps', { name: 'heim', ns: 'apps', image: 'nginx:1.29', replicas: 1, port: 80, expose: 'LoadBalancer' });
  const svc = kubectl(['-n', 'apps', 'get', 'service', 'heim', '-o', 'yaml']);
  assert.match(svc, /loadBalancerClass: kube-vip.io\/kube-vip-class/); assert.match(svc, /kube-vip.io\/loadbalancerIPs: 0.0.0.0/);
  // Freigabe ändern: Art und Port wechseln, ohne sie neu anzulegen.
  const share = () => kubectl(['-n', 'apps', 'get', 'service', 'heim', '-o', 'yaml']);
  await ok('POST', '/services/apps/heim', { type: 'NodePort', port: 8080, targetPort: 80, protocol: 'TCP' });
  assert.match(share(), /type: NodePort/); assert.doesNotMatch(share(), /loadBalancerClass|kube-vip/);
  const node = /nodePort: (\d+)/.exec(share())[1];
  await ok('POST', '/services/apps/heim', { type: 'LoadBalancer', port: 8081, targetPort: 80, protocol: 'TCP' });
  assert.match(share(), /loadBalancerClass: kube-vip/); assert.match(share(), new RegExp(`nodePort: ${node}`)); assert.match(share(), /port: 8081/);
  await ok('POST', '/services/apps/heim', { type: 'ClusterIP', port: 80, protocol: 'TCP' });
  assert.match(share(), /type: ClusterIP/); assert.doesNotMatch(share(), /nodePort|kube-vip/);
  const ing = fs.readFileSync(new URL('../install.sh', import.meta.url), 'utf8').split("ingress_manifest() {\n  cat <<'Y'\n")[1].split('\nY\n')[0];
  apply(parseAllDocuments(ing).map(d => d.toJS()));
  await sleep(1600); assert.ok((await state()).ingressClasses.includes('traefik'));
  kubectl(['delete', 'ingressclass', 'traefik']); kubectl(['-n', 'traefik', 'delete', 'daemonset', 'traefik']);
  await ok('DELETE', '/services/apps/heim'); await ok('DELETE', '/apps/deployment/apps/heim');
  kubectl(['-n', 'kube-system', 'delete', 'daemonset', 'kube-vip-dhcp']);
});
test('Katalog-App mit Zusatzdienst und mehreren Ordnern', async () => {
  await ok('POST', '/apps', { name: 'akten', ns: 'apps', catalog: 'paperless', image: 'ghcr.io/paperless-ngx/paperless-ngx:latest', port: 8000, memory: 1024, volumeSize: 20, expose: 'ClusterIP', env: [{ name: 'PAPERLESS_ADMIN_PASSWORD', value: 'nur-fuer-den-test' }] });
  assert.equal((await state()).apps.find(x => x.name === 'akten').images.length, 2);
  await ok('DELETE', '/apps/deployment/apps/akten');
});
test('Externer Speicher und Festplatten einer VM', async () => {
  await ok('POST', '/storage', { kind: 'iscsi', use: 'vm', name: 'lun1', ns: 'vms', size: 20, portal: 'nas.example.com', iqn: 'iqn.2000-01.com.example:lun1', lun: 0, user: 'u', password: 'nur-fuer-den-test' });
  await ok('POST', '/storage', { kind: 'nfs', name: 'medien', ns: 'apps', size: 100, host: 'nas.example.com', path: '/volume1/medien' });
  const list = (await ok('GET', '/storage')).items;
  assert.deepEqual(list.map(x => [x.name, x.kind, x.use]).sort(), [['lun1', 'iscsi', 'vm'], ['medien', 'nfs', 'app']]);
  await ok('POST', '/vms', { name: 'platten', ns: 'vms', source: 'image', image: 'debian13', cores: 2, memory: 4, disk: 20, password: 'x' });
  const vm = () => kubectl(['-n', 'vms', 'get', 'virtualmachines', 'platten', '-o', 'yaml']);
  await sleep(1600);
  await ok('POST', '/vms/vms/platten/disks/add', { claim: 'lun1' }); await sleep(1600);
  await ok('POST', '/vms/vms/platten/disks/add', { size: 5 });
  assert.match(vm(), /claimName: lun1/); assert.match(vm(), /name: platten-disk2/);
  await sleep(1600);
  const id = list.find(x => x.name === 'lun1').id;
  assert.equal((await call('DELETE', `/storage/${id}`)).status, 409, 'verwendet');
  assert.equal((await call('DELETE', '/vms/vms/platten/disks/system')).status, 409);
  await ok('DELETE', '/vms/vms/platten/disks/lun1'); await ok('DELETE', '/vms/vms/platten/disks/disk2');
  assert.doesNotMatch(vm(), /lun1|disk2/);
  await ok('DELETE', '/vms/vms/platten'); await sleep(1600);
  for (const x of list) await ok('DELETE', `/storage/${x.id}`);
  assert.equal((await ok('GET', '/storage')).items.length, 0);
});
test('Volumes', async () => {
  await ok('POST', '/volumes', { name: 'daten', ns: 'apps', size: 10, storageClass: 'schnell' });
  await state();
  assert.equal((await call('POST', '/volumes/apps/daten/expand', { size: 5 })).status, 400);
  await ok('DELETE', '/volumes/apps/daten');
});
test('Automatisches Update: Schalter speichern, eigenes Image darf getauscht werden', async () => {
  await ok('POST', '/update/auto', { auto: true });
  await ok('POST', '/update/auto', { auto: false });
  const s = await state();
  assert.match(s.app, /^\d+\.\d+\.\d+$/); assert.equal(s.updating, '');
  const h = await ok('GET', '/history');
  assert.ok(h.samples.length > 0 && h.samples.at(-1).t <= h.now && h.samples.at(-1).vms);
  assert.equal((await ok('GET', `/history?since=${h.now + 60_000}`)).samples.length, 0);
  assert.match(kubectl(['-n', 'talos-virt-manager', 'get', 'configmap', 'talosvirtmanager-update', '-o', 'yaml']), /auto: "false"/);
  assert.equal(kubectl(['auth', 'can-i', 'patch', 'deployments/talosvirtmanager', '-n', 'talos-virt-manager', '--as=system:serviceaccount:talos-virt-manager:talosvirtmanager']).trim(), 'yes');
});
test('Nodes sperren, räumen und nach Neustart freigeben', async () => {
  await ok('POST', '/nodes/node-a/cordon', {}); assert.ok((await state()).nodes[0].cordoned);
  await ok('POST', '/nodes/node-a/uncordon', {});
  await ok('POST', '/nodes/node-a/drain', {}); await sleep(1500);
  assert.equal((await state()).jobs[0].status, 'done');
  const r = await call('POST', '/nodes/node-a/reboot', {}); assert.equal(r.status, 409); assert.match(r.body.error, /Einstellungen/);
  kubectl(['annotate', 'node', 'node-a', 'talosvirtmanager.io/uncordon-after-boot=boot-0']);
  for (let i = 0; i < 25 && (await state()).nodes[0].cordoned; i++);
  assert.equal((await state()).nodes[0].cordoned, false);
});
test('Laufwerk einbinden, auslagern, entfernen', { timeout: 120_000 }, async () => {
  const size = 1e12; fs.writeFileSync(f('talos.json'), JSON.stringify({ at: new Date().toISOString(), volumes: [], disks: [{ id: 'sda', serial: 'SYS', size, sig: ['gpt'] }, { id: 'sdb', serial: 'NEU', size, sig: [] }, { id: 'sdc', serial: 'ALT', size, sig: ['gpt', 'xfs'] }] }));
  fs.writeFileSync(f('talosconfig'), 'x');
  apply([{ apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'longhorn-system' } }, { apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'local-path-storage' } }]);
  apply([{ apiVersion: 'longhorn.io/v1beta2', kind: 'Node', metadata: { name: 'node-a', namespace: 'longhorn-system' }, spec: { disks: {} } }, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'local-path-config', namespace: 'local-path-storage' }, data: { 'config.json': '{"nodePathMap":[]}' } }]);
  const lh = status => kubectl(['-n', 'longhorn-system', 'patch', 'nodes.longhorn.io', 'node-a', '--subresource=status', '--type=merge', '-p', JSON.stringify({ status: { diskStatus: { 'ssd-1': status } } })]);
  const see = async () => Object.fromEntries((await ok('GET', '/disks')).nodes[0].disks.map(d => [d.dev, d])), done = async () => { for (;;) { const j = (await state()).jobs[0]; if (j.status !== 'running') return j; } };
  assert.deepEqual(Object.values(await see()).map(d => d.state), ['system', 'free', 'data']);
  assert.equal((await call('POST', '/disks/node-a/sda/wipe', { serial: 'SYS', size, confirm: 'sda' })).status, 409, 'Systemplatte ist tabu');
  assert.equal((await call('POST', '/disks/node-a/sdb/add', { name: 'x', target: 'mount', serial: 'ANDERE', size })).status, 409, 'umgesteckt');
  assert.equal((await call('POST', '/disks/node-a/sdc/add', { name: 'x', target: 'mount', serial: 'ALT', size })).status, 400, 'Löschen nur mit Bestätigung');
  await ok('POST', '/disks/node-a/sdb/add', { name: 'ssd-1', target: 'longhorn', serial: 'NEU', size });
  lh({ storageMaximum: 100, storageAvailable: 60, storageScheduled: 5, scheduledReplica: { r1: 5 }, conditions: [{ type: 'Ready', status: 'True' }] }); assert.equal((await done()).status, 'done');
  assert.deepEqual([(await see()).sdb.state, (await see()).sdb.volume.use.kind], ['used', 'longhorn']);
  await ok('POST', '/disks/node-a/sdc/add', { name: 'alt-1', target: 'local', serial: 'ALT', size, confirm: 'sdc' }); const j = await done(); assert.equal(j.status, 'done', j.log); assert.match(kubectl(['-n', 'local-path-storage', 'get', 'configmap', 'local-path-config', '-o', 'yaml']), /var.mnt.alt-1/);
  await ok('POST', '/disks/node-a/ssd-1/remove', { wipe: true }); assert.equal((await call('POST', '/disks/node-a/alt-1/remove', {})).status, 409, 'nur eine Aktion je Node');
  await sleep(6000); assert.equal((await state()).jobs[0].status, 'running', 'wartet auf Longhorn'); lh({ storageScheduled: 0, scheduledReplica: { r1: null } });
  const e = await done(); assert.equal(e.status, 'done', e.log); const spec = JSON.parse(kubectl(['-n', 'longhorn-system', 'get', 'nodes.longhorn.io', 'node-a', '-o', 'json'])).spec; assert.deepEqual(spec.disks, {}); assert.equal((await see()).sdb.state, 'free');
  fs.rmSync(f('talosconfig'));
});
test('Node-Vorbereitung läuft über den gespeicherten Auftrag', { timeout: 90_000 }, async () => {
  fs.writeFileSync(f('talos.json'), JSON.stringify({ at: new Date().toISOString(), volumes: [], disks: [], ext: [{ name: 'iscsi-tools' }, { name: 'util-linux-tools' }], config: 'version: v1alpha1\nmachine:\n  type: controlplane\n' })); fs.writeFileSync(f('talosconfig'), 'x');
  apply({ apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass', metadata: { name: 'longhorn-vm', labels: { 'app.kubernetes.io/managed-by': 'talosvirtmanager' }, annotations: { 'storageclass.kubevirt.io/is-default-virt-class': 'true' } }, provisioner: 'driver.longhorn.io', parameters: { migratable: 'true' } });
  await state(); assert.deepEqual((await ok('GET', '/prepare')).nodes, [{ name: 'node-a', config: true, restart: false }]);
  await ok('POST', '/prepare', {}); let r; for (let i = 0; i < 40; i++) { await sleep(1500); r = await ok('GET', '/prepare'); if (!r.rollout && !r.nodes[0].config) break; }
  assert.deepEqual([r.rollout, r.nodes[0].config], [null, false]); assert.match(fs.readFileSync(f('talos.json'), 'utf8'), /volumeType: directory/);
  await ok('POST', '/vms', { name: 'mig01', ns: 'vms', source: 'image', image: 'debian13', shared: true, cores: 1, memory: 1, disk: 20, password: 'x' });
  assert.equal(JSON.parse(kubectl(['-n', 'vms', 'get', 'virtualmachine', 'mig01', '-o', 'json'])).spec.dataVolumeTemplates[0].spec.storage.volumeMode, 'Block'); await ok('DELETE', '/vms/vms/mig01'); fs.rmSync(f('talosconfig'));
});
test('Backup: Ziel, sichern, Zeitplan, wiederherstellen, löschen', { timeout: 180_000 }, async () => {
  const K = o => JSON.parse(kubectl([...o, '-o', 'json'])), LN = ['-n', 'longhorn-system'], stat = (kind, n, status, ns = 'longhorn-system') => kubectl(['-n', ns, 'patch', kind, n, '--subresource=status', '--type=merge', '-p', JSON.stringify({ status })]);
  const L = k => `talosvirtmanager.io/${k}`, items = async () => { await sleep(4200); return ok('GET', '/backup'); }, ended = async () => { for (let i = 0; i < 40; i++) { const j = (await state()).jobs[0]; if (j.status !== 'running') return j; } throw new Error('Auftrag hängt'); };
  const soon = async (kind, ns, n) => { for (let i = 0; i < 40; i++) { const l = K(['-n', ns, 'get', kind]).items.filter(x => n.test(x.metadata.name)); if (l.length) return l; await sleep(300); } throw new Error(`${kind} fehlt`); };
  assert.equal((await ok('GET', '/backup')).longhorn, false);
  apply({ apiVersion: 'longhorn.io/v1beta2', kind: 'BackupTarget', metadata: { name: 'default', namespace: 'longhorn-system' }, spec: { backupTargetURL: '' } });
  await ok('POST', '/backup/target', { kind: 's3', bucket: 'mein-bucket', key: 'AK', secret: 'GEHEIM1' }); await ok('POST', '/backup/target', { kind: 'smb', host: 'nas.lan', path: 'backup', user: 'u', password: 'GEHEIM2' });
  assert.deepEqual(Object.keys(K([...LN, 'get', 'secret', 'talosvirtmanager-backup']).data), ['CIFS_PASSWORD', 'CIFS_USERNAME']); assert.equal(K([...LN, 'get', 'backuptargets.longhorn.io', 'default']).spec.backupTargetURL, 'cifs://nas.lan/backup'); assert.ok(!output.includes('GEHEIM'));
  await ok('POST', '/vms', { name: 'db01', ns: 'vms', source: 'image', image: 'debian13', shared: true, cores: 1, memory: 1, disk: 20, password: 'x' });
  const claim = (n, ns, pv) => ({ apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: n, namespace: ns }, spec: { accessModes: ['ReadWriteMany'], volumeMode: 'Block', storageClassName: 'longhorn-vm', volumeName: pv, resources: { requests: { storage: '20Gi' } } } });
  apply([claim('db01-system', 'vms', 'pvc-a'), { apiVersion: 'longhorn.io/v1beta2', kind: 'Volume', metadata: { name: 'pvc-a', namespace: 'longhorn-system' }, spec: {} },
    { apiVersion: 'kubevirt.io/v1', kind: 'VirtualMachineInstance', metadata: { name: 'db01', namespace: 'vms' }, spec: { domain: { firmware: { uuid: 'u-1' } } } }]);
  stat('virtualmachineinstances.kubevirt.io', 'db01', { phase: 'Running', conditions: [{ type: 'AgentConnected', status: 'True' }], interfaces: [{ name: 'default', mac: '02:00:00:00:00:07' }] }, 'vms');
  const run = { type: 'vm', ns: 'vms', name: 'db01' }; await sleep(4200); assert.equal((await call('POST', '/backup/run', run)).status, 409, 'Ziel nicht erreichbar');
  stat('backuptargets.longhorn.io', 'default', { available: true });
  const finish = async () => { let s; for (let i = 0; !s; i++) { if (i > 150) throw new Error('Snapshot fehlt'); await sleep(300); s = K([...LN, 'get', 'snapshots.longhorn.io']).items.find(x => !x.status?.creationTime); } stat('snapshots.longhorn.io', s.metadata.name, { creationTime: 'x' }); let b; for (let i = 0; !b; i++) { if (i > 60) throw new Error('Backup fehlt'); await sleep(300); b = K([...LN, 'get', 'backups.longhorn.io']).items.find(x => !x.status?.state); } stat('backups.longhorn.io', b.metadata.name, { state: 'Completed', size: '5000', volumeSize: String(20 * 2 ** 30), volumeName: 'pvc-a' }); return b; };
  await ok('POST', '/backup/run', run); const b = await finish(), j = await ended(); assert.equal(j.status, 'done', j.log);
  assert.ok(calls.some(c => c.endsWith('/db01/freeze')) && calls.some(c => c.endsWith('/db01/unfreeze'))); assert.equal(b.spec.labels[L('name')], 'db01'); assert.equal(b.metadata.labels['backup-volume'], 'pvc-a');
  let d = await items(), i = d.items.find(x => x.key === 'vm/vms/db01'); assert.equal(i.sets[0].state, 'done'); assert.ok(!JSON.stringify(d).includes(b.spec.labels[L('def')])); const id = i.sets[0].id;
  // Zeitplan: der Termin war gerade eben, die VM ist älter.
  const min = new Date(Date.now() + 61_000).toISOString().slice(11, 16);
  await ok('POST', '/backup/plan', { on: true, every: 'day', time: min, tz: 'UTC', keep: 1 }); d = await items(); assert.ok(d.next); assert.equal(d.items.find(x => x.key === 'vm/vms/db01').planned, true);
  // Wiederherstellen unter neuem Namen
  assert.equal((await call('POST', '/backup/restore', { id, ns: 'vms', name: 'db01' })).status, 409, 'VM gibt es noch'); assert.equal((await call('POST', '/backup/restore', { id, ns: 'kube-system', name: 'x' })).status, 400);
  const back = async (ns, n, pv, body) => { await ok('POST', '/backup/restore', body); const [c] = await soon('volumesnapshotcontents.snapshot.storage.k8s.io', ns, /^tvm-/); assert.equal(c.spec.deletionPolicy, 'Retain'); assert.equal(c.spec.source.snapshotHandle, `bak://pvc-a/${b.metadata.name}`);
    const [p] = await soon('persistentvolumeclaims', ns, new RegExp(`^${n}$`)); assert.equal(p.spec.dataSource.name, c.metadata.name); kubectl(['-n', ns, 'patch', 'pvc', n, '--type=merge', '-p', JSON.stringify({ spec: { volumeName: pv } })]); stat('persistentvolumeclaims', n, { phase: 'Bound' }, ns);
    apply({ apiVersion: 'longhorn.io/v1beta2', kind: 'Volume', metadata: { name: pv, namespace: 'longhorn-system' }, spec: {} }); stat('volumes.longhorn.io', pv, { restoreInitiated: true, restoreRequired: false }); return p; };
  await back('neu', 'kopie-system', 'pvc-b', { id, ns: 'neu', name: 'kopie', start: true });
  const r = await ended(); assert.equal(r.status, 'done', r.log); const vm = K(['-n', 'neu', 'get', 'virtualmachines.kubevirt.io', 'kopie']); assert.equal(vm.spec.template.spec.domain.firmware.uuid, 'u-1'); assert.equal(vm.spec.template.metadata.labels['kubevirt.io/domain'], 'kopie');
  assert.equal(K(['-n', 'neu', 'get', 'pvc', 'kopie-system']).metadata.ownerReferences[0].name, 'kopie'); assert.equal(K(['-n', 'neu', 'get', 'secret', 'kopie-cloudinit']).metadata.ownerReferences[0].uid, vm.metadata.uid);
  assert.ok(calls.some(c => c.endsWith('/neu/virtualmachines/kopie/start'))); assert.equal(K(['get', 'volumesnapshotcontents.snapshot.storage.k8s.io']).items.length, 0, 'Hilfsobjekte sind weg');
  // Abbrechen räumt alles wieder ab.
  await ok('POST', '/backup/restore', { id, ns: 'neu', name: 'weg' }); await soon('virtualmachines.kubevirt.io', 'neu', /^weg$/); await sleep(1000); await ok('POST', `/jobs/${(await state()).jobs[0].id}/cancel`); assert.equal((await ended()).status, 'failed');
  assert.ok(!K(['-n', 'neu', 'get', 'virtualmachines.kubevirt.io']).items.some(x => x.metadata.name === 'weg')); assert.ok(K(['-n', 'longhorn-system', 'get', 'backups.longhorn.io']).items.length, 'Backup bleibt');
  // Automatik läuft von selbst los, danach bleibt nur ein automatisches Backup.
  while (new Date().toISOString().slice(11, 16) < min) await sleep(1000); const auto = await finish(); assert.equal(auto.spec.labels[L('by')], 'auto'); assert.equal((await ended()).status, 'done');
  await ok('POST', '/backup/plan', { on: false, every: 'day', time: min, tz: 'UTC', keep: 1 });
  await ok('DELETE', `/backup/sets/${id}`); d = await items(); assert.deepEqual(d.items.flatMap(x => x.sets).filter(x => x.id === id), []); assert.ok(d.items.some(x => x.sets.some(y => y.by === 'auto' && y.state === 'done')));
  await ok('POST', '/backup/target', { kind: 'none' }); assert.throws(() => K([...LN, 'get', 'secret', 'talosvirtmanager-backup'])); assert.equal((await call('POST', '/backup/run', run)).status, 409);
});
test('Antworten: komprimiert, unverändert als 304, abgemeldet heißt abgemeldet', async () => {
  const a = await new Promise(r => https.get({ host: '127.0.0.1', port: APP, path: '/api/images', rejectUnauthorized: false, headers: { cookie } }, x => { x.resume(); r(x); })); assert.ok(a.headers.etag);
  assert.equal(await new Promise(r => https.get({ host: '127.0.0.1', port: APP, path: '/api/images', rejectUnauthorized: false, headers: { cookie, 'if-none-match': a.headers.etag } }, x => { x.resume(); r(x.statusCode); })), 304);
  assert.equal(await new Promise(r => https.get({ host: '127.0.0.1', port: APP, path: '/js/app.js', rejectUnauthorized: false, headers: { 'accept-encoding': 'gzip' } }, x => { x.resume(); r(x.headers['content-encoding']); })), 'gzip');
  const pw = Buffer.from(kubectl(['-n', 'talos-virt-manager', 'get', 'secret', 'talosvirtmanager-admin', '-o', 'jsonpath={.data.password}']), 'base64').toString(), c = (await call('POST', '/login', { password: pw }, { cookie: '' })).headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('GET', '/images', null, { cookie: c })).status, 200); await call('POST', '/logout', {}, { cookie: c }); assert.equal((await call('GET', '/images', null, { cookie: c })).status, 401);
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
