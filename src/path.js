// Ground track of a solar eclipse: where the Moon's shadow touches Earth over time.
// Pure maths (no DOM). Earth is treated as a sphere; output is in geographic lon/lat degrees.
import { positions, earthAxes, latLonOf, solarGeometry, vec, EARTH_RADIUS_KM, MOON_RADIUS_KM, SUN_RADIUS_KM } from './model.js';

const MIN = 60e3;

/** First point where a ray (origin o, unit direction d) meets the Earth sphere, or null. */
function hitSphere(o, d) {
  const b = vec.dot(o, d);
  const c = vec.dot(o, o) - EARTH_RADIUS_KM ** 2;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? vec.add(o, vec.scale(d, t)) : null;
}

/** Split a list of points-or-null into continuous segments of [lon, lat]. */
function segments(points) {
  const out = [];
  let cur = [];
  for (const p of points) {
    if (p) cur.push(p);
    else if (cur.length) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out.filter((s) => s.length > 1);
}

/**
 * Track of one solar eclipse around its peak (Date).
 * Returns centre line, umbra (or antumbra) limits and penumbra limits as segment lists,
 * each segment an array of [lon, lat], plus `times` for the centre-line points.
 */
export function eclipsePath(peak, { halfHours = 3.5, stepMin = 1 } = {}) {
  const samples = [];
  for (let m = -halfHours * 60; m <= halfHours * 60; m += stepMin) {
    const t = new Date(peak.getTime() + m * MIN);
    const { sun, moon } = positions(t);
    samples.push({ t, sun, moon, axes: earthAxes(t) });
  }
  const centre = [], north = [], south = [], pNorth = [], pSouth = [];
  const centreTimes = [];
  for (let i = 0; i < samples.length; i++) {
    const { t, sun, moon, axes } = samples[i];
    const g = solarGeometry(sun, moon);
    const d = g.d;
    const D = vec.len(vec.sub(moon, sun));
    // Direction the shadow moves across the viewing plane → limits are offset perpendicular to it.
    const nb = samples[Math.min(i + 1, samples.length - 1)];
    const pa = samples[Math.max(i - 1, 0)];
    const ga = solarGeometry(pa.sun, pa.moon), gb = solarGeometry(nb.sun, nb.moon);
    // Axis position (relative to Earth) in the plane is -(right, up).
    let mx = -(gb.right - ga.right), my = -(gb.up - ga.up);
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    // Perpendicular in the plane, pointing roughly north (positive "up").
    let px = -my, py = mx;
    if (py < 0) { px = -px; py = -py; }
    const perp = vec.add(vec.scale(g.rightVec, px), vec.scale(g.upVec, py));

    const toLL = (p) => {
      if (!p) return null;
      const ll = latLonOf(p, axes);
      return [ll.lon, ll.lat];
    };
    const c = hitSphere(moon, d);
    centre.push(toLL(c));
    if (c) centreTimes.push(t);
    // Shadow radius at roughly Earth's distance along the axis (s from the Moon).
    const s = c ? vec.len(vec.sub(c, moon)) : g.s;
    const rU = Math.abs(MOON_RADIUS_KM - (SUN_RADIUS_KM - MOON_RADIUS_KM) * s / D);
    const rP = MOON_RADIUS_KM + (SUN_RADIUS_KM + MOON_RADIUS_KM) * s / D;
    north.push(toLL(hitSphere(vec.add(moon, vec.scale(perp, rU)), d)));
    south.push(toLL(hitSphere(vec.add(moon, vec.scale(perp, -rU)), d)));
    pNorth.push(toLL(hitSphere(vec.add(moon, vec.scale(perp, rP)), d)));
    pSouth.push(toLL(hitSphere(vec.add(moon, vec.scale(perp, -rP)), d)));
  }
  return {
    centre: segments(centre),
    umbraLimits: [...segments(north), ...segments(south)],
    penumbraLimits: [...segments(pNorth), ...segments(pSouth)],
    start: centreTimes[0] || null,
    end: centreTimes[centreTimes.length - 1] || null,
  };
}

const cache = new Map();
/** Cached path for a catalogue entry (solar eclipses only). */
export function pathFor(eclipse) {
  const key = eclipse.peak.getTime();
  if (!cache.has(key)) cache.set(key, eclipsePath(eclipse.peak));
  return cache.get(key);
}
