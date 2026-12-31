import JSZip from "jszip";
import { expect, it } from "vitest";
import { readBacpacFile } from "@/lib/parser/bacpac-file";
import { searchDocs } from "@/lib/docs-search";
import { generateDocsMarkdown } from "@/lib/generator/docs-markdown";
import { parseDiagramEnvelope } from "@/lib/diagram-envelope";
import { generateDbmlFromCanvas } from "@/lib/generator/dbml-generator";
import { parseDbml, parsedRefsToCanvasRelationships, parsedTablesToCanvasTables } from "@/lib/parser/dsl-parser";
import type { Relationship, Table } from "@/store/useCanvasStore";

const zipOf = (name: string, content: string) =>
  new JSZip().file(name, content).generateAsync({ type: "uint8array", compression: "DEFLATE" });
const parseBacpacModel = async ([xml]: [string]) => readBacpacFile(await zipOf("model.xml", xml));

it("resolves ordered foreign keys and descriptions before their table declarations", async () => {
  const model = await parseBacpacModel([`<DataSchemaModel><Model>
    <Element Type="SqlForeignKeyConstraint" Name="[sales].[FK_Orders]">
      <Property Name="DeleteAction" Value="1"/>
      <Relationship Name="Columns"><Entry><References Name="[sales].[Orders].[Tenant]"/></Entry><Entry><References Name="[sales].[Orders].[Id]"/></Entry></Relationship>
      <Relationship Name="ForeignColumns"><Entry><References Name="[archive].[Orders].[Tenant]"/></Entry><Entry><References Name="[archive].[Orders].[Id]"/></Entry></Relationship>
    </Element>
    <Element Type="SqlPrimaryKeyConstraint" Name="[archive].[PK_Orders]">
      <Relationship Name="ColumnSpecifications"><Entry><Element Type="SqlIndexedColumnSpecification">
        <Relationship Name="Column"><Entry><References Name="[archive].[Orders].[Tenant]"/></Entry></Relationship>
      </Element></Entry><Entry><Element Type="SqlIndexedColumnSpecification">
        <Relationship Name="Column"><Entry><References Name="[archive].[Orders].[Id]"/></Entry></Relationship>
      </Element></Entry></Relationship>
    </Element>
    <Element Type="SqlExtendedProperty" Name="[sales].[Orders].[Id].[MS_Description]">
      <Property Name="Value"><Value><![CDATA[External order identifier]]></Value></Property>
      <Relationship Name="Host"><Entry><References Name="[sales].[Orders].[Id]"/></Entry></Relationship>
    </Element>
    ${["sales", "archive"].map(schema => `<Element Type="SqlTable" Name="[${schema}].[Orders]"><Relationship Name="Columns">
      <Entry><Element Type="SqlSimpleColumn" Name="[${schema}].[Orders].[Id]">
        <Relationship Name="TypeSpecifier"><Entry><Element Type="SqlTypeSpecifier">
          <Property Name="Precision" Value="19"/><Property Name="Scale" Value="4"/>
          <Relationship Name="Type"><Entry><References Name="[decimal]" ExternalSource="BuiltIns"/></Entry></Relationship>
        </Element></Entry></Relationship>
      </Element></Entry>
      <Entry><Element Type="SqlSimpleColumn" Name="[${schema}].[Orders].[Tenant]">
        <Relationship Name="Type"><Entry><References Name="[int]" ExternalSource="BuiltIns"/></Entry></Relationship>
      </Element></Entry></Relationship></Element>`).join("")}
    </Model></DataSchemaModel>`]);

  expect(model.tables[0].columns[0]).toMatchObject({
    name: "Id", type: "decimal(19,4)", description: "External order identifier",
  });
  expect(model.tables[1].primaryKey).toEqual(["Tenant", "Id"]);
  expect(model.relationships[0]).toMatchObject({
    sourceTable: "sales.Orders", targetTable: "archive.Orders",
    sourceColumns: ["Tenant", "Id"], targetColumns: ["Tenant", "Id"],
    onUpdate: "No action", onDelete: "Cascade",
  });

  const tables: Table[] = model.tables.map((table) => ({
    id: table.name, name: table.name, primaryKey: table.primaryKey, x: 0, y: 0, color: "#000",
    columns: table.columns.map(column => ({
      ...column, id: column.name, isPrimaryKey: column.isPk,
    })),
  }));
  const relationship: Relationship = {
    id: "fk", name: "FK_Orders", sourceTableId: "sales.Orders", targetTableId: "archive.Orders",
    sourceColumnId: "Tenant", targetColumnId: "Tenant",
    sourceColumnIds: ["Tenant", "Id"], targetColumnIds: ["Tenant", "Id"],
    cardinality: "One to many", onUpdate: "No action", onDelete: "Cascade",
  };
  const dbml = generateDbmlFromCanvas(tables, [relationship], { includeDescriptions: true });
  expect(dbml).toContain("External order identifier");
  const parsed = parseDbml(dbml);
  expect(parsed).not.toBeNull();
  expect(parsed!.tables.find(table => table.schema?.name === "archive")?.indexes?.[0]?.pk).toBe(true);
  expect(parsedRefsToCanvasRelationships(parsed!.refs, tables, [relationship])).toEqual([relationship]);
});

it("rejects malformed model XML", async () => {
  await expect(parseBacpacModel(["<Model><Element></Model>"])).rejects.toThrow();
});

it("imports a view-only model and documents its available SQL and dependencies", async () => {
  const model = await parseBacpacModel([`<Model>
    <Element Type="SqlView" Name="[sales].[OpenOrders]">
      <Property Name="SelectStatement"><Value><![CDATA[SELECT Id FROM sales.Orders WHERE Closed = 0]]></Value></Property>
      <Relationship Name="BodyDependencies"><Entry><References Name="[sales].[Orders]"/></Entry></Relationship>
    </Element>
    <Element Type="SqlExtendedProperty" Name="[sales].[OpenOrders].[MS_Description]">
      <Property Name="Value" Value="Orders awaiting fulfillment"/>
    </Element>
  </Model>`]);

  expect(model.tables).toEqual([]);
  expect(model.objects).toEqual([{
    schema: "sales", name: "OpenOrders", description: "Orders awaiting fulfillment",
    definition: "SELECT Id FROM sales.Orders WHERE Closed = 0", dependencies: ["sales.Orders"],
  }]);
  expect(searchDocs([], [], "closed = 0", "sales", "View", model.objects)[0]?.name).toBe("sales.OpenOrders");
  const parsed = parseDbml(generateDbmlFromCanvas([], [], { project: { databaseType: "SQL Server" } }))!;
  parsed.project = { ...parsed.project!, sqlServerObjects: model.objects };
  expect(generateDocsMarkdown(parsed)).toContain("**Dependencies** sales.Orders");
});

it("inventories supported SQL Server object kinds and reports unsupported constraints", async () => {
  const types = ["SqlUserDefinedDataType", "SqlProcedure", "SqlScalarFunction", "SqlDmlTrigger", "SqlSequence", "SqlSynonym"];
  const model = await parseBacpacModel([
    "<Model>" + types.map(type => '<Element Type="' + type + '" Name="[dbo].[' + type + ']"/>').join("") +
    '<Element Type="SqlCheckConstraint" Name="[dbo].[CK_Total]"/></Model>',
  ]);
  expect(model.objects.map(object => object.kind)).toEqual(["Type", "Procedure", "Function", "Trigger", "Sequence", "Synonym"]);
  expect(model.unsupportedObjects).toBe(1);
  expect(model.unsupportedExamples).toEqual(["[dbo].[CK_Total]"]);
  const envelope = JSON.parse(JSON.stringify({
    v: 1, tables: [], notes: [], areas: [], relationships: [],
    project: { databaseType: "SQL Server", sqlServerObjects: model.objects },
  }));
  expect(parseDiagramEnvelope(envelope, "Imported")?.project?.sqlServerObjects).toEqual(envelope.project.sqlServerObjects);
});


it("preserves bracketed schema names and SQL expressions", async () => {
  const model = await parseBacpacModel([`<Model>
    <Element Type="SqlDefaultConstraint" Name="[ops.eu].[DF_Total]">
      <Property Name="DefaultExpressionScript"><Value><![CDATA[((0))]]></Value></Property>
      <Relationship Name="ForColumn"><Entry><References Name="[ops.eu].[Totals]]].[Total]"/></Entry></Relationship>
    </Element>
    <Element Type="SqlTable" Name="[ops.eu].[Totals]]]">
      <Relationship Name="Columns">
        <Entry><Element Type="SqlSimpleColumn" Name="[ops.eu].[Totals]]].[Total]"/></Entry>
        <Entry><Element Type="SqlComputedColumn" Name="[ops.eu].[Totals]]].[Double]">
          <Property Name="ExpressionScript"><Value><![CDATA[([Total]*(2))]]></Value></Property>
        </Element></Entry>
      </Relationship>
    </Element>
    <Element Type="SqlIndex" Name="[ops.eu].[Totals]]].[IX_Total]">
      <Property Name="Unique" Value="True"/>
      <Property Name="FilterPredicate"><Value><![CDATA[([Total]>(0))]]></Value></Property>
      <Relationship Name="Columns"><Entry><Element Type="SqlIndexedColumnSpecification">
        <Relationship Name="Column"><Entry><References Name="[ops.eu].[Totals]]].[Total]"/></Entry></Relationship>
      </Element></Entry></Relationship>
      <Relationship Name="IncludedColumns"><Entry><References Name="[ops.eu].[Totals]]].[Double]"/></Entry></Relationship>
    </Element>
    <Element Type="SqlUniqueConstraint" Name="[ops.eu].[UQ_DoubleTotal]">
      <Relationship Name="Columns">
        <Entry><References Name="[ops.eu].[Totals]]].[Double]"/></Entry>
        <Entry><References Name="[ops.eu].[Totals]]].[Total]"/></Entry>
      </Relationship>
    </Element>
  </Model>`]);
  expect(model.tables).toHaveLength(1);
  expect(model.tables[0].name).toBe("[ops.eu].[Totals]]]");
  expect(model.tables[0].columns).toMatchObject([
    { name: "Total", defaultExpression: "((0))" },
    { name: "Double", computedExpression: "([Total]*(2))" },
  ]);
  const tables: Table[] = model.tables.map(table => ({
    ...table, id: table.name, x: 0, y: 0, color: "#000",
    columns: table.columns.map(column => ({
      ...column, id: column.name, isPrimaryKey: column.isPk,
    })),
  }));
  const parsed = parseDbml(generateDbmlFromCanvas(tables, []));
  expect(parsed?.tables[0]).toMatchObject({ name: "Totals]", schema: { name: "ops.eu" } });
  const restored = parsedTablesToCanvasTables(parsed!.tables, {
    existingTables: tables, originX: 0, originY: 0,
  });
  expect(restored[0].name).toBe(tables[0].name);
  expect(model.tables[0].sqlServerIndexes).toMatchObject([
    { name: "IX_Total", kind: "index", unique: true, columns: ["Total"], includedColumns: ["Double"], filter: "([Total]>(0))" },
    { name: "UQ_DoubleTotal", kind: "unique constraint", unique: true, columns: ["Double", "Total"], includedColumns: [] },
  ]);
  expect(restored[0].sqlServerIndexes).toEqual(model.tables[0].sqlServerIndexes);
  expect(restored[0].columns).toMatchObject([
    { name: "Total", defaultExpression: "((0))" },
    { name: "Double", computedExpression: "([Total]*(2))" },
  ]);
});

it("reads a model far larger than one unzip chunk, keeping split text intact", async () => {
  const description = "Größe – 価格 ".repeat(20);
  const count = 3000;
  const xml = "<Model>" + Array.from({ length: count }, (_, i) =>
    `<Element Type="SqlTable" Name="[dbo].[T${i}]"/><Element Type="SqlExtendedProperty" Name="[dbo].[T${i}].[MS_Description]"><Property Name="Value"><Value><![CDATA[${description}]]></Value></Property></Element>`,
  ).join("") + "</Model>";
  const model = await parseBacpacModel([xml]);
  expect(model.tables).toHaveLength(count);
  expect(model.tables.every((table) => table.description === description)).toBe(true);
});

it("explains files it can't read", async () => {
  await expect(readBacpacFile(new Uint8Array([1, 2, 3]))).rejects.toThrow(/valid BACPAC/);
  await expect(readBacpacFile(await zipOf("other.xml", "<a/>"))).rejects.toThrow(/model\.xml/);
  await expect(parseBacpacModel(["<Model><Element>"])).rejects.toThrow();
  await expect(
    readBacpacFile(await zipOf("model.xml", `<Model>${" ".repeat(100_000)}</Model>`), 50_000),
  ).rejects.toThrow(/too large/);
});

it("reads table-valued functions without mistaking their result columns for a table", async () => {
  const fn = (type: string, name: string, columnType: string) => `<Element Type="${type}" Name="[dbo].[${name}]">
    <Relationship Name="BodyDependencies"><Entry><References Name="[dbo].[Orders]"/></Entry></Relationship>
    <Relationship Name="Columns"><Entry><Element Type="${columnType}" Name="[dbo].[${name}].[Id]"/></Entry></Relationship>
    <Relationship Name="FunctionBody"><Entry><Element Type="SqlScriptFunctionImplementation">
      <Property Name="BodyScript"><Value><![CDATA[SELECT Id FROM dbo.Orders]]></Value></Property>
    </Element></Entry></Relationship>
  </Element>`;
  const model = await parseBacpacModel([`<Model>
    ${fn("SqlInlineTableValuedFunction", "OpenOrders", "SqlComputedColumn")}
    ${fn("SqlMultiStatementTableValuedFunction", "OrderScores", "SqlSimpleColumn")}
    <Element Type="SqlPrimaryKeyConstraint">
      <Relationship Name="ColumnSpecifications"><Entry><Element Type="SqlIndexedColumnSpecification">
        <Relationship Name="Column"><Entry><References Name="[dbo].[OrderScores].[Id]"/></Entry></Relationship>
      </Element></Entry></Relationship>
    </Element>
  </Model>`]);
  expect(model.objects).toEqual(["OpenOrders", "OrderScores"].map((name) => ({
    kind: "Function", schema: "dbo", name,
    definition: "SELECT Id FROM dbo.Orders", dependencies: ["dbo.Orders"],
  })));
  expect(model.tables).toEqual([]);
  expect(model.unsupportedObjects).toBe(0);
});
