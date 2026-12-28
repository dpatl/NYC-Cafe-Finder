// What the cafe detail page (`/admin/cafes/<id>`) shows: one cafe, its matched live
// mentions, and the "why" behind each of its three marks. Pure and safe to
// import from client code. Nothing here changes its input.
import { evidenceRows, type EvidenceRow } from "../data/derive";
import type { Cafe, Dataset, Mention } from "../data/types";

/**
 * The attributes that say whether a cafe suits working there. Their evidence
 * is the "why" of the work friendly mark, in this order.
 */
export const WORK_ATTRIBUTES: readonly string[] = [
  "laptop_friendly",
  "wifi",
  "outlets",
  "seating",
  "noise",
  "laptop_policy",
  "time_limit_minutes",
];

/** The evidence rows of one attribute key outside `WORK_ATTRIBUTES`. */
export interface AttributeGroup {
  attribute: string;
  evidence: EvidenceRow[];
}

export interface CafeDetail {
  cafe: Cafe;
  /** Matched live mentions of this cafe, in dataset order. */
  mentions: Mention[];
  sections: {
    /** Rows of the work attributes, in `WORK_ATTRIBUTES` order. */
    work_friendly: { evidence: EvidenceRow[] };
    /** The stored reason, unchanged; null when there is none. */
    match_exclude: { reason: string | null };
    /**
     * The data holds no per-field provenance for category, so all that can be
     * said is which place data the cafe row came from.
     */
    category: { source: string };
    /** Every other attribute, one group per key, sorted by key. */
    other: AttributeGroup[];
  };
}

/**
 * The detail of cafe `id`, or null when no cafe has that id (which includes
 * every id that is not a positive whole number).
 */
export function cafeDetail(dataset: Dataset, id: number): CafeDetail | null {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const cafe = dataset.cafes.find((each) => each.id === id);
  if (cafe === undefined) return null;

  const mentions = dataset.mentions.filter((mention) => mention.cafe_id === id);
  const rows = evidenceRows({ ...dataset, mentions });

  const work = WORK_ATTRIBUTES.flatMap((attribute) =>
    rows.filter((row) => row.attribute === attribute),
  );
  const groups = new Map<string, EvidenceRow[]>();
  for (const row of rows) {
    if (WORK_ATTRIBUTES.includes(row.attribute)) continue;
    const group = groups.get(row.attribute);
    if (group) group.push(row);
    else groups.set(row.attribute, [row]);
  }
  const other = [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([attribute, evidence]) => ({ attribute, evidence }));

  return {
    cafe,
    mentions,
    sections: {
      work_friendly: { evidence: work },
      match_exclude: { reason: cafe.match_exclude_reason ?? null },
      category: { source: cafe.source ?? "source not recorded" },
      other,
    },
  };
}

/**
 * The cafe id a `/admin/cafes/<id>` path segment names, or null. Only a canonical
 * positive whole number counts: plain ASCII digits with no sign, fraction,
 * exponent or leading zero, so each cafe has exactly one address.
 */
export function parseCafeId(segment: string): number | null {
  if (!/^[1-9][0-9]*$/.test(segment)) return null;
  const id = Number(segment);
  return Number.isSafeInteger(id) ? id : null;
}

/** An attribute key as a heading: "time_limit_minutes" is "Time limit minutes". */
export function attributeLabel(attribute: string): string {
  const words = attribute.replace(/_/g, " ").trim();
  if (words === "") return attribute;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * `url` when it is safe to use as a link target (an absolute http or https
 * address), else null. The stored text is returned unchanged.
 */
export function safeSourceUrl(url: string | null): string | null {
  if (url === null || !/^https?:\/\//i.test(url)) return null;
  return URL.canParse(url) ? url : null;
}
