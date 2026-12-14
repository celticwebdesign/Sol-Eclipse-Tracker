// "Your location" card: pick a place (browser location, typed, or a click on the paths map),
// see the next eclipses visible there with local times, and the Sun and Moon in that sky.
// The place is kept in this browser only (localStorage), never in share links.
import { localSolarEclipses, localLunarEclipses, skyView, obscuration } from './location.js';
import { setupCanvas } from './panels.js';
import { formatDate } from './dates.js';

const KEY = 'sol-eclipse-location';
const $ = (id) => document.getElementById(id);
const KIND = { total: 'Total', annular: 'Annular', partial: 'Partial', penumbral: 'Penumbral' };

/** "Total solar eclipse (100% of the Sun covered)", honest about what is above the horizon. */
function solarTitle(e) {
  const v = e.visible;
  const kind = v.when === 'whole' || v.totality ? KIND[e.kind] : 'Partial';
  return `${kind} solar eclipse (${Math.round(v.obscuration * 100)}% of the Sun covered${v.when === 'whole' ? '' : ` at ${v.when === 'sunrise' ? 'sunrise' : v.when === 'sunset' ? 'sunset' : 'most'}`})`;
}
function solarDetail(e) {
  const v = e.visible;
  const t = (ms) => formatDate(ms, { withTime: true });
  if (v.when === 'whole') {
    const tot = e.totalBegin ? ` · ${e.kind === 'annular' ? 'ring of fire' : 'totality'} ${Math.round((e.totalEnd.ms - e.totalBegin.ms) / 1000)} s` : '';
    return `Starts ${t(e.partialBegin.ms)} · greatest ${t(e.peak.ms)} (Sun ${Math.round(e.peak.alt)}° up)${tot}`;
  }
  if (v.when === 'sunrise') return `The Sun rises already eclipsed, ${t(v.from)}; the eclipse ends ${t(e.partialEnd.ms)}`;
  if (v.when === 'sunset') return `Starts ${t(e.partialBegin.ms)}; the Sun sets still eclipsed, ${t(v.to)}`;
  return `Seen low in the sky ${t(v.from)} to ${t(v.to)}; the middle of the eclipse is below the horizon`;
}

export function loadLocation() {
  try { const l = JSON.parse(localStorage.getItem(KEY)); return l && Number.isFinite(l.lat) && Number.isFinite(l.lon) ? l : null; } catch { return null; }
}

export class LocationCard {
  constructor({ getCatalogue, onWatch, onChange }) {
    this.getCatalogue = getCatalogue;
    this.onWatch = onWatch;
    this.onChange = onChange;
    this.loc = loadLocation();
    this.key = '';
    this.zoom = 1;
    $('loc-gps').addEventListener('click', () => {
      if (!navigator.geolocation) { $('loc-msg').textContent = 'This browser cannot share its location.'; return; }
      $('loc-msg').textContent = 'Asking your browser…';
      navigator.geolocation.getCurrentPosition(
        (p) => this.set({ lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), name: 'Your location' }),
        (e) => { $('loc-msg').textContent = `Location not available (${e.message}). Type it in or click the paths map instead.`; },
        { maximumAge: 3600e3, timeout: 15000 },
      );
    });
    $('loc-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const lat = parseFloat($('loc-lat').value), lon = parseFloat($('loc-lon').value);
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) { $('loc-msg').textContent = 'Latitude −90 to 90, longitude −180 to 180 (east positive).'; return; }
      this.set({ lat, lon, name: 'Chosen place' });
    });
    $('loc-clear').addEventListener('click', () => this.set(null));
    $('sky').addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.min(20, Math.max(0.2, this.zoom * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
    this.render();
  }

  set(loc) {
    this.loc = loc;
    this.solar = this.lunar = null;
    if (loc) localStorage.setItem(KEY, JSON.stringify(loc)); else localStorage.removeItem(KEY);
    $('loc-msg').textContent = '';
    this.key = '';
    this.onChange?.(loc);
    this.render();
  }

  render() {
    const has = !!this.loc;
    $('loc-body').hidden = !has;
    $('loc-clear').hidden = !has;
    if (has) { $('loc-lat').value = this.loc.lat; $('loc-lon').value = this.loc.lon; }
    $('loc-where').textContent = has ? `${this.loc.name || 'Chosen place'}: ${Math.abs(this.loc.lat).toFixed(2)}°${this.loc.lat >= 0 ? 'N' : 'S'}, ${Math.abs(this.loc.lon).toFixed(2)}°${this.loc.lon >= 0 ? 'E' : 'W'}` : 'No place chosen yet.';
  }

  /** Called every few frames. Recomputes the event lists only when the place or the day changes. */
  frame(ms) {
    if (!this.loc) return;
    const key = `${this.loc.lat},${this.loc.lon}|${Math.floor(ms / 86400e3)}|${this.getCatalogue().length}`;
    if (key !== this.key) {
      this.key = key;
      this.solar = localSolarEclipses(this.loc, ms - 86400e3, 3);
      this.lunar = localLunarEclipses(this.loc, this.getCatalogue(), ms - 86400e3, 3);
      this.renderEvents(ms);
    }
    this.drawSky(ms);
  }

  renderEvents() {
    const when = (t) => formatDate(t, { withTime: true });
    const li = (html, watchMs, watchEnd) => {
      const el = document.createElement('li');
      const d = document.createElement('div');
      d.innerHTML = html;
      el.appendChild(d);
      const b = document.createElement('button');
      b.textContent = 'Watch';
      b.addEventListener('click', () => this.onWatch(watchMs, watchEnd));
      el.appendChild(b);
      return el;
    };
    const items = [];
    for (const e of this.solar) {
      if (!e.visible.from) continue;
      items.push([e.peak.ms, li(`<span class="solar-ico">☀</span> <b>${solarTitle(e)}</b>
        <small>${solarDetail(e)}</small>`, e.partialBegin.ms, e.partialEnd.ms)]);
    }
    for (const { e, moonAltAtPeak, upFrac } of this.lunar) {
      const p = e.peak.getTime();
      const sd = (e.sdPartialMin || e.sdPenumMin) * 60e3;
      items.push([p, li(`<span class="lunar-ico">☾</span> <b>${KIND[e.kind]} lunar eclipse</b>${upFrac < 1 ? ' (Moon up for part of it)' : ''}
        <small>Greatest ${when(p)} · Moon ${Math.round(moonAltAtPeak)}° up${e.sdTotalMin ? ` · totality ${Math.round(e.sdTotalMin * 2)} min` : ''}</small>`, p - sd, p + sd)]);
    }
    items.sort((a, b) => a[0] - b[0]);
    $('loc-list').replaceChildren(...items.map((x) => x[1]));
  }

  /** Calendar events for the eclipses listed, with this place's times. */
  calendarEvents(linkAt, ms) {
    if (!this.loc) return [];
    if (!this.solar) {
      this.solar = localSolarEclipses(this.loc, ms - 86400e3, 3);
      this.lunar = localLunarEclipses(this.loc, this.getCatalogue(), ms - 86400e3, 3);
    }
    const where = `${this.loc.lat.toFixed(2)}, ${this.loc.lon.toFixed(2)}`;
    const idPlace = `${this.loc.lat.toFixed(2)}_${this.loc.lon.toFixed(2)}`;
    const ev = [];
    for (const e of this.solar || []) {
      if (!e.visible.from) continue;
      ev.push({
        uid: `local-solar-${e.peak.ms}-${idPlace}`, start: e.visible.from, end: e.visible.to,
        title: solarTitle(e),
        description: `${solarDetail(e)}. Never look at the Sun without proper eclipse glasses. Watch it in 3D: ${linkAt(e.peak.ms)}`,
        location: where,
      });
    }
    for (const { e, moonAltAtPeak } of this.lunar || []) {
      const p = e.peak.getTime(), sd = (e.sdPenumMin || 150) * 60e3;
      ev.push({
        uid: `local-lunar-${p}-${idPlace}`, start: p - sd, end: p + sd,
        title: `${KIND[e.kind]} lunar eclipse`,
        description: `Greatest ${formatDate(p, { withTime: true })}, Moon ${Math.round(moonAltAtPeak)}° up here.${e.sdTotalMin ? ` Totality ${Math.round(e.sdTotalMin * 2)} min.` : ''} Watch it in 3D: ${linkAt(p, '&show=lunar')}`,
        location: where,
      });
    }
    return ev.sort((a, b) => a.start - b.start);
  }

  /** The Sun and Moon as seen from the chosen place, true angular sizes, horizon drawn when near. */
  drawSky(ms) {
    const c = setupCanvas($('sky'));
    const { g, w, h } = c;
    if (w < 20) return;
    const sv = skyView(this.loc, ms);
    const field = Math.max(1.4, Math.min(20, sv.sepDeg * 2.4 + 0.8)) / this.zoom; // degrees across
    const px = w / field;
    const cx = w / 2, cy = h / 2;
    const sunUp = sv.sun.alt > -sv.sun.radiusDeg;
    const obsc = obscuration(sv.sun.radiusDeg, sv.moon.radiusDeg, sv.sepDeg);
    // Sky brightness drops as the Sun is covered (and at night).
    const day = sunUp ? Math.max(0.03, 1 - obsc ** 3) * Math.min(1, (sv.sun.alt + 6) / 12) : 0;
    g.fillStyle = `rgb(${Math.round(10 + 60 * day)}, ${Math.round(14 + 110 * day)}, ${Math.round(28 + 170 * day)})`;
    g.fillRect(0, 0, w, h);
    // Horizon.
    const yHor = cy + sv.sun.alt * px;
    if (yHor < h) { g.fillStyle = '#1b2414'; g.fillRect(0, Math.max(0, yHor), w, h); }
    // Corona when the Sun is (nearly) fully covered.
    if (obsc > 0.985 && sv.moon.radiusDeg >= sv.sun.radiusDeg) {
      const grad = g.createRadialGradient(cx, cy, sv.sun.radiusDeg * px, cx, cy, sv.sun.radiusDeg * px * 3.2);
      grad.addColorStop(0, 'rgba(255,255,240,0.85)');
      grad.addColorStop(1, 'rgba(255,255,240,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cy, sv.sun.radiusDeg * px * 3.2, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#fff3c4';
    g.beginPath(); g.arc(cx, cy, sv.sun.radiusDeg * px, 0, Math.PI * 2); g.fill();
    // The Moon (new moon: its dark side faces us).
    g.fillStyle = obsc > 0 ? '#0a0c12' : 'rgba(180,186,200,0.25)';
    g.beginPath(); g.arc(cx + sv.dx * px, cy - sv.dy * px, sv.moon.radiusDeg * px, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(230,236,250,0.9)';
    g.font = '11px system-ui, sans-serif';
    g.fillText(`Sun ${sv.sun.alt.toFixed(0)}° up · Moon ${sv.moon.alt.toFixed(0)}° up`, 8, 16);
    g.fillText(obsc > 0 ? `${(obsc * 100).toFixed(obsc > 0.99 ? 1 : 0)}% of the Sun covered` : `Moon ${sv.sepDeg.toFixed(sv.sepDeg < 10 ? 1 : 0)}° from the Sun`, 8, 30);
    if (!sunUp) g.fillText('The Sun is below the horizon here', 8, h - 10);
  }
}
