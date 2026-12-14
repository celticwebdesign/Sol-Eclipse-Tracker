import { getState, phaseName } from './model.js';
import { eclipsesBetween } from './eclipses.js';
import { loadCatalogue } from './catalogue.js';
import { formatDate, toIsoLike, parseIsoLike, yearOf } from './dates.js';
import { FAMOUS_ECLIPSES } from './famous.js';
import { LocationCard, loadLocation } from './locationui.js';
import { PathsMap } from './pathsmap.js';
import { MoonView } from './moonview.js';
import { TransitPage } from './transitpage.js';
import { makeIcs, downloadIcs, calendarable } from './ics.js';
import { Tour } from './tour.js';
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

// ---------- Time ----------
const params = new URLSearchParams(location.search);
// ?t= is read in the calendar the page shows: Julian before 15 Oct 1582, Gregorian after.
const startParam = params.get('t') ? parseIsoLike(params.get('t')) : NaN;
const sim = {
  ms: Number.isFinite(startParam) ? startParam : Date.now(),
  playing: !Number.isFinite(startParam),
  speed: Number.isFinite(startParam) ? Number($('speed').value) : 1,
  dir: 1,
};

// ---------- Which eclipses to show: 'both' | 'solar' | 'lunar' ----------
const BODIES = ['earth', 'mars', 'jupiter', 'saturn', 'pluto', 'transits'];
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
// A few years around the start time straight away (computed), then the full prebuilt list
// (every eclipse from 2000 BC to AD 3000, with Saros numbers) once it has downloaded.
const startYear = yearOf(sim.ms);
if (startYear > 1700 && startYear < 2300) {
  const t0 = sim.ms - 400 * DAY, t1 = sim.ms + 4 * 365 * DAY;
  setCatalogue(eclipsesBetween(new Date(t0), new Date(t1)));
}
$('cat-status').textContent = 'loading 2000 BC – AD 3000…';
let catalogueDone = false;
loadCatalogue()
  .then((list) => { setCatalogue(list); catalogueDone = true; updateCatStatus(); })
  .catch((err) => { console.error(err); $('cat-status').textContent = 'full list unavailable'; });
function updateCatStatus() {
  if (!catalogueDone) return;
  const what = mode === 'both' ? 'eclipses' : `${mode} eclipses`;
  $('cat-status').textContent = `${shown.length.toLocaleString('en-GB')} ${what}, 2000 BC – AD 3000`;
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
$('show-sats').addEventListener('change', (e) => { overview.sats.showSats = e.target.checked; });
$('show-all-sats').addEventListener('change', (e) => { if (e.target.checked) { $('show-sats').checked = true; overview.sats.showSats = true; } overview.sats.setAllActive(e.target.checked); });
$('show-tel').addEventListener('change', (e) => { overview.sats.showTelescopes = e.target.checked; });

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
const transitPage = new TransitPage();
transitPage.onWatch = (t) => jumpToWindow(t.start, t.end);
/** The page object for the current non-Earth tab (same interface). */
const page = () => (body === 'transits' ? transitPage : planetPage);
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
    page().show(b, sim.ms);
    if (sim.speed > 3600 * 6) setSpeed(3600);
  }
  document.title = b === 'earth' ? 'Sol Eclipse Tracker – 3D solar & lunar eclipse simulator' : b === 'transits' ? 'Transits of Mercury and Venus – Sol Eclipse Tracker' : `${b[0].toUpperCase() + b.slice(1)} – Sol Eclipse Tracker`;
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
  if (body !== 'earth') { const e = page().nextEvent(sim.ms, 1); if (e) jumpToWindow(e.start, e.end); return; }
  const e = shown[nextEclipseIndex(sim.ms + 6 * HOUR)];
  if (e) jumpTo(e);
});
$('btn-prev').addEventListener('click', () => {
  if (body !== 'earth') { const e = page().nextEvent(sim.ms - 60 * 60e3, -1); if (e) jumpToWindow(e.start, e.end); return; }
  const e = shown[nextEclipseIndex(sim.ms - 6 * HOUR) - 1];
  if (e) jumpTo(e);
});
$('when').addEventListener('change', (e) => {
  const ms = parseIsoLike(e.target.value);
  e.target.classList.toggle('bad', !Number.isFinite(ms));
  if (Number.isFinite(ms)) { sim.ms = ms; setPlaying(false); }
});
$('btn-link').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}?t=${toIsoLike(sim.ms)}${body === 'earth' ? (mode === 'both' ? '' : `&show=${mode}`) : `&body=${body}`}`;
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
  el.value = toIsoLike(sim.ms).replace('T', ' ').replace('Z', '');
}

// ---------- Accuracy far from the present ----------
// The Moon theory and ΔT (Earth's slowing spin) drift for ancient and far-future dates.
// Offsets measured against NASA's Five Millennium Canon (see scripts/check-catalogue.mjs).
const ACCURACY = [[-2000, 96, 411], [-500, 32, 145], [1000, 6, 22], [1800, 0.5, 6], [2100, 0.5, 6], [3000, 5, 40]];
function accuracy(ms) {
  const y = yearOf(ms);
  if (y <= ACCURACY[0][0]) return ACCURACY[0];
  for (let i = 1; i < ACCURACY.length; i++) {
    const [y1, m1, k1] = ACCURACY[i], [y0, m0, k0] = ACCURACY[i - 1];
    if (y <= y1) { const f = (y - y0) / (y1 - y0); return [y, m0 + f * (m1 - m0), k0 + f * (k1 - k0)]; }
  }
  return ACCURACY[ACCURACY.length - 1];
}
function accuracyNote(ms) {
  const [, min, km] = accuracy(ms);
  if (min < 2) return '';
  return `Accuracy at this date: times about ±${min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1)} h`}, paths about ±${Math.round(km)} km`;
}

// ---------- Text panels ----------
const fmtUTC = (d) => formatDate(d.getTime(), { withTime: true });
const fmtDate = (d) => formatDate(d.getTime(), { withTime: true, marker: false });
function fmtRel(ms) {
  const a = Math.abs(ms);
  const s = a < HOUR ? `${Math.round(a / 60e3)} min` : a < 2 * DAY ? `${(a / HOUR).toFixed(1)} h` : a < 120 * DAY ? `${Math.round(a / DAY)} days` : `${(a / (365.25 * DAY)).toFixed(1)} years`;
  return ms >= 0 ? `in ${s}` : `${s} ago`;
}
const KIND_LABEL = { total: 'Total', annular: 'Annular', partial: 'Partial', penumbral: 'Penumbral' };

// ---------- Calendar export ----------
const linkAt = (ms, extra = '') => `${location.origin}${location.pathname}?t=${toIsoLike(ms)}${extra}`;
function eclipseEvent(e) {
  const [start, end] = windowOf(e);
  const solar = e.type === 'solar';
  const title = `${KIND_LABEL[e.kind]} ${solar ? 'solar' : 'lunar'} eclipse`;
  const where = solar
    ? (e.lat !== undefined ? `Path centre at greatest eclipse: ${e.lat.toFixed(1)}°, ${e.lon.toFixed(1)}°.` : 'Partial only (seen near the poles).')
    : 'Seen from wherever the Moon is up.';
  return {
    uid: `${e.type}-${e.peak.getTime()}`, start, end, title,
    description: `Greatest eclipse ${fmtDate(e.peak)}. ${where}${e.saros ? ` Saros ${e.saros}.` : ''} Watch it in 3D: ${linkAt(e.peak.getTime(), solar ? '' : '&show=lunar')}`,
    url: linkAt(e.peak.getTime()),
  };
}
function calButton(getEvents, filename, name) {
  const b = document.createElement('button');
  b.className = 'cal';
  b.textContent = '📅';
  b.title = 'Add to calendar (.ics)';
  b.addEventListener('click', () => downloadIcs(makeIcs(getEvents(), { name }), filename));
  return b;
}
$('ics-local').addEventListener('click', () => downloadIcs(makeIcs(locationCard.calendarEvents(linkAt, sim.ms), { name: 'Eclipses from my place' }), 'eclipses-my-place.ics'));
transitPage.calButton = (t) => (calendarable(t.start)
  ? calButton(() => [{
    uid: `transit-${t.body}-${t.peak}`, start: t.start, end: t.end, title: `Transit of ${t.body}`,
    description: `${t.body} crosses the face of the Sun, mid-transit ${formatDate(t.peak, { withTime: true })}. Seen wherever the Sun is up; use a solar filter or projection, never look directly. Watch it: ${linkAt(t.peak, '&body=transits')}`,
    url: linkAt(t.peak, '&body=transits'),
  }], `transit-${t.body.toLowerCase()}-${toIsoLike(t.peak).slice(0, 10)}.ics`, 'Transits')
  : document.createElement('span'));
$('ics-all').addEventListener('click', () => {
  const from = calendarable(sim.ms) ? sim.ms : Date.now();
  const list = shown.filter((e) => e.peak.getTime() >= from && e.peak.getTime() < from + 10 * 365.25 * 86400e3);
  const y = new Date(from).getUTCFullYear();
  downloadIcs(makeIcs(list.map(eclipseEvent), { name: 'Eclipses' }), `eclipses-${y}-${y + 9}.ics`);
});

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
      <small>${fmtDate(e.peak)} · ${e.saros ? `Saros ${e.saros} · ` : ''}<span data-rel="${e.peak.getTime()}"></span> · ${extra}</small></span>`;
    const b = document.createElement('button');
    b.textContent = 'Watch';
    b.addEventListener('click', () => jumpTo(e));
    if (calendarable(e.peak.getTime())) li.appendChild(calButton(() => [eclipseEvent(e)], `eclipse-${toIsoLike(e.peak.getTime()).slice(0, 10)}.ics`, 'Eclipses'));
    else li.appendChild(document.createElement('span'));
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
    ...(accuracyNote(sim.ms) ? [['Accuracy', `<span class="season">${accuracyNote(sim.ms).replace('Accuracy at this date: ', '')}</span>`]] : []),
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

// ---------- Saros family ----------
let sarosKey = '';
function renderSaros() {
  const i = nextEclipseIndex(sim.ms - 6 * HOUR);
  const e = shown[i] || shown[i - 1];
  if (!e || !e.saros) { $('saros-head').textContent = catalogueDone ? '' : 'loading…'; return; }
  const key = `${e.type}${e.saros}|${e.peak.getTime()}`;
  if (key === sarosKey) return;
  sarosKey = key;
  const members = catalogue.filter((x) => x.type === e.type && x.saros === e.saros);
  const first = members[0], last = members[members.length - 1];
  $('saros-head').textContent = `${e.type === 'solar' ? 'Solar' : 'Lunar'} Saros ${e.saros}`;
  $('saros-cells').replaceChildren(...members.map((m) => {
    const b = document.createElement('button');
    b.className = `k-${m.kind} ${m.type}${m === e ? ' sel' : ''}`;
    b.title = `${KIND_LABEL[m.kind]} ${m.type} eclipse, ${formatDate(m.peak.getTime())}`;
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', () => jumpTo(m));
    return b;
  }));
  const n = members.indexOf(e) + 1;
  const trunc = e.sarosTruncated ? ' (the family runs on beyond the years this site covers)' : '';
  $('saros-text').innerHTML = `The ${e.peak > sim.ms ? 'next' : 'latest'} eclipse here, <b>${formatDate(e.peak.getTime())}</b>, is number <b>${n}</b> of ${members.length} in this family${trunc}: from ${formatDate(first.peak.getTime())} to ${formatDate(last.peak.getTime())}. Click any square to watch that eclipse. Numbers near the ends of a family are approximate.`;
}

// ---------- Satellites & telescopes ----------
function renderSats() {
  const L = overview.sats;
  const rows = L.rows(sim.ms);
  const inRange = L.inRange(sim.ms);
  $('sats-head').textContent = L.status || (L.sats.length
    ? (inRange ? `${L.sats.length.toLocaleString('en-GB')} satellites (CelesTrak orbits, updated every few hours)` : `Satellite positions are only known for a few days around today (${formatDate(Date.now())}); telescopes are shown from JPL tables`)
    : '');
  $('sats-list').innerHTML = rows.map((r) => `<li><i class="dot ${r.tel ? 'tel' : r.status}"></i> <b>${r.name}</b><small>${r.text}</small></li>`).join('');
}

// ---------- Your location ----------
const locationCard = new LocationCard({
  getCatalogue: () => catalogue,
  onWatch: (start, end) => { if (body !== 'earth') setBody('earth'); jumpToWindow(start, end); },
  onChange: (loc) => { overview.setLocation(loc); pathsMap.setLocation(loc); },
});

const moonView = new MoonView($('moon-view'), $('moon-view-text'));

// ---------- Eclipse paths map ----------
const pathsMap = new PathsMap($('paths-map'), {
  getCatalogue: () => catalogue,
  onWatch: (e) => { if (mode === 'lunar') setMode('both'); jumpTo(e); },
  onPlace: (loc) => locationCard.set(loc),
  tooltip: $('map-tip'),
});
$('map-span').addEventListener('change', (e) => pathsMap.setSpan(+e.target.value));
overview.setLocation(loadLocation());
pathsMap.setLocation(loadLocation());
function renderMap() {
  const i = nextEclipseIndex(sim.ms, catalogue);
  const cur = [catalogue[i - 1], catalogue[i]].find((e) => e && e.type === 'solar' && Math.abs(e.peak - sim.ms) < 2 * 86400e3);
  pathsMap.frame(sim.ms, cur);
  $('map-head').textContent = pathsMap.label();
}

// ---------- Famous eclipses ----------
function renderFamous() {
  const ol = $('famous-list');
  const items = [...FAMOUS_ECLIPSES].sort((a, b) => parseIsoLike(a.peakApprox) - parseIsoLike(b.peakApprox));
  ol.replaceChildren(...items.map((f) => {
    const ms = parseIsoLike(f.peakApprox);
    const li = document.createElement('li');
    li.innerHTML = `<div class="row"><span class="${f.type === 'solar' ? 'solar-ico' : 'lunar-ico'}">${f.type === 'solar' ? '☀' : '☾'}</span>
      <b>${f.title}</b></div>
      <small>${formatDate(ms)} · ${f.kindClaimed} ${f.type} eclipse · ${f.place.name}${f.place.approx ? ' (approximate)' : ''}</small>
      <details><summary>The story</summary><p>${f.text}</p>${f.caveat ? `<p class="caveat">${f.caveat}</p>` : ''}<p><a href="${f.sourceUrl}" rel="noopener" target="_blank">Source</a></p></details>`;
    const b = document.createElement('button');
    b.textContent = 'Watch';
    b.addEventListener('click', () => {
      // Use our own calculated eclipse nearest the recorded date (times differ a little in antiquity).
      const near = catalogue.filter((x) => x.type === f.type && Math.abs(x.peak - ms) < 2 * DAY)
        .sort((a, b2) => Math.abs(a.peak - ms) - Math.abs(b2.peak - ms))[0];
      if (body !== 'earth') setBody('earth');
      if (mode !== 'both' && mode !== f.type) setMode('both');
      if (near) jumpTo(near); else jumpToWindow(ms - 3 * HOUR, ms + 3 * HOUR);
    });
    li.querySelector('.row').appendChild(b);
    return li;
  }));
}
renderFamous();

// ---------- Guided tour ----------
const tour = new Tour({
  setBody: (b) => { if (body !== b) setBody(b); },
  setMode: (m) => { if (mode !== m) setMode(m); },
  seek: (ms) => seek(ms),
  setSpeed: (v) => setSpeed(v),
  setPlaying: (p) => { sim.dir = 1; setPlaying(p); },
  view: (name) => document.querySelector(`[data-view="${name}"]`)?.click(),
  nextEvent: () => $('btn-next').click(),
});
$('tour-start').addEventListener('click', () => tour.start());
if (params.get('tour') === '1') tour.start();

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
    } else near = page().windowsNear(sim.ms);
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
  $('local').textContent = yearOf(sim.ms) > 1900 ? `Your time: ${new Date(sim.ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : accuracyNote(sim.ms);
  updateWhenInput();
  if (body !== 'earth') {
    page().frame(sim.ms, frame);
    const text = page().bannerText(sim.ms);
    const b = $('banner');
    b.hidden = !text;
    if (text) { b.className = 'banner planet'; b.textContent = body === 'transits' ? `Now: ${text}` : `Now at ${body[0].toUpperCase() + body.slice(1)}: ${text}`; }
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
  if (body === "earth") { renderMap(); moonView.draw(state); }
  if (frame % 10 === 0) {
    renderFacts(state);
    renderList();
    renderSaros();
    renderSats();
    locationCard.frame(sim.ms);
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
