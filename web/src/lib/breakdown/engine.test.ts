// @vitest-environment node
//
// Task 108, acceptance criteria 1, 3, 4, 5 and 7, plus the inputs a reviewer
// would try: `breakdown` and `rowsBehind` on small synthetic datasets.
// Criteria 2 and 6 (the fixture sweeps) are in `fixture.test.ts`; criterion 8
// (the URL) is in `url.test.ts`. The surface these tests assume is described
// at the top of `tests/helpers/breakdown.ts`.
//
// The counting rule (stated in the spec): `totalRows` is the number of rows
// left after the filters. A single-valued dimension puts each row in exactly
// one bucket, so its counts sum to `totalRows`. The multi-valued `attribute`
// dimension counts a mention once in every attribute bucket it has, so its
// counts can sum to more than `totalRows`.
//
// Left to the implementer, and so not asserted here:
// - the bucket value of `work_friendly` true and false (only that null is
//   "(none)" and the three are different buckets);
// - whether a mention with no attributes at all shows as "(none)" under
//   `attribute` or in no bucket (it is never in a named attribute's bucket);
// - with `groupBy: "attribute"` and a filter on `attribute`, whether the
//   other attributes of the rows that passed are still shown as buckets.
import { describe, expect, it } from "vitest";
import {
  NONE,
  UNMATCHED,
  counts,
  idsBehind,
  pairs,
  query,
  sum,
  totalRows,
} from "../../../tests/helpers/breakdown";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  entry,
  mentionRow,
} from "../../../tests/helpers/rows";
import { makeDataset } from "../data/testing";
import type { Cafe, Dataset, Mention, SourceDocument } from "../data/types";
import { breakdown, rowsBehind } from "./engine";

function dataset(
  cafes: Cafe[],
  mentions: Mention[] = [],
  documents: SourceDocument[] = [documentRow()],
): Dataset {
  return makeDataset({
    cafes,
    mentions,
    documents,
    creators: [],
    matchReviews: [],
  });
}

function cafesIn(boroughs: Array<string | null>): Cafe[] {
  return boroughs.map((borough, index) =>
    cafeRow({ id: index + 1, name: `CAFE ${index + 1}`, borough }),
  );
}

/** Criterion 1's dataset, deliberately not in bucket order. */
const SIX = dataset(
  cafesIn(["Queens", "Brooklyn", null, "Brooklyn", "Queens", "Brooklyn"]),
);

/**
 * Criterion 5's dataset: four documents (one per source type) and one
 * mention for every source and sentiment pair, 16 in all. Mention ids are
 * 100 * document index + sentiment index.
 */
const SOURCES = ["video", "reddit", "blog", "review"];
const SENTIMENTS = ["positive", "neutral", "mixed", "negative"];
const GRID_DOCUMENTS = SOURCES.map((source_type, index) =>
  documentRow({ id: index + 1, source_type, source_name: source_type }),
);
const GRID_MENTIONS = GRID_DOCUMENTS.flatMap((doc) =>
  SENTIMENTS.map((sentiment, index) =>
    mentionRow({ id: doc.id * 100 + index, document_id: doc.id, sentiment }),
  ),
);
const GRID = dataset(
  [cafeRow({ id: 1, borough: "Manhattan", category: "coffee" })],
  GRID_MENTIONS,
  GRID_DOCUMENTS,
);

describe("criterion 1: cafes grouped by borough", () => {
  it("returns Brooklyn 3, Queens 2, (none) 1 in that order and totalRows 6", () => {
    const result = breakdown(SIX, query("cafes", "borough"));
    expect(result.buckets).toEqual([
      { value: "Brooklyn", count: 3 },
      { value: "Queens", count: 2 },
      { value: NONE, count: 1 },
    ]);
    expect(result.totalRows).toBe(6);
  });

  it("gives the same answer with `filters` left out, empty, or the call repeated", () => {
    const bare = breakdown(SIX, query("cafes", "borough"));
    expect(breakdown(SIX, query("cafes", "borough", {}))).toEqual(bare);
    expect(breakdown(SIX, query("cafes", "borough"))).toEqual(bare);
  });

  it("breaks a tie on count by value, ascending", () => {
    const tied = dataset(
      cafesIn(["Queens", "Bronx", "Brooklyn", "Brooklyn", "Queens", "Bronx"]),
    );
    expect(pairs(tied, "cafes", "borough")).toEqual([
      ["Bronx", 2],
      ["Brooklyn", 2],
      ["Queens", 2],
    ]);
  });

  it("puts the larger count first even when its value sorts last", () => {
    const skewed = dataset(
      cafesIn(["Staten Island", "Staten Island", "Bronx"]),
    );
    expect(pairs(skewed, "cafes", "borough")).toEqual([
      ["Staten Island", 2],
      ["Bronx", 1],
    ]);
  });

  it("does not depend on the order of the rows", () => {
    const reversed = { ...SIX, cafes: [...SIX.cafes].reverse() };
    expect(pairs(reversed, "cafes", "borough")).toEqual(
      pairs(SIX, "cafes", "borough"),
    );
  });

  it("returns no buckets and totalRows 0 for a dataset with no rows", () => {
    const empty = dataset([], [], []);
    for (const [rowSet, groupBy] of [
      ["cafes", "borough"],
      ["cafes", "work_friendly"],
      ["mentions", "borough"],
      ["mentions", "attribute"],
      ["mentions", "match_status"],
    ] as const) {
      expect(breakdown(empty, query(rowSet, groupBy))).toEqual({
        buckets: [],
        totalRows: 0,
      });
      expect(rowsBehind(empty, query(rowSet, groupBy), NONE)).toEqual([]);
    }
  });

  it("does not change the dataset it is given", () => {
    const frozen = deepFreeze(
      dataset(cafesIn(["Queens", null, "Brooklyn"]), [
        mentionRow({
          id: 1,
          cafe_id: 1,
          attributes: { wifi: entry("yes", "has wifi") },
        }),
        mentionRow({ id: 2, cafe_id: null }),
      ]),
    );
    const before = JSON.stringify(frozen);
    for (const groupBy of ["borough", "category", "work_friendly"]) {
      breakdown(frozen, query("cafes", groupBy, { borough: ["Queens"] }));
      rowsBehind(frozen, query("cafes", groupBy), NONE);
    }
    for (const groupBy of ["borough", "source", "attribute", "match_status"]) {
      breakdown(frozen, query("mentions", groupBy, { attribute: ["wifi"] }));
      rowsBehind(frozen, query("mentions", groupBy), "wifi");
    }
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

describe("cafe dimensions: null becomes (none)", () => {
  const cafes = [
    cafeRow({ id: 1, category: "coffee", match_exclude: null }),
    cafeRow({ id: 2, category: null, match_exclude: "generic_name" }),
    cafeRow({ id: 3, category: "coffee", match_exclude: "not_a_cafe" }),
    cafeRow({ id: 4, category: "bubble_tea", match_exclude: null }),
    cafeRow({ id: 5, category: null, match_exclude: null }),
    cafeRow({ id: 6, category: "coffee", match_exclude: null }),
  ];
  const data = dataset(cafes);

  it("groups by category", () => {
    expect(pairs(data, "cafes", "category")).toEqual([
      ["coffee", 3],
      [NONE, 2],
      ["bubble_tea", 1],
    ]);
  });

  it("groups by match_exclude", () => {
    expect(pairs(data, "cafes", "match_exclude")).toEqual([
      [NONE, 4],
      ["generic_name", 1],
      ["not_a_cafe", 1],
    ]);
  });

  it("groups work_friendly into (none) for null and one bucket each for true and false", () => {
    const marked = dataset([
      cafeRow({ id: 1, work_friendly: true }),
      cafeRow({ id: 2, work_friendly: null }),
      cafeRow({ id: 3, work_friendly: true }),
      cafeRow({ id: 4, work_friendly: false }),
      cafeRow({ id: 5, work_friendly: null }),
      cafeRow({ id: 6, work_friendly: null }),
    ]);
    const result = pairs(marked, "cafes", "work_friendly");
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual([NONE, 3]);
    expect(result.map(([, count]) => count)).toEqual([3, 2, 1]);
    expect(new Set(result.map(([value]) => value)).size).toBe(3);
    expect(sum(result)).toBe(6);
    // The rows behind each bucket are the cafes with that mark.
    expect(idsBehind(marked, "cafes", "work_friendly", NONE)).toEqual([
      2, 5, 6,
    ]);
    const [trueValue, falseValue] = [result[1]![0], result[2]![0]];
    expect(idsBehind(marked, "cafes", "work_friendly", trueValue)).toEqual([
      1, 3,
    ]);
    expect(idsBehind(marked, "cafes", "work_friendly", falseValue)).toEqual([
      4,
    ]);
  });

  it("keeps values that differ only in case, accents or spacing as they are, without throwing", () => {
    // Not seen in the live table (checked 2026-12-09), but nothing stops it.
    const odd = dataset(
      cafesIn(["Queens", "queens", "Queens ", "Quéens", "Quéens", ""]),
    );
    const result = pairs(odd, "cafes", "borough");
    expect(sum(result)).toBe(6);
    expect(totalRows(odd, "cafes", "borough")).toBe(6);
    for (const [value, count] of result) {
      expect(idsBehind(odd, "cafes", "borough", value)).toHaveLength(count);
    }
  });

  it("counts values named like object built-ins as ordinary values", () => {
    const hostile = dataset(
      cafesIn([
        "constructor",
        "constructor",
        "__proto__",
        "toString",
        "hasOwnProperty",
        "__proto__",
        "__proto__",
      ]),
    );
    expect(pairs(hostile, "cafes", "borough")).toEqual([
      ["__proto__", 3],
      ["constructor", 2],
      ["hasOwnProperty", 1],
      ["toString", 1],
    ]);
    expect(idsBehind(hostile, "cafes", "borough", "__proto__")).toEqual([
      3, 6, 7,
    ]);
    expect(
      pairs(hostile, "cafes", "borough", { borough: ["constructor"] }),
    ).toEqual([["constructor", 2]]);
  });
});

describe("criterion 3: the multi-valued attribute dimension", () => {
  const both = dataset(
    [cafeRow({ id: 1 })],
    [
      mentionRow({
        id: 1,
        cafe_id: 1,
        attributes: {
          wifi: entry("yes", "wifi works"),
          outlets: entry("few", "two outlets"),
        },
      }),
    ],
  );

  it("counts a mention with wifi and outlets in both buckets; totalRows stays 1", () => {
    const result = breakdown(both, query("mentions", "attribute"));
    expect(result.buckets).toEqual([
      { value: "outlets", count: 1 },
      { value: "wifi", count: 1 },
    ]);
    expect(result.totalRows).toBe(1);
  });

  it("returns that one mention behind each of its buckets", () => {
    expect(idsBehind(both, "mentions", "attribute", "wifi")).toEqual([1]);
    expect(idsBehind(both, "mentions", "attribute", "outlets")).toEqual([1]);
    expect(idsBehind(both, "mentions", "attribute", "seating")).toEqual([]);
  });

  // Shapes from the live table: 169 of 541 live mentions have no attribute
  // at all, one has nine, and values are strings, booleans, numbers or lists.
  const mixed = dataset(
    [cafeRow({ id: 1 })],
    [
      mentionRow({
        id: 1,
        attributes: {
          wifi: entry("available", "wifi"),
          wifi_password_required: entry(true, null),
          time_limit_minutes: entry(120, "two hours"),
          seating_types: entry(["couches", "bar stools"], null),
        },
      }),
      mentionRow({ id: 2, attributes: { wifi: entry("none", null) } }),
      mentionRow({ id: 3, attributes: {} }),
      mentionRow({ id: 4, attributes: {} }),
      mentionRow({
        id: 5,
        attributes: {
          wifi: entry(false, null),
          outlets: entry("many", null),
        },
      }),
    ],
  );

  it("counts each mention once per key whatever the value's type, so counts can pass totalRows", () => {
    const result = counts(mixed, "mentions", "attribute");
    const named = { ...result };
    delete named[NONE];
    expect(named).toEqual({
      wifi: 3,
      outlets: 1,
      seating_types: 1,
      time_limit_minutes: 1,
      wifi_password_required: 1,
    });
    expect(totalRows(mixed, "mentions", "attribute")).toBe(5);
    expect(sum(Object.entries(named))).toBeGreaterThan(5);
  });

  it("never counts a mention with no attributes under a named attribute", () => {
    const result = counts(mixed, "mentions", "attribute");
    // Either no bucket at all, or "(none)" holding exactly those two.
    if (NONE in result) {
      expect(result[NONE]).toBe(2);
      expect(idsBehind(mixed, "mentions", "attribute", NONE)).toEqual([3, 4]);
    } else {
      expect(idsBehind(mixed, "mentions", "attribute", NONE)).toEqual([]);
    }
    for (const key of Object.keys(result)) {
      if (key === NONE) continue;
      const ids = idsBehind(mixed, "mentions", "attribute", key);
      expect(ids).not.toContain(3);
      expect(ids).not.toContain(4);
    }
  });

  it("keeps `wifi` and `wifi_password_required` apart (one key is a prefix of the other)", () => {
    expect(idsBehind(mixed, "mentions", "attribute", "wifi")).toEqual([
      1, 2, 5,
    ]);
    expect(
      idsBehind(mixed, "mentions", "attribute", "wifi_password_required"),
    ).toEqual([1]);
    expect(
      idsBehind(mixed, "mentions", "sentiment", "positive", {
        attribute: ["wifi_password_required"],
      }),
    ).toEqual([1]);
    expect(
      totalRows(mixed, "mentions", "sentiment", { attribute: ["wifi_pass"] }),
    ).toBe(0);
  });

  it("filters on attribute by OR and still counts each mention once elsewhere", () => {
    const filters = { attribute: ["wifi", "outlets"] };
    // Mention 5 has both wifi and outlets: one row, not two.
    expect(totalRows(mixed, "mentions", "sentiment", filters)).toBe(3);
    expect(pairs(mixed, "mentions", "sentiment", filters)).toEqual([
      ["positive", 3],
    ]);
    expect(
      idsBehind(mixed, "mentions", "sentiment", "positive", filters),
    ).toEqual([1, 2, 5]);
  });

  it("applies an attribute filter when grouping by attribute", () => {
    const filters = { attribute: ["outlets"] };
    const result = counts(mixed, "mentions", "attribute", filters);
    expect(totalRows(mixed, "mentions", "attribute", filters)).toBe(1);
    expect(result.outlets).toBe(1);
    // Attributes no filtered row has are gone; so is the no-attribute bucket.
    expect(result.seating_types).toBeUndefined();
    expect(result.time_limit_minutes).toBeUndefined();
    expect(result[NONE]).toBeUndefined();
    // Whatever buckets are shown, the rows behind them are the rows counted.
    for (const [value, count] of Object.entries(result)) {
      expect(idsBehind(mixed, "mentions", "attribute", value, filters)).toEqual(
        Array.from({ length: count }, () => 5),
      );
    }
  });

  it("counts attribute keys named like object built-ins, or with odd characters", () => {
    const hostile = dataset(
      [cafeRow({ id: 1 })],
      [
        mentionRow({
          id: 1,
          attributes: {
            constructor: entry("x", null),
            toString: entry("y", null),
            "café vibe ☕": entry("z", null),
            "": entry("blank key", null),
          },
        }),
        mentionRow({ id: 2, attributes: { constructor: entry("x", null) } }),
      ],
    );
    const result = new Map(pairs(hostile, "mentions", "attribute"));
    expect(result.get("constructor")).toBe(2);
    expect(result.get("toString")).toBe(1);
    expect(result.get("café vibe ☕")).toBe(1);
    expect(totalRows(hostile, "mentions", "attribute")).toBe(2);
    expect(idsBehind(hostile, "mentions", "attribute", "constructor")).toEqual([
      1, 2,
    ]);
  });
});

describe("criterion 4: match_status", () => {
  const three = dataset(
    [cafeRow({ id: 1 })],
    [
      mentionRow({ id: 1, cafe_id: 1, needs_review: false }),
      mentionRow({ id: 2, cafe_id: 1, needs_review: true }),
      mentionRow({ id: 3, cafe_id: null, needs_review: true, match_score: 0 }),
    ],
  );

  it("gives one each of matched, matched_needs_review and unmatched", () => {
    const result = breakdown(three, query("mentions", "match_status"));
    expect(result.buckets).toEqual([
      { value: "matched", count: 1 },
      { value: "matched_needs_review", count: 1 },
      { value: "unmatched", count: 1 },
    ]);
    expect(result.totalRows).toBe(3);
    expect(idsBehind(three, "mentions", "match_status", "matched")).toEqual([
      1,
    ]);
    expect(
      idsBehind(three, "mentions", "match_status", "matched_needs_review"),
    ).toEqual([2]);
    expect(idsBehind(three, "mentions", "match_status", "unmatched")).toEqual([
      3,
    ]);
  });

  it("decides on cafe_id alone: the score and a stray needs_review do not move a mention", () => {
    const edges = dataset(
      [cafeRow({ id: 1 })],
      [
        // Matched with a score of exactly 0 (134 live mentions score 0).
        mentionRow({ id: 1, cafe_id: 1, needs_review: false, match_score: 0 }),
        mentionRow({
          id: 2,
          cafe_id: 1,
          needs_review: false,
          match_score: null,
        }),
        // No cafe, perfect score, not flagged: still unmatched.
        mentionRow({
          id: 3,
          cafe_id: null,
          needs_review: false,
          match_score: 100,
        }),
        mentionRow({ id: 4, cafe_id: 1, needs_review: true, match_score: 100 }),
      ],
    );
    expect(counts(edges, "mentions", "match_status")).toEqual({
      matched: 2,
      matched_needs_review: 1,
      unmatched: 1,
    });
    expect(idsBehind(edges, "mentions", "match_status", "unmatched")).toEqual([
      3,
    ]);
  });

  it("filters `matched` without also taking `matched_needs_review` (one value is a prefix of the other)", () => {
    const filters = { match_status: ["matched"] };
    expect(pairs(three, "mentions", "match_status", filters)).toEqual([
      ["matched", 1],
    ]);
    expect(totalRows(three, "mentions", "sentiment", filters)).toBe(1);
    expect(
      totalRows(three, "mentions", "sentiment", {
        match_status: ["matched", "matched_needs_review"],
      }),
    ).toBe(2);
  });
});

describe("criterion 5: filters are AND across dimensions and OR within one", () => {
  it("source reddit AND sentiment positive or mixed returns only those mentions", () => {
    const filters = { source: ["reddit"], sentiment: ["positive", "mixed"] };
    const result = breakdown(GRID, query("mentions", "match_status", filters));
    expect(result.totalRows).toBe(2);
    expect(result.buckets).toEqual([{ value: "matched", count: 2 }]);
    // Document 2 is the reddit one; sentiment indexes 0 and 2.
    expect(
      idsBehind(GRID, "mentions", "match_status", "matched", filters),
    ).toEqual([200, 202]);
  });

  it("gives the same rows whichever order the filter keys and values are written in", () => {
    const a = { source: ["reddit"], sentiment: ["positive", "mixed"] };
    const b = { sentiment: ["mixed", "positive"], source: ["reddit"] };
    expect(pairs(GRID, "mentions", "sentiment", a)).toEqual(
      pairs(GRID, "mentions", "sentiment", b),
    );
  });

  it("a filter on the grouped dimension itself also applies", () => {
    const filters = { source: ["reddit"], sentiment: ["positive", "mixed"] };
    expect(pairs(GRID, "mentions", "sentiment", filters)).toEqual([
      ["mixed", 1],
      ["positive", 1],
    ]);
    expect(pairs(GRID, "mentions", "source", filters)).toEqual([["reddit", 2]]);
    expect(
      idsBehind(GRID, "mentions", "sentiment", "neutral", filters),
    ).toEqual([]);
    expect(idsBehind(GRID, "mentions", "source", "video", filters)).toEqual([]);
  });

  it("applies a filter on the grouped dimension for cafes too", () => {
    const filters = { borough: ["Brooklyn", NONE] };
    expect(pairs(SIX, "cafes", "borough", filters)).toEqual([
      ["Brooklyn", 3],
      [NONE, 1],
    ]);
    expect(totalRows(SIX, "cafes", "borough", filters)).toBe(4);
    expect(idsBehind(SIX, "cafes", "borough", "Queens", filters)).toEqual([]);
    expect(idsBehind(SIX, "cafes", "borough", NONE, filters)).toEqual([3]);
  });

  it("one value in a filter is plain equality, two is OR", () => {
    expect(totalRows(GRID, "mentions", "source", { source: ["reddit"] })).toBe(
      4,
    );
    expect(
      totalRows(GRID, "mentions", "source", { source: ["reddit", "blog"] }),
    ).toBe(8);
    expect(
      totalRows(GRID, "mentions", "source", {
        source: ["reddit", "blog", "video", "review"],
      }),
    ).toBe(16);
  });

  it("a repeated value in a filter changes nothing", () => {
    expect(
      pairs(GRID, "mentions", "sentiment", { source: ["reddit", "reddit"] }),
    ).toEqual(pairs(GRID, "mentions", "sentiment", { source: ["reddit"] }));
  });

  it("contradicting filters leave zero rows, not an error", () => {
    const data = dataset(
      [cafeRow({ id: 1, borough: "Queens" })],
      [mentionRow({ id: 1, cafe_id: 1 }), mentionRow({ id: 2, cafe_id: null })],
    );
    // No unmatched mention has a borough.
    const filters = { match_status: ["unmatched"], borough: ["Queens"] };
    expect(breakdown(data, query("mentions", "sentiment", filters))).toEqual({
      buckets: [],
      totalRows: 0,
    });
  });

  it("matches a filter value whole, never as a part of a longer value", () => {
    const cafes = dataset(cafesIn(["Queens", "Queens Village", "Bronx"]));
    expect(pairs(cafes, "cafes", "borough", { borough: ["Queens"] })).toEqual([
      ["Queens", 1],
    ]);
    for (const partial of ["Queen", "ueens", "Queens V", "", " "]) {
      expect(totalRows(cafes, "cafes", "borough", { borough: [partial] })).toBe(
        0,
      );
    }
  });

  it("filters cafes on one dimension while grouping by another", () => {
    const cafes = dataset([
      cafeRow({ id: 1, borough: "Queens", category: "coffee" }),
      cafeRow({ id: 2, borough: "Queens", category: null }),
      cafeRow({ id: 3, borough: "Bronx", category: "coffee" }),
      cafeRow({ id: 4, borough: null, category: "tea" }),
    ]);
    expect(pairs(cafes, "cafes", "borough", { category: ["coffee"] })).toEqual([
      ["Bronx", 1],
      ["Queens", 1],
    ]);
    expect(
      pairs(cafes, "cafes", "category", {
        borough: ["Queens", NONE],
        category: [NONE, "tea"],
      }),
    ).toEqual([
      [NONE, 1],
      ["tea", 1],
    ]);
  });

  it("an unknown filter value yields zero rows without throwing", () => {
    for (const value of ["Atlantis", "constructor", "__proto__", "​"]) {
      expect(
        breakdown(SIX, query("cafes", "borough", { borough: [value] })),
      ).toEqual({ buckets: [], totalRows: 0 });
      expect(
        breakdown(GRID, query("mentions", "source", { sentiment: [value] })),
      ).toEqual({ buckets: [], totalRows: 0 });
      expect(
        rowsBehind(
          GRID,
          query("mentions", "source", { sentiment: [value] }),
          "reddit",
        ),
      ).toEqual([]);
    }
  });

  it("rowsBehind for a value that is not a bucket is empty", () => {
    expect(rowsBehind(SIX, query("cafes", "borough"), "Atlantis")).toEqual([]);
    expect(rowsBehind(GRID, query("mentions", "source"), "podcast")).toEqual(
      [],
    );
    expect(rowsBehind(GRID, query("mentions", "source"), "")).toEqual([]);
  });
});

describe("criterion 7: borough and category of a mention come from its cafe", () => {
  const data = dataset(
    [
      cafeRow({ id: 1, borough: null, category: null }),
      cafeRow({ id: 2, borough: "Queens", category: "coffee" }),
      // A cafe in Brooklyn with no mention must not appear in mention buckets.
      cafeRow({ id: 3, borough: "Brooklyn", category: "tea" }),
    ],
    [
      mentionRow({ id: 1, cafe_id: null, location_hint: "Queens" }),
      mentionRow({ id: 2, cafe_id: 1 }),
      mentionRow({ id: 3, cafe_id: 2 }),
      mentionRow({ id: 4, cafe_id: 2, needs_review: true }),
      mentionRow({ id: 5, cafe_id: null }),
    ],
  );

  it("an unmatched mention falls in (unmatched); a matched one whose cafe has no borough falls in (none)", () => {
    expect(pairs(data, "mentions", "borough")).toEqual([
      [UNMATCHED, 2],
      ["Queens", 2],
      [NONE, 1],
    ]);
    expect(idsBehind(data, "mentions", "borough", UNMATCHED)).toEqual([1, 5]);
    expect(idsBehind(data, "mentions", "borough", NONE)).toEqual([2]);
    expect(idsBehind(data, "mentions", "borough", "Queens")).toEqual([3, 4]);
    expect(totalRows(data, "mentions", "borough")).toBe(5);
  });

  it("does the same for category", () => {
    expect(pairs(data, "mentions", "category")).toEqual([
      [UNMATCHED, 2],
      ["coffee", 2],
      [NONE, 1],
    ]);
    expect(idsBehind(data, "mentions", "category", NONE)).toEqual([2]);
  });

  it("does not read the borough from the mention's own location hint", () => {
    // Mention 1 says "Queens" in its hint but has no cafe.
    expect(idsBehind(data, "mentions", "borough", "Queens")).not.toContain(1);
  });

  it("(unmatched) and (none) work as filter values", () => {
    expect(
      pairs(data, "mentions", "match_status", { borough: [UNMATCHED] }),
    ).toEqual([["unmatched", 2]]);
    expect(
      pairs(data, "mentions", "match_status", { category: [NONE] }),
    ).toEqual([["matched", 1]]);
    expect(
      totalRows(data, "mentions", "borough", { borough: [UNMATCHED, NONE] }),
    ).toBe(3);
  });

  it("(unmatched) is not a cafe value: it selects no cafe", () => {
    expect(totalRows(data, "cafes", "borough", { borough: [UNMATCHED] })).toBe(
      0,
    );
    expect(counts(data, "cafes", "borough")).toEqual({
      Brooklyn: 1,
      Queens: 1,
      [NONE]: 1,
    });
  });

  it("a null sentiment falls in (none)", () => {
    const withNull = dataset(
      [cafeRow({ id: 1 })],
      [
        mentionRow({ id: 1, sentiment: null }),
        mentionRow({ id: 2, sentiment: "mixed" }),
        mentionRow({ id: 3, sentiment: null }),
      ],
    );
    expect(pairs(withNull, "mentions", "sentiment")).toEqual([
      [NONE, 2],
      ["mixed", 1],
    ]);
    expect(
      idsBehind(withNull, "mentions", "source", "video", {
        sentiment: [NONE],
      }),
    ).toEqual([1, 3]);
  });

  it("still counts, once, a mention whose cafe or document is missing from the dataset", () => {
    // A live read can be cut off by paging, so ids can dangle.
    const dangling = dataset(
      [cafeRow({ id: 1, borough: "Queens" })],
      [
        mentionRow({ id: 1, cafe_id: 1, document_id: 10 }),
        mentionRow({ id: 2, cafe_id: 999, document_id: 10 }),
        mentionRow({ id: 3, cafe_id: 1, document_id: 888 }),
      ],
    );
    for (const groupBy of [
      "borough",
      "category",
      "source",
      "sentiment",
      "match_status",
    ]) {
      const result = pairs(dangling, "mentions", groupBy);
      expect(sum(result), groupBy).toBe(3);
      expect(totalRows(dangling, "mentions", groupBy), groupBy).toBe(3);
      const seen = result.flatMap(([value]) =>
        idsBehind(dangling, "mentions", groupBy, value),
      );
      expect(seen.sort(), groupBy).toEqual([1, 2, 3]);
    }
    // A dangling cafe id is still a matched mention.
    expect(idsBehind(dangling, "mentions", "match_status", "matched")).toEqual([
      1, 2, 3,
    ]);
  });
});

describe("a larger synthetic dataset", () => {
  const big = makeDataset({ cafeCount: 500 });

  it("keeps the counting rule on 500 cafes and their mentions", () => {
    expect(totalRows(big, "cafes", "borough")).toBe(500);
    expect(pairs(big, "cafes", "borough")).toEqual([
      ["Bronx", 100],
      ["Brooklyn", 100],
      ["Manhattan", 100],
      ["Queens", 100],
      ["Staten Island", 100],
    ]);
    expect(pairs(big, "cafes", "category")).toEqual([
      [NONE, 100],
      ["bakery", 100],
      ["bubble_tea", 100],
      ["coffee", 100],
      ["tea", 100],
    ]);
    expect(counts(big, "cafes", "match_exclude")).toEqual({
      [NONE]: 480,
      generic_name: 20,
    });
    for (const groupBy of ["borough", "category", "source", "sentiment"]) {
      expect(sum(pairs(big, "mentions", groupBy)), groupBy).toBe(
        big.mentions.length,
      );
    }
    // Every synthetic mention has wifi and laptop_friendly.
    const attribute = counts(big, "mentions", "attribute");
    expect(attribute.wifi).toBe(big.mentions.length);
    expect(attribute.laptop_friendly).toBe(big.mentions.length);
    expect(totalRows(big, "mentions", "attribute")).toBe(big.mentions.length);
  });
});
