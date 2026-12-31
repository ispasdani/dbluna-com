import { describe, expect, it } from "vitest";
import { groupForeignKeys, type ForeignKeyRow } from "@/lib/import-foreign-keys";

const row = (id: string, table: string, from: string, to: string): ForeignKeyRow => ({
  constraint_id: id, constraint_name: "fk_order",
  source_schema: "public", source_table: table, source_col: from,
  target_schema: "sales", target_table: "orders", target_col: to,
});

describe("groupForeignKeys", () => {
  it("keeps a multi-column key as one relationship, columns paired in order", () => {
    expect(groupForeignKeys([
      row("1", "lines", "tenant", "tenant_id"),
      row("1", "lines", "order", "id"),
      row("2", "refunds", "order", "id"), // same name, another table
    ], (schema, table) => `${schema}.${table}`)).toEqual([
      { name: "fk_order", sourceTable: "public.lines", targetTable: "sales.orders", sourceColumns: ["tenant", "order"], targetColumns: ["tenant_id", "id"] },
      { name: "fk_order", sourceTable: "public.refunds", targetTable: "sales.orders", sourceColumns: ["order"], targetColumns: ["id"] },
    ]);
  });
});
