// L094-duration: time.parse_duration_ns (Go's time.ParseDuration plus OPA's d, w and y units).
//
// The leaf's examples, transcribed: "100ms" is 100000000; the compound/fractional/signed/extended set
// below; overflow ("9223372036854775808ns") and a missing unit ("1") are undefined, which at this level
// is the builtin throwing its eval_builtin_error for the evaluator to set aside. The remaining cases pin
// the edges Go's algorithm decides: compound and repeated segments, fractions in several segments and
// their truncation, signs, the int64 boundary on both sides, and Go's exact error words.
//
// Locally there is no src/core or src/index.js beside this leaf, so the harness builds minimal core
// stand-ins (same names, same error shapes as DESIGN.md "Errors") in a temp directory, copies the real
// src/builtins/duration.js next to them, and calls the registered builtin directly. In the full tree
// this file should be rewritten in the rego({query}) style of the other leaves' tests.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'l094-duration-'));
mkdirSync(join(root, 'src', 'builtins'), { recursive: true });
mkdirSync(join(root, 'src', 'core'), { recursive: true });
copyFileSync(join(here, '..', 'src', 'builtins', 'duration.js'), join(root, 'src', 'builtins', 'duration.js'));
writeFileSync(join(root, 'src', 'core', 'number.js'),
  'export const num = (x) => Object.freeze({ text: x.toString() });\n');
writeFileSync(join(root, 'src', 'core', 'value.js'), `
export const isString = (v) => typeof v === 'string';
export const typeName = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
`);
writeFileSync(join(root, 'src', 'core', 'operands.js'), `
import { typeName } from './value.js';
const err = (code, message) => Object.assign(new Error(message), { code });
export const operandTypeError = (name, pos, got, ...expected) =>
  err('eval_type_error', \`\${name}: operand \${pos} must be \${expected.join(', ')} but got \${typeName(got)}\`);
export const builtinError = (name, message) => err('eval_builtin_error', \`\${name}: \${message}\`);
`);
writeFileSync(join(root, 'src', 'core', 'registry.js'),
  'export const registered = new Map();\nexport const defineBuiltin = (name, impl) => registered.set(name, impl);\n');

const { registered } = await import(pathToFileURL(join(root, 'src', 'core', 'registry.js')));
await import(pathToFileURL(join(root, 'src', 'builtins', 'duration.js')));
const fn = registered.get('time.parse_duration_ns').fn;
const parse = (s) => fn([s]).text;
const fails = (s, message) => assert.throws(
  () => fn([s]),
  (err) => err.code === 'eval_builtin_error' && err.message === `time.parse_duration_ns: ${message}`,
);

test('the examples', () => {
  assert.equal(parse('100ms'), '100000000');
  assert.equal(parse('1h30m'), '5400000000000');
  assert.equal(parse('1.5h'), '5400000000000');
  assert.equal(parse('1d'), '86400000000000');
  assert.equal(parse('1w'), '604800000000000');
  assert.equal(parse('1d2h'), '93600000000000');
  assert.equal(parse('1y'), '31536000000000000');
  assert.equal(parse('-1h'), '-3600000000000');
  assert.equal(parse('0'), '0');
  assert.equal(parse('9223372036854775807ns'), '9223372036854775807');
  fails('9223372036854775808ns', 'time: invalid duration "9223372036854775808ns"');
  fails('1', 'time: missing unit in duration "1"');
});

test('every unit, compound, repeated and out of order', () => {
  assert.equal(parse('1ns'), '1');
  assert.equal(parse('1us'), '1000');
  assert.equal(parse('1µs'), '1000');
  assert.equal(parse('1μs'), '1000');
  assert.equal(parse('1ms'), '1000000');
  assert.equal(parse('1s'), '1000000000');
  assert.equal(parse('1m'), '60000000000');
  assert.equal(parse('2h45m'), '9900000000000');
  assert.equal(parse('1y2w3d'), '33004800000000000');
  assert.equal(parse('1h1h'), '7200000000000');
  assert.equal(parse('30m1h'), '5400000000000');
  assert.equal(parse('0s'), '0');
  assert.equal(parse('0001s'), '1000000000');
});

test('fractions, in several segments, truncated as Go truncates', () => {
  assert.equal(parse('1.5h30.5m'), '7230000000000');
  assert.equal(parse('.5s'), '500000000');
  assert.equal(parse('1.s'), '1000000000');
  assert.equal(parse('1.5us'), '1500');
  assert.equal(parse('1.5d'), '129600000000000');
  assert.equal(parse('0.5w'), '302400000000000');
  assert.equal(parse('1.5y'), '47304000000000000');
  assert.equal(parse('0.000000001s'), '1');
  assert.equal(parse('0.0000000001s'), '0'); // a tenth of a nanosecond truncates away
  assert.equal(parse('1.9999999999s'), '1999999999');
  // Digits past Go's fraction accumulator are dropped, not rounded: 0.1234567890123…s stays 123456789ns.
  assert.equal(parse('0.123456789012345678901234567890s'), '123456789');
  assert.equal(parse('9223372036854775807.5ns'), '9223372036854775807'); // the .5 truncates to 0
});

test('signs and the bare zero', () => {
  assert.equal(parse('+1h'), '3600000000000');
  assert.equal(parse('-1h30m'), '-5400000000000');
  assert.equal(parse('-0'), '0');
  assert.equal(parse('+0'), '0');
  assert.equal(parse('-0s'), '0');
  fails('00', 'time: missing unit in duration "00"');
  fails('-', 'time: invalid duration "-"');
  fails('+', 'time: invalid duration "+"');
  fails('--1h', 'time: invalid duration "--1h"');
  fails('1h-30m', 'time: unknown unit "h-" in duration "1h-30m"');
});

test('the int64 boundary', () => {
  assert.equal(parse('2562047h47m16.854775807s'), '9223372036854775807');
  assert.equal(parse('-9223372036854775808ns'), '-9223372036854775808');
  fails('2562047h47m16.854775808s', 'time: invalid duration "2562047h47m16.854775808s"');
  fails('-9223372036854775809ns', 'time: invalid duration "-9223372036854775809ns"');
  fails('9223372036854775807ns1ns', 'time: invalid duration "9223372036854775807ns1ns"');
  fails('10000000000y', 'time: invalid duration "10000000000y"');
  fails('99999999999999999999999ns', 'time: invalid duration "99999999999999999999999ns"');
});

test('malformed durations carry Go\'s words', () => {
  fails('', 'time: invalid duration ""');
  fails('1x', 'time: unknown unit "x" in duration "1x"');
  fails('1fortnight', 'time: unknown unit "fortnight" in duration "1fortnight"');
  fails('1h30', 'time: missing unit in duration "1h30"');
  fails('1.5', 'time: missing unit in duration "1.5"');
  fails('1.5.5s', 'time: missing unit in duration "1.5.5s"');
  fails('.s', 'time: invalid duration ".s"');
  fails('h', 'time: invalid duration "h"');
  fails(' 1h', 'time: invalid duration " 1h"');
  fails('1 h', 'time: unknown unit " h" in duration "1 h"');
  fails('1H', 'time: unknown unit "H" in duration "1H"');
  fails('1µx', 'time: unknown unit "\\xc2\\xb5x" in duration "1\\xc2\\xb5x"');
});

test('a non-string operand is the operand type error', () => {
  for (const [value, type] of [[1, 'number'], [null, 'null'], [true, 'boolean'], [[], 'array']]) {
    assert.throws(
      () => fn([value]),
      (err) => err.code === 'eval_type_error'
        && err.message === `time.parse_duration_ns: operand 1 must be string but got ${type}`,
    );
  }
});
