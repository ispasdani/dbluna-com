import { describe, expect, it, vi } from "vitest";
import * as legal from "@/convex/legal";
import { LEGAL_LAST_UPDATED, LEGAL_VERSION, isReadableBeforeAgreeing } from "@/lib/legal";

type Row = { _id: string; clerkId: string; legalVersion?: string; legalAgreedAt?: number };
type Handler = { _handler: (ctx: unknown, args: unknown) => Promise<unknown> };

const context = (row: Row | null, signedIn = true) => {
  const patch = vi.fn(async (_id: string, change: Partial<Row>) => void Object.assign(row!, change));
  const ctx = {
    auth: { getUserIdentity: async () => (signedIn ? { subject: "clerk-1" } : null) },
    db: { patch, query: () => ({ withIndex: () => ({ unique: async () => row }) }) },
  };
  return {
    patch,
    needs: () => (legal.needsAgreement as unknown as Handler)._handler(ctx, {}),
    agree: (version: string) => (legal.agree as unknown as Handler)._handler(ctx, { version }),
  };
};
const user = (legalVersion?: string): Row => ({ _id: "u1", clerkId: "clerk-1", legalVersion });

describe("agreeing to the terms", () => {
  it("asks once, then records the version and the time", async () => {
    const row = user();
    const { needs, agree } = context(row);
    expect(await needs()).toBe(true);
    await agree(LEGAL_VERSION);
    expect(row).toMatchObject({ legalVersion: LEGAL_VERSION, legalAgreedAt: expect.any(Number) });
    expect(await needs()).toBe(false);
  });

  it("asks again after the terms change", async () => {
    expect(await context(user("2020-01-01")).needs()).toBe(true);
  });

  it("refuses agreement to a text that isn't the current one", async () => {
    const { agree, patch } = context(user());
    await expect(agree("2020-01-01")).rejects.toThrow();
    expect(patch).not.toHaveBeenCalled();
  });

  it("keeps the first date when agreeing twice", async () => {
    const { agree, patch } = context(user(LEGAL_VERSION));
    await agree(LEGAL_VERSION);
    expect(patch).not.toHaveBeenCalled();
  });

  it("asks nobody who is signed out or not set up yet, and records nothing for them", async () => {
    expect(await context(null).needs()).toBe(false);
    const { needs, agree } = context(user(), false);
    expect(await needs()).toBe(false);
    await expect(agree(LEGAL_VERSION)).rejects.toThrow();
  });

  it("keeps the terms readable before agreeing, and only those pages", () => {
    expect(isReadableBeforeAgreeing("/terms-of-service")).toBe(true);
    expect(isReadableBeforeAgreeing("/d/123")).toBe(false);
    expect(LEGAL_LAST_UPDATED).toBe("December 29, 2026");
  });
});
