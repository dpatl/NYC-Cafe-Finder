// @vitest-environment node
//
// Task 105: the three conflict rules as pure functions (acceptance criteria 2
// to 8, on synthetic rows). Criterion 1 and the real-data sweep are in
// `fixture.test.ts`.
//
// Expected from the implementation, in `web/src/lib/conflicts/`:
//
//   config.ts
//     COMPARABLE_ATTRIBUTES: readonly string[]   the 14 names in the spec
//     LOW_MATCH_SCORE = 80                       0 to 100 scale
//     CLOSE_CANDIDATE_GAP = 10                   name_score points
//     SOURCE_CONFLICT_RULES: readonly string[]   the 3 rule names in the spec
//
//   index.ts
//     computeConflicts(dataset: Dataset): {
//       byCafe: Map<number, CafeConflicts>;
//       unmatchedMentions: MentionDoubt[];
//     }
//
//   type ConflictKind =
//     "attribute_disagreement" | "identity_doubt" | "newer_contradicts_older";
//   type DoubtReason = "low_score" | "close_candidates" | "sources_disagree";
//
//   interface CafeConflicts {
//     cafe_id: number;
//     kinds: ConflictKind[];                  // never empty
//     disagreements: AttributeDisagreement[]; // rule 1
//     newerOlder: NewerOlder[];               // rule 2
//     identity: {                             // rule 3, always present
//       reasons: DoubtReason[];               // union over mentions + reviews
//       mentions: MentionDoubt[];             // only mentions with a reason
//       reviews: MatchReview[];               // the pending rows behind it
//     };
//   }
//   interface AttributeDisagreement {
//     cafe_id: number; attribute: string;
//     values: string[];                       // normalised, distinct
//     sides: { value: string; evidence: EvidenceRow[] }[]; // one per value
//   }
//   interface NewerOlder {
//     cafe_id: number; attribute: string;
//     newer: { value: string; date: string }; // date = published_at as stored
//     older: { value: string; date: string | null }[];
//   }
//   interface MentionDoubt {
//     mention_id: number; cafe_id: number | null; reasons: DoubtReason[];
//   }
//
// `EvidenceRow` is the type from `src/lib/data/derive.ts`. A cafe is in
// `byCafe` only when it has at least one kind. The order of `kinds`,
// `values`, `sides`, `older` and `reasons` is not tested.
import { describe, expect, it } from "vitest";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  entry,
  mentionRow,
} from "../../../tests/helpers/rows";
import { makeDataset } from "../data/testing";
import type {
  AttributeValue,
  Dataset,
  MatchCandidate,
  MatchReview,
  Mention,
  SourceDocument,
} from "../data/types";
import {
  CLOSE_CANDIDATE_GAP,
  COMPARABLE_ATTRIBUTES,
  LOW_MATCH_SCORE,
  SOURCE_CONFLICT_RULES,
} from "./config";
import { computeConflicts } from "./index";

type Result = ReturnType<typeof computeConflicts>;

const CAFE = 1;
const OTHER_CAFE = 2;
const EMPTY_CAFE = 3;

/** Document ids used below, with the dates of criterion 3. */
const DOC_JUNE = 10;
const DOC_AUGUST = 11;
const DOC_JUNE_AGAIN = 12;
const DOC_NO_DATE_A = 13;
const DOC_NO_DATE_B = 14;
const DOC_2024 = 15;
const DOC_2026 = 16;
const DOC_MISSING = 999;
const JUNE = "2025-06-27T10:38:17+00:00";
const AUGUST = "2025-08-22T17:27:24+00:00";
const Y2024 = "2024-07-31T16:12:38+00:00";
// A fraction of a second, as review documents carry in the real data.
const Y2026 = "2026-11-21T17:31:12.665+00:00";

const DOCUMENTS: SourceDocument[] = [
  documentRow({ id: DOC_JUNE, published_at: JUNE }),
  documentRow({ id: DOC_AUGUST, published_at: AUGUST }),
  documentRow({ id: DOC_JUNE_AGAIN, published_at: JUNE }),
  documentRow({ id: DOC_NO_DATE_A, published_at: null }),
  documentRow({ id: DOC_NO_DATE_B, published_at: null }),
  documentRow({ id: DOC_2024, published_at: Y2024 }),
  documentRow({ id: DOC_2026, published_at: Y2026 }),
];

function dataset(
  mentions: Mention[],
  matchReviews: MatchReview[] = [],
): Dataset {
  return makeDataset({
    cafes: [
      cafeRow({ id: CAFE, name: "CAFE ONE" }),
      cafeRow({ id: OTHER_CAFE, name: "CAFE TWO" }),
      cafeRow({ id: EMPTY_CAFE, name: "CAFE THREE" }),
    ],
    creators: [],
    documents: DOCUMENTS,
    mentions,
    matchReviews,
  });
}

/**
 * A matched mention with no identity doubt (score 100, harmless rule, no
 * candidates) that says the given attribute values.
 */
function said(
  id: number,
  values: Record<string, AttributeValue>,
  overrides: Partial<Mention> = {},
): Mention {
  return mentionRow({
    id,
    cafe_id: CAFE,
    document_id: DOC_JUNE,
    attributes: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        entry(value, `quote ${id}`),
      ]),
    ),
    ...overrides,
  });
}

function candidates(...scores: Array<number | null | undefined>) {
  return scores.map((name_score, index): MatchCandidate => ({
    // Ids far outside the dataset: candidates often do not resolve.
    cafe_id: 900000 + index,
    name: `CANDIDATE ${index}`,
    ...(name_score === undefined ? {} : { name_score }),
    distance_m: null,
  }));
}

function review(overrides: Partial<MatchReview> = {}): MatchReview {
  return {
    id: 5000,
    source: "overture",
    source_id: "synthetic-5000",
    candidate_cafe_id: CAFE,
    score: 100,
    reasons: { rule: "review_name_distance", best_cafe_id: 987654 },
    status: "pending",
    ...overrides,
  };
}

const sorted = <T>(list: readonly T[]): T[] => [...list].sort();

function allDisagreements(result: Result) {
  return [...result.byCafe.values()].flatMap((cafe) => cafe.disagreements);
}

function allNewerOlder(result: Result) {
  return [...result.byCafe.values()].flatMap((cafe) => cafe.newerOlder);
}

/** Reasons per mention id, over every cafe and the unmatched list. */
function doubtReasons(result: Result): Map<number, string[]> {
  const found = new Map<number, string[]>();
  const doubts = [
    ...[...result.byCafe.values()].flatMap((cafe) => cafe.identity.mentions),
    ...result.unmatchedMentions,
  ];
  for (const doubt of doubts) {
    expect(found.has(doubt.mention_id)).toBe(false);
    found.set(doubt.mention_id, sorted(doubt.reasons));
  }
  return found;
}

/** The reasons of one mention computed alone; [] when it has no doubt. */
function reasonsOf(mention: Mention): string[] {
  return (
    doubtReasons(computeConflicts(dataset([mention]))).get(mention.id) ?? []
  );
}

function kindsOf(result: Result, cafeId: number): string[] {
  return sorted(result.byCafe.get(cafeId)?.kinds ?? []);
}

describe("config: explicit lists and thresholds", () => {
  it("lists exactly the comparable attributes of the spec", () => {
    expect(sorted(COMPARABLE_ATTRIBUTES)).toEqual(
      sorted([
        "wifi",
        "outlets",
        "laptop_friendly",
        "laptop_policy",
        "noise",
        "crowding",
        "seating",
        "open_late",
        "opens",
        "closes",
        "bathroom",
        "wifi_password_required",
        "price",
        "time_limit_minutes",
      ]),
    );
  });

  it("has the thresholds and the source conflict rules of the spec", () => {
    expect(LOW_MATCH_SCORE).toBe(80);
    expect(CLOSE_CANDIDATE_GAP).toBe(10);
    expect(sorted(SOURCE_CONFLICT_RULES)).toEqual([
      "review_address_conflict",
      "review_other_branch",
      "review_street_conflict",
    ]);
  });
});

describe("criterion 2: attribute disagreement on normalised values", () => {
  it.each<[string, AttributeValue, AttributeValue]>([
    ['"Good " and "good"', "Good ", "good"],
    ['"yes" and true', "yes", true],
    ['"no" and false', "no", false],
    ['" YES\\t" and true', " YES\t", true],
    ["120 and the string 120", 120, " 120 "],
    ["accented upper case with a no-break space", "LIMITÉ ", "limité"],
    ["the same value twice", "available", "available"],
  ])("%s give no disagreement", (_label, first, second) => {
    const result = computeConflicts(
      dataset([said(1, { wifi: first }), said(2, { wifi: second })]),
    );
    expect(allDisagreements(result)).toEqual([]);
    expect(result.byCafe.has(CAFE)).toBe(false);
  });

  it('"yes" and "no" give one disagreement with both values and one evidence row on each side', () => {
    const result = computeConflicts(
      dataset([said(1, { wifi: "yes" }), said(2, { wifi: "no" })]),
    );
    const found = allDisagreements(result);
    expect(found).toHaveLength(1);
    const only = found[0]!;
    expect(only.cafe_id).toBe(CAFE);
    expect(only.attribute).toBe("wifi");
    expect(sorted(only.values)).toEqual(["no", "yes"]);
    expect(only.sides).toHaveLength(2);
    const yes = only.sides.find((side) => side.value === "yes")!;
    const no = only.sides.find((side) => side.value === "no")!;
    expect(yes.evidence.map((row) => row.mention_id)).toEqual([1]);
    expect(no.evidence.map((row) => row.mention_id)).toEqual([2]);
    expect(yes.evidence[0]).toMatchObject({
      cafe_id: CAFE,
      attribute: "wifi",
      quote: "quote 1",
      published_at: JUNE,
    });
    expect(kindsOf(result, CAFE)).toContain("attribute_disagreement");
    expect(result.byCafe.get(CAFE)!.cafe_id).toBe(CAFE);
  });

  it("puts every mention that agrees on the same side, under the normalised value", () => {
    const result = computeConflicts(
      dataset([
        said(1, { laptop_friendly: true }),
        said(2, { laptop_friendly: "Yes " }),
        said(3, { laptop_friendly: false }),
      ]),
    );
    const found = allDisagreements(result);
    expect(found).toHaveLength(1);
    expect(sorted(found[0]!.values)).toEqual(["no", "yes"]);
    const yes = found[0]!.sides.find((side) => side.value === "yes")!;
    const no = found[0]!.sides.find((side) => side.value === "no")!;
    expect(sorted(yes.evidence.map((row) => row.mention_id))).toEqual([1, 2]);
    expect(no.evidence.map((row) => row.mention_id)).toEqual([3]);
  });

  it("compares numbers as strings", () => {
    const result = computeConflicts(
      dataset([
        said(1, { time_limit_minutes: 120 }),
        said(2, { time_limit_minutes: 90 }),
      ]),
    );
    expect(allDisagreements(result).map((d) => sorted(d.values))).toEqual([
      ["120", "90"],
    ]);
  });

  it("compares literally: a value that is a prefix of another still disagrees", () => {
    const result = computeConflicts(
      dataset([
        said(1, { wifi: "weekdays" }),
        said(2, { wifi: "weekdays_only" }),
      ]),
    );
    expect(allDisagreements(result).map((d) => sorted(d.values))).toEqual([
      ["weekdays", "weekdays_only"],
    ]);
  });

  it("reports each comparable attribute on its own", () => {
    const result = computeConflicts(
      dataset([
        said(1, { wifi: "good", outlets: "few", noise: "quiet" }),
        said(2, { wifi: "none", outlets: "many", noise: "Quiet" }),
      ]),
    );
    expect(sorted(allDisagreements(result).map((d) => d.attribute))).toEqual([
      "outlets",
      "wifi",
    ]);
  });

  it("never compares an attribute outside the list, including a new key", () => {
    const result = computeConflicts(
      dataset([
        said(1, {
          vibe: ["cozy"],
          what_to_order: ["cookie"],
          best_times: "weekdays",
          food: "light_menu",
          seating_types: ["couches"],
          pet_friendly: "yes",
          WIFI: "good",
        }),
        said(2, {
          vibe: ["bright"],
          what_to_order: ["cookies"],
          best_times: "right at opening",
          food: "full_menu",
          seating_types: ["bar stools"],
          pet_friendly: "no",
          WIFI: "none",
        }),
      ]),
    );
    expect(allDisagreements(result)).toEqual([]);
    expect(result.byCafe.size).toBe(0);
  });

  it("does not compare across cafes or among unmatched mentions", () => {
    const result = computeConflicts(
      dataset([
        said(1, { wifi: "good" }),
        said(2, { wifi: "none" }, { cafe_id: OTHER_CAFE }),
        said(3, { wifi: "slow" }, { cafe_id: null }),
        said(4, { wifi: "fast" }, { cafe_id: null }),
      ]),
    );
    expect(allDisagreements(result)).toEqual([]);
    expect(result.byCafe.size).toBe(0);
    expect(result.unmatchedMentions).toEqual([]);
  });

  it("gives nothing for a single mention or an empty dataset", () => {
    expect(
      computeConflicts(dataset([said(1, { wifi: "good" })])).byCafe.size,
    ).toBe(0);
    const empty = computeConflicts(
      makeDataset({
        cafes: [],
        creators: [],
        documents: [],
        mentions: [],
        matchReviews: [],
      }),
    );
    expect(empty.byCafe.size).toBe(0);
    expect(empty.unmatchedMentions).toEqual([]);
  });

  it("does not throw on odd values of a comparable attribute", () => {
    const odd = dataset([
      said(1, { wifi: ["good", "fast"], outlets: "", noise: "   " }),
      said(2, { wifi: "good", outlets: "few", noise: "​" }),
      said(3, { wifi: [], price: 0 }),
      said(4, { price: -1.5 }, { document_id: DOC_MISSING }),
    ]);
    expect(() => computeConflicts(odd)).not.toThrow();
  });
});

describe("criterion 3: newer contradicts older", () => {
  it('"few" (2025-06-27) and "none" (2025-08-22): newer is "none", older is "few", each with its date', () => {
    const result = computeConflicts(
      dataset([
        said(1, { outlets: "few" }, { document_id: DOC_JUNE }),
        said(2, { outlets: "none" }, { document_id: DOC_AUGUST }),
      ]),
    );
    const found = allNewerOlder(result);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      cafe_id: CAFE,
      attribute: "outlets",
      newer: { value: "none", date: AUGUST },
      older: [{ value: "few", date: JUNE }],
    });
    expect(found[0]!.newer.date.startsWith("2025-08-22")).toBe(true);
    expect(kindsOf(result, CAFE)).toEqual([
      "attribute_disagreement",
      "newer_contradicts_older",
    ]);
  });

  it.each<[string, number, number]>([
    ["equal dates", DOC_JUNE, DOC_JUNE_AGAIN],
    ["a null date on both", DOC_NO_DATE_A, DOC_NO_DATE_B],
    ["both documents missing from the dataset", DOC_MISSING, DOC_MISSING + 1],
  ])("%s: a disagreement but no newer/older result", (_label, docA, docB) => {
    const result = computeConflicts(
      dataset([
        said(1, { outlets: "few" }, { document_id: docA }),
        said(2, { outlets: "none" }, { document_id: docB }),
      ]),
    );
    expect(allDisagreements(result)).toHaveLength(1);
    expect(allNewerOlder(result)).toEqual([]);
    expect(kindsOf(result, CAFE)).toEqual(["attribute_disagreement"]);
  });

  it("dates a value by the latest of its evidence, not the first", () => {
    const result = computeConflicts(
      dataset([
        said(1, { outlets: "few" }, { document_id: DOC_2024 }),
        said(2, { outlets: "none" }, { document_id: DOC_AUGUST }),
        said(3, { outlets: "Few" }, { document_id: DOC_2026 }),
      ]),
    );
    expect(allNewerOlder(result)).toHaveLength(1);
    expect(allNewerOlder(result)[0]).toMatchObject({
      newer: { value: "few", date: Y2026 },
      older: [{ value: "none", date: AUGUST }],
    });
  });

  it("with three values, the latest is newer and the other two are older", () => {
    const result = computeConflicts(
      dataset([
        said(1, { wifi: "slow" }, { document_id: DOC_2024 }),
        said(2, { wifi: "good" }, { document_id: DOC_AUGUST }),
        said(3, { wifi: "available" }, { document_id: DOC_JUNE }),
      ]),
    );
    const found = allNewerOlder(result);
    expect(found).toHaveLength(1);
    expect(found[0]!.newer).toEqual({ value: "good", date: AUGUST });
    expect(
      [...found[0]!.older].sort((a, b) => a.value.localeCompare(b.value)),
    ).toEqual([
      { value: "available", date: JUNE },
      { value: "slow", date: Y2024 },
    ]);
  });

  it("gives one result per disagreeing attribute and none for attributes that agree", () => {
    const result = computeConflicts(
      dataset([
        said(1, { wifi: "good", noise: "quiet" }, { document_id: DOC_JUNE }),
        said(2, { wifi: "none", noise: "quiet" }, { document_id: DOC_AUGUST }),
      ]),
    );
    expect(allNewerOlder(result).map((pair) => pair.attribute)).toEqual([
      "wifi",
    ]);
  });
});

describe("criterion 4: low_score on the 0 to 100 scale", () => {
  it.each([[0], [79.99], [null]])("score %s gives low_score", (score) => {
    expect(reasonsOf(said(1, {}, { match_score: score }))).toEqual([
      "low_score",
    ]);
  });

  it.each([[80], [80.01], [100]])("score %s does not", (score) => {
    expect(reasonsOf(said(1, {}, { match_score: score }))).toEqual([]);
  });

  it("flags a matched mention under its cafe as identity_doubt", () => {
    const result = computeConflicts(
      dataset([said(1, {}, { match_score: 62.5 })]),
    );
    const cafe = result.byCafe.get(CAFE)!;
    expect(cafe.kinds).toEqual(["identity_doubt"]);
    expect(cafe.identity.reasons).toEqual(["low_score"]);
    expect(cafe.identity.mentions).toEqual([
      { mention_id: 1, cafe_id: CAFE, reasons: ["low_score"] },
    ]);
    expect(cafe.identity.reviews).toEqual([]);
    expect(result.unmatchedMentions).toEqual([]);
  });
});

describe("criterion 5: close_candidates", () => {
  it.each<[string, Array<number | null | undefined>]>([
    ["100 and 100", [100, 100]],
    ["a gap of exactly 10", [90, 80]],
    ["low scores that tie", [31.58, 31.58]],
    ["the top two close, a third far away", [100, 91, 20]],
    ["candidates not in score order", [69.23, 100, 100]],
    // Real shape: a legacy candidate without a score, then 87.5 and 80.
    ["a candidate with no name_score beside two close ones", [null, 87.5, 80]],
  ])("%s give the reason", (_label, scores) => {
    expect(
      reasonsOf(said(1, {}, { match_candidates: candidates(...scores) })),
    ).toEqual(["close_candidates"]);
  });

  it.each<[string, Array<number | null | undefined>]>([
    ["100 and 69.23", [100, 69.23]],
    ["a gap just over 10", [90, 79.99]],
    ["the top two far apart, the lower two close", [100, 60, 59]],
    ["a single candidate", [100]],
    ["an empty candidate list", []],
    ["one scored candidate and one without a score", [100, null]],
    ["one scored candidate and one with the key absent", [100, undefined]],
  ])("%s do not", (_label, scores) => {
    expect(
      reasonsOf(said(1, {}, { match_candidates: candidates(...scores) })),
    ).toEqual([]);
  });

  it("null candidates do not", () => {
    expect(reasonsOf(said(1, {}, { match_candidates: null }))).toEqual([]);
  });
});

describe("criterion 6: sources_disagree", () => {
  it.each([
    ["review_address_conflict"],
    ["review_street_conflict"],
    ["review_other_branch"],
  ])("a mention with rule %s gives the reason", (rule) => {
    const mention = said(
      1,
      {},
      { match_reasons: { rule, other_cafe_id: 987654 } },
    );
    expect(reasonsOf(mention)).toEqual(["sources_disagree"]);
  });

  it.each([
    ["address_match"],
    ["review_ambiguous"],
    ["review_no_hint"],
    // Prefixes and supersets of the listed names, and a real review rule.
    ["review_address"],
    ["review_street"],
    ["review_other"],
    ["review_address_conflict_resolved"],
    [""],
  ])("a mention with rule %j does not", (rule) => {
    expect(reasonsOf(said(1, {}, { match_reasons: { rule } }))).toEqual([]);
  });

  it("a cafe with one pending review row as candidate_cafe_id gets the reason at cafe level", () => {
    const pending = review({ id: 5001, candidate_cafe_id: EMPTY_CAFE });
    const result = computeConflicts(dataset([], [pending]));
    const cafe = result.byCafe.get(EMPTY_CAFE)!;
    expect(cafe.kinds).toEqual(["identity_doubt"]);
    expect(cafe.identity.reasons).toEqual(["sources_disagree"]);
    expect(cafe.identity.reviews.map((row) => row.id)).toEqual([5001]);
    expect(cafe.identity.mentions).toEqual([]);
    expect(cafe.disagreements).toEqual([]);
    expect(cafe.newerOlder).toEqual([]);
    expect([...result.byCafe.keys()]).toEqual([EMPTY_CAFE]);
  });

  it.each([["accepted"], ["rejected"], ["merged"], [""]])(
    "a review row with status %j does not",
    (status) => {
      const result = computeConflicts(dataset([], [review({ status })]));
      expect(result.byCafe.size).toBe(0);
    },
  );

  it("keeps only the pending rows of a cafe, and does not put the reason on its mentions", () => {
    const result = computeConflicts(
      dataset(
        [said(1, { wifi: "good" })],
        [
          review({ id: 5001 }),
          review({ id: 5002, status: "accepted" }),
          review({ id: 5003 }),
          review({
            id: 5004,
            candidate_cafe_id: OTHER_CAFE,
            status: "rejected",
          }),
        ],
      ),
    );
    const cafe = result.byCafe.get(CAFE)!;
    expect(cafe.identity.reasons).toEqual(["sources_disagree"]);
    expect(sorted(cafe.identity.reviews.map((row) => row.id))).toEqual([
      5001, 5003,
    ]);
    expect(cafe.identity.mentions).toEqual([]);
    expect(result.byCafe.has(OTHER_CAFE)).toBe(false);
  });

  it("does not throw when a pending review or a candidate points outside the dataset", () => {
    const outside = dataset(
      [said(1, {}, { match_candidates: candidates(100, 100) })],
      [review({ candidate_cafe_id: 424242 })],
    );
    const result = computeConflicts(outside);
    expect(doubtReasons(result).get(1)).toEqual(["close_candidates"]);
  });
});

describe("identity doubt rolled up per cafe", () => {
  it("lists every reason on one mention", () => {
    const mention = said(
      1,
      {},
      {
        match_score: 50,
        match_candidates: candidates(50, 50),
        match_reasons: { rule: "review_street_conflict" },
      },
    );
    expect(reasonsOf(mention)).toEqual([
      "close_candidates",
      "low_score",
      "sources_disagree",
    ]);
  });

  it("unions the reasons of a cafe's mentions and reviews, and leaves clean mentions out", () => {
    const result = computeConflicts(
      dataset(
        [
          said(1, { wifi: "good" }, { match_score: 10 }),
          said(2, { wifi: "good" }, { match_candidates: candidates(100, 95) }),
          said(3, { wifi: "good" }),
          said(4, {}, { cafe_id: OTHER_CAFE, match_score: null }),
        ],
        [review({ id: 5001 })],
      ),
    );
    const cafe = result.byCafe.get(CAFE)!;
    expect(cafe.kinds).toEqual(["identity_doubt"]);
    expect(sorted(cafe.identity.reasons)).toEqual([
      "close_candidates",
      "low_score",
      "sources_disagree",
    ]);
    expect(
      [...cafe.identity.mentions].sort((a, b) => a.mention_id - b.mention_id),
    ).toEqual([
      { mention_id: 1, cafe_id: CAFE, reasons: ["low_score"] },
      { mention_id: 2, cafe_id: CAFE, reasons: ["close_candidates"] },
    ]);
    const other = result.byCafe.get(OTHER_CAFE)!;
    expect(other.identity.reasons).toEqual(["low_score"]);
    expect(other.identity.mentions.map((doubt) => doubt.mention_id)).toEqual([
      4,
    ]);
  });

  it("reports all three kinds on one cafe", () => {
    const result = computeConflicts(
      dataset([
        said(1, { wifi: "good" }, { document_id: DOC_JUNE, match_score: 0 }),
        said(2, { wifi: "none" }, { document_id: DOC_AUGUST }),
      ]),
    );
    expect(kindsOf(result, CAFE)).toEqual([
      "attribute_disagreement",
      "identity_doubt",
      "newer_contradicts_older",
    ]);
  });
});

describe("criterion 7: unmatched mentions and cafes with nothing", () => {
  it("an unmatched mention with score 0 is in unmatchedMentions and in no byCafe entry", () => {
    const result = computeConflicts(
      dataset([
        said(
          7,
          { wifi: "good" },
          {
            cafe_id: null,
            match_score: 0,
            match_reasons: { rule: "review_no_candidates" },
          },
        ),
      ]),
    );
    expect(result.unmatchedMentions).toEqual([
      { mention_id: 7, cafe_id: null, reasons: ["low_score"] },
    ]);
    expect(result.byCafe.size).toBe(0);
  });

  it("an unmatched mention with no doubt reason is not listed", () => {
    const result = computeConflicts(
      dataset([
        said(7, {}, { cafe_id: null, match_score: 82.35 }),
        said(8, {}, { cafe_id: null, match_candidates: candidates(100, 100) }),
        said(
          9,
          {},
          {
            cafe_id: null,
            match_reasons: { rule: "review_address_conflict" },
          },
        ),
      ]),
    );
    expect(
      result.unmatchedMentions
        .map((doubt) => [doubt.mention_id, doubt.reasons] as const)
        .sort((a, b) => a[0] - b[0]),
    ).toEqual([
      [8, ["close_candidates"]],
      [9, ["sources_disagree"]],
    ]);
    expect(result.byCafe.size).toBe(0);
  });

  it("a cafe with no mentions and no review rows is absent from byCafe", () => {
    const result = computeConflicts(
      dataset([said(1, { wifi: "yes" }), said(2, { wifi: "no" })]),
    );
    expect([...result.byCafe.keys()]).toEqual([CAFE]);
    expect(result.byCafe.has(EMPTY_CAFE)).toBe(false);
  });

  it("a cafe whose mentions agree and raise no doubt is absent too", () => {
    const result = computeConflicts(
      dataset([said(1, { wifi: "good" }), said(2, { wifi: "good" })]),
    );
    expect(result.byCafe.size).toBe(0);
  });
});

describe("pure function", () => {
  const mixed = (): Dataset =>
    dataset(
      [
        said(1, { wifi: "yes" }, { document_id: DOC_JUNE, match_score: 12 }),
        said(2, { wifi: "no" }, { document_id: DOC_AUGUST }),
        said(3, {}, { cafe_id: null, match_score: null }),
      ],
      [review()],
    );

  it("does not change its input", () => {
    const input = deepFreeze(mixed());
    const before = JSON.stringify(input);
    expect(() => computeConflicts(input)).not.toThrow();
    expect(JSON.stringify(input)).toBe(before);
  });

  it("gives the same result when run twice", () => {
    const input = mixed();
    const first = computeConflicts(input);
    const second = computeConflicts(input);
    expect([...second.byCafe.entries()]).toEqual([...first.byCafe.entries()]);
    expect(second.unmatchedMentions).toEqual(first.unmatchedMentions);
  });
});

describe("criterion 8: speed", () => {
  it("5,000 cafes and 600 mentions finish in under 1 second", () => {
    const big = makeDataset({ cafeCount: 5000 });
    const input: Dataset = { ...big, mentions: big.mentions.slice(0, 600) };
    expect(input.cafes).toHaveLength(5000);
    expect(input.mentions).toHaveLength(600);

    const started = performance.now();
    const result = computeConflicts(input);
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThan(1000);
    // The generated rows disagree on wifi and carry pending reviews, so a
    // function that did no work would not pass.
    expect(allDisagreements(result).length).toBeGreaterThan(0);
    expect(result.unmatchedMentions.length).toBeGreaterThan(0);
    expect(result.byCafe.size).toBeGreaterThan(700);
  });
});
