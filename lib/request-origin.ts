// Cross-site request check for our API routes (proxy.ts).
//
// Every /api route acts on the signed-in user's behalf: spending their AI
// credits, using their own AI key, or reaching out to a database they named.
// Clerk's session cookie is SameSite=Lax, so today another site can't send a
// POST with it. This is the second lock, so that stays true if a cookie
// setting ever changes: a browser always says where a request came from, and
// anything from another site is refused.
//
// Requests without these headers (curl, server-to-server) aren't a CSRF risk
// and pass; they still need a valid session to do anything.

export function isCrossSiteRequest(headers: Headers): boolean {
  // Sent by every current browser on every request; "same-origin" and "none"
  // (typed URL, bookmark) are fine, and so is "same-site" only when it is
  // really the same origin, which the Origin check below decides.
  if (headers.get("sec-fetch-site") === "cross-site") return true;

  const origin = headers.get("origin");
  if (!origin) return false;
  // Sandboxed iframes and some privacy modes send the literal "null".
  if (origin === "null") return true;

  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!host) return true;

  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}
