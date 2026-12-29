// @vitest-environment jsdom
//
// Task 110, acceptance criteria 3, 5 and 7: choosing a bar puts `bar=<value>`
// in the URL, and the page for that URL shows the heading "<value>: N rows"
// and a table holding exactly the engine's `rowsBehind` rows, 50 to a page.
//
// A click is followed the way a browser would: the address the bar leads to
// (a link's `href`, or what a button gave the router) is opened as a new page
// load. What the tests rely on is listed at the top of `helpers/explore.ts`.
//
// Readings chosen where the spec left room:
// - Rows are compared as a set across pages; their order is not asserted.
// - A mention row may quote the mention's own evidence or the evidence of one
//   of its attributes.
// - A `page` past the end, or one that is not a number, shows a real page of
//   the bucket rather than nothing (as `/cafes` does).
// - A `bar` that is not a bucket shows no rows; whether it shows a heading
//   with 0 rows or nothing is left open.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentionRow } from "@/lib/breakdown/dimensions";
import { breakdown, parseBreakdownQuery } from "@/lib/breakdown/engine";
import { makeDataset } from "@/lib/data/testing";
import type { Dataset } from "@/lib/data/types";
import {
  CAFE_DIMENSIONS,
  MENTION_DIMENSIONS,
  type SearchParams,
} from "./helpers/breakdown";
import {
  PAGE_SIZE,
  barFor,
  bars,
  cafeIdsBehind,
  cafeListRows,
  dataRows,
  expectChart,
  exploreHarness,
  groupBySelect,
  isCurrent,
  manyMentionsDataset,
  mentionRowProblems,
  mentionRowsBehind,
  nextLink,
  oddBoroughDataset,
  oddMentionDataset,
  oneBoroughDataset,
  pageText,
  paramsOf,
  rowSetOption,
  rowText,
  rowsHeadings,
  rowsTable,
  scorePattern,
  shownCafeIds,
  sorted,
  unpairedMentions,
  viewRow,
} from "./helpers/explore";
import { cafeRow, loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  search: "",
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => state.dataset),
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const router = {
    push: state.push,
    replace: state.replace,
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    ...actual,
    useRouter: () => router,
    usePathname: () => "/explore",
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

/** Recharts measures its container with this; jsdom does not have it. */
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  state.push.mockClear();
  state.replace.mockClear();
  state.search = "";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { open, activate, follow, readAllPages } = exploreHarness(state);

const MENTIONS = "mentions" as const;

interface Shown {
  value: string;
  count: number;
}

/** What the engine says for `params`; no page is opened. */
function ask(dataset: Dataset, params: SearchParams) {
  const query = parseBreakdownQuery(params);
  return { query, ...breakdown(dataset, query) };
}

/** Pages are full but for the last, and none is empty. */
function expectPageSizes(pages: readonly unknown[][], total: number): void {
  const expected: number[] = [];
  for (let left = total; left > 0; left -= PAGE_SIZE) {
    expected.push(Math.min(PAGE_SIZE, left));
  }
  expect(pages.map((page) => page.length)).toEqual(expected);
}

/**
 * Opens `params` plus `bar`, walks every page, and checks the heading and
 * that the table holds exactly the engine's rows behind that bucket.
 */
async function expectRowsBehind(
  dataset: Dataset,
  params: SearchParams,
  bucket: Shown,
): Promise<void> {
  const query = parseBreakdownQuery(params);
  const withBar = { ...params, bar: bucket.value };
  const label = `${query.rowSet} by ${query.groupBy}, bar "${bucket.value}"`;
  if (query.rowSet === "cafes") {
    const pages = await readAllPages(dataset, withBar, bucket, shownCafeIds);
    expectPageSizes(pages, bucket.count);
    expect(sorted(pages.flat()), label).toEqual(
      cafeIdsBehind(dataset, query, bucket.value),
    );
  } else {
    const pages = await readAllPages(dataset, withBar, bucket, dataRows);
    expectPageSizes(pages, bucket.count);
    const behind = mentionRowsBehind(dataset, query, bucket.value);
    expect(pages.flat(), label).toHaveLength(behind.length);
    expect(unpairedMentions(pages.flat(), behind), label).toEqual([]);
  }
}

/** The one mention row whose text holds `marker`. */
function mentionRowWith(table: HTMLTableElement, marker: string) {
  const found = dataRows(table).filter((row) => rowText(row).includes(marker));
  expect(found, `one row holding "${marker}"`).toHaveLength(1);
  return found[0] as HTMLTableRowElement;
}

function hrefsOf(row: Element): (string | null)[] {
  return Array.from(row.querySelectorAll("a")).map((link) =>
    link.getAttribute("href"),
  );
}

/**
 * Opens the match-status bar of `oddMentionDataset()` that holds mention
 * `id` and returns its row, found by `marker`, with the engine's row.
 */
async function oddRow(
  id: number,
  marker: string,
): Promise<{ row: HTMLTableRowElement; expected: MentionRow }> {
  const dataset = oddMentionDataset();
  const params = { rowSet: MENTIONS, groupBy: "match_status" };
  const { query, buckets } = ask(dataset, params);
  for (const bucket of buckets) {
    const behind = mentionRowsBehind(dataset, query, bucket.value);
    const expected = behind.find((row) => row.mention.id === id);
    if (!expected) continue;
    await open(dataset, { ...params, bar: bucket.value });
    const table = rowsTable(bucket.value, bucket.count);
    expect(dataRows(table)).toHaveLength(behind.length);
    return { row: mentionRowWith(table, marker), expected };
  }
  throw new Error(`mention ${id} is behind no bar`);
}

describe("criterion 3: activating a bar puts bar=X in the URL, and that page shows 'X: N rows' with exactly the rowsBehind rows", () => {
  it("the Manhattan bar of the default chart leads to /explore?...bar=Manhattan", async () => {
    await open(loadFixture());
    const url = activate(barFor("Manhattan", 20));
    expect(url.pathname).toBe("/explore");
    expect(url.searchParams.getAll("bar")).toEqual(["Manhattan"]);
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "cafes",
      groupBy: "borough",
      filters: {},
    });
  });

  it("the page for that URL has the heading 'Manhattan: 20 rows' and the 20 Manhattan cafes", async () => {
    const fixture = loadFixture();
    await open(fixture);
    await follow(fixture, activate(barFor("Manhattan", 20)));
    const table = rowsTable("Manhattan", 20);
    expect(rowsHeadings()).toHaveLength(1);
    expect(sorted(shownCafeIds(table))).toEqual(
      cafeIdsBehind(fixture, parseBreakdownQuery({}), "Manhattan"),
    );
    expect(shownCafeIds(table)).toHaveLength(20);
    // The chart stays, so another bar can be chosen.
    expectChart(fixture, {});
  });

  it("a bar chosen from the keyboard leads to the same address as a click", async () => {
    await open(loadFixture());
    const bar = barFor("Brooklyn", 13);
    bar.focus();
    expect(document.activeElement).toBe(bar);
    // A focused button or link is activated by Enter in a browser; jsdom
    // does not turn the key into a click, so the element type is the check.
    expect(["BUTTON", "A"]).toContain(bar.tagName);
    expect(activate(bar).searchParams.get("bar")).toBe("Brooklyn");
  });

  it("the '(none)' bar lists the cafe with no borough", async () => {
    const fixture = loadFixture();
    await open(fixture);
    const url = activate(barFor("(none)", 1));
    expect(url.searchParams.getAll("bar")).toEqual(["(none)"]);
    await follow(fixture, url);
    const ids = shownCafeIds(rowsTable("(none)", 1));
    expect(ids).toEqual(
      fixture.cafes.filter((cafe) => cafe.borough === null).map((c) => c.id),
    );
  });

  it("choosing another bar replaces the first one and starts at its first page", async () => {
    const fixture = loadFixture();
    await open(fixture, { bar: "Manhattan", page: "3" });
    const url = activate(barFor("Queens", 5));
    expect(url.searchParams.getAll("bar")).toEqual(["Queens"]);
    expect(["1", null]).toContain(url.searchParams.get("page"));
  });

  it("sweep: every bar of every cafes grouping on the fixture leads to its own rows", async () => {
    const fixture = loadFixture();
    let checked = 0;
    for (const groupBy of CAFE_DIMENSIONS) {
      const params = { rowSet: "cafes", groupBy };
      const { query, buckets } = ask(fixture, params);
      for (const bucket of buckets) {
        await open(fixture, params);
        const url = activate(barFor(bucket.value, bucket.count));
        expect(url.searchParams.getAll("bar")).toEqual([bucket.value]);
        expect(parseBreakdownQuery(paramsOf(url))).toEqual(query);
        await expectRowsBehind(fixture, paramsOf(url), bucket);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it("sweep: every bar of every mentions grouping on the fixture leads to its own rows", async () => {
    const fixture = loadFixture();
    let checked = 0;
    for (const groupBy of MENTION_DIMENSIONS) {
      const params = { rowSet: MENTIONS, groupBy };
      const { query, buckets } = ask(fixture, params);
      for (const bucket of buckets) {
        await open(fixture, params);
        const url = activate(barFor(bucket.value, bucket.count));
        expect(url.searchParams.getAll("bar")).toEqual([bucket.value]);
        expect(parseBreakdownQuery(paramsOf(url))).toEqual(query);
        await expectRowsBehind(fixture, paramsOf(url), bucket);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(35);
  });

  it("sweep: every bar of makeDataset(), both row sets, leads to its own rows", async () => {
    const dataset = makeDataset({ cafeCount: 60 });
    for (const [rowSet, keys] of [
      ["cafes", CAFE_DIMENSIONS],
      [MENTIONS, MENTION_DIMENSIONS],
    ] as const) {
      for (const groupBy of keys) {
        const params = { rowSet, groupBy };
        for (const bucket of ask(dataset, params).buckets) {
          await expectRowsBehind(dataset, params, bucket);
        }
      }
    }
  });

  it("sweep: awkward bucket values survive the trip through the URL exactly (prefixes, case twins, &, #, %, +, accents, emoji, zero-width)", async () => {
    const dataset = oddBoroughDataset();
    const { buckets } = ask(dataset, {});
    for (const bucket of buckets) {
      await open(dataset);
      const url = activate(barFor(bucket.value, bucket.count));
      expect(url.searchParams.getAll("bar")).toEqual([bucket.value]);
      await expectRowsBehind(dataset, paramsOf(url), bucket);
    }
  });

  it.each([
    ["a value that is not a bucket", "Atlantis"],
    ["a real value in the wrong case", "manhattan"],
    ["a real value with a trailing space", "Manhattan "],
    ["a prefix of a real value", "Manhat"],
    ["an empty value", ""],
    ["an object key", "__proto__"],
  ])("bar with %s shows no rows and keeps the chart", async (_label, bar) => {
    const fixture = loadFixture();
    await open(fixture, { bar });
    expectChart(fixture, {});
    expect(document.querySelector('a[href*="/cafes/"]')).toBeNull();
    expect(pageText()).not.toMatch(/undefined|\[object|NaN/);
  });

  it("a repeated bar parameter shows one bucket's rows at most, never an error", async () => {
    const fixture = loadFixture();
    await open(fixture, { bar: ["Queens", "Bronx"] });
    expectChart(fixture, {});
    expect(rowsHeadings().length).toBeLessThanOrEqual(1);
    const shown = Array.from(
      document.querySelectorAll('a[href^="/admin/cafes/"]'),
    ).length;
    expect([0, 5]).toContain(shown);
  });

  it("a bar value left over from another grouping does not show that grouping's rows", async () => {
    const fixture = loadFixture();
    // "Manhattan" is a borough; the chart is by category.
    await open(fixture, { groupBy: "category", bar: "Manhattan" });
    expectChart(fixture, { groupBy: "category" });
    expect(document.querySelector('a[href*="/cafes/"]')).toBeNull();
  });
});

describe("criterion 3: the rows table is paged 50 at a time", () => {
  it.each([1, 49, 50])(
    "a bucket of %i rows is one page with no Next link",
    async (count) => {
      const dataset = oneBoroughDataset(count);
      await open(dataset, { bar: "Manhattan" });
      const table = rowsTable("Manhattan", count);
      expect(shownCafeIds(table)).toHaveLength(count);
      expect(nextLink()).toBeNull();
    },
  );

  it.each([51, 100, 101, 275])(
    "a bucket of %i rows is split into pages of 50 that together hold every row once",
    async (count) => {
      const dataset = oneBoroughDataset(count);
      const pages = await readAllPages(
        dataset,
        { bar: "Manhattan" },
        { value: "Manhattan", count },
        shownCafeIds,
      );
      expectPageSizes(pages, count);
      expect(sorted(pages.flat())).toEqual(
        Array.from({ length: count }, (_, index) => index + 1),
      );
    },
  );

  it("the Next link keeps the row set, the grouping, the filters and the bar", async () => {
    const extra = Array.from({ length: 7 }, (_, index) =>
      cafeRow({ id: 900 + index, borough: "Bronx", category: "tea" }),
    );
    const dataset = oneBoroughDataset(120, extra);
    const params = {
      rowSet: "cafes",
      groupBy: "category",
      borough: ["Manhattan", "Queens"],
      bar: "coffee",
    };
    await open(dataset, params);
    rowsTable("coffee", 120);
    const next = nextLink();
    if (next === null) throw new Error("Expected a Next link");
    expect(parseBreakdownQuery(paramsOf(next))).toEqual(
      parseBreakdownQuery(params),
    );
    expect(next.searchParams.getAll("bar")).toEqual(["coffee"]);
    await expectRowsBehind(dataset, params, { value: "coffee", count: 120 });
  });

  it.each([
    ["past the end", "999"],
    ["zero", "0"],
    ["negative", "-1"],
    ["not a number", "abc"],
    ["a fraction", "1.5"],
    ["empty", ""],
    ["huge", "1e99"],
  ])(
    "a page that is %s still shows rows of the bucket",
    async (_label, page) => {
      const dataset = oneBoroughDataset(120);
      await open(dataset, { bar: "Manhattan", page });
      const ids = shownCafeIds(rowsTable("Manhattan", 120));
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.length).toBeLessThanOrEqual(PAGE_SIZE);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.every((id) => id >= 1 && id <= 120)).toBe(true);
    },
  );

  it("a repeated page parameter does not break the page", async () => {
    const dataset = oneBoroughDataset(120);
    await open(dataset, { bar: "Manhattan", page: ["2", "3"] });
    const ids = shownCafeIds(rowsTable("Manhattan", 120));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.length).toBeLessThanOrEqual(PAGE_SIZE);
  });

  it("the 275 unmatched mentions (the size of the live bucket) fill six pages, each mention once", async () => {
    const dataset = manyMentionsDataset();
    const params = { rowSet: MENTIONS, groupBy: "borough" };
    const bucket = { value: "(unmatched)", count: 275 };
    expect(ask(dataset, params).buckets).toContainEqual(bucket);
    await expectRowsBehind(dataset, params, bucket);
  });

  it("35 mentions from one document each get a row with that document's link", async () => {
    const dataset = manyMentionsDataset();
    const params = {
      rowSet: MENTIONS,
      groupBy: "source",
      bar: "video",
    };
    const query = parseBreakdownQuery(params);
    const behind = mentionRowsBehind(dataset, query, "video");
    const fromOne = behind.filter((row) => row.mention.document_id === 10);
    expect(fromOne).toHaveLength(35);
    const pages = await readAllPages(
      dataset,
      params,
      { value: "video", count: behind.length },
      dataRows,
    );
    const linked = pages
      .flat()
      .filter((row) => hrefsOf(row).includes("https://example.test/doc/10"));
    expect(linked).toHaveLength(35);
  });
});

describe("criterion 5: cafe rows link to /admin/cafes/<id>", () => {
  it("each row of the rows table links to its cafe by id, once", async () => {
    const fixture = loadFixture();
    await open(fixture, { bar: "Brooklyn" });
    const table = rowsTable("Brooklyn", 13);
    for (const row of dataRows(table)) {
      const links = row.querySelectorAll('a[href*="/cafes/"]');
      expect(links).toHaveLength(1);
      const id = Number(
        links[0]?.getAttribute("href")?.slice("/admin/cafes/".length),
      );
      const cafe = fixture.cafes.find((candidate) => candidate.id === id);
      expect(cafe?.borough).toBe("Brooklyn");
      expect(links[0]?.textContent).toBe(cafe?.name);
    }
  });

  it("sweep: the table has the cafe list's columns, and every row reads as that cafe's row in the cafe list", async () => {
    const fixture = loadFixture();
    const list = cafeListRows(fixture);
    expect(list.rows.size).toBe(fixture.cafes.length);
    let checked = 0;
    for (const bucket of ask(fixture, {}).buckets) {
      await open(fixture, { bar: bucket.value });
      const table = rowsTable(bucket.value, bucket.count);
      expect(rowText(table.rows[0] as Element)).toBe(list.header);
      for (const row of dataRows(table)) {
        const id = Number(
          row
            .querySelector('a[href^="/admin/cafes/"]')
            ?.getAttribute("href")
            ?.slice("/admin/cafes/".length),
        );
        // Mentions count and Conflicts badges included: they are the cafe's
        // own, over the whole dataset, not zero and not left out.
        expect(rowText(row), `cafe ${id}`).toBe(list.rows.get(id));
        checked += 1;
      }
    }
    expect(checked).toBe(fixture.cafes.length);
  });

  it("the rows of a filtered chart still show each cafe's whole mention count", async () => {
    const dataset = makeDataset({ cafeCount: 30 });
    const list = cafeListRows(dataset);
    const params = { groupBy: "category", borough: "Manhattan" };
    for (const bucket of ask(dataset, params).buckets) {
      await open(dataset, { ...params, bar: bucket.value });
      for (const row of dataRows(rowsTable(bucket.value, bucket.count))) {
        const id = Number(
          row
            .querySelector('a[href^="/admin/cafes/"]')
            ?.getAttribute("href")
            ?.slice("/admin/cafes/".length),
        );
        expect(rowText(row), `cafe ${id}`).toBe(list.rows.get(id));
      }
    }
  });
});

describe("criterion 5: mention rows show a source link with the document URL and the score as 'NN / 100'", () => {
  it("a matched mention: raw name, cafe link, source type, sentiment, status, score, quote and source link", async () => {
    const { row, expected } = await oddRow(1002, "no wifi at all");
    const text = rowText(row);
    expect(text).toContain("First Cafe");
    expect(hrefsOf(row)).toContain("/admin/cafes/1");
    expect(text).toContain("reddit");
    expect(text).toContain("mixed");
    expect(text).toMatch(/(?<![\w-])matched(?![\w,])/i);
    expect(text).not.toMatch(/unmatched/i);
    expect(text).toContain("100 / 100");
    // The document URL as stored, query string and fragment included.
    expect(hrefsOf(row)).toContain(
      "https://example.test/r/thread?id=7&sort=top#c-12%20x",
    );
    expect(mentionRowProblems(viewRow(row), expected)).toEqual([]);
  });

  it("a fractional score is shown as stored, not rounded and not rescaled", async () => {
    const { row, expected } = await oddRow(1001, "the wifi held up on a call");
    const text = rowText(row);
    expect(text).toMatch(scorePattern(31.58));
    expect(text).not.toMatch(/(?<![\d.])(32|31|31\.6|0\.3158|0\.32) \/ 100/);
    expect(text).toMatch(/needs[ _]review/i);
    expect(text).toContain("First Café & Bar – Ridgewood/Bushwick #2 (new)");
    expect(hrefsOf(row)).toContain("/admin/cafes/1");
    expect(mentionRowProblems(viewRow(row), expected)).toEqual([]);
  });

  it("an unmatched mention says 'unmatched', links to no cafe, and shows a zero score as '0 / 100'", async () => {
    const { row, expected } = await oddRow(1003, "tiny");
    const text = rowText(row);
    expect(text).toMatch(/unmatched/i);
    expect(hrefsOf(row).filter((href) => href?.includes("/cafes/"))).toEqual(
      [],
    );
    expect(text).toMatch(scorePattern(0));
    // Its sentiment is null: nothing is made up for it.
    expect(text).not.toMatch(/\bnull\b|undefined|\[object|NaN/);
    expect(hrefsOf(row)).toContain(
      "https://example.test/r/thread?id=7&sort=top#c-12%20x",
    );
    expect(mentionRowProblems(viewRow(row), expected)).toEqual([]);
  });

  it("a mention with no score, no quote and a document without a URL renders without inventing any", async () => {
    const { row, expected } = await oddRow(1004, "Second Cafe​");
    const text = rowText(row);
    expect(text).not.toMatch(/(?<![\d.])\d+(\.\d+)? \/ 100/);
    expect(text).not.toMatch(/\bnull\b|undefined|\[object|NaN/);
    expect(
      hrefsOf(row).filter((href) => !href?.startsWith("/admin/cafes/")),
    ).toEqual([]);
    expect(text).toContain("negative");
    expect(text).toContain("blog");
    expect(mentionRowProblems(viewRow(row), expected)).toEqual([]);
  });

  it.each([
    [1005, "a quote from a document with a script address", "javascript:"],
    [1006, "a quote from a document whose address is not one", "not a url"],
  ])(
    "mention %i: a document URL that is not http(s) is never made a link",
    async (id, marker, bad) => {
      const { row, expected } = await oddRow(id, marker);
      const unsafe = hrefsOf(row).filter(
        (href) =>
          href !== null && !/^(https?:\/\/|\/admin\/cafes\/\d+$)/i.test(href),
      );
      expect(unsafe, bad).toEqual([]);
      expect(rowText(row)).toMatch(
        scorePattern(expected.mention.match_score ?? -1),
      );
      expect(mentionRowProblems(viewRow(row), expected)).toEqual([]);
    },
  );

  it("a mention whose document and cafe are missing from the dataset still gets a row", async () => {
    const { row } = await oddRow(1007, "a quote with nowhere to point");
    const text = rowText(row);
    expect(text).toContain("Dangling");
    expect(text).toMatch(scorePattern(82.35));
    expect(text).not.toMatch(/undefined|\[object|NaN/);
  });

  it("sweep: every row behind every bar of the awkward mentions shows its mention in full", async () => {
    const dataset = oddMentionDataset();
    for (const groupBy of MENTION_DIMENSIONS) {
      const params = { rowSet: MENTIONS, groupBy };
      for (const bucket of ask(dataset, params).buckets) {
        await expectRowsBehind(dataset, params, bucket);
      }
    }
  });

  it("sweep: no row of the fixture's mention tables holds a link that is neither a cafe nor an http(s) address", async () => {
    const fixture = loadFixture();
    const params = { rowSet: MENTIONS, groupBy: "match_status" };
    let rows = 0;
    for (const bucket of ask(fixture, params).buckets) {
      const pages = await readAllPages(
        fixture,
        { ...params, bar: bucket.value },
        bucket,
        dataRows,
      );
      for (const row of pages.flat()) {
        rows += 1;
        for (const href of hrefsOf(row)) {
          expect(href).toMatch(/^(https:\/\/|\/admin\/cafes\/\d+$)/);
        }
        expect(rowText(row)).toMatch(/(?<![\d.])\d+(\.\d+)? \/ 100/);
      }
    }
    expect(rows).toBe(fixture.mentions.length);
  });
});

describe("criterion 7: the state is fully in the URL", () => {
  it("loading rowSet=mentions&groupBy=attribute&bar=wifi directly renders the wifi rows table", async () => {
    const fixture = loadFixture();
    const params = { rowSet: MENTIONS, groupBy: "attribute", bar: "wifi" };
    await open(fixture, params);
    const behind = mentionRowsBehind(
      fixture,
      parseBreakdownQuery(params),
      "wifi",
    );
    expect(behind).toHaveLength(14);
    const rows = dataRows(rowsTable("wifi", 14));
    expect(rows).toHaveLength(14);
    expect(unpairedMentions(rows, behind)).toEqual([]);
    expectChart(fixture, params);
  });

  it("a mention with several attributes is listed behind each of their bars", async () => {
    const dataset = oddMentionDataset();
    for (const bar of [
      "wifi",
      "wifi_password_required",
      "Wi-Fi & more?",
      "constructor",
    ]) {
      const params = { rowSet: MENTIONS, groupBy: "attribute", bar };
      await open(dataset, params);
      const behind = mentionRowsBehind(
        dataset,
        parseBreakdownQuery(params),
        bar,
      );
      const rows = dataRows(rowsTable(bar, behind.length));
      expect(
        rows.filter((row) => rowText(row).includes("#2 (new)")),
        bar,
      ).toHaveLength(1);
      expect(rows, bar).toHaveLength(behind.length);
    }
  });

  it("'wifi' does not pull in the rows of 'wifi_password_required', nor the other way round", async () => {
    const dataset = oddMentionDataset();
    await open(dataset, {
      rowSet: MENTIONS,
      groupBy: "attribute",
      bar: "wifi_password_required",
    });
    expect(dataRows(rowsTable("wifi_password_required", 1))).toHaveLength(1);
    await open(dataset, {
      rowSet: MENTIONS,
      groupBy: "attribute",
      bar: "wifi",
    });
    expect(dataRows(rowsTable("wifi", 2))).toHaveLength(2);
  });

  it("the '(none)' attribute bar lists the mentions that carry no attribute", async () => {
    const fixture = loadFixture();
    const params = { rowSet: MENTIONS, groupBy: "attribute" };
    await expectRowsBehind(fixture, params, { value: "(none)", count: 34 });
  });

  it("the same URL opened twice shows the same page", async () => {
    const fixture = loadFixture();
    const params = {
      rowSet: MENTIONS,
      groupBy: "attribute",
      source: "reddit",
      bar: "wifi",
    };
    await open(fixture, params);
    const first = document.body.innerHTML;
    await open(fixture, params);
    expect(document.body.innerHTML).toBe(first);
  });

  it("the controls of a directly loaded URL show its state", async () => {
    const fixture = loadFixture();
    await open(fixture, {
      rowSet: MENTIONS,
      groupBy: "attribute",
      bar: "wifi",
    });
    expect(bars().length).toBeGreaterThan(0);
    expect(groupBySelect().value).toBe("attribute");
    expect(isCurrent(rowSetOption(MENTIONS))).toBe(true);
  });
});
