import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as engine from "@/lib/cloud-sync-engine";
import { pushCloudDiagram } from "@/lib/diagram-persistence";
import { useCanvasStore, type DiagramData, type Table } from "@/store/useCanvasStore";
import { useConflictBannerStore } from "@/store/useConflictBannerStore";
import { useEditorStore } from "@/store/useEditorStore";

vi.mock("@/lib/diagram-persistence", () => ({ pushCloudDiagram: vi.fn() }));
const push = vi.mocked(pushCloudDiagram);

const table = (id: string): Table => ({ id, name: id, x: 0, y: 0, color: "#000", columns: [] });

const cloudDiagram = (tables: Table[]): DiagramData => ({
  name: "Shop",
  updatedAt: 1,
  storage: "cloud",
  cloudId: "cloud-1",
  lastSyncedAt: 100,
  tables,
  notes: [],
  areas: [],
  relationships: [],
  enums: [],
  tableGroups: [],
  project: null,
  background: "dots",
  snapToGrid: false,
  isFocusModeEnabled: true,
});

describe("importDiagram on the diagram that is open", () => {
  beforeEach(() => {
    useCanvasStore.setState({ activeDiagramId: null, diagrams: { d1: cloudDiagram([table("users")]) } });
    useCanvasStore.getState().setDiagramId("d1");
  });

  it("shows the imported content on the canvas, not only in the stored copy", () => {
    useCanvasStore.getState().importDiagram("d1", cloudDiagram([table("users"), table("from_colleague")]));
    expect(useCanvasStore.getState().tables.map((t) => t.id)).toEqual(["users", "from_colleague"]);
  });

  it("drops selections that no longer exist and keeps the rest", () => {
    useCanvasStore.setState({ selectedTableIds: ["users", "gone"] });
    useCanvasStore.getState().importDiagram("d1", cloudDiagram([table("users")]));
    expect(useCanvasStore.getState().selectedTableIds).toEqual(["users"]);
  });

  it("leaves the canvas alone when a different diagram is imported", () => {
    useCanvasStore.getState().importDiagram("d2", cloudDiagram([table("other")]));
    expect(useCanvasStore.getState().tables.map((t) => t.id)).toEqual(["users"]);
  });
});

describe("cloud sync engine", () => {
  const canvas = () => useCanvasStore.getState();
  const ids = () => canvas().tables.map((t) => t.id);
  const pushedIds = (call: number) => push.mock.calls[call][1].tables.map((t) => t.id);
  const remote = (tables: Table[], at: number) => ({
    data: cloudDiagram(tables),
    camera: { x: 999, y: 999, zoom: 1 },
    remoteUpdatedAt: at,
  });
  const edit = (...tables: string[]) => {
    useCanvasStore.setState({ tables: tables.map(table) });
    engine.noteContentChange();
  };
  const settleTimers = () => vi.advanceTimersByTimeAsync(5000);

  beforeEach(() => {
    vi.useFakeTimers();
    push.mockReset();
    push.mockResolvedValue({ ok: true, remoteUpdatedAt: 200 });
    engine.resetCloudSyncEngine();
    useConflictBannerStore.getState().dismiss();
    useCanvasStore.setState({ activeDiagramId: null, diagrams: { d1: cloudDiagram([table("users")]) } });
    canvas().setDiagramId("d1");
    useEditorStore.setState({ activeDiagramId: "d1", camera: { x: 1, y: 2, zoom: 1 } });
    engine.openCloudDiagram("d1");
    engine.setCloudPushEnabled(true, "d1");
  });
  afterEach(() => vi.useRealTimers());

  it("uploads what is on the canvas, not the outdated stored copy", () => {
    useCanvasStore.setState({ tables: ["a", "b", "c", "d"].map(table) });
    expect(canvas().diagrams.d1.tables).toHaveLength(1);
    expect(engine.buildCloudPayload("d1")?.tables).toHaveLength(4);
  });

  it("shows a remote edit, then keeps it in the next save", async () => {
    engine.offerRemoteDiagram("d1", remote([table("users"), table("from_colleague")], 150));
    expect(ids()).toEqual(["users", "from_colleague"]);
    expect(useEditorStore.getState().camera).toEqual({ x: 1, y: 2, zoom: 1 });

    edit(...ids(), "mine");
    await settleTimers();
    expect(pushedIds(0)).toEqual(["users", "from_colleague", "mine"]);
    expect(push.mock.calls[0][2]).toBe(150);
  });

  it("does not send a merged copy straight back", async () => {
    engine.offerRemoteDiagram("d1", remote([table("x")], 150));
    engine.noteContentChange();
    engine.noteCameraChange();
    await settleTimers();
    expect(push).not.toHaveBeenCalled();
    expect(canvas().cloudSyncStatus).toBe("synced");
  });

  it("never replaces unsaved edits, and reports the conflict instead", async () => {
    push.mockResolvedValue({ ok: false, reason: "conflict" });
    edit("users", "mine");
    engine.offerRemoteDiagram("d1", remote([table("users"), table("theirs")], 150));
    expect(ids()).toEqual(["users", "mine"]);
    await settleTimers();
    expect(push.mock.calls[0][2]).toBe(100);
    expect(ids()).toEqual(["users", "mine"]);
    expect(useConflictBannerStore.getState().visible).toBe(true);

    engine.applyRemoteDiagram("d1", remote([table("users"), table("theirs")], 150));
    expect(ids()).toEqual(["users", "theirs"]);
    push.mockResolvedValue({ ok: true, remoteUpdatedAt: 300 });
    edit("users", "theirs", "again");
    await settleTimers();
    expect(push.mock.calls[1][2]).toBe(150);
  });

  it("keeps edits that failed to send when a remote copy arrives", async () => {
    push.mockResolvedValue({ ok: false, reason: "network" });
    edit("users", "offline");
    await settleTimers();
    expect(canvas().cloudSyncStatus).toBe("error");
    engine.offerRemoteDiagram("d1", remote([table("theirs")], 150));
    expect(ids()).toEqual(["users", "offline"]);
  });

  it("keeps edits made while a save is in flight, and saves them next", async () => {
    let finish!: (r: { ok: true; remoteUpdatedAt: number }) => void;
    push.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    edit("users", "one");
    await vi.advanceTimersByTimeAsync(1500);
    edit("users", "one", "two");
    await settleTimers();
    expect(push).toHaveBeenCalledTimes(1);

    push.mockResolvedValue({ ok: true, remoteUpdatedAt: 300 });
    finish({ ok: true, remoteUpdatedAt: 200 });
    await settleTimers();
    expect(pushedIds(1)).toEqual(["users", "one", "two"]);
    expect(push.mock.calls[1][2]).toBe(200);
    expect(canvas().cloudSyncStatus).toBe("synced");
  });

  it("holds a remote edit while a code draft is open", () => {
    engine.setCodeDraftOpen(true);
    engine.offerRemoteDiagram("d1", remote([table("theirs")], 150));
    expect(ids()).toEqual(["users"]);
    engine.setCodeDraftOpen(false);
    expect(ids()).toEqual(["theirs"]);
  });

  it("merges after a pan-only conflict without bothering the user", async () => {
    engine.offerRemoteDiagram("d1", remote([table("users")], 110));
    push.mockResolvedValue({ ok: false, reason: "conflict" });
    useEditorStore.setState({ camera: { x: 50, y: 50, zoom: 1 } });
    engine.noteCameraChange();
    await settleTimers();
    engine.offerRemoteDiagram("d1", remote([table("theirs")], 150));
    expect(ids()).toEqual(["theirs"]);
    expect(useConflictBannerStore.getState().visible).toBe(false);
  });

  it("sends a waiting save when switching to another diagram", async () => {
    edit("users", "last-second");
    canvas().setDiagramId("d2");
    engine.openCloudDiagram("d2");
    await settleTimers();
    expect(pushedIds(0)).toEqual(["users", "last-second"]);
    expect(canvas().diagrams.d1.lastSyncedAt).toBe(200);
  });

  it("sends edits made while the first cloud save was uploading", async () => {
    engine.setCloudPushEnabled(false, "d1");
    const uploaded = engine.buildCloudPayload("d1")!;
    useCanvasStore.setState({ tables: [table("users"), table("during")] });
    engine.noteCloudCreated("d1", uploaded);
    engine.setCloudPushEnabled(true, "d1");
    await settleTimers();
    expect(pushedIds(0)).toEqual(["users", "during"]);
  });

  it("sends nothing for someone who cannot edit", async () => {
    engine.setCloudPushEnabled(false, "d1");
    engine.noteCameraChange();
    edit("nope");
    await settleTimers();
    expect(push).not.toHaveBeenCalled();
  });

  // The Code tab is a child of the page, so its effect closes the draft before
  // the page's effect reports the content that draft just wrote.
  it("keeps what a draft just wrote when a remote edit was waiting", async () => {
    push.mockResolvedValue({ ok: false, reason: "conflict" });
    engine.setCodeDraftOpen(true);
    engine.offerRemoteDiagram("d1", remote([table("theirs")], 150));
    useCanvasStore.setState({ tables: [table("users"), table("typed")] });
    engine.setCodeDraftOpen(false);
    engine.noteContentChange();
    expect(ids()).toEqual(["users", "typed"]);
    await settleTimers();
    expect(useConflictBannerStore.getState().visible).toBe(true);
  });

  it("throws the draft away when the user reloads the other version", () => {
    const discard = vi.fn(() => engine.setCodeDraftOpen(false));
    engine.setCodeDraftOpen(true, discard);
    engine.applyRemoteDiagram("d1", remote([table("theirs")], 150));
    expect(discard).toHaveBeenCalledOnce();
    expect(ids()).toEqual(["theirs"]);
  });

  it("sends every waiting diagram, even after one with nothing to send", async () => {
    const other = (cloudId: string) => ({ ...cloudDiagram([table("x")]), cloudId });
    useCanvasStore.setState((s) => ({ diagrams: { ...s.diagrams, d2: other("cloud-2"), d3: other("cloud-3") } }));
    const open = (id: string) => {
      canvas().setDiagramId(id);
      useEditorStore.getState().setEditorDiagramId(id);
      engine.openCloudDiagram(id);
    };
    edit("saved");
    await settleTimers();
    let finish!: (r: { ok: true; remoteUpdatedAt: number }) => void;
    push.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    open("d2");
    edit("two");
    await settleTimers();
    open("d1");
    engine.noteCameraChange(); // queued, but identical to what the cloud has
    await settleTimers();
    open("d3");
    edit("three");
    await settleTimers();
    finish({ ok: true, remoteUpdatedAt: 201 });
    await settleTimers();
    expect(push.mock.calls.map((c) => c[0])).toEqual(["cloud-1", "cloud-2", "cloud-3"]);
    expect(canvas().cloudSyncStatus).toBe("synced");
  });

  it("takes remote edits again once a saved version covers a failed autosave", async () => {
    push.mockResolvedValue({ ok: false, reason: "network" });
    edit("mine");
    await settleTimers();
    expect(canvas().cloudSyncStatus).toBe("error");
    engine.noteCloudSaved("d1", engine.buildCloudPayload("d1")!, 200);
    expect(canvas().cloudSyncStatus).toBe("synced");
    engine.offerRemoteDiagram("d1", remote([table("theirs")], 300));
    expect(ids()).toEqual(["theirs"]);
  });

  it("keeps edits made while a version was being saved", () => {
    const sent = engine.buildCloudPayload("d1")!;
    edit("later");
    engine.noteCloudSaved("d1", sent, 200);
    expect(engine.hasUnsavedCloudEdits("d1")).toBe(true);
  });

  describe("after closing and reopening the tab", () => {
    /** Keeps only what is written to disk, then opens the diagram again. */
    const reopen = (from: ReturnType<typeof remote>, { readOnly = false } = {}) => {
      const saved = structuredClone(
        useCanvasStore.persist.getOptions().partialize!(canvas()) as Pick<ReturnType<typeof canvas>, "diagrams">
      );
      engine.resetCloudSyncEngine();
      useCanvasStore.setState({ activeDiagramId: null, diagrams: saved.diagrams });
      engine.offerRemoteDiagram("d1", from);
      canvas().setDiagramId("d1");
      engine.openCloudDiagram("d1");
      engine.setCloudPushEnabled(!readOnly, "d1", readOnly);
    };
    const editOffline = async () => {
      push.mockResolvedValue({ ok: false, reason: "network" });
      edit("users", "offline");
      await settleTimers();
      push.mockResolvedValue({ ok: false, reason: "conflict" });
    };

    it("keeps unsent edits and warns when someone else changed the diagram", async () => {
      await editOffline();
      reopen(remote([table("theirs")], Date.now() + 60_000));
      expect(ids()).toEqual(["users", "offline"]);
      await settleTimers();
      expect(ids()).toEqual(["users", "offline"]);
      expect(useConflictBannerStore.getState().visible).toBe(true);
    });

    it("sends unsent edits when nobody else changed the diagram", async () => {
      await editOffline();
      push.mockReset().mockResolvedValue({ ok: true, remoteUpdatedAt: 300 });
      reopen(remote([table("users")], 100));
      await settleTimers();
      expect(pushedIds(0)).toEqual(["users", "offline"]);
      expect(canvas().diagrams.d1.hasUnsentEdits).toBe(false);
    });

    it("sees that a save landed even though the tab closed before the answer", async () => {
      await editOffline();
      const landed = remote([table("users"), table("offline")], 500);
      // Same content, with the keys in another order.
      landed.data.tables = landed.data.tables.map((t) => Object.fromEntries(Object.entries(t).reverse()) as unknown as Table);
      push.mockClear();
      reopen(landed);
      await settleTimers();
      expect(useConflictBannerStore.getState().visible).toBe(false);
      expect(canvas().diagrams.d1).toMatchObject({ hasUnsentEdits: false, lastSyncedAt: 500 });
      expect(push).not.toHaveBeenCalled();
    });

    it("warns someone who can no longer edit, instead of showing an old copy", async () => {
      await editOffline();
      reopen(remote([table("theirs")], 500), { readOnly: true });
      expect(ids()).toEqual(["users", "offline"]);
      expect(useConflictBannerStore.getState().visible).toBe(true);
    });

    it("takes a newer copy when everything was sent, whatever the local clock says", async () => {
      edit("users", "sent");
      await settleTimers();
      reopen(remote([table("theirs")], 500));
      expect(ids()).toEqual(["theirs"]);
    });
  });

  it("saves normally after leaving a conflicted diagram and saving it as a new one", async () => {
    push.mockResolvedValue({ ok: false, reason: "conflict" });
    edit("mine");
    await settleTimers();
    canvas().clearDiagramCloudLink("d1");
    engine.forgetCloudDiagram("d1");
    canvas().setDiagramCloudLink("d1", "cloud-new", 500);
    engine.noteCloudCreated("d1", engine.buildCloudPayload("d1")!);
    push.mockReset().mockResolvedValue({ ok: true, remoteUpdatedAt: 600 });
    edit("mine", "more");
    await settleTimers();
    expect(push.mock.calls.map((c) => c[0])).toEqual(["cloud-new"]);
    expect(canvas().cloudSyncStatus).toBe("synced");
  });
});
