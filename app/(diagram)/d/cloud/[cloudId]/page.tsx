"use client";

import { useEffect, useRef, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";
import { Loader2, RotateCcw } from "lucide-react";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useEditorStore } from "@/store/useEditorStore";
import { useStoreHydration } from "@/hooks/use-store-hydration";
import { pullCloudDiagram } from "@/lib/diagram-persistence";
import { Button } from "@/components/ui/button";

interface PageProps {
  params: Promise<{ cloudId: string }>;
}

// Cross-device discovery bootstrap: looks up (or creates) a local id for a
// given Convex diagram id on first visit from a new device/browser, then
// redirects to the real editor route. Local ids are per-browser IndexedDB
// entries, so a second device has no /d/[id] URL that could ever reach a
// cloud diagram directly without first passing through here.
export default function CloudDiagramBootstrapPage({ params }: PageProps) {
  const { cloudId } = use(params);
  const router = useRouter();
  const hasHydrated = useStoreHydration();
  const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
  const existingLocalId = useCanvasStore((s) =>
    hasHydrated ? s.findLocalIdByCloudId(cloudId) : null
  );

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
    if (!hasHydrated) return;

    // Fast path: if this browser already has a local entry for this cloudId,
    // navigate straight there without waiting on Convex auth.
    if (existingLocalId) {
      router.replace(`/d/${existingLocalId}`);
      return;
    }

    // Wait for ConvexProviderWithClerk to finish attaching the Clerk JWT so
    // pullCloudDiagram doesn't race auth right after sign-in or invite accept.
    if (isAuthLoading || !isAuthenticated) return;

    const attemptKey = `${cloudId}:${retryCount}`;
    if (attemptedKeyRef.current === attemptKey) return;
    attemptedKeyRef.current = attemptKey;

    void (async () => {
      const result = await pullCloudDiagram(cloudId);
      if (!mountedRef.current) return;
      if (!result.ok) {
        setError("This cloud diagram doesn't exist or you don't have access to it.");
        return;
      }

      const newLocalId = crypto.randomUUID();
      useCanvasStore.getState().importDiagram(newLocalId, {
        ...result.data,
        storage: "cloud",
        cloudId,
        lastSyncedAt: result.remoteUpdatedAt,
        hasUnsentEdits: false,
      });
      useEditorStore.getState().setCameraForDiagram(newLocalId, result.camera);
      router.replace(`/d/${newLocalId}`);
    })();
  }, [cloudId, existingLocalId, hasHydrated, isAuthLoading, isAuthenticated, retryCount, router]);

  const displayError =
    hasHydrated && !existingLocalId && !isAuthLoading && !isAuthenticated
      ? "Sign in to open this cloud diagram."
      : error;

  if (displayError) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-4 bg-background px-4 text-center">
        <p className="text-sm text-muted-foreground max-w-sm">{displayError}</p>
        <div className="flex items-center gap-3">
          {isAuthenticated && (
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

  return (
    <div className="h-screen flex items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}
