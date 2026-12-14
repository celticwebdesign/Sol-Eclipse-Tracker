// Per-link preview text for shared links: /?t=2027-08-02T10:06Z[&show=solar|lunar] or
// /?t=...&body=jupiter|mars|saturn|pluto|transits. Rewrites og:title, twitter:title,
// og:description, twitter:description, og:url and <title> in the HTML page; the canonical link and
// og:image are left as they are. Requests without `t` or `body` are not touched. Never throws:
// on any error the page goes out unmodified.

import { decodeCatalogue } from '../../src/catalogue.js';
import { previewFor, rewriteMeta } from './lib/preview.js';

const PLANET_BODIES = ['jupiter', 'mars', 'saturn', 'pluto', 'transits'];

// Decoded eclipse catalogue, shared by requests on this isolate. A failed load is not cached.
let cataloguePromise = null;
function getCatalogue(request) {
  if (!cataloguePromise) {
    const url = new URL('/data/eclipses.json', request.url);
    cataloguePromise = fetch(url, { signal: AbortSignal.timeout(2000) })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(decodeCatalogue)
      .catch((err) => {
        cataloguePromise = null;
        throw err;
      });
  }
  return cataloguePromise;
}

export default async function og(request, context) {
  let url;
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    url = new URL(request.url);
    if (!url.searchParams.has('t') && !url.searchParams.has('body')) return; // pass through
  } catch {
    return;
  }

  // Only the Earth view needs the catalogue; start loading it alongside the page. A failed or slow
  // (>2 s) load falls back to the generic date text.
  let cataloguePending = null;
  try {
    const body = (url.searchParams.get('body') || 'earth').trim().toLowerCase();
    if (request.method === 'GET' && !PLANET_BODIES.includes(body)) {
      cataloguePending = getCatalogue(request).catch(() => null);
    }
  } catch {
    cataloguePending = null;
  }

  const response = await context.next();
  let html = null;
  try {
    const type = response.headers.get('content-type') || '';
    if (request.method !== 'GET' || response.status !== 200 || !type.includes('text/html')) return response;
    const catalogue = cataloguePending ? await cataloguePending : null;

    html = await response.text();
    const preview = previewFor(url, catalogue);
    if (!preview) return new Response(html, response);

    const out = rewriteMeta(html, { ...preview, url: url.href });
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('etag');
    return new Response(out, { status: response.status, statusText: response.statusText, headers });
  } catch {
    if (html === null) return response;
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return new Response(html, { status: response.status, statusText: response.statusText, headers });
  }
}

// onError 'bypass': if the function itself fails (e.g. at module load), Netlify serves the page as
// if it didn't exist. Non-GET methods are filtered in code (config.method has no HEAD).
export const config = { path: '/', onError: 'bypass' };
