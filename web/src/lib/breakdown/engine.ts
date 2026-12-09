// The breakdown engine: filter one row set, group it by one dimension, count
// the buckets, and hand back the rows behind a bucket. Also what the URL of a
// breakdown means. Pure and safe to import from client code; nothing here
// changes its input.
//
// Counting rule. `totalRows` is the number of rows left after the filters.
// A single-valued dimension puts each row in exactly one bucket, so its
// counts sum to `totalRows`. The multi-valued `attribute` dimension counts a
// mention once in every attribute bucket it has, so its counts can sum to
// more than `totalRows`.
//
// One rule for filters, with no special case: filters choose the rows, and
// the grouping then shows every value of the rows that passed. So with
// `attribute` both filtered and grouped (filter `outlets`), a passing mention
// that also has `wifi` is counted under `wifi` too: the buckets read as "what
// else do the mentions about outlets talk about", and the rows behind `wifi`
// are the mentions that have both.
//
// Readings chosen where the spec left room:
// - Filter values are compared exactly: case-sensitive, never trimmed. They
//   come from bucket names, which are the data's own text.
// - A filter with an empty list of values is no filter on that dimension.
// - A filter on a key that is not a dimension of the row set is ignored, in
//   `breakdown` and in the URL alike.
// - `rowSet` or `groupBy` that is not valid makes `breakdown` and
//   `rowsBehind` throw; `parseBreakdownQuery` never returns such a query.
import { documentById } from "../data/derive";
import type { Dataset } from "../data/types";
import {
  dimensionsFor,
  ROW_SETS,
  type DimensionFor,
  type DimensionKey,
  type MentionRow,
  type RowOf,
  type RowSet,
} from "./dimensions";

/** Wanted values per dimension: AND across dimensions, OR within one. */
export type BreakdownFilters = Partial<Record<DimensionKey, string[]>>;

export interface BreakdownQuery<S extends RowSet = RowSet> {
  rowSet: S;
  /** A dimension valid for `rowSet`. */
  groupBy: DimensionKey;
  filters?: BreakdownFilters;
}

export interface Bucket {
  value: string;
  count: number;
}

export interface BreakdownResult {
  /** Sorted by count descending, then by value. */
  buckets: Bucket[];
  /** Rows left after the filters. */
  totalRows: number;
}

/** Next's awaited `searchParams`. */
export type BreakdownSearchParams = Record<
  string,
  string | string[] | undefined
>;

export const DEFAULT_BREAKDOWN_QUERY: Readonly<BreakdownQuery> = {
  rowSet: "cafes",
  groupBy: "borough",
};

/** Every mention in the dataset (all are live) with its document and cafe. */
export function mentionRows(dataset: Dataset): MentionRow[] {
  const cafes = new Map(dataset.cafes.map((cafe) => [cafe.id, cafe]));
  const documents = documentById(dataset);
  return dataset.mentions.map((mention) => ({
    mention,
    document: documents.get(mention.document_id) ?? null,
    cafe:
      mention.cafe_id === null ? null : (cafes.get(mention.cafe_id) ?? null),
  }));
}

function isRowSet(value: unknown): value is RowSet {
  return ROW_SETS.some((rowSet) => rowSet === value);
}

function findDimension<S extends RowSet>(
  rowSet: S,
  key: unknown,
): DimensionFor<S> | undefined {
  return dimensionsFor(rowSet).find((dimension) => dimension.key === key);
}

/** The values wanted for `key`, or undefined when it is not filtered. */
function wantedValues(
  filters: BreakdownFilters | undefined,
  key: DimensionKey,
): string[] | undefined {
  if (filters == null || !Object.hasOwn(filters, key)) return undefined;
  const values = filters[key];
  return Array.isArray(values) && values.length > 0 ? values : undefined;
}

interface Selection<Row> {
  /** The rows that passed every filter, in dataset order. */
  rows: Row[];
  /** The buckets of one row under the query's grouping. */
  valuesOf: (row: Row) => string[];
}

function select<S extends RowSet>(
  rowSet: S,
  rows: readonly RowOf[S][],
  query: BreakdownQuery,
): Selection<RowOf[S]> {
  const group = findDimension(rowSet, query.groupBy);
  if (group === undefined) {
    throw new Error(
      `breakdown: "${String(query.groupBy)}" is not a dimension of ${rowSet}`,
    );
  }
  const active = dimensionsFor(rowSet).flatMap((dimension) => {
    const wanted = wantedValues(query.filters, dimension.key);
    return wanted === undefined ? [] : [{ dimension, wanted: new Set(wanted) }];
  });
  return {
    rows: rows.filter((row) =>
      active.every(({ dimension, wanted }) =>
        dimension.valuesOf(row).some((value) => wanted.has(value)),
      ),
    ),
    valuesOf: (row) => group.valuesOf(row),
  };
}

function count<Row>({ rows, valuesOf }: Selection<Row>): BreakdownResult {
  const counts = new Map<string, number>();
  for (const row of rows) {
    // A Set, so a row can never be counted twice in one bucket.
    for (const value of new Set(valuesOf(row))) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const buckets = [...counts].map(([value, n]) => ({ value, count: n }));
  // Ties are broken by plain code-unit order, which is the same on every
  // machine. It puts "(none)" and "(unmatched)" before letters.
  buckets.sort(
    (a, b) =>
      b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0),
  );
  return { buckets, totalRows: rows.length };
}

function behind<Row>({ rows, valuesOf }: Selection<Row>, value: string): Row[] {
  return rows.filter((row) => valuesOf(row).includes(value));
}

function unknownRowSet(query: BreakdownQuery): Error {
  return new Error(`breakdown: unknown row set "${String(query.rowSet)}"`);
}

/** Counts the filtered rows of `query.rowSet` per value of `query.groupBy`. */
export function breakdown(
  dataset: Dataset,
  query: BreakdownQuery,
): BreakdownResult {
  switch (query.rowSet) {
    case "cafes":
      return count(select("cafes", dataset.cafes, query));
    case "mentions":
      return count(select("mentions", mentionRows(dataset), query));
    default:
      throw unknownRowSet(query);
  }
}

/**
 * The rows counted in the bucket `value` of `breakdown(dataset, query)`, in
 * dataset order: cafes for the `cafes` row set, `MentionRow`s for `mentions`.
 * Empty when `value` is not a bucket.
 */
export function rowsBehind<S extends RowSet>(
  dataset: Dataset,
  query: BreakdownQuery<S>,
  value: string,
): RowOf[S][];
export function rowsBehind(
  dataset: Dataset,
  query: BreakdownQuery,
  value: string,
): RowOf[RowSet][] {
  switch (query.rowSet) {
    case "cafes":
      return behind(select("cafes", dataset.cafes, query), value);
    case "mentions":
      return behind(select("mentions", mentionRows(dataset), query), value);
    default:
      throw unknownRowSet(query);
  }
}

// The URL. `rowSet` and `groupBy` are parameters of those names, and each
// filter is a parameter named after its dimension, repeated once per value:
// `?rowSet=mentions&groupBy=attribute&source=reddit&sentiment=mixed&sentiment=positive`.
//
// Readings chosen where the spec left room:
// - Parameter names and values are read exactly: case-sensitive and never
//   trimmed, so `rowSet=Cafes` is unknown and `borough=` filters on the empty
//   borough. Bucket names can be any text and must come back as written.
// - A missing `rowSet` is `cafes` and a missing `groupBy` is `borough`.
// - A `rowSet` or `groupBy` that is present but unknown, or a `groupBy` not
//   valid for the row set, makes the whole query fall back to `cafes` by
//   `borough` with NO filters: the filters were written for a view that is
//   not the one shown.
// - Otherwise a parameter that is not a dimension of the row set is skipped
//   on its own and the rest of the query stands, so the page can carry other
//   parameters of its own.
// - A repeated `rowSet` or `groupBy` keeps its first value.

function ownValue(
  params: BreakdownSearchParams,
  key: string,
): string | string[] | undefined {
  return Object.hasOwn(params, key) ? params[key] : undefined;
}

function strings(value: string | string[] | undefined): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((item): item is string => typeof item === "string");
}

/**
 * Reads the query from the URL. Never throws, and always returns a query
 * `breakdown` can run: a known row set, a grouping valid for it, and filters
 * only on its dimensions.
 */
export function parseBreakdownQuery(
  searchParams: BreakdownSearchParams,
): BreakdownQuery & { filters: BreakdownFilters } {
  const fallback = { ...DEFAULT_BREAKDOWN_QUERY, filters: {} };
  const rowSet =
    strings(ownValue(searchParams, "rowSet"))[0] ?? fallback.rowSet;
  if (!isRowSet(rowSet)) return fallback;
  const group = findDimension(
    rowSet,
    strings(ownValue(searchParams, "groupBy"))[0] ?? fallback.groupBy,
  );
  if (group === undefined) return fallback;

  const filters: BreakdownFilters = {};
  for (const { key } of dimensionsFor(rowSet)) {
    const values = strings(ownValue(searchParams, key));
    if (values.length > 0) filters[key] = values;
  }
  return { rowSet, groupBy: group.key, filters };
}

/**
 * The query as URL parameters. `parseBreakdownQuery` of the result gives the
 * query back, except that filters `breakdown` ignores anyway (an empty list,
 * or a key that is not a dimension of the row set) are left out, and that a
 * query with no `filters` key comes back with `filters: {}`: the parser
 * always returns a `filters` object.
 */
export function toSearchParams(query: BreakdownQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("rowSet", query.rowSet);
  params.set("groupBy", query.groupBy);
  if (!isRowSet(query.rowSet)) return params;
  for (const { key } of dimensionsFor(query.rowSet)) {
    for (const value of wantedValues(query.filters, key) ?? []) {
      params.append(key, value);
    }
  }
  return params;
}
