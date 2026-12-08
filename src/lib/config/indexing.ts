/**
 * Search-engine indexing switch. Import-free (no `@/` aliases) so
 * next.config.ts can load it directly.
 *
 * While the old Squarespace site stays live in parallel, this app must NOT
 * be indexed: it carries the same blog posts and overlapping pages, so two
 * indexable copies would compete with each other, and the brand-new domain
 * would lose. Traffic here comes from paid search (SEM), which doesn't need
 * indexing. Default is therefore OFF; set ALLOW_SEARCH_INDEXING=true (and
 * redeploy) at the cutover that retires the Squarespace site.
 *
 * Blocked with a `noindex` response header, deliberately NOT a robots.txt
 * Disallow: Google must be able to crawl a page to see its noindex, and a
 * robots.txt block can also interfere with Google Ads' landing-page checks.
 * The header is baked in at build time on Vercel, so flipping the variable
 * needs a redeploy.
 *
 * Covers every host the project serves, including the *.vercel.app URL.
 */
export function searchIndexingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ALLOW_SEARCH_INDEXING === "true";
}

export function indexingHeaders(enabled: boolean): { source: string; headers: { key: string; value: string }[] }[] {
  if (enabled) return [];
  return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
}
