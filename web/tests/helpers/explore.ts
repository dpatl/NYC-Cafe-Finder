// Task 110: shared pieces of the `/explore` page tests.
//
// The reference for every number is the merged breakdown engine (task 108):
// `breakdown`, `rowsBehind` and `parseBreakdownQuery`. The tests never restate
// its rules. Everything is tested through the page
// (`src/app/explore/page.tsx`), so component names, files and props stay the
// implementer's choice. What the tests rely on:
//
// - The page is one async function taking `{ searchParams: Promise<...> }`
//   and reading `getDataset()` from `@/lib/data`; the element it returns
//   renders without async child components (as `/cafes` does).
// - Bars. One element per bucket with `data-testid="bucket-bar"`. It is a
//   `<button>` or an `<a href>` (so the keyboard reaches it), is not inside
//   anything `aria-hidden`, and its accessible name (`aria-label`, else its
//   text) is exactly "<value>: <count>". It may be visually hidden beside the
//   SVG. A link's `href`, or the address a button gives `router.push` /
//   `router.replace`, is `/explore?...` with `bar=<value>`.
// - Rows. With `bar` in the URL the page shows a heading "<value>: N rows"
//   and, after it, the rows `<table>`. Cafe rows link to `/admin/cafes/<id>`.
//   A link named "Next" leads to the following page of 50 rows.
// - Controls. The row set is two elements named "Cafes" and "Mentions"
//   (role link, radio, tab or button). Group-by is a native `<select>` whose
//   accessible name contains "group by", with the dimension keys as option
//   values. Each filter is a `role="group"` (a `<fieldset>` with a `<legend>`
//   does it) named after the dimension, holding one checkbox per value whose
//   `value` attribute is the bucket value.
// - Empty state: the text "No rows match these filters".
//
// Shapes of the synthetic rows were sized from read-only selects on the live
// `cafe_mentions`, `documents` and `cafes` tables on 2026-12-09 (the Supabase
// MCP tool; nothing was written): 541 live mentions; the largest mention
// bucket is 275 unmatched mentions (six pages of 50); one document carries 35
// mentions, so one source link repeats down a page; 67 scores are fractional
// (47.06, 60.87, 81.82, 96.55 ...) and none is null, though the schema allows
// it; 169 mentions have no attributes and one has nine; raw names run 3 to 41
// characters, 24 carry non-ASCII letters and 27 a character that means
// something in a URL (& # ? % + : =); quotes run 5 to 192 characters; every
// document URL is https and 3 carry a query string. No text is copied from a
// person: the names and quotes below are invented.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  type RenderResult,
} from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, type Mock } from "vitest";
import { CafeTable } from "../../src/components/cafes/cafe-table";
import type { MentionRow } from "../../src/lib/breakdown/dimensions";
import {
  breakdown,
  parseBreakdownQuery,
  rowsBehind,
  type BreakdownQuery,
  type BreakdownResult,
} from "../../src/lib/breakdown/engine";
import {
  CAFE_PAGE_SIZE,
  filterCafes,
  parseCafeQuery,
} from "../../src/lib/cafes/query";
import { matchStatus } from "../../src/lib/data/derive";
import { makeDataset } from "../../src/lib/data/testing";
import type { Cafe, Dataset, Mention } from "../../src/lib/data/types";
import { asRecord, type SearchParams } from "./breakdown";
import { cafeRow, documentRow, entry, mentionRow } from "./rows";

export const EMPTY_TEXT = "No rows match these filters";
export const PAGE_SIZE = 50;
export const BAR_TEST_ID = "bucket-bar";
const BASE = "http://viewer.test";

/** What a dimension's filter group is called, loosely. */
export const DIMENSION_NAMES: Record<string, RegExp> = {
  borough: /borough/i,
  category: /category/i,
  work_friendly: /work[ _-]?friendly/i,
  match_exclude: /match[ _-]?exclu/i,
  source: /source/i,
  sentiment: /sentiment/i,
  attribute: /attribute/i,
  match_status: /match[ _-]?status/i,
};

export interface ExploreState {
  dataset: unknown;
  search: string;
  push: Mock;
  replace: Mock;
}

type ExplorePage = (props: {
  searchParams: Promise<SearchParams>;
}) => ReactElement | Promise<ReactElement>;

/** Collapses runs of white space (no-break spaces too) and trims. */
export function norm(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

export function toSearch(params: SearchParams): URLSearchParams {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      search.append(key, item);
    }
  }
  return search;
}

/** The query string of an address, as the record Next hands to a page. */
export function paramsOf(url: URL): SearchParams {
  return asRecord(url.searchParams);
}

export function toUrl(target: string): URL {
  const url = new URL(target, BASE);
  expect(url.origin, `${target} stays in the viewer`).toBe(BASE);
  expect(url.pathname, `${target} stays on /explore`).toBe("/explore");
  return url;
}

/** The page's ways in and out, bound to the mocks of one test file. */
export function exploreHarness(state: ExploreState) {
  /** Opens `/explore?<params>` over `dataset`, as a direct page load would. */
  async function open(
    dataset: Dataset,
    params: SearchParams = {},
  ): Promise<RenderResult> {
    cleanup();
    state.dataset = dataset;
    state.search = toSearch(params).toString();
    state.push.mockClear();
    state.replace.mockClear();
    const page = (await import("@/app/explore/page")).default as unknown;
    const element = await (page as ExplorePage)({
      searchParams: Promise.resolve(params),
    });
    return render(element);
  }

  /** Where the router was last sent. */
  function navigated(): URL {
    const calls = [
      ...state.push.mock.calls.map((call, index) => ({
        target: call[0] as unknown,
        at: state.push.mock.invocationCallOrder[index] ?? -1,
      })),
      ...state.replace.mock.calls.map((call, index) => ({
        target: call[0] as unknown,
        at: state.replace.mock.invocationCallOrder[index] ?? -1,
      })),
    ].sort((a, b) => b.at - a.at);
    const target = calls[0]?.target;
    if (typeof target !== "string") {
      throw new Error("Expected router.push or router.replace to be called");
    }
    return toUrl(target);
  }

  /**
   * Chooses a bar, a row-set option or anything else that is a link or a
   * button, and returns the address it leads to. A link is read, not
   * clicked: there is no Next router under the test to follow it.
   */
  function activate(element: HTMLElement): URL {
    const anchor = element.closest("a");
    if (anchor !== null) {
      const href = anchor.getAttribute("href");
      if (href === null) throw new Error("The link has no href");
      return toUrl(href);
    }
    state.push.mockClear();
    state.replace.mockClear();
    fireEvent.mouseDown(element, { button: 0, ctrlKey: false });
    fireEvent.click(element);
    return navigated();
  }

  /** Changes the group-by menu and returns where the router was sent. */
  function chooseGroupBy(value: string): URL {
    state.push.mockClear();
    state.replace.mockClear();
    fireEvent.change(groupBySelect(), { target: { value } });
    return navigated();
  }

  /** Ticks or unticks one filter value and returns where the router went. */
  function toggleFilter(key: string, value: string): URL {
    state.push.mockClear();
    state.replace.mockClear();
    fireEvent.click(filterBox(key, value));
    return navigated();
  }

  /** Opens the address a click led to. */
  function follow(dataset: Dataset, url: URL): Promise<RenderResult> {
    return open(dataset, paramsOf(url));
  }

  /**
   * Opens `params` (which hold `bar`) and walks the "Next" links to the end.
   * Returns what `read` saw in the rows table of each page.
   */
  async function readAllPages<T>(
    dataset: Dataset,
    params: SearchParams,
    heading: { value: string; count: number },
    read: (table: HTMLTableElement) => T[],
  ): Promise<T[][]> {
    const pages: T[][] = [];
    const seen = new Set<string>();
    let current: SearchParams | null = params;
    while (current !== null) {
      const address = toSearch(current).toString();
      expect(seen.has(address), `page ${address} visited twice`).toBe(false);
      seen.add(address);
      expect(seen.size, "pages walked").toBeLessThanOrEqual(40);
      await open(dataset, current);
      pages.push(read(rowsTable(heading.value, heading.count)));
      const next = nextLink();
      current = next === null ? null : paramsOf(next);
    }
    return pages;
  }

  return {
    open,
    navigated,
    activate,
    chooseGroupBy,
    toggleFilter,
    follow,
    readAllPages,
  };
}

// The chart.

export function bars(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(`[data-testid="${BAR_TEST_ID}"]`),
  );
}

/** The accessible name of a bar: its `aria-label`, else its text. */
export function barName(bar: Element): string {
  return norm(bar.getAttribute("aria-label") ?? bar.textContent);
}

export function barNames(): string[] {
  return bars().map(barName).sort();
}

export function expectedBarNames(result: BreakdownResult): string[] {
  return result.buckets
    .map((bucket) => norm(`${bucket.value}: ${bucket.count}`))
    .sort();
}

/** The one bar of a bucket. */
export function barFor(value: string, count: number): HTMLElement {
  const name = norm(`${value}: ${count}`);
  const found = bars().filter((bar) => barName(bar) === name);
  expect(found, `one bar named "${name}"`).toHaveLength(1);
  return found[0] as HTMLElement;
}

export function pageText(): string {
  return norm(document.body.textContent);
}

/**
 * The chart on screen is the engine's answer for `params`: one bar per
 * bucket named "<value>: <count>", or the empty state and no bar at all.
 */
export function expectChart(
  dataset: Dataset,
  params: SearchParams,
): BreakdownResult & { query: BreakdownQuery } {
  const query = parseBreakdownQuery(params);
  const result = breakdown(dataset, query);
  if (result.totalRows === 0) {
    expect(barNames(), "no bars when nothing matches").toEqual([]);
    expect(pageText()).toContain(EMPTY_TEXT);
  } else {
    expect(barNames()).toEqual(expectedBarNames(result));
    expect(pageText()).not.toContain(EMPTY_TEXT);
  }
  return { ...result, query };
}

// The rows behind a bar.

const ROWS_HEADING = /: [\d,]+ rows?$/;

/** Every heading that reads like "<value>: N rows". */
export function rowsHeadings(): HTMLElement[] {
  return screen
    .queryAllByRole("heading")
    .filter((heading) => ROWS_HEADING.test(norm(heading.textContent)));
}

/** The heading "<value>: <count> rows" ("1 row" is accepted for one). */
export function rowsHeading(value: string, count: number): HTMLElement {
  const wanted = [norm(`${value}: ${count} rows`)];
  if (count === 1) wanted.push(norm(`${value}: 1 row`));
  const found = screen
    .queryAllByRole("heading")
    .filter((heading) => wanted.includes(norm(heading.textContent)));
  expect(found, `one heading reading "${wanted[0]}"`).toHaveLength(1);
  return found[0] as HTMLElement;
}

/** The rows table: the first table after the "<value>: N rows" heading. */
export function rowsTable(value: string, count: number): HTMLTableElement {
  const heading = rowsHeading(value, count);
  const table = Array.from(document.querySelectorAll("table")).find(
    (candidate) =>
      (heading.compareDocumentPosition(candidate) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
      0,
  );
  if (!table) throw new Error(`No table after the heading for "${value}"`);
  return table;
}

/** The body rows of a table: every row holding a `<td>`. */
export function dataRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.rows).filter((row) => row.querySelector("td"));
}

/** A row's cells as one line, so a word never runs into the next cell. */
export function rowText(row: Element): string {
  return Array.from(row.children)
    .map((cell) => norm(cell.textContent))
    .join(" | ");
}

/** The cafe each row of a cafes table links to, in the order shown. */
export function shownCafeIds(table: HTMLTableElement): number[] {
  return dataRows(table).map((row) => {
    const links = Array.from(row.querySelectorAll('a[href*="/cafes/"]'));
    expect(links, "one cafe link per row").toHaveLength(1);
    const href = links[0]?.getAttribute("href") ?? "";
    expect(href).toMatch(/^\/admin\/cafes\/\d+$/);
    return Number(href.slice("/admin/cafes/".length));
  });
}

/** The "Next" page link, as an address, or null on the last page. */
export function nextLink(): URL | null {
  const links = screen
    .queryAllByRole("link")
    .filter(
      (link) =>
        /^\W*next( page)?\W*$/i.test(norm(link.textContent)) &&
        link.getAttribute("href") !== null,
    );
  expect(links.length, "at most one Next link").toBeLessThanOrEqual(1);
  const href = links[0]?.getAttribute("href");
  return href == null ? null : toUrl(href);
}

export function sorted(ids: readonly number[]): number[] {
  return [...ids].sort((a, b) => a - b);
}

/** Cafe ids behind a bucket, ascending, straight from the engine. */
export function cafeIdsBehind(
  dataset: Dataset,
  query: BreakdownQuery,
  value: string,
): number[] {
  return sorted(
    rowsBehind(dataset, { ...query, rowSet: "cafes" }, value).map(
      (cafe) => cafe.id,
    ),
  );
}

export function mentionRowsBehind(
  dataset: Dataset,
  query: BreakdownQuery,
  value: string,
): MentionRow[] {
  return rowsBehind(dataset, { ...query, rowSet: "mentions" }, value);
}

/**
 * The text of each cafe's row as the cafe list shows it (`CafeTable` over
 * `filterCafes`, so the Mentions count and the Conflicts badges are real),
 * and the header of that table.
 */
export function cafeListRows(dataset: Dataset): {
  header: string;
  rows: Map<number, string>;
} {
  const all = [];
  const pageCount = Math.max(
    1,
    Math.ceil(dataset.cafes.length / CAFE_PAGE_SIZE),
  );
  for (let page = 1; page <= pageCount; page += 1) {
    all.push(...filterCafes(dataset, { ...parseCafeQuery({}), page }).rows);
  }
  const parsed = new DOMParser().parseFromString(
    renderToStaticMarkup(createElement(CafeTable, { rows: all })),
    "text/html",
  );
  const table = parsed.querySelector("table");
  if (!table) throw new Error("CafeTable rendered no table");
  const rows = new Map<number, string>();
  for (const row of dataRows(table)) {
    const href = row
      .querySelector('a[href^="/admin/cafes/"]')
      ?.getAttribute("href");
    rows.set(Number((href ?? "").slice("/admin/cafes/".length)), rowText(row));
  }
  return { header: rowText(table.rows[0] as Element), rows };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** "NN / 100" with the score as stored, not part of a longer number. */
export function scorePattern(score: number): RegExp {
  return new RegExp(`(?<![\\d.])${escapeRegExp(String(score))} / 100(?!\\d)`);
}

function isSafeUrl(url: string | null): url is string {
  return url !== null && /^https?:\/\//i.test(url) && URL.canParse(url);
}

/** What the tests read of one table row, read once. */
export interface RowView {
  text: string;
  hrefs: (string | null)[];
}

export function viewRow(row: Element): RowView {
  return {
    text: rowText(row),
    hrefs: Array.from(row.querySelectorAll("a")).map((link) =>
      link.getAttribute("href"),
    ),
  };
}

/**
 * What a table row fails to show of a mention; empty when it shows it all:
 * raw name, matched cafe link or "unmatched", source type, sentiment, match
 * status, score as "NN / 100", a quote, and a link to the document.
 */
export function mentionRowProblems(
  row: RowView,
  expected: MentionRow,
): string[] {
  const { mention, document: doc, cafe } = expected;
  const { text, hrefs } = row;
  const problems: string[] = [];
  const cafeLinks = hrefs.filter((href) => href?.includes("/cafes/"));

  if (norm(mention.raw_name) !== "" && !text.includes(norm(mention.raw_name))) {
    problems.push(`raw name "${mention.raw_name}"`);
  }
  if (mention.cafe_id === null) {
    if (cafeLinks.length > 0) problems.push("a cafe link on an unmatched row");
    if (!/unmatched/i.test(text)) problems.push('the word "unmatched"');
  } else if (cafe !== null) {
    if (!cafeLinks.includes(`/admin/cafes/${cafe.id}`)) {
      problems.push(`a link to /admin/cafes/${cafe.id}`);
    }
    if (cafeLinks.some((href) => href !== `/admin/cafes/${cafe.id}`)) {
      problems.push("a link to another cafe");
    }
  }
  if (doc !== null && !text.includes(norm(doc.source_type))) {
    problems.push(`source type "${doc.source_type}"`);
  }
  if (mention.sentiment !== null && !text.includes(norm(mention.sentiment))) {
    problems.push(`sentiment "${mention.sentiment}"`);
  }
  const status = matchStatus(mention);
  const statusShown =
    status === "matched"
      ? /(?<![\w-])matched(?![\w,])/i
      : status === "unmatched"
        ? /unmatched/i
        : /needs[ _]review/i;
  if (!statusShown.test(text)) problems.push(`match status ${status}`);

  if (mention.match_score === null) {
    if (/(null|undefined|NaN) \/ 100/.test(text)) {
      problems.push("a missing score shown as a number out of 100");
    }
  } else if (!scorePattern(mention.match_score).test(text)) {
    problems.push(`score "${mention.match_score} / 100"`);
  }

  const quotes = [
    mention.evidence,
    ...Object.values(mention.attributes).map((value) => value.evidence),
  ]
    .map((quote) => norm(quote))
    .filter((quote) => quote !== "");
  if (quotes.length > 0 && !quotes.some((quote) => text.includes(quote))) {
    problems.push("a quote");
  }

  const url = doc?.url ?? null;
  if (isSafeUrl(url)) {
    if (!hrefs.includes(url)) problems.push(`a source link to ${url}`);
  } else if (url !== null && hrefs.includes(url)) {
    problems.push(`an unsafe source link (${url})`);
  }
  if (
    hrefs.some((href) => /^\s*(javascript|data|vbscript):/i.test(href ?? ""))
  ) {
    problems.push("a script link");
  }
  return problems;
}

/**
 * Pairs every expected mention with a table row of its own that shows it
 * (several mentions can look alike, so this is a matching, not a lookup).
 * Returns a line per mention left without a row; empty when all are paired.
 */
export function unpairedMentions(
  tableRows: readonly Element[],
  expected: readonly MentionRow[],
): string[] {
  const rows = tableRows.map(viewRow);
  const fits = expected.map((want) =>
    rows.flatMap((row, index) =>
      mentionRowProblems(row, want).length === 0 ? [index] : [],
    ),
  );
  const takenBy = new Map<number, number>();
  const place = (want: number, tried: Set<number>): boolean => {
    for (const row of fits[want] ?? []) {
      if (tried.has(row)) continue;
      tried.add(row);
      const holder = takenBy.get(row);
      if (holder === undefined || place(holder, tried)) {
        takenBy.set(row, want);
        return true;
      }
    }
    return false;
  };
  const failures: string[] = [];
  expected.forEach((want, index) => {
    if (place(index, new Set())) return;
    const closest = rows
      .map((row) => mentionRowProblems(row, want))
      .sort((a, b) => a.length - b.length)[0];
    failures.push(
      `mention ${want.mention.id} ("${want.mention.raw_name}") has no row; ` +
        `the closest row lacks: ${(closest ?? ["any row at all"]).join(", ")}`,
    );
  });
  return failures;
}

// The controls.

const ROW_SET_ROLES = ["radio", "tab", "link", "button"] as const;

/** The row-set option named "Cafes" or "Mentions" (a count may follow). */
export function rowSetOption(rowSet: "cafes" | "mentions"): HTMLElement {
  const name = new RegExp(`^${rowSet}( [\\d,]+)?$`, "i");
  const found = ROW_SET_ROLES.flatMap((role) =>
    screen.queryAllByRole(role, { name }),
  );
  expect(found, `one row-set option named "${rowSet}"`).toHaveLength(1);
  return found[0] as HTMLElement;
}

/** Whether a row-set option is marked as the one in use. */
export function isCurrent(option: HTMLElement): boolean {
  return (
    ["aria-checked", "aria-selected", "aria-pressed"].some(
      (name) => option.getAttribute(name) === "true",
    ) ||
    (option.getAttribute("aria-current") ?? "false") !== "false" ||
    (option instanceof HTMLInputElement && option.checked)
  );
}

export function groupBySelect(): HTMLSelectElement {
  const control = screen.getByRole("combobox", { name: /group by/i });
  expect(control.tagName).toBe("SELECT");
  return control as HTMLSelectElement;
}

export function groupByValues(): string[] {
  return Array.from(groupBySelect().options).map((option) => option.value);
}

/** The filter groups whose name matches a dimension. */
export function filterGroups(key: string): HTMLElement[] {
  const name = DIMENSION_NAMES[key];
  if (!name) throw new Error(`no such dimension: ${key}`);
  return screen.queryAllByRole("group", { name });
}

export function filterGroup(key: string): HTMLElement {
  const found = filterGroups(key);
  expect(found, `one filter group for ${key}`).toHaveLength(1);
  return found[0] as HTMLElement;
}

export function filterBoxes(key: string): HTMLElement[] {
  return Array.from(
    filterGroup(key).querySelectorAll<HTMLElement>(
      'input[type="checkbox"], [role="checkbox"]',
    ),
  );
}

export function filterValues(key: string): string[] {
  return filterBoxes(key).map((box) => box.getAttribute("value") ?? "");
}

export function filterBox(key: string, value: string): HTMLElement {
  const found = filterBoxes(key).filter(
    (box) => box.getAttribute("value") === value,
  );
  expect(found, `one ${key} checkbox with value "${value}"`).toHaveLength(1);
  return found[0] as HTMLElement;
}

export function isChecked(box: HTMLElement): boolean {
  return box instanceof HTMLInputElement
    ? box.checked
    : box.getAttribute("aria-checked") === "true";
}

export function checkedValues(key: string): string[] {
  return filterBoxes(key)
    .filter(isChecked)
    .map((box) => box.getAttribute("value") ?? "")
    .sort();
}

/** Every value a dimension takes over the whole row set, unfiltered. */
export function allValues(
  dataset: Dataset,
  rowSet: "cafes" | "mentions",
  key: string,
): string[] {
  return breakdown(dataset, parseBreakdownQuery({ rowSet, groupBy: key }))
    .buckets.map((bucket) => bucket.value)
    .sort();
}

// Datasets.

/** `count` cafes in one borough: the bucket whose paging is under test. */
export function oneBoroughDataset(count: number, extra: Cafe[] = []): Dataset {
  const cafes = Array.from({ length: count }, (_, index) =>
    cafeRow({
      id: index + 1,
      // Zero-padded so name order and id order agree.
      name: `PAGED CAFE ${String(index + 1).padStart(4, "0")}`,
      borough: "Manhattan",
    }),
  );
  return makeDataset({
    cafes: [...cafes, ...extra],
    mentions: [],
    documents: [],
    matchReviews: [],
  });
}

/** Borough names that are awkward in a URL, in a label or as an object key. */
export const ODD_BOROUGHS: readonly string[] = [
  "Staten Island",
  "Queens",
  "Queens Village",
  "queens",
  "QUEENS",
  "A&B=C#D?E%20F+G",
  "Bronx: 3",
  "50% off / cafés",
  "São Paulo ☕",
  "café",
  "café",
  "Man​hattan",
  "Manhattan",
  "<b>bold</b>",
  "\"quoted\" & 'single'",
  "__proto__",
  "constructor",
  "toString",
  "bar",
  "page",
  "rowSet=mentions",
  "null",
  "(none) ",
];

/**
 * Cafes whose boroughs are `ODD_BOROUGHS` (the n-th value on n cafes, so
 * every count differs) plus two cafes with no borough.
 */
export function oddBoroughDataset(): Dataset {
  const cafes: Cafe[] = [];
  ODD_BOROUGHS.forEach((borough, index) => {
    for (let n = 0; n <= index % 4; n += 1) {
      cafes.push(
        cafeRow({ id: cafes.length + 1, name: `ODD ${cafes.length}`, borough }),
      );
    }
  });
  for (let n = 0; n < 2; n += 1) {
    cafes.push(
      cafeRow({ id: cafes.length + 1, name: "NO BOROUGH", borough: null }),
    );
  }
  return makeDataset({ cafes, mentions: [], documents: [], matchReviews: [] });
}

const LONG_QUOTE =
  "they let you sit for hours with a laptop, the wifi held up on a call, " +
  "and there are outlets under the long bench by the window, though it " +
  "does get loud once the after-school crowd arrives around three";

/**
 * Mentions shaped like the awkward live rows (see the note at the top), over
 * two cafes. Ids are given so a test can name the row it means.
 */
export function oddMentionDataset(): Dataset {
  const cafes = [
    cafeRow({ id: 1, name: "FIRST CAFE", borough: "Brooklyn" }),
    cafeRow({ id: 2, name: "SECOND CAFE", borough: null, category: null }),
  ];
  const documents = [
    documentRow({ id: 10, source_type: "video" }),
    documentRow({
      id: 11,
      source_type: "reddit",
      url: "https://example.test/r/thread?id=7&sort=top#c-12%20x",
    }),
    documentRow({ id: 12, source_type: "blog", url: null }),
    documentRow({ id: 13, source_type: "review", url: "javascript:alert(1)" }),
    documentRow({ id: 14, source_type: "review", url: "not a url" }),
  ];
  const mentions: Mention[] = [
    mentionRow({
      id: 1001,
      cafe_id: 1,
      raw_name: "First Café & Bar – Ridgewood/Bushwick #2 (new)",
      attributes: {
        wifi: entry("available", "the wifi held up on a call"),
        wifi_password_required: entry(true, "you ask for the code"),
        "Wi-Fi & more?": entry("yes", null),
        constructor: entry("odd key", "an attribute called constructor"),
      },
      evidence: LONG_QUOTE,
      match_score: 31.58,
      needs_review: true,
    }),
    mentionRow({
      id: 1002,
      cafe_id: 1,
      document_id: 11,
      raw_name: "First Cafe",
      sentiment: "mixed",
      match_score: 100,
      attributes: { wifi: entry("none", "no wifi at all") },
      evidence: "no wifi at all",
    }),
    mentionRow({
      id: 1003,
      cafe_id: null,
      document_id: 11,
      raw_name: "First",
      sentiment: null,
      match_score: 0,
      needs_review: true,
      evidence: "tiny",
      match_reasons: { rule: "review_no_candidates" },
    }),
    mentionRow({
      id: 1004,
      cafe_id: 2,
      document_id: 12,
      raw_name: "Second Cafe​",
      sentiment: "negative",
      match_score: null,
      evidence: null,
    }),
    mentionRow({
      id: 1005,
      cafe_id: 2,
      document_id: 13,
      raw_name: "Second ☕️ Cafe",
      match_score: 96.55,
      evidence: "a quote from a document with a script address",
    }),
    mentionRow({
      id: 1006,
      cafe_id: null,
      document_id: 14,
      raw_name: "x".repeat(41),
      match_score: 47.06,
      needs_review: true,
      evidence: "a quote from a document whose address is not one",
    }),
    // Its document and its cafe are not in the dataset.
    mentionRow({
      id: 1007,
      cafe_id: 999,
      document_id: 998,
      raw_name: "Dangling",
      match_score: 82.35,
      evidence: "a quote with nowhere to point",
    }),
  ];
  return makeDataset({ cafes, documents, mentions, matchReviews: [] });
}

/**
 * 275 unmatched mentions (the size of the live "(unmatched)" bucket), 35 of
 * them from one document, plus five matched ones.
 */
export function manyMentionsDataset(): Dataset {
  const cafes = [cafeRow({ id: 1, name: "ONLY CAFE", borough: "Queens" })];
  const documents = Array.from({ length: 9 }, (_, index) =>
    documentRow({
      id: 10 + index,
      source_type: ["video", "reddit", "blog"][index % 3] as string,
      url: `https://example.test/doc/${10 + index}`,
    }),
  );
  const mentions: Mention[] = [];
  for (let n = 0; n < 275; n += 1) {
    mentions.push(
      mentionRow({
        id: 2000 + n,
        cafe_id: null,
        document_id: n < 35 ? 10 : 11 + (n % 8),
        // Every seventh name repeats, as 29 live names do.
        raw_name: `Unplaced Spot ${n % 7 === 0 ? 0 : n}`,
        match_score: n % 3 === 0 ? 0 : 47.06,
        needs_review: true,
        evidence: `unplaced quote ${n}`,
        match_reasons: { rule: "review_no_candidates" },
      }),
    );
  }
  for (let n = 0; n < 5; n += 1) {
    mentions.push(
      mentionRow({
        id: 3000 + n,
        cafe_id: 1,
        document_id: 12,
        evidence: `placed quote ${n}`,
      }),
    );
  }
  return makeDataset({ cafes, documents, mentions, matchReviews: [] });
}
