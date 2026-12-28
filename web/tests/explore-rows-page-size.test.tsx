// @vitest-environment jsdom
//
// Task 208, acceptance criteria 2 and 3: EXPLORE_ROWS_PAGE_SIZE lowers the
// rows page size of `/explore` for the browser tests only. Unset, the page
// lists 50 rows a page as before; set to 20, the fixture's largest bucket
// (mentions by sentiment, "positive", 39 rows) becomes two pages.
//
// Readings chosen where the spec left room:
// - The variable is read on each request, not once when the page module is
//   loaded: these tests import the page once and change the variable between
//   page loads (the browser tests start one server per setting either way).
// - A row is identified by its text across all cells; page-size-50 order is
//   what the page shows with the variable unset.
// - The pager reads "Page N of M", as task 110 wrote it.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseBreakdownQuery } from "@/lib/breakdown/engine";
import type { Dataset } from "@/lib/data/types";
import {
  cafeIdsBehind,
  dataRows,
  exploreHarness,
  mentionRowsBehind,
  nextLink,
  norm,
  pageText,
  paramsOf,
  rowText,
  rowsTable,
  shownCafeIds,
  sorted,
} from "./helpers/explore";
import type { SearchParams } from "./helpers/breakdown";
import { loadFixture } from "./helpers/rows";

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

const VARIABLE = "EXPLORE_ROWS_PAGE_SIZE";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  // Start every test with the variable unset, whatever the shell holds.
  vi.stubEnv(VARIABLE, undefined);
  state.search = "";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const { open } = exploreHarness(state);

/** The URL of the criteria: positive mentions grouped by sentiment. */
const POSITIVE = {
  rowSet: "mentions",
  groupBy: "sentiment",
  bar: "positive",
} as const;
const POSITIVE_COUNT = 39;

function setSize(value: string | undefined): void {
  vi.stubEnv(VARIABLE, value);
}

/** The rows of the positive bucket's table, as text, in the order shown. */
function positiveRows(): string[] {
  return dataRows(rowsTable("positive", POSITIVE_COUNT)).map(rowText);
}

/** The "Page N of M" text of the pager, or null when there is none. */
function pagerText(): string | null {
  const nav = screen.queryByRole("navigation", { name: /pages of rows/i });
  if (nav === null) return null;
  const match = /page\s+\d+\s+of\s+\d+/i.exec(norm(nav.textContent));
  return match === null ? null : norm(match[0]);
}

function previousLink(): URL | null {
  const links = screen
    .queryAllByRole("link")
    .filter((link) => /^\W*previous( page)?\W*$/i.test(norm(link.textContent)));
  expect(links.length, "at most one Previous link").toBeLessThanOrEqual(1);
  const href = links[0]?.getAttribute("href");
  return href == null ? null : new URL(href, "http://localhost");
}

/** The page's rows with the variable unset: page-size-50 order. */
async function defaultOrder(dataset: Dataset): Promise<string[]> {
  setSize(undefined);
  await open(dataset, POSITIVE);
  const rows = positiveRows();
  expect(rows).toHaveLength(POSITIVE_COUNT);
  return rows;
}

/** Walks every page of `params` by its Next links; returns each page's rows. */
async function walk(
  dataset: Dataset,
  params: SearchParams,
  read: () => string[],
): Promise<string[][]> {
  const pages: string[][] = [];
  let current: SearchParams | null = params;
  while (current !== null) {
    expect(pages.length, "pages walked").toBeLessThan(60);
    await open(dataset, current);
    pages.push(read());
    const next = nextLink();
    current = next === null ? null : paramsOf(next);
  }
  return pages;
}

describe("real data: the frozen fixture has the bucket the criteria name", () => {
  it("mentions by sentiment, positive, holds 39 rows", () => {
    const fixture = loadFixture();
    const query = parseBreakdownQuery(POSITIVE);
    expect(mentionRowsBehind(fixture, query, "positive")).toHaveLength(
      POSITIVE_COUNT,
    );
  });
});

describe("criterion 2: with EXPLORE_ROWS_PAGE_SIZE unset, the positive bucket is one page of 39 rows", () => {
  it("lists all 39 rows, with no pager and no Next link", async () => {
    await open(loadFixture(), POSITIVE);
    expect(positiveRows()).toHaveLength(POSITIVE_COUNT);
    expect(pagerText()).toBeNull();
    expect(nextLink()).toBeNull();
  });

  it("page=2 with the variable unset still shows the one page of 39 rows", async () => {
    const fixture = loadFixture();
    const all = await defaultOrder(fixture);
    await open(fixture, { ...POSITIVE, page: "2" });
    expect(positiveRows()).toEqual(all);
  });

  it.each([
    ["empty", ""],
    ["zero", "0"],
    ["negative", "-5"],
    ["over 50", "51"],
    ["not a number", "abc"],
    ["a decimal", "20.5"],
    ["20 with spaces", " 20 "],
    ["full-width 20", "\uFF12\uFF10"],
    ["20 after a zero-width space", "\u200B20"],
  ])(
    "an unusable value (%s) behaves as unset: one page of 39",
    async (_label, value) => {
      const fixture = loadFixture();
      const all = await defaultOrder(fixture);
      setSize(value);
      await open(fixture, POSITIVE);
      expect(positiveRows()).toEqual(all);
      expect(pagerText()).toBeNull();
      expect(pageText()).not.toMatch(/undefined|NaN|Infinity|\[object/);
    },
  );

  it("50 behaves as unset", async () => {
    const fixture = loadFixture();
    const all = await defaultOrder(fixture);
    setSize("50");
    await open(fixture, POSITIVE);
    expect(positiveRows()).toEqual(all);
  });
});

describe("criterion 3: with EXPLORE_ROWS_PAGE_SIZE=20, page 2 holds rows 21 to 39 and page 3 clamps to page 2", () => {
  it("page=2 renders exactly 19 rows, the first being the 21st row of page-size-50 order", async () => {
    const fixture = loadFixture();
    const all = await defaultOrder(fixture);
    setSize("20");
    await open(fixture, { ...POSITIVE, page: "2" });
    const rows = positiveRows();
    expect(rows).toHaveLength(19);
    expect(rows[0]).toBe(all[20]);
    expect(rows).toEqual(all.slice(20));
  });

  it('page=2 says "Page 2 of 2" and "showing 21 to 39", with Previous and no Next', async () => {
    setSize("20");
    await open(loadFixture(), { ...POSITIVE, page: "2" });
    expect(pagerText()).toBe("Page 2 of 2");
    expect(pageText()).toMatch(/showing 21 to 39/i);
    expect(nextLink()).toBeNull();
    const previous = previousLink();
    expect(previous).not.toBeNull();
    expect(["1", null]).toContain(previous?.searchParams.get("page"));
    expect(previous?.searchParams.get("bar")).toBe("positive");
  });

  it("page 1 (no page parameter) holds the first 20 rows and says Page 1 of 2", async () => {
    const fixture = loadFixture();
    const all = await defaultOrder(fixture);
    setSize("20");
    await open(fixture, POSITIVE);
    expect(positiveRows()).toEqual(all.slice(0, 20));
    expect(pagerText()).toBe("Page 1 of 2");
    const next = nextLink();
    expect(next?.searchParams.get("page")).toBe("2");
    expect(next?.searchParams.get("bar")).toBe("positive");
    expect(next?.searchParams.get("rowSet")).toBe("mentions");
    expect(next?.searchParams.get("groupBy")).toBe("sentiment");
  });

  it.each(["3", "4", "99", "9007199254740993"])(
    "page=%s clamps to page 2: the same 19 rows and Page 2 of 2",
    async (page) => {
      const fixture = loadFixture();
      const all = await defaultOrder(fixture);
      setSize("20");
      await open(fixture, { ...POSITIVE, page });
      expect(positiveRows()).toEqual(all.slice(20));
      expect(pagerText()).toBe("Page 2 of 2");
    },
  );

  it.each(["0", "-1", "abc", "2.5", ""])(
    "a page that is not a page number (%j) shows page 1 of 2",
    async (page) => {
      const fixture = loadFixture();
      const all = await defaultOrder(fixture);
      setSize("20");
      await open(fixture, { ...POSITIVE, page });
      expect(positiveRows()).toEqual(all.slice(0, 20));
      expect(pagerText()).toBe("Page 1 of 2");
    },
  );

  it("the heading still counts every row of the bucket, not one page", async () => {
    setSize("20");
    await open(loadFixture(), { ...POSITIVE, page: "2" });
    // rowsTable finds the heading "positive: 39 rows" or fails.
    expect(dataRows(rowsTable("positive", POSITIVE_COUNT))).toHaveLength(19);
  });

  it("the setting is read per request: changing it between page loads changes the paging", async () => {
    const fixture = loadFixture();
    setSize("20");
    await open(fixture, POSITIVE);
    expect(positiveRows()).toHaveLength(20);
    setSize(undefined);
    await open(fixture, POSITIVE);
    expect(positiveRows()).toHaveLength(39);
    setSize("10");
    await open(fixture, POSITIVE);
    expect(positiveRows()).toHaveLength(10);
    expect(pagerText()).toBe("Page 1 of 4");
  });
});

describe("criterion 3, sweep: every page size splits the bucket into full pages that together are the page-size-50 order", () => {
  it.each([1, 2, 7, 16, 20, 31, 32, 33, 38, 39, 40, 49])(
    "EXPLORE_ROWS_PAGE_SIZE=%i",
    async (size) => {
      const fixture = loadFixture();
      const all = await defaultOrder(fixture);
      setSize(String(size));
      const pages = await walk(fixture, POSITIVE, positiveRows);
      const expected: number[] = [];
      for (let left = POSITIVE_COUNT; left > 0; left -= size) {
        expected.push(Math.min(size, left));
      }
      expect(pages.map((page) => page.length)).toEqual(expected);
      expect(pages.flat()).toEqual(all);
    },
  );

  it("the cafes row set obeys the same setting: Manhattan's 20 cafes at 7 a page are pages of 7, 7 and 6", async () => {
    const fixture = loadFixture();
    const params = { bar: "Manhattan" };
    setSize("7");
    const pages = await walk(fixture, params, () =>
      shownCafeIds(rowsTable("Manhattan", 20)).map(String),
    );
    expect(pages.map((page) => page.length)).toEqual([7, 7, 6]);
    expect(sorted(pages.flat().map(Number))).toEqual(
      cafeIdsBehind(fixture, parseBreakdownQuery({}), "Manhattan"),
    );
  });
});
