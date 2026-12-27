// The AI providers a user can bring their own key for, and the checks run on
// what they send. Imported by both the route and (later) the settings UI, so
// this file must stay free of provider SDK imports — those live in
// provider-factory.ts, which only the server loads.
//
// See docs/plans/byok-and-free-tier-plan.md §1.

export const AI_PROVIDER_IDS = ["openai", "anthropic", "google", "openrouter"] as const;

export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

export interface AiProviderModel {
  id: string;
  label: string;
  recommended?: boolean;
}

export interface AiProviderDefinition {
  id: AiProviderId;
  label: string;
  /** Shown as the key input's placeholder. */
  keyHint: string;
  /**
   * Loose shape check. Its job is catching the wrong thing pasted (an OpenAI
   * key into the Anthropic field), not proving a key is real — only the
   * provider can do that, which is what the "Test" button is for.
   */
  keyPattern: RegExp;
  /** Where to create a key. */
  keyHelpUrl: string;
  /**
   * Suggestions, every one able to call tools (Luna only edits the diagram
   * through tools). Not an allowlist: providers ship and retire models faster
   * than we deploy, so any id that passes `isValidModelId` is accepted and an
   * unknown one comes back from the provider as AI_MODEL_UNAVAILABLE.
   *
   * Checked against the provider SDK model lists and OpenRouter's live
   * catalogue on 27 Dec 2026. Re-check when changing them.
   */
  models: AiProviderModel[];
}

export const AI_PROVIDERS: Record<AiProviderId, AiProviderDefinition> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    keyHint: "sk-…",
    // sk-proj-…, sk-svcacct-… and legacy sk-…, but not the other providers'
    // sk-ant- / sk-or- prefixes.
    keyPattern: /^sk-(?!ant-|or-)[A-Za-z0-9_-]{20,}$/,
    keyHelpUrl: "https://platform.openai.com/api-keys",
    models: [
      { id: "gpt-5.6-luna", label: "GPT-5.6 Luna", recommended: true },
      { id: "gpt-5.6-terra", label: "GPT-5.6 Terra" },
    ],
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    keyHint: "sk-ant-…",
    keyPattern: /^sk-ant-[A-Za-z0-9_-]{20,}$/,
    keyHelpUrl: "https://console.anthropic.com/settings/keys",
    models: [
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", recommended: true },
      { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
    ],
  },
  google: {
    id: "google",
    label: "Google Gemini",
    keyHint: "AIza…",
    keyPattern: /^AIza[A-Za-z0-9_-]{30,}$/,
    keyHelpUrl: "https://aistudio.google.com/apikey",
    models: [
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", recommended: true },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    ],
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    keyHint: "sk-or-…",
    keyPattern: /^sk-or-[A-Za-z0-9_-]{20,}$/,
    keyHelpUrl: "https://openrouter.ai/settings/keys",
    // Any model in OpenRouter's catalogue works; these are starting points.
    models: [
      { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", recommended: true },
      { id: "google/gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
      { id: "openai/gpt-5.6-luna", label: "GPT-5.6 Luna" },
      { id: "deepseek/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
      { id: "qwen/qwen3.8-flash", label: "Qwen 3.8 Flash" },
    ],
  },
};

export function isAiProviderId(value: unknown): value is AiProviderId {
  return typeof value === "string" && (AI_PROVIDER_IDS as readonly string[]).includes(value);
}

export function recommendedModel(provider: AiProviderId): AiProviderModel {
  const { models } = AI_PROVIDERS[provider];
  return models.find((m) => m.recommended) ?? models[0];
}

/**
 * Covers every provider's id shape (`gpt-5.6-luna`, `claude-haiku-5-5`,
 * `anthropic/claude-haiku-5.5`, `openai/gpt-oss:free`) while ruling out
 * anything that could change the request URL a provider SDK builds from it.
 * No `..`, so a slash-bearing OpenRouter id can't walk a path.
 */
const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

export function isValidModelId(modelId: unknown): modelId is string {
  return typeof modelId === "string" && MODEL_ID_PATTERN.test(modelId) && !modelId.includes("..");
}

export const MIN_API_KEY_LENGTH = 8;
export const MAX_API_KEY_LENGTH = 512;

export type ApiKeyProblem = "missing" | "too-long" | "malformed" | "wrong-provider";

/**
 * Why a key can't be used with `provider`, or null if it can. Length and
 * whitespace are checked before the pattern so a pasted newline reads as
 * "malformed" rather than as a key for some other provider.
 */
export function apiKeyProblem(provider: AiProviderId, apiKey: unknown): ApiKeyProblem | null {
  if (typeof apiKey !== "string" || apiKey.length === 0) return "missing";
  if (apiKey.length > MAX_API_KEY_LENGTH) return "too-long";
  if (apiKey.length < MIN_API_KEY_LENGTH || /\s/.test(apiKey)) return "malformed";
  if (AI_PROVIDERS[provider].keyPattern.test(apiKey)) return null;
  return detectProviderForKey(apiKey) ? "wrong-provider" : "malformed";
}

/** Which provider a key looks like it belongs to, if any. */
export function detectProviderForKey(apiKey: string): AiProviderId | null {
  return AI_PROVIDER_IDS.find((id) => AI_PROVIDERS[id].keyPattern.test(apiKey)) ?? null;
}

/** `sk-…a1b2`. For display and for logs, never the key itself. */
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return "…";
  const prefix = apiKey.match(/^(sk-ant-|sk-or-|sk-|AIza)/)?.[0] ?? "";
  return `${prefix}…${apiKey.slice(-4)}`;
}
