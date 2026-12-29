// What a provider failure on someone's own key means to them, and the one
// place such a failure is logged.
//
// Logging rule: only provider, model, HTTP status and our code. Never the
// error object. AI SDK `APICallError`s carry the request URL, body and the
// provider's response, and a stringified error is the likeliest way anything
// sensitive would reach the server logs. Provider messages aren't shown to
// users either — some echo part of the key back ("Incorrect API key provided:
// sk-proj-****abcd") — so users get our own wording.
//
// See docs/plans/byok-and-free-tier-plan.md §2.

import { APICallError, RetryError } from "ai";
import { AI_PROVIDERS, type AiProviderId } from "./providers";

export type ProviderErrorCode =
  | "AI_KEY_INVALID"
  | "AI_PROVIDER_QUOTA"
  | "AI_PROVIDER_RATE_LIMITED"
  | "AI_MODEL_UNAVAILABLE"
  | "AI_MODEL_NO_TOOLS"
  | "AI_PROVIDER_ERROR";

export interface ClassifiedProviderError {
  code: ProviderErrorCode;
  /** HTTP status to answer with, when the error happens before streaming. */
  status: number;
  /** User-facing, from us, never from the provider. */
  error: string;
  /** The provider's HTTP status, for logs. */
  providerStatus?: number;
}

/** The provider's own failure, through the SDK's retry wrapper if there is one. */
function unwrap(err: unknown): unknown {
  return RetryError.isInstance(err) ? (err.lastError ?? err) : err;
}

const NO_TOOLS = /(tool|function).{0,40}(not supported|unsupported|not available)|(does not|doesn't) support (tool|function)|no endpoints found that support tool/i;
const QUOTA = /insufficient_quota|insufficient[ _]credits|exceeded your current quota|credit balance is too low|billing|payment required/i;
const BAD_KEY = /api[ _-]?key (not valid|invalid)|invalid[ _]api[ _]key|incorrect api key|authentication|unauthori[sz]ed|permission[ _]denied/i;
const NO_MODEL = /model.{0,60}(not found|does not exist|is not supported|not available|invalid)|not a valid model|unknown model|no such model/i;

export function classifyProviderError(
  provider: AiProviderId,
  err: unknown
): ClassifiedProviderError {
  const label = AI_PROVIDERS[provider].label;
  const cause = unwrap(err);
  const status = APICallError.isInstance(cause) ? cause.statusCode : undefined;
  // Read for classification only; never logged or returned.
  const text = APICallError.isInstance(cause)
    ? `${cause.message} ${cause.responseBody ?? ""}`
    : cause instanceof Error
      ? cause.message
      : "";

  const result = (code: ProviderErrorCode, httpStatus: number, error: string) => ({
    code,
    status: httpStatus,
    error,
    providerStatus: status,
  });

  // Order matters. OpenAI reports an empty balance as 429 insufficient_quota,
  // so quota is checked before rate limiting, and both before the generic
  // 400s that Google also uses for a bad key.
  if (NO_TOOLS.test(text)) {
    return result(
      "AI_MODEL_NO_TOOLS",
      400,
      "This model can't edit diagrams. Pick another model in AI settings."
    );
  }
  if (status === 402 || QUOTA.test(text)) {
    return result(
      "AI_PROVIDER_QUOTA",
      402,
      `Your ${label} account is out of credits or has no billing set up.`
    );
  }
  if (status === 401 || status === 403 || BAD_KEY.test(text)) {
    return result(
      "AI_KEY_INVALID",
      401,
      `Your ${label} API key was rejected. Check it in AI settings.`
    );
  }
  if (status === 429) {
    return result(
      "AI_PROVIDER_RATE_LIMITED",
      429,
      `${label} is rate-limiting your key. Try again shortly.`
    );
  }
  if (status === 404 || NO_MODEL.test(text)) {
    return result(
      "AI_MODEL_UNAVAILABLE",
      400,
      `This model isn't available on your ${label} account. Pick another in AI settings.`
    );
  }
  return result("AI_PROVIDER_ERROR", 502, `${label} returned an error. Try again.`);
}

/** The only logging for own-key failures. See the rule at the top. */
export function logProviderError(
  provider: AiProviderId,
  model: string,
  classified: Pick<ClassifiedProviderError, "code" | "providerStatus">
): void {
  // warn, not error: a user's rejected key or empty balance is expected.
  console.warn(
    `[ai-chat] own-key request failed: provider=${provider} model=${model} ` +
      `status=${classified.providerStatus ?? "none"} code=${classified.code}`
  );
}

/**
 * Error text for the stream, in the same JSON envelope the route's non-2xx
 * responses use, so `formatAiChatError` reads both the same way.
 */
export function providerErrorStreamMessage(classified: ClassifiedProviderError): string {
  return JSON.stringify({ success: false, code: classified.code, error: classified.error });
}
