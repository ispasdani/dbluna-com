import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  getDiagramViewer,
  requireDiagramOwnerOrAdmin,
  requireDiagramViewer,
} from "./guards";
import {
  canAssignRole,
  canLeaveDiagram,
  canManageMember,
  compareMembers,
  type MemberRole,
} from "../lib/member-permissions";

/**
 * Lists all accepted members of a diagram joined with their user profile.
 * Non-throwing because it is consumed reactively via `useQuery`.
 */
export const listMembers = query({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const access = await getDiagramViewer(ctx, args.diagramId);
    if (!access) {
      return {
        allowed: false as const,
        myRole: null as MemberRole | null,
        members: [],
      };
    }

    const rows = await ctx.db
      .query("diagramMembers")
      .withIndex("by_diagram", (q) => q.eq("diagramId", args.diagramId))
      .collect();

    const users = await Promise.all(rows.map((row) => ctx.db.get(row.userId)));

    const members = rows
      .map((row, idx) => {
        const user = users[idx];
        if (!user) return null;
        return {
          _id: row._id,
          userId: row.userId,
          role: row.role as MemberRole,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          imageUrl: user.imageUrl,
          acceptedAt: row.acceptedAt ?? row.invitedAt,
          isSelf: row.userId === access.user._id,
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null)
      .sort(compareMembers);

    return {
      allowed: true as const,
      myRole: access.role as MemberRole,
      members,
    };
  },
});

/**
 * Removes an accepted collaborator from a diagram and clears their presence
 * row so they disappear from the live roster immediately.
 */
export const removeMember = mutation({
  args: { memberId: v.id("diagramMembers") },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.memberId);
    if (!target) throw new ConvexError("Member not found.");

    const { user, role: actorRole } = await requireDiagramOwnerOrAdmin(
      ctx,
      target.diagramId
    );

    if (target.role === "owner") {
      throw new ConvexError("The diagram owner cannot be removed.");
    }
    if (target.userId === user._id) {
      throw new ConvexError("Use Leave diagram to remove yourself.");
    }
    if (!canManageMember(actorRole, target.role)) {
      throw new ConvexError("Only the diagram owner can remove an admin.");
    }

    await ctx.db.delete(target._id);

    const presence = await ctx.db
      .query("diagramPresence")
      .withIndex("by_diagram_and_user", (q) =>
        q.eq("diagramId", target.diagramId).eq("userId", target.userId)
      )
      .unique();
    if (presence) await ctx.db.delete(presence._id);

    return { removed: true };
  },
});

/**
 * Changes an accepted collaborator's role (`admin`, `editor`, or `viewer`).
 * Owners can assign any non-owner role and change admins; admins can only
 * manage editors and viewers.
 */
export const updateMemberRole = mutation({
  args: {
    memberId: v.id("diagramMembers"),
    role: v.union(v.literal("admin"), v.literal("editor"), v.literal("viewer")),
  },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.memberId);
    if (!target) throw new ConvexError("Member not found.");

    const { user, role: actorRole } = await requireDiagramOwnerOrAdmin(
      ctx,
      target.diagramId
    );

    if (target.role === "owner") {
      throw new ConvexError("The diagram owner's role cannot be changed.");
    }
    if (target.userId === user._id) {
      throw new ConvexError("You cannot change your own role.");
    }
    if (!canManageMember(actorRole, target.role)) {
      throw new ConvexError("Only the diagram owner can change an admin's role.");
    }
    if (!canAssignRole(actorRole, args.role)) {
      throw new ConvexError("Only the diagram owner can assign the admin role.");
    }

    await ctx.db.patch(target._id, {
      role: args.role,
      updatedAt: Date.now(),
    });

    return { updated: true, role: args.role };
  },
});

/**
 * Allows any non-owner collaborator to leave a shared diagram cleanly,
 * deleting their membership and presence row.
 */
export const leaveDiagram = mutation({
  args: { diagramId: v.id("diagrams") },
  handler: async (ctx, args) => {
    const { user, role, membership } = await requireDiagramViewer(
      ctx,
      args.diagramId
    );

    if (!canLeaveDiagram(role) || !membership) {
      throw new ConvexError(
        "Owners cannot leave their own diagram. Delete or disconnect it instead."
      );
    }

    await ctx.db.delete(membership._id);

    const presence = await ctx.db
      .query("diagramPresence")
      .withIndex("by_diagram_and_user", (q) =>
        q.eq("diagramId", args.diagramId).eq("userId", user._id)
      )
      .unique();
    if (presence) await ctx.db.delete(presence._id);

    return { left: true };
  },
});
