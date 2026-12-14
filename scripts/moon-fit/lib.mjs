import fs from 'node:fs';
export const HZ = process.env.HORIZONS_DIR || './horizons/';

export function load(file) {
  const out = [];
  for (const line of fs.readFileSync(HZ + file, 'utf8').split('\n')) {
    if (!/^\s*24\d{5}\./.test(line)) continue;
    const f = line.split(',');
    out.push({ t: parseFloat(f[0]) - 2451545.0, r: [parseFloat(f[2]), parseFloat(f[3]), parseFloat(f[4])] });
  }
  return out;
}

// ---- model ----
// params object fields:
// ra, dec (pole, rad), a, k, h (e cos/sin varpi at t=0), wd (varpi rate),
// p, q (sin i sin/cos Omega at t=0), Od (node rate), L0, n, c2, c3 (lambda poly),
// lib: [[C,S,nu], ...]  lambda += C cos(nu t) + S sin(nu t)
// at: [[C,S,nu],...] radial-ish: a += ...  (optional)
export function frameFromPole(ra, dec) {
  const P = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  const X = [-Math.sin(ra), Math.cos(ra), 0];
  const Y = [P[1] * X[2] - P[2] * X[1], P[2] * X[0] - P[0] * X[2], P[0] * X[1] - P[1] * X[0]];
  return { X, Y, P };
}

export function modelPos(m, t) {
  t -= m.tc || 0;
  const F = frameFromPole(m.ra, m.dec);
  let lam = m.L0 + m.n * t + m.c2 * t * t + m.c3 * t * t * t;
  let a = m.a;
  let dz = 0;
  if (m.lib) m.lib.forEach(([C, S, nu], i) => {
    const v = C * Math.cos(nu * t) + S * Math.sin(nu * t);
    const kind = m.kinds ? m.kinds[i] : 0;
    if (kind === 0) lam += v; else if (kind === 1) a *= 1 + v; else dz += v;
  });
  const e0 = Math.hypot(m.k, m.h), w = Math.atan2(m.h, m.k) + m.wd * t;
  const si = Math.min(Math.hypot(m.p, m.q), 0.999999), O = Math.atan2(m.p, m.q) + m.Od * t;
  const e = e0;
  const M = lam - w;
  let E = M;
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const xo = a * (Math.cos(E) - e), yo = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const om = w - O;
  const co = Math.cos(om), so = Math.sin(om);
  const x1 = xo * co - yo * so, y1 = xo * so + yo * co;
  const ci = Math.sqrt(1 - si * si);
  const y2 = y1 * ci, z2 = y1 * si;
  const cO = Math.cos(O), sO = Math.sin(O);
  // dz: out-of-plane displacement (fraction of a) along orbit normal
  const nx = si * sO, ny = -si * cO, nz = ci;
  const xp = x1 * cO - y2 * sO + dz * m.a * nx, yp = x1 * sO + y2 * cO + dz * m.a * ny, zp = z2 + dz * m.a * nz;
  return [0, 1, 2].map((j) => xp * F.X[j] + yp * F.Y[j] + zp * F.P[j]);
}

// flatten/unflatten
export function flatten(m) {
  const keys = ['ra', 'dec', 'a', 'k', 'h', 'wd', 'p', 'q', 'Od', 'L0', 'n', 'c2', 'c3'];
  const v = keys.map((k) => m[k]);
  const names = [...keys];
  (m.lib || []).forEach((l, i) => { v.push(...l); names.push(`lC${i}`, `lS${i}`, `lnu${i}`); });
  return { v, names };
}
export function unflatten(v, nlib, kinds, tc) {
  const keys = ['ra', 'dec', 'a', 'k', 'h', 'wd', 'p', 'q', 'Od', 'L0', 'n', 'c2', 'c3'];
  const m = {};
  keys.forEach((k, i) => (m[k] = v[i]));
  m.lib = [];
  for (let i = 0; i < nlib; i++) m.lib.push(v.slice(13 + 3 * i, 16 + 3 * i));
  if (kinds) m.kinds = kinds;
  if (tc) m.tc = tc;
  return m;
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    if (Math.abs(d) < 1e-300) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-300 ? 0 : row[n] / row[i]));
}

// Levenberg–Marquardt. free: array of indices of free params. steps: per-index numeric derivative step.
export function lm(model, data, free, steps, { iters = 50, verbose = false } = {}) {
  const nlib = model.lib ? model.lib.length : 0;
  let { v } = flatten(model);
  const resid = (vv) => {
    const m = unflatten(vv, nlib, model.kinds, model.tc);
    const r = new Float64Array(data.length * 3);
    let s = 0;
    data.forEach((d, i) => {
      const p = modelPos(m, d.t);
      for (let j = 0; j < 3; j++) { r[3 * i + j] = d.r[j] - p[j]; s += r[3 * i + j] ** 2; }
    });
    return { r, s };
  };
  let cur = resid(v);
  let mu = 1e-3;
  for (let it = 0; it < iters; it++) {
    const J = free.map((idx) => {
      const h = steps[idx];
      const vp = [...v]; vp[idx] += h;
      const vm = [...v]; vm[idx] -= h;
      const rp = resid(vp).r, rm = resid(vm).r;
      const col = new Float64Array(rp.length);
      for (let k = 0; k < rp.length; k++) col[k] = -(rp[k] - rm[k]) / (2 * h);
      return col;
    });
    const nf = free.length;
    const A = Array.from({ length: nf }, () => new Array(nf).fill(0));
    const g = new Array(nf).fill(0);
    for (let i = 0; i < nf; i++) {
      for (let j = i; j < nf; j++) {
        let s = 0; const a = J[i], b = J[j];
        for (let k = 0; k < a.length; k++) s += a[k] * b[k];
        A[i][j] = A[j][i] = s;
      }
      let s = 0; for (let k = 0; k < cur.r.length; k++) s += J[i][k] * cur.r[k];
      g[i] = s;
    }
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const B = A.map((row, i) => row.map((x, j) => (i === j ? x * (1 + mu) + 1e-30 : x)));
      const d = solve(B, g);
      const vn = [...v];
      free.forEach((idx, i) => (vn[idx] += d[i]));
      const nw = resid(vn);
      if (nw.s < cur.s) {
        const rel = (cur.s - nw.s) / cur.s;
        v = vn; cur = nw; mu = Math.max(mu / 5, 1e-12); improved = true;
        if (verbose) console.log(`  it${it} rms=${Math.sqrt(cur.s / data.length).toFixed(3)} mu=${mu.toExponential(1)}`);
        if (rel < 1e-10) it = iters;
        break;
      }
      mu *= 8;
    }
    if (!improved) break;
  }
  return unflatten(v, nlib, model.kinds, model.tc);
}

export function errors(model, data, speed) {
  let max = 0, maxT = 0, ss = 0;
  for (const d of data) {
    const p = modelPos(model, d.t);
    const e = Math.hypot(p[0] - d.r[0], p[1] - d.r[1], p[2] - d.r[2]);
    ss += e * e;
    if (e > max) { max = e; maxT = d.t; }
  }
  return { max, maxT, rms: Math.sqrt(ss / data.length), maxMin: max / speed / 60 };
}

export function shiftEpoch(m0, tc) {
  const m = JSON.parse(JSON.stringify(m0));
  const dt = tc - (m0.tc || 0);
  const rot = (x, y, ang) => [x * Math.cos(ang) - y * Math.sin(ang), x * Math.sin(ang) + y * Math.cos(ang)];
  [m.k, m.h] = rot(m0.k, m0.h, m0.wd * dt);
  const [q, p] = rot(m0.q, m0.p, m0.Od * dt); m.p = p; m.q = q;
  m.L0 = m0.L0 + m0.n * dt + m0.c2 * dt * dt + m0.c3 * dt ** 3;
  m.n = m0.n + 2 * m0.c2 * dt + 3 * m0.c3 * dt * dt;
  m.c2 = m0.c2 + 3 * m0.c3 * dt;
  m.lib = (m0.lib || []).map(([C, S, nu]) => [C * Math.cos(nu * dt) + S * Math.sin(nu * dt), S * Math.cos(nu * dt) - C * Math.sin(nu * dt), nu]);
  m.tc = tc;
  return m;
}
