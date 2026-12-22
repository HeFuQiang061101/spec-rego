// L090-time-rfc3339 helper: Go's time.Parse(time.RFC3339Nano, s) and the UTC civil calendar, in plain
// JavaScript over bigints. No core imports, so the leaf's test can exercise this file on its own.
//
// Go first tries its strict RFC 3339 fast path and, when that does not match, falls back to the generic
// layout parser (src/time/format.go parse). The fallback is what an invalid string's error message comes
// from, and it also accepts a few forms strict RFC 3339 does not: a one-digit hour ("15" is not a fixed
// width field), a comma fractional separator, fractional digits past the ninth (truncated), and a zone
// offset of 24 hours or 60 minutes (the range tests are > 24 and > 60). This file follows the generic
// parser step for step for this one layout, so those forms parse and every error text is Go's:
//   parsing time "<value>" as "2006-01-02T15:04:05.999999999Z07:00": cannot parse "<rest>" as "<elem>"
//   parsing time "<value>": <field> out of range
//   parsing time "<value>": extra text: "<rest>"
// Range errors are raised where Go raises them: month, hour, minute, second and the zone offset as their
// field is read, the day of the month only after the whole string (extra text included) has parsed.

const LAYOUT = '2006-01-02T15:04:05.999999999Z07:00';
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const NS_PER_SECOND = 1000000000n;
const SECONDS_PER_DAY = 86400n;

/** A parse or range failure whose message is already Go's (or OPA's) exact text. */
export class RFC3339Error extends Error {}

const isDigit = (ch) => ch >= '0' && ch <= '9';
const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysIn = (month, year) => (month === 2 && isLeap(year) ? 29 : DAYS_IN_MONTH[month - 1]);

// Go's quote() for a ParseError: printable ASCII as itself, '"' and '\' escaped, every other byte of the
// UTF-8 encoding as \xNN.
function quote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x80) {
      out += ch === '"' || ch === '\\' ? `\\${ch}` : ch;
    } else {
      for (const byte of utf8Bytes(cp)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

function utf8Bytes(cp) {
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

// Days from 1970-01-01 to year-month-day on the proleptic Gregorian calendar (Howard Hinnant's
// days_from_civil), as a bigint. Month is 1..12; the day need not exist in the month.
function daysFromCivil(year, month, day) {
  const y = BigInt(month <= 2 ? year - 1 : year);
  const era = floorDiv(y, 400n);
  const yoe = y - era * 400n; // [0, 399]
  const mp = BigInt(month > 2 ? month - 3 : month + 9); // Mar=0 .. Feb=11
  const doy = (153n * mp + 2n) / 5n + BigInt(day - 1);
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

const floorDiv = (a, b) => (a >= 0n || a % b === 0n ? a / b : a / b - 1n);
const floorMod = (a, b) => a - floorDiv(a, b) * b;

/**
 * civilOf(ns): the UTC civil time of `ns` nanoseconds since 1970-01-01T00:00:00Z (`ns` a bigint), as
 * {year, month, day, hour, minute, second, nanos, weekday, yday} of plain numbers. Month is 1..12,
 * nanos 0..999999999 within the second, weekday 0..6 with Sunday 0 (Go's time.Weekday), yday 1..366
 * (Go's YearDay). Works for any bigint; the fields are exact while they fit a JS number, which every
 * int64 nanosecond count's do.
 */
export function civilOf(ns) {
  const seconds = floorDiv(ns, NS_PER_SECOND);
  const nanos = ns - seconds * NS_PER_SECOND;
  const days = floorDiv(seconds, SECONDS_PER_DAY);
  const sod = seconds - days * SECONDS_PER_DAY;
  const { year, month, day } = civilFromDays(days);
  return {
    year,
    month,
    day,
    hour: Number(sod / 3600n),
    minute: Number((sod % 3600n) / 60n),
    second: Number(sod % 60n),
    nanos: Number(nanos),
    weekday: Number(floorMod(days + 4n, 7n)), // 1970-01-01 was a Thursday
    yday: Number(days - daysFromCivil(year, 1, 1) + 1n),
  };
}

// The inverse of daysFromCivil (Hinnant's civil_from_days).
function civilFromDays(days) {
  const z = days + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n; // [0, 146096]
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n; // [0, 399]
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n; // Mar=0 .. Feb=11
  const day = doy - (153n * mp + 2n) / 5n + 1n;
  const month = mp < 10n ? mp + 3n : mp - 9n;
  const year = yoe + era * 400n + (month <= 2n ? 1n : 0n);
  return { year: Number(year), month: Number(month), day: Number(day) };
}

/**
 * The nanoseconds since the epoch of the RFC 3339 string `text`, as a bigint, exactly as OPA's
 * time.parse_rfc3339_ns computes it: Go's time.Parse(time.RFC3339Nano, text), then a refusal with
 * "time outside of valid range" when the instant is outside the int64 nanosecond range
 * (1677-09-21T00:12:43.145224192Z .. 2262-04-11T23:47:16.854775807Z). Throws RFC3339Error carrying
 * Go's or OPA's message text.
 */
export function parseRFC3339Ns(text) {
  const p = new Parser(text);
  const year = p.year();
  p.literal('-');
  const month = p.field('01', true, 'month', 1, 12);
  p.literal('-');
  const day = p.field('02', true);
  p.literal('T');
  const hour = p.field('15', false, 'hour', 0, 23);
  p.literal(':');
  const minute = p.field('04', true, 'minute', 0, 59);
  p.literal(':');
  const second = p.field('05', true, 'second', 0, 59);
  const nanos = p.fraction();
  const offset = p.zoneOffset();
  if (p.rest !== '') {
    throw new RFC3339Error(`parsing time ${quote(text)}: extra text: ${quote(p.rest)}`);
  }
  if (day < 1 || day > daysIn(month, year)) p.rangeError('day');
  const days = daysFromCivil(year, month, day);
  const seconds = days * SECONDS_PER_DAY + BigInt(hour * 3600 + minute * 60 + second - offset);
  const ns = seconds * NS_PER_SECOND + BigInt(nanos);
  if (ns < MIN_NS || ns > MAX_NS) throw new RFC3339Error('time outside of valid range');
  return ns;
}

// A cursor over the input, mirroring Go's generic layout parser for this layout's elements.
class Parser {
  constructor(text) {
    this.text = text;
    this.rest = text;
  }

  cannotParse(elem, rest = this.rest) {
    throw new RFC3339Error(
      `parsing time ${quote(this.text)} as ${quote(LAYOUT)}: cannot parse ${quote(rest)} as ${quote(elem)}`,
    );
  }

  rangeError(field) {
    throw new RFC3339Error(`parsing time ${quote(this.text)}: ${field} out of range`);
  }

  literal(ch) {
    if (!this.rest.startsWith(ch)) this.cannotParse(ch);
    this.rest = this.rest.slice(ch.length);
  }

  // "2006": exactly four digits, the first of them a digit before the rest are even looked at.
  year() {
    const head = this.rest.slice(0, 4);
    if (this.rest.length < 4 || !isDigit(this.rest[0]) || ![...head].every(isDigit)) {
      this.cannotParse('2006');
    }
    this.rest = this.rest.slice(4);
    return Number(head);
  }

  // A numeric field: two digits when fixed, one or two when not (Go's getnum). A range, when given, is
  // checked as soon as the field is read, as Go checks it.
  field(elem, fixed, rangeField, min, max) {
    const s = this.rest;
    if (!isDigit(s[0]) || (fixed && !isDigit(s[1]))) this.cannotParse(elem);
    const width = isDigit(s[1]) ? 2 : 1;
    const value = Number(s.slice(0, width));
    this.rest = s.slice(width);
    if (rangeField !== undefined && (value < min || value > max)) this.rangeError(rangeField);
    return value;
  }

  // ".999999999": optional; a '.' or ',' followed by at least one digit, digits past the ninth
  // truncated. Anything else is left for the zone element to refuse.
  fraction() {
    const s = this.rest;
    if (s.length < 2 || (s[0] !== '.' && s[0] !== ',') || !isDigit(s[1])) return 0;
    let end = 1;
    while (end < s.length && isDigit(s[end])) end++;
    const digits = s.slice(1, end);
    this.rest = s.slice(end);
    return Number(digits.slice(0, 9).padEnd(9, '0'));
  }

  // "Z07:00": 'Z', or a sign, two hour digits, ':', two minute digits. Returns the offset in seconds
  // east of UTC. Go's range tests are > 24 hours and > 60 minutes, and a range error is reported even
  // when the sign or a digit is also bad.
  zoneOffset() {
    const s = this.rest;
    if (s.startsWith('Z')) {
      this.rest = s.slice(1);
      return 0;
    }
    if (s.length < 6 || s[3] !== ':') this.cannotParse('Z07:00');
    const hour = twoDigits(s.slice(1, 3));
    const minute = hour === null ? null : twoDigits(s.slice(4, 6));
    if (minute !== null && minute > 60) this.rangeError('time zone offset minute');
    if (hour !== null && hour > 24) this.rangeError('time zone offset hour');
    if (hour === null || minute === null || (s[0] !== '+' && s[0] !== '-')) {
      this.cannotParse('Z07:00', s);
    }
    this.rest = s.slice(6);
    return (s[0] === '-' ? -1 : 1) * (hour * 60 + minute) * 60;
  }
}

const twoDigits = (s) => (isDigit(s[0]) && isDigit(s[1]) ? Number(s) : null);
