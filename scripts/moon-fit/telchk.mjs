import fs from 'node:fs';
import { prepareTelescopes, telescopePosition, telescopeSpan } from '/Users/darrenstevens/Dropbox/Darren/Websites/Claude/Code/Eclipse-Tracker/src/telescopes.js';
const data = prepareTelescopes(JSON.parse(fs.readFileSync('/Users/darrenstevens/Dropbox/Darren/Websites/Claude/Code/Eclipse-Tracker/public/data/telescopes.json')));
for (const n of Object.keys(data.bodies)) {
  const rows = fs.readFileSync(`../horizons/telchk_${n}.txt`, 'utf8').split('\n').filter((l) => /^\s*24\d{5}\./.test(l));
  const errs = rows.map((l) => { const s = l.split(','); const t = (+s[0] - 2440587.5) * 86400000; const p = telescopePosition(data, n, t); const r = Math.hypot(+s[2], +s[3], +s[4]); return p ? `${Math.hypot(p.x - s[2], p.y - s[3], p.z - s[4]).toFixed(1)}/${(r/1e3).toFixed(0)}k` : 'null'; });
  console.log(n, telescopeSpan(data, n).map((d) => d.toISOString().slice(0, 10)).join('..'), errs.join(' '));
}
console.log(telescopePosition(data, 'JWST', new Date('2020-01-01')), telescopePosition(data, 'JWST', new Date()));
