import { gzipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import {
  decodeDiagramContent,
  DiagramTooLargeError,
  encodeDiagramContent,
  type DiagramContent,
} from "@/lib/diagram-content";

const content: DiagramContent = {
  tables: [{
    id: "t1", name: "dbo.Größe 価格", x: 1.5, y: -2, color: "#e11d48", primaryKey: ["Id"],
    sqlServerIndexes: [{ name: "IX", kind: "index", columns: ["Id"], includedColumns: [], unique: true, filter: "([Id]>(0))" }],
    columns: [{ id: "c1", name: "Id", type: "int", isPrimaryKey: true, isNotNull: true, isUnique: false, isAutoIncrement: true, defaultExpression: "((0))" }],
  }],
  relationships: [{
    id: "r1", name: "FK", sourceTableId: "t1", sourceColumnId: "c1", targetTableId: "t1", targetColumnId: "c1",
    cardinality: "One to many", onUpdate: "No action", onDelete: "Cascade",
  }],
  areas: [{ id: "a1", x: 0, y: 0, width: 1, height: 1, title: "A", color: "#000", isLocked: false, zIndex: 1 }],
  notes: [{ id: "n1", x: 0, y: 0, width: 1, height: 1, title: "N", content: "Hi", color: "#000", isLocked: true }],
  enums: [{ id: "e1", name: "status", values: [{ name: "open", note: "new" }] }],
  tableGroups: [{ id: "g1", name: "G", tableNames: ["t"] }],
  project: { databaseType: "SQL Server", sqlServerObjects: [{ kind: "Function", schema: "dbo", name: "F", definition: "SELECT 1", dependencies: ["dbo.T"] }] },
};
const empty: DiagramContent = { tables: [], relationships: [], areas: [], notes: [], enums: [], tableGroups: [], project: null };
const pack = (value: unknown) => gzipSync(strToU8(JSON.stringify(value))).slice().buffer as ArrayBuffer;

describe("cloud diagram content", () => {
  it("comes back exactly as it was saved", () => {
    expect(decodeDiagramContent(encodeDiagramContent(content))).toEqual(content);
    expect(decodeDiagramContent(encodeDiagramContent(empty))).toEqual(empty);
  });

  it("keeps fields this version doesn't know, so an older tab can't delete them", () => {
    const newer = { ...content, tables: [{ ...content.tables[0], fromTheFuture: { a: 1 } }] };
    expect(decodeDiagramContent(encodeDiagramContent(newer))).toEqual(newer);
  });

  it("stores only the diagram, not whatever else the caller's object holds", () => {
    const extra = { ...empty, name: "Shop", camera: { x: 0, y: 0, zoom: 1 } };
    expect(decodeDiagramContent(encodeDiagramContent(extra))).toEqual(empty);
  });

  it("refuses to save what it couldn't open again", () => {
    const broken = { ...content, tables: [{ ...content.tables[0], x: NaN }] };
    expect(() => encodeDiagramContent(broken)).toThrow();
  });

  it("reports a diagram that doesn't fit", () => {
    const noise = Array.from({ length: 60_000 }, () => crypto.randomUUID()).join("");
    const huge = { ...empty, notes: [{ ...content.notes[0], content: noise }] };
    expect(() => encodeDiagramContent(huge)).toThrow(DiagramTooLargeError);
  });

  it("rejects content that is damaged, malformed or from a newer format", () => {
    expect(() => decodeDiagramContent(new ArrayBuffer(0))).toThrow();
    expect(() => decodeDiagramContent(new Uint8Array(40).fill(7).buffer)).toThrow();
    expect(() => decodeDiagramContent(pack({ v: 1, ...empty, tables: [{ id: {} }] }))).toThrow();
    expect(() => decodeDiagramContent(pack({ v: 2, ...empty }))).toThrow(/newer version/);
  });

  it("doesn't unpack more than the size it checked", () => {
    const bomb = gzipSync(new Uint8Array(80 * 1024 * 1024)).slice();
    expect(() => decodeDiagramContent(bomb.buffer as ArrayBuffer)).toThrow(/too large to open/);
    new DataView(bomb.buffer).setUint32(bomb.byteLength - 4, 100, true); // claims 100 bytes
    expect(() => decodeDiagramContent(bomb.buffer as ArrayBuffer)).toThrow();
  });
});
