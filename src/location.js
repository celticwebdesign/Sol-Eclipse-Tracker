// Eclipses from one place on Earth: local circumstances and the sky view. Pure (no DOM).
import * as Astronomy from 'astronomy-engine';
import { SUN_RADIUS_KM, MOON_RADIUS_KM } from './model.js';

const DEG = 180 / Math.PI;
const KIND = { partial: 'partial', annular: 'annular', total: 'total' };

export const observer = (loc) => new Astronomy.Observer(loc.lat, loc.lon, loc.height || 0);

/** Next `count` solar eclipses visible from loc (Sun above the horizon for some of it). */
export function localSolarEclipses(loc, fromMs, count = 3) {
  const out = [];
  try {
    let e = Astronomy.SearchLocalSolarEclipse(Astronomy.MakeTime(new Date(fromMs)), observer(loc));
    for (let i = 0; i < count && e; i++) {
      out.push({
        kind: KIND[e.kind] || e.kind,
        obscuration: e.obscuration,
        partialBegin: { ms: e.partial_begin.time.date.getTime(), alt: e.partial_begin.altitude },
        totalBegin: e.total_begin ? { ms: e.total_begin.time.date.getTime(), alt: e.total_begin.altitude } : null,
        peak: { ms: e.peak.time.date.getTime(), alt: e.peak.altitude },
        totalEnd: e.total_end ? { ms: e.total_end.time.date.getTime(), alt: e.total_end.altitude } : null,
        partialEnd: { ms: e.partial_end.time.date.getTime(), alt: e.partial_end.altitude },
      });
      out[out.length - 1].visible = visiblePart(loc, out[out.length - 1]);
      e = Astronomy.NextLocalSolarEclipse(e.peak.time, observer(loc));
    }
  } catch (err) { /* outside the library's range */ }
  return out;
}

/**
 * What can actually be seen: the eclipse may start or end below the horizon.
 * { obscuration (max while the Sun is up), from, to (ms, Sun up), when: 'whole'|'sunrise'|'sunset'|'both', totality: bool }
 */
function visiblePart(loc, e) {
  const up = (x) => x.alt > 0;
  if (up(e.partialBegin) && up(e.peak) && up(e.partialEnd)) {
    return { obscuration: e.obscuration, from: e.partialBegin.ms, to: e.partialEnd.ms, when: 'whole', totality: !!e.totalBegin };
  }
  let best = 0, from = null, to = null;
  const n = 90;
  for (let i = 0; i <= n; i++) {
    const t = e.partialBegin.ms + ((e.partialEnd.ms - e.partialBegin.ms) * i) / n;
    const sv = skyView(loc, t);
    if (sv.sun.alt <= 0) continue;
    from ??= t; to = t;
    best = Math.max(best, obscuration(sv.sun.radiusDeg, sv.moon.radiusDeg, sv.sepDeg));
  }
  const when = up(e.partialBegin) && !up(e.partialEnd) ? 'sunset' : !up(e.partialBegin) && up(e.partialEnd) ? 'sunrise' : 'both';
  const totality = !!e.totalBegin && (e.totalBegin.alt > 0 || e.totalEnd.alt > 0);
  return { obscuration: best, from, to, when, totality };
}

/** Altitude (deg) of a body seen from loc at ms (with refraction). */
export function altitude(body, loc, ms) {
  const t = Astronomy.MakeTime(new Date(ms));
  const obs = observer(loc);
  const eq = Astronomy.Equator(body, t, obs, true, true);
  return Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal').altitude;
}

/**
 * Lunar eclipses visible from loc: the Moon is up during part of the eclipse.
 * catalogue entries have peak and semi-durations (minutes) sdPenumMin / sdPartialMin / sdTotalMin.
 */
export function localLunarEclipses(loc, catalogue, fromMs, count = 3) {
  const out = [];
  for (const e of catalogue) {
    if (e.type !== 'lunar' || e.peak.getTime() < fromMs) continue;
    const p = e.peak.getTime();
    const sd = (e.sdPartialMin || e.sdPenumMin || 60) * 60e3;
    const samples = [-1, -0.5, 0, 0.5, 1].map((f) => altitude(Astronomy.Body.Moon, loc, p + f * sd));
    const upFrac = samples.filter((a) => a > 0).length / samples.length;
    if (upFrac === 0) continue;
    out.push({ e, moonAltAtPeak: samples[2], upFrac });
    if (out.length >= count) break;
  }
  return out;
}

/**
 * The Sun and Moon in this place's sky: altitude/azimuth (deg), angular radii (deg) and the Moon's
 * offset from the Sun on the sky (deg; x = toward increasing azimuth along the horizon, y = up).
 */
export function skyView(loc, ms) {
  const t = Astronomy.MakeTime(new Date(ms));
  const obs = observer(loc);
  const get = (body, radiusKm) => {
    const eq = Astronomy.Equator(body, t, obs, true, true);
    const hz = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal');
    const distKm = eq.dist * Astronomy.KM_PER_AU;
    return { alt: hz.altitude, az: hz.azimuth, radiusDeg: Math.asin(radiusKm / distKm) * DEG };
  };
  const sun = get(Astronomy.Body.Sun, SUN_RADIUS_KM);
  const moon = get(Astronomy.Body.Moon, MOON_RADIUS_KM);
  // Local tangent plane at the Sun: unit vectors on the sky.
  const v = (alt, az) => {
    const a = alt / DEG, z = az / DEG;
    return [Math.cos(a) * Math.sin(z), Math.cos(a) * Math.cos(z), Math.sin(a)]; // east, north, up
  };
  const s = v(sun.alt, sun.az), m = v(moon.alt, moon.az);
  const up = [-Math.sin(sun.alt / DEG) * Math.sin(sun.az / DEG), -Math.sin(sun.alt / DEG) * Math.cos(sun.az / DEG), Math.cos(sun.alt / DEG)];
  const right = [Math.cos(sun.az / DEG), -Math.sin(sun.az / DEG), 0];
  const dotp = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sep = Math.acos(Math.max(-1, Math.min(1, dotp(s, m)))) * DEG;
  return { sun, moon, sepDeg: sep, dx: Math.atan2(dotp(m, right), dotp(m, s)) * DEG, dy: Math.atan2(dotp(m, up), dotp(m, s)) * DEG };
}

/** Fraction of the Sun's disc area covered by the Moon, from radii and separation (deg). */
export function obscuration(rs, rm, d) {
  if (d >= rs + rm) return 0;
  if (d <= Math.abs(rm - rs)) return Math.min(1, (rm * rm) / (rs * rs));
  const a = rs * rs * Math.acos((d * d + rs * rs - rm * rm) / (2 * d * rs));
  const b = rm * rm * Math.acos((d * d + rm * rm - rs * rs) / (2 * d * rm));
  const c = 0.5 * Math.sqrt((-d + rs + rm) * (d + rs - rm) * (d - rs + rm) * (d + rs + rm));
  return (a + b - c) / (Math.PI * rs * rs);
}
