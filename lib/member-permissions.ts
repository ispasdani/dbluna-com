export type MemberRole = "owner" | "admin" | "editor" | "viewer";
export type AssignableRole = Exclude<MemberRole, "owner">;

const ROLE_ORDER: Record<MemberRole, number> = {
  owner: 0,
  admin: 1,
  editor: 2,
  viewer: 3,
};

/**
 * Whether `actorRole` is allowed to remove or change the role of a member
 * holding `targetRole`.
 *
 * Rules (docs/archive/plans/member-management-plan.md):
 * - Only owners and admins can manage members.
 * - The diagram owner is never removable or demotable.
 * - Admins cannot remove or demote other admins; only the owner can.
 */
export function canManageMember(
  actorRole: MemberRole | null | undefined,
  targetRole: MemberRole
): boolean {
  if (!actorRole) return false;
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return targetRole === "editor" || targetRole === "viewer";
  return false;
}

/**
 * Whether `actorRole` can assign `newRole` (via role update or invite).
 * Owners can assign any non-owner role (admin/editor/viewer).
 * Admins can assign editor or viewer, but cannot promote someone to admin.
 */
export function canAssignRole(
  actorRole: MemberRole | null | undefined,
  newRole: AssignableRole
): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return newRole === "editor" || newRole === "viewer";
  return false;
}

/**
 * Any non-owner member may leave a shared diagram. Owners must delete or
 * disconnect the diagram instead.
 */
export function canLeaveDiagram(actorRole: MemberRole | null | undefined): boolean {
  return actorRole === "admin" || actorRole === "editor" || actorRole === "viewer";
}

/**
 * Sort comparator placing owner first, then admins, editors, viewers, and
 * finally alphabetically by display name/email.
 */
export function compareMembers(
  a: { role: MemberRole; firstName: string; lastName?: string; email: string },
  b: { role: MemberRole; firstName: string; lastName?: string; email: string }
): number {
  const rankDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
  if (rankDiff !== 0) return rankDiff;

  const nameA = `${a.firstName} ${a.lastName ?? ""} ${a.email}`.toLowerCase();
  const nameB = `${b.firstName} ${b.lastName ?? ""} ${b.email}`.toLowerCase();
  return nameA.localeCompare(nameB);
}
