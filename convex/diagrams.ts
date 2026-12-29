import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { ConvexError } from "convex/values";
import {
  getDiagramViewer,
  isPro,
  requireSignedInPro,
  requireProDiagramEditor,
} from "./guards";
import { insertVersion, maybeAutoSnapshot } from "./diagramVersions";

const generatePublicId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

export const create = mutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()), // Not in schema but useful to accept (will just ignore if not in schema)
    // Optional initial state (e.g. from a template)
    tables: v.optional(v.array(v.any())), // We use v.any() for strictly passed inputs to avoid massive arg validation duplication, but we assume they match Schema.schema.diagrams.tables
    // Actually, let's use the strict types for args to be safe?
    // It's very verbose to repeat the entire strict object structure in args.
    // standard practice: use strict args or accept a big object.
    // For now I'll use strict args to match the schema I defined!

    // We'll accept partial initial state
    initialData: v.optional(
      v.object({
        tables: v.array(
          v.object({
            id: v.string(),
            name: v.string(),
            x: v.number(),
            y: v.number(),
            color: v.string(),
            isLocked: v.optional(v.boolean()),
            comment: v.optional(v.string()),
            description: v.optional(v.string()),
            primaryKey: v.optional(v.array(v.string())),
            sqlServerIndexes: v.optional(v.array(v.object({
              name: v.string(),
              kind: v.union(v.literal("index"), v.literal("unique constraint")),
              columns: v.array(v.string()),
              includedColumns: v.array(v.string()),
              unique: v.boolean(),
              filter: v.optional(v.string()),
            }))),
            columns: v.array(
              v.object({
                id: v.string(),
                name: v.string(),
                type: v.string(),
                isPrimaryKey: v.boolean(),
                isNotNull: v.boolean(),
                isUnique: v.boolean(),
                isAutoIncrement: v.boolean(),
                defaultExpression: v.optional(v.string()),
                computedExpression: v.optional(v.string()),
                description: v.optional(v.string()),
              }),
            ),
          }),
        ),
        relationships: v.array(
          v.object({
            id: v.string(),
            name: v.string(),
            sourceTableId: v.string(),
            sourceColumnId: v.string(),
            targetTableId: v.string(),
            targetColumnId: v.string(),
            sourceColumnIds: v.optional(v.array(v.string())),
            targetColumnIds: v.optional(v.array(v.string())),
            cardinality: v.string(),
            onUpdate: v.string(),
            onDelete: v.string(),
          }),
        ),
        areas: v.optional(
          v.array(
            v.object({
              id: v.string(),
              x: v.number(),
              y: v.number(),
              width: v.number(),
              height: v.number(),
              title: v.string(),
              color: v.string(),
              isLocked: v.boolean(),
              zIndex: v.number(),
            }),
          ),
        ),
        notes: v.optional(
          v.array(
            v.object({
              id: v.string(),
              x: v.number(),
              y: v.number(),
              width: v.number(),
              height: v.number(),
              title: v.string(),
              content: v.string(),
              color: v.string(),
              isLocked: v.boolean(),
            }),
          ),
        ),
        enums: v.optional(
          v.array(
            v.object({
              id: v.string(),
              name: v.string(),
              note: v.optional(v.string()),
              values: v.array(
                v.object({
                  name: v.string(),
                  note: v.optional(v.string()),
                }),
              ),
            }),
          ),
        ),
        tableGroups: v.optional(
          v.array(
            v.object({
              id: v.string(),
              name: v.string(),
              tableNames: v.array(v.string()),
            }),
          ),
        ),
        project: v.optional(
          v.object({
            name: v.optional(v.string()),
            databaseType: v.optional(v.string()),
            sqlServerViews: v.optional(v.array(v.object({
              schema: v.optional(v.string()),
              name: v.string(),
              definition: v.optional(v.string()),
              description: v.optional(v.string()),
              dependencies: v.array(v.string()),
            }))),
            sqlServerObjects: v.optional(v.array(v.object({
              kind: v.optional(v.union(v.literal("Type"), v.literal("Procedure"), v.literal("Function"), v.literal("Trigger"), v.literal("Sequence"), v.literal("Synonym"))),
              schema: v.optional(v.string()),
              name: v.string(),
              definition: v.optional(v.string()),
              description: v.optional(v.string()),
              dependencies: v.array(v.string()),
            }))),
            note: v.optional(v.string()),
          }),
        ),
        camera: v.optional(
          v.object({
            x: v.number(),
            y: v.number(),
            zoom: v.number(),
          }),
        ),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const { user } = await requireSignedInPro(ctx);
    const now = Date.now();

    const diagramId = await ctx.db.insert("diagrams", {
      ownerId: user._id,
      name: args.name,
      createdAt: now,
      updatedAt: now,
      publicId: generatePublicId(),
      tables: args.initialData?.tables ?? [],
      relationships: args.initialData?.relationships ?? [],
      areas: args.initialData?.areas ?? [],
      notes: args.initialData?.notes ?? [],
      enums: args.initialData?.enums ?? [],
      tableGroups: args.initialData?.tableGroups ?? [],
      project: args.initialData?.project,
      camera: args.initialData?.camera ?? { x: 0, y: 0, zoom: 1 },
      isDeleted: false,
    });

    // Add to members
    await ctx.db.insert("diagramMembers", {
      diagramId,
      userId: user._id,
      role: "owner",
      invitedAt: now,
      acceptedAt: now,
      updatedAt: now,
    });

    // version-history-plan.md: the moment a diagram exists in the cloud
    // (fresh creation, or a local diagram promoted via saveToCloud), it
    // gets a "promotion" version so there's always something to restore
    // to as version 1.
    const diagram = await ctx.db.get(diagramId);
    if (diagram) await insertVersion(ctx, diagram, user._id, "promotion");

    return { diagramId, updatedAt: now };
  },
});

export const get = query({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null; // Or throw

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) return null;

    // Check membership
    const member = await ctx.db
      .query("diagramMembers")
      .withIndex("by_diagram_and_user", (q) =>
        q.eq("diagramId", args.diagramId).eq("userId", user._id),
      )
      .unique();

    // Returns null rather than throwing (docs/archive/release-1-0/collaboration-plan.md
    // Phase B §2) — this query is used reactively via useQuery, where a
    // thrown error surfaces as an uncaught render-time exception instead
    // of a value the caller can branch on. The one caller
    // (lib/diagram-persistence.ts's pullCloudDiagram) already treats "no
    // doc" and "no access" identically, so this changes no behavior there.
    if (!member) return null;

    const diagram = await ctx.db.get(args.diagramId);
    if (!diagram || diagram.isDeleted) return null;
    return diagram;
  },
});

// Non-throwing membership lookup for UI copy only (docs/archive/release-1-0/collaboration-plan.md
// Phase A §5) — lets the read-only upgrade prompt say "you were invited" for a
// collaborator instead of the owner-framed default, without gating anything.
export const getMyRole = query({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) return null;

    const diagram = await ctx.db.get(args.diagramId);
    if (!diagram || diagram.isDeleted) return null;
    if (diagram.ownerId === user._id) return "owner" as const;

    const member = await ctx.db
      .query("diagramMembers")
      .withIndex("by_diagram_and_user", (q) =>
        q.eq("diagramId", args.diagramId).eq("userId", user._id),
      )
      .unique();

    return member?.role ?? null;
  },
});

// Non-throwing access + owner-entitlement lookup for /d/[id] and MyDiagramsDialog:
// mirrors requireProDiagramEditor's exact rules (role + diagram owner's active
// Pro plan) so client capabilities never drift from server write guards.
export const getAccess = query({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const access = await getDiagramViewer(ctx, args.diagramId);
    if (!access) return null;

    const owner =
      access.diagram.ownerId === access.user._id
        ? access.user
        : await ctx.db.get(access.diagram.ownerId);
    if (!owner) return null;

    const ownerPlan = owner.planId ? await ctx.db.get(owner.planId) : null;
    return {
      role: access.role,
      ownerIsPro: isPro(owner, ownerPlan),
    };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) return [];

    const memberships = await ctx.db
      .query("diagramMembers")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();

    const diagrams = await Promise.all(
      memberships.map((m) => ctx.db.get(m.diagramId)),
    );

    // Filter out nulls or deleted
    return diagrams.filter((d) => d && !d.isDeleted);
  },
});

// Full update of the canvas state
export const update = mutation({
  args: {
    diagramId: v.id("diagrams"),
    // We accept partial updates or full updates. For now assuming full state dump for simplicity of schema compliance
    // But ideally we separate "metadata update" from "canvas update"
    // Let's support canvas update fields:
    tables: v.optional(
      v.array(
        v.object({
          id: v.string(),
          name: v.string(),
          x: v.number(),
          y: v.number(),
          color: v.string(),
          isLocked: v.optional(v.boolean()),
          comment: v.optional(v.string()),
          description: v.optional(v.string()),
          primaryKey: v.optional(v.array(v.string())),
          sqlServerIndexes: v.optional(v.array(v.object({
            name: v.string(),
            kind: v.union(v.literal("index"), v.literal("unique constraint")),
            columns: v.array(v.string()),
            includedColumns: v.array(v.string()),
            unique: v.boolean(),
            filter: v.optional(v.string()),
          }))),
          columns: v.array(
            v.object({
              id: v.string(),
              name: v.string(),
              type: v.string(),
              isPrimaryKey: v.boolean(),
              isNotNull: v.boolean(),
              isUnique: v.boolean(),
              isAutoIncrement: v.boolean(),
              defaultExpression: v.optional(v.string()),
              computedExpression: v.optional(v.string()),
              description: v.optional(v.string()),
            }),
          ),
        }),
      ),
    ),
    relationships: v.optional(
      v.array(
        v.object({
          id: v.string(),
          name: v.string(),
          sourceTableId: v.string(),
          sourceColumnId: v.string(),
          targetTableId: v.string(),
          targetColumnId: v.string(),
          sourceColumnIds: v.optional(v.array(v.string())),
          targetColumnIds: v.optional(v.array(v.string())),
          cardinality: v.string(),
          onUpdate: v.string(),
          onDelete: v.string(),
        }),
      ),
    ),
    areas: v.optional(
      v.array(
        v.object({
          id: v.string(),
          x: v.number(),
          y: v.number(),
          width: v.number(),
          height: v.number(),
          title: v.string(),
          color: v.string(),
          isLocked: v.boolean(),
          zIndex: v.number(),
        }),
      ),
    ),
    notes: v.optional(
      v.array(
        v.object({
          id: v.string(),
          x: v.number(),
          y: v.number(),
          width: v.number(),
          height: v.number(),
          title: v.string(),
          content: v.string(),
          color: v.string(),
          isLocked: v.boolean(),
        }),
      ),
    ),
    camera: v.optional(
      v.object({
        x: v.number(),
        y: v.number(),
        zoom: v.number(),
      }),
    ),
    enums: v.optional(
      v.array(
        v.object({
          id: v.string(),
          name: v.string(),
          note: v.optional(v.string()),
          values: v.array(
            v.object({
              name: v.string(),
              note: v.optional(v.string()),
            }),
          ),
        }),
      ),
    ),
    tableGroups: v.optional(
      v.array(
        v.object({
          id: v.string(),
          name: v.string(),
          tableNames: v.array(v.string()),
        }),
      ),
    ),
    // null removes it; leaving it out keeps it.
    project: v.optional(
      v.union(v.null(), v.object({
        name: v.optional(v.string()),
        databaseType: v.optional(v.string()),
        sqlServerViews: v.optional(v.array(v.object({
          schema: v.optional(v.string()),
          name: v.string(),
          definition: v.optional(v.string()),
          description: v.optional(v.string()),
          dependencies: v.array(v.string()),
        }))),
        sqlServerObjects: v.optional(v.array(v.object({
          kind: v.optional(v.union(v.literal("Type"), v.literal("Procedure"), v.literal("Function"), v.literal("Trigger"), v.literal("Sequence"), v.literal("Synonym"))),
          schema: v.optional(v.string()),
          name: v.string(),
          definition: v.optional(v.string()),
          description: v.optional(v.string()),
          dependencies: v.array(v.string()),
        }))),
        note: v.optional(v.string()),
      })),
    ),
    name: v.optional(v.string()),
    expectedUpdatedAt: v.number(),
    // version-history-plan.md §2 "Manual": when present, snapshot the
    // post-patch state as a named, never-pruned version. Distinct from
    // the auto-snapshot below, which fires on its own schedule and
    // captures the pre-patch state instead.
    versionLabel: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, diagram } = await requireProDiagramEditor(
      ctx,
      args.diagramId,
    );

    // Optimistic-lock check (docs/archive/release-1-0/collaboration-plan.md Phase B §1):
    // the client's snapshot must still be current, or this push would
    // silently overwrite a collaborator's edit that landed since the
    // client last synced. Client-side comparisons alone can't catch this
    // — two pushes can both pass one and still land back-to-back here.
    if (diagram.updatedAt !== args.expectedUpdatedAt) {
      throw new ConvexError("CONFLICT");
    }

    // Auto-snapshot check (version-history-plan.md §2): must run before
    // the patch below, against the pre-patch `diagram` doc — this is
    // "the state about to be overwritten," not the new one. No-ops
    // unless the newest version row (of any kind) is stale enough.
    await maybeAutoSnapshot(ctx, diagram, user._id);

    // Construct patch
    const patch: Partial<Doc<"diagrams">> & { updatedAt: number } = {
      updatedAt: Date.now(),
    };
    if (args.name) patch.name = args.name;
    if (args.tables) patch.tables = args.tables;
    if (args.relationships) patch.relationships = args.relationships;
    if (args.areas) patch.areas = args.areas;
    if (args.notes) patch.notes = args.notes;
    if (args.camera) patch.camera = args.camera;
    if (args.enums) patch.enums = args.enums;
    if (args.tableGroups) patch.tableGroups = args.tableGroups;
    if (args.project !== undefined) patch.project = args.project ?? undefined;

    await ctx.db.patch(args.diagramId, patch);

    if (args.versionLabel) {
      const patched = await ctx.db.get(args.diagramId);
      if (patched)
        await insertVersion(
          ctx,
          patched,
          user._id,
          "manual",
          args.versionLabel,
        );
    }

    return { updatedAt: patch.updatedAt as number };
  },
});

/**
 * Real deletion (My Diagrams): owner-only, cascades immediately by removing
 * all memberships, pending invites, and presence rows so collaborators lose
 * cloud access right away (their local copies survive as local-only via
 * use-cloud-reconciliation.ts). Soft-deletes the diagram doc itself and keeps
 * diagramVersions intact.
 */
export const deleteDiagram = mutation({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Unauthorized");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) throw new ConvexError("User not found");

    const member = await ctx.db
      .query("diagramMembers")
      .withIndex("by_diagram_and_user", (q) =>
        q.eq("diagramId", args.diagramId).eq("userId", user._id),
      )
      .unique();

    if (!member || member.role !== "owner")
      throw new ConvexError("Only owner can delete");

    const [members, invites, presence] = await Promise.all([
      ctx.db
        .query("diagramMembers")
        .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
        .collect(),
      ctx.db
        .query("diagramInvites")
        .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
        .collect(),
      ctx.db
        .query("diagramPresence")
        .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
        .collect(),
    ]);

    await Promise.all([
      ...members.map((row) => ctx.db.delete(row._id)),
      ...invites.map((row) => ctx.db.delete(row._id)),
      ...presence.map((row) => ctx.db.delete(row._id)),
    ]);

    await ctx.db.patch(args.diagramId, { isDeleted: true });
  },
});

/**
 * "Make local-only" (useCloudSync): owner-only, keeps the safety guard
 * requiring all collaborators to be removed first so a harmless-sounding
 * disconnect never silently cuts off teammates.
 */
export const disconnectFromCloud = mutation({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Unauthorized");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) throw new ConvexError("User not found");

    const member = await ctx.db
      .query("diagramMembers")
      .withIndex("by_diagram_and_user", (q) =>
        q.eq("diagramId", args.diagramId).eq("userId", user._id),
      )
      .unique();

    if (!member || member.role !== "owner")
      throw new ConvexError("Only owner can disconnect this diagram from the cloud.");

    const allMembers = await ctx.db
      .query("diagramMembers")
      .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
      .collect();
    if (allMembers.length > 1) {
      throw new ConvexError(
        "Remove all collaborators before disconnecting this diagram from the cloud.",
      );
    }

    const [invites, presence] = await Promise.all([
      ctx.db
        .query("diagramInvites")
        .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
        .collect(),
      ctx.db
        .query("diagramPresence")
        .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
        .collect(),
    ]);

    await Promise.all([
      ...allMembers.map((row) => ctx.db.delete(row._id)),
      ...invites.map((row) => ctx.db.delete(row._id)),
      ...presence.map((row) => ctx.db.delete(row._id)),
    ]);

    await ctx.db.patch(args.diagramId, { isDeleted: true });
  },
});
