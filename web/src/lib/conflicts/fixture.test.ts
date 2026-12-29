// @vitest-environment node
//
// Task 105, acceptance criterion 1, and the sweep over real rows:
// `computeConflicts` run on `fixtures/dataset.json`, the committed snapshot of
// real rows (47 cafes, 72 live mentions, 9 pending match reviews). The file is
// read from disk; no table is read here.
//
// The expected lists below were worked out by hand from the snapshot of
// 2026-12-08, plus the cafes added on 2026-12-28. If a new snapshot is taken they change with it (see
// `fixtures/README.md`). The contract is described in `rules.test.ts`.
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../tests/helpers/rows";
import { COMPARABLE_ATTRIBUTES, LOW_MATCH_SCORE } from "./config";
import { computeConflicts } from "./index";

const fixture = loadFixture();
const run = () => computeConflicts(fixture);

const sorted = <T>(list: readonly T[]): T[] => [...list].sort();
const byNumber = (list: readonly number[]): number[] =>
  [...list].sort((a, b) => a - b);

/** Criterion 1: the seven pairs, as "cafe:attribute". */
const EXPECTED_PAIRS = [
  "1049:wifi",
  "1201:laptop_friendly",
  "1599:laptop_policy",
  "3194:wifi",
  "417:wifi",
  "608:crowding",
  "739:outlets",
];

/** Newer and older value of each pair, with the day of its latest evidence. */
const EXPECTED_NEWER_OLDER: Array<{
  pair: string;
  newer: [value: string, day: string];
  older: [value: string, day: string];
}> = [
  {
    pair: "417:wifi",
    newer: ["good", "2026-11-21"],
    older: ["available", "2025-11-13"],
  },
  {
    pair: "608:crowding",
    newer: ["busy", "2026-11-13"],
    older: ["packed", "2025-08-22"],
  },
  {
    pair: "739:outlets",
    newer: ["none", "2025-08-22"],
    older: ["few", "2025-06-27"],
  },
  {
    // "weekdays_only" is said twice (2025-03-06 and 2024-07-31): the later one.
    pair: "1049:wifi",
    newer: ["available", "2025-06-27"],
    older: ["weekdays_only", "2025-03-06"],
  },
  {
    pair: "1201:laptop_friendly",
    newer: ["yes", "2024-12-18"],
    older: ["limited", "2024-11-21"],
  },
  {
    pair: "1599:laptop_policy",
    newer: ["no_laptops", "2024-11-21"],
    older: ["time_limit", "2023-01-29"],
  },
  {
    pair: "3194:wifi",
    newer: ["good", "2025-06-27"],
    older: ["available", "2024-07-31"],
  },
];

/** Mentions whose top two candidate name scores are within 10 points. */
const CLOSE_CANDIDATE_MENTIONS = [
  80, 82, 86, 87, 107, 108, 170, 201, 207, 418, 489, 490, 507, 533, 611, 741,
  760, 2919,
];
/** 542 is `review_address_conflict`, 571 is `review_street_conflict`. */
const SOURCES_DISAGREE_MENTIONS = [542, 571];
/** Unmatched mentions with any doubt reason; 92, 206, 224 and 551 have none. */
const UNMATCHED_WITH_DOUBT = [
  52, 60, 78, 80, 82, 84, 86, 87, 104, 107, 108, 159, 170, 201, 207, 337, 384,
  418, 480, 542, 567, 586, 588, 594, 603, 644, 741, 760,
];
/** Candidate cafes of the nine pending reviews; 798 and 3438 have no mention. */
const CAFES_WITH_PENDING_REVIEW = [142, 417, 478, 568, 798, 1049, 1181, 3438];
/** By a mention (417, 608, 611, 739, 1599) or by a pending review. */
const CAFES_WITH_IDENTITY_DOUBT = [
  142, 417, 478, 568, 608, 611, 739, 798, 1049, 1181, 1599, 3438,
];
const CAFES_WITH_ANY_CONFLICT = [
  142, 417, 478, 568, 608, 611, 739, 798, 1049, 1181, 1201, 1599, 3194, 3438,
];

function disagreements() {
  return [...run().byCafe.values()].flatMap((cafe) => cafe.disagreements);
}

describe("criterion 1: attribute disagreement on the fixture", () => {
  it("reports exactly the seven known (cafe, attribute) pairs", () => {
    const pairs = disagreements().map((d) => `${d.cafe_id}:${d.attribute}`);
    expect(sorted(pairs)).toEqual(EXPECTED_PAIRS);
  });

  it("gives the kind to exactly those seven cafes, so not to cafe 568", () => {
    const result = run();
    const flagged = [...result.byCafe.values()]
      .filter((cafe) => cafe.kinds.includes("attribute_disagreement"))
      .map((cafe) => cafe.cafe_id);
    expect(byNumber(flagged)).toEqual([417, 608, 739, 1049, 1201, 1599, 3194]);
    // 568 differs only on what_to_order; it is listed for its pending review.
    expect(result.byCafe.get(568)?.disagreements).toEqual([]);
    expect(result.byCafe.get(568)?.kinds).toEqual(["identity_doubt"]);
  });

  it("does not report the vibe, best_times or what_to_order differences", () => {
    const comparable = new Set<string>(COMPARABLE_ATTRIBUTES);
    for (const found of disagreements()) {
      expect(comparable.has(found.attribute)).toBe(true);
    }
    const of = (cafeId: number) =>
      run()
        .byCafe.get(cafeId)!
        .disagreements.map((d) => d.attribute);
    expect(of(608)).toEqual(["crowding"]);
    expect(of(1049)).toEqual(["wifi"]);
    expect(of(3194)).toEqual(["wifi"]);
  });

  it("carries the values and the evidence rows of each side", () => {
    const wifi1049 = run().byCafe.get(1049)!.disagreements[0]!;
    expect(sorted(wifi1049.values)).toEqual(["available", "weekdays_only"]);
    const side = (value: string) =>
      byNumber(
        wifi1049.sides
          .find((candidate) => candidate.value === value)!
          .evidence.map((row) => row.mention_id),
      );
    expect(side("available")).toEqual([512]);
    expect(side("weekdays_only")).toEqual([575, 615]);
  });

  it("sweep: every side has evidence, of that cafe and attribute, and no row is on two sides", () => {
    const found = disagreements();
    expect(found).toHaveLength(7);
    for (const disagreement of found) {
      expect(disagreement.values.length).toBeGreaterThanOrEqual(2);
      expect(new Set(disagreement.values).size).toBe(
        disagreement.values.length,
      );
      expect(sorted(disagreement.sides.map((side) => side.value))).toEqual(
        sorted(disagreement.values),
      );
      const seen = new Set<number>();
      for (const side of disagreement.sides) {
        expect(side.evidence.length).toBeGreaterThanOrEqual(1);
        for (const row of side.evidence) {
          expect(row.cafe_id).toBe(disagreement.cafe_id);
          expect(row.attribute).toBe(disagreement.attribute);
          expect(seen.has(row.mention_id)).toBe(false);
          seen.add(row.mention_id);
        }
      }
    }
  });
});

describe("newer contradicts older on the fixture", () => {
  it("every one of the seven pairs has a newer and an older value with their dates", () => {
    const found = new Map(
      [...run().byCafe.values()]
        .flatMap((cafe) => cafe.newerOlder)
        .map((pair) => [`${pair.cafe_id}:${pair.attribute}`, pair]),
    );
    expect(sorted([...found.keys()])).toEqual(EXPECTED_PAIRS);
    for (const expected of EXPECTED_NEWER_OLDER) {
      const pair = found.get(expected.pair)!;
      expect([pair.newer.value, pair.newer.date.slice(0, 10)]).toEqual(
        expected.newer,
      );
      expect(
        pair.older.map((side) => [side.value, side.date?.slice(0, 10)]),
      ).toEqual([expected.older]);
    }
  });

  it("gives the kind to the same seven cafes", () => {
    const flagged = [...run().byCafe.values()]
      .filter((cafe) => cafe.kinds.includes("newer_contradicts_older"))
      .map((cafe) => cafe.cafe_id);
    expect(byNumber(flagged)).toEqual([417, 608, 739, 1049, 1201, 1599, 3194]);
  });
});

describe("identity doubt on the fixture", () => {
  /** Reasons per mention id over every cafe and the unmatched list. */
  function reasonsByMention(): Map<number, string[]> {
    const result = run();
    const doubts = [
      ...[...result.byCafe.values()].flatMap((cafe) => cafe.identity.mentions),
      ...result.unmatchedMentions,
    ];
    return new Map(doubts.map((doubt) => [doubt.mention_id, doubt.reasons]));
  }

  function mentionsWith(reason: string): number[] {
    return byNumber(
      [...reasonsByMention()]
        .filter(([, reasons]) => reasons.includes(reason))
        .map(([id]) => id),
    );
  }

  it("sweep: low_score is on every mention scored under 80 or unscored, and on no other", () => {
    const expected = fixture.mentions
      .filter(
        (mention) =>
          mention.match_score === null || mention.match_score < LOW_MATCH_SCORE,
      )
      .map((mention) => mention.id);
    expect(expected).toHaveLength(18);
    expect(mentionsWith("low_score")).toEqual(byNumber(expected));
  });

  it("sweep: close_candidates is on exactly the mentions whose top two name scores are within 10", () => {
    // Includes 108, whose first candidate is a legacy row with no name_score.
    expect(mentionsWith("close_candidates")).toEqual(CLOSE_CANDIDATE_MENTIONS);
  });

  it("sweep: sources_disagree is on exactly the two mentions with a source conflict rule", () => {
    expect(mentionsWith("sources_disagree")).toEqual(SOURCES_DISAGREE_MENTIONS);
  });

  it("lists exactly the unmatched mentions that have a reason, and none under a cafe", () => {
    const result = run();
    expect(
      byNumber(result.unmatchedMentions.map((doubt) => doubt.mention_id)),
    ).toEqual(UNMATCHED_WITH_DOUBT);
    for (const doubt of result.unmatchedMentions) {
      expect(doubt.cafe_id).toBeNull();
      expect(doubt.reasons.length).toBeGreaterThanOrEqual(1);
    }
    const unmatchedIds = new Set(
      fixture.mentions
        .filter((mention) => mention.cafe_id === null)
        .map((mention) => mention.id),
    );
    for (const cafe of result.byCafe.values()) {
      for (const doubt of cafe.identity.mentions) {
        expect(unmatchedIds.has(doubt.mention_id)).toBe(false);
        expect(doubt.cafe_id).toBe(cafe.cafe_id);
      }
    }
  });

  it("gives sources_disagree to every candidate cafe of a pending review, with the rows behind it", () => {
    const result = run();
    for (const cafeId of CAFES_WITH_PENDING_REVIEW) {
      const cafe = result.byCafe.get(cafeId)!;
      expect(cafe.identity.reasons).toContain("sources_disagree");
      expect(cafe.identity.reviews.length).toBeGreaterThanOrEqual(1);
      for (const row of cafe.identity.reviews) {
        expect(row.candidate_cafe_id).toBe(cafeId);
        expect(row.status).toBe("pending");
      }
    }
    // Cafe 142 is the candidate of two pending rows.
    expect(
      byNumber(result.byCafe.get(142)!.identity.reviews.map((row) => row.id)),
    ).toEqual([715, 1492]);
    const reviewsListed = [...result.byCafe.values()].flatMap(
      (cafe) => cafe.identity.reviews,
    );
    expect(reviewsListed).toHaveLength(9);
  });

  it("gives identity_doubt to exactly the cafes with a doubted mention or a pending review", () => {
    const flagged = [...run().byCafe.values()]
      .filter((cafe) => cafe.kinds.includes("identity_doubt"))
      .map((cafe) => cafe.cafe_id);
    expect(byNumber(flagged)).toEqual(CAFES_WITH_IDENTITY_DOUBT);
    // 1599 gets it from mention 571 alone (review_street_conflict).
    expect(run().byCafe.get(1599)!.identity.reasons).toEqual([
      "sources_disagree",
    ]);
  });
});

describe("the whole result on the fixture", () => {
  it("holds exactly the cafes with a conflict; clean and unmentioned cafes are absent", () => {
    const result = run();
    expect(byNumber([...result.byCafe.keys()])).toEqual(
      CAFES_WITH_ANY_CONFLICT,
    );
    // 980 has one clean matched mention; 20 has no mention and no review.
    expect(result.byCafe.has(980)).toBe(false);
    expect(result.byCafe.has(20)).toBe(false);
  });

  it("sweep: each entry's kinds say exactly what its details hold", () => {
    for (const [cafeId, cafe] of run().byCafe) {
      expect(cafe.cafe_id).toBe(cafeId);
      expect(cafe.kinds.length).toBeGreaterThanOrEqual(1);
      expect(new Set(cafe.kinds).size).toBe(cafe.kinds.length);
      expect(cafe.kinds.includes("attribute_disagreement")).toBe(
        cafe.disagreements.length > 0,
      );
      expect(cafe.kinds.includes("newer_contradicts_older")).toBe(
        cafe.newerOlder.length > 0,
      );
      expect(cafe.kinds.includes("identity_doubt")).toBe(
        cafe.identity.reasons.length > 0,
      );
      expect(sorted(cafe.identity.reasons)).toEqual(
        sorted([
          ...new Set([
            ...cafe.identity.mentions.flatMap((doubt) => doubt.reasons),
            ...(cafe.identity.reviews.length > 0 ? ["sources_disagree"] : []),
          ]),
        ]),
      );
    }
  });
});
