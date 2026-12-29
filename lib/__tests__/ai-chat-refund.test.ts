import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { APICallError } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { NextRequest } from "next/server";

const { fetchMutation, model } = vi.hoisted(() => ({
  fetchMutation: vi.fn(),
  model: { current: null as unknown },
}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: "user_1", getToken: async () => "token" }),
}));
vi.mock("convex/nextjs", () => ({ fetchMutation, fetchQuery: async () => ({ isPro: true }) }));
vi.mock("@ai-sdk/google", () => ({ google: () => model.current }));

import { POST } from "@/app/api/ai-chat/route";

const usage = {
  inputTokens: { total: 30_000, noCache: 30_000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};
type Part = Record<string, unknown>;
const step = (...parts: Part[]) => ({
  stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, ...parts] as never[] }),
});
const text: Part[] = [
  { type: "text-start", id: "1" },
  { type: "text-delta", id: "1", delta: "Hi" },
  { type: "text-end", id: "1" },
];
const finish = (reason: string): Part => ({ type: "finish", finishReason: { unified: reason, raw: reason }, usage });
const refused = () =>
  new APICallError({
    message: "SECRET provider text", url: "https://x", requestBodyValues: {}, statusCode: 400, isRetryable: false,
  });

const useModel = (doStream: () => Promise<unknown>) => {
  model.current = new MockLanguageModelV4({ doStream: doStream as never });
};
const send = async (messages: unknown = [{ id: "1", role: "user", parts: [{ type: "text", text: "hello" }] }]) => {
  const res = await POST(
    new NextRequest("http://localhost/api/ai-chat", { method: "POST", body: JSON.stringify({ messages, dbml: "" }) })
  );
  return { status: res.status, body: await res.text() };
};
/** Mutations finished by the time the response ended, so none can be cut off. */
let done: string[];

describe("credits when a Luna turn fails", () => {
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    done = [];
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMutation.mockReset().mockImplementation(async (ref, args) => {
      const name = getFunctionName(ref);
      await new Promise((r) => setTimeout(r, 30));
      done.push(args.totalCredits === undefined ? name : `${name}(${args.totalCredits})`);
      return name === "users:reserveAiCredit" ? { reservationId: "res_1", remaining: 348, reserved: 1 } : undefined;
    });
  });
  afterEach(() => logged.mockRestore());

  it("refunds when the model refuses the request", async () => {
    useModel(async () => { throw refused(); });
    const { body } = await send();
    expect(done).toEqual(["users:reserveAiCredit", "users:refundAiCredits"]);
    expect(body).toContain("Your AI credits weren't used");
    expect(body + JSON.stringify(logged.mock.calls)).not.toContain("SECRET");
  });

  it("refunds when the reply breaks off partway", async () => {
    useModel(async () => step(...text.slice(0, 2), { type: "error", error: refused() }));
    await send();
    expect(done).toEqual(["users:reserveAiCredit", "users:refundAiCredits"]);
  });

  it("charges a normal reply once and never refunds it", async () => {
    useModel(async () => step(...text, finish("stop")));
    await send();
    expect(done).toHaveLength(2);
    expect(done[1]).toMatch(/^users:settleAiCredits\(\d+\)$/);
  });

  it("does not reserve anything for messages it can't read", async () => {
    useModel(async () => step(...text, finish("stop")));
    expect((await send([{ id: "1", role: "nonsense", parts: [] }])).status).toBe(400);
    expect(done).toEqual([]);
  });

  it("does not claim a free failure when only a tool call was malformed", async () => {
    useModel(async () =>
      step({ type: "tool-call", toolCallId: "t", toolName: "delete_table", input: '{"nope":1}' }, finish("tool-calls"))
    );
    const { body } = await send();
    expect(done[1]).toMatch(/^users:settleAiCredits/);
    expect(body).not.toContain("weren't used");
    expect(body).not.toContain("success");
  });
});
