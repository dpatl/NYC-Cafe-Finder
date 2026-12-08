// The three conflict rules, as pure functions over rows of a `Dataset`. Safe
// to import from client code. Nothing here changes its input or judges which
// side is right. `computeConflicts` in `index.ts` puts them together.
//
// Stated limits: values are compared literally after normalising, so near
// synonyms ("available" and "good") are reported; free-text attributes are
// never compared (see `COMPARABLE_ATTRIBUTES`); there is no severity ranking.
//
// Readings the spec leaves open, chosen here (also in `web/README.md`):
//
// 1. One value dated, the other undated: no newer/older result. An undated
//    source could be from any time, so the dated value is not called newer.
//    A result needs two values whose latest dates differ. When there is one,
//    a further value with no date is still listed under `older`, with
//    `date: null`, because the spec puts "the rest" there.
// 2. Two values tied for the latest date beside an older third: no
//    newer/older result. There is no single newest value, and listing one of
//    the tied values as `older` would be false. The disagreement itself is
//    still reported with all three values.
// 3. Dates are compared as instants, to the millisecond. Two timestamps that
//    differ only in how the UTC offset is written (10:00+00:00 and
//    06:00-04:00) are equal. Two different times on the same day differ, so
//    the later one is newer. A timestamp with no offset is read as UTC, and a
//    date that cannot be read counts as missing.
//
// Other small choices: a value that is blank after trimming (or an empty
// list) says nothing and is left out of the comparison; a list value is
// compared as its items joined by ", " in the order given.
import { formatValue, type EvidenceRow } from "../data/derive";
import type {
  AttributeValue,
  MatchCandidate,
  MatchReview,
  Mention,
} from "../data/types";
import {
  CLOSE_CANDIDATE_GAP,
  LOW_MATCH_SCORE,
  SOURCE_CONFLICT_RULES,
} from "./config";

export type ConflictKind =
  "attribute_disagreement" | "identity_doubt" | "newer_contradicts_older";

export type DoubtReason = "low_score" | "close_candidates" | "sources_disagree";

export interface AttributeDisagreement {
  cafe_id: number;
  attribute: string;
  /** Normalised and distinct, in the order first said. */
  values: string[];
  /** One per value, in the same order, each with the rows that say it. */
  sides: { value: string; evidence: EvidenceRow[] }[];
}

export interface NewerOlder {
  cafe_id: number;
  attribute: string;
  /** `date` is the `published_at` of the value's latest evidence, as stored. */
  newer: { value: string; date: string };
  older: { value: string; date: string | null }[];
}

export interface MentionDoubt {
  mention_id: number;
  cafe_id: number | null;
  reasons: DoubtReason[];
}

export interface CafeConflicts {
  cafe_id: number;
  /** Never empty. */
  kinds: ConflictKind[];
  disagreements: AttributeDisagreement[];
  newerOlder: NewerOlder[];
  identity: {
    /** The union over the mentions and the reviews below. */
    reasons: DoubtReason[];
    /** Only the cafe's mentions that have a reason. */
    mentions: MentionDoubt[];
    /** The pending review rows that name this cafe as candidate. */
    reviews: MatchReview[];
  };
}

/**
 * A value as compared: strings trimmed and lower-cased, booleans as
 * "yes"/"no", numbers as strings.
 */
export function normaliseValue(value: AttributeValue): string {
  return formatValue(value).trim().toLowerCase();
}

/**
 * Rule 1 for one cafe and one attribute. `rows` are the evidence rows of the
 * cafe's matched mentions for that attribute. Null when they give fewer than
 * two distinct values.
 */
export function attributeDisagreement(
  cafeId: number,
  attribute: string,
  rows: readonly EvidenceRow[],
): AttributeDisagreement | null {
  const byValue = new Map<string, EvidenceRow[]>();
  for (const row of rows) {
    const value = normaliseValue(row.value);
    if (value === "") continue;
    const side = byValue.get(value);
    if (side) side.push(row);
    else byValue.set(value, [row]);
  }
  if (byValue.size < 2) return null;
  return {
    cafe_id: cafeId,
    attribute,
    values: [...byValue.keys()],
    sides: [...byValue].map(([value, evidence]) => ({ value, evidence })),
  };
}

const HAS_TIME = /[T ]\d{2}:\d{2}/;
const HAS_OFFSET = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** The instant of a stored date in milliseconds; null when missing or unreadable. */
function instantOf(date: string | null): number | null {
  if (date === null) return null;
  const text = date.trim();
  const utc = HAS_TIME.test(text) && !HAS_OFFSET.test(text) ? `${text}Z` : text;
  const instant = Date.parse(utc);
  return Number.isNaN(instant) ? null : instant;
}

/** The latest dated evidence of one side; null when none has a readable date. */
function latestDate(
  evidence: readonly EvidenceRow[],
): { date: string; instant: number } | null {
  let latest: { date: string; instant: number } | null = null;
  for (const row of evidence) {
    const instant = instantOf(row.published_at);
    if (instant === null || row.published_at === null) continue;
    if (latest === null || instant > latest.instant) {
      latest = { date: row.published_at, instant };
    }
  }
  return latest;
}

/**
 * Rule 2 for one disagreement: the value whose latest evidence is the most
 * recent is `newer`, the rest are `older`. Null when no single value is the
 * most recent (see the readings at the top of this file).
 */
export function newerContradictsOlder(
  disagreement: AttributeDisagreement,
): NewerOlder | null {
  const dated = disagreement.sides.map((side) => ({
    value: side.value,
    latest: latestDate(side.evidence),
  }));
  let top: number | null = null;
  for (const { latest } of dated) {
    if (latest !== null && (top === null || latest.instant > top)) {
      top = latest.instant;
    }
  }
  if (top === null) return null;
  const newest = dated.filter((side) => side.latest?.instant === top);
  const earlier = dated.some(
    (side) => side.latest !== null && side.latest.instant < top,
  );
  const newer = newest[0];
  if (newest.length !== 1 || !earlier || !newer?.latest) return null;
  return {
    cafe_id: disagreement.cafe_id,
    attribute: disagreement.attribute,
    newer: { value: newer.value, date: newer.latest.date },
    older: dated
      .filter((side) => side !== newer)
      .map((side) => ({ value: side.value, date: side.latest?.date ?? null })),
  };
}

/** True when the top two scored candidates are within the gap of each other. */
function hasCloseCandidates(candidates: readonly MatchCandidate[] | null) {
  if (candidates === null) return false;
  // Legacy candidates carry no `name_score`; they cannot be ranked. A
  // candidate need not resolve to a cafe in the dataset.
  const scores = candidates
    .map((candidate) => candidate.name_score)
    .filter((score): score is number => typeof score === "number")
    .sort((a, b) => b - a);
  const [first, second] = scores;
  if (first === undefined || second === undefined) return false;
  return first - second <= CLOSE_CANDIDATE_GAP;
}

/**
 * Rule 3 for one mention: why its match is in doubt, [] when it is not. The
 * cafe-level reason (a pending match review) is added by `computeConflicts`.
 */
export function mentionDoubtReasons(mention: Mention): DoubtReason[] {
  const reasons: DoubtReason[] = [];
  if (mention.match_score === null || mention.match_score < LOW_MATCH_SCORE) {
    reasons.push("low_score");
  }
  if (hasCloseCandidates(mention.match_candidates)) {
    reasons.push("close_candidates");
  }
  if (SOURCE_CONFLICT_RULES.includes(mention.match_reasons.rule)) {
    reasons.push("sources_disagree");
  }
  return reasons;
}

/** Only a `pending` review row raises doubt about its candidate cafe. */
export function isPendingReview(review: MatchReview): boolean {
  return review.status === "pending";
}
