// Liest den Cluster und übersetzt ihn in das einfache Modell der Oberfläche.
import { get, list, url } from './k8s.js';
import { hasClip } from './manifests.js';
import { memo } from './memo.js';

/** Kubernetes-Mengen wie 500m, 4Gi oder 1e9 in eine Zahl umrechnen. */
export function qty(v) {
  if (v === undefined || v === null) return 0;
  const m = /^([\d.]+(?:[eE][+-]?\d+)?)(n|u|m|k|M|G|T|P|Ki|Mi|Gi|Ti|Pi)?$/.exec(String(v));
  if (!m) return 0;
  const f = { n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50 };
  return Number(m[1]) * (f[m[2]] || 1);
}
const cond = (o, type) => o.status?.conditions?.find(c => c.type === type);
const yes = (o, type) => cond(o, type)?.status === 'True';
const matches = (sel, labels = {}) => sel && Object.keys(sel).length > 0 && Object.entries(sel).every(([k, v]) => labels[k] === v);
export const isSystem = ns => /^(kube-.*|kubevirt|cdi|talos-virt-manager|local-path-storage|metallb-system|ingress-nginx|traefik|longhorn-system|kubelet-serving-cert-approver|rook-ceph|cert-manager|flux-system|cilium.*)$/.test(ns);

export function podMemory(p) {
  const sum = (p.spec.containers || []).reduce((a, c) => a + qty(c.resources?.requests?.memory), 0);
  return Math.max(sum, ...(p.spec.initContainers || []).map(c => qty(c.resources?.requests?.memory)));
}
const podCpu = p => (p.spec.containers || []).reduce((a, c) => a + qty(c.resources?.requests?.cpu), 0);
const active = p => !['Succeeded', 'Failed'].includes(p.status?.phase);

function podProblem(p) {
  for (const c of [...(p.status?.initContainerStatuses || []), ...(p.status?.containerStatuses || [])]) {
    const w = c.state?.waiting;
    if (w && !['PodInitializing', 'ContainerCreating'].includes(w.reason)) return { reason: w.reason, message: w.message };
  }
  const s = cond(p, 'PodScheduled');
  if (s?.status === 'False') return { reason: 'Unschedulable', message: s.message };
}

export function build(r) {
  const launcher = Object.fromEntries((r.podMetrics || []).map(m => [`${m.metadata.namespace}/${m.metadata.name}`, (m.containers || []).reduce((a, c) => ({ cpu: a.cpu + qty(c.usage?.cpu), mem: a.mem + qty(c.usage?.memory) }), { cpu: 0, mem: 0 })]));
  const pods = r.pods, metrics = Object.fromEntries((r.metrics || []).map(m => [m.metadata.name, m.usage]));
  const vmis = Object.fromEntries((r.vmis || []).map(v => [`${v.metadata.namespace}/${v.metadata.name}`, v]));
  const dvs = Object.fromEntries((r.dvs || []).map(d => [`${d.metadata.namespace}/${d.metadata.name}`, d]));
  const pvcs = Object.fromEntries(r.pvcs.map(p => [`${p.metadata.namespace}/${p.metadata.name}`, p]));

  const workloads = [['deployment', r.deployments], ['statefulset', r.statefulsets], ['daemonset', r.daemonsets]]
    .flatMap(([kind, items]) => items.map(o => ({ kind, o })));
  const byNs = Map.groupBy(pods, p => p.metadata.namespace);
  const owner = new Map();
  const apps = workloads.map(({ kind, o }) => {
    const { namespace: ns, name } = o.metadata;
    const mine = (byNs.get(ns) || []).filter(p => matches(o.spec.selector?.matchLabels, p.metadata.labels));
    mine.forEach(p => owner.set(p.metadata.uid, name));
    const want = kind === 'daemonset' ? o.status?.desiredNumberScheduled || 0 : o.spec.replicas ?? 1;
    const ready = (kind === 'daemonset' ? o.status?.numberReady : o.status?.readyReplicas) || 0;
    const containers = o.spec.template.spec.containers;
    return {
      kind, ns, name, system: isSystem(ns), want, ready, created: o.metadata.creationTimestamp,
      // running: Prüfsumme des Images, das wirklich läuft.
      images: containers.map(c => ({ container: c.name, image: c.image, running: mine.filter(active).flatMap(p => p.status?.containerStatuses || []).find(s => s.name === c.name)?.imageID?.split('@')[1] })),
      env: containers[0]?.env?.map(e => ({ name: e.name, value: e.value ?? '(aus Secret oder Feld)' })) || [],
      ports: containers.flatMap(c => (c.ports || []).map(p => p.containerPort)),
      problem: ready < want ? mine.map(podProblem).find(Boolean) : undefined,
      pods: mine.filter(active).map(p => ({
        name: p.metadata.name, node: p.spec.nodeName, phase: p.metadata.deletionTimestamp ? 'Terminating' : p.status?.phase, ip: p.status?.podIP,
        ready: yes(p, 'Ready'), restarts: (p.status?.containerStatuses || []).reduce((a, c) => a + c.restartCount, 0),
        containers: p.spec.containers.map(c => c.name), created: p.metadata.creationTimestamp,
      })),
    };
  });

  const nodes = r.nodes.map(n => {
    const mine = pods.filter(p => p.spec.nodeName === n.metadata.name && active(p));
    const u = metrics[n.metadata.name], blocks = new Map();
    for (const p of mine) {
      const ns = p.metadata.namespace, vmName = p.metadata.labels?.['kubevirt.io'] === 'virt-launcher' && (p.metadata.labels['vm.kubevirt.io/name'] || p.metadata.annotations?.['kubevirt.io/domain']);
      const b = vmName ? { type: 'vm', ns, name: vmName } : isSystem(ns) ? { type: 'system', ns: '', name: 'System' } : { type: 'app', ns, name: owner.get(p.metadata.uid) || p.metadata.name };
      const k = `${b.type}/${b.ns}/${b.name}`;
      if (!blocks.has(k)) blocks.set(k, { ...b, mem: 0 });
      blocks.get(k).mem += podMemory(p);
    }
    const labels = n.metadata.labels || {}, info = n.status.nodeInfo || {};
    return {
      name: n.metadata.name, ip: n.status.addresses?.find(a => a.type === 'InternalIP')?.address,
      controlPlane: 'node-role.kubernetes.io/control-plane' in labels,
      ready: yes(n, 'Ready'), cordoned: Boolean(n.spec.unschedulable),
      pressure: ['MemoryPressure', 'DiskPressure', 'PIDPressure'].filter(t => yes(n, t)),
      talos: /Talos \((v[^)]+)\)/.exec(info.osImage || '')?.[1], os: info.osImage, kubelet: info.kubeletVersion, kernel: info.kernelVersion, arch: info.architecture,
      cpu: { total: qty(n.status.capacity?.cpu), used: u ? qty(u.cpu) : mine.reduce((a, p) => a + podCpu(p), 0) },
      mem: { total: qty(n.status.allocatable?.memory || n.status.capacity?.memory), used: u ? qty(u.memory) : mine.reduce((a, p) => a + podMemory(p), 0) },
      measured: Boolean(u), pods: mine.length, kvm: qty(n.status.allocatable?.['devices.kubevirt.io/kvm']) > 0,
      boot: info.bootID, created: n.metadata.creationTimestamp,
      blocks: [...blocks.values()].sort((a, b) => 'vm app system'.indexOf(a.type) - 'vm app system'.indexOf(b.type) || b.mem - a.mem),
    };
  }).sort((a, b) => b.controlPlane - a.controlPlane || a.name.localeCompare(b.name));

  const vms = (r.vms || []).map(v => {
    const { namespace: ns, name } = v.metadata, i = vmis[`${ns}/${name}`], t = v.spec.template.spec, cpu = t.domain.cpu || {};
    const home = i && pods.find(p => p.metadata.namespace === ns && p.metadata.labels?.['kubevirt.io'] === 'virt-launcher' && p.metadata.labels['vm.kubevirt.io/name'] === name && p.spec.nodeName === i.status?.nodeName && active(p));
    const migration = (r.migrations || []).find(m => m.metadata.namespace === ns && m.spec.vmiName === name && !['Succeeded', 'Failed'].includes(m.status?.phase));
    return {
      ns, name, status: v.status?.printableStatus || 'Unknown', paused: i ? yes(i, 'Paused') : false, migrating: Boolean(migration),
      node: i?.status?.nodeName, ip: i?.status?.interfaces?.map(x => x.ipAddress).find(Boolean),
      os: i?.status?.guestOSInfo?.prettyName || v.metadata.annotations?.['talosvirtmanager.io/os'],
      agent: i ? yes(i, 'AgentConnected') : false,
      cores: (cpu.cores || 1) * (cpu.sockets || 1) * (cpu.threads || 1),
      memory: qty(t.domain.memory?.guest || t.domain.resources?.requests?.memory),
      use: home && launcher[`${ns}/${home.metadata.name}`],
      migratable: i ? yes(i, 'LiveMigratable') : false, migrateReason: i && cond(i, 'LiveMigratable')?.message,
      restartRequired: yes(v, 'RestartRequired') || Boolean(i && i.status?.phase === 'Running' && hasClip(v.spec.template.metadata?.annotations) !== hasClip(i.metadata.annotations)),
      clipboard: hasClip(v.spec.template.metadata?.annotations), clipboardActive: Boolean(i) && hasClip(i.metadata.annotations), message: [cond(v, 'Failure'), cond(v, 'Ready')].find(c => c?.message)?.message,
      created: v.metadata.creationTimestamp,
      disks: (t.volumes || []).filter(x => x.dataVolume || x.persistentVolumeClaim).map(x => {
        const claim = x.dataVolume?.name || x.persistentVolumeClaim.claimName, dv = dvs[`${ns}/${claim}`], pvc = pvcs[`${ns}/${claim}`];
        return { name: x.name, claim, ...((t.domain.devices?.disks || []).some(d => d.name === x.name && d.cdrom) && { iso: true }), size: qty(pvc?.status?.capacity?.storage || pvc?.spec.resources?.requests?.storage), phase: dv?.status?.phase, progress: /^[\d.]+%$/.test(dv?.status?.progress || '') ? parseFloat(dv.status.progress) : undefined };
      }),
      snapshots: (r.snapshots || []).filter(s => s.metadata.namespace === ns && s.spec.source.name === name)
        .map(s => ({ name: s.metadata.name, ready: Boolean(s.status?.readyToUse), error: s.status?.error?.message, created: s.metadata.creationTimestamp }))
        .sort((a, b) => b.created.localeCompare(a.created)),
      restoring: (r.restores || []).some(x => x.metadata.namespace === ns && x.spec.target.name === name && x.status?.complete !== true && !yes(x, 'Failure')),
      selector: t && v.spec.template.metadata?.labels?.['kubevirt.io/domain'] ? { 'kubevirt.io/domain': v.spec.template.metadata.labels['kubevirt.io/domain'] } : { 'vm.kubevirt.io/name': name },
    };
  });

  const usedBy = {};
  for (const p of pods.filter(active)) for (const v of p.spec.volumes || []) if (v.persistentVolumeClaim) (usedBy[`${p.metadata.namespace}/${v.persistentVolumeClaim.claimName}`] ||= new Set()).add(p.metadata.labels?.['vm.kubevirt.io/name'] || owner.get(p.metadata.uid) || p.metadata.name);
  for (const v of vms) for (const d of v.disks) (usedBy[`${v.ns}/${d.claim}`] ||= new Set()).add(v.name);
  const classes = r.classes.map(c => ({
    name: c.metadata.name, provisioner: c.provisioner, expandable: Boolean(c.allowVolumeExpansion),
    default: c.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true', forVms: c.metadata.annotations?.['storageclass.kubevirt.io/is-default-virt-class'] === 'true',
    ...(c.volumeBindingMode === 'WaitForFirstConsumer' && { late: true }),
    migratable: c.parameters?.migratable === 'true', managed: c.metadata.labels?.['app.kubernetes.io/managed-by'] === 'talosvirtmanager',
  }));
  const volumes = r.pvcs.map(p => ({
    ns: p.metadata.namespace, name: p.metadata.name, system: isSystem(p.metadata.namespace), phase: p.status?.phase, class: p.spec.storageClassName, pv: p.spec.volumeName,
    ...(/^prime-[0-9a-f-]{36}|-scratch$/.test(p.metadata.name) && { temporary: true }),
    size: qty(p.status?.capacity?.storage || p.spec.resources?.requests?.storage), shared: (p.spec.accessModes || []).includes('ReadWriteMany'),
    expandable: classes.find(c => c.name === p.spec.storageClassName)?.expandable || false,
    usedBy: [...(usedBy[`${p.metadata.namespace}/${p.metadata.name}`] || [])], created: p.metadata.creationTimestamp,
  }));
  const services = r.services.map(s => {
    const ns = s.metadata.namespace, sel = s.spec.selector;
    return {
      ns, name: s.metadata.name, system: isSystem(ns) || (ns === 'default' && ['kubernetes', 'talos'].includes(s.metadata.name)), type: s.spec.type, ip: s.spec.clusterIP,
      external: (s.status?.loadBalancer?.ingress || []).map(i => i.ip || i.hostname),
      ports: (s.spec.ports || []).map(p => ({ port: p.port, target: p.targetPort, node: p.nodePort, protocol: p.protocol })),
      targets: [...vms.filter(v => v.ns === ns && sel && Object.entries(sel).every(([k, x]) => v.selector[k] === x)).map(v => v.name),
        ...workloads.filter(w => w.o.metadata.namespace === ns && matches(sel, w.o.spec.template.metadata?.labels)).map(w => w.o.metadata.name)],
      created: s.metadata.creationTimestamp,
    };
  });
  const ingresses = r.ingresses.map(i => ({
    ns: i.metadata.namespace, name: i.metadata.name, class: i.spec.ingressClassName, tls: Boolean(i.spec.tls?.length),
    address: (i.status?.loadBalancer?.ingress || []).map(x => x.ip || x.hostname),
    rules: (i.spec.rules || []).flatMap(x => (x.http?.paths || []).map(p => ({ host: x.host || '*', path: p.path || '/', service: p.backend.service?.name, port: p.backend.service?.port?.number || p.backend.service?.port?.name }))),
    created: i.metadata.creationTimestamp,
  }));
  const events = r.events.filter(e => e.type === 'Warning').map(e => ({
    at: e.lastTimestamp || e.series?.lastObservedTime || e.eventTime || e.metadata.creationTimestamp, count: e.count || 1, reason: e.reason, message: e.message,
    ns: e.involvedObject.namespace, kind: e.involvedObject.kind, name: e.involvedObject.name,
  })).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);

  return {
    version: r.version?.gitVersion, nodes, vms, apps, volumes, classes, services, ingresses, events,
    ingressClasses: r.ingressClasses.map(c => c.metadata.name),
    namespaces: r.namespaces.filter(n => n.status?.phase === 'Active').map(n => n.metadata.name),
    setup: {
      kubevirt: r.vms !== null, cdi: r.dvs !== null, snapshots: r.snapshots !== null, snapshotClass: Boolean(r.snapshotClasses?.length),
      sidecar: (r.kubevirts || []).some(k => k.spec?.configuration?.developerConfiguration?.featureGates?.includes('Sidecar')),
      kvm: nodes.some(n => n.kvm), storage: classes.length > 0, defaultClass: classes.some(c => c.default), metrics: r.metrics !== null,
      talosApi: r.talosApi !== null, dhcp: r.daemonsets.some(d => d.metadata.namespace === 'kube-system' && d.metadata.name === 'kube-vip-dhcp'), longhorn: r.namespaces.some(n => n.metadata.name === 'longhorn-system'),
    },
  };
}

// Verlauf für die Graphen (Nodes und laufende VMs): die letzte Stunde, nur im Arbeitsspeicher.
const samples = [];
export function sample(s, t = Date.now()) {
  if (samples.length && t - samples.at(-1).t < 4500) return;
  samples.push({ t, nodes: Object.fromEntries(s.nodes.map(n => [n.name, [n.cpu.used, n.cpu.total, n.mem.used, n.mem.total]])),
    vms: Object.fromEntries((s.vms || []).filter(v => v.use).map(v => [`${v.ns}/${v.name}`, [v.use.cpu, v.cores, v.use.mem, v.memory]])) });
  while (samples.length && t - samples[0].t > 3600_000) samples.shift();
}
export const history = (since = 0) => samples.filter(x => x.t > since);
export const state = memo(load, 1500);
export const invalidate = () => state.forget();
const NODE_METRICS = '/apis/metrics.k8s.io/v1beta1/nodes', VM_METRICS = '/apis/metrics.k8s.io/v1beta1/pods?labelSelector=kubevirt.io%3Dvirt-launcher';
/** Nur die Messwerte für die Graphen. Ohne offene Seite wäre alles andere umsonst gelesen. */
const measure = memo(async () => {
  const metrics = await list(NODE_METRICS).catch(() => null);
  if (!metrics) return;
  const [podMetrics, nodes, pods, vms, vmis] = await Promise.all([list(VM_METRICS).catch(() => null), list(url('node')), list(`${url('pod')}?labelSelector=kubevirt.io%3Dvirt-launcher`), list(url('vm')), list(url('vmi'))]);
  const none = Object.fromEntries(['namespaces', 'pvcs', 'services', 'deployments', 'statefulsets', 'daemonsets', 'ingresses', 'classes', 'ingressClasses', 'events'].map(k => [k, []]));
  const out = build({ ...none, metrics, podMetrics, nodes, pods, vms, vmis });
  // Ohne Messwert stünde hier nur die Reservierung, und die ist ohne alle Pods falsch.
  sample({ ...out, nodes: out.nodes.filter(n => n.measured) });
}, 4000);
/** Sorgt dafür, dass der letzte Messpunkt nicht älter als maxAge ist. */
export async function fresh(maxAge) {
  if (!samples.length || Date.now() - samples.at(-1).t >= maxAge) await measure();
}
async function load() {
  const paths = {
    nodes: url('node'), pods: url('pod'), namespaces: url('namespace'), pvcs: url('volume'), services: url('service'),
    deployments: url('deployment'), statefulsets: url('statefulset'), daemonsets: url('daemonset'), ingresses: url('ingress'),
    classes: '/apis/storage.k8s.io/v1/storageclasses', ingressClasses: '/apis/networking.k8s.io/v1/ingressclasses',
    events: '/api/v1/events?fieldSelector=type%3DWarning&limit=500', vms: url('vm'), kubevirts: url('kubevirt'), vmis: url('vmi'), migrations: url('migration'), dvs: url('datavolume'),
    snapshots: url('snapshot'), restores: url('restore'), snapshotClasses: '/apis/snapshot.storage.k8s.io/v1/volumesnapshotclasses',
    talosApi: url('talosaccess'),
  };
  const keys = Object.keys(paths);
  const [version, metrics, podMetrics, ...rest] = await Promise.all([
    get('/version'), list(NODE_METRICS).catch(() => null), list(VM_METRICS).catch(() => null), ...keys.map(k => list(paths[k])),
  ]);
  const out = build({ version, metrics, podMetrics, ...Object.fromEntries(keys.map((k, i) => [k, rest[i]])) });
  sample(out);
  return out;
}
