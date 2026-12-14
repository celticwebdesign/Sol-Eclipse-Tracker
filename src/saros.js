// Saros series numbers from lunation counts. Pure maths, no dependencies.
//
// Every eclipse falls at a whole lunation number L (new moons for solar, full moons for lunar).
// Two cycles organise them (G. van den Bergh's saros–inex scheme, used by NASA's catalogues):
//   saros = 223 lunations (~18.03 years): the next eclipse in the SAME series;
//   inex  = 358 lunations (~28.95 years): the eclipse in the NEXT series (number + 1).
// Since gcd(223, 358) = 1, any lunation offset d = L - L0 from an anchor eclipse can be written
// d = 223·i + 358·j, and the series number is S0 + j. That fixes j only modulo 223, because
// (i + 358, j - 223) gives the same d. The right choice is the one where the Moon's distance from
// its node stays small: each saros step moves the eclipse ~0.48° along the node and each inex
// step (which swaps nodes) ~0.07°. Measured from the anchor, every eclipse NASA lists for
// -1999…3000 has a drift within ±32°, while the other choices are ~187° further off. That picks j
// unambiguously.
//
// Anchors (series number at one lunation) come from NASA's Five Millennium Catalogs
// (eclipse.gsfc.nasa.gov/SEcat5, LEcat5); scripts/check-catalogue.mjs verifies the result against
// many more NASA entries across the whole range.

export const SAROS_LUNATIONS = 223;
export const INEX_LUNATIONS = 358;
/** 358·38 = 13604 = 61·223 + 1, so 38 is the inverse of the inex modulo 223. */
const INEX_INVERSE_MOD_SAROS = 38;

// Mean synodic and draconic months (days), and the epoch of Meeus' lunation k = 0:
// the new moon of 2000 January 6 (JDE 2451550.09766, Terrestrial Time).
export const SYNODIC_MONTH = 29.530588861;
const DRACONIC_MONTH = 27.212220817;
const K0_JDE = 2451550.09766;

/**
 * Lunation number of an eclipse, the same numbering as NASA's "Luna Num" column:
 * Meeus' k for new moons (solar), floor(k) for full moons (lunar; k = n + 0.5).
 * jdTT: Julian Day (Terrestrial Time) of the eclipse peak. A real eclipse stays within a day or so
 * of the mean syzygy, far inside the ±14.8 days that rounding allows; checked against every NASA
 * entry for -1999…3000 (see scripts/check-catalogue.mjs).
 */
export function lunationNumber(jdTT, type) {
  const x = (jdTT - K0_JDE) / SYNODIC_MONTH;
  return type === 'lunar' ? Math.round(x - 0.5) : Math.round(x);
}

// Anchor eclipses, read from NASA's catalogues:
//   solar 2000 Feb 05 (partial): Luna Num 1, Saros 150   (SEcat5/SE1901-2000.html)
//   lunar 2000 Jan 21 (total):   Luna Num 0, Saros 124   (LEcat5/LE1901-2000.html)
export const SAROS_ANCHORS = {
  solar: { lunation: 1, saros: 150 },
  lunar: { lunation: 0, saros: 124 },
};

// Drift of the Moon's argument of latitude (degrees) per saros and per inex (node swap removed).
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const F_PER_LUNATION = 360 * (SYNODIC_MONTH / DRACONIC_MONTH);
const DRIFT_SAROS = wrap180(SAROS_LUNATIONS * F_PER_LUNATION); // ≈ -0.48°
const DRIFT_INEX = wrap180(INEX_LUNATIONS * F_PER_LUNATION - 180); // ≈ +0.07°

const mod = (a, n) => ((a % n) + n) % n;

/**
 * Decomposes a lunation offset into saros steps i and inex steps j (d = 223 i + 358 j),
 * choosing the pair that keeps the node drift smallest. Returns { i, j, drift } (drift in degrees,
 * relative to the anchor eclipse).
 */
export function sarosInex(d) {
  const j0 = mod(INEX_INVERSE_MOD_SAROS * d, SAROS_LUNATIONS);
  const i0 = (d - INEX_LUNATIONS * j0) / SAROS_LUNATIONS;
  // Alternatives: (i0 + 358 n, j0 - 223 n). Drift is linear in n; pick n nearest zero drift.
  const step = INEX_LUNATIONS * DRIFT_SAROS - SAROS_LUNATIONS * DRIFT_INEX;
  const n = Math.round(-(i0 * DRIFT_SAROS + j0 * DRIFT_INEX) / step);
  const i = i0 + INEX_LUNATIONS * n, j = j0 - SAROS_LUNATIONS * n;
  return { i, j, drift: i * DRIFT_SAROS + j * DRIFT_INEX };
}

/** Saros series number of an eclipse of `type` ('solar' | 'lunar') at lunation number L. */
export function sarosNumber(L, type) {
  const a = SAROS_ANCHORS[type];
  return a.saros + sarosInex(L - a.lunation).j;
}

/** Same, straight from the peak's Julian Day (TT). */
export function sarosOf(jdTT, type) {
  return sarosNumber(lunationNumber(jdTT, type), type);
}
