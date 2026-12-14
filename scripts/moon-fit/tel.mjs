import fs from 'node:fs';
const HZ = process.env.HORIZONS_DIR || './horizons/';
const parse = (f) => fs.readFileSync(HZ + f, 'utf8').split('\n').filter((l) => /^\s*24\d{5}\./.test(l)).map((l) => { const s = l.split(','); return { jd: +s[0], r: [+s[2], +s[3], +s[4]] }; });
const iso = (jd) => new Date(Math.round((jd - 2440587.5) * 86400) * 1000).toISOString().replace('.000Z', 'Z');
const B = { JWST: [-170, ['tel_JWST.txt']], SOHO: [-21, ['tel_SOHO.txt']], Gaia: [-139479, ['tel_Gaia1.txt', 'tel_Gaia2.txt']], Euclid: [-680, ['tel_Euclid.txt']], DSCOVR: [-78, ['tel_DSCOVR.txt']] };
const out = { source: 'NASA JPL Horizons API, fetched 2026-12-14: geometric geocentric vectors (centre 500@399, Earth body centre), ICRF (= astronomy-engine EQJ), km rounded to 1 km, UTC sample times. Spans run from launch/ephemeris start to the end of Horizons predicts.', bodies: {} };
for (const [name, [id, files]] of Object.entries(B)) {
  const segments = files.map((f) => {
    const d = parse(f);
    const step = Math.round((d[1].jd - d[0].jd) * 1e6) / 1e6;
    d.forEach((x, i) => { if (Math.abs(x.jd - d[0].jd - i * step) > 1e-5) throw new Error('uneven ' + f); });
    return { start: iso(d[0].jd), stepDays: step, km: d.map((x) => x.r.map(Math.round)) };
  });
  out.bodies[name] = { id, segments };
  console.log(name, segments.map((s) => `${s.start} +${s.km.length}x${s.stepDays}d -> ${iso(parse(files[segments.indexOf(s)]).at(-1).jd)}`).join(' | '));
}
let s = JSON.stringify(out);
fs.writeFileSync('/Users/darrenstevens/Dropbox/Darren/Websites/Claude/Code/Eclipse-Tracker/public/data/telescopes.json', s);
console.log('bytes', s.length);
