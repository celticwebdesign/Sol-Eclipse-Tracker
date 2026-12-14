// Live sanity checks for src/satellites.js: fetches CelesTrak's `stations` and `geo` groups
// (at most once per 2 h: copies are kept in the OS temp dir, shared with the dev server),
// then propagates the ISS and a geostationary satellite over the next 24 h.
//   npm run check:satellites        (CHECK_DATE=2026-03-20T00:00Z to start elsewhere)
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Astronomy from 'astronomy-engine';
import { propagate } from 'satellite.js';
import { upstreamUrl, CACHE_SECONDS } from '../netlify/functions/tle.mjs';
import { makeSats, satPosition, shadowStatus, nextShadowCrossings, elementAgeDays, FEATURED } from '../src/satellites.js';
import { positions, vec, EARTH_RADIUS_KM, earthAxes } from '../src/model.js';

const CACHE_DIR = join(tmpdir(), 'eclipse-tracker-celestrak');
let failures = 0;
const check = (ok, msg) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures++; };
const fmt = (d) => d.toISOString().slice(0, 19).replace('T', ' ') + 'Z';

async function loadGroup(group) {
  const file = join(CACHE_DIR, `${group}.json`);
  const st = await stat(file).catch(() => null);
  if (st && Date.now() - st.mtimeMs < CACHE_SECONDS * 1000) {
    console.log(`${group}: cached copy from ${fmt(new Date(st.mtimeMs))}`);
    return JSON.parse(await readFile(file, 'utf8'));
  }
  // One request, no retries (CelesTrak counts errors and blocks repeat downloads).
  const res = await fetch(upstreamUrl(group), { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (res.status !== 200) throw new Error(`CelesTrak ${group}: HTTP ${res.status}. Not retrying; check by hand later.`);
  const body = await res.text();
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, body);
  console.log(`${group}: downloaded ${(body.length / 1024).toFixed(0)} kB from celestrak.org`);
  return JSON.parse(body);
}

const start = process.env.CHECK_DATE ? new Date(process.env.CHECK_DATE) : new Date();
const HOURS = 24;

/** Sample a satellite every `stepSec` over the window. */
function sample(sat, stepSec) {
  const rows = [];
  for (let t = 0; t <= HOURS * 3600; t += stepSec) {
    const d = new Date(start.getTime() + t * 1000);
    const p = satPosition(sat, d);
    if (!p) throw new Error(`${sat.name}: propagation failed at ${fmt(d)}`);
    rows.push({ d, p, status: shadowStatus(p, positions(d).sun) });
  }
  return rows;
}

/** Sun's angle above the orbit plane (beta) and the circular-orbit eclipse fraction it implies. */
function betaAndExpectedFraction(sat, d) {
  const p1 = satPosition(sat, d), p2 = satPosition(sat, new Date(d.getTime() + 10000));
  const h = vec.norm(vec.cross(p1, vec.sub(p2, p1)));
  const beta = Math.asin(vec.dot(vec.norm(positions(d).sun), h));
  const r = vec.len(p1);
  const betaStar = Math.asin(EARTH_RADIUS_KM / r);
  const alt = r - EARTH_RADIUS_KM;
  const f = Math.abs(beta) >= betaStar ? 0
    : Math.acos(Math.sqrt(alt * alt + 2 * EARTH_RADIUS_KM * alt) / (r * Math.cos(beta))) / Math.PI;
  return { betaDeg: beta * 180 / Math.PI, expected: f };
}

/** Same position via a different route: treat TEME as true-of-date (skips the equation of equinoxes). */
function temeAsTodKm(sat, d) {
  const p = propagate(sat.satrec, d).position;
  const t = Astronomy.MakeTime(d);
  const j = Astronomy.RotateVector(Astronomy.Rotation_EQD_EQJ(t), new Astronomy.Vector(p.x, p.y, p.z, t));
  return Astronomy.RotateVector(Astronomy.Rotation_EQJ_ECL(), j);
}

function report(sat, stepSec) {
  console.log(`\n${sat.name} (NORAD ${sat.norad}), elements epoch ${fmt(sat.epoch)}, age ${elementAgeDays(sat, start).toFixed(2)} d`);
  const rows = sample(sat, stepSec);
  const alts = rows.map((r) => r.p.altitudeKm);
  const counts = { sunlit: 0, penumbra: 0, umbra: 0 };
  for (const r of rows) counts[r.status]++;
  const crossings = nextShadowCrossings(sat, start, HOURS);
  const umbraEntries = crossings.filter((e) => e.zone === 'umbra' && e.kind === 'enter');
  const { betaDeg, expected } = betaAndExpectedFraction(sat, start);
  const frac = (counts.umbra + counts.penumbra / 2) / rows.length;
  console.log(`  altitude ${Math.min(...alts).toFixed(0)}–${Math.max(...alts).toFixed(0)} km, period ${sat.periodMin.toFixed(2)} min`);
  console.log(`  samples: sunlit ${counts.sunlit}, penumbra ${counts.penumbra}, umbra ${counts.umbra} (every ${stepSec} s)`);
  console.log(`  time in shadow ${(frac * 100).toFixed(1)}%; beta ${betaDeg.toFixed(1)}° → circular-orbit estimate ${(expected * 100).toFixed(1)}%`);
  console.log(`  ${umbraEntries.length} umbra entries, ${crossings.length} boundary crossings in ${HOURS} h`);
  for (const e of crossings.slice(0, 8)) console.log(`    ${fmt(e.time)}  ${e.kind} ${e.zone}`);
  // Frame cross-check.
  const ours = satPosition(sat, start);
  const alt = temeAsTodKm(sat, start);
  const diff = Math.hypot(ours.x - alt.x, ours.y - alt.y, ours.z - alt.z);
  console.log(`  frame check: TEME-as-true-of-date route differs by ${diff.toFixed(2)} km (equation of equinoxes + model differences)`);
  return { alts, frac, expected, umbraEntries, crossings, counts, diff };
}

console.log(`Start ${fmt(start)}, window ${HOURS} h`);
const stations = makeSats(await loadGroup('stations'));
const geoSats = makeSats(await loadGroup('geo'));

// ---- ISS ----
const iss = stations.find((s) => s.norad === 25544);
if (!iss) throw new Error('ISS not found in stations group');
const r = report(iss, 30);
check(Math.abs(elementAgeDays(iss, start)) < 7, 'ISS elements less than 7 days old');
check(Math.min(...r.alts) > 370 && Math.max(...r.alts) < 460, 'ISS altitude within 370–460 km');
check(iss.periodMin > 90 && iss.periodMin < 93, 'ISS period 90–93 min');
const orbits = (HOURS * 60) / iss.periodMin;
check(r.umbraEntries.length >= Math.floor(orbits) - 1, `ISS enters umbra about once per orbit (${r.umbraEntries.length} entries, ${orbits.toFixed(1)} orbits)`);
if (r.umbraEntries.length > 1) {
  const gaps = r.umbraEntries.slice(1).map((e, i) => (e.time - r.umbraEntries[i].time) / 60000);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  check(Math.abs(mean - iss.periodMin) < 1, `mean interval between umbra entries ${mean.toFixed(2)} min ≈ period`);
}
check(r.frac > 0.30 && r.frac < 0.40, `ISS shadow fraction ${(r.frac * 100).toFixed(1)}% within 30–40%`);
check(Math.abs(r.frac - r.expected) < 0.02, 'shadow fraction matches the beta-angle estimate within 2 points');
check(r.counts.penumbra > 0 || r.crossings.some((e) => e.zone === 'penumbra'), 'penumbra crossings detected (brief at LEO)');
check(r.diff < 2, 'frame routes agree within 2 km at LEO');
const tg = stations.find((s) => s.norad === 48274);
check(!!tg, `Tiangong (48274) present${tg ? `, altitude ${satPosition(tg, start).altitudeKm.toFixed(0)} km` : ''}`);

// ---- GEO ----
const geoPick = FEATURED.filter((f) => f.group === 'geo').map((f) => geoSats.find((s) => s.norad === f.norad)).find(Boolean);
if (!geoPick) throw new Error('No featured GEO satellite in geo group');
const g = report(geoPick, 300);
const meanAlt = g.alts.reduce((a, b) => a + b, 0) / g.alts.length;
check(Math.abs(meanAlt - 35786) < 150, `GEO mean altitude ${meanAlt.toFixed(0)} km ≈ 35,786 km`);
check(Math.abs(geoPick.periodMin - 1436.1) < 3, `GEO period ${geoPick.periodMin.toFixed(1)} min ≈ sidereal day`);
// Longitude should be nearly constant (geostationary).
const lons = [0, 6, 12, 18, 24].map((h) => {
  const d = new Date(start.getTime() + h * 3600000);
  const p = satPosition(geoPick, d); const ax = earthAxes(d);
  return Math.atan2(vec.dot(p, ax.y), vec.dot(p, ax.x)) * 180 / Math.PI;
});
console.log(`  sub-satellite longitude ${lons.map((l) => l.toFixed(2)).join(', ')}°`);
check(Math.max(...lons) - Math.min(...lons) < 0.5, 'GEO longitude stays within 0.5°');
const month = start.getUTCMonth();
const nearEquinox = [1, 2, 3, 7, 8, 9].includes(month); // GEO eclipse seasons: late Feb–mid Apr, late Aug–mid Oct
if (nearEquinox) console.log(`  near an equinox season: ${g.crossings.length ? 'eclipsed (as can happen)' : 'not eclipsed in this window'}`);
else check(g.counts.umbra === 0 && g.counts.penumbra === 0, 'GEO not eclipsed (outside the equinox eclipse seasons)');

// Element ages across the featured set we have.
console.log('\nFeatured satellites available here:');
for (const f of FEATURED) {
  const s = [...stations, ...geoSats].find((x) => x.norad === f.norad);
  if (s) console.log(`  ${f.name.padEnd(22)} ${String(f.norad).padStart(6)}  age ${elementAgeDays(s, start).toFixed(2)} d  alt ${satPosition(s, start).altitudeKm.toFixed(0)} km`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll satellite checks passed');
process.exit(failures ? 1 : 0);
