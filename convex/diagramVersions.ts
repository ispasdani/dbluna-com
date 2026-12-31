import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { insertContent, NO_LEGACY_FIELDS, readContent } from "./diagramContents";
import { getProDiagramViewer, requireProDiagramEditor } from "./guards";

// docs/archive/release-1-0/version-history-plan.md — decisions: 30 min auto-snapshot gap
// (resets on any save, auto or manual), 20-version cap on auto snapshots
// only (manual/promotion snapshots are never pruned).
const AUTO_SNAPSHOT_GAP_MS = 30 * 60 * 1000;
const MAX_AUTO_VERSIONS = 20;

// Plain functions, not Convex mutations — called from inside diagrams.ts's
// own mutation handlers so snapshotting stays in the same transaction as the
// update/create/restore it's attached to. Exported for that reuse.

/** Records a version that owns the content row it is given. */
export async function insertVersion(
  ctx: MutationCtx,
  version: Pick<Doc<"diagramVersions">, "diagramId" | "name" | "camera" | "createdBy" | "kind" | "label"> & {
    contentId: Id<"diagramContents">;
  }
) {
  await ctx.db.insert("diagramVersions", { ...version, createdAt: Date.now() });
}

/**
 * Keeps the diagram's current state as an auto version, handing over its
 * content row: the caller must give the diagram a new one.
 */
async function snapshotCurrent(ctx: MutationCtx, diagram: Doc<"diagrams">, createdBy: Id<"users">) {
  await insertVersion(ctx, {
    diagramId: diagram._id,
    name: diagram.name,
    camera: diagram.camera,
    contentId: diagram.contentId ?? (await insertContent(ctx, diagram._id, await readContent(ctx, diagram))),
    createdBy,
    kind: "auto",
  });
  await pruneOldAutoVersions(ctx, diagram._id);
}

async function pruneOldAutoVersions(ctx: MutationCtx, diagramId: Id<"diagrams">) {
  const autoVersions = await ctx.db
    .query("diagramVersions")
    .withIndex("by_diagram_and_kind", (q) => q.eq("diagramId", diagramId).eq("kind", "auto"))
    .order("desc")
    .collect();

  for (const version of autoVersions.slice(MAX_AUTO_VERSIONS)) {
    if (version.contentId) await ctx.db.delete(version.contentId);
    await ctx.db.delete(version._id);
  }
}

// Called before diagrams.update writes, with the pre-write doc — snapshots the
// state about to be overwritten, but only on the first push after a gap
// (checked against the newest version row of ANY kind, so a manual save resets
// this clock too, not just another auto one). True if it took a snapshot.
export async function maybeAutoSnapshot(
  ctx: MutationCtx,
  diagram: Doc<"diagrams">,
  createdBy: Id<"users">
): Promise<boolean> {
  const newest = await ctx.db
    .query("diagramVersions")
    .withIndex("by_diagram_and_created", (q) => q.eq("diagramId", diagram._id))
    .order("desc")
    .first();

  if (newest && Date.now() - newest.createdAt < AUTO_SNAPSHOT_GAP_MS) return false;

  await snapshotCurrent(ctx, diagram, createdBy);
  return true;
}

export const list = query({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    // Non-throwing: consumed reactively via useQuery in HistoryDialog, so a
    // Free collaborator or lapsed-Pro owner receives a structured denial
    // rather than an uncaught render error.
    const access = await getProDiagramViewer(ctx, args.diagramId);
    if (!access.ok) {
      return {
        allowed: false as const,
        reason: access.reason,
        versions: [],
      };
    }

    const versions = await ctx.db
      .query("diagramVersions")
      .withIndex("by_diagram_and_created", (q) => q.eq("diagramId", args.diagramId))
      .order("desc")
      .collect();

    const creatorIds = Array.from(new Set(versions.map((ver) => ver.createdBy)));
    const creators = await Promise.all(creatorIds.map((id) => ctx.db.get(id)));
    const nameById = new Map(
      creators
        .filter((c): c is NonNullable<typeof c> => c !== null)
        .map((c) => [c._id, [c.firstName, c.lastName].filter(Boolean).join(" ")])
    );

    return {
      allowed: true as const,
      versions: versions.map((ver) => ({
        _id: ver._id,
        createdAt: ver.createdAt,
        kind: ver.kind,
        label: ver.label,
        createdByName: nameById.get(ver.createdBy) ?? "Someone",
      })),
    };
  },
});

// Any editor can restore (docs/archive/release-1-0/version-history-plan.md decisions) —
// restoring can't destroy any existing version row (see below), so it's no
// more dangerous than a normal edit and needs no stricter guard than one.
export const restore = mutation({
  args: { diagramId: v.id("diagrams"), versionId: v.id("diagramVersions") },
  handler: async (ctx, args) => {
    const { user, diagram } = await requireProDiagramEditor(ctx, args.diagramId);

    const version = await ctx.db.get(args.versionId);
    if (!version || version.diagramId !== args.diagramId) {
      throw new ConvexError("Version not found.");
    }

    // Non-destructive: snapshot current state before overwriting it, so
    // restoring is itself always reversible. This never deletes the version
    // being restored to, or anything in between — the only deletion in this
    // whole feature is pruneOldAutoVersions trimming the single oldest auto
    // row past the cap, unrelated to which version was just restored.
    // Read first: pruning may delete the very version being restored.
    const content = await readContent(ctx, version);
    await snapshotCurrent(ctx, diagram, user._id);

    const now = Date.now();
    await ctx.db.patch(args.diagramId, {
      name: version.name,
      camera: version.camera,
      contentId: await insertContent(ctx, args.diagramId, content),
      updatedAt: now,
      ...NO_LEGACY_FIELDS,
    });

    return { updatedAt: now };
  },
});
