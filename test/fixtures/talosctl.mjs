#!/usr/bin/env node
// Nachgestelltes talosctl für test/api.test.js. Verhalten und Format stammen von Talos 1.15 in QEMU:
// Altdaten lassen die Einrichtung scheitern, benutzte Platten lassen sich nicht löschen.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const [, , cmd, what, ...rest] = process.argv, conf = rest[rest.indexOf('--talosconfig') + 1], file = path.join(path.dirname(conf), 'talos.json');
const yaml = createRequire(path.join(process.cwd(), 'server/x.js'))('yaml'), s = JSON.parse(fs.readFileSync(file)), at = new Date().toISOString();
const save = () => fs.writeFileSync(file, JSON.stringify(s)), die = m => { console.error(m); process.exit(1); };
if (cmd === 'get' && what === 'machineconfig') { console.log(yaml.stringify({ metadata: { id: 'v1alpha1' }, spec: s.config || 'version: v1alpha1\nmachine:\n  type: controlplane\n' })); process.exit(0); }
if (cmd === 'get') {
  const m = id => ({ id, created: s.at, updated: s.at });
  const items = { disks: s.disks.map(d => ({ metadata: m(d.id), spec: { dev_path: `/dev/${d.id}`, size: d.size, serial: d.serial, model: 'TEST', transport: 'sata' } })), systemdisk: [{ metadata: m('system-disk'), spec: { diskID: 'sda' } }],
    discoveredvolumes: s.disks.map(d => ({ metadata: m(d.id), spec: { dev_path: `/dev/${d.id}`, ...(d.sig[0] && { name: d.sig[0] }) } })), extensions: (s.ext || []).map(e => ({ metadata: m(e.name), spec: { metadata: e } })), volumestatus: s.volumes.map(v => ({ metadata: m(`u-${v.name}`), spec: { phase: v.phase, type: 'partition', location: `/dev/${v.dev}1`, parentLocation: `/dev/${v.dev}` } })) }[what];
  for (const i of items) console.log(JSON.stringify({ node: '10.0.0.5', ...i }, null, 4));
} else if (cmd === 'patch') {
  const doc = yaml.parse(fs.readFileSync(rest[rest.indexOf('--patch-file') + 1], 'utf8')); if (doc.kind === 'KubeletConfig' || doc.name === 'longhorn') { s.config = `${s.config}---\n${yaml.stringify(doc)}`; save(); process.exit(0); } if (doc.kind !== 'UserVolumeConfig') die('unerwartet');
  if (rest.includes('--dry-run')) process.exit(0);
  if (doc.$patch === 'delete') s.volumes = s.volumes.filter(v => v.name !== doc.name);
  else { const d = s.disks.find(x => doc.provisioning.diskSelector.match === `disk.serial == "${x.serial}"`) || die('keine Platte'); s.volumes.push({ name: doc.name, dev: d.id, phase: d.sig.length ? 'failed' : 'ready' }); if (!d.sig.length) d.sig = ['gpt']; }
  save();
} else if (cmd === 'wipe') {
  const d = s.disks.find(x => x.id === rest[0]) || die('unbekannt'); if (s.volumes.some(v => v.dev === d.id)) die('blockdevice is in use by volume');
  d.sig.shift(); save();
} else die(`unbekannt: ${cmd} ${at}`);
