import fs from 'node:fs';
import { load, lm, modelPos } from './lib.mjs';
const id = process.argv[2];
const D2R = Math.PI / 180;
let m = JSON.parse(fs.readFileSync(`model_${id}.json`));
const terms = JSON.parse(process.argv[3] || '[]'); // [[freqDegPerDay, kind],...]
m.lib = terms.map(([f]) => [0, 0, f * D2R]); m.kinds = terms.map(([, k]) => k);
m.c2 = 0; m.c3 = 0;
const data = load(`dense_${id}.txt`);
const tc = data[0].t + (data.at(-1).t - data[0].t) / 2;
const free = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, ...terms.flatMap((_, i) => [13 + 3 * i, 14 + 3 * i])];
const steps = [1e-7, 1e-7, 1e-3, 1e-7, 1e-7, 1e-9, 1e-7, 1e-7, 1e-9, 1e-7, 1e-11, 1e-15, 1e-20, ...terms.flatMap(() => [1e-7, 1e-7, 1e-11])];
m = lm(m, data, free, steps, { iters: 100 });
const rows = data.map((d) => {
  const p = modelPos(m, d.t), p2 = modelPos(m, d.t + 1e-4);
  const v = p2.map((x, j) => x - p[j]); const R = p.map((x) => x / Math.hypot(...p));
  const Nn = [R[1] * v[2] - R[2] * v[1], R[2] * v[0] - R[0] * v[2], R[0] * v[1] - R[1] * v[0]];
  const N = Nn.map((x) => x / Math.hypot(...Nn));
  const T = [N[1] * R[2] - N[2] * R[1], N[2] * R[0] - N[0] * R[2], N[0] * R[1] - N[1] * R[0]];
  const e = d.r.map((x, j) => x - p[j]); const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return { t: d.t, R: dot(e, R), T: dot(e, T), N: dot(e, N), E: Math.hypot(...e) };
});
console.log('max', Math.max(...rows.map((r) => r.E)).toFixed(0), 'n(deg/d)', (m.n / D2R).toFixed(5));
for (const c of ['R', 'T', 'N']) {
  const out = [];
  for (let f = 0.002; f < 60; f *= 1.0005) {
    const w = f * D2R; let cc = 0, ss = 0, cs = 0, yc = 0, ys = 0;
    for (const r of rows) { const co = Math.cos(w * r.t), s = Math.sin(w * r.t); cc += co * co; ss += s * s; cs += co * s; yc += r[c] * co; ys += r[c] * s; }
    const det = cc * ss - cs * cs; out.push([f, Math.hypot((yc * ss - ys * cs) / det, (ys * cc - yc * cs) / det)]);
  }
  // local maxima
  const pk = out.filter((o, i) => i > 0 && i < out.length - 1 && o[1] > out[i - 1][1] && o[1] >= out[i + 1][1]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(c, 'rms', Math.sqrt(rows.reduce((s, r) => s + r[c] ** 2, 0) / rows.length).toFixed(0), '|', pk.map(([f, A]) => `${f.toFixed(4)}°/d:${A.toFixed(0)}`).join('  '));
}
