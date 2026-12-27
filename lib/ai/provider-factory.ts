// Server only: builds a model from a user's own key, and checks a key without
// spending any of the user's tokens. Kept apart from providers.ts so the
// provider SDKs never end up in the browser bundle.
//
// Every factory passes `apiKey` explicitly. That matters most for Google: the
// default `google` export falls back to GOOGLE_GENERATIVE_AI_API_KEY, which is
// *our* key, and a bring-your-own-key request must never be able to spend it.
// The key is validated non-empty before it gets here (see request-mode.ts), so
// the SDKs' environment fallbacks can't trigger.

import type { LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { AiProviderId } from "./providers";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://dbluna.com";

export function createUserModel(
  provider: AiProviderId,
  apiKey: string,
  modelId: string
): LanguageModel {
  switch (provider) {
    case "openai":
      return createOpenAI({ apiKey })(modelId);
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "google":
      return createGoogleGenerativeAI({ apiKey })(modelId);
    case "openrouter":
      return createOpenRouter({
        apiKey,
        compatibility: "strict",
        // OpenRouter's app attribution headers; they show DBLuna as the app
        // in the user's OpenRouter activity log.
        headers: { "HTTP-Referer": SITE_URL, "X-Title": "DBLuna" },
      })(modelId);
  }
}

// --- Key verification ---

export type KeyCheckResult =
  | { ok: true; models: string[]; creditsRemainingUsd?: number | null }
  | { ok: false; status: number };

const VERIFY_TIMEOUT_MS = 10_000;
const MAX_MODELS_RETURNED = 200;

/**
 * Calls each provider's free metadata endpoint with the key. Costs the user
 * nothing (no tokens), and the URLs are fixed here, never built from input.
 */
export async function checkUserKey(
  provider: AiProviderId,
  apiKey: string
): Promise<KeyCheckResult> {
  const result = await checkUserKeyUncapped(provider, apiKey);
  return result.ok ? { ...result, models: result.models.slice(0, MAX_MODELS_RETURNED) } : result;
}

async function checkUserKeyUncapped(
  provider: AiProviderId,
  apiKey: string
): Promise<KeyCheckResult> {
  switch (provider) {
    case "openai": {
      const res = await get("https://api.openai.com/v1/models", {
        Authorization: `Bearer ${apiKey}`,
      });
      if (!res.ok) return { ok: false, status: res.status };
      const body = (await res.json()) as { data?: { id?: unknown }[] };
      // /v1/models also lists embeddings, images, audio and so on.
      return {
        ok: true,
        models: ids(body.data?.map((m) => m.id)).filter((id) => /^(gpt-|o\d)/.test(id)),
      };
    }
    case "anthropic": {
      const res = await get("https://api.anthropic.com/v1/models?limit=1000", {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      });
      if (!res.ok) return { ok: false, status: res.status };
      const body = (await res.json()) as { data?: { id?: unknown }[] };
      return { ok: true, models: ids(body.data?.map((m) => m.id)) };
    }
    case "google": {
      const res = await get(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
        { "x-goog-api-key": apiKey }
      );
      if (!res.ok) return { ok: false, status: res.status };
      const body = (await res.json()) as {
        models?: { name?: unknown; supportedGenerationMethods?: unknown }[];
      };
      const chat = (body.models ?? []).filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent")
      );
      return {
        ok: true,
        models: ids(chat.map((m) => m.name)).map((name) => name.replace(/^models\//, "")),
      };
    }
    case "openrouter": {
      // /key is the only OpenRouter endpoint that actually checks the key;
      // the model catalogue is public.
      const res = await get("https://openrouter.ai/api/v1/key", {
        Authorization: `Bearer ${apiKey}`,
      });
      if (!res.ok) return { ok: false, status: res.status };
      const key = (await res.json()) as { data?: { limit_remaining?: unknown } };
      const remaining = key.data?.limit_remaining;
      return {
        ok: true,
        models: await openRouterToolModels(),
        creditsRemainingUsd: typeof remaining === "number" ? remaining : null,
      };
    }
  }
}

function get(url: string, headers: Record<string, string>): Promise<Response> {
  return fetch(url, {
    headers,
    signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    cache: "no-store",
  });
}

function ids(values: unknown[] | undefined): string[] {
  return (values ?? []).filter((v): v is string => typeof v === "string");
}

let openRouterCache: { at: number; models: string[] } | null = null;
const OPENROUTER_CACHE_MS = 60 * 60 * 1000;

/** OpenRouter models that accept tools. Cached per server instance for an hour. */
async function openRouterToolModels(): Promise<string[]> {
  if (openRouterCache && Date.now() - openRouterCache.at < OPENROUTER_CACHE_MS) {
    return openRouterCache.models;
  }
  try {
    const res = await get("https://openrouter.ai/api/v1/models", {});
    if (!res.ok) return [];
    const body = (await res.json()) as {
      data?: { id?: unknown; supported_parameters?: unknown }[];
    };
    const models = (body.data ?? [])
      .filter(
        (m) => Array.isArray(m.supported_parameters) && m.supported_parameters.includes("tools")
      )
      .map((m) => m.id)
      // `:batch` variants are for OpenRouter's batch API, not chat.
      .filter((id): id is string => typeof id === "string" && !id.endsWith(":batch"));
    openRouterCache = { at: Date.now(), models };
    return models;
  } catch {
    // The catalogue is a convenience; the key check above already passed.
    return [];
  }
}
