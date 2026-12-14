import { load } from './lib.mjs';
import { moonPositionTT, moonPosition, MOON_ORBITS_VALID } from '/Users/darrenstevens/Dropbox/Darren/Websites/Claude/Code/Eclipse-Tracker/src/planets/moonOrbits.js';
import fs from 'node:fs';
const M = { Phobos: '401', Deimos: '402', Mimas: '601', Enceladus: '602', Tethys: '603', Dione: '604', Rhea: '605', Titan: '606', Iapetus: '608', Charon: '901' };
for (const [name, id] of Object.entries(M)) {
  const files = ['val', 'burstb', 'burstc', 'fitA', 'fitB', 'bursta', 'val2', 'dense'].filter((f) => fs.existsSync(`../horizons/${f}_${id}.txt`));
  const res = {};
  let speed;
  for (const f of files) {
    let mx = 0;
    for (const d of load(`${f}_${id}.txt`)) {
      const p = moonPositionTT(name, d.t);
      mx = Math.max(mx, Math.hypot(p.x - d.r[0], p.y - d.r[1], p.z - d.r[2]));
    }
    res[f] = mx;
  }
  const d0 = load(`bursta_${id}.txt`); const p0 = moonPositionTT(name, d0[0].t), p1 = moonPositionTT(name, d0[0].t + 0.01);
  speed = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) / 864; // km/s approx
  const mx = Math.max(...Object.values(res));
  console.log(name.padEnd(10), Object.entries(res).map(([k, v]) => `${k}:${v.toFixed(0)}`).join(' '), `| max ${mx.toFixed(0)} km = ${(mx / speed / 60).toFixed(2)} min`);
}
console.log(moonPosition('Titan', new Date()), moonPosition('Titan', new Date('2026-12-14T00:00:00Z')));
