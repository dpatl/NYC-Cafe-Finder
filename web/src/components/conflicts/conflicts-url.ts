// What the URL of `/conflicts` means. Pure. As on `/cafes`, the URL is the
// only place the page's state lives, so a reload or a shared link shows the
// same tab and page.
//
// Names chosen for task 109 (the spec leaves them open): `tab` holds the kind
// whose tab is open, and `page` is the page of the "Unmatched mentions" list,
// which only the identity-doubt tab has. Task 164 adds `rule`, `source`,
// `hide` and `sort` for that list; whether a rule or source exists in the data
// is the page's check, not this module's.
import type { ConflictKind } from "@/lib/conflicts";
import type { UnmatchedSort } from "@/lib/conflicts/unmatched";
import { CONFLICT_KINDS } from "./wording";

export const UNMATCHED_PAGE_SIZE = 50;

/** The id of the "Unmatched mentions" list, for links that jump to it. */
export const UNMATCHED_ANCHOR = "unmatched-mentions";

const DEFAULT_TAB: ConflictKind = "attribute_disagreement";

export type ConflictsSearchParams = Record<
  string,
  string | string[] | undefined
>;

export interface ConflictsQuery {
  tab: ConflictKind;
  /** 1-based. May be past the last page; `pageOf` clamps it. */
  page: number;
  /** `match_reasons.rule` to keep, or null for every rule. */
  rule: string | null;
  /** Document `source_type` to keep, or null for every source. */
  source: string | null;
  /** True for `hide=no_candidates`. */
  hideNoCandidates: boolean;
  sort: UnmatchedSort;
}

/** The unmatched-list parameters `conflictsHref` may write; omitted = default. */
export interface ConflictsListParams {
  rule?: string | null | undefined;
  source?: string | null | undefined;
  hideNoCandidates?: boolean | undefined;
  sort?: UnmatchedSort | undefined;
}

/** Rule and source values the URL accepts; anything else reads as null. */
const LIST_VALUE = /^[a-z0-9_]{1,64}$/;
const HIDE_NO_CANDIDATES = "no_candidates";

function first(params: ConflictsSearchParams, key: string) {
  if (!Object.hasOwn(params, key)) return undefined;
  const value = params[key];
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
}

function listValue(params: ConflictsSearchParams, key: string) {
  const value = first(params, key);
  return value !== undefined && LIST_VALUE.test(value) ? value : null;
}

/**
 * Reads the query from the URL. Never throws: an unknown tab or a bad page
 * gives the default (the first tab, page 1), a bad rule or source gives null,
 * `hide` and `sort` count only when exactly `no_candidates` and `score`, and
 * other parameters are ignored.
 */
export function parseConflictsQuery(
  params: ConflictsSearchParams,
): ConflictsQuery {
  const tab = first(params, "tab");
  const page = first(params, "page");
  const number = page !== undefined && /^[0-9]+$/.test(page) ? Number(page) : 1;
  return {
    tab: CONFLICT_KINDS.find((kind) => kind === tab) ?? DEFAULT_TAB,
    page: Number.isSafeInteger(number) && number >= 1 ? number : 1,
    rule: listValue(params, "rule"),
    source: listValue(params, "source"),
    hideNoCandidates: first(params, "hide") === HIDE_NO_CANDIDATES,
    sort: first(params, "sort") === "score" ? "score" : "as_listed",
  };
}

/**
 * The address of `/conflicts` with `tab` open, on `page` of its list, with
 * the list's filter and sort. Defaults are dropped, and parameters are always
 * written in the order tab, rule, source, hide, sort, page.
 */
export function conflictsHref(
  tab: ConflictKind,
  page = 1,
  list: ConflictsListParams = {},
): string {
  const params = new URLSearchParams();
  if (tab !== DEFAULT_TAB) params.set("tab", tab);
  if (list.rule != null) params.set("rule", list.rule);
  if (list.source != null) params.set("source", list.source);
  if (list.hideNoCandidates === true) params.set("hide", HIDE_NO_CANDIDATES);
  if (list.sort === "score") params.set("sort", "score");
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return search === "" ? "/conflicts" : `/conflicts?${search}`;
}

/** One page of `items`; a page past the end gives the last page. */
export function pageOf<T>(
  items: readonly T[],
  requested: number,
): { rows: T[]; page: number; pageCount: number; start: number } {
  const pageCount = Math.max(1, Math.ceil(items.length / UNMATCHED_PAGE_SIZE));
  const page = Math.min(Math.max(1, requested), pageCount);
  const start = (page - 1) * UNMATCHED_PAGE_SIZE;
  return {
    rows: items.slice(start, start + UNMATCHED_PAGE_SIZE),
    page,
    pageCount,
    start,
  };
}
