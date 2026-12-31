import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ConvexError } from "convex/values";
import {
  getDiagramViewer,
  isPro,
  requireSignedInPro,
  requireProDiagramEditor,
} from "./guards";
import { insertContent, NO_LEGACY_FIELDS, readContent, replaceContent } from "./diagramContents";
import { deleteDiagramForGood } from "./diagramDeletion";
import { insertVersion, maybeAutoSnapshot } from "./diagramVersions";

const generatePublicId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

const cameraValidator = v.object({ x: v.number(), y: v.number(), zoom: v.number() });

export const create = mutation({
  args: { name: v.string(), content: v.bytes(), camera: cameraValidator },
  handler: async (ctx, args) => {
    const { user } = await requireSignedInPro(ctx);
    const now = Date.now();

    const diagramId = await ctx.db.insert("diagrams", {
      ownerId: user._id,
      name: args.name,
      createdAt: now,
      updatedAt: now,
      publicId: generatePublicId(),
      camera: args.camera,
      isDeleted: false,
    });
    await ctx.db.patch(diagramId, { contentId: await insertContent(ctx, diagramId, args.content) });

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
    await insertVersion(ctx, {
      diagramId,
      name: args.name,
      camera: args.camera,
      contentId: await insertContent(ctx, diagramId, args.content),
      createdBy: user._id,
      kind: "promotion",
    });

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
    return {
      name: diagram.name,
      updatedAt: diagram.updatedAt,
      camera: diagram.camera,
      content: await readContent(ctx, diagram),
    };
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

    return diagrams
      .filter((d) => d !== null && !d.isDeleted)
      .map((d) => ({ _id: d!._id, name: d!.name, updatedAt: d!.updatedAt }));
  },
});

// Full update of the canvas state
export const update = mutation({
  args: {
    diagramId: v.id("diagrams"),
    name: v.string(),
    content: v.bytes(),
    camera: cameraValidator,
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

    // Auto-snapshot check (version-history-plan.md §2): keeps "the state
    // about to be overwritten," not the new one. No-ops unless the newest
    // version row (of any kind) is stale enough.
    const snapshotted = await maybeAutoSnapshot(ctx, diagram, user._id);

    // A snapshot takes over the old content row, so the diagram needs a new one.
    let contentId = snapshotted ? undefined : diagram.contentId;
    if (contentId) await replaceContent(ctx, contentId, diagram._id, args.content);
    else contentId = await insertContent(ctx, diagram._id, args.content);

    const updatedAt = Date.now();
    await ctx.db.patch(args.diagramId, {
      name: args.name,
      camera: args.camera,
      contentId,
      updatedAt,
      ...NO_LEGACY_FIELDS,
    });

    if (args.versionLabel) {
      await insertVersion(ctx, {
        diagramId: diagram._id,
        name: args.name,
        camera: args.camera,
        contentId: await insertContent(ctx, diagram._id, args.content),
        createdBy: user._id,
        kind: "manual",
        label: args.versionLabel,
      });
    }

    return { updatedAt };
  },
});

/**
 * Real deletion (My Diagrams): owner-only, cascades immediately by removing
 * all memberships, pending invites, and presence rows so collaborators lose
 * cloud access right away (their local copies survive as local-only via
 * use-cloud-reconciliation.ts). The contents, history and chat are erased
 * right after, as the privacy policy promises; there is no undo.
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

    await deleteDiagramForGood(ctx, args.diagramId);
  },
});

/**
 * "Make local-only" (useCloudSync): owner-only, keeps the safety guard
 * requiring all collaborators to be removed first so a harmless-sounding
 * disconnect never silently cuts off teammates.
 * Erases the cloud copy like deleteDiagram, so the client must hold the
 * newest version first (hooks/use-cloud-sync.ts).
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

    await deleteDiagramForGood(ctx, args.diagramId);
  },
});
