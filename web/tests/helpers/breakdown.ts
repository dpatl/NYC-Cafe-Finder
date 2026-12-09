// Task 108: helpers for the breakdown-engine tests. They hold what the tests
// assume about the engine's public surface, and nothing about how it works:
//
//   web/src/lib/breakdown/dimensions.ts
//     export const DIMENSIONS: readonly Dimension[]
//       each `{ key, label, appliesTo, valuesOf(row): string[] }`.
//       `appliesTo` is a row set name ("cafes" | "mentions") or a list of them;
//       a key valid for both row sets (borough, category) may be one entry
//       or two.
//   web/src/lib/breakdown/engine.ts
//     export function breakdown(dataset, { rowSet, groupBy, filters? }):
//       { buckets: { value: string; count: number }[]; totalRows: number }
//     export function rowsBehind(dataset, query, value): Row[]
//     export function parseBreakdownQuery(searchParams): query
//       takes Next's awaited `searchParams`
//       (`Record<string, string | string[] | undefined>`), never throws.
//     export function toSearchParams(query)
//       returns a `URLSearchParams`, a query string, or such a record.
//
// A row of the `cafes` row set is a cafe, or an object holding it as `cafe`.
// A row of the `mentions` row set is a mention with its document and cafe
// added, or an object holding the mention as `mention`. Either way its id is
// found by `rowId` below.
import { matchStatus } from "../../src/lib/data/derive";
import type { Cafe, Dataset, Mention } from "../../src/lib/data/types";
import { DIMENSIONS } from "../../src/lib/breakdown/dimensions";
import {
  breakdown,
  parseBreakdownQuery,
  rowsBehind,
  toSearchParams,
} from "../../src/lib/breakdown/engine";

export type RowSet = "cafes" | "mentions";
export type Filters = Record<string, string[]>;
export type Query = Parameters<typeof breakdown>[1];
export type SearchParams = Record<string, string | string[] | undefined>;

export const NONE = "(none)";
export const UNMATCHED = "(unmatched)";

export const CAFE_DIMENSIONS = [
  "borough",
  "category",
  "work_friendly",
  "match_exclude",
] as const;
export const MENTION_DIMENSIONS = [
  "borough",
  "category",
  "source",
  "sentiment",
  "attribute",
  "match_status",
] as const;
/** Every mention dimension except `attribute` gives one value per row. */
export const SINGLE_VALUED_MENTION_DIMENSIONS = MENTION_DIMENSIONS.filter(
  (key) => key !== "attribute",
);

export function dimensionKeys(rowSet: RowSet): readonly string[] {
  return rowSet === "cafes" ? CAFE_DIMENSIONS : MENTION_DIMENSIONS;
}

/** Builds a query without tying the tests to the engine's own type names. */
export function query(
  rowSet: string,
  groupBy: string,
  filters?: Filters,
): Query {
  const built =
    filters === undefined ? { rowSet, groupBy } : { rowSet, groupBy, filters };
  return built as unknown as Query;
}

/** Buckets as `[value, count]` pairs, in the order the engine returned them. */
export function pairs(
  dataset: Dataset,
  rowSet: string,
  groupBy: string,
  filters?: Filters,
): Array<[string, number]> {
  return breakdown(dataset, query(rowSet, groupBy, filters)).buckets.map(
    (bucket): [string, number] => [bucket.value, bucket.count],
  );
}

/** Buckets as a value-to-count object (null prototype), order dropped. */
export function counts(
  dataset: Dataset,
  rowSet: string,
  groupBy: string,
  filters?: Filters,
): Record<string, number> {
  return toCounts(pairs(dataset, rowSet, groupBy, filters));
}

export function toCounts(
  list: ReadonlyArray<readonly [string, number]>,
): Record<string, number> {
  const out = Object.create(null) as Record<string, number>;
  for (const [value, count] of list) out[value] = count;
  return out;
}

export function totalRows(
  dataset: Dataset,
  rowSet: string,
  groupBy: string,
  filters?: Filters,
): number {
  return breakdown(dataset, query(rowSet, groupBy, filters)).totalRows;
}

export function sum(list: ReadonlyArray<readonly [string, number]>): number {
  return list.reduce((total, [, count]) => total + count, 0);
}

function field(holder: unknown, key: string): unknown {
  return holder !== null && typeof holder === "object"
    ? (holder as Record<string, unknown>)[key]
    : undefined;
}

/** The cafe id or mention id of a row, whichever way the row holds it. */
export function rowId(rowSet: string, row: unknown): number {
  const inner = field(row, rowSet === "mentions" ? "mention" : "cafe");
  const holder = inner !== null && typeof inner === "object" ? inner : row;
  const id = field(holder, "id");
  if (typeof id !== "number") {
    throw new Error(`cannot find the id of a ${rowSet} row`);
  }
  return id;
}

/** Ids of the rows behind one bucket, ascending. */
export function idsBehind(
  dataset: Dataset,
  rowSet: string,
  groupBy: string,
  value: string,
  filters?: Filters,
): number[] {
  const rows: readonly unknown[] = rowsBehind(
    dataset,
    query(rowSet, groupBy, filters),
    value,
  );
  return rows.map((row) => rowId(rowSet, row)).sort((a, b) => a - b);
}

/** The rows behind one bucket, as the engine returned them. */
export function rawRowsBehind(
  dataset: Dataset,
  rowSet: string,
  groupBy: string,
  value: string,
  filters?: Filters,
): readonly unknown[] {
  return rowsBehind(dataset, query(rowSet, groupBy, filters), value);
}

interface LooseDimension {
  key: string;
  label: string;
  appliesTo: unknown;
  valuesOf: (row: unknown) => string[];
}

export function allDimensions(): LooseDimension[] {
  return [...(DIMENSIONS as unknown as readonly LooseDimension[])];
}

export function appliesTo(dimension: LooseDimension, rowSet: RowSet): boolean {
  const target = dimension.appliesTo;
  return Array.isArray(target) ? target.includes(rowSet) : target === rowSet;
}

export function dimensionsFor(rowSet: RowSet): LooseDimension[] {
  return allDimensions().filter((dimension) => appliesTo(dimension, rowSet));
}

export function dimensionFor(rowSet: RowSet, key: string): LooseDimension {
  const found = dimensionsFor(rowSet).filter((d) => d.key === key);
  if (found.length !== 1) {
    throw new Error(
      `expected one "${key}" dimension for ${rowSet}, found ${found.length}`,
    );
  }
  return found[0] as LooseDimension;
}

// The URL half.

export function parse(params: SearchParams): Query {
  return parseBreakdownQuery(
    params as Parameters<typeof parseBreakdownQuery>[0],
  );
}

/** Whatever `toSearchParams` returned, as the record Next hands to a page. */
export function asRecord(output: unknown): SearchParams {
  const params =
    typeof output === "string"
      ? new URLSearchParams(output.replace(/^\?/, ""))
      : output;
  if (!(params instanceof URLSearchParams)) return params as SearchParams;
  const record: SearchParams = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    record[key] = values.length === 1 ? values[0] : values;
  }
  return record;
}

/** `q` written to the URL and read back. */
export function roundTrip(rowSet: string, groupBy: string, filters?: Filters) {
  const original = query(rowSet, groupBy, filters);
  return parse(
    asRecord(toSearchParams(original as Parameters<typeof toSearchParams>[0])),
  );
}

/** The three parts of a query; a missing `filters` reads as no filters. */
export function parts(q: Query): {
  rowSet: unknown;
  groupBy: unknown;
  filters: unknown;
} {
  return {
    rowSet: field(q, "rowSet"),
    groupBy: field(q, "groupBy"),
    filters: field(q, "filters") ?? {},
  };
}

// An independent reading of the spec for the mentions row set, used by the
// sweeps. It follows the spec line by line and shares no code with the engine.

export function expectedMentionValues(
  dataset: Dataset,
  mention: Mention,
  key: string,
): string[] {
  const cafe: Cafe | undefined =
    mention.cafe_id === null
      ? undefined
      : dataset.cafes.find((row) => row.id === mention.cafe_id);
  switch (key) {
    case "borough":
      if (mention.cafe_id === null) return [UNMATCHED];
      return [cafe?.borough ?? NONE];
    case "category":
      if (mention.cafe_id === null) return [UNMATCHED];
      return [cafe?.category ?? NONE];
    case "source": {
      const doc = dataset.documents.find(
        (row) => row.id === mention.document_id,
      );
      return [doc?.source_type ?? NONE];
    }
    case "sentiment":
      return [mention.sentiment ?? NONE];
    case "attribute":
      return Object.keys(mention.attributes);
    case "match_status":
      return [matchStatus(mention)];
    default:
      throw new Error(`no such mention dimension: ${key}`);
  }
}

export function expectedCafeValue(cafe: Cafe, key: string): string {
  switch (key) {
    case "borough":
      return cafe.borough ?? NONE;
    case "category":
      return cafe.category ?? NONE;
    case "match_exclude":
      return cafe.match_exclude ?? NONE;
    default:
      throw new Error(`no expected value for cafe dimension: ${key}`);
  }
}

/** Expected mention ids per bucket value, after the given filters. */
export function expectedMentionBuckets(
  dataset: Dataset,
  groupBy: string,
  filters: Filters = {},
): { ids: Map<string, number[]>; total: number } {
  const ids = new Map<string, number[]>();
  let total = 0;
  for (const mention of dataset.mentions) {
    const passes = Object.entries(filters).every(([key, wanted]) =>
      expectedMentionValues(dataset, mention, key).some((value) =>
        wanted.includes(value),
      ),
    );
    if (!passes) continue;
    total += 1;
    for (const value of expectedMentionValues(dataset, mention, groupBy)) {
      const list = ids.get(value);
      if (list) list.push(mention.id);
      else ids.set(value, [mention.id]);
    }
  }
  for (const list of ids.values()) list.sort((a, b) => a - b);
  return { ids, total };
}

/** Every value a mention dimension takes in the dataset. */
export function mentionValues(dataset: Dataset, key: string): string[] {
  const seen = new Set<string>();
  for (const mention of dataset.mentions) {
    for (const value of expectedMentionValues(dataset, mention, key)) {
      seen.add(value);
    }
  }
  return [...seen].sort();
}
