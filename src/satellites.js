// Earth satellites: pure model code (no DOM, no Three.js). Runs in the browser and in Node.
//
// Element data: CelesTrak GP elements as OMM JSON, fetched through /api/tle?group=<name>
// (netlify/functions/tle.mjs in production; a caching dev middleware in vite.config.js).
//
// Frames. SGP4 (satellite.js) gives positions in TEME (True Equator, Mean Equinox of date).
// eciToEcf(·, GMST) turns that into the pseudo-Earth-fixed frame (Greenwich meridian, true
// pole of date, no polar motion). We then express that Earth-fixed vector with
// model.earthAxes(date), which builds the same Earth-fixed axes from GAST and the
// true-equator-of-date → J2000 → ecliptic rotation. Net effect: TEME → true-of-date via the
// equation of the equinoxes, then precession/nutation to J2000 ecliptic, which is the standard
// TEME reduction. Remaining approximations: polar motion ignored (~10 m), UT1 ≈ UTC in GMST
// (<1 s of rotation, <0.5 km at LEO, ~3 km at GEO), and the two libraries' slightly different
// sidereal-time models. All well below SGP4's own error (~1 km at epoch, growing a few km/day).
// So the result lands in the same frame as model.positions() and the Earth view.

import { json2satrec, propagate, gstime, eciToEcf } from 'satellite.js';
import { earthAxes, shadow, EARTH_RADIUS_KM, positions, vec } from './model.js';

export const GROUPS = ['stations', 'visual', 'science', 'gps-ops', 'geo', 'starlink', 'active'];

/** Elements older (or newer) than this are flagged as unreliable. */
export const MAX_ELEMENT_AGE_DAYS = 7;

/** Curated satellites with display names and the group that contains them. */
export const FEATURED = [
  { norad: 25544, name: 'ISS', group: 'stations', note: 'International Space Station, ~420 km' },
  { norad: 48274, name: 'Tiangong (CSS)', group: 'stations', note: 'Chinese Space Station (Tianhe core), ~380 km' },
  { norad: 20580, name: 'Hubble', group: 'science', note: 'Hubble Space Telescope, ~500 km' },
  { norad: 43873, name: 'GPS III-1 (PRN 04)', group: 'gps-ops', note: 'GPS, medium Earth orbit ~20,200 km' },
  { norad: 41328, name: 'GPS IIF-12 (PRN 32)', group: 'gps-ops', note: 'GPS, medium Earth orbit ~20,200 km' },
  { norad: 60133, name: 'GOES 19', group: 'geo', note: 'Geostationary weather satellite, 75.2°W, ~35,786 km' },
  { norad: 54743, name: 'Meteosat-12 (MTG-I1)', group: 'geo', note: 'Geostationary weather satellite, 0°, ~35,786 km' },
  { norad: 41836, name: 'Himawari-9', group: 'geo', note: 'Geostationary weather satellite, 140.7°E, ~35,786 km' },
];

const CACHE_MS = 2 * 60 * 60 * 1000;
const groupCache = new Map(); // group -> { time, promise }

/**
 * Fetch a group's OMM records via the site's /api/tle proxy. Memoised for 2 hours per group
 * (CelesTrak updates at most every 2 h). Pass { baseUrl } to use another endpoint.
 */
export async function fetchGroup(group, { baseUrl = '/api/tle', fetchImpl = globalThis.fetch, force = false } = {}) {
  if (!GROUPS.includes(group)) throw new Error(`Unknown satellite group "${group}"`);
  const hit = groupCache.get(group);
  if (!force && hit && Date.now() - hit.time < CACHE_MS) return hit.promise;
  const promise = (async () => {
    const res = await fetchImpl(`${baseUrl}?group=${encodeURIComponent(group)}`);
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
      throw new Error(`Satellite data for "${group}" unavailable: ${msg}`);
    }
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error(`Satellite data for "${group}" is not a list`);
    return data;
  })();
  groupCache.set(group, { time: Date.now(), promise });
  promise.catch(() => groupCache.delete(group)); // allow a later retry by the caller
  return promise;
}

const jdToDate = (jd) => new Date((jd - 2440587.5) * 86400000);

/**
 * OMM records → satellite objects: { name, norad, objectId, epoch (Date), satrec, record }.
 * Records that SGP4 can't initialise are dropped. The epoch comes from the satrec
 * (CelesTrak's EPOCH string has no time zone, so new Date(EPOCH) would read it as local time).
 */
export function makeSats(records) {
  const out = [];
  for (const r of records) {
    let satrec;
    try { satrec = json2satrec(r); } catch { continue; }
    if (!satrec || satrec.error) continue;
    const featured = FEATURED.find((f) => f.norad === Number(r.NORAD_CAT_ID));
    out.push({
      name: featured ? featured.name : String(r.OBJECT_NAME || r.NORAD_CAT_ID).trim(),
      catalogName: r.OBJECT_NAME,
      norad: Number(r.NORAD_CAT_ID),
      objectId: r.OBJECT_ID,
      epoch: jdToDate(satrec.jdsatepoch + (satrec.jdsatepochF || 0)),
      periodMin: r.MEAN_MOTION ? 1440 / r.MEAN_MOTION : (2 * Math.PI) / satrec.no,
      satrec,
      record: r,
    });
  }
  return out;
}

/** Days between the element-set epoch and `date` (positive = elements are older than date). */
export function elementAgeDays(sat, date) {
  return (new Date(date).getTime() - sat.epoch.getTime()) / 86400000;
}

/** True if propagating to `date` is far enough from the epoch to be unreliable. */
export function isStale(sat, date) {
  return Math.abs(elementAgeDays(sat, date)) > MAX_ELEMENT_AGE_DAYS;
}

/**
 * Position of `sat` at `date`: { x, y, z } in km, geocentric J2000 ecliptic (same frame as
 * model.positions), plus altitudeKm (spherical Earth), ageDays and reliable flag.
 * Returns null if SGP4 fails (e.g. decayed). Pass `axes` = model.earthAxes(date) to reuse it
 * when positioning many satellites at the same instant.
 */
export function satPosition(sat, date, axes = null) {
  const d = date instanceof Date ? date : new Date(date);
  const state = propagate(sat.satrec, d);
  const p = state && state.position;
  if (!p || !Number.isFinite(p.x)) return null;
  const ecf = eciToEcf(p, gstime(d));
  const ax = axes || earthAxes(d);
  const x = ecf.x * ax.x.x + ecf.y * ax.y.x + ecf.z * ax.z.x;
  const y = ecf.x * ax.x.y + ecf.y * ax.y.y + ecf.z * ax.z.y;
  const z = ecf.x * ax.x.z + ecf.y * ax.y.z + ecf.z * ax.z.z;
  const ageDays = elementAgeDays(sat, d);
  return {
    x, y, z,
    altitudeKm: Math.hypot(x, y, z) - EARTH_RADIUS_KM,
    ageDays,
    reliable: Math.abs(ageDays) <= MAX_ELEMENT_AGE_DAYS,
  };
}

/**
 * Signed distances from the umbra and penumbra cone surfaces (km; negative = inside).
 * Earth is a plain 6371 km sphere here (no +88 km atmosphere enlargement: that is a
 * lunar-eclipse convention for the shadow far away, not for satellites skimming the edge).
 * Continuous across the terminator plane for points outside Earth, so it can be bisected.
 */
export function shadowMargins(posKm, sunKm) {
  const sh = shadow(sunKm, vec.v(0, 0, 0), EARTH_RADIUS_KM, posKm);
  if (sh.s <= 0) {
    // Sunward of the terminator plane: lit. Keep the margin continuous at s = 0.
    const m = sh.miss - EARTH_RADIUS_KM - sh.s;
    return { umbra: m, penumbra: m };
  }
  return { umbra: sh.miss - sh.rU, penumbra: sh.miss - sh.rP };
}

/** 'sunlit' | 'penumbra' | 'umbra' for a geocentric ecliptic position (km), conical shadow. */
export function shadowStatus(posKm, sunKm) {
  const m = shadowMargins(posKm, sunKm);
  if (m.umbra < 0) return 'umbra';
  if (m.penumbra < 0) return 'penumbra';
  return 'sunlit';
}

/** Shadow status of a satellite at a date (null if it can't be propagated). */
export function satShadowStatus(sat, date) {
  const p = satPosition(sat, date);
  return p ? shadowStatus(p, positions(date).sun) : null;
}

function marginsAt(sat, ms) {
  const d = new Date(ms);
  const p = satPosition(sat, d);
  return p ? shadowMargins(p, positions(d).sun) : null;
}

/**
 * Shadow boundary crossings in [date, date + hours]: sorted list of
 * { time: Date, zone: 'penumbra' | 'umbra', kind: 'enter' | 'exit' }.
 * Scans at 1/120 of the orbital period (≈46 s for the ISS) and bisects each sign change
 * of the continuous cone margins to ~0.5 s, so the ~10 s LEO penumbra isn't skipped.
 * Shadow passes shorter than one scan step (grazing passes) can be missed.
 */
export function nextShadowCrossings(sat, date, hours = 24, { tolSec = 0.5 } = {}) {
  const t0 = new Date(date).getTime();
  const t1 = t0 + hours * 3600000;
  const step = Math.max(10, Math.min(600, (sat.periodMin * 60) / 120)) * 1000;
  const events = [];
  let prevT = t0;
  let prev = marginsAt(sat, t0);
  for (let t = t0 + step; prev && t <= t1 + step - 1; t += step) {
    const tt = Math.min(t, t1);
    const cur = marginsAt(sat, tt);
    if (!cur) break;
    for (const zone of ['penumbra', 'umbra']) {
      if ((prev[zone] < 0) !== (cur[zone] < 0)) {
        let a = prevT, b = tt;
        const insideAtA = prev[zone] < 0;
        while (b - a > tolSec * 1000) {
          const mid = (a + b) / 2;
          const m = marginsAt(sat, mid);
          if (!m) break;
          if ((m[zone] < 0) === insideAtA) a = mid; else b = mid;
        }
        events.push({ time: new Date((a + b) / 2), zone, kind: insideAtA ? 'exit' : 'enter' });
      }
    }
    prev = cur;
    prevT = tt;
    if (tt >= t1) break;
  }
  return events.sort((e1, e2) => e1.time - e2.time);
}
