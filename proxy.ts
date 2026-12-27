import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  clerkMiddleware,
  createRouteMatcher,
  type ClerkMiddlewareAuth,
} from "@clerk/nextjs/server";
import { buildContentSecurityPolicy, generateCspNonce } from "@/lib/csp";
import { isCrossSiteRequest } from "@/lib/request-origin";

// Public routes that don't require sign-in — includes `/d` and `/d/[id]` so
// visitors can use the local-first editor immediately without an account.
const isPublicRoute = createRouteMatcher([
  "/",
  "/sign-in(.*)",
  "/sign-up(.*)",

  // Public marketing/docs
  "/userDocs(.*)",
  "/blog(.*)",
  "/about(.*)",
  "/pricing(.*)",
  "/contact(.*)",
  "/privacy-policy(.*)",
  "/terms-of-service(.*)",
  "/cookie-policy(.*)",

  // SEO files
  "/sitemap.xml",
  "/robots.txt",

  // Webhooks / endpoints that must remain public
  "/clerk(.*)",

  // Local-first editor & read-only share-link viewer
  "/d",
  "/d/(.*)",
]);

// Cloud-specific `/d/*` routes that still require an authenticated Clerk user
// (accepting an email invite or pulling a cloud diagram onto a new device).
const isProtectedDiagramRoute = createRouteMatcher([
  "/d/join(.*)",
  "/d/cloud(.*)",
]);

const isApiRoute = createRouteMatcher(["/api/(.*)"]);

export default clerkMiddleware(
  async (auth: ClerkMiddlewareAuth, req: NextRequest) => {
    // Protect all API routes at the middleware boundary with a JSON 401
    // (rather than a browser sign-in redirect), as defense-in-depth alongside
    // each route handler's own auth & plan checks.
    if (isApiRoute(req)) {
      // Our pages are the only legitimate callers of /api (lib/request-origin.ts).
      if (req.method !== "GET" && req.method !== "HEAD" && isCrossSiteRequest(req.headers)) {
        return NextResponse.json(
          { success: false, error: "Cross-site requests are not allowed." },
          { status: 403 },
        );
      }

      const { userId } = await auth();
      if (!userId) {
        return NextResponse.json(
          { success: false, error: "Authentication required." },
          { status: 401 },
        );
      }
      return NextResponse.next();
    }

    // Require sign-in for cloud bootstrap/invite routes and any non-public routes.
    if (isProtectedDiagramRoute(req) || !isPublicRoute(req)) {
      await auth.protect();
    }

    return withContentSecurityPolicy(req);
  }
);

// CSP_REPORT_ONLY=true sends the policy as Content-Security-Policy-Report-Only,
// so a new deployment can be watched for violations before it enforces.
const CSP_HEADER =
  process.env.CSP_REPORT_ONLY === "true"
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy";

/**
 * Page responses get a per-request nonce policy (lib/csp.ts). The nonce goes on
 * the *request* as well: Next.js reads it from there to stamp its own scripts,
 * and ClerkProvider (with `dynamic`, in app/layout.tsx) reads `x-nonce`.
 */
function withContentSecurityPolicy(req: NextRequest): NextResponse {
  const nonce = generateCspNonce();
  const policy = buildContentSecurityPolicy({
    nonce,
    isDev: process.env.NODE_ENV === "development",
    clerkPublishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
  });

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set(CSP_HEADER, policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(CSP_HEADER, policy);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
