import { promises as dns } from "dns";
import { PUBLIC_FALLBACK_RESOLVERS } from "./constants";

/**
 * Names the DNS host from a domain's nameservers, so the admin shows where the
 * TXT record must be edited (it moved from Namecheap to Cloudflare on 2026-12-05).
 */
export function providerFromNameservers(nameservers: string[]): string {
  const names = nameservers.map((n) => n.trim().toLowerCase().replace(/\.$/, "")).filter(Boolean);
  if (names.length === 0) return "Unknown";
  if (names.some((n) => n.endsWith(".ns.cloudflare.com"))) return "Cloudflare";
  if (names.some((n) => n.endsWith(".registrar-servers.com"))) return "Namecheap";
  if (names.some((n) => n.includes("awsdns"))) return "Amazon Route 53";
  if (names.some((n) => n.endsWith(".googledomains.com") || n.endsWith(".google.com"))) return "Google";
  // Otherwise name the nameserver's own domain, e.g. "ns1.example-host.com" → "example-host.com".
  const parts = names[0].split(".");
  return parts.length > 2 ? parts.slice(-2).join(".") : names[0];
}

/**
 * Live NS lookup for the apex domain. Returns [] when it fails or takes longer
 * than `timeoutMs`; callers then show the provider as unknown rather than guess.
 */
export async function lookupNameservers(domain: string, timeoutMs = 3000): Promise<string[]> {
  const resolver = new dns.Resolver({ timeout: timeoutMs, tries: 1 });
  resolver.setServers(PUBLIC_FALLBACK_RESOLVERS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<string[]>((resolve) => {
      timer = setTimeout(() => resolve([]), timeoutMs);
    });
    const records = await Promise.race([resolver.resolveNs(domain), timeout]);
    return [...records].map((n) => n.toLowerCase()).sort();
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}
