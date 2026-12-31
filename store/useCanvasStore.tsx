import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useEditorStore } from "./useEditorStore";
import { createDebouncedStorage } from "./debounced-storage";
import { useUpgradeToastStore } from "./useUpgradeToastStore";
import { inferCardinality } from "@/lib/relationship-cardinality";

export type CanvasBackground = "grid" | "dots";

export interface Column {
  id: string;
  name: string;
  type: string;
  isPrimaryKey: boolean;
  isNotNull: boolean;
  isUnique: boolean;
  isAutoIncrement: boolean;
  defaultExpression?: string;
  computedExpression?: string;
  description?: string;
}

export interface SqlServerIndex {
  name: string;
  kind: "index" | "unique constraint";
  columns: string[];
  includedColumns: string[];
  unique: boolean;
  filter?: string;
}

export interface Table {
  id: string;
  name: string;
  x: number;
  y: number;
  color: string;
  isLocked?: boolean;
  comment?: string;
  description?: string;
  columns: Column[];
  primaryKey?: string[];
  sqlServerIndexes?: SqlServerIndex[];
}

export interface Relationship {
  id: string;
  name: string;
  sourceTableId: string;
  sourceColumnId: string;
  targetTableId: string;
  targetColumnId: string;
  sourceColumnIds?: string[];
  targetColumnIds?: string[];
  /**
   * Read from target to source, which is the opposite of how the words sound:
   * "One to many" means the SOURCE is the many end and holds the foreign key
   * (DBML `>`); "Many to one" puts it on the TARGET (`<`). Every import, export
   * and saved diagram uses this, so don't "correct" one place on its own.
   */
  cardinality: "One to one" | "One to many" | "Many to one";
  onUpdate: "No action" | "Restrict" | "Cascade" | "Set null" | "Set default";
  onDelete: "No action" | "Restrict" | "Cascade" | "Set null" | "Set default";
}

// ─── Documentation-oriented schema metadata ──────────────────────────────────
// These have no visual representation on the canvas yet; they are authored via
// the DBML code editor and surfaced in the read-only Docs reflection.

export interface EnumValue {
  name: string;
  note?: string;
}

export interface CanvasEnum {
  id: string;
  name: string;
  values: EnumValue[];
  note?: string;
}

export interface CanvasTableGroup {
  id: string;
  name: string;
  // Canvas table names (may be schema-qualified, e.g. "dbo.Users").
  tableNames: string[];
}

export interface SqlServerObject {
  kind?: "Type" | "Procedure" | "Function" | "Trigger" | "Sequence" | "Synonym";
  schema?: string;
  name: string;
  definition?: string;
  description?: string;
  dependencies: string[];
}

export interface CanvasProject {
  sqlServerObjects?: SqlServerObject[];
  sqlServerViews?: SqlServerObject[];
  name?: string;
  databaseType?: string;
  note?: string;
}

export const TABLE_COLORS = [
  "#e11d48", // rose
  "#ea580c", // orange
  "#d97706", // amber
  "#16a34a", // green
  "#0284c7", // sky
  "#4f46e5", // indigo
  "#9333ea", // purple
  "#db2777", // pink
];

export interface Note {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  content: string;
  color: string;
  isLocked: boolean;
}

export interface Area {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  color: string;
  isLocked: boolean;
  zIndex: number;
}

export type DiagramStorageMode = "local" | "cloud";

export interface DiagramData {
  name: string;
  updatedAt: number;
  // Cloud-sync metadata (release-1-0's Phase 3). Deliberately excluded from
  // CanvasFields below, same treatment as name/updatedAt — never mirrored
  // into top-level live-editing state.
  storage: DiagramStorageMode;
  cloudId: string | null; // Convex Id<"diagrams"> as a string, or null when storage === "local"
  lastSyncedAt: number | null; // epoch ms of last successful push or pull; null until first sync
  /**
   * Holds edits the cloud hasn't accepted yet. Saved, so it survives closing the
   * tab. Undefined on diagrams last synced before this was recorded.
   */
  hasUnsentEdits?: boolean;
  tables: Table[];
  notes: Note[];
  areas: Area[];
  relationships: Relationship[];
  enums: CanvasEnum[];
  tableGroups: CanvasTableGroup[];
  project: CanvasProject | null;
  background: CanvasBackground;
  snapToGrid: boolean;
  isFocusModeEnabled: boolean;
}

// The subset of DiagramData that lives at the top level of CanvasState while
// a diagram is active. `name`/`updatedAt` only ever live inside `diagrams[id]`.
// NOTE: keep this list in sync with DiagramData's data fields — a field added
// to DiagramData but not here would silently fail to persist per-diagram.
type CanvasFields = Pick<
  DiagramData,
  "tables" | "notes" | "areas" | "relationships" | "enums" | "tableGroups" | "project" | "background" | "snapToGrid" | "isFocusModeEnabled"
>;

function toCanvasFields(data: CanvasFields): CanvasFields {
  const { tables, notes, areas, relationships, enums, tableGroups, project, background, snapToGrid, isFocusModeEnabled } = data;
  return { tables, notes, areas, relationships, enums, tableGroups, project, background, snapToGrid, isFocusModeEnabled };
}

function createDefaultDiagram(): DiagramData {
  return {
    name: "Untitled diagram",
    updatedAt: Date.now(),
    storage: "local",
    cloudId: null,
    lastSyncedAt: null,
    tables: [],
    notes: [],
    areas: [],
    relationships: [],
    enums: [],
    tableGroups: [],
    project: null,
    background: "dots",
    snapToGrid: false,
    isFocusModeEnabled: true,
  };
}

type CanvasState = {
  hasHydrated: boolean;
  setHasHydrated: (v: boolean) => void;
  // Central kill-switch for every canvas-content mutation below (tables,
  // notes, areas, relationships, enums/tableGroups/project, background,
  // snapToGrid, focus mode). Diagram-management actions (rename/duplicate/
  // delete/import a whole diagram) and selection setters are NOT gated here —
  // those are handled at the UI layer (TopNavbar/My Diagrams) since they're a
  // different kind of "edit" than canvas content. Set from
  // app/(diagram)/d/[id]/page.tsx based on EDITING_GATE_ENABLED + plan status;
  // see docs/archive/release-1-0/paid-editing-access-plan.md §2. This is a UX guard, not a
  // security boundary — see that plan's "Hardening note".
  readOnly: boolean;
  setReadOnly: (v: boolean) => void;
  // Separate kill-switch for the DBML Code tab's apply path (setTables /
  // setEnums / setTableGroups / setProject / setRelationships). Free-plan users
  // run with readOnly === true (canvas frozen) but codeReadOnly === false
  // (Code-tab edits still commit). Both flip true together only for a
  // lapsed-Pro cloud session. Set from app/(diagram)/d/[id]/page.tsx.
  codeReadOnly: boolean;
  setCodeReadOnly: (v: boolean) => void;
  // Runtime-only cap on tables per diagram (null == unlimited). Enforced by
  // `addTable` so both the floating canvas toolbar and the Tables panel stay
  // aligned with the Code editor's table-cap guard.
  tableCap: number | null;
  setTableCap: (cap: number | null) => void;
  activeDiagramId: string | null;
  // Persisted (unlike activeDiagramId) so /d can reopen exactly the diagram
  // the user last had open on this browser, not just the last one written.
  lastOpenedDiagramId: string | null;
  diagrams: Record<string, DiagramData>;
  setDiagramId: (id: string) => void;
  createDiagram: (name: string) => string;
  renameDiagram: (id: string, name: string) => void;
  duplicateDiagram: (id: string) => string | null;
  deleteDiagram: (id: string) => void;
  importDiagram: (id: string, data: DiagramData) => void;
  // Cloud-sync metadata actions (release-1-0's Phase 3) — patch the
  // diagrams[id] entry's cloud fields without touching CanvasFields.
  setDiagramCloudLink: (id: string, cloudId: string, lastSyncedAt: number) => void;
  clearDiagramCloudLink: (id: string) => void;
  setHasUnsentEdits: (id: string, value: boolean) => void;
  markCloudSynced: (id: string, remoteUpdatedAt: number) => void;
  findLocalIdByCloudId: (cloudId: string) => string | null;
  // Runtime-only (not persisted, see partialize) — mirrors the active
  // diagram's push/pull status for the SavingIndicator. Only one diagram is
  // ever active at a time, same reasoning as savingStatus below.
  cloudSyncStatus: "idle" | "saving" | "synced" | "error";
  setCloudSyncStatus: (status: "idle" | "saving" | "synced" | "error") => void;
  cloudSyncErrorReason: "not-pro" | "network" | "unknown" | "conflict" | "too-large" | null;
  setCloudSyncErrorReason: (reason: "not-pro" | "network" | "unknown" | "conflict" | "too-large" | null) => void;
  background: CanvasBackground;
  tables: Table[];
  selectedTableIds: string[];
  setBackground: (bg: CanvasBackground) => void;
  toggleBackground: () => void;
  snapToGrid: boolean;
  toggleSnapToGrid: () => void;
  isFocusModeEnabled: boolean;
  toggleFocusMode: () => void;
  addTable: () => void;
  updateTable: (id: string, updates: Partial<Table>) => void;
  updateTablePos: (id: string, x: number, y: number) => void;
  moveTables: (moves: { id: string, x: number, y: number }[]) => void;
  deleteTable: (id: string) => void;
  deleteTables: (ids: string[]) => void;
  setSelectedTableIds: (ids: string[]) => void;
  // Field actions
  addField: (tableId: string) => void;
  updateField: (tableId: string, fieldId: string, updates: Partial<Column>) => void;
  deleteField: (tableId: string, fieldId: string) => void;
  relationships: Relationship[];
  selectedRelationshipId: string | null;
  setSelectedRelationshipId: (id: string | null) => void;
  addRelationship: (rel: Partial<Relationship> & Pick<Relationship, "sourceTableId" | "sourceColumnId" | "targetTableId" | "targetColumnId">) => void;
  updateRelationship: (id: string, updates: Partial<Relationship>) => void;
  deleteRelationship: (id: string) => void;
  setTables: (tables: Table[]) => void;
  // Bulk replace — used by the DBML Code tab's apply path when it reconstructs
  // relationships from `Ref:` lines. Gated by codeReadOnly, not readOnly.
  setRelationships: (relationships: Relationship[]) => void;

  // Documentation schema metadata (authored via the DBML code editor)
  enums: CanvasEnum[];
  tableGroups: CanvasTableGroup[];
  project: CanvasProject | null;
  setEnums: (enums: CanvasEnum[]) => void;
  setTableGroups: (groups: CanvasTableGroup[]) => void;
  setProject: (project: CanvasProject | null) => void;

  // Notes
  notes: Note[];
  selectedNoteIds: string[];
  addNote: () => void;
  updateNote: (id: string, updates: Partial<Note>) => void;
  deleteNote: (id: string) => void;
  setSelectedNoteIds: (ids: string[]) => void;
  moveNotes: (moves: { id: string, x: number, y: number }[]) => void;

  // Areas
  areas: Area[];
  selectedAreaIds: string[];
  addArea: () => void;
  updateArea: (id: string, updates: Partial<Area>) => void;
  deleteArea: (id: string) => void;
  /** Replaces every area at once — `arrange by schema` and its undo. */
  setAreas: (areas: Area[]) => void;
  setSelectedAreaIds: (ids: string[]) => void;
  moveAreas: (moves: { id: string, x: number, y: number }[]) => void;
  savingStatus: "idle" | "saving" | "saved";
  setSavingStatus: (status: "idle" | "saving" | "saved") => void;
};

// Effective snapshot for `id`: if it's the currently-active diagram, its live
// top-level fields are the source of truth (the `diagrams` record entry for
// the active id is only written back on a diagram switch or persist write, so
// it can be stale or even absent while that diagram is the one on screen).
function snapshotFor(state: CanvasState, id: string): DiagramData | undefined {
  if (id === state.activeDiagramId) {
    const existing = state.diagrams[id];
    return {
      ...toCanvasFields(state),
      name: existing?.name ?? "Untitled diagram",
      updatedAt: existing?.updatedAt ?? Date.now(),
      storage: existing?.storage ?? "local",
      cloudId: existing?.cloudId ?? null,
      lastSyncedAt: existing?.lastSyncedAt ?? null,
      hasUnsentEdits: existing?.hasUnsentEdits,
    };
  }
  return state.diagrams[id];
}

/**
 * Clearing the *other* selections used to allocate a fresh `[]` each time, so
 * selecting a table handed CanvasStage new `selectedNoteIds` / `selectedAreaIds`
 * arrays and re-rendered the stage for a value that had not changed. `clear`
 * hands back the existing array when it is already empty.
 */
const NO_SELECTION: string[] = [];
const clear = (current: string[]) => (current.length ? NO_SELECTION : current);

export const useCanvasStore = create<CanvasState>()(
  persist(
    (set, get) => ({
      hasHydrated: false,
      setHasHydrated: (v) => set({ hasHydrated: v }),
      readOnly: false,
      setReadOnly: (v) => set({ readOnly: v }),
      codeReadOnly: false,
      setCodeReadOnly: (v) => set({ codeReadOnly: v }),
      tableCap: null,
      setTableCap: (cap) => set({ tableCap: cap }),
      activeDiagramId: null,
      lastOpenedDiagramId: null,
      diagrams: {},
      setDiagramId: (id) => {
        const { activeDiagramId, diagrams } = get();

        // 1. Save current active state to map
        const newDiagrams = { ...diagrams };
        if (activeDiagramId) {
          const prevExisting = newDiagrams[activeDiagramId];
          newDiagrams[activeDiagramId] = {
            ...toCanvasFields(get()),
            name: prevExisting?.name ?? "Untitled diagram",
            updatedAt: Date.now(),
            // Preserve — this snapshots the SAME diagram being switched away
            // from, never reset its cloud link just because it's no longer active.
            storage: prevExisting?.storage ?? "local",
            cloudId: prevExisting?.cloudId ?? null,
            lastSyncedAt: prevExisting?.lastSyncedAt ?? null,
            hasUnsentEdits: prevExisting?.hasUnsentEdits,
          };
        }

        // 2. Load new state from map or create a fresh default. Merge over the
        // default so a brand-new id gets sane values AND an older persisted
        // diagram that predates a field (e.g. enums/tableGroups/project) still
        // hydrates that field instead of leaving it undefined. Also make sure
        // the record actually has an entry for it (previously this only read,
        // never wrote, so a brand-new diagram id never appeared in `diagrams`
        // until you switched away from it once).
        const target = { ...createDefaultDiagram(), ...newDiagrams[id] };
        newDiagrams[id] = target;

        set({
          activeDiagramId: id,
          lastOpenedDiagramId: id,
          diagrams: newDiagrams,
          ...toCanvasFields(target),
          selectedTableIds: [],
          selectedRelationshipId: null,
          selectedNoteIds: [],
          selectedAreaIds: [],
          // Reset so a stale cloud-sync error from a previously-open cloud
          // diagram never bleeds into a freshly-opened one.
          cloudSyncStatus: "idle",
          cloudSyncErrorReason: null,
        });
      },
      createDiagram: (name) => {
        // Plan-agnostic on purpose — the diagram-count cap lives in the
        // callers (they know the plan), so both tiers can create local
        // diagrams up to their own limit. See
        // docs/archive/plans/free-tier-code-only-editing-plan.md §4.
        const newId = crypto.randomUUID();
        const trimmed = name.trim() || "Untitled diagram";
        set((s) => ({
          diagrams: {
            ...s.diagrams,
            [newId]: { ...createDefaultDiagram(), name: trimmed },
          },
        }));
        return newId;
      },
      renameDiagram: (id, name) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set((s) => {
          const existing = snapshotFor(s, id);
          if (!existing) return {};
          return { diagrams: { ...s.diagrams, [id]: { ...existing, name: trimmed } } };
        });
      },
      duplicateDiagram: (id) => {
        const s = get();
        const source = snapshotFor(s, id);
        if (!source) return null;
        const newId = crypto.randomUUID();
        set({
          diagrams: {
            ...s.diagrams,
            [newId]: {
              ...structuredClone(source),
              name: `${source.name} (copy)`,
              updatedAt: Date.now(),
              // Always local-only, even duplicating a cloud-synced source —
              // otherwise two local ids would point at the same Convex doc.
              storage: "local",
              cloudId: null,
              lastSyncedAt: null,
              hasUnsentEdits: false,
            },
          },
        });
        return newId;
      },
      deleteDiagram: (id) => {
        set((s) => {
          const newDiagrams = { ...s.diagrams };
          delete newDiagrams[id];
          const lastOpenedDiagramId =
            s.lastOpenedDiagramId === id ? null : s.lastOpenedDiagramId;
          if (id === s.activeDiagramId) {
            const fresh = createDefaultDiagram();
            return {
              diagrams: newDiagrams,
              lastOpenedDiagramId,
              activeDiagramId: null,
              ...toCanvasFields(fresh),
              selectedTableIds: [],
              selectedRelationshipId: null,
              selectedNoteIds: [],
              selectedAreaIds: [],
            };
          }
          return { diagrams: newDiagrams, lastOpenedDiagramId };
        });
      },
      // Neutral write primitive — trusts `data` as given. Untrusted external
      // data (JSON import, share-link decode) is forced local-only upstream,
      // at the one shared parseDiagramEnvelope boundary (lib/diagram-envelope.ts),
      // not here — this also lets cloud-sync call sites (reconciliation,
      // cross-device bootstrap) legitimately pass storage:"cloud"/cloudId
      // through this same action.
      importDiagram: (id, data) => {
        set((s) => {
          const diagrams = {
            ...s.diagrams,
            [id]: {
              ...data,
              name: data.name?.trim() || "Imported diagram",
              updatedAt: Date.now(),
            },
          };
          if (id !== s.activeDiagramId) return { diagrams };
          // The open diagram lives in the top-level fields. Updating only its
          // `diagrams` entry would leave the old content on screen, and the
          // next save would write that back over what was just imported.
          const next = { ...createDefaultDiagram(), ...data };
          const keep = (ids: string[], items: { id: string }[]) => {
            const kept = ids.filter((x) => items.some((item) => item.id === x));
            return kept.length === ids.length ? ids : kept;
          };
          return {
            diagrams,
            ...toCanvasFields(next),
            selectedTableIds: keep(s.selectedTableIds, next.tables),
            selectedNoteIds: keep(s.selectedNoteIds, next.notes),
            selectedAreaIds: keep(s.selectedAreaIds, next.areas),
            selectedRelationshipId: next.relationships.some((r) => r.id === s.selectedRelationshipId)
              ? s.selectedRelationshipId
              : null,
          };
        });
      },
      setDiagramCloudLink: (id, cloudId, lastSyncedAt) => {
        set((s) => {
          const existing = s.diagrams[id];
          if (!existing) return {};
          return {
            diagrams: {
              ...s.diagrams,
              [id]: { ...existing, storage: "cloud", cloudId, lastSyncedAt, hasUnsentEdits: false },
            },
          };
        });
      },
      clearDiagramCloudLink: (id) => {
        set((s) => {
          const existing = s.diagrams[id];
          if (!existing) return {};
          return {
            diagrams: {
              ...s.diagrams,
              [id]: { ...existing, storage: "local", cloudId: null, lastSyncedAt: null, hasUnsentEdits: false },
            },
          };
        });
      },
      setHasUnsentEdits: (id, value) => {
        set((s) => {
          const existing = s.diagrams[id];
          if (!existing || existing.hasUnsentEdits === value) return {};
          return { diagrams: { ...s.diagrams, [id]: { ...existing, hasUnsentEdits: value } } };
        });
      },
      markCloudSynced: (id, remoteUpdatedAt) => {
        set((s) => {
          const existing = s.diagrams[id];
          if (!existing) return {};
          return {
            diagrams: { ...s.diagrams, [id]: { ...existing, lastSyncedAt: remoteUpdatedAt } },
          };
        });
      },
      findLocalIdByCloudId: (cloudId) => {
        const { diagrams } = get();
        for (const [id, diagram] of Object.entries(diagrams)) {
          if (diagram.cloudId === cloudId) return id;
        }
        return null;
      },
      background: "dots",
      tables: [],
      selectedTableIds: [],
      selectedRelationshipId: null,
      setBackground: (bg) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set({ background: bg });
      },
      toggleBackground: () => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({ background: s.background === "grid" ? "dots" : "grid" }));
      },
      snapToGrid: false,
      toggleSnapToGrid: () => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({ snapToGrid: !s.snapToGrid }));
      },
      isFocusModeEnabled: true,
      toggleFocusMode: () => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({ isFocusModeEnabled: !s.isFocusModeEnabled }));
      },
      setSelectedTableIds: (ids) => {
        set((s) => ({
          selectedTableIds: ids,
          selectedRelationshipId: null,
          selectedNoteIds: clear(s.selectedNoteIds),
          selectedAreaIds: clear(s.selectedAreaIds),
        }));
      },
      setSelectedRelationshipId: (id) =>
        set((s) => ({
          selectedRelationshipId: id,
          selectedTableIds: clear(s.selectedTableIds),
          selectedNoteIds: clear(s.selectedNoteIds),
          selectedAreaIds: clear(s.selectedAreaIds),
        })),
      addTable: () => {
        const { readOnly, tableCap, tables } = get();
        if (readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        if (tableCap != null && tables.length >= tableCap) {
          useUpgradeToastStore.getState().trigger("table-cap");
          return;
        }
        set((s) => {
          const { viewport, camera } = useEditorStore.getState();

          const viewCenterX = viewport.w / 2;
          const viewCenterY = viewport.h / 2;

          // Convert screen center to world coordinates
          const worldX = (viewCenterX - camera.x) / camera.zoom;
          const worldY = (viewCenterY - camera.y) / camera.zoom;

          const newId = crypto.randomUUID();
          const newTable: Table = {
            id: newId,
            name: "users",
            // Center the 220px wide table (approx)
            x: worldX - 110,
            y: worldY - 100,
            color: TABLE_COLORS[Math.floor(Math.random() * TABLE_COLORS.length)],
            isLocked: false,
            columns: [
              {
                id: crypto.randomUUID(),
                name: "id",
                type: "INT",
                isPrimaryKey: true,
                isNotNull: true,
                isUnique: true,
                isAutoIncrement: true,
              },
              {
                id: crypto.randomUUID(),
                name: "created_at",
                type: "TIMESTAMP",
                isPrimaryKey: false,
                isNotNull: true,
                isUnique: false,
                isAutoIncrement: false,
              },
              {
                id: crypto.randomUUID(),
                name: "email",
                type: "VARCHAR",
                isPrimaryKey: false,
                isNotNull: false,
                isUnique: false,
                isAutoIncrement: false,
              }
            ],
          };
          return {
            tables: [...s.tables, newTable],
            selectedTableIds: [newId]
          };
        });
      },
      updateTable: (id, updates) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.map((t) => (t.id === id ? { ...t, ...updates } : t)),
        }));
      },
      updateTablePos: (id, x, y) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.map((t) => (t.id === id ? { ...t, x, y } : t)),
        }));
      },
      moveTables: (moves) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const map = new Map(moves.map(m => [m.id, m]));
          return {
            tables: s.tables.map(t => {
              const move = map.get(t.id);
              if (move) return { ...t, x: move.x, y: move.y };
              return t;
            })
          };
        });
      },
      deleteTable: (id) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.filter((t) => t.id !== id),
          selectedTableIds: s.selectedTableIds.filter(tid => tid !== id),
        }));
      },
      deleteTables: (ids) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.filter(t => !ids.includes(t.id)),
          selectedTableIds: s.selectedTableIds.filter(tid => !ids.includes(tid)),
        }));
      },
      addField: (tableId) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.map((t) =>
            t.id === tableId
              ? {
                ...t,
                columns: [
                  ...t.columns,
                  {
                    id: crypto.randomUUID(),
                    name: "new_field",
                    type: "VARCHAR",
                    isPrimaryKey: false,
                    isNotNull: false,
                    isUnique: false,
                    isAutoIncrement: false,
                  },
                ],
              }
              : t
          ),
        }));
      },
      updateField: (tableId, fieldId, updates) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.map((t) =>
            t.id === tableId
              ? {
                ...t,
                columns: t.columns.map((c) =>
                  c.id === fieldId ? { ...c, ...updates } : c
                ),
              }
              : t
          ),
        }));
      },
      deleteField: (tableId, fieldId) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          tables: s.tables.map((t) =>
            t.id === tableId
              ? {
                ...t,
                columns: t.columns.filter((c) => c.id !== fieldId),
              }
              : t
          ),
        }));
      },
      relationships: [],
      addRelationship: (rel) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const column = (tableId: string, columnId: string) =>
            s.tables.find((t) => t.id === tableId)?.columns.find((c) => c.id === columnId);
          const newRel: Relationship = {
            id: crypto.randomUUID(),
            name: "",
            // A line can be dragged from either end; the primary key tells
            // which one is referenced.
            cardinality: inferCardinality(
              column(rel.sourceTableId, rel.sourceColumnId),
              column(rel.targetTableId, rel.targetColumnId)
            ),
            onUpdate: "No action",
            onDelete: "No action",
            ...rel,
          };
          return {
            relationships: [...s.relationships, newRel],
            selectedRelationshipId: newRel.id,
            selectedTableIds: []
          };
        });
      },
      updateRelationship: (id, updates) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          relationships: s.relationships.map((r) =>
            r.id === id ? { ...r, ...updates } : r
          ),
        }));
      },
      deleteRelationship: (id) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          relationships: s.relationships.filter((r) => r.id !== id),
          selectedRelationshipId: s.selectedRelationshipId === id ? null : s.selectedRelationshipId,
        }));
      },
      setTables: (tables) => {
        if (get().codeReadOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set({ tables });
      },
      setRelationships: (relationships) => {
        if (get().codeReadOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set({ relationships });
      },

      // Documentation schema metadata
      enums: [],
      tableGroups: [],
      project: null,
      setEnums: (enums) => {
        if (get().codeReadOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set({ enums });
      },
      setTableGroups: (tableGroups) => {
        if (get().codeReadOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set({ tableGroups });
      },
      setProject: (project) => {
        if (get().codeReadOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set({ project });
      },

      // Notes Actions
      notes: [],
      selectedNoteIds: [],
      addNote: () => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const { viewport, camera } = useEditorStore.getState();
          const viewCenterX = viewport.w / 2;
          const viewCenterY = viewport.h / 2;
          const worldX = (viewCenterX - camera.x) / camera.zoom;
          const worldY = (viewCenterY - camera.y) / camera.zoom;

          const newId = crypto.randomUUID();
          const newNote: Note = {
            id: newId,
            x: worldX - 100, // Center 200px wide note
            y: worldY - 75,
            width: 200,
            height: 150,
            title: "Untitled Note",
            content: "",
            color: "#e11d48", // Default color (Red-ish)
            isLocked: false,
          };

          return {
            notes: [...s.notes, newNote],
            selectedNoteIds: [newId],
            selectedTableIds: [],
            selectedRelationshipId: null,
          };
        });
      },
      updateNote: (id, updates) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          notes: s.notes.map((n) => (n.id === id ? { ...n, ...updates } : n)),
        }));
      },
      deleteNote: (id) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          notes: s.notes.filter((n) => n.id !== id),
          selectedNoteIds: s.selectedNoteIds.filter((nid) => nid !== id),
        }));
      },
      setSelectedNoteIds: (ids) =>
        set((s) => ({
          selectedNoteIds: ids,
          selectedTableIds: clear(s.selectedTableIds),
          selectedRelationshipId: null,
          selectedAreaIds: clear(s.selectedAreaIds),
        })),
      moveNotes: (moves) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const map = new Map(moves.map((m) => [m.id, m]));
          return {
            notes: s.notes.map((n) => {
              const move = map.get(n.id);
              if (move) return { ...n, x: move.x, y: move.y };
              return n;
            }),
          };
        });
      },

      // Areas Actions
      areas: [],
      selectedAreaIds: [],
      addArea: () => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const { viewport, camera } = useEditorStore.getState();
          const viewCenterX = viewport.w / 2;
          const viewCenterY = viewport.h / 2;
          const worldX = (viewCenterX - camera.x) / camera.zoom;
          const worldY = (viewCenterY - camera.y) / camera.zoom;

          const newId = crypto.randomUUID();
          const newArea: Area = {
            id: newId,
            x: worldX - 250,
            y: worldY - 200,
            width: 500,
            height: 400,
            title: "New Area",
            color: "#94a3b8", // slate-400
            isLocked: false,
            zIndex: 0,
          };

          return {
            areas: [...s.areas, newArea],
            selectedAreaIds: [newId],
            selectedTableIds: [],
            selectedRelationshipId: null,
            selectedNoteIds: [],
          };
        });
      },
      updateArea: (id, updates) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          areas: s.areas.map((a) => (a.id === id ? { ...a, ...updates } : a)),
        }));
      },
      deleteArea: (id) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => ({
          areas: s.areas.filter((a) => a.id !== id),
          selectedAreaIds: s.selectedAreaIds.filter((aid) => aid !== id),
        }));
      },
      setAreas: (areas) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const ids = new Set(areas.map((a) => a.id));
          return { areas, selectedAreaIds: s.selectedAreaIds.filter((id) => ids.has(id)) };
        });
      },
      setSelectedAreaIds: (ids) =>
        set((s) => ({
          selectedAreaIds: ids,
          selectedTableIds: clear(s.selectedTableIds),
          selectedRelationshipId: null,
          selectedNoteIds: clear(s.selectedNoteIds),
        })),
      moveAreas: (moves) => {
        if (get().readOnly) {
          useUpgradeToastStore.getState().trigger();
          return;
        }
        set((s) => {
          const map = new Map(moves.map((m) => [m.id, m]));
          return {
            areas: s.areas.map((a) => {
              const move = map.get(a.id);
              if (move) return { ...a, x: move.x, y: move.y };
              return a;
            }),
          };
        });
      },
      savingStatus: "idle",
      setSavingStatus: (status) => set({ savingStatus: status }),
      cloudSyncStatus: "idle",
      setCloudSyncStatus: (status) => set({ cloudSyncStatus: status }),
      cloudSyncErrorReason: null,
      setCloudSyncErrorReason: (reason) => set({ cloudSyncErrorReason: reason }),
    }),
    {
      name: "canvas-storage",
      // Debounced: note/area resize updates the store per pointermove;
      // serializing every diagram to IndexedDB each time causes jank.
      // onWriteComplete fires after a real flush lands, driving the honest
      // "Saved locally" indicator instead of a fake timer.
      storage: createDebouncedStorage(500, (name) => {
        if (name === "canvas-storage") {
          useCanvasStore.getState().setSavingStatus("saved");
        }
      }),
      onRehydrateStorage: () => (_state, error) => {
        if (error) console.error("Failed to rehydrate canvas-storage:", error);
        useCanvasStore.setState({ hasHydrated: true });
      },
      partialize: (state) => {
        const { activeDiagramId, lastOpenedDiagramId, diagrams } = state;
        const newDiagrams = { ...diagrams };
        if (activeDiagramId) {
          const existing = diagrams[activeDiagramId];
          newDiagrams[activeDiagramId] = {
            ...toCanvasFields(state),
            name: existing?.name ?? "Untitled diagram",
            updatedAt: Date.now(),
            // Preserve — this runs on every debounced write; losing the
            // cloud link here would silently sever it on the very next autosave.
            storage: existing?.storage ?? "local",
            cloudId: existing?.cloudId ?? null,
            lastSyncedAt: existing?.lastSyncedAt ?? null,
            hasUnsentEdits: existing?.hasUnsentEdits,
          };
        }
        // savingStatus/hasHydrated/readOnly/codeReadOnly/cloudSyncStatus/
        // cloudSyncErrorReason are intentionally NOT here — runtime-only.
        return { diagrams: newDiagrams, lastOpenedDiagramId };
      },
    }
  )
);

/** The current content of any diagram, including unsaved canvas state. */
export function getDiagramSnapshot(id: string): DiagramData | undefined {
  return snapshotFor(useCanvasStore.getState(), id);
}
