/**
 * Pure patch builder for Clerk user profile sync (`user.created` / `user.updated`).
 *
 * Extracted from `convex/users.ts` so the invariant — profile sync webhooks must
 * NEVER overwrite an existing user's plan, AI credits, or subscription state —
 * can be unit-tested directly.
 */

export interface ExistingUserBillingState<TPlanId = string> {
  planId?: TPlanId;
  credits?: number;
}

export interface IncomingUserSync<TPlanId = string> {
  email: string;
  firstName: string;
  lastName?: string;
  imageUrl?: string;
  /** Default plan for newly created users; only backfilled if existing.planId is unset. */
  planId?: TPlanId;
}

export interface ExistingUserProfilePatch<TPlanId = string> {
  email: string;
  firstName: string;
  lastName?: string;
  imageUrl?: string;
  planId?: TPlanId;
  updatedAt: number;
}

/**
 * Computes the fields to patch when `createUser` receives a webhook for a user
 * who already exists in Convex (either from `user.updated` or a redelivered
 * `user.created`).
 *
 * Deliberately excludes `credits` and all subscription fields so Clerk profile
 * edits and webhook replays can never downgrade a Pro subscriber or wipe their
 * monthly AI allowance. `planId` is only backfilled when the existing row has
 * none set yet (e.g. `user.updated` arrived before `user.created`).
 */
export function buildExistingUserProfilePatch<TPlanId>(
  existing: ExistingUserBillingState<TPlanId>,
  incoming: IncomingUserSync<TPlanId>,
  now: number
): ExistingUserProfilePatch<TPlanId> {
  const patch: ExistingUserProfilePatch<TPlanId> = {
    email: incoming.email,
    firstName: incoming.firstName,
    updatedAt: now,
  };

  if (incoming.lastName !== undefined) {
    patch.lastName = incoming.lastName;
  }
  if (incoming.imageUrl !== undefined) {
    patch.imageUrl = incoming.imageUrl;
  }
  if (existing.planId === undefined && incoming.planId !== undefined) {
    patch.planId = incoming.planId;
  }

  return patch;
}
