/** IPv4 parsing, subnet mask validation, and network calculations. */

export interface ParsedIp {
  octets: [number, number, number, number];
  normalized: string;
  uint32: number;
}

/**
 * Parses a strict dotted-quad IPv4 address.
 * Rejects leading zeros (e.g. "192.168.01.1"), missing octets, and out-of-range values.
 */
export function parseIpv4(value: string | null | undefined): ParsedIp | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    octets.push(octet);
  }

  const uint32 =
    (((octets[0]! << 24) >>> 0) +
      ((octets[1]! << 16) >>> 0) +
      ((octets[2]! << 8) >>> 0) +
      (octets[3]! >>> 0)) >>>
    0;

  return {
    octets: octets as [number, number, number, number],
    normalized: octets.join('.'),
    uint32,
  };
}

export function isValidIp(value: string | null | undefined): boolean {
  return parseIpv4(value) !== null;
}

/**
 * Parses a valid contiguous IPv4 subnet mask (e.g. 255.255.255.0 -> prefix 24).
 * Rejects non-contiguous masks such as 255.0.255.0 or 0.0.0.0.
 */
export function parseSubnetMask(
  value: string | null | undefined,
): { normalized: string; uint32: number; prefix: number } | null {
  const parsed = parseIpv4(value);
  if (!parsed) return null;

  const mask = parsed.uint32;
  if (mask === 0) return null;

  // A valid mask has contiguous 1s followed by contiguous 0s:
  // (~mask) + 1 must be a power of two (or 0 when mask === 0xffffffff).
  const inverted = (~mask) >>> 0;
  const isContiguous = ((inverted + 1) & inverted) === 0;
  if (!isContiguous) return null;

  let prefix = 0;
  let cursor = mask;
  while (cursor !== 0) {
    if ((cursor & 0x80000000) !== 0) {
      prefix += 1;
    }
    cursor = (cursor << 1) >>> 0;
  }

  return {
    normalized: parsed.normalized,
    uint32: mask,
    prefix,
  };
}

export function maskToPrefix(mask: string | null | undefined): number | null {
  const parsed = parseSubnetMask(mask);
  return parsed ? parsed.prefix : null;
}

/** Converts a CIDR prefix (1..32) to a dotted-quad subnet mask (e.g. 24 -> "255.255.255.0"). */
export function prefixToMask(prefix: number): string | null {
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) return null;
  const maskUint = prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - prefix)) >>> 0);
  return uint32ToIpv4(maskUint);
}

/** Parses CIDR notation like "192.168.10.20/24". */
export function parseCidr(
  value: string,
): { ip: string; prefix: number; mask: string } | null {
  const trimmed = value.trim();
  const slashIndex = trimmed.indexOf('/');
  if (slashIndex === -1) return null;
  const ipPart = trimmed.slice(0, slashIndex);
  const prefixPart = trimmed.slice(slashIndex + 1);
  if (!/^\d{1,2}$/.test(prefixPart)) return null;

  const parsedIp = parseIpv4(ipPart);
  const prefix = Number(prefixPart);
  const mask = prefixToMask(prefix);
  if (!parsedIp || !mask) return null;

  return { ip: parsedIp.normalized, prefix, mask };
}

export function uint32ToIpv4(value: number): string {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join('.');
}

export function getNetworkAddress(ip: string, mask: string): string | null {
  const parsedIp = parseIpv4(ip);
  const parsedMask = parseSubnetMask(mask);
  if (!parsedIp || !parsedMask) return null;
  return uint32ToIpv4((parsedIp.uint32 & parsedMask.uint32) >>> 0);
}

/** True when both IPs belong to the same subnet under the provided mask. */
export function isSameSubnet(ipA: string, ipB: string, mask: string): boolean {
  const netA = getNetworkAddress(ipA, mask);
  const netB = getNetworkAddress(ipB, mask);
  return netA !== null && netB !== null && netA === netB;
}

/** True if IP is neither the network address nor broadcast address for prefix <= 30. */
export function isUsableHostIp(ip: string, mask: string): boolean {
  const parsedIp = parseIpv4(ip);
  const parsedMask = parseSubnetMask(mask);
  if (!parsedIp || !parsedMask) return false;
  if (parsedMask.prefix >= 31) return true;

  const network = (parsedIp.uint32 & parsedMask.uint32) >>> 0;
  const broadcast = (network | (~parsedMask.uint32 >>> 0)) >>> 0;
  return parsedIp.uint32 !== network && parsedIp.uint32 !== broadcast;
}
