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
