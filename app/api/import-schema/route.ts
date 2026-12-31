import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { fetchMutation, fetchQuery } from "convex/nextjs";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { EDITING_GATE_ENABLED } from "@/lib/feature-flags";
import { groupForeignKeys, type ForeignKeyRow, type ImportedForeignKey } from "@/lib/import-foreign-keys";
import { resolvePublicHost, validatePort } from "@/lib/network-guard";

type Engine = "postgresql" | "sqlserver";

interface ImportSchemaBody {
  engine: Engine;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

interface ResolvedConnection {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  serverName?: string;
}

interface ColumnInfo {
  name: string;
  type: string;
  isPk: boolean;
  isNotNull: boolean;
}

interface TableInfo {
  name: string;
  columns: ColumnInfo[];
}

interface PostgresColumnRow {
  table_schema: string;
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  is_pk: boolean;
}

interface SqlServerColumnRow {
  schema_name: string;
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: boolean;
  is_pk: boolean | number;
}

interface PgClientLike {
  connect(): Promise<void>;
  query<T>(text: string): Promise<{ rows: T[] }>;
  end(): Promise<void>;
  on(event: "error", listener: (err: Error) => void): unknown;
}

interface PgModule {
  Client: new (config: Record<string, unknown>) => PgClientLike;
}

const formatPostgresTableName = (schema: string, table: string) =>
  schema === "public" ? table : `${schema}.${table}`;

// ─── PostgreSQL ───────────────────────────────────────────────────────────────
async function fetchPostgresSchema(
  conn: ResolvedConnection,
  isProduction: boolean,
): Promise<{ tables: TableInfo[]; relationships: ImportedForeignKey[] }> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Client } = require("pg") as PgModule;
  const client = new Client({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database: conn.database,
    connectionTimeoutMillis: 8000,
    statement_timeout: 10000,
    ssl: isProduction
      ? {
          rejectUnauthorized: true,
          ...(conn.serverName ? { servername: conn.serverName } : {}),
        }
      : undefined,
  });
  // A server that drops the connection makes pg emit "error" as well as reject
  // the query. Unhandled, that event is an uncaught exception; the rejection
  // already reports the failure.
  client.on("error", () => {});
  await client.connect();

  try {
    // Keys come from pg_catalog: information_schema hides constraints from a
    // login that can only read the tables, which is the login to import with.
    const { rows } = await client.query<PostgresColumnRow>(
      `SELECT
         c.table_schema,
         c.table_name,
         c.column_name,
         c.udt_name          AS data_type,
         c.is_nullable,
         CASE WHEN pk.column_name IS NOT NULL THEN true ELSE false END AS is_pk
       FROM information_schema.columns c
       LEFT JOIN (
         SELECT n.nspname::text AS table_schema, t.relname::text AS table_name, a.attname::text AS column_name
         FROM pg_catalog.pg_constraint con
         JOIN pg_catalog.pg_class t ON t.oid = con.conrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
         JOIN pg_catalog.pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
         WHERE con.contype = 'p'
       ) pk
         ON pk.table_schema = c.table_schema
        AND pk.table_name   = c.table_name
        AND pk.column_name  = c.column_name
       WHERE c.table_schema <> 'information_schema'
         AND left(c.table_schema::text, 3) <> 'pg_'
         AND left(c.table_name::text, 3) <> 'pg_'
       ORDER BY c.table_schema, c.table_name, c.ordinal_position`,
    );
    const tables = groupColumns(
      rows.map((r) => ({
        table_name: formatPostgresTableName(r.table_schema, r.table_name),
        column_name: r.column_name,
        data_type: r.data_type,
        is_nullable: r.is_nullable === "YES" ? "YES" : "NO",
        is_pk: r.is_pk ? 1 : 0,
      })),
    );

    const relRes = await client.query<ForeignKeyRow>(
      `SELECT
          con.oid::text   AS constraint_id,
          con.conname     AS constraint_name,
          sn.nspname      AS source_schema,
          st.relname      AS source_table,
          sa.attname      AS source_col,
          tn.nspname      AS target_schema,
          tt.relname      AS target_table,
          ta.attname      AS target_col
       FROM pg_catalog.pg_constraint con
       CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(source_attnum, target_attnum, ord)
       JOIN pg_catalog.pg_class st ON st.oid = con.conrelid
       JOIN pg_catalog.pg_namespace sn ON sn.oid = st.relnamespace
       JOIN pg_catalog.pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = k.source_attnum
       JOIN pg_catalog.pg_class tt ON tt.oid = con.confrelid
       JOIN pg_catalog.pg_namespace tn ON tn.oid = tt.relnamespace
       JOIN pg_catalog.pg_attribute ta ON ta.attrelid = con.confrelid AND ta.attnum = k.target_attnum
       WHERE con.contype = 'f'
         AND sn.nspname <> 'information_schema'
         AND left(sn.nspname::text, 3) <> 'pg_'
       ORDER BY sn.nspname, st.relname, con.conname, con.oid, k.ord`,
    );

    const relationships = groupForeignKeys(relRes.rows, formatPostgresTableName);

    return { tables, relationships };
  } finally {
    await client.end();
  }
}

// ─── SQL Server ───────────────────────────────────────────────────────────────
async function fetchSqlServerSchema(
  conn: ResolvedConnection,
  isProduction: boolean,
): Promise<{ tables: TableInfo[]; relationships: ImportedForeignKey[] }> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sql = require("mssql");

  const config = {
    user: conn.user,
    password: conn.password,
    server: conn.host,
    port: conn.port,
    database: conn.database,
    connectionTimeout: 8000,
    requestTimeout: 10000,
    options: {
      encrypt: isProduction,
      trustServerCertificate: !isProduction,
      ...(conn.serverName ? { serverName: conn.serverName } : {}),
    },
  };

  // Never `sql.connect()`: it returns one process-wide pool to every caller, so
  // two people importing at once would both get the first one's database.
  const pool = new sql.ConnectionPool(config);
  pool.on("error", () => {});
  await pool.connect();
  try {
    // The primary key's own index, not index 1: that is the clustered index,
    // which can be on other columns.
    const { recordset } = (await pool.request().query(`
      SELECT 
          s.name AS schema_name,
          t.name AS table_name,
          c.name AS column_name,
          ty.name AS data_type,
          c.is_nullable,
          CAST(CASE WHEN ic.column_id IS NULL THEN 0 ELSE 1 END AS BIT) AS is_pk
      FROM sys.tables t
      JOIN sys.schemas s ON t.schema_id = s.schema_id
      JOIN sys.columns c ON t.object_id = c.object_id
      JOIN sys.types ty ON c.user_type_id = ty.user_type_id
      LEFT JOIN sys.indexes pk ON pk.object_id = t.object_id AND pk.is_primary_key = 1
      LEFT JOIN sys.index_columns ic ON ic.object_id = pk.object_id AND ic.index_id = pk.index_id AND ic.column_id = c.column_id
      WHERE t.is_ms_shipped = 0
      ORDER BY s.name, t.name, c.column_id
    `)) as { recordset: SqlServerColumnRow[] };

    const tables = groupColumns(
      recordset.map((r) => ({
        table_name: `[${r.schema_name}].[${r.table_name}]`,
        column_name: r.column_name,
        data_type: r.data_type,
        is_nullable: r.is_nullable ? "YES" : "NO",
        is_pk: r.is_pk ? 1 : 0,
      })),
    );

    const relRes = (await pool.request().query(`
      SELECT 
          CAST(fk.object_id AS VARCHAR(20)) AS constraint_id,
          fk.name AS constraint_name,
          s1.name AS source_schema,
          t1.name AS source_table,
          c1.name AS source_col,
          s2.name AS target_schema,
          t2.name AS target_table,
          c2.name AS target_col
      FROM sys.foreign_keys fk
      JOIN sys.tables t1 ON fk.parent_object_id = t1.object_id
      JOIN sys.schemas s1 ON t1.schema_id = s1.schema_id
      JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
      JOIN sys.columns c1 ON fkc.parent_object_id = c1.object_id AND fkc.parent_column_id = c1.column_id
      JOIN sys.tables t2 ON fk.referenced_object_id = t2.object_id
      JOIN sys.schemas s2 ON t2.schema_id = s2.schema_id
      JOIN sys.columns c2 ON fkc.referenced_object_id = c2.object_id AND fkc.referenced_column_id = c2.column_id
      ORDER BY s1.name, t1.name, fk.name, fk.object_id, fkc.constraint_column_id
    `)) as { recordset: ForeignKeyRow[] };

    const relationships = groupForeignKeys(
      relRes.recordset,
      (schema, table) => `[${schema}].[${table}]`,
    );

    return { tables, relationships };
  } finally {
    await pool.close();
  }
}

// ─── Shared column grouper ────────────────────────────────────────────────────
function groupColumns(
  rows: {
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    is_pk: number | boolean;
  }[],
): TableInfo[] {
  const map = new Map<string, TableInfo>();
  for (const row of rows) {
    if (!map.has(row.table_name)) {
      map.set(row.table_name, { name: row.table_name, columns: [] });
    }
    map.get(row.table_name)!.columns.push({
      name: row.column_name,
      type: row.data_type.toUpperCase(),
      isPk: Boolean(row.is_pk),
      isNotNull: row.is_nullable === "NO",
    });
  }
  return Array.from(map.values());
}

// ─── Route handler ────────────────────────────────────────────────────────────
// This route makes the server open a connection to a host the caller names.
// Alongside proxy.ts's middleware auth check, it enforces defense-in-depth:
// signed in, Pro (matching the Import menu), validated host/port, and in
// production only a public address — pinned to the resolved IP with TLS + SNI.
export async function POST(req: NextRequest) {
  const { userId, getToken } = await auth();
  if (!userId) {
    return NextResponse.json(
      { success: false, error: "Sign in to import a schema." },
      { status: 401 },
    );
  }

  // Mirrors canEditCanvas on /d/[id]: with the gate off, every signed-in user
  // has Pro capabilities and may import.
  const token = (await getToken({ template: "convex" })) ?? undefined;
  if (EDITING_GATE_ENABLED) {
    const { isPro } = await fetchQuery(api.users.getCurrentUserPlan, {}, { token });
    if (!isPro) {
      return NextResponse.json(
        { success: false, error: "Upgrade to Pro to import from a database." },
        { status: 403 },
      );
    }
  }

  let body: Partial<ImportSchemaBody>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const { engine } = body;
  if (engine !== "postgresql" && engine !== "sqlserver") {
    return NextResponse.json(
      { success: false, error: `Unsupported engine: ${String(engine ?? "")}` },
      { status: 400 },
    );
  }

  if (
    typeof body.host !== "string" ||
    !body.host.trim() ||
    typeof body.user !== "string" ||
    !body.user.trim() ||
    typeof body.database !== "string" ||
    !body.database.trim() ||
    typeof body.password !== "string"
  ) {
    return NextResponse.json(
      { success: false, error: "Host, user, password, and database are required." },
      { status: 400 },
    );
  }

  let port: number;
  try {
    port = validatePort(body.port);
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Invalid port." },
      { status: 400 },
    );
  }

  // Counted before any lookup or connection: the route answers whether a host
  // and port responded, so unlimited it would scan the internet from our IP
  // (lib/rate-limits.ts).
  try {
    await fetchMutation(api.users.noteDatabaseImport, {}, { token });
  } catch (err) {
    const rateLimited =
      err instanceof ConvexError &&
      typeof err.data === "object" &&
      err.data !== null &&
      (err.data as { code?: unknown }).code === "RATE_LIMITED";
    return NextResponse.json(
      {
        success: false,
        error: rateLimited
          ? "Too many database imports in the last hour. Try again later."
          : "Could not start the import right now.",
      },
      { status: rateLimited ? 429 : 503 },
    );
  }

  const isProduction = process.env.NODE_ENV === "production";
  let resolvedHost = body.host.trim();
  let serverName: string | undefined;

  // In production, refuse private/internal/metadata targets and pin the
  // connection to the resolved public IP to prevent SSRF and DNS rebinding.
  // Local dev keeps localhost working so developers can import local DBs.
  if (isProduction) {
    try {
      const resolved = await resolvePublicHost(resolvedHost);
      resolvedHost = resolved.address;
      serverName = resolved.serverName;
    } catch (err) {
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Invalid host." },
        { status: 400 },
      );
    }
  }

  const conn: ResolvedConnection = {
    host: resolvedHost,
    port,
    user: body.user.trim(),
    password: body.password,
    database: body.database.trim(),
    serverName,
  };

  try {
    const result =
      engine === "postgresql"
        ? await fetchPostgresSchema(conn, isProduction)
        : await fetchSqlServerSchema(conn, isProduction);

    return NextResponse.json({
      success: true,
      tables: result.tables,
      relationships: result.relationships,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Cannot find module")) {
      return NextResponse.json(
        {
          success: false,
          error: "Database import driver is unavailable on this server.",
        },
        { status: 500 },
      );
    }
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
