import { describe, it, expect } from "vitest";
import {
  canAssignRole,
  canLeaveDiagram,
  canManageMember,
  compareMembers,
  type MemberRole,
} from "@/lib/member-permissions";

describe("canManageMember", () => {
  it("allows owner to manage admin, editor, and viewer, but never owner", () => {
    expect(canManageMember("owner", "owner")).toBe(false);
    expect(canManageMember("owner", "admin")).toBe(true);
    expect(canManageMember("owner", "editor")).toBe(true);
    expect(canManageMember("owner", "viewer")).toBe(true);
  });

  it("allows admin to manage editor and viewer, but never owner or another admin", () => {
    expect(canManageMember("admin", "owner")).toBe(false);
    expect(canManageMember("admin", "admin")).toBe(false);
    expect(canManageMember("admin", "editor")).toBe(true);
    expect(canManageMember("admin", "viewer")).toBe(true);
  });

  it("forbids editor, viewer, and null actors from managing anyone", () => {
    for (const actor of ["editor", "viewer", null, undefined] as const) {
      for (const target of ["owner", "admin", "editor", "viewer"] as MemberRole[]) {
        expect(canManageMember(actor, target)).toBe(false);
      }
    }
  });
});

describe("canAssignRole", () => {
  it("allows owner to assign admin, editor, and viewer", () => {
    expect(canAssignRole("owner", "admin")).toBe(true);
    expect(canAssignRole("owner", "editor")).toBe(true);
    expect(canAssignRole("owner", "viewer")).toBe(true);
  });

  it("allows admin to assign editor and viewer, but prevents promoting to admin", () => {
    expect(canAssignRole("admin", "admin")).toBe(false);
    expect(canAssignRole("admin", "editor")).toBe(true);
    expect(canAssignRole("admin", "viewer")).toBe(true);
  });

  it("forbids editor/viewer/null from assigning any role", () => {
    expect(canAssignRole("editor", "viewer")).toBe(false);
    expect(canAssignRole("viewer", "viewer")).toBe(false);
    expect(canAssignRole(null, "editor")).toBe(false);
  });
});

describe("canLeaveDiagram", () => {
  it("allows non-owner collaborators to leave, but blocks owner and null", () => {
    expect(canLeaveDiagram("owner")).toBe(false);
    expect(canLeaveDiagram("admin")).toBe(true);
    expect(canLeaveDiagram("editor")).toBe(true);
    expect(canLeaveDiagram("viewer")).toBe(true);
    expect(canLeaveDiagram(null)).toBe(false);
  });
});

describe("compareMembers", () => {
  it("orders owner, admin, editor, viewer, then alphabetically", () => {
    const sorted = [
      { role: "viewer" as const, firstName: "Zoe", email: "z@example.com" },
      { role: "editor" as const, firstName: "Bob", email: "b@example.com" },
      { role: "owner" as const, firstName: "Mia", email: "m@example.com" },
      { role: "editor" as const, firstName: "Ada", email: "a@example.com" },
      { role: "admin" as const, firstName: "Kai", email: "k@example.com" },
    ].sort(compareMembers);

    expect(sorted.map((m) => `${m.role}:${m.firstName}`)).toEqual([
      "owner:Mia",
      "admin:Kai",
      "editor:Ada",
      "editor:Bob",
      "viewer:Zoe",
    ]);
  });
});
