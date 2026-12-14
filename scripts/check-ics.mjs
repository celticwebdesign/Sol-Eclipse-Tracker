// Checks the .ics builder: CRLF line endings, 75-octet folding, escaping, no BC events.
import { makeIcs } from '../src/ics.js';

let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fail++; };
const long = 'Total solar eclipse; greatest eclipse 2 Aug 2027, 10:07 UT, path centre 25.5°, 33.2° — Luxor, Egypt, ' + 'é'.repeat(40);
const ics = makeIcs([
  { uid: 'a', start: Date.UTC(2027, 7, 2, 7), end: Date.UTC(2027, 7, 2, 13), title: 'Total solar eclipse', description: long, url: 'https://example.org/?t=2027-08-02T10:07Z' },
  { uid: 'bc', start: Date.UTC(-584, 4, 28), end: Date.UTC(-584, 4, 28, 3), title: 'Thales' },
], { now: Date.UTC(2026, 11, 14) });
const lines = ics.split('\r\n');
ok(ics.endsWith('\r\n') && !/[^\r]\n/.test(ics), 'CRLF line endings only');
ok(lines.every((l) => new TextEncoder().encode(l).length <= 75), 'every line at most 75 octets');
ok(lines.some((l) => l.startsWith(' ')), 'long description folded');
const unfolded = ics.replace(/\r\n /g, '');
ok(unfolded.includes('DESCRIPTION:Total solar eclipse\\; greatest eclipse 2 Aug 2027\\, 10:07 UT'), 'commas and semicolons escaped');
ok(unfolded.includes('é'.repeat(40)), 'multi-byte characters survive folding');
ok(unfolded.includes('DTSTART:20270802T070000Z') && unfolded.includes('DTEND:20270802T130000Z'), 'UTC start and end');
ok((unfolded.match(/BEGIN:VEVENT/g) || []).length === 1, 'BC event left out');
ok(unfolded.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0'), 'calendar header');
if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log('All calendar checks passed.');
