import { describe, expect, it } from "vitest";
import { aiChatErrorCode, formatAiChatError } from "@/lib/ai/chat-error";

describe("formatAiChatError", () => {
  it("extracts error string from JSON API error envelopes", () => {
    const err = new Error(
      JSON.stringify({ success: false, error: "Slow down a moment — too many AI requests." })
    );
    expect(formatAiChatError(err)).toBe("Slow down a moment — too many AI requests.");
  });

  it("extracts message field when error field is absent", () => {
    expect(formatAiChatError('{"message":"Rate limit exceeded"}')).toBe("Rate limit exceeded");
  });

  it("falls back to raw text for plain strings and malformed JSON", () => {
    expect(formatAiChatError(new Error("Network error"))).toBe("Network error");
    expect(formatAiChatError("{not valid json")).toBe("{not valid json");
  });

  it("returns a fallback message for empty or missing errors", () => {
    expect(formatAiChatError(new Error(""))).toBe("Something went wrong. Please try again.");
    expect(formatAiChatError(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("aiChatErrorCode", () => {
  it("reads the code from the route's JSON envelope", () => {
    const err = new Error(JSON.stringify({ success: false, code: "AI_KEY_REQUIRED", error: "Add a key" }));
    expect(aiChatErrorCode(err)).toBe("AI_KEY_REQUIRED");
  });

  it("returns null for plain text, envelopes without a code and empty errors", () => {
    expect(aiChatErrorCode(new Error("Network failure"))).toBeNull();
    expect(aiChatErrorCode('{"error":"no code here"}')).toBeNull();
    expect(aiChatErrorCode("{not json")).toBeNull();
    expect(aiChatErrorCode(undefined)).toBeNull();
  });
});
