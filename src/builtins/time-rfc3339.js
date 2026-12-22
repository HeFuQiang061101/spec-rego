// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
//
// OPA's builtin (topdown/time.go) is Go's time.Parse(time.RFC3339Nano, s) answered as Unix nanoseconds,
// refused with "time outside of valid range" when the instant falls outside the int64 nanosecond range
// instead of wrapping. The parsing, Go's exact error texts (including the generic layout parser's
// leniencies: one-digit hour, comma fraction, truncated digits past the ninth, a 24:60 zone offset),
// and the civil calendar are in ./time-rfc3339/parse.js; this file only checks the operand, registers
// the builtin, and prefixes failures with the builtin's name as OPA's handleBuiltinErr does.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { parseRFC3339Ns, RFC3339Error } from './time-rfc3339/parse.js';

export { civilOf } from './time-rfc3339/parse.js';

const NAME = 'time.parse_rfc3339_ns';

function parseRFC3339([value]) {
  if (!isString(value)) throw operandTypeError(NAME, 1, value, 'string');
  try {
    return num(parseRFC3339Ns(value));
  } catch (err) {
    if (err instanceof RFC3339Error) throw builtinError(NAME, err.message);
    throw err;
  }
}

defineBuiltin(NAME, { fn: parseRFC3339 });
