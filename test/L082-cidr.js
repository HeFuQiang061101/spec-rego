// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects.
//
// The leaf's 52 examples, transcribed as the builtin calls they make (a null answer below is the
// example's eval_builtin_error: the wrapper in src/builtins/cidr.js turns it into
// `net.cidr_*: invalid CIDR address: <text>`), then the edges Go's parsers decide: leading zeros,
// zones, mapped addresses, prefix-length boundaries and malformed masks. The calls go to the
// parsing/prefix helpers the builtins wrap, so this file runs on the leaf alone.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cidrContains, cidrIntersects, parseCIDR, parseIP } from '../src/builtins/cidr/parse.js';

// [example, first operand, second operand, answer] for net.cidr_contains.
const CONTAINS = [
  ['ex1', '10.0.0.0/8', '10.1.0.0/24', true],
  ['ex2', '172.17.0.0/24', '172.17.0.0/16', false],
  ['ex3', '10.0.0.0/8', '192.168.1.0/24', false],
  ['ex4', '10.0.0.0/8', '10.1.1.1/32', true],
  ['ex5', '2001:4860:4860::8888/32', '2001:4860:4860:1234::8888/40', true],
  ['ex6', '2001:4860:4860::8888/32', '2001:4860:4860:1234:5678:1234:5678:8888/128', true],
  ['ex7', '2001:4860::/96', '2001:4860::/32', false],
  ['ex8', '2001:4860::/32', 'fd1e:5bfe:8af3:9ddc::/64', false],
  ['ex9', 'not-a-cidr', '192.168.1.67', null],
  ['ex10', '192.168.1.0/28', 'not-a-cidr', null],
  ['ex11', '10.0.0.0/8', '10.1.2.3', true],
  ['ex12', '10.0.0.0/8', '192.168.1.1', false],
  ['ex13', '10.1.2.3', '10.1.2.3', null],
  ['ex14', '::1', '::1', null],
  ['ex15', '10.1.2.0/24', '10.1.2.3', true],
  ['ex16', '::/80', '::/80', true],
  ['ex17', '::8000:0:0/81', '::8000:0:0/81', true],
  ['ex18', '::/95', '::/95', true],
  ['ex19', '::/96', '::/96', true],
  ['ex20', '2001:db8::1/128', '2001:db8::1/128', true],
  ['ex21', '::/0', '::/80', true],
  ['ex22', '::/79', '::/80', true],
  ['ex23', '::/80', '::/96', true],
  ['ex24', '2001:db8::/32', '2001:db8:1::/48', true],
  ['ex25', '::/80', '::/79', false],
  ['ex26', '0:0:0:1::/80', '::/80', false],
  ['ex27', '::/96', '::/80', false],
  ['ex28', '2001:db8::/32', '2001:db9::/48', false],
  ['ex29', '2001:db8:1::/48', '2001:db8::/32', false],
  ['ex30', '::/0', '1.2.3.0/24', false],
  ['ex31', '::/0', '1.2.3.4', false],
  ['ex32', '0.0.0.0/0', '::/80', false],
  ['ex33', '1.2.3.0/24', '1.2.3.128/25', true],
  ['ex43', '10.1.2.3/24', '10.1.0.0/16', false],
];

// [example, first operand, second operand, answer] for net.cidr_intersects.
const INTERSECTS = [
  ['ex34', '192.168.1.0/25', '192.168.1.64/25', true],
  ['ex35', '192.168.1.0/24', '192.168.2.0/24', false],
  ['ex36', 'fd1e:5bfe:8af3:9ddc::/64', 'fd1e:5bfe:8af3:9ddc:1111::/72', true],
  ['ex37', 'fd1e:5bfe:8af3:9ddc::/64', '2001:4860:4860::8888/32', false],
  ['ex38', 'not-a-cidr', '192.168.1.0/24', null],
  ['ex39', '192.168.1.0/28', 'not-a-cidr', null],
  ['ex40', '10.1.2.3', '10.1.2.3', null],
  ['ex41', '10.1.2.0/24', '10.1.2.3', null],
  ['ex42', '10.1.2.0/24', '::1', null],
  ['ex43', '10.1.2.3/24', '10.1.0.0/16', true],
  ['ex44', '192.168.1.77/25', '192.168.1.1/25', true],
  ['ex44', '192.168.1.77/25', '192.168.1.200/25', false],
  ['ex45', '172.27.0.0/12', '172.16.0.0/12', true],
  ['ex45', '172.16.0.0/12', '172.27.0.0/12', true],
  ['ex45', '10.1.2.3/8', '10.9.9.9/16', true],
  ['ex45', '10.1.2.3/24', '10.1.3.0/24', false],
  ['ex46', '10.1.2.3/8', '::/0', false],
  ['ex46', '::/0', '10.1.2.3/8', false],
  ['ex47', '0.0.0.0/0', '::/0', false],
  ['ex47', '::/0', '0.0.0.0/0', false],
];

// [example, operand, answer] for net.cidr_is_valid.
const IS_VALID = [
  ['ex48', '192.168.1.0/24', true],
  ['ex49', '', false],
  ['ex50', 'there goes a string', false],
  ['ex51', '192.168.1.2', false],
  ['ex52', '2002::1234:abcd:ffff:c0a8:101/64', true],
];

test('the 52 examples: net.cidr_contains', () => {
  for (const [id, a, b, answer] of CONTAINS) {
    assert.equal(cidrContains(a, b), answer, `${id}: cidr_contains(${a}, ${b})`);
  }
});

test('the 52 examples: net.cidr_intersects', () => {
  for (const [id, a, b, answer] of INTERSECTS) {
    assert.equal(cidrIntersects(a, b), answer, `${id}: cidr_intersects(${a}, ${b})`);
  }
});

test('the 52 examples: net.cidr_is_valid', () => {
  for (const [id, a, answer] of IS_VALID) {
    assert.equal(parseCIDR(a) !== null, answer, `${id}: cidr_is_valid(${a})`);
  }
});

test('parseIP answers 16 bytes, IPv4 in mapped form', () => {
  assert.deepEqual(parseIP('192.0.2.1').bytes, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 192, 0, 2, 1]);
  assert.deepEqual(parseIP('::ffff:192.0.2.1'), parseIP('192.0.2.1'));
  assert.deepEqual(parseIP('2001:DB8::1').bytes.slice(0, 4), [0x20, 0x01, 0x0d, 0xb8]);
  assert.deepEqual(parseIP('::').bytes, new Array(16).fill(0));
  assert.deepEqual(parseIP('1:2:3:4:5:6:7:8').bytes.length, 16);
});

test('parseCIDR answers the masked network address and the ones', () => {
  assert.deepEqual(parseCIDR('192.168.1.77/24'), { ip: { bytes: [192, 168, 1, 0] }, bits: 24 });
  assert.deepEqual(parseCIDR('2001:db8:1::1/32').ip.bytes.slice(0, 4), [0x20, 0x01, 0x0d, 0xb8]);
  assert.equal(parseCIDR('2001:db8:1::1/32').ip.bytes.length, 16);
  assert.equal(parseCIDR('::ffff:10.0.0.0/104').bits, 104);
});

test('IPv4 leading zeros are refused, in addresses and embedded tails', () => {
  for (const text of ['010.0.0.1', '10.0.0.01', '00.0.0.0', '::ffff:010.0.0.1', '010.0.0.0/8']) {
    assert.equal(parseIP(text), null, text);
    assert.equal(parseCIDR(text), null, text);
  }
  assert.notEqual(parseIP('0.0.0.0'), null);
  assert.equal(cidrContains('10.0.0.0/8', '010.1.2.3'), null);
});

test('zones are refused everywhere', () => {
  assert.equal(parseIP('fe80::1%eth0'), null);
  assert.equal(parseCIDR('fe80::/64%eth0'), null);
  assert.equal(parseCIDR('fe80::%eth0/64'), null);
  assert.equal(cidrContains('fe80::/10', 'fe80::1%eth0'), null);
});

test('mapped addresses count as IPv4 for contains and intersects', () => {
  assert.equal(cidrContains('10.0.0.0/8', '::ffff:10.1.2.3'), true);
  assert.equal(cidrContains('10.0.0.0/8', '::ffff:0a01:0203'), true);
  assert.equal(cidrContains('::/0', '::ffff:10.1.2.3'), false);
  assert.equal(cidrContains('0.0.0.0/0', '::1'), false);
  assert.equal(cidrContains('::ffff:10.0.0.0/104', '::ffff:10.1.0.0/112'), true);
  assert.equal(cidrIntersects('::ffff:10.0.0.0/104', '10.0.0.0/8'), false);
  assert.equal(cidrIntersects('::ffff:10.0.0.0/104', '::ffff:10.128.0.0/105'), true);
});

test('prefix-length boundaries /0, /32 and /128', () => {
  assert.equal(cidrContains('0.0.0.0/0', '255.255.255.255'), true);
  assert.equal(cidrContains('10.1.2.3/32', '10.1.2.3'), true);
  assert.equal(cidrContains('10.1.2.3/32', '10.1.2.4'), false);
  assert.equal(cidrContains('::/0', 'ffff::ffff'), true);
  assert.equal(cidrContains('2001:db8::1/128', '2001:db8::1'), true);
  assert.equal(cidrContains('2001:db8::1/128', '2001:db8::2'), false);
  assert.equal(cidrIntersects('10.0.0.0/8', '10.255.255.255/32'), true);
  assert.equal(cidrIntersects('::1/128', '::1/128'), true);
});

test('malformed masks are refused; leading zeros in the mask are not', () => {
  for (const text of ['10.0.0.0/33', '::/129', '10.0.0.0/-1', '10.0.0.0/+8', '10.0.0.0/ 8',
    '10.0.0.0/8 ', '10.0.0.0/', '10.0.0.0/8/8', '10.0.0.0/999999999999999999999', '/8', '::ffff:10.0.0.0/129']) {
    assert.equal(parseCIDR(text), null, text);
  }
  assert.equal(parseCIDR('10.0.0.0/08').bits, 8);
  assert.equal(parseCIDR('10.0.0.0/00000000000000000008').bits, 8);
  assert.equal(parseCIDR('::/000').bits, 0);
});

test('malformed addresses are refused', () => {
  for (const text of ['', '1.2.3', '1.2.3.4.5', '256.0.0.1', '1.2.3.-1', '1..2.3', '1.2.3.4:5',
    ':', ':::', '1::2::3', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9', '1:2:3:4:5:6:7::8',
    '12345::', 'gggg::', '::ffff:1.2.3.256', '1:2:3:4:5:6:7:1.2.3.4', '-1::', ' ::1', '::1 ']) {
    assert.equal(parseIP(text), null, text);
  }
  assert.notEqual(parseIP('1:2:3:4:5:6:7::'), null);
  assert.notEqual(parseIP('::ffff:1.2.3.4'), null);
  assert.notEqual(parseIP('1:2:3:4:5:6:1.2.3.4'), null);
});
