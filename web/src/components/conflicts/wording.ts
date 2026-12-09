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
const SOURCE_CONFLICT_WORDS: Record<string, string> = {
  review_address_conflict: "Sources give different addresses for this place",
  review_street_conflict: "Sources give different streets for this place",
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
 * How a `match_reasons.rule` is named on screen. For now the raw rule name;
 * opportunity 43 (plain-words rule names) changes only this function. Added
 * by task 165 for the rule filter's options.
 */
export function ruleLabel(rule: string): string {
  return rule;
}
