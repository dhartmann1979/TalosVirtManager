import { api, demo } from './api.js';
import { osBadge, hasBadge, h, $, put, icon, status, bytes, num, ago, moment, label, toast, confirm, form, showText } from './ui.js';
import * as G from './graphs.js';
import { openUrl, hasWeb, shares } from './openurl.js';
import * as F from './forms.js';
import * as C from './console.js';

let grid = false; try { grid = localStorage.getItem('tvm-vms') === 'kacheln'; } catch { /* ohne Speicher: Liste */ }
const order = {}, picked = new Set(); // Sortierung je Seite, ausgewählte VMs
let U = null, uAt = 0; // Aktualisierung der App
let loaded = '', waiting = 0, talosNode = ''; // Version dieser Seite; seit wann auf ein Update gewartet wird
let R = null, rAt = 0; // Stand der Node-Vorbereitung
let B = null, bAt = 0, bBusy = false; // Backups
let D = null, dAt = 0, dBusy = false, dKey = ''; // Laufwerke, seltener geladen als der Rest
let S, view = '', panel = null, panelKey = '', last = '', showSystem = false, offline = false;
const { act } = F;
const match = (...t) => { const q = $('search').value.trim().toLowerCase(); return !q || t.flat().some(x => String(x ?? '').toLowerCase().includes(q)); };
const btn = (a, label, { ic, cls = '', off, title } = {}) => h`<button class="btn ${cls}" data-act="${a}" ${off ? h`disabled` : ''} title="${title || ''}">${ic && icon(ic)}${label}</button>`;
const iconBtn = (a, id, label, ic) => h`<button class="btn icon" data-act="${a}" data-id="${id}" aria-label="${label}" title="${label}">${icon(ic)}</button>`;
const open = (type, o) => `${type}|${o.ns || ''}|${o.name}|${o.kind || ''}`;
const link = (type, o) => h`<button class="link" data-open="${open(type, o)}">${o.name}</button>`;
const sorted = (list, by) => { const o = order[view], f = o && by[o.k]; return f ? [...list].sort((a, b) => { const x = f(a) ?? '', y = f(b) ?? ''; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de', { numeric: true })) * o.d; }) : list; };
const head = (x, by) => by?.[x] ? h`<th scope="col" ${order[view]?.k === x ? h`aria-sort="${order[view].d > 0 ? 'ascending' : 'descending'}"` : ''}><button data-act="sort" data-id="${x}">${x}</button></th>` : null;
const cells = (heads, rows, by) => h`<div class="scroll"><table class="stack"><thead><tr>${heads.map(x => head(x, by) || x?.th || h`<th scope="col">${x || h`<span class="vh">Aktionen</span>`}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
const td = (l, x) => h`<td data-l="${l}">${x}</td>`;
const empty = (title, text, button) => h`<div class="empty"><h2>${title}</h2><p class="soft">${text}</p>${button}</div>`;
const appBadge = a => hasBadge(a.images[0]?.image) ? osBadge(a.images[0].image) : chip('app', true);
const chip = (ic, green) => h`<span class="chip ${green ? 'g' : ''}">${icon(ic)}</span>`;
const ring = (v, color) => h`<svg class="ring" viewBox="0 0 58 58" aria-hidden="true" style="--c:${color || 'var(--blue)'}"><circle cx="29" cy="29" r="25"/>${v > 0 && h`<circle cx="29" cy="29" r="25" pathLength="100" stroke-dasharray="${Math.max(1, Math.min(100, v))} 100"/>`}</svg>`;
const gauge = (v, big, small, color) => h`<div class="gauge">${ring(v, color)}<div><b>${big}</b><span class="soft small">${small}</span></div></div>`;
const mini = (name, v, color) => { const p = Math.round(Math.max(0, Math.min(100, v))); return h`<span class="mini ${p > 90 ? 'hot' : ''}"><span>${name}</span><i style="--v:${p}%;--c:${color || 'var(--blue)'}"></i><b>${p} %</b></span>`; };
const usage = (name, v, text, color) => h`<span class="use">${mini(name, v, color)}<small>${text}</small></span>`;
const spark = (k, vm) => h`<canvas class="spark ${k}" data-g="${k}" data-vm="${vm}" data-spark aria-hidden="true"></canvas>`;
const figures = (vm, extra) => h`<div class="two">${[['cpu', 'CPU'], ['mem', 'Arbeitsspeicher']].map(([k, t]) => h`<figure class="graph ${k}"><figcaption><b>${t}</b><output></output></figcaption><canvas data-g="${k}" data-vm="${vm}" data-label="${t}" role="img"></canvas>${extra && h`<p class="stats soft small"></p>`}</figure>`)}</div>`;
const rangeSeg = () => h`<div class="seg" role="group" aria-label="Zeitraum">${[[300000, '5 Min.'], [3600000, '1 Std.']].map(([ms, t]) => h`<button data-act="graphRange" data-id="${ms}" aria-pressed="${G.ranged() === ms}">${t}</button>`)}</div>`;
const vmGraphs = () => S.vms.some(v => v.use) && h`<section class="live-graphs"><div class="gh"><h2>Auslastung aller laufenden VMs</h2>${rangeSeg()}</div>${figures('*', true)}</section>`;
const res = rows => h`<div class="res">${rows.filter(Boolean).map(([ic, t]) => h`<span>${icon(ic)}${t}</span>`)}</div>`;
const pool = n => { const p = D?.nodes?.find(x => x.name === n.name)?.pool; return p?.max > 0 ? { used: p.max - p.free, total: p.max } : null; };
const count = (n, type, one, many) => { const c = n.blocks.filter(b => b.type === type).length; return `${c} ${c === 1 ? one : many}`; };
const pct = m => m.total ? m.used / m.total * 100 : 0;
const cores = v => `${v.cores} ${v.cores === 1 ? 'Kern' : 'Kerne'}`;
const nothing = () => h`<p class="soft">Nichts gefunden für „${$('search').value}“.</p>`;

const VM = {
  Running: ['ok', 'Läuft'], Stopped: ['off', 'Aus'], Starting: ['busy', 'Startet'], Stopping: ['busy', 'Fährt herunter'], Provisioning: ['busy', 'Wird eingerichtet'], Terminating: ['busy', 'Wird gelöscht'],
  Paused: ['warn', 'Pausiert'], Migrating: ['busy', 'Zieht um'], WaitingForVolumeBinding: ['busy', 'Wartet auf Speicher'], WaitingForReceiver: ['busy', 'Zieht um'], CrashLoopBackOff: ['bad', 'Startet immer wieder neu'],
  ErrorUnschedulable: ['bad', 'Kein passender Node frei'], ErrorPvcNotFound: ['bad', 'Festplatte fehlt'], ErrImagePull: ['bad', 'Abbild lädt nicht'], ImagePullBackOff: ['bad', 'Abbild lädt nicht'], DataVolumeError: ['bad', 'Fehler beim Laden des Abbilds'], Unknown: ['warn', 'Unbekannt'],
};
function vmStatus(v) {
  if (v.restoring) return ['busy', 'Wird zurückgesetzt'];
  if (v.migrating) return VM.Migrating;
  if (v.paused) return VM.Paused;
  const p = v.disks.find(d => d.progress !== undefined && !['Succeeded'].includes(d.phase));
  if (v.status === 'Provisioning' && p) return ['busy', `Abbild lädt, ${Math.round(p.progress)} %`];
  return VM[v.status] || ['warn', v.status];
}
const REASON = { ImagePullBackOff: 'Image lässt sich nicht laden', ErrImagePull: 'Image lässt sich nicht laden', CrashLoopBackOff: 'Stürzt nach dem Start ab', Unschedulable: 'Kein passender Node frei', CreateContainerConfigError: 'Konfiguration unvollständig' };
const appStatus = a => a.want === 0 ? ['off', 'Angehalten'] : a.ready >= a.want ? ['ok', 'Läuft'] : a.problem ? ['bad', REASON[a.problem.reason] || a.problem.reason] : ['busy', `${a.ready} von ${a.want} bereit`];
const nodeStatus = n => { const j = S.jobs.find(x => x.node === n.name && x.status === 'running'); return j ? ['busy', `${j.title} läuft`] : !n.ready ? ['bad', 'Nicht erreichbar'] : n.pressure.length ? ['warn', 'Ressourcen knapp'] : n.cordoned ? ['warn', 'Gesperrt'] : ['ok', 'Bereit']; };
const volStatus = v => ({ Bound: ['ok', 'Bereit'], Pending: ['busy', 'Wartet'], Lost: ['bad', 'Verloren'] })[v.phase] || ['warn', v.phase || 'Unbekannt'];
const kindName = { deployment: 'App', statefulset: 'App mit festem Speicher', daemonset: 'Auf jedem Node' };

function problems() {
  const p = [];
  for (const n of S.nodes) { const s = nodeStatus(n); if (s[0] === 'bad' || n.pressure.length) p.push([s, `Node ${n.name}`, n.pressure.join(', '), open('node', n)]); }
  for (const v of S.vms) { const s = vmStatus(v); if (s[0] === 'bad') p.push([s, `VM ${v.name}`, v.message, open('vm', v)]); else if (v.restartRequired) p.push([['warn', 'Neustart nötig'], `VM ${v.name}`, 'Eine Änderung gilt erst danach.', open('vm', v)]); }
  for (const a of S.apps) { const s = appStatus(a); if (s[0] === 'bad') p.push([s, `App ${a.name}`, a.problem?.message, open('app', a)]); }
  for (const v of S.volumes) if (v.phase === 'Lost' || (v.phase === 'Pending' && v.usedBy.length && Date.now() - new Date(v.created) > 300_000)) p.push([volStatus(v), `Volume ${v.name}`, 'Prüfe die Speicherklasse.', open('volume', v)]);
  for (const { n, d } of drives()) if (['missing', 'failed', 'stale'].includes(d.state) || d.volume?.use.problem) p.push([DRIVE[d.state](d), `Laufwerk ${d.volume.name} in ${n.name}`, d.volume.error || d.volume.use.problem, null]);
  if (B?.target?.url && !B.target.ready && B.target.synced) p.push([['bad', 'Nicht erreichbar'], 'Backup-Ziel', B.target.error, '#backup']);
  for (const i of B?.items || []) if (i.exists && bkFailed(i)) p.push([['bad', 'Fehlgeschlagen'], `Backup von ${i.name}`, i.sets[0].error, open('backup', i)]);
  return p;
}
// Backups
const good = i => i.sets.find(s => s.state === 'done'), bkFailed = i => ['bad', 'partial'].includes(i.sets[0]?.state);
const bkJob = i => S.jobs.find(j => j.status === 'running' && /^(Backup|Wiederherstellung)$/.test(j.title) && j.node === `${i.kind === 'vm' ? 'VM' : 'Volume'} ${i.name} (${i.ns})`);
function bkStatus(i) {
  const run = i.sets.find(s => s.state === 'running'), j = bkJob(i), g = good(i);
  if (run) return ['busy', `Wird gesichert, ${run.progress} %`]; if (j) return ['busy', j.title === 'Backup' ? 'Wird gesichert' : 'Wird wiederhergestellt'];
  if (!i.exists) return ['off', 'Nicht im Cluster']; if (bkFailed(i)) return ['bad', 'Fehlgeschlagen']; if (g) return ['ok', 'Gesichert']; return i.reason ? ['off', 'Nicht möglich'] : ['warn', 'Noch kein Backup'];
}
const KIND = { nfs: 'NAS über NFS', smb: 'NAS über SMB', s3: 'S3-Speicher', azure: 'Azure' }, DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const planText = p => `${p.every === 'week' ? `${DAYS[p.weekday]}s` : 'Täglich'} um ${p.time} Uhr`;
const where = u => u.replace(/^\w+:\/\//, '').replace(/^([^@/]+)@([^/]+)\/(.*)$/, (_, b, r, f) => `${b}${f ? `/${f.replace(/\/$/, '')}` : ''}`);
const drives = () => (D?.nodes || []).flatMap(n => n.disks.map(d => ({ n, d })));
const hiddenDrives = () => { try { return JSON.parse(localStorage.getItem('tvm-laufwerke') || '[]'); } catch { return []; } };
const driveKey = (n, d) => `${n.name}/${d.serial || d.dev}`;
const freshDrives = () => drives().filter(({ n, d }) => ['free', 'data'].includes(d.state) && !hiddenDrives().includes(driveKey(n, d)));
const DRIVE = {
  system: () => ['off', 'Talos-System'], protected: d => ['off', d.by === 'Talos' ? 'Von Talos genutzt' : `Gehört zu ${d.by}`], free: () => ['busy', 'Neu und leer'], data: () => ['warn', 'Enthält Daten'],
  failed: () => ['bad', 'Einrichtung fehlgeschlagen'], stale: () => ['bad', 'Neustart nötig'], missing: () => ['bad', 'Platte fehlt'],
  used: d => d.volume.phase !== 'ready' ? ['busy', 'Wird eingerichtet'] : d.volume.use.evicting ? ['busy', `Wird geleert, noch ${d.volume.use.replicas} ${d.volume.use.replicas === 1 ? 'Kopie' : 'Kopien'}`] : d.volume.use.problem ? ['bad', 'Longhorn meldet ein Problem'] : ['ok', { longhorn: 'Longhorn', local: 'Lokaler Speicher', mount: 'Eingehängt' }[d.volume.use.kind]],
};
function bay(n, d) {
  const u = d.volume?.use, running = S.jobs.some(j => j.node === n.name && j.status === 'running'), id = `${n.name}/${d.dev}/${d.volume?.name || ''}`;
  return h`<article class="bay ${d.state}"><div class="hd"><span class="tag">${d.kind || 'Platte'}</span><span class="soft small">${d.dev || 'nicht gesteckt'}</span></div>
    <b>${d.size ? label(d.size) : 'Unbekannt'}</b><span class="soft small">${d.volume ? d.volume.name : d.model || 'Unbekanntes Modell'}</span>${status(DRIVE[d.state](d))}
    ${u?.kind === 'longhorn' && u.max > 0 && h`<div class="meter"><i style="--v:${(u.max - u.free) / u.max * 100}%"></i><span class="small soft">${bytes(u.free)} frei</span></div>`}
    ${d.state === 'data' && h`<span class="small soft">${d.content}</span>`}${(u?.problem || d.volume?.error) && h`<span class="small">${u?.problem || d.volume.error}</span>`}${d.state === 'stale' && h`<span class="small">Die Platte wurde gezogen und wieder gesteckt. Erst nach einem Neustart des Nodes ist sie wieder nutzbar.</span>`}
    ${['free', 'data'].includes(d.state) ? h`<button class="btn main" data-act="addDisk" data-id="${id}" ${running ? h`disabled` : ''}>Einbinden</button>` : d.state === 'stale' ? h`<button class="btn" data-act="rebootFor" data-id="${id}">Node neu starten</button>` : ['used', 'failed', 'missing'].includes(d.state) ? h`<button class="btn" data-act="removeDisk" data-id="${id}" ${running ? h`disabled` : ''}>Entfernen</button>` : ''}</article>`;
}
function drivesView() {
  if (!S.setup.talosReady) return h`<p class="note">Um Laufwerke zu verwalten, braucht die Oberfläche Zugriff auf die Talos-API. <a href="#einstellungen">Zu den Einstellungen</a></p>`;
  if (!D) return h`<div class="stage"><p class="soft">Laufwerke werden gelesen …</p></div>`;
  if (D.failed) return h`<p class="note bad">Die Laufwerke lassen sich gerade nicht lesen: ${D.failed}</p>`;
  const all = drives().filter(({ d }) => d.state !== 'missing'), fresh = all.filter(({ d }) => ['free', 'data'].includes(d.state)).length, pool = D.nodes.reduce((a, n) => ({ max: a.max + (n.pool?.max || 0), free: a.free + (n.pool?.free || 0) }), { max: 0, free: 0 });
  return h`<div class="stage"><div class="top"><h2 class="big">${fresh === 1 ? 'Ein Laufwerk ist noch frei' : fresh ? `${fresh} Laufwerke sind noch frei` : `${label(all.reduce((a, x) => a + x.d.size, 0))} in ${all.length} Laufwerken`}</h2>
    ${pool.max > 0 && h`<div class="gauges">${gauge((pool.max - pool.free) / pool.max * 100, `${bytes(pool.free)} frei`, `von ${bytes(pool.max)} in Longhorn`)}</div>`}</div>
    ${D.nodes.map(n => h`<section class="shelf" aria-label="Laufwerke in ${n.name}"><h3>${n.name}</h3>${n.known ? h`<div class="bays">${n.disks.map(d => bay(n, d))}</div>` : h`<p class="soft">Keine Auskunft von diesem Node.${n.error && ` ${n.error}`}</p>`}</section>`)}
    <p class="small soft">Neu gesteckte Laufwerke erscheinen hier nach wenigen Sekunden.</p></div>`;
}
const jobList = jobs => h`<section><h2>Laufende Arbeiten</h2><ul class="list">${jobs.map(j => h`<li>${status(j.status === 'running' ? ['busy', j.title] : j.status === 'done' ? ['ok', `${j.title}: fertig`] : ['bad', `${j.title}: nicht abgeschlossen`])}<div><b>${j.node}</b><br><span class="soft small">${j.log.trim().split('\n').pop()}</span></div>${j.cancellable && h`<button class="btn" data-act="cancelJob" data-id="${j.id}">Abbrechen</button>`}<button class="btn" data-act="job" data-id="${j.id}">Verlauf</button></li>`)}</ul></section>`;
const recentJobs = () => S.jobs.filter(j => j.status === 'running' || Date.now() - new Date(j.ended) < 600_000);
const setupOpen = () => checks().filter(c => !c.ok && c.need).length;

const bulkBar = (n, total) => n > 0 && h`<div class="with"><label for="bulk">Mit Auswahl</label><select id="bulk"><option value="">Aktion wählen</option><option value="start">Starten</option><option value="stop">Herunterfahren</option><option value="restart">Neu starten</option>${B?.target?.ready && h`<option value="backup">Jetzt sichern</option>`}<option value="delete">Löschen</option></select><button class="btn main" data-act="bulk" ${n ? '' : h`disabled`}>Ausführen</button><span class="n">${n} von ${total} ausgewählt</span></div>`;
/** Eine Aktion für alle ausgewählten VMs. Was gerade nicht passt, wird übersprungen und genannt. */
async function runBulk(kind, vms) {
  if (kind === 'delete') return deleteVms(vms);
  const fit = { start: v => v.status === 'Stopped', stop: v => v.status === 'Running', restart: v => v.status === 'Running', backup: v => B.items.some(i => i.kind === 'vm' && i.ns === v.ns && i.name === v.name && !i.reason && bkStatus(i)[0] !== 'busy') }[kind], go = vms.filter(fit), bad = [];
  if (!go.length) throw new Error('Die Aktion passt zu keiner der ausgewählten VMs.');
  const each = async () => { for (const v of go) { try { if (kind === 'backup') await api('POST', '/backup/run', { type: 'vm', ns: v.ns, name: v.name }); else await api('POST', `/vms/${v.ns}/${v.name}/${kind}`, {}); picked.delete(open('vm', v)); } catch (e) { bad.push(`${v.name}: ${e.message}`); } } await load(); toast(`${go.length - bad.length} von ${vms.length} VMs: ${{ start: 'gestartet', stop: 'fahren herunter', restart: 'starten neu', backup: 'werden gesichert' }[kind]}${bad.length ? `. Nicht geklappt: ${bad.join(' ')}` : ''}`, bad.length > 0); };
  const names = go.map(v => v.name).join(', '), skip = vms.length - go.length, rest = skip ? ` ${skip === 1 ? 'Eine VM wird' : `${skip} VMs werden`} übersprungen, weil die Aktion dort gerade nicht passt.` : '';
  if (kind === 'stop' || kind === 'restart') return confirm(`${go.length === 1 ? 'Eine VM' : `${go.length} VMs`} ${kind === 'stop' ? 'herunterfahren' : 'neu starten'}?`, `${names}.${rest}`, kind === 'stop' ? 'Herunterfahren' : 'Neu starten', each);
  return each();
}
/** Mehrere VMs löschen. Die Festplatten lassen sich nur behalten, wenn alle ausgeschaltet sind. */
function deleteVms(vms) {
  const off = vms.every(v => v.status === 'Stopped'), one = vms.length === 1;
  return confirm(one ? `${vms[0].name} löschen?` : `${vms.length} VMs löschen?`, `${vms.map(v => v.name).join(', ')}. ${one ? 'Die VM wird' : 'Die VMs werden'} endgültig gelöscht, samt Festplatten und allen Daten darauf.`, one ? 'VM löschen' : 'VMs löschen', async b => {
    const bad = [];
    for (const v of vms) { try { await api('DELETE', `/vms/${v.ns}/${v.name}${b.keep ? '?keepDisks=1' : ''}`); picked.delete(open('vm', v)); } catch (e) { bad.push(`${v.name}: ${e.message}`); } }
    await load(); toast(`${vms.length - bad.length} von ${vms.length} VMs werden gelöscht${bad.length ? `. Nicht geklappt: ${bad.join(' ')}` : ''}`, bad.length > 0);
  }, { typed: one ? vms[0].name : 'löschen', extra: off && h`<label class="check"><input type="checkbox" name="keep"><span>Festplatten behalten<small>Nur die VM wird entfernt, die Volumes bleiben unter „Speicher“.</small></span></label>` });
}
const VOLS = { Name: v => v.name, Status: v => volStatus(v)[1], Größe: v => v.size, 'Verwendet von': v => v.usedBy.join() };
const VIEWS = {
  uebersicht: {
    title: 'Übersicht', icon: 'home', nosearch: true,
    render() {
      const bad = problems(), run = S.vms.filter(v => v.status === 'Running').length, apps = S.apps.filter(a => !a.system), max = Math.max(...S.nodes.map(n => n.mem.total), 1);
      const jobs = recentJobs();
      const sum = k => S.nodes.reduce((a, n) => ({ used: a.used + n[k].used, total: a.total + n[k].total }), { used: 0, total: 0 }), cpu = sum('cpu'), mem = sum('mem'), healthy = apps.filter(a => appStatus(a)[0] !== 'bad').length;
      const word = S.nodes.some(n => n.measured) ? 'genutzt' : 'reserviert';
      return h`${U?.latest && !U.installing && h`<p class="note">Version ${U.latest} ist verfügbar. <a href="#einstellungen" data-act="setupTab" data-id="updates">Zum Aktualisieren</a></p>`}${setupOpen() > 0 && h`<p class="note">In den Einstellungen fehlt noch etwas. <a href="#einstellungen">Einstellungen öffnen</a></p>`}
      ${freshDrives().map(({ n, d }) => h`<div class="note new">${chip('drive')}<div><b>Neues Laufwerk in ${n.name}</b><br>${label(d.size)} ${d.kind}${d.model && `, ${d.model}`}</div><a class="btn" href="#speicher">Einbinden</a><button class="btn icon" data-act="hideDrive" data-id="${driveKey(n, d)}" aria-label="Hinweis ausblenden">${icon('x')}</button></div>`)}
      <div class="summary"><h2 class="big ${bad.length ? 'attn' : 'fine'}">${bad.length === 0 ? 'Im Cluster läuft alles rund' : bad.length === 1 ? 'Eine Sache braucht dich' : `${bad.length} Dinge brauchen dich`}</h2>
      <div class="gauges">${gauge(pct(cpu), `${Math.round(pct(cpu))} %`, `CPU ${word}`)}${gauge(pct(mem), `${Math.round(pct(mem))} %`, `Speicher ${word}`)}${gauge(S.vms.length ? run / S.vms.length * 100 : 0, `${run} von ${S.vms.length}`, 'VMs laufen', 'var(--mint)')}${gauge(apps.length ? healthy / apps.length * 100 : 0, `${healthy} von ${apps.length}`, 'Apps in Ordnung', 'var(--mint)')}</div></div>
      ${jobs.length > 0 && jobList(jobs)}
      ${S.nodes.some(n => n.measured) && h`<section class="live-graphs"><div class="gh"><h2>Auslastung live</h2>${S.nodes.length > 1 && h`<div class="seg" role="group" aria-label="Node wählen">${[['', 'Alle'], ...S.nodes.map(n => [n.name, n.name])].map(([k, t]) => h`<button data-act="graphNode" data-id="${k}" aria-pressed="${G.picked() === k}">${t}</button>`)}</div>`}</div>
        <div class="two">${[['cpu', 'CPU'], ['mem', 'Arbeitsspeicher']].map(([k, t]) => h`<figure class="graph ${k}"><figcaption><b>${t}</b><output></output></figcaption><canvas data-g="${k}" data-label="${t}" role="img"></canvas></figure>`)}</div></section>`}
      <div class="two"><section><h2>${bad.length ? 'Braucht Aufmerksamkeit' : 'Alles in Ordnung'}</h2>${bad.length ? h`<ul class="list">${bad.map(([s, t, m, o]) => h`<li><div><b>${t}</b><br>${status(s)}${m && h`<br><span class="soft small">${m}</span>`}</div>${o && o[0] !== '#' ? h`<button class="btn" data-open="${o}">Ansehen</button>` : h`<a class="btn" href="${o || '#speicher'}">Ansehen</a>`}</li>`)}</ul>` : h`<p class="soft">Keine VM, App oder Node meldet ein Problem.</p>`}</section>
      <section><h2>Letzte Warnungen</h2>${S.events.length ? h`<ul class="list">${S.events.slice(0, 5).map(e => h`<li><div><b>${e.name}</b> <span class="soft small">${ago(e.at)}</span><br><span class="small">${e.message}</span></div></li>`)}</ul>` : h`<p class="soft">Keine Warnungen in der letzten Stunde.</p>`}</section></div>
      <section class="cluster"><h2>Nodes und Belegung</h2>
      <div class="map">${S.nodes.map(n => {
    const reserved = n.blocks.reduce((a, b) => a + b.mem, 0), w = m => m / n.mem.total * 100;
    return h`<div class="node"><button class="who" data-open="${open('node', n)}"><b>${n.name}</b>${status(nodeStatus(n))}</button>
      <div class="bar" style="width:${Math.max(40, n.mem.total / max * 100)}%">${n.blocks.filter(b => b.mem > 0).map(b => {
    const t = `${b.name}, ${bytes(b.mem)}`, cls = `${b.type}${w(b.mem) * n.mem.total / max < 9 ? ' thin' : ''}`, st = `width:${w(b.mem)}%`;
    return b.type === 'system' ? h`<span class="${cls}" style="${st}" title="${t}"><b>${b.name}</b>${bytes(b.mem)}</span>` : h`<button class="${cls}" style="${st}" title="${t}" aria-label="${t}" data-find="${b.type}|${b.ns}|${b.name}"><b>${b.name}</b>${bytes(b.mem)}</button>`;
  })}<span class="free">${bytes(Math.max(0, n.mem.total - reserved))} frei</span></div></div>`;
  })}<p class="key"><span style="--c:var(--blue)">VMs</span><span style="--c:#0b7d5a">Apps</span><span style="--c:#59628a">System</span>Breite = reservierter Arbeitsspeicher</p></div></section>`;
    },
  },
  vms: {
    title: 'Virtuelle Maschinen', nav: 'VMs', icon: 'vm', count: () => S.vms.length, tools: () => S.setup.kubevirt && h`<div class="seg" role="group" aria-label="Darstellung"><button data-act="tiles" aria-pressed="${grid}">Kacheln</button><button data-act="rows" aria-pressed="${!grid}">Liste</button></div>${btn('newVm', 'Neue VM', { ic: 'plus', cls: 'main' })}`,
    render() {
      if (!S.setup.kubevirt) return empty('KubeVirt ist noch nicht installiert', 'Es wird gebraucht, um VMs auf Talos zu betreiben.', h`<a class="btn main" href="#einstellungen">Zu den Einstellungen</a>`);
      if (!S.vms.length) return empty('Noch keine VM', 'Lege eine Linux-VM in wenigen Schritten an oder installiere ein System von einer ISO-Datei.', btn('newVm', 'Erste VM anlegen', { cls: 'main' }));
      const list = S.vms.filter(v => match(v.name, v.ns, v.os, v.node, v.ip, vmStatus(v)[1]));
      if (list.length && grid) return h`${vmGraphs()}<div class="tiles">${list.map(v => {
        const on = v.status === 'Running', off = v.status === 'Stopped', id = open('vm', v);
        return h`<article class="tile" data-open="${id}"><button class="mon ${on ? '' : 'off'}" data-act="${on ? 'screen' : off ? 'start' : 'show'}" data-id="${id}">${on && h`<img data-shot="${v.ns}/${v.name}" alt="" hidden>`}<b>${osBadge(v.os)} ${v.os || 'Unbekanntes System'}</b><span class="go">${on ? h`${icon('vm')}Konsole öffnen` : off ? h`${icon('play')}Einschalten` : vmStatus(v)[1]}</span></button>
        <div class="in"><div class="hd">${link('vm', v)}${status(vmStatus(v))}</div><div class="soft">${cores(v)}, ${bytes(v.memory)}<br>${v.node ? `${v.node}, ${v.ip || 'noch ohne Adresse'}` : `Bereich ${v.ns}`}</div>${v.use && h`<div class="sparks"><span>CPU ${Math.round(Math.min(100, v.use.cpu / v.cores * 100))} %${spark('cpu', `${v.ns}/${v.name}`)}</span><span>RAM ${Math.round(Math.min(100, v.use.mem / v.memory * 100))} %${spark('mem', `${v.ns}/${v.name}`)}</span></div>`}</div></article>`;
      })}</div>`;
      const by = { Name: v => v.name, Status: v => vmStatus(v)[1], Ressourcen: v => v.memory, Auslastung: v => v.use ? v.use.cpu / v.cores : -1, Node: v => v.node };
      for (const id of picked) if (!S.vms.some(v => open('vm', v) === id)) picked.delete(id);
      const n = list.filter(v => picked.has(open('vm', v))).length;
      return h`${vmGraphs()}${bulkBar(n, list.length)}${list.length ? cells([{ th: h`<th class="pick"><input type="checkbox" data-pickall aria-label="Alle auswählen" ${n === list.length ? h`checked` : ''}></th>` }, 'Name', 'Status', 'Ressourcen', 'Auslastung', 'Node', ''], sorted(list, by).map(v => { const id = open('vm', v), on = v.status === 'Running'; return h`<tr data-open="${id}"><td class="pick"><input type="checkbox" data-pick="${id}" aria-label="${v.name} auswählen" ${picked.has(id) ? h`checked` : ''}></td><td><div class="nm">${osBadge(v.os)}<div>${link('vm', v)}<br><span class="soft small">${v.os || 'Unbekanntes System'}</span></div></div></td>${td('Status', status(vmStatus(v)))}
        ${td('Ressourcen', res([['chipset', cores(v)], ['ram', bytes(v.memory)], ['disk', bytes(v.disks.reduce((x, d) => x + d.size, 0))]]))}${td('Auslastung', v.use ? h`<div class="live">${mini('CPU', v.use.cpu / v.cores * 100)}${spark('cpu', `${v.ns}/${v.name}`)}${mini('RAM', v.use.mem / v.memory * 100, 'var(--mint)')}${spark('mem', `${v.ns}/${v.name}`)}</div>` : h`<span class="soft">${on && !S.setup.metrics ? 'Keine Messwerte' : '–'}</span>`)}${td('Node', v.node ? h`${v.node}<br><span class="soft small">${v.ip || 'noch ohne Adresse'}</span>` : '–')}
        <td class="acts"><div class="row">${on ? h`${iconBtn('screen', id, `Konsole von ${v.name}`, 'vm')}${iconBtn('restart', id, `${v.name} neu starten`, 'again')}${iconBtn('stop', id, `${v.name} herunterfahren`, 'stop')}` : v.status === 'Stopped' ? iconBtn('start', id, `${v.name} starten`, 'play') : ''}<button class="btn icon bad" data-act="trashVm" data-id="${id}" aria-label="${v.name} löschen" title="${v.name} löschen">${icon('trash')}</button></div></td></tr>`; }), by) : nothing()}`;
    },
  },
  apps: {
    title: 'Apps', icon: 'app', count: () => S.apps.filter(a => !a.system).length, system: true, tools: () => btn('newApp', 'Neue App', { ic: 'plus', cls: 'main' }),
    render() {
      const all = S.apps.filter(a => showSystem || !a.system), list = all.filter(a => match(a.name, a.ns, a.images.map(i => i.image), appStatus(a)[1]));
      if (!all.length) return empty('Noch keine App', 'Starte einen Container aus einem Image. Speicher und Erreichbarkeit stellst du im selben Schritt ein.', btn('newApp', 'Erste App starten', { cls: 'main' }));
      const by = { Name: a => a.name, Status: a => appStatus(a)[1], Instanzen: a => a.want };
      return list.length ? cells(['Name', 'Status', 'Instanzen', h`<span class="img">Image</span>`, 'Erreichbar über', ''], sorted(list, by).map(a => {
        const svc = shares(a, S.services);
        return h`<tr data-open="${open('app', a)}"><td><div class="nm">${appBadge(a)}<div>${link('app', a)}<br><span class="soft small">${a.ns}</span></div></div></td>${td('Status', status(appStatus(a)))}${td('Instanzen', `${a.ready} / ${a.want}`)}${td('Image', a.images.map(i => i.image.replace(/@sha256.*/, '')).join(', '))}${td('Erreichbar über', svc.length ? svc.flatMap(reach).slice(0, 2).map(x => h`<div>${x}</div>`) : '–')}<td class="acts"><div class="row">${openBtn(a)}${iconBtn('restartApp', open('app', a), `${a.name} neu starten`, 'again')}</div></td></tr>`;
      }), by) : nothing();
    },
  },
  nodes: {
    title: 'Nodes', icon: 'node', count: () => S.nodes.length,
    render: () => {
      const by = { Name: n => n.name, Status: n => nodeStatus(n)[1], Auslastung: n => pct(n.mem), Talos: n => n.talos }, list = S.nodes.filter(n => match(n.name, n.ip, n.talos));
      return list.length ? cells(['Name', 'Status', 'Auslastung', 'Läuft hier', 'Talos', ''], sorted(list, by).map(n => { const p = pool(n), id = open('node', n), busy = nodeStatus(n)[0] === 'busy'; return h`<tr data-open="${id}"><td><div class="nm">${chip('node')}<div>${link('node', n)}<br><span class="soft small">${n.controlPlane ? 'Steuerung' : 'Arbeit'}, ${n.ip}</span></div></div></td>${td('Status', status(nodeStatus(n)))}
        ${td('Auslastung', h`<div class="live wide">${usage('CPU', pct(n.cpu), `${num(n.cpu.used)} von ${num(n.cpu.total)} Kernen`)}${usage('RAM', pct(n.mem), `${bytes(n.mem.used)} von ${bytes(n.mem.total)}`)}${p && usage('Platte', pct(p), `${bytes(p.used)} von ${bytes(p.total)}`, 'var(--mint)')}</div>`)}
        ${td('Läuft hier', h`${count(n, 'vm', 'VM', 'VMs')}<span class="join">, </span><br>${count(n, 'app', 'App', 'Apps')}`)}${td('Talos', n.talos || 'unbekannt')}<td class="acts"><div class="row">${n.cordoned ? iconBtn('uncordon', id, `${n.name} freigeben`, 'play') : ''}<button class="btn icon" data-act="reboot" data-id="${id}" aria-label="${n.name} neu starten" title="Neu starten" ${busy || !S.setup.talosReady ? h`disabled` : ''}>${icon('again')}</button></div></td></tr>`; }), by) : nothing();
    },
  },
  speicher: {
    title: 'Speicher', icon: 'disk', count: () => S.volumes.filter(v => !v.system).length, system: true, tools: () => btn('newVolume', 'Neues Volume', { ic: 'plus', cls: 'main' }),
    render() {
      const all = S.volumes.filter(v => showSystem || !v.system), list = all.filter(v => match(v.name, v.ns, v.class, v.usedBy));
      const jobs = recentJobs().filter(j => /^Platte/.test(j.title));
      return h`${drivesView()}${jobs.length > 0 && jobList(jobs)}
      <h2>Volumes</h2>${all.length === 0 ? empty('Noch kein Volume', 'Volumes entstehen automatisch mit jeder VM oder App, die Speicher braucht. Du kannst sie auch einzeln anlegen.', btn('newVolume', 'Volume anlegen', { cls: 'main' })) : list.length ? cells(['Name', 'Status', 'Größe', 'Verwendet von', 'Speicherklasse'], sorted(list, VOLS).map(v => h`<tr data-open="${open('volume', v)}"><td><div class="nm">${chip('disk')}<div>${link('volume', v)}<br><span class="soft small">${v.ns}</span></div></div></td>${td('Status', status(volStatus(v)))}${td('Größe', bytes(v.size))}${td('Verwendet von', v.usedBy.join(', ') || h`<span class="soft">Niemandem</span>`)}${td('Klasse', v.class || '–')}</tr>`), VOLS) : nothing()}
      <section><h2>Speicherklassen</h2>${S.classes.length ? h`<ul class="list">${S.classes.map(c => h`<li><div><b>${c.name}</b>${c.default && ' (Standard)'}<br><span class="soft small">${c.provisioner}, ${c.expandable ? 'Volumes lassen sich vergrößern' : 'feste Größe'}</span></div></li>`)}</ul>` : h`<p class="note bad">Keine Speicherklasse vorhanden. <a href="#einstellungen">Zu den Einstellungen</a></p>`}</section>`;
    },
  },
  backup: {
    title: 'Backup', icon: 'safe', count: () => B?.items.filter(i => i.exists && bkFailed(i)).length || '', tools: () => B?.target?.url && h`${btn('bkTarget', 'Ziel ändern')}${btn('bkPlan', 'Zeitplan')}`,
    render() {
      if (!B) return h`<div class="stage"><p class="soft">Backups werden gelesen …</p></div>`;
      if (B.failed) return h`<p class="note bad">Die Backups lassen sich gerade nicht lesen: ${B.failed}</p>`;
      if (!B.longhorn) return h`<section class="update"><h2>Backups brauchen Longhorn</h2><p>${needLonghorn()}</p>${copyCmd(longhornCmd())}<p class="soft small">${afterLonghorn}</p></section>`;
      const t = B.target; if (!t.url) return empty('Noch kein Ziel für Backups', 'Sichere VMs und Volumes auf ein NAS in deinem Netz oder in einen S3-Speicher. Nach einem Ausfall stellst du sie von dort wieder her, auch auf einem neuen Cluster.', btn('bkTarget', 'Ziel einrichten', { cls: 'main' }));
      const can = B.items.filter(i => i.exists && !i.reason), ok = can.filter(good).length, open2 = can.length - ok, list = B.items.filter(i => match(i.name, i.ns, bkStatus(i)[1])).sort((a, b) => b.exists - a.exists || (a.kind > b.kind) - (a.kind < b.kind) || a.name.localeCompare(b.name)), jobs = recentJobs().filter(j => /^(Backup|Wiederherstellung)$/.test(j.title));
      return h`<div class="stage bk"><div class="top"><h2 class="big">${!t.ready ? t.synced || t.error ? 'Das Backup-Ziel antwortet nicht' : 'Das Backup-Ziel wird geprüft' : !can.length ? 'Noch nichts zu sichern' : open2 === 0 ? 'Alles ist gesichert' : open2 === 1 ? 'Eins ist noch ohne Backup' : `${open2} sind noch ohne Backup`}</h2>
        <div class="gauges">${gauge(can.length ? ok / can.length * 100 : 0, `${ok} von ${can.length}`, 'gesichert', 'var(--mint)')}</div></div>
        <div class="bkinfo"><div><b>Ziel</b>${status(t.ready ? ['ok', KIND[t.kind] || 'Verbunden'] : t.synced || t.error ? ['bad', 'Nicht erreichbar'] : ['busy', 'Wird geprüft'])}<span class="soft small">${where(t.url)}</span></div>
        <div><b>Zeitplan</b>${status(B.plan?.on ? ['ok', planText(B.plan)] : ['off', 'Aus'])}<span class="soft small">${B.plan?.on ? `Nächstes Mal am ${moment(B.next)}. Je VM oder Volume bleiben ${B.plan.keep} Stände.` : 'Backups laufen nur, wenn du sie startest.'}</span></div></div>
        ${!t.ready && t.error && h`<p class="small">Meldung von Longhorn: ${t.error}</p>`}</div>
      ${t.ready && !B.plan?.on && can.length > 0 && h`<div class="note new">${chip('safe')}<div><b>Automatisch sichern</b><br>Mit einem Zeitplan läuft das Backup jede Nacht von selbst.</div>${btn('bkPlan', 'Zeitplan einrichten')}</div>`}
      ${jobs.length > 0 && jobList(jobs)}
      ${!B.items.length ? empty('Noch keine VM und kein Volume', 'Sobald es etwas zu sichern gibt, erscheint es hier.') : list.length ? cells(['Name', 'Status', 'Letztes Backup', 'Stände', 'Größe', ''], list.map(i => { const g = good(i), id = open('backup', i); return h`<tr data-open="${id}"><td><div class="nm">${chip(i.kind === 'vm' ? 'vm' : 'disk')}<div>${link('backup', i)}<br><span class="soft small">${i.kind === 'vm' ? 'VM' : 'Volume'}, ${i.ns}</span></div></div></td>${td('Status', status(bkStatus(i)))}${td('Letztes Backup', g ? h`${ago(g.at)}` : i.reason ? h`<span class="soft small">${i.reason}</span>` : '–')}${td('Stände', String(i.sets.filter(s => s.state === 'done').length))}${td('Größe', h`<span class="nb">${bytes(i.size)}</span>`)}<td class="acts"><div class="row">${i.exists && !i.reason && h`<button class="btn" data-act="bkRun" data-id="${id}" ${!t.ready || bkStatus(i)[0] === 'busy' ? h`disabled` : ''}>Jetzt sichern</button>`}</div></td></tr>`; })) : nothing()}
      <div class="row">${btn('bkSync', 'Ziel neu einlesen', { off: !t.ready })}</div>${B.foreign > 0 && h`<p class="soft small">Auf dem Ziel liegen ${B.foreign} weitere Backups, die nicht von dieser App stammen.</p>`}`;
    },
  },
  netzwerk: {
    title: 'Netzwerk', icon: 'net', system: true, tools: () => h`${btn('newIngress', 'Webadresse')}${btn('newService', 'Neue Freigabe', { ic: 'plus', cls: 'main' })}`,
    render() {
      const all = S.services.filter(s => showSystem || !s.system), list = all.filter(s => match(s.name, s.ns, s.targets, s.ip, s.external)), ing = S.ingresses.filter(i => match(i.name, i.rules.map(r => r.host)));
      const kinds = { ClusterIP: 'Nur im Cluster', NodePort: 'Im Netzwerk', LoadBalancer: 'Eigene Adresse', ExternalName: 'Weiterleitung' };
      return h`<section><h2>Freigaben</h2>${list.length ? cells(['Name', 'Führt zu', 'Erreichbarkeit', 'Adresse'], list.map(s => h`<tr data-open="${open('service', s)}"><td><div class="nm">${chip('net')}<div>${link('service', s)}<br><span class="soft small">${s.ns}</span></div></div></td>${td('Führt zu', s.targets.join(', ') || h`<span class="soft">Keinem bekannten Ziel</span>`)}${td('Art', kinds[s.type])}${td('Adresse', reach(s).map(x => h`<div>${x}</div>`))}</tr>`)) : all.length ? nothing() : empty('Noch keine Freigabe', 'Eine Freigabe macht einen Port einer VM oder App erreichbar.', btn('newService', 'Freigabe anlegen', { cls: 'main' }))}</section>
      <section><h2>Webadressen</h2>${ing.length ? cells(['Adresse', 'Führt zu', 'HTTPS', ''], ing.map(i => h`<tr><td>${i.rules.map(r => h`<div><a href="${i.tls ? 'https' : 'http'}://${r.host}${r.path}" target="_blank" rel="noopener">${r.host}${r.path === '/' ? '' : r.path}</a></div>`)}<span class="soft small">${i.ns}</span></td>${td('Führt zu', i.rules.map(r => h`<div>${r.service}, Port ${r.port}</div>`))}${td('HTTPS', i.tls ? 'Ja' : 'Nein')}<td class="acts"><button class="btn" data-act="delIngress" data-id="${open('ingress', i)}">Löschen</button></td></tr>`)) : h`<p class="soft">Noch keine Webadresse. Damit wird eine App unter einem Namen wie wiki.example.com erreichbar.</p>`}</section>`;
    },
  },
  einstellungen: {
    title: 'Einstellungen', icon: 'setup', nosearch: true, count: () => setupOpen() || '',
    tools: () => h`<div class="seg" role="group" aria-label="Bereich">${[['pruefen', 'Prüfen'], ['backup', 'Backup'], ['speicher', 'Speicher'], ['module', 'Module'], ['updates', 'Updates'], ['konto', 'Konto']].map(([k, t]) => h`<button data-act="setupTab" data-id="${k}" aria-pressed="${setupTab === k}">${t}</button>`)}</div>`,
    render: () => setupTab === 'backup' ? backupSettings() : setupTab === 'speicher' ? storageSettings() : setupTab === 'updates' ? updatesView() : setupTab === 'module' ? modulesView() : setupTab === 'konto' ? h`<section><h2>Konto</h2><div class="row">${btn('password', 'Passwort ändern')}</div></section><p class="soft small">Kubernetes ${S.version}</p>` : checksView(),
  },
};
const copyCmd = cmd => h`<div class="cmd"><pre class="out">${cmd}</pre><button class="btn" data-copy="${cmd}">Kopieren</button></div>`;
const checkRow = c => h`<li>${status(c.ok ? ['ok', 'Bereit'] : c.busy ? ['busy', 'Läuft'] : c.need ? ['bad', 'Fehlt'] : ['warn', 'Optional'])}<div><b>${c.title}</b><br><span class="soft">${c.ok ? c.good : c.text}</span>${!c.ok && c.cmd && h`<div style="margin-top:10px">${copyCmd(c.cmd)}</div>`}${!c.ok && c.html && h`<div style="margin-top:10px">${c.html}</div>`}</div></li>`;
function checksView() {
  const all = checks(), ok = all.filter(c => c.ok).length, install = all.filter(c => !c.ok && c.install);
  return h`<div class="summary"><h2 class="big ${setupOpen() ? 'attn' : 'fine'}">${ok} von ${all.length} Prüfungen in Ordnung</h2><div class="row">${btn('recheck', 'Erneut prüfen', { ic: 'again' })}</div></div>
    ${install.length > 0 && h`<section class="update"><h2>Fehlendes installieren</h2><p>Der Installer ergänzt nur, was fehlt: <b>${install.map(c => c.title).join(', ')}</b>. Er zeigt den Plan und fragt, bevor er etwas ändert. Führe ihn auf deinem Rechner aus, nicht auf einem Node.</p>${copyCmd(INSTALL)}<p class="soft">Nur prüfen, ohne etwas zu ändern:</p>${copyCmd(`${INSTALL} -s -- --check`)}</section>`}
    ${[...new Set(all.map(c => c.group))].map(g => h`<section><h2>${g}</h2><ul class="list even">${all.filter(c => c.group === g).map(checkRow)}</ul></section>`)}`;
}
function updatesView() {
  loadVersions();
  const busy = S.jobs.some(j => j.status === 'running'), newer = A?.apps?.filter(a => a.state === 'newer') || [];
  return h`<section class="update"><h2>TalosVirtManager</h2>${updateView()}<p class="soft">Von Hand geht es mit dem Installer. VMs und Apps laufen beim Aktualisieren weiter.</p>${copyCmd(INSTALL)}</section>
    <section class="update"><h2>Talos auf den Nodes</h2>${!S.setup.talosReady ? h`<p class="note">Dafür braucht die Oberfläche Zugriff auf die Talos-API, siehe „Prüfen“.</p>` : !T ? h`<p class="soft">Versionen werden abgefragt …</p>` : T.failed ? h`<p class="note bad">${T.failed}</p>` : h`<p>Neueste Version: <b>${T.latest || 'unbekannt'}</b>. Aktualisiere einen Node nach dem anderen und je Schritt höchstens eine Nebenversion.</p><ul class="list">${T.nodes.map(n => h`<li><div><b>${n.name}</b><br><span class="soft small">Installiert: ${n.version || 'unbekannt'}</span>${n.modules && h`<br><span class="soft small">Module: ${n.modules.join(', ') || 'keine'}</span>`}</div>${n.target ? h`<button class="btn main" data-act="talosUp" data-id="${n.name}/${n.target}" ${busy ? h`disabled` : ''}>Auf ${n.target} aktualisieren</button>` : status(['ok', 'Aktuell'])}</li>`)}</ul>`}<div class="row">${btn('talosCheck', 'Nach Talos-Versionen suchen')}</div></section>
    <section class="update"><h2>Apps</h2>${!A ? h`<p class="soft">Apps werden geprüft …</p>` : A.failed ? h`<p class="note bad">${A.failed}</p>` : !A.apps.length ? h`<p class="soft">Noch keine App.</p>` : h`<p>${newer.length ? `${newer.length === 1 ? 'Eine App hat' : `${newer.length} Apps haben`} eine neuere Version. Sichere vorher die Daten, vor allem bei Datenbanken.` : 'Keine neuere Version gefunden.'}</p><ul class="list">${A.apps.map(a => h`<li><div><b>${a.name}</b><br><span class="soft small">${a.containers.map(c => c.image).join(', ')}</span></div>${a.state === 'newer' ? h`<button class="btn main" data-act="appUp" data-id="${a.kind}/${a.ns}/${a.name}">Aktualisieren</button>` : status(a.state === 'current' ? ['ok', 'Aktuell'] : ['off', 'Nicht prüfbar'])}</li>`)}</ul>`}<div class="row">${btn('appCheck', 'Nach App-Updates suchen')}</div></section>`;
}
let X = null;
async function loadStorage() {
  if (vBusy.x) return;
  vBusy.x = true;
  try { const [a, b] = await Promise.all([api('GET', '/storage'), api('GET', '/storage/initiators').catch(() => ({ nodes: [] }))]); X = { ...a, ...b, at: Date.now() }; } catch (e) { X = { failed: e.message, items: [], nodes: [], at: Date.now() }; } finally { vBusy.x = false; draw(); }
}
function storageSettings() {
  if (!X || Date.now() - X.at > 10_000) loadStorage();
  if (!X) return h`<p class="soft">Speicher wird gelesen …</p>`;
  return h`${X.failed && h`<p class="note bad">${X.failed}</p>`}
    <section class="update"><h2>Externer Speicher</h2><p>Laufwerke und Ordner von deinem NAS. Beim Trennen bleiben die Daten dort erhalten.</p>
    ${X.items.length ? h`<ul class="list">${X.items.map(i => h`<li><div><b>${i.name}</b> <span class="soft small">${i.kind === 'iscsi' ? 'iSCSI' : 'NFS'}, ${i.use === 'vm' ? 'für VMs' : 'für Apps'}, ${i.ns}, ${bytes(i.size)}</span><br><span class="soft small">${i.source}</span>${i.usedBy.length > 0 && h`<br><span class="small">Verwendet von ${i.usedBy.join(', ')}</span>`}</div><button class="btn bad" data-act="storageDel" data-id="${i.id}" ${i.usedBy.length ? h`disabled` : ''}>Trennen</button></li>`)}</ul>` : h`<p class="soft">Noch nichts verbunden.</p>`}
    <div class="row" style="margin-top:12px">${btn('addIscsi', 'iSCSI verbinden', { ic: 'plus' })}${btn('addNfs', 'NFS-Freigabe verbinden', { ic: 'plus' })}</div></section>
    <section class="update"><h2>iSCSI auf den Nodes</h2>${!S.setup.talosReady ? h`<p class="note">Kennungen und Module liest die Oberfläche über die Talos-API, siehe „Prüfen“.</p>` : h`<p>Trage diese Kennungen am NAS beim iSCSI-Ziel als erlaubte Initiatoren ein.</p><ul class="list">${X.nodes.map(n => h`<li><div><b>${n.name}</b><br><span class="soft small">${n.iqn || 'Kennung nicht lesbar'}</span>${n.ready === false && h`<br><span class="err small">Modul iscsi-tools fehlt</span>`}</div><div class="row" style="flex:none">${n.iqn && h`<button class="btn" data-copy="${n.iqn}">Kopieren</button>`}${n.ready === false && h`<button class="btn main" data-act="modules" data-id="${n.name}">Module</button>`}</div></li>`)}</ul>`}</section>`;
}
function backupSettings() {
  if (!B) { loadBackup(); return h`<p class="soft">Backups werden gelesen …</p>`; }
  if (B.failed) return h`<p class="note bad">${B.failed}</p>`;
  if (!B.longhorn) return h`<section class="update"><h2>Longhorn fehlt</h2><p>${needLonghorn()}</p>${copyCmd(longhornCmd())}<p class="soft small">${afterLonghorn}</p></section>`;
  const t = B.target, can = B.items.filter(i => i.exists && !i.reason);
  return h`<section class="update"><h2>Ziel</h2><p>${!t.url ? 'Noch kein Ziel. Ein NAS (NFS oder SMB) oder ein S3-Speicher.' : h`${KIND[t.kind] || 'Ziel'}: <b>${where(t.url)}</b>`}</p>
      ${t.url && h`<p>${status(t.ready ? ['ok', 'Erreichbar'] : t.synced || t.error ? ['bad', 'Nicht erreichbar'] : ['busy', 'Wird geprüft'])}</p>`}${t.url && !t.ready && t.error && h`<p class="note bad">${bkHint(t.error)}</p><p class="soft small">Meldung: ${t.error}</p>`}
      <div class="row">${btn('bkTarget', t.url ? 'Ziel ändern' : 'Ziel einrichten', { cls: t.url ? '' : 'main' })}${t.url && btn('bkSync', 'Verbindung erneut prüfen')}</div></section>
    <section class="update"><h2>Zeitplan</h2><p>${B.plan?.on ? `${planText(B.plan)}. Je VM oder Volume bleiben ${B.plan.keep} Stände.` : 'Aus. Backups laufen nur, wenn du sie startest.'}</p>${B.plan?.on && h`<p class="soft small">${can.filter(i => i.planned).length} von ${can.length} sind dabei.</p>`}<div class="row">${btn('bkPlan', 'Zeitplan ändern', { off: !t.url })}</div></section>`;
}
// Mit fremdem Speicher installiert der Installer Longhorn nur auf ausdrücklichen Wunsch.
const longhornCmd = () => (S.setup.storage ? `${INSTALL} -s -- --longhorn` : INSTALL);
const needLonghorn = () => `${S.setup.storage ? `Dein Cluster nutzt bisher ${S.classes.map(c => c.name).join(', ')}. Damit lassen sich keine Backups erstellen. ` : ''}Longhorn überträgt die Festplatten auf dein NAS oder in den S3-Speicher. Dieser Befehl ${S.setup.storage ? 'installiert es zusätzlich, der vorhandene Speicher bleibt' : 'richtet es ein'}:`;
const afterLonghorn = 'Danach unter „Prüfen“ die Nodes vorbereiten. Ein Node startet dabei einmal neu. Gesichert werden nur Festplatten, die in Longhorn liegen, also neue VMs und Volumes mit dieser Speicherklasse.';
/** Häufige Meldungen von Longhorn in Klartext. */
const bkHint = m => /permission denied|access denied/i.test(m) ? 'Das NAS verweigert den Zugriff. Prüfe, ob alle Node-Adressen schreiben dürfen.'
  : /logon|STATUS_ACCESS|error\(13\)/i.test(m) ? 'Benutzername oder Passwort wird abgelehnt.'
  : /timed? ?out|no route|unreachable|refused/i.test(m) ? 'Das Ziel antwortet nicht. Prüfe Adresse, Firewall und ob der Dienst eingeschaltet ist.'
  : /no such file|not exist|bad share|NoSuchBucket/i.test(m) ? 'Diesen Pfad, diese Freigabe oder diesen Bucket gibt es nicht.' : 'Longhorn kann das Ziel nicht verwenden.';
let setupTab = 'pruefen', T = null, A = null, N = null, vBusy = {};
/** Optionale Talos-Module je Node. Was hier installiert ist, nimmt jedes Talos-Update mit. */
function modulesView() {
  if (!S.setup.talosReady) return h`<p class="note">Dafür braucht die Oberfläche Zugriff auf die Talos-API, siehe „Prüfen“.</p>`;
  if (!T) loadVersions();
  const busy = S.jobs.some(j => j.status === 'running');
  return h`<section class="update"><h2>Talos-Module</h2><p>Zusätzliche Treiber und Dienste für deine Nodes. Installierte Module nimmt jedes Talos-Update mit.</p><ul class="list">${S.nodes.map(n => h`<li><div><b>${n.name}</b><br><span class="soft small">${T?.nodes?.find(x => x.name === n.name)?.modules?.join(', ') || (T ? 'Keine Module' : 'Module werden gelesen …')}</span></div><button class="btn" data-act="modules" data-id="${n.name}" ${busy ? h`disabled` : ''}>Module hinzufügen</button></li>`)}</ul></section>`;
}
/** Antworten aus dem Internet erst holen, wenn man sie sieht. */
async function fetchInto(key, path, set) {
  if (vBusy[key]) return; vBusy[key] = true;
  try { set(await api('GET', path)); } catch (e) { set({ failed: e.message }); }
  vBusy[key] = false; draw();
}
function loadVersions(force) {
  const q = force ? '?neu=1' : '';
  if (S.setup.talosReady && (force || !T)) fetchInto('t', `/talos/versions${q}`, x => { T = x; });
  if (force !== 'talos' && (force || !A)) fetchInto('a', `/apps/updates${q}`, x => { A = x; });
}
const INSTALL = 'curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash';
function checks() {
  const s = S.setup;
  if (!N) fetchInto('n', '/internet', x => { N = x; });
  const down = (N?.hosts || []).filter(x => !x.ok).map(x => x.host), notReady = S.nodes.filter(n => !n.ready).map(n => n.name);
  return [
    { group: 'Nodes', title: 'Alle Nodes erreichbar', need: true, ok: !notReady.length, good: `${S.nodes.length} Nodes sind bereit.`, text: `Nicht bereit: ${notReady.join(', ')}. Prüfe Strom, Netzwerk und die Konsole des Rechners.` },
    { group: 'Virtuelle Maschinen', install: true, title: 'KubeVirt', ok: s.kubevirt, need: true, good: 'VMs können laufen.', text: 'Wird für virtuelle Maschinen gebraucht. Der Installer richtet es ein.', cmd: INSTALL },
    { group: 'Virtuelle Maschinen', install: true, title: 'CDI', ok: s.cdi, need: true, good: 'Abbilder werden automatisch geladen.', text: 'Lädt Betriebssystem-Abbilder für VMs. Der Installer richtet es ein.', cmd: INSTALL },
    { group: 'Virtuelle Maschinen', title: 'Hardware-Virtualisierung', ok: s.kvm, need: s.kubevirt, good: `Verfügbar auf ${S.nodes.filter(n => n.kvm).length} von ${S.nodes.length} Nodes.`, text: 'Kein Node meldet KVM. Schalte im BIOS Intel VT-x oder AMD-V ein. Läuft Talos selbst als VM, muss dort verschachtelte Virtualisierung aktiv sein.' },
    { group: 'Speicher und Backup', install: true, title: 'Speicherklasse', ok: s.storage, need: true, good: s.defaultClass ? 'Vorhanden, mit Standard.' : 'Vorhanden, aber keine ist als Standard gesetzt. Wähle sie beim Anlegen aus.', text: 'Ohne Speicher gibt es keine Festplatten für VMs. Der Installer richtet Longhorn ein.', cmd: INSTALL },
    { group: 'Nodes', title: 'Talos-API', ok: s.talosReady, need: true, good: 'Neustart, Upgrade und Konfiguration der Nodes sind möglich.', text: s.talosApi ? 'Freigeschaltet, der Zugang wird gerade angelegt. Das dauert ein bis zwei Minuten.' : 'Muss auf den Steuerungs-Nodes freigeschaltet werden. Der Installer macht das, wenn talosctl auf deinem Rechner eingerichtet ist. Von Hand geht es so:', cmd: s.talosApi ? null : `talosctl -n ${S.nodes.filter(n => n.controlPlane).map(n => n.ip).join(',') || 'STEUERUNGS-NODE'} patch machineconfig -p '{"machine":{"features":{"kubernetesTalosAPIAccess":{"enabled":true,"allowedRoles":["os:admin"],"allowedKubernetesNamespaces":["talos-virt-manager"]}}}}'` },
    { group: 'Komfort', install: true, title: 'Zwischenablage in der Konsole', ok: s.sidecar, good: 'Lässt sich je VM einschalten.', text: 'Text zwischen dir und VMs mit grafischer Oberfläche kopieren. Der Installer schaltet dafür die KubeVirt-Funktion „Sidecar“ ein. Wer VMs anlegen darf, kann damit auch eigene Hilfsprogramme neben einer VM starten.', cmd: INSTALL },
    ...(R?.nodes?.length ? [{ group: 'Nodes', title: 'Nodes vorbereitet', need: true, ok: R.nodes.every(n => !n.config && !n.restart && !n.error), good: 'Alle Nodes haben, was Speicher und Messwerte brauchen.', busy: R.rollout?.state === 'running', text: prepText(), html: prepButtons() }] : []),
    { group: 'Speicher und Backup', title: 'Snapshots', ok: s.snapshots && s.snapshotClass, good: 'VMs lassen sich sichern und zurücksetzen.', text: 'Braucht einen Speicher, der Snapshots kann. Mit Longhorn aus dem Installer ist das dabei.' },
    { group: 'Komfort', install: true, title: 'Messwerte', ok: s.metrics, good: 'Auslastung der Nodes wird gemessen.', text: 'Ohne metrics-server zeigt die Oberfläche statt der Auslastung die reservierten Mengen. Der Installer richtet ihn ein.', cmd: INSTALL },
    ...(B && !B.failed && !B.longhorn && s.storage ? [{ group: 'Speicher und Backup', title: 'Longhorn für Backups', ok: false, text: 'Mit dem jetzigen Speicher gibt es keine Backups. Dieser Befehl installiert Longhorn zusätzlich:', cmd: longhornCmd() }] : [
    { group: 'Speicher und Backup', title: 'Backup-Ziel', ok: Boolean(B?.target?.url && B.target.ready), good: 'Backups sind möglich.', text: B?.target?.url ? `Das Ziel ist nicht erreichbar. ${B.target.error || ''}` : 'Noch kein Ziel eingerichtet. Ohne Backup sind Daten bei einem Ausfall weg.', html: h`<a class="btn" href="#backup">Zu den Backups</a>` }]),
    ...(B?.target?.url ? [{ group: 'Speicher und Backup', title: 'Automatisches Backup', ok: Boolean(B.plan?.on), good: 'Läuft nach Zeitplan.', text: 'Ohne Zeitplan entstehen Backups nur von Hand.', html: h`<a class="btn" href="#backup">Zum Backup</a>` }] : []),
    { group: 'Netzwerk', title: 'Internetzugang', ok: Boolean(N?.hosts) && !down.length, busy: !N, need: Boolean(down.length), good: 'Alle Quellen für Downloads und Updates sind erreichbar.', text: !N ? 'Wird geprüft …' : N.failed ? N.failed : `Nicht erreichbar: ${down.join(', ')}. Prüfe DNS, Firewall und Proxy.` },
    { group: 'Netzwerk', title: 'Eigene IP per DHCP', ok: Boolean(s.dhcp), good: 'Apps mit „Eigene Adresse“ bekommen ihre IP vom Router.', text: 'Ohne diesen Zusatz braucht „Eigene Adresse“ einen eigenen Load Balancer. Dieser Befehl richtet die Vergabe per DHCP ein:', cmd: `${INSTALL} -s -- --dhcp` },
    { group: 'Netzwerk', title: 'Webadressen (Ingress)', ok: S.ingressClasses.length > 0, good: `Vorhanden: ${S.ingressClasses.join(', ')}.`, text: 'Ohne Ingress-Controller sind Apps nur über Port oder eigene Adresse erreichbar, nicht unter einem Namen. Dieser Befehl richtet Traefik ein:', cmd: `${INSTALL} -s -- --ingress` },
  ];
}
function prepText() {
  const r = R.rollout, a = R.nodes.filter(n => n.config || n.restart), b = a.filter(n => n.restart).length, e = R.nodes.find(n => n.error);
  if (r?.state === 'running') return `Läuft. Noch ${a.length} von ${R.nodes.length} Nodes.`;
  if (r?.state === 'failed') return `Angehalten. ${r.message}`;
  if (!a.length && e) return `${e.name}: ${e.error}`;
  return `${a.length} von ${R.nodes.length} Nodes ${a.length === 1 ? 'fehlt' : 'fehlen'} noch Einstellungen für Speicher oder Messwerte${b ? `. ${b === 1 ? 'Einer startet' : `${b} starten`} dabei einmal neu, nacheinander` : ', ohne Neustart'}.`;
}
const prepButtons = () => R.rollout?.state === 'running' ? btn('stopPrepare', 'Anhalten') : btn('prepare', R.rollout ? 'Erneut versuchen' : 'Nodes vorbereiten', { cls: 'main' });
const meter = (m, t) => { const v = Math.min(100, m.used / m.total * 100 || 0); return h`<div class="meter ${v > 90 ? 'hot' : ''}"><span class="small">${t}</span><i style="--v:${v}%"></i></div>`; };
function reach(s) {
  const ip = S.nodes.find(n => n.ready)?.ip || 'NODE-IP';
  return s.ports.map(p => s.type === 'LoadBalancer' ? s.external.length ? `${s.external[0]}:${p.port}` : 'Wartet auf Adresse' : s.type === 'NodePort' ? `${ip}:${p.node}` : `${s.name}.${s.ns}:${p.port}`);
}

/** „Öffnen“ führt zur Weboberfläche. Ist die App noch nicht erreichbar, legt derselbe Platz die Freigabe an. */
function openBtn(a) {
  const url = openUrl(a, S);
  if (url) return h`<a class="btn main" href="${url}" target="_blank" rel="noopener" title="${url}">${icon('external')}Öffnen</a>`;
  return hasWeb(a) && h`<button class="btn" data-act="shareApp" data-id="${open('app', a)}" title="Noch nicht im Netzwerk erreichbar">${icon('net')}Freigeben</button>`;
}

const shareKind = { ClusterIP: 'Nur im Cluster', NodePort: 'Im Netzwerk', LoadBalancer: 'Eigene Adresse' };
const smallBtn = (act, id, label, cls = '') => h`<button class="btn ${cls}" data-act="${act}" data-id="${id}">${label}</button>`;
/** Freigaben und Webadressen einer App, direkt in ihren Details. */
function sharesSection(a) {
  const own = S.services.filter(s => s.ns === a.ns && s.targets.includes(a.name)), names = own.map(s => s.name);
  const web = S.ingresses.filter(i => i.ns === a.ns && i.rules.some(r => names.includes(r.service)));
  return h`<section><h2>Freigaben</h2>${own.length ? h`<ul class="list">${own.map(s => h`<li><div><b>${s.name}</b> <span class="soft small">${shareKind[s.type] || s.type}</span>${reach(s).map(x => h`<br><span class="small">${x}</span>`)}</div><div class="row">${smallBtn('shareEdit', s.name, 'Bearbeiten')}${smallBtn('shareDel', s.name, 'Löschen', 'bad')}</div></li>`)}</ul>` : h`<p class="soft">Nicht freigegeben.</p>`}<div class="row" style="margin-top:12px">${btn('shareApp', 'Neue Freigabe', { ic: 'plus' })}</div></section>
    <section><h2>Webadressen</h2>${web.length ? h`<ul class="list">${web.map(i => h`<li><div>${i.rules.map(r => h`<a href="${i.tls ? 'https' : 'http'}://${r.host}${r.path}" target="_blank" rel="noopener">${r.host}</a>`)}</div><div class="row">${smallBtn('addressDel', i.name, 'Löschen', 'bad')}</div></li>`)}</ul>` : h`<p class="soft">Keine Webadresse.</p>`}
    ${S.ingressClasses.length ? h`<div class="row" style="margin-top:12px">${btn('addressAdd', 'Webadresse hinzufügen', { ic: 'plus' })}</div>` : h`<p class="note">Für Namen statt IP und Port fehlt ein Ingress-Controller. Dieser Befehl richtet ihn auf deinem Rechner ein:</p>${copyCmd(`${INSTALL} -s -- --ingress`)}`}</section>`;
}

// Detailbereich
const facts = rows => h`<dl class="facts">${rows.filter(r => r && r[1] !== undefined && r[1] !== '').map(([k, v]) => h`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;
const lookup = { vm: 'vms', app: 'apps', node: 'nodes', volume: 'volumes', service: 'services', ingress: 'ingresses' };
function find(id) { const [type, ns, name, kind] = id.split('|'); return [type, (type === 'backup' ? B?.items : S[lookup[type]])?.find(o => o.name === name && (type === 'node' || o.ns === ns) && (!kind || o.kind === kind))]; }
const DETAIL = {
  vm(v) {
    const on = v.status === 'Running', off = v.status === 'Stopped';
    return [vmStatus(v), h`<div class="row">${on ? h`${btn('screen', 'Konsole', { ic: 'vm', cls: 'main' })}${btn('textcon', 'Textkonsole', { ic: 'text' })}${btn('stop', 'Herunterfahren', { ic: 'stop' })}${btn('restart', 'Neu starten', { ic: 'again' })}${v.paused ? btn('unpause', 'Fortsetzen', { ic: 'play' }) : btn('pause', 'Pausieren', { ic: 'pause' })}` : off ? btn('start', 'Starten', { ic: 'play', cls: 'main' }) : btn('kill', 'Sofort ausschalten', { ic: 'stop' })}</div>
      ${v.message && !on && !off && h`<p class="note">${v.message}</p>`}${v.restartRequired && h`<p class="note">Eine Änderung gilt erst nach „Neu starten“.</p>`}
      ${facts([['System', v.os || 'Unbekannt'], ['Größe', `${v.cores} ${v.cores === 1 ? 'Kern' : 'Kerne'}, ${bytes(v.memory)}`], ['Node', v.node], ['Adresse', v.ip], ['Zwischenablage', v.clipboard ? on && !v.clipboardActive ? 'Aktiv nach dem Neustart' : 'Wird abgeglichen' : 'Nicht eingerichtet'], ['CPU genutzt', v.use && meter({ used: v.use.cpu, total: v.cores }, `${num(v.use.cpu)} von ${num(v.cores)} Kernen`)], ['Speicher genutzt', v.use && meter({ used: v.use.mem, total: v.memory }, `${bytes(v.use.mem)} von ${bytes(v.memory)}`)], ['Gast-Agent', on ? v.agent ? 'Verbunden' : 'Nicht verbunden' : undefined], ['Angelegt', ago(v.created)]])}
      ${on && S.setup.metrics && h`<section class="live-graphs"><div class="gh"><h2>Statistik</h2>${rangeSeg()}</div>${figures(`${v.ns}/${v.name}`, true)}</section>`}
      <div class="row">${btn('resize', 'Größe ändern')}${btn('clipboard', 'Zwischenablage')}${on && btn('migrate', 'Auf anderen Node umziehen', { off: !v.migratable || v.migrating || S.nodes.length < 2, title: v.migratable ? '' : v.migrateReason || 'Diese VM kann nicht im laufenden Betrieb umziehen.' })}</div>
      ${on && !v.migratable && h`<p class="soft small">Umzug im laufenden Betrieb geht nur, wenn alle Festplatten auf mehreren Nodes gleichzeitig nutzbar sind.</p>`}
      <section><h2>Festplatten</h2><ul class="list">${v.disks.map(d => h`<li><div><b>${d.claim}</b><br><span class="soft small">${d.iso ? 'ISO, ' : ''}${bytes(d.size)}${d.progress !== undefined && d.phase !== 'Succeeded' ? `, Abbild lädt: ${Math.round(d.progress)} %` : ''}</span></div>${d.name !== 'system' && h`<button class="btn" data-act="diskDel" data-id="${d.name}">${d.iso ? 'Auswerfen' : 'Trennen'}</button>`}</li>`)}</ul><div class="row" style="margin-top:12px">${btn('diskAdd', 'Festplatte hinzufügen', { ic: 'plus' })}</div></section>
      ${S.setup.snapshots && h`<section><h2>Snapshots</h2>${v.snapshots.length ? h`<ul class="list">${v.snapshots.map(s => h`<li><div><b>${s.name}</b><br>${s.error ? h`<span class="err small">${s.error}</span>` : h`<span class="soft small">${s.ready ? ago(s.created) : 'Wird erstellt'}</span>`}</div><button class="btn" data-act="restore" data-id="${s.name}" ${!off || !s.ready ? h`disabled title="Dafür muss die VM ausgeschaltet sein"` : ''}>Zurücksetzen</button><button class="btn icon bad" data-act="delSnap" data-id="${s.name}" aria-label="Snapshot ${s.name} löschen">${icon('x')}</button></li>`)}</ul>` : h`<p class="soft">Noch kein Snapshot.</p>`}<p style="margin-top:12px">${btn('snapshot', 'Snapshot anlegen')}</p></section>`}
      ${S.setup.longhorn && B?.longhorn && (() => { const i = B.items.find(x => x.kind === 'vm' && x.ns === v.ns && x.name === v.name), g = i && good(i); return h`<section><h2>Backup</h2><p class="soft">${!B.target.url ? h`Noch kein Ziel eingerichtet. <a href="#backup">Backup einrichten</a>` : !i ? 'Wird gleich angezeigt.' : g ? `Zuletzt ${ago(g.at)} auf ${KIND[B.target.kind] || 'das Ziel'} gesichert.` : i.reason || 'Noch kein Backup.'}</p>${B.target.url && i && h`<p style="margin-top:12px"><button class="btn" data-open="${open('backup', i)}">Backups ansehen</button></p>`}</section>`; })()}
      <div class="row">${btn('yaml', 'YAML anzeigen')}${btn('delVm', 'VM löschen', { cls: 'bad' })}</div>`];
  },
  app(a) {
    const svc = shares(a, S.services);
    return [appStatus(a), h`<div class="row">${openBtn(a)}${btn('restartApp', 'Neu starten', { ic: 'again' })}${btn('imageApp', 'Version ändern')}${a.kind !== 'daemonset' && btn('scaleApp', 'Skalieren')}</div>
      ${a.problem && h`<p class="note bad">${a.problem.message || a.problem.reason}</p>`}
      ${facts([['Art', kindName[a.kind]], ['Image', a.images.map(i => h`<div>${i.image}</div>`)], ['Instanzen', `${a.ready} von ${a.want} bereit`], ['Angelegt', ago(a.created)]])}
      ${sharesSection(a)}
      <section><h2>Instanzen</h2>${a.pods.length ? h`<ul class="list">${a.pods.map(p => h`<li><div><b>${p.name}</b><br><span class="soft small">${p.node || 'Noch kein Node'}, ${p.ready ? 'bereit' : p.phase === 'Terminating' ? 'wird beendet' : 'nicht bereit'}${p.restarts ? `, ${p.restarts} Neustarts` : ''}</span></div><button class="btn" data-act="logs" data-id="${p.name}">Protokoll</button></li>`)}</ul>` : h`<p class="soft">Keine laufende Instanz.</p>`}</section>
      ${a.env.length > 0 && h`<section><h2>Umgebungsvariablen</h2>${facts(a.env.map(e => [e.name, /pass|secret|token|key/i.test(e.name) ? '••••••' : e.value || '(leer)']))}</section>`}
      <div class="row">${btn('yaml', 'YAML anzeigen')}${btn('delApp', 'App löschen', { cls: 'bad' })}</div>`];
  },
  node(n) {
    const t = S.setup.talosReady, busy = nodeStatus(n)[0] === 'busy', o = { off: !t || busy };
    return [nodeStatus(n), h`${facts([['Aufgabe', n.controlPlane ? 'Steuerung' : 'Arbeit'], ['Adresse', n.ip], ['Talos', n.talos || n.os], ['Kubernetes', n.kubelet], ['Kernel', n.kernel], ['Hardware-Virtualisierung', n.kvm ? 'Verfügbar' : 'Nicht verfügbar'], [n.measured ? 'CPU genutzt' : 'CPU reserviert', meter(n.cpu, `${num(n.cpu.used)} von ${num(n.cpu.total)} Kernen`)], [n.measured ? 'Speicher genutzt' : 'Speicher reserviert', meter(n.mem, `${bytes(n.mem.used)} von ${bytes(n.mem.total)}`)]])}
      <section><h2>Wartung</h2><div class="row">${n.cordoned ? btn('uncordon', 'Freigeben', { cls: 'main', off: busy }) : btn('cordon', 'Sperren', { off: busy, title: 'Keine neuen Aufgaben annehmen' })}${btn('drain', 'Räumen', { off: busy || S.nodes.length < 2, title: 'Alle Aufgaben auf andere Nodes verschieben' })}${btn('reboot', 'Neu starten', { ...o, ic: 'again' })}${btn('upgrade', 'Talos aktualisieren', o)}${btn('shutdown', 'Herunterfahren', { ...o, cls: 'bad', ic: 'stop' })}</div></section>
      ${t ? h`<section><h2>Talos</h2><div class="row">${btn('services', 'Dienste')}${btn('dmesg', 'Systemprotokoll')}${btn('config', 'Konfiguration ansehen')}${btn('patch', 'Konfiguration ändern')}</div></section>` : h`<p class="note">Neustart, Upgrade und Konfiguration brauchen Zugriff auf die Talos-API. <a href="#einstellungen">Zu den Einstellungen</a></p>`}
      <section><h2>Läuft hier</h2>${n.blocks.some(b => b.type !== 'system') ? h`<ul class="list">${n.blocks.filter(b => b.type !== 'system').map(b => h`<li><div><b>${b.name}</b><br><span class="soft small">${b.type === 'vm' ? 'VM' : 'App'}, ${bytes(b.mem)} reserviert</span></div><button class="btn" data-find="${b.type}|${b.ns}|${b.name}">Ansehen</button></li>`)}</ul>` : h`<p class="soft">Nur Systemdienste.</p>`}</section>`];
  },
  volume: v => [volStatus(v), h`${facts([['Größe', bytes(v.size)], ['Verwendet von', v.usedBy.join(', ') || 'Niemandem'], ['Speicherklasse', v.class], ['Zugriff', v.shared ? 'Von mehreren Nodes gleichzeitig' : 'Von einem Node'], ['Angelegt', ago(v.created)]])}
    <div class="row">${btn('grow', 'Vergrößern', { off: !v.expandable || v.phase !== 'Bound', title: v.expandable ? '' : 'Die Speicherklasse erlaubt kein Vergrößern.' })}${btn('yaml', 'YAML anzeigen')}${btn('delVolume', 'Volume löschen', { cls: 'bad', off: v.usedBy.length > 0, title: v.usedBy.length ? 'Wird noch verwendet' : '' })}</div>`],
  backup(i) {
    const t = B.target, busy = bkStatus(i)[0] === 'busy';
    return [bkStatus(i), h`${i.exists && !i.reason && h`<div class="row">${btn('bkRun', 'Jetzt sichern', { ic: 'safe', cls: 'main', off: !t.ready || busy })}</div>`}
      ${i.reason && h`<p class="note">Lässt sich nicht sichern: ${i.reason}</p>`}${!i.exists && h`<p class="note">Das gibt es in diesem Cluster nicht mehr. Du kannst es aus einem Backup wiederherstellen.</p>`}${!t.ready && h`<p class="note bad">Das Backup-Ziel ist gerade nicht erreichbar.</p>`}
      ${facts([['Art', i.kind === 'vm' ? 'VM mit allen Festplatten und Einstellungen' : 'Volume'], ['Größe', bytes(i.size)], ['Automatisch', i.exists && !i.reason ? i.planned ? planText(B.plan) : 'Nein' : undefined]])}
      <section><h2>Stände</h2>${i.sets.length ? h`<ul class="list">${i.sets.map(s => h`<li><div><b>${moment(s.at)}</b><br>${s.state === 'done' ? h`<span class="soft small">${s.by === 'auto' ? 'Automatisch' : 'Von Hand'}${s.foreign ? ', aus einem anderen Cluster' : ''}, ${bytes(s.size)}</span>` : status(s.state === 'running' ? ['busy', `Wird übertragen, ${s.progress} %`] : s.state === 'deleting' ? ['busy', 'Wird gelöscht'] : ['bad', s.state === 'partial' ? 'Unvollständig' : 'Fehlgeschlagen'])}${s.error && h`<br><span class="small">${s.error}</span>`}</div>${s.state === 'done' && h`<button class="btn" data-act="bkRestore" data-id="${s.id}" ${!t.ready ? h`disabled` : ''}>Wiederherstellen</button>`}${['done', 'bad', 'partial'].includes(s.state) && h`<button class="btn icon bad" data-act="bkDelete" data-id="${s.id}" aria-label="Backup vom ${moment(s.at)} löschen" ${!t.ready ? h`disabled` : ''}>${icon('x')}</button>`}</li>`)}</ul>` : h`<p class="soft">Noch kein Backup.</p>`}</section>`];
  },
  service: s => [null, h`${facts([['Führt zu', s.targets.join(', ') || 'Keinem bekannten Ziel'], ['Adresse', reach(s).map(x => h`<div>${x}</div>`)], ['Im Cluster', s.ip], ['Ports', s.ports.map(p => h`<div>${p.port} zu ${p.target}, ${p.protocol}</div>`)], ['Angelegt', ago(s.created)]])}<div class="row">${btn('yaml', 'YAML anzeigen')}${btn('editService', 'Bearbeiten')}${btn('delService', 'Freigabe löschen', { cls: 'bad', off: s.system })}</div>`],
};
const VIEWS_ICON = { vm: 'vm', app: 'app', node: 'node', volume: 'disk', service: 'net', backup: 'safe' };
function drawPanel() {
  if (!panel) return;
  const [type, o] = find(panel);
  if (!o) { $('panel').close(); return; }
  const [st, body] = DETAIL[type](o), out = String(h`<div class="dh">${type === 'vm' ? osBadge(o.os) : chip(VIEWS_ICON[type], type === 'app')}<div><h2>${o.name}</h2>${st && status(st)}${o.ns && h`<span class="soft small">Bereich ${o.ns}</span>`}</div><button class="btn icon" data-closepanel aria-label="Schließen">${icon('x')}</button></div><div class="db">${body}</div>`);
  if (out === panelKey) return;
  const top = $('panel').scrollTop, f = focusKey($('panel')); panelKey = out; $('panel').innerHTML = out; $('panel').scrollTop = top; refocus($('panel'), f);
}
function openPanel(id) { panel = id; panelKey = ''; drawPanel(); if (panel && !$('panel').open) $('panel').showModal(); $('panel').scrollTop = 0; }
$('panel').addEventListener('close', () => { panel = null; });

// Beim Neuzeichnen bleibt der Tastaturfokus auf demselben Knopf.
const focusKey = root => { const a = document.activeElement; return root.contains(a) && [a.dataset.act, a.dataset.id, a.dataset.open, a.dataset.find]; };
const refocus = (root, k) => { if (k) [...root.querySelectorAll('button')].find(b => [b.dataset.act, b.dataset.id, b.dataset.open, b.dataset.find].every((x, i) => x === k[i]))?.focus({ preventScroll: true }); };

let topKey = '';
function drawTop() {
  const bad = problems(), run = S.jobs.filter(j => j.status === 'running'), dark = document.documentElement.dataset.theme !== 'light', update = U?.latest && !U.installing;
  const out = String(h`${S.jobs.length > 0 && h`<details class="menu" name="top"><summary class="btn" aria-label="Laufende Arbeiten: ${run.length}" title="Laufende Arbeiten">${icon('tasks')}${run.length > 0 && h`<em class="run">${run.length}</em>`}</summary><div>${run.length ? h`<ul>${run.map(j => h`<li><b>${j.title}: ${j.node}</b><span class="small">${j.log.trim().split('\n').pop()}</span></li>`)}</ul>` : h`<p>Gerade läuft keine Arbeit.</p>`}</div></details>`}
    <details class="menu" name="top"><summary class="btn" aria-label="Meldungen: ${bad.length}" title="Meldungen">${icon('bell')}${bad.length > 0 && h`<em>${bad.length}</em>`}</summary><div>${bad.length ? bad.slice(0, 8).map(([s, t, , o]) => o && o[0] !== '#' ? h`<button data-open="${o}"><b>${t}</b><br><span class="small">${s[1]}</span></button>` : h`<button data-act="goto" data-id="${o || '#speicher'}"><b>${t}</b><br><span class="small">${s[1]}</span></button>`) : h`<p>Alles in Ordnung.</p>`}</div></details>
    <details class="menu" name="top"><summary class="btn" aria-label="Hilfe${update ? ': Update verfügbar' : ''}" title="Hilfe">${icon('help')}${update && h`<em class="run">1</em>`}</summary><div>
      <p class="mh">${U?.current ? `Version ${U.current}` : 'TalosVirtManager'}<small>${demo ? 'Demo mit Beispieldaten' : `Kubernetes ${S.version}`}</small></p>
      <a href="#einstellungen" data-act="setupTab" data-id="updates">${update ? `Auf ${U.latest} aktualisieren` : 'Versionen und Updates'}</a>
      <a href="https://github.com/dhartmann1979/TalosVirtManager/blob/main/docs/HANDBUCH.md" target="_blank" rel="noopener">Handbuch</a>
      <button data-act="legal">Info und Rechtliches</button></div></details>
    <details class="menu" name="top"><summary class="btn avatar" aria-label="Konto" title="Konto">A</summary><div>
      <p class="mh">Administrator<small>Angemeldet an diesem Cluster</small></p>
      <button data-act="theme">${dark ? 'Helles Design' : 'Dunkles Design'}</button><button data-act="password">Passwort ändern</button>${!demo && h`<button data-act="logout">Abmelden</button>`}</div></details>`);
  if (out === topKey) return;
  const box = $('icons'), was = box.querySelector('details[open] > summary')?.title, f = focusKey(box); topKey = out; box.innerHTML = out; if (was) { const d = box.querySelector(`summary[title="${was}"]`); if (d) d.parentElement.open = true; } refocus(box, f);
}
function drawBar() {
  const job = S.jobs.find(j => j.status === 'running'), ready = S.nodes.filter(x => x.ready).length;
  put($('stat'), h`<a href="#nodes" class="${ready < S.nodes.length ? 'bad' : ''}">${ready}/${S.nodes.length} Nodes</a><a href="#vms">${S.vms.filter(v => v.status === 'Running').length}/${S.vms.length} VMs</a>${job && h`<span class="status busy">${job.title}: ${job.node}</span>`}${demo && h`<span class="demo">Demo</span>`}`);
}
function drawHits() {
  const q = $('find').value.trim().toLowerCase(), box = $('hits'); box.hidden = !q || !S; if (box.hidden) return;
  const all = [['vm', 'VM', S.vms, 'vm'], ['app', 'App', S.apps.filter(a => !a.system), 'app'], ['node', 'Node', S.nodes, 'node'], ['volume', 'Volume', S.volumes.filter(v => !v.system), 'disk'], ['service', 'Freigabe', S.services.filter(s => !s.system), 'net']];
  const hits = all.flatMap(([type, what, list, ic]) => list.filter(o => [o.name, o.ns, o.ip, o.os, ...(o.external || [])].some(x => String(x ?? '').toLowerCase().includes(q))).map(o => [type, what, o, ic])).sort((a, b) => b[2].name.startsWith(q) - a[2].name.startsWith(q)).slice(0, 8);
  put(box, hits.length ? hits.map(([type, what, o, ic]) => h`<button data-open="${open(type, o)}">${icon(ic)}<b>${o.name}</b><span class="soft small">${what}${o.ns ? `, ${o.ns}` : ''}</span></button>`) : h`<p>Nichts gefunden.</p>`);
}
$('find').addEventListener('input', drawHits); $('find').addEventListener('focus', drawHits);
$('find').addEventListener('keydown', e => { if (e.key === 'Enter') $('hits').querySelector('button')?.click(); if (e.key === 'ArrowDown') { e.preventDefault(); $('hits').querySelector('button')?.focus(); } if (e.key === 'Escape') { $('find').value = ''; drawHits(); } });
$('hits').addEventListener('keydown', e => { const b = document.activeElement, n = e.key === 'ArrowDown' ? b.nextElementSibling : e.key === 'ArrowUp' ? b.previousElementSibling || $('find') : null; if (n) { e.preventDefault(); n.focus(); } if (e.key === 'Escape') { $('hits').hidden = true; $('find').focus(); } });
document.addEventListener('keydown', e => { if (e.key === '/' && !e.target.closest('input,textarea,select,[contenteditable],#desk,dialog') && $('desk').hidden && !$('shell').hidden) { e.preventDefault(); $('find').focus(); } });
document.addEventListener('click', e => { const more = document.querySelector('#nav .more[open]'); if (more && (!more.contains(e.target) || e.target.closest('a'))) more.open = false; });
document.addEventListener('click', e => { if (!e.target.closest('#finder') || e.target.closest('#hits button')) $('hits').hidden = true; for (const d of document.querySelectorAll('#icons details[open]')) if (!d.contains(e.target) || e.target.closest('.menu>div button, .menu>div a')) d.open = false; });

const MAIN = ['uebersicht', 'vms', 'apps', 'nodes'];
const GROUPS = { vms: 'Betrieb', nodes: 'Infrastruktur', einstellungen: 'System' };
function draw() {
  if (!S) return;
  const id = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'uebersicht', v = VIEWS[id];
  if (id !== view) { view = id; last = ''; $('search').value = ''; scrollTo(0, 0); }
  document.title = `${v.title} – TalosVirtManager`; $('title').textContent = v.title; $('search').hidden = Boolean(v.nosearch);
  const nav = String(h`<div class="brand"><img src="icon.svg" alt="">TalosVirtManager</div>${Object.entries(VIEWS).map(([k, x]) => h`${GROUPS[k] && h`<p class="grp">${GROUPS[k]}</p>`}<a class="${MAIN.includes(k) ? '' : 'sec'}" href="#${k}" ${k === id ? h`aria-current="page"` : ''}>${icon(x.icon)}${x.nav || x.title}<span class="count">${x.count?.()}</span></a>`)}<details class="more"><summary class="${MAIN.includes(id) ? '' : 'on'}">${icon('more')}Mehr</summary><div>${Object.entries(VIEWS).filter(([k]) => !MAIN.includes(k)).map(([k, x]) => h`<a href="#${k}" ${k === id ? h`aria-current="page"` : ''}>${icon(x.icon)}${x.title}</a>`)}</div></details><div class="grow"></div>`);
  if ($('nav').dataset.k !== nav) { $('nav').dataset.k = nav; $('nav').innerHTML = nav; if ($('nav').scrollWidth > $('nav').clientWidth) $('nav').querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  drawTop(); drawBar();
  const out = String(h`${offline && h`<p class="note bad">${offline} Angezeigt wird der letzte bekannte Stand.</p>`}${v.render()}${v.system && h`<label class="check"><input type="checkbox" id="sys" ${showSystem ? h`checked` : ''}><span>Systemdienste anzeigen</span></label>`}`);
  if (out !== last) { const f = focusKey($('main')), k = $('bulk')?.value, c = document.activeElement?.dataset?.pick; last = out; $('main').innerHTML = out; if (k && $('bulk')) $('bulk').value = k; if (c) $('main').querySelector(`[data-pick="${c}"]`)?.focus({ preventScroll: true }); put($('tools'), v.tools?.()); refocus($('main'), f); C.paintShots(); if (id === 'vms') C.refreshShots(); }
  drawPanel(); C.sync();
}

const solo = /^([a-z0-9-]+)\/([a-z0-9.-]+)\/(vnc|console)$/.exec(new URLSearchParams(location.search).get('konsole') || '');
async function load() {
  try { S = await api('GET', '/state'); offline = false; $('login').hidden = true; $('shell').hidden = Boolean(solo); } catch (e) {
    if (waiting) return e.status === 401 ? location.reload() : waitUpdate();
    if (e.status === 401) return login();
    // Startet beim Talos-Update der Node neu, auf dem diese Oberfläche läuft: warten statt Fehler melden.
    const job = (!e.status || e.status >= 500) && S?.jobs.find(j => j.status === 'running' && ['Talos-Upgrade', 'Erweiterungen einspielen', 'Module einspielen'].includes(j.title));
    if (job && !solo) return waitUpdate('', job.node);
    offline = e.message; if (solo) { if (S) C.sync(); return; } if (!S) { $('shell').hidden = false; put($('main'), h`<p class="note bad">${e.message}</p>`); return; }
  }
  if (talosNode || (loaded && S.app && S.app !== loaded)) return location.reload();
  loaded = S.app || loaded;
  if (S.updating) waitUpdate(S.updating); else if (waiting) waitUpdate();
  if (solo) { document.title = `${solo[2]} – Konsole`; if (!soloOpen) { soloOpen = true; C.openConsole({ ns: solo[1], name: solo[2] }, solo[3], true); } return C.sync(); }
  // Sobald eine Aktion beginnt oder endet, sofort neu lesen.
  const key = S.jobs.map(j => j.id + j.status).join(); loadDrives(key !== dKey); loadBackup(key !== dKey || location.hash === '#backup'); if (key !== dKey) T = null; dKey = key; loadPrepare(); loadUpdate(); draw();
}
async function loadUpdate() {
  if (Date.now() - uAt < 3600_000) return;
  uAt = Date.now(); try { U = await api('GET', '/update'); draw(); } catch { /* nächster Versuch folgt */ }
}
/** Während eines Updates startet der Server neu: warten statt Fehler melden, danach die Seite neu laden. */
function waitUpdate(version, node) {
  const d = $('wait');
  if (!waiting) { waiting = Date.now(); talosNode = node || ''; put(d, h`<h2>${node ? 'Talos-Update läuft' : 'Update läuft'}</h2><p role="status">${node ? `${node} startet neu. Die Seite lädt von selbst neu, sobald der Server wieder antwortet.` : `Version ${version} wird eingespielt. Die Seite lädt von selbst neu, meist nach etwa einer Minute. VMs und Apps laufen weiter.`}</p>`); d.oncancel = e => e.preventDefault(); d.showModal(); }
  else if (Date.now() - waiting > (talosNode ? 1200_000 : 300_000) && !d.querySelector('button')) { put(d, h`<h2>Das Update dauert ungewöhnlich lange</h2><p>Lade die Seite neu. Bleibt sie leer, prüfe im Cluster ${talosNode ? `den Node „${talosNode}“` : 'das Deployment „talosvirtmanager“'}.</p><button class="btn main">Neu laden</button>`); d.querySelector('button').onclick = () => location.reload(); }
}
const updateView = () => {
  if (!U) return h`<p class="soft">Version wird geprüft …</p>`;
  const manual = U.latest && U.installer;
  return h`<p>Installiert ist Version <b>${U.current}</b>. ${U.installing ? `Version ${U.installing} wird eingespielt, die Oberfläche startet gleich neu.` : U.latest ? `Version ${U.latest} ist verfügbar.` : U.error ? '' : 'Das ist der neueste Stand.'} ${U.notes && h`<a href="${U.notes}" target="_blank" rel="noopener">Was ist neu?</a>`}</p>
    ${U.error && h`<p class="note bad">${U.error}</p>`}
    ${manual && h`<p class="note">Diese Version braucht neue Einstellungen im Cluster. Führe dafür den Befehl unten auf deinem Rechner aus.</p>`}
    <div class="row">${U.latest && !U.installer && btn('update', `Auf ${U.latest} aktualisieren`, { cls: 'main', off: Boolean(U.installing) })}${btn('checkUpdate', 'Jetzt prüfen')}</div>
    <label class="check"><input type="checkbox" id="autoup" ${U.auto ? h`checked` : ''}><span>Automatisch aktualisieren<small>Neue Versionen aus GitHub werden ohne Rückfrage eingespielt, sobald keine Arbeit läuft.</small></span></label>`;
};
async function loadPrepare() {
  if (!S?.setup.talosReady || Date.now() - rAt < (R?.rollout?.state === 'running' || location.hash === '#einstellungen' ? 8000 : 60_000)) return;
  rAt = Date.now(); try { R = await api('GET', '/prepare'); draw(); } catch { /* nächster Versuch folgt */ }
}
async function loadBackup(force) {
  if (bBusy || !S?.setup.longhorn && B || (!force && Date.now() - bAt < 60_000)) return;
  bBusy = true; bAt = Date.now();
  try { B = await api('GET', '/backup'); B.items.forEach(i => { i.kind = i.type; }); } catch (e) { if (!B) B = { failed: e.message, items: [] }; } finally { bBusy = false; }
  draw();
}
async function loadDrives(force) {
  const due = S?.jobs.some(j => /^Platte/.test(j.title) && j.status === 'running') ? 5000 : location.hash === '#speicher' ? 10_000 : 60_000;
  if (dBusy || !S?.setup.talosReady || (!force && Date.now() - dAt < due)) return;
  dBusy = true; dAt = Date.now();
  try { D = await api('GET', '/disks'); if (!D.ready) D = null; } catch (e) { if (!D) D = { failed: e.message, nodes: [] }; } finally { dBusy = false; }
  draw();
}
let timer, soloOpen = false;
// Immer nur eine Abfrage-Kette: Kommt ein Tabwechsel dazwischen, darf keine zweite entstehen.
let looping = false;
const loop = async () => {
  if (looping) return;
  looping = true; clearTimeout(timer);
  try { if ((!document.hidden || !$('desk').hidden) && $('login').hidden) await load(); } finally {
    looping = false;
    timer = setTimeout(loop, waiting || S?.vms.some(v => vmStatus(v)[0] === 'busy') || S?.jobs.some(j => j.status === 'running') ? 2500 : 5000);
  }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });

function login() {
  C.closeAll(); soloOpen = false;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (!$('login').hidden) return;
  S = null; $('shell').hidden = true; $('login').hidden = false;
  put($('login'), h`<div class="art"><img src="logo-breit.svg" alt="TalosVirtManager von Tafkardarso"></div>
    <form><h1>TalosVirtManager</h1><label class="field"><span>Passwort</span><input id="pw" type="password" autocomplete="current-password"></label><p class="err" role="alert" hidden></p><button class="btn main">Anmelden</button>
    <details><summary>Passwort nicht zur Hand?</summary><div><p class="small">Das bei der Installation erzeugte Passwort liest du mit kubectl aus:</p><pre class="out">kubectl -n talos-virt-manager get secret talosvirtmanager-admin -o jsonpath='{.data.password}' | base64 -d</pre></div></details></form>`);
  const f = $('login').querySelector('form'); $('pw').focus();
  f.onsubmit = async e => { e.preventDefault(); const er = f.querySelector('.err'); er.hidden = true; try { await api('POST', '/login', { password: $('pw').value }); $('login').hidden = true; $('login').textContent = ''; await load(); } catch (x) { er.textContent = x.message; er.hidden = false; $('pw').select(); } };
}

const vmAct = (v, a, msg, body) => act('POST', `/vms/${v.ns}/${v.name}/${a}`, body || {}, msg);
const nodeAct = (n, a, msg, body) => act('POST', `/nodes/${n.name}/${a}`, body || {}, msg);
const appPath = a => `/apps/${a.kind}/${a.ns}/${a.name}`;
const layout = g => { grid = g; try { localStorage.setItem('tvm-vms', g ? 'kacheln' : 'liste'); } catch { /* nur für diese Sitzung */ } draw(); };
const drive = id => { const [node, dev, vol] = id.split('/'), n = D.nodes.find(x => x.name === node); return [n, n.disks.find(d => dev ? d.dev === dev : d.volume?.name === vol)]; };
const ACT = {
  addDisk: (_, id) => F.addDisk(...drive(id), D), removeDisk: (_, id) => F.removeDisk(...drive(id)), rebootFor: (_, id) => ACT.reboot(S.nodes.find(n => n.name === id.split('/')[0])),
  hideDrive: (_, id) => { try { localStorage.setItem('tvm-laufwerke', JSON.stringify([...hiddenDrives(), id].slice(-50))); } catch { /* nur bis zum Neuladen */ } draw(); }, cancelJob: (_, id) => act('POST', `/jobs/${id}/cancel`, {}, 'Wird abgebrochen'),
  sort: (_, id) => { const o = order[view]; order[view] = { k: id, d: o?.k === id ? -o.d : 1 }; draw(); }, goto: (_, id) => { location.hash = id; },
  theme: () => { const light = document.documentElement.dataset.theme !== 'light'; document.documentElement.dataset.theme = light ? 'light' : 'dark'; try { localStorage.setItem('tvm-theme', light ? 'hell' : 'dunkel'); } catch { /* nur für diese Sitzung */ } draw(); },
  bulk: () => { const kind = $('bulk').value; if (!kind) throw new Error('Wähle zuerst eine Aktion.'); return runBulk(kind, S.vms.filter(v => picked.has(open('vm', v)))); },
  tiles: () => layout(true), rows: () => layout(false), show: (v, id) => openPanel(id),
  shareApp: a => F.newService(a),
  addIscsi: () => F.addIscsi(), addNfs: () => F.addNfs(),
  storageDel: (o, id) => confirm('Verbindung trennen?', 'Die Daten auf dem NAS bleiben erhalten.', 'Trennen', async () => { await act('DELETE', `/storage/${id}`, null, 'Getrennt'); X = null; draw(); }),
  diskAdd: v => F.addVmDisk(v),
  diskDel: (v, disk) => confirm('Datenträger trennen?', 'Er bleibt als Volume erhalten. Bei laufender VM gilt die Änderung nach dem Neustart.', 'Trennen', () => act('DELETE', `/vms/${v.ns}/${v.name}/disks/${disk}`, null, 'Getrennt')),
  addressAdd: a => F.addAddress(a),
  editService: s => F.editService(s),
  shareEdit: (a, name) => F.editService(S.services.find(s => s.ns === a.ns && s.name === name)),
  shareDel: (a, name) => confirm(`Freigabe ${name} löschen?`, 'Die Adresse ist danach nicht mehr erreichbar.', 'Freigabe löschen', () => act('DELETE', `/services/${a.ns}/${name}`, null, 'Freigabe gelöscht')),
  addressDel: (a, name) => confirm('Webadresse löschen?', 'Unter diesem Namen ist die App danach nicht mehr erreichbar.', 'Löschen', () => act('DELETE', `/ingresses/${a.ns}/${name}`, null, 'Webadresse gelöscht')),
  newVm: F.newVm, newApp: F.newApp, newVolume: F.newVolume, newService: F.newService, newIngress: F.newIngress, password: F.changePassword,
  logout: async () => { await api('POST', '/logout', {}); login(); },
  job: (_, id) => showText('Verlauf', async () => (await api('GET', `/jobs/${id}`)).text),
  prepare: () => confirm('Nodes vorbereiten?', 'Die App richtet einen Node nach dem anderen ein. Fehlen Systemerweiterungen, wird der Node geräumt, aktualisiert und einmal neu gestartet. VMs ziehen um, wenn ihr Speicher das erlaubt, sonst werden sie kurz beendet. Geht etwas schief, hält die App an.', 'Vorbereiten', () => act('POST', '/prepare', {}, 'Vorbereitung gestartet')), stopPrepare: () => act('DELETE', '/prepare', null, 'Vorbereitung angehalten'),
  start: v => vmAct(v, 'start', `${v.name} startet`), pause: v => vmAct(v, 'pause', `${v.name} pausiert`), unpause: v => vmAct(v, 'unpause', `${v.name} läuft weiter`), migrate: v => vmAct(v, 'migrate', `${v.name} zieht um`), screen: v => C.openConsole(v), textcon: v => C.openConsole(v, 'console'),
  stop: v => confirm(`${v.name} herunterfahren?`, 'Das Betriebssystem wird sauber beendet. Nach drei Minuten ohne Reaktion wird die VM ausgeschaltet.', 'Herunterfahren', () => vmAct(v, 'stop', `${v.name} fährt herunter`)),
  kill: v => confirm(`${v.name} sofort ausschalten?`, 'Das wirkt wie ein gezogener Netzstecker. Ungespeicherte Daten gehen verloren.', 'Sofort ausschalten', () => vmAct(v, 'stop', `${v.name} ausgeschaltet`, { force: true })),
  restart: v => confirm(`${v.name} neu starten?`, 'Laufende Dienste in der VM sind kurz nicht erreichbar.', 'Neu starten', () => vmAct(v, 'restart', `${v.name} startet neu`)),
  resize: F.resizeVm, clipboard: F.clipboardVm, snapshot: F.snapshotVm,
  restore: (v, id) => confirm(`${v.name} zurücksetzen?`, `Die Festplatten werden auf den Stand von „${id}“ gebracht. Alles, was danach geändert wurde, geht verloren.`, 'Zurücksetzen', () => vmAct(v, 'restore', 'VM wird zurückgesetzt', { snapshot: id })),
  delSnap: (v, id) => confirm('Snapshot löschen?', `„${id}“ wird endgültig gelöscht. Die VM bleibt unverändert.`, 'Snapshot löschen', () => act('DELETE', `/snapshots/${v.ns}/${id}`, null, 'Snapshot gelöscht')),
  trashVm: v => deleteVms([v]),
  delVm: v => confirm(`${v.name} löschen?`, 'Die VM wird endgültig gelöscht, samt ihren Festplatten und allen Daten darauf.', 'VM löschen', b => act('DELETE', `/vms/${v.ns}/${v.name}${b.keep ? '?keepDisks=1' : ''}`, null, `${v.name} wird gelöscht`), { typed: v.name, extra: v.status === 'Stopped' && h`<label class="check"><input type="checkbox" name="keep"><span>Festplatten behalten<small>Sie bleiben unter „Speicher“ erhalten.</small></span></label>` }),
  restartApp: a => confirm(`${a.name} neu starten?`, 'Alle Instanzen werden nacheinander ersetzt.', 'Neu starten', () => act('POST', `${appPath(a)}/restart`, {}, `${a.name} startet neu`)),
  scaleApp: F.scaleApp, imageApp: F.imageApp,
  delApp: a => confirm(`${a.name} löschen?`, 'Die App und ihre Instanzen werden gelöscht. Volumes und Freigaben bleiben erhalten.', 'App löschen', () => act('DELETE', appPath(a), null, `${a.name} gelöscht`), { typed: a.name }),
  logs: (a, id) => showText(`Protokoll von ${id}`, async () => (await api('GET', `/logs/${a.ns}/${id}?container=${encodeURIComponent(a.pods.find(p => p.name === id)?.containers[0] || '')}`)).text),
  cordon: n => nodeAct(n, 'cordon', `${n.name} gesperrt`), uncordon: n => nodeAct(n, 'uncordon', `${n.name} freigegeben`),
  drain: n => confirm(`${n.name} räumen?`, 'Der Node wird gesperrt. Apps starten auf anderen Nodes neu. VMs ziehen um, wenn ihr Speicher das erlaubt, sonst werden sie beendet.', 'Räumen', () => nodeAct(n, 'drain', 'Räumen gestartet')),
  reboot: n => confirm(`${n.name} neu starten?`, S.nodes.length === 1 ? 'Es ist der einzige Node. Alles, auch diese Oberfläche, ist einige Minuten nicht erreichbar.' : 'Der Node wird zuerst geräumt, dann neu gestartet und danach wieder freigegeben.', 'Neu starten', () => nodeAct(n, 'reboot', 'Neustart eingeleitet')),
  shutdown: n => confirm(`${n.name} herunterfahren?`, 'Der Node wird geräumt und ausgeschaltet. Einschalten kannst du ihn nur vor Ort oder über die Fernwartung des Servers.', 'Herunterfahren', () => nodeAct(n, 'shutdown', 'Herunterfahren eingeleitet'), { typed: n.name }),
  upgrade: F.upgradeNode, patch: F.patchNode,
  dmesg: n => showText(`Protokoll von ${n.name}`, async () => (await api('GET', `/nodes/${n.name}/dmesg`)).text),
  config: n => showText(`Konfiguration von ${n.name}`, async () => (await api('GET', `/nodes/${n.name}/config`)).text),
  async services(n) {
    form({ title: `Dienste auf ${n.name}`, wide: true, body: h`<div data-svc>Wird geladen …</div>` }); const box = $('form').querySelector('[data-svc]');
    try { const l = await api('GET', `/nodes/${n.name}/services`); put(box, cells(['Dienst', 'Status', 'Zuletzt geändert', 'Meldung'], l.map(s => h`<tr><td><b>${s.id}</b></td>${td('Status', status(s.health === 'Fail' ? ['bad', 'Gestört'] : s.state === 'Running' ? ['ok', 'Läuft'] : ['off', s.state]))}${td('Geändert', s.since)}${td('Meldung', s.event)}</tr>`))); } catch (e) { box.textContent = e.message; }
  },
  grow: F.growVolume,
  delVolume: v => confirm(`${v.name} löschen?`, 'Alle Daten auf dem Volume gehen verloren.', 'Volume löschen', () => act('DELETE', `/volumes/${v.ns}/${v.name}`, null, 'Volume gelöscht'), { typed: v.name }),
  delService: s => confirm(`Freigabe ${s.name} löschen?`, 'Die Adresse ist danach nicht mehr erreichbar.', 'Freigabe löschen', () => act('DELETE', `/services/${s.ns}/${s.name}`, null, 'Freigabe gelöscht')),
  delIngress: i => confirm(`Webadresse ${i.rules[0]?.host} löschen?`, 'Die App selbst bleibt erhalten.', 'Webadresse löschen', () => act('DELETE', `/ingresses/${i.ns}/${i.name}`, null, 'Webadresse gelöscht')),
  bkTarget: () => F.backupTarget(B.target), bkPlan: () => F.backupPlan(B), bkSync: () => act('POST', '/backup/sync', {}, 'Ziel wird neu eingelesen'),
  update: () => confirm(`Auf Version ${U.latest} aktualisieren?`, 'Die Oberfläche ist etwa eine Minute nicht erreichbar. VMs und Apps laufen weiter.', 'Aktualisieren', async () => { const { version } = await api('POST', '/update', {}); uAt = 0; waitUpdate(version); await load(); }),
  legal: () => F.legal(),
  graphNode: (o, id) => { G.pick(id || ''); draw(); }, graphRange: (o, id) => { G.setRange(Number(id)); draw(); },
  setupTab: (o, id) => { setupTab = id; draw(); },
  recheck: () => { N = null; draw(); },
  talosCheck: () => { T = null; loadVersions('talos'); draw(); },
  appCheck: () => { A = null; loadVersions(true); draw(); },
  modules: (o, id) => F.addModules(S.nodes.find(n => n.name === id)),
  talosUp: (o, id) => { const [name, target] = id.split('/'); F.upgradeNode(S.nodes.find(n => n.name === name), target); },
  appUp: (o, id) => confirm(`${id.split('/')[2]} aktualisieren?`, 'Die App wird mit dem neuesten Image neu gestartet. Manche ändern dabei ihre Daten, zurück geht es dann nur mit einem Backup.', 'Aktualisieren', async () => { await act('POST', `/apps/${id}/upgrade`, {}, 'Neue Version wird ausgerollt'); A = null; }),
  checkUpdate: async () => { U = await api('GET', '/update?neu=1'); uAt = Date.now(); draw(); },
  bkRun: i => act('POST', '/backup/run', { type: i.kind, ns: i.ns, name: i.name }, `Backup von ${i.name} gestartet`), bkRestore: (i, id) => F.backupRestore(i, i.sets.find(s => s.id === id), S),
  bkDelete: (i, id) => { const s = i.sets.find(x => x.id === id); return confirm('Backup löschen?', `Der Stand von ${i.name} vom ${moment(s.at)} wird auf dem Ziel endgültig gelöscht. Andere Stände bleiben vollständig erhalten.`, 'Backup löschen', () => act('DELETE', `/backup/sets/${id}`, null, 'Backup wird gelöscht')); },
  yaml: (o, _, type) => showText(`YAML von ${o.name}`, async () => (await api('GET', `/yaml/${type === 'app' ? o.kind : type}/${o.ns || '-'}/${o.name}`)).yaml),
};

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-copy],[data-find],[data-closepanel],[data-open]'); if (!t || t.disabled) return;
  const d = t.dataset;
  if ('closepanel' in d) return $('panel').close();
  if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast('Kopiert'); } catch { toast('Kopieren ist hier nicht möglich. Markiere den Text von Hand.', true); } return; }
  if (d.find) { const [type, ns, name] = d.find.split('|'), o = S[lookup[type]].find(x => x.ns === ns && x.name === name); if (o) openPanel(open(type, o)); return; }
  if (!d.act) return d.open && !e.target.closest('a,input,.pick') && openPanel(d.open);
  const [type, o] = d.id?.includes('|') ? find(d.id) : panel && $('panel').contains(t) ? find(panel) : [];
  t.disabled = true;
  try { await ACT[d.act](o, d.id, type); } catch (x) { toast(x.message, true); } finally { t.disabled = false; }
});
document.addEventListener('change', e => {
  const p = e.target.dataset.pick; if (p) { if (e.target.checked) picked.add(p); else picked.delete(p); return draw(); }
  if ('pickall' in e.target.dataset) { for (const c of document.querySelectorAll('[data-pick]')) if (e.target.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); return draw(); }
  if (e.target.id === 'sys') { showSystem = e.target.checked; draw(); } });
$('search').addEventListener('input', draw);
addEventListener('hashchange', () => { if (location.hash === '#speicher') loadDrives(true); if (location.hash === '#backup') loadBackup(true); if ($('panel').open) $('panel').close(); draw(); });
F.connect(() => S, load);
C.setup({ find: (ns, name) => S?.vms.find(v => v.ns === ns && v.name === name), busyText: v => vmStatus(v)[1], run: (a, v) => Promise.resolve(ACT[a](v)).catch(x => toast(x.message, true)) });
loop();
