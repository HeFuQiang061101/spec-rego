// L094-duration: time.parse_duration_ns, Go's time.ParseDuration with OPA's extra units.
//
// OPA's builtin (topdown/time.go) parses a possibly signed sequence of decimal numbers, each with an
// optional fraction and a unit suffix, and answers the nanosecond count as a number. The units are Go's
// ns, us (also µs U+00B5 and μs U+03BC), ms, s, m and h, plus OPA's d (24h), w (7d) and y (365d). A bare
// "0" (after the sign) is zero; every other number needs its unit. The magnitude is an int64 count of
// nanoseconds: 9223372036854775807ns is the largest positive value, and anything past the int64 range is
// refused, which the evaluator leaves undefined unless builtin errors are strict.
//
// The parse follows Go's algorithm step for step, so its edges match: the integer part is exact (a
// bigint here, Go's uint64), while a fraction accumulates only until it would overflow, further digits
// being consumed but dropped, and contributes float64(f) * (float64(unit) / scale) truncated toward
// zero. Failures carry Go's words: `time: invalid duration "…"`, `time: missing unit in duration "…"`,
// `time: unknown unit "…" in duration "…"`, quoted as Go's time package quotes them (a non-ASCII or
// control character as \xNN per UTF-8 byte). A non-string operand is the operand type error.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const NAME = 'time.parse_duration_ns';
const MAX = 1n << 63n; // the largest magnitude Go's parser carries; the positive limit is MAX - 1

const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n], // U+00B5, the micro symbol
  ['μs', 1000n], // U+03BC, the Greek small letter mu
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
  ['d', 86400000000000n],
  ['w', 604800000000000n],
  ['y', 31536000000000000n],
]);

const isDigit = (c) => c >= '0' && c <= '9';

// Go's time.quote: printable ASCII as itself, '"' and '\' escaped, anything else \xNN per UTF-8 byte.
function quote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x80) {
      out += ch === '"' || ch === '\\' ? `\\${ch}` : ch;
    } else {
      for (const byte of utf8(cp)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

function utf8(cp) {
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

const invalid = (orig) => builtinError(NAME, `time: invalid duration ${quote(orig)}`);

// Go's leadingInt: the leading [0-9]* of s from i, refusing a value past MAX. Answers [value, next i].
function leadingInt(s, i, orig) {
  let x = 0n;
  for (; i < s.length && isDigit(s[i]); i++) {
    if (x > MAX / 10n) throw invalid(orig);
    x = x * 10n + BigInt(s.charCodeAt(i) - 48);
    if (x > MAX) throw invalid(orig);
  }
  return [x, i];
}

// Go's leadingFraction: the leading [0-9]* of s from i as [f, scale, next i], where the fraction's
// value is f / scale. Digits past the point where f would overflow are consumed but not accumulated,
// so a long fraction keeps only the precision Go keeps.
function leadingFraction(s, i) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  for (; i < s.length && isDigit(s[i]); i++) {
    if (overflow) continue;
    if (x > (MAX - 1n) / 10n) {
      overflow = true;
      continue;
    }
    const y = x * 10n + BigInt(s.charCodeAt(i) - 48);
    if (y > MAX) {
      overflow = true;
      continue;
    }
    x = y;
    scale *= 10;
  }
  return [x, scale, i];
}

// One <number><unit> segment of s from i, added to the running magnitude d. Answers [d, next i].
function segment(s, i, d, orig) {
  if (!(s[i] === '.' || isDigit(s[i]))) throw invalid(orig);
  const start = i;
  let v;
  [v, i] = leadingInt(s, i, orig);
  const pre = i !== start; // digits before a period
  let f = 0n;
  let scale = 1;
  let post = false; // digits after a period
  if (s[i] === '.') {
    const before = ++i;
    [f, scale, i] = leadingFraction(s, i);
    post = i !== before;
  }
  if (!pre && !post) throw invalid(orig); // no digits, e.g. ".s"
  const unitStart = i;
  while (i < s.length && s[i] !== '.' && !isDigit(s[i])) i++;
  if (i === unitStart) throw builtinError(NAME, `time: missing unit in duration ${quote(orig)}`);
  const unitText = s.slice(unitStart, i);
  const unit = UNITS.get(unitText);
  if (unit === undefined) {
    throw builtinError(NAME, `time: unknown unit ${quote(unitText)} in duration ${quote(orig)}`);
  }
  if (v > MAX / unit) throw invalid(orig);
  v *= unit;
  if (f > 0n) {
    // float64 is needed to be nanosecond accurate for fractions of hours (and of OPA's larger units).
    v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
    if (v > MAX) throw invalid(orig);
  }
  d += v;
  if (d > MAX) throw invalid(orig);
  return [d, i];
}

function parseDurationNs([value]) {
  if (!isString(value)) throw operandTypeError(NAME, 1, value, 'string');
  const orig = value;
  let i = 0;
  let neg = false;
  if (value[i] === '-' || value[i] === '+') {
    neg = value[i] === '-';
    i++;
  }
  if (value.slice(i) === '0') return num(0n); // the special case: a bare zero needs no unit
  if (i >= value.length) throw invalid(orig);
  let d = 0n;
  while (i < value.length) [d, i] = segment(value, i, d, orig);
  if (!neg && d > MAX - 1n) throw invalid(orig);
  return num(neg ? -d : d);
}

defineBuiltin(NAME, { fn: parseDurationNs });
