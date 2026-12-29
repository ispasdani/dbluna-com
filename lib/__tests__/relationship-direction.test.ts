import { beforeEach, describe, expect, it } from "vitest";
import { TEMPLATES } from "@/constants/templates";
import { relationshipRoles } from "@/components/diagram-sections/canvas/relationship-ends";
import { applyToolCall } from "@/lib/ai/tool-executor";
import { generateDbmlFromCanvas } from "@/lib/generator/dbml-generator";
import { generateSqlFromCanvas } from "@/lib/generator/sql-generator";
import { useCanvasStore, type Column, type Relationship, type Table } from "@/store/useCanvasStore";

const column = (id: string, name: string, isPrimaryKey = false): Column => ({
  id, name, type: "INT", isPrimaryKey, isNotNull: true, isUnique: isPrimaryKey, isAutoIncrement: false,
});
const table = (id: string, columns: Column[]): Table => ({ id, name: id, x: 0, y: 0, color: "#000", columns });

const users = table("users", [column("u_id", "id", true), column("u_code", "code")]);
const orders = table("orders", [column("o_id", "id", true), column("o_user", "user_id"), column("o_code", "code")]);

/** Which table the exported SQL puts the foreign key on. */
const fkTable = (rels: Relationship[], tables = [users, orders]) =>
  /ALTER TABLE "([^"]+)" ADD[^;]*FOREIGN KEY/.exec(generateSqlFromCanvas(tables, rels, "postgres") ?? "")?.[1];
const manyTable = (rel: Relationship) =>
  relationshipRoles(rel.cardinality).source === "many" ? rel.sourceTableId : rel.targetTableId;
const only = () => {
  const { relationships } = useCanvasStore.getState();
  expect(relationships).toHaveLength(1);
  return relationships[0];
};

describe("relationship direction", () => {
  beforeEach(() => useCanvasStore.setState({ tables: [users, orders], relationships: [], readOnly: false }));

  it.each(["One to many", "Many to one"] as const)("draws the many end where the export puts the key (%s)", (cardinality) => {
    const rel: Relationship = {
      id: "r", name: "", sourceTableId: "orders", sourceColumnId: "o_code", targetTableId: "users", targetColumnId: "u_code",
      cardinality, onUpdate: "No action", onDelete: "No action",
    };
    expect(manyTable(rel)).toBe(fkTable([rel]));
  });

  it.each([
    ["from the foreign key", "orders", "o_user", "users", "u_id"],
    ["from the primary key", "users", "u_id", "orders", "o_user"],
  ])("puts the key on orders when a line is dragged %s", (_, sourceTableId, sourceColumnId, targetTableId, targetColumnId) => {
    useCanvasStore.getState().addRelationship({ sourceTableId, sourceColumnId, targetTableId, targetColumnId });
    expect(manyTable(only())).toBe("orders");
    expect(fkTable([only()])).toBe("orders");
  });

  const fromKey = { sourceTable: "users", sourceColumn: "id", targetTable: "orders", targetColumn: "user_id" };
  const fromFk = { sourceTable: "orders", sourceColumn: "user_id", targetTable: "users", targetColumn: "id" };
  it.each([
    [{ ...fromKey, cardinality: "One to many" }],
    [{ ...fromFk, cardinality: "Many to one" }],
    [{ ...fromFk, cardinality: "One to many" }], // mislabelled; the primary key settles it
    [fromKey],
    [{ sourceTable: "users", sourceColumn: "code", targetTable: "orders", targetColumn: "code", cardinality: "One to many" }],
    [{ sourceTable: "orders", sourceColumn: "code", targetTable: "users", targetColumn: "code", cardinality: "Many to one" }],
  ])("puts the key on orders when Luna adds %j", async (input) => {
    expect(await applyToolCall("add_relationship", input)).toMatch(/^Connected/);
    expect(manyTable(only())).toBe("orders");
    expect(fkTable([only()])).toBe("orders");
  });

  it("keeps Luna's one to one", async () => {
    await applyToolCall("add_relationship", { ...fromKey, cardinality: "One to one" });
    expect(only().cardinality).toBe("One to one");
  });

  it("exports every template's foreign keys from the referencing table", () => {
    for (const template of TEMPLATES) {
      expect(template.relationships.length).toBeGreaterThan(0);
      expect(generateDbmlFromCanvas(template.tables, template.relationships), template.name).not.toMatch(/^Ref: .* < /m);
    }
  });

  it.each([
    ["the foreign key", "orders", "o_user", "users", "u_id"],
    ["the primary key", "users", "u_id", "orders", "o_user"],
  ])("exports a one to one that starts at %s from the referencing table", (_, sourceTableId, sourceColumnId, targetTableId, targetColumnId) => {
    useCanvasStore.getState().addRelationship({ sourceTableId, sourceColumnId, targetTableId, targetColumnId, cardinality: "One to one" });
    expect(fkTable([only()])).toBe("orders");
  });

  it("exports the templates' one to one keys from the referencing table", () => {
    for (const template of TEMPLATES) {
      for (const rel of template.relationships.filter((r) => r.cardinality === "One to one")) {
        const name = template.tables.find((t) => t.id === rel.sourceTableId)?.name;
        expect(fkTable([rel], template.tables), `${template.name}: ${rel.name}`).toBe(name);
      }
    }
  });
});
