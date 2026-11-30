"use client";

import { useCallback, useRef, useState } from "react";
import { useConvexAuth } from "convex/react";
import { useCapabilities } from "@/components/diagram-general/capabilities-context";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useEditorStore } from "@/store/useEditorStore";
import { useUpgradeToastStore } from "@/store/useUpgradeToastStore";
import {
  createCloudDiagram,
  disconnectCloudDiagram,
  pullCloudDiagram,
} from "@/lib/diagram-persistence";

// "Save to cloud" / "Make local-only" actions for a single local diagram id.
// Opt-in, per-diagram — requires a signed-in Pro account.
export function useCloudSync(localId: string) {
  const storage = useCanvasStore((s) => s.diagrams[localId]?.storage ?? "local");
  const { isAuthenticated } = useConvexAuth();
  const { isPro } = useCapabilities();
  const busyRef = useRef(false);
  const [isBusy, setIsBusy] = useState(false);

  const saveToCloud = useCallback(async () => {
    if (busyRef.current) return;
    const diagram = useCanvasStore.getState().diagrams[localId];
    if (!diagram || diagram.storage === "cloud") return;

    // Cloud sync requires an authenticated Pro account — prompt cleanly rather
    // than firing an unauthenticated Convex mutation that surfaces a generic alert.
    if (!isAuthenticated || !isPro) {
      useUpgradeToastStore.getState().trigger("cloud-sync");
      return;
    }

    busyRef.current = true;
    setIsBusy(true);
    try {
      const camera = useEditorStore.getState().cameras[localId] ?? { x: 0, y: 0, zoom: 1 };
      const result = await createCloudDiagram(diagram.name, {
        name: diagram.name,
        tables: diagram.tables,
        notes: diagram.notes,
        areas: diagram.areas,
        relationships: diagram.relationships,
        enums: diagram.enums,
        tableGroups: diagram.tableGroups,
        project: diagram.project,
        camera,
      });
      if (result.ok) {
        useCanvasStore.getState().setDiagramCloudLink(localId, result.cloudId, result.remoteUpdatedAt);
      } else if (result.reason === "not-pro" || result.reason === "unauthorized") {
        useUpgradeToastStore.getState().trigger("cloud-sync");
      } else {
        alert("Couldn't save to the cloud — please try again.");
      }
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  }, [localId, isAuthenticated, isPro]);

  const makeLocalOnly = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    if (busyRef.current) return { ok: false };
    const diagram = useCanvasStore.getState().diagrams[localId];
    if (!diagram || diagram.storage !== "cloud" || !diagram.cloudId) return { ok: false };

    busyRef.current = true;
    setIsBusy(true);
    const cloudId = diagram.cloudId;
    try {
      const pulled = await pullCloudDiagram(cloudId);
      if (pulled.ok && pulled.remoteUpdatedAt > diagram.updatedAt) {
        useCanvasStore.getState().importDiagram(localId, {
          ...pulled.data,
          background: diagram.background,
          snapToGrid: diagram.snapToGrid,
          isFocusModeEnabled: diagram.isFocusModeEnabled,
          storage: "cloud",
          cloudId,
          lastSyncedAt: pulled.remoteUpdatedAt,
        });
        useEditorStore.getState().setCameraForDiagram(localId, pulled.camera);
      }

      const result = await disconnectCloudDiagram(cloudId);
      if (!result.ok) return { ok: false, message: result.message };

      useCanvasStore.getState().clearDiagramCloudLink(localId);
      return { ok: true };
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  }, [localId]);

  return { storage, isBusy, saveToCloud, makeLocalOnly };
}
