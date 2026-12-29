// @vitest-environment node
//
// Task 281: which cafes a search gives, in what order, and what is said about
// each wish, acceptance criteria 1 to 10.
//
// Surface assumed (spec): `web/src/lib/search/search.ts` exports
// `searchCafes(data, q, page)`, which returns `{ parsed, textUsed, results,
// total, page, pageCount }`; a result is `{ cafe, tier, verdicts, score }` and
// `verdicts` has the keys quiet, outlets, wifi, laptop and seating, each
// `{ verdict, varies, value }`. The module is loaded in `beforeAll`, so each
// test fails by itself when it is missing.
//
// Left open on purpose, because the spec does not decide it:
// - `value` when readings of ONE class differ ("many" and "some"): null or
//   either, but it may not depend on the order of the rows;
// - `textUsed` for a search with no name words;
// - a page that is no whole number (`readHomeParams` never gives one);
// - how names compare that hold more than letters, digits and single spaces
//   (only that the order is always the same);
// - values that differ from the table in case or spaces (none are live).
//
// Real data (read-only selects, 2026-12-28): `cafes` and `cafe_mentions`, see
// tests/helpers/search-cafes.ts; plus the committed fixture, of which no row
// is named here.
//
// Amended by task 332: `page=N` gives the first N x 20 results, not the Nth
// slice, and at most 10 pages. `pageCount` past that limit is left open.
//
// Writes: none (pure function), so "same load twice" becomes "same input, same
// output" and "half-written" does not apply.
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchCafe,
  type SearchMention,
} from "../../../tests/helpers/search-cafes";
import type { PublicDataset } from "../public/data";
import { parseSearch } from "./parse";
import { cafeInPlaces } from "./places";

const SEARCH_FILE = webPath("src", "lib", "search", "search.ts");
const PAGE_SIZE = 20;

type WishKey = "quiet" | "outlets" | "wifi" | "laptop" | "seating";
type VerdictName = "yes" | "partly" | "no" | "unknown";

interface Verdict {
  verdict: VerdictName;
  varies: boolean;
  value: unknown;
}

interface Result {
  cafe: SearchCafe;
  tier: number;
  verdicts: Record<WishKey, Verdict>;
  score: number;
}

interface SearchResults {
  parsed: unknown;
  textUsed: boolean;
  results: Result[];
  total: number;
  page: number;
  pageCount: number;
}

type SearchCafes = (
  data: PublicDataset,
  q: string,
  page: number,
) => SearchResults;

let searchCafes: SearchCafes;

beforeAll(async () => {
  const loaded: Record<string, unknown> = existsSync(SEARCH_FILE)
    ? ((await import(/* @vite-ignore */ SEARCH_FILE)) as Record<
        string,
        unknown
      >)
    : {};
  searchCafes = (...args) => {
    if (typeof loaded.searchCafes !== "function") {
      throw new Error(
        "Expected web/src/lib/search/search.ts to export searchCafes",
      );
    }
    return (loaded.searchCafes as SearchCafes)(...args);
  };
});

// ----------------------------------------------------------------- the spec

const WISHES: readonly WishKey[] = [
  "quiet",
  "outlets",
  "wifi",
  "laptop",
  "seating",
];

/** [wish, attribute, value, class]: the verdict table. */
const TABLE: ReadonlyArray<
  [WishKey, string, string | boolean, Exclude<VerdictName, "unknown">]
> = [
  ["quiet", "noise", "quiet", "yes"],
  ["quiet", "noise", "moderate", "partly"],
  ["quiet", "noise", "loud", "no"],
  ["outlets", "outlets", "many", "yes"],
  ["outlets", "outlets", "some", "yes"],
  ["outlets", "outlets", "few", "partly"],
  ["outlets", "outlets", "none", "no"],
  ["wifi", "wifi", "available", "yes"],
  ["wifi", "wifi", "good", "yes"],
  ["wifi", "wifi", "weekdays_only", "partly"],
  ["wifi", "wifi", "unreliable", "partly"],
  ["wifi", "wifi", "none", "no"],
  ["laptop", "laptop_friendly", "yes", "yes"],
  ["laptop", "laptop_friendly", true, "yes"],
  ["laptop", "laptop_friendly", "limited", "partly"],
  ["laptop", "laptop_friendly", "no", "no"],
  ["laptop", "laptop_friendly", false, "no"],
  ["laptop", "laptop_policy", "allowed", "yes"],
  ["laptop", "laptop_policy", "weekends_no_laptops", "partly"],
  ["laptop", "laptop_policy", "time_limit", "partly"],
  ["laptop", "laptop_policy", "no_laptops", "no"],
  ["seating", "seating", "ample", "yes"],
  ["seating", "seating", "limited", "partly"],
  ["seating", "seating", "very_limited", "no"],
];

const POINTS: Record<VerdictName, number> = {
  yes: 2,
  partly: 1,
  unknown: 0,
  no: -1,
};

const UNKNOWN: Verdict = { verdict: "unknown", varies: false, value: null };

/** The verdict of the spec, worked out here from the table. */
function expectedVerdict(
  cafe: SearchCafe,
  confirmed: readonly SearchMention[],
  wish: WishKey,
): Pick<Verdict, "verdict" | "varies"> {
  const classes = new Set(
    TABLE.filter(
      ([key, attribute, value]) =>
        key === wish &&
        confirmed.some(({ attributes }) =>
          Object.entries(attributes).some(
            ([name, entry]) => name === attribute && entry.value === value,
          ),
        ),
    ).map(([, , , verdict]) => verdict),
  );
  if (classes.size > 1) return { verdict: "partly", varies: true };
  const [only] = classes;
  if (only) return { verdict: only, varies: false };
  if (wish === "laptop" && cafe.work_friendly !== null) {
    return { verdict: cafe.work_friendly ? "yes" : "no", varies: false };
  }
  return { verdict: "unknown", varies: false };
}

// ----------------------------------------------------------------- helpers

const ids = (results: readonly Result[]): number[] =>
  results.map(({ cafe }) => cafe.id);

const sorted = (numbers: readonly number[]): number[] =>
  [...numbers].sort((a, b) => a - b);

/** Every result. The last page lists them all, up to 200 (task 332). */
function everything(data: PublicDataset, q: string): Result[] {
  const { results, total } = searchCafes(data, q, 10);
  expect(total, "too many for one list").toBeLessThanOrEqual(200);
  return results;
}

const found = (data: PublicDataset, q: string): number[] =>
  ids(everything(data, q));

/** The one result for a cafe with these mentions. */
function only(cafe: Partial<SearchCafe>, mentions: SearchMention[]): Result {
  const { results } = searchCafes(
    dataset([searchCafe({ id: 1, ...cafe })], mentions),
    "",
    1,
  );
  expect(results).toHaveLength(1);
  return results[0]!;
}

/** A repeatable shuffle (mulberry32). */
function shuffled<T>(list: readonly T[], seed: number): T[] {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const shuffledData = (data: PublicDataset, seed: number): PublicDataset => ({
  ...data,
  cafes: shuffled(data.cafes, seed),
  mentions: shuffled(data.mentions, seed + 1),
});

const publicFixture = (): PublicDataset => {
  const data = loadFixture();
  return {
    ...data,
    mentions: data.mentions.filter((mention) => mention.cafe_id !== null),
  };
};

const GREENPOINT = { latitude: 40.7304, longitude: -73.9515 };
const HARLEM = {
  borough: "Manhattan",
  latitude: 40.8116,
  longitude: -73.9465,
};

// ------------------------------------------------------------- criterion 1

describe("criterion 1: quiet cafe with outlets in Williamsburg", () => {
  const Q = "quiet cafe with outlets in Williamsburg";

  const rows = (noise: string | null): PublicDataset =>
    dataset(
      [
        searchCafe({ id: 1, name: "A NEITHER" }),
        searchCafe({ id: 2, name: "B OUTLETS" }),
        searchCafe({ id: 3, name: "C LOUD, NO OUTLETS" }),
        searchCafe({ id: 4, name: "D UNCONFIRMED" }),
        searchCafe({ id: 5, name: "E NO MENTION" }),
        searchCafe({ id: 6, name: "F GREENPOINT", ...GREENPOINT }),
        searchCafe({ id: 7, name: "G HARLEM", ...HARLEM }),
        searchCafe({ id: 8, name: "H EXCLUDED", match_exclude: "not_a_cafe" }),
        searchCafe({ id: 9, name: "I WRONG BOROUGH", borough: "Queens" }),
        // The circle is 1,300 m wide: about 1,220 m and 1,390 m north.
        searchCafe({ id: 10, name: "J INSIDE", latitude: 40.7191 }),
        searchCafe({ id: 11, name: "K OUTSIDE", latitude: 40.7206 }),
      ],
      [
        searchMention(1),
        searchMention(2, {
          outlets: "many",
          ...(noise === null ? {} : { noise }),
        }),
        searchMention(3, { noise: "loud", outlets: "none" }),
        searchMention(4, { noise: "quiet", outlets: "many" }, true),
        ...[6, 7, 8, 9, 11].map((id) =>
          searchMention(id, { noise: "quiet", outlets: "many" }),
        ),
      ],
    );

  it("gives every eligible cafe there, none outside, also when none is quiet", () => {
    const out = searchCafes(rows(null), Q, 1);
    expect(ids(out.results)).toEqual([2, 1, 3, 4, 5, 10]);
    expect(out.total).toBe(6);
    expect(out.parsed).toEqual(parseSearch(Q));
  });

  it("gives the same cafes when one is quiet", () => {
    expect(found(rows("quiet"), Q)).toEqual([2, 1, 3, 4, 5, 10]);
  });

  it("puts outlets without a noise reading above neither, quiet being unknown", () => {
    const { results } = searchCafes(rows(null), Q, 1);
    expect(results[0]).toMatchObject({
      cafe: { id: 2 },
      tier: 1,
      score: 2,
      verdicts: {
        quiet: UNKNOWN,
        outlets: { verdict: "yes", varies: false, value: "many" },
      },
    });
    expect(results[1]).toMatchObject({ cafe: { id: 1 }, score: 0 });
    expect(results[2]).toMatchObject({ cafe: { id: 3 }, score: -2 });
  });

  it("a result is the cafe's row, its tier, five verdicts and the score", () => {
    const data = rows(null);
    for (const result of searchCafes(data, Q, 1).results) {
      expect(Object.keys(result).sort()).toEqual([
        "cafe",
        "score",
        "tier",
        "verdicts",
      ]);
      expect(Object.keys(result.verdicts).sort()).toEqual([...WISHES].sort());
      expect(result.cafe).toEqual(
        data.cafes.find(({ id }) => id === result.cafe.id),
      );
    }
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: evidence first", () => {
  const good = {
    noise: "quiet",
    outlets: "many",
    wifi: "good",
    laptop_friendly: "yes",
    seating: "ample",
  };
  const bad = {
    noise: "loud",
    outlets: "none",
    wifi: "none",
    laptop_friendly: "no",
    seating: "very_limited",
  };
  const data = dataset(
    [
      searchCafe({ id: 1, name: "A NOTHING" }),
      searchCafe({ id: 2, name: "B NOT FOR WORK", work_friendly: false }),
      searchCafe({ id: 3, name: "C UNCONFIRMED" }),
      searchCafe({ id: 4, name: "D UNCONFIRMED", work_friendly: false }),
      searchCafe({ id: 5, name: "X ALL NO" }),
      searchCafe({ id: 6, name: "Y WORK FRIENDLY", work_friendly: true }),
      searchCafe({ id: 7, name: "Z BOTH KINDS" }),
      searchCafe({ id: 8, name: "ZZ WORK, UNCONFIRMED", work_friendly: true }),
    ],
    [
      searchMention(3, good, true),
      searchMention(3, good, true),
      searchMention(4, good, true),
      searchMention(5, bad),
      searchMention(7, good, true),
      searchMention(7),
      searchMention(8, good, true),
    ],
  );

  it("tier 1 is a confirmed mention or work_friendly true, tier 2 only unconfirmed mentions", () => {
    const tiers = Object.fromEntries(
      everything(data, "").map(({ cafe, tier }) => [cafe.id, tier]),
    );
    expect(tiers).toEqual({ 1: 3, 2: 3, 3: 2, 4: 2, 5: 1, 6: 1, 7: 1, 8: 1 });
  });

  it.each([
    "",
    "quiet",
    "laptop",
    "quiet outlets wifi laptop seating",
    "quiet outlets wifi laptop seating in Williamsburg",
  ])("tier 1, then 2, then 3 for %j", (q) => {
    const all = everything(data, q);
    expect(all.map(({ tier }) => tier)).toEqual([1, 1, 1, 1, 2, 2, 3, 3]);
  });

  it("a tier 1 cafe whose wishes are all no stays above tier 2", () => {
    const all = everything(data, "quiet outlets wifi laptop seating");
    expect(ids(all)).toEqual([6, 8, 7, 5, 3, 4, 1, 2]);
    expect(all[3]!.score).toBe(-5);
    expect(all[4]!.score).toBe(0);
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: the order within a tier", () => {
  // Each cafe loses to the one above it on one key, and would win on the next.
  const cafes: SearchCafe[] = [
    searchCafe({ id: 90, name: "Zz Score Four" }),
    searchCafe({ id: 80, name: "Zy Score Three" }),
    searchCafe({ id: 70, name: "Zx Work", work_friendly: true }),
    searchCafe({ id: 60, name: "Zw Four Yes" }),
    searchCafe({ id: 50, name: "Zv Three Mentions" }),
    searchCafe({ id: 40, name: "Abel" }),
    // work_friendly false is no worse than null.
    searchCafe({ id: 39, name: "bean", work_friendly: false }),
    searchCafe({ id: 38, name: "Cup" }),
    searchCafe({ id: 9, name: "DEVOCION" }),
    searchCafe({ id: 10, name: "Devoción" }),
    searchCafe({ id: 100, name: "devocio\u0301n" }),
    searchCafe({ id: 37, name: "Éclair" }),
    searchCafe({ id: 36, name: "Fable" }),
    searchCafe({ id: 5, name: "Ab Score One" }),
    searchCafe({ id: 4, name: "Aa Score Zero" }),
    searchCafe({ id: 3, name: "A Score Minus", work_friendly: true }),
  ];
  const two = (id: number) => [
    searchMention(id, { noise: "quiet" }),
    searchMention(id),
  ];
  const mentions = [
    searchMention(90, { noise: "quiet", wifi: "good" }),
    searchMention(80, { noise: "quiet", wifi: "unreliable" }),
    searchMention(70, { noise: "quiet" }),
    searchMention(60, {
      noise: "quiet",
      outlets: "some",
      seating: "ample",
      laptop_friendly: "yes",
    }),
    ...two(50),
    searchMention(50),
    // Unconfirmed mentions do not count.
    ...[36, 36, 36].map((id) => searchMention(id, {}, true)),
    ...[40, 39, 38, 9, 10, 100, 37, 36].flatMap(two),
    searchMention(5, { noise: "moderate" }),
    ...[5, 5, 5].map((id) => searchMention(id, { outlets: "many" })),
    ...[4, 4, 4, 4].map((id) => searchMention(id, { outlets: "many" })),
    ...[3, 3, 3, 3].map((id) => searchMention(id, { noise: "loud" })),
  ];
  const data = dataset(cafes, mentions);
  const Q = "quiet wifi";

  it("score, work_friendly, yes count, confirmed mentions, name, id", () => {
    const all = everything(data, Q);
    expect(ids(all)).toEqual(cafes.map(({ id }) => id));
    expect(all.map(({ score }) => score)).toEqual([
      4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 0, -1,
    ]);
  });

  it("only the wishes asked for count in the score", () => {
    const scores = Object.fromEntries(
      everything(data, "wifi").map(({ cafe, score }) => [cafe.id, score]),
    );
    expect(scores).toMatchObject({ 90: 2, 80: 1, 70: 0, 3: 0 });
    expect(everything(data, "").every(({ score }) => score === 0)).toBe(true);
  });

  it("a wish typed twice counts once", () => {
    expect(everything(data, "quiet silent quiet wifi")).toEqual(
      everything(data, Q),
    );
  });

  it.each([1, 2, 3, 4, 5])(
    "shuffled input %i gives the same output",
    (seed) => {
      const live = liveSample();
      expect(everything(shuffledData(data, seed), Q)).toEqual(
        everything(data, Q),
      );
      for (const q of ["", "outlets wifi laptop", "seating in Williamsburg"]) {
        expect(everything(shuffledData(live, seed), q)).toEqual(
          everything(live, q),
        );
      }
    },
  );
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: the verdict table", () => {
  it.each(TABLE)("%s: %s %j is %s", (wish, attribute, value, verdict) => {
    const { verdicts } = only({}, [searchMention(1, { [attribute]: value })]);
    expect(verdicts[wish]).toEqual({ verdict, varies: false, value });
    for (const other of WISHES) {
      if (other !== wish) expect(verdicts[other]).toEqual(UNKNOWN);
    }
  });

  it.each(TABLE)(
    "%s: %s %j that still needs review is unknown",
    (wish, attribute, value) => {
      const { verdicts } = only({}, [
        searchMention(1, { [attribute]: value }, true),
        searchMention(1),
      ]);
      expect(verdicts[wish]).toEqual(UNKNOWN);
    },
  );

  it.each([
    ["quiet and loud", "quiet", "noise", ["quiet", "loud"]],
    ["quiet and moderate", "quiet", "noise", ["quiet", "moderate"]],
    ["moderate and loud", "quiet", "noise", ["moderate", "loud"]],
    ["all three", "quiet", "noise", ["loud", "quiet", "moderate"]],
    ["twice yes, once no", "outlets", "outlets", ["many", "some", "none"]],
    ["wifi good and unreliable", "wifi", "wifi", ["good", "unreliable"]],
    ["ample and limited", "seating", "seating", ["ample", "limited"]],
  ] as const)(
    "readings of different classes vary: %s",
    (_title, wish, attribute, values) => {
      const { verdicts } = only(
        {},
        values.map((value) => searchMention(1, { [attribute]: value })),
      );
      expect(verdicts[wish]).toEqual({
        verdict: "partly",
        varies: true,
        value: null,
      });
    },
  );

  it.each([
    ["outlets", ["many", "some"], "yes"],
    ["wifi", ["available", "good", "good"], "yes"],
    ["wifi", ["weekdays_only", "unreliable"], "partly"],
  ] as const)(
    "readings of one class do not vary: %s %j",
    (wish, values, verdict) => {
      const { verdicts } = only(
        {},
        values.map((value) => searchMention(1, { [wish]: value })),
      );
      expect(verdicts[wish]).toMatchObject({ verdict, varies: false });
      expect([null, ...values]).toContain(verdicts[wish].value);
    },
  );

  it("the same value twice is that value", () => {
    const { verdicts } = only({}, [
      searchMention(1, { noise: "loud" }),
      searchMention(1, { noise: "loud" }),
    ]);
    expect(verdicts.quiet).toEqual({
      verdict: "no",
      varies: false,
      value: "loud",
    });
  });

  it("an unconfirmed reading does not contradict a confirmed one", () => {
    const { verdicts } = only({}, [
      searchMention(1, { noise: "quiet" }),
      searchMention(1, { noise: "loud" }, true),
    ]);
    expect(verdicts.quiet).toEqual({
      verdict: "yes",
      varies: false,
      value: "quiet",
    });
  });

  // Words of another row, names every object has, and other types.
  const UNLISTED = [
    "buzzing",
    "",
    " ",
    "unknown",
    "constructor",
    "toString",
    "__proto__",
    "hasOwnProperty",
    0,
    1,
    120,
    [],
    ["quiet"],
    ["many"],
    ["good"],
    ["ample"],
    ["yes"],
  ];

  it.each(UNLISTED)("the unlisted value %j is unknown", (value) => {
    const { verdicts } = only({}, [
      searchMention(1, {
        noise: value,
        outlets: value,
        wifi: value,
        laptop_friendly: value,
        laptop_policy: value,
        seating: value,
      }),
    ]);
    for (const wish of WISHES) expect(verdicts[wish]).toEqual(UNKNOWN);
  });

  it("a value listed for another attribute only is unknown", () => {
    const { verdicts } = only({}, [
      searchMention(1, {
        noise: "none",
        outlets: true,
        wifi: "many",
        laptop_friendly: "allowed",
        laptop_policy: "limited",
        seating: "few",
      }),
      searchMention(1, { wifi: false, seating: "none", quiet: "quiet" }),
    ]);
    for (const wish of WISHES) expect(verdicts[wish]).toEqual(UNKNOWN);
  });

  it("an unlisted value beside a listed one is ignored", () => {
    const { verdicts } = only({}, [
      searchMention(1, { noise: "buzzing" }),
      searchMention(1, { noise: "quiet" }),
    ]);
    expect(verdicts.quiet).toEqual({
      verdict: "yes",
      varies: false,
      value: "quiet",
    });
  });

  it("a mention counts for its own cafe only", () => {
    const data = dataset(
      [searchCafe({ id: 1 }), searchCafe({ id: 11 })],
      [
        searchMention(11, { noise: "quiet" }),
        searchMention(999, { noise: "loud" }),
        { ...searchMention(1, { noise: "loud" }), cafe_id: null },
      ],
    );
    const all = everything(data, "");
    expect(all.map(({ cafe, tier }) => [cafe.id, tier])).toEqual([
      [11, 1],
      [1, 3],
    ]);
    expect(all[1]!.verdicts.quiet).toEqual(UNKNOWN);
  });
});

// ------------------------------------------------------------- criterion 5

describe("criterion 5: laptop", () => {
  it.each([
    [true, "yes"],
    [false, "no"],
    [null, "unknown"],
  ] as const)(
    "work_friendly %j with no reading is %s",
    (work_friendly, verdict) => {
      const expected = { verdict, varies: false, value: null };
      expect(only({ work_friendly }, []).verdicts.laptop).toEqual(expected);
      // An unconfirmed or unlisted reading is no reading.
      for (const mention of [
        searchMention(1, { laptop_friendly: "limited" }, true),
        searchMention(1, { laptop_friendly: "sometimes" }),
        searchMention(1, { wifi: "good" }),
      ]) {
        expect(only({ work_friendly }, [mention]).verdicts.laptop).toEqual(
          expected,
        );
      }
    },
  );

  it.each([
    [true, { laptop_friendly: "no" }, "no", "no"],
    [true, { laptop_policy: "no_laptops" }, "no", "no_laptops"],
    [false, { laptop_friendly: "limited" }, "partly", "limited"],
    [false, { laptop_policy: "allowed" }, "yes", "allowed"],
  ] as const)(
    "work_friendly %j loses to a confirmed %j",
    (work_friendly, values, verdict, value) => {
      const { laptop } = only({ work_friendly }, [
        searchMention(1, values),
      ]).verdicts;
      expect(laptop).toEqual({ verdict, varies: false, value });
    },
  );

  it("friendly and policy are read together", () => {
    const laptop = (friendly: string | boolean, policy: string) =>
      only({}, [
        searchMention(1, { laptop_friendly: friendly, laptop_policy: policy }),
      ]).verdicts.laptop;
    const varies = { verdict: "partly", varies: true, value: null };
    expect(laptop("yes", "weekends_no_laptops")).toEqual(varies);
    expect(laptop(false, "allowed")).toEqual(varies);
    expect(laptop("limited", "time_limit")).toMatchObject({
      verdict: "partly",
      varies: false,
    });
    expect(laptop("no", "no_laptops")).toMatchObject({
      verdict: "no",
      varies: false,
    });
  });

  it("work_friendly says nothing about the other wishes", () => {
    const { verdicts } = only({ work_friendly: true }, []);
    for (const wish of WISHES) {
      if (wish !== "laptop") expect(verdicts[wish]).toEqual(UNKNOWN);
    }
  });
});

// ------------------------------------------------------------- criterion 6

describe("criterion 6: words of a name or address", () => {
  const live = liveSample();
  const extra = dataset(
    [
      ...live.cafes,
      searchCafe({ id: 9001, name: "BANJOE" }),
      searchCafe({ id: 9002, name: "INDEVOCION", address: null }),
      searchCafe({ id: 9003, name: "ZZZZ", ...HARLEM }),
      searchCafe({ id: 9004, name: "ZZZZ", match_exclude: "not_a_cafe" }),
    ],
    live.mentions,
  );
  const inWilliamsburg = (data: PublicDataset): number[] =>
    data.cafes
      .filter(
        (cafe) =>
          cafe.match_exclude === null &&
          cafeInPlaces(cafe, parseSearch("Williamsburg").places),
      )
      .map(({ id }) => id);

  it.each(["devocion", "Devoción", "DEVOCIO\u0301N", "devoc", "  devocion! "])(
    "%j finds the Devocion branches only",
    (q) => {
      expect(searchCafes(extra, q, 1).textUsed).toBe(true);
      expect(sorted(found(extra, q))).toEqual([608, 609, 611, 612, 2293, 2652]);
    },
  );

  it("with a place, only the branches there", () => {
    const q = "devocion williamsburg";
    expect(searchCafes(extra, q, 1).textUsed).toBe(true);
    expect(sorted(found(extra, q))).toEqual([611, 2293, 2652]);
  });

  it("with a wish, the branches are ranked, not cut", () => {
    const all = everything(extra, "devocion williamsburg with wifi");
    expect(ids(all)).toEqual([2652, 611, 2293]);
    expect(all.map(({ score }) => score)).toEqual([1, 0, 0]);
  });

  it("words nobody there has are left out, though a cafe elsewhere or an excluded one has them", () => {
    const out = searchCafes(extra, "zzzz williamsburg", 1);
    expect(out.textUsed).toBe(false);
    expect(sorted(found(extra, "zzzz williamsburg"))).toEqual(
      sorted(inWilliamsburg(extra)),
    );
    expect(found(extra, "zzzz williamsburg")).toEqual(
      found(extra, "williamsburg"),
    );
    expect(found(extra, "zzzz")).toEqual([9003]);
  });

  it("joe matches the start of a word, not the middle", () => {
    const joes = found(extra, "joe");
    expect(sorted(joes)).toEqual([282, 986, 988, 1004, 2358, 3382, 3812]);
    const banjoe = dataset([searchCafe({ name: "BANJOE" })]);
    expect(searchCafes(banjoe, "joe", 1)).toMatchObject({
      textUsed: false,
      total: 1,
    });
  });

  it("one cafe has to have every word, in any order, in name or address", () => {
    expect(sorted(found(extra, "grand devocion"))).toEqual([611, 2652]);
    expect(found(extra, "148 devocion")).toEqual([611]);
    // Each word is somewhere, but no cafe has both.
    const none = searchCafes(extra, "devocion juice", 1);
    expect(none.textUsed).toBe(false);
    expect(none.total).toBe(searchCafes(extra, "", 1).total);
  });

  it("the name does not run into the address", () => {
    const data = dataset([searchCafe({ name: "JOE", address: "1 A ST" })]);
    expect(searchCafes(data, "joe1", 1).textUsed).toBe(false);
    expect(searchCafes(data, "joe 1", 1).textUsed).toBe(true);
  });

  it.each(["null", "undefined"])(
    "a missing address is not the word %s",
    (q) => {
      const data = dataset([searchCafe({ name: "Lavazza", address: null })]);
      expect(searchCafes(data, q, 1)).toMatchObject({
        textUsed: false,
        total: 1,
      });
    },
  );

  it.each([
    ["angelique", [3386, 3626]],
    ["bartleby's", [2275]],
    ["bartlebys", [2275]],
    ["rincon naranjaleno", [4458]],
    ["in cha", [1443, 2459]],
  ])("real names: %s", (q, expected) => {
    // "in" is a filler word, so "in cha" is "cha", which also starts the
    // "CHARLES STREET" of 1443.
    expect(sorted(found(live, q))).toEqual(expected);
  });
});

// ------------------------------------------------------------- criterion 7

describe("criterion 7: excluded cafes and cafes without coordinates", () => {
  it.each(["", "coffee ave", "work cafe", "brew bar", "sips Brooklyn"])(
    "%j never shows an excluded cafe",
    (q) => {
      const all = everything(liveSample(), q);
      expect(all.length).toBeGreaterThan(0);
      expect(all.every(({ cafe }) => cafe.match_exclude === null)).toBe(true);
    },
  );

  it.each(["generic_name", "not_a_cafe", ""])(
    "match_exclude %j is not null, so it excludes",
    (match_exclude) => {
      const data = dataset(
        [searchCafe({ match_exclude, work_friendly: true })],
        [searchMention(1, { noise: "quiet" })],
      );
      expect(searchCafes(data, "", 1).total).toBe(0);
    },
  );

  it("no coordinates: in its borough, in no neighborhood", () => {
    const nowhere = { latitude: null, longitude: null };
    const data = dataset([
      searchCafe({ id: 1, name: "A", ...nowhere }),
      searchCafe({ id: 2, name: "B", latitude: null }),
      searchCafe({ id: 3, name: "C", ...nowhere, borough: null }),
      searchCafe({ id: 4, name: "D" }),
    ]);
    expect(found(data, "Brooklyn")).toEqual([1, 2, 4]);
    expect(found(data, "Williamsburg")).toEqual([4]);
    expect(found(data, "Williamsburg, Brooklyn")).toEqual([4]);
    expect(found(data, "")).toEqual([1, 2, 3, 4]);
  });

  it("two places give the cafes of both", () => {
    const data = dataset([
      searchCafe({ id: 1, name: "A" }),
      searchCafe({ id: 2, name: "B", ...HARLEM }),
      searchCafe({ id: 3, name: "C", ...GREENPOINT }),
    ]);
    expect(found(data, "Williamsburg or Harlem")).toEqual([1, 2]);
  });
});

// ------------------------------------------------------------- criterion 8

describe("criterion 8: empty search and pages", () => {
  const many = (count: number): PublicDataset =>
    dataset(
      Array.from({ length: count }, (_, i) =>
        searchCafe({ id: count - i, name: "SAME NAME" }),
      ),
    );
  const upTo = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it.each(["", "   ", "cafe", "the best coffee shop in nyc"])(
    "%j gives every eligible cafe",
    (q) => {
      const live = liveSample();
      expect(sorted(found(live, q))).toEqual(
        sorted(
          live.cafes
            .filter((cafe) => cafe.match_exclude === null)
            .map(({ id }) => id),
        ),
      );
      expect(found(live, q)).toEqual(found(live, ""));
    },
  );

  it.each([
    [1, 1],
    [19, 1],
    [20, 1],
    [21, 2],
    [40, 2],
    [41, 3],
  ])("%i cafes make %i pages", (count, pageCount) => {
    expect(searchCafes(many(count), "", 1)).toMatchObject({
      total: count,
      page: 1,
      pageCount,
    });
    expect(found(many(count), "")).toEqual(upTo(1, count));
  });

  it("each page adds 20 to the one before, the last the rest", () => {
    const pages = [1, 2, 3].map((page) => searchCafes(many(45), "", page));
    expect(pages.map(({ page }) => page)).toEqual([1, 2, 3]);
    expect(pages.map(({ results }) => ids(results))).toEqual([
      upTo(1, 20),
      upTo(1, 40),
      upTo(1, 45),
    ]);
  });

  it.each([4, 999, Number.MAX_SAFE_INTEGER])(
    "page %i gives the last page",
    (page) => {
      expect(searchCafes(many(45), "", page)).toEqual(
        searchCafes(many(45), "", 3),
      );
      expect(searchCafes(many(45), "", page).page).toBe(3);
    },
  );

  it.each([0, -1, -999])("page %i gives the first page", (page) => {
    expect(searchCafes(many(45), "", page)).toEqual(
      searchCafes(many(45), "", 1),
    );
  });

  it.each(["", "quiet", "devocion", "Williamsburg"])(
    "an empty dataset, search %j",
    (q) => {
      for (const page of [1, 0, 999]) {
        expect(searchCafes(dataset([]), q, page)).toMatchObject({
          results: [],
          total: 0,
          page: 1,
          pageCount: 1,
        });
      }
    },
  );

  it("a place with no cafe gives nothing, whatever the name words", () => {
    expect(searchCafes(many(3), "same Harlem", 5)).toMatchObject({
      textUsed: false,
      results: [],
      total: 0,
      page: 1,
      pageCount: 1,
    });
  });
});

// ---------------------------------------------------------------- task 332

describe("task 332: page=N gives the first N x 20 results", () => {
  /** `count` cafes that all match, in the order of their ids. */
  const many = (count: number): PublicDataset =>
    dataset(
      Array.from({ length: count }, (_, i) =>
        searchCafe({ id: count - i, name: "SAME NAME" }),
      ),
    );
  /** The fixture's order for "wifi" before the change (main at 12f865d). */
  const WIFI_ORDER = [
    2562, 417, 608, 3194, 739, 1049, 611, 20, 22, 24, 1201, 568, 1172, 1599,
    287, 142, 2435, 463, 478, 980, 1109, 1181, 1516, 1987, 2037, 54, 58, 72, 73,
    163, 179, 3438, 434, 2368, 648, 798, 809, 2211, 985, 1234, 1449, 2210, 1551,
  ];

  it.each([
    [1, 20],
    [2, 40],
    [3, 43],
  ])("criterion 1: wifi on the fixture, page %i lists %i", (page, count) => {
    const out = searchCafes(publicFixture(), "wifi", page);
    expect(ids(out.results)).toEqual(WIFI_ORDER.slice(0, count));
    expect(out).toMatchObject({ total: 43, page });
  });

  it.each([
    [199, 10, 199],
    [200, 9, 180],
    [200, 10, 200],
    [200, 11, 200],
    [201, 10, 200],
    [201, 11, 200],
    [250, 9, 180],
    [250, 10, 200],
    [250, 13, 200],
    [250, 999, 200],
    [250, Number.MAX_SAFE_INTEGER, 200],
  ])("criterion 3: of %i cafes, page %i lists %i", (total, page, count) => {
    const out = searchCafes(many(total), "", page);
    expect(ids(out.results)).toEqual(
      Array.from({ length: count }, (_, i) => i + 1),
    );
    expect(out).toMatchObject({ total, page: Math.min(page, 10) });
  });

  it.each([
    ["live sample", liveSample],
    ["fixture", publicFixture],
  ])(
    "sweep of the %s: a page starts with the page before it",
    (_name, load) => {
      const data = load();
      for (const q of [
        "",
        "wifi",
        "quiet cafe with outlets in Williamsburg",
        "Brooklyn or Manhattan",
        "laptop friendly Manhattan",
        "devocion",
        "Café Angelique",
        "Astoria",
        "zzyzx",
      ]) {
        const all = ids(searchCafes(data, q, 10).results);
        expect(new Set(all).size, q).toBe(all.length);
        for (let page = 1; page <= 11; page += 1) {
          const out = searchCafes(data, q, page);
          const about = `${JSON.stringify(q)}, page ${page}`;
          expect(out.total, about).toBe(all.length);
          expect(ids(out.results), about).toEqual(
            all.slice(0, page * PAGE_SIZE),
          );
        }
      }
    },
  );
});

// ------------------------------------------------------------- criterion 9

describe("criterion 9: near me, open now and negated words change nothing", () => {
  const rest = (q: string, page: number) => {
    const out: Partial<SearchResults> = {
      ...searchCafes(liveSample(), q, page),
    };
    delete out.parsed;
    return out;
  };

  it.each([
    ["quiet near me", "quiet", { nearMe: true, openNow: false }],
    ["open now Williamsburg", "Williamsburg", { nearMe: false, openNow: true }],
    ["near me open now", "", { nearMe: true, openNow: true }],
    ["devocion nearby", "devocion", { nearMe: true, openNow: false }],
    ["quiet no wifi", "quiet", { wishes: ["quiet"] }],
    ["without laptops Brooklyn", "Brooklyn", { wishes: [] }],
  ])("%j gives what %j gives", (q, plain, flags) => {
    expect(searchCafes(liveSample(), q, 1).parsed).toMatchObject(flags);
    for (const page of [1, 2, 3]) {
      expect(rest(q, page)).toEqual(rest(plain, page));
    }
  });
});

// ------------------------------------------------------------------- sweep

describe("sweep: every rule over the live sample and the fixture", () => {
  const SEARCHES = [
    "",
    ...["quiet", "outlets", "wifi", "laptop", "seating"],
    "quiet cafe with outlets in Williamsburg",
    "wifi and seats in Brooklyn",
    "quiet outlets wifi laptop seating",
    "laptop friendly Manhattan",
    "Greenpoint or East Village with plugs",
    "work Queens",
    "Staten Island",
  ];
  const fold = (name: string) =>
    name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const plain = (name: string) => /^[a-z0-9]+( [a-z0-9]+)*$/.test(name);

  function check(data: PublicDataset, q: string): void {
    const { places, wishes } = parseSearch(q);
    const all = everything(data, q);
    // Exactly the eligible cafes of the place: none lost, none twice.
    expect(sorted(ids(all))).toEqual(
      sorted(
        data.cafes
          .filter((c) => c.match_exclude === null && cafeInPlaces(c, places))
          .map(({ id }) => id),
      ),
    );
    const keys = all.map(({ cafe, tier, verdicts, score }) => {
      const mine = data.mentions.filter(({ cafe_id }) => cafe_id === cafe.id);
      const confirmed = mine.filter((mention) => !mention.needs_review);
      const label = `cafe ${cafe.id} for ${JSON.stringify(q)}`;
      for (const wish of WISHES) {
        expect(verdicts[wish], `${label}: ${wish}`).toMatchObject(
          expectedVerdict(cafe, confirmed, wish),
        );
      }
      expect(tier, label).toBe(
        confirmed.length > 0 || cafe.work_friendly === true
          ? 1
          : mine.length > 0
            ? 2
            : 3,
      );
      expect(score, label).toBe(
        wishes.reduce((sum, wish) => sum + POINTS[verdicts[wish].verdict], 0),
      );
      const yes = WISHES.filter((wish) => verdicts[wish].verdict === "yes");
      return {
        id: cafe.id,
        name: fold(cafe.name),
        rank: [
          tier,
          -score,
          cafe.work_friendly === true ? 0 : 1,
          -yes.length,
          -confirmed.length,
        ],
      };
    });
    for (let i = 1; i < keys.length; i += 1) {
      const [a, b] = [keys[i - 1]!, keys[i]!];
      const at = a.rank.findIndex((part, k) => part !== b.rank[k]);
      const label = `${a.id} before ${b.id} for ${JSON.stringify(q)}`;
      if (at !== -1) expect(a.rank[at]!, label).toBeLessThan(b.rank[at]!);
      else if (a.name === b.name) expect(a.id, label).toBeLessThan(b.id);
      else if (plain(a.name) && plain(b.name)) {
        expect(a.name < b.name, label).toBe(true);
      }
    }
  }

  it.each(SEARCHES)("live sample: %j", (q) => check(liveSample(), q));
  it.each(SEARCHES)("fixture: %j", (q) => check(publicFixture(), q));

  it("the sample holds the odd rows it is there for", () => {
    const { cafes, mentions } = liveSample();
    expect(cafes.length).toBeGreaterThan(80);
    expect(new Set(cafes.map(({ id }) => id)).size).toBe(cafes.length);
    expect(cafes.some(({ borough }) => borough === null)).toBe(true);
    expect(cafes.some(({ address }) => address === null)).toBe(true);
    expect(mentions.filter((m) => m.needs_review).length).toBeGreaterThan(50);
    expect(mentions.filter((m) => !m.needs_review).length).toBeGreaterThan(50);
  });

  it.each([611, 2652])("contradicting live readings: cafe %i", (id) => {
    const { verdicts } = everything(liveSample(), "").find(
      ({ cafe }) => cafe.id === id,
    )!;
    // 2652: "weekdays_only" once, "good" twice. 611: no wifi reading.
    expect(verdicts.wifi).toEqual(
      id === 2652 ? { verdict: "partly", varies: true, value: null } : UNKNOWN,
    );
    expect(verdicts.outlets).toEqual({
      verdict: "yes",
      varies: false,
      value: "many",
    });
  });
});

// ------------------------------------------------------------ criterion 10

describe("criterion 10: size, frozen input, client safe", () => {
  /** The live size: the sample again and again, with new ids. */
  function full(): PublicDataset {
    const live = liveSample();
    const size = live.cafes.length;
    const cafes = Array.from({ length: 4648 }, (_, i) => ({
      ...live.cafes[i % size]!,
      id: i + 1,
    }));
    const position = new Map(live.cafes.map(({ id }, i) => [id, i + 1]));
    const mentions = Array.from({ length: 1900 }, (_, i) => {
      const mention = live.mentions[i % live.mentions.length]!;
      const round = Math.floor(i / live.mentions.length);
      return {
        ...mention,
        cafe_id: position.get(mention.cafe_id!)! + round * size,
      };
    });
    return dataset(cafes, mentions);
  }

  it.each([
    "",
    "quiet cafe with outlets in Williamsburg",
    "devocion quiet outlets wifi laptop seating",
    "zzzz Brooklyn",
  ])("4,648 cafes and 1,900 mentions in under a second: %j", (q) => {
    const data = full();
    const start = performance.now();
    const out = searchCafes(data, q, 1);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(out.results).toHaveLength(PAGE_SIZE);
  });

  it("deep-frozen input works, is not changed, and gives the same again", () => {
    const data = deepFreeze(liveSample());
    const before = JSON.stringify(data);
    for (const q of ["", "devocion", "quiet Williamsburg", "zzzz Queens"]) {
      const first = searchCafes(data, q, 1);
      const copy = structuredClone(first);
      first.results.length = 0;
      expect(searchCafes(data, q, 1)).toEqual(copy);
      expect(copy).toEqual(searchCafes(liveSample(), q, 1));
    }
    expect(JSON.stringify(data)).toBe(before);
  });

  it("takes only types from the data layer, no network and no file reads", () => {
    const source = existsSync(SEARCH_FILE)
      ? readFileSync(SEARCH_FILE, "utf8")
      : "";
    expect(source, "web/src/lib/search/search.ts exists").not.toBe("");
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const imports = [
      ...code.matchAll(
        /^\s*(?:import|export)\b([^;]*?)from\s*["']([^"']+)["']/gm,
      ),
    ];
    for (const [, names, from] of imports) {
      if (/public\/data$|\/data\/|^node:|server-only/.test(from!)) {
        expect(names, `import from ${from}`).toMatch(
          /^\s*(?:type\b|\{(?:\s*type\s+\w+\s*,?)+\s*\}\s*$)/,
        );
      }
    }
    expect(code).not.toMatch(/^\s*import\s*["']/m);
    expect(code).not.toMatch(/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/);
  });
});
