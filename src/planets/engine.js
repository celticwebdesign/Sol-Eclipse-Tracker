// Shadow geometry and event search for any planet + moons. Pure: no DOM, no Three.js.
// Frame: planet-centred ICRF/EQJ, km.
import * as Astronomy from 'astronomy-engine';
import { vec, SUN_RADIUS_KM } from '../model.js';

const KM = Astronomy.KM_PER_AU;
const C_KM_S = 299792.458;
const { add, sub, scale, dot, cross, len, norm } = vec;

/** Planet + Sun + moons at one instant. Returns null if moon positions aren't available. */
export function systemState(sys, date) {
  const t = Astronomy.MakeTime(date);
  const h = Astronomy.HelioVector(sys.body, t);
  const planetHelio = { x: h.x * KM, y: h.y * KM, z: h.z * KM };
  const sun = scale(planetHelio, -1); // Sun as seen from the planet
  const e = Astronomy.HelioVector(Astronomy.Body.Earth, t);
  const earth = sub({ x: e.x * KM, y: e.y * KM, z: e.z * KM }, planetHelio);
  const axis = Astronomy.RotationAxis(sys.body, t);
  const north = norm({ x: axis.north.x, y: axis.north.y, z: axis.north.z });
  const pos = sys.positions(t.date);
  if (!pos) return null;
  const moons = sys.moons.map((m) => ({ ...m, pos: pos[m.name] }));
  if (moons.some((m) => !m.pos)) return null;
  return {
    date: t.date, sun, sunDist: len(sun), earth, earthDist: len(earth),
    lightTimeSec: len(earth) / C_KM_S,
    north, spinDeg: axis.spin, moons,
  };
}

/**
 * Viewing plane perpendicular to sunlight (looking from the Sun along d).
 * up = planet's north pole projected, right = d × up.
 * The planet's silhouette there is an ellipse: semi-axes Re (right) and bEff (up).
 */
export function lightFrame(sys, st) {
  const d = norm(scale(st.sun, -1)); // direction sunlight travels
  let up = sub(st.north, scale(d, dot(st.north, d)));
  if (len(up) < 1e-9) up = { x: 0, y: 0, z: 1 };
  up = norm(up);
  const right = cross(d, up);
  const Re = sys.radiusKm, Rp = sys.polarRadiusKm;
  const sinB = -dot(st.north, d); // planetocentric latitude of the Sun
  const e2 = 1 - (Rp / Re) ** 2;
  const bEff = Re * Math.sqrt(1 - e2 * (1 - sinB * sinB));
  return { d, up, right, Re, bEff, subSolarLatDeg: Math.asin(Math.max(-1, Math.min(1, sinB))) * 180 / Math.PI };
}

const project = (p, f) => ({ u: dot(p, f.right), v: dot(p, f.up), s: dot(p, f.d) });

/** Normalised elliptical radius of (u, v) against a silhouette scaled by k. <1 means inside. */
const rho = (u, v, f, k) => Math.hypot(u / (f.Re * k), v / (f.bEff * k));

/** Planet's umbra/penumbra scale factors at distance s behind the planet centre. */
function planetShadowScale(sys, st, s) {
  const Re = sys.radiusKm;
  return {
    kU: (Re - (SUN_RADIUS_KM - Re) * s / st.sunDist) / Re,
    kP: (Re + (SUN_RADIUS_KM + Re) * s / st.sunDist) / Re,
  };
}

/**
 * Per-moon status at one instant.
 * eclipse: where the moon is relative to the planet's shadow (behind the planet only).
 * transit: where its shadow falls relative to the planet's disc (in front only).
 */
export function moonStatus(sys, st, f = lightFrame(sys, st)) {
  return st.moons.map((m) => {
    const p = project(m.pos, f);
    const out = { name: m.name, u: p.u, v: p.v, s: p.s, behind: p.s > 0 };
    if (p.s > 0) {
      const { kU, kP } = planetShadowScale(sys, st, p.s);
      const r = rho(p.u, p.v, f, kU);
      // Moon's own size relative to the shadow ellipse (geometric mean radius).
      const rm = m.radiusKm / (Math.sqrt(f.Re * f.bEff) * kU);
      out.eclipseRho = r;
      out.eclipse = r < 1 - rm ? 'total' : r < 1 + rm ? 'partial'
        : rho(p.u, p.v, f, kP) < 1 + m.radiusKm / (Math.sqrt(f.Re * f.bEff) * kP) ? 'penumbral' : 'none';
    } else {
      out.eclipse = 'none';
      out.eclipseRho = Infinity;
    }
    if (p.s < 0) {
      // The shadow axis runs parallel to d, so it meets the planet's plane at (u, v).
      out.transitRho = rho(p.u, p.v, f, 1);
      out.transit = out.transitRho < 1;
      // Umbra (positive) or antumbra (negative) radius where it reaches the planet.
      const dist = -p.s;
      const D = st.sunDist + p.s;
      out.shadowUmbraKm = m.radiusKm - (SUN_RADIUS_KM - m.radiusKm) * dist / D;
      out.shadowPenumbraKm = m.radiusKm + (SUN_RADIUS_KM + m.radiusKm) * dist / D;
    } else {
      out.transitRho = Infinity;
      out.transit = false;
    }
    return out;
  });
}

/** Moon i's shadow on moon j (mutual eclipses). Returns {perp, rP, rU, s} or null if j is not behind i. */
function mutual(st, i, j, d) {
  const a = st.moons[i], b = st.moons[j];
  const rel = sub(b.pos, a.pos);
  const s = dot(rel, d);
  if (s <= 0) return null;
  const perp = len(sub(rel, scale(d, s)));
  const D = len(sub(a.pos, st.sun)) ;
  return {
    perp,
    rP: a.radiusKm + (SUN_RADIUS_KM + a.radiusKm) * s / D,
    rU: a.radiusKm - (SUN_RADIUS_KM - a.radiusKm) * s / D,
    rT: b.radiusKm,
  };
}

/** Boolean + depth metric for every event channel at one instant. Lower metric = deeper. */
function channels(sys, st) {
  const f = lightFrame(sys, st);
  const ms = moonStatus(sys, st, f);
  const out = [];
  ms.forEach((m) => {
    out.push({ key: `eclipse:${m.name}`, type: 'eclipse', moon: m.name, on: m.behind && m.eclipseRho < 1, metric: m.eclipseRho });
    out.push({ key: `transit:${m.name}`, type: 'transit', moon: m.name, on: m.transit, metric: m.transitRho });
  });
  for (let i = 0; i < st.moons.length; i++) {
    for (let j = 0; j < st.moons.length; j++) {
      if (i === j) continue;
      const mu = mutual(st, i, j, f.d);
      const lim = mu ? mu.rP + mu.rT : 1;
      out.push({
        key: `mutual:${st.moons[i].name}>${st.moons[j].name}`, type: 'mutual',
        moon: st.moons[j].name, by: st.moons[i].name,
        on: !!mu && mu.perp < lim, metric: mu ? mu.perp / lim : Infinity, mu,
      });
    }
  }
  return out;
}

/** Time step (ms) small enough not to miss events: ~1/8 of the fastest shadow crossing. */
export function searchStepMs(sys) {
  let best = Infinity;
  const st = systemState(sys, new Date());
  if (!st) return 10 * 60e3;
  for (const m of st.moons) {
    const r = len(m.pos);
    const GM = null; // not needed: estimate speed from a short finite difference instead
    const st2 = systemState(sys, new Date(st.date.getTime() + 60e3));
    const v = len(sub(st2.moons.find((x) => x.name === m.name).pos, m.pos)) / 60; // km/s
    const crossSec = (2 * Math.min(sys.radiusKm, r)) / Math.max(v, 1e-3);
    best = Math.min(best, (crossSec / 8) * 1000);
    void GM;
  }
  return Math.max(30e3, Math.min(best, 3 * 3600e3));
}

/**
 * Find every event between t0 and t1 (ms). Calls state(ms) → systemState.
 * Returns [{type, moon, by?, start, end, peak, depth}] with times refined to ~1 s.
 * Events already in progress at t0 or t1 are clipped (flagged `clipped`).
 */
export function findEvents(sys, t0, t1, stepMs = searchStepMs(sys)) {
  const at = (ms) => {
    const st = systemState(sys, new Date(ms));
    return st ? channels(sys, st) : null;
  };
  const refine = (key, a, b, wantOn) => {
    // Bisection between a (state != wantOn) and b (state == wantOn).
    for (let k = 0; k < 30 && b - a > 1000; k++) {
      const mid = (a + b) / 2;
      const c = at(mid).find((x) => x.key === key);
      if (c.on === wantOn) b = mid; else a = mid;
    }
    return b;
  };
  const events = [];
  const open = new Map();
  let prev = at(t0);
  if (!prev) return events;
  for (const c of prev) if (c.on) open.set(c.key, { ...c, start: t0, clipped: true, best: c.metric, peak: t0 });
  for (let t = t0 + stepMs; t <= t1 + stepMs; t += stepMs) {
    const tt = Math.min(t, t1);
    const cur = at(tt);
    for (let i = 0; i < cur.length; i++) {
      const c = cur[i], p = prev[i];
      if (c.on && !p.on) {
        const start = refine(c.key, tt - stepMs, tt, true);
        open.set(c.key, { ...c, start, best: c.metric, peak: tt });
      } else if (c.on && open.has(c.key)) {
        const o = open.get(c.key);
        if (c.metric < o.best) { o.best = c.metric; o.peak = tt; o.mu = c.mu; }
      }
      if (!c.on && p.on && open.has(c.key)) {
        const o = open.get(c.key);
        o.end = refine(c.key, tt - stepMs, tt, false);
        events.push(finish(o));
        open.delete(c.key);
      }
    }
    prev = cur;
    if (tt >= t1) break;
  }
  for (const o of open.values()) { o.end = t1; o.clipped = true; events.push(finish(o)); }
  return events.sort((a, b) => a.start - b.start);
}

function finish(o) {
  let depth = '';
  if (o.type === 'mutual' && o.mu) {
    const { perp, rU, rT } = o.mu;
    depth = rU > 0 && perp < rU - rT ? 'total' : rU < 0 && perp < -rU - rT ? 'annular'
      : perp < Math.abs(rU) + rT ? 'partial' : 'penumbral';
  }
  return {
    type: o.type, moon: o.moon, by: o.by, start: o.start, end: o.end, peak: o.peak,
    clipped: !!o.clipped, depth, metric: o.best,
  };
}

export function describeEvent(sys, e) {
  if (e.type === 'eclipse') return `${e.moon} in ${sys.name}'s shadow`;
  if (e.type === 'transit') return `${e.moon}'s shadow on ${sys.name}`;
  return `${e.by}'s shadow on ${e.moon}${e.depth ? ` (${e.depth})` : ''}`;
}

/**
 * Where a moon's shadow axis meets the planet (oblate ellipsoid), or null if it misses.
 * Returns {point (planet-centred km), umbraKm, penumbraKm, dist}.
 */
export function shadowSpot(sys, st, moonPos, f = lightFrame(sys, st)) {
  const n = st.north, d = f.d;
  const k = sys.radiusKm / sys.polarRadiusKm;
  // Stretch along the pole so the ellipsoid becomes a sphere of radius Re.
  const stretch = (p) => add(p, scale(n, dot(p, n) * (k - 1)));
  const o = stretch(moonPos), v = stretch(d);
  const a = dot(v, v), b = 2 * dot(o, v), c = dot(o, o) - sys.radiusKm ** 2;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t <= 0) return null;
  const point = add(moonPos, scale(d, t));
  const m = st.moons.find((x) => x.pos === moonPos);
  const r = m ? m.radiusKm : 0;
  const D = len(sub(moonPos, st.sun));
  return {
    point, dist: t,
    umbraKm: r - (SUN_RADIUS_KM - r) * t / D,
    penumbraKm: r + (SUN_RADIUS_KM + r) * t / D,
  };
}

/** Sunlight elevation above each moon's orbit plane, and whether shadows can reach (an "eclipse season"). */
export function seasonInfo(sys, st, st2) {
  const sunDir = norm(st.sun);
  return st.moons.map((m, i) => {
    const nrm = norm(cross(m.pos, sub(st2.moons[i].pos, m.pos)));
    const beta = Math.asin(Math.max(-1, Math.min(1, dot(sunDir, nrm))));
    const a = len(m.pos);
    const reach = (sys.radiusKm + m.radiusKm) / a; // |sin β| below this → shadow events possible
    return { name: m.name, betaDeg: beta * 180 / Math.PI, open: Math.abs(Math.sin(beta)) < reach * 1.02 };
  });
}

/** First time ≥ t0 (searching in direction dir) when any moon is in an eclipse season. Coarse: ±stepDays. */
export function findSeason(sys, t0, dir = 1, maxYears = 300, stepDays = 5) {
  const step = dir * stepDays * 86400e3;
  for (let t = t0, i = 0; Math.abs(t - t0) < maxYears * 365.25 * 86400e3; t += step, i++) {
    const a = systemState(sys, new Date(t)), b = systemState(sys, new Date(t + 600e3));
    if (!a || !b) return null;
    if (seasonInfo(sys, a, b).some((s) => s.open)) return t;
  }
  return null;
}

/**
 * Planet's body-fixed axes at time t (EQJ unit vectors): pm = prime meridian on the equator,
 * n = north pole, e = 90° east. From the IAU rotation model (RotationAxis: pole + spin angle W).
 */
export function bodyAxes(sys, date) {
  const a = Astronomy.RotationAxis(sys.body, Astronomy.MakeTime(date));
  const n = norm({ x: a.north.x, y: a.north.y, z: a.north.z });
  const q = norm(cross({ x: 0, y: 0, z: 1 }, n)); // ascending node of the planet's equator on the ICRF equator
  const w = (a.spin * Math.PI) / 180;
  const pm = add(scale(q, Math.cos(w)), scale(cross(n, q), Math.sin(w)));
  return { n, pm, e: cross(n, pm) };
}

/**
 * Ground track of a moon's shadow across the planet during one event: the centre line of the shadow
 * in body-fixed km {x: toward prime meridian, y: north, z: toward 90°E}, so it turns with the planet.
 */
export function shadowTrack(sys, moonName, start, end, samples = 90) {
  const pts = [];
  for (let k = 0; k <= samples; k++) {
    const t = start + ((end - start) * k) / samples;
    const st = systemState(sys, new Date(t));
    if (!st) continue;
    const m = st.moons.find((x) => x.name === moonName);
    const hit = shadowSpot(sys, st, m.pos);
    if (!hit) continue;
    const ax = bodyAxes(sys, st.date);
    pts.push({ x: dot(hit.point, ax.pm), y: dot(hit.point, ax.n), z: dot(hit.point, ax.e), t, widthKm: hit.penumbraKm });
  }
  return pts;
}

/** Body-fixed point back to planet-centred EQJ km at the instant whose axes are given. */
export const fromBody = (p, ax) => add(add(scale(ax.pm, p.x), scale(ax.n, p.y)), scale(ax.e, p.z));
