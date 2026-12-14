// One planet tab: 3D scene, two 2D panels, event list, event strip and facts.
// Events are found in chunks around the current time and cached.
import * as Astronomy from 'astronomy-engine';
import { SYSTEMS, loadFittedOrbits, fittedReady } from './systems.js';
import { systemState, findEvents, describeEvent, searchStepMs, seasonInfo, findSeason, shadowTrack } from './engine.js';
import { PlanetScene } from './scene.js';
import { PlanetPanel } from './panels.js';
import { setupCanvas } from '../panels.js';
import { COLORS } from '../overview.js';

const DAY = 86400e3;
const CHUNK = 2 * DAY;
const $ = (id) => document.getElementById(id);
const TYPE_COLOR = { eclipse: COLORS.lunar, transit: COLORS.solar, mutual: '#c08bff' };
const TYPE_ICON = { eclipse: '●', transit: '◐', mutual: '◎' };
const fmt = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const fmtTime = (ms) => new Date(ms).toISOString().slice(11, 16);
const fmtDur = (ms) => (ms < 3600e3 ? `${Math.round(ms / 60e3)} min` : `${Math.floor(ms / 3600e3)} h ${Math.round((ms % 3600e3) / 60e3)} min`);

class EventCache {
  constructor(sys) {
    this.sys = sys;
    this.step = searchStepMs(sys);
    this.chunks = new Map(); // chunk index → events
    this.events = [];
    this.pending = new Set();
  }
  idx(ms) { return Math.floor(ms / CHUNK); }
  has(i) { return this.chunks.has(i); }
  compute(i) {
    if (this.chunks.has(i)) return;
    const ev = findEvents(this.sys, i * CHUNK, (i + 1) * CHUNK, this.step);
    this.chunks.set(i, ev);
    this.rebuild();
  }
  /** Merge events split across chunk boundaries. */
  rebuild() {
    const all = [...this.chunks.keys()].sort((a, b) => a - b).flatMap((k) => this.chunks.get(k));
    const out = [];
    const openByKey = new Map();
    for (const e of all.sort((a, b) => a.start - b.start)) {
      const key = `${e.type}|${e.moon}|${e.by || ''}`;
      const prev = openByKey.get(key);
      if (prev && prev.clipped && e.clipped && Math.abs(prev.end - e.start) < 1000) {
        prev.end = e.end;
        if (e.metric < prev.metric) { prev.metric = e.metric; prev.peak = e.peak; prev.depth = e.depth || prev.depth; }
        prev.clipped = e.end % CHUNK === 0;
        continue;
      }
      const copy = { ...e, clipped: e.clipped && e.end % CHUNK === 0 };
      out.push(copy);
      openByKey.set(key, copy);
    }
    this.events = out;
  }
  /** Ensure chunks around ms are ready, computing at most `budget` ms of work now. */
  warm(ms, before = 3, after = 12, budgetMs = 12) {
    const t0 = performance.now();
    const c = this.idx(ms);
    const order = [c];
    for (let k = 1; k <= after; k++) { order.push(c + k); if (k <= before) order.push(c - k); }
    for (const i of order) {
      if (this.has(i)) continue;
      if (performance.now() - t0 > budgetMs) return false;
      this.compute(i);
    }
    return true;
  }
}

export class PlanetPage {
  constructor(root) {
    this.root = root;
    this.scene = new PlanetScene($('p-three'), $('p-labels'));
    this.sunPanel = new PlanetPanel($('p-panel-sun'), $('p-cap-sun'), 'sun');
    this.earthPanel = new PlanetPanel($('p-panel-earth'), $('p-cap-earth'), 'earth');
    this.caches = {};
    this.sys = null;
    this.stripSpan = 4 * DAY;
    this.listKey = '';
    this.orbitCache = new Map();
    root.querySelectorAll('[data-pview]').forEach((b) => b.addEventListener('click', () => this.scene.view(b.dataset.pview)));
    const strip = $('p-strip');
    strip.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.stripSpan = Math.min(60 * DAY, Math.max(0.25 * DAY, this.stripSpan * Math.exp(e.deltaY * 0.0015)));
    }, { passive: false });
    strip.addEventListener('click', (e) => {
      const r = strip.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      this.onSeek?.(this.lastMs + (x - 0.5) * this.stripSpan);
    });
  }

  async show(id, ms) {
    const sys = SYSTEMS[id];
    this.sys = sys;
    this.root.dataset.planet = id;
    $('p-title').textContent = `${sys.name} and its moons`;
    $('p-intro').textContent = sys.intro;
    this.listKey = '';
    this.ready = false;
    if (sys.source === 'fitted' && !fittedReady()) {
      $('p-loading').hidden = false;
      $('p-loading').textContent = 'Loading moon orbits…';
      const mod = await loadFittedOrbits().catch(() => null);
      if (this.sys !== sys) return;
      if (!mod) { $('p-loading').textContent = `Moon orbits for ${sys.name} aren't available in this build yet.`; return; }
    }
    $('p-loading').hidden = true;
    this.scene.setSystem(sys);
    this.caches[id] ||= new EventCache(sys);
    this.cache = this.caches[id];
    this.orbitCache.clear();
    this.ready = true;
    this.frame(ms);
  }

  /** Points around one full orbit of moon i, centred on time ms. */
  sampleOrbit(i, ms) {
    const sys = this.sys;
    const a = systemState(sys, new Date(ms)), b = systemState(sys, new Date(ms + 60e3));
    if (!a || !b) return null;
    const p = a.moons[i].pos, q = b.moons[i].pos;
    const r = Math.hypot(p.x, p.y, p.z), v = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 60;
    const period = (2 * Math.PI * r / v) * 1000;
    const pts = [];
    for (let k = 0; k <= 160; k++) {
      const s = systemState(sys, new Date(ms + (k / 160 - 0.5) * period));
      if (s) pts.push(s.moons[i].pos);
    }
    return pts;
  }

  // --- navigation hooks used by main.js ---
  eventsNear(ms) {
    if (!this.cache) return [];
    this.cache.warm(ms, 1, 1, 1000);
    return this.cache.events;
  }
  nextEvent(ms, dir) {
    if (!this.ready) return null;
    const c = this.cache;
    // Look up to 60 days in the chosen direction, then fall back to the next eclipse season.
    for (let k = 0; k <= 30; k++) {
      const i = c.idx(ms) + dir * k;
      c.compute(i);
      const cand = c.events.filter((e) => (dir > 0 ? e.start > ms + 60e3 : e.start < ms - 60e3));
      if (cand.length) return dir > 0 ? cand[0] : cand[cand.length - 1];
    }
    let t = findSeason(this.sys, ms + dir * 60 * DAY, dir, 160);
    // Fitted orbits are only valid 1950–2100.
    if (t !== null && this.sys.source === 'fitted' && (t < Date.UTC(1950, 0, 1) || t > Date.UTC(2100, 0, 1))) t = null;
    if (t === null) return null;
    for (let k = 0; k <= 30; k++) {
      const i = c.idx(t) + dir * k;
      c.compute(i);
      const cand = c.events.filter((e) => (dir > 0 ? e.start > ms : e.start < ms));
      if (cand.length) return dir > 0 ? cand[0] : cand[cand.length - 1];
    }
    return null;
  }
  windowsNear(ms) {
    if (!this.cache) return [];
    return this.cache.events.filter((e) => e.end > ms - DAY && e.start < ms + DAY).map((e) => [e.start, e.end]);
  }

  frame(ms, tick = 0) {
    if (!this.ready) return;
    this.lastMs = ms;
    const sys = this.sys;
    const st = systemState(sys, new Date(ms));
    if (!st) return;
    this.cache.warm(ms);
    this.scene.update(st, ms, (i, t) => this.sampleOrbit(i, t));
    const tracks = this.tracksNear(ms);
    this.scene.render();
    const half = { mars: 3, jupiter: 2.2, saturn: 2.6, pluto: 2.4 }[sys.id];
    const statusSun = this.sunPanel.draw(sys, st, half, tracks);
    const wide = { mars: 4, jupiter: 3, saturn: 3.2, pluto: 4 }[sys.id];
    this.earthPanel.draw(sys, st, wide, tracks);
    this.drawStrip(ms);
    this.state = st;
    this.status = statusSun;
    if (tick % 10 === 0) {
      this.renderFacts(st, ms);
      this.renderList(ms);
      this.renderCaptions(st, statusSun, ms);
    }
  }

  /**
   * Shadow tracks to draw: every moon-shadow crossing that is under way, or ended / starts within
   * a few hours (like the eclipse path on Earth, shown around the event).
   */
  tracksNear(ms) {
    if (!this.trackCache || this.trackCache.sys !== this.sys) this.trackCache = { sys: this.sys, map: new Map() };
    const AROUND = 4 * 3600e3;
    const evs = this.cache.events.filter((e) => e.type === 'transit' && e.start - AROUND < ms && e.end + AROUND > ms);
    const out = evs.map((e) => {
      const key = `${e.moon}|${e.start}`;
      let pts = this.trackCache.map.get(key);
      if (!pts) {
        pts = shadowTrack(this.sys, e.moon, e.start, e.end, 120);
        this.trackCache.map.set(key, pts);
      }
      return { pts, active: e.start <= ms && e.end >= ms, moon: e.moon };
    });
    const sig = out.map((t) => `${t.moon}${t.pts.length}${t.active}`).join(',') + this.sys.id;
    if (sig !== this.trackSig) { this.trackSig = sig; this.scene.setTracks(out); }
    if (this.trackCache.map.size > 200) this.trackCache.map.clear();
    return out;
  }

  current(ms) {
    return this.cache ? this.cache.events.filter((e) => e.start <= ms && e.end >= ms) : [];
  }

  bannerText(ms) {
    const now = this.current(ms);
    if (!now.length) return null;
    return now.map((e) => describeEvent(this.sys, e)).join(' · ');
  }

  renderCaptions(st, status, ms) {
    const eclipsed = status.filter((s) => s.eclipse === 'total' || s.eclipse === 'partial').map((s) => s.name);
    const shadows = status.filter((s) => s.transit).map((s) => s.name);
    const parts = [];
    if (shadows.length) parts.push(`<b style="color:${COLORS.solar}">${shadows.join(', ')}</b> ${shadows.length > 1 ? 'are' : 'is'} in front of ${this.sys.name}: ${shadows.length > 1 ? 'their shadows fall' : 'its shadow falls'} on the clouds.`);
    if (eclipsed.length) parts.push(`<b style="color:${COLORS.lunar}">${eclipsed.join(', ')}</b> ${eclipsed.length > 1 ? 'are' : 'is'} behind ${this.sys.name}, in its shadow.`);
    if (!parts.length) parts.push('No moon is lined up with the disc: every shadow misses.');
    $('p-cap-sun').innerHTML = parts.join(' ');
    const lt = st.lightTimeSec * 1000;
    $('p-cap-earth').innerHTML = `What a telescope on Earth sees at <b>${fmtTime(ms + lt)} UTC</b>: light takes ${fmtDur(lt)} to get here. Scroll to zoom, double-click to reset.`;
  }

  renderFacts(st, ms) {
    const t = Astronomy.MakeTime(new Date(ms));
    const elong = Astronomy.Elongation(this.sys.body, t).elongation;
    const st2 = systemState(this.sys, new Date(ms + 600e3));
    const seasons = st2 ? seasonInfo(this.sys, st, st2) : [];
    const open = seasons.filter((s) => s.open).map((s) => s.name);
    const subSolar = Math.asin(-((st.north.x * -st.sun.x + st.north.y * -st.sun.y + st.north.z * -st.sun.z) / st.sunDist)) * 180 / Math.PI;
    const next = this.cache.events.find((e) => e.start > ms);
    const rows = [
      ['Distance from the Sun', `${(st.sunDist / Astronomy.KM_PER_AU).toFixed(2)} AU (${Math.round(st.sunDist / 1e6).toLocaleString('en-GB')} million km)`],
      ['Sun above equator', `${subSolar.toFixed(1)}° ${Math.abs(subSolar) < 4 ? '<span class="season">· near equinox</span>' : ''}`],
      ['Shadow season', open.length ? `<span class="season">open</span> for ${open.join(', ')}` : 'closed: every moon\'s shadow passes above or below'],
      ['Light time to Earth', fmtDur(st.lightTimeSec * 1000)],
      ['Seen from Earth', elong < 12 ? `${elong.toFixed(0)}° from the Sun: lost in the glare` : `${elong.toFixed(0)}° from the Sun`],
      ['Next event', next ? `${describeEvent(this.sys, next)}, ${fmt(next.start)} UTC` : 'searching…'],
      ['Accuracy', this.sys.source === 'fitted'
        ? (ms < Date.UTC(1950, 0, 1) || ms > Date.UTC(2100, 0, 1)
          ? '<span class="warn">Outside 1950–2100, the range the moon orbits were fitted to: positions are extrapolated and event times may be hours out</span>'
          : 'Moon orbits fitted to JPL Horizons; times within a few minutes')
        : 'Moon positions: Astronomy Engine (E2x3 theory); times within about a minute'],
    ];
    $('p-facts').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  }

  renderList(ms) {
    const ev = this.cache.events;
    let i = ev.findIndex((e) => e.end >= ms);
    if (i < 0) i = ev.length;
    const key = `${this.sys.id}|${i}|${ev.length}|${ev[i] && ev[i].start <= ms}`;
    if (key === this.listKey) return;
    this.listKey = key;
    const items = ev.slice(Math.max(0, i - 2), i + 16);
    const ol = $('p-list');
    const lt = (this.state?.lightTimeSec || 0) * 1000;
    ol.replaceChildren(...items.map((e) => {
      const li = document.createElement('li');
      if (e.start <= ms && e.end >= ms) li.className = 'current';
      else if (e.end < ms) li.className = 'past';
      li.innerHTML = `<span class="ico" style="color:${TYPE_COLOR[e.type]}">${TYPE_ICON[e.type]}</span>
        <span class="what">${describeEvent(this.sys, e)}
        <small>${fmt(e.start)}–${fmtTime(e.end)} UTC at ${this.sys.name} · ${fmtDur(e.end - e.start)} · seen from Earth ${fmtTime(e.start + lt)}</small></span>`;
      const b = document.createElement('button');
      b.textContent = 'Watch';
      b.addEventListener('click', () => this.onWatch?.(e));
      li.appendChild(b);
      return li;
    }));
    if (!items.length) ol.innerHTML = '<li class="past"><span class="what">No shadow events in the next few weeks. Use “Next event” to jump to the next eclipse season.</span></li>';
  }

  drawStrip(ms) {
    const c = setupCanvas($('p-strip'));
    const { g, w, h } = c;
    if (w < 20) return;
    g.clearRect(0, 0, w, h);
    const moons = this.sys.moons;
    const top = 6, rowH = Math.max(12, Math.min(22, (h - 24) / moons.length));
    const x = (t) => ((t - ms) / this.stripSpan + 0.5) * w;
    g.font = '11px system-ui, sans-serif';
    moons.forEach((m, r) => {
      const y = top + r * rowH;
      g.fillStyle = r % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
      g.fillRect(0, y, w, rowH);
      g.fillStyle = 'rgba(220,226,240,0.75)';
      g.fillText(m.name, 4, y + rowH * 0.7);
    });
    for (const e of this.cache.events) {
      if (e.end < ms - this.stripSpan || e.start > ms + this.stripSpan) continue;
      const r = moons.findIndex((m) => m.name === e.moon);
      const y = top + r * rowH;
      const x0 = x(e.start), x1 = Math.max(x(e.end), x0 + 2);
      g.fillStyle = TYPE_COLOR[e.type];
      g.globalAlpha = e.type === 'mutual' ? 0.9 : 0.75;
      const inset = e.type === 'transit' ? rowH * 0.55 : e.type === 'mutual' ? rowH * 0.35 : rowH * 0.15;
      g.fillRect(x0, y + inset, x1 - x0, rowH * 0.3);
      g.globalAlpha = 1;
    }
    // Day ticks.
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.fillStyle = 'rgba(220,226,240,0.6)';
    const stepDays = this.stripSpan > 20 * DAY ? 7 : this.stripSpan > 6 * DAY ? 2 : 1;
    const startDay = Math.floor((ms - this.stripSpan / 2) / DAY);
    for (let d = startDay; d * DAY < ms + this.stripSpan / 2; d++) {
      if (d % stepDays) continue;
      const xx = x(d * DAY);
      g.beginPath(); g.moveTo(xx, top); g.lineTo(xx, h - 14); g.stroke();
      g.fillText(new Date(d * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), xx + 3, h - 3);
    }
    g.strokeStyle = '#ffffff';
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
  }
}
