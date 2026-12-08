import type { NextConfig } from "next";
import { agency } from "./src/lib/config/agency";
import { buildRedirects } from "./src/lib/config/redirects";
import { indexingHeaders, searchIndexingEnabled } from "./src/lib/config/indexing";

/**
 * Redirect rules (old Squarespace URLs, and the Squarespace-era domains ->
 * agency.primaryDomain in one hop) live in src/lib/config/redirects.ts so
 * they're unit-tested. The host-scoped ones do nothing until those domains
 * are pointed at this project -- see docs/site-audit/redirect-map.md.
 *
 * Indexing is off unless ALLOW_SEARCH_INDEXING=true (src/lib/config/indexing.ts).
 */
const redirects = buildRedirects({ primaryDomain: agency.primaryDomain, aliasDomains: agency.aliasDomains });

const nextConfig: NextConfig = {
  async redirects() {
    return redirects;
  },
  async headers() {
    return indexingHeaders(searchIndexingEnabled());
  },
};

export default nextConfig;
