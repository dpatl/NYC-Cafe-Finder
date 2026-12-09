// @vitest-environment node
//
// Task 108: the readings the implementation chose where the spec and the
// acceptance tests left room. Each is stated in `dimensions.ts` or
// `engine.ts`; these tests pin them so the page built on the engine can rely
// on them.
import { describe, expect, it } from "vitest";
import {
  cafeRow,
  documentRow,
  entry,
  mentionRow,
} from "../../../tests/helpers/rows";
import { makeDataset } from "../data/testing";
import {
  breakdown,
  parseBreakdownQuery,
  rowsBehind,
  toSearchParams,
  type BreakdownQuery,
} from "./engine";

const data = makeDataset({
  cafes: [
    cafeRow({ id: 1, borough: "Queens", work_friendly: true }),
    cafeRow({ id: 2, borough: "", work_friendly: false }),
    cafeRow({ id: 3, borough: "Bronx", work_friendly: null }),
  ],
  mentions: [
    mentionRow({
      id: 1,
      cafe_id: 1,
      attributes: { wifi: entry("yes", null), outlets: entry("few", null) },
    }),
    mentionRow({ id: 2, cafe_id: 1, attributes: { wifi: entry("no", null) } }),
    mentionRow({ id: 3, cafe_id: null, attributes: {} }),
  ],
  documents: [documentRow()],
  creators: [],
  matchReviews: [],
});

describe("chosen readings", () => {
  it("work_friendly is yes for true, no for false, (none) for null", () => {
    expect(
      breakdown(data, { rowSet: "cafes", groupBy: "work_friendly" }).buckets,
    ).toEqual([
      { value: "(none)", count: 1 },
      { value: "no", count: 1 },
      { value: "yes", count: 1 },
    ]);
  });

  it("a mention with no attributes is (none) under attribute, and can be filtered on", () => {
    const query: BreakdownQuery<"mentions"> = {
      rowSet: "mentions",
      groupBy: "attribute",
    };
    expect(breakdown(data, query).buckets).toEqual([
      { value: "wifi", count: 2 },
      { value: "(none)", count: 1 },
      { value: "outlets", count: 1 },
    ]);
    expect(
      rowsBehind(data, query, "(none)").map((row) => row.mention.id),
    ).toEqual([3]);
    expect(
      breakdown(data, {
        rowSet: "mentions",
        groupBy: "match_status",
        filters: { attribute: ["(none)"] },
      }),
    ).toEqual({ buckets: [{ value: "unmatched", count: 1 }], totalRows: 1 });
  });

  it("attribute filtered and grouped: the other attributes of passing rows still show", () => {
    const query: BreakdownQuery<"mentions"> = {
      rowSet: "mentions",
      groupBy: "attribute",
      filters: { attribute: ["outlets"] },
    };
    expect(breakdown(data, query)).toEqual({
      buckets: [
        { value: "outlets", count: 1 },
        { value: "wifi", count: 1 },
      ],
      totalRows: 1,
    });
    expect(
      rowsBehind(data, query, "wifi").map((row) => row.mention.id),
    ).toEqual([1]);
  });

  it("filter values are exact: case and spaces matter, and an empty list is no filter", () => {
    const total = (borough: string[]) =>
      breakdown(data, {
        rowSet: "cafes",
        groupBy: "borough",
        filters: { borough },
      }).totalRows;
    expect(total(["Queens"])).toBe(1);
    expect(total(["queens"])).toBe(0);
    expect(total([" Queens"])).toBe(0);
    expect(total([""])).toBe(1);
    expect(total([])).toBe(3);
  });

  it("a filter on a key that is not a dimension of the row set is ignored", () => {
    expect(
      breakdown(data, {
        rowSet: "cafes",
        groupBy: "borough",
        filters: { sentiment: ["positive"] },
      }).totalRows,
    ).toBe(3);
  });

  it("breakdown throws on a grouping or row set it cannot run", () => {
    expect(() =>
      breakdown(data, { rowSet: "cafes", groupBy: "sentiment" }),
    ).toThrow(/not a dimension of cafes/);
    expect(() =>
      rowsBehind(
        data,
        { rowSet: "rows", groupBy: "borough" } as unknown as BreakdownQuery,
        "x",
      ),
    ).toThrow(/unknown row set/);
  });
});

describe("chosen readings of the URL", () => {
  it("writes one parameter per filter value, named after the dimension", () => {
    expect(
      toSearchParams({
        rowSet: "mentions",
        groupBy: "attribute",
        filters: { sentiment: ["mixed", "positive"], source: ["reddit"] },
      }).toString(),
    ).toBe(
      "rowSet=mentions&groupBy=attribute&source=reddit&sentiment=mixed&sentiment=positive",
    );
  });

  it("a missing rowSet is cafes and a missing groupBy is borough", () => {
    expect(parseBreakdownQuery({ rowSet: "mentions" })).toEqual({
      rowSet: "mentions",
      groupBy: "borough",
      filters: {},
    });
    expect(parseBreakdownQuery({ groupBy: "category" })).toEqual({
      rowSet: "cafes",
      groupBy: "category",
      filters: {},
    });
  });

  it("on fallback the filters are dropped with the rest of the query", () => {
    expect(
      parseBreakdownQuery({
        rowSet: "mentions",
        groupBy: "work_friendly",
        borough: "Queens",
      }),
    ).toEqual({ rowSet: "cafes", groupBy: "borough", filters: {} });
  });

  it("a parameter that is not a dimension of the row set is skipped on its own", () => {
    expect(
      parseBreakdownQuery({
        rowSet: "cafes",
        groupBy: "category",
        borough: ["Queens", "Bronx"],
        sentiment: "positive",
        page: "2",
      }),
    ).toEqual({
      rowSet: "cafes",
      groupBy: "category",
      filters: { borough: ["Queens", "Bronx"] },
    });
  });

  it("names and values are read exactly, the empty value included", () => {
    expect(parseBreakdownQuery({ rowSet: " mentions" }).rowSet).toBe("cafes");
    expect(parseBreakdownQuery({ GroupBy: "category" }).groupBy).toBe(
      "borough",
    );
    const q = {
      rowSet: "cafes" as const,
      groupBy: "borough" as const,
      filters: { borough: ["", " Queens ", "QUEENS"] },
    };
    const written: Record<string, string[]> = {};
    for (const [key, value] of toSearchParams(q)) {
      (written[key] ??= []).push(value);
    }
    expect(parseBreakdownQuery(written)).toEqual(q);
  });
});
