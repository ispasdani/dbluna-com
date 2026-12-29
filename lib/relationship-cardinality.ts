import type { Column, Relationship } from "@/store/useCanvasStore";

type Cardinality = Relationship["cardinality"];
type KeyColumn = Pick<Column, "isPrimaryKey"> | undefined;

// Stored labels read target-to-source — see `Relationship["cardinality"]`.
const FK_ON_SOURCE: Cardinality = "One to many";
const FK_ON_TARGET: Cardinality = "Many to one";

/** Where the primary key puts the foreign key, or null when it can't tell. */
function fromPrimaryKey(source: KeyColumn, target: KeyColumn): Cardinality | null {
  if (!source || !target || source.isPrimaryKey === target.isPrimaryKey) return null;
  return target.isPrimaryKey ? FK_ON_SOURCE : FK_ON_TARGET;
}

/** Cardinality for a new relationship nobody has labelled yet. */
export function inferCardinality(source: KeyColumn, target: KeyColumn): Cardinality {
  return fromPrimaryKey(source, target) ?? FK_ON_SOURCE;
}

/**
 * Stored cardinality for a label meant in plain English, source first ("one
 * user to many orders"), as Luna uses it. The primary key outranks the label:
 * models swap the two words more easily than they swap the columns.
 */
export function cardinalityFromLabel(
  label: Cardinality | undefined,
  source: KeyColumn,
  target: KeyColumn
): Cardinality {
  if (label === "One to one") return label;
  const byKey = fromPrimaryKey(source, target);
  if (byKey) return byKey;
  return label === "One to many" ? FK_ON_TARGET : FK_ON_SOURCE;
}
