import { describe, it, expect } from "vitest";
import { agency } from "@/lib/config/agency";
import { buildRedirects, legacyHostsFor, legacyPathRedirects } from "@/lib/config/redirects";

const rules = buildRedirects({ primaryDomain: agency.primaryDomain, aliasDomains: agency.aliasDomains });
const hosts = legacyHostsFor(agency.aliasDomains);
const hostOf = (rule: (typeof rules)[number]) => rule.has?.[0]?.value;
const newOrigin = `https://${agency.primaryDomain}`;

describe("legacy hosts", () => {
  it("covers the apex and www of every retired domain, and never the primary domain", () => {
    expect(hosts).toEqual([
      "eliteinsuranceknoxville.com",
      "www.eliteinsuranceknoxville.com",
      "eliteinsurancegroup.org",
      "www.eliteinsurancegroup.org",
    ]);
    expect(hosts).not.toContain(agency.primaryDomain);
    expect(hosts).not.toContain(`www.${agency.primaryDomain}`);
    expect(agency.aliasDomains).not.toContain(agency.primaryDomain);
  });
});

describe("host-scoped redirects", () => {
  it("sends every legacy path from every old host straight to its final path on the new host (one hop)", () => {
    for (const host of hosts) {
      for (const legacy of legacyPathRedirects) {
        const matches = rules.filter((r) => hostOf(r) === host && r.source === legacy.source);
        expect(matches).toHaveLength(1);
        expect(matches[0].destination).toBe(`${newOrigin}${legacy.destination}`);
        expect(matches[0].permanent).toBe(true);
      }
    }
  });

  it("resolves a real old blog URL in one hop", () => {
    const rule = rules.find(
      (r) => hostOf(r) === "eliteinsuranceknoxville.com" && r.source === "/elite-insurance-blog/indexeduniversallife",
    );
    expect(rule?.destination).toBe(`${newOrigin}/blog/key-to-tax-free-retirement-indexed-universal-life`);
  });

  it("gives each old host a catch-all that keeps the path, placed after that host's specific rules", () => {
    for (const host of hosts) {
      const forHost = rules.filter((r) => hostOf(r) === host);
      const catchAllIndex = forHost.findIndex((r) => r.source === "/:path*");
      expect(catchAllIndex).toBe(forHost.length - 1);
      expect(forHost[catchAllIndex].destination).toBe(`${newOrigin}/:path*`);
    }
  });

  it("puts every host-scoped rule before any host-agnostic rule", () => {
    const firstAgnostic = rules.findIndex((r) => !r.has);
    const lastScoped = rules.map((r) => !!r.has).lastIndexOf(true);
    expect(lastScoped).toBeLessThan(firstAgnostic);
  });

  it("can never loop: the primary host matches no host-scoped rule, and no destination points at an old host", () => {
    for (const rule of rules) {
      if (rule.has) {
        expect(rule.has[0].value).not.toBe(agency.primaryDomain);
        expect(rule.has[0].value).not.toBe(`www.${agency.primaryDomain}`);
        expect(rule.destination.startsWith(`${newOrigin}/`)).toBe(true);
      }
      for (const host of hosts) expect(rule.destination).not.toContain(host);
    }
  });

  it("never chains: no old-host destination path is itself a legacy source", () => {
    const legacySources = new Set(legacyPathRedirects.map((l) => l.source));
    for (const legacy of legacyPathRedirects) {
      expect(legacySources.has(legacy.destination)).toBe(false);
    }
  });
});

describe("host-agnostic redirects", () => {
  it("keeps the original relative legacy rules for hosts that aren't retired domains (e.g. the Vercel preview URL)", () => {
    const agnostic = rules.filter((r) => !r.has);
    expect(agnostic).toHaveLength(legacyPathRedirects.length);
    expect(agnostic.find((r) => r.source === "/privacypolicy")?.destination).toBe("/privacy");
  });
});
