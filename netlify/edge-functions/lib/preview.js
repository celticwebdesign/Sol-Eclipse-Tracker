// Pure helpers for the link-preview edge function (netlify/edge-functions/og.js), kept free of
// Netlify/Deno APIs so they can be tested in Node (scripts/check-preview.mjs).
//
//   previewFor(url, catalogue) -> { title, description } or null (no per-link preview)
//   rewriteMeta(html, { title, description, url }) -> html with the og:/twitter: tags replaced

import { parseIsoLike, formatDate, toCalendar } from '../../../src/dates.js';

export const SITE = 'Sol Eclipse Tracker';
const SUFFIX = ` – ${SITE}`;
const HOUR_MS = 3600000;
const MIN_MS = 60000;
const NEAR_MS = 2 * 86400000;
const SOLAR_HALF_WINDOW_MS = 3 * HOUR_MS;
const LUNAR_DEFAULT_HALF_MIN = 150;

const BODIES = {
  jupiter: { title: "Jupiter's moons and their shadows", desc: "Watch Io, Europa, Ganymede and Callisto cast their shadows on Jupiter, in 3D." },
  mars: { title: "Mars's moons and their shadows", desc: 'Watch Phobos and Deimos cast their shadows on Mars, in 3D.' },
  saturn: { title: "Saturn's moons and their shadows", desc: "Watch Saturn's moons and their shadows, in 3D." },
  pluto: { title: 'Pluto and Charon and their shadows', desc: 'Watch Pluto and Charon eclipse each other, in 3D.' },
  transits: { title: 'Transits of Mercury and Venus', desc: 'Watch Mercury and Venus cross the face of the Sun, in 3D.' },
};

const GENERIC_DESC = 'See the shadows of the Earth and Moon in 3D and watch them become eclipses.';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const hhmm = (ms) => {
  const c = toCalendar(Math.round(ms / MIN_MS) * MIN_MS);
  return `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')} UT`;
};

function halfWindowMs(e) {
  if (e.type === 'solar') return SOLAR_HALF_WINDOW_MS;
  const m = Number(e.sdPenumMin);
  return (Number.isFinite(m) && m > 0 ? m : LUNAR_DEFAULT_HALF_MIN) * MIN_MS;
}

/** Index of the first entry with peak >= t (catalogue sorted by peak). */
function lowerBound(list, t) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (+list[mid].peak < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * The eclipse a moment belongs to: one whose window contains t, else the nearest peak within
 * ±2 days. `type` ('solar' / 'lunar') restricts the search. Returns { eclipse, inWindow } or null.
 */
export function findEclipse(catalogue, t, type) {
  if (!Array.isArray(catalogue) || !catalogue.length || !Number.isFinite(t)) return null;
  const i = lowerBound(catalogue, t);
  let best = null, bestDist = Infinity, inside = null, insideDist = Infinity;
  // Windows are at most a few hours and eclipses are ~2 weeks apart at the closest, so a few
  // neighbours either side is plenty.
  for (let j = Math.max(0, i - 4); j < Math.min(catalogue.length, i + 4); j++) {
    const e = catalogue[j];
    if (type && e.type !== type) continue;
    const d = Math.abs(+e.peak - t);
    if (d <= halfWindowMs(e) && d < insideDist) { inside = e; insideDist = d; }
    if (d <= NEAR_MS && d < bestDist) { best = e; bestDist = d; }
  }
  if (inside) return { eclipse: inside, inWindow: true };
  if (best) return { eclipse: best, inWindow: false };
  return null;
}

function eclipsePreview(e, t, inWindow) {
  const name = `${cap(e.kind)} ${e.type} eclipse`;
  const title = `${name} · ${formatDate(+e.peak)}${SUFFIX}`;
  const at = inWindow ? hhmm(t) : hhmm(+e.peak);
  let desc;
  if (e.type === 'solar') {
    desc = inWindow
      ? `Watch the Moon's shadow cross Earth at ${at}, in 3D, true scale.`
      : `Watch the Moon's shadow cross Earth, in 3D, true scale. Greatest eclipse at ${at}.`;
  } else {
    desc = inWindow
      ? `Watch Earth's shadow cover the Moon at ${at}, in 3D, true scale.`
      : `Watch Earth's shadow cover the Moon, in 3D, true scale. Greatest eclipse at ${at}.`;
  }
  if (e.saros != null && Number.isFinite(Number(e.saros))) desc += ` Saros ${e.saros}.`;
  return { title, description: desc };
}

/**
 * Preview text for a page URL (string or URL). Returns null when the link carries no `t` or
 * `body` (keep the page's own tags). Never throws for bad input; a malformed `t` gives generic text.
 */
export function previewFor(url, catalogue) {
  const u = url instanceof URL ? url : new URL(String(url));
  const p = u.searchParams;
  const tRaw = p.get('t');
  const bodyRaw = p.get('body');
  if (tRaw === null && bodyRaw === null) return null;

  const t = tRaw === null ? NaN : parseIsoLike(tRaw);
  const hasT = Number.isFinite(t);
  const when = hasT ? formatDate(t, { withTime: true }) : null;
  const day = hasT ? formatDate(t) : null;
  const body = (bodyRaw || 'earth').trim().toLowerCase();

  if (body !== 'earth') {
    const b = BODIES[body];
    if (b) {
      return {
        title: `${b.title}${day ? ` · ${day}` : ''}${SUFFIX}`,
        description: when ? `${b.desc.replace(/\.$/, '')}, on ${when}.` : b.desc,
      };
    }
    // Unknown body: fall through to the Earth text.
  }

  if (!hasT) return { title: `${SITE} – 3D solar & lunar eclipse simulator`, description: GENERIC_DESC };

  const show = (p.get('show') || '').trim().toLowerCase();
  const type = show === 'solar' || show === 'lunar' ? show : undefined;
  const hit = findEclipse(catalogue, t, type);
  if (hit) return eclipsePreview(hit.eclipse, t, hit.inWindow);
  return {
    title: `${when}${SUFFIX}`,
    description: `See where the shadows of the Earth and Moon fall on ${when}, in 3D, true scale.`,
  };
}

// --- HTML rewriting ---------------------------------------------------------------------------

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Sets the content of <meta property|name="key" ...>. Matches the key exactly (so og:title never
 * hits og:image:alt), in either attribute order and with either quote style. Only the first
 * matching tag is changed; if none exists the html is returned unchanged.
 */
export function setMeta(html, key, value) {
  const keyRe = new RegExp(`\\s(?:property|name)\\s*=\\s*(["'])${reEscape(key)}\\1`, 'i');
  const tagRe = /<meta\b[^>]*>/gi;
  let done = false;
  return html.replace(tagRe, (tag) => {
    if (done || !keyRe.test(tag)) return tag;
    done = true;
    const esc = escapeHtml(value);
    const contentRe = /(\scontent\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"'>]+)/i;
    if (contentRe.test(tag)) return tag.replace(contentRe, (_m, pre) => `${pre}"${esc}"`);
    return tag.replace(/\s*\/?>$/, (end) => ` content="${esc}"${end}`);
  });
}

/** Replaces og/twitter title + description, og:url, and <title>. Canonical link untouched. */
export function rewriteMeta(html, { title, description, url }) {
  let out = html;
  out = setMeta(out, 'og:title', title);
  out = setMeta(out, 'twitter:title', title);
  out = setMeta(out, 'og:description', description);
  out = setMeta(out, 'twitter:description', description);
  if (url) out = setMeta(out, 'og:url', url);
  out = out.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(title)}</title>`);
  return out;
}
