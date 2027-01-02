// Ermittelt die neueste Datei eines Systems beim Hersteller.
import { KubeError } from './k8s.js';
import { SYSTEMS, ISOS } from '../web/js/catalog.js';

const version = s => s.replace(/x86_64|amd64/g, '').split(/\D+/).filter(Boolean).map(Number);
const highest = list => list.sort((a, b) => { const x = version(a), y = version(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; })[0];
const fromList = (text, re) => highest([...text.matchAll(re)].map(m => m[0]));
// Prüfsummen-Liste: neueste passende Datei neben der Liste.
const sums = (base, re) => [`${base}SHA256SUMS`, text => { const f = fromList(text, re); return f && base + f; }];
const folder = (base, re, file) => [base, text => { const v = highest([...text.matchAll(re)].map(m => m[1])); return v && `${base}${v}/${file(v)}`; }];
// Microsoft: deutschen Link von der Seite des Evaluation Center lesen, sonst die bekannte Weiterleitung.
const microsoft = (page, known) => [`https://www.microsoft.com/en-us/evalcenter/download-${page}`, html => {
  const a = [...html.matchAll(/<a\b[^>]*>/gi)].map(m => m[0]).find(t => /ISO 64-bit \(de-DE\)/i.test(t));
  const href = a && /href="(https:\/\/go\.microsoft\.com\/fwlink\/[^"]+)"/i.exec(a)?.[1];
  return href?.replaceAll('&amp;', '&');
}, known];
const ms = q => `https://go.microsoft.com/fwlink/?${q}&clcid=0x409&culture=en-us&country=us`;

/** Je Quelle: Verzeichnis oder Liste lesen und daraus die Adresse bilden. */
export const SOURCES = {
  fedora: ['https://fedoraproject.org/releases.json', text => highest(JSON.parse(text).filter(r => r.arch === 'x86_64' && /^\d+$/.test(r.version) && /^https:\/\/download\.fedoraproject\.org\/.*\/Fedora-Cloud-Base-Generic-[\w.-]+\.qcow2$/.test(r.link)).map(r => r.link))],
  fedoraIso: ['https://fedoraproject.org/releases.json', text => highest(JSON.parse(text).filter(r => r.arch === 'x86_64' && /^\d+$/.test(r.version) && /^https:\/\/download\.fedoraproject\.org\/.*\/Fedora-Workstation-Live-[\w.-]+\.iso$/.test(r.link)).map(r => r.link))],
  ubuntu: sums('https://releases.ubuntu.com/resolute/', /ubuntu-26\.04(\.\d+)?-desktop-amd64\.iso/g),
  ubuntuServer: sums('https://releases.ubuntu.com/resolute/', /ubuntu-26\.04(\.\d+)?-live-server-amd64\.iso/g),
  ubuntu2404: sums('https://releases.ubuntu.com/noble/', /ubuntu-24\.04(\.\d+)?-desktop-amd64\.iso/g),
  debian: sums('https://cdimage.debian.org/debian-cd/current/amd64/iso-cd/', /(?<=\s)debian-\d+\.\d+\.\d+-amd64-netinst\.iso/g),
  kali: sums('https://cdimage.kali.org/current/', /kali-linux-\d{4}\.\d+[a-z]?-installer-amd64\.iso/g),
  cachyos: folder('https://mirror.cachyos.org/ISO/desktop/', /href="(?:[^"]*\/)?(\d{6})\/"/g, v => `cachyos-desktop-linux-${v}.iso`),
  mint: folder('https://mirrors.edge.kernel.org/linuxmint/stable/', /href="(\d+(?:\.\d+)?)\/"/g, v => `linuxmint-${v}-cinnamon-64bit.iso`),
  freebsd: folder('https://download.freebsd.org/releases/amd64/amd64/ISO-IMAGES/', /href="(\d+\.\d+)\/"/g, v => `FreeBSD-${v}-RELEASE-amd64-disc1.iso`),
  win2025: microsoft('windows-server-2025', ms('linkid=2345827')),
  win2022: microsoft('windows-server-2022', 'https://go.microsoft.com/fwlink/p/?LinkID=2195280&clcid=0x407&culture=de-de&country=DE'),
  win11: microsoft('windows-11-enterprise', ms('LinkId=2382603')),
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
  const [list, pick, known] = SOURCES[e.resolve];
  let url;
  try { const r = await fetch(list, { signal: AbortSignal.timeout(20_000) }); if (r.ok) url = pick(await r.text()); } catch { /* unten */ }
  if (!url && known) return known; // nicht merken, beim nächsten Mal wieder nachsehen
  if (!url) throw new KubeError(502, `Die neueste Version von „${e.label}“ lässt sich gerade nicht ermitteln. Versuche es später oder gib die Adresse selbst an.`);
  cache.set(id, { url, at: Date.now() });
  return url;
}
