// Bausteine: sicheres HTML, Dialoge, Meldungen, Formate.
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v === null || v === undefined ? '' : esc(v);
/** Vorlage, die jeden eingesetzten Wert maskiert. Nur Ergebnisse von h selbst bleiben HTML. */
export const h = (s, ...v) => new Raw(s.reduce((a, t, i) => a + part(v[i - 1]) + t));
export const $ = id => document.getElementById(id);
export const put = (el, x) => { el.innerHTML = part(x); };

const P = {
  external: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  home: '<rect x="3" y="4" width="18" height="6"/><rect x="3" y="14" width="8" height="6"/><rect x="15" y="14" width="6" height="6"/>',
  vm: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/>', app: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  node: '<rect x="3" y="4" width="18" height="7" rx="1"/><rect x="3" y="13" width="18" height="7" rx="1"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  drive: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h6M17 14h.01"/>', disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  net: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5V12M5 16.5V12h14v4.5"/>',
  setup: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  out: '<path d="M14 4H5v16h9M10 12h11M17 8l4 4-4 4"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  clip: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M9 11h6M9 15h4"/>', cam: '<path d="M4 8h4l1.5-3h5L16 8h4v11H4z"/><circle cx="12" cy="13" r="3.2"/>', keys: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7.5 14h9"/>', paste: '<path d="M5 5h14M12 5v14M9 19h6"/>',
  safe: '<path d="M12 3 5 5.8v5.7c0 4.3 2.9 7.6 7 9.5 4.1-1.9 7-5.2 7-9.5V5.8z"/><path d="M12 15.5v-6M9.3 12 12 9.3l2.7 2.7"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20.500h4"/>', tasks: '<path d="M4 6l1.500 1.500L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M12 6.500h8M12 12.500h8M12 18.500h8"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>', moon: '<path d="M19.500 14.500A8 8 0 1 1 9.500 4.500a6.500 6.500 0 0 0 10 10z"/>', user: '<circle cx="12" cy="8" r="3.800"/><path d="M4.500 20c.8-3.700 3.800-5.500 7.500-5.500s6.700 1.800 7.500 5.500"/>', chipset: '<rect x="7" y="7" width="10" height="10" rx="1.500"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>', ram: '<rect x="3" y="7" width="18" height="9" rx="1"/><path d="M7 10v3M11 10v3M15 10v3M6 19v-3M12 19v-3M18 19v-3"/>',
  back: '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.8"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', fit: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M8 12h8M10 9.5 7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/>', win: '<path d="M10 5H4v15h15v-6M14 4h6v6M20 4l-9 9"/>', min: '<path d="m6 10 6 6 6-6"/>', split: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M12 5v14"/>', search: '<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>', text: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>', stop: '<path d="M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0"/>', again: '<path d="M20 11a8 8 0 1 0-2.3 6M20 5v6h-6"/>', pause: '<path d="M8 5v14M16 5v14"/>',
};
// Logos aus der Bibliothek Simple Icons. Was dort fehlt (etwa Windows), zeigt ein Kürzel.
const noLogo = new Set();
if (globalThis.document) document.addEventListener('error', e => { const i = e.target; if (i.dataset?.logo) { noLogo.add(i.dataset.logo); i.remove(); } }, true);
const logo = file => noLogo.has(file) ? '' : `<img data-logo="${file}" src="${file === 'windows11' ? 'logos' : 'vendor/logos'}/${file}.svg" alt="">`;
const OS = [[/cachyos/i, 'Ca', '#0a7d6c', 'cachyos'], [/linux mint/i, 'Mi', '#3f7d2a', 'linuxmint'], [/opensuse/i, 'Su', '#3c7a10', 'opensuse'], [/kali/i, 'Ka', '#27507f', 'kalilinux'], [/freebsd/i, 'Bs', '#a01d21', 'freebsd'], [/paperless.?ai/i, 'PA', '#2f6d4a', ''], [/paperless/i, 'Pl', '#17541f', 'paperlessngx'], [/stirling/i, 'SP', '#a33b2b', ''], [/wiki\.?js/i, 'Wj', '#1769aa', 'wikidotjs'], [/trilium/i, 'Tr', '#3b5b78', 'trilium'], [/mealie/i, 'Me', '#b7641c', 'mealie'], [/actual/i, 'Ac', '#5a3fb0', 'actualbudget'], [/plex/i, 'Px', '#a06c00', 'plex'], [/emby/i, 'Em', '#2e7d32', 'emby'], [/photoprism/i, 'Pp', '#5b4a9e', ''], [/navidrome/i, 'Nd', '#1f5fa8', ''], [/audiobookshelf/i, 'Ab', '#6d4c33', 'audiobookshelf'], [/calibre/i, 'Cw', '#45624a', 'calibreweb'], [/tautulli/i, 'Ta', '#8a5a00', ''], [/seerr/i, 'Se', '#5146a8', ''], [/sonarr/i, 'So', '#1d6f99', 'sonarr'], [/radarr/i, 'Ra', '#8a6d00', 'radarr'], [/lidarr/i, 'Li', '#1f7a55', ''], [/prowlarr/i, 'Pr', '#a14a00', ''], [/bazarr/i, 'Bz', '#6a3f8f', ''], [/qbittorrent/i, 'Qb', '#2f67ba', 'qbittorrent'], [/sabnzbd/i, 'Sb', '#8a6400', ''], [/syncthing/i, 'St', '#0877a8', 'syncthing'], [/file.?browser/i, 'Fb', '#1c63b0', ''], [/freshrss/i, 'Fr', '#0a5f99', 'freshrss'], [/prometheus/i, 'Pm', '#b03a20', 'prometheus'], [/influx/i, 'In', '#262262', 'influxdb'], [/adguard/i, 'Ag', '#2f7d46', 'adguard'], [/proxy.?manager/i, 'Pm', '#a8481e', 'nginxproxymanager'], [/unifi/i, 'Un', '#0559c9', 'ubiquiti'], [/node.?red/i, 'Nr', '#8f0000', 'nodered'], [/mosquitto/i, 'Mq', '#3c5280', 'eclipsemosquitto'], [/n8n/i, 'n8', '#b83a5c', 'n8n'], [/open.?webui/i, 'Ow', '#333a45', ''], [/ollama/i, 'Ol', '#2b2b2b', 'ollama'], [/code.?server/i, 'Cs', '#0065a9', 'coder'], [/mongo/i, 'Mo', '#1a6b3c', 'mongodb'], [/redis/i, 'Rd', '#a52a20', 'redis'], [/ubuntu/i, 'Ub', '#c2491d', 'ubuntu'], [/debian/i, 'Db', '#a8155a', 'debian'], [/alma/i, 'Am', '#1d5fa8', 'almalinux'], [/rocky/i, 'Ro', '#12785a', 'rockylinux'], [/fedora/i, 'Fe', '#2b4fa0', 'fedora'], [/arch/i, 'Ar', '#14739c', 'archlinux'], [/alpine/i, 'Ap', '#0e4f7a', 'alpinelinux'], [/windows/i, 'Wi', '#0067b8', 'windows11'], [/home assistant/i, 'HA', '#0b7f99', 'homeassistant'], [/nginx/i, 'Ng', '#00803a', 'nginx'], [/nextcloud/i, 'Nc', '#0072b0', 'nextcloud'], [/vaultwarden/i, 'Vw', '#3b3f63', 'vaultwarden'], [/uptime.?kuma/i, 'Uk', '#1f8f55', 'uptimekuma'], [/grafana/i, 'Gr', '#c25a10', 'grafana'], [/jellyfin/i, 'Jf', '#6c4bb6', 'jellyfin'], [/gitea/i, 'Gt', '#4c7a2a', 'gitea'], [/postgres/i, 'Pg', '#336791', 'postgresql'], [/mariadb/i, 'Ma', '#003545', 'mariadb']];
export const osBadge = os => { const [, short, color, file] = OS.find(([re]) => re.test(os || '')) || [0, 'VM', '#59628a', '']; return new Raw(`<span class="os" style="--os:${color}" role="img" aria-label="${short === 'VM' ? 'Unbekanntes System' : 'Systemzeichen ' + short}">${short}${file && logo(file)}</span>`); };
export const hasBadge = name => OS.some(([re]) => re.test(name || ''));
export const icon = n => new Raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`);

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
export const num = n => nf.format(n);
export function bytes(b) { const g = b / 2 ** 30; return g >= 1000 ? `${num(g / 1024)} TB` : g >= 1 || !b ? `${num(g)} GB` : `${num(Math.round(b / 2 ** 20))} MB`; }
/** Laufwerksgrößen wie auf dem Etikett: 1 TB = 1000 GB. */
export function label(b) { const g = b / 1e9; return g >= 1000 ? `${num(g / 1000)} TB` : `${Math.round(g)} GB`; }
export function ago(t) {
  const s = (Date.now() - new Date(t)) / 1000, r = new Intl.RelativeTimeFormat('de', { numeric: 'auto' });
  return !(s >= 0 || s < 0) ? '' : s < 60 ? 'gerade eben' : s < 3600 ? r.format(-Math.round(s / 60), 'minute') : s < 86400 ? r.format(-Math.round(s / 3600), 'hour') : r.format(-Math.round(s / 86400), 'day');
}
const dtf = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
export const moment = t => { const d = new Date(t); return Number.isNaN(d.getTime()) ? '' : `${dtf.format(d)} Uhr`; };
export const status = ([cls, text]) => h`<span class="status ${cls}">${text}</span>`;

export function toast(text, bad) {
  const t = document.createElement('div'); t.className = `toast${bad ? ' bad' : ''}`; t.textContent = text;
  // Meldungen müssen auch über offenen Dialogen liegen.
  const box = $('toasts'); box.append(t);
  if (box.showPopover) { box.popover = 'manual'; if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); }
  setTimeout(() => t.remove(), bad ? 9000 : 4000);
}

for (const id of ['form', 'panel']) $(id).addEventListener('click', e => { if (e.target === $(id) && (id === 'panel' || !$(id).querySelector('form.keep'))) $(id).close(); });

export function values(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else o[el.name] = el.value.trim();
  }
  return o;
}
/** Dialog mit Formular. onSubmit wirft bei Fehlern, dann bleibt der Dialog mit allen Eingaben offen. */
export function form({ title, body, submit, danger, wide, onSubmit, onOpen }) {
  const d = $('form'); d.className = wide ? 'wide' : '';
  put(d, h`<div class="dh"><div><h2 id="ft">${title}</h2></div><button class="btn icon" data-close aria-label="Schließen">${icon('x')}</button></div>
    <div class="db"><form class="${submit ? 'keep' : ''}" novalidate>${body}<p class="err" role="alert" hidden></p>
    <div class="foot"><button type="button" class="btn" data-close>${submit ? 'Abbrechen' : 'Schließen'}</button>${submit && h`<button class="btn ${danger ? 'bad' : 'main'}">${submit}</button>`}</div></form></div>`);
  d.setAttribute('aria-labelledby', 'ft');
  const f = d.querySelector('form'), err = f.querySelector('.err'), go = f.querySelector('.foot .btn:last-child');
  d.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => d.close(); });
  f.onsubmit = async e => {
    e.preventDefault(); if (!submit) return;
    err.hidden = true; go.disabled = true;
    try { if (await onSubmit(values(f), f) !== false) d.close(); } catch (x) { err.textContent = x.message; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); } finally { go.disabled = false; }
  };
  if (!d.open) d.showModal();
  onOpen?.(f); (f.querySelector('[autofocus]') || f.querySelector('input:not([type=radio]),select,textarea,.foot .btn'))?.focus();
}
export const field = (label, name, attrs = {}, hint) => {
  const { type = 'text', value = '', options, rows, ...rest } = attrs;
  const a = Object.entries(rest).map(([k, v]) => v === true ? new Raw(` ${k}`) : v === false || v === undefined ? '' : h` ${k}="${v}"`);
  const control = options ? h`<select name="${name}" id="f-${name}"${a}>${options.map(([v, t]) => h`<option value="${v}"${String(v) === String(value) ? new Raw(' selected') : ''}>${t}</option>`)}</select>`
    : rows ? h`<textarea name="${name}" id="f-${name}" rows="${rows}"${a}>${value}</textarea>` : h`<input name="${name}" id="f-${name}" type="${type}" value="${value}"${a}>`;
  return h`<label class="field"><span>${label}</span>${control}${hint && h`<small>${hint}</small>`}</label>`;
};
export const check = (label, name, on, hint) => h`<label class="check"><input type="checkbox" name="${name}" id="f-${name}"${on ? new Raw(' checked') : ''}><span>${label}${hint && h`<small>${hint}</small>`}</span></label>`;
export const picks = (name, items, value) => h`<div class="picks">${items.map(([v, t, s]) => h`<label><input type="radio" name="${name}" value="${v}"${v === value ? new Raw(' checked') : ''}><b>${t}</b><small>${s}</small></label>`)}</div>`;

export const confirm = (title, text, submit, onSubmit, { typed, extra } = {}) => form({
  title, submit, danger: true, body: h`<p>${text}</p>${extra}${typed && field(h`Zur Sicherheit „${typed}“ eintippen`, 'typed', { autocomplete: 'off', autofocus: true })}`,
  onSubmit: v => { if (typed && v.typed !== typed) throw new Error('Der Name stimmt nicht überein.'); return onSubmit(v); },
});
export async function showText(title, load) {
  form({ title, wide: true, body: h`<pre class="out" tabindex="0">Wird geladen …</pre>` });
  const out = $('form').querySelector('.out');
  try { out.textContent = await load() || 'Keine Ausgabe.'; out.scrollTop = title.startsWith('Protokoll') ? out.scrollHeight : 0; } catch (e) { out.textContent = e.message; }
}
