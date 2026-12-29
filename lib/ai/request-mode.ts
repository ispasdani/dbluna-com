// Which path an /api/ai-chat request takes: our credits (Pro, our Gemini key)
// or the user's own key. Pure, so every combination can be tested; the route
// only adds the Pro check, which needs Convex.
//
// The one rule that matters: a request carrying a key never reaches the
// credits path. A key with any other mode is refused rather than ignored, so a
// client bug can't quietly charge credits for something the user meant to pay
// for themselves.
//
// See docs/plans/byok-and-free-tier-plan.md §2.

import {
  AI_PROVIDERS,
  apiKeyProblem,
  isAiProviderId,
  isValidModelId,
  type AiProviderId,
} from "./providers";

/** The header carrying a user's own key. Never the JSON body. */
export const AI_KEY_HEADER = "x-dbluna-ai-key";

export type AiRequestMode =
  | { kind: "credits" }
  | { kind: "byok"; provider: AiProviderId; model: string; apiKey: string };

export type AiRequestErrorCode =
  | "AI_MODE_INVALID"
  | "AI_PROVIDER_INVALID"
  | "AI_MODEL_INVALID"
  | "AI_KEY_MISSING"
  | "AI_KEY_INVALID_FORMAT"
  | "AI_KEY_UNEXPECTED";

export type AiRequestResolution =
  | { ok: true; mode: AiRequestMode }
  | { ok: false; status: 400; code: AiRequestErrorCode; error: string };

function refuse(code: AiRequestErrorCode, error: string): AiRequestResolution {
  return { ok: false, status: 400, code, error };
}

/**
 * @param ai     The body's `ai` field, unvalidated (it came from the client).
 * @param apiKey The AI_KEY_HEADER value, or null when absent.
 */
export function resolveAiRequest(ai: unknown, apiKey: string | null): AiRequestResolution {
  // Absent `ai` means credits, so clients that predate this keep working.
  if (ai === undefined || ai === null) {
    return apiKey
      ? refuse("AI_KEY_UNEXPECTED", "An API key was sent without choosing a provider.")
      : { ok: true, mode: { kind: "credits" } };
  }

  if (typeof ai !== "object") {
    return refuse("AI_MODE_INVALID", "Invalid AI settings.");
  }
  const { mode, provider, model } = ai as Record<string, unknown>;

  if (mode === "credits") {
    return apiKey
      ? refuse("AI_KEY_UNEXPECTED", "An API key was sent with included credits selected.")
      : { ok: true, mode: { kind: "credits" } };
  }

  if (mode !== "byok") {
    return refuse("AI_MODE_INVALID", "Invalid AI settings.");
  }

  if (!isAiProviderId(provider)) {
    return refuse("AI_PROVIDER_INVALID", "Unknown AI provider.");
  }
  if (!isValidModelId(model)) {
    return refuse("AI_MODEL_INVALID", "Invalid model id.");
  }

  const label = AI_PROVIDERS[provider].label;
  switch (apiKeyProblem(provider, apiKey)) {
    case null:
      break;
    case "missing":
      return refuse("AI_KEY_MISSING", `Add your ${label} API key to use it.`);
    case "wrong-provider":
      return refuse("AI_KEY_INVALID_FORMAT", `That doesn't look like a ${label} API key.`);
    default:
      return refuse("AI_KEY_INVALID_FORMAT", `That ${label} API key isn't in the right format.`);
  }

  return { ok: true, mode: { kind: "byok", provider, model, apiKey: apiKey as string } };
}
