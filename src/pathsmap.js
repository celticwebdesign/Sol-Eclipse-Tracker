// Flat world map of solar eclipse paths over a span of years (like the classic NASA maps).
// Paths are computed a few at a time so the page never stalls. Click a path to watch it;
// click anywhere else to make that spot "your location".
import { geoEquirectangular, geoPath } from 'd3-geo';
import { eclipsePath } from './path.js';
import { drawWorldFlat, worldReady } from './world.js';
import { setupCanvas } from './panels.js';
import { formatDate, yearOf, eraYear } from './dates.js';

export const KIND_COLORS = { total: '#ff3b1f', annular: '#ffd166', hybrid: '#c77dff' };
const cache = new Map(); // peak ms -> coarse path

function coarsePath(e) {
  const k = e.peak.getTime();
  if (!cache.has(k)) cache.set(k, eclipsePath(e.peak, { halfHours: 3.5, stepMin: 3 }));
  return cache.get(k);
}

export class PathsMap {
  constructor(canvas, { getCatalogue, onWatch, onPlace, tooltip }) {
    this.canvas = canvas;
    this.getCatalogue = getCatalogue;
    this.onWatch = onWatch;
    this.onPlace = onPlace;
    this.tooltip = tooltip;
    this.span = 10;
    this.range = null;
    this.items = [];
    this.pending = [];
    this.loc = null;
    this.current = null;
    this.hover = null;
    this.dirty = true;
    canvas.addEventListener('mousemove', (ev) => this.onMove(ev));
    canvas.addEventListener('mouseleave', () => { this.hover = null; this.tooltip.hidden = true; this.dirty = true; });
    canvas.addEventListener('click', (ev) => this.onClick(ev));
  }

  setSpan(years) { this.span = years; this.range = null; }
  setLocation(loc) { this.loc = loc; this.dirty = true; }

  /** Years shown: the decade (or quarter-century, or century) containing the sim time. */
  rangeFor(ms) {
    const y = yearOf(ms);
    const start = this.span === 100 ? Math.floor((y - 1) / 100) * 100 + 1 : Math.floor(y / this.span) * this.span;
    return [start, start + this.span - 1];
  }

  frame(ms, currentEclipse) {
    const cat = this.getCatalogue();
    const r = this.rangeFor(ms);
    if (!this.range || r[0] !== this.range[0] || r[1] !== this.range[1] || cat.length !== this.catLen) {
      this.range = r;
      this.catLen = cat.length;
      const list = cat.filter((e) => e.type === 'solar' && e.kind !== 'partial' && yearOf(e.peak.getTime()) >= r[0] && yearOf(e.peak.getTime()) <= r[1]);
      this.items = list.map((e) => ({ e, path: cache.get(e.peak.getTime()) || null }));
      this.pending = this.items.filter((it) => !it.path);
      this.partials = cat.filter((e) => e.type === 'solar' && e.kind === 'partial' && yearOf(e.peak.getTime()) >= r[0] && yearOf(e.peak.getTime()) <= r[1]).length;
      this.dirty = true;
    }
    // A few paths per frame (each ~6 ms).
    const t0 = performance.now();
    while (this.pending.length && performance.now() - t0 < 12) {
      const it = this.pending.shift();
      it.path = coarsePath(it.e);
      this.dirty = true;
    }
    const cur = currentEclipse ? currentEclipse.peak.getTime() : null;
    if (cur !== this.current) { this.current = cur; this.dirty = true; }
    if (this.dirty || this.lastW !== this.canvas.clientWidth) this.draw();
  }

  label() {
    if (!this.range) return '';
    const [a, b] = this.range;
    const n = this.items.length;
    const left = this.pending.length ? ` (drawing ${n - this.pending.length} of ${n}…)` : '';
    return `${eraYear(a)} – ${eraYear(b)}: ${n} total, annular and hybrid eclipses${left}; ${this.partials} partial-only not shown`;
  }

  draw() {
    this.dirty = false;
    const { g, w, h } = setupCanvas(this.canvas);
    this.lastW = this.canvas.clientWidth;
    if (w < 20) return;
    this.proj = geoEquirectangular().fitSize([w, h], { type: 'Sphere' });
    const path = geoPath(this.proj, g);
    drawWorldFlat(g, path);
    if (!worldReady()) this.dirty = true;
    this.screen = [];
    g.lineCap = 'round';
    g.font = '10px system-ui, sans-serif';
    for (const it of this.items) {
      if (!it.path) continue;
      const k = it.e.peak.getTime();
      const hi = k === this.current || it === this.hover;
      const col = KIND_COLORS[it.e.kind] || '#fff';
      g.globalAlpha = this.current && !hi ? 0.55 : 1;
      g.beginPath(); path({ type: 'MultiLineString', coordinates: it.path.umbraLimits }); g.strokeStyle = col; g.lineWidth = hi ? 1.2 : 0.6; g.stroke();
      g.beginPath(); path({ type: 'MultiLineString', coordinates: it.path.centre }); g.strokeStyle = col; g.lineWidth = hi ? 3.2 : 1.8; g.stroke();
      // Screen points for hit-testing, and a year label in the middle of the longest segment.
      const pts = it.path.centre.flat().map((p) => this.proj(p));
      this.screen.push({ it, pts });
      const seg = it.path.centre.reduce((a, s) => (s.length > a.length ? s : a), []);
      if (seg.length) {
        const [x, y] = this.proj(seg[Math.floor(seg.length / 2)]);
        g.globalAlpha = hi ? 1 : 0.85;
        g.fillStyle = '#fff';
        g.fillText(String(eraYear(yearOf(k))), x + 4, y - 4);
      }
    }
    g.globalAlpha = 1;
    if (this.loc) {
      const [x, y] = this.proj([this.loc.lon, this.loc.lat]);
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fillStyle = '#ff4fd8'; g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
    }
  }

  hit(ev) {
    const r = this.canvas.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = null, bd = 8;
    for (const s of this.screen || []) {
      for (const [px, py] of s.pts) {
        const d = Math.hypot(px - x, py - y);
        if (d < bd) { bd = d; best = s.it; }
      }
    }
    return { x, y, best };
  }

  onMove(ev) {
    const { x, y, best } = this.hit(ev);
    if (best !== this.hover) { this.hover = best; this.dirty = true; }
    this.canvas.style.cursor = best ? 'pointer' : 'crosshair';
    const tt = this.tooltip;
    if (best) {
      const e = best.e;
      tt.textContent = `${e.kind[0].toUpperCase()}${e.kind.slice(1)} solar eclipse, ${formatDate(e.peak.getTime(), { withTime: true })} · Saros ${e.saros}. Click to watch.`;
    } else if (this.proj) {
      const ll = this.proj.invert([x, y]);
      tt.textContent = ll ? `${Math.abs(ll[1]).toFixed(1)}°${ll[1] >= 0 ? 'N' : 'S'}, ${Math.abs(ll[0]).toFixed(1)}°${ll[0] >= 0 ? 'E' : 'W'} · click to make this your location` : '';
    }
    tt.hidden = false;
    tt.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
  }

  onClick(ev) {
    const { x, y, best } = this.hit(ev);
    if (best) { this.onWatch(best.e); return; }
    const ll = this.proj && this.proj.invert([x, y]);
    if (ll) this.onPlace({ lat: +ll[1].toFixed(3), lon: +ll[0].toFixed(3), name: 'Place picked on the map' });
  }
}
