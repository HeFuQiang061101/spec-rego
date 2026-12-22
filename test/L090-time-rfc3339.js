// L090-time-rfc3339: time.parse_rfc3339_ns and civilOf.
//
// The pure parser/calendar (src/builtins/time-rfc3339/parse.js) is tested directly so this file also
// runs outside the campaign tree; when src/index.js is present (the leaf laid over the campaign), the
// same examples are checked end to end through rego() as well.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { civilOf, parseRFC3339Ns, RFC3339Error } from '../src/builtins/time-rfc3339/parse.js';

const LAYOUT = '2006-01-02T15:04:05.999999999Z07:00';
const cannotParse = (value, rest, elem) =>
  `parsing time "${value}" as "${LAYOUT}": cannot parse "${rest}" as "${elem}"`;
const outOfRange = (value, field) => `parsing time "${value}": ${field} out of range`;

function fails(text, message) {
  assert.throws(
    () => parseRFC3339Ns(text),
    (err) => err instanceof RFC3339Error && err.message === message,
    text,
  );
}

test('the examples: epoch, an offset, and both int64 ends', () => {
  assert.equal(parseRFC3339Ns('1677-09-21T00:12:43.145224192-00:00'), -9223372036854775808n);
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00-00:00'), 0n);
  assert.equal(parseRFC3339Ns('2017-06-02T19:00:00-07:00'), 1496455200000000000n);
  assert.equal(parseRFC3339Ns('2262-04-11T23:47:16.854775807-00:00'), 9223372036854775807n);
  fails('1677-09-21T00:12:43.145224191-00:00', 'time outside of valid range');
  fails('2262-04-11T23:47:16.854775808-00:00', 'time outside of valid range');
});

test('offsets, including crossing a date boundary', () => {
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00Z'), 0n);
  assert.equal(parseRFC3339Ns('1970-01-01T01:00:00+01:00'), 0n);
  assert.equal(parseRFC3339Ns('1969-12-31T19:00:00-05:00'), 0n);
  // 2024-01-01T00:30+01:00 is 2023-12-31T23:30Z, half an hour before 2024-01-01T00:00:00Z.
  assert.equal(parseRFC3339Ns('2024-01-01T00:30:00+01:00'), 1704065400000000000n);
  assert.equal(parseRFC3339Ns('2024-01-01T00:00:00+05:30'), 1704047400000000000n);
});

test('fractional seconds: scaling, trailing zeros, truncation past nine digits', () => {
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00.1Z'), 100000000n);
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00.1200Z'), 120000000n);
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00.000000001Z'), 1n);
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00.1234567899Z'), 123456789n);
  assert.equal(parseRFC3339Ns('1969-12-31T23:59:59.999999999Z'), -1n);
});

test("Go's generic-parser leniencies still parse", () => {
  assert.equal(parseRFC3339Ns('1970-01-01T1:00:00Z'), 3600000000000n); // one-digit hour
  assert.equal(parseRFC3339Ns('1970-01-01T00:00:00,5Z'), 500000000n); // comma fraction
  // A 24:60 offset is allowed (range tests are > 24 and > 60): 25 hours east of UTC.
  assert.equal(parseRFC3339Ns('1970-01-02T00:00:00+24:60'), -3600000000000n);
});

test('leap years', () => {
  assert.equal(parseRFC3339Ns('2000-02-29T00:00:00Z'), 951782400000000000n); // divisible by 400
  assert.equal(parseRFC3339Ns('2024-02-29T12:00:00Z'), 1709208000000000000n);
  assert.equal(parseRFC3339Ns('1900-03-01T00:00:00Z'), -2203891200000000000n); // 1900 not a leap year
  fails('1900-02-29T00:00:00Z', outOfRange('1900-02-29T00:00:00Z', 'day'));
  fails('2023-02-29T00:00:00Z', outOfRange('2023-02-29T00:00:00Z', 'day'));
  fails('2023-04-31T00:00:00Z', outOfRange('2023-04-31T00:00:00Z', 'day'));
});

test('years 0000 and 9999 parse as dates but fall outside the int64 nanosecond range', () => {
  fails('0000-01-01T00:00:00Z', 'time outside of valid range');
  fails('9999-12-31T23:59:59Z', 'time outside of valid range');
  fails('1677-09-21T00:12:43Z', 'time outside of valid range'); // before the minimum instant
  fails('2262-04-12T00:00:00Z', 'time outside of valid range'); // after the maximum instant
});

test('field ranges are Go\'s, reported as each field is read', () => {
  fails('2023-13-01T00:00:00Z', outOfRange('2023-13-01T00:00:00Z', 'month'));
  fails('2023-00-01T00:00:00Z', outOfRange('2023-00-01T00:00:00Z', 'month'));
  fails('2023-01-00T00:00:00Z', outOfRange('2023-01-00T00:00:00Z', 'day'));
  fails('2023-01-01T24:00:00Z', outOfRange('2023-01-01T24:00:00Z', 'hour'));
  fails('2023-01-01T00:60:00Z', outOfRange('2023-01-01T00:60:00Z', 'minute'));
  fails('2023-01-01T23:59:60Z', outOfRange('2023-01-01T23:59:60Z', 'second')); // no leap seconds
  fails('2023-01-01T00:00:00+25:00', outOfRange('2023-01-01T00:00:00+25:00', 'time zone offset hour'));
  fails('2023-01-01T00:00:00+07:61', outOfRange('2023-01-01T00:00:00+07:61', 'time zone offset minute'));
  // Both offset fields bad: Go's minute assignment overwrites the hour's, so minute is reported.
  fails('2023-01-01T00:00:00+25:61', outOfRange('2023-01-01T00:00:00+25:61', 'time zone offset minute'));
  // A range error wins over a bad sign, as in Go.
  fails('2023-01-01T00:00:00X25:00', outOfRange('2023-01-01T00:00:00X25:00', 'time zone offset hour'));
});

test('syntax failures carry Go\'s cannot-parse text', () => {
  fails('', cannotParse('', '', '2006'));
  fails('999-01-01T00:00:00Z', cannotParse('999-01-01T00:00:00Z', '999-01-01T00:00:00Z', '2006'));
  fails('10000-01-01T00:00:00Z', cannotParse('10000-01-01T00:00:00Z', '0-01-01T00:00:00Z', '-'));
  fails('2023-1-01T00:00:00Z', cannotParse('2023-1-01T00:00:00Z', '1-01T00:00:00Z', '01'));
  fails('2023-01-01 00:00:00Z', cannotParse('2023-01-01 00:00:00Z', ' 00:00:00Z', 'T'));
  fails('2023-01-01t00:00:00Z', cannotParse('2023-01-01t00:00:00Z', 't00:00:00Z', 'T')); // lowercase t
  fails('2023-01-01T00:00:00z', cannotParse('2023-01-01T00:00:00z', 'z', 'Z07:00')); // lowercase z
  fails('2023-01-01T00:00:00', cannotParse('2023-01-01T00:00:00', '', 'Z07:00')); // no zone
  fails('2023-01-01T00:00:00+0700', cannotParse('2023-01-01T00:00:00+0700', '+0700', 'Z07:00'));
  fails('2023-01-01T00:00:00.Z', cannotParse('2023-01-01T00:00:00.Z', '.Z', 'Z07:00'));
  fails('2023-01-01T00:00Z', cannotParse('2023-01-01T00:00Z', 'Z', ':')); // seconds required
  fails(
    '2023-01-01T00:00:00Zjunk',
    'parsing time "2023-01-01T00:00:00Zjunk": extra text: "junk"',
  );
  fails(
    '2023-01-01T00:00:00+07:00:00',
    'parsing time "2023-01-01T00:00:00+07:00:00": extra text: ":00"',
  );
  // Go's quote() escapes non-ASCII bytes of the UTF-8 encoding.
  fails(
    '2023-01-01T00:00:00é',
    `parsing time "2023-01-01T00:00:00\\xc3\\xa9" as "${LAYOUT}": cannot parse "\\xc3\\xa9" as "Z07:00"`,
  );
});

test('civilOf: epoch, negative nanoseconds, and both int64 ends', () => {
  assert.deepEqual(civilOf(0n), {
    year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0, nanos: 0, weekday: 4, yday: 1,
  });
  assert.deepEqual(civilOf(-1n), {
    year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59,
    nanos: 999999999, weekday: 3, yday: 365,
  });
  assert.deepEqual(civilOf(-9223372036854775808n), {
    year: 1677, month: 9, day: 21, hour: 0, minute: 12, second: 43,
    nanos: 145224192, weekday: 2, yday: 264,
  });
  assert.deepEqual(civilOf(9223372036854775807n), {
    year: 2262, month: 4, day: 11, hour: 23, minute: 47, second: 16,
    nanos: 854775807, weekday: 5, yday: 101,
  });
});

test('civilOf inverts parseRFC3339Ns, weekday and yday included', () => {
  // 2026-12-20 was a Sunday, the 354th day of a non-leap year.
  assert.deepEqual(civilOf(parseRFC3339Ns('2026-12-20T08:40:00+08:00')), {
    year: 2026, month: 12, day: 20, hour: 0, minute: 40, second: 0, nanos: 0, weekday: 0, yday: 354,
  });
  // Leap day, and an offset that pulls the UTC date back into the previous year.
  assert.deepEqual(civilOf(parseRFC3339Ns('2024-02-29T23:59:59.5Z')), {
    year: 2024, month: 2, day: 29, hour: 23, minute: 59, second: 59,
    nanos: 500000000, weekday: 4, yday: 60,
  });
  assert.deepEqual(civilOf(parseRFC3339Ns('2024-01-01T00:30:00+01:00')), {
    year: 2023, month: 12, day: 31, hour: 23, minute: 30, second: 0, nanos: 0, weekday: 0, yday: 365,
  });
});

// End to end through rego(), when the campaign tree is present.
let rego = null;
try {
  ({ rego } = await import('../src/index.js'));
} catch (err) {
  if (!String(err.message).includes('/src/index.js')) throw err; // only "no campaign tree here" skips
  rego = null;
}

test('through rego(): the examples and the strict errors', { skip: rego === null }, () => {
  const run = (query, extra = {}) => rego({ query, ...extra });
  const bound = (text, value) =>
    `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;
  const q = 'x := time.parse_rfc3339_ns("2017-06-02T19:00:00-07:00")';
  assert.equal(run(q), bound(q, '1496455200000000000'));
  assert.throws(
    () => run('x := time.parse_rfc3339_ns("2262-04-11T23:47:16.854775808-00:00")', { strict: true }),
    (err) => err.code === 'eval_builtin_error'
      && err.message === 'time.parse_rfc3339_ns: time outside of valid range',
  );
  assert.throws(
    () => run('x := time.parse_rfc3339_ns(input)', { input: '1', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'time.parse_rfc3339_ns: operand 1 must be string but got number',
  );
  // Not strict: a bad string leaves the call undefined.
  assert.equal(run('x := time.parse_rfc3339_ns("junk")'), '[]');
});
