// The cafe list's query: what the URL of `/cafes` means, and which cafes it
// selects. Pure and safe to import from client code (types only from the data
// layer). The URL is the only place the list's state lives.
import { computeConflicts, type ConflictKind } from "../conflicts";
import type { Cafe, Dataset } from "../data/types";

export const CAFE_PAGE_SIZE = 50;

/** Filter value for borough and category that selects cafes with no value. */
export const NONE_VALUE = "(none)";

const WORK_FRIENDLY_VALUES = ["yes", "unset"] as const;
const MATCH_EXCLUDE_VALUES = ["generic_name", "not_a_cafe", "none"] as const;
const EVIDENCE_VALUES = ["with", "without"] as const;
/**
 * The conflict filter: `any` is "has at least one conflict" (a filter, not
 * "no filter"), `none` is "has no conflict", the rest are one kind each.
 */
const CONFLICT_VALUES = [
  "any",
  "attribute_disagreement",
  "identity_doubt",
  "newer_contradicts_older",
  "none",
] as const;
const SORT_VALUES = ["mentions", "name"] as const;

export type WorkFriendlyFilter = (typeof WORK_FRIENDLY_VALUES)[number];
export type MatchExcludeFilter = (typeof MATCH_EXCLUDE_VALUES)[number];
export type EvidenceFilter = (typeof EVIDENCE_VALUES)[number];
export type ConflictFilter = (typeof CONFLICT_VALUES)[number];
export type CafeSort = (typeof SORT_VALUES)[number];

const DEFAULT_SORT: CafeSort = "mentions";

/** Next's awaited `searchParams`. */
export type CafeSearchParams = Record<string, string | string[] | undefined>;

/** A parsed query. `null` means "no filter"; the field names are the URL's. */
export interface CafeQuery {
  /** Trimmed search text; "" means no search. */
  q: string;
  /** An exact borough, or `NONE_VALUE` for cafes with no borough. */
  borough: string | null;
  /** An exact category, or `NONE_VALUE` for cafes with no category. */
  category: string | null;
  work_friendly: WorkFriendlyFilter | null;
  match_exclude: MatchExcludeFilter | null;
  evidence: EvidenceFilter | null;
  conflict: ConflictFilter | null;
  sort: CafeSort;
  /** 1-based. May be past the last page; `filterCafes` clamps it. */
  page: number;
}

export interface CafeListRow {
  cafe: Cafe;
  /** Live mentions matched to this cafe. */
  mentionCount: number;
  /**
   * The kinds of conflict `computeConflicts` finds for this cafe over the
   * whole dataset; empty when it has none.
   */
  conflictKinds: readonly ConflictKind[];
}

export interface CafeListResult {
  /** The cafes on `page`, at most `CAFE_PAGE_SIZE`. */
  rows: CafeListRow[];
  /** Every cafe that matches, across all pages. */
  total: number;
  /** The page actually returned: 1..pageCount. */
  page: number;
  /** At least 1, also when nothing matches. */
  pageCount: number;
}

/** The first value of a parameter; a repeated parameter keeps its first. */
function first(params: CafeSearchParams, key: string): string | undefined {
  if (!Object.hasOwn(params, key)) return undefined;
  const value = params[key];
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
}

function oneOf<T extends string>(
  values: readonly T[],
  value: string | undefined,
): T | null {
  return values.find((candidate) => candidate === value) ?? null;
}

function parsePage(value: string | undefined): number {
  if (value === undefined || !/^[0-9]+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 ? page : 1;
}

/**
 * Reads the query from the URL. Never throws: an unknown parameter, an
 * unknown value or a bad page is ignored and the default is used instead.
 */
export function parseCafeQuery(searchParams: CafeSearchParams): CafeQuery {
  return {
    q: (first(searchParams, "q") ?? "").trim(),
    borough: first(searchParams, "borough") || null,
    category: first(searchParams, "category") || null,
    work_friendly: oneOf(
      WORK_FRIENDLY_VALUES,
      first(searchParams, "work_friendly"),
    ),
    match_exclude: oneOf(
      MATCH_EXCLUDE_VALUES,
      first(searchParams, "match_exclude"),
    ),
    evidence: oneOf(EVIDENCE_VALUES, first(searchParams, "evidence")),
    conflict: oneOf(CONFLICT_VALUES, first(searchParams, "conflict")),
    sort: oneOf(SORT_VALUES, first(searchParams, "sort")) ?? DEFAULT_SORT,
    page: parsePage(first(searchParams, "page")),
  };
}

/**
 * The query as URL parameters, leaving out everything that is at its default.
 * `parseCafeQuery(cafeQueryParams(query))` gives `query` back.
 */
export function cafeQueryParams(query: CafeQuery): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.q !== "") params.q = query.q;
  if (query.borough !== null) params.borough = query.borough;
  if (query.category !== null) params.category = query.category;
  if (query.work_friendly !== null) params.work_friendly = query.work_friendly;
  if (query.match_exclude !== null) params.match_exclude = query.match_exclude;
  if (query.evidence !== null) params.evidence = query.evidence;
  if (query.conflict !== null) params.conflict = query.conflict;
  if (query.sort !== DEFAULT_SORT) params.sort = query.sort;
  if (query.page > 1) params.page = String(query.page);
  return params;
}

/** The address of the list showing `query`. */
export function cafeListHref(query: CafeQuery): string {
  const search = new URLSearchParams(cafeQueryParams(query)).toString();
  return search === "" ? "/cafes" : `/cafes?${search}`;
}

/** True when the query narrows the list (search or any filter). */
export function hasCafeFilters(query: CafeQuery): boolean {
  return (
    query.q !== "" ||
    query.borough !== null ||
    query.category !== null ||
    query.work_friendly !== null ||
    query.match_exclude !== null ||
    query.evidence !== null ||
    query.conflict !== null
  );
}

/** Matched mentions per cafe id. Every mention in a Dataset is live. */
function countMentions(dataset: Dataset): Map<number, number> {
  const counts = new Map<number, number>();
  for (const mention of dataset.mentions) {
    if (mention.cafe_id === null) continue;
    counts.set(mention.cafe_id, (counts.get(mention.cafe_id) ?? 0) + 1);
  }
  return counts;
}

function matchesValue(value: string | null, filter: string | null): boolean {
  if (filter === null) return true;
  return filter === NONE_VALUE ? value === null : value === filter;
}

function matchesConflict(
  kinds: readonly ConflictKind[],
  filter: ConflictFilter | null,
): boolean {
  if (filter === null) return true;
  if (filter === "any") return kinds.length > 0;
  if (filter === "none") return kinds.length === 0;
  return kinds.includes(filter);
}

function matches(cafe: Cafe, mentionCount: number, query: CafeQuery): boolean {
  if (!matchesValue(cafe.borough, query.borough)) return false;
  if (!matchesValue(cafe.category, query.category)) return false;
  if (query.work_friendly === "yes" && cafe.work_friendly !== true) {
    return false;
  }
  if (query.work_friendly === "unset" && cafe.work_friendly !== null) {
    return false;
  }
  if (query.match_exclude === "none" && cafe.match_exclude !== null) {
    return false;
  }
  if (
    query.match_exclude !== null &&
    query.match_exclude !== "none" &&
    cafe.match_exclude !== query.match_exclude
  ) {
    return false;
  }
  if (query.evidence === "with" && mentionCount === 0) return false;
  if (query.evidence === "without" && mentionCount > 0) return false;
  if (query.q !== "") {
    const needle = query.q.toLowerCase();
    const inName = cafe.name.toLowerCase().includes(needle);
    const inAddress = (cafe.address ?? "").toLowerCase().includes(needle);
    if (!inName && !inAddress) return false;
  }
  return true;
}

// Names are stored in mixed case ("787 COFFEE", "787 Coffee"), so they are
// compared ignoring case and accents; the id settles ties so paging is stable.
const NAME_ORDER = new Intl.Collator("en", { sensitivity: "base" });

function byName(a: CafeListRow, b: CafeListRow): number {
  return NAME_ORDER.compare(a.cafe.name, b.cafe.name) || a.cafe.id - b.cafe.id;
}

function byMentions(a: CafeListRow, b: CafeListRow): number {
  return b.mentionCount - a.mentionCount || byName(a, b);
}

/**
 * The cafes `query` selects, sorted, and one page of them. Filters combine
 * with AND. A page past the end returns the last page. Changes neither input.
 */
export function filterCafes(
  dataset: Dataset,
  query: CafeQuery,
): CafeListResult {
  const counts = countMentions(dataset);
  // Conflicts come from the whole dataset, whatever the other filters are.
  // A conflict on a cafe id that is not in `dataset.cafes` adds no row.
  const { byCafe } = computeConflicts(dataset);
  const matched: CafeListRow[] = [];
  for (const cafe of dataset.cafes) {
    const mentionCount = counts.get(cafe.id) ?? 0;
    const conflictKinds = byCafe.get(cafe.id)?.kinds ?? [];
    if (
      matches(cafe, mentionCount, query) &&
      matchesConflict(conflictKinds, query.conflict)
    ) {
      matched.push({ cafe, mentionCount, conflictKinds });
    }
  }
  matched.sort(query.sort === "name" ? byName : byMentions);

  const total = matched.length;
  const pageCount = Math.max(1, Math.ceil(total / CAFE_PAGE_SIZE));
  const page = Math.min(Math.max(1, query.page), pageCount);
  const start = (page - 1) * CAFE_PAGE_SIZE;
  return {
    rows: matched.slice(start, start + CAFE_PAGE_SIZE),
    total,
    page,
    pageCount,
  };
}

/**
 * The given cafes as rows of the cafe list, in the list's default order (most
 * mentions first, then name). The mention count and the conflict kinds are
 * each cafe's own over the whole dataset, exactly as `filterCafes` gives
 * them, so another page can show the same row for a cafe it picked itself.
 */
export function cafeListRows(
  dataset: Dataset,
  cafes: readonly Cafe[],
): CafeListRow[] {
  const counts = countMentions(dataset);
  const { byCafe } = computeConflicts(dataset);
  return cafes
    .map((cafe) => ({
      cafe,
      mentionCount: counts.get(cafe.id) ?? 0,
      conflictKinds: byCafe.get(cafe.id)?.kinds ?? [],
    }))
    .sort(byMentions);
}

export interface CafeFilterOptions {
  /** Every borough in the data, sorted. */
  boroughs: string[];
  /** Every category in the data, sorted. */
  categories: string[];
}

/** The borough and category values the dataset holds, for the filter menus. */
export function cafeFilterOptions(dataset: Dataset): CafeFilterOptions {
  const boroughs = new Set<string>();
  const categories = new Set<string>();
  for (const cafe of dataset.cafes) {
    if (cafe.borough !== null) boroughs.add(cafe.borough);
    if (cafe.category !== null) categories.add(cafe.category);
  }
  return {
    boroughs: [...boroughs].sort(),
    categories: [...categories].sort(),
  };
}
