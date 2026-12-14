// GET /api/tle?group=<name>: CelesTrak GP elements (OMM JSON) for a whitelisted group,
// cached on Netlify's CDN for 2 hours.
//
// CelesTrak policy (celestrak.org/NORAD/documentation/gp-data-formats.php): data changes at
// most once every 2 hours; download each set at most once per update; don't retry errors
// (50 errors in 2 h gets the IP firewalled); repeat downloads of active/starlink get a 403.
// So: one durable, shared CDN cache entry per group (cache key varies on `group` only),
// no retries, and upstream errors cached briefly so a failing upstream isn't hammered.
//
// Only celestrak.org is ever contacted, with a URL built from the whitelist below.

export const GROUPS = {
  stations: 'stations',   // ISS, Tiangong and visiting vehicles
  visual: 'visual',       // ~100 brightest
  science: 'science',     // Hubble etc.
  'gps-ops': 'gps-ops',   // GPS operational (MEO, ~20,200 km)
  geo: 'geo',             // active geosynchronous
  starlink: 'starlink',   // large (several MB)
  active: 'active',       // very large (>10 MB); streamed, not buffered
};

export const CACHE_SECONDS = 2 * 60 * 60;
const ERROR_CACHE_SECONDS = 10 * 60;
const UPSTREAM_TIMEOUT_MS = 20000;

export function upstreamUrl(group) {
  return `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(GROUPS[group])}&FORMAT=json`;
}

const baseHeaders = {
  // Same-origin use only needs no CORS header; '*' keeps it usable from the dev server or elsewhere.
  'Access-Control-Allow-Origin': '*',
  // The response depends only on `group`; ignore any other query parameters for the cache key
  // (otherwise ?group=active&x=1, x=2, ... would each miss and re-hit CelesTrak).
  'Netlify-Vary': 'query=group',
};

function errorResponse(status, message, cacheSeconds = ERROR_CACHE_SECONDS) {
  return Response.json({ error: message }, {
    status,
    headers: {
      ...baseHeaders,
      'Cache-Control': 'no-store',
      'Netlify-CDN-Cache-Control': `public, durable, max-age=${cacheSeconds}`,
    },
  });
}

export default async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...baseHeaders, Allow: 'GET, HEAD' } });
  }
  const group = new URL(req.url).searchParams.get('group');
  // Exact (lower-case) names only, so each group has exactly one cache entry.
  if (!group || !Object.hasOwn(GROUPS, group)) {
    return errorResponse(400, `Unknown group. Use one of: ${Object.keys(GROUPS).join(', ')}`, CACHE_SECONDS);
  }

  let upstream;
  try {
    upstream = await fetch(upstreamUrl(group), {
      redirect: 'error', // never follow to another host
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    return errorResponse(504, `CelesTrak unreachable (${err.name})`);
  }

  const type = upstream.headers.get('content-type') || '';
  if (upstream.status !== 200 || !type.includes('json')) {
    // CelesTrak answers unknown/limited requests with 403/404 or a plain-text message.
    // Pass nothing through except the status, and don't retry.
    upstream.body?.cancel();
    const status = upstream.status === 403 ? 503 : 502;
    return errorResponse(status, `CelesTrak returned HTTP ${upstream.status}${type.includes('json') ? '' : ` (${type || 'no type'})`}`);
  }

  // Stream the body: buffered function responses are limited to 6 MB, and `active` is larger.
  if (req.method === 'HEAD') upstream.body?.cancel();
  return new Response(req.method === 'HEAD' ? null : upstream.body, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      // Browsers: revalidate after 10 min (the CDN answers from its cache).
      'Cache-Control': 'public, max-age=600',
      // CDN: 2 h, shared across all edge nodes (durable), serve stale for a while if CelesTrak is down.
      'Netlify-CDN-Cache-Control': `public, durable, max-age=${CACHE_SECONDS}, stale-while-revalidate=${CACHE_SECONDS}`,
      'X-Upstream': 'celestrak.org',
    },
  });
};

export const config = { path: '/api/tle' };
