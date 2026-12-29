// @vitest-environment jsdom
//
// Task 110, acceptance criteria 1, 2, 6 and 8: the chart of the `/explore`
// page, its group-by menu, the empty state, and the colour sweep of
// `src/components/explore`. Criteria 3, 5 and 7 (rows behind a bar) are in
// `explore-page-rows.test.tsx`; criterion 4 (filters) and the row-set toggle
// are in `explore-page-filters.test.tsx`.
//
// Every expected number comes from the breakdown engine (task 108). What the
// tests rely on in the page is listed at the top of `helpers/explore.ts`.
// Bars are compared as a set of "<value>: <count>" names, not in order: the
// spec lets `(none)` and `(unmatched)` be shown apart from the real values.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { breakdown, parseBreakdownQuery } from "@/lib/breakdown/engine";
import { makeDataset } from "@/lib/data/testing";
import {
  CAFE_DIMENSIONS,
  MENTION_DIMENSIONS,
  type SearchParams,
} from "./helpers/breakdown";
import { findHardCodedColours } from "./helpers/colour-scan";
import {
  EMPTY_TEXT,
  ODD_BOROUGHS,
  barFor,
  barNames,
  bars,
  expectChart,
  expectedBarNames,
  exploreHarness,
  groupBySelect,
  groupByValues,
  isCurrent,
  oddBoroughDataset,
  pageText,
  paramsOf,
  rowSetOption,
  rowsHeadings,
} from "./helpers/explore";
import { readWeb, walkWeb } from "./helpers/repo";
import { cafeRow, loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  failure: undefined as Error | undefined,
  search: "",
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => {
    if (state.failure) throw state.failure;
    return state.dataset;
  }),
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

const { open, chooseGroupBy, follow } = exploreHarness(state);

/** `page` in an address is missing or the first page. */
function expectFirstPage(url: URL): void {
  expect(["1", null]).toContain(url.searchParams.get("page"));
}

describe("criterion 1: with default URL state the page renders the cafes-by-borough chart", () => {
  it("renders one bar per bucket of breakdown(fixture, cafes by borough), named '<value>: <count>'", async () => {
    const fixture = loadFixture();
    await open(fixture);
    const expected = breakdown(fixture, {
      rowSet: "cafes",
      groupBy: "borough",
    });
    expect(bars()).toHaveLength(expected.buckets.length);
    expect(barNames()).toEqual(expectedBarNames(expected));
    // The committed fixture, so a change to it or to the engine shows here.
    expect(barNames()).toEqual([
      "(none): 1",
      "Bronx: 5",
      "Brooklyn: 13",
      "Manhattan: 20",
      "Queens: 5",
      "Staten Island: 3",
    ]);
  });

  it("each bar can be reached by keyboard and is not hidden from assistive technology", async () => {
    await open(loadFixture());
    expect(bars().length).toBeGreaterThan(0);
    for (const bar of bars()) {
      const name = bar.getAttribute("aria-label") ?? bar.textContent;
      expect(["BUTTON", "A"], `${name} is a button or a link`).toContain(
        bar.tagName,
      );
      if (bar instanceof HTMLAnchorElement) {
        expect(bar.getAttribute("href"), `${name} has an href`).toBeTruthy();
      } else {
        expect((bar as HTMLButtonElement).disabled, `${name}`).toBe(false);
      }
      expect(
        bar.tabIndex,
        `${name} is in the tab order`,
      ).toBeGreaterThanOrEqual(0);
      expect(bar.closest('[aria-hidden="true"]'), `${name}`).toBeNull();
      expect(bar.closest("[hidden]"), `${name}`).toBeNull();
      bar.focus();
      expect(document.activeElement, `${name} takes focus`).toBe(bar);
    }
  });

  it("shows no rows table, no rows heading and no empty state before a bar is chosen", async () => {
    await open(loadFixture());
    expect(rowsHeadings()).toEqual([]);
    expect(document.querySelector("table")).toBeNull();
    expect(document.querySelector('a[href*="/cafes/"]')).toBeNull();
    expect(pageText()).not.toContain(EMPTY_TEXT);
  });

  it("keeps a page heading, and the controls show the default state", async () => {
    await open(loadFixture());
    expect(screen.getAllByRole("heading")[0]?.textContent).toMatch(/explore/i);
    expect(isCurrent(rowSetOption("cafes"))).toBe(true);
    expect(isCurrent(rowSetOption("mentions"))).toBe(false);
    expect(groupBySelect().value).toBe("borough");
  });

  it("the explicit default URL renders the same bars as the empty one", async () => {
    const fixture = loadFixture();
    await open(fixture);
    const byDefault = barNames();
    await open(fixture, { rowSet: "cafes", groupBy: "borough" });
    expect(barNames()).toEqual(byDefault);
  });

  it("renders the buckets of a synthetic dataset too (makeDataset)", async () => {
    const dataset = makeDataset({ cafeCount: 23 });
    await open(dataset);
    const result = expectChart(dataset, {});
    expect(result.buckets).toHaveLength(5);
  });

  it("names a bar for every awkward borough exactly once (URL characters, accents, emoji, look-alikes, object keys)", async () => {
    const dataset = oddBoroughDataset();
    await open(dataset);
    const result = expectChart(dataset, {});
    expect(result.buckets).toHaveLength(ODD_BOROUGHS.length + 1);
    for (const bucket of result.buckets) barFor(bucket.value, bucket.count);
  });

  it("renders a bar for an empty and for a white-space-only borough instead of failing", async () => {
    const dataset = makeDataset({
      cafes: ["", "   ", "\t", "Queens"].map((borough, index) =>
        cafeRow({ id: index + 1, borough }),
      ),
      mentions: [],
      documents: [],
    });
    await open(dataset);
    expect(bars()).toHaveLength(4);
    barFor("Queens", 1);
  });

  it("shows a count of one and a count over 999 as plain digits", async () => {
    const cafes = Array.from({ length: 1001 }, (_, index) =>
      cafeRow({ id: index + 1, borough: index === 0 ? "Bronx" : "Queens" }),
    );
    const dataset = makeDataset({ cafes, mentions: [], documents: [] });
    await open(dataset);
    barFor("Bronx", 1);
    barFor("Queens", 1000);
  });
});

describe("criterion 2: the group-by control", () => {
  it("on the cafes row set offers exactly borough, category, work friendly and match exclude", async () => {
    await open(loadFixture());
    expect(groupByValues().sort()).toEqual([...CAFE_DIMENSIONS].sort());
    for (const option of Array.from(groupBySelect().options)) {
      expect(option.textContent?.trim(), option.value).not.toBe("");
    }
  });

  it("on the mentions row set offers exactly the six listed fields", async () => {
    await open(loadFixture(), { rowSet: "mentions" });
    expect(groupByValues().sort()).toEqual([...MENTION_DIMENSIONS].sort());
    expect(groupBySelect().value).toBe("borough");
    expect(isCurrent(rowSetOption("mentions"))).toBe(true);
    expect(isCurrent(rowSetOption("cafes"))).toBe(false);
  });

  it.each(MENTION_DIMENSIONS)(
    "mentions: choosing %s updates the URL, and that page renders bars equal to the engine's buckets",
    async (key) => {
      const fixture = loadFixture();
      // Start from another grouping, so choosing `key` is a change.
      const start = key === "borough" ? "sentiment" : "borough";
      await open(fixture, { rowSet: "mentions", groupBy: start });
      const url = chooseGroupBy(key);
      expect(parseBreakdownQuery(paramsOf(url))).toEqual({
        rowSet: "mentions",
        groupBy: key,
        filters: {},
      });
      await follow(fixture, url);
      const result = expectChart(fixture, { rowSet: "mentions", groupBy: key });
      expect(result.buckets.length).toBeGreaterThan(1);
      expect(bars()).toHaveLength(result.buckets.length);
      expect(groupBySelect().value).toBe(key);
    },
  );

  it.each(CAFE_DIMENSIONS)(
    "cafes: choosing %s updates the URL, and that page renders bars equal to the engine's buckets",
    async (key) => {
      const fixture = loadFixture();
      const start = key === "borough" ? "category" : "borough";
      await open(fixture, { groupBy: start });
      const url = chooseGroupBy(key);
      expect(parseBreakdownQuery(paramsOf(url))).toEqual({
        rowSet: "cafes",
        groupBy: key,
        filters: {},
      });
      await follow(fixture, url);
      expectChart(fixture, { rowSet: "cafes", groupBy: key });
      expect(groupBySelect().value).toBe(key);
    },
  );

  it("the attribute chart of the fixture counts a mention under each of its attributes, and '(none)' for those with none", async () => {
    const fixture = loadFixture();
    await open(fixture, { rowSet: "mentions", groupBy: "attribute" });
    const result = expectChart(fixture, {
      rowSet: "mentions",
      groupBy: "attribute",
    });
    barFor("(none)", 34);
    barFor("laptop_friendly", 16);
    barFor("wifi", 14);
    barFor("wifi_password_required", 1);
    const counted = result.buckets.reduce(
      (sum, bucket) => sum + bucket.count,
      0,
    );
    expect(counted).toBeGreaterThan(result.totalRows);
  });

  it("the borough chart of mentions shows '(unmatched)' and '(none)' as their own bars", async () => {
    const fixture = loadFixture();
    await open(fixture, { rowSet: "mentions", groupBy: "borough" });
    expectChart(fixture, { rowSet: "mentions", groupBy: "borough" });
    barFor("(unmatched)", 32);
  });

  it("sweep: every row set and grouping, on the fixture and on makeDataset(), renders the engine's buckets", async () => {
    const datasets = [
      loadFixture(),
      makeDataset(),
      makeDataset({ cafeCount: 120 }),
    ];
    for (const dataset of datasets) {
      for (const [rowSet, keys] of [
        ["cafes", CAFE_DIMENSIONS],
        ["mentions", MENTION_DIMENSIONS],
      ] as const) {
        for (const groupBy of keys) {
          await open(dataset, { rowSet, groupBy });
          expectChart(dataset, { rowSet, groupBy });
          expect(groupBySelect().value).toBe(groupBy);
        }
      }
    }
  });

  it("changing the grouping keeps the row set and the filters, and drops the chosen bar and the page", async () => {
    const fixture = loadFixture();
    await open(fixture, {
      rowSet: "mentions",
      groupBy: "source",
      sentiment: ["positive", "mixed"],
      match_status: "matched",
      bar: "reddit",
      page: "2",
    });
    const url = chooseGroupBy("attribute");
    expect(parseBreakdownQuery(paramsOf(url))).toEqual({
      rowSet: "mentions",
      groupBy: "attribute",
      filters: { sentiment: ["positive", "mixed"], match_status: ["matched"] },
    });
    // "reddit" is a source, not an attribute: the old bar means nothing now.
    expect(url.searchParams.has("bar")).toBe(false);
    expectFirstPage(url);
  });

  it.each<[string, SearchParams]>([
    [
      "a grouping of the other row set",
      { rowSet: "cafes", groupBy: "attribute" },
    ],
    [
      "a cafes-only grouping on mentions",
      { rowSet: "mentions", groupBy: "work_friendly" },
    ],
    ["a row set in the wrong case", { rowSet: "Cafes", groupBy: "borough" }],
    [
      "a grouping in the wrong case",
      { rowSet: "mentions", groupBy: "Sentiment" },
    ],
    ["an unknown row set", { rowSet: "creators" }],
    ["an empty row set and grouping", { rowSet: "", groupBy: "" }],
    ["a padded grouping", { rowSet: "mentions", groupBy: " source " }],
    [
      "a repeated row set and grouping",
      { rowSet: ["mentions", "cafes"], groupBy: ["source", "sentiment"] },
    ],
    ["an object key as grouping", { groupBy: "__proto__" }],
    ["unknown parameters", { utm_source: "x", q: "coffee", sort: "name" }],
  ])(
    "a URL with %s renders what parseBreakdownQuery makes of it, never an error",
    async (_label, params) => {
      const fixture = loadFixture();
      await open(fixture, params);
      const { query } = expectChart(fixture, params);
      expect(bars().length).toBeGreaterThan(0);
      expect(groupBySelect().value).toBe(query.groupBy);
      expect(isCurrent(rowSetOption(query.rowSet))).toBe(true);
    },
  );
});

describe('criterion 6: filters that match nothing render "No rows match these filters" and no chart bars', () => {
  it("a borough no cafe has", async () => {
    const fixture = loadFixture();
    await open(fixture, { borough: "Atlantis" });
    expect(pageText()).toContain(EMPTY_TEXT);
    expect(bars()).toEqual([]);
    expect(expectChart(fixture, { borough: "Atlantis" }).totalRows).toBe(0);
  });

  it("filters that contradict each other (matched mentions with an unmatched borough)", async () => {
    const fixture = loadFixture();
    const params = {
      rowSet: "mentions",
      groupBy: "sentiment",
      match_status: "matched",
      borough: "(unmatched)",
    };
    await open(fixture, params);
    expect(pageText()).toContain(EMPTY_TEXT);
    expect(bars()).toEqual([]);
  });

  it.each([
    ["an empty value", ""],
    ["white space only", "   "],
    ["the wrong case", "manhattan"],
    ["a trailing space", "Manhattan "],
    ["two values joined by a comma", "Manhattan,Brooklyn"],
    ["a prefix of a real value", "Manhat"],
    ["a zero-width character inside", "Man​hattan"],
  ])(
    "a borough filter with %s matches nothing, as in the engine",
    async (_label, value) => {
      const fixture = loadFixture();
      await open(fixture, { borough: value });
      expect(expectChart(fixture, { borough: value }).totalRows).toBe(0);
      expect(pageText()).toContain(EMPTY_TEXT);
    },
  );

  it("is not shown when one of two values of a filter matches", async () => {
    const fixture = loadFixture();
    const params = { borough: ["Atlantis", "Brooklyn"] };
    await open(fixture, params);
    expect(expectChart(fixture, params).totalRows).toBe(13);
    expect(pageText()).not.toContain(EMPTY_TEXT);
  });

  it("the mentions row set of a dataset with no mentions", async () => {
    const dataset = makeDataset({ cafeCount: 4, mentions: [] });
    await open(dataset, { rowSet: "mentions", groupBy: "attribute" });
    expect(pageText()).toContain(EMPTY_TEXT);
    expect(bars()).toEqual([]);
  });

  it("shows no rows of a bar chosen earlier", async () => {
    await open(loadFixture(), { borough: "Atlantis", bar: "Manhattan" });
    expect(pageText()).toContain(EMPTY_TEXT);
    expect(bars()).toEqual([]);
    expect(document.querySelector('a[href*="/cafes/"]')).toBeNull();
  });

  it("keeps the controls, so the filter can be changed", async () => {
    await open(loadFixture(), { borough: "Atlantis" });
    expect(groupBySelect().value).toBe("borough");
    expect(rowSetOption("cafes")).toBeTruthy();
    expect(rowSetOption("mentions")).toBeTruthy();
  });
});

describe("spec: a data source problem is not shown as an empty chart", () => {
  it("lets the DataSourceError through to the error page, or shows its message", async () => {
    const failure = new Error(
      'CAFE_DATA_SOURCE is "bogus", which is not known',
    );
    failure.name = "DataSourceError";
    state.failure = failure;
    try {
      let thrown: unknown;
      try {
        await open(loadFixture());
      } catch (error) {
        thrown = error;
      }
      if (thrown !== undefined) {
        expect(thrown).toBe(failure);
      } else {
        expect(pageText()).toContain("CAFE_DATA_SOURCE");
        expect(bars()).toEqual([]);
        expect(pageText()).not.toContain(EMPTY_TEXT);
      }
    } finally {
      state.failure = undefined;
    }
  });
});

describe("criterion 8: no hex colour literal in web/src/components/explore", () => {
  const files = () =>
    walkWeb("src", "components", "explore").filter((file) =>
      /\.(tsx?|css)$/.test(file),
    );

  it("the explore components exist", () => {
    expect(
      files().filter((file) => file.endsWith(".tsx")).length,
    ).toBeGreaterThan(0);
  });

  it("sweep: no file there holds a hex colour, a literal colour function or a Tailwind palette class", () => {
    const findings = files().flatMap((file) =>
      findHardCodedColours(readWeb(file)).map(
        (finding) => `${file}:${finding.line} ${finding.match}`,
      ),
    );
    expect(findings).toEqual([]);
  });

  it("the page file holds none either", () => {
    expect(
      findHardCodedColours(readWeb("src", "app", "explore", "page.tsx")),
    ).toEqual([]);
  });
});
