// The Content-Security-Policy for every page (docs/plans/byok-and-free-tier-plan.md §3).
//
// Users' own AI keys now live in this origin's IndexedDB, so a cross-site
// script on any page could read them. The policy is strict for scripts: a
// per-request nonce plus 'strict-dynamic', no 'unsafe-inline', so only
// scripts Next.js rendered with the nonce — and scripts those load, like
// Clerk's — can run. proxy.ts builds it per request; Next.js reads the nonce
// from the request header and stamps it on its own scripts.
//
// Everything else is an allowlist of the hosts the app actually talks to:
// Clerk (sign-in, its Cloudflare bot check, Stripe for Billing checkout) and
// Convex. Styles keep 'unsafe-inline': Clerk injects its styles at runtime,
// and inline styles can't run code.

export interface CspInput {
  nonce: string;
  isDev: boolean;
  /** NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY. */
  clerkPublishableKey?: string;
  /** NEXT_PUBLIC_CONVEX_URL. */
  convexUrl?: string;
}

/**
 * Clerk's Frontend API host, which is encoded in the publishable key:
 * `pk_test_` / `pk_live_` + base64("<host>$"). Null if the key doesn't parse.
 */
export function clerkFrontendApiHost(publishableKey: string | undefined): string | null {
  const match = publishableKey?.match(/^pk_(test|live)_([A-Za-z0-9+/=_-]+)$/);
  if (!match) return null;
  try {
    const decoded = atob(match[2].replace(/-/g, "+").replace(/_/g, "/"));
    const host = decoded.replace(/\$$/, "");
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** The Convex deployment host, e.g. `happy-animal-123.convex.cloud`. */
export function convexHost(convexUrl: string | undefined): string | null {
  try {
    return convexUrl ? new URL(convexUrl).host : null;
  } catch {
    return null;
  }
}

export function buildContentSecurityPolicy({
  nonce,
  isDev,
  clerkPublishableKey,
  convexUrl,
}: CspInput): string {
  const clerk = clerkFrontendApiHost(clerkPublishableKey);
  const convex = convexHost(convexUrl);

  // Fall back to the provider's wildcard rather than breaking sign-in or sync
  // when an env var is missing or unusual.
  const clerkOrigin = clerk ? `https://${clerk}` : "https://*.clerk.accounts.dev";
  const convexOrigins = convex
    ? [`https://${convex}`, `wss://${convex}`]
    : ["https://*.convex.cloud", "wss://*.convex.cloud"];

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // Ignored by browsers that understand 'strict-dynamic'; kept for older
      // ones, which fall back to this host list.
      clerkOrigin,
      "https://challenges.cloudflare.com",
      "https://js.stripe.com",
      // React needs eval in development only, for its error overlays.
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://img.clerk.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      clerkOrigin,
      ...convexOrigins,
      "https://clerk-telemetry.com",
      "https://*.clerk-telemetry.com",
      "https://api.stripe.com",
    ],
    "frame-src": [
      "'self'",
      "https://challenges.cloudflare.com",
      "https://js.stripe.com",
      "https://*.js.stripe.com",
      "https://hooks.stripe.com",
    ],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
  };

  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  // Not in development: it would upgrade http://localhost requests to https.
  if (!isDev) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

/** A fresh, unguessable nonce per request. */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
