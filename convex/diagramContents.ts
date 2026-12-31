import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { encodeDiagramContent, MAX_CONTENT_BYTES } from "../lib/diagram-content";

// A diagram's contents live in their own row, so permission checks, lists and
// version history never load them. Each row belongs to exactly one diagram or
// one version; a snapshot hands the diagram's row over instead of copying it.

type Holder = Doc<"diagrams"> | Doc<"diagramVersions">;

export async function insertContent(ctx: MutationCtx, diagramId: Id<"diagrams">, data: ArrayBuffer) {
  // The browser checks this first; a hand-made request must not get further.
  if (data.byteLength > MAX_CONTENT_BYTES) throw new ConvexError("TOO_LARGE");
  return await ctx.db.insert("diagramContents", { diagramId, data });
}

export async function replaceContent(
  ctx: MutationCtx,
  contentId: Id<"diagramContents">,
  diagramId: Id<"diagrams">,
  data: ArrayBuffer
) {
  if (data.byteLength > MAX_CONTENT_BYTES) throw new ConvexError("TOO_LARGE");
  await ctx.db.replace(contentId, { diagramId, data });
}

export async function readContent(ctx: QueryCtx | MutationCtx, holder: Holder): Promise<ArrayBuffer> {
  if (!holder.contentId) return encodeLegacy(holder);
  const row = await ctx.db.get(holder.contentId);
  if (!row) throw new Error(`Content row missing for ${holder._id}`);
  return row.data;
}

// ── Diagrams saved before 31 Dec 2026 ────────────────────────────────────────
// Their contents are plain fields on the row itself. They convert when next
// saved, or all at once with `npx convex run diagramContents:convertLegacy`.
// Once no deployment has any, delete this section and the legacy schema fields.

function encodeLegacy(holder: Holder): ArrayBuffer {
  return encodeDiagramContent({
    tables: holder.tables ?? [],
    relationships: holder.relationships ?? [],
    areas: holder.areas ?? [],
    notes: holder.notes ?? [],
    enums: holder.enums ?? [],
    tableGroups: holder.tableGroups ?? [],
    project: holder.project ?? null,
  });
}

export const NO_LEGACY_FIELDS = {
  tables: undefined,
  relationships: undefined,
  areas: undefined,
  notes: undefined,
  enums: undefined,
  tableGroups: undefined,
  project: undefined,
};

/** Converts one row per run and schedules itself until none are left. */
export const convertLegacy = internalMutation({
  args: {
    table: v.optional(v.union(v.literal("diagrams"), v.literal("diagramVersions"))),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { table = "diagrams", cursor = null }) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query(table)
      .paginate({ cursor, numItems: 1 });

    for (const row of page as Holder[]) {
      if (row.contentId) continue;
      const diagramId = "diagramId" in row ? row.diagramId : row._id;
      const contentId = await insertContent(ctx, diagramId, encodeLegacy(row));
      await ctx.db.patch(row._id, { contentId, ...NO_LEGACY_FIELDS });
    }

    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.diagramContents.convertLegacy, { table, cursor: continueCursor });
    } else if (table === "diagrams") {
      await ctx.scheduler.runAfter(0, internal.diagramContents.convertLegacy, { table: "diagramVersions" });
    }
    return { table, isDone };
  },
});
