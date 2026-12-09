// @vitest-environment node
//
// Task 163: pure filter, sort and facet functions for the unmatched mentions
// on `/conflicts` (acceptance criteria 1 to 6; criterion 7 is the lint,
// typecheck and test run itself).
//
// Expected from the implementation:
//
//   src/lib/conflicts/config.ts
//     NO_CANDIDATES_RULE = "review_no_candidates"
//
//   src/lib/conflicts/unmatched.ts   (pure, non-mutating, client safe)
//     interface UnmatchedRow { doubt; mention; document: SourceDocument | undefined }
//     joinUnmatched(dataset, doubts): UnmatchedRow[]
//     filterUnmatched(rows, { rule, source, hideNoCandidates }): UnmatchedRow[]
//     type UnmatchedSort = "as_listed" | "score"
//     sortUnmatched(rows, sort): UnmatchedRow[]          (a new array)
//     unmatchedFacets(rows): { rules: Facet[]; sources: Facet[] }
//                            Facet = { value: string; count: number }
//
//   src/components/conflicts/unmatched-mentions.tsx re-exports UnmatchedRow.
//
// Real data: the fixture is the committed snapshot of real rows. The
// "live-shaped" sweep below rebuilds the 275 live unmatched mentions from
// aggregate counts read on 2026-12-09 with read-only selects on
// `cafe_mentions` joined to `documents` (rule x source type counts, score
// ranges and the most common scores: 134 at 0, 71 at 100, 9 at 80, so ties are
// the norm; no live score is null and every live document is present). No row
// text is copied; names and ids are made up.
import { describe, expect, it } from "vitest";
import type { UnmatchedRow as ComponentUnmatchedRow } from "@/components/conflicts/unmatched-mentions";
import { makeDataset } from "../data/testing";
import type { Dataset, Mention, SourceDocument } from "../data/types";
import {
  documentRow,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import { NO_CANDIDATES_RULE } from "./config";
import { computeConflicts, type MentionDoubt } from "./index";
import {
  filterUnmatched,
  joinUnmatched,
  sortUnmatched,
  unmatchedFacets,
  type UnmatchedRow,
  type UnmatchedSort,
} from "./unmatched";

// The component's re-export must be the same type (checked by `tsc`).
const sameTypeA = (row: UnmatchedRow): ComponentUnmatchedRow => row;
const sameTypeB = (row: ComponentUnmatchedRow): UnmatchedRow => row;
void sameTypeA;
void sameTypeB;

const NO_FILTER = { rule: null, source: null, hideNoCandidates: false };

const fixture = loadFixture();
const fixtureDoubts = computeConflicts(fixture).unmatchedMentions;
const fixtureRows = (): UnmatchedRow[] => joinUnmatched(fixture, fixtureDoubts);

const ids = (rows: readonly UnmatchedRow[]): number[] =>
  rows.map((row) => row.mention.id);
const ruleOf = (row: UnmatchedRow): string => row.mention.match_reasons.rule;

// ---------------------------------------------------------------------------
// Synthetic rows

let nextId = 5000;
function row(
  mention: Partial<Mention> = {},
  document: Partial<SourceDocument> | null = {},
): UnmatchedRow {
  const id = mention.id ?? nextId++;
  const m = mentionRow({
    id,
    cafe_id: null,
    document_id: id,
    match_score: 50,
    match_reasons: { rule: "review_no_hint" },
    ...mention,
  });
  return {
    doubt: { mention_id: id, cafe_id: null, reasons: ["low_score"] },
    mention: m,
    document:
      document === null
        ? undefined
        : documentRow({ id: m.document_id, ...document }),
  };
}

function datasetWith(
  mentions: Mention[],
  documents: SourceDocument[],
): Dataset {
  return makeDataset({ cafes: [], mentions, documents, matchReviews: [] });
}

const doubt = (mention_id: number): MentionDoubt => ({
  mention_id,
  cafe_id: null,
  reasons: ["low_score"],
});

// ---------------------------------------------------------------------------

describe("NO_CANDIDATES_RULE", () => {
  it("is the raw rule string review_no_candidates", () => {
    expect(NO_CANDIDATES_RULE).toBe("review_no_candidates");
  });
});

describe("criterion 1: joinUnmatched joins every doubt, in order", () => {
  it("returns 28 fixture rows in the same order as the doubts", () => {
    expect(fixtureDoubts).toHaveLength(28);
    const rows = fixtureRows();
    expect(rows).toHaveLength(28);
    expect(rows.map((r) => r.doubt)).toEqual(fixtureDoubts);
    expect(ids(rows)).toEqual(fixtureDoubts.map((d) => d.mention_id));
  });

  it("joins each fixture doubt to its own mention and document", () => {
    const mentions = new Map(fixture.mentions.map((m) => [m.id, m]));
    const documents = new Map(fixture.documents.map((d) => [d.id, d]));
    for (const r of fixtureRows()) {
      expect(r.mention).toEqual(mentions.get(r.doubt.mention_id));
      expect(r.document).toEqual(documents.get(r.mention.document_id));
    }
  });

  it("drops a doubt whose mention id is not in the dataset (synthetic)", () => {
    const a = mentionRow({ id: 1, cafe_id: null, document_id: 10 });
    const b = mentionRow({ id: 2, cafe_id: null, document_id: 10 });
    const dataset = datasetWith([a, b], [documentRow({ id: 10 })]);
    const rows = joinUnmatched(dataset, [doubt(1), doubt(999), doubt(2)]);
    expect(ids(rows)).toEqual([1, 2]);
    expect(rows.map((r) => r.doubt.mention_id)).toEqual([1, 2]);
  });

  it("keeps the doubts' order, not the dataset's", () => {
    const mentions = [3, 1, 2].map((id) =>
      mentionRow({ id, cafe_id: null, document_id: 10 }),
    );
    const dataset = datasetWith(mentions, [documentRow({ id: 10 })]);
    expect(ids(joinUnmatched(dataset, [doubt(2), doubt(3), doubt(1)]))).toEqual(
      [2, 3, 1],
    );
  });

  it("keeps a doubt whose document is missing, with document undefined", () => {
    const m = mentionRow({ id: 7, cafe_id: null, document_id: 404 });
    const dataset = datasetWith([m], [documentRow({ id: 10 })]);
    const rows = joinUnmatched(dataset, [doubt(7)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.document).toBeUndefined();
    expect(rows[0]!.mention).toEqual(m);
  });

  it("returns [] for no doubts and joins all, not one page, of many", () => {
    const dataset = datasetWith([], []);
    expect(joinUnmatched(dataset, [])).toEqual([]);
    const many = Array.from({ length: 130 }, (_, i) =>
      mentionRow({ id: i + 1, cafe_id: null, document_id: 10 }),
    );
    const big = datasetWith(many, [documentRow({ id: 10 })]);
    expect(
      joinUnmatched(
        big,
        many.map((m) => doubt(m.id)),
      ),
    ).toHaveLength(130);
  });

  it("does not change the dataset or the doubts", () => {
    const dataset = loadFixture();
    const doubts = computeConflicts(dataset).unmatchedMentions;
    const before = structuredClone({ dataset, doubts });
    joinUnmatched(dataset, doubts);
    expect({ dataset, doubts }).toEqual(before);
  });
});

describe("criterion 2: unmatchedFacets counts rules and sources", () => {
  it("gives the fixture's rules and sources, by count then value", () => {
    expect(unmatchedFacets(fixtureRows())).toEqual({
      rules: [
        { value: "review_no_candidates", count: 13 },
        { value: "review_no_hint", count: 13 },
        { value: "review_address_conflict", count: 1 },
        { value: "review_chain", count: 1 },
      ],
      sources: [
        { value: "video", count: 11 },
        { value: "reddit", count: 10 },
        { value: "blog", count: 7 },
      ],
    });
  });

  it("gives empty lists for no rows", () => {
    expect(unmatchedFacets([])).toEqual({ rules: [], sources: [] });
  });

  it("adds no source for a row without a document", () => {
    const facets = unmatchedFacets([
      row({ match_reasons: { rule: "review_chain" } }, null),
      row({ match_reasons: { rule: "review_chain" } }, { source_type: "blog" }),
    ]);
    expect(facets.rules).toEqual([{ value: "review_chain", count: 2 }]);
    expect(facets.sources).toEqual([{ value: "blog", count: 1 }]);
  });

  it("breaks count ties by value ascending, whatever the input order", () => {
    const rows = [
      row(
        { match_reasons: { rule: "review_chain" } },
        { source_type: "video" },
      ),
      row(
        { match_reasons: { rule: "review_ambiguous" } },
        { source_type: "blog" },
      ),
      row(
        { match_reasons: { rule: "review_borough_only" } },
        { source_type: "reddit" },
      ),
    ];
    const expectedRules = [
      "review_ambiguous",
      "review_borough_only",
      "review_chain",
    ];
    for (const order of [rows, [...rows].reverse()]) {
      const facets = unmatchedFacets(order);
      expect(facets.rules.map((f) => f.value)).toEqual(expectedRules);
      expect(facets.sources.map((f) => f.value)).toEqual([
        "blog",
        "reddit",
        "video",
      ]);
    }
  });

  it("keeps values that differ only by case, space or prefix apart", () => {
    const facets = unmatchedFacets([
      row({ match_reasons: { rule: "review_no_hint" } }),
      row({ match_reasons: { rule: "Review_No_Hint" } }),
      row({ match_reasons: { rule: "review_no_hint " } }),
      row({ match_reasons: { rule: "review_no" } }),
      row({ match_reasons: { rule: "review_no_hint" } }),
    ]);
    expect(facets.rules).toHaveLength(4);
    expect(facets.rules[0]).toEqual({ value: "review_no_hint", count: 2 });
    expect(facets.rules.reduce((sum, f) => sum + f.count, 0)).toBe(5);
  });

  it("counts only the rows given", () => {
    const rows = fixtureRows().filter(
      (r) => r.document?.source_type === "blog",
    );
    const facets = unmatchedFacets(rows);
    expect(facets.sources).toEqual([{ value: "blog", count: 7 }]);
    expect(facets.rules.reduce((sum, f) => sum + f.count, 0)).toBe(7);
  });
});

describe("criterion 3: filterUnmatched on the fixture", () => {
  it("rule review_no_hint gives 13 rows, all of that rule", () => {
    const rows = filterUnmatched(fixtureRows(), {
      ...NO_FILTER,
      rule: "review_no_hint",
    });
    expect(rows).toHaveLength(13);
    expect(rows.every((r) => ruleOf(r) === "review_no_hint")).toBe(true);
  });

  it("source video gives 11 rows, all from a video", () => {
    const rows = filterUnmatched(fixtureRows(), {
      ...NO_FILTER,
      source: "video",
    });
    expect(rows).toHaveLength(11);
    expect(rows.every((r) => r.document?.source_type === "video")).toBe(true);
  });

  it("rule and source together give 10 (AND)", () => {
    const rows = filterUnmatched(fixtureRows(), {
      rule: "review_no_hint",
      source: "video",
      hideNoCandidates: false,
    });
    expect(rows).toHaveLength(10);
  });

  it("hideNoCandidates gives 15 with no review_no_candidates row", () => {
    const rows = filterUnmatched(fixtureRows(), {
      ...NO_FILTER,
      hideNoCandidates: true,
    });
    expect(rows).toHaveLength(15);
    expect(rows.some((r) => ruleOf(r) === NO_CANDIDATES_RULE)).toBe(false);
  });

  it("hideNoCandidates with source blog gives exactly mention 542", () => {
    const rows = filterUnmatched(fixtureRows(), {
      rule: null,
      source: "blog",
      hideNoCandidates: true,
    });
    expect(ids(rows)).toEqual([542]);
  });

  it("a rule not present gives []", () => {
    expect(
      filterUnmatched(fixtureRows(), {
        ...NO_FILTER,
        rule: "review_not_a_rule",
      }),
    ).toEqual([]);
  });

  it("no filter keeps every row in order", () => {
    const rows = fixtureRows();
    expect(ids(filterUnmatched(rows, NO_FILTER))).toEqual(ids(rows));
  });

  it("filters keep the input order", () => {
    const rows = fixtureRows();
    const kept = ids(filterUnmatched(rows, { ...NO_FILTER, source: "reddit" }));
    const order = ids(rows);
    expect(
      [...kept].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
    ).toEqual(kept);
  });
});

describe("criterion 3: filterUnmatched on adversarial values", () => {
  const rows = [
    row(
      { id: 1, match_reasons: { rule: "review_no_hint" } },
      { source_type: "video" },
    ),
    row(
      { id: 2, match_reasons: { rule: "review_no_candidates" } },
      { source_type: "blog" },
    ),
    row({ id: 3, match_reasons: { rule: "review_no_hint" } }, null),
    row(
      { id: 4, match_reasons: { rule: "review_chain" } },
      { source_type: "reddit" },
    ),
  ];
  const ruleOnly = (rule: string) =>
    ids(filterUnmatched(rows, { ...NO_FILTER, rule }));
  const sourceOnly = (source: string) =>
    ids(filterUnmatched(rows, { ...NO_FILTER, source }));

  it("matches the rule exactly: case, spaces, prefixes and look-alikes miss", () => {
    expect(ruleOnly("review_no_hint")).toEqual([1, 3]);
    for (const miss of [
      "REVIEW_NO_HINT",
      "Review_No_Hint",
      " review_no_hint",
      "review_no_hint ",
      "review_no",
      "review_no_hint_extra",
      "review_no_hint​",
      "review_nо_hint", // Cyrillic o
      "",
      "   ",
    ]) {
      expect(ruleOnly(miss), JSON.stringify(miss)).toEqual([]);
    }
  });

  it("matches the source exactly and drops rows without a document", () => {
    expect(sourceOnly("video")).toEqual([1]);
    for (const miss of ["Video", "VIDEO", " video", "vid", "", "tiktok"]) {
      expect(sourceOnly(miss), JSON.stringify(miss)).toEqual([]);
    }
  });

  it("keeps a row without a document when source is null", () => {
    expect(ids(filterUnmatched(rows, NO_FILTER))).toEqual([1, 2, 3, 4]);
    expect(ruleOnly("review_no_hint")).toContain(3);
  });

  it("hideNoCandidates false keeps review_no_candidates rows", () => {
    expect(ids(filterUnmatched(rows, NO_FILTER))).toContain(2);
  });

  it("hideNoCandidates drops only the exact NO_CANDIDATES_RULE", () => {
    const lookAlikes = [
      row({ id: 10, match_reasons: { rule: "Review_No_Candidates" } }),
      row({ id: 11, match_reasons: { rule: "review_no_candidates " } }),
      row({ id: 12, match_reasons: { rule: "review_no_candidates_v2" } }),
      row({ id: 13, match_reasons: { rule: NO_CANDIDATES_RULE } }),
    ];
    expect(
      ids(
        filterUnmatched(lookAlikes, { ...NO_FILTER, hideNoCandidates: true }),
      ),
    ).toEqual([10, 11, 12]);
  });

  it("contradictory filters give []", () => {
    expect(
      filterUnmatched(rows, {
        rule: NO_CANDIDATES_RULE,
        source: null,
        hideNoCandidates: true,
      }),
    ).toEqual([]);
    expect(
      filterUnmatched(rows, {
        rule: "review_chain",
        source: "video",
        hideNoCandidates: false,
      }),
    ).toEqual([]);
  });

  it("an empty list stays empty", () => {
    expect(
      filterUnmatched([], { rule: "x", source: "y", hideNoCandidates: true }),
    ).toEqual([]);
  });
});

describe("criterion 4: sortUnmatched by score on the fixture", () => {
  const sorted = sortUnmatched(fixtureRows(), "score");

  it("keeps all 28 rows", () => {
    expect(sorted).toHaveLength(28);
    expect([...ids(sorted)].sort((a, b) => a - b)).toEqual(
      [...ids(fixtureRows())].sort((a, b) => a - b),
    );
  });

  it("puts the eight 100s first, by mention id, then 418 at 91", () => {
    expect(ids(sorted).slice(0, 8)).toEqual([
      86, 107, 170, 201, 207, 542, 741, 760,
    ]);
    expect(sorted.slice(0, 8).every((r) => r.mention.match_score === 100)).toBe(
      true,
    );
    expect(sorted[8]!.mention.id).toBe(418);
    expect(sorted[8]!.mention.match_score).toBe(91);
  });

  it("never increases the score down the list", () => {
    const scores = sorted.map((r) => r.mention.match_score ?? -1);
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]!).toBeLessThanOrEqual(scores[i - 1]!);
    }
  });
});

describe("criterion 5: sort edge cases and no mutation (synthetic)", () => {
  it("a null score sorts after a 0 score", () => {
    const rows = [
      row({ id: 1, match_score: null }),
      row({ id: 2, match_score: 0 }),
      row({ id: 3, match_score: 0.01 }),
    ];
    expect(ids(sortUnmatched(rows, "score"))).toEqual([3, 2, 1]);
  });

  it("several nulls stay last, ordered by mention id", () => {
    const rows = [
      row({ id: 9, match_score: null }),
      row({ id: 4, match_score: null }),
      row({ id: 6, match_score: 0 }),
      row({ id: 5, match_score: null }),
    ];
    expect(ids(sortUnmatched(rows, "score"))).toEqual([6, 4, 5, 9]);
  });

  it("equal scores are ordered by mention id ascending, whatever the input", () => {
    const rows = [
      row({ id: 30, match_score: 80 }),
      row({ id: 10, match_score: 80 }),
      row({ id: 20, match_score: 80 }),
      row({ id: 5, match_score: 79.99 }),
      row({ id: 40, match_score: 80.01 }),
    ];
    expect(ids(sortUnmatched(rows, "score"))).toEqual([40, 10, 20, 30, 5]);
    expect(ids(sortUnmatched([...rows].reverse(), "score"))).toEqual([
      40, 10, 20, 30, 5,
    ]);
  });

  it("orders ids numerically, not as text", () => {
    const rows = [
      row({ id: 100, match_score: 50 }),
      row({ id: 9, match_score: 50 }),
      row({ id: 20, match_score: 50 }),
    ];
    expect(ids(sortUnmatched(rows, "score"))).toEqual([9, 20, 100]);
  });

  it("handles the ends of the 0 to 100 scale and an empty list", () => {
    const rows = [
      row({ id: 1, match_score: 0 }),
      row({ id: 2, match_score: 100 }),
    ];
    expect(ids(sortUnmatched(rows, "score"))).toEqual([2, 1]);
    expect(sortUnmatched([], "score")).toEqual([]);
    expect(sortUnmatched([], "as_listed")).toEqual([]);
  });

  it("returns a new array and leaves the input unchanged", () => {
    const rows = [
      row({ id: 3, match_score: null }),
      row({ id: 1, match_score: 10 }),
      row({ id: 2, match_score: 90 }, null),
    ];
    const before = structuredClone(rows);
    for (const sort of ["score", "as_listed"] as UnmatchedSort[]) {
      const out = sortUnmatched(rows, sort);
      expect(out).not.toBe(rows);
    }
    filterUnmatched(rows, {
      rule: "review_no_hint",
      source: "video",
      hideNoCandidates: true,
    });
    expect(rows).toEqual(before);
  });

  it("leaves the fixture rows unchanged after sorting and filtering", () => {
    const rows = fixtureRows();
    const before = structuredClone(rows);
    sortUnmatched(rows, "score");
    sortUnmatched(rows, "as_listed");
    filterUnmatched(rows, { ...NO_FILTER, hideNoCandidates: true });
    filterUnmatched(rows, {
      rule: "review_no_hint",
      source: "video",
      hideNoCandidates: false,
    });
    unmatchedFacets(rows);
    expect(rows).toEqual(before);
  });
});

describe("criterion 6: sortUnmatched as_listed keeps the input order", () => {
  it("returns the fixture rows in input order", () => {
    const rows = fixtureRows();
    expect(sortUnmatched(rows, "as_listed")).toEqual(rows);
  });

  it("keeps an order that is not by score or id", () => {
    const rows = [
      row({ id: 5, match_score: 0 }),
      row({ id: 1, match_score: null }),
      row({ id: 9, match_score: 100 }),
    ];
    expect(ids(sortUnmatched(rows, "as_listed"))).toEqual([5, 1, 9]);
  });
});

// ---------------------------------------------------------------------------
// Sweeps: every filter combination and both sorts, against a plain reading of
// the spec, over the fixture and over rows shaped like the live table.

/** Live rule x source counts of unmatched mentions, 2026-12-09 (read-only). */
const LIVE_SHAPE: Array<
  [rule: string, source: string, count: number, scores: number[]]
> = [
  ["review_no_candidates", "reddit", 90, [0, 100]],
  ["review_no_hint", "video", 38, [0, 31.58, 100]],
  ["review_no_candidates", "blog", 28, [0]],
  ["review_no_hint", "reddit", 20, [0, 81.82, 100]],
  ["review_chain", "blog", 19, [27.27, 80, 100]],
  ["review_borough_only", "reddit", 16, [33.33, 91, 100]],
  ["review_ambiguous", "reddit", 16, [23.08, 66.67, 100]],
  ["review_chain", "reddit", 14, [80, 84.21, 100]],
  ["review_no_candidates", "video", 9, [0]],
  ["review_ambiguous", "blog", 8, [50, 100]],
  ["review_borough_only", "blog", 5, [80, 100]],
  ["review_ambiguous", "video", 4, [47.06, 100]],
  ["review_chain", "video", 4, [83.33, 100]],
  ["review_address_conflict", "blog", 2, [100]],
  ["review_generic_name", "reddit", 2, [100]],
];

function liveShapedRows(): UnmatchedRow[] {
  const rows: UnmatchedRow[] = [];
  let k = 0;
  for (const [rule, source, count, scores] of LIVE_SHAPE) {
    for (let i = 0; i < count; i++) {
      // Ids scattered (not in score or input order) so ties test the id rule.
      const id = 10 + ((k * 7919) % 2003);
      rows.push(
        row(
          {
            id,
            match_score: scores[i % scores.length]!,
            match_reasons: { rule },
          },
          { source_type: source },
        ),
      );
      k++;
    }
  }
  // A few made-up odd rows the schema allows but live does not hold yet.
  rows.push(row({ id: 3001, match_score: null }, { source_type: "video" }));
  rows.push(
    row(
      {
        id: 3002,
        match_score: null,
        match_reasons: { rule: NO_CANDIDATES_RULE },
      },
      null,
    ),
  );
  rows.push(row({ id: 3003, match_score: 0 }, null));
  return rows;
}

function sweep(label: string, make: () => UnmatchedRow[]) {
  describe(`sweep: ${label}`, () => {
    const rows = make();
    const facets = unmatchedFacets(rows);

    it("facets count every row once and every documented row once", () => {
      expect(facets.rules.reduce((s, f) => s + f.count, 0)).toBe(rows.length);
      expect(facets.sources.reduce((s, f) => s + f.count, 0)).toBe(
        rows.filter((r) => r.document !== undefined).length,
      );
      for (const list of [facets.rules, facets.sources]) {
        for (let i = 1; i < list.length; i++) {
          const [a, b] = [list[i - 1]!, list[i]!];
          expect(
            a.count > b.count || (a.count === b.count && a.value < b.value),
          ).toBe(true);
        }
      }
    });

    it("every filter combination equals the spec's predicate, in order", () => {
      const rulesToTry = [null, ...facets.rules.map((f) => f.value), "absent"];
      const sourcesToTry = [
        null,
        ...facets.sources.map((f) => f.value),
        "absent",
      ];
      for (const rule of rulesToTry) {
        for (const source of sourcesToTry) {
          for (const hideNoCandidates of [false, true]) {
            const got = filterUnmatched(rows, {
              rule,
              source,
              hideNoCandidates,
            });
            const want = rows.filter(
              (r) =>
                (rule === null || ruleOf(r) === rule) &&
                (source === null || r.document?.source_type === source) &&
                !(hideNoCandidates && ruleOf(r) === NO_CANDIDATES_RULE),
            );
            expect(
              ids(got),
              JSON.stringify({ rule, source, hideNoCandidates }),
            ).toEqual(ids(want));
            if (hideNoCandidates) {
              expect(got.some((r) => ruleOf(r) === NO_CANDIDATES_RULE)).toBe(
                false,
              );
            }
          }
        }
      }
    });

    it("every facet option is reachable: filtering by it gives its count", () => {
      for (const f of facets.rules) {
        expect(
          filterUnmatched(rows, { ...NO_FILTER, rule: f.value }),
        ).toHaveLength(f.count);
      }
      for (const f of facets.sources) {
        expect(
          filterUnmatched(rows, { ...NO_FILTER, source: f.value }),
        ).toHaveLength(f.count);
      }
    });

    it("score sort is a permutation, highest first, nulls last, ties by id", () => {
      const sorted = sortUnmatched(rows, "score");
      expect(sorted).toHaveLength(rows.length);
      expect(new Set(sorted)).toEqual(new Set(rows));
      for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1]!.mention;
        const b = sorted[i]!.mention;
        if (a.match_score === null) {
          expect(b.match_score).toBeNull();
          expect(a.id).toBeLessThan(b.id);
        } else if (b.match_score !== null) {
          expect(a.match_score).toBeGreaterThanOrEqual(b.match_score);
          if (a.match_score === b.match_score) expect(a.id).toBeLessThan(b.id);
        }
      }
    });

    it("as_listed is the identity order; nothing is mutated", () => {
      const before = structuredClone(rows);
      expect(sortUnmatched(rows, "as_listed")).toEqual(rows);
      sortUnmatched(rows, "score");
      filterUnmatched(rows, { ...NO_FILTER, hideNoCandidates: true });
      unmatchedFacets(rows);
      expect(rows).toEqual(before);
    });
  });
}

sweep("the committed fixture", fixtureRows);
sweep("rows shaped like the 275 live unmatched mentions", liveShapedRows);
