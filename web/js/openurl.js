/** Die Adresse, unter der man die Weboberfläche einer App im Browser öffnet. */
// Datenbanken, Nachrichtendienste und SSH haben keine Weboberfläche.
const NO_WEB = [22, 1883, 3306, 5432, 6379, 27017];
const TLS = [443, 8443, 9443];
const PATHS = { 32400: '/web' };
const webPorts = s => s.ports.filter(p => p.protocol !== 'UDP' && !NO_WEB.includes(p.port));
const own = (services, a) => services.filter(s => s.ns === a.ns && s.targets.includes(a.name) && webPorts(s).length);

export const hasWeb = a => !a.ports.length || a.ports.some(p => !NO_WEB.includes(p));

export function openUrl(a, { services, ingresses, nodes }) {
  const svc = own(services, a), names = svc.map(s => s.name);
  // Ein Name (Ingress) geht vor einer Adresse mit Port.
  for (const i of ingresses.filter(i => i.ns === a.ns)) {
    const r = i.rules.find(r => names.includes(r.service)), host = r && (r.host === '*' ? i.address[0] : r.host);
    if (host) return `${i.tls ? 'https' : 'http'}://${host}${r.path}`;
  }
  // code-server aus dem Katalog spricht auf 8443 unverschlüsselt.
  const plain = a.images.some(i => /code-server/.test(i.image));
  const url = (host, port, inner) => `${TLS.includes(inner) && !plain ? 'https' : 'http'}://${host.includes(':') ? `[${host}]` : host}:${port}${PATHS[inner] || ''}`;
  for (const s of svc) if (s.type === 'LoadBalancer' && s.external[0]) return url(s.external[0], webPorts(s)[0].port, webPorts(s)[0].port);
  const node = nodes.find(n => n.ready)?.ip;
  for (const s of svc) { const p = webPorts(s).find(p => p.node); if (node && p) return url(node, p.node, p.port); }
}
