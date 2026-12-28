// @vitest-environment node
//
// Task 109, acceptance criterion 1: the `conflict` filter of the cafe list
// query (`web/src/lib/cafes/query.ts`).
//
// What these tests rely on, and nothing more:
// - `parseCafeQuery` reads a `conflict` parameter whose known values are
//   `any`, `attribute_disagreement`, `identity_doubt`,
//   `newer_contradicts_older` and `none`. Anything else (another case, a
//   prefix, an empty string) is ignored, like the unknown values of the other
//   filters. `any` is a filter ("has a conflict"), not "no filter".
// - `filterCafes(dataset, query)` applies it from `computeConflicts(dataset)`
//   and combines it with the other filters with AND, before paging.
// - `cafeQueryParams`, `cafeListHref` and `hasCafeFilters` (task 106) treat
//   it like the other filters: the URL carries `conflict=<value>`, and leaves
//   it out when there is none.
// How the parsed query holds the value is the implementer's choice.
import { describe, expect, it } from "vitest";
import {
  idsOf,
  mentionCounts,
  sortedNumbers,
  type SearchParams,
} from "../../../tests/helpers/cafe-sample";
import {
  ATTRIBUTE_DISAGREEMENT_CAFES,
  CONFLICT_FILTER_VALUES,
  cafesWithKind,
  expectedForFilter,
} from "../../../tests/helpers/conflicts";
import {
  cafeRow,
  deepFreeze,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import { computeConflicts } from "../conflicts";
import { makeDataset } from "../data/testing";
import type { Dataset } from "../data/types";
import {
  cafeListHref,
  cafeQueryParams,
  filterCafes,
  hasCafeFilters,
  parseCafeQuery,
} from "./query";

function run(dataset: Dataset, params: SearchParams = {}) {
  return filterCafes(dataset, parseCafeQuery(params));
}

/** Ids of every matching cafe, read page by page, ascending. */
function matching(dataset: Dataset, params: SearchParams = {}): number[] {
  const first = run(dataset, params);
  const ids = idsOf(first.rows);
  for (let page = 2; page <= first.pageCount; page += 1) {
    ids.push(...idsOf(run(dataset, { ...params, page: String(page) }).rows));
  }
  expect(ids).toHaveLength(first.total);
  return sortedNumbers(ids);
}

const fixture = loadFixture();
const everyCafe = sortedNumbers(fixture.cafes.map((cafe) => cafe.id));

describe("criterion 1: the conflict filter on the fixture", () => {
  it("conflict=attribute_disagreement returns exactly cafes 417, 608, 739, 1049, 1201, 1599 and 3194", () => {
    expect(matching(fixture, { conflict: "attribute_disagreement" })).toEqual([
      417, 608, 739, 1049, 1201, 1599, 3194,
    ]);
  });

  it("conflict=none returns none of them, and no cafe that has any conflict", () => {
    const none = matching(fixture, { conflict: "none" });
    for (const id of ATTRIBUTE_DISAGREEMENT_CAFES) {
      expect(none).not.toContain(id);
    }
    const { byCafe } = computeConflicts(fixture);
    expect(none.filter((id) => byCafe.has(id))).toEqual([]);
    // 47 cafes, 14 with a conflict.
    expect(none).toHaveLength(33);
    expect(none).toEqual(everyCafe.filter((id) => !byCafe.has(id)));
  });

  it("conflict=any returns every cafe in computeConflicts(fixture).byCafe", () => {
    const { byCafe } = computeConflicts(fixture);
    expect(matching(fixture, { conflict: "any" })).toEqual(
      sortedNumbers([...byCafe.keys()]),
    );
    expect(matching(fixture, { conflict: "any" })).toEqual([
      142, 417, 478, 568, 608, 611, 739, 798, 1049, 1181, 1201, 1599, 3194,
      3438,
    ]);
  });

  it("conflict=identity_doubt and conflict=newer_contradicts_older return the cafes of that kind", () => {
    expect(matching(fixture, { conflict: "identity_doubt" })).toEqual([
      142, 417, 478, 568, 608, 611, 739, 798, 1049, 1181, 1599, 3438,
    ]);
    expect(matching(fixture, { conflict: "newer_contradicts_older" })).toEqual(
      cafesWithKind(fixture, "newer_contradicts_older"),
    );
    expect(
      matching(fixture, { conflict: "newer_contradicts_older" }),
    ).toHaveLength(7);
  });

  it("any and none split the list in two: nothing in both, nothing in neither", () => {
    const any = matching(fixture, { conflict: "any" });
    const none = matching(fixture, { conflict: "none" });
    expect(any.filter((id) => none.includes(id))).toEqual([]);
    expect(sortedNumbers([...any, ...none])).toEqual(everyCafe);
  });

  it('any is a filter, not "no filter"', () => {
    expect(run(fixture, { conflict: "any" }).total).toBe(14);
    expect(run(fixture, {}).total).toBe(fixture.cafes.length);
  });

  it("a cafe known only by a pending review, with no mention, has identity doubt (798, 3438)", () => {
    const counts = mentionCounts(fixture);
    expect(counts.has(798)).toBe(false);
    expect(
      matching(fixture, { conflict: "identity_doubt", evidence: "without" }),
    ).toEqual([798, 3438]);
    expect(matching(fixture, { conflict: "any", evidence: "without" })).toEqual(
      [798, 3438],
    );
  });

  it("cafe 568 differs only on free text: identity doubt, not attribute disagreement", () => {
    expect(
      matching(fixture, { conflict: "attribute_disagreement" }),
    ).not.toContain(568);
    expect(matching(fixture, { conflict: "identity_doubt" })).toContain(568);
  });
});

describe("criterion 1: sweep over every value and every cafe", () => {
  // 230 synthetic cafes: about 77 disagree on wifi, others have a low score
  // or a pending review, so every value selects more than one page.
  const big = makeDataset({ cafeCount: 230 });

  it.each(CONFLICT_FILTER_VALUES)(
    "conflict=%s selects exactly the cafes computeConflicts gives it, on the fixture and on 230 synthetic cafes",
    (value) => {
      for (const dataset of [fixture, big]) {
        const expected = expectedForFilter(dataset, value);
        expect(matching(dataset, { conflict: value })).toEqual(expected);
        expect(expected.length).toBeGreaterThan(0);
        expect(expected.length).toBeLessThan(dataset.cafes.length);
      }
    },
  );

  it("is applied before paging: total and pageCount count the filtered cafes", () => {
    const expected = expectedForFilter(big, "any");
    expect(expected.length).toBeGreaterThan(50);
    const first = run(big, { conflict: "any" });
    expect(first.total).toBe(expected.length);
    expect(first.pageCount).toBe(Math.ceil(expected.length / 50));
    expect(first.rows).toHaveLength(50);
    const last = run(big, {
      conflict: "any",
      page: String(first.pageCount),
    });
    expect(last.rows).toHaveLength(
      expected.length - 50 * (first.pageCount - 1),
    );
  });

  it("keeps the order of the unfiltered list", () => {
    for (const sort of ["mentions", "name"]) {
      const all = idsOf(run(fixture, { sort }).rows);
      const { byCafe } = computeConflicts(fixture);
      expect(idsOf(run(fixture, { sort, conflict: "any" }).rows)).toEqual(
        all.filter((id) => byCafe.has(id)),
      );
    }
  });

  it("gives the same rows when run twice", () => {
    expect(idsOf(run(big, { conflict: "identity_doubt" }).rows)).toEqual(
      idsOf(run(big, { conflict: "identity_doubt" }).rows),
    );
  });
});

describe("criterion 1: the conflict filter combines with the others (AND)", () => {
  it.each<SearchParams>([
    { borough: "Manhattan" },
    { borough: "Brooklyn" },
    { category: "coffee" },
    { category: "(none)" },
    { evidence: "with" },
    { work_friendly: "yes" },
    { q: "coffee" },
  ])("%j narrows conflict=identity_doubt to the cafes in both", (other) => {
    const both = matching(fixture, { ...other, conflict: "identity_doubt" });
    const alone = matching(fixture, other);
    const doubt = cafesWithKind(fixture, "identity_doubt");
    expect(both).toEqual(alone.filter((id) => doubt.includes(id)));
  });

  it("conflict=none with evidence=with gives the cafes whose mentions agree", () => {
    // Seven fixture cafes with one clean mention needing review, and the
    // Williamsburg cafes 287, 1172 and 2562.
    expect(matching(fixture, { conflict: "none", evidence: "with" })).toEqual([
      287, 463, 980, 1109, 1172, 1516, 1987, 2037, 2435, 2562,
    ]);
  });
});

describe("criterion 1: the conflict filter is kept in the URL like the other filters", () => {
  it.each(CONFLICT_FILTER_VALUES)(
    "conflict=%s survives parse, params, href and parse again",
    (value) => {
      const query = parseCafeQuery({ conflict: value });
      expect(cafeQueryParams(query).conflict).toBe(value);
      expect(cafeListHref(query)).toBe(`/cafes?conflict=${value}`);
      expect(hasCafeFilters(query)).toBe(true);
      const search = new URL(cafeListHref(query), "http://viewer.test")
        .searchParams;
      expect(parseCafeQuery(Object.fromEntries(search))).toEqual(query);
    },
  );

  it("is left out of the URL when there is no conflict filter", () => {
    const query = parseCafeQuery({});
    expect(Object.keys(cafeQueryParams(query))).not.toContain("conflict");
    expect(cafeListHref(query)).toBe("/cafes");
    expect(hasCafeFilters(query)).toBe(false);
  });

  it("sits beside every other filter in one URL and parses back to the same query", () => {
    const params = {
      q: "café & co",
      borough: "Staten Island",
      category: "(none)",
      work_friendly: "yes",
      match_exclude: "not_a_cafe",
      evidence: "with",
      conflict: "newer_contradicts_older",
      sort: "name",
      page: "3",
    };
    const query = parseCafeQuery(params);
    expect(cafeQueryParams(query)).toEqual(params);
    expect(parseCafeQuery(cafeQueryParams(query))).toEqual(query);
    const readBack = Object.fromEntries(
      new URL(cafeListHref(query), "http://viewer.test").searchParams,
    );
    expect(readBack).toEqual(params);
  });

  it("a repeated parameter keeps its first value, as the other filters do", () => {
    expect(matching(fixture, { conflict: ["none", "any"] })).toEqual(
      matching(fixture, { conflict: "none" }),
    );
    expect(matching(fixture, { conflict: [] })).toEqual(everyCafe);
  });
});

describe("criterion 1: unknown conflict values are ignored", () => {
  it.each([
    "",
    " ",
    "yes",
    "all",
    "ANY",
    "None",
    "(none)",
    "attribute",
    "attribute_disagreement ",
    " attribute_disagreement",
    "attribute_disagreements",
    "attribute-disagreement",
    "attribute disagreement",
    "identity",
    "identity_doubt,none",
    "newer",
    "older_contradicts_newer",
    "sources_disagree",
    "low_score",
    "__proto__",
    "constructor",
    "any​",
    "ａｎｙ",
    "0",
  ])("conflict=%j filters nothing and is not kept in the URL", (value) => {
    const query = parseCafeQuery({ conflict: value });
    expect(matching(fixture, { conflict: value })).toEqual(everyCafe);
    expect(Object.keys(cafeQueryParams(query))).not.toContain("conflict");
    expect(hasCafeFilters(query)).toBe(false);
    expect(query).toEqual(parseCafeQuery({}));
  });

  it("keeps the known filters when an unknown conflict value sits beside them", () => {
    expect(
      matching(fixture, { borough: "Brooklyn", conflict: "maybe" }),
    ).toEqual(matching(fixture, { borough: "Brooklyn" }));
  });
});

describe("criterion 1: awkward datasets", () => {
  it("a mention or review that points at a cafe outside the dataset adds no row", () => {
    const dataset = makeDataset({
      cafes: [cafeRow({ id: 1, name: "ONLY CAFE" })],
      mentions: [
        mentionRow({ id: 1, cafe_id: 999, match_score: 18.18 }),
        mentionRow({ id: 2, cafe_id: 1 }),
      ],
      matchReviews: [
        {
          id: 1,
          source: "overture",
          source_id: "gone",
          candidate_cafe_id: 998,
          score: 50,
          reasons: { rule: "review_ambiguous" },
          status: "pending",
        },
      ],
    });
    expect([...computeConflicts(dataset).byCafe.keys()]).toEqual([998, 999]);
    expect(matching(dataset, { conflict: "any" })).toEqual([]);
    expect(matching(dataset, { conflict: "identity_doubt" })).toEqual([]);
    expect(matching(dataset, { conflict: "none" })).toEqual([1]);
  });

  it("ids that share digits are not confused (7, 73, 739, 7390)", () => {
    const dataset = makeDataset({
      cafes: [7, 73, 739, 7390].map((id) =>
        cafeRow({ id, name: `CAFE ${id}` }),
      ),
      mentions: [mentionRow({ id: 1, cafe_id: 739, match_score: 54.55 })],
      matchReviews: [],
    });
    expect(matching(dataset, { conflict: "any" })).toEqual([739]);
    expect(matching(dataset, { conflict: "none" })).toEqual([7, 73, 7390]);
  });

  it("a score on each side of the 80 threshold", () => {
    const dataset = makeDataset({
      cafes: [1, 2, 3].map((id) => cafeRow({ id, name: `CAFE ${id}` })),
      mentions: [
        mentionRow({ id: 1, cafe_id: 1, match_score: 79.99 }),
        mentionRow({ id: 2, cafe_id: 2, match_score: 80 }),
        mentionRow({ id: 3, cafe_id: 3, match_score: 80.01 }),
      ],
      matchReviews: [],
    });
    expect(matching(dataset, { conflict: "identity_doubt" })).toEqual([1]);
    expect(matching(dataset, { conflict: "none" })).toEqual([2, 3]);
  });

  it("a dataset with no mentions and no reviews: any is empty, none is everything", () => {
    const dataset = makeDataset({
      cafeCount: 5,
      mentions: [],
      matchReviews: [],
    });
    expect(matching(dataset, { conflict: "any" })).toEqual([]);
    expect(matching(dataset, { conflict: "none" })).toEqual([1, 2, 3, 4, 5]);
    const empty = makeDataset({ cafeCount: 0 });
    for (const value of CONFLICT_FILTER_VALUES) {
      const result = run(empty, { conflict: value, page: "4" });
      expect(result.rows).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.pageCount).toBe(1);
    }
  });

  it("changes neither the dataset nor the parameters", () => {
    const frozen = deepFreeze(loadFixture());
    for (const value of CONFLICT_FILTER_VALUES) {
      const params = deepFreeze({ conflict: value });
      expect(() => run(frozen, params)).not.toThrow();
    }
  });
});
