// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and
// ParseIP). The parsing and prefix arithmetic live in ./cidr/parse.js; this file is the builtin
// wiring: string operands checked in OPA's words, and a text that is no CIDR refused with Go's
// ParseCIDR error, `invalid CIDR address: <text>`, under the builtin's name. net.cidr_contains'
// second operand may be a bare IP address; net.cidr_intersects takes CIDRs on both sides, and a
// bare address there is the same error. net.cidr_is_valid never fails on a string: it answers
// whether the text is a CIDR at all.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { cidrContains, cidrIntersects, parseCIDR, parseIP } from './cidr/parse.js';

export { parseCIDR, parseIP };

/** The two string operands of a two-operand builtin, checked before either is parsed. */
function operands(name, [a, b]) {
  return [operandOf(name, 1, a, 'string'), operandOf(name, 2, b, 'string')];
}

/** Go's ParseCIDR refusal of `text`, as the builtin `name`'s error. */
const invalidCIDR = (name, text) => builtinError(name, `invalid CIDR address: ${text}`);

function isValid([a]) {
  return parseCIDR(operandOf('net.cidr_is_valid', 1, a, 'string')) !== null;
}

function contains(args) {
  const [a, b] = operands('net.cidr_contains', args);
  const answer = cidrContains(a, b);
  if (answer !== null) return answer;
  throw invalidCIDR('net.cidr_contains', parseCIDR(a) === null ? a : b);
}

function intersects(args) {
  const [a, b] = operands('net.cidr_intersects', args);
  const answer = cidrIntersects(a, b);
  if (answer !== null) return answer;
  throw invalidCIDR('net.cidr_intersects', parseCIDR(a) === null ? a : b);
}

defineBuiltin('net.cidr_is_valid', { fn: isValid });
defineBuiltin('net.cidr_contains', { fn: contains });
defineBuiltin('net.cidr_intersects', { fn: intersects });
