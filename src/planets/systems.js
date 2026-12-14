// Planet systems: physical data and where each moon's position comes from.
// Radii in km (IAU / JPL mean values). Positions are planet-centred, km, ICRF/EQJ.
import * as Astronomy from 'astronomy-engine';

const KM = Astronomy.KM_PER_AU;

// Fitted orbits for Mars, Saturn and Pluto moons (built from JPL Horizons) are loaded lazily.
// import.meta.glob (Vite) returns {} if the file isn't there, so the app still runs without it.
// In Node (check scripts) import.meta.glob doesn't exist: scripts call setFittedOrbits() instead.
const fittedModules = typeof import.meta.glob === 'function' ? import.meta.glob('./moonOrbits.js') : {};
let fitted = null;
export async function loadFittedOrbits() {
  const loader = fittedModules['./moonOrbits.js'];
  if (!loader) return null;
  fitted = await loader();
  return fitted;
}
export const fittedReady = () => fitted !== null;
export function setFittedOrbits(mod) { fitted = mod; }

function jupiterMoons(date) {
  const m = Astronomy.JupiterMoons(Astronomy.MakeTime(date));
  const v = (s) => ({ x: s.x * KM, y: s.y * KM, z: s.z * KM });
  return { Io: v(m.io), Europa: v(m.europa), Ganymede: v(m.ganymede), Callisto: v(m.callisto) };
}

function fittedMoons(names) {
  return (date) => {
    if (!fitted) return null;
    const out = {};
    for (const n of names) out[n] = fitted.moonPosition(n, date);
    return out;
  };
}

export const SYSTEMS = {
  mars: {
    id: 'mars', name: 'Mars', body: Astronomy.Body.Mars,
    radiusKm: 3396.2, polarRadiusKm: 3376.2,
    colors: { base: '#b5562f', band: '#8f3f22', light: '#d98a5a' },
    moons: [
      { name: 'Phobos', radiusKm: 11.08, color: '#7d746c' },
      { name: 'Deimos', radiusKm: 6.2, color: '#9a8f84' },
    ],
    positions: fittedMoons(['Phobos', 'Deimos']),
    source: 'fitted',
    intro: "Mars has two tiny moons. Phobos is too small to cover the Sun, so from Mars its \"eclipses\" are quick transits: a dark blob crossing the Sun in well under a minute.",
  },
  jupiter: {
    id: 'jupiter', name: 'Jupiter', body: Astronomy.Body.Jupiter,
    radiusKm: 71492, polarRadiusKm: 66854,
    colors: { base: '#d8b98f', band: '#a9764d', light: '#efe0c4', spot: '#c0583a' },
    moons: [
      { name: 'Io', radiusKm: 1821.6, color: '#e8d15a' },
      { name: 'Europa', radiusKm: 1560.8, color: '#d9cbb0' },
      { name: 'Ganymede', radiusKm: 2631.2, color: '#9c8f80' },
      { name: 'Callisto', radiusKm: 2410.3, color: '#6f655c' },
    ],
    positions: jupiterMoons,
    source: 'astronomy-engine',
    intro: "Jupiter is barely tilted, so its big moons pass through its shadow almost every orbit (Io every 1.8 days), and their shadows cross Jupiter's clouds as black dots.",
  },
  saturn: {
    id: 'saturn', name: 'Saturn', body: Astronomy.Body.Saturn,
    radiusKm: 60268, polarRadiusKm: 54364,
    rings: { innerKm: 74658, outerKm: 136775 },
    colors: { base: '#e3cf9c', band: '#c4a66a', light: '#f3e6c3' },
    moons: [
      { name: 'Mimas', radiusKm: 198.2, color: '#c9c5bd' },
      { name: 'Enceladus', radiusKm: 252.1, color: '#f4f6f8' },
      { name: 'Tethys', radiusKm: 531.1, color: '#dcd9d2' },
      { name: 'Dione', radiusKm: 561.4, color: '#cfcac0' },
      { name: 'Rhea', radiusKm: 763.8, color: '#c7c1b6' },
      { name: 'Titan', radiusKm: 2574.7, color: '#d79b45' },
      { name: 'Iapetus', radiusKm: 734.5, color: '#8b7e6c' },
    ],
    positions: fittedMoons(['Mimas', 'Enceladus', 'Tethys', 'Dione', 'Rhea', 'Titan', 'Iapetus']),
    source: 'fitted',
    intro: "Saturn is tilted 27°, so its moons only cast shadows on it (and pass through its shadow) in the years around its equinoxes, about every 15 years.",
  },
  pluto: {
    id: 'pluto', name: 'Pluto', body: Astronomy.Body.Pluto,
    radiusKm: 1188.3, polarRadiusKm: 1188.3,
    colors: { base: '#c9a27e', band: '#9c6e4c', light: '#efe2cf' },
    moons: [{ name: 'Charon', radiusKm: 606.0, color: '#a49d97' }],
    positions: fittedMoons(['Charon']),
    source: 'fitted',
    intro: "Pluto and Charon take turns eclipsing each other, but only in rare multi-year seasons twice per 248-year orbit (the last ran 1985–1990).",
  },
};
