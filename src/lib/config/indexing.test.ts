import { describe, it, expect } from "vitest";
import { indexingHeaders, searchIndexingEnabled } from "@/lib/config/indexing";

describe("searchIndexingEnabled", () => {
  it("is off by default", () => {
    expect(searchIndexingEnabled({})).toBe(false);
  });

  it("is on only for the exact string 'true'", () => {
    expect(searchIndexingEnabled({ ALLOW_SEARCH_INDEXING: "true" })).toBe(true);
    for (const value of ["", "TRUE", "1", "yes", "false", " true"]) {
      expect(searchIndexingEnabled({ ALLOW_SEARCH_INDEXING: value })).toBe(false);
    }
  });
});

describe("indexingHeaders", () => {
  it("marks every path noindex, nofollow while indexing is off", () => {
    expect(indexingHeaders(false)).toEqual([
      { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ]);
  });

  it("adds no headers once indexing is on", () => {
    expect(indexingHeaders(true)).toEqual([]);
  });
});
