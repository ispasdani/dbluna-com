import { ConvexError, getConvexSize, v, type GenericId, type Value } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import {
  getCurrentUserDoc,
  isPro,
  requireSignedIn,
  requireSignedInPro,
} from "./guards";
import { assertGlobalCapacity, recordSpend, releaseSpend } from "./aiSpend";
import {
  resolveSubscriptionStatus,
  shouldApplyPlanUpdate,
} from "../lib/subscription-rules";
import { buildExistingUserProfilePatch } from "../lib/user-sync";
import {
  AI_CHAT_MONTHLY_CREDITS,
  MAX_CREDITS_PER_TURN,
  RESERVATION_TTL_MS,
  creditPeriodKey,
  effectiveCredits,
  nextAiTurnWindow,
  settlementCharge,
  refundedBalance,
} from "../lib/ai-credits";
import {
  DB_IMPORT_WINDOW_MS,
  DB_IMPORTS_PER_HOUR,
  KEY_CHECK_WINDOW_MS,
  KEY_CHECKS_PER_HOUR,
  nextFixedWindow,
} from "../lib/rate-limits";

// Helpers
const now = () => Date.now();
const cleanPatch = <T extends Record<string, unknown>>(obj: T) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

// `getUserByClerkId` used to live here: a public query taking any clerkId and
// returning that user's whole row — email, subscription id, billing status,
// credits — with no auth check at all. Convex queries are reachable by anyone
// holding the deployment URL, which ships in the browser bundle, and Clerk
// user ids are not secrets. It had no callers, so it is gone rather than
// guarded. `getMe` is the authenticated equivalent.

// Non-throwing counterpart for internal callers that need to check "does
// this user exist yet, and what's their current state" without treating
// "not found" as exceptional — used by http.ts's webhook handler, where a
// billing event can legitimately arrive before the user.created webhook has
// been processed.
export const getByClerkIdInternal = internalQuery({
  args: { clerkId: v.string() },
  handler: async (ctx, args) => {
    return ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .unique();
  },
});

/**
 * Preferred in-app query:
 * - requires auth (Clerk)
 * - returns the Convex user record for the current session
 */
export const getMe = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not authenticated");

    const clerkId = identity.subject;
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
      .unique();

    if (!user) throw new ConvexError("User not found");
    return user;
  },
});

/**
 * Non-throwing plan check for UI gating (docs/archive/release-1-0/paid-editing-access-plan.md
 * §2) — signed-out or not-yet-synced users just resolve to `{ isPro: false }`
 * instead of an error state, since "not pro" is the correct read-only default
 * for both cases.
 */
export const getCurrentUserPlan = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUserDoc(ctx);
    if (!user) return { isPro: false, credits: 0 };
    const plan = user.planId ? await ctx.db.get(user.planId) : null;

    // Reports the refilled balance rather than last month's leftovers. A
    // query can't write, so the reset is only persisted on the next spend —
    // but the panel must show the new month's allowance immediately, not 0%
    // until the user sends a message into what looks like an empty account.
    return {
      isPro: isPro(user, plan),
      credits: effectiveCredits(user),
      allowance: AI_CHAT_MONTHLY_CREDITS,
    };
  },
});

/**
 * Reserves one AI chat credit before a turn starts. A credit is no longer a
 * flat "one message" — it's a unit of cost (see lib/ai-credits.ts) — but the
 * true cost isn't known until the turn finishes, so the route reserves the
 * minimum here and settles the remainder via `settleAiCredits` afterwards.
 *
 * Read-then-patch inside a single Convex mutation is transactional, so two
 * concurrent requests from the same user (e.g. two tabs) can't both read
 * `credits: 1` and both succeed — this must stay one mutation call from the
 * route, never a separate query-then-mutation from the client.
 */
export const reserveAiCredit = mutation({
  // Floor cost of the prompt the route is about to send, from
  // `minimumCreditsForRequest`. Reserving it (rather than a flat 1) stops a
  // large request being started on a balance that plainly can't cover it, and
  // shrinks the overdraft the settlement can leave behind.
  args: { minimumCredits: v.optional(v.number()) },
  handler: async (ctx, { minimumCredits }) => {
    const { user } = await requireSignedInPro(ctx);

    // Order matters. The org-wide breaker runs first: when it's tripped,
    // something is wrong with metering itself, and we want to stop before
    // touching any user's balance. Then the per-user rate limit, then the
    // balance — cheapest, most-likely-to-reject checks after the one that
    // protects us most.
    await assertGlobalCapacity(ctx);

    const now = Date.now();
    const turnWindow = nextAiTurnWindow(user, now);
    if (!turnWindow) {
      throw new ConvexError({ code: "RATE_LIMITED" });
    }

    // Refills lazily: a balance stored against a past month reads as a full
    // allowance, and this write commits it. No webhook, no cron, nobody
    // missed. See `effectiveCredits`.
    const periodKey = creditPeriodKey(now);
    const remaining = effectiveCredits(user, periodKey);

    // Strictly positive: a balance already overdrawn by the previous turn's
    // settlement must not start another one.
    if (remaining <= 0) {
      throw new ConvexError({ code: "OUT_OF_CREDITS" });
    }

    // Clamped here, not in the route: this mutation is public, so a caller
    // can pass anything. The upper bound stops a single call burning an
    // entire allowance (and inflating org-wide spend) without a turn behind it.
    const requested = Number.isFinite(minimumCredits ?? 1) ? (minimumCredits ?? 1) : 1;
    const reserved = Math.min(
      MAX_CREDITS_PER_TURN,
      Math.max(1, Math.ceil(requested))
    );

    // Distinct from OUT_OF_CREDITS: they have allowance left, just not enough
    // for a request this size. The client says so rather than letting them
    // describe a large refactor and only then discover it can't run.
    if (reserved > remaining) {
      throw new ConvexError({ code: "REQUEST_TOO_LARGE_FOR_BALANCE" });
    }

    await ctx.db.patch(user._id, {
      credits: remaining - reserved,
      creditsPeriodKey: periodKey,
      ...turnWindow,
    });
    await recordSpend(ctx, reserved);

    // The receipt settlement must present. Issued only here, after the Pro
    // gate, the breaker and the rate limit have all passed.
    const reservationId = await ctx.db.insert("aiChatReservations", {
      userId: user._id,
      credits: reserved,
      createdAt: now,
    });

    await pruneExpiredReservations(ctx, user._id, now);

    return { remaining: remaining - reserved, reserved, reservationId };
  },
});

/**
 * Counts an AI turn (or key check) made with the user's *own* API key against
 * the per-user rate limit. Nothing else: no Pro check, no credits, no
 * reservation, and nothing recorded towards the org-wide spend breaker — the
 * user's provider bills them, so none of that applies. What it protects is
 * our route's compute.
 *
 * Shares the window with `reserveAiCredit`, so a Pro user switching between
 * credits and their own key still gets one limit, not two.
 */
export const noteAiTurn = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireSignedIn(ctx);

    const turnWindow = nextAiTurnWindow(user, Date.now());
    if (!turnWindow) {
      throw new ConvexError({ code: "RATE_LIMITED" });
    }

    await ctx.db.patch(user._id, turnWindow);
  },
});

/**
 * Counts a live database import (`/api/import-schema`) against its hourly
 * limit, before the route opens any connection. See DB_IMPORTS_PER_HOUR for
 * why the limit exists.
 */
export const noteDatabaseImport = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireSignedIn(ctx);

    const next = nextFixedWindow(
      { start: user.dbImportWindowStart, count: user.dbImportsInWindow },
      Date.now(),
      DB_IMPORTS_PER_HOUR,
      DB_IMPORT_WINDOW_MS
    );
    if (!next) {
      throw new ConvexError({ code: "RATE_LIMITED" });
    }

    await ctx.db.patch(user._id, {
      dbImportWindowStart: next.start,
      dbImportsInWindow: next.count,
    });
  },
});

/**
 * Counts an own-key check (`/api/ai-chat/verify`) against its hourly limit.
 * Separate from `noteAiTurn`: a key check is the request worth abusing (it
 * answers "does this key work?"), so it gets a tighter, longer window.
 */
export const noteKeyCheck = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireSignedIn(ctx);

    const next = nextFixedWindow(
      { start: user.keyCheckWindowStart, count: user.keyChecksInWindow },
      Date.now(),
      KEY_CHECKS_PER_HOUR,
      KEY_CHECK_WINDOW_MS
    );
    if (!next) {
      throw new ConvexError({ code: "RATE_LIMITED" });
    }

    await ctx.db.patch(user._id, {
      keyCheckWindowStart: next.start,
      keyChecksInWindow: next.count,
    });
  },
});

/**
 * Deletes this user's spent or expired reservations. Bounded work per call so
 * a reserve never becomes expensive, and self-limiting: a user can only hold
 * as many live reservations as the rate limit allows them to create.
 */
async function pruneExpiredReservations(
  ctx: MutationCtx,
  userId: Id<"users">,
  now: number
) {
  const stale = await ctx.db
    .query("aiChatReservations")
    .withIndex("by_user_and_created", (q) =>
      q.eq("userId", userId).lt("createdAt", now - RESERVATION_TTL_MS)
    )
    .take(20);

  for (const row of stale) await ctx.db.delete(row._id);
}

/** This user's reservation, provided it hasn't been settled or refunded. */
async function openReservation(
  ctx: MutationCtx,
  reservationId: Id<"aiChatReservations">,
  userId: Id<"users">
) {
  const reservation = await ctx.db.get(reservationId);
  if (!reservation || reservation.userId !== userId) {
    throw new ConvexError({ code: "UNKNOWN_RESERVATION" });
  }
  if (reservation.consumedAt !== undefined) {
    throw new ConvexError({ code: "RESERVATION_ALREADY_SETTLED" });
  }
  return reservation;
}

/**
 * Gives back a reservation whose turn failed before the model answered.
 *
 * Public like the other two, and safe for the same reasons: it takes no amount,
 * returns only what that reservation took, and works once. The route never
 * sends reservation ids to the browser, so the only reservations a caller can
 * refund by hand are ones they made by hand, with no turn behind them. The
 * rate-limit window isn't rewound, so failing turns still can't be hammered.
 */
export const refundAiCredits = mutation({
  args: { reservationId: v.id("aiChatReservations") },
  handler: async (ctx, { reservationId }) => {
    const user = await requireSignedIn(ctx);
    const reservation = await openReservation(ctx, reservationId, user._id);
    await ctx.db.patch(reservationId, { consumedAt: Date.now() });

    await releaseSpend(ctx, reservation.credits, reservation.createdAt);
    const credits = refundedBalance(user, reservation);
    if (credits !== null) await ctx.db.patch(user._id, { credits });
  },
});

/**
 * Charges whatever the finished turn cost beyond the credit already reserved.
 *
 * The balance is allowed to go negative: the alternative is refusing to bill a
 * turn we've already paid Google for. The overdraft is bounded by one turn
 * (MAX_CREDITS_PER_TURN), and `reserveAiCredit` blocks the next turn until the
 * balance is positive again.
 *
 * Deliberately `requireSignedIn`, not `requireSignedInPro`: if a subscription
 * lapses between the start and end of a turn, we still want to record what it
 * cost rather than throw and lose the charge.
 */
/**
 * Charges what a finished turn actually cost, beyond what was reserved.
 *
 * Takes the turn's *total* cost and a reservation id, rather than a
 * pre-computed difference. That combination is what makes this safe to expose:
 *
 *   - the reservation proves a turn really started, behind the Pro gate and
 *     the rate limit, so this can't be called out of nowhere;
 *   - it's consumed on use, so a turn can't be charged twice;
 *   - it belongs to one user, so nobody can settle against someone else's;
 *   - the total is capped at one turn's maximum, so a forged call can't move
 *     the org-wide spend counter enough to trip the circuit breaker.
 *
 * Before this, settlement took an unbounded number from the client and fed it
 * straight into that counter — one call from any free account could have
 * disabled AI chat for every user.
 *
 * Deliberately `requireSignedIn` rather than `requireSignedInPro`: a
 * subscription lapsing mid-turn shouldn't lose us the charge, and the
 * reservation already proves the turn was authorised when it began.
 */
export const settleAiCredits = mutation({
  args: {
    reservationId: v.id("aiChatReservations"),
    totalCredits: v.number(),
  },
  handler: async (ctx, { reservationId, totalCredits }) => {
    const user = await requireSignedIn(ctx);

    const reservation = await openReservation(ctx, reservationId, user._id);
    if (Date.now() - reservation.createdAt > RESERVATION_TTL_MS) {
      // A turn can't outlive the route's maxDuration, so anything this old is
      // not a real settlement. Consume it so it can't be retried.
      await ctx.db.patch(reservationId, { consumedAt: Date.now() });
      throw new ConvexError({ code: "RESERVATION_EXPIRED" });
    }

    // Consume first: even if the charge below is zero, this reservation must
    // never be usable again.
    await ctx.db.patch(reservationId, { consumedAt: Date.now() });

    const charged = settlementCharge(reservation.credits, totalCredits);
    if (charged <= 0) return { remaining: user.credits ?? 0 };

    const remaining = (user.credits ?? 0) - charged;
    await ctx.db.patch(user._id, { credits: remaining });
    await recordSpend(ctx, charged);

    return { remaining };
  },
});

/**
 * Create a user. Idempotent:
 * - If the user already exists, we patch any newly-provided fields and return the id.
 * - If not, insert.
 *
 * Call this from your Clerk webhook or your "ensure user" flow.
 */
export const createUser = internalMutation({
  args: {
    clerkId: v.string(),
    email: v.string(),
    firstName: v.string(),
    lastName: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    credits: v.optional(v.number()),

    // Subscription fields (all optional)
    subscriptionId: v.optional(v.string()),
    subscriptionStatus: v.optional(v.string()),
    currentPeriodStart: v.optional(v.string()),
    currentPeriodEnd: v.optional(v.string()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    planId: v.optional(v.id("plans")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .unique();

    if (!existing) {
      const id = await ctx.db.insert("users", {
        clerkId: args.clerkId,
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        imageUrl: args.imageUrl,
        credits: args.credits,
        createdAt: now(),

        subscriptionId: args.subscriptionId,
        subscriptionStatus: args.subscriptionStatus,
        currentPeriodStart: args.currentPeriodStart,
        currentPeriodEnd: args.currentPeriodEnd,
        cancelAtPeriodEnd: args.cancelAtPeriodEnd,
        planId: args.planId,
      });
      return id;
    }

    // Idempotent profile sync: never overwrite an existing user's plan,
    // credits, or subscription fields (a user.updated webhook or replayed
    // user.created must never downgrade a Pro subscriber or wipe credits).
    const patch = buildExistingUserProfilePatch(
      existing,
      {
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        imageUrl: args.imageUrl,
        planId: args.planId,
      },
      now()
    );

    await ctx.db.patch(existing._id, patch);

    return existing._id;
  },
});

/**
 * Update a user by clerkId. Only provided fields are patched.
 * Automatically sets updatedAt.
 */
export const updateUser = internalMutation({
  args: {
    clerkId: v.string(),
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    credits: v.optional(v.number()),

    subscriptionId: v.optional(v.string()),
    subscriptionStatus: v.optional(v.string()),
    currentPeriodStart: v.optional(v.string()),
    currentPeriodEnd: v.optional(v.string()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    planId: v.optional(v.id("plans")),
  },
  async handler(ctx, args) {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .unique();

    if (!user) throw new ConvexError("User not found");

    const patch = cleanPatch({
      email: args.email,
      firstName: args.firstName,
      lastName: args.lastName,
      imageUrl: args.imageUrl,
      credits: args.credits,

      subscriptionId: args.subscriptionId,
      subscriptionStatus: args.subscriptionStatus,
      currentPeriodStart: args.currentPeriodStart,
      currentPeriodEnd: args.currentPeriodEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      planId: args.planId,

      updatedAt: now(),
    });

    if (Object.keys(patch).length === 1 && "updatedAt" in patch) return;

    await ctx.db.patch(user._id, patch);
  },
});

/**
 * Applies one Clerk billing event, deciding *inside the transaction* whether
 * it should be applied at all.
 *
 * This has to be a mutation rather than logic in the webhook action. Clerk
 * fires several events for a single billing change — on an upgrade, the Free
 * item ending and the Pro item activating arrive together — and an action's
 * read, decide and write are three separate steps. Both events would read the
 * same pre-upgrade snapshot, both would conclude they were safe to apply, and
 * whichever wrote last would win. In practice that meant paying for Pro and
 * landing on `free`/`ended`, with the correct period end (subscription items
 * share a period, so that value looked right either way).
 *
 * Convex serialises mutations, so the second event here re-reads the state the
 * first one wrote and correctly discards itself as stale.
 */
export const applySubscriptionEvent = internalMutation({
  args: {
    clerkId: v.string(),
    planId: v.optional(v.id("plans")),
    planSlug: v.optional(v.string()),
    status: v.string(),
    subscriptionId: v.optional(v.string()),
    periodStart: v.optional(v.number()),
    periodEnd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .unique();

    // Billing events can legitimately arrive before user.created has been
    // processed. Returning "no-user" lets http.ts respond with 503 so Svix retries once user.created commits.
    if (!user) return { applied: false, reason: "no-user" as const };

    const currentPlan = user.planId ? await ctx.db.get(user.planId) : null;

    const event = {
      planSlug: args.planSlug,
      status: args.status,
      periodEnd: args.periodEnd,
    };

    const shouldApply = shouldApplyPlanUpdate(
      {
        planSlug: currentPlan?.slug,
        status: user.subscriptionStatus,
        currentPeriodEnd: user.currentPeriodEnd,
      },
      event
    );

    if (!shouldApply) return { applied: false, reason: "stale-event" as const };

    const { status, cancelAtPeriodEnd } = resolveSubscriptionStatus(event);

    await ctx.db.patch(
      user._id,
      cleanPatch({
        subscriptionId: args.subscriptionId,
        subscriptionStatus: status,
        currentPeriodStart: args.periodStart
          ? new Date(args.periodStart).toISOString()
          : undefined,
        currentPeriodEnd: args.periodEnd
          ? new Date(args.periodEnd).toISOString()
          : undefined,
        cancelAtPeriodEnd,
        planId: args.planId,
        updatedAt: now(),
      })
    );

    return { applied: true, status, planSlug: args.planSlug };
  },
});

// Per run of deleteUser. Convex allows 16 MiB read; deleting a row reads it again.
const DELETE_BATCH_BYTES = 4 * 1024 * 1024;
const DELETE_BATCH_ROWS = 1000;

export const deleteUser = internalMutation({
  args: { clerkId: v.string() },
  async handler(ctx, args): Promise<{ deleted: boolean }> {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .unique();

    // Idempotent: Clerk/Svix webhooks have at-least-once delivery, so a
    // redelivered user.deleted must succeed cleanly instead of failing forever.
    if (!user) return { deleted: false };

    // Clean up diagrams owned by this user and their child rows. All of it can
    // exceed what one transaction may read, so stop when the budget is spent
    // and carry on in a new run. The user row goes last, which makes a rerun
    // pick up where this one stopped.
    const budget = { bytes: DELETE_BATCH_BYTES, rows: DELETE_BATCH_ROWS };
    const drain = async (
      rows: AsyncIterable<{ _id: GenericId<TableNames> }>
    ): Promise<boolean> => {
      for await (const row of rows) {
        await ctx.db.delete(row._id);
        budget.bytes -= getConvexSize(row as unknown as Value);
        budget.rows -= 1;
        if (budget.bytes <= 0 || budget.rows <= 0) return false;
      }
      return true;
    };
    const ownedDiagrams = ctx.db
      .query("diagrams")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id));

    for await (const { _id: diagramId } of ownedDiagrams) {
      const emptied =
        (await drain(ctx.db.query("diagramMembers").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
        (await drain(ctx.db.query("diagramInvites").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
        (await drain(ctx.db.query("diagramPresence").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
        (await drain(ctx.db.query("diagramVersions").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
        (await drain(ctx.db.query("diagramContents").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
        (await drain(ctx.db.query("aiChatMessages").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId))));
      if (!emptied) {
        await ctx.scheduler.runAfter(0, internal.users.deleteUser, args);
        return { deleted: false };
      }
      await ctx.db.delete(diagramId);
    }

    // Remove remaining collaborator memberships and presence on shared diagrams.
    const remainingMemberships = await ctx.db
      .query("diagramMembers")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();

    for (const membership of remainingMemberships) {
      const presenceRow = await ctx.db
        .query("diagramPresence")
        .withIndex("by_diagram_and_user", (q) =>
          q.eq("diagramId", membership.diagramId).eq("userId", user._id)
        )
        .unique();
      if (presenceRow) await ctx.db.delete(presenceRow._id);
      await ctx.db.delete(membership._id);
    }

    // Remove user-scoped reservations and preferences.
    const [reservations, preferences] = await Promise.all([
      ctx.db
        .query("aiChatReservations")
        .withIndex("by_user_and_created", (q) => q.eq("userId", user._id))
        .collect(),
      ctx.db
        .query("userPreferences")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .collect(),
    ]);

    await Promise.all([
      ...reservations.map((row) => ctx.db.delete(row._id)),
      ...preferences.map((row) => ctx.db.delete(row._id)),
    ]);

    await ctx.db.delete(user._id);
    return { deleted: true };
  },
});
