// How conflicts are worded on screen, in one place so the list, the detail
// panel and `/conflicts` say the same thing. Pure; safe in client code. The
// rules themselves are in `src/lib/conflicts/` and are not restated here.
import {
  CLOSE_CANDIDATE_GAP,
  type ConflictKind,
  type DoubtReason,
} from "@/lib/conflicts";
import type { MatchCandidate, Mention } from "@/lib/data/types";

/** The three kinds in the order they are shown everywhere. */
export const CONFLICT_KINDS: readonly ConflictKind[] = [
  "attribute_disagreement",
  "identity_doubt",
  "newer_contradicts_older",
];

export const KIND_LABELS: Record<ConflictKind, string> = {
  attribute_disagreement: "attribute disagreement",
  identity_doubt: "identity doubt",
  newer_contradicts_older: "newer contradicts older",
};

/** "1 cafe", "3,529 cafes". */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** "3 pending source match reviews", "1 pending source match review". */
export function pendingReviewsText(count: number): string {
  return plural(
    count,
    "pending source match review",
    "pending source match reviews",
  );
}

/**
 * The candidates that make a mention's match a close call: those with a name
 * score within `CLOSE_CANDIDATE_GAP` points of the best one, best first.
 * Legacy candidates with no name score cannot be ranked and are left out, as
 * the rule leaves them out.
 */
export function closeCandidates(mention: Mention): MatchCandidate[] {
  const scored = (mention.match_candidates ?? [])
    .filter((candidate) => typeof candidate.name_score === "number")
    .sort((a, b) => (b.name_score ?? 0) - (a.name_score ?? 0));
  const top = scored[0]?.name_score ?? 0;
  return scored.filter(
    (candidate) => top - (candidate.name_score ?? 0) <= CLOSE_CANDIDATE_GAP,
  );
}

// Reading chosen for task 109 (the spec leaves the wording open): a mention
// whose match rule says two sources disagree is described by what they
// disagree on, in plain words, never by the reason or rule name.
// RULE_WORDS reuses these three as the labels of the same rules.
const SOURCE_CONFLICT_WORDS: Record<string, string> = {
  // pipeline/matching/mention_match.py: the address hint's street key differs from the cafe's.
  review_address_conflict: "Sources give different addresses for this place",
  // pipeline/matching/mention_match.py: the street hint names another street of the same kind.
  review_street_conflict: "Sources give different streets for this place",
  // pipeline/matching/mention_match.py: another branch of the name is in the same borough.
  review_other_branch: "Sources may be about different branches",
};

/** One reason of one mention, as a sentence fragment. */
export function reasonText(reason: DoubtReason, mention: Mention): string {
  if (reason === "low_score") {
    // The score is shown as stored, on its 0 to 100 scale, never rescaled.
    return mention.match_score === null
      ? "No match score recorded"
      : `Low match score ${mention.match_score} / 100`;
  }
  if (reason === "close_candidates") {
    // The number counts every candidate within the gap of the best one. The
    // rule that raises this reason (and the "How conflicts are decided" note)
    // compares only the best two, so the count can be higher than two.
    return `${closeCandidates(mention).length} candidates within ${CLOSE_CANDIDATE_GAP} name-score points`;
  }
  return (
    SOURCE_CONFLICT_WORDS[mention.match_reasons.rule] ??
    "Sources disagree on which place this is"
  );
}

/** A mention's name as the source wrote it, or a note when it is blank. */
export function mentionName(mention: Mention): string {
  return mention.raw_name.trim() === "" ? "(no name)" : mention.raw_name;
}

/**
 * Plain-words labels for every match rule name in the live data (task 194):
 * the rules of mentions (`cafe_mentions.match_reasons.rule`) and of pending
 * source match reviews (`cafe_match_reviews.reasons.rule`). Each comment names
 * the pipeline file the rule's meaning was read from.
 */
export const RULE_WORDS: Record<string, string> = {
  ...SOURCE_CONFLICT_WORDS,
  // pipeline/matching/mention_match.py: the hint resolved, but no cafe name is close enough.
  review_no_candidates: "No cafe with a similar name in the area",
  // pipeline/matching/mention_match.py: no location hint or borough could be resolved.
  review_no_hint: "No usable location given",
  // pipeline/matching/mention_match.py: no candidate in the hinted neighborhood;
  // exactly one near-exact name in its borough; a suggestion only.
  review_outside_area: "One cafe of that name, outside the neighborhood given",
  // pipeline/matching/mention_match.py: the name belongs to a chain with several cafes.
  review_chain: "Chain name, so the branch is unclear",
  // pipeline/matching/mention_match.py: one cafe has the exact name at the hinted address.
  address_match: "Matched by name and street address",
  // pipeline/matching/mention_match.py: one strong name match inside the hinted neighborhood.
  name_in_neighborhood: "Matched by name in the neighborhood",
  // pipeline/matching/mention_match.py: only a borough is known, too wide to pick one cafe.
  review_borough_only: "Only a borough given, too wide to pick",
  // pipeline/matching/mention_match.py: no single strong, full name match in the area.
  review_ambiguous: "No single clear name match in the area",
  // pipeline/matching/mention_match.py: one non-chain cafe of that name on the hinted street.
  street_match: "Matched by name and street",
  // pipeline/matching/mention_match.py: a one-word common name ("Roast") needs an address.
  review_descriptive_name: "Name too common to match without an address",
  // pipeline/matching/mention_match.py: a name of generic words only ("Coffee", "The Cafe").
  review_generic_name: "Name is only generic words, like Coffee",
  // pipeline/extract/load.py: a review document is about one known cafe.
  review_document: "Review article about one known cafe",
  // pipeline/places/plan.py: no existing cafe matched and the listing fails
  // qualifies_as_new_cafe in pipeline/places/policy.py.
  review_low_confidence: "New place listing that does not qualify to add",
  // pipeline/places/plan.py: looks like another new place in the same load.
  review_new_twin: "Looks like another new place in the same import",
  // pipeline/matching/cafe_match.py: similar name within the review distance of a cafe.
  review_name_distance: "Place listing with a similar name close by",
  // pipeline/matching/cafe_match.py: same street address as an existing cafe.
  review_address: "Place listing at the same street address",
  // pipeline/matching/cafe_match.py: same phone as a cafe within REVIEW_PHONE_DISTANCE_M (2 km).
  review_phone_distance: "Place listing with the same phone within 2 km",
  // pipeline/matching/cafe_match.py: same phone, the existing cafe has no coordinates.
  review_phone_no_coordinates:
    "Place listing with the same phone as a cafe with no map location",
  // pipeline/matching/cafe_match.py: same address, the existing cafe has no coordinates.
  review_address_no_coordinates:
    "Place listing with the same address as a cafe with no map location",
  // pipeline/matching/cafe_match.py: several cafes match well and none is clearly best.
  review_ambiguous_accept: "Strong match to several cafes, none clearly best",
};

/** The 23 rule names `RULE_WORDS` labels, shared with tests and later code. */
export const KNOWN_RULES: readonly string[] = Object.keys(RULE_WORDS);

/**
 * How a `match_reasons.rule` is named on screen: its plain-words label from
 * `RULE_WORDS` (own properties only, so "toString" is not a rule), else
 * "Other match rule (<raw name, trimmed>)", or "Other match rule (none
 * recorded)" when the name is blank. Used by the rule filter's options.
 */
export function ruleLabel(rule: string): string {
  if (Object.prototype.hasOwnProperty.call(RULE_WORDS, rule)) {
    return RULE_WORDS[rule] as string;
  }
  const raw = rule.trim();
  return `Other match rule (${raw === "" ? "none recorded" : raw})`;
}
