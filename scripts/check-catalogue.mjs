// Checks public/data/eclipses.json (npm run build:catalogue) and the helpers that go with it:
//   1. calendar helpers (src/dates.js) self-test
//   2. catalogue structure and totals against NASA's Five Millennium Canons
//   3. Saros numbers (src/saros.js) against NASA catalogue entries across the whole range,
//      and series membership for a few series against NASA's Saros pages
//   4. the famous-eclipse list (src/famous.js): each matches a catalogue entry; solar claims of
//      totality are tested against src/path.js; lunar ones for the Moon being up at the place.
//
//   npm run check:catalogue          (VERBOSE=1 for more detail)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Astronomy from 'astronomy-engine';
import { decodeCatalogue } from '../src/catalogue.js';
import { formatDate, toIsoLike, parseIsoLike, yearOf, fromCalendar, toCalendar, msToJD, jdToMs, DAY_MS } from '../src/dates.js';
import { lunationNumber, sarosNumber, SAROS_LUNATIONS, SYNODIC_MONTH } from '../src/saros.js';
import { FAMOUS_ECLIPSES } from '../src/famous.js';
import { eclipsePath } from '../src/path.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const verbose = !!process.env.VERBOSE;
let failures = 0;
const fail = (msg) => { failures++; console.log('  FAIL', msg); };
const ok = (cond, msg) => { if (!cond) fail(msg); };
const head = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------------------------------------
head('Calendar helpers (src/dates.js)');
{
  // JD 2451545.0 = 2000 Jan 1 12:00 TT/UT (Gregorian); JD 0 = -4712 Jan 1 12:00 Julian.
  ok(msToJD(fromCalendar(2000, 1, 1, 12)) === 2451545, 'JD of 2000-01-01T12:00');
  ok(msToJD(fromCalendar(-4712, 1, 1, 12)) === 0, 'JD 0 is Julian -4712 Jan 1 noon');
  ok(toIsoLike(jdToMs(0)) === '-4712-01-01T12:00Z', `JD 0 → ${toIsoLike(jdToMs(0))}`);
  // Julian Thursday 4 Oct 1582 is followed by Gregorian Friday 15 Oct 1582.
  const oct4 = fromCalendar(1582, 10, 4, 12);
  ok(formatDate(oct4) === '4 Oct 1582 (Julian)', `1582-10-04 → ${formatDate(oct4)}`);
  ok(formatDate(oct4 + DAY_MS) === '15 Oct 1582', `next day → ${formatDate(oct4 + DAY_MS)}`);
  ok(new Date(oct4 + DAY_MS).toISOString().startsWith('1582-10-15'), 'Gregorian side agrees with JS Date');
  // Years 0–99 (where Date.UTC goes wrong) and BC labels.
  ok(formatDate(fromCalendar(0, 6, 1)) === '1 Jun 1 BC (Julian)', 'year 0 = 1 BC');
  ok(formatDate(fromCalendar(33, 4, 3)) === '3 Apr AD 33 (Julian)', 'AD 33');
  ok(formatDate(parseIsoLike('-0584-05-28T15:00Z'), { withTime: true }) === '28 May 585 BC, 15:00 UT (Julian)', 'Thales date formats');
  ok(yearOf(parseIsoLike('-1999-01-01T00:00Z')) === -1999 && yearOf(parseIsoLike('3000-12-31T23:59Z')) === 3000, 'yearOf at range ends');
  ok(toIsoLike(Date.parse('2027-08-02T10:07Z')) === '2027-08-02T10:07Z', 'modern dates match ISO 8601');
  ok(Number.isNaN(parseIsoLike('2001-02-29')) && !Number.isNaN(parseIsoLike('-0004-02-29')) && Number.isNaN(parseIsoLike('nonsense')), 'invalid dates rejected');
  ok(parseIsoLike('-0584-05-28T15:00Z', { calendar: 'gregorian' }) - parseIsoLike('-0584-05-28T15:00Z') === 6 * DAY_MS, 'Julian vs proleptic Gregorian offset in 585 BC is 6 days');
  // Round trips across the whole range, minute precision, both calendars.
  let bad = 0;
  for (let ms = fromCalendar(-1999, 1, 1); ms < fromCalendar(3001, 1, 1); ms += 997 * 3600e3 + 7 * 60e3) {
    const m = Math.round(ms / 60e3) * 60e3;
    for (const calendar of ['auto', 'gregorian', 'julian']) {
      if (parseIsoLike(toIsoLike(m, { calendar }), { calendar }) !== m) bad++;
    }
    const c = toCalendar(m);
    if (fromCalendar(c.year, c.month, c.day, c.hour, c.minute) !== m) bad++;
  }
  ok(bad === 0, `${bad} round-trip failures`);
  console.log(`  ok: JD pairs, 1582 reform, BC labels, round trips -1999…3000 (${bad} failures)`);
}

// ---------------------------------------------------------------------------------------------
head('Catalogue structure and totals');
const json = JSON.parse(fs.readFileSync(path.join(root, 'public/data/eclipses.json'), 'utf8'));
const list = decodeCatalogue(json);
const solar = list.filter((e) => e.type === 'solar');
const lunar = list.filter((e) => e.type === 'lunar');
{
  const { startMs, endMs } = json.range;
  ok(list.every((e, i) => i === 0 || e.peak >= list[i - 1].peak), 'sorted by peak');
  ok(list.every((e) => e.peak >= startMs && e.peak < endMs), 'all peaks inside the range');
  ok(formatDate(startMs) === '1 Jan 2000 BC (Julian)' && formatDate(endMs - 1) === '31 Dec 3000', `range ${formatDate(startMs)} – ${formatDate(endMs - 1)}`);
  const kinds = (arr) => arr.reduce((a, e) => ((a[e.kind] = (a[e.kind] || 0) + 1), a), {});
  const ks = kinds(solar), kl = kinds(lunar);
  ok(solar.every((e) => ['partial', 'annular', 'total'].includes(e.kind) && Number.isFinite(e.distanceKm) && (e.kind === 'partial' || (Number.isFinite(e.lat) && Number.isFinite(e.lon)))), 'solar fields');
  ok(lunar.every((e) => ['penumbral', 'partial', 'total'].includes(e.kind) && [e.obscuration, e.sdPenumMin, e.sdPartialMin, e.sdTotalMin].every(Number.isFinite)), 'lunar fields');
  ok(list.every((e) => Number.isInteger(e.saros) && e.sarosMember >= 1 && e.sarosMember <= e.sarosCount), 'saros fields');

  // NASA Five Millennium Canon totals, -1999 to +3000 (read from
  // eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html and LEcat5/LEcatalog.html).
  // astronomy-engine has no "hybrid" kind: hybrids come out as total (or annular), so compare
  // central (A+T+H) and partial separately.
  const NASA = { solar: { all: 11898, P: 4200, A: 3956, T: 3173, H: 569 }, lunar: { all: 12064, N: 4378, P: 4207, T: 3479 } };
  const pct = (a, b) => (100 * (a - b) / b).toFixed(2) + '%';
  const central = (ks.annular || 0) + (ks.total || 0);
  const nasaCentral = NASA.solar.A + NASA.solar.T + NASA.solar.H;
  console.log(`  solar ${solar.length} vs NASA ${NASA.solar.all} (${pct(solar.length, NASA.solar.all)}); partial ${ks.partial} vs ${NASA.solar.P} (${pct(ks.partial, NASA.solar.P)}); annular+total ${central} vs A+T+H ${nasaCentral} (${pct(central, nasaCentral)}) [annular ${ks.annular}, total ${ks.total}]`);
  console.log(`  lunar ${lunar.length} vs NASA ${NASA.lunar.all} (${pct(lunar.length, NASA.lunar.all)}); penumbral ${kl.penumbral} vs ${NASA.lunar.N} (${pct(kl.penumbral, NASA.lunar.N)}); partial ${kl.partial} vs ${NASA.lunar.P} (${pct(kl.partial, NASA.lunar.P)}); total ${kl.total} vs ${NASA.lunar.T} (${pct(kl.total, NASA.lunar.T)})`);
  const within = (a, b, frac, what) => ok(Math.abs(a - b) <= frac * b, `${what}: ${a} vs NASA ${b} (more than ${(frac * 100).toFixed(1)}% apart)`);
  within(solar.length, NASA.solar.all, 0.005, 'solar total');
  within(lunar.length, NASA.lunar.all, 0.005, 'lunar total');
  within(ks.partial, NASA.solar.P, 0.04, 'solar partial');
  within(central, nasaCentral, 0.02, 'solar annular+total');
  for (const [k, n] of [['penumbral', 'N'], ['partial', 'P'], ['total', 'T']]) within(kl[k], NASA.lunar[n], 0.03, `lunar ${k}`);
}

// ---------------------------------------------------------------------------------------------
head('Saros numbers against NASA catalogue entries');
// Rows copied from NASA's Five Millennium Catalogs (SEcat5 / LEcat5 century pages):
// calendar date (Julian before 1582) and time of greatest eclipse in TD, ΔT (s), "Luna Num", Saros.
const SE = 'https://eclipse.gsfc.nasa.gov/SEcat5/', LE = 'https://eclipse.gsfc.nasa.gov/LEcat5/';
const ANCHORS = [
  ['solar', '-1999-06-12T03:14:51', 46438, -49456, 5, 'T', SE + 'SE-1999--1900.html'],
  ['solar', '-1374-05-03T13:52:19', 32475, -41727, 16, 'T', SE + 'SE-1399--1300.html'],
  ['solar', '-1177-04-16T17:57:28', 28590, -39291, 39, 'T', SE + 'SE-1199--1100.html'],
  ['solar', '-0762-06-15T14:07:32', 21211, -34156, 44, 'T', SE + 'SE-0799--0700.html'],
  ['solar', '-0584-05-28T19:28:50', 18384, -31955, 57, 'T', SE + 'SE-0599--0500.html'],
  ['solar', '0033-03-19T13:40:16', 10202, -24326, 59, 'T', SE + 'SE0001-0100.html'],
  ['solar', '0968-12-22T09:58:17', 1741, -12752, 115, 'T', SE + 'SE0901-1000.html'],
  ['solar', '1919-05-29T13:08:55', 21, -997, 136, 'T', SE + 'SE1901-2000.html'],
  ['solar', '2017-08-21T18:26:40', 70, 218, 145, 'T', SE + 'SE2001-2100.html'],
  ['solar', '2754-07-12T11:11:56', 2766, 9332, 158, 'T', SE + 'SE2701-2800.html'],
  ['solar', '2999-05-06T23:23:57', 4417, 12360, 154, 'T', SE + 'SE2901-3000.html'],
  ['solar', '3000-10-19T16:10:16', 4428, 12378, 169, 'H', SE + 'SE2901-3000.html'],
  ['lunar', '-1999-06-26T14:13:28', 46437, -49456, 17, 'N', LE + 'LE-1999--1900.html'],
  ['lunar', '-1500-08-27T00:53:41', 35083, -43282, 33, 'P', LE + 'LE-1599--1500.html'],
  ['lunar', '-0746-02-06T07:11:52', 20954, -33963, 31, 'P', LE + 'LE-0799--0700.html'],
  ['lunar', '-0412-08-28T01:15:33', 15636, -29825, 60, 'T', LE + 'LE-0499--0400.html'],
  ['lunar', '-0330-09-20T22:24:32', 14417, -28810, 51, 'T', LE + 'LE-0399--0300.html'],
  ['lunar', '0734-01-24T04:07:54', 3492, -15658, 84, 'T', LE + 'LE0701-0800.html'],
  ['lunar', '1504-03-01T00:44:47', 191, -6133, 105, 'T', LE + 'LE1501-1600.html'],
  ['lunar', '2017-08-07T18:21:38', 70, 217, 119, 'P', LE + 'LE2001-2100.html'],
  ['lunar', '2600-04-20T15:25:41', 1923, 7424, 141, 'T', LE + 'LE2501-2600.html'],
  ['lunar', '2999-11-14T16:41:25', 4421, 12366, 171, 'T', LE + 'LE2901-3000.html'],
  ['lunar', '3000-11-04T05:45:18', 4428, 12378, 181, 'N', LE + 'LE2901-3000.html'],
];
const nearest = (arr, ms) => arr.reduce((b, e) => (Math.abs(e.peak - ms) < Math.abs(b.peak - ms) ? e : b));
for (const [type, td, dT, luna, saros, kind] of ANCHORS) {
  const nasaUt = parseIsoLike(td + 'Z') - dT * 1000;
  // Pure derivation, no catalogue: lunation number → series.
  ok(sarosNumber(luna, type) === saros, `${type} ${td}: sarosNumber(${luna}) = ${sarosNumber(luna, type)}, NASA ${saros}`);
  const e = nearest(type === 'solar' ? solar : lunar, nasaUt);
  const dt = (e.peak - nasaUt) / 1000;
  const L = lunationNumber(Astronomy.MakeTime(e.peak).tt + 2451545, type);
  const line = `${type} ${td.slice(0, 11)} NASA saros ${saros} luna ${luna} ${kind} | ours saros ${e.saros} luna ${L} ${e.kind} (${e.sarosMember}/${e.sarosCount}), Δt ${(dt / 60).toFixed(0)} min`;
  if (verbose) console.log('  ' + line);
  ok(Math.abs(dt) < 0.5 * 86400, `no catalogue entry within half a day: ${line}`);
  ok(e.saros === saros && L === luna, line);
}
console.log(`  ${ANCHORS.length} anchors (${ANCHORS.filter((a) => a[0] === 'solar').length} solar, ${ANCHORS.filter((a) => a[0] === 'lunar').length} lunar), -1999 to 3000`);

// Structure: consecutive members of one series are whole saros (223 lunations, ~6585.3 days)
// apart, and member numbers step by that many saros. Gaps (missed marginal eclipses) are reported.
{
  const bad = [], gaps = [];
  const bySeries = new Map();
  for (const e of list) {
    const k = `${e.type} ${e.saros}`;
    const prev = bySeries.get(k);
    if (prev) {
      const steps = (e.peak - prev.peak) / DAY_MS / (SAROS_LUNATIONS * SYNODIC_MONTH);
      if (Math.abs(steps - Math.round(steps)) > 0.01 || e.sarosMember - prev.sarosMember !== Math.round(steps)) bad.push(`${k} ${formatDate(e.peak)}`);
      if (Math.round(steps) > 1) gaps.push(`${k}: ${Math.round(steps) - 1} missing after ${formatDate(prev.peak)}`);
    } else if (e.sarosMember !== 1) bad.push(`${k} starts at member ${e.sarosMember}`);
    bySeries.set(k, e);
  }
  for (const e of bySeries.values()) if (e.sarosMember !== e.sarosCount) bad.push(`${e.type} ${e.saros} last member ${e.sarosMember} ≠ count ${e.sarosCount}`);
  ok(bad.length === 0, `series structure: ${bad.slice(0, 5).join('; ')}`);
  for (const t of ['solar', 'lunar']) {
    const s = json.series[t];
    const flagged = Object.values(s).filter(([, f]) => f).length;
    console.log(`  ${t}: ${Object.keys(s).length} series (${Math.min(...Object.keys(s).map(Number))} to ${Math.max(...Object.keys(s).map(Number))}), ${flagged} truncated by the range ends; members are whole saros apart`);
  }
  console.log(`  series with gaps (marginal eclipses astronomy-engine misses): ${gaps.length ? gaps.join('; ') : 'none'}`);
  ok(gaps.length <= 10, 'unexpectedly many series gaps');
}

// Series membership vs NASA's Saros pages (eclipse.gsfc.nasa.gov/SEsaros/SEsaros136.html etc.).
{
  const series = (type, s) => list.filter((e) => e.type === type && e.saros === s);
  const check = (type, s, nasaCount, memberDate, nasaMember, note) => {
    const m = series(type, s);
    const e = nearest(m, parseIsoLike(memberDate));
    const line = `${type} saros ${s}: ours ${m.length} members (${formatDate(m[0].peak)} – ${formatDate(m.at(-1).peak)}), NASA ${nasaCount}; ${memberDate.slice(0, memberDate.indexOf('T'))} is ours ${e.sarosMember}, NASA ${nasaMember}`;
    console.log('  ' + line + (note ? `\n     ${note}` : ''));
    return { m, e };
  };
  let r = check('solar', 136, 71, '1919-05-29T13:09Z', 32);
  ok(r.m.length === 71 && r.e.sarosMember === 32 && r.m[0].sarosTruncated === null, 'solar 136 membership');
  r = check('lunar', 105, 73, '1504-03-01T00:42Z', 53);
  ok(r.m.length === 73 && r.e.sarosMember === 53, 'lunar 105 membership');
  // Known one-off differences at a series' marginal first member (expected, see notes).
  r = check('solar', 57, 73, '-0584-05-28T14:22Z', 33, 'NASA\'s member 1 (-1161 Jun 17, magnitude 0.028, gamma 1.527) is too slight for astronomy-engine to find, so our numbering is one lower.');
  ok(r.m.length === 72 && r.e.sarosMember === 32, 'solar 57 membership (expected NASA - 1)');
  r = check('lunar', 60, 73, '-0412-08-27T20:55Z', 17, 'NASA\'s member 1 (-0700 Mar 08, penumbral magnitude 0.006) is not found by astronomy-engine.');
  ok(r.m.length === 72 && r.e.sarosMember === 16, 'lunar 60 membership (expected NASA - 1)');
}

// ---------------------------------------------------------------------------------------------
head('Famous eclipses (src/famous.js)');
// ΔT standard error (s) from NASA, eclipse.gsfc.nasa.gov/SEhelp/uncertainty2004.html:
// 0.8·t² (t = (year-1820)/100) for -1000…1200; ~20 s for 1300–1600; Huber's model outside.
function sigmaDeltaT(year) {
  const interp = (pts) => {
    for (let i = 1; i < pts.length; i++) {
      if (year <= pts[i][0]) {
        const [y0, s0] = pts[i - 1], [y1, s1] = pts[i];
        return Math.exp(Math.log(s0) + (Math.log(s1) - Math.log(s0)) * (year - y0) / (y1 - y0));
      }
    }
    return pts.at(-1)[1];
  };
  if (year < -1000) return interp([[-2000, 3732], [-1500, 1900], [-1000, 636]]);
  if (year <= 1200) return 0.8 * ((year - 1820) / 100) ** 2;
  if (year <= 1600) return 20;
  if (year <= 2005) return interp([[1600, 20], [1700, 5], [1800, 1], [1900, 0.1], [2005, 0.1]]);
  return interp([[2005, 0.1], [2500, 612], [3000, 1885]]);
}
const R = 6371, rad = Math.PI / 180;
const km = (a, b) => { // [lon, lat]
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};
function closest(segs, p) {
  let best = { d: Infinity, q: null };
  for (const s of segs) {
    for (let i = 0; i < s.length; i++) {
      // Point and the midpoint to the next sample (1-minute samples are up to ~60 km apart).
      const cands = [s[i]];
      if (i + 1 < s.length && Math.abs(s[i + 1][0] - s[i][0]) < 90) {
        for (let f = 0.1; f < 1; f += 0.1) cands.push([s[i][0] + f * (s[i + 1][0] - s[i][0]), s[i][1] + f * (s[i + 1][1] - s[i][1])]);
      }
      for (const q of cands) { const d = km(p, q); if (d < best.d) best = { d, q }; }
    }
  }
  return best;
}
// Inside the umbra track: closer to the centre line than the centre line is to the nearest limit.
const insideTrack = (trk, p) => {
  const c = closest(trk.centre, p);
  if (!c.q) return { inside: false, dCentre: Infinity, halfWidth: 0 };
  const w = closest(trk.umbraLimits, c.q);
  return { inside: c.d <= w.d, dCentre: c.d, halfWidth: w.d };
};

for (const f of FAMOUS_ECLIPSES) {
  const ms = parseIsoLike(f.peakApprox);
  ok(Number.isFinite(ms), `${f.id}: bad peakApprox`);
  const e = nearest(f.type === 'solar' ? solar : lunar, ms);
  const dMin = (e.peak - ms) / 60e3;
  const year = yearOf(ms);
  const label = `${f.id}: ${formatDate(e.peak, { withTime: true })}, ${f.type} ${e.kind}, saros ${e.saros} (${e.sarosMember}/${e.sarosCount}); ours ${dMin >= 0 ? '+' : ''}${dMin.toFixed(0)} min vs NASA's time`;
  ok(Math.abs(dMin) < 24 * 60, `${f.id}: no ${f.type} eclipse within a day of ${f.peakApprox}`);
  ok(!f.kindClaimed || e.kind === f.kindClaimed, `${f.id}: catalogue kind ${e.kind}, claimed ${f.kindClaimed}`);
  for (const k of ['title', 'text', 'sourceUrl']) ok(typeof f[k] === 'string' && f[k], `${f.id}: missing ${k}`);
  ok(Number.isFinite(f.place?.lat) && Number.isFinite(f.place?.lon), `${f.id}: place lat/lon`);
  const p = [f.place.lon, f.place.lat];
  if (f.type === 'solar' && (f.kindClaimed === 'total' || f.kindClaimed === 'annular')) {
    const trk = eclipsePath(e.peak);
    const r = insideTrack(trk, p);
    let verdict, need = null;
    if (r.inside) verdict = 'inside';
    else {
      // Smallest east/west shift of the track (= ΔT change of shift × 239.3 s/°) that covers the place.
      for (let x = 0.05; x <= 30 && need === null; x += 0.05) {
        for (const sg of [1, -1]) if (insideTrack(trk, [p[0] - sg * x, p[1]]).inside) { need = sg * x; break; }
      }
      verdict = 'outside';
    }
    const sigma = sigmaDeltaT(year);
    const needS = need === null ? Infinity : Math.abs(need) * 239.3;
    if (!r.inside && needS <= 2 * sigma) verdict = `within ${needS <= sigma ? 1 : 2}σ of ΔT`;
    console.log(`  ${label}\n     ${f.place.name}: ${r.dCentre.toFixed(0)} km from centre line, half-width ${r.halfWidth.toFixed(0)} km → ${verdict}` +
      (r.inside ? '' : ` (needs a ${need === null ? '>30' : need.toFixed(2)}° track shift = ΔT change of ${needS.toFixed(0)} s; σ(ΔT) ≈ ${sigma.toFixed(0)} s)`) +
      (f.caveat ? '\n     caveat: ' + f.caveat : ''));
    for (const o of f.otherPlaces || []) {
      const q = insideTrack(trk, [o.lon, o.lat]);
      console.log(`     also ${o.name}: ${q.dCentre.toFixed(0)} km from centre line, half-width ${q.halfWidth.toFixed(0)} km → ${q.inside ? 'inside' : 'outside'} (not asserted)`);
    }
    if (f.caveat) ok(verdict !== 'outside', `${f.id}: place outside the track by more than 2σ(ΔT) even allowing for the caveat`);
    else ok(r.inside, `${f.id}: place not inside the umbra track (add a caveat or drop the entry)`);
  } else if (f.type === 'lunar') {
    // Is the Moon above the horizon at the place during the umbral phase (penumbral if none)?
    const half = (e.sdPartialMin || e.sdPenumMin) * 60e3;
    const obs = new Astronomy.Observer(f.place.lat, f.place.lon, 0);
    let maxAlt = -90, upMin = 0, altPeak = null;
    const t0 = e.peak.getTime();
    for (let t = t0 - half; t <= t0 + half; t += 60e3) {
      const eq = Astronomy.Equator(Astronomy.Body.Moon, new Date(t), obs, true, true);
      const alt = Astronomy.Horizon(new Date(t), obs, eq.ra, eq.dec, 'normal').altitude;
      if (altPeak === null && t >= t0) altPeak = alt;
      maxAlt = Math.max(maxAlt, alt);
      if (alt > 0) upMin++;
    }
    const total = Math.round(2 * half / 60e3);
    console.log(`  ${label}\n     ${f.place.name}: Moon altitude at peak ${altPeak.toFixed(0)}°, up for ${upMin} of ${total} min of the ${e.sdPartialMin ? 'umbral' : 'penumbral'} phase` +
      (f.caveat ? '\n     caveat: ' + f.caveat : ''));
    ok(upMin > 0, `${f.id}: Moon below the horizon at ${f.place.name} for the whole eclipse`);
  }
}

console.log(failures ? `\n${failures} failure(s)` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
