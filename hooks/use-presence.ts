"use client";

import { useEffect } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

const HEARTBEAT_INTERVAL_MS = 10_000;

// Heartbeats presence for a cloud diagram while its editor is mounted and the
// user is authenticated — no explicit "leave" mutation, the 30s staleness
// window in diagramPresence.listActive handles disconnects/closed tabs for free.
export function usePresence(cloudId: string | null | undefined) {
  const { isAuthenticated } = useConvexAuth();
  const heartbeat = useMutation(api.diagramPresence.heartbeat);

  useEffect(() => {
    if (!cloudId || !isAuthenticated) return;
    const diagramId = cloudId as Id<"diagrams">;
    let cancelled = false;

    const beat = () => {
      if (cancelled) return;
      void heartbeat({ diagramId }).catch(() => {
        // Best-effort presence — ignore transient offline or revoked-access errors.
      });
    };

    beat();
    const interval = setInterval(beat, HEARTBEAT_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [cloudId, isAuthenticated, heartbeat]);
}
