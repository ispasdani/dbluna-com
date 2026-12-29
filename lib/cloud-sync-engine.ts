import { getDiagramSnapshot, useCanvasStore } from "@/store/useCanvasStore";
import { useEditorStore, type Camera } from "@/store/useEditorStore";
import { useUpgradeToastStore } from "@/store/useUpgradeToastStore";
import { useConflictBannerStore } from "@/store/useConflictBannerStore";
import { pushCloudDiagram, type CloudDiagramPayload, type mapCloudDoc } from "@/lib/diagram-persistence";

// The rules that decide when local edits go up and when remote edits come down.
// Kept out of the React hooks so both directions share one answer to "does this
// diagram hold edits the cloud doesn't have?" — a remote copy replaces the live
// canvas, so getting that wrong loses someone's work. Rules:
//   1. A remote copy never replaces unsaved local edits. It is held, and either
//      merges once they are saved or the push is refused as a CONFLICT.
//   2. A diagram counts as saved only when the server accepted its content.

const DEBOUNCE_MS = 1500;

type RemoteDiagram = ReturnType<typeof mapCloudDoc>;

/** What the cloud held at server time `at`, per diagram, as of this session. */
const baselines = new Map<string, { signature: string; at: number }>();
/** Diagrams whose push was refused as stale; only a reload clears it. */
const conflicted = new Set<string>();
/** Remote copies that arrived while they could not be merged. */
const heldRemotes = new Map<string, RemoteDiagram>();
/** Pushes asked for while another one was in flight. */
const queued = new Set<string>();

let enabled = false;
/** The page diagram, once the server has said this user may not edit it. */
let readOnlyId: string | null = null;
let timer: { id: string; handle: ReturnType<typeof setTimeout> } | null = null;
let inFlight: string | null = null;
let draftOpen = false;
/** Throws away the Code tab's open draft. */
let discardDraft: (() => void) | null = null;
// The open diagram's content as last loaded, merged or reported. Anything else
// on the canvas is an edit, whether or not React has reported it yet.
let knownContent: readonly unknown[] | null = null;

/**
 * Whether the diagram's content changed since the cloud last accepted or sent
 * it. Kept on the diagram itself, so edits that never went up (offline, or the
 * tab was closed) still count as unsaved the next time it is opened.
 */
const isUnsaved = (id: string) => Boolean(useCanvasStore.getState().diagrams[id]?.hasUnsentEdits);
const setUnsaved = (id: string, value: boolean) => useCanvasStore.getState().setHasUnsentEdits(id, value);

const isActive = (id: string) => useCanvasStore.getState().activeDiagramId === id;

function liveContent(): readonly unknown[] {
  const s = useCanvasStore.getState();
  const name = s.activeDiagramId ? s.diagrams[s.activeDiagramId]?.name : undefined;
  return [s.tables, s.notes, s.areas, s.relationships, s.enums, s.tableGroups, s.project, name];
}

function cameraFor(id: string): Camera {
  const editor = useEditorStore.getState();
  if (editor.activeDiagramId === id) return editor.camera;
  return editor.cameras[id] ?? { x: 0, y: 0, zoom: 1 };
}

/**
 * What to upload for a diagram. Reads the canvas for the open diagram: its
 * entry in `diagrams` is only written back when switching away, so uploading
 * that entry would send an outdated, possibly empty, copy.
 */
export function buildCloudPayload(id: string): CloudDiagramPayload | null {
  const diagram = getDiagramSnapshot(id);
  if (!diagram) return null;
  const { name, tables, notes, areas, relationships, enums, tableGroups, project } = diagram;
  return { name, tables, notes, areas, relationships, enums, tableGroups, project, camera: cameraFor(id) };
}

const signatureOf = (payload: CloudDiagramPayload) => JSON.stringify(payload);

function currentSignature(id: string): string | null {
  const payload = buildCloudPayload(id);
  return payload && signatureOf(payload);
}

/** JSON with sorted keys and no undefined: Convex doesn't keep key order. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );
}

/** Whether the local copy and `remote` hold the same diagram, camera aside. */
function sameContent(id: string, remote: RemoteDiagram): boolean {
  const local = getDiagramSnapshot(id);
  if (!local) return false;
  const pick = ({ name, tables, notes, areas, relationships, enums, tableGroups, project }: typeof remote.data) =>
    canonical({ name, tables, notes, areas, relationships, enums, tableGroups, project });
  return pick(local) === pick(remote.data);
}

function clearTimer(id?: string) {
  if (!timer || (id !== undefined && timer.id !== id)) return;
  clearTimeout(timer.handle);
  timer = null;
}

export function hasUnsavedCloudEdits(id: string): boolean {
  return isUnsaved(id) || conflicted.has(id) || (draftOpen && isActive(id));
}

// ── Local → cloud ────────────────────────────────────────────────────────────

function arm(id: string) {
  if (!enabled || conflicted.has(id)) return;
  clearTimer();
  useCanvasStore.getState().setCloudSyncStatus("saving");
  timer = {
    id,
    handle: setTimeout(() => {
      timer = null;
      void push(id);
    }, DEBOUNCE_MS),
  };
}

/**
 * The open diagram's content may have changed. Does nothing for a load or merge,
 * or for a change already noted, so it is safe to call at any time.
 */
export function noteContentChange() {
  const id = useCanvasStore.getState().activeDiagramId;
  if (!id || !enabled) return;
  const now = liveContent();
  if (knownContent?.every((ref, i) => ref === now[i])) return;
  knownContent = now;
  setUnsaved(id, true);
  arm(id);
}

/** Pan/zoom is saved too, but is never worth blocking a remote edit for. */
export function noteCameraChange() {
  const id = useCanvasStore.getState().activeDiagramId;
  if (id) arm(id);
}

async function push(id: string): Promise<void> {
  queued.add(id);
  // One at a time: a second push would carry the timestamp from before the
  // first one landed and be refused as a conflict with ourselves.
  if (inFlight) return;
  for (let next = queued.values().next(); !next.done; next = queued.values().next()) {
    queued.delete(next.value);
    await pushOne(next.value);
  }
}

async function pushOne(id: string): Promise<void> {
  if (conflicted.has(id)) return;

  const diagram = getDiagramSnapshot(id);
  const payload = buildCloudPayload(id);
  if (!payload || diagram?.storage !== "cloud" || !diagram.cloudId) {
    setUnsaved(id, false);
    return;
  }

  const signature = signatureOf(payload);
  const baseline = baselines.get(id);
  if (baseline?.signature === signature && baseline.at === diagram.lastSyncedAt) {
    settle(id, signature);
    return;
  }

  inFlight = id;
  const { cloudId } = diagram;
  const result = await pushCloudDiagram(cloudId, payload, diagram.lastSyncedAt ?? 0);
  inFlight = null;

  const store = useCanvasStore.getState();
  // Skip all bookkeeping if the diagram was unlinked or deleted meanwhile.
  if (store.diagrams[id]?.cloudId === cloudId) {
    if (result.ok) {
      baselines.set(id, { signature, at: result.remoteUpdatedAt });
      store.markCloudSynced(id, result.remoteUpdatedAt);
      settle(id, signature);
    } else if (result.reason === "conflict" && !isUnsaved(id) && baselines.has(id)) {
      // Only the camera was unsaved, so the remote copy can simply be taken.
      if (isActive(id)) store.setCloudSyncStatus("idle");
      tryMerge(id);
    } else if (isActive(id)) {
      reportFailure(id, result.reason);
    }
  }
}

/** The cloud holds `signature`; anything newer on the canvas stays unsaved. */
function settle(id: string, signature: string) {
  if (currentSignature(id) === signature) setUnsaved(id, false);
  if (isActive(id) && timer?.id !== id && !queued.has(id)) {
    useCanvasStore.getState().setCloudSyncErrorReason(null);
    useCanvasStore.getState().setCloudSyncStatus(isUnsaved(id) ? "saving" : "synced");
  }
  tryMerge(id);
}

function reportFailure(id: string, reason: "not-pro" | "unauthorized" | "network" | "unknown" | "conflict") {
  const store = useCanvasStore.getState();
  store.setCloudSyncStatus("error");
  store.setCloudSyncErrorReason(reason === "unauthorized" ? "unknown" : reason);

  if (reason === "not-pro") {
    // Pro lapsed mid-session: a lapsed Pro is not a Free user (no Code-tab
    // carve-out), so freeze both surfaces.
    store.setReadOnly(true);
    store.setCodeReadOnly(true);
    useUpgradeToastStore.getState().trigger();
  }
  if (reason === "conflict") {
    // Retrying can only fail again; hand over to the banner.
    conflicted.add(id);
    useConflictBannerStore.getState().trigger();
  }
}

/** Sends a waiting push now: tab hidden, or switching to another diagram. */
export function flushCloudPush() {
  if (!timer) return;
  const { id } = timer;
  clearTimer();
  void push(id);
}

export function retryCloudPush() {
  const id = useCanvasStore.getState().activeDiagramId;
  if (!id || !enabled) return;
  baselines.delete(id); // force it through even if unchanged
  arm(id);
}

/**
 * Whether this user may write to the open cloud diagram right now. `readOnly`
 * means the server refused, as opposed to not having answered yet.
 */
export function setCloudPushEnabled(next: boolean, pageDiagramId: string, readOnly = false) {
  enabled = next;
  readOnlyId = readOnly ? pageDiagramId : null;
  if (readOnly) tryMerge(pageDiagramId);
  const id = useCanvasStore.getState().activeDiagramId;
  if (next) {
    // Edits made while access was still resolving, or that failed to send.
    if (id && id === pageDiagramId && isUnsaved(id)) arm(id);
    return;
  }
  // Moving to another diagram: the old one's edits still have to go up.
  if (timer && timer.id !== pageDiagramId) flushCloudPush();
  clearTimer();
  if (useCanvasStore.getState().cloudSyncStatus === "saving") {
    useCanvasStore.getState().setCloudSyncStatus("idle");
  }
}

/** The canvas now shows `id`. Its load is not an edit. */
export function openCloudDiagram(id: string | null) {
  if (timer && timer.id !== id) flushCloudPush();
  knownContent = liveContent();
  // Its Reload acts on the open diagram, so it can't outlive the one it was for.
  useConflictBannerStore.getState().dismiss();
  if (!id) return;
  conflicted.delete(id);
  if (isUnsaved(id)) arm(id);
  tryMerge(id);
}

/** A local diagram was just uploaded; `uploaded` is exactly what was sent. */
export function noteCloudCreated(id: string, uploaded: CloudDiagramPayload) {
  const signature = signatureOf(uploaded);
  baselines.set(id, { signature, at: getDiagramSnapshot(id)?.lastSyncedAt ?? 0 });
  // Edits made during the upload: sent as soon as pushing is enabled.
  if (currentSignature(id) === signature) setUnsaved(id, false);
  else setUnsaved(id, true);
}

/** Something other than a push (Save version) stored `uploaded` in the cloud. */
export function noteCloudSaved(id: string, uploaded: CloudDiagramPayload, at: number) {
  const signature = signatureOf(uploaded);
  baselines.set(id, { signature, at });
  useCanvasStore.getState().markCloudSynced(id, at);
  settle(id, signature);
}

/** The diagram no longer has a cloud copy. */
export function forgetCloudDiagram(id: string) {
  clearTimer(id);
  setUnsaved(id, false);
  baselines.delete(id);
  conflicted.delete(id);
  heldRemotes.delete(id);
  queued.delete(id);
}

// ── Cloud → local ────────────────────────────────────────────────────────────

/** Offers a remote copy: merged now if that is safe, held otherwise. */
export function offerRemoteDiagram(id: string, remote: RemoteDiagram) {
  heldRemotes.set(id, remote);
  tryMerge(id);
}

/**
 * The Code tab holds a draft that will replace the whole diagram. Merging under
 * it would let that draft silently delete what was merged. `discard` lets the
 * conflict banner's Reload drop the draft for the same reason.
 */
export function setCodeDraftOpen(open: boolean, discard?: () => void) {
  draftOpen = open;
  discardDraft = (open && discard) || null;
  const id = useCanvasStore.getState().activeDiagramId;
  if (!open && id) tryMerge(id);
}

function tryMerge(id: string) {
  const remote = heldRemotes.get(id);
  if (!remote) return;
  const diagram = useCanvasStore.getState().diagrams[id];
  if (!diagram || diagram.storage !== "cloud" || remote.remoteUpdatedAt <= (diagram.lastSyncedAt ?? 0)) {
    heldRemotes.delete(id);
    return;
  }
  // An applied draft gets here before React has reported what it wrote.
  if (isActive(id)) noteContentChange();
  if (inFlight === id) return;
  // The push landed but the tab closed before the answer did.
  if (isUnsaved(id) && !draftOpen && sameContent(id, remote)) {
    applyRemoteDiagram(id, remote);
    return;
  }
  if (hasUnsavedCloudEdits(id)) {
    // These edits can never go up, so no push will report the conflict.
    if (readOnlyId === id && isActive(id)) useConflictBannerStore.getState().trigger();
    return;
  }
  // Synced before unsent edits were recorded: the timestamp is the only evidence.
  if (diagram.hasUnsentEdits === undefined && !baselines.has(id) && remote.remoteUpdatedAt <= diagram.updatedAt) return;
  applyRemoteDiagram(id, remote);
}

/**
 * Replaces the local copy, and the canvas if the diagram is open, with the
 * cloud's. Discards unsaved edits: callers other than the conflict banner's
 * Reload go through offerRemoteDiagram.
 */
export function applyRemoteDiagram(id: string, remote: RemoteDiagram) {
  const store = useCanvasStore.getState();
  const local = getDiagramSnapshot(id);
  if (!local?.cloudId) return;

  clearTimer(id);
  queued.delete(id);
  heldRemotes.delete(id);
  setUnsaved(id, false);
  conflicted.delete(id);
  if (isActive(id)) discardDraft?.();

  store.importDiagram(id, {
    ...remote.data,
    // View preferences are local; the cloud never stores them.
    background: local.background,
    snapToGrid: local.snapToGrid,
    isFocusModeEnabled: local.isFocusModeEnabled,
    storage: "cloud",
    cloudId: local.cloudId,
    lastSyncedAt: remote.remoteUpdatedAt,
    hasUnsentEdits: false,
  });
  if (isActive(id)) {
    // Keep this user's view: a collaborator's edit shouldn't move their canvas.
    knownContent = liveContent();
    store.setCloudSyncErrorReason(null);
    store.setCloudSyncStatus("synced");
  } else {
    useEditorStore.getState().setCameraForDiagram(id, remote.camera);
  }
  const signature = currentSignature(id);
  if (signature) baselines.set(id, { signature, at: remote.remoteUpdatedAt });
}

/** Test-only: module state outlives a test file's store resets. */
export function resetCloudSyncEngine() {
  clearTimer();
  for (const s of [baselines, conflicted, heldRemotes, queued]) s.clear();
  enabled = false;
  readOnlyId = null;
  inFlight = null;
  draftOpen = false;
  discardDraft = null;
  knownContent = null;
}
