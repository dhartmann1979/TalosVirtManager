// Ermittelt die neueste Datei eines Systems beim Hersteller.
import { KubeError } from './k8s.js';
import { SYSTEMS, ISOS } from '../web/js/catalog.js';

const version = s => s.replace(/x86_64|amd64/g, '').split(/\D+/).filter(Boolean).map(Number);
const highest = list => list.sort((a, b) => { const x = version(a), y = version(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; })[0];
const fromList = (text, re) => highest([...text.matchAll(re)].map(m => m[0]));

/** Je Quelle: Verzeichnis oder Liste lesen und daraus die Adresse bilden. */
export const SOURCES = {
  fedora: ['https://fedoraproject.org/releases.json', text => highest(JSON.parse(text).filter(r => r.arch === 'x86_64' && /^\d+$/.test(r.version) && /^https:\/\/download\.fedoraproject\.org\/.*\/Fedora-Cloud-Base-Generic-[\w.-]+\.qcow2$/.test(r.link)).map(r => r.link))],
  ubuntu: ['https://releases.ubuntu.com/resolute/SHA256SUMS', text => { const f = fromList(text, /ubuntu-26\.04(\.\d+)?-desktop-amd64\.iso/g); return f && `https://releases.ubuntu.com/resolute/${f}`; }],
  debian: ['https://cdimage.debian.org/debian-cd/current/amd64/iso-cd/SHA256SUMS', text => { const f = fromList(text, /(?<=\s)debian-\d+\.\d+\.\d+-amd64-netinst\.iso/g); return f && `https://cdimage.debian.org/debian-cd/current/amd64/iso-cd/${f}`; }],
  alpine: ['https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/x86_64/latest-releases.yaml', text => { const f = fromList(text, /alpine-virt-\d+\.\d+\.\d+-x86_64\.iso/g); return f && `https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/x86_64/${f}`; }],
};

const cache = new Map();
/** Adresse zu einem Katalogeintrag; 12 Stunden gemerkt. */
export async function address(id) {
  const e = Object.hasOwn(SYSTEMS, id) ? SYSTEMS[id] : Object.hasOwn(ISOS, id) ? ISOS[id] : null;
  if (!e) return null;
  if (e.url) return e.url;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 12 * 3600_000) return hit.url;
  const [list, pick] = SOURCES[e.resolve];
  let url;
  try { const r = await fetch(list, { signal: AbortSignal.timeout(20_000) }); if (r.ok) url = pick(await r.text()); } catch { /* unten */ }
  if (!url) throw new KubeError(502, `Die neueste Version von „${e.label}“ lässt sich gerade nicht ermitteln. Versuche es später oder gib die Adresse selbst an.`);
  cache.set(id, { url, at: Date.now() });
  return url;
}
