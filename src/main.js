import { getState, phaseName } from './model.js';
import { eclipsesBetween, buildCatalogueAsync } from './eclipses.js';
import { Overview } from './overview.js';
import { ShadowPanel, fmtKm } from './panels.js';
import { MissChart } from './chart.js';
import { Timeline } from './timeline.js';
import { resetBudget } from './samples.js';
import { loadWorld } from './world.js';
import { pathFor } from './path.js';
import { PlanetPage } from './planets/page.js';

const $ = (id) => document.getElementById(id);
const DAY = 86400e3;
const HOUR = 3600e3;
const SLOW_SPEED = 1800; // sim seconds per real second inside an eclipse window
const CATALOGUE_FROM = 1950;
const CATALOGUE_TO = 2101;

// ---------- Time ----------
const params = new URLSearchParams(location.search);
const startParam = params.get('t') ? Date.parse(params.get('t')) : NaN;
const sim = {
  ms: Number.isFinite(startParam) ? startParam : Date.now(),
  playing: !Number.isFinite(startParam),
  speed: Number.isFinite(startParam) ? Number($('speed').value) : 1,
  dir: 1,
};

// ---------- Which eclipses to show: 'both' | 'solar' | 'lunar' ----------
const BODIES = ['earth', 'mars', 'jupiter', 'saturn', 'pluto'];
let body = BODIES.includes(params.get('body')) ? params.get('body') : 'earth';
const MODES = ['both', 'solar', 'lunar'];
let mode = MODES.includes(params.get('show')) ? params.get('show') : 'both';

// ---------- Eclipse catalogue ----------
let catalogue = [];
let shown = []; // catalogue filtered by the current tab
let shownPathKey = null;
let listDirty = true;
let listAnchor = '';
function setCatalogue(list) {
  const seen = new Set();
  catalogue = list.filter((e) => {
    const k = `${e.type}${e.peak.getTime()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => a.peak - b.peak);
  refilter();
}
function refilter() {
  shown = mode === 'both' ? catalogue : catalogue.filter((e) => e.type === mode);
  listDirty = true;
}
const nowYear = new Date(sim.ms).getUTCFullYear();
setCatalogue(eclipsesBetween(new Date(Date.UTC(nowYear - 1, 0, 1)), new Date(Date.UTC(nowYear + 4, 0, 1))));
$('cat-status').textContent = 'loading 1950–2100…';
buildCatalogueAsync(CATALOGUE_FROM, CATALOGUE_TO, (partial) => setCatalogue([...catalogue, ...partial]))
  .then(() => { catalogueDone = true; updateCatStatus(); });
let catalogueDone = false;
function updateCatStatus() {
  if (!catalogueDone) return;
  const what = mode === 'both' ? 'eclipses' : `${mode} eclipses`;
  $('cat-status').textContent = `${shown.length} ${what}, 1950–2100`;
}

/** Time window during which an eclipse is "in progress" somewhere. */
function windowOf(e) {
  if (e.type === 'solar') return [e.peak.getTime() - 3 * HOUR, e.peak.getTime() + 3 * HOUR];
  const half = (e.sdPenumMin || 150) * 60e3;
  return [e.peak.getTime() - half, e.peak.getTime() + half];
}

function nextEclipseIndex(ms, list = shown) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].peak.getTime() <= ms) lo = mid + 1; else hi = mid;
  }
  return lo; // first eclipse with peak > ms
}

// ---------- Views ----------
const overview = new Overview($('three'), $('labels'));
if (import.meta.env.DEV) window.__overview = overview; // for debugging in the browser
const solarPanel = new ShadowPanel($('panel-solar'), $('cap-solar'), 'solar');
const lunarPanel = new ShadowPanel($('panel-lunar'), $('cap-lunar'), 'lunar');
const chart = new MissChart($('chart'), (ms) => seek(ms));
const timeline = new Timeline($('timeline'), (ms) => seek(ms));

loadWorld().then(() => overview.setEarthMap()).catch((err) => console.error('Map data failed to load', err));

document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => overview.view(b.dataset.view)));
$('lock').addEventListener('change', (e) => { overview.lockToSun = e.target.checked; });
$('show-borders').addEventListener('change', (e) => overview.setBorders(e.target.checked));

// ---------- Tabs ----------
const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
function setMode(m, focus = false) {
  mode = m;
  document.body.dataset.mode = m;
  for (const t of tabs) {
    const on = t.dataset.mode === m;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  refilter();
  updateCatStatus();
  chart.mode = m;
  timeline.mode = m;
  overview.setMode(m);
  shownPathKey = undefined; // re-evaluate the eclipse path
  const url = new URL(location.href);
  if (m === 'both') url.searchParams.delete('show'); else url.searchParams.set('show', m);
  history.replaceState(null, '', url);
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => setMode(t.dataset.mode));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const j = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    setMode(tabs[j].dataset.mode, true);
  });
});

// ---------- Worlds (Earth & Moon, Mars, Jupiter, …) ----------
const planetPage = new PlanetPage($('planet-page'));
planetPage.onSeek = (ms) => seek(ms);
planetPage.onWatch = (e) => jumpToWindow(e.start, e.end);
const bodyTabs = [...document.querySelectorAll('.bodies [role="tab"]')];
function setBody(b, focus = false) {
  body = b;
  document.body.dataset.body = b;
  for (const t of bodyTabs) {
    const on = t.dataset.body === b;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  if (b !== 'earth') {
    planetPage.show(b, sim.ms);
    if (sim.speed > 3600 * 6) setSpeed(3600);
  }
  document.title = b === 'earth' ? 'Sol Eclipse Tracker – 3D solar & lunar eclipse simulator' : `${b[0].toUpperCase() + b.slice(1)} – Sol Eclipse Tracker`;
  const url = new URL(location.href);
  if (b === 'earth') url.searchParams.delete('body'); else url.searchParams.set('body', b);
  history.replaceState(null, '', url);
}
bodyTabs.forEach((t, i) => {
  t.addEventListener('click', () => setBody(t.dataset.body));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const j = (i + (e.key === 'ArrowRight' ? 1 : bodyTabs.length - 1)) % bodyTabs.length;
    setBody(bodyTabs[j].dataset.body, true);
  });
});

// ---------- Controls ----------
function seek(ms) { sim.ms = ms; updateWhenInput(true); }

function jumpTo(e) {
  const [start, end] = windowOf(e);
  jumpToWindow(start, end);
}
function jumpToWindow(start, end) {
  const len = end - start;
  sim.ms = start - Math.min(30 * 60e3, len * 0.3);
  sim.dir = 1;
  const cap = len > 40 * 60e3 ? 600 : 60; // a speed from the menu that shows the event for a while
  if (sim.speed > cap) setSpeed(cap);
  setPlaying(true);
  updateWhenInput(true);
}

function setPlaying(p) {
  sim.playing = p;
  $('btn-play').textContent = p ? '⏸' : '▶';
}
function setSpeed(s) {
  sim.speed = s;
  $('speed').value = String(s);
}

$('btn-play').addEventListener('click', () => {
  if (sim.dir < 0 && sim.playing) sim.dir = 1; // reversing → play forwards
  else { sim.dir = 1; setPlaying(!sim.playing); }
});
$('btn-reverse').addEventListener('click', () => { sim.dir = -1; setPlaying(true); });
$('speed').addEventListener('change', (e) => { sim.speed = Number(e.target.value); });
$('btn-now').addEventListener('click', () => { sim.ms = Date.now(); sim.dir = 1; setSpeed(1); setPlaying(true); updateWhenInput(true); });
$('btn-next').addEventListener('click', () => {
  if (body !== 'earth') { const e = planetPage.nextEvent(sim.ms, 1); if (e) jumpToWindow(e.start, e.end); return; }
  const e = shown[nextEclipseIndex(sim.ms + 6 * HOUR)];
  if (e) jumpTo(e);
});
$('btn-prev').addEventListener('click', () => {
  if (body !== 'earth') { const e = planetPage.nextEvent(sim.ms - 60 * 60e3, -1); if (e) jumpToWindow(e.start, e.end); return; }
  const e = shown[nextEclipseIndex(sim.ms - 6 * HOUR) - 1];
  if (e) jumpTo(e);
});
$('when').addEventListener('change', (e) => {
  const ms = Date.parse(e.target.value + 'Z');
  if (Number.isFinite(ms)) { sim.ms = ms; setPlaying(false); }
});
$('btn-link').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}?t=${new Date(sim.ms).toISOString().slice(0, 16)}Z${body === 'earth' ? (mode === 'both' ? '' : `&show=${mode}`) : `&body=${body}`}`;
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); $('btn-link').textContent = 'Copied!'; } catch { $('btn-link').textContent = 'Link in address bar'; }
  setTimeout(() => { $('btn-link').textContent = 'Copy link'; }, 1500);
});
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea, button')) return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!sim.playing); }
  if (e.code === 'ArrowRight') { sim.ms += e.shiftKey ? DAY : HOUR; updateWhenInput(true); }
  if (e.code === 'ArrowLeft') { sim.ms -= e.shiftKey ? DAY : HOUR; updateWhenInput(true); }
});

let lastWhenUpdate = 0;
function updateWhenInput(force = false) {
  const el = $('when');
  if (document.activeElement === el) return;
  const now = performance.now();
  if (!force && now - lastWhenUpdate < 500) return;
  lastWhenUpdate = now;
  el.value = new Date(sim.ms).toISOString().slice(0, 16);
}

// ---------- Text panels ----------
const fmtUTC = (d) => d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
const fmtDate = (d) => d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
function fmtRel(ms) {
  const a = Math.abs(ms);
  const s = a < HOUR ? `${Math.round(a / 60e3)} min` : a < 2 * DAY ? `${(a / HOUR).toFixed(1)} h` : a < 120 * DAY ? `${Math.round(a / DAY)} days` : `${(a / (365.25 * DAY)).toFixed(1)} years`;
  return ms >= 0 ? `in ${s}` : `${s} ago`;
}
const KIND_LABEL = { total: 'Total', annular: 'Annular', partial: 'Partial', penumbral: 'Penumbral' };

function renderList() {
  const idx = nextEclipseIndex(sim.ms);
  const inWindow = [shown[idx - 1], shown[idx]].some((e) => e && sim.ms >= windowOf(e)[0] && sim.ms <= windowOf(e)[1]);
  const key = `${idx}|${inWindow}`;
  if (!listDirty && key === listAnchor) return;
  listDirty = false;
  listAnchor = key;
  const from = Math.max(0, idx - 2);
  const items = shown.slice(from, idx + 14);
  const ol = $('eclipse-list');
  ol.replaceChildren(...items.map((e, i) => {
    const li = document.createElement('li');
    const [ws, we] = windowOf(e);
    if (sim.ms >= ws && sim.ms <= we) li.className = 'current';
    else if (from + i < idx) li.className = 'past';
    const solar = e.type === 'solar';
    const extra = solar
      ? (e.lat !== undefined ? `centre ${e.lat.toFixed(1)}°, ${e.lon.toFixed(1)}°` : 'partial only')
      : (e.sdTotalMin ? `totality ${Math.round(e.sdTotalMin * 2)} min` : e.sdPartialMin ? `partial phase ${Math.round(e.sdPartialMin * 2)} min` : 'penumbral only');
    li.innerHTML = `<span class="ico ${solar ? 'solar-ico' : 'lunar-ico'}">${solar ? '☀' : '☾'}</span>
      <span class="what">${KIND_LABEL[e.kind]} ${solar ? 'solar' : 'lunar'} eclipse
      <small>${fmtDate(e.peak)} UTC · <span data-rel="${e.peak.getTime()}"></span> · ${extra}</small></span>`;
    const b = document.createElement('button');
    b.textContent = 'Watch';
    b.addEventListener('click', () => jumpTo(e));
    li.appendChild(b);
    return li;
  }));
}

function renderFacts(state) {
  const up = state.moonHeightKm >= 0;
  const season = state.sunNodeAngleDeg < 17;
  const next = shown[nextEclipseIndex(sim.ms)];
  const rows = [
    ['Moon phase', `${phaseName(state.phaseDeg)} · ${(state.illum * 100).toFixed(0)}% lit`],
    ['Moon height', `${fmtKm(Math.abs(state.moonHeightKm))} ${up ? 'above' : 'below'} Earth's orbital plane, heading ${state.ascending ? 'up ↑' : 'down ↓'}`],
    ['Moon distance', fmtKm(state.moonDist)],
    ["Moon's orbit tilt", `${state.inclinationDeg.toFixed(2)}°`],
    ['Sun vs node line', `${state.sunNodeAngleDeg.toFixed(1)}° ${season ? '<span class="season">· eclipse season</span>' : '(eclipses need under ~17°)'}`],
    ['Next eclipse', next ? `${KIND_LABEL[next.kind]} ${next.type} · ${fmtRel(next.peak - sim.ms)}` : '…'],
  ];
  $('facts').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

function renderBanner(state) {
  const b = $('banner');
  const s = mode === 'lunar' ? 'none' : state.solar.status;
  const l = mode === 'solar' ? 'none' : state.lunar.status;
  if (s !== 'none') {
    b.hidden = false; b.className = 'banner';
    b.textContent = `☀ ${KIND_LABEL[s]} solar eclipse in progress: the Moon's shadow is falling on Earth.`;
  } else if (l !== 'none') {
    b.hidden = false; b.className = 'banner lunar';
    b.textContent = `☾ ${KIND_LABEL[l]} lunar eclipse in progress: the Moon is inside Earth's shadow.`;
  } else b.hidden = true;
}

// ---------- Eclipse path ----------
const PATH_SHOW_WITHIN = 2 * DAY; // show a solar eclipse's track from 2 days before to 2 days after
function updateEclipsePath() {
  let pick = null;
  if ($('show-path').checked && mode !== 'lunar') {
    const i = nextEclipseIndex(sim.ms, catalogue);
    for (const e of [catalogue[i - 1], catalogue[i], catalogue[i + 1]]) {
      if (e && e.type === 'solar' && Math.abs(e.peak - sim.ms) < PATH_SHOW_WITHIN) { pick = e; break; }
    }
  }
  const key = pick ? pick.peak.getTime() : null;
  if (key === shownPathKey) return;
  shownPathKey = key;
  const ep = pick ? pathFor(pick) : null;
  overview.setEclipsePath(ep);
  solarPanel.eclipsePath = ep;
}
$('show-path').addEventListener('change', updateEclipsePath);

// ---------- Main loop ----------
function advance(realDtMs) {
  if (!sim.playing) return;
  let step = sim.speed * sim.dir * realDtMs;
  const slowSpeed = body === 'earth' ? SLOW_SPEED : 3600; // planet events are frequent: only slow very fast playback
  const slow = $('slow').checked && sim.speed > slowSpeed;
  if (slow && (body !== 'earth' || shown.length)) {
    let near;
    if (body === 'earth') {
      const i = nextEclipseIndex(sim.ms);
      near = [shown[i - 1], shown[i]].filter(Boolean).map(windowOf);
    } else near = planetPage.windowsNear(sim.ms);
    const inside = near.find(([a, b]) => sim.ms >= a && sim.ms <= b);
    if (inside) {
      step = slowSpeed * sim.dir * realDtMs;
    } else {
      const target = sim.ms + step;
      for (const [a, b] of near) {
        if (sim.dir > 0 && sim.ms < a && target >= a) { sim.ms = a; return; }
        if (sim.dir < 0 && sim.ms > b && target <= b) { sim.ms = b; return; }
      }
    }
  }
  sim.ms += step;
}

let last = performance.now();
let frame = 0;
function loop(now) {
  // Schedule the next frame first, so one drawing error can never freeze the page.
  requestAnimationFrame(loop);
  const dt = Math.min(100, now - last);
  last = now;
  advance(dt);
  $('utc').textContent = fmtUTC(new Date(sim.ms));
  $('local').textContent = `Your time: ${new Date(sim.ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
  updateWhenInput();
  if (body !== 'earth') {
    planetPage.frame(sim.ms, frame);
    const text = planetPage.bannerText(sim.ms);
    const b = $('banner');
    b.hidden = !text;
    if (text) { b.className = 'banner planet'; b.textContent = `Now at ${body[0].toUpperCase() + body.slice(1)}: ${text}`; }
    frame++;
    return;
  }
  resetBudget(400);

  updateEclipsePath();
  const state = getState(new Date(sim.ms));
  overview.update(state);
  solarPanel.draw(state);
  lunarPanel.draw(state);
  chart.draw(state, shown);
  timeline.draw(sim.ms, shown);

  renderBanner(state);
  if (frame % 10 === 0) {
    renderFacts(state);
    renderList();
    $('tile-status').textContent = overview.tiles.status ? `Satellite imagery: ${overview.tiles.status === 'loading' ? 'loading…' : overview.tiles.status}` : '';
    document.querySelectorAll('[data-rel]').forEach((el) => { el.textContent = fmtRel(Number(el.dataset.rel) - sim.ms); });
  }
  frame++;
}

setMode(mode);
setBody(body);
setPlaying(sim.playing);
setSpeed(sim.speed);
updateWhenInput(true);
requestAnimationFrame(loop);
