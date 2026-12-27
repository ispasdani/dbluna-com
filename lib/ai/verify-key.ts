// Browser side of the "Test" button: asks /api/ai-chat/verify whether a key
// works. The key goes in the header, as for chat turns, never the body.

import type { AiProviderId } from "./providers";
import { AI_KEY_HEADER } from "./request-mode";

export type VerifyKeyResult =
  | { ok: true; models: string[]; creditsRemainingUsd: number | null }
  | { ok: false; code: string; error: string };

export async function verifyKey(provider: AiProviderId, apiKey: string): Promise<VerifyKeyResult> {
  let res: Response;
  try {
    res = await fetch("/api/ai-chat/verify", {
      method: "POST",
      headers: { "content-type": "application/json", [AI_KEY_HEADER]: apiKey },
      body: JSON.stringify({ provider }),
    });
  } catch {
    return { ok: false, code: "NETWORK", error: "Couldn't reach DBLuna. Check your connection." };
  }

  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    code?: string;
    error?: string;
    models?: string[];
    creditsRemainingUsd?: number | null;
  } | null;

  if (res.ok && body?.success) {
    return {
      ok: true,
      models: Array.isArray(body.models) ? body.models : [],
      creditsRemainingUsd: body.creditsRemainingUsd ?? null,
    };
  }

  return {
    ok: false,
    code: body?.code ?? `HTTP_${res.status}`,
    error:
      body?.error ??
      (res.status === 401 ? "Sign in to add an AI key." : "Couldn't check the key. Try again."),
  };
}
