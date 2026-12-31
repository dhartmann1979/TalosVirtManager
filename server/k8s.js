// Schlanker Client für die Kubernetes-API. Ohne Bibliothek, damit das Image klein und prüfbar bleibt.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

const SA = '/var/run/secrets/kubernetes.io/serviceaccount';

export class KubeError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const server = new URL(process.env.KUBE_SERVER ||
  `https://${host(process.env.KUBERNETES_SERVICE_HOST || 'kubernetes.default.svc')}:${process.env.KUBERNETES_SERVICE_PORT || 443}`);
function host(h) { return h.includes(':') ? `[${h}]` : h; }

const read = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return undefined; } };
const ca = read(process.env.KUBE_CA_FILE || `${SA}/ca.crt`);
export const ownNamespace = process.env.POD_NAMESPACE || read(`${SA}/namespace`) || 'talos-virt-manager';

// Das ServiceAccount-Token wird von Kubernetes regelmäßig erneuert, daher nicht dauerhaft merken.
let token, tokenAt = 0;
function auth() {
  if (process.env.KUBE_TOKEN) return process.env.KUBE_TOKEN;
  if (Date.now() - tokenAt > 30_000) { token = read(`${SA}/token`); tokenAt = Date.now(); }
  return token;
}

const lib = server.protocol === 'http:' ? http : https;
const agent = new lib.Agent({ keepAlive: true, maxSockets: 40, ...(ca && { ca }) });

export function options(method, path, headers = {}) {
  return {
    method, path, host: server.hostname.replace(/^\[|\]$/g, ''), port: server.port || (lib === https ? 443 : 80), agent,
    // KubeVirt nennt für Konsole, Start, Stopp und Co. kein Antwortformat und lehnt alles außer */* mit 406 ab.
    headers: { authorization: `Bearer ${auth()}`, accept: path.startsWith('/apis/subresources.kubevirt.io/') ? '*/*' : 'application/json', ...headers },
  };
}
export const rawRequest = opts => lib.request(opts);

export function kube(method, path, body, { type = 'application/json', text = false, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = lib.request(options(method, path, {
      ...((text || binary) && { accept: '*/*' }),
      ...(data && { 'content-type': type, 'content-length': data.length }),
    }), res => {
      const parts = [];
      res.on('data', d => parts.push(d));
      res.on('error', reject);
      res.on('end', () => {
        const raw = Buffer.concat(parts), out = binary && res.statusCode < 400 ? '' : raw.toString('utf8');
        if (res.statusCode >= 400) {
          let msg = out;
          try { msg = JSON.parse(out).message || out; } catch { /* Klartext-Fehler */ }
          return reject(new KubeError(res.statusCode, msg.trim().slice(0, 1000) || `HTTP ${res.statusCode}`));
        }
        if (binary) return resolve(raw);
        if (text) return resolve(out);
        try { resolve(out ? JSON.parse(out) : {}); } catch { resolve({}); }
      });
    });
    req.setTimeout(30_000, () => req.destroy(new KubeError(504, 'Die Kubernetes-API antwortet nicht.')));
    req.on('error', e => reject(e instanceof KubeError ? e : new KubeError(502, `Kubernetes-API nicht erreichbar: ${e.message}`)));
    req.end(data);
  });
}

export async function get(path, tries = 3) {
  // 429 heißt „gleich noch einmal“, etwa kurz nachdem eine Erweiterung installiert wurde.
  try { return await kube('GET', path); } catch (e) {
    if (e.status !== 429 || tries <= 1) throw e;
    await new Promise(r => setTimeout(r, 1000));
    return get(path, tries - 1);
  }
}
export const post = (path, body) => kube('POST', path, body);
export const put = (path, body = {}) => kube('PUT', path, body);
export const merge = (path, body) => kube('PATCH', path, body, { type: 'application/merge-patch+json' });
export const del = (path, body) => kube('DELETE', path, body);

/** Liste laden; fehlt die Erweiterung im Cluster (404), kommt null zurück. */
export async function list(path) {
  try { return (await get(path)).items || []; } catch (e) { if (e.status === 404) return null; throw e; }
}

const APIS = {
  node: ['api/v1', 'nodes'], namespace: ['api/v1', 'namespaces'],
  pod: ['api/v1', 'pods', 1], volume: ['api/v1', 'persistentvolumeclaims', 1],
  service: ['api/v1', 'services', 1], configmap: ['api/v1', 'configmaps', 1], kubevirt: ['apis/kubevirt.io/v1', 'kubevirts', 1], secret: ['api/v1', 'secrets', 1],
  deployment: ['apis/apps/v1', 'deployments', 1], statefulset: ['apis/apps/v1', 'statefulsets', 1],
  daemonset: ['apis/apps/v1', 'daemonsets', 1], ingress: ['apis/networking.k8s.io/v1', 'ingresses', 1],
  vm: ['apis/kubevirt.io/v1', 'virtualmachines', 1], vmi: ['apis/kubevirt.io/v1', 'virtualmachineinstances', 1],
  migration: ['apis/kubevirt.io/v1', 'virtualmachineinstancemigrations', 1],
  datavolume: ['apis/cdi.kubevirt.io/v1beta1', 'datavolumes', 1],
  snapshot: ['apis/snapshot.kubevirt.io/v1beta1', 'virtualmachinesnapshots', 1],
  restore: ['apis/snapshot.kubevirt.io/v1beta1', 'virtualmachinerestores', 1],
  talosaccess: ['apis/talos.dev/v1alpha1', 'serviceaccounts', 1],
};
/** Pfad einer Ressource. Alle Bestandteile werden kodiert. */
export function url(kind, ns, name, sub) {
  const [base, plural, namespaced] = APIS[kind];
  const e = encodeURIComponent;
  return `/${base}` + (namespaced && ns ? `/namespaces/${e(ns)}` : '') + `/${plural}` + (name ? `/${e(name)}` : '') + (sub ? `/${sub}` : '');
}
export const virtSub = (res, ns, name, action) =>
  `/apis/subresources.kubevirt.io/v1/namespaces/${encodeURIComponent(ns)}/${res}/${encodeURIComponent(name)}/${action}`;
