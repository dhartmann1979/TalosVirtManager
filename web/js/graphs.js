/** Live-Graphen für Nodes und VMs: CPU und Arbeitsspeicher, auf Canvas gezeichnet und fließend weitergeschoben. */
import { api } from './api.js';

const HOUR = 3600_000, LAG = 6000, EVERY = 5000, GAP = 40_000;
let range = 5 * 60_000;
let data = [], skew = 0, asked = 0, busy = false, last = 0, shown = '';
const hover = new WeakMap(), painted = new WeakMap();
export const pick = name => { shown = name; };
export const picked = () => shown;
export const setRange = ms => { range = ms; };
export const ranged = () => range;

async function poll() {
  if (busy || Date.now() - asked < EVERY) return;
  busy = true; asked = Date.now();
  try {
    const r = await api('GET', `/history?since=${data.at(-1)?.t || 0}`);
    skew = r.now - Date.now(); data = [...data, ...r.samples].filter(x => x.t > r.now - HOUR - 30_000);
  } catch { /* nächster Versuch folgt */ }
  busy = false;
}
/** Anteil in Prozent: ein Node oder alle, eine VM oder alle VMs (data-vm="*"). null, wenn es keinen Wert gibt. */
const value = (s, c) => {
  const i = c.dataset.g === 'cpu' ? 0 : 2, vm = c.dataset.vm;
  const rows = vm === '*' ? Object.values(s.vms || {}) : vm ? [s.vms?.[vm]].filter(Boolean) : shown ? [s.nodes[shown]].filter(Boolean) : Object.values(s.nodes);
  const used = rows.reduce((a, r) => a + r[i], 0), total = rows.reduce((a, r) => a + r[i + 1], 0);
  return total ? Math.min(100, used / total * 100) : null;
};
function draw(c, now) {
  const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio || 1;
  if (!w) return;
  if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  const spark = c.dataset.spark !== undefined, span = spark ? 5 * 60_000 : c.dataset.node !== undefined ? 5 * 60_000 : range;
  if (spark && now - (painted.get(c) || 0) < 1000) return; // die kleinen Verläufe reichen einmal je Sekunde
  painted.set(c, now);
  if (!spark && !c.onpointermove) { c.onpointermove = c.onpointerdown = e => hover.set(c, e.offsetX); c.onpointerleave = () => hover.delete(c); }
  const g = c.getContext('2d'), css = getComputedStyle(c), ink = css.color, line = css.borderBottomColor, grid = css.borderTopColor;
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); g.font = `12px ${css.fontFamily}`;
  const left = spark ? 0 : 44, top = spark ? 2 : 8, bottom = spark ? h - 2 : h - 20, right = spark ? w : w - 6, end = now - LAG;
  const x = t => right - (end - t) / span * (right - left), y = v => bottom - v / 100 * (bottom - top);
  g.lineWidth = 1; g.strokeStyle = grid; g.fillStyle = ink; g.textAlign = 'right'; g.textBaseline = 'middle';
  if (!spark) {
    for (const v of [0, 50, 100]) { g.beginPath(); g.moveTo(left, y(v)); g.lineTo(right, y(v)); g.stroke(); g.fillText(`${v} %`, left - 6, y(v)); }
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText(span >= HOUR ? 'vor 1 Std.' : 'vor 5 Min.', left, h - 5); g.textAlign = 'right'; g.fillText('jetzt', right, h - 5);
  } else { g.beginPath(); g.moveTo(0, bottom); g.lineTo(w, bottom); g.stroke(); }
  const pts = data.filter(s => s.t > end - span - GAP).map(s => [x(s.t), value(s, c), s.t]).filter(p => p[1] !== null);
  if (pts.length < 2) { if (!spark) { g.textAlign = 'center'; g.fillText('Werte werden gesammelt …', (left + right) / 2, y(75)); } return; }
  g.save(); g.beginPath(); g.rect(left, 0, right - left, h); g.clip();
  const parts = pts.reduce((a, p) => { const last = a.at(-1); if (last && p[2] - last.at(-1)[2] < GAP) last.push(p); else a.push([p]); return a; }, []);
  for (const part of parts) {
    const path = () => { g.beginPath(); g.moveTo(part[0][0], y(part[0][1])); for (let i = 1; i < part.length; i++) { const [a, va] = part[i - 1], [b, vb] = part[i], m = (a + b) / 2; g.bezierCurveTo(m, y(va), m, y(vb), b, y(vb)); } };
    path(); g.lineTo(part.at(-1)[0], bottom); g.lineTo(part[0][0], bottom); g.closePath(); g.globalAlpha = 0.14; g.fillStyle = line; g.fill(); g.globalAlpha = 1;
    path(); g.lineWidth = spark ? 1.5 : 2; g.lineJoin = 'round'; g.strokeStyle = line; g.stroke();
  }
  g.restore();
  if (spark) return;
  const hx = hover.get(c);
  if (hx !== undefined) {
    const p = pts.reduce((a, b) => (Math.abs(b[0] - hx) < Math.abs(a[0] - hx) ? b : a)), px = Math.max(left, Math.min(right, p[0]));
    g.beginPath(); g.moveTo(px, top); g.lineTo(px, bottom); g.lineWidth = 1; g.strokeStyle = ink; g.stroke();
    g.beginPath(); g.arc(px, y(p[1]), 4, 0, 7); g.fillStyle = line; g.fill();
    g.fillStyle = ink; g.textAlign = px > w / 2 ? 'right' : 'left';
    g.fillText(`${Math.round(p[1])} %, ${new Date(p[2] - skew).toLocaleTimeString('de-DE')}`, px + (px > w / 2 ? -8 : 8), top + 12);
  }
  const now5 = `${c.dataset.label}: ${Math.round(pts.at(-1)[1])} Prozent`;
  const shownNow = c.parentElement.querySelector('output');
  if (c.getAttribute('aria-label') !== now5 || shownNow?.textContent === '') { c.setAttribute('aria-label', now5); const out = c.parentElement.querySelector('output'); if (out) out.textContent = `${Math.round(pts.at(-1)[1])} %`; }
  const stats = c.parentElement.querySelector('.stats');
  if (stats) { const seen = pts.filter(p => p[2] >= end - span).map(p => p[1]); const text = seen.length ? `Mittel ${Math.round(seen.reduce((a, b) => a + b, 0) / seen.length)} %, Höchstwert ${Math.round(Math.max(...seen))} %, Tiefstwert ${Math.round(Math.min(...seen))} %` : ''; if (stats.textContent !== text) stats.textContent = text; }
}
// Zehn Bilder je Sekunde reichen: Die Kurve wandert nur wenige Pixel je Sekunde. Ohne Graphen auf der Seite
// wird nur viermal je Sekunde nachgesehen. Wer weniger Bewegung möchte, sieht einen Schritt je Sekunde.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function frame(ts) {
  // Neu eingesetzte Flächen sofort zeichnen, sonst blieben sie nach jedem Neuaufbau der Seite kurz leer.
  const due = ts - last >= (calm.matches ? 1000 : 100);
  if (due) last = ts;
  const all = document.querySelectorAll('canvas[data-g]');
  if (all.length) {
    poll();
    for (const c of all) if (due || !painted.has(c)) draw(c, Date.now() + skew);
    requestAnimationFrame(frame);
  } else setTimeout(() => requestAnimationFrame(frame), 250);
}
requestAnimationFrame(frame);
