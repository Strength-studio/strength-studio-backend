import { isIP } from 'node:net';
import type { IncomingMessage } from 'node:http';

export interface TrustedProxyRule {
  raw: string;
  family: 4 | 6;
  network: bigint;
  prefix: number;
  mask: bigint;
}

const IPV4_MAX_BITS = 32n;
const IPV6_MAX_BITS = 128n;

export function normalizeIp(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let value = raw.trim().toLowerCase();
  if (!value) return null;
  // Strip IPv6 zone identifier if present (e.g. fe80::1%eth0)
  const zoneIdx = value.indexOf('%');
  if (zoneIdx !== -1) value = value.slice(0, zoneIdx);
  // Normalize IPv4-mapped IPv6 addresses (::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (value.startsWith('::ffff:')) {
    const rest = value.slice(7);
    if (isIP(rest) === 4) return rest;
  }
  const family = isIP(value);
  if (family !== 4 && family !== 6) return null;
  return value;
}

function parseIpv4ToBigInt(ip: string): bigint {
  const parts = ip.split('.').map((octet) => Number(octet));
  return (
    (BigInt(parts[0]) << 24n) |
    (BigInt(parts[1]) << 16n) |
    (BigInt(parts[2]) << 8n) |
    BigInt(parts[3])
  );
}

function parseIpv6ToBigInt(ip: string): bigint {
  // Expand IPv4 suffix if present (e.g. ::ffff:192.0.2.128)
  let normalized = ip;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4ToBigInt(normalized.slice(lastColon + 1));
    const hi = ((v4 >> 16n) & 0xffffn).toString(16);
    const lo = (v4 & 0xffffn).toString(16);
    normalized = normalized.slice(0, lastColon + 1) + `${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) {
    throw new Error(`Invalid IPv6 address: ${ip}`);
  }
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0 || (halves.length === 1 && missing !== 0)) {
    throw new Error(`Invalid IPv6 address: ${ip}`);
  }
  const groups = [
    ...left,
    ...Array.from({ length: missing }, () => '0'),
    ...right,
  ];
  let result = 0n;
  for (const group of groups) {
    result = (result << 16n) | BigInt(parseInt(group, 16));
  }
  return result;
}

function ipToBigInt(ip: string): { family: 4 | 6; value: bigint } | null {
  const normalized = normalizeIp(ip);
  if (!normalized) return null;
  const family = isIP(normalized);
  if (family === 4) {
    return { family: 4, value: parseIpv4ToBigInt(normalized) };
  }
  if (family === 6) {
    return { family: 6, value: parseIpv6ToBigInt(normalized) };
  }
  return null;
}

function maskForPrefix(family: 4 | 6, prefix: number): bigint {
  const totalBits = family === 4 ? IPV4_MAX_BITS : IPV6_MAX_BITS;
  const shift = totalBits - BigInt(prefix);
  const allOnes = (1n << totalBits) - 1n;
  return prefix === 0 ? 0n : (allOnes << shift) & allOnes;
}

export function parseTrustedProxies(
  raw: string | undefined,
): TrustedProxyRule[] {
  if (raw === undefined || raw.trim() === '') return [];
  const items = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (items.length === 0) return [];

  const rules: TrustedProxyRule[] = [];
  for (const item of items) {
    if (
      item === '*' ||
      item.toLowerCase() === 'true' ||
      item.toLowerCase() === 'false' ||
      item.toLowerCase() === 'all'
    ) {
      throw new Error(
        `TRUSTED_PROXIES must list explicit IPs or CIDRs; "${item}" is not permitted`,
      );
    }
    const parts = item.split('/');
    if (parts.length > 2) {
      throw new Error(`TRUSTED_PROXIES contains an invalid CIDR entry: ${item}`);
    }
    const addr = normalizeIp(parts[0]);
    if (!addr) {
      throw new Error(`TRUSTED_PROXIES contains an invalid IP address: ${item}`);
    }
    const parsed = ipToBigInt(addr);
    if (!parsed) {
      throw new Error(`TRUSTED_PROXIES contains an invalid IP address: ${item}`);
    }
    const maxPrefix = parsed.family === 4 ? 32 : 128;
    const minPrefix = parsed.family === 4 ? 8 : 32;
    let prefix = maxPrefix;
    if (parts.length === 2) {
      if (!/^\d+$/.test(parts[1])) {
        throw new Error(`TRUSTED_PROXIES contains an invalid CIDR prefix: ${item}`);
      }
      prefix = Number(parts[1]);
      if (!Number.isInteger(prefix) || prefix < minPrefix || prefix > maxPrefix) {
        throw new Error(
          `TRUSTED_PROXIES CIDR prefix for IPv${parsed.family} must be between /${minPrefix} and /${maxPrefix}: ${item}`,
        );
      }
    }
    const mask = maskForPrefix(parsed.family, prefix);
    rules.push({
      raw: item,
      family: parsed.family,
      network: parsed.value & mask,
      prefix,
      mask,
    });
  }
  return rules;
}

export function isTrustedProxyIp(
  ip: string | undefined | null,
  rules: readonly TrustedProxyRule[] | undefined,
): boolean {
  if (!rules || rules.length === 0) return false;
  const parsed = ip ? ipToBigInt(ip) : null;
  if (!parsed) return false;
  for (const rule of rules) {
    if (rule.family === parsed.family && (parsed.value & rule.mask) === rule.network) {
      return true;
    }
  }
  return false;
}

function forwardedForEntries(header: string | string[] | undefined): string[] {
  if (!header) return [];
  const rawList = Array.isArray(header) ? header : [header];
  const entries: string[] = [];
  for (const item of rawList) {
    for (const part of item.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length > 0) entries.push(trimmed);
    }
  }
  return entries;
}

/**
 * Resolves the authoritative client IP by walking X-Forwarded-For right-to-left
 * strictly across configured trusted proxies. Spoofed headers from untrusted peers
 * or malformed hops are ignored.
 */
export function resolveClientIp(
  req: Pick<IncomingMessage, 'headers' | 'socket'> & { ip?: string },
  rules: readonly TrustedProxyRule[] | undefined,
): string {
  const remote = normalizeIp(req.socket?.remoteAddress) ?? normalizeIp(req.ip) ?? '0.0.0.0';
  if (!isTrustedProxyIp(remote, rules)) {
    return remote;
  }

  const hops = forwardedForEntries(req.headers?.['x-forwarded-for']);
  if (hops.length === 0) {
    return remote;
  }

  let current = remote;
  for (let i = hops.length - 1; i >= 0; i--) {
    const hop = normalizeIp(hops[i]);
    if (!hop) {
      // Malformed X-Forwarded-For hop: refuse to walk further left into attacker-controlled text.
      return current;
    }
    current = hop;
    if (!isTrustedProxyIp(hop, rules)) {
      return hop;
    }
  }
  return current;
}

/**
 * Resolves effective request protocol (http or https), honoring X-Forwarded-Proto
 * only when the immediate peer socket is a configured trusted proxy.
 */
export function resolveRequestProtocol(
  req: Pick<IncomingMessage, 'headers' | 'socket'>,
  rules: readonly TrustedProxyRule[] | undefined,
): 'http' | 'https' {
  const socketEncrypted =
    Boolean(req.socket && 'encrypted' in req.socket && (req.socket as { encrypted?: boolean }).encrypted);
  const remote = normalizeIp(req.socket?.remoteAddress);
  if (!isTrustedProxyIp(remote, rules)) {
    return socketEncrypted ? 'https' : 'http';
  }
  const raw = req.headers?.['x-forwarded-proto'];
  const entries = forwardedForEntries(raw);
  const rightmost = entries[entries.length - 1]?.toLowerCase();
  if (rightmost === 'https') return 'https';
  if (rightmost === 'http') return 'http';
  return socketEncrypted ? 'https' : 'http';
}
