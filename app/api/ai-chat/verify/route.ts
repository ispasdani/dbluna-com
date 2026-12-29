import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { fetchMutation } from "convex/nextjs";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { checkUserKey } from "@/lib/ai/provider-factory";
import { logProviderError } from "@/lib/ai/provider-errors";
import { apiKeyProblem, AI_PROVIDERS, isAiProviderId } from "@/lib/ai/providers";
import { AI_KEY_HEADER } from "@/lib/ai/request-mode";

// Checks a user's own API key for the settings "Test" button
// (docs/plans/byok-and-free-tier-plan.md §2). Calls the provider's free
// metadata endpoint, so it costs the user no tokens, and returns the models
// the key can use. The key arrives in AI_KEY_HEADER and goes nowhere but the
// provider's fixed URL in provider-factory.ts.

export const maxDuration = 15;

const MAX_BODY_BYTES = 1_024;

export async function POST(req: NextRequest) {
  const { userId, getToken } = await auth();
  if (!userId) {
    return NextResponse.json(
      { success: false, error: "Sign in to use AI chat." },
      { status: 401 }
    );
  }

  let provider: unknown;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) throw new Error("too large");
    provider = (JSON.parse(raw) as { provider?: unknown }).provider;
  } catch {
    return NextResponse.json(
      { success: false, code: "AI_PROVIDER_INVALID", error: "Invalid request." },
      { status: 400 }
    );
  }

  if (!isAiProviderId(provider)) {
    return NextResponse.json(
      { success: false, code: "AI_PROVIDER_INVALID", error: "Unknown AI provider." },
      { status: 400 }
    );
  }

  const label = AI_PROVIDERS[provider].label;
  const apiKey = req.headers.get(AI_KEY_HEADER);
  const problem = apiKeyProblem(provider, apiKey);
  if (problem) {
    return NextResponse.json(
      {
        success: false,
        code: problem === "missing" ? "AI_KEY_MISSING" : "AI_KEY_INVALID_FORMAT",
        error:
          problem === "missing"
            ? `Add your ${label} API key first.`
            : problem === "wrong-provider"
              ? `That doesn't look like a ${label} API key.`
              : `That ${label} API key isn't in the right format.`,
      },
      { status: 400 }
    );
  }

  // Its own hourly limit (KEY_CHECKS_PER_HOUR), so the button can't be used to
  // test stolen keys in bulk.
  const token = (await getToken({ template: "convex" })) ?? undefined;
  try {
    await fetchMutation(api.users.noteKeyCheck, {}, { token });
  } catch (err) {
    const rateLimited =
      err instanceof ConvexError &&
      typeof err.data === "object" &&
      err.data !== null &&
      (err.data as { code?: unknown }).code === "RATE_LIMITED";
    return NextResponse.json(
      rateLimited
        ? { success: false, code: "RATE_LIMITED", error: "Too many key checks in the last hour. Try again later." }
        : { success: false, code: "AI_UNAVAILABLE", error: "Could not check the key right now." },
      { status: rateLimited ? 429 : 503 }
    );
  }

  let result: Awaited<ReturnType<typeof checkUserKey>>;
  try {
    result = await checkUserKey(provider, apiKey as string);
  } catch {
    // Timeout or network failure reaching the provider.
    logProviderError(provider, "-", { code: "AI_PROVIDER_ERROR" });
    return NextResponse.json(
      { success: false, code: "AI_PROVIDER_ERROR", error: `Couldn't reach ${label}. Try again.` },
      { status: 502 }
    );
  }

  if (!result.ok) {
    const invalid = result.status === 400 || result.status === 401 || result.status === 403;
    const code = invalid
      ? "AI_KEY_INVALID"
      : result.status === 429
        ? "AI_PROVIDER_RATE_LIMITED"
        : "AI_PROVIDER_ERROR";
    logProviderError(provider, "-", { code, providerStatus: result.status });
    return NextResponse.json(
      {
        success: false,
        code,
        error: invalid
          ? `${label} rejected this API key.`
          : code === "AI_PROVIDER_RATE_LIMITED"
            ? `${label} is rate-limiting this key. Try again shortly.`
            : `${label} returned an error. Try again.`,
      },
      { status: invalid ? 401 : code === "AI_PROVIDER_RATE_LIMITED" ? 429 : 502 }
    );
  }

  return NextResponse.json({
    success: true,
    models: result.models,
    creditsRemainingUsd: result.creditsRemainingUsd ?? null,
  });
}
