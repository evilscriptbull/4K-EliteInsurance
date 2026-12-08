/**
 * Redirect rules for next.config.ts. Pure and import-free (no `@/` aliases)
 * so next.config.ts can load it directly and tests can exercise it.
 *
 * Two layers:
 *
 * 1. `legacyPathRedirects` -- 301s (emitted as 308) from the old Squarespace
 *    site's URLs, per docs/site-audit/redirect-map.md. Every previously
 *    indexed URL gets an explicit redirect, even ones consolidated into a
 *    single new page, so this must go live at the same time as the DNS
 *    cutover, not before. `/privacypolicy` and `/termsandconditions`
 *    carry forward the real text from the live site (src/app/(site)/privacy,
 *    src/app/(site)/sms-terms) -- still pending legal review before cutover.
 *    `/new-page-1`/`/new-page-2` need no redirect (see the map).
 *
 * 2. Host-scoped rules for the Squarespace-era domains (agency.aliasDomains).
 *    These do nothing while those domains still point at Squarespace; they
 *    take effect only after cutover, when the domains are pointed at this
 *    project. A request on an old host then goes to the new primary host in
 *    ONE hop:
 *    specific old paths land directly on their final new path (not "new host
 *    + old path, then a second redirect"), and anything else keeps its path.
 *    Scoped by `has: host`, so localhost, the Vercel preview URL, and the
 *    primary domain itself are never matched -- no redirect loops.
 */

export interface RedirectRule {
  source: string;
  destination: string;
  permanent: boolean;
  has?: { type: "host"; value: string }[];
}

export const legacyPathRedirects: { source: string; destination: string }[] = [
  { source: "/home", destination: "/" },
  { source: "/local-insurance-agent-knoxville-tn", destination: "/about" },
  { source: "/insurance-agent-knoxville-tn", destination: "/about" },
  { source: "/insurance-agency-knoxville", destination: "/contact" },
  { source: "/insurancequotes", destination: "/quote" },
  { source: "/elite-insurance-blog", destination: "/blog" },
  {
    source: "/elite-insurance-blog/2025/5/3/the-hidden-risk-in-your-life-insurance-planand-how-to-fix-it",
    destination: "/blog/hidden-risk-in-your-life-insurance-plan",
  },
  {
    source: "/elite-insurance-blog/indexeduniversallife",
    destination: "/blog/key-to-tax-free-retirement-indexed-universal-life",
  },
  {
    source: "/elite-insurance-blog/2023/8/25/the-history-of-insurance",
    destination: "/blog/history-of-insurance",
  },
  {
    source: "/elite-insurance-blog/2023/5/19/guide-to",
    destination: "/blog/guide-to-lower-insurance-rates",
  },
  {
    source: "/elite-insurance-blog/2023/4/21/tips-to-a-financially-stress-free-life",
    destination: "/blog/tips-to-a-financially-stress-free-life",
  },
  {
    source: "/elite-insurance-blog/2023/4/18/what-is-special-about-collector-car-insurance",
    destination: "/blog/what-is-special-about-collector-car-insurance",
  },
  // Tag archives — thin taxonomy (~1 post/tag), consolidated into /blog
  // rather than 1:1 redirected, per redirect-map.md.
  { source: "/elite-insurance-blog/tag/Collector\\+car\\+insurance", destination: "/blog" },
  { source: "/elite-insurance-blog/tag/Personal\\+finance", destination: "/blog" },
  { source: "/elite-insurance-blog/tag/auto\\+insurance", destination: "/blog" },
  { source: "/elite-insurance-blog/tag/Insurance", destination: "/blog" },
  { source: "/elite-insurance-blog/tag/Homeowners\\+insurance", destination: "/blog" },
  { source: "/elite-insurance-blog/tag/budget", destination: "/blog" },
  { source: "/privacypolicy", destination: "/privacy" },
  { source: "/termsandconditions", destination: "/sms-terms" },
];

/** Every host a retired domain can be reached on: the apex plus `www.`. */
export function legacyHostsFor(aliasDomains: readonly string[]): string[] {
  return aliasDomains.flatMap((domain) => [domain, `www.${domain}`]);
}

export function buildRedirects({
  primaryDomain,
  aliasDomains,
}: {
  primaryDomain: string;
  aliasDomains: readonly string[];
}): RedirectRule[] {
  const hosts = legacyHostsFor(aliasDomains);
  const absolute = (path: string) => `https://${primaryDomain}${path}`;
  const scoped = (host: string): Pick<RedirectRule, "has"> => ({ has: [{ type: "host", value: host }] });

  // Order matters (first match wins): specific old paths on old hosts, then
  // each old host's catch-all, then the host-agnostic rules.
  const hostSpecific = hosts.flatMap((host) =>
    legacyPathRedirects.map(({ source, destination }) => ({
      source,
      destination: absolute(destination),
      permanent: true,
      ...scoped(host),
    })),
  );

  const hostCatchAll = hosts.map((host) => ({
    source: "/:path*",
    destination: absolute("/:path*"),
    permanent: true,
    ...scoped(host),
  }));

  const hostAgnostic = legacyPathRedirects.map(({ source, destination }) => ({
    source,
    destination,
    permanent: true,
  }));

  return [...hostSpecific, ...hostCatchAll, ...hostAgnostic];
}
