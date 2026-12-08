import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/config/site";
import { searchIndexingEnabled } from "@/lib/config/indexing";

/**
 * Crawling stays allowed even while indexing is off: the noindex lives in an
 * X-Robots-Tag header (next.config.ts), and Google can only honor a noindex
 * on a page it's allowed to fetch. No sitemap is advertised while off.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/studio", "/staff", "/api"],
    },
    ...(searchIndexingEnabled() ? { sitemap: `${siteUrl()}/sitemap.xml` } : {}),
  };
}
