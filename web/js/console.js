// Konsole: mehrere VMs gleichzeitig, Bild (VNC) und Text (serielle Schnittstelle), mit Rückblick und Wiederverbinden.
import { h, $, put, icon, toast, form, field, check, status } from './ui.js';
import { demo, blob } from './api.js';
import { LAYOUTS, COMBOS, combo, keysym, missing, typeText } from './keys.js';

const BUSY = 4001, TAKEN = 4002, FRAMES = 240;
const lib = { rfb: () => import('../vendor/novnc/core/rfb.js'), term: () => Promise.all([import('../vendor/xterm/lib/xterm.mjs'), import('../vendor/xterm-fit/lib/addon-fit.mjs'), import('../vendor/xterm-search/lib/addon-search.mjs')]), demo: () => import('./demo-screen.js') };
let hooks = { find: () => undefined, run: () => {}, busyText: () => '' };
export const setup = x => { hooks = x; };
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* ohne Speicher */ } return null; };
const touch = matchMedia('(pointer:coarse)').matches;
const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/xterm/css/xterm.css'; document.head.append(css);

const sessions = [];
let front = null, split = false, solo = false;
const stamp = () => new Date().toLocaleString('sv').replace(/\D/g, '').slice(0, 14);
function save(b, name) { if (demo) return toast('Speichern geht in der Demo nicht.', true); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

/** Eine Verbindung, entweder Bild oder Text. Verbindet sich selbst neu und verdrängt dabei niemanden. */
class Link {
  constructor(s, type) {
    this.s = s; this.type = type; this.tries = 0; this.state = 'start';
    this.el = document.createElement('div'); this.el.className = type === 'vnc' ? 'cpic' : 'ctext';
  }
  set(state, text) { this.state = state; this.text = text; if (state === 'live') { this.tries = 0; this.last = null; } this.s.paint(); }
  async open(force = false) {
    clearTimeout(this.timer); this.close();
    const vm = hooks.find(this.s.ns, this.s.name);
    if (vm && vm.status !== 'Running') return this.set('off');
    if (this.state !== 'retry') this.set('start');
    const run = this.run = {};
    try {
      if (this.type === 'vnc') await this.picture(run, force); else await this.terminal(run, force);
    } catch (e) { if (this.run === run) this.closed(run, 0, e.message); }
  }
  socket(run, force) {
    const u = new URL(`api/${this.type}/${this.s.ns}/${this.s.name}${force ? '' : '?keep=1'}`, location.href); u.protocol = u.protocol.replace('http', 'ws'); u.hash = '';
    const ws = new WebSocket(u, ['plain.kubevirt.io']); ws.binaryType = 'arraybuffer';
    ws.addEventListener('close', e => { run.code = e.code; run.reason = e.reason; if (this.type === 'console') this.closed(run, e.code, e.reason); });
    return ws;
  }
  async picture(run, force) {
    const { default: Screen } = demo ? await lib.demo() : await lib.rfb();
    if (this.run !== run) return;
    const box = document.createElement('div'); box.className = 'cbox'; this.el.append(box);
    const r = demo ? new Screen(box, this.s.ns, this.s.name) : new Screen(box, this.socket(run, force));
    this.rfb = r; r.background = 'transparent'; r.showDotCursor = true; r.qualityLevel = 8; this.scale();
    r.addEventListener('connect', () => { if (this.run !== run) return; this.canvas = box.querySelector('canvas'); this.set('live'); if (front === this.s && this.s.mode === 'vnc') r.focus(); });
    r.addEventListener('disconnect', () => { if (this.run === run) { this.last = this.freeze(); box.remove(); this.rfb = this.canvas = null; this.closed(run, run.code, run.reason); } });
    r.addEventListener('clipboard', e => { if (this.run === run && e.detail.text) this.s.fromVm(e.detail.text); });
    box.addEventListener('keydown', e => this.s.pasteKey(e), true); box.addEventListener('keyup', e => { if (e.key === 'Control') this.s.ctrl = false; }, true);
    for (const t of ['pointerdown', 'keyup']) box.addEventListener(t, () => this.s.flush(), true);
  }
  async terminal(run, force) {
    if (!this.term) {
      const [{ Terminal }, { FitAddon }, { SearchAddon }] = await lib.term();
      if (this.run !== run) return;
      const t = this.term = new Terminal({ fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace', fontSize: Number(store('tvm-font')) || 15, cursorBlink: true, scrollback: 20000, allowProposedApi: true, theme: { background: '#0d1021', foreground: '#e9ecf8', cursor: '#4a86ff', selectionBackground: '#36427d' } });
      t.loadAddon(this.fit = new FitAddon()); t.loadAddon(this.find = new SearchAddon()); t.open(this.el);
      new ResizeObserver(() => { if (this.el.offsetWidth) this.fit.fit(); }).observe(this.el);
      t.attachCustomKeyEventHandler(e => {
        if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
        if (e.code === 'KeyC') { e.preventDefault(); this.copy(); return false; }
        if (e.code === 'KeyF') { e.preventDefault(); this.s.search(); return false; }
        return true;
      });
      const enc = new TextEncoder(); t.onData(d => this.write?.(enc.encode(d)));
      this.fit.fit();
    }
    this.quiet = true; const got = d => { if (this.run !== run) return; if (this.quiet) { this.quiet = false; this.s.paint(); } this.term.write(d); };
    const ready = () => { if (this.run !== run) return; this.set('live'); if (front === this.s && this.s.mode === 'console') this.term.focus(); };
    if (demo) { const { serial } = await lib.demo(); const c = serial(this.s.ns, this.s.name, got, code => this.closed(run, code)); this.sock = c; this.write = d => c.send(d); return ready(); }
    const ws = this.sock = this.socket(run, force);
    ws.onopen = ready; ws.onmessage = e => got(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    this.write = d => { if (ws.readyState === 1) ws.send(d); };
  }
  closed(run, code, reason) {
    if (this.run !== run) return;
    this.run = this.write = null;
    // Nach einem Neuladen hängt die alte Sitzung noch einen Moment, deshalb erst beim dritten Mal als belegt melden.
    if (code === TAKEN || (code === BUSY && ++this.tries >= 3)) return this.set('busy');
    const vm = hooks.find(this.s.ns, this.s.name);
    if (!vm || vm.status !== 'Running') return this.set('off');
    if (code !== BUSY) this.tries++;
    this.set('retry', reason); this.timer = setTimeout(() => this.open(), code === BUSY ? 700 : Math.min(5000, 500 * 2 ** Math.min(this.tries, 4)));
  }
  close() { clearTimeout(this.timer); this.run = this.write = null; this.sock?.close(); this.sock = null; const r = this.rfb; this.rfb = this.canvas = null; r?.disconnect(); this.el.querySelector('.cbox')?.remove(); }
  freeze() { try { return this.canvas?.width ? this.canvas.toDataURL('image/jpeg', 0.7) : null; } catch { return null; } }
  scale() { if (this.rfb) this.rfb.scaleViewport = !this.s.real; }
  copy() { const t = this.term.getSelection(); if (!t) return toast('Markiere zuerst Text im Fenster.', true); navigator.clipboard.writeText(t).then(() => toast('Kopiert'), () => toast('Kopieren ist hier nicht möglich.', true)); }
  log() { const b = this.term.buffer.active, out = []; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); if (l.isWrapped) out[out.length - 1] += l.translateToString(true); else out.push(l.translateToString(true)); } return `${out.join('\n').trimEnd()}\n`; }
}

class Session {
  constructor(ns, name, mode) {
    Object.assign(this, { ns, name, mode, id: `${ns}/${name}`, links: {}, frames: [], real: false, held: new Set() });
    const el = this.el = document.createElement('section'); el.className = 'con'; el.setAttribute('aria-label', `Konsole von ${name}`);
    put(el, h`<div class="ctools"></div><div class="cview"><div class="cover" hidden></div><img class="cback" alt="Früheres Bild des Bildschirms" hidden><div class="cjob" hidden><span></span><progress max="1"></progress><button class="btn" data-c="stoptype">Abbrechen</button></div></div>
      <div class="cfind" hidden><input type="search" aria-label="Im Text suchen" placeholder="Im Text suchen"><button class="btn" data-c="prev">Zurück</button><button class="btn" data-c="next">Weiter</button><button class="btn icon" data-c="find" aria-label="Suche schließen">${icon('x')}</button></div>
      <div class="crew" hidden><span class="small"></span><input type="range" min="0" value="0" aria-label="Zeitpunkt"><button class="btn" data-c="shotsave">Bild speichern</button><button class="btn main" data-c="rewind">Zurück zu live</button></div>
      <div class="ckeys" ${touch ? '' : h`hidden`}><button class="btn" data-c="kbd">Tastatur</button>${[['Escape', 'Esc'], ['Tab', 'Tab'], ['ControlLeft', 'Strg'], ['AltLeft', 'Alt'], ['ArrowLeft', '←'], ['ArrowUp', '↑'], ['ArrowDown', '↓'], ['ArrowRight', '→']].map(([k, t]) => h`<button class="btn" data-key="${k}">${t}</button>`)}<textarea class="soft-input" aria-label="Eingabe" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></textarea></div>`);
    el.addEventListener('toggle', e => {
      const d = e.target; if (!d.open) return; if ('clip' in d.dataset) this.clipMenu();
      const m = d.querySelector('div'); m.classList.remove('left'); if (m.getBoundingClientRect().left < el.getBoundingClientRect().left) m.classList.add('left');
    }, true);
    el.addEventListener('pointerdown', () => { if (front !== this) { front = this; layout(); } });
    el.addEventListener('click', e => this.click(e));
    el.querySelector('.crew input').oninput = e => this.show(Number(e.target.value));
    const q = el.querySelector('.cfind input'); q.oninput = () => this.link.find?.findNext(q.value, { incremental: true }); q.onkeydown = e => { if (e.key === 'Enter') this.link.find?.[e.shiftKey ? 'findPrevious' : 'findNext'](q.value); if (e.key === 'Escape') this.search(false); };
    const soft = el.querySelector('.soft-input'); soft.value = ' ';
    soft.oninput = () => { const v = soft.value; soft.value = ' '; if (!v) this.key('Backspace'); else if (v.length > 1) this.text(v.slice(1), true); };
    this.clock = setInterval(() => this.record(), 1000);
    this.use(mode);
  }
  get link() { return this.links[this.mode]; }
  use(mode) {
    this.mode = mode; this.live();
    if (!this.links[mode]) { const l = this.links[mode] = new Link(this, mode); this.el.querySelector('.cview').prepend(l.el); l.open(); }
    for (const [k, l] of Object.entries(this.links)) l.el.hidden = k !== mode;
    this.search(false); this.tools(); this.paint(); this.focus();
  }
  focus() { if (front !== this || touch) return; if (this.mode === 'vnc') this.push().catch(() => {}); if (this.mode === 'vnc') this.link.rfb?.focus(); else this.link.term?.focus(); }
  tools() {
    const pic = this.mode === 'vnc', b = (c, ic, t, text) => h`<button class="btn${text ? '' : ' icon'}" data-c="${c}" title="${t}" aria-label="${t}">${icon(ic)}${text}</button>`;
    put(this.el.querySelector('.ctools'), h`<div class="cname"><b>${this.name}</b><span class="cstate"></span></div>
      <div class="seg" role="group" aria-label="Ansicht"><button data-c="vnc" aria-pressed="${pic}">Bild</button><button data-c="console" aria-pressed="${!pic}">Text</button></div>
      ${pic ? b('cad', 'keys', 'Strg+Alt+Entf senden', 'Strg+Alt+Entf') : ''}${b('paste', 'paste', 'Text eintippen', 'Text eintippen')}
      ${pic ? h`<details class="menu"><summary class="btn">Tasten</summary><div>${COMBOS.slice(1).map(([t], i) => h`<button data-combo="${i + 1}">${t}</button>`)}</div></details><details class="menu" data-clip><summary class="btn">${icon('clip')}Zwischenablage</summary><div class="clipmenu"></div></details>${b('rewind', 'back', 'Rückblick: die letzten Minuten ansehen', 'Rückblick')}`
    : h`${b('find', 'search', 'Suchen (Strg+Umschalt+F)')}<details class="menu"><summary class="btn">Mehr</summary><div><button data-c="copy">Markierung kopieren</button><button data-c="log">Protokoll speichern</button><button data-c="fit">Fenstergröße in der VM übernehmen</button><button data-c="bigger">Schrift größer</button><button data-c="smaller">Schrift kleiner</button><button data-c="clear">Anzeige leeren</button></div></details>`}
      <details class="menu"><summary class="btn icon" title="VM steuern" aria-label="VM steuern">${icon('stop')}</summary><div><button data-vm="restart">Neu starten</button><button data-vm="stop">Herunterfahren</button><button data-vm="kill">Sofort ausschalten</button><button data-vm="snapshot">Snapshot anlegen</button></div></details>
      ${pic && h`<details class="menu"><summary class="btn icon" title="Foto" aria-label="Foto">${icon('cam')}</summary><div><button data-c="shotcopy">Bild kopieren</button><button data-c="shotsave">Bild speichern</button></div></details>${b('real', 'fit', this.real ? 'In das Fenster einpassen' : 'Originalgröße')}`}
      ${b('full', 'full', 'Vollbild, alle Tasten gehen an die VM')}${!solo && !demo && b('window', 'win', 'In eigenem Fenster öffnen')}`);
    this.paint();
  }
  paint() {
    const l = this.link; if (!l) return;
    const vm = hooks.find(this.ns, this.name), S = { live: ['ok', 'Live'], start: ['busy', 'Verbindet'], retry: ['busy', 'Verbindet neu'], busy: ['warn', 'Woanders offen'], off: ['off', 'Kein Bild'] }[l.state];
    const st = this.el.querySelector('.cstate'); if (st) put(st, status(S));
    const c = this.el.querySelector('.cover'); c.hidden = l.state === 'live' && !(this.mode === 'console' && l.quiet);
    c.classList.toggle('hint', l.state === 'live'); c.style.backgroundImage = l.last ? `linear-gradient(rgb(2 23 34/.72),rgb(2 23 34/.72)),url(${l.last})` : '';
    const text = {
      live: h`<p>Noch keine Ausgabe. Drücke Enter. Windows und manche andere Systeme nutzen den Textmodus nicht, dann hilft „Bild“.</p>`,
      start: h`<h2>Verbindung wird aufgebaut</h2>`, retry: h`<h2>Verbindung wird wiederhergestellt</h2><p>Das passiert von selbst, zum Beispiel nach einem Neustart oder Umzug der VM.</p>${l.tries > 3 && l.text && h`<p class="small">${l.text}</p>`}`,
      busy: h`<h2>Diese Konsole ist woanders geöffnet</h2><p>Eine VM hat immer nur eine Bild- und eine Textkonsole. Wenn du übernimmst, wird die andere getrennt.</p><button class="btn main" data-c="take">Hier übernehmen</button>`,
      off: vm ? vm.status === 'Stopped' ? h`<h2>${this.name} ist ausgeschaltet</h2><p>Die Konsole verbindet sich nach dem Start von selbst.</p><button class="btn main" data-vm="start">${icon('play')}Einschalten</button>` : h`<h2>${hooks.busyText(vm)}</h2><p>Die Konsole verbindet sich, sobald die VM läuft.</p>` : h`<h2>Die VM gibt es nicht mehr</h2><button class="btn" data-c="bye">Konsole schließen</button>`,
    }[l.state], html = String(text);
    if (c.dataset.k !== html) { c.dataset.k = html; c.innerHTML = html; }
    tabs();
  }
  sync() { const vm = hooks.find(this.ns, this.name); for (const l of Object.values(this.links)) if (l.state === 'off' && vm?.status === 'Running') l.open(); else if (l.state === 'off') this.paint(); }
  send = (code, down, sym) => this.links.vnc?.rfb?.sendKey(sym ?? keysym(code), code, down);
  key(code) {
    const mods = [...this.held]; this.held.clear(); this.el.querySelectorAll('[data-key].on').forEach(b => b.classList.remove('on'));
    if (this.mode === 'vnc') return combo(this.send, [...mods, code]);
    const seq = { Escape: '\x1b', Tab: '\t', Enter: '\r', Backspace: '\x7f', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D' }[code]; if (seq) this.link.write?.(new TextEncoder().encode(seq));
  }
  async text(text, quiet) {
    if (this.link.state !== 'live') return toast('Die Konsole ist gerade nicht verbunden.', true);
    if (this.held.size && /^[a-z0-9]$/i.test(text)) {
      if (this.mode === 'vnc') return this.key(/\d/.test(text) ? `Digit${text}` : `Key${text.toUpperCase()}`);
      const ctrl = this.held.has('ControlLeft'), alt = this.held.has('AltLeft'); this.held.clear(); this.el.querySelectorAll('[data-key].on').forEach(b => b.classList.remove('on'));
      return this.link.write?.(new TextEncoder().encode((alt ? '\x1b' : '') + (ctrl ? String.fromCharCode(text.toUpperCase().charCodeAt(0) & 31) : text)));
    }
    if (this.mode === 'console') {
      // Serielle Schnittstellen haben kleine Puffer: in Häppchen senden, sonst gehen Zeichen verloren.
      const d = new TextEncoder().encode(text.replace(/\r\n?|\n/g, '\r')); for (let i = 0; i < d.length; i += 64) { this.link.write?.(d.slice(i, i + 64)); await new Promise(r => setTimeout(r, 12)); }
      return this.focus();
    }
    if (this.typing) { if (quiet) { this.queue = (this.queue || '') + text; return; } return toast('Es wird noch getippt.', true); }
    const job = this.el.querySelector('.cjob'), a = this.typing = new AbortController(); job.hidden = Boolean(quiet); job.querySelector('span').textContent = 'Text wird getippt';
    // Eine eingerastete Feststelltaste im Gast würde Groß und Klein vertauschen.
    const caps = this.link.rfb?._remoteCapsLock === true; if (caps) combo(this.send, ['CapsLock']);
    try { await typeText(this.send, text, store('tvm-layout') || 'de', { delay: Number(store('tvm-tempo')) || 14, signal: a.signal, progress: v => { job.querySelector('progress').value = v; } }); } finally {
      if (caps) combo(this.send, ['CapsLock']); this.typing = null; job.hidden = true;
      if (this.queue) { const q = this.queue; this.queue = ''; this.text(q, true); } else if (!quiet) this.focus();
    }
  }
  paste() {
    const pic = this.mode === 'vnc', cur = store('tvm-layout') || 'de';
    form({
      title: `Text in ${this.name} eintippen`, submit: 'Eintippen',
      body: h`${field('Text', 'text', { rows: 5, spellcheck: 'false', autocomplete: 'off', autofocus: true, class: 'code' })}<div class="row">${check('Verdeckt eingeben, zum Beispiel ein Passwort', 'hide', false)}${check('Danach Enter drücken', 'enter', false)}</div>
        ${pic && h`<div class="grid">${field('Tastatur in der VM', 'layout', { value: cur, options: Object.entries(LAYOUTS).map(([k, l]) => [k, l.label]) }, 'Muss zur Einstellung in der VM passen, sonst werden Sonderzeichen vertauscht.')}${field('Tempo', 'tempo', { value: store('tvm-tempo') || '14', options: [['5', 'Schnell'], ['14', 'Normal'], ['45', 'Vorsichtig, bei verlorenen Zeichen']] })}</div>`}<p class="note" data-miss hidden></p>`,
      onOpen: f => {
        const t = f.elements.text, m = f.querySelector('[data-miss]');
        const sync = () => { t.classList.toggle('masked', f.elements.hide.checked); if (!pic) return; const x = missing(t.value, f.elements.layout.value); m.hidden = !x.length; m.textContent = `Mit dieser Tastatur nicht tippbar und wird ausgelassen: ${x.slice(0, 20).join(' ')}`; };
        f.addEventListener('input', sync); f.addEventListener('change', sync);
      },
      onSubmit: (v, f) => {
        const raw = f.elements.text.value; if (!raw && !v.enter) throw new Error('Gib einen Text ein.');
        if (pic) { store('tvm-layout', v.layout); store('tvm-tempo', v.tempo); }
        f.elements.text.value = ''; setTimeout(() => this.text(raw + (v.enter ? '\n' : '')), 150);
      },
    });
  }
  // Zwischenablage. Der Browser gibt sie nur bei Fokus und mit Erlaubnis her, deshalb gibt es für alles auch einen Weg von Hand.
  get clipOn() { const vm = hooks.find(this.ns, this.name); return Boolean(vm?.clipboardActive) && store('tvm-clip') !== 'aus'; }
  fromVm(text) { this.clipIn = text; if (!this.clipOn || text === this.clipLast) return; this.clipOut = text; this.flush(); }
  async flush() {
    const t = this.clipOut; if (t === undefined || !document.hasFocus()) return;
    try { await navigator.clipboard.writeText(t); this.clipLast = t; if (this.clipOut === t) this.clipOut = undefined; } catch { /* beim nächsten Klick oder Tastendruck erneut */ }
  }
  toVm(text) { this.clipLast = text; this.links.vnc?.rfb?.clipboardPasteFrom(text); }
  /** Eigene Zwischenablage in die VM geben, wenn sie sich geändert hat. */
  async push(ask) {
    if (!this.clipOn || this.links.vnc?.state !== 'live' || this.clipOut !== undefined) return false;
    if (!ask && (await navigator.permissions?.query({ name: 'clipboard-read' }).catch(() => null))?.state !== 'granted') return false;
    const t = await navigator.clipboard.readText(); if (!t || t === this.clipLast) return false;
    this.toVm(t); await new Promise(r => setTimeout(r, this.warm ? 120 : 400)); this.warm = true; return true;
  }
  async pasteKey(e) {
    if (e.key === 'Control') this.ctrl = true;
    const v = e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'v', ins = e.shiftKey && e.key === 'Insert';
    if (!(v || ins) || !this.clipOn || e.repeat) return;
    // Erst den Text übergeben, dann die Taste: sonst fügt die VM noch den alten Inhalt ein.
    e.stopImmediatePropagation(); e.preventDefault(); this.ctrl = e.ctrlKey; const shift = e.shiftKey;
    try { await this.push(true); } catch { if (!this.warned) { this.warned = true; toast('Der Browser gibt die Zwischenablage nicht frei. Nutze „Zwischenablage“, dann „Text senden“.', true); } }
    if (ins) return combo(this.send, ['ShiftLeft', 'Insert']);
    combo(this.send, this.ctrl ? [e.code] : ['ControlLeft', ...(shift ? ['ShiftLeft'] : []), e.code]);
  }
  sendClip() {
    form({
      title: `Zwischenablage von ${this.name}`, submit: 'Text senden',
      body: h`${field('Text', 'text', { rows: 5, spellcheck: 'false', autofocus: true, class: 'code' }, 'Liegt danach in der VM bereit. Dort mit Strg+V einfügen.')}`,
      onSubmit: (v, f) => { const t = f.elements.text.value; if (!t) throw new Error('Gib einen Text ein.'); this.toVm(t); toast('Text liegt in der VM bereit'); setTimeout(() => this.focus(), 100); },
    });
  }
  clipMenu() {
    const vm = hooks.find(this.ns, this.name), on = store('tvm-clip') !== 'aus', el = this.el.querySelector('.clipmenu'); if (!el) return;
    const line = !vm?.clipboard ? 'Für diese VM nicht eingerichtet' : !vm.clipboardActive ? 'Aktiv nach dem nächsten Neustart' : on ? 'Wird abgeglichen (nur Text)' : 'Abgleich ist pausiert';
    put(el, h`<p class="small">${line}</p>${vm?.clipboardActive ? h`<button data-c="clipon">${on ? 'Abgleich pausieren' : 'Abgleich fortsetzen'}</button><button data-c="clipsend">Text senden …</button>${this.clipIn && h`<button data-c="clipget">Zuletzt aus der VM kopieren</button>`}<button data-c="cliphelp">Geht nicht? Programm für die VM</button>` : !vm?.clipboard ? h`<button data-vm="clipboard">Einrichten …</button>` : h`<button data-c="cliphelp">Programm für die VM</button>`}`);
  }
  // Rückblick: jede Sekunde ein Bild, wenn sich etwas geändert hat. Bleibt nur im Browser.
  record() {
    const c = this.links.vnc?.canvas; if (!c?.width || this.links.vnc.state !== 'live') return;
    // Während des Rückblicks verschiebt sich nichts unter dem Regler: Ist die Grenze erreicht, pausiert die Aufnahme.
    if (this.back && this.frames.length >= FRAMES) return;
    const s = this.small ||= Object.assign(document.createElement('canvas'), { width: 96, height: 54 }), g = s.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0, 96, 54); const px = g.getImageData(0, 0, 96, 54).data; let diff = this.px ? 0 : 99;
    if (this.px) for (let i = 1; i < px.length && diff < 3; i += 4) if (Math.abs(px[i] - this.px[i]) > 20) diff++;
    if (diff < 3) return;
    this.px = px; const at = Date.now();
    c.toBlob(b => { if (!b || this.gone) return; this.frames.push({ at, b, url: URL.createObjectURL(b) }); if (this.frames.length > FRAMES && !this.back) URL.revokeObjectURL(this.frames.shift().url); if (this.back) this.range(); }, 'image/jpeg', 0.75);
  }
  range() { this.el.querySelector('.crew input').max = this.frames.length - 1; }
  show(i) {
    const f = this.frames[i], s = Math.round((Date.now() - f.at) / 1000); this.at = i; this.el.querySelector('.cback').src = f.url;
    this.el.querySelector('.crew span').textContent = `${new Date(f.at).toLocaleTimeString('de-DE')}, vor ${s < 90 ? `${s} Sekunden` : `${Math.round(s / 60)} Minuten`}`;
  }
  rewind() {
    if (this.back) { this.live(); return this.focus(); }
    if (!this.frames.length) return toast('Es gibt noch kein früheres Bild. Der Rückblick beginnt mit dem Öffnen der Konsole.', true);
    this.back = true; this.range(); const r = this.el.querySelector('.crew input'); r.value = this.frames.length - 1; this.show(this.frames.length - 1); this.el.querySelector('.crew').hidden = this.el.querySelector('.cback').hidden = false; r.focus();
  }
  live() { this.back = false; this.el.querySelector('.crew').hidden = this.el.querySelector('.cback').hidden = true; while (this.frames.length > FRAMES) URL.revokeObjectURL(this.frames.shift().url); }
  picture() { return this.back ? createImageBitmap(this.frames[this.at].b).then(i => { const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }); c.getContext('2d').drawImage(i, 0, 0); return new Promise(x => c.toBlob(x)); }) : new Promise((ok, no) => this.link.canvas ? this.link.canvas.toBlob(ok, 'image/png') : no(new Error('Gerade ist kein Bild da.'))); }
  search(on = this.el.querySelector('.cfind').hidden) { const f = this.el.querySelector('.cfind'); f.hidden = !on; if (on) f.querySelector('input').select(); else this.focus(); }
  async click(e) {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset, l = this.link; t.closest('details')?.removeAttribute('open');
    if (d.combo) { combo(this.send, COMBOS[d.combo][1]); return this.focus(); }
    if (d.vm) return hooks.run(d.vm, hooks.find(this.ns, this.name));
    if (d.key) { if (/ControlLeft|AltLeft/.test(d.key)) { const on = t.classList.toggle('on'); this.held[on ? 'add' : 'delete'](d.key); } else this.key(d.key); return this.el.querySelector('.soft-input').focus(); }
    const font = n => { l.term.options.fontSize = Math.max(9, Math.min(28, l.term.options.fontSize + n)); store('tvm-font', l.term.options.fontSize); l.fit.fit(); };
    const q = this.el.querySelector('.cfind input').value;
    try {
      await ({
        clipon: () => { store('tvm-clip', store('tvm-clip') === 'aus' ? 'an' : 'aus'); this.focus(); }, clipsend: () => this.sendClip(), clipget: () => navigator.clipboard.writeText(this.clipIn).then(() => toast('Kopiert')), cliphelp: () => clipHelp(),
        vnc: () => this.use('vnc'), console: () => this.use('console'), cad: () => { combo(this.send, COMBOS[0][1]); this.focus(); }, paste: () => this.paste(), rewind: () => this.rewind(), take: () => { l.tries = 0; l.open(true); }, bye: () => close(this),
        real: () => { this.real = !this.real; this.el.classList.toggle('real', this.real); l.scale(); this.tools(); this.focus(); }, find: () => this.search(), next: () => l.find.findNext(q), prev: () => l.find.findPrevious(q), copy: () => l.copy(), log: () => save(new Blob([l.log()], { type: 'text/plain' }), `${this.name}-${stamp()}.txt`),
        fit: () => { l.fit.fit(); l.write?.(new TextEncoder().encode(`stty rows ${l.term.rows} cols ${l.term.cols}\r`)); this.focus(); }, bigger: () => font(1), smaller: () => font(-1), clear: () => l.term.clear(), stoptype: () => this.typing?.abort(), kbd: () => this.el.querySelector('.soft-input').focus(),
        shotsave: async () => save(await this.picture(), `${this.name}-${stamp()}.png`), shotcopy: async () => { const pic = this.picture(); pic.catch(() => {}); await navigator.clipboard.write([new ClipboardItem({ 'image/png': pic })]); toast('Bild kopiert'); },
        full: async () => { if (document.fullscreenElement) return document.exitFullscreen(); await this.el.requestFullscreen(); await navigator.keyboard?.lock?.().catch(() => {}); this.focus(); },
        window: () => { if (!open(`${location.pathname}?konsole=${this.id}/${this.mode}`, `tvm-${this.id}`, 'popup,width=1180,height=820')) throw new Error('Der Browser hat das Fenster blockiert.'); close(this); },
      })[d.c]?.();
    } catch (x) { toast(d.c === 'full' ? 'Vollbild ist hier nicht möglich.' : d.c === 'shotcopy' ? 'Kopieren ist hier nicht möglich. Speichere das Bild stattdessen.' : x.message, true); }
  }
}

/** Was in der VM installiert sein muss, damit der Abgleich klappt. */
export const clipHelp = () => form({
  title: 'Programm für die Zwischenablage', wide: true,
  body: h`<p>In der VM muss einmalig ein kleines Programm laufen. VMs, die du hier mit grafischer Oberfläche anlegst, haben es schon.</p>
    <dl class="facts"><dt>Windows</dt><dd>„spice-guest-tools“ herunterladen und installieren: <a href="https://www.spice-space.org/download.html" target="_blank" rel="noopener">spice-space.org</a></dd><dt>Debian, Ubuntu</dt><dd><code>sudo apt install spice-vdagent</code></dd><dt>Fedora</dt><dd><code>sudo dnf install spice-vdagent</code></dd></dl>
    <p>Danach in der VM neu anmelden. Unter Linux klappt es am besten mit einer Xorg-Sitzung, Wayland macht je nach Desktop Probleme. Übertragen wird nur Text.</p>`,
});
addEventListener('focus', () => { if (front && !desk.hidden && front.mode === 'vnc') { front.flush(); front.push().catch(() => {}); } });

// Arbeitsfläche mit Reitern. Minimiert laufen die Konsolen weiter.
const desk = $('desk');
put(desk, h`<div class="dtabs"><div class="tabs" role="group" aria-label="Geöffnete Konsolen"></div><button class="btn" data-d="split" hidden>${icon('split')}Nebeneinander</button><button class="btn" data-d="min">${icon('min')}Zurück zur Übersicht</button></div><div class="dmain"></div>`);
const dock = $('dock');
function tabs() {
  const out = String(h`${sessions.map(s => h`<div class="tab ${s === front ? 'on' : ''}"><button aria-pressed="${s === front}" data-tab="${s.id}">${status([{ live: 'ok', busy: 'warn', off: 'off' }[s.link?.state] || 'busy', s.name])}</button><button class="tx" data-bye="${s.id}" aria-label="Konsole von ${s.name} schließen">${icon('x')}</button></div>`)}`), el = desk.querySelector('.tabs');
  if (el.dataset.k !== out) { el.dataset.k = out; el.innerHTML = out; }
}
function layout() {
  const main = desk.querySelector('.dmain'), n = split && sessions.length > 1 ? sessions.length : 1;
  main.style.gridTemplateColumns = `repeat(${n > 1 ? 2 : 1},minmax(0,1fr))`; desk.classList.toggle('split', n > 1);
  for (const s of sessions) { s.el.hidden = n === 1 && s !== front; s.el.classList.toggle('front', s === front && n > 1); }
  const b = desk.querySelector('[data-d=split]'); b.hidden = sessions.length < 2 || solo; b.setAttribute('aria-pressed', split);
  desk.querySelector('[data-d=min]').hidden = solo; desk.querySelector('.dtabs').hidden = solo;
  dock.hidden = !desk.hidden || !sessions.length; dock.lastElementChild.textContent = sessions.length === 1 ? sessions[0].name : `${sessions.length} Konsolen`;
  $('shell').inert = !desk.hidden; tabs(); front?.focus();
}
function show(on) { desk.hidden = !on; layout(); }
function close(s) {
  s.gone = true; clearInterval(s.clock); s.typing?.abort(); Object.values(s.links).forEach(l => { l.close(); l.term?.dispose(); }); s.frames.forEach(f => URL.revokeObjectURL(f.url));
  s.el.remove(); sessions.splice(sessions.indexOf(s), 1); if (solo) return window.close(); front = sessions.at(-1) || null; if (!front) desk.hidden = true; layout();
}
export function openConsole(vm, mode = 'vnc', alone = false) {
  solo = alone; if ($('panel').open) $('panel').close();
  let s = sessions.find(x => x.id === `${vm.ns}/${vm.name}`);
  desk.hidden = false;
  if (s) { front = s; if (s.mode !== mode) s.use(mode); } else { s = new Session(vm.ns, vm.name, mode); front = s; sessions.push(s); desk.querySelector('.dmain').append(s.el); }
  layout();
}
export function closeAll() { solo = false; [...sessions].forEach(close); }
export const sync = () => sessions.forEach(s => s.sync());
desk.addEventListener('click', e => {
  const t = e.target.closest('[data-tab],[data-bye],[data-d]'); if (!t) return;
  if (t.dataset.tab) { front = sessions.find(s => s.id === t.dataset.tab); layout(); } else if (t.dataset.bye) close(sessions.find(s => s.id === t.dataset.bye)); else if (t.dataset.d === 'split') { split = !split; layout(); } else show(false);
});
dock.addEventListener('click', () => show(true));
document.addEventListener('pointerdown', e => desk.querySelectorAll('details[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }), true);
addEventListener('beforeunload', () => sessions.forEach(s => Object.values(s.links).forEach(l => l.close())));

// Vorschaubilder auf den Kacheln
const shots = new Map(); let loading = false;
export function paintShots() { document.querySelectorAll('img[data-shot]').forEach(i => { const u = shots.get(i.dataset.shot); if (u) { i.src = u; i.hidden = false; } }); }
export async function refreshShots() {
  if (loading || document.hidden || !desk.hidden) return;
  loading = true;
  // Bilder gelöschter VMs freigeben.
  for (const [id, u] of shots) if (!hooks.find(...id.split('/'))) { URL.revokeObjectURL(u); shots.delete(id); }
  try {
    for (const i of document.querySelectorAll('img[data-shot]')) {
      const r = i.getBoundingClientRect(), id = i.dataset.shot; if (r.bottom < 0 || r.top > innerHeight) continue;
      const u = await blob(`/screenshot/${id}`).then(b => URL.createObjectURL(b), () => null);
      const old = shots.get(id); if (u) shots.set(id, u); paintShots(); if (u && old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    }
  } finally { loading = false; }
}
setInterval(refreshShots, 10_000);
