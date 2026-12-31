import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";
import { z } from "zod";
import type { DiagramData } from "@/store/useCanvasStore";

// How a cloud diagram's contents are stored: gzipped JSON in one bytes field.
// Convex caps a document at 1 MiB, which a large SQL Server schema nearly fills
// as plain fields; compressed it takes about a fifth. Convex can't validate what
// it can't read, so both ends check the shape here instead.
//
// Synchronous on purpose: closing the tab sends the last edits, and waiting for
// an async compressor there would lose the moment.

export type DiagramContent = Pick<
  DiagramData,
  "tables" | "notes" | "areas" | "relationships" | "enums" | "tableGroups" | "project"
>;

/** Leaves room under Convex's 1 MiB document limit for the row's other fields. */
export const MAX_CONTENT_BYTES = 1_000_000;
/** Unpacked. Stops a tiny hostile upload from filling a collaborator's memory. */
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;
const FORMAT = 1;

export class DiagramTooLargeError extends Error {
  constructor() {
    super("This diagram is too large to save to the cloud. It stays saved on this device.");
    this.name = "DiagramTooLargeError";
  }
}

const str = z.string();
const num = z.number();
const bool = z.boolean();
const optStr = str.optional();
const strs = z.array(str);
const box = { id: str, x: num, y: num, width: num, height: num, title: str, color: str, isLocked: bool };

// Loose: a field this version doesn't know must survive being opened and saved
// by it, or an old tab would silently delete what a newer one wrote.
const sqlServerObject = z.looseObject({
  kind: z.enum(["Type", "Procedure", "Function", "Trigger", "Sequence", "Synonym"]).optional(),
  schema: optStr,
  name: str,
  definition: optStr,
  description: optStr,
  dependencies: strs,
});
const action = z.enum(["No action", "Restrict", "Cascade", "Set null", "Set default"]);

const contentSchema: z.ZodType<DiagramContent> = z.looseObject({
  tables: z.array(z.looseObject({
    id: str, name: str, x: num, y: num, color: str,
    isLocked: bool.optional(), comment: optStr, description: optStr,
    primaryKey: strs.optional(),
    sqlServerIndexes: z.array(z.looseObject({
      name: str, kind: z.enum(["index", "unique constraint"]),
      columns: strs, includedColumns: strs, unique: bool, filter: optStr,
    })).optional(),
    columns: z.array(z.looseObject({
      id: str, name: str, type: str,
      isPrimaryKey: bool, isNotNull: bool, isUnique: bool, isAutoIncrement: bool,
      defaultExpression: optStr, computedExpression: optStr, description: optStr,
    })),
  })),
  relationships: z.array(z.looseObject({
    id: str, name: str,
    sourceTableId: str, sourceColumnId: str, targetTableId: str, targetColumnId: str,
    sourceColumnIds: strs.optional(), targetColumnIds: strs.optional(),
    cardinality: z.enum(["One to one", "One to many", "Many to one"]),
    onUpdate: action, onDelete: action,
  })),
  areas: z.array(z.looseObject({ ...box, zIndex: num })),
  notes: z.array(z.looseObject({ ...box, content: str })),
  enums: z.array(z.looseObject({
    id: str, name: str, note: optStr,
    values: z.array(z.looseObject({ name: str, note: optStr })),
  })),
  tableGroups: z.array(z.looseObject({ id: str, name: str, tableNames: strs })),
  project: z.looseObject({
    name: optStr, databaseType: optStr, note: optStr,
    sqlServerViews: z.array(sqlServerObject).optional(),
    sqlServerObjects: z.array(sqlServerObject).optional(),
  }).nullable(),
});

/** Throws rather than store something that couldn't be opened again. */
export function encodeDiagramContent(source: DiagramContent): ArrayBuffer {
  const { tables, notes, areas, relationships, enums, tableGroups, project } = source;
  const content = contentSchema.parse({ tables, notes, areas, relationships, enums, tableGroups, project });
  const packed = gzipSync(strToU8(JSON.stringify({ v: FORMAT, ...content })), { mtime: 0 });
  if (packed.byteLength > MAX_CONTENT_BYTES) throw new DiagramTooLargeError();
  return packed.slice().buffer;
}

/** Throws on anything that isn't a diagram this version can read. */
export function decodeDiagramContent(data: ArrayBuffer): DiagramContent {
  if (data.byteLength < 18) throw new Error("Unreadable diagram content.");
  // gzip ends with the unpacked size. Checking it first, and unpacking into a
  // buffer of exactly that size, means a lie about it can't allocate more.
  const size = new DataView(data).getUint32(data.byteLength - 4, true);
  if (size > MAX_UNPACKED_BYTES) throw new Error("Diagram content is too large to open.");
  const { v, ...rest } = JSON.parse(strFromU8(gunzipSync(new Uint8Array(data), { out: new Uint8Array(size) })));
  if (v !== FORMAT) throw new Error("This diagram was saved by a newer version of DBLuna. Reload the page.");
  return contentSchema.parse(rest);
}
