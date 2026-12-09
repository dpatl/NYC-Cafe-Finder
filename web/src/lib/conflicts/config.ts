// The explicit lists and thresholds behind the conflict rules (`rules.ts`).
// Exported so the viewer can show the owner what was compared and why.

/**
 * The attributes compared between mentions of one cafe. An attribute not
 * listed here (vibe, what_to_order, best_times, food, seating_types, and any
 * key the pipeline adds later) is never compared. Names match exactly.
 */
export const COMPARABLE_ATTRIBUTES: readonly string[] = [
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
];

/** A `match_score` below this, on the 0 to 100 scale, is a low score. */
export const LOW_MATCH_SCORE = 80;

/**
 * The top two candidate `name_score` values are "close" when they differ by
 * at most this many points.
 */
export const CLOSE_CANDIDATE_GAP = 10;

/** `match_reasons.rule` values that mean two sources disagree on the place. */
export const SOURCE_CONFLICT_RULES: readonly string[] = [
  "review_address_conflict",
  "review_street_conflict",
  "review_other_branch",
];

/** The `match_reasons.rule` of a mention the matcher found no candidate for. */
export const NO_CANDIDATES_RULE = "review_no_candidates";
