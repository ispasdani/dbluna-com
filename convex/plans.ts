import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
// Shared with the client-side enforcement + marketing copy so the seeded
// Free-plan metadata can't drift from what's actually enforced (gap #3).
import { FREE_MAX_TABLES_PER_DIAGRAM, FREE_MAX_DIAGRAMS } from "../lib/plan-limits";

/**
 * Resolves a stored `planId` back to its row. Used by the billing webhook to
 * learn which plan a user is currently on before deciding whether an incoming
 * event should overwrite it.
 */
export const getByIdInternal = internalQuery({
  args: { planId: v.id("plans") },
  handler: async (ctx, { planId }) => {
    return await ctx.db.get(planId);
  },
});

export const getBySlug = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    return await ctx.db
      .query("plans")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
  },
});

/**
 * Idempotent upsert of the FREE/PRO plan rows. Run manually once via
 * `npx convex run plans:seed` — not wired to any trigger. Slugs must match
 * the slugs configured for the corresponding Plans in the Clerk dashboard.
 */
export const seed = internalMutation({
  args: {},
  handler: async (ctx) => {
    const defs = [
      {
        slug: "free",
        name: "FREE",
        features: {
          diagramLimit: FREE_MAX_DIAGRAMS,
          tablesPerDiagram: FREE_MAX_TABLES_PER_DIAGRAM,
          collaborators: 0,
          // Descriptive only; access is decided by guards.ts and the routes
          // (docs/plans/byok-and-free-tier-plan.md).
          cloudSync: false,
          docs: true,
          serverImports: false,
          aiCredits: false,
          aiOwnKey: true,
        },
      },
      {
        slug: "pro",
        name: "PRO",
        features: {
          diagramLimit: null,
          tablesPerDiagram: null,
          collaborators: 5,
          cloudSync: true,
          docs: true,
          serverImports: true,
          aiCredits: true,
          aiOwnKey: true,
        },
      },
      {
        slug: "enterprise",
        name: "ENTERPRISE",
        features: {
          diagramLimit: null,
          tablesPerDiagram: null,
          collaborators: null,
          cloudSync: true,
          docs: true,
          serverImports: true,
          aiCredits: true,
          aiOwnKey: true,
        },
      },
    ];

    for (const def of defs) {
      const existing = await ctx.db
        .query("plans")
        .withIndex("by_slug", (q) => q.eq("slug", def.slug))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          name: def.name,
          features: def.features,
        });
      } else {
        await ctx.db.insert("plans", {
          slug: def.slug,
          name: def.name,
          features: def.features,
          createdAt: Date.now(),
        });
      }
    }
  },
});
