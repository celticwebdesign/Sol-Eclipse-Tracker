// "Transits" tab: Mercury and Venus crossing the Sun, 1600–2400.
// Same interface as PlanetPage (show, frame, nextEvent, windowsNear, bannerText), so the
// shared time controls work unchanged.
import { allTransits, skyOffset, transitNear, TRANSIT_YEARS } from './transits.js';
import { setupCanvas } from './panels.js';
import { formatDate } from './dates.js';

const $ = (id) => document.getElementById(id);
const COLORS = { Mercury: '#c9b8a6', Venus: '#ffe7a8' };
const SYMBOL = { Mercury: '☿', Venus: '♀' };
const H = 3600e3;

function dur(ms) {
  const m = Math.round(ms / 60e3);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

export class TransitPage {
  constructor() {
    this.onWatch = null;
    this.trackKey = null;
    this.zoom = 1;
    $('tr-sun').addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.min(12, Math.max(1, this.zoom * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
    this.listKey = '';
  }

  show() { allTransits(); this.listKey = ''; }

  nextEvent(ms, dir) {
    const L = allTransits();
    if (dir > 0) return L.find((t) => t.start > ms + 60e3) || null;
    for (let i = L.length - 1; i >= 0; i--) if (L[i].start < ms - 60e3) return L[i];
    return null;
  }

  windowsNear(ms) {
    const prev = this.nextEvent(ms + 60e3 + 1, -1), next = this.nextEvent(ms - 60e3 - 1, 1);
    return [prev, next].filter(Boolean).map((t) => [t.start, t.end]);
  }

  current(ms) { return allTransits().filter((t) => ms >= t.start && ms <= t.end); }

  bannerText(ms) {
    const now = this.current(ms);
    if (!now.length) return null;
    return now.map((t) => `${t.body} is crossing the face of the Sun (${dur(t.end - ms)} to go)`).join(' · ');
  }

  frame(ms, tick = 0) {
    const tr = transitNear(ms);
    this.drawSun(ms, tr);
    if (tick % 10 === 0) { this.renderFacts(ms, tr); this.renderList(ms); }
  }

  /** The Sun's disc with the planet's track across it, true sizes, north up and east left. */
  drawSun(ms, tr) {
    const { g, w, h } = setupCanvas($('tr-sun'));
    if (w < 20) return;
    const now = skyOffset(tr.body, ms);
    const R = (Math.min(w, h) * 0.42) * this.zoom;
    const k = R / now.sunR; // px per degree
    const cx = w / 2, cy = h / 2;
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    // The Sun, with limb darkening.
    const sun = g.createRadialGradient(cx, cy, 0, cx, cy, R);
    sun.addColorStop(0, '#fff6d8'); sun.addColorStop(0.7, '#ffd88a'); sun.addColorStop(0.95, '#ff9f45'); sun.addColorStop(1, '#e0702a');
    g.fillStyle = sun; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    // Track: sampled across the transit (cached per transit).
    const key = tr.peak;
    if (this.trackKey !== key) {
      this.trackKey = key;
      const pad = 0.15 * (tr.end - tr.start);
      this.track = [];
      for (let t = tr.start - pad; t <= tr.end + pad; t += (tr.end - tr.start) / 60) {
        const o = skyOffset(tr.body, t);
        this.track.push({ t, x: o.x, y: o.y });
      }
    }
    g.strokeStyle = 'rgba(255,80,60,0.85)'; g.lineWidth = 1.2; g.setLineDash([4, 4]);
    g.beginPath();
    this.track.forEach((p, i) => (i ? g.lineTo(cx + p.x * k, cy - p.y * k) : g.moveTo(cx + p.x * k, cy - p.y * k)));
    g.stroke(); g.setLineDash([]);
    // Hour ticks along the track.
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = '10px system-ui, sans-serif';
    for (let t = Math.ceil(tr.start / H) * H; t <= tr.end; t += H) {
      const o = skyOffset(tr.body, t);
      const x = cx + o.x * k, y = cy - o.y * k;
      g.fillRect(x - 1, y - 1, 2, 2);
      g.fillText(`${new Date(t).getUTCHours()}h`, x + 3, y + 12);
    }
    // The planet now (only if it is near the Sun's disc).
    if (now.sepDeg < now.sunR * 3) {
      const x = cx + now.x * k, y = cy - now.y * k, r = Math.max(1.5, now.planetR * k);
      g.fillStyle = '#0b0b10'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      if (r < 4) { g.strokeStyle = COLORS[tr.body]; g.lineWidth = 1; g.beginPath(); g.arc(x, y, r + 5, 0, Math.PI * 2); g.stroke(); }
    }
    g.fillStyle = 'rgba(230,236,250,0.85)';
    g.fillText('N ↑   E ←', 8, 14);
    g.fillText(`${tr.body}: ${(now.planetR * 7200).toFixed(0)}″ across · Sun ${(now.sunR * 120).toFixed(1)}′`, 8, h - 10);
    if (now.sepDeg >= now.sunR * 3) {
      g.fillStyle = 'rgba(230,236,250,0.85)';
      g.fillText(`${tr.body} is ${now.sepDeg.toFixed(1)}° from the Sun now; its track for the ${ms < tr.start ? 'next' : 'last'} transit is shown.`, 8, 30);
    }
  }

  renderFacts(ms, tr) {
    const rows = [];
    rows.push(['Shown', `${SYMBOL[tr.body]} ${tr.body}, ${formatDate(tr.peak)}`]);
    rows.push(['Starts', formatDate(tr.start, { withTime: true })]);
    rows.push(['Mid-transit', `${formatDate(tr.peak, { withTime: true })} · ${(tr.sepArcmin).toFixed(1)}′ from the Sun's centre`]);
    rows.push(['Ends', formatDate(tr.end, { withTime: true })]);
    rows.push(['Lasts', dur(tr.end - tr.start)]);
    for (const b of ['Mercury', 'Venus']) {
      const n = allTransits().find((t) => t.body === b && t.end > ms);
      if (n) {
        const days = (n.start - ms) / 86400e3;
        rows.push([`Next ${b}`, `${formatDate(n.peak)}${days > 0 ? ` · in ${days > 730 ? `${Math.round(days / 365.25)} years` : `${Math.round(days)} days`}` : ' · now'}`]);
      }
    }
    $('tr-facts').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  }

  renderList(ms) {
    const L = allTransits();
    const i = Math.max(0, L.findIndex((t) => t.end > ms));
    const key = `${i}`;
    if (key === this.listKey) return;
    this.listKey = key;
    const from = Math.max(0, i - 4), items = L.slice(from, from + 14);
    const ol = $('tr-list');
    ol.replaceChildren(...items.map((t, j) => {
      const li = document.createElement('li');
      if (from + j === i) li.className = 'next';
      li.innerHTML = `<span class="ico" style="color:${COLORS[t.body]}">${SYMBOL[t.body]}</span><div><b>Transit of ${t.body}</b><small>${formatDate(t.peak, { withTime: true })} · ${dur(t.end - t.start)}</small></div>`;
      const b = document.createElement('button');
      b.textContent = 'Watch';
      b.addEventListener('click', () => this.onWatch?.(t));
      if (this.calButton) li.appendChild(this.calButton(t)); else li.appendChild(document.createElement('span'));
      li.appendChild(b);
      return li;
    }));
    $('tr-count').textContent = `${L.length} transits, ${TRANSIT_YEARS[0]}–${TRANSIT_YEARS[1]}`;
  }
}
