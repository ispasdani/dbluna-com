"use client";

import { useEffect, useRef } from "react";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useEditorStore } from "@/store/useEditorStore";
import {
  flushCloudPush,
  noteCameraChange,
  noteContentChange,
  openCloudDiagram,
  setCloudPushEnabled,
} from "@/lib/cloud-sync-engine";

// Reports canvas changes to lib/cloud-sync-engine.ts, which owns the debounce,
// the push and the conflict handling. Cloud sync is opt-in: `enabled` is false
// unless the open diagram is a cloud one this user may edit, so a viewer
// panning a shared diagram never sends a doomed mutation. Local persistence
// (useDiagramAutoSave) is separate and always on. `readOnly` is true only once
// the server has said so; until then neither flag is set.
export function useCloudAutoSave(pageDiagramId: string, enabled: boolean, readOnly: boolean) {
  const activeDiagramId = useCanvasStore((s) => s.activeDiagramId);
  const name = useCanvasStore((s) => (s.activeDiagramId ? s.diagrams[s.activeDiagramId]?.name : undefined));
  const tables = useCanvasStore((s) => s.tables);
  const notes = useCanvasStore((s) => s.notes);
  const areas = useCanvasStore((s) => s.areas);
  const relationships = useCanvasStore((s) => s.relationships);
  const enums = useCanvasStore((s) => s.enums);
  const tableGroups = useCanvasStore((s) => s.tableGroups);
  const project = useCanvasStore((s) => s.project);
  const camera = useEditorStore((s) => s.camera);

  useEffect(() => {
    setCloudPushEnabled(enabled, pageDiagramId, readOnly);
  }, [enabled, pageDiagramId, readOnly]);

  // setDiagramId swaps the id and the content in one update, so the run where
  // the id changes is a load; every later run is a real change.
  const contentIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (contentIdRef.current !== activeDiagramId) {
      contentIdRef.current = activeDiagramId;
      openCloudDiagram(activeDiagramId);
      return;
    }
    noteContentChange();
  }, [activeDiagramId, name, tables, notes, areas, relationships, enums, tableGroups, project]);

  const cameraIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (cameraIdRef.current !== activeDiagramId) {
      cameraIdRef.current = activeDiagramId;
      return;
    }
    noteCameraChange();
  }, [activeDiagramId, camera]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushCloudPush();
    };
    window.addEventListener("pagehide", flushCloudPush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flushCloudPush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
}
