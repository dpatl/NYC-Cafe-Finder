// @vitest-environment jsdom
//
// Task 110, acceptance criterion 4 and the controls of the `/explore` page:
// the multi-select filter of each dimension and the row-set toggle.
//
// A change of a control is followed the way a browser would: the address the
// router was sent to (or a link's `href`) is opened as a new page load. What
// the tests rely on is listed at the top of `helpers/explore.ts`: a filter is
// a `role="group"` named after its dimension, holding one checkbox per value
// whose `value` attribute is the bucket value.
//
// Readings chosen where the spec left room:
// - A filter offers every value its dimension takes over the whole row set,
//   whatever the other filters are, so a second value can always be added.
// - Changing the row set or the grouping drops `bar`; changing a filter may
//   keep it, but never keeps a page beyond the first.
// - Whether a filter value that is in the URL but not in the data gets a
//   checkbox is left open.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { breakdown, parseBreakdownQuery } from "@/lib/breakdown/engine";
import { makeDataset } from "@/lib/data/testing";
import {
  CAFE_DIMENSIONS,
  MENTION_DIMENSIONS,
  dimensionKeys,
  type SearchParams,
} from "./helpers/breakdown";
import {
  ODD_BOROUGHS,
  allValues,
  barFor,
  barNames,
  checkedValues,
  dataRows,
  expectChart,
  expectedBarNames,
  exploreHarness,
  filterGroups,
  filterValues,
  groupBySelect,
  groupByValues,
  isCurrent,
  mentionRowsBehind,
  oddBoroughDataset,
  oddMentionDataset,
  paramsOf,
  rowSetOption,
  rowsTable,
  shownCafeIds,
  sorted,
  cafeIdsBehind,
  unpairedMentions,
} from "./helpers/explore";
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

const { open, activate, toggleFilter, follow } = exploreHarness(state);

const ROW_SETS = ["cafes", "mentions"] as const;
const ALL_KEYS = [...new Set([...CAFE_DIMENSIONS, ...MENTION_DIMENSIONS])];

function expectFirstPage(url: URL): void {
  expect(["1", null]).toContain(url.searchParams.get("page"));
}

/** The row set and grouping an address names are valid together as written. */
function expectValidPair(url: URL, rowSet: "cafes" | "mentions"): void {
  const named = url.searchParams.get("rowSet");
  if (rowSet === "cafes") expect(["cafes", null]).toContain(named);
  else expect(named).toBe("mentions");
  const groupBy = url.searchParams.get("groupBy");
  expect([...dimensionKeys(rowSet), null]).toContain(groupBy);
  expect(parseBreakdownQuery(paramsOf(url)).rowSet).toBe(rowSet);
}

describe("criterion 4: one filter per dimension valid for the row set", () => {
  it.each(ROW_SETS)(
    "%s: a filter group for each of its dimensions and none for the others",
    async (rowSet) => {
      await open(loadFixture(), { rowSet });
      const valid: readonly string[] = dimensionKeys(rowSet);
      for (const key of ALL_KEYS) {
        expect(filterGroups(key), key).toHaveLength(
          valid.includes(key) ? 1 : 0,
        );
      }
    },
  );

  it.each(ROW_SETS)(
    "%s: each filter offers every value of its dimension once, and nothing is ticked by default",
    async (rowSet) => {
      const fixture = loadFixture();
      await open(fixture, { rowSet });
      for (const key of dimensionKeys(rowSet)) {
        expect(filterValues(key).sort(), key).toEqual(
          allValues(fixture, rowSet, key),
        );
        expect(checkedValues(key), key).toEqual([]);
      }
    },
  );

  it("a filter keeps offering the values the current filters exclude", async () => {
    const fixture = loadFixture();
    await open(fixture, {
      rowSet: "mentions",
      groupBy: "sentiment",
      source: "reddit",
      match_status: "matched",
    });
    for (const key of MENTION_DIMENSIONS) {
      const offered = filterValues(key);
      for (const value of allValues(fixture, "mentions", key)) {
        expect(offered, `${key} offers ${value}`).toContain(value);
      }
      expect(new Set(offered).size, `${key} has no duplicate`).toBe(
        offered.length,
      );
    }
    expect(checkedValues("source")).toEqual(["reddit"]);
    expect(checkedValues("match_status")).toEqual(["matched"]);
    expect(checkedValues("sentiment")).toEqual([]);
  });

  it("every checkbox has a name a person can read", async () => {
    await open(loadFixture(), { rowSet: "mentions" });
    for (const key of MENTION_DIMENSIONS) {
      for (const box of filterGroups(key)[0]?.querySelectorAll(
        'input[type="checkbox"], [role="checkbox"]',
      ) ?? []) {
        const value = box.getAttribute("value") ?? "";
        const label =
          box.getAttribute("aria-label") ??
          box.closest("label")?.textContent ??
          (box.id
            ? document.querySelector(`label[for="${CSS.escape(box.id)}"]`)
                ?.textContent
            : null) ??
          "";
        expect(label.trim(), `${key} ${value}`).not.toBe("");
      }
    }
  });
});

describe("criterion 4: applying a filter updates the URL, and the bar counts equal breakdown with that filter", () => {
  it("source = reddit on mentions by sentiment", async () => {
    const fixture = loadFixture();
    const start = { rowSet: "mentions", groupBy: "sentiment" };
    await open(fixture, start);
    const before = barNames();
    const url = toggleFilter("source", "reddit");
    expect(url.pathname).toBe("/explore");
    expect(url.searchParams.getAll("source")).toEqual(["reddit"]);
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "mentions",
      groupBy: "sentiment",
      filters: { source: ["reddit"] },
    });

    await follow(fixture, url);
    const expected = breakdown(fixture, {
      rowSet: "mentions",
      groupBy: "sentiment",
      filters: { source: ["reddit"] },
    });
    expect(barNames()).toEqual(expectedBarNames(expected));
    expect(barNames()).not.toEqual(before);
    expect(checkedValues("source")).toEqual(["reddit"]);
    expect(groupBySelect().value).toBe("sentiment");
    expect(isCurrent(rowSetOption("mentions"))).toBe(true);
  });

  it("the rows behind a bar respect the same filter", async () => {
    const fixture = loadFixture();
    const params = {
      rowSet: "mentions",
      groupBy: "sentiment",
      source: "reddit",
    };
    const query = parseBreakdownQuery(params);
    const { buckets } = breakdown(fixture, query);
    const unfiltered = breakdown(fixture, { ...query, filters: {} }).buckets;
    for (const bucket of buckets) {
      await open(fixture, params);
      const url = activate(barFor(bucket.value, bucket.count));
      expect(url.searchParams.getAll("bar")).toEqual([bucket.value]);
      expect(parseBreakdownQuery(paramsOf(url))).toEqual(query);
      await follow(fixture, url);
      const behind = mentionRowsBehind(fixture, query, bucket.value);
      const rows = dataRows(rowsTable(bucket.value, bucket.count));
      expect(rows, bucket.value).toHaveLength(behind.length);
      expect(unpairedMentions(rows, behind), bucket.value).toEqual([]);
      // Every row is from reddit, and the chart above still shows the filter.
      for (const row of rows) expect(row.textContent).toContain("reddit");
      expectChart(fixture, params);
      expect(checkedValues("source")).toEqual(["reddit"]);
    }
    // The filter did narrow something, or this test proves nothing.
    expect(buckets).not.toEqual(unfiltered);
  });

  it("a second value of the same filter is added to the first (either matches)", async () => {
    const fixture = loadFixture();
    const start = {
      rowSet: "mentions",
      groupBy: "sentiment",
      source: "reddit",
    };
    await open(fixture, start);
    const url = toggleFilter("source", "blog");
    expect(url.searchParams.getAll("source").sort()).toEqual([
      "blog",
      "reddit",
    ]);
    await follow(fixture, url);
    const result = expectChart(fixture, paramsOf(url));
    expect(result.totalRows).toBe(
      breakdown(fixture, {
        rowSet: "mentions",
        groupBy: "sentiment",
        filters: { source: ["reddit", "blog"] },
      }).totalRows,
    );
    expect(checkedValues("source")).toEqual(["blog", "reddit"]);
  });

  it("a filter on another dimension is combined with the first (both must match)", async () => {
    const fixture = loadFixture();
    const start = {
      rowSet: "mentions",
      groupBy: "attribute",
      source: "reddit",
    };
    await open(fixture, start);
    const url = toggleFilter("sentiment", "positive");
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "mentions",
      groupBy: "attribute",
      filters: { source: ["reddit"], sentiment: ["positive"] },
    });
    await follow(fixture, url);
    expectChart(fixture, paramsOf(url));
  });

  it("unticking the only value removes the parameter, leaving no empty one behind", async () => {
    const fixture = loadFixture();
    await open(fixture, {
      rowSet: "mentions",
      groupBy: "sentiment",
      source: "reddit",
    });
    const url = toggleFilter("source", "reddit");
    expect(url.searchParams.has("source")).toBe(false);
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "mentions",
      groupBy: "sentiment",
      filters: {},
    });
    for (const [, value] of url.searchParams) expect(value).not.toBe("");
  });

  it("unticking one of two values keeps the other", async () => {
    await open(loadFixture(), {
      rowSet: "mentions",
      groupBy: "sentiment",
      source: ["reddit", "blog"],
      match_status: "matched",
    });
    const url = toggleFilter("source", "reddit");
    expect(parseBreakdownQuery(paramsOf(url)).filters).toEqual({
      source: ["blog"],
      match_status: ["matched"],
    });
  });

  it("a filter on the cafes row set narrows the chart and the rows", async () => {
    const fixture = loadFixture();
    await open(fixture, { groupBy: "category" });
    const url = toggleFilter("borough", "Brooklyn");
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "cafes",
      groupBy: "category",
      filters: { borough: ["Brooklyn"] },
    });
    await follow(fixture, url);
    const result = expectChart(fixture, paramsOf(url));
    expect(result.totalRows).toBe(13);
    const top = result.buckets[0];
    if (!top) throw new Error("no bucket");
    await follow(fixture, activate(barFor(top.value, top.count)));
    expect(sorted(shownCafeIds(rowsTable(top.value, top.count)))).toEqual(
      cafeIdsBehind(fixture, result.query, top.value),
    );
  });

  it("filtering and grouping by attribute shows what else the filtered mentions talk about", async () => {
    const fixture = loadFixture();
    const params = {
      rowSet: "mentions",
      groupBy: "attribute",
      attribute: "outlets",
    };
    await open(fixture, params);
    const result = expectChart(fixture, params);
    expect(result.totalRows).toBe(10);
    expect(result.buckets.length).toBeGreaterThan(1);
    expect(checkedValues("attribute")).toEqual(["outlets"]);
  });

  it("changing a filter keeps the row set and the grouping, and never a later page", async () => {
    const fixture = loadFixture();
    await open(fixture, {
      rowSet: "mentions",
      groupBy: "source",
      bar: "reddit",
      page: "2",
    });
    const url = toggleFilter("sentiment", "neutral");
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "mentions",
      groupBy: "source",
      filters: { sentiment: ["neutral"] },
    });
    expectFirstPage(url);
  });

  it("a filter in the URL that belongs to the other row set is ignored, as in the engine", async () => {
    const fixture = loadFixture();
    const params = { rowSet: "cafes", source: "reddit", sentiment: "mixed" };
    await open(fixture, params);
    expect(expectChart(fixture, params).totalRows).toBe(fixture.cafes.length);
  });

  it("sweep: every single value of every filter, both row sets, gives the engine's bars and ticks its box", async () => {
    const fixture = loadFixture();
    let checked = 0;
    for (const rowSet of ROW_SETS) {
      const keys = dimensionKeys(rowSet);
      for (const [index, key] of keys.entries()) {
        // Group by the next dimension, so filter and grouping differ.
        const groupBy = keys[(index + 1) % keys.length] as string;
        for (const value of allValues(fixture, rowSet, key)) {
          const params: SearchParams = { rowSet, groupBy, [key]: value };
          await open(fixture, params);
          const result = expectChart(fixture, params);
          expect(result.totalRows, `${key}=${value}`).toBeGreaterThan(0);
          expect(checkedValues(key), `${key}=${value}`).toEqual([value]);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it("sweep: ticking each value of each mention filter leads to an address the engine reads back exactly", async () => {
    const dataset = makeDataset({ cafeCount: 40 });
    for (const key of MENTION_DIMENSIONS) {
      for (const value of allValues(dataset, "mentions", key)) {
        await open(dataset, { rowSet: "mentions", groupBy: "match_status" });
        const url = toggleFilter(key, value);
        expect(parseBreakdownQuery(paramsOf(url)), `${key}=${value}`).toEqual({
          rowSet: "mentions",
          groupBy: "match_status",
          filters: { [key]: [value] },
        });
      }
    }
  });

  it("sweep: awkward filter values survive the trip through the URL exactly", async () => {
    const dataset = oddBoroughDataset();
    for (const value of [...ODD_BOROUGHS, "(none)"]) {
      await open(dataset, { groupBy: "category" });
      const url = toggleFilter("borough", value);
      expect(url.searchParams.getAll("borough"), value).toEqual([value]);
      await follow(dataset, url);
      const result = expectChart(dataset, paramsOf(url));
      expect(result.totalRows, value).toBe(
        dataset.cafes.filter((cafe) => (cafe.borough ?? "(none)") === value)
          .length,
      );
      expect(checkedValues("borough"), value).toEqual([value]);
    }
  });

  it("attribute names that are prefixes of each other, or object keys, filter separately", async () => {
    const dataset = oddMentionDataset();
    for (const value of allValues(dataset, "mentions", "attribute")) {
      await open(dataset, { rowSet: "mentions", groupBy: "sentiment" });
      const url = toggleFilter("attribute", value);
      expect(url.searchParams.getAll("attribute"), value).toEqual([value]);
      await follow(dataset, url);
      expectChart(dataset, paramsOf(url));
      expect(checkedValues("attribute"), value).toEqual([value]);
    }
  });
});

describe("spec: the row set toggle", () => {
  it("switching to mentions names the row set, a grouping valid for it, and no bar", async () => {
    const fixture = loadFixture();
    await open(fixture);
    expect(isCurrent(rowSetOption("cafes"))).toBe(true);
    const url = activate(rowSetOption("mentions"));
    expectValidPair(url, "mentions");
    expect(url.searchParams.has("bar")).toBe(false);
    await follow(fixture, url);
    expectChart(fixture, paramsOf(url));
    expect(isCurrent(rowSetOption("mentions"))).toBe(true);
    expect(isCurrent(rowSetOption("cafes"))).toBe(false);
    expect(groupByValues().sort()).toEqual([...MENTION_DIMENSIONS].sort());
  });

  it.each(["work_friendly", "match_exclude"])(
    "from cafes by %s, a grouping mentions do not have, the switch does not fall back to cafes",
    async (groupBy) => {
      const fixture = loadFixture();
      await open(fixture, {
        groupBy,
        work_friendly: "yes",
        bar: "yes",
        page: "3",
      });
      const url = activate(rowSetOption("mentions"));
      expectValidPair(url, "mentions");
      expect(url.searchParams.has("bar")).toBe(false);
      expectFirstPage(url);
      await follow(fixture, url);
      const result = expectChart(fixture, paramsOf(url));
      expect(result.query.rowSet).toBe("mentions");
      expect(result.totalRows).toBeGreaterThan(0);
    },
  );

  it.each(MENTION_DIMENSIONS)(
    "from mentions by %s, switching to cafes names a grouping cafes have and no bar",
    async (groupBy) => {
      const fixture = loadFixture();
      await open(fixture, {
        rowSet: "mentions",
        groupBy,
        source: "reddit",
        bar: "wifi",
      });
      const url = activate(rowSetOption("cafes"));
      expectValidPair(url, "cafes");
      expect(url.searchParams.has("bar")).toBe(false);
      await follow(fixture, url);
      const result = expectChart(fixture, paramsOf(url));
      expect(result.query.rowSet).toBe("cafes");
      expect(groupByValues().sort()).toEqual([...CAFE_DIMENSIONS].sort());
    },
  );

  it("choosing the row set already shown changes nothing that matters", async () => {
    const fixture = loadFixture();
    const params = { rowSet: "mentions", groupBy: "attribute", source: "blog" };
    await open(fixture, params);
    const option = rowSetOption("mentions");
    expect(isCurrent(option)).toBe(true);
    let url: URL;
    try {
      url = activate(option);
    } catch {
      // Doing nothing at all is fine too.
      return;
    }
    expectValidPair(url, "mentions");
  });
});
