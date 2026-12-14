// Checks the link-preview text of the edge function (netlify/edge-functions/lib/preview.js)
// against the real catalogue (public/data/eclipses.json). Run: npm run check:preview
import { readFileSync, existsSync } from 'node:fs';
import { decodeCatalogue } from '../src/catalogue.js';
import { previewFor, rewriteMeta } from '../netlify/edge-functions/lib/preview.js';

const root = new URL('../', import.meta.url);
const raw = readFileSync(new URL('public/data/eclipses.json', root), 'utf8');
const t0 = performance.now();
const catalogue = decodeCatalogue(JSON.parse(raw));
const decodeMs = performance.now() - t0;

let failures = 0;
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? `\n       ${detail}` : ''}`);
  if (!ok) failures++;
};
const BASE = 'https://sol-eclipse-tracker.netlify.app/';
const p = (qs) => previewFor(BASE + qs, catalogue);
const show = (r) => `${r?.title} | ${r?.description}`;

let r = p('?t=2027-08-02T10:06Z');
check('2027-08-02T10:06Z → total solar', r.title === 'Total solar eclipse · 2 Aug 2027 – Sol Eclipse Tracker'
  && r.description.includes("Moon's shadow cross Earth at 10:06 UT") && /Saros \d+/.test(r.description), show(r));

r = p('?t=2025-09-07T18:11Z');
check('2025-09-07T18:11Z → total lunar', r.title.startsWith('Total lunar eclipse · 7 Sep 2025')
  && r.description.includes("Earth's shadow cover the Moon at 18:11 UT"), show(r));

r = p('?t=-0584-05-28T13:30Z');
check('-0584-05-28T13:30Z → total solar 585 BC', r.title.startsWith('Total solar eclipse · 28 May 585 BC')
  && r.description.includes('13:30 UT'), show(r));

r = p('?t=2027-03-10T12:00Z');
check('no eclipse → generic date title', r.title === '10 Mar 2027, 12:00 UT – Sol Eclipse Tracker'
  && !/eclipse ·/.test(r.title), show(r));

r = p('?t=2027-08-03T12:00Z');
check('within ±2 days but outside window → nearest eclipse, peak time', r.title.startsWith('Total solar eclipse · 2 Aug 2027')
  && r.description.includes('Greatest eclipse at'), show(r));

r = p('?t=2027-08-02T10:06Z&show=lunar');
check('show=lunar ignores the solar eclipse', !r.title.includes('solar'), show(r));

r = p('?t=2026-05-10T00:00Z&body=jupiter');
check('body=jupiter → Jupiter title', r.title === "Jupiter's moons and their shadows · 10 May 2026 – Sol Eclipse Tracker", show(r));

r = p('?body=transits');
check('body=transits, no t → title without date', r.title === 'Transits of Mercury and Venus – Sol Eclipse Tracker', show(r));

r = p('?t=not-a-date');
check('malformed t → generic', r.title === 'Sol Eclipse Tracker – 3D solar & lunar eclipse simulator', show(r));

r = p('?t=2027-02-30T10:00Z');
check('impossible date → generic', r.title === 'Sol Eclipse Tracker – 3D solar & lunar eclipse simulator', show(r));

check('no t/body → null (page untouched)', p('?foo=1') === null);
check('null catalogue → generic date title, no throw', previewFor(BASE + '?t=2027-08-02T10:06Z', null).title === '2 Aug 2027, 10:06 UT – Sol Eclipse Tracker');

// HTML rewriting against the built page (or the source page if there's no build).
const htmlFile = existsSync(new URL('dist/index.html', root)) ? 'dist/index.html' : 'index.html';
const html = readFileSync(new URL(htmlFile, root), 'utf8');
const evil = BASE + '?t=2027-08-02T10:06Z&x="><script>alert(1)</script>$&$1\'';
const out = rewriteMeta(html, { title: 'A & B <x> "q"', description: "It's $& fine", url: evil });
const metaTags = (s) => s.match(/<meta\b[^>]*>/gi) || [];
const before = metaTags(html), after = metaTags(out);
const changed = before.filter((tag, i) => tag !== after[i]).map((tag) => (tag.match(/(?:property|name)="([^"]+)"/) || [])[1]);
check(`${htmlFile}: exactly the five tags changed`, before.length === after.length
  && changed.sort().join() === ['og:description', 'og:title', 'og:url', 'twitter:description', 'twitter:title'].join(), changed.join(', '));
const canon = (s) => (s.match(/<link[^>]*rel="canonical"[^>]*>/i) || [])[0];
const images = (s) => metaTags(s).filter((t) => /og:image|twitter:image/.test(t)).join('\n');
check('canonical and og:image tags byte-identical', canon(out) === canon(html) && images(out) === images(html) && !!canon(html));
check('hostile URL escaped', !out.includes('<script>alert') && out.includes('&quot;&gt;&lt;script&gt;') && out.includes('$&amp;$1&#39;'));
check('title escaped, $& literal', out.includes('content="A &amp; B &lt;x&gt; &quot;q&quot;"') && out.includes('content="It&#39;s $&amp; fine"')
  && out.includes('<title>A &amp; B &lt;x&gt; &quot;q&quot;</title>'));
check('body outside <head> unchanged', out.slice(out.indexOf('</head>')) === html.slice(html.indexOf('</head>')));

console.log(`\ndecodeCatalogue: ${catalogue.length} eclipses, JSON.parse + decode ${decodeMs.toFixed(1)} ms (once per edge isolate; Netlify allows 50 ms CPU per request)`);
if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log('All preview checks passed.');
