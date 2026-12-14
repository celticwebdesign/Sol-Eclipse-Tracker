// Loader for the prebuilt eclipse catalogue (public/data/eclipses.json, made by
// scripts/build-catalogue.mjs): every solar and lunar eclipse from -1999 to 3000.
// Entries have the same shape as src/eclipses.js produces, plus Saros fields:
//   saros          series number (NASA numbering)
//   sarosMember    1-based position in the series, counted within the catalogue's range
//   sarosCount     number of members of the series within the range
//   sarosTruncated null, or 'start' / 'end' / 'both' when the series continues beyond the range
//                  (then member/count are not the series' full numbering)
//   sarosGaps      members astronomy-engine didn't find between the series' first and last one
//                  (marginal eclipses, mostly before 1000 BC); usually 0
// Member numbers count saros steps from the series' first eclipse in the range. They match NASA's
// for most series, but where NASA and astronomy-engine disagree about the marginal eclipses at a
// series' start they are offset: usually by ±1, by up to 6 (solar) / 13 (lunar) for some series
// that began before 1000 BC, where the library's Moon drifts from NASA's. For series that began
// after AD 1000, only a handful (solar 143, 144; lunar 120, 138, 140) are off, by 1.
// Treat member/count as approximate, especially when sarosTruncated or sarosGaps is set.

const SOLAR_KIND = { P: 'partial', A: 'annular', T: 'total' };
const LUNAR_KIND = { N: 'penumbral', P: 'partial', T: 'total' };
const TRUNC = [null, 'start', 'end', 'both'];

/** Turns the JSON object into the entry array, sorted by peak. Pure (no fetch), usable in Node. */
export function decodeCatalogue(json) {
  const out = [];
  const seriesInfo = (type, s) => {
    const [count, flag, gaps = 0] = json.series[type][s] || [0, 0];
    return { sarosCount: count, sarosTruncated: TRUNC[flag], sarosGaps: gaps };
  };
  const S = json.solar;
  for (let i = 0; i < S.t.length; i++) {
    out.push({
      type: 'solar',
      kind: SOLAR_KIND[S.k[i]],
      peak: new Date(S.t[i]),
      distanceKm: S.d[i],
      lat: S.lat[i] ?? undefined, // undefined for partial eclipses, as astronomy-engine returns
      lon: S.lon[i] ?? undefined,
      saros: S.s[i],
      sarosMember: S.m[i],
      ...seriesInfo('solar', S.s[i]),
    });
  }
  const L = json.lunar;
  for (let i = 0; i < L.t.length; i++) {
    out.push({
      type: 'lunar',
      kind: LUNAR_KIND[L.k[i]],
      peak: new Date(L.t[i]),
      obscuration: L.o[i],
      sdPenumMin: L.sp[i],
      sdPartialMin: L.sa[i],
      sdTotalMin: L.st[i],
      saros: L.s[i],
      sarosMember: L.m[i],
      ...seriesInfo('lunar', L.s[i]),
    });
  }
  return out.sort((a, b) => a.peak - b.peak);
}

/** Default URL of the catalogue file, respecting Vite's base path when there is one. */
export function catalogueUrl() {
  const base = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
  return `${base.replace(/\/?$/, '/')}data/eclipses.json`;
}

let cached = null;
/** Fetches and decodes the catalogue once; resolves to the sorted entry array. */
export function loadCatalogue(url = catalogueUrl()) {
  if (!cached) {
    cached = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Eclipse catalogue: HTTP ${r.status} for ${url}`);
        return r.json();
      })
      .then(decodeCatalogue)
      .catch((err) => {
        cached = null; // allow a retry
        throw err;
      });
  }
  return cached;
}
