// Node-Aktionen über das offizielle talosctl. Aufruf ohne Shell, Eingaben werden vorher geprüft.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse, parseAllDocuments, stringify } from 'yaml';
import { InputError } from './manifests.js';

const BIN = process.env.TALOSCTL || '/usr/local/bin/talosctl';
export const TALOSCONFIG = process.env.TALOSCONFIG || '/var/run/secrets/talos.dev/config';
export const available = () => existsSync(TALOSCONFIG);

function need() {
  if (!available()) throw Object.assign(new Error('Der Zugriff auf die Talos-API ist noch nicht freigeschaltet. Die Anleitung steht unter „Einstellungen“.'), { status: 409 });
}
const base = ip => ['--talosconfig', TALOSCONFIG, '-n', ip];

// Jeder Aufruf ist ein eigener Prozess mit spürbarem Arbeitsspeicher: höchstens drei zugleich, der Rest wartet.
let running = 0;
const waiting = [];
export async function limited(work) {
  if (running >= 3) await new Promise(next => waiting.push(next)); else running++;
  try { return await work(); } finally { if (waiting.length) waiting.shift()(); else running--; }
}
function run(args, timeout = 30_000) {
  need();
  return limited(() => new Promise((resolve, reject) => execFile(BIN, args, { timeout, maxBuffer: 16 << 20, env: { HOME: os.tmpdir(), PATH: process.env.PATH } }, (e, out, err) => {
    if (e) return reject(Object.assign(new Error(`talosctl: ${(err || e.message).trim().slice(-1500)}`), { status: 502 }));
    resolve({ out, err });
  })));
}

export function parseServices(out) {
  return out.split('\n').slice(1).filter(l => l.trim()).map(l => {
    const [, id, state, health, since, ...event] = l.trim().split(/\s{2,}/);
    return { id, state, health, since, event: event.join(' ') };
  });
}
export const services = async ip => parseServices((await run(['services', ...base(ip)])).out);
export const read = async (ip, path) => (await run(['read', path, ...base(ip)])).out;
export const dmesg = async ip => (await run(['dmesg', ...base(ip)])).out.split('\n').slice(-600).join('\n');

const SECRET = /(key|token|secret|password|^auth|contents?|env)$/i;
/** Zertifikatsschlüssel, Tokens und eingebettete Dateien aus einer Konfiguration entfernen. */
export function redact(v, key = '', hide = false) {
  hide ||= SECRET.test(key);
  if (Array.isArray(v)) return v.map(x => redact(x, '', hide));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, k, hide)]));
  return hide && v !== null && typeof v !== 'boolean' ? '(verborgen)' : v;
}
/** Unverändert, enthält Geheimnisse: nur für interne Prüfungen, nie ausliefern. */
export async function machineConfig(ip) {
  const spec = parse((await run(['get', 'machineconfig', 'v1alpha1', '-o', 'yaml', ...base(ip)])).out)?.spec;
  return (typeof spec === 'string' ? parseAllDocuments(spec).map(d => d.toJS()) : [spec]).filter(Boolean);
}
export async function config(ip) {
  return (await machineConfig(ip)).map(d => stringify(redact(d))).join('---\n');
}

/** Änderung prüfen (dryRun) oder übernehmen. */
export async function patch(ip, text, dryRun, mode = 'auto') {
  if (typeof text !== 'string' || !text.trim()) throw new InputError('Änderung als YAML eingeben.');
  let docs; try { docs = parseAllDocuments(text); } catch { docs = []; }
  const bad = docs.flatMap(d => d.errors)[0];
  if (bad) throw new InputError(`YAML-Fehler: ${bad.message}`);
  if (docs.some(d => !d.toJS() || typeof d.toJS() !== 'object')) throw new InputError('Die Änderung muss ein YAML-Objekt sein.');
  if (text.includes('(verborgen)')) throw new InputError('Die Änderung enthält verborgene Platzhalter. Gib nur die Felder an, die sich ändern sollen.');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'patch-'));
  try {
    const file = path.join(dir, 'patch.yaml');
    await fs.writeFile(file, text, { mode: 0o600 });
    const { out, err } = await run(['patch', 'machineconfig', ...base(ip), '--patch-file', file, '--mode', mode, ...(dryRun ? ['--dry-run'] : [])], 60_000);
    return (out + err).trim();
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

/** Mehrere JSON-Dokumente hintereinander, wie talosctl sie ausgibt. */
export const parseStream = out => out.trim() ? JSON.parse(`[${out.trim().replace(/^\}\s*^\{/gm, '},{')}]`) : [];
export const resources = async (ip, type) => parseStream((await run(['get', type, '-o', 'json', ...base(ip)])).out);
export async function wipe(ip, dev) {
  if (!/^[a-z][a-z0-9]{1,20}$/.test(dev)) throw new InputError('Ungültiger Gerätename.');
  await run(['wipe', 'disk', dev, ...base(ip)], 300_000);
}

export const reboot = ip => run(['reboot', ...base(ip), '--wait=false'], 60_000);
export const shutdown = ip => run(['shutdown', ...base(ip), '--force', '--wait=false'], 60_000);

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(-[a-z0-9.]+)?$/;
/** Argumente für ein Upgrade. Vor Talos 1.14 verlangt talosctl ein vollständiges Installer-Image. */
/** Zielversion prüfen: gleiche Hauptversion und höchstens eine Nebenversion weiter. */
export function checkStep(current, version) {
  if (!VERSION.test(version || '')) throw new InputError('Zielversion im Format 1.15.0 angeben.');
  const [, a, b] = VERSION.exec(version).map(Number), c = VERSION.exec(current || '')?.map(Number);
  if (!c) throw new InputError('Die aktuelle Talos-Version des Nodes ist unbekannt.');
  if (a !== c[1] || b > c[2] + 1) throw new InputError(`Talos wird Schritt für Schritt aktualisiert. Von ${current} geht es höchstens auf ${c[1]}.${c[2] + 1}.x.`);
  if (b < c[2]) throw new InputError('Ein Zurückstufen auf eine ältere Nebenversion ist hier nicht vorgesehen.');
  return c[2];
}
export function upgradeArgs(current, { version, image }) {
  if (image) {
    if (!/^[a-z0-9][\w.\-/:@]+$/i.test(image)) throw new InputError('Installer-Image: gültigen Namen angeben.');
    return ['--image', image];
  }
  if (checkStep(current, version) < 14) throw new InputError('Dieser Node läuft mit einer Version vor 1.14. Gib deshalb zusätzlich das vollständige Installer-Image an.');
  return ['--talos-version', version.replace(/^v/, '')];
}
export function upgrade(ip, args, log) {
  need();
  return new Promise((resolve, reject) => {
    // Das Räumen übernimmt die App vorher selbst, weil talosctl dafür einen kubeconfig bräuchte.
    const p = spawn(BIN, ['upgrade', ...base(ip), ...args, '--drain=false', '--progress', 'plain'], { env: { HOME: os.tmpdir(), PATH: process.env.PATH } });
    let last = '';
    const on = d => { last = d.toString().trim() || last; log(d.toString()); };
    p.stdout.on('data', on); p.stderr.on('data', on);
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error(last.slice(-600) || `talosctl endete mit Code ${code}`)));
  });
}
