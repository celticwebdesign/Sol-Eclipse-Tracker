// Geocentric positions of space telescopes / solar monitors (JWST, SOHO, Gaia, Euclid, DSCOVR)
// from tabulated JPL Horizons vectors in /data/telescopes.json.
// Vectors are Earth-centred, km, ICRF (= astronomy-engine EQJ). Sample times are UTC.
//
// File format:
//   { bodies: { NAME: { id, segments: [ { start: ISO, stepDays, km: [[x,y,z], ...] }, ... ] } } }
// Most bodies have one segment; Gaia has a 2-day segment for its L2 mission and a 20-day one
// for its post-retirement heliocentric drift.

const MS_PER_DAY = 86400000;

/** Fetch and prepare the telescope table. */
export async function loadTelescopes(url = '/data/telescopes.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return prepareTelescopes(await res.json());
}

/** Precompute segment start/end times (ms). Safe to call twice. Also usable with JSON read from disk. */
export function prepareTelescopes(data) {
  for (const body of Object.values(data.bodies)) {
    for (const s of body.segments) {
      s.t0 = Date.parse(s.start);
      s.stepMs = s.stepDays * MS_PER_DAY;
      s.t1 = s.t0 + (s.km.length - 1) * s.stepMs;
    }
  }
  return data;
}

/** Names of the bodies in the table. */
export function telescopeNames(data) {
  return Object.keys(data.bodies);
}

/** [startDate, endDate] covered by a body, or null if unknown. */
export function telescopeSpan(data, name) {
  const b = data.bodies[name];
  if (!b) return null;
  if (b.segments[0].t0 === undefined) prepareTelescopes(data);
  return [new Date(b.segments[0].t0), new Date(b.segments[b.segments.length - 1].t1)];
}

const lerp = (a, b, f) => ({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, z: a[2] + (b[2] - a[2]) * f });

/**
 * Geocentric position {x,y,z} in km (EQJ) of `name` at `date` (Date or ms),
 * by cubic (4-point Lagrange) interpolation; linear at the segment ends.
 * Returns null outside the tabulated span or for an unknown name.
 */
export function telescopePosition(data, name, date) {
  const b = data.bodies[name];
  if (!b) return null;
  const segs = b.segments;
  if (segs[0].t0 === undefined) prepareTelescopes(data);
  const t = date instanceof Date ? date.getTime() : date;
  if (!(t >= segs[0].t0 && t <= segs[segs.length - 1].t1)) return null;
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    if (t > s.t1) {
      const nx = segs[si + 1];
      // In a gap between segments: linear between the last and next samples.
      if (nx && t < nx.t0) return lerp(s.km[s.km.length - 1], nx.km[0], (t - s.t1) / (nx.t0 - s.t1));
      continue;
    }
    const u = (t - s.t0) / s.stepMs;
    const n = s.km.length;
    let i = Math.min(Math.floor(u), n - 2);
    const f = u - i;
    if (n < 4 || i < 1 || i > n - 3) return lerp(s.km[i], s.km[i + 1], f);
    // Lagrange cubic through samples i-1, i, i+1, i+2 at x = -1, 0, 1, 2.
    const w0 = (-f * (f - 1) * (f - 2)) / 6;
    const w1 = ((f + 1) * (f - 1) * (f - 2)) / 2;
    const w2 = (-(f + 1) * f * (f - 2)) / 2;
    const w3 = ((f + 1) * f * (f - 1)) / 6;
    const p0 = s.km[i - 1], p1 = s.km[i], p2 = s.km[i + 1], p3 = s.km[i + 2];
    return {
      x: w0 * p0[0] + w1 * p1[0] + w2 * p2[0] + w3 * p3[0],
      y: w0 * p0[1] + w1 * p1[1] + w2 * p2[1] + w3 * p3[1],
      z: w0 * p0[2] + w1 * p1[2] + w2 * p2[2] + w3 * p3[2],
    };
  }
  return null;
}
