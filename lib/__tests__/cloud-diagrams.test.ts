/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { decodeDiagramContent, encodeDiagramContent, type DiagramContent } from "@/lib/diagram-content";

const modules = import.meta.glob("../../convex/**/*.*s");
const camera = { x: 0, y: 0, zoom: 1 };
const HALF_HOUR = 31 * 60 * 1000;

const withTable = (id: string): DiagramContent => ({
  tables: [{ id, name: id, x: 0, y: 0, color: "#000", columns: [] }],
  relationships: [], areas: [], notes: [], enums: [], tableGroups: [], project: null,
});
const pack = (id: string) => encodeDiagramContent(withTable(id));
const unpack = (data: ArrayBuffer) => decodeDiagramContent(data).tables[0].id;

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run(async (ctx) => {
    const planId = await ctx.db.insert("plans", { slug: "pro", name: "PRO", createdAt: 0 });
    return ctx.db.insert("users", {
      clerkId: "ada", firstName: "Ada", lastName: "L", email: "ada@example.com", createdAt: 0, planId, credits: 0,
      subscriptionStatus: "active", currentPeriodEnd: "2100-01-01T00:00:00.000Z",
    });
  });
  const ada = t.withIdentity({ subject: "ada" });
  const { diagramId, updatedAt } = await ada.mutation(api.diagrams.create, { name: "Shop", content: pack("v0"), camera });
  let at = updatedAt;
  const save = async (id: string, versionLabel?: string) => {
    ({ updatedAt: at } = await ada.mutation(api.diagrams.update, {
      diagramId, name: "Shop", content: pack(id), camera, expectedUpdatedAt: at, versionLabel,
    }));
  };
  const current = async () => unpack((await ada.query(api.diagrams.get, { diagramId }))!.content);
  const versions = async () => (await ada.query(api.diagramVersions.list, { diagramId })).versions;
  const count = (table: "diagramContents" | "diagramVersions" | "diagrams" | "users") =>
    t.run(async (ctx) => (await ctx.db.query(table).collect()).length);
  return { t, ada, userId, diagramId, save, current, versions, count };
}

describe("cloud diagrams", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-31T00:00:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("saves over the same content row, and refuses a stale save", async () => {
    const { ada, diagramId, save, current, count } = await setup();
    vi.advanceTimersByTime(1000);
    await save("v1");
    expect(await current()).toBe("v1");
    expect(await count("diagramContents")).toBe(2); // the diagram and its promotion version
    await expect(ada.mutation(api.diagrams.update, {
      diagramId, name: "Shop", content: pack("stale"), camera, expectedUpdatedAt: 1,
    })).rejects.toThrow("CONFLICT");
    expect(await current()).toBe("v1");
  });

  it("refuses oversized content sent past the browser's check", async () => {
    const { ada } = await setup();
    await expect(ada.mutation(api.diagrams.create, {
      name: "Big", camera, content: new ArrayBuffer(1_000_001),
    })).rejects.toThrow("TOO_LARGE");
  });

  it("restores any version, and the state it replaced", async () => {
    const { ada, diagramId, save, current, versions } = await setup();
    vi.advanceTimersByTime(1000);
    await save("v1", "Named");
    vi.advanceTimersByTime(1000);
    await save("v2");
    const named = (await versions()).find((x) => x.label === "Named")!;
    await ada.mutation(api.diagramVersions.restore, { diagramId, versionId: named._id });
    expect(await current()).toBe("v1");

    vi.advanceTimersByTime(1000);
    const replaced = (await versions()).find((x) => x.kind === "auto")!;
    await ada.mutation(api.diagramVersions.restore, { diagramId, versionId: replaced._id });
    expect(await current()).toBe("v2");
    // Restoring copies: the version is still there to restore again.
    await ada.mutation(api.diagramVersions.restore, { diagramId, versionId: named._id });
    expect(await current()).toBe("v1");
  });

  it("keeps the newest 20 auto versions, all named ones, and no orphaned content", async () => {
    const { ada, diagramId, save, current, versions, count } = await setup();
    for (let i = 1; i <= 25; i++) {
      vi.advanceTimersByTime(HALF_HOUR);
      await save(`v${i}`, i === 3 ? "Keep me" : undefined);
    }
    const list = await versions();
    expect(list.filter((x) => x.kind === "auto")).toHaveLength(20);
    expect(list.filter((x) => x.kind !== "auto").map((x) => x.kind)).toEqual(["manual", "promotion"]);
    expect(await count("diagramContents")).toBe(list.length + 1);

    // The oldest auto version is pruned by the very restore that reads it.
    const oldest = list.filter((x) => x.kind === "auto").at(-1)!;
    await ada.mutation(api.diagramVersions.restore, { diagramId, versionId: oldest._id });
    expect(await current()).toBe("v5");
    expect(await count("diagramContents")).toBe((await versions()).length + 1);
  });

  it("lists diagrams without their contents", async () => {
    const { ada, diagramId } = await setup();
    const list = await ada.query(api.diagrams.list, {});
    expect(list).toEqual([{ _id: diagramId, name: "Shop", updatedAt: expect.any(Number) }]);
  });

  it.each(["deleteDiagram", "disconnectFromCloud"] as const)("%s erases the diagram, its history and chat, and nothing else", async (how) => {
    const { t, ada, userId, diagramId, save, count } = await setup();
    const other = await ada.mutation(api.diagrams.create, { name: "Other", content: pack("other"), camera });
    vi.advanceTimersByTime(1000);
    await save("v1", "Named");
    await t.run(async (ctx) => {
      await ctx.db.insert("aiChatMessages", { diagramId, messageId: "m", role: "user", parts: [], createdBy: userId, createdAt: 0 });
      // More than one run's worth.
      for (let i = 0; i < 12; i++) await ctx.db.insert("diagramContents", { diagramId, data: new ArrayBuffer(900_000) });
    });

    await ada.mutation(api.diagrams[how], { diagramId });
    expect(await ada.query(api.diagrams.get, { diagramId })).toBeNull();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(await count("diagrams")).toBe(1);
    expect(await count("diagramVersions")).toBe(1);
    expect(await count("diagramContents")).toBe(2);
    expect(await t.run(async (ctx) => (await ctx.db.query("aiChatMessages").collect()).length)).toBe(0);
    expect(unpack((await ada.query(api.diagrams.get, { diagramId: other.diagramId }))!.content)).toBe("other");
  });

  it("erases diagrams that an older version only hid", async () => {
    const { t, diagramId, count } = await setup();
    await t.run((ctx) => ctx.db.patch(diagramId, { isDeleted: true }));
    await t.mutation(internal.diagramDeletion.eraseDeleted, {});
    for (const table of ["diagrams", "diagramVersions", "diagramContents"] as const) {
      expect(await count(table)).toBe(0);
    }
  });

  it("deletes an account's data over several runs", async () => {
    const { t, diagramId, count } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 12; i++) await ctx.db.insert("diagramContents", { diagramId, data: new ArrayBuffer(900_000) });
    });
    expect(await t.mutation(internal.users.deleteUser, { clerkId: "ada" })).toEqual({ deleted: false });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    for (const table of ["users", "diagrams", "diagramVersions", "diagramContents"] as const) {
      expect(await count(table)).toBe(0);
    }
  });

  describe("saved before contents were compressed", () => {
    const legacy = async () => {
      const s = await setup();
      const ids = await s.t.run(async (ctx) => {
        const { project, ...fields } = withTable("old");
        void project; // unset on old rows
        const base = { name: "Old", camera, ...fields };
        const id: Id<"diagrams"> = await ctx.db.insert("diagrams", { ...base, ownerId: s.userId, createdAt: 0, updatedAt: 5 });
        await ctx.db.insert("diagramMembers", { diagramId: id, userId: s.userId, role: "owner", invitedAt: 0 });
        const versionId = await ctx.db.insert("diagramVersions", { ...base, ...withTable("older"), project: undefined, diagramId: id, createdAt: 0, createdBy: s.userId, kind: "promotion" });
        return { id, versionId };
      });
      const open = async () => unpack((await s.ada.query(api.diagrams.get, { diagramId: ids.id }))!.content);
      return { ...s, ...ids, open };
    };

    it("still opens, converts when saved, and keeps its history", async () => {
      const { t, ada, id, versionId, open } = await legacy();
      expect(await open()).toBe("old");
      await ada.mutation(api.diagrams.update, { diagramId: id, name: "Old", content: pack("new"), camera, expectedUpdatedAt: 5 });
      expect(await open()).toBe("new");
      const row = await t.run((ctx) => ctx.db.get(id));
      expect(row?.contentId).toBeDefined();
      expect(row).not.toHaveProperty("tables");

      await ada.mutation(api.diagramVersions.restore, { diagramId: id, versionId });
      expect(await open()).toBe("older");
    });

    it("converts all at once", async () => {
      const { t, open } = await legacy();
      await t.mutation(internal.diagramContents.convertLegacy, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const rows = await t.run(async (ctx) => [
        ...(await ctx.db.query("diagrams").collect()),
        ...(await ctx.db.query("diagramVersions").collect()),
      ]);
      expect(rows).toHaveLength(4);
      expect(rows.every((r) => r.contentId && !("tables" in r))).toBe(true);
      expect(await open()).toBe("old");
    });
  });
});
