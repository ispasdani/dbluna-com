import { describe, it, expect } from "vitest";
import { buildExistingUserProfilePatch } from "@/lib/user-sync";

const NOW = 1_795_000_000_000;

describe("buildExistingUserProfilePatch", () => {
  it("never overwrites an existing Pro plan or AI credits on user.updated or replayed user.created", () => {
    const patch = buildExistingUserProfilePatch(
      { planId: "plan_pro", credits: 240 },
      {
        email: "new-email@example.com",
        firstName: "Ada",
        lastName: "Lovelace",
        imageUrl: "https://img.clerk.com/ada.png",
        planId: "plan_free",
      },
      NOW
    );

    expect(patch).toEqual({
      email: "new-email@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
      imageUrl: "https://img.clerk.com/ada.png",
      updatedAt: NOW,
    });
    expect("planId" in patch).toBe(false);
    expect("credits" in patch).toBe(false);
  });

  it("backfills planId only when the existing user has no planId set yet", () => {
    const patch = buildExistingUserProfilePatch(
      { planId: undefined, credits: undefined },
      {
        email: "ada@example.com",
        firstName: "Ada",
        planId: "plan_free",
      },
      NOW
    );

    expect(patch).toEqual({
      email: "ada@example.com",
      firstName: "Ada",
      planId: "plan_free",
      updatedAt: NOW,
    });
  });

  it("omits undefined optional profile fields", () => {
    const patch = buildExistingUserProfilePatch(
      { planId: "plan_free", credits: 0 },
      {
        email: "ada@example.com",
        firstName: "Ada",
      },
      NOW
    );

    expect(patch).toEqual({
      email: "ada@example.com",
      firstName: "Ada",
      updatedAt: NOW,
    });
    expect("lastName" in patch).toBe(false);
    expect("imageUrl" in patch).toBe(false);
  });
});
