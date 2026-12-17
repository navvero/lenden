import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/** Loopback, private, link-local, carrier-grade NAT, multicast and other non-public ranges. */
const blocked = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
// IPv4-mapped/translated forms (::ffff:a.b.c.d, 64:ff9b::/96) are checked as the IPv4 they carry.
for (const [net, prefix] of [["::", 128], ["::1", 128], ["::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

/** The IPv4 address inside an IPv4-mapped (::ffff:…) or NAT64 (64:ff9b::…) IPv6 address, if any. */
function embeddedIpv4(ip: string): string | null {
  const m = /^(?:::ffff:|64:ff9b::)(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(ip);
  if (!m) return null;
  if (m[1]) return m[1];
  const hi = Number.parseInt(m[2], 16);
  const lo = Number.parseInt(m[3], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

function privateAddress(ip: string): boolean {
  const v4 = embeddedIpv4(ip) ?? ip;
  return isIP(v4) === 4 ? blocked.check(v4, "ipv4") : blocked.check(ip, "ipv6");
}

/**
 * Whether a URL the owner typed (webhook) may be called from the server: its host must resolve
 * only to public addresses, so the server can't be used to reach machines on its own network.
 * Development allows anything, so local test endpoints work.
 */
export async function isPublicUrl(url: string): Promise<boolean> {
  if (process.env.NODE_ENV !== "production") return true;
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return false;
  if (isIP(host)) return !privateAddress(host);
  const addresses = await lookup(host, { all: true }).catch(() => []);
  return addresses.length > 0 && addresses.every(({ address }) => !privateAddress(address));
}
