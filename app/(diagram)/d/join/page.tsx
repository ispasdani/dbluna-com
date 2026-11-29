"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useConvexAuth, useMutation } from "convex/react";
import { Loader2, RotateCcw } from "lucide-react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";

// Accepting a collaboration invite (docs/archive/release-1-0/collaboration-plan.md Phase A).
// Distinct from app/(diagram)/d/cloud/[cloudId]/page.tsx's cross-device
// bootstrap: that route is for the owner opening a diagram they already have
// access to on a new device; this route is the one place a *token* turns into
// real `diagramMembers` access, then hands off to the same bootstrap flow to
// get a local id and land in the real editor.
function LoadingScreen() {
  return (
    <div className="h-screen flex items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

// Brand-new invitees can land here right after Clerk sign-up before the
// user.created webhook finishes inserting their Convex user row. Retry a few
// times for non-ConvexError failures (e.g. transient auth/user-sync delay),
// never for explicit ConvexError rejections (expired, wrong email, used).
const RETRY_DELAYS_MS = [750, 1500];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// useSearchParams() forces this subtree to client-render; Next 16 requires the
// Suspense boundary for it during static generation of /d/join.
export default function JoinInvitePage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <JoinInviteInner />
    </Suspense>
  );
}

function JoinInviteInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
  const acceptInvite = useMutation(api.diagramInvites.accept);

  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const attemptedKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    // Wait for a valid token and for ConvexProviderWithClerk to finish
    // attaching the Clerk JWT so the mutation never fires unauthenticated
    // right after sign-in redirect.
    if (!token || isAuthLoading || !isAuthenticated) return;

    const attemptKey = `${token}:${retryCount}`;
    if (attemptedKeyRef.current === attemptKey) return;
    attemptedKeyRef.current = attemptKey;

    void (async () => {
      let lastErr: unknown;
      for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
          const result = await acceptInvite({ token });
          if (!mountedRef.current) return;
          router.replace(`/d/cloud/${result.diagramId}`);
          return;
        } catch (err) {
          lastErr = err;
          // Explicit domain rejections (invalid/expired/used/wrong email) will
          // not succeed on retry — surface them immediately.
          if (err instanceof ConvexError) break;
          if (attempt < RETRY_DELAYS_MS.length) {
            await sleep(RETRY_DELAYS_MS[attempt]);
            if (!mountedRef.current) return;
          }
        }
      }

      if (!mountedRef.current) return;
      const message =
        lastErr instanceof ConvexError && typeof lastErr.data === "string"
          ? lastErr.data
          : "Couldn't accept this invite — please try again.";
      setError(message);
    })();
  }, [token, isAuthLoading, isAuthenticated, retryCount, acceptInvite, router]);

  const displayError = !token
    ? "This invite link is missing its token."
    : !isAuthLoading && !isAuthenticated
      ? "Sign in to accept this invite."
      : error;

  if (displayError) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-4 bg-background px-4 text-center">
        <p className="text-sm text-muted-foreground max-w-sm">{displayError}</p>
        <div className="flex items-center gap-3">
          {token && isAuthenticated && (
            <Button
              size="sm"
              onClick={() => {
                setError(null);
                setRetryCount((n) => n + 1);
              }}
            >
              <RotateCcw className="size-4 mr-1.5" aria-hidden />
              Try again
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href="/d">Back to diagrams</Link>
          </Button>
        </div>
      </div>
    );
  }

  return <LoadingScreen />;
}
