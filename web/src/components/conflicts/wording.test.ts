// @vitest-environment node
//
// Task 194: plain-words labels for all 23 match rule names in `ruleLabel()`
// (acceptance criteria 1 to 5 and 7; criterion 6 is the page test in
// `tests/conflicts-unmatched-filters.test.tsx`, criterion 8 is the full
// lint, typecheck and test run).
//
// Expected from the implementation (src/components/conflicts/wording.ts):
//   export const RULE_WORDS: Record<string, string>
//   export const KNOWN_RULES: readonly string[]   (the 23 names)
//   export function ruleLabel(rule: string): string
//     known (own property of RULE_WORDS)  -> RULE_WORDS[rule]
//     blank after trim                     -> "Other match rule (none recorded)"
//     anything else                        -> "Other match rule (<rule trimmed>)"
//   SOURCE_CONFLICT_WORDS and `reasonText` output unchanged.
//
// Real data: LIVE_RULE_COUNTS is every distinct `match_reasons->>'rule'` in
// `cafe_mentions` and `reasons->>'rule'` in `cafe_match_reviews`, with row
// counts, read with a read-only select on 2026-12-18. Only rule names and
// counts are copied; no row text. (23 superseded mentions have a null rule;
// the viewer never reads superseded rows, so null is not a rule name here.)
// `review_outside_area` was added by task 283: 30 live mentions and no review,
// read on 2026-12-28. The other counts are still those of 2026-12-18.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DoubtReason } from "@/lib/conflicts";
import type { Mention } from "@/lib/data/types";
import * as wording from "./wording";
import { RULE_WORDS, KNOWN_RULES, reasonText, ruleLabel } from "./wording";

const LIVE_RULE_COUNTS = {
  mentions: {
    review_no_candidates: 289,
    review_chain: 200,
    address_match: 157,
    name_in_neighborhood: 154,
    review_no_hint: 118,
    review_ambiguous: 115,
    review_borough_only: 88,
    review_other_branch: 30,
    street_match: 29,
    review_descriptive_name: 10,
    review_address_conflict: 9,
    review_street_conflict: 5,
    review_document: 3,
    review_generic_name: 2,
    review_outside_area: 30, // read on 2026-12-28 (task 283)
  },
  reviews: {
    review_low_confidence: 3359,
    review_name_distance: 619,
    review_address: 607,
    review_new_twin: 170,
    review_phone_distance: 96,
    review_phone_no_coordinates: 7,
    review_address_no_coordinates: 6,
    review_ambiguous_accept: 4,
  },
} as const;

/** The 23 names: 22 from the spec of task 194, one from task 283. */
const SPEC_RULES: readonly string[] = [
  ...Object.keys(LIVE_RULE_COUNTS.mentions),
  ...Object.keys(LIVE_RULE_COUNTS.reviews),
];

/** The pipeline file each rule's meaning is defined in (checked with grep). */
const RULE_SOURCE_FILE: Record<string, string> = {
  review_no_candidates: "pipeline/matching/mention_match.py",
  review_no_hint: "pipeline/matching/mention_match.py",
  review_chain: "pipeline/matching/mention_match.py",
  address_match: "pipeline/matching/mention_match.py",
  name_in_neighborhood: "pipeline/matching/mention_match.py",
  review_borough_only: "pipeline/matching/mention_match.py",
  review_ambiguous: "pipeline/matching/mention_match.py",
  street_match: "pipeline/matching/mention_match.py",
  review_descriptive_name: "pipeline/matching/mention_match.py",
  review_street_conflict: "pipeline/matching/mention_match.py",
  review_generic_name: "pipeline/matching/mention_match.py",
  review_other_branch: "pipeline/matching/mention_match.py",
  review_outside_area: "pipeline/matching/mention_match.py",
  review_address_conflict: "pipeline/matching/mention_match.py",
  review_document: "pipeline/extract/load.py",
  review_low_confidence: "pipeline/places/plan.py",
  review_new_twin: "pipeline/places/plan.py",
  review_name_distance: "pipeline/matching/cafe_match.py",
  review_address: "pipeline/matching/cafe_match.py",
  review_phone_distance: "pipeline/matching/cafe_match.py",
  review_phone_no_coordinates: "pipeline/matching/cafe_match.py",
  review_address_no_coordinates: "pipeline/matching/cafe_match.py",
  review_ambiguous_accept: "pipeline/matching/cafe_match.py",
};

/** The three source-conflict sentences, exactly as task 109 worded them. */
const SOURCE_CONFLICT_SENTENCES = {
  review_address_conflict: "Sources give different addresses for this place",
  review_street_conflict: "Sources give different streets for this place",
  review_other_branch: "Sources may be about different branches",
} as const;

const NONE_RECORDED = "Other match rule (none recorded)";
const other = (raw: string) => `Other match rule (${raw})`;

function mention(rule: string, overrides: Partial<Mention> = {}): Mention {
  return {
    id: 1000,
    document_id: 10,
    cafe_id: 1,
    raw_name: "Test Cafe",
    location_hint: null,
    attributes: {},
    sentiment: "positive",
    evidence: "quote",
    match_score: 90,
    needs_review: true,
    match_reasons: { rule },
    match_candidates: null,
    ...overrides,
  };
}

describe("criterion 1: every known rule gets a plain-words label", () => {
  it.each(SPEC_RULES)(
    "ruleLabel(%s) is non-empty, trimmed, not the raw name and has no underscore",
    (rule) => {
      const label = ruleLabel(rule);
      expect(typeof label).toBe("string");
      expect(label.trim()).toBe(label);
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toBe(rule);
      expect(label).not.toContain("_");
    },
  );

  it.each(SPEC_RULES)(
    "ruleLabel(%s) is a real label, not the 'Other match rule' fallback",
    (rule) => {
      expect(ruleLabel(rule)).not.toMatch(/^Other match rule \(/);
      expect(ruleLabel(rule)).toBe(RULE_WORDS[rule]);
    },
  );

  it.each(SPEC_RULES)(
    "ruleLabel(%s) is plain words: sentence case, short, not the rule name with spaces",
    (rule) => {
      const label = ruleLabel(rule);
      // Sentence case: starts with a capital letter.
      expect(label).toMatch(/^[A-Z]/);
      // "under about 60 characters": allow a little slack, never a paragraph.
      expect(label.length).toBeLessThanOrEqual(70);
      // No rule jargon: not just the identifier with its underscores spaced out.
      expect(label.toLowerCase()).not.toBe(rule.replace(/_/g, " "));
    },
  );
});

describe("criterion 2: KNOWN_RULES is exactly the 23 spec names, all keys of RULE_WORDS", () => {
  it("is exported as an array of 23 names", () => {
    expect(Array.isArray(KNOWN_RULES)).toBe(true);
    expect(KNOWN_RULES).toHaveLength(23);
  });

  it("holds exactly the spec's names (any order)", () => {
    expect([...KNOWN_RULES].sort()).toEqual([...SPEC_RULES].sort());
  });

  it("has no duplicates", () => {
    expect(new Set(KNOWN_RULES).size).toBe(KNOWN_RULES.length);
  });

  it("every name is an own key of RULE_WORDS", () => {
    for (const rule of KNOWN_RULES) {
      expect(Object.prototype.hasOwnProperty.call(RULE_WORDS, rule), rule).toBe(
        true,
      );
    }
  });

  it("RULE_WORDS holds no extra keys beyond the 23", () => {
    expect(Object.keys(RULE_WORDS).sort()).toEqual([...SPEC_RULES].sort());
  });

  it("is exported from the wording module (shared with tests and later code)", () => {
    expect(Object.keys(wording)).toEqual(
      expect.arrayContaining(["KNOWN_RULES", "RULE_WORDS", "ruleLabel"]),
    );
  });
});

describe("criterion 3: the 23 labels are pairwise distinct", () => {
  it("no two rules share a label", () => {
    const labels = SPEC_RULES.map((rule) => ruleLabel(rule));
    const seen = new Map<string, string>();
    for (const [index, label] of labels.entries()) {
      const rule = SPEC_RULES[index] as string;
      expect(
        seen.get(label),
        `${rule} repeats the label of ${seen.get(label)}`,
      ).toBeUndefined();
      seen.set(label, rule);
    }
  });

  it("labels stay distinct ignoring case and surrounding punctuation", () => {
    const folded = SPEC_RULES.map((rule) =>
      ruleLabel(rule)
        .toLowerCase()
        .replace(/[^\p{L}\p{N} ]/gu, "")
        .trim(),
    );
    expect(new Set(folded).size).toBe(23);
  });

  it("no known label looks like the fallback for another rule", () => {
    for (const rule of SPEC_RULES) {
      expect(ruleLabel(rule)).not.toBe(NONE_RECORDED);
    }
  });
});

describe("criterion 4: the three source-conflict rules reuse SOURCE_CONFLICT_WORDS", () => {
  it.each(Object.entries(SOURCE_CONFLICT_SENTENCES))(
    "ruleLabel(%s) is the source-conflict sentence",
    (rule, sentence) => {
      expect(ruleLabel(rule)).toBe(sentence);
      expect(RULE_WORDS[rule]).toBe(sentence);
    },
  );

  it.each(Object.entries(SOURCE_CONFLICT_SENTENCES))(
    "reasonText('sources_disagree') for a %s mention is unchanged",
    (rule, sentence) => {
      expect(reasonText("sources_disagree", mention(rule))).toBe(sentence);
    },
  );

  it.each(SPEC_RULES.filter((rule) => !(rule in SOURCE_CONFLICT_SENTENCES)))(
    "reasonText('sources_disagree') for a %s mention is still the generic sentence, not the new label",
    (rule) => {
      expect(reasonText("sources_disagree", mention(rule))).toBe(
        "Sources disagree on which place this is",
      );
    },
  );

  it("reasonText for low_score and close_candidates is unchanged", () => {
    const low: DoubtReason = "low_score";
    expect(
      reasonText(low, mention("review_no_hint", { match_score: 42 })),
    ).toBe("Low match score 42 / 100");
    expect(
      reasonText(low, mention("review_no_hint", { match_score: null })),
    ).toBe("No match score recorded");
    expect(
      reasonText(
        "close_candidates",
        mention("review_ambiguous", {
          match_candidates: [
            { cafe_id: 1, name: "A", name_score: 95 },
            { cafe_id: 2, name: "B", name_score: 90 },
            { cafe_id: 3, name: "C", name_score: 50 },
          ],
        }),
      ),
    ).toBe("2 candidates within 10 name-score points");
  });

  it("reasonText for an unknown or blank rule is still the generic sentence", () => {
    for (const rule of ["some_new_rule", "", "review_nonexistent"]) {
      expect(reasonText("sources_disagree", mention(rule))).toBe(
        "Sources disagree on which place this is",
      );
    }
  });
});

describe("criterion 5: unknown and blank rules fall back", () => {
  it("an unknown rule shows its raw name", () => {
    expect(ruleLabel("some_new_rule")).toBe("Other match rule (some_new_rule)");
  });

  it("toString is unknown (own-property lookup)", () => {
    expect(ruleLabel("toString")).toBe("Other match rule (toString)");
  });

  it.each([
    "constructor",
    "valueOf",
    "hasOwnProperty",
    "isPrototypeOf",
    "__proto__",
    "__defineGetter__",
    "toLocaleString",
  ])("inherited Object member %s is unknown", (name) => {
    expect(ruleLabel(name)).toBe(other(name));
  });

  it.each(["", "  ", "\t", "\n", " \t\n ", "\u00a0", "\u3000", "\ufeff"])(
    "blank rule %j gives 'none recorded'",
    (blank) => {
      expect(ruleLabel(blank)).toBe(NONE_RECORDED);
    },
  );

  it("the fallback trims the raw name", () => {
    expect(ruleLabel("  some_new_rule  ")).toBe(other("some_new_rule"));
    expect(ruleLabel("\tsome_new_rule\n")).toBe(other("some_new_rule"));
  });

  it("a known rule with surrounding spaces is either its label or the trimmed fallback, never untrimmed", () => {
    const got = ruleLabel("  review_no_hint ");
    expect([ruleLabel("review_no_hint"), other("review_no_hint")]).toContain(
      got,
    );
  });

  it.each([
    ["REVIEW_NO_HINT", "different case"],
    ["Review_No_Hint", "mixed case"],
    ["review", "prefix of many rules"],
    ["review_", "prefix with underscore"],
    ["review_address_", "known rule plus underscore"],
    ["review_address_conflicts", "known rule plus a letter"],
    ["review_ambiguous_accep", "known rule minus a letter"],
    ["address", "suffix of a known rule"],
    ["review-no-hint", "dashes instead of underscores"],
    ["review no hint", "spaces instead of underscores"],
    ["revíew_no_hint", "accented letter"],
    ["review_no_hint\u200b", "zero-width space"],
    ["re\u0301view_no_hint", "combining accent"],
    ["\u2615", "emoji"],
    ["review_no_hint,review_chain", "two rules in one"],
  ])("%j (%s) is unknown and shown raw", (raw) => {
    expect(ruleLabel(raw)).toBe(other(raw.trim()));
  });

  it("near-names of a known rule never borrow its label", () => {
    expect(ruleLabel("review_address")).not.toBe(
      ruleLabel("review_address_conflict"),
    );
    expect(ruleLabel("review_address")).not.toBe(
      ruleLabel("review_address_no_coordinates"),
    );
    expect(ruleLabel("review_ambiguous")).not.toBe(
      ruleLabel("review_ambiguous_accept"),
    );
    expect(ruleLabel("review_phone_distance")).not.toBe(
      ruleLabel("review_phone_no_coordinates"),
    );
  });

  it("does not throw for odd runtime values and never returns an empty string", () => {
    const odd = [
      "\u0000",
      "x".repeat(500),
      "<b>review</b>",
      "Other match rule (x)",
    ];
    for (const raw of odd) {
      const got = ruleLabel(raw);
      expect(got.length).toBeGreaterThan(0);
      expect(got).toBe(other(raw.trim()));
    }
  });

  it("RULE_WORDS lookup is not affected by prototype members", () => {
    expect(RULE_WORDS["toString"]).not.toBe(ruleLabel("toString"));
    expect(Object.prototype.hasOwnProperty.call(RULE_WORDS, "toString")).toBe(
      false,
    );
  });
});

describe("criterion 7: each RULE_WORDS entry names its pipeline source file in a comment", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "wording.ts"),
    "utf8",
  );
  const lines = source.split("\n");
  const repoRoot = path.resolve(import.meta.dirname, "../../../..");

  /** The comment text on the key's line and on the comment lines just above it. */
  function commentsFor(rule: string): string {
    const keyLine = new RegExp(`^\\s*["']?${rule}["']?\\s*:`);
    const index = lines.findIndex((line) => keyLine.test(line));
    if (index === -1) throw new Error(`No "${rule}:" entry in wording.ts`);
    const found: string[] = [];
    const sameLine = /\/\/(.*)$/.exec(lines[index] ?? "");
    if (sameLine) found.push(sameLine[1] ?? "");
    for (let above = index - 1; above >= 0; above -= 1) {
      const line = (lines[above] ?? "").trim();
      if (line.startsWith("//")) found.push(line);
      else if (line.startsWith("*") || line.startsWith("/*")) found.push(line);
      else break;
    }
    // A comment on the line right after a multi-line value also counts.
    const next = (lines[index + 1] ?? "").trim();
    if (/^["'`].*["'`],?\s*\/\//.test(next)) found.push(next);
    return found.join(" ");
  }

  it.each(Object.entries(RULE_SOURCE_FILE))(
    "the %s entry has a comment naming %s",
    (rule, file) => {
      expect(commentsFor(rule)).toContain(path.basename(file));
    },
  );

  it("every file named exists in pipeline/ and defines its rule", () => {
    for (const [rule, file] of Object.entries(RULE_SOURCE_FILE)) {
      const text = readFileSync(path.join(repoRoot, file), "utf8");
      expect(text, `${rule} in ${file}`).toContain(`"${rule}"`);
    }
  });
});

describe("sweep: every rule in the live data and the fixture gets a distinct real label", () => {
  it("every live rule name is known and labelled", () => {
    for (const rule of SPEC_RULES) {
      expect(KNOWN_RULES).toContain(rule);
      const label = ruleLabel(rule);
      expect(label).not.toBe(rule);
      expect(label).not.toMatch(/^Other match rule/);
      expect(label).not.toMatch(/_/);
    }
  });

  it("every rule in the committed fixture is known and labelled", () => {
    const fixture = JSON.parse(
      readFileSync(
        path.join(import.meta.dirname, "../../../fixtures/dataset.json"),
        "utf8",
      ),
    ) as {
      mentions: { match_reasons: { rule?: string | null } }[];
      matchReviews: { reasons: { rule?: string | null } }[];
    };
    const rules = new Set<string>();
    for (const m of fixture.mentions)
      if (m.match_reasons.rule) rules.add(m.match_reasons.rule);
    for (const r of fixture.matchReviews)
      if (r.reasons.rule) rules.add(r.reasons.rule);
    expect(rules.size).toBeGreaterThan(0);
    for (const rule of rules) {
      expect(KNOWN_RULES, rule).toContain(rule);
      expect(ruleLabel(rule)).toBe(RULE_WORDS[rule]);
    }
  });
});

describe("task 283, criterion 9: review_outside_area gets a label, the other 22 keep theirs", () => {
  const OUTSIDE_AREA = "One cafe of that name, outside the neighborhood given";

  /** The 22 labels as they were before task 283. */
  const EARLIER_LABELS: Record<string, string> = {
    review_address_conflict: "Sources give different addresses for this place",
    review_street_conflict: "Sources give different streets for this place",
    review_other_branch: "Sources may be about different branches",
    review_no_candidates: "No cafe with a similar name in the area",
    review_no_hint: "No usable location given",
    review_chain: "Chain name, so the branch is unclear",
    address_match: "Matched by name and street address",
    name_in_neighborhood: "Matched by name in the neighborhood",
    review_borough_only: "Only a borough given, too wide to pick",
    review_ambiguous: "No single clear name match in the area",
    street_match: "Matched by name and street",
    review_descriptive_name: "Name too common to match without an address",
    review_generic_name: "Name is only generic words, like Coffee",
    review_document: "Review article about one known cafe",
    review_low_confidence: "New place listing that does not qualify to add",
    review_new_twin: "Looks like another new place in the same import",
    review_name_distance: "Place listing with a similar name close by",
    review_address: "Place listing at the same street address",
    review_phone_distance: "Place listing with the same phone within 2 km",
    review_phone_no_coordinates:
      "Place listing with the same phone as a cafe with no map location",
    review_address_no_coordinates:
      "Place listing with the same address as a cafe with no map location",
    review_ambiguous_accept: "Strong match to several cafes, none clearly best",
  };

  it("ruleLabel('review_outside_area') is the agreed sentence", () => {
    expect(ruleLabel("review_outside_area")).toBe(OUTSIDE_AREA);
  });

  it("the labels are exactly the earlier 22, unchanged, plus this one", () => {
    expect(RULE_WORDS).toEqual({
      ...EARLIER_LABELS,
      review_outside_area: OUTSIDE_AREA,
    });
  });

  it("reasonText('sources_disagree') does not use the new label", () => {
    expect(reasonText("sources_disagree", mention("review_outside_area"))).toBe(
      "Sources disagree on which place this is",
    );
  });

  it.each(["review_outside", "review_outside_area_2", "REVIEW_OUTSIDE_AREA"])(
    "the look-alike %s still falls back",
    (rule) => {
      expect(ruleLabel(rule)).toBe(other(rule));
    },
  );
});
