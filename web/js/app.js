import { api, demo } from './api.js';
import { h, $, put, icon, status, bytes, num, ago, toast, confirm, form, showText } from './ui.js';
import * as F from './forms.js';

let grid = true; try { grid = localStorage.getItem('tvm-vms') !== 'liste'; } catch { /* ohne Speicher: Kacheln */ }
let S, view = '', panel = null, panelKey = '', last = '', showSystem = false, offline = false;
const { act } = F;
const match = (...t) => { const q = $('search').value.trim().toLowerCase(); return !q || t.flat().some(x => String(x ?? '').toLowerCase().includes(q)); };
const btn = (a, label, { ic, cls = '', off, title } = {}) => h`<button class="btn ${cls}" data-act="${a}" ${off ? h`disabled` : ''} title="${title || ''}">${ic && icon(ic)}${label}</button>`;
const iconBtn = (a, id, label, ic) => h`<button class="btn icon" data-act="${a}" data-id="${id}" aria-label="${label}" title="${label}">${icon(ic)}</button>`;
const open = (type, o) => `${type}|${o.ns || ''}|${o.name}|${o.kind || ''}`;
const link = (type, o) => h`<button class="link" data-open="${open(type, o)}">${o.name}</button>`;
const cells = (heads, rows) => h`<div class="scroll"><table class="stack"><thead><tr>${heads.map(x => h`<th scope="col">${x}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
const td = (l, x) => h`<td data-l="${l}">${x}</td>`;
const empty = (title, text, button) => h`<div class="empty"><h2>${title}</h2><p class="soft">${text}</p>${button}</div>`;
const chip = (ic, green) => h`<span class="chip ${green ? 'g' : ''}">${icon(ic)}</span>`;
const ring = (v, color) => h`<svg class="ring" viewBox="0 0 58 58" aria-hidden="true" style="--c:${color || 'var(--blue)'}"><circle cx="29" cy="29" r="25"/>${v > 0 && h`<circle cx="29" cy="29" r="25" pathLength="100" stroke-dasharray="${Math.max(1, Math.min(100, v))} 100"/>`}</svg>`;
const gauge = (v, big, small, color) => h`<div class="gauge">${ring(v, color)}<div><b>${big}</b><span class="soft small">${small}</span></div></div>`;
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
  for (const v of S.vms) { const s = vmStatus(v); if (s[0] === 'bad') p.push([s, `VM ${v.name}`, v.message, open('vm', v)]); else if (v.restartRequired) p.push([['warn', 'Neustart nötig'], `VM ${v.name}`, 'Geänderte Größe gilt erst nach einem Neustart.', open('vm', v)]); }
  for (const a of S.apps) { const s = appStatus(a); if (s[0] === 'bad') p.push([s, `App ${a.name}`, a.problem?.message, open('app', a)]); }
  for (const v of S.volumes) if (v.phase === 'Lost' || (v.phase === 'Pending' && v.usedBy.length && Date.now() - new Date(v.created) > 300_000)) p.push([volStatus(v), `Volume ${v.name}`, 'Prüfe die Speicherklasse.', open('volume', v)]);
  return p;
}
const setupOpen = () => checks().filter(c => !c.ok && c.need).length;

const VIEWS = {
  uebersicht: {
    title: 'Übersicht', icon: 'home', nosearch: true,
    render() {
      const bad = problems(), run = S.vms.filter(v => v.status === 'Running').length, apps = S.apps.filter(a => !a.system), max = Math.max(...S.nodes.map(n => n.mem.total), 1);
      const jobs = S.jobs.filter(j => j.status === 'running' || Date.now() - new Date(j.ended) < 600_000);
      const sum = k => S.nodes.reduce((a, n) => ({ used: a.used + n[k].used, total: a.total + n[k].total }), { used: 0, total: 0 }), cpu = sum('cpu'), mem = sum('mem'), healthy = apps.filter(a => appStatus(a)[0] !== 'bad').length;
      const word = S.nodes.some(n => n.measured) ? 'genutzt' : 'reserviert';
      return h`${setupOpen() > 0 && h`<p class="note">Bei der Einrichtung fehlt noch etwas. <a href="#einrichtung">Einrichtung öffnen</a></p>`}
      <div class="stage"><div class="top"><h2 class="big">${bad.length === 0 ? 'Im Cluster läuft alles rund' : bad.length === 1 ? 'Eine Sache braucht dich' : `${bad.length} Dinge brauchen dich`}</h2>
      <div class="gauges">${gauge(pct(cpu), `${Math.round(pct(cpu))} %`, `CPU ${word}`)}${gauge(pct(mem), `${Math.round(pct(mem))} %`, `Speicher ${word}`)}${gauge(S.vms.length ? run / S.vms.length * 100 : 0, `${run} von ${S.vms.length}`, 'VMs laufen', 'var(--cream)')}${gauge(apps.length ? healthy / apps.length * 100 : 0, `${healthy} von ${apps.length}`, 'Apps in Ordnung', '#2fb57c')}</div></div>
      <div class="map">${S.nodes.map(n => {
    const reserved = n.blocks.reduce((a, b) => a + b.mem, 0), w = m => m / n.mem.total * 100;
    return h`<div class="node"><button class="who" data-open="${open('node', n)}"><b>${n.name}</b>${status(nodeStatus(n))}</button>
      <div class="bar" style="width:${Math.max(40, n.mem.total / max * 100)}%">${n.blocks.filter(b => b.mem > 0).map(b => {
    const t = `${b.name}, ${bytes(b.mem)}`, cls = `${b.type}${w(b.mem) * n.mem.total / max < 9 ? ' thin' : ''}`, st = `width:${w(b.mem)}%`;
    return b.type === 'system' ? h`<span class="${cls}" style="${st}" title="${t}"><b>${b.name}</b>${bytes(b.mem)}</span>` : h`<button class="${cls}" style="${st}" title="${t}" aria-label="${t}" data-find="${b.type}|${b.ns}|${b.name}"><b>${b.name}</b>${bytes(b.mem)}</button>`;
  })}<span class="free">${bytes(Math.max(0, n.mem.total - reserved))} frei</span></div></div>`;
  })}<p class="key"><span style="--c:var(--blue)">VMs</span><span style="--c:#00804a">Apps</span><span style="--c:#5a7682">System</span>Breite = reservierter Arbeitsspeicher</p></div></div>
      ${jobs.length > 0 && h`<section><h2>Laufende Arbeiten</h2><ul class="list">${jobs.map(j => h`<li>${status(j.status === 'running' ? ['busy', j.title] : j.status === 'done' ? ['ok', `${j.title} fertig`] : ['bad', `${j.title} fehlgeschlagen`])}<div><b>${j.node}</b><br><span class="soft small">${j.log.trim().split('\n').pop()}</span></div><button class="btn" data-act="job" data-id="${j.id}">Verlauf</button></li>`)}</ul></section>`}
      <div class="two"><section><h2>${bad.length ? 'Braucht Aufmerksamkeit' : 'Alles in Ordnung'}</h2>${bad.length ? h`<ul class="list">${bad.map(([s, t, m, o]) => h`<li><div><b>${t}</b><br>${status(s)}${m && h`<br><span class="soft small">${m}</span>`}</div><button class="btn" data-open="${o}">Ansehen</button></li>`)}</ul>` : h`<p class="soft">Keine VM, App oder Node meldet ein Problem.</p>`}</section>
      <section><h2>Letzte Warnungen</h2>${S.events.length ? h`<ul class="list">${S.events.slice(0, 5).map(e => h`<li><div><b>${e.name}</b> <span class="soft small">${ago(e.at)}</span><br><span class="small">${e.message}</span></div></li>`)}</ul>` : h`<p class="soft">Keine Warnungen in der letzten Stunde.</p>`}</section></div>`;
    },
  },
  vms: {
    title: 'Virtuelle Maschinen', nav: 'VMs', icon: 'vm', count: () => S.vms.length, tools: () => S.setup.kubevirt && h`<div class="seg" role="group" aria-label="Darstellung"><button data-act="tiles" aria-pressed="${grid}">Kacheln</button><button data-act="rows" aria-pressed="${!grid}">Liste</button></div>${btn('newVm', 'Neue VM', { ic: 'plus', cls: 'main' })}`,
    render() {
      if (!S.setup.kubevirt) return empty('KubeVirt ist noch nicht installiert', 'Es wird gebraucht, um VMs auf Talos zu betreiben.', h`<a class="btn main" href="#einrichtung">Zur Einrichtung</a>`);
      if (!S.vms.length) return empty('Noch keine VM', 'Lege eine Linux-VM in wenigen Schritten an oder installiere ein System von einer ISO-Datei.', btn('newVm', 'Erste VM anlegen', { cls: 'main' }));
      const list = S.vms.filter(v => match(v.name, v.ns, v.os, v.node, v.ip, vmStatus(v)[1]));
      if (list.length && grid) return h`<div class="tiles">${list.map(v => {
        const on = v.status === 'Running', off = v.status === 'Stopped', id = open('vm', v);
        return h`<article class="tile" data-open="${id}"><button class="mon ${on ? '' : 'off'}" data-act="${on ? 'screen' : off ? 'start' : 'show'}" data-id="${id}"><b>${v.os || 'Unbekanntes System'}</b><span class="go">${on ? h`${icon('vm')}Bildschirm öffnen` : off ? h`${icon('play')}Einschalten` : vmStatus(v)[1]}</span></button>
        <div class="in"><div class="hd">${link('vm', v)}${status(vmStatus(v))}</div><div class="soft">${cores(v)}, ${bytes(v.memory)}<br>${v.node ? `${v.node}, ${v.ip || 'noch ohne Adresse'}` : `Bereich ${v.ns}`}</div></div></article>`;
      })}</div>`;
      return list.length ? cells(['Name', 'Status', 'System', 'Größe', 'Node', 'Adresse', ''], list.map(v => h`<tr data-open="${open('vm', v)}"><td>${link('vm', v)}<br><span class="soft small">${v.ns}</span></td>${td('Status', status(vmStatus(v)))}${td('System', v.os || 'Unbekannt')}${td('Größe', `${v.cores} ${v.cores === 1 ? 'Kern' : 'Kerne'}, ${bytes(v.memory)}`)}${td('Node', v.node || '–')}${td('Adresse', v.ip || '–')}
        <td class="acts"><div class="row">${v.status === 'Running' ? h`${iconBtn('screen', open('vm', v), `Bildschirm von ${v.name}`, 'vm')}${iconBtn('stop', open('vm', v), `${v.name} herunterfahren`, 'stop')}` : v.status === 'Stopped' ? iconBtn('start', open('vm', v), `${v.name} starten`, 'play') : ''}</div></td></tr>`)) : nothing();
    },
  },
  apps: {
    title: 'Apps', icon: 'app', count: () => S.apps.filter(a => !a.system).length, system: true, tools: () => btn('newApp', 'Neue App', { ic: 'plus', cls: 'main' }),
    render() {
      const all = S.apps.filter(a => showSystem || !a.system), list = all.filter(a => match(a.name, a.ns, a.images.map(i => i.image), appStatus(a)[1]));
      if (!all.length) return empty('Noch keine App', 'Starte einen Container aus einem Image. Speicher und Erreichbarkeit stellst du im selben Schritt ein.', btn('newApp', 'Erste App starten', { cls: 'main' }));
      return list.length ? cells(['Name', 'Status', 'Instanzen', h`<span class="img">Image</span>`, 'Erreichbar über', ''], list.map(a => {
        const svc = S.services.filter(s => s.ns === a.ns && s.targets.includes(a.name));
        return h`<tr data-open="${open('app', a)}"><td><div class="nm">${chip('app', true)}<div>${link('app', a)}<br><span class="soft small">${a.ns}</span></div></div></td>${td('Status', status(appStatus(a)))}${td('Instanzen', `${a.ready} / ${a.want}`)}${td('Image', a.images.map(i => i.image.replace(/@sha256.*/, '')).join(', '))}${td('Erreichbar über', svc.length ? svc.flatMap(reach).slice(0, 2).map(x => h`<div>${x}</div>`) : '–')}<td class="acts"><div class="row">${iconBtn('restartApp', open('app', a), `${a.name} neu starten`, 'again')}</div></td></tr>`;
      })) : nothing();
    },
  },
  nodes: {
    title: 'Nodes', icon: 'node', count: () => S.nodes.length,
    render: () => {
      const list = S.nodes.filter(n => match(n.name, n.ip, n.talos)), hot = m => pct(m) > 90 ? 'var(--bad)' : undefined;
      return list.length ? h`<div class="tiles wide">${list.map(n => h`<article class="tile host" data-open="${open('node', n)}"><div class="in"><div class="hd"><div class="nm">${chip('node')}<div>${link('node', n)}<br><span class="soft small">${n.controlPlane ? 'Steuerung' : 'Arbeit'}, ${n.ip}</span></div></div>${status(nodeStatus(n))}</div>
        <div class="pair">${gauge(pct(n.cpu), `${Math.round(pct(n.cpu))} %`, `von ${num(n.cpu.total)} Kernen`, hot(n.cpu))}${gauge(pct(n.mem), `${Math.round(pct(n.mem))} %`, `von ${bytes(n.mem.total)}`, hot(n.mem))}</div>
        <div class="ft soft small"><span>Talos ${n.talos || 'unbekannt'}</span><span>${count(n, 'vm', 'VM', 'VMs')}, ${count(n, 'app', 'App', 'Apps')}</span></div></div></article>`)}</div>` : nothing();
    },
  },
  speicher: {
    title: 'Speicher', icon: 'disk', count: () => S.volumes.filter(v => !v.system).length, system: true, tools: () => btn('newVolume', 'Neues Volume', { ic: 'plus', cls: 'main' }),
    render() {
      const all = S.volumes.filter(v => showSystem || !v.system), list = all.filter(v => match(v.name, v.ns, v.class, v.usedBy));
      return h`${all.length === 0 ? empty('Noch kein Volume', 'Volumes entstehen automatisch mit jeder VM oder App, die Speicher braucht. Du kannst sie auch einzeln anlegen.', btn('newVolume', 'Volume anlegen', { cls: 'main' })) : list.length ? cells(['Name', 'Status', 'Größe', 'Verwendet von', 'Speicherklasse'], list.map(v => h`<tr data-open="${open('volume', v)}"><td><div class="nm">${chip('disk')}<div>${link('volume', v)}<br><span class="soft small">${v.ns}</span></div></div></td>${td('Status', status(volStatus(v)))}${td('Größe', bytes(v.size))}${td('Verwendet von', v.usedBy.join(', ') || h`<span class="soft">Niemandem</span>`)}${td('Klasse', v.class || '–')}</tr>`)) : nothing()}
      <section><h2>Speicherklassen</h2>${S.classes.length ? h`<ul class="list">${S.classes.map(c => h`<li><div><b>${c.name}</b>${c.default && ' (Standard)'}<br><span class="soft small">${c.provisioner}, ${c.expandable ? 'Volumes lassen sich vergrößern' : 'feste Größe'}</span></div></li>`)}</ul>` : h`<p class="note bad">Keine Speicherklasse vorhanden. <a href="#einrichtung">Zur Einrichtung</a></p>`}</section>`;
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
  einrichtung: {
    title: 'Einrichtung', icon: 'setup', nosearch: true, count: () => setupOpen() || '',
    render: () => h`<section><ul class="list">${checks().map(c => h`<li>${status(c.ok ? ['ok', 'Bereit'] : c.need ? ['bad', 'Fehlt'] : ['warn', 'Optional'])}<div><b>${c.title}</b><br><span class="soft">${c.ok ? c.good : c.text}</span>${!c.ok && c.cmd && h`<div class="cmd" style="margin-top:10px"><pre class="out">${c.cmd}</pre><button class="btn" data-copy="${c.cmd}">Kopieren</button></div>`}${!c.ok && c.url && h`<p><a href="${c.url[0]}" target="_blank" rel="noopener">${c.url[1]}</a></p>`}</div></li>`)}</ul></section>
      <section><h2>Aktualisieren</h2><p class="soft" style="margin-bottom:10px">Der Installer bringt TalosVirtManager auf den neuesten Stand. VMs und Apps laufen dabei weiter.</p><div class="cmd"><pre class="out">${INSTALL}</pre><button class="btn" data-copy="${INSTALL}">Kopieren</button></div></section>
      <section><h2>Konto</h2><div class="row">${btn('password', 'Passwort ändern')}</div></section>
      <p class="soft small">Kubernetes ${S.version}</p>`,
  },
};
const INSTALL = 'curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash';
function checks() {
  const s = S.setup;
  return [
    { title: 'KubeVirt', ok: s.kubevirt, need: true, good: 'VMs können laufen.', text: 'Wird für virtuelle Maschinen gebraucht. Der Installer richtet es ein.', cmd: INSTALL },
    { title: 'CDI', ok: s.cdi, need: true, good: 'Abbilder werden automatisch geladen.', text: 'Lädt Betriebssystem-Abbilder für VMs. Der Installer richtet es ein.', cmd: INSTALL },
    { title: 'Hardware-Virtualisierung', ok: s.kvm, need: s.kubevirt, good: `Verfügbar auf ${S.nodes.filter(n => n.kvm).length} von ${S.nodes.length} Nodes.`, text: 'Kein Node meldet KVM. Schalte im BIOS Intel VT-x oder AMD-V ein. Läuft Talos selbst als VM, muss dort verschachtelte Virtualisierung aktiv sein.' },
    { title: 'Speicherklasse', ok: s.storage, need: true, good: s.defaultClass ? 'Vorhanden, mit Standard.' : 'Vorhanden, aber keine ist als Standard gesetzt. Wähle sie beim Anlegen aus.', text: 'Ohne Speicherklasse gibt es keine Festplatten für VMs und keine Volumes. Für den Umzug laufender VMs muss sie Zugriff von mehreren Nodes erlauben.', url: ['https://docs.siderolabs.com/', 'Speicher in der Talos-Dokumentation'] },
    { title: 'Talos-API', ok: s.talosReady, need: true, good: 'Neustart, Upgrade und Konfiguration der Nodes sind möglich.', text: s.talosApi ? 'Freigeschaltet, der Zugang wird gerade angelegt. Das dauert ein bis zwei Minuten.' : 'Muss auf den Steuerungs-Nodes freigeschaltet werden. Der Installer macht das, wenn talosctl auf deinem Rechner eingerichtet ist. Von Hand geht es so:', cmd: s.talosApi ? null : `talosctl -n ${S.nodes.filter(n => n.controlPlane).map(n => n.ip).join(',') || 'STEUERUNGS-NODE'} patch machineconfig -p '{"machine":{"features":{"kubernetesTalosAPIAccess":{"enabled":true,"allowedRoles":["os:admin"],"allowedKubernetesNamespaces":["talos-virt-manager"]}}}}'` },
    { title: 'Snapshots', ok: s.snapshots && s.snapshotClass, good: 'VMs lassen sich sichern und zurücksetzen.', text: 'Braucht einen Speicheranbieter mit CSI-Snapshots und eine VolumeSnapshotClass, zum Beispiel Longhorn.' },
    { title: 'Messwerte', ok: s.metrics, good: 'Auslastung der Nodes wird gemessen.', text: 'Ohne metrics-server zeigt die Oberfläche statt der Auslastung die reservierten Mengen.', url: ['https://github.com/kubernetes-sigs/metrics-server', 'metrics-server auf GitHub'] },
  ];
}
const meter = (m, t) => { const v = Math.min(100, m.used / m.total * 100 || 0); return h`<div class="meter ${v > 90 ? 'hot' : ''}"><span class="small">${t}</span><i style="--v:${v}%"></i></div>`; };
function reach(s) {
  const ip = S.nodes.find(n => n.ready)?.ip || 'NODE-IP';
  return s.ports.map(p => s.type === 'LoadBalancer' ? s.external.length ? `${s.external[0]}:${p.port}` : 'Wartet auf Adresse' : s.type === 'NodePort' ? `${ip}:${p.node}` : `${s.name}.${s.ns}:${p.port}`);
}

// Detailbereich
const facts = rows => h`<dl class="facts">${rows.filter(r => r && r[1] !== undefined && r[1] !== '').map(([k, v]) => h`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;
const lookup = { vm: 'vms', app: 'apps', node: 'nodes', volume: 'volumes', service: 'services', ingress: 'ingresses' };
function find(id) { const [type, ns, name, kind] = id.split('|'); return [type, S[lookup[type]]?.find(o => o.name === name && (type === 'node' || o.ns === ns) && (!kind || o.kind === kind))]; }
const DETAIL = {
  vm(v) {
    const on = v.status === 'Running', off = v.status === 'Stopped';
    return [vmStatus(v), h`<div class="row">${on ? h`${btn('screen', 'Bildschirm', { ic: 'vm', cls: 'main' })}${btn('stop', 'Herunterfahren', { ic: 'stop' })}${btn('restart', 'Neu starten', { ic: 'again' })}${v.paused ? btn('unpause', 'Fortsetzen', { ic: 'play' }) : btn('pause', 'Pausieren', { ic: 'pause' })}` : off ? btn('start', 'Starten', { ic: 'play', cls: 'main' }) : btn('kill', 'Sofort ausschalten', { ic: 'stop' })}</div>
      ${v.message && !on && !off && h`<p class="note">${v.message}</p>`}${v.restartRequired && h`<p class="note">Geänderte Größe gilt erst nach einem Neustart.</p>`}
      ${facts([['System', v.os || 'Unbekannt'], ['Größe', `${v.cores} ${v.cores === 1 ? 'Kern' : 'Kerne'}, ${bytes(v.memory)}`], ['Node', v.node], ['Adresse', v.ip], ['Gast-Agent', on ? v.agent ? 'Verbunden' : 'Nicht verbunden' : undefined], ['Angelegt', ago(v.created)]])}
      <div class="row">${btn('resize', 'Größe ändern')}${on && btn('migrate', 'Auf anderen Node umziehen', { off: !v.migratable || v.migrating || S.nodes.length < 2, title: v.migratable ? '' : v.migrateReason || 'Diese VM kann nicht im laufenden Betrieb umziehen.' })}</div>
      ${on && !v.migratable && h`<p class="soft small">Umzug im laufenden Betrieb geht nur, wenn alle Festplatten auf mehreren Nodes gleichzeitig nutzbar sind.</p>`}
      <section><h2>Festplatten</h2><ul class="list">${v.disks.map(d => h`<li><div><b>${d.claim}</b><br><span class="soft small">${bytes(d.size)}${d.progress !== undefined && d.phase !== 'Succeeded' ? `, Abbild lädt: ${Math.round(d.progress)} %` : ''}</span></div></li>`)}</ul></section>
      ${S.setup.snapshots && h`<section><h2>Snapshots</h2>${v.snapshots.length ? h`<ul class="list">${v.snapshots.map(s => h`<li><div><b>${s.name}</b><br>${s.error ? h`<span class="err small">${s.error}</span>` : h`<span class="soft small">${s.ready ? ago(s.created) : 'Wird erstellt'}</span>`}</div><button class="btn" data-act="restore" data-id="${s.name}" ${!off || !s.ready ? h`disabled title="Dafür muss die VM ausgeschaltet sein"` : ''}>Zurücksetzen</button><button class="btn icon bad" data-act="delSnap" data-id="${s.name}" aria-label="Snapshot ${s.name} löschen">${icon('x')}</button></li>`)}</ul>` : h`<p class="soft">Noch kein Snapshot.</p>`}<p style="margin-top:12px">${btn('snapshot', 'Snapshot anlegen')}</p></section>`}
      <div class="row">${btn('yaml', 'YAML anzeigen')}${btn('delVm', 'VM löschen', { cls: 'bad' })}</div>`];
  },
  app(a) {
    const svc = S.services.filter(s => s.ns === a.ns && s.targets.includes(a.name));
    return [appStatus(a), h`<div class="row">${btn('restartApp', 'Neu starten', { ic: 'again' })}${btn('imageApp', 'Version ändern')}${a.kind !== 'daemonset' && btn('scaleApp', 'Skalieren')}</div>
      ${a.problem && h`<p class="note bad">${a.problem.message || a.problem.reason}</p>`}
      ${facts([['Art', kindName[a.kind]], ['Image', a.images.map(i => h`<div>${i.image}</div>`)], ['Instanzen', `${a.ready} von ${a.want} bereit`], ['Erreichbar über', svc.length ? svc.flatMap(reach).map(x => h`<div>${x}</div>`) : 'Nicht freigegeben'], ['Angelegt', ago(a.created)]])}
      <section><h2>Instanzen</h2>${a.pods.length ? h`<ul class="list">${a.pods.map(p => h`<li><div><b>${p.name}</b><br><span class="soft small">${p.node || 'Noch kein Node'}, ${p.ready ? 'bereit' : p.phase === 'Terminating' ? 'wird beendet' : 'nicht bereit'}${p.restarts ? `, ${p.restarts} Neustarts` : ''}</span></div><button class="btn" data-act="logs" data-id="${p.name}">Protokoll</button></li>`)}</ul>` : h`<p class="soft">Keine laufende Instanz.</p>`}</section>
      ${a.env.length > 0 && h`<section><h2>Umgebungsvariablen</h2>${facts(a.env.map(e => [e.name, /pass|secret|token|key/i.test(e.name) ? '••••••' : e.value || '(leer)']))}</section>`}
      <div class="row">${btn('yaml', 'YAML anzeigen')}${btn('delApp', 'App löschen', { cls: 'bad' })}</div>`];
  },
  node(n) {
    const t = S.setup.talosReady, busy = nodeStatus(n)[0] === 'busy', o = { off: !t || busy };
    return [nodeStatus(n), h`${facts([['Aufgabe', n.controlPlane ? 'Steuerung' : 'Arbeit'], ['Adresse', n.ip], ['Talos', n.talos || n.os], ['Kubernetes', n.kubelet], ['Kernel', n.kernel], ['Hardware-Virtualisierung', n.kvm ? 'Verfügbar' : 'Nicht verfügbar'], [n.measured ? 'CPU genutzt' : 'CPU reserviert', meter(n.cpu, `${num(n.cpu.used)} von ${num(n.cpu.total)} Kernen`)], [n.measured ? 'Speicher genutzt' : 'Speicher reserviert', meter(n.mem, `${bytes(n.mem.used)} von ${bytes(n.mem.total)}`)]])}
      <section><h2>Wartung</h2><div class="row">${n.cordoned ? btn('uncordon', 'Freigeben', { cls: 'main', off: busy }) : btn('cordon', 'Sperren', { off: busy, title: 'Keine neuen Aufgaben annehmen' })}${btn('drain', 'Räumen', { off: busy || S.nodes.length < 2, title: 'Alle Aufgaben auf andere Nodes verschieben' })}${btn('reboot', 'Neu starten', { ...o, ic: 'again' })}${btn('upgrade', 'Talos aktualisieren', o)}${btn('shutdown', 'Herunterfahren', { ...o, cls: 'bad', ic: 'stop' })}</div></section>
      ${t ? h`<section><h2>Talos</h2><div class="row">${btn('services', 'Dienste')}${btn('dmesg', 'Systemprotokoll')}${btn('config', 'Konfiguration ansehen')}${btn('patch', 'Konfiguration ändern')}</div></section>` : h`<p class="note">Neustart, Upgrade und Konfiguration brauchen Zugriff auf die Talos-API. <a href="#einrichtung">Zur Einrichtung</a></p>`}
      <section><h2>Läuft hier</h2>${n.blocks.some(b => b.type !== 'system') ? h`<ul class="list">${n.blocks.filter(b => b.type !== 'system').map(b => h`<li><div><b>${b.name}</b><br><span class="soft small">${b.type === 'vm' ? 'VM' : 'App'}, ${bytes(b.mem)} reserviert</span></div><button class="btn" data-find="${b.type}|${b.ns}|${b.name}">Ansehen</button></li>`)}</ul>` : h`<p class="soft">Nur Systemdienste.</p>`}</section>`];
  },
  volume: v => [volStatus(v), h`${facts([['Größe', bytes(v.size)], ['Verwendet von', v.usedBy.join(', ') || 'Niemandem'], ['Speicherklasse', v.class], ['Zugriff', v.shared ? 'Von mehreren Nodes gleichzeitig' : 'Von einem Node'], ['Angelegt', ago(v.created)]])}
    <div class="row">${btn('grow', 'Vergrößern', { off: !v.expandable || v.phase !== 'Bound', title: v.expandable ? '' : 'Die Speicherklasse erlaubt kein Vergrößern.' })}${btn('yaml', 'YAML anzeigen')}${btn('delVolume', 'Volume löschen', { cls: 'bad', off: v.usedBy.length > 0, title: v.usedBy.length ? 'Wird noch verwendet' : '' })}</div>`],
  service: s => [null, h`${facts([['Führt zu', s.targets.join(', ') || 'Keinem bekannten Ziel'], ['Adresse', reach(s).map(x => h`<div>${x}</div>`)], ['Im Cluster', s.ip], ['Ports', s.ports.map(p => h`<div>${p.port} zu ${p.target}, ${p.protocol}</div>`)], ['Angelegt', ago(s.created)]])}<div class="row">${btn('yaml', 'YAML anzeigen')}${btn('delService', 'Freigabe löschen', { cls: 'bad', off: s.system })}</div>`],
};
const VIEWS_ICON = { vm: 'vm', app: 'app', node: 'node', volume: 'disk', service: 'net' };
function drawPanel() {
  if (!panel) return;
  const [type, o] = find(panel);
  if (!o) { $('panel').close(); return; }
  const [st, body] = DETAIL[type](o), out = String(h`<div class="dh">${chip(VIEWS_ICON[type], type === 'app')}<div><h2>${o.name}</h2>${st && status(st)}${o.ns && h`<span class="soft small">Bereich ${o.ns}</span>`}</div><button class="btn icon" data-closepanel aria-label="Schließen">${icon('x')}</button></div><div class="db">${body}</div>`);
  if (out === panelKey) return;
  const top = $('panel').scrollTop, f = focusKey($('panel')); panelKey = out; $('panel').innerHTML = out; $('panel').scrollTop = top; refocus($('panel'), f);
}
function openPanel(id) { panel = id; panelKey = ''; drawPanel(); if (panel && !$('panel').open) $('panel').showModal(); $('panel').scrollTop = 0; }
$('panel').addEventListener('close', () => { panel = null; });

// Beim Neuzeichnen bleibt der Tastaturfokus auf demselben Knopf.
const focusKey = root => { const a = document.activeElement; return root.contains(a) && [a.dataset.act, a.dataset.id, a.dataset.open, a.dataset.find]; };
const refocus = (root, k) => { if (k) [...root.querySelectorAll('button')].find(b => [b.dataset.act, b.dataset.id, b.dataset.open, b.dataset.find].every((x, i) => x === k[i]))?.focus({ preventScroll: true }); };

function draw() {
  if (!S) return;
  const id = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'uebersicht', v = VIEWS[id];
  if (id !== view) { view = id; last = ''; $('search').value = ''; scrollTo(0, 0); }
  document.title = `${v.title} – TalosVirtManager`; $('title').textContent = v.title; $('search').hidden = Boolean(v.nosearch);
  const nav = String(h`<div class="brand"><img src="icon.svg" alt="">TalosVirtManager</div>${Object.entries(VIEWS).map(([k, x]) => h`<a href="#${k}" ${k === id ? h`aria-current="page"` : ''}>${icon(x.icon)}${x.nav || x.title}<span class="count">${x.count?.()}</span></a>`)}<div class="grow"></div>${demo ? h`<p class="foot2">Demo mit Beispieldaten</p>` : h`<button data-act="logout">${icon('out')}Abmelden</button>`}`);
  if ($('nav').dataset.k !== nav) { $('nav').dataset.k = nav; $('nav').innerHTML = nav; }
  const out = String(h`${offline && h`<p class="note bad">${offline} Angezeigt wird der letzte bekannte Stand.</p>`}${v.render()}${v.system && h`<label class="check"><input type="checkbox" id="sys" ${showSystem ? h`checked` : ''}><span>Systemdienste anzeigen</span></label>`}`);
  if (out !== last) { const f = focusKey($('main')); last = out; $('main').innerHTML = out; put($('tools'), v.tools?.()); refocus($('main'), f); }
  drawPanel();
}

async function load() {
  try { S = await api('GET', '/state'); offline = false; $('login').hidden = true; $('shell').hidden = false; } catch (e) {
    if (e.status === 401) return login();
    offline = e.message; if (!S) { $('shell').hidden = false; put($('main'), h`<p class="note bad">${e.message}</p>`); return; }
  }
  draw();
}
let timer;
const loop = async () => { clearTimeout(timer); if (!document.hidden && $('login').hidden) await load(); timer = setTimeout(loop, S?.vms.some(v => vmStatus(v)[0] === 'busy') ? 2500 : 5000); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });

function login() {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (!$('login').hidden) return;
  S = null; $('shell').hidden = true; $('login').hidden = false;
  put($('login'), h`<div class="art" aria-hidden="true">${[[5, 3, 2, 4], [2, 6, 3, 3], [4, 2, 5, 1, 2]].map(r => h`<i>${r.map(x => h`<s style="flex:${x}"></s>`)}</i>`)}</div>
    <form><h1>TalosVirtManager</h1><label class="field"><span>Passwort</span><input id="pw" type="password" autocomplete="current-password"></label><p class="err" role="alert" hidden></p><button class="btn main">Anmelden</button>
    <details><summary>Passwort nicht zur Hand?</summary><div><p class="small">Das bei der Installation erzeugte Passwort liest du mit kubectl aus:</p><pre class="out">kubectl -n talos-virt-manager get secret talosvirtmanager-admin -o jsonpath='{.data.password}' | base64 -d</pre></div></details></form>`);
  const f = $('login').querySelector('form'); $('pw').focus();
  f.onsubmit = async e => { e.preventDefault(); const er = f.querySelector('.err'); er.hidden = true; try { await api('POST', '/login', { password: $('pw').value }); $('login').hidden = true; $('login').textContent = ''; await load(); } catch (x) { er.textContent = x.message; er.hidden = false; $('pw').select(); } };
}

// Bildschirm einer VM
let rfb;
async function screen(v) {
  const d = $('screen');
  put(d, h`<div class="sh"><b>${v.name}</b><button class="btn" id="cad">Strg+Alt+Entf</button><button class="btn" id="full">Vollbild</button><button class="btn icon" id="bye" aria-label="Schließen">${icon('x')}</button></div><div id="vnc">Verbindung wird aufgebaut …</div>`);
  d.showModal(); $('bye').onclick = () => d.close(); $('full').onclick = () => d.requestFullscreen?.().catch(() => toast('Vollbild ist hier nicht möglich.', true));
  if (demo) { $('vnc').textContent = `${v.name} login: _`; $('cad').onclick = () => toast('Strg+Alt+Entf gesendet'); return; }
  try {
    const { default: RFB } = await import('/vendor/novnc/core/rfb.js');
    if (!d.open) return;
    $('vnc').textContent = '';
    rfb = new RFB($('vnc'), `${location.origin.replace(/^http/, 'ws')}/api/vnc/${v.ns}/${v.name}`, { wsProtocols: ['plain.kubevirt.io'] });
    rfb.scaleViewport = true; rfb.background = '#000'; rfb.focus();
    rfb.addEventListener('disconnect', e => { rfb = null; if (d.open) $('vnc').textContent = e.detail.clean ? 'Verbindung beendet.' : 'Keine Verbindung zum Bildschirm. Läuft die VM, schließe dieses Fenster und öffne es erneut.'; });
    $('cad').onclick = () => { rfb?.sendCtrlAltDel(); rfb?.focus(); };
  } catch (e) { $('vnc').textContent = `Der Bildschirm lässt sich nicht öffnen: ${e.message}`; }
}
$('screen').addEventListener('close', () => { rfb?.disconnect(); rfb = null; });

const vmAct = (v, a, msg, body) => act('POST', `/vms/${v.ns}/${v.name}/${a}`, body || {}, msg);
const nodeAct = (n, a, msg, body) => act('POST', `/nodes/${n.name}/${a}`, body || {}, msg);
const appPath = a => `/apps/${a.kind}/${a.ns}/${a.name}`;
const layout = g => { grid = g; try { localStorage.setItem('tvm-vms', g ? 'kacheln' : 'liste'); } catch { /* nur für diese Sitzung */ } draw(); };
const ACT = {
  tiles: () => layout(true), rows: () => layout(false), show: (v, id) => openPanel(id),
  newVm: F.newVm, newApp: F.newApp, newVolume: F.newVolume, newService: F.newService, newIngress: F.newIngress, password: F.changePassword,
  logout: async () => { await api('POST', '/logout', {}); login(); },
  job: (_, id) => showText('Verlauf', () => S.jobs.find(j => j.id === id)?.log),
  start: v => vmAct(v, 'start', `${v.name} startet`), pause: v => vmAct(v, 'pause', `${v.name} pausiert`), unpause: v => vmAct(v, 'unpause', `${v.name} läuft weiter`), migrate: v => vmAct(v, 'migrate', `${v.name} zieht um`), screen,
  stop: v => confirm(`${v.name} herunterfahren?`, 'Das Betriebssystem wird sauber beendet. Nach drei Minuten ohne Reaktion wird die VM ausgeschaltet.', 'Herunterfahren', () => vmAct(v, 'stop', `${v.name} fährt herunter`)),
  kill: v => confirm(`${v.name} sofort ausschalten?`, 'Das wirkt wie ein gezogener Netzstecker. Ungespeicherte Daten gehen verloren.', 'Sofort ausschalten', () => vmAct(v, 'stop', `${v.name} ausgeschaltet`, { force: true })),
  restart: v => confirm(`${v.name} neu starten?`, 'Laufende Dienste in der VM sind kurz nicht erreichbar.', 'Neu starten', () => vmAct(v, 'restart', `${v.name} startet neu`)),
  resize: F.resizeVm, snapshot: F.snapshotVm,
  restore: (v, id) => confirm(`${v.name} zurücksetzen?`, `Die Festplatten werden auf den Stand von „${id}“ gebracht. Alles, was danach geändert wurde, geht verloren.`, 'Zurücksetzen', () => vmAct(v, 'restore', 'VM wird zurückgesetzt', { snapshot: id })),
  delSnap: (v, id) => confirm('Snapshot löschen?', `„${id}“ wird endgültig gelöscht. Die VM bleibt unverändert.`, 'Snapshot löschen', () => act('DELETE', `/snapshots/${v.ns}/${id}`, null, 'Snapshot gelöscht')),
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
  yaml: (o, _, type) => showText(`YAML von ${o.name}`, async () => (await api('GET', `/yaml/${type === 'app' ? o.kind : type}/${o.ns || '-'}/${o.name}`)).yaml),
};

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-copy],[data-find],[data-closepanel],[data-open]'); if (!t || t.disabled) return;
  const d = t.dataset;
  if ('closepanel' in d) return $('panel').close();
  if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast('Kopiert'); } catch { toast('Kopieren ist hier nicht möglich. Markiere den Text von Hand.', true); } return; }
  if (d.find) { const [type, ns, name] = d.find.split('|'), o = S[lookup[type]].find(x => x.ns === ns && x.name === name); if (o) openPanel(open(type, o)); return; }
  if (!d.act) return d.open && !e.target.closest('a') && openPanel(d.open);
  const [type, o] = d.id?.includes('|') ? find(d.id) : panel && $('panel').contains(t) ? find(panel) : [];
  t.disabled = true;
  try { await ACT[d.act](o, d.id, type); } catch (x) { toast(x.message, true); } finally { t.disabled = false; }
});
document.addEventListener('change', e => { if (e.target.id === 'sys') { showSystem = e.target.checked; draw(); } });
$('search').addEventListener('input', draw);
addEventListener('hashchange', () => { if ($('panel').open) $('panel').close(); draw(); });
F.connect(() => S, load);
loop();
