import { describe, expect, it } from "vitest";
import { isCrossSiteRequest } from "@/lib/request-origin";

const headers = (h: Record<string, string>) => new Headers(h);

describe("isCrossSiteRequest", () => {
  it("allows our own pages", () => {
    expect(
      isCrossSiteRequest(
        headers({ host: "dbluna.com", origin: "https://dbluna.com", "sec-fetch-site": "same-origin" })
      )
    ).toBe(false);
  });

  it("allows the forwarded host behind a proxy", () => {
    expect(
      isCrossSiteRequest(
        headers({ host: "internal:3000", "x-forwarded-host": "dbluna.com", origin: "https://dbluna.com" })
      )
    ).toBe(false);
  });

  it("allows non-browser clients that send no origin headers", () => {
    expect(isCrossSiteRequest(headers({ host: "dbluna.com" }))).toBe(false);
  });

  it("refuses another site, by Fetch Metadata or by Origin", () => {
    expect(isCrossSiteRequest(headers({ host: "dbluna.com", "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(isCrossSiteRequest(headers({ host: "dbluna.com", origin: "https://evil.example" }))).toBe(true);
    // A sibling subdomain is "same-site" to the browser but still not us.
    expect(
      isCrossSiteRequest(
        headers({ host: "dbluna.com", origin: "https://blog.dbluna.com", "sec-fetch-site": "same-site" })
      )
    ).toBe(true);
  });

  it("refuses opaque and malformed origins", () => {
    expect(isCrossSiteRequest(headers({ host: "dbluna.com", origin: "null" }))).toBe(true);
    expect(isCrossSiteRequest(headers({ host: "dbluna.com", origin: "not a url" }))).toBe(true);
    expect(isCrossSiteRequest(headers({ origin: "https://dbluna.com" }))).toBe(true);
  });
});
