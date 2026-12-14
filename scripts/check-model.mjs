// Sanity checks: our own shadow geometry must agree with astronomy-engine's eclipse searches.
import * as Astronomy from 'astronomy-engine';
import { positions, solarGeometry, lunarGeometry, earthAxes, latLonOf, vec, EARTH_RADIUS_KM } from '../src/model.js';
import { eclipsesBetween } from '../src/eclipses.js';

// Range: CHECK_FROM / CHECK_TO years (default the full catalogue the site uses).
const start = new Date(Date.UTC(Number(process.env.CHECK_FROM || 1950), 0, 1));
const end = new Date(Date.UTC(Number(process.env.CHECK_TO || 2101), 0, 1));
const verbose = !!process.env.VERBOSE;
const list = eclipsesBetween(start, end);
let failures = 0;
const fail = (msg) => { failures++; console.log('  FAIL', msg); };

console.log(`Eclipses ${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}: ${list.length}`);
for (const e of list) {
  const { sun, moon } = positions(e.peak);
  if (e.type === 'solar') {
    const g = solarGeometry(sun, moon);
    // Minimum of our miss distance within ±3 h, sampled per minute.
    let best = { miss: Infinity, t: 0 };
    for (let m = -180; m <= 180; m++) {
      const t = new Date(e.peak.getTime() + m * 60000);
      const p = positions(t);
      const mi = solarGeometry(p.sun, p.moon).miss;
      if (mi < best.miss) best = { miss: mi, t: m };
    }
    const diff = Math.abs(g.miss - e.distanceKm);
    if (verbose) console.log(`${e.peak.toISOString().slice(0, 16)} solar ${e.kind.padEnd(9)} lib ${e.distanceKm.toFixed(0).padStart(6)} km  ours ${g.miss.toFixed(0).padStart(6)} km  status=${g.status}  min at ${best.t} min`);
    if (diff > 150) fail(`${e.peak.toISOString()} solar miss differs by ${diff.toFixed(0)} km`);
    if (Math.abs(best.t) > 5) fail(`solar miss minimum ${best.t} min from peak`);
    if (g.status === 'none') fail('solar eclipse not detected by our geometry');
    if (e.lat !== undefined && g.miss < EARTH_RADIUS_KM) {
      // Where the shadow axis hits the surface, vs the library's reported centre.
      const s = g.s - Math.sqrt(EARTH_RADIUS_KM ** 2 - g.miss ** 2);
      const hit = vec.add(moon, vec.scale(g.d, s));
      const ll = latLonOf(hit, earthAxes(e.peak));
      let dLon = Math.abs(((ll.lon - e.lon + 540) % 360) - 180);
      const err = Math.hypot(ll.lat - e.lat, dLon * Math.cos(e.lat * Math.PI / 180));
      if (verbose) console.log(`    centre ours ${ll.lat.toFixed(1)}, ${ll.lon.toFixed(1)}  lib ${e.lat.toFixed(1)}, ${e.lon.toFixed(1)}`);
      // Grazing eclipses (axis near Earth's edge) are sensitive to Earth's flattening, which we ignore.
      const grazing = g.miss > 0.85 * EARTH_RADIUS_KM;
      if (err > (grazing ? 3 : 1)) fail(`${e.peak.toISOString()} shadow centre off by ${err.toFixed(2)}° (ours ${ll.lat.toFixed(1)},${ll.lon.toFixed(1)} lib ${e.lat.toFixed(1)},${e.lon.toFixed(1)})`);
    }
    // Knife-edge hybrids (umbra radius within a few km of zero) can flip with Earth's flattening.
    const marginal = g.rUSurface !== null && Math.abs(g.rUSurface) < 10;
    if (marginal && g.status !== e.kind) console.log(`  note ${e.peak.toISOString().slice(0, 10)} knife-edge: lib ${e.kind}, ours ${g.status} (umbra ${g.rUSurface.toFixed(1)} km)`);
    else if ((e.kind === 'total' || e.kind === 'annular') && g.status !== e.kind) fail(`${e.peak.toISOString()} central: lib ${e.kind}, ours ${g.status}`);
  } else {
    const g = lunarGeometry(sun, moon);
    if (verbose) console.log(`${e.peak.toISOString().slice(0, 16)} lunar ${e.kind.padEnd(9)} ours ${g.status.padEnd(9)} miss ${g.miss.toFixed(0)} km`);
    if (g.status !== e.kind) fail(`${e.peak.toISOString()} lunar kind mismatch: lib ${e.kind}, ours ${g.status}`);
  }
}

// Every full/new moon in the range: our geometry must flag an eclipse only when the library lists one.
const near = (d) => list.some((e) => Math.abs(e.peak - d) < 6 * 3600e3);
for (const [target, fn, label] of [[180, lunarGeometry, 'full'], [0, solarGeometry, 'new']]) {
  let t = Astronomy.MakeTime(start);
  let count = 0;
  for (;;) {
    const ph = Astronomy.SearchMoonPhase(target, t, 40);
    if (!ph || ph.date >= end) break;
    // Check within ±4 h of the syzygy for any contact.
    let hit = false;
    for (let m = -240; m <= 240; m += 10) {
      const p = positions(new Date(ph.date.getTime() + m * 60000));
      if (fn(p.sun, p.moon).status !== 'none') { hit = true; break; }
    }
    if (hit !== near(ph.date)) fail(`${label} moon ${ph.date.toISOString()} ours=${hit} listed=${near(ph.date)}`);
    count++;
    t = ph.AddDays(20);
  }
  console.log(`Checked ${count} ${label} moons against the catalogue.`);
}

console.log(failures ? `\n${failures} failure(s)` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
