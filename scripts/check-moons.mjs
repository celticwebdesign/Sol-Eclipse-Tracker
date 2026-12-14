// Checks the fitted moon orbit models (src/planets/moonOrbits.js) against independent
// JPL Horizons vectors in scripts/fixtures/horizons-moons.json (epochs not used in the fit).
// Prints the max position error per moon in km and as minutes of orbital motion, and
// exits non-zero if any moon exceeds its timing budget.
import fs from 'node:fs';
import { moonPositionTT } from '../src/planets/moonOrbits.js';

// Budget in minutes of along-track motion: tight for Phobos (fast, used for shadow timing).
const TARGET_MIN = { Phobos: 2 };
const DEFAULT_TARGET_MIN = 10;

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/horizons-moons.json', import.meta.url), 'utf8'));
let failures = 0;

for (const [name, { vectors }] of Object.entries(fixture.moons)) {
  let maxKm = 0, maxMin = 0;
  for (const [jd, x, y, z] of vectors) {
    const t = jd - 2451545.0; // TDB ≈ TT days from J2000
    const p = moonPositionTT(name, t);
    const err = Math.hypot(p.x - x, p.y - y, p.z - z);
    // Local orbital speed from the model (km/s), to express the error as time.
    const q = moonPositionTT(name, t + 1 / 1440);
    const speed = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 60;
    const min = err / speed / 60;
    maxKm = Math.max(maxKm, err);
    maxMin = Math.max(maxMin, min);
  }
  const target = TARGET_MIN[name] ?? DEFAULT_TARGET_MIN;
  const ok = maxMin <= target;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} max ${maxKm.toFixed(1).padStart(7)} km  ${maxMin.toFixed(2).padStart(5)} min  (target ${target} min, ${vectors.length} epochs)`);
}

if (failures) {
  console.log(`${failures} moon(s) over budget`);
  process.exit(1);
}
console.log('All moons within budget');
