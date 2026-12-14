// Pure astronomy model: no DOM, no Three.js. Runs in the browser and in Node.
// All vectors are geocentric, in km, in the J2000 ecliptic frame
// (x toward the March equinox, z toward ecliptic north).

import * as Astronomy from 'astronomy-engine';

export const KM_PER_AU = Astronomy.KM_PER_AU;
export const SUN_RADIUS_KM = 695700.0;
export const EARTH_RADIUS_KM = 6371.0;
// Earth's shadow is slightly enlarged by the atmosphere; same value astronomy-engine uses.
export const EARTH_SHADOW_RADIUS_KM = 6371.0 + 88.0;
export const MOON_RADIUS_KM = 1737.4;

const EQJ_TO_ECL = Astronomy.Rotation_EQJ_ECL();

const v = (x, y, z) => ({ x, y, z });
const add = (a, b) => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => v(a.x - b.x, a.y - b.y, a.z - b.z);
const scale = (a, k) => v(a.x * k, a.y * k, a.z * k);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a) => Math.sqrt(dot(a, a));
const norm = (a) => scale(a, 1 / len(a));
export const vec = { v, add, sub, scale, dot, cross, len, norm };

function eclKm(eqjVecAu) {
  const r = Astronomy.RotateVector(EQJ_TO_ECL, eqjVecAu);
  return v(r.x * KM_PER_AU, r.y * KM_PER_AU, r.z * KM_PER_AU);
}

/** Sun and Moon positions only (cheap; used for bulk sampling). */
export function positions(date) {
  const t = Astronomy.MakeTime(date);
  const sun = eclKm(Astronomy.GeoVector(Astronomy.Body.Sun, t, false));
  const moon = eclKm(Astronomy.GeoMoon(t));
  return { sun, moon };
}

/**
 * Shadow cast by a body of radius rc at `caster`, lit by the Sun of radius rs at `source`,
 * measured at `target`. Returns the along-axis distance behind the caster (s, km),
 * the perpendicular distance from the target to the shadow axis (miss, km),
 * umbra/penumbra radii at that distance (negative umbra = antumbra), and the
 * target's offset from the axis in a viewing plane (right, up), looking along the shadow.
 */
export function shadow(source, caster, rc, target) {
  const axis = sub(caster, source);
  const D = len(axis);
  const d = scale(axis, 1 / D);
  const rel = sub(target, caster);
  const s = dot(rel, d);
  const perp = sub(rel, scale(d, s));
  const miss = len(perp);
  const rU = rc - (SUN_RADIUS_KM - rc) * s / D;
  const rP = rc + (SUN_RADIUS_KM + rc) * s / D;
  // Viewing basis: looking along d, "up" is ecliptic north.
  const zN = v(0, 0, 1);
  const up = norm(sub(zN, scale(d, dot(zN, d))));
  const right = cross(d, up);
  return { s, miss, rU, rP, d, rightVec: right, upVec: up, right: dot(perp, right), up: dot(perp, up) };
}

/** Moon's shadow falling toward Earth (solar eclipse geometry). */
export function solarGeometry(sun, moon) {
  // Target is Earth's centre (origin). perp is Earth's offset from the Moon-shadow axis.
  const sh = shadow(sun, moon, MOON_RADIUS_KM, v(0, 0, 0));
  let status = 'none';
  // Umbra radius where the axis meets Earth's surface (nearer the Moon than Earth's centre).
  // Judging total vs annular at the centre gets hybrid eclipses wrong.
  let rUSurface = null;
  if (sh.s > 0) {
    if (sh.miss < EARTH_RADIUS_KM) {
      const sSurf = sh.s - Math.sqrt(EARTH_RADIUS_KM ** 2 - sh.miss ** 2);
      const D = len(sub(moon, sun));
      rUSurface = MOON_RADIUS_KM - (SUN_RADIUS_KM - MOON_RADIUS_KM) * sSurf / D;
      status = rUSurface > 0 ? 'total' : 'annular';
    } else if (sh.miss < EARTH_RADIUS_KM + sh.rP) status = 'partial';
  }
  return { ...sh, rUSurface, status, facing: sh.s > 0 };
}

/** Earth's shadow falling toward the Moon (lunar eclipse geometry). */
export function lunarGeometry(sun, moon) {
  const sh = shadow(sun, v(0, 0, 0), EARTH_SHADOW_RADIUS_KM, moon);
  let status = 'none';
  if (sh.s > 0) {
    if (sh.miss < sh.rU - MOON_RADIUS_KM) status = 'total';
    else if (sh.miss < sh.rU + MOON_RADIUS_KM) status = 'partial';
    else if (sh.miss < sh.rP + MOON_RADIUS_KM) status = 'penumbral';
  }
  return { ...sh, status, facing: sh.s > 0 };
}

const NODE_DT_DAYS = 1 / 24;

/** Full state for display. */
export function getState(date) {
  const t = Astronomy.MakeTime(date);
  const { sun, moon } = positions(t);
  const moonNext = eclKm(Astronomy.GeoMoon(t.AddDays(NODE_DT_DAYS)));
  const vel = sub(moonNext, moon);
  const h = cross(moon, vel);
  // Ascending node direction = z x h (in the ecliptic plane).
  const asc = norm(v(-h.y, h.x, 0));
  const inclinationDeg = Math.acos(h.z / len(h)) * 180 / Math.PI;

  const sunDir = norm(sun);
  // Angle between the Sun and the node line, folded to 0..90°.
  let a = Math.acos(Math.max(-1, Math.min(1, dot(sunDir, asc)))) * 180 / Math.PI;
  if (a > 90) a = 180 - a;

  const phaseDeg = Astronomy.MoonPhase(t); // 0 new, 90 first quarter, 180 full, 270 last quarter
  const illum = (1 - Math.cos(phaseDeg * Math.PI / 180)) / 2;
  const moonDist = len(moon);

  return {
    date: t.date,
    sun,
    moon,
    sunDist: len(sun),
    moonDist,
    moonHeightKm: moon.z,
    moonLatDeg: Math.asin(moon.z / moonDist) * 180 / Math.PI,
    phaseDeg,
    illum,
    ascNode: asc,
    inclinationDeg,
    sunNodeAngleDeg: a,
    ascending: vel.z > 0,
    solar: solarGeometry(sun, moon),
    lunar: lunarGeometry(sun, moon),
    earthAxes: earthAxes(t),
  };
}

export function phaseName(deg) {
  const names = ['New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous',
    'Full Moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return names[Math.round(deg / 45) % 8];
}

/**
 * Earth's orientation: unit vectors (ecliptic J2000 frame) of the Earth-fixed axes.
 * x = lat 0 / lon 0 (Greenwich), y = lat 0 / lon 90°E, z = North Pole.
 * Uses Greenwich apparent sidereal time, then true-equator-of-date → J2000 → ecliptic.
 */
export function earthAxes(date) {
  const t = Astronomy.MakeTime(date);
  const gast = Astronomy.SiderealTime(t) * 15 * Math.PI / 180;
  const c = Math.cos(gast), s = Math.sin(gast);
  const eqdToEqj = Astronomy.Rotation_EQD_EQJ(t);
  const conv = (x, y, z) => {
    const j = Astronomy.RotateVector(eqdToEqj, new Astronomy.Vector(x, y, z, t));
    const e = Astronomy.RotateVector(EQJ_TO_ECL, j);
    return v(e.x, e.y, e.z);
  };
  return {
    x: conv(c, s, 0),
    y: conv(-s, c, 0),
    z: conv(0, 0, 1),
  };
}

/** Geographic latitude/longitude (degrees, spherical Earth) of an ecliptic-frame direction. */
export function latLonOf(dir, axes) {
  const n = norm(dir);
  const x = dot(n, axes.x), y = dot(n, axes.y), z = dot(n, axes.z);
  return { lat: Math.asin(Math.max(-1, Math.min(1, z))) * 180 / Math.PI, lon: Math.atan2(y, x) * 180 / Math.PI };
}
