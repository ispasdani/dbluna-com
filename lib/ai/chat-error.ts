/**
 * The machine-readable `code` from the same JSON envelope, if there is one
 * (`AI_KEY_REQUIRED`, `AI_KEY_INVALID`, …), so the panel can react — open key
 * setup or settings — rather than only show text.
 */
export function aiChatErrorCode(error: Error | string | null | undefined): string | null {
  const raw = (typeof error === "string" ? error : error?.message ?? "").trim();
  if (!raw.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const code = (parsed as Record<string, unknown>).code;
      if (typeof code === "string" && code) return code;
    }
  } catch {
    // Not JSON.
  }
  return null;
}

/** Errors the user fixes in AI settings (a key or model problem). */
export const SETTINGS_ERROR_CODES = new Set([
  "AI_KEY_INVALID",
  "AI_KEY_INVALID_FORMAT",
  "AI_KEY_MISSING",
  "AI_PROVIDER_QUOTA",
  "AI_MODEL_UNAVAILABLE",
  "AI_MODEL_NO_TOOLS",
  "AI_MODEL_INVALID",
]);

/**
 * Normalises errors surfaced by `@ai-sdk/react`'s `useChat` into a user-facing
 * string. `DefaultChatTransport` turns non-2xx HTTP responses into an `Error`
 * whose `message` is the raw response body — for `/api/ai-chat`, that's a
 * JSON envelope like `{"success":false,"error":"Slow down a moment..."}`.
 */
export function formatAiChatError(error: Error | string | null | undefined): string {
  const raw = (typeof error === "string" ? error : error?.message ?? "").trim();
  if (!raw) return "Something went wrong. Please try again.";

  if (raw.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        if (typeof record.error === "string" && record.error.trim()) {
          return record.error.trim();
        }
        if (typeof record.message === "string" && record.message.trim()) {
          return record.message.trim();
        }
      }
    } catch {
      // Not valid JSON — fall through to plain text.
    }
  }

  return raw;
}
