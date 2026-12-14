import fs from 'node:fs';
import { load, lm, errors, modelPos, shiftEpoch } from './lib.mjs';
const id = process.argv[2], tag = process.argv[3], segYears = +process.argv[4], extra = process.argv[5];
const g = JSON.parse(fs.readFileSync(`model_${id}${tag}.json`));
const fit = ['fitA', 'fitB', ...(extra ? extra.split(',') : [])].flatMap((f) => load(`${f}_${id}.txt`));
const val = ['val', 'burstb', 'burstc', ...(process.argv[6] ? process.argv[6].split(',') : [])].flatMap((f) => load(`${f}_${id}.txt`));
const T0 = -18262.5, T1 = 36525.5, L = segYears * 365.25;
const nseg = Math.ceil((T1 - T0) / L), len = (T1 - T0) / nseg;
const nl = g.lib.length;
const free = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, ...g.lib.flatMap((_, i) => [13 + 3 * i, 14 + 3 * i])];
const steps = [1e-7, 1e-7, 1e-3, 1e-7, 1e-7, 1e-9, 1e-7, 1e-7, 1e-9, 1e-7, 1e-11, 1e-15, 1e-20, ...g.lib.flatMap(() => [1e-7, 1e-7, 1e-11])];
const speed = g.n * g.a / 86400;
let worst = 0; const segs = [];
for (let s = 0; s < nseg; s++) {
  const a = T0 + s * len, b = a + len, tc = (a + b) / 2, mg = 0.1 * len;
  let m = shiftEpoch(g, tc); m.c3 = 0;
  const d = fit.filter((x) => x.t >= a - mg && x.t <= b + mg);
  m = lm(m, d, free, steps, { iters: 60 });
  const v = val.filter((x) => x.t >= a && x.t <= b);
  const e = errors(m, v, speed), ef = errors(m, d, speed);
  worst = Math.max(worst, e.max);
  console.log(`seg ${s} ${(2000 + a / 365.25).toFixed(1)}-${(2000 + b / 365.25).toFixed(1)} n=${d.length} fit max ${ef.max.toFixed(0)} val max ${e.max.toFixed(0)} km (${e.maxMin.toFixed(2)} min) nval=${v.length}`);
  segs.push({ a, b, m });
}
console.log('WORST', worst.toFixed(0), 'km', (worst / speed / 60).toFixed(2), 'min');
fs.writeFileSync(`segs_${id}.json`, JSON.stringify(segs));
