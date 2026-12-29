import { afterEach, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";
import {
  AI_PROVIDER_IDS,
  AI_PROVIDERS,
  apiKeyProblem,
  detectProviderForKey,
  isValidModelId,
  maskApiKey,
  recommendedModel,
  type AiProviderId,
} from "@/lib/ai/providers";
import { createUserModel } from "@/lib/ai/provider-factory";

// Realistic shapes, not real keys.
const KEYS: Record<AiProviderId, string> = {
  openai: "sk-proj-" + "a".repeat(40),
  anthropic: "sk-ant-api03-" + "b".repeat(40),
  google: "AIza" + "c".repeat(35),
  openrouter: "sk-or-v1-" + "d".repeat(40),
};

describe("provider list", () => {
  it("has exactly one recommended model per provider", () => {
    for (const id of AI_PROVIDER_IDS) {
      const recommended = AI_PROVIDERS[id].models.filter((m) => m.recommended);
      expect(recommended, id).toHaveLength(1);
      expect(recommendedModel(id).id).toBe(recommended[0].id);
    }
  });

  it("only suggests model ids the route will accept", () => {
    for (const id of AI_PROVIDER_IDS) {
      for (const model of AI_PROVIDERS[id].models) {
        expect(isValidModelId(model.id), `${id}: ${model.id}`).toBe(true);
      }
    }
  });
});

describe("apiKeyProblem", () => {
  it("accepts a well-formed key for its own provider", () => {
    for (const id of AI_PROVIDER_IDS) {
      expect(apiKeyProblem(id, KEYS[id]), id).toBeNull();
    }
  });

  it("calls another provider's key the wrong provider, not malformed", () => {
    expect(apiKeyProblem("openai", KEYS.anthropic)).toBe("wrong-provider");
    expect(apiKeyProblem("openai", KEYS.openrouter)).toBe("wrong-provider");
    expect(apiKeyProblem("anthropic", KEYS.openai)).toBe("wrong-provider");
    expect(apiKeyProblem("google", KEYS.openrouter)).toBe("wrong-provider");
  });

  it("refuses missing, oversized, short and whitespace-bearing keys", () => {
    expect(apiKeyProblem("openai", null)).toBe("missing");
    expect(apiKeyProblem("openai", "")).toBe("missing");
    expect(apiKeyProblem("openai", "sk-" + "a".repeat(600))).toBe("too-long");
    expect(apiKeyProblem("openai", "sk-a")).toBe("malformed");
    expect(apiKeyProblem("openai", KEYS.openai + "\n")).toBe("malformed");
    expect(apiKeyProblem("openai", "hello world this is not a key")).toBe("malformed");
  });

  it("tells the four key shapes apart", () => {
    for (const id of AI_PROVIDER_IDS) {
      expect(detectProviderForKey(KEYS[id])).toBe(id);
    }
  });
});

describe("isValidModelId", () => {
  it("accepts every provider's id shape", () => {
    for (const id of [
      "gpt-5.6-luna",
      "claude-haiku-5-5",
      "gemini-3.5-flash-lite",
      "anthropic/claude-haiku-5.5",
      "openai/gpt-oss-120b:free",
    ]) {
      expect(isValidModelId(id), id).toBe(true);
    }
  });

  it("refuses anything that could alter a request URL", () => {
    for (const id of ["", "../v1/files", "a/../b", "/abs", "model?x=1", "model#x", "a b", "a".repeat(129), 42]) {
      expect(isValidModelId(id), String(id)).toBe(false);
    }
  });
});

describe("maskApiKey", () => {
  it("keeps the prefix and the last four characters only", () => {
    expect(maskApiKey(KEYS.openai)).toBe("sk-…aaaa");
    expect(maskApiKey(KEYS.anthropic)).toBe("sk-ant-…bbbb");
    expect(maskApiKey(KEYS.openrouter)).toBe("sk-or-…dddd");
    expect(maskApiKey("short")).toBe("…");
  });
});

describe("createUserModel", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  // The property that protects our bill: with our own keys sitting in the
  // environment, a request built from the user's key sends the user's key,
  // for every provider.
  it("always sends the user's key, never one from the environment", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "OUR-GOOGLE-KEY");
    vi.stubEnv("OPENAI_API_KEY", "OUR-OPENAI-KEY");
    vi.stubEnv("ANTHROPIC_API_KEY", "OUR-ANTHROPIC-KEY");
    vi.stubEnv("OPENROUTER_API_KEY", "OUR-OPENROUTER-KEY");

    for (const provider of AI_PROVIDER_IDS) {
      const sent: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: unknown, init?: RequestInit) => {
          sent.push(JSON.stringify(Object.fromEntries(new Headers(init?.headers).entries())));
          return new Response(JSON.stringify({ error: { message: "stop" } }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        })
      );

      await expect(
        generateText({
          model: createUserModel(provider, KEYS[provider], recommendedModel(provider).id),
          prompt: "hi",
          maxRetries: 0,
        })
      ).rejects.toThrow();

      expect(sent.length, provider).toBeGreaterThan(0);
      for (const headers of sent) {
        expect(headers, provider).toContain(KEYS[provider]);
        expect(headers, provider).not.toMatch(/OUR-/);
      }
    }
  });
});
