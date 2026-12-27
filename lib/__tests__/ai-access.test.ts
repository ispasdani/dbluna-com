import { describe, expect, it } from "vitest";
import { resolveAiAccess, type AiAccessInput } from "@/lib/ai/ai-access";

const base: AiAccessInput = {
  canEditDiagram: true,
  isAuthLoading: false,
  isSignedIn: true,
  plan: { isPro: false, credits: 0 },
  source: "credits",
  ownKey: null,
};
const key = { provider: "openai" as const, model: "gpt-5.6-luna" };
const pro = { isPro: true, credits: 40 };

describe("resolveAiAccess", () => {
  it("is read-only when the diagram can't be edited, whatever the plan or key", () => {
    expect(resolveAiAccess({ ...base, canEditDiagram: false, plan: pro, ownKey: key })).toEqual({
      kind: "read-only",
    });
  });

  it("asks signed-out visitors to sign in", () => {
    expect(resolveAiAccess({ ...base, isSignedIn: false, plan: undefined })).toEqual({
      kind: "needs-sign-in",
    });
  });

  it("waits while auth or the plan is loading", () => {
    expect(resolveAiAccess({ ...base, isAuthLoading: true }).kind).toBe("loading");
    expect(resolveAiAccess({ ...base, plan: undefined }).kind).toBe("loading");
  });

  it("asks a Free user without a key for one", () => {
    expect(resolveAiAccess(base)).toEqual({ kind: "needs-key" });
  });

  it("uses a Free user's own key", () => {
    expect(resolveAiAccess({ ...base, ownKey: key })).toEqual({ kind: "byok", ...key });
  });

  it("uses credits for Pro by default, even with a key saved", () => {
    expect(resolveAiAccess({ ...base, plan: pro, ownKey: key })).toEqual({
      kind: "credits",
      outOfCredits: false,
    });
  });

  it("uses a Pro user's key when they chose it", () => {
    expect(resolveAiAccess({ ...base, plan: pro, source: "byok", ownKey: key })).toEqual({
      kind: "byok",
      ...key,
    });
  });

  it("falls back to credits for a Pro user who chose a key and then removed it", () => {
    expect(resolveAiAccess({ ...base, plan: pro, source: "byok" })).toEqual({
      kind: "credits",
      outOfCredits: false,
    });
  });

  it("flags Pro users who have used up their credits", () => {
    expect(resolveAiAccess({ ...base, plan: { isPro: true, credits: 0 } })).toEqual({
      kind: "credits",
      outOfCredits: true,
    });
    expect(resolveAiAccess({ ...base, plan: { isPro: true, credits: -3 } })).toEqual({
      kind: "credits",
      outOfCredits: true,
    });
  });
});
