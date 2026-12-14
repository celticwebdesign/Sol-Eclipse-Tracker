// Transits of Mercury and Venus across the Sun, seen from Earth's centre. Pure (no DOM).
import * as Astronomy from 'astronomy-engine';
import { SUN_RADIUS_KM } from './model.js';

export const TRANSIT_YEARS = [1600, 2400];
export const PLANET_RADIUS_KM = { Mercury: 2439.7, Venus: 6051.8 };
const DEG = 180 / Math.PI;

let list = null;
/** Every transit in TRANSIT_YEARS, sorted: { body, start, peak, end (ms), sepArcmin }. */
export function allTransits() {
  if (list) return list;
  list = [];
  for (const body of ['Mercury', 'Venus']) {
    let tr = Astronomy.SearchTransit(Astronomy.Body[body], Astronomy.MakeTime(new Date(Date.UTC(TRANSIT_YEARS[0], 0, 1))));
    while (tr.peak.date.getUTCFullYear() < TRANSIT_YEARS[1]) {
      list.push({ body, start: tr.start.date.getTime(), peak: tr.peak.date.getTime(), end: tr.finish.date.getTime(), sepArcmin: tr.separation });
      tr = Astronomy.NextTransit(Astronomy.Body[body], tr.finish);
    }
  }
  return list.sort((a, b) => a.peak - b.peak);
}

const unit = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l, l }; };

/**
 * The planet's place on the sky relative to the Sun's centre, in degrees, celestial north up and
 * east to the left (as the sky looks), plus both angular radii (deg).
 */
export function skyOffset(body, ms) {
  const t = Astronomy.MakeTime(new Date(ms));
  const s = unit(Astronomy.GeoVector(Astronomy.Body.Sun, t, true));
  const p = unit(Astronomy.GeoVector(Astronomy.Body[body], t, true));
  // East and north unit vectors on the sky at the Sun (equatorial J2000).
  const e = unit({ x: -s.y, y: s.x, z: 0 });
  const n = { x: s.y * e.z - s.z * e.y, y: s.z * e.x - s.x * e.z, z: s.x * e.y - s.y * e.x };
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const c = dot(p, s);
  return {
    x: (-dot(p, e) / c) * DEG,
    y: (dot(p, n) / c) * DEG,
    sepDeg: Math.acos(Math.max(-1, Math.min(1, c))) * DEG,
    sunR: Math.asin(SUN_RADIUS_KM / (s.l * Astronomy.KM_PER_AU)) * DEG,
    planetR: Math.asin(PLANET_RADIUS_KM[body] / (p.l * Astronomy.KM_PER_AU)) * DEG,
    distKm: p.l * Astronomy.KM_PER_AU,
  };
}

/** The transit in progress at ms, else the nearest one (by time). */
export function transitNear(ms) {
  const L = allTransits();
  let best = null, bd = Infinity;
  for (const tr of L) {
    if (ms >= tr.start && ms <= tr.end) return tr;
    const d = Math.min(Math.abs(ms - tr.start), Math.abs(ms - tr.end));
    if (d < bd) { bd = d; best = tr; }
  }
  return best;
}
