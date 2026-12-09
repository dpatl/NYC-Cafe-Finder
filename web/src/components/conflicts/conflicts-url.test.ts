// @vitest-environment node
//
// Task 164: `/conflicts` URL gains rule, source, hide and sort parameters for
// the "Unmatched mentions" list (acceptance criteria 1 to 5; criterion 6 is the
// lint, typecheck and full test run, including tests/conflicts-page.test.tsx
// unchanged).
//
// Expected from the implementation (src/components/conflicts/conflicts-url.ts):
//   ConflictsQuery { tab; page; rule: string | null; source: string | null;
//                    hideNoCandidates: boolean; sort: UnmatchedSort }
//   parseConflictsQuery(params)            never throws
//   conflictsHref(tab, page = 1, list = {}) list: Partial<{ rule, source,
//                                            hideNoCandidates, sort }>
//   Parameter order: tab, rule, source, hide, sort, page. Defaults dropped.
//
// Real data: LIVE_RULES and LIVE_SOURCES are every distinct
// `match_reasons->>'rule'` and `documents.source_type` among live unmatched
// mentions (`cafe_mentions` where cafe_id is null and superseded_at is null,
// joined to `documents`), read with a read-only select on 2026-12-09. The
// fixture snapshot holds a subset of the same values. No row text is copied.
import { describe, expect, expectTypeOf, it } from "vitest";
import type { UnmatchedSort } from "@/lib/conflicts/unmatched";
import {
  conflictsHref,
  parseConflictsQuery,
  type ConflictsQuery,
  type ConflictsSearchParams,
} from "./conflicts-url";

const LIVE_RULES = [
  "review_no_candidates",
  "review_no_hint",
  "review_chain",
  "review_ambiguous",
  "review_borough_only",
  "review_address_conflict",
  "review_generic_name",
] as const;
const LIVE_SOURCES = ["reddit", "blog", "video"] as const;

/** What Next.js hands a page: repeated keys become arrays. */
function paramsOf(href: string): ConflictsSearchParams {
  const url = new URL(href, "http://localhost");
  expect(url.pathname).toBe("/conflicts");
  const out: ConflictsSearchParams = {};
  for (const [key, value] of url.searchParams) {
    const existing = out[key];
    if (existing === undefined) out[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else out[key] = [existing, value];
  }
  return out;
}

const DEFAULT_LIST = {
  rule: null,
  source: null,
  hideNoCandidates: false,
  sort: "as_listed",
} as const;

describe("ConflictsQuery type", () => {
  it("uses UnmatchedSort for sort and nullable strings for rule and source", () => {
    expectTypeOf<ConflictsQuery["sort"]>().toEqualTypeOf<UnmatchedSort>();
    expectTypeOf<ConflictsQuery["rule"]>().toEqualTypeOf<string | null>();
    expectTypeOf<ConflictsQuery["source"]>().toEqualTypeOf<string | null>();
    expectTypeOf<ConflictsQuery["hideNoCandidates"]>().toEqualTypeOf<boolean>();
  });
});

describe("criterion 1: parseConflictsQuery reads rule, source, hide, sort and page", () => {
  it("returns every value from a full query", () => {
    expect(
      parseConflictsQuery({
        tab: "identity_doubt",
        rule: "review_no_hint",
        source: "video",
        hide: "no_candidates",
        sort: "score",
        page: "2",
      }),
    ).toEqual({
      tab: "identity_doubt",
      rule: "review_no_hint",
      source: "video",
      hideNoCandidates: true,
      sort: "score",
      page: 2,
    });
  });

  it("reads the list parameters whatever the tab (the page decides what to use)", () => {
    const query = parseConflictsQuery({
      rule: "review_chain",
      source: "blog",
      hide: "no_candidates",
      sort: "score",
    });
    expect(query.tab).toBe("attribute_disagreement");
    expect(query).toMatchObject({
      rule: "review_chain",
      source: "blog",
      hideNoCandidates: true,
      sort: "score",
      page: 1,
    });
  });

  it("still ignores unknown parameters", () => {
    expect(
      parseConflictsQuery({ tab: "identity_doubt", foo: "bar", q: "x" }),
    ).toEqual({ tab: "identity_doubt", page: 1, ...DEFAULT_LIST });
  });
});

describe("criterion 2: bad or missing values give the defaults", () => {
  it("parseConflictsQuery({}) gives the old defaults plus null, null, false, as_listed", () => {
    expect(parseConflictsQuery({})).toEqual({
      tab: "attribute_disagreement",
      page: 1,
      rule: null,
      source: null,
      hideNoCandidates: false,
      sort: "as_listed",
    });
  });

  it.each([
    ["empty", ""],
    ["spaces and capitals", "Review No Hint"],
    ["inner space", "a b"],
    ["markup", "<x>"],
    ["65 characters", "a".repeat(65)],
  ])("rule %s gives null (criterion values)", (_label, rule) => {
    expect(parseConflictsQuery({ rule }).rule).toBeNull();
  });

  it("an array of rules takes the first value", () => {
    expect(
      parseConflictsQuery({ rule: ["review_chain", "review_no_hint"] }).rule,
    ).toBe("review_chain");
  });

  it("hide=yes gives false", () => {
    expect(parseConflictsQuery({ hide: "yes" }).hideNoCandidates).toBe(false);
  });

  it("sort=name gives as_listed", () => {
    expect(parseConflictsQuery({ sort: "name" }).sort).toBe("as_listed");
  });

  describe("adversarial rule and source values", () => {
    const bad: [string, string][] = [
      ["whitespace only", "   "],
      ["leading space", " review_chain"],
      ["trailing space", "review_chain "],
      ["trailing newline", "review_chain\n"],
      ["hyphen", "review-chain"],
      ["dot", "review.chain"],
      ["one capital", "Review_chain"],
      ["all capitals", "VIDEO"],
      ["accent", "vidéo"],
      ["combining accent", "vidéo"],
      ["zero-width space", "review​chain"],
      ["zero-width joiner at end", "video‍"],
      ["emoji", "video\u{1F3A5}"],
      ["fullwidth letters", "ｖｉｄｅｏ"],
      ["percent-encoded", "review%5Fchain"],
      ["ampersand injection", "video&sort=score"],
      ["slash", "video/blog"],
      ["quote", 'video"'],
    ];

    it.each(bad)("rule with %s gives null", (_label, value) => {
      expect(parseConflictsQuery({ rule: value }).rule).toBeNull();
    });

    it.each(bad)("source with %s gives null", (_label, value) => {
      expect(parseConflictsQuery({ source: value }).source).toBeNull();
    });

    it("64 characters is the longest accepted, 65 is refused (both params)", () => {
      const ok = "a".repeat(64);
      const tooLong = "a".repeat(65);
      expect(parseConflictsQuery({ rule: ok }).rule).toBe(ok);
      expect(parseConflictsQuery({ source: ok }).source).toBe(ok);
      expect(parseConflictsQuery({ rule: tooLong }).rule).toBeNull();
      expect(parseConflictsQuery({ source: tooLong }).source).toBeNull();
    });

    it("one character, digits and underscores alone are accepted", () => {
      for (const value of ["a", "0", "_", "123", "__", "a_1"]) {
        expect(parseConflictsQuery({ rule: value }).rule).toBe(value);
        expect(parseConflictsQuery({ source: value }).source).toBe(value);
      }
    });

    it("a value that is a prefix of a real rule is kept as given, not completed", () => {
      expect(parseConflictsQuery({ rule: "review" }).rule).toBe("review");
      expect(parseConflictsQuery({ rule: "review_no" }).rule).toBe("review_no");
    });

    it("a rule or source not in the data is still returned (existence is the page's check)", () => {
      expect(parseConflictsQuery({ rule: "no_such_rule" }).rule).toBe(
        "no_such_rule",
      );
      expect(parseConflictsQuery({ source: "podcast" }).source).toBe("podcast");
    });

    it("object property names are plain values, not lookups", () => {
      expect(parseConflictsQuery({ rule: "constructor" }).rule).toBe(
        "constructor",
      );
      expect(parseConflictsQuery({ source: "__proto__" }).source).toBe(
        "__proto__",
      );
      expect(parseConflictsQuery({ sort: "toString" }).sort).toBe("as_listed");
    });

    it("the array rule uses the first value only, even when it is bad", () => {
      expect(
        parseConflictsQuery({ rule: ["Bad Value", "review_chain"] }).rule,
      ).toBeNull();
      expect(parseConflictsQuery({ source: ["blog", "video"] }).source).toBe(
        "blog",
      );
    });

    it("an empty array or an undefined value gives null", () => {
      expect(parseConflictsQuery({ rule: [] }).rule).toBeNull();
      expect(parseConflictsQuery({ source: undefined }).source).toBeNull();
    });

    it("rule and source are independent: one bad does not clear the other", () => {
      expect(
        parseConflictsQuery({ rule: "Bad Rule", source: "video" }),
      ).toMatchObject({ rule: null, source: "video" });
      expect(
        parseConflictsQuery({ rule: "review_chain", source: "<b>" }),
      ).toMatchObject({ rule: "review_chain", source: null });
    });
  });

  describe("hide and sort match exactly", () => {
    it.each([
      "",
      " ",
      "true",
      "1",
      "no_candidate",
      "no_candidates_",
      "No_Candidates",
      "NO_CANDIDATES",
      " no_candidates",
      "no_candidates ",
      "no-candidates",
      "no_candidates​",
    ])("hide=%j gives false", (hide) => {
      expect(parseConflictsQuery({ hide }).hideNoCandidates).toBe(false);
    });

    it.each([
      "",
      "as_listed",
      "Score",
      "SCORE",
      " score",
      "score ",
      "scores",
      "scor",
      "score​",
      "name",
    ])("sort=%j gives as_listed", (sort) => {
      expect(parseConflictsQuery({ sort }).sort).toBe("as_listed");
    });

    it("hide and sort with no value give the defaults", () => {
      expect(parseConflictsQuery({ hide: undefined, sort: [] })).toMatchObject({
        hideNoCandidates: false,
        sort: "as_listed",
      });
    });
  });

  it("never throws on odd input shapes", () => {
    const odd: ConflictsSearchParams[] = [
      { rule: [], source: [], hide: [], sort: [], page: [] },
      { rule: undefined, source: undefined, hide: undefined, sort: undefined },
      Object.create(null) as ConflictsSearchParams,
      { rule: ["", ""], source: ["\u0000"], hide: ["no_candidates", "x"] },
    ];
    for (const params of odd) {
      expect(() => parseConflictsQuery(params)).not.toThrow();
    }
  });

  it("the old page rules are unchanged by the new parameters", () => {
    const list = { rule: "review_chain", sort: "score" };
    expect(parseConflictsQuery({ ...list, page: "0" }).page).toBe(1);
    expect(parseConflictsQuery({ ...list, page: "-2" }).page).toBe(1);
    expect(parseConflictsQuery({ ...list, page: "2.5" }).page).toBe(1);
    expect(parseConflictsQuery({ ...list, page: "abc" }).page).toBe(1);
    expect(parseConflictsQuery({ ...list, page: "7" }).page).toBe(7);
  });
});

describe("criterion 3: existing conflictsHref calls give the same strings as on main", () => {
  it("two-argument and one-argument calls", () => {
    expect(conflictsHref("identity_doubt", 1)).toBe(
      "/conflicts?tab=identity_doubt",
    );
    expect(conflictsHref("attribute_disagreement")).toBe("/conflicts");
    expect(conflictsHref("identity_doubt", 2)).toBe(
      "/conflicts?tab=identity_doubt&page=2",
    );
    expect(conflictsHref("attribute_disagreement", 3)).toBe(
      "/conflicts?page=3",
    );
    expect(conflictsHref("identity_doubt")).toBe(
      "/conflicts?tab=identity_doubt",
    );
  });

  it("an empty list object changes nothing", () => {
    expect(conflictsHref("identity_doubt", 1, {})).toBe(
      "/conflicts?tab=identity_doubt",
    );
    expect(conflictsHref("attribute_disagreement", 1, {})).toBe("/conflicts");
  });
});

describe("criterion 4: conflictsHref writes list parameters in a fixed order, defaults dropped", () => {
  it("full list in order tab, rule, source, hide, sort, page", () => {
    expect(
      conflictsHref("identity_doubt", 3, {
        rule: "review_no_hint",
        source: "video",
        hideNoCandidates: true,
        sort: "score",
      }),
    ).toBe(
      "/conflicts?tab=identity_doubt&rule=review_no_hint&source=video&hide=no_candidates&sort=score&page=3",
    );
  });

  it("the order does not depend on the order of keys in the list object", () => {
    expect(
      conflictsHref("identity_doubt", 3, {
        sort: "score",
        hideNoCandidates: true,
        source: "video",
        rule: "review_no_hint",
      }),
    ).toBe(
      "/conflicts?tab=identity_doubt&rule=review_no_hint&source=video&hide=no_candidates&sort=score&page=3",
    );
  });

  it("explicit defaults are omitted", () => {
    expect(conflictsHref("identity_doubt", 1, DEFAULT_LIST)).toBe(
      "/conflicts?tab=identity_doubt",
    );
    expect(conflictsHref("attribute_disagreement", 1, DEFAULT_LIST)).toBe(
      "/conflicts",
    );
    expect(
      conflictsHref("identity_doubt", 1, {
        rule: undefined,
        source: undefined,
        hideNoCandidates: undefined,
        sort: undefined,
      }),
    ).toBe("/conflicts?tab=identity_doubt");
  });

  it.each([
    [
      { rule: "review_chain" },
      1,
      "/conflicts?tab=identity_doubt&rule=review_chain",
    ],
    [{ source: "blog" }, 1, "/conflicts?tab=identity_doubt&source=blog"],
    [
      { hideNoCandidates: true },
      1,
      "/conflicts?tab=identity_doubt&hide=no_candidates",
    ],
    [{ sort: "score" as const }, 1, "/conflicts?tab=identity_doubt&sort=score"],
    [
      { sort: "score" as const },
      2,
      "/conflicts?tab=identity_doubt&sort=score&page=2",
    ],
    [
      {
        rule: "review_chain",
        sort: "as_listed" as const,
        hideNoCandidates: false,
      },
      4,
      "/conflicts?tab=identity_doubt&rule=review_chain&page=4",
    ],
    [
      { source: "reddit", hideNoCandidates: true },
      1,
      "/conflicts?tab=identity_doubt&source=reddit&hide=no_candidates",
    ],
  ])("one or two parameters set: %j page %i", (list, page, expected) => {
    expect(conflictsHref("identity_doubt", page, list)).toBe(expected);
  });

  it("the default tab is still dropped when list parameters are present", () => {
    expect(
      conflictsHref("attribute_disagreement", 1, { rule: "review_chain" }),
    ).toBe("/conflicts?rule=review_chain");
  });
});

describe("criterion 5: parsing conflictsHref gives back the same values", () => {
  const rules = [null, "review_chain"] as const;
  const sources = [null, "blog"] as const;
  const hides = [false, true] as const;
  const sorts = ["as_listed", "score"] as const;
  const pages = [1, 4] as const;

  const combos: [
    string | null,
    string | null,
    boolean,
    UnmatchedSort,
    number,
  ][] = [];
  for (const rule of rules)
    for (const source of sources)
      for (const hide of hides)
        for (const sort of sorts)
          for (const page of pages)
            combos.push([rule, source, hide, sort, page]);

  it("covers all 32 combinations", () => {
    expect(combos).toHaveLength(32);
  });

  it.each(combos)(
    "rule %j, source %j, hide %j, sort %j, page %i",
    (rule, source, hideNoCandidates, sort, page) => {
      const href = conflictsHref("identity_doubt", page, {
        rule,
        source,
        hideNoCandidates,
        sort,
      });
      expect(parseConflictsQuery(paramsOf(href))).toEqual({
        tab: "identity_doubt",
        rule,
        source,
        hideNoCandidates,
        sort,
        page,
      });
    },
  );

  it("every combination gives a distinct link", () => {
    const hrefs = combos.map(([rule, source, hideNoCandidates, sort, page]) =>
      conflictsHref("identity_doubt", page, {
        rule,
        source,
        hideNoCandidates,
        sort,
      }),
    );
    expect(new Set(hrefs).size).toBe(combos.length);
  });

  it("sweep: every live rule and source type round-trips and is written as given", () => {
    for (const rule of LIVE_RULES) {
      for (const source of LIVE_SOURCES) {
        const href = conflictsHref("identity_doubt", 2, {
          rule,
          source,
          hideNoCandidates: true,
          sort: "score",
        });
        expect(href).toBe(
          `/conflicts?tab=identity_doubt&rule=${rule}&source=${source}&hide=no_candidates&sort=score&page=2`,
        );
        expect(parseConflictsQuery(paramsOf(href))).toEqual({
          tab: "identity_doubt",
          rule,
          source,
          hideNoCandidates: true,
          sort: "score",
          page: 2,
        });
      }
    }
  });

  it("round-trips on the default tab too", () => {
    const href = conflictsHref("attribute_disagreement", 4, {
      rule: "review_chain",
      source: "blog",
      hideNoCandidates: true,
      sort: "score",
    });
    expect(parseConflictsQuery(paramsOf(href))).toEqual({
      tab: "attribute_disagreement",
      rule: "review_chain",
      source: "blog",
      hideNoCandidates: true,
      sort: "score",
      page: 4,
    });
  });
});
