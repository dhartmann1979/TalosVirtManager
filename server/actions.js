// Alle schreibenden Aktionen und Detailabfragen der Oberfläche.
import { stringify } from 'yaml';
import { get, post, put, merge, del, kube, url, virtSub, KubeError, ownNamespace } from './k8s.js';
import { state, history, fresh } from './state.js';
import * as m from './manifests.js';
import * as talos from './talos.js';
import * as jobs from './jobs.js';
import * as prepare from './prepare.js';
import * as disks from './disks.js';
import * as backup from './backup.js';
import * as storage from './storage.js';
import * as update from './update.js';
import * as catalog from './catalog.js';
import * as versions from './versions.js';
import { ISOS } from '../web/js/catalog.js';
import { screenshot } from './console.js';
import { changePassword } from './auth.js';

const { InputError } = m;
const APP = ['deployment', 'statefulset', 'daemonset'];
const kindOf = (k, allowed) => { if (!allowed.includes(k)) throw new InputError('Unbekannte Art.'); return k; };
const strategic = (path, body) => kube('PATCH', path, body, { type: 'application/strategic-merge-patch+json' });

async function ensureClip(ns) {
  if (!(await state()).setup.sidecar) throw new KubeError(409, 'Der Abgleich der Zwischenablage ist im Cluster noch nicht freigeschaltet. Die Anleitung steht unter „Einstellungen“.');
  const c = m.clipConfig(ns);
  await post(url('configmap', ns), c).catch(e => { if (e.status !== 409) throw e; return merge(url('configmap', ns, m.CLIP), { data: c.data }); });
}
backup.useClip(ensureClip);
async function ensureNamespace(ns) {
  await post(url('namespace'), { apiVersion: 'v1', kind: 'Namespace', metadata: { name: m.name(ns, 'Bereich'), labels: m.MANAGED } })
    .catch(e => { if (e.status !== 409) throw e; });
}
const nodeIp = async name => {
  const n = (await state()).nodes.find(x => x.name === name);
  if (!n?.ip) throw new KubeError(404, 'Node nicht gefunden.');
  return n.ip;
};
function protect(ns) { if (ns === ownNamespace) throw new InputError('TalosVirtManager kann sich nicht selbst ändern. Nutze dafür den Installer.'); }

/** Schlüssel: „METHODE Muster“. Platzhalter kommen dekodiert in p an, der Body in b, die Query in q. */
export const routes = {
  // Verläufe können lang werden, hier reicht die letzte Zeile.
  'GET /state': async () => {
    const s = await state();
    return { ...s, ...update.running(), jobs: jobs.jobs.map(({ log, ...j }) => ({ ...j, log: log.trim().split('\n').pop() })), setup: { ...s.setup, talosReady: talos.available() } };
  },
  'GET /jobs/:id': async p => ({ text: jobs.jobs.find(j => j.id === p.id)?.log || '' }),
  'GET /update': (p, b, q) => update.overview(q.get('neu') === '1'),
  'POST /update': () => update.install(),
  'POST /update/auto': (p, b) => update.setAuto(b),
  'GET /talos/versions': async (p, b, q) => {
    const { nodes } = await state(), out = await versions.talosOverview(nodes, q.get('neu') === '1');
    if (talos.available()) await Promise.all(out.nodes.map(async (o, i) => { o.modules = await talos.resources(nodes[i].ip, 'extensions').then(prepare.modules, () => null); }));
    return out;
  },
  'GET /apps/updates': async (p, b, q) => ({ apps: await versions.appUpdates((await state()).apps, q.get('neu') === '1') }),
  'GET /internet': () => versions.internet(),
  'GET /history': async (p, b, q) => { await fresh(6000); return { now: Date.now(), samples: history(Number(q.get('since')) || 0) }; },
  'GET /prepare': () => prepare.overview(),
  'POST /prepare': () => prepare.begin(),
  'DELETE /prepare': () => prepare.stop(),
  'GET /images': async () => [...Object.entries(m.IMAGES), ...Object.entries(ISOS)].map(([id, i]) => ({ id, label: i.label, user: i.user, min: i.min, rec: i.rec, iso: Object.hasOwn(ISOS, id), windows: Boolean(i.windows), desktop: Boolean(m.DESKTOPS.xfce[id]) })),
  // Zeigt im Formular, welche Datei gerade die neueste ist.
  'GET /images/:id': async p => ({ url: await catalog.address(p.id) }),
  'POST /password': async (p, b) => { await changePassword(b.old, b.next); return { relogin: true }; },
  'GET /yaml/:kind/:ns/:name': async p => {
    const o = await get(url(kindOf(p.kind, [...APP, 'vm', 'volume', 'service', 'ingress', 'node', 'pod']), p.ns === '-' ? null : p.ns, p.name));
    delete o.metadata.managedFields;
    delete o.metadata.annotations?.['kubectl.kubernetes.io/last-applied-configuration'];
    return { yaml: stringify(o) };
  },

  // Virtuelle Maschinen
  'POST /vms': async (p, b) => {
    const cls = (await state()).classes, use = cls.find(c => b.storageClass ? c.name === b.storageClass : c.forVms) || cls.find(c => c.default);
    // Adressen aus dem Katalog bestimmt immer der Server.
    const found = await catalog.address(b.image);
    const input = { ...b, resolved: b.source === 'image' ? found : undefined, ...(b.source === 'iso' && Object.hasOwn(ISOS, b.image) && { url: found, isoSize: ISOS[b.image].isoSize }) };
    const { vm, secret } = m.vm(input, b.shared && use?.migratable ? 'Block' : undefined);
    await ensureNamespace(b.ns);
    if (b.clipboard) await ensureClip(b.ns);
    const made = await post(url('vm', b.ns), vm);
    // Erst die VM, dann das Secret mit ihr als Besitzer: So braucht die App kein Recht, Secrets zu ändern oder zu lesen.
    // Der Start wartet von selbst, bis das Secret da ist.
    if (secret) {
      secret.metadata.ownerReferences = [{ apiVersion: 'kubevirt.io/v1', kind: 'VirtualMachine', name: made.metadata.name, uid: made.metadata.uid }];
      try { await post(url('secret', b.ns), secret); } catch (e) {
        await del(url('vm', b.ns, vm.metadata.name), { propagationPolicy: 'Background', preconditions: { uid: made.metadata.uid } }).catch(() => {});
        throw e.status === 409 ? new KubeError(409, `Es gibt noch Zugangsdaten einer früheren VM „${vm.metadata.name}“. Warte kurz, bis sie gelöscht sind, oder nimm einen anderen Namen.`) : e;
      }
    }
    return {};
  },
  'POST /vms/:ns/:name/:action': async (p, b) => {
    switch (p.action) {
      case 'start': case 'restart': return put(virtSub('virtualmachines', p.ns, p.name, p.action));
      case 'stop': return put(virtSub('virtualmachines', p.ns, p.name, 'stop'), b.force ? { gracePeriod: 0 } : {});
      case 'pause': case 'unpause': return put(virtSub('virtualmachineinstances', p.ns, p.name, p.action));
      case 'migrate': return post(url('migration', p.ns), { apiVersion: 'kubevirt.io/v1', kind: 'VirtualMachineInstanceMigration', metadata: { generateName: `${p.name}-`, namespace: p.ns }, spec: { vmiName: p.name } });
      case 'resize': {
        const cores = m.int(b.cores, 1, 128, 'CPU-Kerne'), mem = m.int(b.memory, 1, 2048, 'Arbeitsspeicher');
        return merge(url('vm', p.ns, p.name), { spec: { template: { spec: { domain: { cpu: { cores, sockets: 1, threads: 1 }, memory: { guest: `${mem}Gi` } } } } } });
      }
      case 'clipboard': {
        const old = (await get(url('vm', p.ns, p.name))).spec.template.metadata?.annotations;
        if (b.on) await ensureClip(p.ns);
        return merge(url('vm', p.ns, p.name), { spec: { template: { metadata: { annotations: { [m.HOOK]: m.clipAnnotation(old, Boolean(b.on)) } } } } });
      }
      case 'snapshot': return post(url('snapshot', p.ns), {
        apiVersion: 'snapshot.kubevirt.io/v1beta1', kind: 'VirtualMachineSnapshot', metadata: { name: m.name(b.snapshot), namespace: p.ns, labels: m.MANAGED },
        spec: { source: { apiGroup: 'kubevirt.io', kind: 'VirtualMachine', name: p.name } },
      });
      case 'restore': {
        const vm = (await state()).vms.find(v => v.ns === p.ns && v.name === p.name);
        if (vm?.status !== 'Stopped') throw new KubeError(409, 'Zum Zurücksetzen muss die VM ausgeschaltet sein.');
        return post(url('restore', p.ns), {
          apiVersion: 'snapshot.kubevirt.io/v1beta1', kind: 'VirtualMachineRestore', metadata: { generateName: `${p.name}-`, namespace: p.ns, labels: m.MANAGED },
          spec: { target: { apiGroup: 'kubevirt.io', kind: 'VirtualMachine', name: p.name }, virtualMachineSnapshotName: m.name(b.snapshot) },
        });
      }
    }
    throw new KubeError(404, 'Unbekannte Aktion.');
  },
  'GET /screenshot/:ns/:name': p => screenshot(p.ns, p.name),
  'DELETE /snapshots/:ns/:name': p => del(url('snapshot', p.ns, p.name)),
  'DELETE /vms/:ns/:name': async (p, b, q) => {
    if (q.get('keepDisks') !== '1') return del(url('vm', p.ns, p.name), { propagationPolicy: 'Background' });
    // Festplatten gehören der VM und würden mitgelöscht. Orphan löst die Bindung, geht aber nur ohne laufende Instanz.
    const running = await get(url('vmi', p.ns, p.name)).then(() => true, e => { if (e.status === 404) return false; throw e; });
    if (running) throw new KubeError(409, 'Schalte die VM zuerst aus, wenn du die Festplatten behalten willst.');
    return del(url('vm', p.ns, p.name), { propagationPolicy: 'Orphan' });
  },

  // Container und Apps
  'POST /apps': async (p, b) => {
    const objects = m.app({ ...b, dhcp: (await state()).setup.dhcp }), made = [];
    protect(b.ns); await ensureNamespace(b.ns);
    try { for (const [kind, o] of objects) { await post(url(kind, b.ns), o); made.push(url(kind, b.ns, o.metadata.name)); } } catch (e) {
      for (const path of made.reverse()) await del(path, { propagationPolicy: 'Background' }).catch(() => {});
      throw e;
    }
    return {};
  },
  'POST /apps/:kind/:ns/:name/:action': async (p, b) => {
    const path = url(kindOf(p.kind, APP), p.ns, p.name); protect(p.ns);
    switch (p.action) {
      case 'scale': if (p.kind === 'daemonset') break; return merge(path, { spec: { replicas: m.int(b.replicas, 0, 100, 'Instanzen') } });
      case 'upgrade': {
        const app = (await state()).apps.find(x => x.kind === p.kind && x.ns === p.ns && x.name === p.name);
        if (!app) throw new KubeError(404, 'App nicht gefunden.');
        const [u] = await versions.appUpdates([{ ...app, system: false }]), containers = u.containers.filter(c => c.target).map(c => ({ name: c.container, image: m.image(c.target) }));
        if (!containers.length) throw new InputError('Für diese App gibt es gerade keine neuere Version.');
        return strategic(path, { spec: { template: { spec: { containers } } } });
      }
      case 'restart': return strategic(path, { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } });
      case 'image': return strategic(path, { spec: { template: { spec: { containers: [{ name: m.name(b.container), image: m.image(b.image) }] } } } });
    }
    throw new KubeError(404, 'Unbekannte Aktion.');
  },
  'DELETE /apps/:kind/:ns/:name': p => { protect(p.ns); return del(url(kindOf(p.kind, APP), p.ns, p.name), { propagationPolicy: 'Background' }); },
  'DELETE /pods/:ns/:name': p => { protect(p.ns); return del(url('pod', p.ns, p.name)); },
  'GET /logs/:ns/:name': async (p, b, q) => ({
    text: await kube('GET', `${url('pod', p.ns, p.name, 'log')}?tailLines=500${q.get('container') ? `&container=${encodeURIComponent(q.get('container'))}` : ''}${q.get('previous') === '1' ? '&previous=true' : ''}`, undefined, { text: true }),
  }),

  // Nodes
  'POST /nodes/:name/:action': async (p, b) => {
    switch (p.action) {
      case 'cordon': return jobs.cordon(p.name, true);
      case 'uncordon': return jobs.cordon(p.name, false);
      case 'drain': return jobs.startDrain(p.name);
      case 'upgrade': if (!b.image) return prepare.talosUpgrade(p.name, b);
      // falls through
      case 'reboot': case 'shutdown': return jobs.powerFrom(p.name, p.action, b);
      case 'modules': return prepare.addModules(p.name, b);
      case 'patch': return { text: await talos.patch(await nodeIp(p.name), b.patch, b.dryRun !== false) };
    }
    throw new KubeError(404, 'Unbekannte Aktion.');
  },
  'GET /nodes/:name/modules': p => prepare.moduleOverview(p.name),
  'GET /nodes/:name/services': async p => talos.services(await nodeIp(p.name)),
  'GET /nodes/:name/dmesg': async p => ({ text: await talos.dmesg(await nodeIp(p.name)) }),
  'GET /nodes/:name/config': async p => ({ text: await talos.config(await nodeIp(p.name)) }),

  // Datenträger
  'GET /disks': () => disks.overview(),
  'POST /disks/:node/:dev/add': (p, b) => disks.add(p.node, p.dev, b),
  'POST /disks/:node/:dev/wipe': (p, b) => disks.wipe(p.node, p.dev, b),
  'POST /disks/:node/:name/remove': (p, b) => disks.remove(p.node, p.name, b),
  'POST /jobs/:id/cancel': p => jobs.cancel(p.id),

  // Externer Speicher und Festplatten
  'GET /storage': () => storage.overview(),
  'GET /storage/initiators': () => storage.initiators(),
  'POST /storage': (p, b) => storage.add(b),
  'DELETE /storage/:id': p => storage.remove(p.id),
  'POST /vms/:ns/:name/disks/add': async (p, b) => { protect(p.ns); await storage.attach(p.ns, p.name, b); return {}; },
  'DELETE /vms/:ns/:name/disks/:disk': (p) => { protect(p.ns); return storage.detach(p.ns, p.name, p.disk); },

  // Backup
  'GET /backup': () => backup.overview(),
  'POST /backup/target': (p, b) => backup.setTarget(b),
  'POST /backup/plan': (p, b) => backup.setPlan(b),
  'POST /backup/sync': () => backup.sync(),
  'POST /backup/run': async (p, b) => { await backup.run({ type: b.type, ns: b.ns, name: b.name }); return {}; },
  'POST /backup/restore': async (p, b) => { await backup.restore(b); return {}; },
  'DELETE /backup/sets/:id': p => backup.remove(p.id),

  // Speicher und Netzwerk
  'POST /volumes': async (p, b) => { const o = m.volume(b); await ensureNamespace(b.ns); return post(url('volume', b.ns), o); },
  'POST /volumes/:ns/:name/expand': async (p, b) => {
    const v = (await state()).volumes.find(x => x.ns === p.ns && x.name === p.name), size = m.int(b.size, 1, 65536, 'Größe');
    if (v && size * 2 ** 30 <= v.size) throw new InputError('Volumes lassen sich nur vergrößern.');
    return merge(url('volume', p.ns, p.name), { spec: { resources: { requests: { storage: `${size}Gi` } } } });
  },
  'DELETE /volumes/:ns/:name': async p => {
    const v = (await state()).volumes.find(x => x.ns === p.ns && x.name === p.name);
    if (v?.usedBy.length) throw new KubeError(409, `Das Volume wird noch von ${v.usedBy.join(', ')} verwendet.`);
    await del(url('volume', p.ns, p.name));
    // Bliebe die Vorlage (DataVolume) stehen, legte CDI das Volume neu an.
    await del(url('datavolume', p.ns, p.name)).catch(e => { if (e.status !== 404) throw e; });
    return {};
  },
  'POST /services': async (p, b) => {
    const s = await state(), [type, target] = String(b.target || '').split('/');
    let sel;
    if (type === 'vm') sel = s.vms.find(v => v.ns === b.ns && v.name === target)?.selector;
    else if (APP.includes(type)) sel = (await get(url(type, m.name(b.ns, 'Bereich'), target))).spec.selector.matchLabels;
    return post(url('service', b.ns), m.service({ ...b, dhcp: s.setup.dhcp }, sel));
  },
  // Ändern statt löschen und neu anlegen: Adresse und Node-Port bleiben, soweit die Art es erlaubt.
  'POST /services/:ns/:name': async (p, b) => {
    protect(p.ns);
    const path = url('service', p.ns, p.name), cur = await get(path), dhcp = (await state()).setup.dhcp, [old, ...rest] = cur.spec.ports;
    const want = m.service({ ...b, name: p.name, ns: p.ns, dhcp }, cur.spec.selector), port = want.spec.ports[0];
    const inside = want.spec.type === 'ClusterIP', wasLb = cur.spec.type === 'LoadBalancer', isLb = want.spec.type === 'LoadBalancer';
    if (!b.targetPort && typeof old.targetPort === 'string') port.targetPort = old.targetPort;
    if (!inside && old.nodePort) port.nodePort = old.nodePort;
    const ports = [port, ...rest.map(({ nodePort, ...x }) => (inside || !nodePort ? x : { ...x, nodePort }))];
    // Die Klasse eines bestehenden Load Balancers lässt Kubernetes nicht ändern: für DHCP neu anlegen.
    if (wasLb && isLb && dhcp && !cur.spec.loadBalancerClass) {
      const { resourceVersion, uid, creationTimestamp, managedFields, ...metadata } = cur.metadata;
      await del(path);
      return post(url('service', p.ns), { ...want, metadata: { ...metadata, annotations: { ...metadata.annotations, ...want.metadata.annotations } }, spec: { ...want.spec, ports } }).catch(async e => {
        await post(url('service', p.ns), { apiVersion: 'v1', kind: 'Service', metadata, spec: cur.spec });
        throw e;
      });
    }
    const spec = { type: want.spec.type, ports };
    const change = { spec };
    if (isLb && !wasLb && dhcp) { spec.loadBalancerClass = want.spec.loadBalancerClass; change.metadata = { annotations: want.metadata.annotations }; }
    if (wasLb && !isLb) {
      Object.assign(spec, { loadBalancerClass: null, allocateLoadBalancerNodePorts: null }, inside && { externalTrafficPolicy: null });
      change.metadata = { annotations: { 'kube-vip.io/loadbalancerIPs': null, 'kube-vip.io/hwaddr': null, 'kube-vip.io/requestedIP': null } };
    }
    return merge(path, change);
  },
  'DELETE /services/:ns/:name': p => { protect(p.ns); return del(url('service', p.ns, p.name)); },
  'POST /ingresses': (p, b) => { const o = m.ingress(b); return post(url('ingress', b.ns), o); },
  'DELETE /ingresses/:ns/:name': p => del(url('ingress', p.ns, p.name)),
};
