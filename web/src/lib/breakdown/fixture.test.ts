// @vitest-environment node
//
// Task 108, acceptance criteria 2 and 6, and the sweeps over real rows:
// `breakdown` and `rowsBehind` run on `fixtures/dataset.json`, the committed
// snapshot of real rows (43 cafes, 65 live mentions, 35 documents). The file
// is read from disk; no table is read here.
//
// The expected buckets were worked out by hand from the snapshot of
// 2026-12-08. If a new snapshot is taken they change with it (see
// `fixtures/README.md`). The surface these tests assume is described at the
// top of `tests/helpers/breakdown.ts`; what is left open is listed at the top
// of `engine.test.ts`.
import { describe, expect, it } from "vitest";
import {
  CAFE_DIMENSIONS,
  MENTION_DIMENSIONS,
  NONE,
  SINGLE_VALUED_MENTION_DIMENSIONS,
  UNMATCHED,
  allDimensions,
  appliesTo,
  counts,
  dimensionFor,
  dimensionKeys,
  dimensionsFor,
  expectedCafeValue,
  expectedMentionBuckets,
  idsBehind,
  mentionValues,
  pairs,
  rawRowsBehind,
  sum,
  toCounts,
  totalRows,
  type Filters,
  type RowSet,
} from "../../../tests/helpers/breakdown";
import { REAL_CAFES } from "../../../tests/helpers/cafe-sample";
import { loadFixture } from "../../../tests/helpers/rows";
import type { Dataset } from "../data/types";

const fixture = loadFixture();

const ROW_SETS: readonly RowSet[] = ["cafes", "mentions"];

/** Every (row set, dimension) pair the spec lists: 4 + 6. */
const EVERY_DIMENSION: Array<[RowSet, string]> = ROW_SETS.flatMap((rowSet) =>
  dimensionKeys(rowSet).map((key): [RowSet, string] => [rowSet, key]),
);

function isSingleValued(rowSet: RowSet, key: string): boolean {
  return !(rowSet === "mentions" && key === "attribute");
}

/** Counts never rise, and equal counts are in ascending value order. */
function expectSorted(list: ReadonlyArray<readonly [string, number]>): void {
  for (let index = 1; index < list.length; index += 1) {
    const [previousValue, previousCount] = list[index - 1]!;
    const [value, count] = list[index]!;
    expect(count).toBeLessThanOrEqual(previousCount);
    expect(value).not.toBe(previousValue);
    // Only compared where every way of ordering text agrees: lower-case
    // attribute keys made of letters and underscores.
    const plain = /^[a-z_]+$/;
    if (
      count === previousCount &&
      plain.test(value) &&
      plain.test(previousValue)
    ) {
      expect(previousValue < value, `${previousValue} before ${value}`).toBe(
        true,
      );
    }
  }
}

/** The attribute buckets without the optional no-attribute bucket. */
function named(
  list: ReadonlyArray<readonly [string, number]>,
): Array<readonly [string, number]> {
  return list.filter(([value]) => value !== NONE);
}

describe("the dimension list", () => {
  it("has exactly the four cafe dimensions and the six mention dimensions", () => {
    expect(
      dimensionsFor("cafes")
        .map((d) => d.key)
        .sort(),
    ).toEqual([...CAFE_DIMENSIONS].sort());
    expect(
      dimensionsFor("mentions")
        .map((d) => d.key)
        .sort(),
    ).toEqual([...MENTION_DIMENSIONS].sort());
  });

  it("gives every dimension a key, a label a person can read, a row set and valuesOf", () => {
    const all = allDimensions();
    expect(all.length).toBeGreaterThan(0);
    for (const dimension of all) {
      expect(typeof dimension.key).toBe("string");
      expect(typeof dimension.label).toBe("string");
      expect(dimension.label.trim(), dimension.key).not.toBe("");
      expect(typeof dimension.valuesOf).toBe("function");
      expect(
        ROW_SETS.some((rowSet) => appliesTo(dimension, rowSet)),
        dimension.key,
      ).toBe(true);
    }
  });

  it("does not offer mention-only dimensions for cafes, nor cafe-only ones for mentions", () => {
    const cafeKeys = dimensionsFor("cafes").map((d) => d.key);
    const mentionKeys = dimensionsFor("mentions").map((d) => d.key);
    for (const key of ["source", "sentiment", "attribute", "match_status"]) {
      expect(cafeKeys).not.toContain(key);
    }
    for (const key of ["work_friendly", "match_exclude"]) {
      expect(mentionKeys).not.toContain(key);
    }
  });
});

describe("criterion 2: every dimension on the fixture", () => {
  it.each(EVERY_DIMENSION)(
    "%s by %s returns at least one bucket, sorted, with whole positive counts",
    (rowSet, key) => {
      const result = pairs(fixture, rowSet, key);
      expect(result.length).toBeGreaterThan(0);
      for (const [value, count] of result) {
        expect(typeof value).toBe("string");
        expect(Number.isInteger(count)).toBe(true);
        expect(count).toBeGreaterThan(0);
      }
      expectSorted(result);
      expect(totalRows(fixture, rowSet, key)).toBe(
        rowSet === "cafes" ? fixture.cafes.length : fixture.mentions.length,
      );
    },
  );

  it.each(
    EVERY_DIMENSION.filter(([rowSet, key]) => isSingleValued(rowSet, key)),
  )(
    "%s by %s: the bucket counts sum to totalRows (single-valued)",
    (rowSet, key) => {
      expect(sum(pairs(fixture, rowSet, key))).toBe(
        totalRows(fixture, rowSet, key),
      );
    },
  );

  it("cafes by borough", () => {
    // Bronx and Queens tie on 5.
    expect(pairs(fixture, "cafes", "borough")).toEqual([
      ["Manhattan", 20],
      ["Brooklyn", 9],
      ["Bronx", 5],
      ["Queens", 5],
      ["Staten Island", 3],
      [NONE, 1],
    ]);
  });

  it("cafes by category", () => {
    // bakery, matcha and tea tie on 2.
    expect(pairs(fixture, "cafes", "category")).toEqual([
      ["coffee", 23],
      [NONE, 6],
      ["bubble_tea", 4],
      ["bagel_donut", 3],
      ["bakery", 2],
      ["matcha", 2],
      ["tea", 2],
      ["juice", 1],
    ]);
  });

  it("cafes by work_friendly: 40 unmarked and 3 marked true (never false in the data)", () => {
    const result = pairs(fixture, "cafes", "work_friendly");
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual([NONE, 40]);
    expect(result[1]![1]).toBe(3);
    expect(result[1]![0]).not.toBe(NONE);
    expect(idsBehind(fixture, "cafes", "work_friendly", result[1]![0])).toEqual(
      fixture.cafes
        .filter((cafe) => cafe.work_friendly === true)
        .map((cafe) => cafe.id)
        .sort((a, b) => a - b),
    );
  });

  it("cafes by match_exclude", () => {
    expect(pairs(fixture, "cafes", "match_exclude")).toEqual([
      [NONE, 39],
      ["generic_name", 2],
      ["not_a_cafe", 2],
    ]);
  });

  it("mentions by borough: the 32 unmatched ones are their own bucket", () => {
    expect(pairs(fixture, "mentions", "borough")).toEqual([
      [UNMATCHED, 32],
      ["Manhattan", 25],
      ["Brooklyn", 6],
      ["Queens", 2],
    ]);
  });

  it("mentions by category: 3 matched mentions sit on cafes with no category", () => {
    expect(pairs(fixture, "mentions", "category")).toEqual([
      [UNMATCHED, 32],
      ["coffee", 30],
      [NONE, 3],
    ]);
  });

  it("mentions by source counts mentions, not documents", () => {
    // blog and video tie on 20. The snapshot has 35 documents for 65 mentions.
    expect(pairs(fixture, "mentions", "source")).toEqual([
      ["reddit", 22],
      ["blog", 20],
      ["video", 20],
      ["review", 3],
    ]);
  });

  it("mentions by sentiment", () => {
    expect(pairs(fixture, "mentions", "sentiment")).toEqual([
      ["positive", 32],
      ["neutral", 23],
      ["mixed", 8],
      ["negative", 2],
    ]);
  });

  it("mentions by match_status", () => {
    expect(pairs(fixture, "mentions", "match_status")).toEqual([
      ["unmatched", 32],
      ["matched", 17],
      ["matched_needs_review", 16],
    ]);
  });

  it("mentions by attribute: 18 keys, counts summing past the 32 mentions that have any", () => {
    const result = pairs(fixture, "mentions", "attribute");
    expect(named(result)).toEqual([
      ["laptop_friendly", 13],
      ["wifi", 12],
      ["vibe", 9],
      ["outlets", 8],
      ["seating", 6],
      ["what_to_order", 6],
      ["best_times", 5],
      ["laptop_policy", 4],
      ["bathroom", 3],
      ["closes", 3],
      ["crowding", 3],
      ["noise", 3],
      ["open_late", 3],
      ["opens", 3],
      ["food", 1],
      ["seating_types", 1],
      ["time_limit_minutes", 1],
      ["wifi_password_required", 1],
    ]);
    // 33 of the 65 mentions have no attribute. They are in no named bucket;
    // if the engine shows them, it is as "(none)" with all 33.
    const none = toCounts(result)[NONE];
    if (none !== undefined) expect(none).toBe(33);
    expect(sum(named(result))).toBe(85);
    expect(totalRows(fixture, "mentions", "attribute")).toBe(65);
  });
});

describe("criterion 6: the rows behind a bucket are the rows that were counted", () => {
  it.each(EVERY_DIMENSION)(
    "%s by %s: rowsBehind(...).length equals the count of every bucket",
    (rowSet, key) => {
      for (const [value, count] of pairs(fixture, rowSet, key)) {
        expect(
          rawRowsBehind(fixture, rowSet, key, value),
          `${key} = ${value}`,
        ).toHaveLength(count);
      }
    },
  );

  it.each(EVERY_DIMENSION)(
    "%s by %s: no row is returned twice for one bucket, and every row has that value",
    (rowSet, key) => {
      const dimension = dimensionFor(rowSet, key);
      for (const [value] of pairs(fixture, rowSet, key)) {
        const ids = idsBehind(fixture, rowSet, key, value);
        expect(new Set(ids).size, `${key} = ${value}`).toBe(ids.length);
        for (const row of rawRowsBehind(fixture, rowSet, key, value)) {
          // The dimension's own `valuesOf` agrees with the bucket.
          if (value !== NONE || isSingleValued(rowSet, key)) {
            expect(dimension.valuesOf(row), `${key} = ${value}`).toContain(
              value,
            );
          }
        }
      }
    },
  );

  it.each(
    EVERY_DIMENSION.filter(([rowSet, key]) => isSingleValued(rowSet, key)),
  )(
    "%s by %s: the buckets together hold every row exactly once",
    (rowSet, key) => {
      const ids = pairs(fixture, rowSet, key).flatMap(([value]) =>
        idsBehind(fixture, rowSet, key, value),
      );
      const all = (rowSet === "cafes" ? fixture.cafes : fixture.mentions).map(
        (row) => row.id,
      );
      expect(ids.sort((a, b) => a - b)).toEqual(all.sort((a, b) => a - b));
    },
  );

  it("cafe buckets hold the cafes the snapshot says they hold", () => {
    for (const key of ["borough", "category", "match_exclude"]) {
      for (const [value] of pairs(fixture, "cafes", key)) {
        expect(
          idsBehind(fixture, "cafes", key, value),
          `${key} = ${value}`,
        ).toEqual(
          fixture.cafes
            .filter((cafe) => expectedCafeValue(cafe, key) === value)
            .map((cafe) => cafe.id)
            .sort((a, b) => a - b),
        );
      }
    }
  });

  it("rows behind a mention bucket carry the mention's cafe and document", () => {
    // The page after this one lists these rows, so the join must be on them.
    // Both Queens mentions sit on a Queens cafe and have a known document.
    const rows = rawRowsBehind(fixture, "mentions", "borough", "Queens");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const text = JSON.stringify(row);
      expect(text).toContain('"borough":"Queens"');
      expect(text).toContain('"source_type"');
      expect(text).toContain('"raw_name"');
    }
  });
});

describe("sweep: every filter value against every grouping, on the real mentions", () => {
  // One filter value at a time, for each of the six dimensions, grouped by
  // each of the six: 216 breakdowns checked against a separate reading of
  // the spec (`expectedMentionBuckets`), bucket by bucket and row by row.
  const cases: Array<[string, string, string]> = [];
  for (const filterKey of MENTION_DIMENSIONS) {
    for (const value of mentionValues(fixture, filterKey)) {
      for (const groupBy of MENTION_DIMENSIONS) {
        // Left open (see `engine.test.ts`): attribute filtered and grouped.
        if (filterKey === "attribute" && groupBy === "attribute") continue;
        cases.push([filterKey, value, groupBy]);
      }
    }
  }

  function check(data: Dataset, groupBy: string, filters: Filters): void {
    const label = `${JSON.stringify(filters)} by ${groupBy}`;
    const expected = expectedMentionBuckets(data, groupBy, filters);
    const got = pairs(data, "mentions", groupBy, filters);
    expectSorted(got);
    expect(totalRows(data, "mentions", groupBy, filters), label).toBe(
      expected.total,
    );
    const shown = groupBy === "attribute" ? named(got) : got;
    expect(toCounts(shown), label).toEqual(
      toCounts([...expected.ids].map(([value, ids]) => [value, ids.length])),
    );
    for (const [value, ids] of expected.ids) {
      expect(
        idsBehind(data, "mentions", groupBy, value, filters),
        `${label}, bucket ${value}`,
      ).toEqual(ids);
    }
  }

  it("covers all six dimensions as filter and as grouping", () => {
    expect(new Set(cases.map(([filterKey]) => filterKey)).size).toBe(6);
    expect(new Set(cases.map(([, , groupBy]) => groupBy)).size).toBe(6);
    expect(cases.length).toBeGreaterThan(190);
  });

  it("one filter value at a time: counts, totalRows and the rows behind every bucket", () => {
    for (const [filterKey, value, groupBy] of cases) {
      check(fixture, groupBy, { [filterKey]: [value] });
    }
  });

  it("no filter at all", () => {
    for (const groupBy of MENTION_DIMENSIONS) check(fixture, groupBy, {});
  });

  it("two filters at once (AND), each with two values (OR)", () => {
    const combos: Filters[] = [
      { source: ["reddit"], sentiment: ["positive", "mixed"] },
      { source: ["blog", "video"], match_status: ["matched", "unmatched"] },
      { borough: [UNMATCHED, "Brooklyn"], sentiment: ["neutral", "negative"] },
      { category: [NONE, "coffee"], attribute: ["wifi", "outlets"] },
      {
        attribute: ["laptop_friendly"],
        match_status: ["matched_needs_review"],
      },
      { borough: ["Manhattan"], category: [UNMATCHED] },
    ];
    for (const filters of combos) {
      for (const groupBy of SINGLE_VALUED_MENTION_DIMENSIONS) {
        check(fixture, groupBy, filters);
      }
    }
  });

  it("criterion 5 on real rows: reddit AND (positive OR mixed) is 12 mentions", () => {
    const filters = { source: ["reddit"], sentiment: ["positive", "mixed"] };
    expect(totalRows(fixture, "mentions", "source", filters)).toBe(12);
    expect(pairs(fixture, "mentions", "source", filters)).toEqual([
      ["reddit", 12],
    ]);
    expect(
      Object.keys(counts(fixture, "mentions", "sentiment", filters)).sort(),
    ).toEqual(["mixed", "positive"]);
  });
});

describe("sweep: the awkward real cafes", () => {
  // The snapshot plus 20-odd rows read from the live table for task 106:
  // accented names, a null borough, a null address, three cafes sharing a name.
  const real: Dataset = {
    ...fixture,
    cafes: [...fixture.cafes, ...REAL_CAFES],
  };

  it.each([...CAFE_DIMENSIONS])(
    "cafes by %s: counts sum to totalRows and match the rows behind them",
    (key) => {
      const result = pairs(real, "cafes", key);
      expectSorted(result);
      expect(sum(result)).toBe(real.cafes.length);
      expect(totalRows(real, "cafes", key)).toBe(real.cafes.length);
      for (const [value, count] of result) {
        expect(idsBehind(real, "cafes", key, value)).toHaveLength(count);
      }
    },
  );

  it("each cafe filter value selects exactly the cafes that have it", () => {
    for (const key of ["borough", "category", "match_exclude"]) {
      const values = new Set(real.cafes.map((c) => expectedCafeValue(c, key)));
      for (const value of values) {
        const expected = real.cafes.filter(
          (cafe) => expectedCafeValue(cafe, key) === value,
        ).length;
        for (const groupBy of CAFE_DIMENSIONS) {
          const filters = { [key]: [value] };
          expect(
            totalRows(real, "cafes", groupBy, filters),
            `${key} = ${value} by ${groupBy}`,
          ).toBe(expected);
          expect(sum(pairs(real, "cafes", groupBy, filters))).toBe(expected);
        }
      }
    }
  });
});
