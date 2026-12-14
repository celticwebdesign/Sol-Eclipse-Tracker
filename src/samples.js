// Hourly cache of shadow geometry, filled a little each frame so the page never stalls.
import { positions, solarGeometry, lunarGeometry } from './model.js';

const HOUR = 3600e3;
const cache = new Map();
const MAX_ENTRIES = 20000;

function compute(h) {
  const { sun, moon } = positions(new Date(h * HOUR));
  const s = solarGeometry(sun, moon);
  const l = lunarGeometry(sun, moon);
  return {
    t: h * HOUR,
    solar: { facing: s.facing, miss: s.miss, right: s.right, up: s.up, rP: s.rP, rU: s.rU, status: s.status },
    lunar: { facing: l.facing, miss: l.miss, right: l.right, up: l.up, rP: l.rP, rU: l.rU, status: l.status },
  };
}

let budget = 0;
/** Call once per frame to set how many new samples may be computed this frame. */
export function resetBudget(n = 300) { budget = n; }

/** Sample for hour index h, or null if not computed yet and the frame budget is spent. */
export function sampleHour(h, force = false) {
  let s = cache.get(h);
  if (s) return s;
  if (!force && budget <= 0) return null;
  budget--;
  s = compute(h);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(h, s);
  return s;
}

export const hourIndex = (ms) => Math.floor(ms / HOUR);
export { HOUR };
