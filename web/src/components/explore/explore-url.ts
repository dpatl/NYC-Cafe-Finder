// What the URL of `/explore` means beyond the breakdown query, and how its
// links are built. Pure and safe to import from client code. The URL is the
// only place the page's state lives:
//
//   /explore?rowSet=mentions&groupBy=attribute&source=reddit&bar=wifi&page=2
//
// `rowSet`, `groupBy` and the filters belong to the breakdown engine and are
// always written by its `toSearchParams` and read by `parseBreakdownQuery`.
// This file adds `bar` (the bucket whose rows are listed) and `page` (1-based
// page of those rows); neither name is a dimension key, so the engine's
// parser skips them.
//
// Readings chosen where the spec left room:
// - A repeated `bar` or `page` keeps its first value.
// - Changing a filter KEEPS `bar` (the same bucket, narrowed) and goes back
//   to page 1. If the bucket no longer exists the page says so.
// - Changing the grouping drops `bar` and `page`: the old bar names a value
//   of another field.
// - Changing the row set drops `bar`, `page` and every filter (they were
//   written for other rows), and keeps the grouping only when the new row
//   set has it (borough, category); otherwise it is borough.
import {
  dimensionsFor,
  NONE,
  UNMATCHED,
  type DimensionKey,
  type RowSet,
} from "@/lib/breakdown/dimensions";
import {
  parseBreakdownQuery,
  toSearchParams,
  type BreakdownFilters,
  type BreakdownQuery,
  type BreakdownSearchParams,
} from "@/lib/breakdown/engine";

export const ROWS_PAGE_SIZE = 50;

/**
 * The rows page size for a raw EXPLORE_ROWS_PAGE_SIZE value, which only the
 * browser tests set. Bare ASCII digits from 1 to 50 are used; anything else
 * (unset, spaces, signs, decimals, out of range) is ROWS_PAGE_SIZE. Pure: the
 * server page passes the value in, so this file never reads the environment.
 */
export function rowsPageSize(raw: string | undefined): number {
  if (typeof raw !== "string" || !/^[0-9]{1,2}$/.test(raw)) {
    return ROWS_PAGE_SIZE;
  }
  const size = Number(raw);
  return size >= 1 && size <= ROWS_PAGE_SIZE ? size : ROWS_PAGE_SIZE;
}

/** The id of the rows heading; bar and paging links land on it. */
export const ROWS_ANCHOR = "rows";

export type ExploreQuery = BreakdownQuery & { filters: BreakdownFilters };

/** The first value of one of the page's own parameters, as written. */
export function firstParam(
  params: BreakdownSearchParams,
  key: string,
): string | null {
  if (!Object.hasOwn(params, key)) return null;
  const value = params[key];
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : null;
}

/**
 * A 1-based page number; anything that is not one is page 1. A number too
 * big to hold exactly is still past the end, so the page clamps it to the
 * last page like any other.
 */
export function parsePage(value: string | null): number {
  if (value === null || !/^[0-9]+$/.test(value)) return 1;
  const page = Number(value);
  return page >= 1 ? Math.min(page, Number.MAX_SAFE_INTEGER) : 1;
}

/** The address of the page showing `query`, with a chosen bar and its page. */
export function exploreHref(
  query: BreakdownQuery,
  bar: string | null = null,
  page = 1,
): string {
  const params = toSearchParams(query);
  if (bar !== null) params.set("bar", bar);
  if (bar !== null && page > 1) params.set("page", String(page));
  return `/explore?${params.toString()}`;
}

/** `data-testid` of a bar's link in the chart, for the tests. */
export const BAR_TEST_ID = "bucket-bar";

/** Matches a bar's link in the chart, which carries `data-explore-bar`. */
export const BAR_SELECTOR = "[data-explore-bar]";

/** `exploreHref` of a chosen bar, landing on its rows rather than the top. */
export function rowsHref(query: BreakdownQuery, bar: string, page = 1): string {
  return `${exploreHref(query, bar, page)}#${ROWS_ANCHOR}`;
}

/** The query after switching to `rowSet` (see the readings above). */
export function withRowSet(query: ExploreQuery, rowSet: RowSet): ExploreQuery {
  const shared = dimensionsFor(rowSet).some(
    (dimension) => dimension.key === query.groupBy,
  );
  return parseBreakdownQuery(
    shared ? { rowSet, groupBy: query.groupBy } : { rowSet },
  );
}

/** The query with one filter value ticked or unticked. */
export function withFilterToggled(
  query: ExploreQuery,
  key: DimensionKey,
  value: string,
): ExploreQuery {
  const current = query.filters[key] ?? [];
  const next = current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
  return { ...query, filters: { ...query.filters, [key]: next } };
}

/**
 * True for a bucket that stands for "no value" rather than a value of the
 * data: `(none)` anywhere, and `(unmatched)` under the two cafe fields of a
 * mention. The chart draws these last and dashed.
 */
export function isPlaceholder(
  query: Pick<BreakdownQuery, "rowSet">,
  key: DimensionKey,
  value: string,
): boolean {
  if (value === NONE) return true;
  return (
    value === UNMATCHED &&
    query.rowSet === "mentions" &&
    (key === "borough" || key === "category")
  );
}

/**
 * A bucket value as a visible label. Values are the data's own text, so an
 * empty one, or one with outer white space, is put in quotes to be seen.
 */
export function displayValue(value: string): string {
  return value === "" || value.trim() !== value ? `"${value}"` : value;
}
