import { afterEach, describe, expect, it, vi } from "vitest";
import { APICallError, RetryError } from "ai";
import {
  classifyProviderError,
  logProviderError,
  providerErrorStreamMessage,
} from "@/lib/ai/provider-errors";

const SECRET = "sk-proj-SECRETSECRETSECRETSECRET1234";

function apiError(statusCode: number, responseBody: string): APICallError {
  return new APICallError({
    message: `Request failed for key ${SECRET}`,
    url: "https://api.openai.com/v1/responses",
    requestBodyValues: { apiKey: SECRET },
    statusCode,
    responseHeaders: { authorization: `Bearer ${SECRET}` },
    responseBody,
  });
}

describe("classifyProviderError", () => {
  it.each([
    [401, '{"error":{"message":"Incorrect API key provided"}}', "AI_KEY_INVALID"],
    [403, "forbidden", "AI_KEY_INVALID"],
    [400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}', "AI_KEY_INVALID"],
    [429, '{"error":{"code":"insufficient_quota"}}', "AI_PROVIDER_QUOTA"],
    [402, '{"error":{"message":"Insufficient credits"}}', "AI_PROVIDER_QUOTA"],
    [429, '{"error":{"message":"Rate limit reached"}}', "AI_PROVIDER_RATE_LIMITED"],
    [404, '{"error":{"message":"not found"}}', "AI_MODEL_UNAVAILABLE"],
    [400, '{"error":{"message":"The model `gpt-9` does not exist"}}', "AI_MODEL_UNAVAILABLE"],
    [404, '{"error":{"message":"No endpoints found that support tool use"}}', "AI_MODEL_NO_TOOLS"],
    [400, '{"error":{"message":"This model does not support tools"}}', "AI_MODEL_NO_TOOLS"],
    [500, "upstream exploded", "AI_PROVIDER_ERROR"],
  ])("maps %i %s to %s", (status, body, code) => {
    expect(classifyProviderError("openai", apiError(status, body)).code).toBe(code);
  });

  it("looks through the SDK's retry wrapper", () => {
    const wrapped = new RetryError({
      message: "failed after retries",
      reason: "maxRetriesExceeded",
      errors: [apiError(401, "bad key")],
    });
    expect(classifyProviderError("anthropic", wrapped).code).toBe("AI_KEY_INVALID");
  });

  it("names the provider and never passes the provider's text through", () => {
    const classified = classifyProviderError("openrouter", apiError(401, `key ${SECRET} rejected`));
    expect(classified.error).toMatch(/OpenRouter/);
    expect(JSON.stringify(classified)).not.toContain(SECRET);
    expect(providerErrorStreamMessage(classified)).not.toContain(SECRET);
  });
});

describe("logProviderError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs provider, model, status and code only", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    logProviderError("openai", "gpt-5.6-luna", classifyProviderError("openai", apiError(401, SECRET)));

    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0].join(" ");
    expect(line).toContain("provider=openai");
    expect(line).toContain("status=401");
    expect(line).toContain("code=AI_KEY_INVALID");
    expect(line).not.toContain(SECRET);
  });
});
