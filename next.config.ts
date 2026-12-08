import type { NextConfig } from "next";
import { agency } from "./src/lib/config/agency";
import { buildRedirects } from "./src/lib/config/redirects";

/**
 * Redirect rules (old Squarespace URLs, and the retired domains ->
 * agency.primaryDomain in one hop) live in src/lib/config/redirects.ts so
 * they're unit-tested. They must go live at the same time as the DNS
 * cutover, not before -- see docs/site-audit/redirect-map.md.
 */
const redirects = buildRedirects({ primaryDomain: agency.primaryDomain, aliasDomains: agency.aliasDomains });

const nextConfig: NextConfig = {
  async redirects() {
    return redirects;
  },
};

export default nextConfig;
