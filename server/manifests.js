// Baut aus den Formulareingaben Kubernetes-Objekte. Reine Funktionen, daher vollständig testbar.
import { SYSTEMS, ISOS, WINDOWS_MIN, APPS } from '../web/js/catalog.js';
export class InputError extends Error { status = 400; }
const fail = m => { throw new InputError(m); };

const LABEL = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
export const MANAGED = { 'app.kubernetes.io/managed-by': 'talosvirtmanager' };

export function name(v, what = 'Name') {
  if (typeof v !== 'string' || !LABEL.test(v)) fail(`${what}: nur Kleinbuchstaben, Ziffern und Bindestriche, höchstens 63 Zeichen.`);
  return v;
}
export function int(v, min, max, what) {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isInteger(n) || n < min || n > max) fail(`${what}: ganze Zahl von ${min} bis ${max} angeben.`);
  return n;
}
function httpUrl(v, what) {
  let u; try { u = new URL(v); } catch { fail(`${what}: gültige Adresse angeben.`); }
  if (!/^https?:$/.test(u.protocol)) fail(`${what}: Adresse muss mit http:// oder https:// beginnen.`);
  return u.href;
}
export function image(v) {
  if (typeof v !== 'string' || !/^[a-zA-Z0-9][\w.\-/:@]{0,400}$/.test(v)) fail('Image: gültigen Namen angeben, zum Beispiel nginx:1.29.');
  return v;
}
const meta = (n, ns, extra) => ({ name: n, namespace: ns, labels: { ...MANAGED, ...extra } });
const storage = (gi, storageClass, shared, volumeMode) => ({
  ...(volumeMode && { volumeMode }),
  accessModes: [shared ? 'ReadWriteMany' : 'ReadWriteOnce'],
  resources: { requests: { storage: `${gi}Gi` } },
  ...(storageClass && { storageClassName: name(storageClass, 'Speicherklasse') }),
});

export const IMAGES = SYSTEMS;

// Zwischenablage: KubeVirt kennt dafür kein Feld. Ein Hook ergänzt deshalb beim Start den Kanal,
// über den QEMU mit dem Programm spice-vdagent in der VM spricht. Nur Shell-Bordmittel, kein sed nötig.
export const HOOK = 'hooks.kubevirt.io/hookSidecars', CLIP = 'talosvirtmanager-clipboard';
export const CLIP_SCRIPT = `#!/bin/sh
# Von TalosVirtManager verwaltet. $4 ist die VM-Definition, die Ausgabe ersetzt sie.
xml=$4
case $xml in
  *qemu-vdagent*) printf '%s' "$xml" ;;
  *'</devices>'*) printf '%s%s%s' "\${xml%%</devices>*}" "<channel type='qemu-vdagent'><source><clipboard copypaste='yes'/><mouse mode='server'/></source><target type='virtio' name='com.redhat.spice.0'/></channel></devices>" "\${xml#*</devices>}" ;;
  *) printf '%s' "$xml" ;;
esac
`;
export const clipConfig = ns => ({ apiVersion: 'v1', kind: 'ConfigMap', metadata: meta(CLIP, ns), data: { 'hook.sh': CLIP_SCRIPT } });
const hooks = a => { try { const l = JSON.parse(a?.[HOOK] || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
export const hasClip = annotations => hooks(annotations).some(x => x?.configMap?.name === CLIP);
/** Neuer Wert der Hook-Annotation. Fremde Hooks bleiben erhalten, null entfernt die Annotation. */
export function clipAnnotation(annotations, on) {
  const rest = hooks(annotations).filter(x => x?.configMap?.name !== CLIP);
  if (on) rest.push({ args: ['--version', 'v1alpha3'], configMap: { name: CLIP, key: 'hook.sh', hookPath: '/usr/bin/onDefineDomain' } });
  return rest.length ? JSON.stringify(rest) : null;
}
export const DESKTOPS = { xfce: { ubuntu2604: ['xubuntu-desktop-minimal'], ubuntu2404: ['xubuntu-desktop-minimal'], debian13: ['task-xfce-desktop'] }, gnome: { ubuntu2604: ['ubuntu-desktop-minimal'], ubuntu2404: ['ubuntu-desktop-minimal'], debian13: ['task-gnome-desktop'] } };
const KEYBOARDS = ['de', 'ch', 'us', 'gb', 'fr'];

/** Liefert { vm, secret } für eine neue VM. source: image | url | iso */
export function vm(f, volumeMode) {
  const n = name(f.name), ns = name(f.ns, 'Bereich');
  if (n.length > 50) fail('Name: höchstens 50 Zeichen, weil daraus die Festplattennamen entstehen.');
  const cores = int(f.cores, 1, 128, 'CPU-Kerne'), mem = int(f.memory, 1, 2048, 'Arbeitsspeicher');
  const windows = f.source === 'iso' && (f.windows === true || Boolean(ISOS[f.image]?.windows));
  const preset = IMAGES[f.image];
  let src, isoUrl;
  if (f.source === 'image') src = (preset && (preset.url || f.resolved)) || fail('Betriebssystem auswählen.');
  else if (f.source === 'url') src = httpUrl(f.url, 'Adresse des Abbilds');
  else if (f.source === 'iso') isoUrl = httpUrl(f.url, 'Adresse der ISO-Datei');
  else fail('Quelle auswählen.');
  const desktop = f.source === 'image' && f.desktop && f.desktop !== 'none' ? DESKTOPS[f.desktop]?.[f.image] || fail('Für dieses System gibt es keine fertige grafische Oberfläche.') : null;
  if (desktop) {
    if (!f.password) fail('Für die Anmeldung an der grafischen Oberfläche ist ein Passwort nötig.');
    if (mem < 2) fail('Eine grafische Oberfläche braucht mindestens 2 GB Arbeitsspeicher.');
    // Das schlanke Cloud-Image bringt keine Grafiktreiber mit.
    if (f.image === 'debian13') src = src.replace('genericcloud', 'generic');
  }
  const need = f.source === 'image' ? preset.min : Object.hasOwn(ISOS, f.image) ? ISOS[f.image].min : windows ? WINDOWS_MIN : null;
  if (need && cores < need.cores) fail(`CPU-Kerne: dieses System braucht mindestens ${need.cores}.`);
  if (need && mem < need.memory) fail(`Arbeitsspeicher: dieses System braucht mindestens ${need.memory} GB.`);
  const disk = int(f.disk, desktop ? 25 : need?.disk ?? 1, 65536, 'Festplatte');

  const bus = windows ? 'sata' : 'virtio';
  const disks = [{ name: 'system', bootOrder: 1, disk: { bus } }];
  const volumes = [{ name: 'system', dataVolume: { name: `${n}-system` } }];
  const templates = [{
    metadata: { name: `${n}-system`, labels: { ...MANAGED } },
    spec: { storage: storage(disk, f.storageClass, f.shared, volumeMode), source: src ? { http: { url: src } } : { blank: {} } },
  }];
  if (isoUrl) {
    disks.push({ name: 'iso', bootOrder: 2, cdrom: { bus: 'sata' } });
    volumes.push({ name: 'iso', dataVolume: { name: `${n}-iso` } });
    templates.push({
      metadata: { name: `${n}-iso`, labels: { ...MANAGED } },
      spec: { storage: storage(int(f.isoSize ?? 8, 1, 64, 'Größe der ISO-Datei'), f.storageClass, f.shared, volumeMode), source: { http: { url: isoUrl } } },
    });
  }

  let secret;
  if (!isoUrl) {
    const user = f.user || preset?.user || 'admin';
    if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(user)) fail('Benutzername: nur Kleinbuchstaben, Ziffern, - und _.');
    const keys = String(f.sshKeys || '').split('\n').map(s => s.trim()).filter(Boolean);
    if (keys.some(k => !/^(ssh-|ecdsa-|sk-)\S+ \S+/.test(k))) fail('SSH-Schlüssel: je Zeile einen öffentlichen Schlüssel einfügen, zum Beispiel „ssh-ed25519 AAAA…“.');
    if (!f.password && !keys.length) fail('Passwort oder SSH-Schlüssel angeben, sonst kommst du nicht in die VM.');
    const keyboard = f.keyboard || 'de'; if (!KEYBOARDS.includes(keyboard)) fail('Tastatur auswählen.');
    const agent = [...(f.clipboard ? ['spice-vdagent'] : []), ...(desktop || [])];
    const cloud = {
      hostname: n, user, ssh_pwauth: Boolean(f.password),
      ...(f.password && { password: String(f.password), chpasswd: { expire: false } }),
      ...(keys.length && { ssh_authorized_keys: keys }),
      keyboard: { layout: keyboard }, package_update: true,
      packages: ['qemu-guest-agent', ...agent, ...(desktop && f.image.startsWith('ubuntu') ? ['linux-generic'] : [])],
      runcmd: [['systemctl', 'enable', '--now', 'qemu-guest-agent'],
        // Unter Wayland erreicht spice-vdagent die Zwischenablage nicht zuverlässig.
        ...(f.desktop === 'gnome' && desktop ? [['sh', '-c', "for f in /etc/gdm3/custom.conf /etc/gdm3/daemon.conf; do [ -f $f ] && sed -i 's/^#\\?WaylandEnable=.*/WaylandEnable=false/' $f; done; true"]] : [])],
      ...(desktop && { power_state: { mode: 'reboot', message: 'Grafische Oberfläche ist installiert' } }),
    };
    // JSON ist gültiges YAML. So kann keine Eingabe aus ihrem Feld ausbrechen.
    secret = { apiVersion: 'v1', kind: 'Secret', metadata: meta(`${n}-cloudinit`, ns), type: 'Opaque', stringData: { userdata: `#cloud-config\n${JSON.stringify(cloud, null, 1)}\n` } };
    disks.push({ name: 'cloudinit', disk: { bus: 'virtio' } });
    volumes.push({ name: 'cloudinit', cloudInitNoCloud: { secretRef: { name: `${n}-cloudinit` } } });
  }

  const domain = {
    cpu: { cores, sockets: 1, threads: 1 }, memory: { guest: `${mem}Gi` },
    devices: { disks, interfaces: [{ name: 'default', masquerade: {}, model: windows ? 'e1000e' : 'virtio' }], rng: {},
      // Absolute Mausposition: sonst laufen Zeiger im Browser und in der VM auseinander.
      inputs: [{ name: 'tablet', type: 'tablet', bus: 'usb' }] },
  };
  if (windows) {
    domain.machine = { type: 'q35' };
    domain.features = { acpi: {}, apic: {}, smm: { enabled: true }, hyperv: { relaxed: {}, vapic: {}, spinlocks: { spinlocks: 8191 } } };
    domain.firmware = { bootloader: { efi: { secureBoot: true } } };
    domain.clock = { utc: {}, timer: { hpet: { present: false }, pit: { tickPolicy: 'delay' }, rtc: { tickPolicy: 'catchup' }, hyperv: {} } };
    domain.devices.tpm = {};
  }
  return {
    secret,
    vm: {
      apiVersion: 'kubevirt.io/v1', kind: 'VirtualMachine',
      metadata: { ...meta(n, ns), annotations: { 'talosvirtmanager.io/os': f.source === 'image' ? preset.label : windows ? ISOS[f.image]?.label || 'Windows' : f.source === 'iso' && ISOS[f.image]?.label || 'Eigenes Abbild' } },
      spec: {
        runStrategy: f.start === false ? 'Halted' : 'Always',
        dataVolumeTemplates: templates,
        template: {
          metadata: { labels: { 'kubevirt.io/domain': n }, ...(f.clipboard && { annotations: { [HOOK]: clipAnnotation(null, true) } }) },
          spec: { evictionStrategy: 'LiveMigrateIfPossible', terminationGracePeriodSeconds: 180, domain, networks: [{ name: 'default', pod: {} }], volumes },
        },
      },
    },
  };
}

const portName = p => `port-${p}`;

/** Liefert die Objekte einer App in Anlegereihenfolge. */
export function app(f) {
  const n = name(f.name), ns = name(f.ns, 'Bereich'), labels = { app: n };
  const port = f.port ? int(f.port, 1, 65535, 'Port') : undefined;
  const env = (f.env || []).filter(e => e.name).map(e => {
    if (!/^[A-Za-z_][\w.-]*$/.test(e.name)) fail(`Umgebungsvariable „${e.name}“: nur Buchstaben, Ziffern, _, . und -.`);
    return { name: e.name, value: String(e.value ?? '') };
  });
  const out = [], vol = f.volumeSize ? int(f.volumeSize, 1, 65536, 'Speicher') : 0;
  if (vol && !(Object.hasOwn(APPS, f.catalog) && APPS[f.catalog].mounts) && !/^\/[^:\0]+$/.test(f.volumePath || '')) fail('Speicherpfad: absoluten Pfad im Container angeben, zum Beispiel /data.');
  const replicas = int(f.replicas ?? 1, 0, 100, 'Instanzen');
  if (vol && replicas > 1 && !f.shared) fail('Mit einem Volume für nur einen Node ist nur eine Instanz möglich. Wähle „auf mehreren Nodes nutzbar“ oder eine Instanz.');
  if (vol) out.push(['volume', volume({ name: `${n}-daten`, ns, size: vol, storageClass: f.storageClass, shared: f.shared })]);
  const preset = Object.hasOwn(APPS, f.catalog) ? APPS[f.catalog] : null;
  // Unterordner und Zusatzdienste kommen immer aus dem Katalog, nie aus der Eingabe.
  const mounts = vol ? preset?.mounts?.map(([subPath, mountPath]) => ({ name: 'daten', mountPath, subPath })) || [{ name: 'daten', mountPath: f.volumePath }] : [];
  const side = (preset?.side || []).map(s => ({ name: s.name, image: s.image, resources: { requests: { cpu: '20m', memory: `${s.memory}Mi` } } }));
  out.push(['deployment', {
    apiVersion: 'apps/v1', kind: 'Deployment', metadata: meta(n, ns, labels),
    spec: {
      replicas, selector: { matchLabels: labels },
      ...(vol && !f.shared && { strategy: { type: 'Recreate' } }),
      template: {
        metadata: { labels },
        spec: {
          // Sonst setzt Kubernetes Variablen wie PAPERLESS_PORT, die manche Apps falsch lesen.
          enableServiceLinks: false,
          containers: [{
            name: n, image: image(f.image), env,
            ...(port && { ports: [{ containerPort: port }] }),
            resources: { requests: { cpu: '50m', memory: `${int(f.memory ?? 128, 16, 1048576, 'Arbeitsspeicher')}Mi` } },
            ...(vol && { volumeMounts: mounts }),
          }, ...side],
          ...(vol && { volumes: [{ name: 'daten', persistentVolumeClaim: { claimName: `${n}-daten` } }] }),
        },
      },
    },
  }]);
  if (port && f.expose && f.expose !== 'none') out.push(['service', service({ name: n, ns, type: f.expose, port, targetPort: port, dhcp: f.dhcp }, labels)]);
  return out;
}

export function volume(f) {
  return {
    apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: meta(name(f.name), name(f.ns, 'Bereich')),
    spec: storage(int(f.size, 1, 65536, 'Größe'), f.storageClass, f.shared),
  };
}
export function service(f, selector) {
  if (!['ClusterIP', 'NodePort', 'LoadBalancer'].includes(f.type)) fail('Art der Freigabe auswählen.');
  if (!selector || !Object.keys(selector).length) fail('Ziel auswählen.');
  const port = int(f.port, 1, 65535, 'Port'), protocol = f.protocol === 'UDP' ? 'UDP' : 'TCP';
  // Mit kube-vip aus dem Installer: „0.0.0.0“ heißt, die Adresse kommt per DHCP. Die Klasse hält andere Load Balancer heraus.
  const dhcp = f.type === 'LoadBalancer' && f.dhcp === true, metadata = meta(name(f.name), name(f.ns, 'Bereich'));
  if (dhcp) metadata.annotations = { ...metadata.annotations, 'kube-vip.io/loadbalancerIPs': '0.0.0.0' };
  return {
    apiVersion: 'v1', kind: 'Service', metadata,
    spec: { ...(dhcp && { loadBalancerClass: 'kube-vip.io/kube-vip-class' }), type: f.type, selector, ports: [{ name: portName(port), port, targetPort: int(f.targetPort || port, 1, 65535, 'Zielport'), protocol }] },
  };
}
export function ingress(f) {
  if (!/^(\*\.)?([a-z0-9]([-a-z0-9]*[a-z0-9])?\.)+[a-z0-9-]{2,}$/.test(f.host || '')) fail('Adresse: vollständigen Namen angeben, zum Beispiel app.example.com.');
  return {
    apiVersion: 'networking.k8s.io/v1', kind: 'Ingress', metadata: meta(name(f.name), name(f.ns, 'Bereich')),
    spec: {
      ...(f.ingressClass && { ingressClassName: name(f.ingressClass, 'Ingress-Klasse') }),
      ...(f.tlsSecret && { tls: [{ hosts: [f.host], secretName: name(f.tlsSecret, 'TLS-Secret') }] }),
      rules: [{ host: f.host, http: { paths: [{ path: '/', pathType: 'Prefix', backend: { service: { name: name(f.service, 'Dienst'), port: { number: int(f.port, 1, 65535, 'Port') } } } }] } }],
    },
  };
}
