// @vitest-environment node
//
// Task 106, acceptance criteria 1, 2, 3, 4 and 8 (and the parsing half of 7):
// the pure query module behind the cafe list page.
//
// Expected from the implementation, in `web/src/lib/cafes/query.ts`:
//   export function parseCafeQuery(searchParams): CafeQuery
//   export function filterCafes(dataset: Dataset, query: CafeQuery):
//     { rows, total, page, pageCount }
// What these tests rely on, and nothing more:
// - `parseCafeQuery` takes Next's awaited `searchParams`, a
//   `Record<string, string | string[] | undefined>`, and never throws.
// - The parsed query has `sort` ("name" | "mentions", default "mentions") and
//   `page` (a whole number, 1 or more, default 1). How the other fields are
//   held (undefined, null, "(none)") is the implementer's choice, so every
//   filter is tested through `filterCafes(dataset, parseCafeQuery(params))`.
// - A row of `rows` is either a cafe with extra fields or `{ cafe, ... }`.
// - `q` is trimmed before matching, and an empty `q` means no search.
// - Neither function changes its input.
import { describe, expect, it } from "vitest";
import {
  PARAD_IDS,
  REAL_CAFES,
  cafeOf,
  idsOf,
  mentionCounts,
  mentionFor,
  namesAscend,
  sortedNumbers,
  type SearchParams,
} from "../../../tests/helpers/cafe-sample";
import { cafeRow, deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { makeDataset } from "../data/testing";
import type { Cafe, Dataset } from "../data/types";
import { filterCafes, parseCafeQuery } from "./query";

const PAGE_SIZE = 50;

function run(dataset: Dataset, params: SearchParams = {}) {
  return filterCafes(dataset, parseCafeQuery(params));
}

/** Ids of every matching cafe, read page by page until the last one. */
function allIds(dataset: Dataset, params: SearchParams = {}): number[] {
  const first = run(dataset, params);
  const ids = idsOf(first.rows);
  for (let page = 2; page <= first.pageCount; page += 1) {
    ids.push(...idsOf(run(dataset, { ...params, page: String(page) }).rows));
  }
  return ids;
}

function matching(dataset: Dataset, params: SearchParams): number[] {
  return sortedNumbers(allIds(dataset, params));
}

/** The fixture snapshot plus the awkward real rows, with fixture mentions. */
function realDataset(): Dataset {
  const fixture = loadFixture();
  return { ...fixture, cafes: [...fixture.cafes, ...REAL_CAFES] };
}

// A hand-made dataset where every filter has a cafe on each side of it.
// Mentions: cafe 1 has two, cafes 3 and 6 one each; one mention is unmatched
// and one points at a cafe that is not in the dataset.
const SMALL_CAFES: Cafe[] = [
  cafeRow({
    id: 1,
    name: "ALPHA",
    address: "1 FIRST STREET",
    borough: "Brooklyn",
    category: "coffee",
    work_friendly: true,
  }),
  cafeRow({
    id: 2,
    name: "BRAVO",
    address: "2 SECOND STREET",
    borough: "Brooklyn",
    category: "tea",
    match_exclude: "generic_name",
    match_exclude_reason: "whole name is a generic phrase",
  }),
  cafeRow({
    id: 3,
    name: "CHARLIE",
    address: "3 THIRD STREET",
    borough: null,
    category: "coffee",
  }),
  cafeRow({
    id: 4,
    name: "DELTA",
    address: "4 FOURTH STREET",
    borough: "Manhattan",
    category: null,
    work_friendly: true,
    match_exclude: "not_a_cafe",
    match_exclude_reason: "clothing retailer",
  }),
  cafeRow({
    id: 5,
    name: "ECHO",
    address: "5 FIFTH STREET",
    borough: "Queens",
    category: "coffee",
  }),
  cafeRow({
    id: 6,
    name: "FOXTROT",
    address: "6 SIXTH STREET",
    borough: "Brooklyn",
    category: "coffee",
    work_friendly: true,
  }),
  // A borough and a category that merely start with a real value.
  cafeRow({
    id: 7,
    name: "GOLF",
    address: "7 SEVENTH STREET",
    borough: "Brooklyn Heights",
    category: "coffee_roaster",
  }),
  // The database has no `false` today, but the schema allows it.
  cafeRow({
    id: 8,
    name: "HOTEL",
    address: null,
    borough: "Bronx",
    category: "bakery",
    work_friendly: false,
  }),
];

function smallDataset(): Dataset {
  return makeDataset({
    cafes: SMALL_CAFES,
    mentions: [
      mentionFor(1, 1),
      mentionFor(2, 1),
      mentionFor(3, 3),
      mentionFor(4, 6),
      mentionFor(5, null),
      mentionFor(6, 999),
    ],
  });
}

describe("criterion 1: no filters on the fixture", () => {
  it("returns every fixture cafe as the total, on page 1", () => {
    const fixture = loadFixture();
    const result = run(fixture);
    expect(result.total).toBe(fixture.cafes.length);
    expect(result.page).toBe(1);
    expect(result.rows.length).toBe(Math.min(fixture.cafes.length, PAGE_SIZE));
    expect(result.rows.length).toBeLessThanOrEqual(PAGE_SIZE);
    expect(result.pageCount).toBe(Math.ceil(fixture.cafes.length / PAGE_SIZE));
  });

  it("gives the same result for an empty query, undefined values and empty strings", () => {
    const fixture = loadFixture();
    const expected = idsOf(run(fixture).rows);
    const blanks: SearchParams[] = [
      { q: undefined, borough: undefined, page: undefined },
      {
        q: "",
        borough: "",
        category: "",
        work_friendly: "",
        match_exclude: "",
        evidence: "",
        sort: "",
        page: "",
      },
    ];
    for (const params of blanks) {
      expect(idsOf(run(fixture, params).rows)).toEqual(expected);
    }
  });

  it("sorts by mention count descending", () => {
    const fixture = loadFixture();
    const counts = mentionCounts(fixture);
    const perRow = idsOf(run(fixture).rows).map((id) => counts.get(id) ?? 0);
    expect(perRow).toEqual([...perRow].sort((a, b) => b - a));
    expect(perRow[0]).toBe(Math.max(...counts.values()));
    expect(perRow.at(-1)).toBe(0);
  });

  it("sorts cafes with the same mention count by name", () => {
    const fixture = loadFixture();
    const counts = mentionCounts(fixture);
    const groups = new Map<number, string[]>();
    for (const row of run(fixture).rows) {
      const cafe = cafeOf(row);
      const count = counts.get(cafe.id) ?? 0;
      groups.set(count, [...(groups.get(count) ?? []), cafe.name]);
    }
    expect(groups.size).toBeGreaterThan(2);
    for (const [count, names] of groups) {
      expect(namesAscend(names), `cafes with ${count} mentions`).toBe(true);
    }
  });

  it("returns rows that are the dataset's cafes, each once", () => {
    const fixture = loadFixture();
    const result = run(fixture);
    const byId = new Map(fixture.cafes.map((cafe) => [cafe.id, cafe]));
    for (const row of result.rows) {
      const cafe = cafeOf(row);
      expect(cafe).toMatchObject(byId.get(cafe.id) ?? { id: "missing" });
    }
    expect(new Set(idsOf(result.rows)).size).toBe(result.rows.length);
  });

  it("orders an exact small case: 2 mentions, then 1 and 1 by name, then 0 by name", () => {
    const result = run(smallDataset());
    expect(idsOf(result.rows)).toEqual([1, 3, 6, 2, 4, 5, 7, 8]);
  });

  it("does not depend on the order of the cafes in the dataset", () => {
    const dataset = smallDataset();
    const reversed = { ...dataset, cafes: [...dataset.cafes].reverse() };
    expect(idsOf(run(reversed).rows)).toEqual(idsOf(run(dataset).rows));
  });

  it("counts only mentions matched to the cafe: unmatched and dangling ones are ignored", () => {
    const dataset = makeDataset({
      cafes: [
        cafeRow({ id: 1, name: "ALPHA" }),
        cafeRow({ id: 2, name: "BRAVO" }),
      ],
      mentions: [
        mentionFor(1, null),
        mentionFor(2, null),
        mentionFor(3, 999),
        mentionFor(4, 2),
      ],
    });
    expect(idsOf(run(dataset).rows)).toEqual([2, 1]);
  });

  it("sort=name orders every cafe by name, whatever its mention count", () => {
    expect(idsOf(run(smallDataset(), { sort: "name" }).rows)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    const fixture = loadFixture();
    const names = run(fixture, { sort: "name" }).rows.map(
      (row) => cafeOf(row).name,
    );
    expect(names).toHaveLength(fixture.cafes.length);
    expect(namesAscend(names)).toBe(true);
  });

  it("sort=mentions is the default", () => {
    const dataset = smallDataset();
    expect(parseCafeQuery({}).sort).toBe("mentions");
    expect(parseCafeQuery({ sort: "name" }).sort).toBe("name");
    expect(idsOf(run(dataset, { sort: "mentions" }).rows)).toEqual(
      idsOf(run(dataset).rows),
    );
  });

  it("does not change the dataset or the query, and gives the same answer twice", () => {
    const dataset = deepFreeze(realDataset());
    const query = deepFreeze(
      parseCafeQuery({ q: "cafe", borough: "Manhattan", sort: "name" }),
    );
    const first = filterCafes(dataset, query);
    const second = filterCafes(dataset, query);
    expect(idsOf(second.rows)).toEqual(idsOf(first.rows));
    expect(second.total).toBe(first.total);
  });
});

describe("criterion 2: each filter narrows correctly", () => {
  const dataset = smallDataset();

  it("borough=Brooklyn returns only Brooklyn cafes, not a borough that starts with it", () => {
    expect(matching(dataset, { borough: "Brooklyn" })).toEqual([1, 2, 6]);
    expect(run(dataset, { borough: "Brooklyn" }).total).toBe(3);
    expect(matching(dataset, { borough: "Brooklyn Heights" })).toEqual([7]);
  });

  it("borough=(none) returns only cafes with no borough", () => {
    expect(matching(dataset, { borough: "(none)" })).toEqual([3]);
  });

  it("category=coffee returns only coffee, not a category that starts with it", () => {
    expect(matching(dataset, { category: "coffee" })).toEqual([1, 3, 5, 6]);
    expect(matching(dataset, { category: "coffee_roaster" })).toEqual([7]);
  });

  it("category=(none) returns only cafes with no category", () => {
    expect(matching(dataset, { category: "(none)" })).toEqual([4]);
  });

  it("work_friendly=yes returns only true, never null or false", () => {
    expect(matching(dataset, { work_friendly: "yes" })).toEqual([1, 4, 6]);
  });

  it("work_friendly=unset returns the cafes with no value, and none marked true", () => {
    const ids = matching(dataset, { work_friendly: "unset" });
    expect(ids).toEqual(expect.arrayContaining([2, 3, 5, 7]));
    expect(ids.filter((id) => [1, 4, 6].includes(id))).toEqual([]);
  });

  it("match_exclude=none returns only cafes with no exclusion", () => {
    expect(matching(dataset, { match_exclude: "none" })).toEqual([
      1, 3, 5, 6, 7, 8,
    ]);
  });

  it("match_exclude=generic_name and not_a_cafe each return only that value", () => {
    expect(matching(dataset, { match_exclude: "generic_name" })).toEqual([2]);
    expect(matching(dataset, { match_exclude: "not_a_cafe" })).toEqual([4]);
  });

  it("evidence=with returns only cafes with a matched live mention", () => {
    expect(matching(dataset, { evidence: "with" })).toEqual([1, 3, 6]);
  });

  it("evidence=without returns the rest", () => {
    expect(matching(dataset, { evidence: "without" })).toEqual([2, 4, 5, 7, 8]);
  });

  it("filters combine with AND", () => {
    expect(
      matching(dataset, { borough: "Brooklyn", category: "coffee" }),
    ).toEqual([1, 6]);
    expect(
      matching(dataset, {
        borough: "Brooklyn",
        category: "coffee",
        work_friendly: "yes",
        match_exclude: "none",
        evidence: "with",
      }),
    ).toEqual([1, 6]);
    expect(
      matching(dataset, {
        borough: "Brooklyn",
        category: "coffee",
        work_friendly: "yes",
        match_exclude: "none",
        evidence: "with",
        q: "fox",
      }),
    ).toEqual([6]);
    expect(
      matching(dataset, { work_friendly: "yes", evidence: "without" }),
    ).toEqual([4]);
  });

  it("filters that contradict each other return nothing, without throwing", () => {
    const cases: SearchParams[] = [
      { borough: "Brooklyn", q: "delta" },
      { match_exclude: "generic_name", work_friendly: "yes" },
      { borough: "(none)", category: "(none)" },
      { evidence: "with", match_exclude: "not_a_cafe" },
    ];
    for (const params of cases) {
      const result = run(dataset, params);
      expect(result.rows, JSON.stringify(params)).toEqual([]);
      expect(result.total, JSON.stringify(params)).toBe(0);
      expect([0, 1]).toContain(result.pageCount);
    }
  });

  it("a filter keeps the sort: mentions descending then name", () => {
    expect(idsOf(run(dataset, { category: "coffee" }).rows)).toEqual([
      1, 3, 6, 5,
    ]);
  });

  it("total counts every match, not just the rows on the page", () => {
    const big = makeDataset({ cafeCount: 1000 });
    const brooklyn = big.cafes.filter((cafe) => cafe.borough === "Brooklyn");
    expect(brooklyn.length).toBeGreaterThan(PAGE_SIZE);
    const result = run(big, { borough: "Brooklyn" });
    expect(result.total).toBe(brooklyn.length);
    expect(result.rows).toHaveLength(PAGE_SIZE);
    expect(result.pageCount).toBe(Math.ceil(brooklyn.length / PAGE_SIZE));
    for (const row of result.rows) {
      expect(cafeOf(row).borough).toBe("Brooklyn");
    }
  });

  it("sweep: every combination of filters over the fixture and the real rows returns exactly the cafes that satisfy all of them", () => {
    const real = realDataset();
    const counts = mentionCounts(real);
    const boroughs = [
      ...new Set(real.cafes.map((cafe) => cafe.borough ?? "(none)")),
    ];
    const categories = [
      ...new Set(real.cafes.map((cafe) => cafe.category ?? "(none)")),
    ];
    expect(boroughs).toContain("(none)");
    expect(categories).toContain("(none)");

    const tests: Record<string, (cafe: Cafe, value: string) => boolean> = {
      borough: (cafe, value) => (cafe.borough ?? "(none)") === value,
      category: (cafe, value) => (cafe.category ?? "(none)") === value,
      work_friendly: (cafe, value) =>
        value === "yes"
          ? cafe.work_friendly === true
          : cafe.work_friendly === null,
      match_exclude: (cafe, value) => (cafe.match_exclude ?? "none") === value,
      evidence: (cafe, value) =>
        (counts.get(cafe.id) ?? 0) > 0 === (value === "with"),
    };
    const options: Record<string, (string | undefined)[]> = {
      borough: [undefined, ...boroughs],
      category: [undefined, ...categories],
      work_friendly: [undefined, "yes", "unset"],
      match_exclude: [undefined, "none", "generic_name", "not_a_cafe"],
      evidence: [undefined, "with", "without"],
    };

    let combos: SearchParams[] = [{}];
    for (const [key, values] of Object.entries(options)) {
      combos = combos.flatMap((combo) =>
        values.map((value) =>
          value === undefined ? combo : { ...combo, [key]: value },
        ),
      );
    }
    expect(combos.length).toBeGreaterThan(500);

    const wrong: string[] = [];
    for (const params of combos) {
      const expected = real.cafes
        .filter((cafe) =>
          Object.entries(params).every(([key, value]) =>
            tests[key]?.(cafe, value as string),
          ),
        )
        .map((cafe) => cafe.id);
      const result = run(real, params);
      const got = allIds(real, params);
      if (
        result.total !== expected.length ||
        got.length !== expected.length ||
        sortedNumbers(got).join() !== sortedNumbers(expected).join()
      ) {
        wrong.push(
          `${JSON.stringify(params)}: expected ${expected.length}, total ${result.total}, rows ${got.length}`,
        );
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("criterion 3: q is a case-insensitive substring of name or address", () => {
  const real = realDataset();

  it('q=parad matches "CAFFE PARADISO" and "Cafe Paradiso"', () => {
    const names = run(real, { q: "parad" }).rows.map((row) => cafeOf(row).name);
    expect(names).toContain("CAFFE PARADISO");
    expect(names).toContain("Cafe Paradiso");
  });

  it("q=parad matches exactly the real rows that contain it", () => {
    expect(matching(real, { q: "parad" })).toEqual([...PARAD_IDS]);
    expect(run(real, { q: "parad" }).total).toBe(PARAD_IDS.length);
  });

  it.each(["PARAD", "Parad", "pArAd"])("q=%s matches the same rows", (q) => {
    expect(matching(real, { q })).toEqual([...PARAD_IDS]);
  });

  it("a longer q narrows, and a q longer than any name matches nothing", () => {
    expect(matching(real, { q: "paradiso" })).toEqual([400, 3625]);
    expect(matching(real, { q: "caffe paradiso" })).toEqual([400]);
    expect(matching(real, { q: "paradisos" })).toEqual([]);
  });

  it("matches the address as well as the name", () => {
    expect(matching(real, { q: "elizabeth" })).toEqual([400]);
    expect(matching(real, { q: "HUDSON YARDS" })).toEqual([2597]);
    const dataset = makeDataset({
      cafes: [
        cafeRow({ id: 1, name: "ZED", address: "12 PARADE PLACE" }),
        cafeRow({ id: 2, name: "PARADOX", address: "9 OTHER ROAD" }),
        cafeRow({ id: 3, name: "NEITHER", address: "1 MAIN STREET" }),
      ],
      mentions: [],
    });
    expect(matching(dataset, { q: "parad" })).toEqual([1, 2]);
  });

  it("copes with a cafe that has no address", () => {
    expect(matching(real, { q: "sorrento" })).toEqual([2243]);
    expect(() => run(real, { q: "null" })).not.toThrow();
    expect(matching(real, { q: "null" })).toEqual([]);
  });

  it("treats an empty or whitespace-only q as no search", () => {
    const everything = matching(real, {});
    for (const q of ["", " ", "   ", "\t", "\n "]) {
      expect(matching(real, { q }), JSON.stringify(q)).toEqual(everything);
    }
  });

  it("ignores whitespace around q", () => {
    expect(matching(real, { q: "  parad  " })).toEqual([...PARAD_IDS]);
  });

  it("matches a space inside q literally", () => {
    expect(matching(real, { q: "paradis to" })).toEqual([3397]);
  });

  it("matches accented names in either case", () => {
    expect(matching(real, { q: "café brume" })).toEqual([2273]);
    expect(matching(real, { q: "CAFÉ BRUME" })).toEqual([2273]);
    expect(matching(real, { q: "avion café" })).toEqual([1116]);
    expect(matching(real, { q: "bamcafé" })).toEqual([2217]);
  });

  it("matches punctuation literally: apostrophes, ampersands, brackets, hashes", () => {
    expect(matching(real, { q: "dunkin'" })).toEqual([2222, 2223, 2237]);
    expect(matching(real, { q: "dawn’s" })).toEqual([593]);
    expect(matching(real, { q: "cha &" })).toEqual([433]);
    expect(matching(real, { q: "(fordham" })).toEqual([1707]);
    expect(matching(real, { q: "#7358" })).toEqual([1830]);
    expect(matching(real, { q: "barnes & noble" })).toEqual([138, 4497]);
  });

  it("does not read q as a pattern", () => {
    for (const q of [
      ".*",
      "^",
      "$",
      "[a-z]",
      "(",
      ")",
      "\\",
      "a|b",
      "%",
      "_",
      "*",
      "?",
      "+",
    ]) {
      expect(() => run(real, { q }), q).not.toThrow();
    }
    expect(matching(real, { q: ".*" })).toEqual([]);
    expect(matching(real, { q: "[a-z]" })).toEqual([]);
    expect(matching(real, { q: "caf." })).toEqual([]);
    expect(matching(real, { q: "%" })).toEqual([]);
  });

  it("finds a two-letter name, along with everything else that holds those letters", () => {
    const ids = matching(real, { q: "na" });
    expect(ids).toContain(3934);
    const expected = real.cafes
      .filter((cafe) =>
        `${cafe.name}\n${cafe.address ?? ""}`.toLowerCase().includes("na"),
      )
      .map((cafe) => cafe.id);
    expect(ids).toEqual(sortedNumbers(expected));
  });

  it("does not throw on emoji, zero-width characters, combining marks or a very long q", () => {
    const hostile = [
      "☕",
      "👩\u200d💻",
      "cafe\u200b",
      "\u200b",
      "cafe\u0301",
      "\u0000",
      "<script>alert(1)</script>",
      "x".repeat(20000),
    ];
    for (const q of hostile) {
      expect(
        () => run(real, { q }),
        JSON.stringify(q.slice(0, 20)),
      ).not.toThrow();
    }
    expect(matching(real, { q: "☕" })).toEqual([]);
    expect(matching(real, { q: "x".repeat(20000) })).toEqual([]);
  });

  it("finds an emoji that is in a name", () => {
    const dataset = makeDataset({
      cafes: [
        cafeRow({ id: 1, name: "Cat Cafe 🐈" }),
        cafeRow({ id: 2, name: "Dog Cafe" }),
      ],
      mentions: [],
    });
    expect(matching(dataset, { q: "🐈" })).toEqual([1]);
  });

  it("combines with the other filters", () => {
    expect(matching(real, { q: "parad", category: "coffee" })).toEqual([400]);
    expect(matching(real, { q: "parad", category: "(none)" })).toEqual([
      2597, 3397, 3625,
    ]);
    expect(matching(real, { q: "parad", borough: "Brooklyn" })).toEqual([]);
  });

  it("sweep: for many search words, the rows are exactly the cafes whose name or address holds the word", () => {
    const words = new Set<string>();
    for (const cafe of real.cafes) {
      for (const word of `${cafe.name} ${cafe.address ?? ""}`.split(/\s+/)) {
        if (word.length >= 2) words.add(word.toLowerCase());
      }
    }
    expect(words.size).toBeGreaterThan(100);
    const wrong: string[] = [];
    for (const word of words) {
      const expected = real.cafes
        .filter(
          (cafe) =>
            cafe.name.toLowerCase().includes(word) ||
            (cafe.address ?? "").toLowerCase().includes(word),
        )
        .map((cafe) => cafe.id);
      const got = matching(real, { q: word.toUpperCase() });
      if (got.join() !== sortedNumbers(expected).join()) {
        wrong.push(`${word}: expected ${expected.length}, got ${got.length}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("criterion 4: paging", () => {
  const big = makeDataset({ cafeCount: 5000 });

  it("page 1 of 5,000 cafes has 50 rows and pageCount is 100", () => {
    const result = run(big);
    expect(result.total).toBe(5000);
    expect(result.rows).toHaveLength(50);
    expect(result.page).toBe(1);
    expect(result.pageCount).toBe(100);
  });

  it("page=100 returns the last 50", () => {
    const last = run(big, { page: "100" });
    expect(last.page).toBe(100);
    expect(last.rows).toHaveLength(50);
    const everything = allIds(big);
    expect(idsOf(last.rows)).toEqual(everything.slice(-50));
  });

  it("the pages hold every cafe exactly once", () => {
    const everything = allIds(big);
    expect(everything).toHaveLength(5000);
    expect(new Set(everything).size).toBe(5000);
  });

  it("page 2 starts where page 1 stopped", () => {
    const first = idsOf(run(big, { page: "1" }).rows);
    const second = idsOf(run(big, { page: "2" }).rows);
    expect(second).toHaveLength(50);
    expect(second.filter((id) => first.includes(id))).toEqual([]);
    expect(parseCafeQuery({ page: "2" }).page).toBe(2);
    expect(parseCafeQuery({}).page).toBe(1);
  });

  it.each([
    "999",
    "abc",
    "101",
    "0",
    "-1",
    "-100",
    "1.5",
    "2.9",
    "",
    " ",
    "NaN",
    "Infinity",
    "-Infinity",
    "1e3",
    "0x10",
    "９",
    "1; drop table cafes",
    "99999999999999999999999",
    "null",
    "undefined",
    "true",
  ])("page=%j falls back to a valid page without throwing", (page) => {
    const result = run(big, { page });
    expect(Number.isInteger(result.page)).toBe(true);
    expect(result.page).toBeGreaterThanOrEqual(1);
    expect(result.page).toBeLessThanOrEqual(100);
    expect(result.pageCount).toBe(100);
    expect(result.total).toBe(5000);
    expect(result.rows).toHaveLength(50);
    // `page` in the result names the page that was really returned.
    expect(idsOf(result.rows)).toEqual(
      idsOf(run(big, { page: String(result.page) }).rows),
    );
  });

  it("a repeated page parameter does not throw", () => {
    const result = run(big, { page: ["2", "3"] });
    expect([2, 3, 1]).toContain(result.page);
    expect(result.rows).toHaveLength(50);
  });

  it.each([
    [1, 1, 1],
    [49, 1, 49],
    [50, 1, 50],
    [51, 2, 1],
    [100, 2, 50],
    [101, 3, 1],
  ])(
    "%i cafes make %i page(s), the last holding %i",
    (cafeCount, pageCount, lastRows) => {
      const dataset = makeDataset({ cafeCount });
      const first = run(dataset);
      expect(first.total).toBe(cafeCount);
      expect(first.pageCount).toBe(pageCount);
      expect(first.rows).toHaveLength(Math.min(cafeCount, PAGE_SIZE));
      const last = run(dataset, { page: String(pageCount) });
      expect(last.page).toBe(pageCount);
      expect(last.rows).toHaveLength(lastRows);
      const beyond = run(dataset, { page: String(pageCount + 1) });
      expect(beyond.page).toBeLessThanOrEqual(pageCount);
      expect(beyond.rows.length).toBeGreaterThan(0);
    },
  );

  it("a page past the end of a filtered result falls back to a page of that result", () => {
    const brooklyn = big.cafes.filter((cafe) => cafe.borough === "Brooklyn");
    const pages = Math.ceil(brooklyn.length / PAGE_SIZE);
    const result = run(big, { borough: "Brooklyn", page: String(pages + 5) });
    expect(result.pageCount).toBe(pages);
    expect(result.page).toBeLessThanOrEqual(pages);
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(cafeOf(row).borough).toBe("Brooklyn");
    }
  });

  it("no match on any page: empty rows, total 0, no throw", () => {
    for (const page of [undefined, "1", "7", "abc"]) {
      const result = run(big, { q: "no such cafe anywhere", page });
      expect(result.rows).toEqual([]);
      expect(result.total).toBe(0);
      expect([0, 1]).toContain(result.pageCount);
    }
  });

  it("cafes that share a name and a mention count are still paged without repeats or gaps", () => {
    const cafes = Array.from({ length: 173 }, (_, index) =>
      cafeRow({ id: index + 1, name: "Dunkin'", address: `${index} 3rd Ave` }),
    );
    const dataset = makeDataset({ cafes, mentions: [] });
    for (const sort of ["mentions", "name"]) {
      const ids = allIds(dataset, { sort });
      expect(ids).toHaveLength(173);
      expect(new Set(ids).size).toBe(173);
      expect(allIds(dataset, { sort })).toEqual(ids);
    }
  });
});

describe("criterion 7 (parsing half): a URL always parses to the same query", () => {
  const dataset = realDataset();

  it("reads every field from the query string", () => {
    const params: SearchParams = {
      q: "cafe",
      borough: "Manhattan",
      category: "(none)",
      work_friendly: "unset",
      match_exclude: "none",
      evidence: "without",
      sort: "name",
      page: "1",
    };
    const expected = dataset.cafes
      .filter(
        (cafe) =>
          (cafe.name.toLowerCase().includes("cafe") ||
            (cafe.address ?? "").toLowerCase().includes("cafe")) &&
          cafe.borough === "Manhattan" &&
          cafe.category === null &&
          cafe.work_friendly === null &&
          cafe.match_exclude === null &&
          !mentionCounts(dataset).has(cafe.id),
      )
      .map((cafe) => cafe.id);
    expect(expected.length).toBeGreaterThan(1);
    expect(matching(dataset, params)).toEqual(sortedNumbers(expected));
  });

  it("parses the same whether it is given a plain object or one read back from URLSearchParams", () => {
    const params = {
      q: "café & co",
      borough: "Staten Island",
      category: "(none)",
      work_friendly: "yes",
      match_exclude: "not_a_cafe",
      evidence: "with",
      sort: "name",
      page: "3",
    };
    const search = new URLSearchParams(params).toString();
    const readBack = Object.fromEntries(new URLSearchParams(search));
    expect(parseCafeQuery(readBack)).toEqual(parseCafeQuery(params));
  });

  it("does not change the object it is given", () => {
    const params = deepFreeze({ q: " Parad ", page: "abc", extra: ["a", "b"] });
    expect(() => parseCafeQuery(params)).not.toThrow();
  });
});

describe("criterion 8: unknown parameters and values are ignored", () => {
  const dataset = smallDataset();
  const everything = idsOf(run(dataset).rows);

  it("ignores parameters it does not know", () => {
    const params: SearchParams = {
      foo: "bar",
      utm_source: "newsletter",
      conflict: "yes",
      Borough: "Brooklyn",
      "": "x",
      "borough ": "Brooklyn",
    };
    const result = run(dataset, params);
    expect(idsOf(result.rows)).toEqual(everything);
    expect(result.total).toBe(SMALL_CAFES.length);
  });

  it.each([
    ["work_friendly", "maybe"],
    ["work_friendly", "no"],
    ["work_friendly", "true"],
    ["work_friendly", "(none)"],
    ["match_exclude", "bogus"],
    ["match_exclude", "generic"],
    ["match_exclude", "generic_name_"],
    ["match_exclude", "(none)"],
    ["evidence", "sometimes"],
    ["evidence", "withou"],
    ["sort", "sideways"],
    ["sort", "name desc"],
    ["sort", "mentions,name"],
  ])("ignores the unknown value %s=%s", (key, value) => {
    const result = run(dataset, { [key]: value });
    expect(idsOf(result.rows)).toEqual(everything);
    expect(result.total).toBe(SMALL_CAFES.length);
  });

  it("keeps the known filters when an unknown one sits beside them", () => {
    expect(
      matching(dataset, {
        borough: "Brooklyn",
        work_friendly: "maybe",
        evidence: "sometimes",
        foo: "bar",
      }),
    ).toEqual([1, 2, 6]);
  });

  it.each([
    ["borough", "Atlantis"],
    ["borough", "brooklyn"],
    ["borough", "__proto__"],
    ["borough", "constructor"],
    ["category", "toString"],
    ["category", "hasOwnProperty"],
    ["category", "COFFEE"],
    ["work_friendly", "YES"],
    ["match_exclude", "NONE"],
    ["evidence", "WITH"],
    ["sort", "NAME"],
    ["q", "__proto__"],
  ])(
    "does not throw on %s=%s, and returns either nothing or cafes",
    (key, value) => {
      const result = run(dataset, { [key]: value });
      expect(result.total).toBe(result.rows.length);
      expect(result.total).toBeLessThanOrEqual(SMALL_CAFES.length);
      expect(result.page).toBeGreaterThanOrEqual(1);
    },
  );

  it("does not throw when a parameter is repeated", () => {
    const repeated: SearchParams[] = [
      { borough: ["Brooklyn", "Queens"] },
      { category: ["coffee", "tea"], sort: ["name", "mentions"] },
      { q: ["alpha", "bravo"], page: ["1", "2"] },
      { work_friendly: ["yes", "unset"], evidence: [], match_exclude: [""] },
    ];
    for (const params of repeated) {
      expect(() => run(dataset, params), JSON.stringify(params)).not.toThrow();
      const result = run(dataset, params);
      expect(result.total).toBeLessThanOrEqual(SMALL_CAFES.length);
    }
  });

  it("does not throw on inherited keys or a null-prototype object", () => {
    const inherited = Object.create({ borough: "Brooklyn" }) as SearchParams;
    expect(() => run(dataset, inherited)).not.toThrow();
    const bare = Object.assign(Object.create(null) as SearchParams, {
      borough: "Brooklyn",
    });
    expect(matching(dataset, bare)).toEqual([1, 2, 6]);
  });

  it("copes with a dataset that has no mentions, and one with no cafes", () => {
    const noMentions = makeDataset({ cafes: SMALL_CAFES, mentions: [] });
    expect(matching(noMentions, { evidence: "with" })).toEqual([]);
    expect(matching(noMentions, { evidence: "without" })).toHaveLength(8);
    const empty = makeDataset({ cafeCount: 0 });
    const result = run(empty, { borough: "Brooklyn", page: "3" });
    expect(result.rows).toEqual([]);
    expect(result.total).toBe(0);
  });
});
