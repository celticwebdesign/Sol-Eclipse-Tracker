// Calendar helpers for any year from -1999 to 3000 (and well beyond). Pure, no DOM.
//
// Time values are Unix milliseconds (UT), the same as JS Date. JS Date itself uses the proleptic
// Gregorian calendar and maps years 0–99 in Date.UTC() to 1900–1999, so nothing here calls
// Date.UTC or Date.parse for calendar work.
//
// Conventions:
// - Astronomical year numbering: year 0 = 1 BC, year -584 = 585 BC.
// - Calendar "auto": Julian calendar before the Gregorian reform (Julian 1582-10-04 is followed by
//   Gregorian 1582-10-15), Gregorian from then on. This is the convention of NASA's eclipse
//   catalogues and of most historical sources.
// - URL values (toIsoLike / parseIsoLike) use the same "auto" calendar as the display by default, so
//   the date a reader sees on screen or in a history book is the one they can type: the eclipse
//   of 28 May 585 BC (Julian) is ?t=-0584-05-28T15:00Z. For any date from 1582-10-15 on this is
//   identical to ISO 8601 / Date.toISOString(), so existing links keep working. Pass
//   { calendar: 'gregorian' } for strict proleptic-Gregorian ISO 8601.

export const DAY_MS = 86400000;
/** Julian Day of the Unix epoch, 1970-01-01T00:00Z. */
export const JD_UNIX_EPOCH = 2440587.5;
/** First day of the Gregorian calendar (1582-10-15T00:00Z) as Unix ms. */
export const GREGORIAN_START_MS = -12219292800000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const floorDiv = (a, b) => Math.floor(a / b);

// Day counts (days since 1970-01-01) <-> calendar dates, valid for any integer year.
// After H. Hinnant's "chrono-compatible low-level date algorithms", with an era of 400 years
// (Gregorian) or 4 years (Julian). Months are 1–12.
function daysFromGregorian(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = floorDiv(y, 400);
  const yoe = y - era * 400;
  const doy = floorDiv(153 * ((m + 9) % 12) + 2, 5) + d - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}
function gregorianFromDays(z) {
  z += 719468;
  const era = floorDiv(z, 146097);
  const doe = z - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  return civil(yoe + era * 400, doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100)));
}
function daysFromJulian(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = floorDiv(y, 4);
  const yoe = y - era * 4;
  const doy = floorDiv(153 * ((m + 9) % 12) + 2, 5) + d - 1;
  return era * 1461 + yoe * 365 + doy - 719470;
}
function julianFromDays(z) {
  z += 719470;
  const era = floorDiv(z, 1461);
  const doe = z - era * 1461;
  const yoe = floorDiv(doe - floorDiv(doe, 1460), 365);
  return civil(yoe + era * 4, doe - 365 * yoe);
}
function civil(y, doy) { // doy counted from 1 March
  const mp = floorDiv(5 * doy + 2, 153);
  const d = doy - floorDiv(153 * mp + 2, 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { year: y + (m <= 2 ? 1 : 0), month: m, day: d };
}

const pickCalendar = (ms, calendar) =>
  calendar === 'julian' || (calendar !== 'gregorian' && ms < GREGORIAN_START_MS) ? 'julian' : 'gregorian';

/**
 * Splits Unix ms into calendar fields.
 * calendar: 'auto' (Julian before 1582-10-15, default), 'julian' or 'gregorian'.
 * Returns { year (astronomical), month 1–12, day, hour, minute, second, ms, calendar }.
 */
export function toCalendar(ms, { calendar = 'auto' } = {}) {
  const days = floorDiv(ms, DAY_MS);
  let rest = ms - days * DAY_MS;
  const cal = pickCalendar(ms, calendar);
  const ymd = cal === 'julian' ? julianFromDays(days) : gregorianFromDays(days);
  const hour = floorDiv(rest, 3600000); rest -= hour * 3600000;
  const minute = floorDiv(rest, 60000); rest -= minute * 60000;
  const second = floorDiv(rest, 1000);
  return { ...ymd, hour, minute, second, ms: rest - second * 1000, calendar: cal };
}

function resolveCalendar(year, month, day, calendar) {
  if (calendar !== 'auto') return calendar;
  const greg = year > 1582 || (year === 1582 && (month > 10 || (month === 10 && day >= 15)));
  return greg ? 'gregorian' : 'julian';
}

/**
 * Calendar fields → Unix ms (UT). Month 1–12; hour/minute/second/ms may overflow (they are added).
 * calendar 'auto' reads dates before 1582-10-15 as Julian (so 1582-10-05…14 are read as Julian too).
 */
export function fromCalendar(year, month, day, hour = 0, minute = 0, second = 0, millis = 0, { calendar = 'auto' } = {}) {
  const cal = resolveCalendar(year, month, day, calendar);
  const days = cal === 'julian' ? daysFromJulian(year, month, day) : daysFromGregorian(year, month, day);
  return days * DAY_MS + ((hour * 60 + minute) * 60 + second) * 1000 + millis;
}

export const msToJD = (ms) => ms / DAY_MS + JD_UNIX_EPOCH;
export const jdToMs = (jd) => (jd - JD_UNIX_EPOCH) * DAY_MS;

/** Astronomical year (… -1 = 2 BC, 0 = 1 BC, 1 = AD 1 …) in the 'auto' calendar. */
export function yearOf(ms, opts) {
  return toCalendar(ms, opts).year;
}

/** "585 BC", "AD 33", "2027". Years 1–999 get "AD" so they can't be mistaken for anything else. */
export function eraYear(year, { alwaysEra = false } = {}) {
  if (year <= 0) return `${1 - year} BC`;
  return alwaysEra || year < 1000 ? `AD ${year}` : String(year);
}

/**
 * Human-readable date, e.g. "28 May 585 BC (Julian)", "4 Jul 1054, 12:00 UT (Julian)",
 * "2 Aug 2027, 10:07 UT". Before 1582-10-15 the Julian calendar is used and marked.
 * withTime adds hours:minutes UT (rounded to the minute).
 */
export function formatDate(ms, { withTime = false, calendar = 'auto', alwaysEra = false, marker = true } = {}) {
  const t = withTime ? Math.round(ms / 60000) * 60000 : ms;
  const c = toCalendar(t, { calendar });
  let s = `${c.day} ${MONTHS[c.month - 1]} ${eraYear(c.year, { alwaysEra })}`;
  if (withTime) s += `, ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')} UT`;
  if (marker && c.calendar === 'julian') s += ' (Julian)';
  return s;
}

const pad = (n, w) => String(Math.abs(n)).padStart(w, '0');
function signedYear(y) {
  // ISO 8601 style: 4 digits for 0–9999, a leading "-" for negative years, "+" beyond 9999.
  if (y < 0) return '-' + pad(y, 4);
  return y > 9999 ? '+' + pad(y, 6) : pad(y, 4);
}

/**
 * URL-friendly "-0584-05-28T15:00Z" (minute precision, like the site's ?t= links).
 * opts.seconds adds ":SS". opts.calendar as for toCalendar (default 'auto', see top of file).
 */
export function toIsoLike(ms, { seconds = false, calendar = 'auto' } = {}) {
  const t = seconds ? Math.round(ms / 1000) * 1000 : Math.round(ms / 60000) * 60000;
  const c = toCalendar(t, { calendar });
  let s = `${signedYear(c.year)}-${pad(c.month, 2)}-${pad(c.day, 2)}T${pad(c.hour, 2)}:${pad(c.minute, 2)}`;
  if (seconds) s += `:${pad(c.second, 2)}`;
  return s + 'Z';
}

const ISO_RE = /^\s*([+-]?\d{1,6})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?\s*(Z|UTC?|[+-]00:?00)?\s*$/i;

/**
 * Parses "-0584-05-28T15:00Z", "2027-08-02T10:00Z", "585-05-28", "+002027-08-02T10:00:00Z"…
 * Times are read as UT (a "Z" is optional; other offsets are rejected). Returns Unix ms, or NaN
 * if the string doesn't parse or the month/day are out of range.
 */
export function parseIsoLike(str, { calendar = 'auto' } = {}) {
  const m = ISO_RE.exec(String(str ?? ''));
  if (!m) return NaN;
  const [year, month, day, hour = 0, minute = 0, second = 0] = m.slice(1, 7).map((x) => (x === undefined ? undefined : Number(x)));
  const millis = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) return NaN;
  const ms = fromCalendar(year, month, day, hour ?? 0, minute ?? 0, second ?? 0, millis, { calendar });
  // Reject days that roll over into the next month (e.g. 30 Feb).
  const cal = resolveCalendar(year, month, day, calendar);
  const back = toCalendar(fromCalendar(year, month, day, 0, 0, 0, 0, { calendar: cal }), { calendar: cal });
  if (back.month !== month || back.day !== day) return NaN;
  return ms;
}
