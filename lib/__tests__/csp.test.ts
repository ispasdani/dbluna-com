import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  clerkFrontendApiHost,
  convexHost,
  generateCspNonce,
} from "@/lib/csp";

// pk_test_ + base64("fluent-cat-12.clerk.accounts.dev$")
const CLERK_KEY = "pk_test_" + btoa("fluent-cat-12.clerk.accounts.dev$");
const CONVEX_URL = "https://happy-animal-123.convex.cloud";

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split("; ").map((part) => {
      const [name, ...values] = part.split(" ");
      return [name, values];
    })
  );
}

const prod = directives(
  buildContentSecurityPolicy({
    nonce: "abc123",
    isDev: false,
    clerkPublishableKey: CLERK_KEY,
    convexUrl: CONVEX_URL,
  })
);

describe("buildContentSecurityPolicy", () => {
  // The property the whole policy exists for: injected inline script can't run.
  it("only runs scripts carrying the nonce, never arbitrary inline script", () => {
    expect(prod["script-src"]).toContain("'nonce-abc123'");
    expect(prod["script-src"]).toContain("'strict-dynamic'");
    expect(prod["script-src"]).not.toContain("'unsafe-inline'");
    expect(prod["script-src"]).not.toContain("'unsafe-eval'");
    expect(prod["script-src"]).not.toContain("https:");
    expect(prod["object-src"]).toEqual(["'none'"]);
    expect(prod["base-uri"]).toEqual(["'self'"]);
  });

  it("lets the browser talk only to us, Clerk, Convex and Clerk's Stripe checkout", () => {
    expect(prod["connect-src"]).toEqual([
      "'self'",
      "https://fluent-cat-12.clerk.accounts.dev",
      "https://happy-animal-123.convex.cloud",
      "wss://happy-animal-123.convex.cloud",
      "https://clerk-telemetry.com",
      "https://*.clerk-telemetry.com",
      "https://api.stripe.com",
    ]);
  });

  it("never lets the browser call an AI provider directly", () => {
    // Own keys go through /api/ai-chat; a page that could reach a provider
    // itself would be a way around that.
    const connect = prod["connect-src"].join(" ");
    for (const host of ["openai.com", "anthropic.com", "googleapis.com", "openrouter.ai"]) {
      expect(connect).not.toContain(host);
    }
  });

  it("keeps framing to our own origin, as X-Frame-Options does", () => {
    expect(prod["frame-ancestors"]).toEqual(["'self'"]);
  });

  it("allows eval and plain http only in development", () => {
    const dev = buildContentSecurityPolicy({ nonce: "n", isDev: true });
    expect(directives(dev)["script-src"]).toContain("'unsafe-eval'");
    expect(dev).not.toContain("upgrade-insecure-requests");
    expect(Object.keys(prod)).toContain("upgrade-insecure-requests");
  });

  it("falls back to provider wildcards when env vars are missing", () => {
    const policy = directives(buildContentSecurityPolicy({ nonce: "n", isDev: false }));
    expect(policy["connect-src"]).toContain("https://*.clerk.accounts.dev");
    expect(policy["connect-src"]).toContain("wss://*.convex.cloud");
  });
});

describe("host parsing", () => {
  it("reads Clerk's Frontend API host from the publishable key", () => {
    expect(clerkFrontendApiHost(CLERK_KEY)).toBe("fluent-cat-12.clerk.accounts.dev");
    expect(clerkFrontendApiHost("pk_live_" + btoa("clerk.dbluna.com$"))).toBe("clerk.dbluna.com");
  });

  it("rejects keys that don't decode to a host", () => {
    expect(clerkFrontendApiHost(undefined)).toBeNull();
    expect(clerkFrontendApiHost("sk_test_abc")).toBeNull();
    expect(clerkFrontendApiHost("pk_test_" + btoa("not a host; script-src *$"))).toBeNull();
  });

  it("reads the Convex host from its URL", () => {
    expect(convexHost(CONVEX_URL)).toBe("happy-animal-123.convex.cloud");
    expect(convexHost("not a url")).toBeNull();
    expect(convexHost(undefined)).toBeNull();
  });
});

describe("generateCspNonce", () => {
  it("is different every time and long enough not to guess", () => {
    const a = generateCspNonce();
    const b = generateCspNonce();
    expect(a).not.toBe(b);
    expect(atob(a)).toHaveLength(16);
  });
});
