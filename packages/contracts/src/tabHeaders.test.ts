import { describe, expect, it } from "@effect/vitest";

import { resolveTabHeaders, tabHeadersForUrl } from "./tabHeaders.ts";

describe("tab headers", () => {
  const definitions = [
    { id: "variant", name: "x-variant", keyword: "variant", hosts: ["example.com"] },
    { id: "flag", name: "x-flag", keyword: "flag", hosts: [] },
  ];

  it("resolves only defined headers the tab has a value for", () => {
    expect(resolveTabHeaders(definitions, { variant: "blue", deleted: "gone" })).toEqual([
      { name: "x-variant", value: "blue", hosts: ["example.com"] },
    ]);
  });

  it("sends a header to its hosts and their subdomains, and an empty list to every host", () => {
    const headers = resolveTabHeaders(definitions, { variant: "blue", flag: "on" });
    expect(tabHeadersForUrl(headers, "https://app.example.com:8443/x")).toEqual({
      "x-variant": "blue",
      "x-flag": "on",
    });
    expect(tabHeadersForUrl(headers, "https://notexample.com/")).toEqual({ "x-flag": "on" });
    expect(
      tabHeadersForUrl(resolveTabHeaders(definitions, { variant: "blue" }), "http://localhost/"),
    ).toBeNull();
  });
});
