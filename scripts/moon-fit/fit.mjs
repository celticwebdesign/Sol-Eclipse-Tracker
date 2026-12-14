import fs from 'node:fs';
import { load, lm, errors, flatten, frameFromPole, modelPos } from './lib.mjs';

const D2R = Math.PI / 180;
const id = process.argv[2];
const opts = JSON.parse(process.argv[3] || '{}');
const POLES = { 4: [317.681, 52.887], 6: [40.589, 83.537], 9: [132.993, -6.163] };
const fit = [...load(`fitA_${id}.txt`), ...load(`fitB_${id}.txt`)];
const burst = load(`bursta_${id}.txt`);
const val = [...load(`val_${id}.txt`), ...load(`burstb_${id}.txt`), ...load(`burstc_${id}.txt`)];
const all = [...burst, ...fit];

// initial guess
let N = [0, 0, 0];
for (let i = 0; i + 1 < burst.length; i++) {
  const a = burst[i].r, b = burst[i + 1].r;
  N[0] += a[1] * b[2] - a[2] * b[1]; N[1] += a[2] * b[0] - a[0] * b[2]; N[2] += a[0] * b[1] - a[1] * b[0];
}
const nl = Math.hypot(...N); N = N.map((x) => x / nl);
let [pra, pdec] = (opts.pole || POLES[id[0]]).map((x) => x * D2R);
let F = frameFromPole(pra, pdec);
let cosang = N[0] * F.P[0] + N[1] * F.P[1] + N[2] * F.P[2];
if (cosang < 0) { pra += Math.PI; pdec = -pdec; F = frameFromPole(pra, pdec); cosang = -cosang; }
const toF = (r) => [0, 1, 2].map((j) => [F.X, F.Y, F.P][j].reduce((s, x, k) => s + x * r[k], 0));
const Nf = toF(N);
let lons = burst.map((d) => { const r = toF(d.r); return Math.atan2(r[1], r[0]); });
for (let i = 1; i < lons.length; i++) while (lons[i] - lons[i - 1] < -Math.PI) lons[i] += 2 * Math.PI;
const ts = burst.map((d) => d.t);
const tm = ts.reduce((s, x) => s + x, 0) / ts.length, lm_ = lons.reduce((s, x) => s + x, 0) / lons.length;
let sxy = 0, sxx = 0;
ts.forEach((t, i) => { sxy += (t - tm) * (lons[i] - lm_); sxx += (t - tm) ** 2; });
const n0 = sxy / sxx;
let model = {
  ra: pra, dec: pdec, a: burst.reduce((s, d) => s + Math.hypot(...d.r), 0) / burst.length,
  k: 1e-3, h: 1e-3, wd: 0, p: Nf[0] || 1e-4, q: -Nf[1] || 1e-4, Od: 0, L0: lm_ - n0 * tm, n: n0, c2: 0, c3: 0, lib: [],
};
{ const J2 = { 4: [0.001956, 3396.2], 6: [0.016298, 60330], 9: [0, 1] }[id[0]]; model.wd = 1.5 * n0 * J2[0] * (J2[1] / model.a) ** 2 + (opts.wd0 || 0); model.Od = -model.wd + (opts.wd0 || 0); }
console.log(`${id}: pole-normal angle ${(Math.acos(cosang) / D2R).toFixed(2)} deg, n0=${(n0 / D2R).toFixed(5)} deg/d, a=${model.a.toFixed(1)}`);

const steps = (nlib) => {
  const s = [1e-7, 1e-7, 1e-3, 1e-7, 1e-7, 1e-9, 1e-7, 1e-7, 1e-9, 1e-7, 1e-11, 1e-15, 1e-20];
  for (let i = 0; i < nlib; i++) s.push(1e-7, 1e-7, 1e-11);
  return s;
};
const IDX = { ra: 0, dec: 1, a: 2, k: 3, h: 4, wd: 5, p: 6, q: 7, Od: 8, L0: 9, n: 10, c2: 11, c3: 12 };
const fr = (...names) => names.map((n) => IDX[n]);

model = lm(model, burst, fr('a', 'k', 'h', 'p', 'q', 'L0', 'n'), steps(0));
const speed = () => model.n * model.a / 86400;
const report = (tag, data) => { const e = errors(model, data, speed()); console.log(`  ${tag}: rms ${e.rms.toFixed(2)} max ${e.max.toFixed(2)} km (${e.maxMin.toFixed(2)} min) at ${(2000 + e.maxT / 365.25).toFixed(2)}`); return e; };
report('burst', burst);
// frequency expressions: n, w (varpi rate), O (node rate), S (Sun's mean motion around the planet)
const NS = { 4: 0.5240207766, 6: 0.0334597339, 9: 0.003964 }[id[0]] * D2R;
function freq(expr) { return Function('n', 'w', 'O', 'S', 'T', `return ${expr}`)(model.n, model.wd, model.Od, NS, 22.5769768 * D2R); }
const stages = opts.stages || [100, 400, 1500, 5000, 15000, 60000];
for (const W of stages) {
  const d = all.filter((x) => Math.abs(x.t) <= W);
  let free = fr('a', 'k', 'h', 'p', 'q', 'L0', 'n');
  if (W >= 400) free.push(...fr('wd', 'Od'));
  if (W >= 1500) free.push(...fr('ra', 'dec'));
  if (W >= 5000 && opts.c2 !== false) free.push(...fr('c2'));
  if (W >= 15000 && opts.c3) free.push(...fr('c3'));
  if (W >= (opts.libAt || 5000) && opts.lib && model.lib.length === 0) {
    model.lib = opts.lib.map((P) => [0, 0, typeof P === 'string' ? freq(P) : 2 * Math.PI / P]);
    model.kinds = opts.kinds || opts.lib.map(() => 0);
    const base = 13;
    const libFree = model.lib.flatMap((_, i) => [base + 3 * i, base + 3 * i + 1]);
    model = lm(model, d, [...free, ...libFree], steps(model.lib.length));
  }
  const libFree = model.lib.flatMap((_, i) => [13 + 3 * i, 14 + 3 * i, ...(opts.fixNu ? [] : [15 + 3 * i])]);
  model = lm(model, d, [...free, ...libFree], steps(model.lib.length), { iters: 80 });
  console.log(` stage ${W} (${d.length} pts)`);
  report('fit', d);
}
report('VAL', val);
fs.writeFileSync(`${process.env.MOONFIT_OUT || '.'}/model_${id}${opts.tag || ''}.json`, JSON.stringify(model));
if (opts.resid) {
  // along-track residual (deg) vs time for diagnosis
  const rows = [...all, ...val].sort((a, b) => a.t - b.t).map((d) => {
    const p = modelPos(model, d.t);
    const rr = Math.hypot(...d.r);
    const dl = Math.atan2(Math.hypot(...[0, 1, 2].map((j) => 0)) , 1);
    // signed along-track via cross product with position, projected on orbit normal approx
    const c = [p[1] * d.r[2] - p[2] * d.r[1], p[2] * d.r[0] - p[0] * d.r[2], p[0] * d.r[1] - p[1] * d.r[0]];
    const Fm = frameFromPole(model.ra, model.dec);
    const s = (c[0] * Fm.P[0] + c[1] * Fm.P[1] + c[2] * Fm.P[2]) / (rr * Math.hypot(...p));
    return `${(2000 + d.t / 365.25).toFixed(4)} ${(Math.asin(s) / D2R).toFixed(5)} ${(Math.hypot(...p) - rr).toFixed(2)}`;
  });
  fs.writeFileSync(`${process.env.MOONFIT_OUT || '.'}/resid_${id}.txt`, rows.join('\n'));
}
