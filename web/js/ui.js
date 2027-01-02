// Bausteine: sicheres HTML, Dialoge, Meldungen, Formate.
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v === null || v === undefined ? '' : esc(v);
/** Vorlage, die jeden eingesetzten Wert maskiert. Nur Ergebnisse von h selbst bleiben HTML. */
export const h = (s, ...v) => new Raw(s.reduce((a, t, i) => a + part(v[i - 1]) + t));
export const $ = id => document.getElementById(id);
export const put = (el, x) => { el.innerHTML = part(x); };

// Das kantige Icon-Set von Tafkardarso: Striche auf einem 24er-Raster und je eine halb durchsichtige Fläche.
export const ICONS = {
  help: ['M8 3h8l5 5v8l-5 5H8l-5-5V8z M9.500 9.500L11 8h2l1.500 1.500v1L12 12.500V14 M12 16v1.500', 'M8 3h8l5 5v8l-5 5H8l-5-5V8z'],
  external: ['M14 4h6v6 M20 4l-9 9 M19 14v4l-2 2H4V7l2-2h5', 'M4 7l2-2h5v8l3 1.500V20H4z'],
  trash: ['M4 6.500h16 M9 6.500v-3h6v3 M6 6.500l1 14.500h10l1-14.500 M10 10.500V17 M14 10.500V17', 'M6 6.500l1 14.500h10l1-14.500z'],
  more: ['M4 11h2v2H4z M11 11h2v2h-2z M18 11h2v2h-2z', 'M4 11h2v2H4z M11 11h2v2h-2z M18 11h2v2h-2z'],
  home: ['M3 11.500L12 3.500l9 8 M5.500 10v10.500h13V10 M10 20.500v-6l1.500-1.500h1l1.500 1.500v6', 'M5.500 10L12 4.500l6.500 5.500v10.500H14v-6L12.500 13h-1L10 14.500v6H5.500z'],
  vm: ['M3 4.500h18v10l-2 2H3z M12 16.500v4 M7.500 20.500h9', 'M3 4.500h18v10l-2 2H3z'],
  app: ['M12 3l8 4.500v9L12 21l-8-4.500v-9z M4 7.500l8 4.500 8-4.500 M12 12v9', 'M12 12l8-4.500v9L12 21z'],
  node: ['M3 4h18v5l-2 2H3z M3 13h18v5l-2 2H3z M6 7.500h3 M6 16.500h3', 'M3 4h18v5l-2 2H3z'],
  drive: ['M4 6h17v10l-2 2H3V7z M7 14h6 M16 14h2', 'M4 6h17v10l-2 2H3V7z'],
  disk: ['M7 3.500h10l3 2.500-3 2.500H7L4 6z M4 6v12l3 2.500h10l3-2.500V6 M4 12l3 2.500h10l3-2.500', 'M7 3.500h10l3 2.500-3 2.500H7L4 6z'],
  net: ['M9.500 3h5v5h-5z M2.500 16h5v5h-5z M16.500 16h5v5h-5z M12 8v4 M5 16v-4h14v4', 'M9.500 3h5v5h-5z M2.500 16h5v5h-5z M16.500 16h5v5h-5z'],
  setup: ['M3 7h8 M16 7h5 M3 17h4 M12 17h9 M11 4h5v6h-5z M7 14h5v6H7z', 'M11 4h5v6h-5z M7 14h5v6H7z'],
  out: ['M14 4H5v16h9 M10 12h11 M17 8l4 4-4 4', 'M5 4h5v16H5z'],
  plus: ['M12 5v14 M5 12h14', ''],
  x: ['M6 6l12 12 M18 6L6 18', ''],
  clip: ['M8.500 4.500H5v14l2 2.500h12V4.500h-3.500 M9 3h6v3.500H9z M9 11.500h6 M9 15.500h4', 'M9 3h6v3.500H9z'],
  cam: ['M4 8h4l1.500-3h5L16 8h4v9l-2 2H4z M10 10.500h4l1.500 1.500v2.500L14 16h-4l-1.500-1.500V12z', 'M10 10.500h4l1.500 1.500v2.500L14 16h-4l-1.500-1.500V12z'],
  keys: ['M4 6h17v10l-2 2H3V7z M6 10h2 M10 10h2 M14 10h2 M17.500 10h1.500 M7 14h9', 'M4 6h17v10l-2 2H3V7z'],
  paste: ['M5 5h14 M12 5v14 M9 19h6', ''],
  safe: ['M12 3L5 6v7l3 5 4 3 4-3 3-5V6z M12 15.500v-6 M9.500 12L12 9.500l2.500 2.500', 'M12 3L5 6v7l3 5 4 3 4-3 3-5V6z'],
  bell: ['M6 17v-7l3.500-5.500h5L18 10v7l2 2.500H4z M10 21.500h4', 'M6 17v-7l3.500-5.500h5L18 10v7z'],
  tasks: ['M4 6l1.500 1.500L8.500 4.500 M4 12l1.500 1.500 3-3 M4 18l1.500 1.500 3-3 M12 6.500h8 M12 12.500h8 M12 18.500h8', ''],
  sun: ['M10 8h4l2 2v4l-2 2h-4l-2-2v-4z M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.500 5.500L7 7 M17 17l1.500 1.500 M18.500 5.500L17 7 M7 17l-1.500 1.500', 'M10 8h4l2 2v4l-2 2h-4l-2-2v-4z'],
  moon: ['M10 3L5 7.500v8l5 5h6l5-4-7-2-4-5.500z', 'M10 3L5 7.500v8l5 5h6l5-4-7-2-4-5.500z'],
  user: ['M10 4h4l2 2v4l-2 2h-4l-2-2V6z M4.500 20v-2l3-3h9l3 3v2', 'M10 4h4l2 2v4l-2 2h-4l-2-2V6z'],
  chipset: ['M7 7h10v8l-2 2H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4', 'M7 7h10v8l-2 2H7z'],
  ram: ['M3 7h18v7l-2 2H3z M7 10v3 M11 10v3 M15 10v3 M6 19v-3 M12 19v-3 M18 19v-3', 'M3 7h18v7l-2 2H3z'],
  back: ['M4 11l3-5.500h9l4 6.500-3.500 7h-8L6 16 M4 4v7h6.500 M12 8.500V13l3 1.500', ''],
  full: ['M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5', ''],
  fit: ['M4 5h16v12l-2 2H4z M8 12h8 M10 9.500L7.500 12l2.500 2.500 M14 9.500l2.500 2.500-2.500 2.500', ''],
  win: ['M10 5H4v15h13l2-2v-4 M14 4h6v6 M20 4l-9 9', ''],
  min: ['M6 10l6 6 6-6', ''],
  split: ['M3 5h18v12l-2 2H3z M12 5v14', 'M3 5h9v14H3z'],
  search: ['M8.500 5h5l3 3v5l-3 3h-5l-3-3V8z M15 15l5 5', 'M8.500 5h5l3 3v5l-3 3h-5l-3-3V8z'],
  text: ['M3 4h18v14l-2 2H3z M7 9l3 3-3 3 M13 15h4', ''],
  play: ['M7 4.500v15l12-7.500z', 'M7 4.500v15l12-7.500z'],
  stop: ['M12 3v9 M8 6L5 10v5l4 5h6l4-5v-5l-3-4', ''],
  again: ['M20 12l-3 7H8l-4-7 3-6h9l4 4 M20 4v6h-6', ''],
  pause: ['M7 5h3v14H7z M14 5h3v14h-3z', 'M7 5h3v14H7z M14 5h3v14h-3z'],
};
// Logos aus der Bibliothek Simple Icons. Was dort fehlt (etwa Windows), zeigt ein Kürzel.
const noLogo = new Set();
if (globalThis.document) document.addEventListener('error', e => { const i = e.target; if (i.dataset?.logo) { noLogo.add(i.dataset.logo); i.remove(); } }, true);
const logo = file => noLogo.has(file) ? '' : `<img data-logo="${file}" src="${file === 'windows11' ? 'logos' : 'vendor/logos'}/${file}.svg" alt="">`;
const OS = [[/cachyos/i, 'Ca', '#0a7d6c', 'cachyos'], [/linux mint/i, 'Mi', '#3f7d2a', 'linuxmint'], [/opensuse/i, 'Su', '#3c7a10', 'opensuse'], [/kali/i, 'Ka', '#27507f', 'kalilinux'], [/freebsd/i, 'Bs', '#a01d21', 'freebsd'], [/paperless.?ai/i, 'PA', '#2f6d4a', ''], [/paperless/i, 'Pl', '#17541f', 'paperlessngx'], [/stirling/i, 'SP', '#a33b2b', ''], [/wiki\.?js/i, 'Wj', '#1769aa', 'wikidotjs'], [/trilium/i, 'Tr', '#3b5b78', 'trilium'], [/mealie/i, 'Me', '#b7641c', 'mealie'], [/actual/i, 'Ac', '#5a3fb0', 'actualbudget'], [/plex/i, 'Px', '#a06c00', 'plex'], [/emby/i, 'Em', '#2e7d32', 'emby'], [/photoprism/i, 'Pp', '#5b4a9e', ''], [/navidrome/i, 'Nd', '#1f5fa8', ''], [/audiobookshelf/i, 'Ab', '#6d4c33', 'audiobookshelf'], [/calibre/i, 'Cw', '#45624a', 'calibreweb'], [/tautulli/i, 'Ta', '#8a5a00', ''], [/seerr/i, 'Se', '#5146a8', ''], [/sonarr/i, 'So', '#1d6f99', 'sonarr'], [/radarr/i, 'Ra', '#8a6d00', 'radarr'], [/lidarr/i, 'Li', '#1f7a55', ''], [/prowlarr/i, 'Pr', '#a14a00', ''], [/bazarr/i, 'Bz', '#6a3f8f', ''], [/qbittorrent/i, 'Qb', '#2f67ba', 'qbittorrent'], [/sabnzbd/i, 'Sb', '#8a6400', ''], [/syncthing/i, 'St', '#0877a8', 'syncthing'], [/file.?browser/i, 'Fb', '#1c63b0', ''], [/freshrss/i, 'Fr', '#0a5f99', 'freshrss'], [/prometheus/i, 'Pm', '#b03a20', 'prometheus'], [/influx/i, 'In', '#262262', 'influxdb'], [/adguard/i, 'Ag', '#2f7d46', 'adguard'], [/proxy.?manager/i, 'Pm', '#a8481e', 'nginxproxymanager'], [/unifi/i, 'Un', '#0559c9', 'ubiquiti'], [/node.?red/i, 'Nr', '#8f0000', 'nodered'], [/mosquitto/i, 'Mq', '#3c5280', 'eclipsemosquitto'], [/n8n/i, 'n8', '#b83a5c', 'n8n'], [/open.?webui/i, 'Ow', '#333a45', ''], [/ollama/i, 'Ol', '#2b2b2b', 'ollama'], [/code.?server/i, 'Cs', '#0065a9', 'coder'], [/mongo/i, 'Mo', '#1a6b3c', 'mongodb'], [/redis/i, 'Rd', '#a52a20', 'redis'], [/ubuntu/i, 'Ub', '#c2491d', 'ubuntu'], [/debian/i, 'Db', '#a8155a', 'debian'], [/alma/i, 'Am', '#1d5fa8', 'almalinux'], [/rocky/i, 'Ro', '#12785a', 'rockylinux'], [/fedora/i, 'Fe', '#2b4fa0', 'fedora'], [/arch/i, 'Ar', '#14739c', 'archlinux'], [/alpine/i, 'Ap', '#0e4f7a', 'alpinelinux'], [/windows/i, 'Wi', '#0067b8', 'windows11'], [/home assistant/i, 'HA', '#0b7f99', 'homeassistant'], [/nginx/i, 'Ng', '#00803a', 'nginx'], [/nextcloud/i, 'Nc', '#0072b0', 'nextcloud'], [/vaultwarden/i, 'Vw', '#3b3f63', 'vaultwarden'], [/uptime.?kuma/i, 'Uk', '#1f8f55', 'uptimekuma'], [/grafana/i, 'Gr', '#c25a10', 'grafana'], [/jellyfin/i, 'Jf', '#6c4bb6', 'jellyfin'], [/gitea/i, 'Gt', '#4c7a2a', 'gitea'], [/postgres/i, 'Pg', '#336791', 'postgresql'], [/mariadb/i, 'Ma', '#003545', 'mariadb']];
export const osBadge = os => { const [, short, color, file] = OS.find(([re]) => re.test(os || '')) || [0, 'VM', '#59628a', '']; return new Raw(`<span class="os" style="--os:${color}" role="img" aria-label="${short === 'VM' ? 'Unbekanntes System' : 'Systemzeichen ' + short}">${short}${file && logo(file)}</span>`); };
export const hasBadge = name => OS.some(([re]) => re.test(name || ''));
export const icon = n => new Raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n][1] && `<path class="a" d="${ICONS[n][1]}"/>`}<path d="${ICONS[n][0]}"/></svg>`);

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
