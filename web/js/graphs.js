/** Live-Graphen der Übersicht: CPU und Arbeitsspeicher, auf Canvas gezeichnet und fließend weitergeschoben. */
import { api } from './api.js';

const SPAN = 5 * 60_000, LAG = 6000, EVERY = 5000;
let data = [], skew = 0, asked = 0, busy = false, last = 0, shown = '';
const hover = new WeakMap();
export const pick = name => { shown = name; };
export const picked = () => shown;

async function poll() {
  if (busy || Date.now() - asked < EVERY) return;
  busy = true; asked = Date.now();
  try {
    const r = await api('GET', `/history?since=${data.at(-1)?.t || 0}`);
    skew = r.now - Date.now(); data = [...data, ...r.samples].filter(x => x.t > r.now - SPAN - 30_000);
  } catch { /* nächster Versuch folgt */ }
  busy = false;
}
/** Anteil in Prozent, für alle Nodes zusammen oder einen. */
const value = (s, i) => {
  const rows = shown ? [s.nodes[shown]].filter(Boolean) : Object.values(s.nodes);
  const used = rows.reduce((a, r) => a + r[i], 0), total = rows.reduce((a, r) => a + r[i + 1], 0);
  return total ? Math.min(100, used / total * 100) : null;
};
function draw(c, now) {
  const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio || 1;
  if (!w) return;
  if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  if (!c.onpointermove) { c.onpointermove = c.onpointerdown = e => hover.set(c, e.offsetX); c.onpointerleave = () => hover.delete(c); }
  const g = c.getContext('2d'), css = getComputedStyle(c), ink = css.color, line = css.borderBottomColor, grid = css.borderTopColor;
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); g.font = `12px ${css.fontFamily}`;
  const left = 44, top = 8, bottom = h - 20, right = w - 6, end = now - LAG;
  const x = t => right - (end - t) / SPAN * (right - left), y = v => bottom - v / 100 * (bottom - top);
  g.lineWidth = 1; g.strokeStyle = grid; g.fillStyle = ink; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const v of [0, 50, 100]) { g.beginPath(); g.moveTo(left, y(v)); g.lineTo(right, y(v)); g.stroke(); g.fillText(`${v} %`, left - 6, y(v)); }
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText('vor 5 Min.', left, h - 5); g.textAlign = 'right'; g.fillText('jetzt', right, h - 5);
  const pts = data.map(s => [x(s.t), value(s, c.dataset.g === 'cpu' ? 0 : 2), s.t]).filter(p => p[1] !== null);
  if (pts.length < 2) { g.textAlign = 'center'; g.fillText('Werte werden gesammelt …', (left + right) / 2, y(75)); return; }
  g.save(); g.beginPath(); g.rect(left, 0, right - left, h); g.clip();
  const path = () => { g.beginPath(); g.moveTo(pts[0][0], y(pts[0][1])); for (let i = 1; i < pts.length; i++) { const [a, va] = pts[i - 1], [b, vb] = pts[i], m = (a + b) / 2; g.bezierCurveTo(m, y(va), m, y(vb), b, y(vb)); } };
  path(); g.lineTo(pts.at(-1)[0], bottom); g.lineTo(pts[0][0], bottom); g.closePath(); g.globalAlpha = 0.14; g.fillStyle = line; g.fill(); g.globalAlpha = 1;
  path(); g.lineWidth = 2; g.lineJoin = 'round'; g.strokeStyle = line; g.stroke(); g.restore();
  const hx = hover.get(c);
  if (hx !== undefined) {
    const p = pts.reduce((a, b) => (Math.abs(b[0] - hx) < Math.abs(a[0] - hx) ? b : a)), px = Math.max(left, Math.min(right, p[0]));
    g.beginPath(); g.moveTo(px, top); g.lineTo(px, bottom); g.lineWidth = 1; g.strokeStyle = ink; g.stroke();
    g.beginPath(); g.arc(px, y(p[1]), 4, 0, 7); g.fillStyle = line; g.fill();
    g.fillStyle = ink; g.textAlign = px > w / 2 ? 'right' : 'left';
    g.fillText(`${Math.round(p[1])} %, ${new Date(p[2] - skew).toLocaleTimeString('de-DE')}`, px + (px > w / 2 ? -8 : 8), top + 12);
  }
  const now5 = `${c.dataset.label}: ${Math.round(pts.at(-1)[1])} Prozent`;
  if (c.getAttribute('aria-label') !== now5) { c.setAttribute('aria-label', now5); const out = c.parentElement.querySelector('output'); if (out) out.textContent = `${Math.round(pts.at(-1)[1])} %`; }
}
// Ohne Graphen auf der Seite passiert nichts. Wer weniger Bewegung möchte, sieht einen Schritt je Sekunde.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function frame(ts) {
  requestAnimationFrame(frame);
  if (ts - last < (calm.matches ? 1000 : 33)) return;
  last = ts;
  const all = document.querySelectorAll('canvas[data-g]');
  if (!all.length) return;
  poll();
  for (const c of all) draw(c, Date.now() + skew);
}
requestAnimationFrame(frame);
