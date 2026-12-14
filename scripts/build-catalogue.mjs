// Builds public/data/eclipses.json: every solar and lunar eclipse from -1999 Jan 1 (Julian) to
// 3000 Dec 31, the same span as NASA's Five Millennium Canons, found with astronomy-engine's
// global eclipse searches, plus Saros series numbers and each eclipse's place in its series.
//
//   npm run build:catalogue
//
// File format (column arrays, one per field; see src/catalogue.js for the decoder):
//   solar: t (peak, Unix ms UT), k (kind letters: P partial, A annular, T total),
//          d (shadow-axis distance from Earth's centre, km), lat/lon (centre, degrees; null when
//          partial), s (Saros series), m (member number within the series, 1-based)
//   lunar: t, k (N penumbral, P partial, T total), o (obscuration), sp/sa/st (semi-durations of
//          the penumbral/partial/total phases, minutes), s, m
//   series.solar / series.lunar: { saros: [count, truncated, gaps?] }, truncated = 0 none, 1 the
//          series continues before the range start, 2 after the range end, 3 both; gaps (only when
//          non-zero) = members the search did not find between the first and last one.
//          Member numbers count saros steps from the series' first eclipse inside the range, so
//          for truncated series they are not the series' full numbering (NASA numbers members from
//          the very first one), and where NASA and astronomy-engine disagree about marginal
//          eclipses at a series' start the numbering is offset (see src/catalogue.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Astronomy from 'astronomy-engine';
import { fromCalendar, DAY_MS } from '../src/dates.js';
import { lunationNumber, sarosNumber, SAROS_LUNATIONS, SYNODIC_MONTH } from '../src/saros.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'public/data/eclipses.json');

const START_MS = fromCalendar(-1999, 1, 1); // Julian calendar, as NASA's catalogues
const END_MS = fromCalendar(3001, 1, 1); // Gregorian; exclusive
// Search a little more than one saros beyond each end, only to tell whether a series continues.
const MARGIN_MS = (SAROS_LUNATIONS * SYNODIC_MONTH + 40) * DAY_MS;

const KIND_CODE = { partial: 'P', annular: 'A', total: 'T', penumbral: 'N' };
const r = (x, dp) => (x === undefined || x === null ? null : Math.round(x * 10 ** dp) / 10 ** dp);

function search(type) {
  const first = type === 'solar' ? Astronomy.SearchGlobalSolarEclipse : Astronomy.SearchLunarEclipse;
  const next = type === 'solar' ? Astronomy.NextGlobalSolarEclipse : Astronomy.NextLunarEclipse;
  const out = [];
  let e = first(new Date(START_MS - MARGIN_MS));
  while (e.peak.date.getTime() < END_MS + MARGIN_MS) {
    const ms = Math.round(e.peak.date.getTime());
    const L = lunationNumber(e.peak.tt + 2451545.0, type);
    out.push({ e, ms, L, saros: sarosNumber(L, type), inRange: ms >= START_MS && ms < END_MS });
    e = next(e.peak);
  }
  return out;
}

function columns(type, list) {
  const inRange = list.filter((x) => x.inRange);
  // Member numbers count saros steps (223 lunations) from the series' first eclipse in the range,
  // so a member the search misses (a marginal eclipse) leaves a gap instead of renumbering the
  // rest. Count = last member number. Truncation is read from the search margins.
  const series = {};
  for (const x of list) {
    const s = (series[x.saros] ??= { first: null, last: null, found: 0, before: false, after: false });
    if (x.inRange) {
      s.first ??= x.L;
      s.last = x.L;
      s.found++;
    } else if (x.ms < START_MS) s.before = true;
    else s.after = true;
  }
  for (const x of inRange) x.member = 1 + (x.L - series[x.saros].first) / SAROS_LUNATIONS;
  const seriesOut = {};
  for (const [k, s] of Object.entries(series)) {
    if (s.first === null) continue;
    const count = 1 + (s.last - s.first) / SAROS_LUNATIONS;
    seriesOut[k] = [count, (s.before ? 1 : 0) + (s.after ? 2 : 0)];
    if (s.found !== count) seriesOut[k].push(count - s.found); // members missing inside the run
  }
  const col = (f) => inRange.map(f);
  const base = {
    t: col((x) => x.ms),
    k: inRange.map((x) => KIND_CODE[x.e.kind]).join(''),
  };
  const extra = type === 'solar'
    ? {
      d: col((x) => r(x.e.distance, 0)),
      lat: col((x) => r(x.e.latitude, 2)),
      lon: col((x) => r(x.e.longitude, 2)),
    }
    : {
      o: col((x) => r(x.e.obscuration, 4)),
      sp: col((x) => r(x.e.sd_penum, 1)),
      sa: col((x) => r(x.e.sd_partial, 1)),
      st: col((x) => r(x.e.sd_total, 1)),
    };
  return { cols: { ...base, ...extra, s: col((x) => x.saros), m: col((x) => x.member) }, series: seriesOut };
}

const t0 = Date.now();
const solar = columns('solar', search('solar'));
const lunar = columns('lunar', search('lunar'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/astronomy-engine/package.json'), 'utf8'));

const data = {
  format: 1,
  source: `astronomy-engine ${pkg.version} (SearchGlobalSolarEclipse / SearchLunarEclipse), Espenak–Meeus ΔT`,
  range: { startMs: START_MS, endMs: END_MS, label: '-1999 Jan 1 (Julian) to 3000 Dec 31' },
  generated: new Date().toISOString(),
  solar: solar.cols,
  lunar: lunar.cols,
  series: { solar: solar.series, lunar: lunar.series },
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const json = JSON.stringify(data);
fs.writeFileSync(outFile, json);

const count = (s) => [...s].reduce((a, c) => ((a[c] = (a[c] || 0) + 1), a), {});
const { gzipSync } = await import('node:zlib');
console.log(`Solar ${solar.cols.t.length}`, count(solar.cols.k));
console.log(`Lunar ${lunar.cols.t.length}`, count(lunar.cols.k));
const trunc = (s) => Object.values(s).filter(([, f]) => f).length;
const gaps = (s) => Object.values(s).filter((v) => v[2]).length;
console.log(`Series: solar ${Object.keys(solar.series).length} (${trunc(solar.series)} truncated, ${gaps(solar.series)} with gaps), lunar ${Object.keys(lunar.series).length} (${trunc(lunar.series)} truncated, ${gaps(lunar.series)} with gaps)`);
console.log(`Wrote ${path.relative(root, outFile)}: ${(json.length / 1024).toFixed(0)} KB raw, ${(gzipSync(json).length / 1024).toFixed(0)} KB gzipped, in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
