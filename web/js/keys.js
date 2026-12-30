// Tastatur: tippt Text so, wie ihn das Gastsystem mit seiner Belegung erwartet.
import { LAYOUTS } from './layouts.js';
export { LAYOUTS };
const SYM = { ShiftLeft: 0xffe1, AltRight: 0xfe03, ControlLeft: 0xffe3, AltLeft: 0xffe9, MetaLeft: 0xffeb, Enter: 0xff0d, Tab: 0xff09, Backspace: 0xff08, Escape: 0xff1b, Delete: 0xffff, Insert: 0xff63, PrintScreen: 0xff61, Home: 0xff50, End: 0xff57, PageUp: 0xff55, PageDown: 0xff56, ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, CapsLock: 0xffe5, Space: 0x20 };
export const keysym = code => SYM[code] || (/^F\d+$/.test(code) ? 0xffbd + Number(code.slice(1)) : /^Key(.)$/.test(code) ? code.charCodeAt(3) + 32 : /^Digit/.test(code) ? code.charCodeAt(5) : 0);
const symbol = c => { const cp = c.codePointAt(0); return cp < 256 ? cp : 0x01000000 + cp; };
const MODS = [[], ['ShiftLeft'], ['AltRight'], ['ShiftLeft', 'AltRight']];

export const COMBOS = [
  ['Strg+Alt+Entf', ['ControlLeft', 'AltLeft', 'Delete']], ['Windows-Taste', ['MetaLeft']], ['Windows+R (Ausführen)', ['MetaLeft', 'KeyR']], ['Windows+L (Sperren)', ['MetaLeft', 'KeyL']],
  ['Alt+Tab', ['AltLeft', 'Tab']], ['Alt+F4', ['AltLeft', 'F4']], ['Strg+Umschalt+Esc', ['ControlLeft', 'ShiftLeft', 'Escape']], ['Druck', ['PrintScreen']],
  ...[1, 2, 3, 4, 5, 6, 7].map(n => [`Strg+Alt+F${n}${n === 1 ? ' (Linux-Konsole 1)' : ''}`, ['ControlLeft', 'AltLeft', `F${n}`]]), ['F2', ['F2']], ['F8', ['F8']], ['F12', ['F12']], ['Esc', ['Escape']],
];
export function combo(send, codes) { for (const c of codes) send(c, true, keysym(c)); for (const c of [...codes].reverse()) send(c, false, keysym(c)); }

const clean = t => t.replace(/\r\n?/g, '\n').normalize('NFC');
/** Zeichen, die sich mit dieser Belegung nicht tippen lassen. */
export const missing = (text, id) => [...new Set([...clean(text)].filter(c => c !== '\n' && c !== '\t' && !LAYOUTS[id].keys[c]))];

/** Tastenfolge für einen Text: Liste je Zeichen aus [Taste, Stufe, Zeichen]. */
export function strokes(text, id) {
  return [...clean(text)].map(c => {
    if (c === '\n') return [['Enter', 0]]; if (c === '\t') return [['Tab', 0]];
    const k = LAYOUTS[id].keys[c]; if (!k) return null;
    return k.length === 4 ? [[k[0], k[1]], [k[2], k[3]]] : [[k[0], k[1], c]];
  }).filter(Boolean);
}
export async function typeText(send, text, id, { delay = 14, progress = () => {}, signal } = {}) {
  const list = strokes(text, id), wait = () => new Promise(r => setTimeout(r, delay));
  let held = [];
  const hold = async mods => {
    for (const m of held.filter(x => !mods.includes(x))) { send(m, false, SYM[m]); await wait(); }
    for (const m of mods.filter(x => !held.includes(x))) { send(m, true, SYM[m]); await wait(); }
    held = mods;
  };
  try {
    for (let i = 0; i < list.length; i++) {
      if (signal?.aborted) return false;
      for (const [code, level, c] of list[i]) { await hold(MODS[level]); const s = c ? symbol(c) : keysym(code); send(code, true, s); await wait(); send(code, false, s); await wait(); }
      progress((i + 1) / list.length);
    }
    return true;
  } finally { for (const m of held) send(m, false, SYM[m]); }
}
