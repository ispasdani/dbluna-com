// What Luna's panel shows, and which way a turn is paid for
// (docs/plans/byok-and-free-tier-plan.md §4). Pure, so the whole table is
// tested; the panel just renders the result.
//
// The server makes the same decision independently (route.ts +
// request-mode.ts) — this is UX, never the enforcement boundary.

import type { AiProviderId } from "./providers";

export type AiAccess =
  /** Can't change this diagram, so Luna can't either. */
  | { kind: "read-only" }
  | { kind: "needs-sign-in" }
  /** Auth or plan still resolving. */
  | { kind: "loading" }
  /** Signed in, not paying for credits, no key saved. */
  | { kind: "needs-key" }
  | { kind: "credits"; outOfCredits: boolean }
  | { kind: "byok"; provider: AiProviderId; model: string };

export interface AiAccessInput {
  /** From capabilities: AI edits the diagram, so it needs edit access. */
  canEditDiagram: boolean;
  isAuthLoading: boolean;
  isSignedIn: boolean;
  /** undefined while the plan query is in flight. */
  plan: { isPro: boolean; credits: number } | undefined;
  /** The user's choice; only Pro users have one to make. */
  source: "credits" | "byok";
  ownKey: { provider: AiProviderId; model: string } | null;
}

export function resolveAiAccess({
  canEditDiagram,
  isAuthLoading,
  isSignedIn,
  plan,
  source,
  ownKey,
}: AiAccessInput): AiAccess {
  if (!canEditDiagram) return { kind: "read-only" };
  if (isAuthLoading) return { kind: "loading" };
  if (!isSignedIn) return { kind: "needs-sign-in" };
  if (!plan) return { kind: "loading" };

  // A Pro user who chose their own key but has since removed it falls back to
  // the credits they're paying for, rather than being asked for a key.
  const useOwnKey = ownKey && (!plan.isPro || source === "byok");
  if (useOwnKey) return { kind: "byok", provider: ownKey.provider, model: ownKey.model };

  if (plan.isPro) return { kind: "credits", outOfCredits: plan.credits <= 0 };

  return { kind: "needs-key" };
}
