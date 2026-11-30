import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  clerkMiddleware,
  createRouteMatcher,
  type ClerkMiddlewareAuth,
} from "@clerk/nextjs/server";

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

    return NextResponse.next();
  }
);

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
