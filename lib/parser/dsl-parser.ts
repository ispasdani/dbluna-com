import { Parser } from "@dbml/core";
import { qualifySqlServerTable } from "@/lib/schema-namespace";
import type {
  Table,
  Relationship,
  CanvasEnum,
  CanvasTableGroup,
  CanvasProject,
  SqlServerIndex,
  SqlServerObject,
} from "@/store/useCanvasStore";

// ─────────────────────────────────────────────────────
//  Typed structures extracted from the DBML AST
// ─────────────────────────────────────────────────────

export interface ParsedColumn {
  id: number;
  name: string;
  type: { type_name: string };
  pk: boolean;
  unique: boolean;
  not_null: boolean;
  increment: boolean;
  dbdefault?: { value: string | number | boolean };
  defaultExpression?: string;
  computedExpression?: string;
  description?: string;
  note?: { value: string };
}

/**
 * A key or index declared at table level rather than on a column — DBML`s
 * `indexes { }` block, and every SQL `CONSTRAINT ... PRIMARY KEY (...)`.
 */
export interface ParsedIndex {
  pk?: boolean;
  unique?: boolean;
  columns?: Array<{ value?: string; name?: string; type?: string }>;
}

export interface ParsedTable {
  explicitDefaultSchema?: boolean;
  id: number;
  name: string;
  schema?: { name: string };
  fields: ParsedColumn[];
  indexes?: ParsedIndex[];
  sqlServerIndexes?: SqlServerIndex[];
  description?: string;
  note?: { value: string };
}

export interface ParsedEnumValue {
  name: string;
  note?: { value: string };
}

export interface ParsedEnum {
  id: number;
  name: string;
  schema?: { name: string };
  values: ParsedEnumValue[];
  note?: { value: string };
}

export interface ParsedTableGroup {
  id: number;
  name: string;
  tables: Array<{ tableName: string; schemaName?: string }>;
}

export interface ParsedProject {
  sqlServerObjects?: SqlServerObject[];
  name: string;
  note?: string;
  databaseType?: string;
}

export interface ParsedRefEndpoint {
  tableName: string;
  schemaName?: string | null;
  fieldNames: string[];
  // "1" (one) or "*" (many) — the cardinality marker on this side of the Ref.
  relation: "1" | "*";
}

export interface ParsedRef {
  name: string | null;
  onDelete?: string;
  onUpdate?: string;
  endpoints: ParsedRefEndpoint[];
}

/**
 * Grammars `@dbml/core` can parse into the same `Database` AST. "dbml" backs
 * the Code tab; the rest back the SQL DDL importer.
 */
export type SchemaSourceFormat =
  | "dbml"
  | "postgres"
  | "mysql"
  | "mssql"
  | "oracle"
  | "snowflake";

export interface RawDbmlEndpoint {
  tableName?: string;
  schemaName?: string | null;
  fieldNames?: string[];
  relation?: string;
  fields?: Array<{
    name?: string;
    table?: { name?: string; schema?: { name?: string } };
  }>;
}

export interface RawDbmlRef {
  name?: string | null;
  onDelete?: string;
  onUpdate?: string;
  endpoints?: RawDbmlEndpoint[];
}

export interface RawDbmlTableGroup {
  id: number;
  name: string;
  tables?: Array<{
    tableName?: string;
    name?: string;
    schemaName?: string;
    schema?: { name?: string };
  }>;
}

export interface RawDbmlTable extends ParsedTable {
  token?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
}

export interface RawDbmlSchema {
  name?: string;
  tables?: RawDbmlTable[];
  enums?: ParsedEnum[];
  tableGroups?: RawDbmlTableGroup[];
  refs?: RawDbmlRef[];
}

export interface RawDbmlDatabase {
  name?: string;
  note?: string | { value?: string };
  databaseType?: string;
  schemas?: RawDbmlSchema[];
}

export interface ParsedDbmlResult {
  raw: RawDbmlDatabase; // the full database AST from @dbml/core
  project: ParsedProject | null;
  tables: ParsedTable[];
  enums: ParsedEnum[];
  tableGroups: ParsedTableGroup[];
  refs: ParsedRef[];
}

// ─────────────────────────────────────────────────────
//  Parser
// ─────────────────────────────────────────────────────

/**
 * How antlr4's console listener writes a diagnostic: `line 16:2 <message>`.
 *
 * The message quotes the offending input verbatim, and the run of characters
 * the lexer choked on can carry that line's newline along with it — a stray
 * "|" is reported as `token recognition error at: '|⏎'`. So the message has
 * to match across lines, or the diagnostic falls through to the real console
 * and resurfaces as the overlay this whole shim exists to prevent.
 */
const LEXER_ERROR_RE = /^line (\d+):(\d+) ([\s\S]+)$/;

/** Control characters spelled out, so a quoted newline stays on one line. */
const ESCAPED: Record<string, string> = {
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
};

/** A `@dbml/core` CompilerError diagnostic, as its consumers read them. */
interface RawDiagnostic {
  message: string;
  location: { start: { line: number; column: number } };
}

/**
 * `@dbml/core` builds its SQL grammars on ANTLR and strips the default error
 * listeners off the *parsers* — but not off the lexers. So a character the
 * grammar has no token for (a "•" or a smart quote pasted in from a document)
 * is only ever reported as `token recognition error at: '•'` on the console:
 * it never reaches the thrown error, so callers can't tell the user where the
 * bad character is, and in dev that bare `console.error` surfaces as a Next.js
 * error overlay for a failure the importer already handles.
 *
 * Nothing in the public API lets us hand those lexers a listener, so we catch
 * the lines at the console for the duration of the (synchronous) parse and
 * fold them into the error's `diags` alongside the parser's own diagnostics.
 */
const parseCapturingLexerErrors = (
  source: string,
  format: SchemaSourceFormat,
) => {
  const captured: RawDiagnostic[] = [];
  const consoleError = console.error;

  console.error = (...args: unknown[]) => {
    const match =
      args.length === 1 && typeof args[0] === "string"
        ? LEXER_ERROR_RE.exec(args[0])
        : null;
    if (!match) {
      consoleError(...args);
      return;
    }
    // antlr4 numbers lines from 1 and columns from 0, which is how the
    // parser's own diagnostics arrive too — pass them through unchanged.
    captured.push({
      // The quoted text lands in a single-line issue list, so keep any control
      // characters it swept up visible instead of letting them break the row.
      message: match[3].replace(/[\n\r\t]/g, (c) => ESCAPED[c]),
      location: { start: { line: Number(match[1]), column: Number(match[2]) } },
    });
  };

  try {
    return Parser.parse(source, format);
  } catch (error) {
    // A lexer error usually trips the parser as well, so these go first: they
    // name the actual offending character, where the parser only reports the
    // token it tripped over afterwards.
    if (captured.length > 0) {
      const diags = (error as { diags?: unknown }).diags;
      if (Array.isArray(diags)) diags.unshift(...captured);
      else (error as { diags?: unknown }).diags = captured;
    }
    throw error;
  } finally {
    console.error = consoleError;
  }
};

/**
 * Walks a `@dbml/core` `Database` AST into our strongly-typed shape and
 * throws on syntax errors. `format` selects the front-end grammar: "dbml" for
 * the Code tab, or a SQL dialect for the DDL importer — both produce the same
 * AST, so everything downstream (canvas mapping, docs) is shared.
 */
export const parseSchemaSource = (
  source: string,
  format: SchemaSourceFormat = "dbml",
): ParsedDbmlResult => {
  const database = parseCapturingLexerErrors(source, format);

  // ── Project ──────────────────────────────────────
  let project: ParsedProject | null = null;
  // @dbml/core flattens the `Project { ... }` block onto the database root as
  // `name` / `databaseType` / `note` (there is no `db.project`). `note` may be
  // a bare string or a `{ value }` object depending on version.
  const db = database as unknown as RawDbmlDatabase;
  if (db.name || db.note || db.databaseType) {
    const note = typeof db.note === "string" ? db.note : db.note?.value;
    project = {
      name: db.name || "Database Documentation",
      note: note || undefined,
      databaseType: db.databaseType || undefined,
    };
  }

  // ── Tables (flattened across all schemas) ─────────
  const tables: ParsedTable[] = [];
  if (db.schemas) {
    db.schemas.forEach((schema) => {
      if (schema.tables) {
        schema.tables.forEach((t) => {
          if (
            format === "dbml" &&
            schema.name === "public" &&
            typeof t.token?.start?.offset === "number" &&
            typeof t.token?.end?.offset === "number"
          ) {
            const declaration = source.slice(t.token.start.offset, t.token.end.offset);
            t.explicitDefaultSchema = /^Table\s+(?:"public"|public)\s*\./i.test(declaration);
          }
          tables.push(t);
        });
      }
    });
  }

  // ── Enums (flattened across all schemas) ──────────
  const enums: ParsedEnum[] = [];
  if (db.schemas) {
    db.schemas.forEach((schema) => {
      if (schema.enums) {
        schema.enums.forEach((e) => {
          enums.push(e);
        });
      }
    });
  }

  // ── TableGroups ───────────────────────────────────
  const tableGroups: ParsedTableGroup[] = [];
  if (db.schemas) {
    db.schemas.forEach((schema) => {
      if (schema.tableGroups) {
        schema.tableGroups.forEach((tg) => {
          tableGroups.push({
            id: tg.id,
            name: tg.name,
            // @dbml/core resolves group members to Table objects, so the
            // schema lives on `t.schema.name` (not `t.schemaName`).
            tables: (tg.tables || []).map((t) => ({
              tableName: t.tableName || t.name || "",
              schemaName: t.schemaName || t.schema?.name,
            })),
          });
        });
      }
    });
  }

  // ── Refs / relationships (flattened across all schemas) ───
  const refs: ParsedRef[] = [];
  if (db.schemas) {
    db.schemas.forEach((schema) => {
      if (schema.refs) {
        schema.refs.forEach((r) => {
          const endpoints: ParsedRefEndpoint[] = (r.endpoints || []).map(
            (e) => ({
              tableName: e.tableName ?? e.fields?.[0]?.table?.name ?? "",
              schemaName:
                e.schemaName ?? e.fields?.[0]?.table?.schema?.name ?? null,
              fieldNames:
                e.fieldNames && e.fieldNames.length
                  ? e.fieldNames
                  : (e.fields || [])
                      .map((f) => f?.name)
                      .filter((name): name is string => Boolean(name)),
              relation: e.relation === "*" ? "*" : "1",
            }),
          );
          if (
            endpoints.length === 2 &&
            endpoints.every((ep) => ep.tableName && ep.fieldNames.length)
          ) {
            refs.push({
              name: r.name ?? null,
              onDelete: r.onDelete ?? undefined,
              onUpdate: r.onUpdate ?? undefined,
              endpoints,
            });
          }
        });
      }
    });
  }

  return {
    raw: db,
    project,
    tables,
    enums,
    tableGroups,
    refs,
  };
};

/**
 * Parses a DBML string and returns a strongly-typed, enriched result.
 * Handles errors gracefully and returns null if parsing fails.
 */
export const parseDbml = (dbmlString: string): ParsedDbmlResult | null => {
  if (!dbmlString || dbmlString.trim() === "") return null;

  try {
    return parseSchemaSource(dbmlString, "dbml");
  } catch (error) {
    // A syntax error here is expected: while the user types in the Code tab the
    // DBML is transiently invalid on almost every keystroke. @dbml/core throws a
    // `CompilerError` (carrying a `diags` array) for those, and the CodeMirror
    // linter already surfaces them in the editor gutter — so swallow them
    // silently. Never use `console.error`: Next.js's dev overlay promotes it to
    // a full-screen "Console Error" popup. Only warn on genuinely unexpected
    // failures (e.g. a bug in our own AST walking above).
    const isSyntaxError =
      error != null && typeof error === "object" && "diags" in error;
    if (!isSyntaxError) {
      console.warn("Unexpected error while parsing DBML:", error);
    }
    return null;
  }
};

// ─────────────────────────────────────────────────────
//  Parsed DBML → Canvas mapping
// ─────────────────────────────────────────────────────

// @dbml/core assigns tables without an explicit schema to the "public" schema.
// We must not fold that synthetic prefix into canvas table names, otherwise a
// plain `Table users {}` would become "public.users".
const DEFAULT_PARSE_SCHEMA = "public";

const DEFAULT_TABLE_COLOR = "#6366f1";

export interface ParsedToCanvasOptions {
  /** Current canvas tables — used to preserve ids, positions, colors and lock state by name. */
  existingTables: Table[];
  /** World-space anchor for laying out brand-new tables (typically the viewport center). */
  originX: number;
  originY: number;
  /**
   * Lowercased names of enums declared in the same DBML document.
   * When a column type matches an enum name (case-insensitively) its authored
   * casing is preserved rather than uppercased, so `order_status` round-trips
   * as `order_status` instead of `ORDER_STATUS`. Build this from the
   * `parsed.enums` array and pass it alongside `existingTables`.
   */
  knownEnumNames?: Set<string>;
}

/**
 * Reconstructs the canvas table name from a parsed table, re-attaching the
 * schema prefix (e.g. "dbo.Users") that `generateDbmlFromCanvas` emits as
 * `Table "dbo"."Users"`. Tables in the synthetic "public" schema stay unqualified.
 */
const qualifiedTableName = (table: ParsedTable): string => {
  const schema = table.schema?.name;
  return schema && (schema !== DEFAULT_PARSE_SCHEMA || table.explicitDefaultSchema)
    ? qualifySqlServerTable(schema, table.name)
    : table.name;
};

/**
 * Maps parsed DBML tables onto canvas `Table[]`. Existing tables (matched by
 * name) keep their id, position, color and lock state so the diagram doesn't
 * jump; new tables are staggered outward from the supplied origin so they're
 * immediately visible. Columns likewise preserve ids when matched by name.
 */
export const parsedTablesToCanvasTables = (
  parsedTables: ParsedTable[],
  { existingTables, originX, originY, knownEnumNames }: ParsedToCanvasOptions,
): Table[] => {
  return parsedTables.map((dbTable, index) => {
    const name = qualifiedTableName(dbTable);
    const existingTable = existingTables.find((t) => t.name === name);

    const keyFields = dbTable.indexes?.find((index) => index.pk)?.columns;
    const primaryKey = keyFields?.map((field) => field.value ?? field.name)
      .filter((name): name is string => name !== undefined);
    const columns = dbTable.fields.map((field) => {
      const existingCol = existingTable?.columns.find(
        (c) => c.name === field.name,
      );
      return {
        id: existingCol?.id ?? crypto.randomUUID(),
        name: field.name,
        // Enum types must preserve their authored casing so a column typed
        // `order_status` matches the enum of the same name after a round-trip.
        // Standard SQL primitive types are uppercased for consistency.
        type: knownEnumNames?.has(field.type.type_name.toLowerCase())
          ? field.type.type_name
          : field.type.type_name.toUpperCase(),
        isPrimaryKey: Boolean(field.pk || primaryKey?.includes(field.name)),
        isNotNull: field.not_null || false,
        isUnique: field.unique || false,
        isAutoIncrement: field.increment || false,
        description: existingCol?.description,
        defaultExpression: existingCol?.defaultExpression,
        computedExpression: existingCol?.computedExpression,
      };
    });

    const columnNames = new Set(columns.map((column) => column.name));
    const sqlServerIndexes = existingTable?.sqlServerIndexes?.filter((index) =>
      [...index.columns, ...index.includedColumns].every((name) => columnNames.has(name)),
    );

    // Use nullish coalescing (??) so x=0 / y=0 are treated as valid positions.
    const defaultX = originX - 110 + index * 40;
    const defaultY = originY - 60 + index * 40;

    return {
      id: existingTable?.id ?? crypto.randomUUID(),
      name: existingTable?.name ?? name,
      x: existingTable?.x ?? defaultX,
      y: existingTable?.y ?? defaultY,
      color: existingTable?.color ?? DEFAULT_TABLE_COLOR,
      isLocked: existingTable?.isLocked ?? false,
      // A `Note:` authored in the DBML wins; otherwise keep any existing comment.
      comment: noteText(dbTable.note) ?? existingTable?.comment,
      description: existingTable?.description,
      ...(sqlServerIndexes?.length && { sqlServerIndexes }),
      ...(primaryKey?.length && { primaryKey }),
      columns,
    };
  });
};

// ─────────────────────────────────────────────────────
//  Parsed refs → Canvas relationships
// ─────────────────────────────────────────────────────

const qualifiedNameFromParts = (
  tableName: string,
  schemaName?: string | null,
): string =>
  schemaName && schemaName !== DEFAULT_PARSE_SCHEMA
    ? `${schemaName}.${tableName}`
    : tableName;

const REF_ACTION_MAP: Record<string, Relationship["onDelete"]> = {
  cascade: "Cascade",
  restrict: "Restrict",
  "set null": "Set null",
  "set default": "Set default",
  "no action": "No action",
};

const mapRefAction = (value?: string): Relationship["onDelete"] =>
  REF_ACTION_MAP[(value ?? "").toLowerCase()] ?? "No action";

const relKey = (
  r: Pick<
    Relationship,
    "sourceTableId" | "sourceColumnId" | "targetTableId" | "targetColumnId" | "sourceColumnIds" | "targetColumnIds"
  >,
) =>
  JSON.stringify([r.sourceTableId, r.sourceColumnIds ?? [r.sourceColumnId], r.targetTableId, r.targetColumnIds ?? [r.targetColumnId]]);

/**
 * Maps parsed DBML `Ref:` lines onto canvas `Relationship[]`, resolving each
 * endpoint's table/column against `canvasTables` (which must already be the
 * freshly-parsed set, so ids line up). Existing relationships are matched by
 * their four endpoint ids so ids and manual names survive a round-trip; refs
 * that don't resolve to real columns are dropped (the linter surfaces the
 * underlying DBML error separately).
 */
export const parsedRefsToCanvasRelationships = (
  parsedRefs: ParsedRef[],
  canvasTables: Table[],
  existingRelationships: Relationship[],
): Relationship[] => {
  const tablesByName = new Map(canvasTables.map((t) => [t.name, t]));
  const existingByKey = new Map(
    existingRelationships.map((r) => [relKey(r), r]),
  );

  const resolve = (ep: ParsedRefEndpoint) => {
    const table = (ep.schemaName ? tablesByName.get(qualifySqlServerTable(ep.schemaName, ep.tableName)) : undefined)
      ?? tablesByName.get(qualifiedNameFromParts(ep.tableName, ep.schemaName));
    if (!table) return null;
    const columns = ep.fieldNames.map((name) => table.columns.find((column) => column.name === name));
    if (!columns.length || !columns.every((column) => column !== undefined)) return null;
    return { tableId: table.id, columnIds: columns.map((column) => column.id) };
  };

  const out: Relationship[] = [];
  const seen = new Set<string>();

  for (const ref of parsedRefs) {
    const [srcEp, tgtEp] = ref.endpoints;
    const src = resolve(srcEp);
    const tgt = resolve(tgtEp);
    if (!src || !tgt || src.columnIds.length !== tgt.columnIds.length) continue;

    const endpointIds = {
      sourceTableId: src.tableId,
      sourceColumnId: src.columnIds[0],
      ...(src.columnIds.length > 1 && { sourceColumnIds: src.columnIds }),
      targetTableId: tgt.tableId,
      targetColumnId: tgt.columnIds[0],
      ...(tgt.columnIds.length > 1 && { targetColumnIds: tgt.columnIds }),
    };
    const key = relKey(endpointIds);
    if (seen.has(key)) continue;
    seen.add(key);

    // "*" on the source side + "1" on the target = "One to many"; the mirror
    // is "Many to one"; "1"/"1" is "One to one". "*"/"*" has no canvas
    // equivalent — fall back to "One to many".
    let cardinality: Relationship["cardinality"] = "One to many";
    if (srcEp.relation === "1" && tgtEp.relation === "*")
      cardinality = "Many to one";
    else if (srcEp.relation === "1" && tgtEp.relation === "1")
      cardinality = "One to one";

    const existing = existingByKey.get(key);
    out.push({
      id: existing?.id ?? crypto.randomUUID(),
      name: ref.name ?? existing?.name ?? "",
      ...endpointIds,
      cardinality,
      onUpdate: mapRefAction(ref.onUpdate),
      onDelete: mapRefAction(ref.onDelete),
    });
  }

  return out;
};

export interface CanvasSchemaMeta {
  enums: CanvasEnum[];
  tableGroups: CanvasTableGroup[];
  project: CanvasProject | null;
}

const qualifiedGroupRef = (ref: {
  tableName: string;
  schemaName?: string;
}): string => {
  const schema = ref.schemaName;
  return schema && schema !== DEFAULT_PARSE_SCHEMA
    ? `${schema}.${ref.tableName}`
    : ref.tableName;
};

// @dbml/core is inconsistent: notes arrive as a bare string in some places and
// as a `{ value }` object in others. Normalize to a plain string | undefined.
const noteText = (note: unknown): string | undefined => {
  if (typeof note === "string") return note;
  if (note && typeof note === "object" && "value" in note) {
    return (note as { value?: string }).value;
  }
  return undefined;
};

export interface ParsedToCanvasMetaOptions {
  /** Current canvas enums — used to preserve ids by name across a re-parse. */
  existingEnums?: CanvasEnum[];
  /** Current canvas table groups — used to preserve ids by name across a re-parse. */
  existingTableGroups?: CanvasTableGroup[];
}

/**
 * Maps the documentation-oriented parts of a parsed DBML result (enums, table
 * groups, project note) onto the canvas model shapes so they can be stored and
 * re-generated. Table/group names use the same schema-qualification rules as
 * `parsedTablesToCanvasTables`.
 *
 * Enum and table-group ids are preserved by name when the caller passes the
 * current canvas values, mirroring how `parsedTablesToCanvasTables` preserves
 * table/column ids. Without that, every re-parse (the Code tab re-parses on a
 * 400ms debounce) minted fresh uuids, which churned the cloud-autosave payload
 * signature into pushing semantically-identical schemas. Omitting the options
 * keeps the original always-fresh-id behavior.
 */
export const parsedToCanvasSchemaMeta = (
  parsed: ParsedDbmlResult,
  {
    existingEnums = [],
    existingTableGroups = [],
  }: ParsedToCanvasMetaOptions = {},
): CanvasSchemaMeta => {
  const enums: CanvasEnum[] = parsed.enums.map((en) => ({
    id:
      existingEnums.find((e) => e.name === en.name)?.id ?? crypto.randomUUID(),
    name: en.name,
    note: noteText(en.note),
    values: en.values.map((val) => ({
      name: val.name,
      note: noteText(val.note),
    })),
  }));

  const tableGroups: CanvasTableGroup[] = parsed.tableGroups.map((group) => ({
    id:
      existingTableGroups.find((g) => g.name === group.name)?.id ??
      crypto.randomUUID(),
    name: group.name,
    tableNames: group.tables.map(qualifiedGroupRef),
  }));

  const project: CanvasProject | null = parsed.project
    ? {
        name: parsed.project.name,
        databaseType: parsed.project.databaseType,
        note: parsed.project.note,
      }
    : null;

  return { enums, tableGroups, project };
};
