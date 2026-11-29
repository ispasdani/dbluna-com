import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns/promises";

/**
 * Guards server-side outbound connections to user-supplied hosts (such as live
 * database schema imports). In production, connecting to localhost, RFC 1918,
 * or link-local metadata endpoints (e.g. 169.254.169.254) would target our own
 * infrastructure rather than the user's database, so those are refused.
 */

const blocked = new BlockList();

// IPv4: "this network", RFC 1918 private, CGNAT, loopback, link-local (incl.
// cloud metadata 169.254.169.254), IETF protocol assignments, documentation,
// benchmarking, multicast, and reserved/broadcast ranges.
blocked.addSubnet("0.0.0.0", 8, "ipv4");
blocked.addSubnet("10.0.0.0", 8, "ipv4");
blocked.addSubnet("100.64.0.0", 10, "ipv4");
blocked.addSubnet("127.0.0.0", 8, "ipv4");
blocked.addSubnet("169.254.0.0", 16, "ipv4");
blocked.addSubnet("172.16.0.0", 12, "ipv4");
blocked.addSubnet("192.0.0.0", 24, "ipv4");
blocked.addSubnet("192.0.2.0", 24, "ipv4");
blocked.addSubnet("192.168.0.0", 16, "ipv4");
blocked.addSubnet("198.18.0.0", 15, "ipv4");
blocked.addSubnet("198.51.100.0", 24, "ipv4");
blocked.addSubnet("203.0.113.0", 24, "ipv4");
blocked.addSubnet("224.0.0.0", 4, "ipv4");
blocked.addSubnet("240.0.0.0", 4, "ipv4");

// IPv6: unspecified, loopback, NAT64, discard, documentation, unique-local,
// link-local, deprecated site-local, and multicast ranges.
blocked.addAddress("::", "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("64:ff9b::", 96, "ipv6");
blocked.addSubnet("64:ff9b:1::", 48, "ipv6");
blocked.addSubnet("100::", 64, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("fec0::", 10, "ipv6");
blocked.addSubnet("ff00::", 8, "ipv6");

/**
 * Extracts an embedded IPv4 address from an IPv4-mapped IPv6 address in either
 * dotted (`::ffff:127.0.0.1`, `0:0:0:0:0:ffff:10.0.0.1`) or hexadecimal
 * (`::ffff:7f00:1`, `0:0:0:0:0:ffff:7f00:0001`) notation.
 */
function extractMappedIpv4(address: string): string | null {
  const lower = address.toLowerCase();
  const dotted = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (dotted) return dotted[1];

  const hex = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hex) {
    const hi = Number.parseInt(hex[1], 16);
    const lo = Number.parseInt(hex[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }

  return null;
}

function normalizeIpLiteral(address: string): string {
  let cleaned = address.trim();
  if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
    cleaned = cleaned.slice(1, -1);
  }
  const zoneIndex = cleaned.indexOf("%");
  if (zoneIndex !== -1) {
    cleaned = cleaned.slice(0, zoneIndex);
  }
  return cleaned;
}

export function isPrivateAddress(address: string): boolean {
  const cleaned = normalizeIpLiteral(address);

  const mappedIpv4 = extractMappedIpv4(cleaned);
  if (mappedIpv4) return isPrivateAddress(mappedIpv4);

  const family = isIP(cleaned);
  if (family === 4) return blocked.check(cleaned, "ipv4");
  if (family === 6) return blocked.check(cleaned, "ipv6");

  // Not a valid IP literal — fail closed.
  return true;
}

export function validatePort(port: unknown): number {
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Port must be an integer between 1 and 65535.");
  }
  return port;
}

export interface ResolvedPublicHost {
  /** Verified public IP address to connect to directly (prevents DNS rebinding). */
  address: string;
  /** Original hostname for TLS SNI and certificate verification (omitted for IP literals). */
  serverName?: string;
}

export type HostLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

const PRIVATE_HOST_ERROR =
  "Private, local, and internal addresses cannot be reached from DBLuna's servers. Use a publicly reachable database host.";

/**
 * Resolves `host` and verifies that every resolved address is publicly
 * routable. Callers must connect to `address` (not re-resolve `host`) while
 * passing `serverName` for TLS SNI / certificate verification so a DNS record
 * cannot rebind to a private IP between validation and connect.
 */
export async function resolvePublicHost(
  host: string,
  lookupFn: HostLookupFn = lookup
): Promise<ResolvedPublicHost> {
  const trimmed = host.trim();
  if (!trimmed) {
    throw new Error("Host is required.");
  }

  if (/[\s/\\@]/.test(trimmed)) {
    throw new Error("Host must be a valid hostname or IP address.");
  }

  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;

  if (isIP(unbracketed)) {
    if (isPrivateAddress(unbracketed)) {
      throw new Error(PRIVATE_HOST_ERROR);
    }
    return { address: unbracketed };
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookupFn(unbracketed, { all: true });
  } catch {
    throw new Error(`Could not resolve host "${unbracketed}".`);
  }

  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error(PRIVATE_HOST_ERROR);
  }

  return {
    address: addresses[0].address,
    serverName: unbracketed,
  };
}
