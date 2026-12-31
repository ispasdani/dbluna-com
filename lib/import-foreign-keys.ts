/** One column pair of a foreign key, as the live import queries return it. */
export interface ForeignKeyRow {
  constraint_id: string;
  constraint_name: string;
  source_schema: string;
  source_table: string;
  source_col: string;
  target_schema: string;
  target_table: string;
  target_col: string;
}

export interface ImportedForeignKey {
  name: string;
  sourceTable: string;
  targetTable: string;
  /** Paired by position with `targetColumns`. */
  sourceColumns: string[];
  targetColumns: string[];
}

/**
 * One entry per constraint, so a key over several columns stays one
 * relationship. Grouped by id: PostgreSQL lets two tables share a constraint name.
 */
export function groupForeignKeys(
  rows: ForeignKeyRow[],
  tableName: (schema: string, table: string) => string
): ImportedForeignKey[] {
  const byId = new Map<string, ImportedForeignKey>();
  for (const row of rows) {
    let key = byId.get(row.constraint_id);
    if (!key) {
      key = {
        name: row.constraint_name,
        sourceTable: tableName(row.source_schema, row.source_table),
        targetTable: tableName(row.target_schema, row.target_table),
        sourceColumns: [],
        targetColumns: [],
      };
      byId.set(row.constraint_id, key);
    }
    key.sourceColumns.push(row.source_col);
    key.targetColumns.push(row.target_col);
  }
  return [...byId.values()];
}
