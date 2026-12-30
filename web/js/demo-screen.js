// Nachgestellte Bildschirme für die Vorschau: ein kleines Linux und ein Fenstersystem. Nichts davon ist echt.
import { LAYOUTS } from './layouts.js';
import { handle } from './demo.js';
const COLS = 100, ROWS = 34, CW = 10, CH = 20, machines = new Map();
const KEYMAP = {}; for (const [c, k] of Object.entries(LAYOUTS.de.keys)) if (k.length === 2) KEYMAP[k.join()] = c; else if (k[2] === 'Space') KEYMAP[k.slice(0, 2).join()] = c;

class Machine {
  constructor(name, os) {
    Object.assign(this, { name, windows: /Windows/.test(os), note: '', clip: '', watchers: new Set(), os, lines: [''], subs: new Set(), step: 'user', input: '', history: '', lock: 'uhr', pw: '' });
    this.canvas = Object.assign(document.createElement('canvas'), { width: COLS * CW, height: ROWS * CH }); this.boot();
  }
  async boot() {
    this.booting = true; this.lock = 'uhr'; this.pw = '';
    if (!this.windows) {
      this.out('\x1b[2J');
      for (const l of ['Booting Linux', 'virtio_blk virtio1: [vda] 41943040 512-byte logical blocks', 'systemd[1]: Detected virtualization kvm.', 'systemd[1]: Hostname set to <' + this.name + '>.', '[  OK  ] Started systemd-journald.service - Journal Service.', '[  OK  ] Mounted boot-efi.mount - /boot/efi.', '[  OK  ] Reached target network-online.target - Network is Online.', '[  OK  ] Started qemu-guest-agent.service - QEMU Guest Agent.', '[  OK  ] Started ssh.service - OpenBSD Secure Shell server.', '[  OK  ] Reached target multi-user.target - Multi-User System.', '', `${this.os} ${this.name} tty1`, '']) { this.out(`${l}\r\n`); await new Promise(r => setTimeout(r, 90)); }
      this.step = 'user'; this.input = ''; this.out(`${this.name} login: `);
    }
    this.booting = false; this.draw();
  }
  out(t) {
    this.history = (this.history + t).slice(-20000); this.subs.forEach(f => f(t));
    if (t.startsWith('\x1b[2J')) { this.lines = ['']; t = t.replace(/^\x1b\[2J(\x1b\[H)?/, ''); }
    for (const c of t) { const i = this.lines.length - 1; if (c === '\n') this.lines.push(''); else if (c === '\b') this.lines[i] = this.lines[i].slice(0, -1); else if (c >= ' ') { if (this.lines[i].length >= COLS) this.lines.push(c); else this.lines[i] += c; } }
    this.lines = this.lines.slice(-ROWS); this.draw();
  }
  type(c) {
    if (this.booting) return;
    if (this.windows) { if (this.lock === 'desk') { if (c === '\x16') this.note += this.clip; else if (c === '\x03') { this.clip = this.note; this.watchers.forEach(f => f(this.note)); } else if (c === '\x7f') this.note = this.note.slice(0, -1); else if (c === '\r') this.note += '\n'; else if (c >= ' ') this.note += c; return this.draw(); } if (this.lock !== 'pw') return; if (c === '\r') { if (this.pw) this.lock = 'desk'; } else if (c === '\x7f') this.pw = this.pw.slice(0, -1); else if (c >= ' ') this.pw += c; return this.draw(); }
    if (c === '\x7f') { if (this.input) { this.input = this.input.slice(0, -1); if (this.step !== 'pw') this.out('\b \b\b'.slice(0, 1)); } return; }
    if (c === '\x03') { this.input = ''; this.out('^C\r\n'); return this.prompt(); }
    if (c !== '\r') { if (c < ' ') return; this.input += c; if (this.step !== 'pw') this.out(c); return; }
    const v = this.input.trim(); this.input = ''; this.out('\r\n');
    if (this.step === 'user') { if (!v) return this.out(`${this.name} login: `); this.user = v; this.step = 'pw'; return this.out('Password: '); }
    if (this.step === 'pw') { this.step = 'shell'; this.out(`Demo-Konsole, nichts hier ist echt. Tippe „hilfe“.\r\n`); return this.prompt(); }
    const [cmd, ...rest] = v.split(' ');
    const R = { hilfe: 'Befehle: hilfe, ls, uptime, free, uname, echo, clear, reboot, exit', ls: 'daten  notizen.txt  sicherung', uptime: ' 11:42:07 up 9 days,  3:12,  1 user,  load average: 0.08, 0.05, 0.01', free: '               total        used        free\r\nMem:           16014        3120       12894', uname: 'Linux', echo: rest.join(' '), stty: '' };
    if (cmd === 'reboot') return this.boot(); if (cmd === 'exit') { this.step = 'user'; return this.out(`${this.name} login: `); }
    if (cmd === 'clear') this.out('\x1b[2J\x1b[H'); else if (cmd) this.out(cmd in R ? (R[cmd] ? `${R[cmd]}\r\n` : '') : `${cmd}: Befehl nicht gefunden\r\n`);
    this.prompt();
  }
  prompt() { this.out(`${this.user}@${this.name}:~$ `); }
  draw() {
    const g = this.canvas.getContext('2d'), W = this.canvas.width, H = this.canvas.height; g.textBaseline = 'top'; g.textAlign = 'left';
    if (!this.windows) {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.font = '16px ui-monospace,Menlo,Consolas,monospace';
      this.lines.forEach((l, y) => { const ok = l.startsWith('[  OK  ]'); [...l].forEach((c, x) => { g.fillStyle = ok && x > 0 && x < 7 ? '#4cd38a' : '#d6d6d6'; g.fillText(c, x * CW, y * CH + 2); }); });
      g.fillStyle = '#d6d6d6'; g.fillRect(this.lines.at(-1).length * CW, (this.lines.length - 1) * CH + 15, CW, 3); return;
    }
    g.fillStyle = '#0c3b52'; g.fillRect(0, 0, W, H); g.fillStyle = '#145a78'; g.beginPath(); g.ellipse(W * 0.75, H, W * 0.6, H * 0.6, 0, 0, 7); g.fill(); g.fillStyle = '#1b7598'; g.beginPath(); g.ellipse(W * 0.15, H * 1.1, W * 0.55, H * 0.5, 0, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; const d = new Date(), sans = (s, w = '') => { g.font = `${w} ${s}px "Helvetica Neue",Helvetica,Arial,sans-serif`; };
    if (this.lock === 'desk') {
      g.fillStyle = '#062a3b'; g.fillRect(0, H - 40, W, 40); g.fillStyle = '#f4f6f7'; g.fillRect(150, 90, 620, 380); g.fillStyle = '#dfe6e9'; g.fillRect(150, 90, 620, 34); g.textAlign = 'left'; g.fillStyle = '#052b3b'; sans(15, 'bold'); g.fillText('Notiz', 166, 99); sans(16);
      const rows = []; for (const l of (this.note || 'Schreib etwas oder füge es mit Strg+V ein. Strg+C kopiert die Notiz.').split('\n')) { let r = ''; for (const w of l.split(' ')) { if (r && g.measureText(`${r} ${w}`).width > 570) { rows.push(r); r = w; } else r = r ? `${r} ${w}` : w; } rows.push(r); }
      g.fillStyle = this.note ? '#052b3b' : '#6b7f88'; rows.slice(-12).forEach((r, i) => g.fillText(r, 172, 144 + i * 25)); return;
    }
    sans(96, '200'); g.fillText(d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), W / 2, 130); sans(26); g.fillText(d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }), W / 2, 240);
    if (this.lock === 'uhr') { sans(20); g.fillText('Zum Entsperren Strg+Alt+Entf drücken', W / 2, 560); } else { sans(24, 'bold'); g.fillText('Administrator', W / 2, 400); g.fillStyle = '#fff'; g.fillRect(W / 2 - 150, 446, 300, 40); g.fillStyle = '#052b3b'; g.textAlign = 'left'; sans(20); g.fillText(this.pw ? '•'.repeat(Math.min(24, this.pw.length)) : 'Kennwort', W / 2 - 138, 456); }
  }
}
async function machine(ns, name) {
  const id = `${ns}/${name}`; if (machines.has(id)) return machines.get(id);
  const vm = (await handle('GET', '/state')).vms.find(v => v.ns === ns && v.name === name), m = new Machine(name, vm?.os || 'Linux'); machines.set(id, m); return m;
}
/** Verhält sich nach außen wie die RFB-Klasse von noVNC. */
export default class DemoScreen extends EventTarget {
  constructor(el, ns, name) {
    super(); this.down = new Set(); this.copied = t => this.dispatchEvent(new CustomEvent('clipboard', { detail: { text: t } }));
    machine(ns, name).then(m => {
      if (this.off) return; this.m = m; m.watchers.add(this.copied); const c = this.c = Object.assign(document.createElement('canvas'), { width: m.canvas.width, height: m.canvas.height, tabIndex: 0 }); c.className = 'demo'; el.append(c); this.size();
      const g = c.getContext('2d'); this.t = setInterval(() => g.drawImage(m.canvas, 0, 0), 60); g.drawImage(m.canvas, 0, 0);
      c.addEventListener('keyup', e => { if (e.key === 'Control') this.down.delete('ControlLeft'); }); c.addEventListener('keydown', e => { if (e.key === 'Control') this.down.add('ControlLeft'); if (e.metaKey) return; e.preventDefault(); const k = { Enter: '\r', Backspace: '\x7f' }[e.key] || (e.key.length === 1 ? e.key : ''); if (k) m.type(e.ctrlKey && !e.altKey ? String.fromCharCode(k.toUpperCase().charCodeAt(0) & 31) : k); });
      c.addEventListener('pointerdown', () => c.focus()); this.dispatchEvent(new Event('connect'));
      const watch = setInterval(async () => { const v = (await handle('GET', '/state')).vms.find(x => x.ns === ns && x.name === name); if (this.off) clearInterval(watch); else if (v?.status !== 'Running') { machines.delete(`${ns}/${name}`); clearInterval(watch); this.disconnect(); this.dispatchEvent(new Event('disconnect')); } }, 700);
    });
  }
  set scaleViewport(v) { this.fitted = v; this.size(); }
  size() { this.c?.classList.toggle('fitted', this.fitted); }
  sendKey(sym, code, down) {
    if (down) this.down.add(code); else { this.down.delete(code); return; }
    const has = k => this.down.has(k); if (has('ControlLeft') && has('AltLeft') && code === 'Delete') { if (this.m.windows) { this.m.lock = this.m.lock === 'desk' ? 'uhr' : 'pw'; this.m.draw(); } else this.m.boot(); return; }
    if (has('ControlLeft') && /^Key[CV]$/.test(code)) return this.m.type(code === 'KeyV' ? '\x16' : '\x03');
    if (has('ControlLeft') || has('AltLeft') || has('MetaLeft')) return;
    const c = { Enter: '\r', Backspace: '\x7f' }[code] || KEYMAP[`${code},${has('AltRight') ? 2 : has('ShiftLeft') ? 1 : 0}`]; if (c) this.m.type(c);
  }
  clipboardPasteFrom(t) { if (this.m) this.m.clip = t; }
  focus() { this.c?.focus({ preventScroll: true }); }
  disconnect() { this.off = true; this.m?.watchers.delete(this.copied); clearInterval(this.t); this.c?.remove(); }
}
export function serial(ns, name, got, closed) {
  let m, f, off = false;
  machine(ns, name).then(x => { if (off) return; m = x; f = t => got(t); m.subs.add(f); if (m.history) got(m.history); });
  const w = setInterval(async () => { const v = (await handle('GET', '/state')).vms.find(x => x.ns === ns && x.name === name); if (v?.status !== 'Running') { clearInterval(w); m?.subs.delete(f); if (!off) closed(1006); } }, 700);
  return { send: d => { for (const c of new TextDecoder().decode(d)) m?.type(c); }, close() { off = true; clearInterval(w); m?.subs.delete(f); } };
}
export async function shot(ns, name) { const m = await machine(ns, name); return new Promise(r => m.canvas.toBlob(r)); }
