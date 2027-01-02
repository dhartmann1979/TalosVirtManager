// Formulare zum Anlegen und Ändern.
import { api } from './api.js';
import { APPS } from './catalog.js';
import { osBadge, h, field, check, picks, form, toast, icon, bytes, label, moment , put } from './ui.js';

const GB = 2 ** 30;
let S = () => ({}), reload = () => {};
export const connect = (state, r) => { S = state; reload = r; };
export async function act(method, path, body, done) { const r = await api(method, path, body); if (done) toast(done); await reload(); return r; }

const spaces = value => h`${field('Bereich', 'ns', { value, list: 'spaces', autocomplete: 'off' }, 'Ordnet zusammen, was zusammengehört (Namespace). Neue Namen werden angelegt.')}<datalist id="spaces">${S().namespaces.map(n => h`<option value="${n}">`)}</datalist>`;
const classes = vm => field('Speicherklasse', 'storageClass', { value: '', options: [['', `Standard${(c => c ? ` (${c.name})` : '')((vm && S().classes.find(c => c.forVms)) || S().classes.find(c => c.default))}`], ...S().classes.map(c => [c.name, c.name])] });
const shared = (hint, on = false) => check('Auf mehreren Nodes gleichzeitig nutzbar', 'shared', on, hint);
const noStorage = () => S().setup.storage ? '' : h`<p class="note bad">Es gibt noch keine Speicherklasse im Cluster. Ohne sie bleibt der Speicher auf „Wartet“. Mehr dazu unter „Einstellungen“.</p>`;
const nameField = (ph, value = '') => field('Name', 'name', { placeholder: ph, value, autocomplete: 'off', autofocus: true, maxlength: 50 }, 'Kleinbuchstaben, Ziffern und Bindestriche');

const SIZES = { klein: [1, 2], mittel: [2, 4], gross: [4, 8], eigen: null };
export async function newVm() {
  const images = await api('GET', '/images');
  form({
    title: 'Neue VM', submit: 'VM anlegen',
    body: h`${noStorage()}
      <div class="grid">${nameField('web01')}${spaces('vms')}</div>
      <fieldset><legend>Betriebssystem</legend>${picks('image', [...images.map(i => [i.id, h`${osBadge(i.label)} ${i.label}`, `${i.iso ? 'Installations-ISO' : 'Sofort startklar'} · mind. ${i.min.cores} ${i.min.cores === 1 ? 'Kern' : 'Kerne'}, ${i.min.memory} GB RAM, ${i.min.disk} GB`]), ['windows', h`${osBadge('Windows')} Eigene Windows-ISO`, 'Adresse selbst angeben'], ['iso', 'Andere ISO', 'Selbst installieren'], ['url', 'Eigenes Abbild', 'qcow2, img oder raw']], images[0].id)}
        <p class="note" data-image></p><div data-for="url">${field('Adresse der Datei', 'url', { type: 'url', placeholder: 'https://…' }, 'Der Cluster lädt die Datei von dort herunter.')}</div></fieldset>
      <fieldset><legend>Größe</legend>${picks('size', [['klein', 'Klein', '1 Kern, 2 GB'], ['mittel', 'Mittel', '2 Kerne, 4 GB'], ['gross', 'Groß', '4 Kerne, 8 GB'], ['eigen', 'Eigene', 'Selbst festlegen']], 'mittel')}
        <div class="grid"><div data-for="own">${field('CPU-Kerne', 'cores', { type: 'number', min: 1, max: 128, value: 2 })}</div><div data-for="own">${field('Arbeitsspeicher in GB', 'memory', { type: 'number', min: 1, max: 2048, value: 4 })}</div>${field('Festplatte in GB', 'disk', { type: 'number', min: 1, value: 20 })}</div></fieldset>
      <fieldset data-for="login"><legend>Zugang</legend><div class="grid">${field('Benutzername', 'user', { autocomplete: 'off' })}${field('Passwort', 'password', { type: 'password', autocomplete: 'new-password' }, 'Oder unten einen SSH-Schlüssel angeben')}</div>${field('Öffentlicher SSH-Schlüssel', 'sshKeys', { rows: 2, placeholder: 'ssh-ed25519 AAAA…' })}</fieldset>
      <fieldset data-for="desktop"><legend>Grafische Oberfläche</legend>${picks('desktop', [['none', 'Ohne', 'Für Server'], ['xfce', 'Xfce', 'Schlank und schnell'], ['gnome', 'GNOME', 'Modern, braucht mehr Speicher']], 'none')}<p class="note" data-for="desktopnote">Die Oberfläche wird beim ersten Start installiert. Das dauert je nach Leitung 10 bis 30 Minuten, danach startet die VM einmal neu.</p></fieldset>
      <details><summary>Weitere Einstellungen</summary><div>${S().setup.sidecar && check('Zwischenablage mit der Konsole abgleichen', 'clipboard', false, 'Für VMs mit grafischer Oberfläche. Text kopieren und einfügen in beide Richtungen.')}<div data-for="login2">${field('Tastatur', 'keyboard', { value: 'de', options: [['de', 'Deutsch'], ['ch', 'Schweiz'], ['us', 'Englisch (USA)'], ['gb', 'Englisch (UK)'], ['fr', 'Französisch']] })}</div>${classes(true)}${shared('Nötig, damit die VM im laufenden Betrieb auf einen anderen Node umziehen kann. Die Speicherklasse muss das unterstützen.', S().nodes.length > 1 && Boolean(S().classes.find(c => c.forVms)?.migratable))}<div data-for="iso">${field('Größe der ISO-Datei in GB', 'isoSize', { type: 'number', min: 1, max: 64, value: 8 })}</div>${check('Nach dem Anlegen starten', 'start', true)}</div></details>`,
    onOpen(f) {
      const sync = e => {
        const img = f.elements.image.value, preset = images.find(i => i.id === img), iso = img === 'iso' || img === 'windows' || Boolean(preset?.iso);
        const vis = { url: !preset && img !== 'windows' || img === 'windows', iso: img === 'iso' || img === 'windows', login: !iso, login2: !iso, desktop: Boolean(preset?.desktop), desktopnote: f.elements.desktop.value !== 'none', own: f.elements.size.value === 'eigen' };
        f.querySelectorAll('[data-for]').forEach(el => { el.hidden = !vis[el.dataset.for]; });
        if (SIZES[f.elements.size.value]) [f.elements.cores.value, f.elements.memory.value] = SIZES[f.elements.size.value];
        const info = f.querySelector('[data-image]'), wanted = preset?.iso ? preset.id : '';
        info.hidden = !wanted;
        if (wanted && info.dataset.id !== wanted) {
          info.dataset.id = wanted; info.textContent = 'Neueste Datei wird ermittelt …';
          api('GET', `/images/${wanted}`).then(r => { if (info.dataset.id !== wanted) return; put(info, h`Aktuelle Datei: <a href="${r.url}" target="_blank" rel="noopener">${/fwlink/.test(r.url) ? 'Download bei Microsoft' : r.url.split('/').pop()}</a>${preset.windows && h`<br>Testversion mit begrenzter Laufzeit. Es gelten die Lizenzbedingungen von Microsoft.`}`); }).catch(e => { if (info.dataset.id === wanted) info.textContent = e.message; });
        }
        const clip = f.elements.clipboard, gui = preset?.desktop && f.elements.desktop.value !== 'none';
        if (clip && (!e || e.target.name === 'image' || e.target.name === 'desktop')) clip.checked = Boolean(gui || iso);
        if (e?.target.name === 'desktop' && gui && Number(f.elements.disk.value) < 40) f.elements.disk.value = 40;
        if (!e || e.target.name === 'image') {
          f.elements.user.value = preset?.user || 'admin';
          const need = preset?.min;
          for (const k of ['cores', 'memory', 'disk']) f.elements[k].min = need?.[k] ?? 1;
          if (preset) { f.elements.size.value = 'eigen'; for (const k of ['cores', 'memory', 'disk']) f.elements[k].value = preset.rec[k]; f.querySelectorAll('[data-for=own]').forEach(el => { el.hidden = false; }); }
          if (img === 'windows') { f.elements.disk.value = 64; if (f.elements.size.value !== 'eigen') f.elements.size.value = 'gross'; [f.elements.cores.value, f.elements.memory.value] = SIZES.gross; }
        }
      };
      f.addEventListener('change', sync); sync();
    },
    async onSubmit(v) {
      const iso = v.image === 'iso' || v.image === 'windows' || Boolean(images.find(i => i.id === v.image)?.iso);
      await act('POST', '/vms', { ...v, desktop: images.find(i => i.id === v.image)?.desktop ? v.desktop : 'none', source: iso ? 'iso' : v.image === 'url' ? 'url' : 'image', windows: v.image === 'windows' }, `VM ${v.name} wird angelegt`);
    },
  });
}
export const resizeVm = v => form({
  title: `Größe von ${v.name}`, submit: 'Größe speichern',
  body: h`<div class="grid">${field('CPU-Kerne', 'cores', { type: 'number', min: 1, max: 128, value: v.cores })}${field('Arbeitsspeicher in GB', 'memory', { type: 'number', min: 1, value: Math.max(1, Math.round(v.memory / GB)) })}</div>${v.status !== 'Stopped' && h`<p class="note">Die VM läuft. Die neue Größe gilt nach dem nächsten Neustart.</p>`}`,
  onSubmit: b => act('POST', `/vms/${v.ns}/${v.name}/resize`, b, 'Größe gespeichert'),
});
export const clipboardVm = v => form(v.clipboard ? {
  title: `Zwischenablage von ${v.name}`, submit: 'Abgleich entfernen', body: h`<p>Kopierter Text wird dann nicht mehr zwischen dir und der VM abgeglichen. Das gilt ab dem nächsten Neustart der VM.</p>`,
  onSubmit: () => act('POST', `/vms/${v.ns}/${v.name}/clipboard`, { on: false }, 'Abgleich entfernt'),
} : S().setup.sidecar ? {
  title: `Zwischenablage für ${v.name} einrichten`, submit: 'Einrichten',
  body: h`<p>Text, den du kopierst, lässt sich danach in der VM einfügen und umgekehrt. Das ist für VMs mit grafischer Oberfläche gedacht.</p><ul class="list"><li><div><b>Neustart nötig</b><br><span class="soft">Die VM bekommt den Abgleich beim nächsten Start über „Neu starten“ oder „Einschalten“. Ein Neustart aus der VM heraus reicht nicht.</span></div></li><li><div><b>Programm in der VM</b><br><span class="soft">In der VM muss „spice-vdagent“ laufen. Die Anleitung findest du in der Konsole unter „Zwischenablage“.</span></div></li><li><div><b>Umzug im laufenden Betrieb</b><br><span class="soft">Klappt nur, wenn dein KubeVirt QEMU 10.1 oder neuer mitbringt.</span></div></li></ul>`,
  onSubmit: () => act('POST', `/vms/${v.ns}/${v.name}/clipboard`, { on: true }, 'Eingerichtet, aktiv nach dem Neustart'),
} : { title: 'Zwischenablage', body: h`<p>Der Abgleich ist im Cluster noch nicht freigeschaltet. Unter „Einstellungen“ steht, wie das geht.</p>` });
export const snapshotVm = v => form({
  title: `Snapshot von ${v.name}`, submit: 'Snapshot anlegen',
  body: h`${!S().setup.snapshotClass && h`<p class="note bad">Im Cluster ist keine Snapshot-Klasse eingerichtet. Der Speicheranbieter muss Snapshots unterstützen, sonst schlägt das hier fehl.</p>`}${field('Name', 'snapshot', { value: `${v.name.slice(0, 40)}-${new Date().toLocaleString('sv').replace(/\D/g, '').slice(0, 12)}`, autofocus: true })}${v.status !== 'Stopped' && !v.agent && h`<p class="note">In der VM läuft kein Gast-Agent. Der Snapshot entspricht dann dem Zustand nach einem Stromausfall. Für einen sauberen Stand die VM vorher ausschalten.</p>`}`,
  onSubmit: b => act('POST', `/vms/${v.ns}/${v.name}/snapshot`, b, 'Snapshot wird erstellt'),
});

export const newApp = () => form({
  title: 'Neue App', submit: 'App starten',
  body: h`<fieldset class="cat"><legend>Aus dem Katalog (${Object.keys(APPS).length} Apps)</legend><input type="search" data-catq placeholder="Suchen, zum Beispiel Paperless oder Medien" aria-label="App suchen"><div class="catlist">${picks('catalog', [['', 'Eigene', 'Selbst ausfüllen']], '')}${[...new Set(Object.values(APPS).map(a => a.group))].map(g => h`<section data-group="${g}"><h3>${g}</h3>${picks('catalog', Object.entries(APPS).filter(([, a]) => a.group === g).map(([id, a]) => [id, h`${osBadge(a.label)} ${a.label}`, a.about]), null)}</section>`)}</div></fieldset><div class="grid">${nameField('wiki')}${spaces('apps')}</div>
    ${field('Container-Image', 'image', { placeholder: 'nginx:1.29', autocomplete: 'off' }, 'Aus Docker Hub oder mit vollständiger Adresse, zum Beispiel ghcr.io/name/app:1.2')}
    <div class="grid">${field('Instanzen', 'replicas', { type: 'number', min: 0, max: 100, value: 1 })}${field('Arbeitsspeicher in MB', 'memory', { type: 'number', min: 16, value: 128 }, 'Wird für jede Instanz reserviert')}</div>
    <fieldset><legend>Erreichbarkeit</legend>${picks('expose', [['ClusterIP', 'Nur im Cluster', 'Für andere Apps'], ['NodePort', 'Im Netzwerk', 'Port auf jedem Node'], ['LoadBalancer', 'Eigene Adresse', S().setup.dhcp ? 'IP vom Router (DHCP)' : 'Braucht Load Balancer'], ['none', 'Gar nicht', 'Zum Beispiel für Jobs']], 'ClusterIP')}${field('Port der App', 'port', { type: 'number', min: 1, max: 65535, value: 80 })}</fieldset>
    <details><summary>Dauerhafter Speicher</summary><div>${noStorage()}<div class="grid">${field('Größe in GB', 'volumeSize', { type: 'number', min: 1 }, 'Leer lassen, wenn die App nichts speichern soll')}${field('Pfad im Container', 'volumePath', { placeholder: '/data' })}${classes()}</div>${shared('Nötig für mehrere Instanzen mit gemeinsamem Speicher.')}</div></details>
    <details><summary>Umgebungsvariablen</summary><div><div data-env></div><button type="button" class="btn" data-addenv>${icon('plus')}Variable hinzufügen</button></div></details>`,
  onOpen(f) {
    // Das Namensfeld bekommt den Fokus, der Katalog darüber soll trotzdem zu sehen sein.
    requestAnimationFrame(() => f.querySelector('[data-catq]').scrollIntoView({ block: 'end' }));
    const q = f.querySelector('[data-catq]');
    q.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
    q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); for (const s of f.querySelectorAll('[data-group]')) { let n = 0; for (const l of s.querySelectorAll('label')) { const hit = !t || `${s.dataset.group} ${l.textContent}`.toLowerCase().includes(t); l.hidden = !hit; if (hit) n++; } s.hidden = !n; } });
    const box = f.querySelector('[data-env]'); box.style.cssText = 'display:grid;gap:8px';
    const add = () => { const d = document.createElement('div'); d.className = 'env'; d.innerHTML = String(h`<input aria-label="Name" placeholder="NAME"><input aria-label="Wert" placeholder="Wert"><button type="button" class="btn icon" aria-label="Entfernen">${icon('x')}</button>`); d.querySelector('button').onclick = () => d.remove(); box.append(d); };
    f.querySelector('[data-addenv]').onclick = () => { add(); box.lastChild.querySelector('input').focus(); }; add();
    f.addEventListener('change', e => {
      const a = e.target.name === 'catalog' && APPS[e.target.value]; if (!a) return;
      for (const k of ['image', 'port', 'memory', 'volumeSize', 'volumePath']) f.elements[k].value = a[k];
      if (!f.elements.name.value) f.elements.name.value = e.target.value;
      box.replaceChildren(); for (const [k, v] of a.env) { add(); const [n, w] = box.lastChild.querySelectorAll('input'); n.value = k; w.value = v || (/SECRET_KEY$/.test(k) ? Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('') : ''); w.placeholder = 'Selbst festlegen'; w.required = true; } if (!a.env.length) add();
      for (const d of f.querySelectorAll('details')) d.open = Boolean(d.querySelector('[name=volumeSize]') && a.volumeSize) || Boolean(a.env.length && d.querySelector('[data-env]'));
    });
  },
  onSubmit: (v, f) => act('POST', '/apps', { ...v, port: v.expose === 'none' ? '' : v.port, env: [...f.querySelectorAll('.env')].map(d => ({ name: d.children[0].value.trim(), value: d.children[1].value })) }, `App ${v.name} wird gestartet`),
});
export const scaleApp = a => form({ title: `${a.name} skalieren`, submit: 'Anzahl speichern', body: field('Instanzen', 'replicas', { type: 'number', min: 0, max: 100, value: a.want, autofocus: true }, '0 hält die App an, ohne sie zu löschen'), onSubmit: b => act('POST', `/apps/${a.kind}/${a.ns}/${a.name}/scale`, b, 'Anzahl geändert') });
export const imageApp = a => form({
  title: `${a.name} aktualisieren`, submit: 'Aktualisieren',
  body: h`${a.images.length > 1 ? field('Container', 'container', { options: a.images.map(i => [i.container, i.container]) }) : h`<input type="hidden" name="container" value="${a.images[0].container}">`}${field('Neues Image', 'image', { value: a.images[0].image, autofocus: true }, 'Die alte Version läuft weiter, bis die neue bereit ist, sofern die App mehrere gleichzeitig erlaubt.')}`,
  onOpen: f => { if (a.images.length > 1) f.elements.container.onchange = e => { f.elements.image.value = a.images.find(i => i.container === e.target.value).image; }; },
  onSubmit: b => act('POST', `/apps/${a.kind}/${a.ns}/${a.name}/image`, b, 'Neue Version wird ausgerollt'),
});

export const newVolume = () => form({ title: 'Neues Volume', submit: 'Volume anlegen', body: h`${noStorage()}<div class="grid">${nameField('daten')}${spaces('apps')}${field('Größe in GB', 'size', { type: 'number', min: 1, value: 10 })}${classes()}</div>${shared('Die Speicherklasse muss das unterstützen.')}`, onSubmit: b => act('POST', '/volumes', b, `Volume ${b.name} angelegt`) });
export const growVolume = v => form({ title: `${v.name} vergrößern`, submit: 'Vergrößern', body: field('Neue Größe in GB', 'size', { type: 'number', min: Math.ceil(v.size / GB) + 1, value: Math.ceil(v.size / GB) + 10 }, `Aktuell ${bytes(v.size)}. Verkleinern ist nicht möglich.`), onSubmit: b => act('POST', `/volumes/${v.ns}/${v.name}/expand`, b, 'Volume wird vergrößert') });

export const addIscsi = () => form({ title: 'iSCSI-Laufwerk verbinden', submit: 'Verbinden',
  body: h`<fieldset><legend>Wofür?</legend>${picks('use', [['vm', 'Festplatte für eine VM', 'Blockgerät'], ['app', 'Speicher für eine App', 'Mit Dateisystem']], 'vm')}</fieldset>
    <div class="grid">${nameField('iscsi-1')}${spaces('vms')}${field('Größe in GB', 'size', { type: 'number', min: 1 }, 'Wie auf dem NAS angelegt')}</div>
    <div class="grid">${field('Portal', 'portal', { placeholder: 'nas.example.com:3260', autocomplete: 'off' }, 'Adresse des NAS')}${field('Ziel (IQN)', 'iqn', { placeholder: 'iqn.2000-01.com.synology:nas.vm1', autocomplete: 'off' })}${field('LUN', 'lun', { type: 'number', min: 0, max: 255, value: 0 })}</div>
    <details><summary>Anmeldung (CHAP) und Dateisystem</summary><div class="grid">${field('Benutzername', 'user', { autocomplete: 'off' })}${field('Passwort', 'password', { type: 'password', autocomplete: 'new-password' })}${field('Dateisystem für Apps', 'fsType', { options: [['ext4', 'ext4'], ['xfs', 'xfs']] })}</div></details>
    <p class="note">Das NAS muss die Kennungen deiner Nodes zulassen. Nutze jede LUN nur an einer Stelle, sonst gehen Daten verloren. Ein leeres Laufwerk für eine App wird beim ersten Start formatiert.</p>`,
  onSubmit: v => act('POST', '/storage', { ...v, kind: 'iscsi' }, `${v.name} verbunden`) });
export const addNfs = () => form({ title: 'NFS-Freigabe verbinden', submit: 'Verbinden',
  body: h`<div class="grid">${nameField('medien')}${spaces('apps')}${field('Größe in GB', 'size', { type: 'number', min: 1, value: 100 }, 'Nur zur Anzeige, das NAS begrenzt selbst')}</div>
    <div class="grid">${field('Server', 'host', { placeholder: 'nas.example.com', autocomplete: 'off' })}${field('Freigegebener Pfad', 'path', { placeholder: '/volume1/medien', autocomplete: 'off' })}</div>
    <p class="soft small">Für Apps, zum Beispiel Filme, Fotos oder Dokumente. Das NAS muss allen Nodes den Zugriff erlauben.</p>`,
  onSubmit: v => act('POST', '/storage', { ...v, kind: 'nfs' }, `${v.name} verbunden`) });
export const addVmDisk = v => {
  const free = S().volumes.filter(x => x.ns === v.ns && !x.system && !x.temporary && !x.usedBy.length);
  form({ title: `Festplatte für ${v.name}`, submit: 'Hinzufügen',
    body: h`<fieldset><legend>Welche?</legend>${picks('how', [['new', 'Neue, leere Festplatte', 'Aus dem Cluster-Speicher'], ['old', 'Vorhandenes Volume', free.length ? 'Auch iSCSI-Laufwerke' : 'Keines frei']], 'new')}</fieldset>
      <div data-for="new"><div class="grid">${field('Größe in GB', 'size', { type: 'number', min: 1, value: 50 })}${classes()}</div></div>
      <div data-for="old">${free.length ? field('Volume', 'claim', { options: free.map(x => [x.name, `${x.name}, ${bytes(x.size)}`]) }) : h`<p class="soft">Im Bereich „${v.ns}“ ist kein Volume frei.</p>`}</div>
      ${v.status !== 'Stopped' && h`<p class="note">Die VM läuft. Die Festplatte erscheint nach dem nächsten Neustart.</p>`}`,
    onOpen(f) { const sync = () => f.querySelectorAll('[data-for]').forEach(e => { e.hidden = e.dataset.for !== f.elements.how.value; }); f.addEventListener('change', sync); sync(); },
    onSubmit: b => act('POST', `/vms/${v.ns}/${v.name}/disks/add`, b.how === 'old' ? { claim: b.claim || '-' } : { size: b.size, storageClass: b.storageClass }, 'Festplatte hinzugefügt') });
};
export const newService = app => {
  const s = S(), targets = [...s.vms.map(v => ['vm', v]), ...s.apps.filter(a => !a.system).map(a => [a.kind, a])];
  form({
    title: 'Freigabe anlegen', submit: 'Freigabe anlegen',
    body: h`${field('Ziel', 'to', { options: targets.map(([k, t]) => [`${t.ns}|${k}/${t.name}`, `${t.name} (${k === 'vm' ? 'VM' : 'App'}, ${t.ns})`]), value: app && `${app.ns}|${app.kind}/${app.name}` })}${nameField('web01-ssh', app && (s.services.some(x => x.ns === app.ns && x.name === app.name) ? `${app.name}-web` : app.name))}
      <fieldset><legend>Erreichbarkeit</legend>${picks('type', [['ClusterIP', 'Nur im Cluster', 'Für andere Apps'], ['NodePort', 'Im Netzwerk', 'Port auf jedem Node'], ['LoadBalancer', 'Eigene Adresse', S().setup.dhcp ? 'IP vom Router (DHCP)' : 'Braucht Load Balancer']], 'NodePort')}</fieldset>
      <div class="grid">${field('Port', 'port', { type: 'number', min: 1, max: 65535, value: app ? app.ports[0] || 80 : 22 })}${field('Port im Ziel', 'targetPort', { type: 'number', min: 1, max: 65535 }, 'Leer: derselbe Port')}${field('Protokoll', 'protocol', { options: [['TCP', 'TCP'], ['UDP', 'UDP']] })}</div>`,
    onSubmit: b => { if (!b.to) throw new Error('Es gibt noch keine VM oder App als Ziel.'); const [ns, target] = b.to.split('|'); return act('POST', '/services', { ...b, ns, target }, 'Freigabe angelegt'); },
  });
};
export const editService = s => {
  const p = s.ports[0];
  form({
    title: `Freigabe ${s.name} ändern`, submit: 'Speichern',
    body: h`<fieldset><legend>Erreichbarkeit</legend>${picks('type', [['ClusterIP', 'Nur im Cluster', 'Für andere Apps'], ['NodePort', 'Im Netzwerk', 'Port auf jedem Node'], ['LoadBalancer', 'Eigene Adresse', S().setup.dhcp ? 'IP vom Router (DHCP)' : 'Braucht Load Balancer']], s.type)}</fieldset>
      <div class="grid">${field('Port', 'port', { type: 'number', min: 1, max: 65535, value: p.port })}${field('Port im Ziel', 'targetPort', { type: 'number', min: 1, max: 65535, value: Number.isInteger(p.target) ? p.target : '' })}${field('Protokoll', 'protocol', { options: [['TCP', 'TCP'], ['UDP', 'UDP']], value: p.protocol })}</div>`,
    onSubmit: b => act('POST', `/services/${s.ns}/${s.name}`, b, 'Freigabe geändert'),
  });
};
/** Webadresse für eine App: Der Name genügt, eine fehlende Freigabe wird mit angelegt. */
export const addAddress = a => {
  const s = S(), own = s.services.find(x => x.ns === a.ns && x.targets.includes(a.name)), ip = s.nodes.find(n => n.ready)?.ip;
  form({
    title: `Webadresse für ${a.name}`, submit: 'Anlegen',
    body: h`${field('Adresse', 'host', { placeholder: `${a.name}.example.com`, autofocus: true, autocomplete: 'off' }, `Trage den Namen im Router oder DNS mit der Adresse eines Nodes ein${ip ? `, zum Beispiel ${ip}` : ''}.`)}
      ${!own && field('Port der App', 'port', { type: 'number', min: 1, max: 65535, value: a.ports[0] || 80 })}`,
    async onSubmit(b) {
      let service = own?.name, port = own?.ports[0].port;
      if (!own) {
        service = s.services.some(x => x.ns === a.ns && x.name === a.name) ? `${a.name}-web` : a.name; port = b.port;
        await act('POST', '/services', { name: service, ns: a.ns, type: 'ClusterIP', port, target: `${a.kind}/${a.name}` });
      }
      return act('POST', '/ingresses', { ns: a.ns, host: b.host, service, port, name: b.host.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) }, 'Webadresse angelegt');
    },
  });
};
export const newIngress = () => {
  const s = S(), svc = s.services.filter(x => !x.system);
  form({
    title: 'Webadresse anlegen', submit: 'Webadresse anlegen',
    body: h`${!s.ingressClasses.length && h`<p class="note bad">Im Cluster läuft kein Ingress-Controller. Die Adresse funktioniert erst, wenn einer installiert ist, zum Beispiel Traefik.</p>`}
      ${field('Adresse', 'host', { placeholder: 'wiki.example.com', autofocus: true, autocomplete: 'off' }, 'Der DNS-Eintrag muss auf den Ingress-Controller zeigen.')}
      ${field('Führt zu', 'to', { options: svc.flatMap(x => x.ports.map(p => [`${x.ns}|${x.name}|${p.port}`, `${x.name}, Port ${p.port} (${x.ns})`])) })}
      <div class="grid">${field('Ingress-Klasse', 'ingressClass', { options: [['', 'Standard'], ...s.ingressClasses.map(c => [c, c])] })}${field('TLS-Secret', 'tlsSecret', { autocomplete: 'off' }, 'Optional, für HTTPS')}</div>`,
    onSubmit: b => { if (!b.to) throw new Error('Lege zuerst eine Freigabe an, zu der die Adresse führen soll.'); const [ns, service, port] = b.to.split('|'); return act('POST', '/ingresses', { ...b, ns, service, port, name: b.host.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) }, 'Webadresse angelegt'); },
  });
};

export const upgradeNode = (n, target) => form({
  title: `Talos auf ${n.name} aktualisieren`, submit: 'Upgrade starten',
  body: h`<p>Der Node wird geräumt, aktualisiert und neu gestartet. VMs ziehen um, wenn ihr Speicher das erlaubt. Alle anderen werden heruntergefahren.</p>
    ${field('Zielversion', 'version', { placeholder: '1.15.0', value: target || '', autofocus: true }, `Installiert ist ${n.talos || 'unbekannt'}. Höchstens eine Nebenversion auf einmal.`)}
    <p class="soft small">Alle Systemerweiterungen des Nodes werden mitgenommen. Fehlt eine für die neue Version, startet das Update nicht.</p>`,
  onSubmit: b => act('POST', `/nodes/${n.name}/upgrade`, b, 'Upgrade gestartet'),
});
export async function addModules(n) {
  const m = await api('GET', `/nodes/${n.name}/modules`), free = m.available.filter(x => !m.installed.includes(x.name));
  form({
    title: `Module für ${n.name}`, submit: 'Installieren', wide: true,
    body: h`<p>Installiert: ${m.installed.join(', ') || 'keine'}. Zum Einspielen wird der Node geräumt und neu gestartet. Die Talos-Version bleibt ${m.version}.</p>
      ${field('Suchen', 'q', { type: 'search', autocomplete: 'off', autofocus: true })}
      <div class="modlist">${free.map(x => h`<label class="check"><input type="checkbox" value="${x.name}" data-mod><span>${x.name}${x.text && h`<small>${x.text}</small>`}</span></label>`)}</div>`,
    onOpen: f => { f.querySelector('#f-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); for (const l of f.querySelectorAll('.modlist label')) l.hidden = !l.textContent.toLowerCase().includes(q); }; },
    onSubmit: (v, f) => {
      const add = [...f.querySelectorAll('[data-mod]:checked')].map(x => x.value);
      if (!add.length) throw new Error('Wähle mindestens ein Modul.');
      return act('POST', `/nodes/${n.name}/modules`, { modules: add }, 'Module werden eingespielt');
    },
  });
}
export const patchNode = n => form({
  title: `Konfiguration von ${n.name} ändern`, submit: 'Änderung prüfen', wide: true,
  body: h`<p>Gib nur die Felder an, die sich ändern sollen. Zuerst wird geprüft, übernommen wird erst nach deiner Bestätigung.</p>${field('Änderung als YAML', 'patch', { rows: 10, class: 'code', spellcheck: 'false', autofocus: true, placeholder: 'machine:\n  sysctls:\n    vm.nr_hugepages: "1024"' })}<pre class="out" hidden></pre>`,
  async onSubmit(v, f) {
    const out = f.querySelector('.out'), btn = f.querySelector('.foot .btn:last-child');
    if (f.dataset.checked === v.patch) { await act('POST', `/nodes/${n.name}/patch`, { patch: v.patch, dryRun: false }, 'Konfiguration übernommen'); return true; }
    out.textContent = (await api('POST', `/nodes/${n.name}/patch`, { patch: v.patch, dryRun: true })).text; out.hidden = false;
    f.dataset.checked = v.patch; btn.textContent = 'Änderung übernehmen';
    f.elements.patch.oninput = () => { delete f.dataset.checked; btn.textContent = 'Änderung prüfen'; };
    return false;
  },
});
const danger = (text, dev) => h`<p class="note bad">${text}</p>${field(h`Zur Sicherheit „${dev}“ eintippen`, 'confirm', { autocomplete: 'off' })}`;
export const addDisk = (node, d, all) => {
  const taken = new Set(node.disks.map(x => x.volume?.name)), kind = d.usb ? 'usb' : d.kind.toLowerCase(); let i = 1; while (taken.has(`${kind}-${i}`)) i++;
  const uses = [...(node.pool ? [['longhorn', 'Longhorn', 'Für VMs und Apps, Daten auf mehreren Nodes']] : []), ...(all.local ? [['local', 'Lokaler Speicher', 'Schnell, aber nur auf diesem Node']] : []), ['mount', 'Nur einhängen', 'Für eigene Zwecke']];
  form({
    title: `${label(d.size)} ${d.kind} in ${node.name} einbinden`, submit: d.state === 'data' ? 'Löschen und einbinden' : 'Einbinden',
    body: h`<p class="soft">${d.model || 'Unbekanntes Modell'}${d.serial && `, Seriennummer ${d.serial}`}, Anschluss ${d.dev}</p>
      <fieldset><legend>Verwendung</legend>${picks('target', uses, uses[0][0])}</fieldset>${field('Name', 'name', { value: `${kind}-${i}`, maxlength: 30, autocomplete: 'off' }, 'Unter diesem Namen findest du die Platte später wieder.')}
      ${uses.length === 1 && h`<p class="note">Im Cluster läuft weder Longhorn noch local-path. Die Platte wird eingebunden, VMs und Apps nutzen sie aber erst mit einem Speichersystem.</p>`}
      ${d.usb && h`<p class="note">USB-Laufwerke können sich im Betrieb kurz abmelden. Für wichtige Daten sind sie nicht geeignet.</p>`}
      ${d.state === 'data' ? danger(`Auf der Platte sind schon Daten (${d.content}). Sie werden endgültig gelöscht.`, d.dev) : h`<p class="soft small">Die Platte wird mit XFS formatiert. Ein Neustart ist nicht nötig.</p>`}`,
    onSubmit: b => act('POST', `/disks/${node.name}/${d.dev}/add`, { ...b, serial: d.serial, size: d.size }, 'Platte wird eingebunden'),
  });
};
export const removeDisk = (node, d) => {
  const v = d.volume, gone = d.state === 'missing', lh = v.use.kind === 'longhorn';
  form({
    title: gone ? `Eintrag „${v.name}“ entfernen` : `„${v.name}“ aus ${node.name} entfernen`, submit: gone ? 'Eintrag entfernen' : 'Entfernen', danger: true,
    body: h`<p>${gone ? 'Die Platte steckt nicht mehr im Node. Steckst du sie wieder ein, startest du den Node danach neu, dann ist alles wieder da.' : lh ? 'Longhorn verschiebt zuerst alle Daten auf andere Platten. Das kann Stunden dauern und lässt sich abbrechen. Erst wenn alles sicher liegt, wird die Platte ausgehängt.' : 'Die Platte wird ausgehängt. Das geht nur, wenn nichts mehr darauf zugreift.'}</p>
      ${gone ? check('Die Platte ist verloren, trotzdem entfernen', 'force', false, 'Nötig, wenn dort noch Daten geführt werden. Daten ohne Kopie an anderer Stelle sind dann weg.') : check('Inhalt danach löschen', 'wipe', lh, 'Empfohlen, wenn du die Platte weitergibst oder neu verwendest.')}`,
    onSubmit: b => act('POST', `/disks/${node.name}/${v.name}/remove`, b, gone ? 'Eintrag wird entfernt' : 'Entfernen gestartet'),
  });
};
// Wo man die Freigabe am Gerät einrichtet. [Name, Beispielpfad NFS, Schritte NFS, Schritte SMB]
const NAS = {
  synology: ['Synology', '/volume1/backup', 'Systemsteuerung, Dateidienste: NFS einschalten und NFS 4.1 wählen. Dann beim freigegebenen Ordner unter „NFS-Berechtigungen“ jede Node-Adresse mit Lesen/Schreiben eintragen.', 'Systemsteuerung: freigegebenen Ordner und einen eigenen Benutzer mit Lesen/Schreiben anlegen.'],
  qnap: ['QNAP', '/backup', 'Systemsteuerung, Netzwerkdienste: NFS v4 einschalten. Dann beim Freigabeordner die NFS-Hostzugriffe für die Node-Adressen erlauben.', 'Freigabeordner und eigenen Benutzer anlegen und ihm Lesen/Schreiben geben.'],
  truenas: ['TrueNAS', '/mnt/tank/backup', 'Dataset anlegen, unter „Shares“ eine NFS-Freigabe dafür erstellen, die Node-Netze erlauben und bei „Maproot User“ root wählen.', 'Dataset mit eigenem Benutzer anlegen und unter „Shares“ als SMB freigeben.'],
  unraid: ['Unraid', '/mnt/user/backup', 'Share anlegen, in dessen NFS-Einstellungen „Export“ auf „Yes“ und „Private“ mit den Node-Adressen (rw) stellen.', 'Share anlegen, SMB-Export einschalten und einem eigenen Benutzer Schreibrecht geben.'],
  other: ['Anderes Gerät', '/export/backup', 'Eine NFS-4-Freigabe anlegen und allen Node-Adressen Lesen und Schreiben erlauben.', 'Eine Freigabe und einen eigenen Benutzer mit Schreibrecht anlegen.'],
};
/** Werte der bisherigen Adresse, damit beim Ändern nicht alles neu getippt werden muss. */
const known = u => {
  const nfs = /^nfs:\/\/([^/]+?):(\/[^?]*)(?:\?nfsOptions=(.*))?$/.exec(u || ''), smb = /^cifs:\/\/([^/]+)\/(.*)$/.exec(u || ''), s3 = /^s3:\/\/([^@]+)@([^/]+)\/(.*?)\/?$/.exec(u || '');
  return nfs ? { host: nfs[1], path: nfs[2], options: nfs[3] } : smb ? { host: smb[1], share: smb[2] } : s3 ? { bucket: s3[1], region: s3[2], folder: s3[3] } : {};
};
export const backupTarget = (t, old = known(t.url)) => form({
  title: t.url ? 'Backup-Ziel ändern' : 'Backup-Ziel einrichten', submit: 'Ziel speichern',
  body: h`<fieldset><legend>Wohin?</legend>${picks('kind', [['nfs', 'NAS über NFS', 'Synology, QNAP, TrueNAS'], ['smb', 'NAS über SMB', 'Windows-Freigabe'], ['s3', 'S3-Speicher', 'Online oder eigener Server'], ...(t.url ? [['none', 'Kein Ziel', 'Backups abschalten']] : [])], ['nfs', 'smb', 's3'].includes(t.kind) ? t.kind : 'nfs')}</fieldset>
    <div data-for="nas"><div class="grid">${field('Gerät', 'nas', { options: Object.entries(NAS).map(([k, v]) => [k, v[0]]) })}${field('Server', 'host', { placeholder: 'nas.example.com', value: old.host, autocomplete: 'off' }, 'Name oder IP-Adresse')}<div data-for="nfs">${field('Freigegebener Pfad', 'path', { placeholder: '/volume1/backup', value: old.path, autocomplete: 'off' })}</div><div data-for="smb">${field('Freigabe', 'share', { placeholder: 'backup', value: old.share, autocomplete: 'off' })}</div></div><p class="note" data-nas></p>${S().nodes.length ? h`<p class="soft small">Adressen deiner Nodes: ${S().nodes.map(n => n.ip).join(', ')}</p>` : ''}</div>
    <div data-for="nfs"><details><summary>Weitere Einstellungen</summary><div>${field('NFS-Optionen', 'options', { placeholder: 'nfsvers=4.1,soft,timeo=600', value: old.options, autocomplete: 'off' }, 'Normalerweise leer lassen')}</div></details></div>
    <p class="note" data-for="nfs">Das NAS muss NFS 4 anbieten und allen Nodes Schreibzugriff geben. Klappt das Schreiben nicht, schalte dort die Einschränkung für den Benutzer „root“ ab (no_root_squash).</p>
    <div data-for="smb"><div class="grid">${field('Benutzername', 'user', { autocomplete: 'off' })}${field('Passwort', 'password', { type: 'password', autocomplete: 'new-password' })}</div></div>
    <div data-for="s3"><div class="stack2"><div class="grid">${field('Bucket', 'bucket', { value: old.bucket, autocomplete: 'off' }, 'Muss schon vorhanden sein')}${field('Region', 'region', { placeholder: 'eu-central-1', value: old.region, autocomplete: 'off' }, 'Bei eigenen Servern meist leer')}${field('Ordner', 'folder', { value: old.folder, autocomplete: 'off' }, 'Optional')}</div>
      ${field('Adresse des Anbieters', 'endpoint', { type: 'url', placeholder: 'https://s3.example.com' }, 'Leer lassen für Amazon AWS')}<div class="grid">${field('Zugriffsschlüssel', 'key', { autocomplete: 'off' }, 'Access Key')}${field('Geheimer Schlüssel', 'secret', { type: 'password', autocomplete: 'new-password' }, 'Secret Key')}</div>
      <details><summary>Weitere Einstellungen</summary><div>${check('Bucket steht im Servernamen', 'hosted', false, 'Nur, wenn dein Anbieter das verlangt (virtual-hosted style).')}${field('Eigenes Zertifikat', 'cert', { rows: 3, class: 'code', spellcheck: 'false', placeholder: '-----BEGIN CERTIFICATE-----' }, 'Nur bei selbst erstelltem Zertifikat des Servers')}</div></details></div></div>
    <p class="soft small" data-for="any">Die Backups sind nicht zusätzlich verschlüsselt. Wer Zugriff auf das Ziel hat, kann die Daten lesen. Nimm deshalb einen eigenen Zugang nur für Backups.${t.url && ' Bereits vorhandene Backups am alten Ziel bleiben dort liegen.'}</p><p class="note" data-for="none">Es werden keine Backups mehr erstellt. Vorhandene bleiben am Ziel liegen und sind wieder da, sobald du es erneut einrichtest.</p>`,
  onOpen(f) { const sync = () => { const k = f.elements.kind.value, vis = { nas: k === 'nfs' || k === 'smb', nfs: k === 'nfs', smb: k === 'smb', s3: k === 's3', none: k === 'none', any: k !== 'none' }; f.querySelectorAll('[data-for]').forEach(e => { e.hidden = !vis[e.dataset.for]; });
    const nas = NAS[f.elements.nas.value]; f.elements.path.placeholder = nas[1]; f.querySelector('[data-nas]').textContent = nas[k === 'smb' ? 3 : 2]; }; f.addEventListener('change', sync); sync(); },
  onSubmit: v => act('POST', '/backup/target', { ...v, path: v.kind === 'smb' ? v.share : v.path }, v.kind === 'none' ? 'Ziel entfernt' : 'Ziel gespeichert, Verbindung wird geprüft'),
});
export const backupPlan = b => {
  const p = b.plan || { on: false, every: 'day', weekday: 0, time: '02:30', keep: 7, skip: [] }, can = b.items.filter(i => i.exists && !i.reason), tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  form({
    title: 'Zeitplan', submit: 'Zeitplan speichern',
    body: h`${check('Automatisch sichern', 'on', p.on || !b.plan)}
      <fieldset><legend>Wann?</legend>${picks('every', [['day', 'Täglich', 'Empfohlen'], ['week', 'Wöchentlich', 'An einem festen Tag']], p.every)}<div class="grid">${field('Uhrzeit', 'time', { type: 'time', value: p.time }, `Zeitzone ${tz}`)}<div data-for="week">${field('Wochentag', 'weekday', { value: p.weekday, options: [1, 2, 3, 4, 5, 6, 0].map(d => [d, ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][d]]) })}</div>${field('Stände behalten', 'keep', { type: 'number', min: 1, max: 365, value: p.keep }, 'Ältere automatische Backups werden gelöscht. Von Hand erstellte bleiben.')}</div></fieldset>
      <fieldset><legend>Was?</legend><p class="soft small">Neue VMs und Volumes sind automatisch dabei.</p>${can.length ? can.map((i, n) => check(`${i.name}`, `i${n}`, !p.skip.includes(i.key), `${i.type === 'vm' ? 'VM' : 'Volume'}, ${i.ns}, ${bytes(i.size)}`)) : h`<p class="soft">Noch nichts vorhanden, was sich sichern lässt.</p>`}</fieldset>`,
    onOpen(f) { const sync = () => { f.querySelector('[data-for=week]').hidden = f.elements.every.value !== 'week'; }; f.addEventListener('change', sync); sync(); },
    // Abgewählte, die es gerade nicht gibt, bleiben abgewählt.
    onSubmit: v => act('POST', '/backup/plan', { on: v.on, every: v.every, weekday: v.weekday, time: v.time, keep: v.keep, tz, skip: [...p.skip.filter(k => !can.some(i => i.key === k)), ...can.filter((_, n) => !v[`i${n}`]).map(i => i.key)] }, 'Zeitplan gespeichert'),
  });
};
export const backupRestore = (i, set, s) => {
  const vm = i.kind === 'vm', there = vm ? s.vms : s.volumes, taken = n => there.some(o => o.ns === i.ns && o.name === n), used = !vm && s.volumes.find(o => o.ns === i.ns && o.name === i.name)?.usedBy || [];
  let free = i.name, k = 2; while (taken(free)) free = `${i.name.slice(0, 46)}-${k++}`;
  form({
    title: `${i.name} wiederherstellen`, submit: 'Wiederherstellen',
    body: h`<p>Stand vom ${moment(set.at)}, ${bytes(set.size)}.</p>
      ${!vm && taken(i.name) && h`<fieldset><legend>Wie?</legend>${picks('how', [['copy', 'Als neues Volume', 'Das bisherige bleibt'], ['replace', 'Bisheriges ersetzen', 'Heutiger Inhalt geht verloren']], 'copy')}</fieldset>`}
      <div data-for="copy"><div class="grid">${field('Name', 'name', { value: free, maxlength: vm ? 50 : 63, autocomplete: 'off' }, taken(i.name) ? `„${i.name}“ gibt es noch und bleibt unverändert.` : undefined)}${spaces(i.ns)}</div></div>
      <div data-for="replace">${used.length ? h`<p class="note bad">Das Volume wird von ${used.join(', ')} verwendet. Halte die App zuerst an: unter „Apps“ auf „Skalieren“ und 0 eingeben.</p>` : danger(`Der heutige Inhalt von „${i.name}“ wird gelöscht und durch den Stand aus dem Backup ersetzt.`, i.name)}</div>
      ${vm && check('Danach starten', 'start', true, taken(i.name) ? 'Die Kopie enthält dieselben Dienste wie das Original. Schalte eine von beiden aus, wenn sie sich stören könnten.' : undefined)}
      <p class="soft small">Wie lange es dauert, hängt von der Größe und der Verbindung zum Ziel ab.</p>`,
    onOpen(f) { const sync = () => { const r = f.elements.how?.value === 'replace'; f.querySelectorAll('[data-for]').forEach(e => { e.hidden = (e.dataset.for === 'replace') !== r; }); }; f.addEventListener('change', sync); sync(); },
    onSubmit: v => act('POST', '/backup/restore', v.how === 'replace' ? { id: set.id, ns: i.ns, name: i.name, replace: true, confirm: v.confirm } : { id: set.id, ns: v.ns, name: v.name, start: v.start }, 'Wiederherstellung gestartet'),
  });
};
export const changePassword = () => form({
  title: 'Passwort ändern', submit: 'Passwort ändern',
  body: h`${field('Aktuelles Passwort', 'old', { type: 'password', autocomplete: 'current-password' })}${field('Neues Passwort', 'next', { type: 'password', autocomplete: 'new-password' }, 'Mindestens 12 Zeichen')}${field('Neues Passwort wiederholen', 'again', { type: 'password', autocomplete: 'new-password' })}`,
  onSubmit: v => { if (v.next !== v.again) throw new Error('Die neuen Passwörter stimmen nicht überein.'); return act('POST', '/password', { old: v.old, next: v.next }, 'Passwort geändert, bitte neu anmelden'); },
});
export const legal = () => form({ title: 'Info und Rechtliches', body: h`<p><b>TalosVirtManager</b> ist ein eigenständiges Projekt. Keiner der genannten Anbieter unterstützt oder prüft es.</p>
  <p>Alle Namen, Marken und Logos, zum Beispiel von Ubuntu, Debian, AlmaLinux, Rocky Linux, Fedora, Arch Linux, Alpine Linux, CachyOS, Linux Mint, openSUSE, Kali, FreeBSD, Windows und den Apps im Katalog, gehören ihren jeweiligen Inhabern. Sie dienen nur dazu, das System oder Programm zu benennen. Für ihre Nutzung gelten die Markenregeln der Inhaber.</p>
  <p>Logo-Dateien: <a href="https://simpleicons.org" target="_blank" rel="noopener">Simple Icons</a> (CC0 1.0), das Windows-Zeichen aus <a href="https://devicon.dev" target="_blank" rel="noopener">Devicon</a> (MIT, Copyright 2015 konpa). Die Lizenzen betreffen die Dateien, nicht die Markenrechte.</p>
  <p class="soft">Quellcode: <a href="https://github.com/dhartmann1979/TalosVirtManager" target="_blank" rel="noopener">github.com/dhartmann1979/TalosVirtManager</a></p>` });
