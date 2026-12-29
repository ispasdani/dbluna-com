import { describe, expect, it } from "vitest";
import { resolveAiRequest } from "@/lib/ai/request-mode";

const OPENAI_KEY = "sk-proj-" + "a".repeat(40);
const byok = { mode: "byok", provider: "openai", model: "gpt-5.6-luna" };

describe("resolveAiRequest", () => {
  it("defaults to credits when the client sends no AI settings", () => {
    expect(resolveAiRequest(undefined, null)).toEqual({ ok: true, mode: { kind: "credits" } });
    expect(resolveAiRequest(null, null)).toEqual({ ok: true, mode: { kind: "credits" } });
    expect(resolveAiRequest({ mode: "credits" }, null)).toEqual({
      ok: true,
      mode: { kind: "credits" },
    });
  });

  it("uses the user's key when one is sent with own-key settings", () => {
    expect(resolveAiRequest(byok, OPENAI_KEY)).toEqual({
      ok: true,
      mode: { kind: "byok", provider: "openai", model: "gpt-5.6-luna", apiKey: OPENAI_KEY },
    });
  });

  // The rule that protects users: a key is never ignored in favour of credits.
  it("never sends a request carrying a key down the credits path", () => {
    for (const ai of [undefined, null, { mode: "credits" }]) {
      const result = resolveAiRequest(ai, OPENAI_KEY);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("AI_KEY_UNEXPECTED");
    }
  });

  it("refuses own-key settings without a usable key", () => {
    const missing = resolveAiRequest(byok, null);
    expect(!missing.ok && missing.code).toBe("AI_KEY_MISSING");

    const wrong = resolveAiRequest(byok, "sk-ant-api03-" + "b".repeat(40));
    expect(!wrong.ok && wrong.code).toBe("AI_KEY_INVALID_FORMAT");
    expect(!wrong.ok && wrong.error).toMatch(/OpenAI/);
  });

  it("refuses unknown modes, providers and model ids", () => {
    const cases: [unknown, string][] = [
      ["byok", "AI_MODE_INVALID"],
      [{ mode: "free" }, "AI_MODE_INVALID"],
      [{ ...byok, provider: "mistral" }, "AI_PROVIDER_INVALID"],
      [{ ...byok, provider: "__proto__" }, "AI_PROVIDER_INVALID"],
      [{ ...byok, model: "../v1/files" }, "AI_MODEL_INVALID"],
      [{ ...byok, model: undefined }, "AI_MODEL_INVALID"],
    ];
    for (const [ai, code] of cases) {
      const result = resolveAiRequest(ai, OPENAI_KEY);
      expect(result.ok, JSON.stringify(ai)).toBe(false);
      if (!result.ok) {
        expect(result.code, JSON.stringify(ai)).toBe(code);
        expect(result.status).toBe(400);
      }
    }
  });

  it("never echoes the key in an error", () => {
    const result = resolveAiRequest({ ...byok, provider: "anthropic" }, OPENAI_KEY);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(OPENAI_KEY);
  });
});
