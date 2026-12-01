import type { WebhookEvent } from "@clerk/nextjs/server";
import { ConvexError } from "convex/values";
import { httpRouter } from "convex/server";
import { Webhook } from "svix";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { shouldRetryMissingUserSubscriptionEvent } from "../lib/subscription-rules";

const http = httpRouter();

http.route({
  path: "/clerk",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let event: WebhookEvent;

    try {
      event = await validateRequest(request);
    } catch {
      return new Response("Invalid signature", { status: 400 });
    }

    // Clerk user events: https://clerk.com/docs/integrations/webhooks/events
    switch (event.type) {
      case "user.created":
      case "user.updated": {
        const data = event.data;

        // Prefer primary email, fallback to first email
        const primaryEmailId = data.primary_email_address_id;
        const emailObj =
          data.email_addresses?.find((e) => e.id === primaryEmailId) ??
          data.email_addresses?.[0];

        const email = emailObj?.email_address;
        if (!email) return new Response("Missing email", { status: 422 });

        const firstName = (data.first_name ?? "").trim() || "User";
        const lastName = (data.last_name ?? "").trim() || undefined;
        const imageUrl = data.image_url ?? undefined;

        if (event.type === "user.created") {
          // New users default to the FREE plan explicitly. If FREE hasn't been
          // seeded yet (see convex/plans.ts), this is a no-op — planId stays
          // unset, which is equivalent to free/unauthorized as far as isPro()
          // is concerned. `createUser` also protects existing users from having
          // planId/credits overwritten if Clerk replays user.created.
          const freePlan = await ctx.runQuery(internal.plans.getBySlug, {
            slug: "free",
          });

          await ctx.runMutation(internal.users.createUser, {
            clerkId: data.id,
            email,
            firstName,
            lastName,
            imageUrl,
            credits: 0,
            planId: freePlan?._id,
          });
        } else {
          // Profile updates only: never pass default credits or free planId,
          // and `createUser` will still insert gracefully if user.updated
          // arrives out-of-order before user.created.
          await ctx.runMutation(internal.users.createUser, {
            clerkId: data.id,
            email,
            firstName,
            lastName,
            imageUrl,
          });
        }

        return new Response(null, { status: 200 });
      }

      case "subscription.created":
      case "subscription.updated":
      case "subscription.active":
      case "subscription.pastDue": {
        const data = event.data;
        const clerkId = data.payer?.user_id;
        // Org-payer subscriptions don't apply — this app has no org billing.
        if (!clerkId) return new Response(null, { status: 200 });

        const items = data.items ?? [];
        const current = items.find((item) => item.status === "active") ?? items[0];
        if (!current) return new Response(null, { status: 200 });

        return await applyPlanUpdate(ctx, {
          clerkId,
          status: current.status,
          planSlug: current.plan?.slug,
          subscriptionId: data.id,
          periodStart: current.period_start,
          periodEnd: current.period_end,
        });
      }

      case "subscriptionItem.active":
      case "subscriptionItem.updated":
      case "subscriptionItem.canceled":
      case "subscriptionItem.ended":
      case "subscriptionItem.abandoned":
      case "subscriptionItem.pastDue": {
        const data = event.data;
        const clerkId = data.payer?.user_id;
        if (!clerkId) return new Response(null, { status: 200 });

        return await applyPlanUpdate(ctx, {
          clerkId,
          status: data.status,
          planSlug: data.plan?.slug,
          periodStart: data.period_start,
          periodEnd: data.period_end,
        });
      }

      case "user.deleted": {
        const data = event.data;

        // Depending on Clerk typings, deleted event data can be partial.
        // Most importantly: make sure we have an id.
        const clerkId = data?.id;
        if (!clerkId) return new Response("Missing user id", { status: 422 });

        await ctx.runMutation(internal.users.deleteUser, { clerkId });
        return new Response(null, { status: 200 });
      }

      default:
        // Ignore other events
        return new Response(null, { status: 200 });
    }
  }),
});

export default http;

/**
 * Shared by the subscription.* and subscriptionItem.* webhook cases: resolves
 * the Convex plan row for a Clerk plan slug (if any) and patches the user's
 * subscription fields. If the Clerk user hasn't been synced via user.created
 * yet, returns 503 so Clerk/Svix retries once the user row lands instead of
 * silently dropping a paid subscription event.
 */
async function applyPlanUpdate(
  ctx: ActionCtx,
  args: {
    clerkId: string;
    status: string;
    planSlug?: string | null;
    subscriptionId?: string;
    periodStart?: number;
    periodEnd?: number | null;
  }
): Promise<Response> {
  // Resolving the plan row is the only thing that has to happen out here —
  // it's a lookup, not a decision, and it can't go stale in a way that
  // matters. Everything that reads the user's current state and decides what
  // to write happens inside `applySubscriptionEvent`, in one transaction.
  //
  // It used to happen here, and that was a race: Clerk fires several events
  // per billing change (on an upgrade, the Free item ending and the Pro item
  // activating arrive together), an action's read and write are separate
  // steps, so both events read the same pre-upgrade snapshot, both decided
  // they were safe, and the last write won. An upgrade could land on
  // `free`/`ended`.
  //
  // No credit grant here by design either — the AI allowance refills from the
  // calendar (`effectiveCredits` in lib/ai-credits.ts), which removed this
  // handler's dependence on catching exactly one transition exactly once.
  const plan = args.planSlug
    ? await ctx.runQuery(internal.plans.getBySlug, { slug: args.planSlug })
    : null;

  try {
    const result = await ctx.runMutation(internal.users.applySubscriptionEvent, {
      clerkId: args.clerkId,
      planId: plan?._id,
      planSlug: args.planSlug ?? undefined,
      status: args.status,
      subscriptionId: args.subscriptionId,
      periodStart: args.periodStart,
      periodEnd: args.periodEnd ?? undefined,
    });

    if (
      !result.applied &&
      result.reason === "no-user" &&
      shouldRetryMissingUserSubscriptionEvent({
        planSlug: args.planSlug,
        status: args.status,
        periodEnd: args.periodEnd,
      })
    ) {
      return new Response("User not synced yet", { status: 503 });
    }

    return new Response(null, { status: 200 });
  } catch (err) {
    if (err instanceof ConvexError) {
      return new Response(null, { status: 200 });
    }
    throw err;
  }
}

async function validateRequest(req: Request): Promise<WebhookEvent> {
  const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new Error("CLERK_WEBHOOK_SECRET is not defined");
  }

  const payload = await req.text();

  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    throw new Error("Missing Svix headers");
  }

  const wh = new Webhook(webhookSecret);
  const evt = wh.verify(payload, {
    "svix-id": svixId,
    "svix-timestamp": svixTimestamp,
    "svix-signature": svixSignature,
  }) as WebhookEvent;

  return evt;
}
