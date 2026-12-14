// Eclipse catalogue built with astronomy-engine's search functions. Pure, no DOM.
import * as Astronomy from 'astronomy-engine';

function solarEntry(e) {
  return {
    type: 'solar',
    kind: e.kind, // 'partial' | 'annular' | 'total'
    peak: e.peak.date,
    distanceKm: e.distance,
    lat: e.latitude,
    lon: e.longitude,
  };
}

function lunarEntry(e) {
  return {
    type: 'lunar',
    kind: e.kind, // 'penumbral' | 'partial' | 'total'
    peak: e.peak.date,
    obscuration: e.obscuration,
    sdPenumMin: e.sd_penum,
    sdPartialMin: e.sd_partial,
    sdTotalMin: e.sd_total,
  };
}

/** Synchronous: all eclipses between two dates, sorted by peak. */
export function eclipsesBetween(start, end) {
  const out = [];
  let s = Astronomy.SearchGlobalSolarEclipse(start);
  while (s.peak.date < end) {
    out.push(solarEntry(s));
    s = Astronomy.NextGlobalSolarEclipse(s.peak);
  }
  let l = Astronomy.SearchLunarEclipse(start);
  while (l.peak.date < end) {
    out.push(lunarEntry(l));
    l = Astronomy.NextLunarEclipse(l.peak);
  }
  return out.sort((a, b) => a.peak - b.peak);
}

/**
 * Builds the catalogue year by year without blocking the page.
 * onChunk(listSoFar) is called after each year.
 */
export function buildCatalogueAsync(startYear, endYear, onChunk) {
  const list = [];
  let year = startYear;
  return new Promise((resolve) => {
    const step = () => {
      const from = new Date(Date.UTC(year, 0, 1));
      const to = new Date(Date.UTC(year + 1, 0, 1));
      list.push(...eclipsesBetween(from, to));
      list.sort((a, b) => a.peak - b.peak);
      onChunk?.(list);
      year++;
      if (year < endYear) setTimeout(step, 0);
      else resolve(list);
    };
    step();
  });
}
