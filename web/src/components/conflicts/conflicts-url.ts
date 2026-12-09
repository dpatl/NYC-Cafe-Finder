// What the URL of `/conflicts` means. Pure. As on `/cafes`, the URL is the
// only place the page's state lives, so a reload or a shared link shows the
// same tab and page.
//
// Names chosen for task 109 (the spec leaves them open): `tab` holds the kind
// whose tab is open, and `page` is the page of the "Unmatched mentions" list,
// which only the identity-doubt tab has.
import type { ConflictKind } from "@/lib/conflicts";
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
}

function first(params: ConflictsSearchParams, key: string) {
  if (!Object.hasOwn(params, key)) return undefined;
  const value = params[key];
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
}

/**
 * Reads the query from the URL. Never throws: an unknown tab or a bad page
 * gives the default (the first tab, page 1), and other parameters are ignored.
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
  };
}

/** The address of `/conflicts` with `tab` open, on `page` of its list. */
export function conflictsHref(tab: ConflictKind, page = 1): string {
  const params = new URLSearchParams();
  if (tab !== DEFAULT_TAB) params.set("tab", tab);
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
