// `computeConflicts(dataset)`: every conflict in the dataset, per cafe. Pure
// and safe to import from client code. The rules and the readings chosen for
// them are in `rules.ts`; the lists and thresholds are in `config.ts`.
import { evidenceRows, type EvidenceRow } from "../data/derive";
import type { Dataset, MatchReview } from "../data/types";
import { COMPARABLE_ATTRIBUTES } from "./config";
import {
  attributeDisagreement,
  isPendingReview,
  mentionDoubtReasons,
  newerContradictsOlder,
  type AttributeDisagreement,
  type CafeConflicts,
  type ConflictKind,
  type DoubtReason,
  type MentionDoubt,
  type NewerOlder,
} from "./rules";

export * from "./config";
export type {
  AttributeDisagreement,
  CafeConflicts,
  ConflictKind,
  DoubtReason,
  MentionDoubt,
  NewerOlder,
} from "./rules";

export interface Conflicts {
  /** Only cafes with at least one kind, in ascending `cafe_id` order. */
  byCafe: Map<number, CafeConflicts>;
  /** Mentions with a null `cafe_id` and at least one doubt reason. */
  unmatchedMentions: MentionDoubt[];
}

/** Fixed output order of the reasons, whatever order they were found in. */
const REASON_ORDER: readonly DoubtReason[] = [
  "low_score",
  "close_candidates",
  "sources_disagree",
];

function pushTo<K, V>(map: Map<K, V[]>, key: K, item: V): void {
  const list = map.get(key);
  if (list) list.push(item);
  else map.set(key, [item]);
}

/**
 * Runs the three rules over the dataset. A cafe id that mentions or pending
 * reviews point at is reported even when the cafe itself is not in
 * `dataset.cafes` (snapshots are partial); cafes with nothing are left out.
 */
export function computeConflicts(dataset: Dataset): Conflicts {
  const comparable = new Set(COMPARABLE_ATTRIBUTES);

  // Evidence of matched mentions: cafe -> attribute -> rows, in dataset order.
  const evidence = new Map<number, Map<string, EvidenceRow[]>>();
  for (const row of evidenceRows(dataset)) {
    if (row.cafe_id === null || !comparable.has(row.attribute)) continue;
    let byAttribute = evidence.get(row.cafe_id);
    if (!byAttribute) {
      byAttribute = new Map();
      evidence.set(row.cafe_id, byAttribute);
    }
    pushTo(byAttribute, row.attribute, row);
  }

  const doubts = new Map<number, MentionDoubt[]>();
  const unmatchedMentions: MentionDoubt[] = [];
  for (const mention of dataset.mentions) {
    const reasons = mentionDoubtReasons(mention);
    if (reasons.length === 0) continue;
    const doubt = { mention_id: mention.id, cafe_id: mention.cafe_id, reasons };
    if (mention.cafe_id === null) unmatchedMentions.push(doubt);
    else pushTo(doubts, mention.cafe_id, doubt);
  }

  const reviews = new Map<number, MatchReview[]>();
  for (const review of dataset.matchReviews) {
    if (isPendingReview(review)) {
      pushTo(reviews, review.candidate_cafe_id, review);
    }
  }

  const cafeIds = [
    ...new Set([...evidence.keys(), ...doubts.keys(), ...reviews.keys()]),
  ].sort((a, b) => a - b);

  const byCafe = new Map<number, CafeConflicts>();
  for (const cafeId of cafeIds) {
    const disagreements: AttributeDisagreement[] = [];
    const newerOlder: NewerOlder[] = [];
    const byAttribute = evidence.get(cafeId);
    if (byAttribute) {
      for (const attribute of COMPARABLE_ATTRIBUTES) {
        const rows = byAttribute.get(attribute);
        if (!rows) continue;
        const found = attributeDisagreement(cafeId, attribute, rows);
        if (!found) continue;
        disagreements.push(found);
        const dated = newerContradictsOlder(found);
        if (dated) newerOlder.push(dated);
      }
    }

    const mentions = doubts.get(cafeId) ?? [];
    const pending = reviews.get(cafeId) ?? [];
    const present = new Set(mentions.flatMap((doubt) => doubt.reasons));
    if (pending.length > 0) present.add("sources_disagree");
    const reasons = REASON_ORDER.filter((reason) => present.has(reason));

    const kinds: ConflictKind[] = [];
    if (disagreements.length > 0) kinds.push("attribute_disagreement");
    if (newerOlder.length > 0) kinds.push("newer_contradicts_older");
    if (reasons.length > 0) kinds.push("identity_doubt");
    if (kinds.length === 0) continue;

    byCafe.set(cafeId, {
      cafe_id: cafeId,
      kinds,
      disagreements,
      newerOlder,
      identity: { reasons, mentions, reviews: pending },
    });
  }

  return { byCafe, unmatchedMentions };
}
