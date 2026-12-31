import { ConvexError } from "convex/values";
import { convex } from "@/lib/convex-client";
import { api } from "@/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { decodeDiagramContent, DiagramTooLargeError, encodeDiagramContent } from "@/lib/diagram-content";
import type { DiagramData } from "@/store/useCanvasStore";
import type { Camera } from "@/store/useEditorStore";

// The Convex-facing half of the local/cloud persistence seam. Local
// persistence is already handled by the existing Zustand `persist` +
// debounced-storage.ts — this file only covers the cloud side.

export type CloudDiagramPayload = Pick<
  DiagramData,
  "name" | "tables" | "notes" | "areas" | "relationships" | "enums" | "tableGroups" | "project"
> & { camera: Camera };

export type CloudFailureReason = "not-pro" | "unauthorized" | "network" | "unknown" | "conflict" | "too-large";

export type CloudPullResult =
  | {
      ok: true;
      data: Omit<DiagramData, "storage" | "cloudId" | "lastSyncedAt">;
      camera: Camera;
      remoteUpdatedAt: number;
    }
  | { ok: false; reason: "not-found" | CloudFailureReason };

export type CloudPushResult =
  | { ok: true; remoteUpdatedAt: number }
  | { ok: false; reason: CloudFailureReason };

export type CloudCreateResult =
  | { ok: true; cloudId: string; remoteUpdatedAt: number }
  | { ok: false; reason: CloudFailureReason };

// Classifies a thrown ConvexError by message content (matches the exact
// strings guards.ts throws) so the UI can tell "your Pro lapsed" apart from
// "Convex is unreachable" without re-implementing guard logic client-side.
// Non-ConvexError throws (network failures, or a plain Error like
// AuthRequired — Convex redacts non-ConvexError messages before they reach
// the client) fall back to a network/unknown guess.
function classifyError(err: unknown): CloudFailureReason {
  if (err instanceof DiagramTooLargeError) return "too-large";
  if (err instanceof ConvexError) {
    const message = typeof err.data === "string" ? err.data : String(err.message ?? "");
    if (message === "CONFLICT") return "conflict";
    if (message === "TOO_LARGE") return "too-large";
    if (message.includes("Upgrade to Pro")) return "not-pro";
    if (message.includes("access") || message.includes("Sign in") || message.includes("not found")) {
      return "unauthorized";
    }
    return "unknown";
  }
  if (err instanceof Error && /network|fetch|timeout|offline/i.test(err.message)) return "network";
  return "unknown";
}

function toCloudId(id: string): Id<"diagrams"> {
  return id as Id<"diagrams">;
}

// Shared by pullCloudDiagram (one-shot) and use-cloud-reconciliation's live
// useQuery subscription (Phase B §2) so the Convex-doc → DiagramData mapping
// only lives in one place.
// Throws if the content can't be read, e.g. a newer version of the app wrote it.
export function mapCloudDoc(
  doc: NonNullable<FunctionReturnType<typeof api.diagrams.get>>
): { data: Omit<DiagramData, "storage" | "cloudId" | "lastSyncedAt">; camera: Camera; remoteUpdatedAt: number } {
  return {
    data: {
      name: doc.name,
      updatedAt: doc.updatedAt,
      ...decodeDiagramContent(doc.content),
      // Convex never stores these — they're local view prefs, not document
      // data. Placeholders only to satisfy DiagramData's shape; callers MUST
      // override these three with the diagram's existing local values before
      // writing this back in, never with what's returned here.
      background: "dots",
      snapToGrid: false,
      isFocusModeEnabled: true,
    },
    camera: doc.camera,
    remoteUpdatedAt: doc.updatedAt,
  };
}

/** What diagrams.create and update take. Throws DiagramTooLargeError. */
export function toCloudArgs(payload: CloudDiagramPayload) {
  return { name: payload.name, camera: payload.camera, content: encodeDiagramContent(payload) };
}

export async function pullCloudDiagram(cloudId: string): Promise<CloudPullResult> {
  try {
    const doc = await convex.query(api.diagrams.get, { diagramId: toCloudId(cloudId) });
    if (!doc) return { ok: false, reason: "not-found" };
    return { ok: true, ...mapCloudDoc(doc) };
  } catch (err) {
    return { ok: false, reason: classifyError(err) };
  }
}

export async function pushCloudDiagram(
  cloudId: string,
  payload: CloudDiagramPayload,
  expectedUpdatedAt: number
): Promise<CloudPushResult> {
  try {
    const result = await convex.mutation(api.diagrams.update, {
      diagramId: toCloudId(cloudId),
      ...toCloudArgs(payload),
      expectedUpdatedAt,
    });
    return { ok: true, remoteUpdatedAt: result.updatedAt };
  } catch (err) {
    return { ok: false, reason: classifyError(err) };
  }
}

export async function createCloudDiagram(payload: CloudDiagramPayload): Promise<CloudCreateResult> {
  try {
    const result = await convex.mutation(api.diagrams.create, toCloudArgs(payload));
    return { ok: true, cloudId: result.diagramId, remoteUpdatedAt: result.updatedAt };
  } catch (err) {
    return { ok: false, reason: classifyError(err) };
  }
}

export async function softDeleteCloudDiagram(
  cloudId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await convex.mutation(api.diagrams.deleteDiagram, { diagramId: toCloudId(cloudId) });
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof ConvexError && typeof err.data === "string"
        ? err.data
        : "Couldn't delete this diagram from the cloud — please try again.";
    return { ok: false, message };
  }
}

export async function disconnectCloudDiagram(
  cloudId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await convex.mutation(api.diagrams.disconnectFromCloud, { diagramId: toCloudId(cloudId) });
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof ConvexError && typeof err.data === "string"
        ? err.data
        : "Couldn't disconnect this diagram from the cloud — please try again.";
    return { ok: false, message };
  }
}

export async function leaveCloudDiagram(
  cloudId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await convex.mutation(api.diagramMembers.leaveDiagram, { diagramId: toCloudId(cloudId) });
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof ConvexError && typeof err.data === "string"
        ? err.data
        : "Couldn't leave this diagram — please try again.";
    return { ok: false, message };
  }
}

export async function listCloudDiagrams(): Promise<Array<{ cloudId: string; name: string; updatedAt: number }>> {
  try {
    const docs = await convex.query(api.diagrams.list, {});
    return docs.map((d) => ({ cloudId: d._id, name: d.name, updatedAt: d.updatedAt }));
  } catch {
    return [];
  }
}
