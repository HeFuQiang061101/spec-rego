// L082-cidr parsing and prefix arithmetic, after Go's net.ParseIP and net.ParseCIDR (OPA's
// topdown/net.go builds net.cidr_is_valid, net.cidr_contains and net.cidr_intersects on them).
//
// Go's rules, kept exactly:
// - An IPv4 address is four decimal octets, each 0-255, with no leading zero unless the octet is
//   exactly "0" (Go rejects "010.0.0.1" since 1.17).
// - An IPv6 address is eight groups of 1-4 hex digits, one "::" may stand for one or more zero
//   groups, and the last 32 bits may be written as an IPv4 address ("::ffff:192.0.2.1"). A zone
//   ("fe80::1%eth0") is not part of ParseIP's grammar and is refused.
// - ParseIP's answer is always 16 bytes: an IPv4 address comes back in IPv4-mapped form
//   (::ffff:a.b.c.d), so a mapped spelling and the plain IPv4 spelling are the same address.
// - A CIDR is "<address>/<ones>": an address with a colon is IPv6 (ones 0-128, an embedded IPv4
//   tail allowed), otherwise IPv4 (ones 0-32). The ones are decimal digits only, leading zeros
//   allowed ("10.0.0.0/08" is a /8); a sign, spaces or a second slash refuse the whole text. The
//   prefix's address is the masked network address, host bits cleared, 4 bytes for IPv4 and 16
//   for IPv6, as Go's IPNet holds it.
// - Families never mix: an IPv4 prefix contains no IPv6 address or prefix and an IPv6 prefix
//   contains no IPv4 one, not even ::/0 against 1.2.3.4. A mapped address counts as IPv4, so
//   10.0.0.0/8 contains ::ffff:10.1.2.3 and ::/0 does not.

const MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff];
const OCTET = /^[0-9]+$/;
const GROUP = /^[0-9a-fA-F]{1,4}$/;
const DIGITS = /^[0-9]+$/;

const frozen = (bytes) => Object.freeze({ bytes: Object.freeze(bytes) });

/** The 4 bytes of a dotted-quad IPv4 text, or null. */
function ipv4Bytes(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (!OCTET.test(part)) return null;
    if (part.length > 1 && part[0] === '0') return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

/** The group values of one side of an IPv6 text (no "::" inside), or null. */
function groupValues(text) {
  if (text === '') return [];
  const values = [];
  for (const group of text.split(':')) {
    if (!GROUP.test(group)) return null;
    values.push(parseInt(group, 16));
  }
  return values;
}

/** The 16 bytes of an IPv6 text (embedded IPv4 tail allowed), or null. */
function ipv6Bytes(text) {
  let body = text;
  if (body.includes('.')) {
    const colon = body.lastIndexOf(':');
    if (colon < 0) return null;
    const tail = ipv4Bytes(body.slice(colon + 1));
    if (tail === null) return null;
    const hi = ((tail[0] << 8) | tail[1]).toString(16);
    const lo = ((tail[2] << 8) | tail[3]).toString(16);
    body = `${body.slice(0, colon + 1)}${hi}:${lo}`;
  }
  const ellipsis = body.indexOf('::');
  let groups;
  if (ellipsis < 0) {
    groups = groupValues(body);
    if (groups === null || groups.length !== 8) return null;
  } else {
    if (body.indexOf('::', ellipsis + 1) >= 0) return null;
    const left = groupValues(body.slice(0, ellipsis));
    const right = groupValues(body.slice(ellipsis + 2));
    if (left === null || right === null) return null;
    if (left.length + right.length > 7) return null;
    groups = [...left, ...new Array(8 - left.length - right.length).fill(0), ...right];
  }
  const bytes = [];
  for (const group of groups) bytes.push(group >> 8, group & 0xff);
  return bytes;
}

/**
 * parseIP(text): the address of the IP `text` as {bytes}, always 16 bytes (an IPv4 address in
 * IPv4-mapped form, as Go's net.ParseIP answers), or null when `text` is no IP address.
 */
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  if (text.includes(':')) {
    const bytes = ipv6Bytes(text);
    return bytes === null ? null : frozen(bytes);
  }
  const bytes = ipv4Bytes(text);
  return bytes === null ? null : frozen([...MAPPED_PREFIX, ...bytes]);
}

/** `bytes` with every bit from `bits` on cleared: the network address of a prefix. */
function masked(bytes, bits) {
  return bytes.map((byte, i) => {
    const keep = bits - i * 8;
    if (keep >= 8) return byte;
    if (keep <= 0) return 0;
    return byte & ((0xff << (8 - keep)) & 0xff);
  });
}

/**
 * parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. `ip` is the masked network
 * address as parseIP answers an address ({bytes}: 4 bytes for an IPv4 prefix, 16 for IPv6) and
 * `bits` is the prefix length in ones (0-32 or 0-128).
 */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = text.slice(0, slash);
  const ones = text.slice(slash + 1);
  const v6 = addr.includes(':');
  const bytes = v6 ? ipv6Bytes(addr) : ipv4Bytes(addr);
  if (bytes === null || !DIGITS.test(ones)) return null;
  let bits = 0;
  for (const digit of ones) {
    bits = bits * 10 + (digit.charCodeAt(0) - 48);
    if (bits > 128) return null;
  }
  if (bits > (v6 ? 128 : 32)) return null;
  return Object.freeze({ ip: frozen(masked(bytes, bits)), bits });
}

/** Whether the 16 bytes are an IPv4-mapped address (Go's IP.To4() answering non-nil). */
const isMapped = (bytes) => MAPPED_PREFIX.every((byte, i) => bytes[i] === byte);

/** Whether the first `bits` bits of two same-length byte arrays agree. */
function samePrefix(a, b, bits) {
  const whole = Math.floor(bits / 8);
  for (let i = 0; i < whole; i++) {
    if (a[i] !== b[i]) return false;
  }
  const rest = bits % 8;
  if (rest === 0) return true;
  const mask = (0xff << (8 - rest)) & 0xff;
  return (a[whole] & mask) === (b[whole] & mask);
}

/** Whether prefix `a` holds every address of prefix `b` (families must match). */
function prefixContains(a, b) {
  if (a.ip.bytes.length !== b.ip.bytes.length) return false;
  if (a.bits > b.bits) return false;
  return samePrefix(a.ip.bytes, b.ip.bytes, a.bits);
}

/** Whether prefix `a` holds the address `ip` ({bytes}, 16 bytes; mapped counts as IPv4). */
function prefixContainsIP(a, ip) {
  if (a.ip.bytes.length === 4) {
    if (!isMapped(ip.bytes)) return false;
    return samePrefix(a.ip.bytes, ip.bytes.slice(12), a.bits);
  }
  if (isMapped(ip.bytes)) return false;
  return samePrefix(a.ip.bytes, ip.bytes, a.bits);
}

/**
 * net.cidr_contains' answer for the two texts: true or false, or null when either text is
 * neither a CIDR (the first) nor a CIDR or bare IP address (the second).
 */
export function cidrContains(a, b) {
  const prefix = parseCIDR(a);
  if (prefix === null) return null;
  const ip = parseIP(b);
  if (ip !== null) return prefixContainsIP(prefix, ip);
  const other = parseCIDR(b);
  if (other === null) return null;
  return prefixContains(prefix, other);
}

/**
 * net.cidr_intersects' answer for the two texts: true or false, or null when either text is
 * not a CIDR (a bare IP address is not one here, on either side).
 */
export function cidrIntersects(a, b) {
  const left = parseCIDR(a);
  const right = parseCIDR(b);
  if (left === null || right === null) return null;
  if (left.ip.bytes.length !== right.ip.bytes.length) return false;
  return samePrefix(left.ip.bytes, right.ip.bytes, Math.min(left.bits, right.bits));
}
