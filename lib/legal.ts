/**
 * The version of the Terms and Privacy Policy people agree to, as the date it
 * took effect. Changing it asks everyone to agree again the next time they are
 * signed in, so change it for material changes only, not for typos.
 *
 * Shared with convex/legal.ts: deploy Convex and the app together.
 */
export const LEGAL_VERSION = "2026-12-29";

/** `LEGAL_VERSION` as shown on the pages. */
export const LEGAL_LAST_UPDATED = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
}).format(new Date(LEGAL_VERSION));

/** Pages that must stay readable before agreeing to them. */
const READABLE_BEFORE_AGREEING = ["/terms-of-service", "/privacy-policy", "/cookie-policy", "/contact"];

export function isReadableBeforeAgreeing(pathname: string): boolean {
  return READABLE_BEFORE_AGREEING.includes(pathname);
}
