import { getConvexSize, type GenericId, type Value } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id, TableNames } from "./_generated/dataModel";

// Erasing a diagram and everything stored under it. That can exceed what one
// transaction may read, so callers work through it in runs with a budget each.

// Convex allows 16 MiB read per run; deleting a row reads it again.
const BATCH_BYTES = 4 * 1024 * 1024;
const BATCH_ROWS = 1000;

export interface DeletionBudget {
  bytes: number;
  rows: number;
}

export const newDeletionBudget = (): DeletionBudget => ({ bytes: BATCH_BYTES, rows: BATCH_ROWS });

/** Deletes rows until done (true) or the budget is spent (false). */
async function drain(
  ctx: MutationCtx,
  budget: DeletionBudget,
  rows: AsyncIterable<{ _id: GenericId<TableNames> }>
): Promise<boolean> {
  for await (const row of rows) {
    await ctx.db.delete(row._id);
    budget.bytes -= getConvexSize(row as unknown as Value);
    budget.rows -= 1;
    if (budget.bytes <= 0 || budget.rows <= 0) return false;
  }
  return true;
}

/**
 * Erases a diagram. False means the budget ran out: call again in a new run.
 * The diagram row goes last, so the next run can still find what is left.
 */
export async function eraseDiagram(
  ctx: MutationCtx,
  budget: DeletionBudget,
  diagramId: Id<"diagrams">
): Promise<boolean> {
  return (
    (await drain(ctx, budget, ctx.db.query("diagramMembers").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
    (await drain(ctx, budget, ctx.db.query("diagramInvites").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
    (await drain(ctx, budget, ctx.db.query("diagramPresence").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
    (await drain(ctx, budget, ctx.db.query("diagramVersions").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
    (await drain(ctx, budget, ctx.db.query("diagramContents").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
    (await drain(ctx, budget, ctx.db.query("aiChatMessages").withIndex("by_diagram", (q) => q.eq("diagramId", diagramId)))) &&
    (await drain(ctx, budget, ctx.db.query("diagrams").withIndex("by_id", (q) => q.eq("_id", diagramId))))
  );
}

/** Hides a diagram at once and erases it, with its history and chat, right after. */
export async function deleteDiagramForGood(ctx: MutationCtx, diagramId: Id<"diagrams">) {
  await ctx.db.patch(diagramId, { isDeleted: true });
  await ctx.scheduler.runAfter(0, internal.diagramDeletion.eraseDeleted, {});
}

/**
 * Erases every diagram marked deleted, scheduling itself until none are left.
 * Also a daily cron, which picks up any run that failed and the diagrams
 * deleted back when deleting only hid them.
 */
export const eraseDeleted = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const budget = newDeletionBudget();
    const deleted = ctx.db.query("diagrams").withIndex("by_deleted", (q) => q.eq("isDeleted", true));
    for await (const { _id } of deleted) {
      if (!(await eraseDiagram(ctx, budget, _id))) {
        await ctx.scheduler.runAfter(0, internal.diagramDeletion.eraseDeleted, {});
        return;
      }
    }
  },
});
