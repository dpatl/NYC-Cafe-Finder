// @vitest-environment node
//
// Task 108, acceptance criterion 8: the breakdown query lives in the URL.
// `toSearchParams(query)` writes it and `parseBreakdownQuery(searchParams)`
// reads it back. The surface these tests assume is described at the top of
// `tests/helpers/breakdown.ts`.
//
// Relied on, and nothing more:
// - the URL names the row set `rowSet` and the grouping `groupBy` (the
//   criterion writes them that way); how filters are written is the
//   implementer's choice, so filters are only tested through a round trip;
// - the default is `cafes` by `borough`;
// - a parsed query is always usable: a known row set, a grouping valid for
//   it, and filters only on dimensions valid for it.
// Not asserted: what happens to the filters when the query falls back, and
// whether one bad filter key drops that filter or the whole query.
import { describe, expect, it } from "vitest";
import {
  CAFE_DIMENSIONS,
  MENTION_DIMENSIONS,
  NONE,
  UNMATCHED,
  asRecord,
  dimensionKeys,
  parse,
  parts,
  query,
  roundTrip,
  type Filters,
  type Query,
  type RowSet,
  type SearchParams,
} from "../../../tests/helpers/breakdown";
import { loadFixture } from "../../../tests/helpers/rows";
import { breakdown, rowsBehind, toSearchParams } from "./engine";

const fixture = loadFixture();

const DEFAULT = { rowSet: "cafes", groupBy: "borough" };

function expectRoundTrip(
  rowSet: string,
  groupBy: string,
  filters?: Filters,
): void {
  expect(
    parts(roundTrip(rowSet, groupBy, filters)),
    JSON.stringify({ rowSet, groupBy, filters }),
  ).toEqual({ rowSet, groupBy, filters: filters ?? {} });
}

/** A query the engine can run: known row set, valid grouping, valid filters. */
function expectUsable(parsed: Query, label: string): void {
  const { rowSet, groupBy, filters } = parts(parsed);
  expect(["cafes", "mentions"], label).toContain(rowSet);
  const keys = dimensionKeys(rowSet as RowSet);
  expect(keys, label).toContain(groupBy);
  expect(filters !== null && typeof filters === "object", label).toBe(true);
  for (const [key, values] of Object.entries(filters as object)) {
    expect(keys, label).toContain(key);
    expect(Array.isArray(values), label).toBe(true);
    for (const value of values as unknown[]) {
      expect(typeof value, label).toBe("string");
    }
  }
  const result = breakdown(fixture, parsed);
  expect(result.totalRows, label).toBeGreaterThanOrEqual(0);
}

function expectDefault(params: SearchParams): void {
  const label = JSON.stringify(params);
  const parsed = parse(params);
  const { rowSet, groupBy } = parts(parsed);
  expect({ rowSet, groupBy }, label).toEqual(DEFAULT);
  expectUsable(parsed, label);
}

describe("criterion 8: parseBreakdownQuery(toSearchParams(q)) equals q", () => {
  it.each([
    ...CAFE_DIMENSIONS.map((key): [string, string] => ["cafes", key]),
    ...MENTION_DIMENSIONS.map((key): [string, string] => ["mentions", key]),
  ])("%s by %s with no filters", (rowSet, groupBy) => {
    expectRoundTrip(rowSet, groupBy);
    expectRoundTrip(rowSet, groupBy, {});
  });

  it("the parsed round trip equals the query itself when it has filters", () => {
    const q = query("mentions", "attribute", {
      sentiment: ["mixed", "positive"],
      source: ["reddit"],
    });
    expect(
      parse(
        asRecord(toSearchParams(q as Parameters<typeof toSearchParams>[0])),
      ),
    ).toEqual(q);
  });

  it("keeps filters on several dimensions, each with several values", () => {
    expectRoundTrip("mentions", "attribute", {
      source: ["reddit"],
      sentiment: ["mixed", "positive"],
    });
    expectRoundTrip("mentions", "match_status", {
      attribute: ["laptop_friendly", "wifi", "wifi_password_required"],
      borough: ["Brooklyn", "Manhattan"],
      category: ["coffee"],
      match_status: ["matched", "matched_needs_review"],
      sentiment: ["negative"],
      source: ["blog", "review", "video"],
    });
    expectRoundTrip("cafes", "category", {
      borough: ["Bronx", "Queens"],
      category: ["bagel_donut", "bubble_tea"],
      match_exclude: ["generic_name"],
    });
  });

  it("keeps a filter on the grouped dimension", () => {
    expectRoundTrip("cafes", "borough", { borough: ["Brooklyn", "Queens"] });
    expectRoundTrip("mentions", "attribute", {
      attribute: ["outlets", "wifi"],
    });
  });

  it("keeps the bucket names (none) and (unmatched), and a value with a space", () => {
    expectRoundTrip("cafes", "category", {
      borough: [NONE, "Staten Island"],
      category: [NONE],
    });
    expectRoundTrip("mentions", "borough", {
      borough: [UNMATCHED],
      category: [NONE, UNMATCHED],
    });
  });

  it.each([
    "a,b",
    "c&d=e",
    "100%",
    "%2C",
    "x+y",
    "a|b",
    "a:b",
    "a;b",
    "a/b?c#d",
    "[x]",
    '"quoted"',
    "it's",
    "café",
    "café",
    "☕ coffee",
    "咖啡",
    "UPPER lower",
    "constructor",
    "__proto__",
    "rowSet",
    "groupBy=mentions",
  ])("keeps the filter value %j as it is", (value) => {
    // Attribute keys are an open list the pipeline adds to, so any text can
    // turn up as a value.
    expectRoundTrip("mentions", "source", { attribute: [value] });
    expectRoundTrip("cafes", "borough", { category: [value] });
  });

  it("keeps two awkward values apart rather than joining or splitting them", () => {
    expectRoundTrip("mentions", "source", { attribute: ["a,b", "c"] });
    expectRoundTrip("mentions", "source", { attribute: ["a", "b,c"] });
    expectRoundTrip("mentions", "source", { attribute: ["a b", "a+b"] });
  });

  it("writes something a URL can carry: text keys and text values only", () => {
    const written = asRecord(
      toSearchParams(
        query("mentions", "sentiment", {
          source: ["blog", "reddit"],
        }) as Parameters<typeof toSearchParams>[0],
      ),
    );
    for (const [key, value] of Object.entries(written)) {
      expect(typeof key).toBe("string");
      for (const item of Array.isArray(value) ? value : [value]) {
        expect(typeof item).toBe("string");
      }
    }
    // And it survives being put in a real query string.
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(written)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item !== undefined) search.append(key, item);
      }
    }
    expect(parts(parse(asRecord(search.toString())))).toEqual({
      rowSet: "mentions",
      groupBy: "sentiment",
      filters: { source: ["blog", "reddit"] },
    });
  });

  it("a round-tripped query gives the same breakdown as the original", () => {
    const filters = { source: ["reddit"], sentiment: ["mixed", "positive"] };
    const original = query("mentions", "borough", filters);
    const back = roundTrip("mentions", "borough", filters);
    expect(breakdown(fixture, back)).toEqual(breakdown(fixture, original));
    expect(breakdown(fixture, back).totalRows).toBe(12);
  });
});

describe("criterion 8: falling back to cafes by borough", () => {
  it("reads rowSet and groupBy from the URL when they are valid", () => {
    expect(parts(parse({ rowSet: "mentions", groupBy: "sentiment" }))).toEqual({
      rowSet: "mentions",
      groupBy: "sentiment",
      filters: {},
    });
    expect(parts(parse({ rowSet: "cafes", groupBy: "match_exclude" }))).toEqual(
      { rowSet: "cafes", groupBy: "match_exclude", filters: {} },
    );
    // borough is valid for both row sets and stays with the one asked for.
    expect(parts(parse({ rowSet: "mentions", groupBy: "borough" }))).toEqual({
      rowSet: "mentions",
      groupBy: "borough",
      filters: {},
    });
  });

  it("groupBy=sentiment with rowSet=cafes falls back to cafes by borough", () => {
    expectDefault({ rowSet: "cafes", groupBy: "sentiment" });
  });

  it("no parameters at all is cafes by borough with no filters", () => {
    expect(parts(parse({}))).toEqual({ ...DEFAULT, filters: {} });
  });

  it.each(["source", "sentiment", "attribute", "match_status"])(
    "a mention-only grouping (%s) on cafes falls back",
    (groupBy) => {
      expectDefault({ rowSet: "cafes", groupBy });
    },
  );

  it.each(["work_friendly", "match_exclude"])(
    "a cafe-only grouping (%s) on mentions falls back",
    (groupBy) => {
      expectDefault({ rowSet: "mentions", groupBy });
    },
  );

  it.each([
    "nope",
    "",
    " ",
    "boro",
    "boroughs",
    "match",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "valueOf",
    "​borough",
    "bоrough",
    "borough,category",
    "0",
    "null",
    "undefined",
  ])("an unknown grouping (%j) falls back, for either row set", (groupBy) => {
    expectDefault({ rowSet: "cafes", groupBy });
    expectDefault({ rowSet: "mentions", groupBy });
  });

  it.each([
    "bogus",
    "",
    "Cafes",
    "cafe",
    "constructor",
    "__proto__",
    "cafes,mentions",
  ])("an unknown row set (%j) falls back", (rowSet) => {
    expectDefault({ rowSet, groupBy: "borough" });
    expectDefault({ rowSet, groupBy: "sentiment" });
    expectDefault({ rowSet });
  });

  it("never throws, and always returns a usable query, whatever the URL holds", () => {
    const junk: SearchParams[] = [
      { rowSet: undefined, groupBy: undefined },
      { rowSet: ["mentions", "cafes"], groupBy: ["sentiment", "borough"] },
      { rowSet: [], groupBy: [] },
      { rowSet: "mentions" },
      { groupBy: "category" },
      { groupBy: "sentiment" },
      { rowSet: "cafes", groupBy: "borough", bogus: "x", page: "2", q: "wifi" },
      { rowSet: "cafes", groupBy: "category", sentiment: "positive" },
      { rowSet: "cafes", groupBy: "category", source: ["reddit", "blog"] },
      { rowSet: "mentions", groupBy: "source", work_friendly: "true" },
      { rowSet: "mentions", groupBy: "source", borough: "" },
      { rowSet: "mentions", groupBy: "source", borough: [] },
      { rowSet: "mentions", groupBy: "source", borough: undefined },
      { rowSet: "mentions", groupBy: "source", filters: "{not json" },
      { rowSet: "mentions", groupBy: "source", filters: '{"borough":5}' },
      { rowSet: "mentions", groupBy: "source", filters: '{"__proto__":["x"]}' },
      { rowSet: "mentions", groupBy: "source", filter: "borough:Queens" },
      { rowSet: "mentions", groupBy: "source", f: "%E0%A4%A", "f.x": "\u0000" },
      {
        constructor: "x",
        toString: "z",
        valueOf: "y",
      } as unknown as SearchParams,
      { rowSet: "x".repeat(10_000), groupBy: "y".repeat(10_000) },
    ];
    for (const params of junk) {
      const label = JSON.stringify(params);
      let parsed: Query | undefined;
      expect(() => {
        parsed = parse(params);
      }, label).not.toThrow();
      expectUsable(parsed as Query, label);
    }
  });

  it("does not change the object it is given", () => {
    const params: SearchParams = Object.freeze({
      rowSet: "mentions",
      groupBy: "source",
      borough: Object.freeze(["Queens", "Bronx"]) as unknown as string[],
    });
    const before = JSON.stringify(params);
    parse(params);
    expect(JSON.stringify(params)).toBe(before);
  });
});

describe("criterion 8: an unknown filter value yields zero rows without throwing", () => {
  it.each([
    ["cafes", "borough", { borough: ["Atlantis"] }],
    ["cafes", "category", { borough: ["Atlantis"] }],
    ["cafes", "work_friendly", { work_friendly: ["perhaps"] }],
    ["mentions", "attribute", { attribute: ["teleporter"] }],
    ["mentions", "source", { match_status: ["pending"] }],
    ["mentions", "sentiment", { sentiment: ["constructor"] }],
    ["mentions", "borough", { source: ["__proto__"] }],
  ] as Array<[string, string, Filters]>)(
    "%s by %s filtered on %j, through the URL",
    (rowSet, groupBy, filters) => {
      const back = roundTrip(rowSet, groupBy, filters);
      expect(parts(back)).toEqual({ rowSet, groupBy, filters });
      expect(breakdown(fixture, back)).toEqual({ buckets: [], totalRows: 0 });
      const [value] = Object.values(filters)[0] as string[];
      expect(rowsBehind(fixture, back, value as string)).toEqual([]);
    },
  );

  it("a known value beside an unknown one still selects the known one's rows", () => {
    const back = roundTrip("cafes", "borough", {
      borough: ["Atlantis", "Queens"],
    });
    expect(breakdown(fixture, back)).toEqual({
      buckets: [{ value: "Queens", count: 5 }],
      totalRows: 5,
    });
  });
});
