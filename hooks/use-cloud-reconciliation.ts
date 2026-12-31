"use client";

import { useEffect, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStoreHydration } from "@/hooks/use-store-hydration";
import { mapCloudDoc } from "@/lib/diagram-persistence";
import { forgetCloudDiagram, offerRemoteDiagram } from "@/lib/cloud-sync-engine";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

const INITIAL_LOAD_TIMEOUT_MS = 3000;

/**
 * Live reconciliation for a cloud-synced diagram, called only from the real
 * editor route (app/(diagram)/d/[id]/page.tsx) — never from CanvasStage
 * itself, since that component is reused verbatim by the anonymous
 * share-link viewer, which must never touch Convex.
 *
 * Phase B §2 (docs/archive/release-1-0/collaboration-plan.md): this used to be a one-shot
 * pull-on-mount. It's now a reactive useQuery subscription — a
 * collaborator's push shows up here within one round-trip instead of only at
 * the next time this diagram is opened. CanvasStage's own setDiagramId
 * effect copies diagrams[id] into top-level live state exactly once per id
 * change, so the caller MUST still gate CanvasStage's mount on `ready` —
 * reconciliation's first resolution (or timeout) must land before
 * CanvasStage runs its own setDiagramId for that id. Later merges reach the
 * canvas because importDiagram also updates the live fields of the open diagram.
 *
 * Call this AFTER useCloudAutoSave: effects run in hook order, and an edit in
 * the same render must be marked unsaved before a remote copy is offered.
 */
export function useCloudReconciliation(id: string): { ready: boolean } {
  const hasHydrated = useStoreHydration();
  const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
  const diagram = useCanvasStore((s) => s.diagrams[id]);
  // Common case, computed during render rather than via effect+setState:
  // local-only (or no entry yet) needs no Convex call at all, ready immediately.
  const needsPull = hasHydrated && diagram?.storage === "cloud" && isAuthenticated;
  const cloudId = diagram?.cloudId;

  const remote = useQuery(
    api.diagrams.get,
    needsPull && cloudId ? { diagramId: cloudId as Id<"diagrams"> } : "skip"
  );

  // Resilience fallback only — local-first means the editor shouldn't hang
  // forever on first load if Convex is slow or unreachable. The subscription
  // stays live in the background regardless of this timing out; if it
  // resolves after, the merge effect below still runs and picks it up.
  const [timedOutId, setTimedOutId] = useState<string | null>(null);
  useEffect(() => {
    if (!needsPull || !cloudId) return;
    const t = setTimeout(() => setTimedOutId(id), INITIAL_LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [id, needsPull, cloudId]);

  // Merge side effect. This mutates the Zustand store directly rather than
  // component state, so it's not the "setState synchronously in an effect"
  // pattern — it's a genuine reaction to `remote` (an external subscription)
  // changing, exactly what effects are for.
  useEffect(() => {
    if (!needsPull || !cloudId) return;
    if (remote === undefined) return; // still loading
    if (remote === null) {
      // Access was revoked (removed by owner, left diagram, or owner deleted
      // the cloud copy). Only sever the dangling cloud link once Convex auth
      // is confirmed ready so initial token hydration never strips a valid
      // link; the user keeps their full local copy as local-only.
      if (!isAuthLoading && isAuthenticated) {
        useCanvasStore.getState().clearDiagramCloudLink(id);
        forgetCloudDiagram(id);
      }
      return;
    }

    // Merges now, or holds the copy while this device has unsaved edits.
    let copy: ReturnType<typeof mapCloudDoc>;
    try {
      copy = mapCloudDoc(remote);
    } catch (err) {
      // Keep the local copy and the link: the cloud copy exists, but this
      // version of the app can't read it.
      console.warn("[cloud] could not read the cloud copy", err);
      useCanvasStore.getState().setCloudSyncErrorReason("unknown");
      useCanvasStore.getState().setCloudSyncStatus("error");
      return;
    }
    offerRemoteDiagram(id, copy);
  }, [id, needsPull, cloudId, remote, isAuthLoading, isAuthenticated]);

  const ready = !needsPull || remote !== undefined || timedOutId === id;

  return { ready };
}
