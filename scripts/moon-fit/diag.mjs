import fs from 'node:fs';
import { load, modelPos } from './lib.mjs';
const id = process.argv[2], tag = process.argv[3] || '';
const m = JSON.parse(fs.readFileSync(`model_${id}${tag}.json`));
const data = ['fitA', 'fitB', 'val'].flatMap((f) => load(`${f}_${id}.txt`));
const rows = data.map((d) => {
  const p = modelPos(m, d.t), p2 = modelPos(m, d.t + 1e-4);
  const v = p2.map((x, j) => x - p[j]);
  const R = p.map((x) => x / Math.hypot(...p));
  const Nn = [R[1] * v[2] - R[2] * v[1], R[2] * v[0] - R[0] * v[2], R[0] * v[1] - R[1] * v[0]];
  const nl = Math.hypot(...Nn); const N = Nn.map((x) => x / nl);
  const T = [N[1] * R[2] - N[2] * R[1], N[2] * R[0] - N[0] * R[2], N[0] * R[1] - N[1] * R[0]];
  const e = d.r.map((x, j) => x - p[j]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return { t: d.t, R: dot(e, R), T: dot(e, T), N: dot(e, N) };
});
const per = (comp) => {
  const out = [];
  for (let lp = Math.log(2); lp < Math.log(60000); lp += 0.002) {
    const P = Math.exp(lp), w = 2 * Math.PI / P;
    let cc = 0, ss = 0, cs = 0, yc = 0, ys = 0;
    for (const r of rows) { const c = Math.cos(w * r.t), s = Math.sin(w * r.t); cc += c * c; ss += s * s; cs += c * s; yc += r[comp] * c; ys += r[comp] * s; }
    const det = cc * ss - cs * cs; const A = (yc * ss - ys * cs) / det, B = (ys * cc - yc * cs) / det;
    out.push([P, Math.hypot(A, B)]);
  }
  out.sort((a, b) => b[1] - a[1]);
  const picked = [];
  for (const o of out) { if (picked.every((p) => Math.abs(Math.log(p[0] / o[0])) > 0.02)) picked.push(o); if (picked.length >= 8) break; }
  return picked.map(([P, A]) => `${P.toFixed(2)}d:${A.toFixed(0)}`).join('  ');
};
for (const c of ['R', 'T', 'N']) {
  const rms = Math.sqrt(rows.reduce((s, r) => s + r[c] ** 2, 0) / rows.length);
  console.log(c, 'rms', rms.toFixed(0), '|', per(c));
}
