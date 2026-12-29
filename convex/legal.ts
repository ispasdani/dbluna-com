import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUserDoc, requireSignedIn } from "./guards";
import { LEGAL_VERSION } from "../lib/legal";

/**
 * Whether the signed-in user still has to agree to the current Terms. False
 * while the user row doesn't exist yet: Clerk's webhook creates it moments
 * after sign-up, and this query then updates by itself.
 */
export const needsAgreement = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUserDoc(ctx);
    return user !== null && user.legalVersion !== LEGAL_VERSION;
  },
});

/** Records that the user agreed to `version`, which must be the current one. */
export const agree = mutation({
  args: { version: v.string() },
  handler: async (ctx, { version }) => {
    const user = await requireSignedIn(ctx);
    // An old tab would otherwise record agreement to a text it never showed.
    if (version !== LEGAL_VERSION) throw new ConvexError("The terms have changed. Reload the page.");
    if (user.legalVersion === version) return;
    await ctx.db.patch(user._id, { legalVersion: version, legalAgreedAt: Date.now() });
  },
});
