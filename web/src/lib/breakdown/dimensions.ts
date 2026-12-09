// The fields a breakdown can filter and group by, for each of its two row
// sets. Pure and safe to import from client code (types only from the data
// layer, plus `matchStatus`).
//
// Naming rules, which the URL and the chart both rely on:
// - a null value is the bucket `(none)`;
// - a mention with no cafe is `(unmatched)` under `borough` and `category`,
//   while a matched mention whose cafe has no value (or whose cafe is missing
//   from the dataset) is `(none)`;
// - `work_friendly` is `yes` for true and `no` for false, the same words
//   `formatValue` uses for booleans and the cafe list uses in its URL;
// - a mention with no attributes at all is `(none)` under `attribute`, so the
//   chart can show how many mentions carry nothing and list them.
import { NONE_VALUE } from "../cafes/query";
import { matchStatus } from "../data/derive";
import type { Cafe, Mention, SourceDocument } from "../data/types";

export type RowSet = "cafes" | "mentions";

export const ROW_SETS: readonly RowSet[] = ["cafes", "mentions"];

/** Bucket for a null value. The same text the cafe list uses. */
export const NONE = NONE_VALUE;
/** Bucket for a cafe field of a mention that has no cafe. */
export const UNMATCHED = "(unmatched)";

/** A row of the `mentions` row set: one live mention with its joins. */
export interface MentionRow {
  mention: Mention;
  /** Null when the document is not in the dataset. */
  document: SourceDocument | null;
  /** Null when the mention is unmatched or its cafe is not in the dataset. */
  cafe: Cafe | null;
}

/** The row type of each row set. A `cafes` row is the cafe itself. */
export interface RowOf {
  cafes: Cafe;
  mentions: MentionRow;
}

export type BreakdownRow = RowOf[RowSet];

export type DimensionKey =
  | "borough"
  | "category"
  | "work_friendly"
  | "match_exclude"
  | "source"
  | "sentiment"
  | "attribute"
  | "match_status";

export interface DimensionFor<S extends RowSet> {
  key: DimensionKey;
  /** For people: a form label or a chart title. */
  label: string;
  appliesTo: S;
  /**
   * The buckets this row is counted in. Exactly one for every dimension
   * except `attribute`, which gives one per attribute key on the mention.
   */
  valuesOf(row: RowOf[S]): string[];
}

export type Dimension = DimensionFor<"cafes"> | DimensionFor<"mentions">;

function orNone(value: string | null | undefined): string {
  return value ?? NONE;
}

/** A cafe field of a mention: `(unmatched)` only when it has no `cafe_id`. */
function ofCafe(row: MentionRow, value: (cafe: Cafe) => string | null): string {
  if (row.mention.cafe_id === null) return UNMATCHED;
  return row.cafe === null ? NONE : orNone(value(row.cafe));
}

export const CAFE_DIMENSIONS: readonly DimensionFor<"cafes">[] = [
  {
    key: "borough",
    label: "Borough",
    appliesTo: "cafes",
    valuesOf: (cafe) => [orNone(cafe.borough)],
  },
  {
    key: "category",
    label: "Category",
    appliesTo: "cafes",
    valuesOf: (cafe) => [orNone(cafe.category)],
  },
  {
    key: "work_friendly",
    label: "Work friendly",
    appliesTo: "cafes",
    valuesOf: (cafe) => [
      cafe.work_friendly === null ? NONE : cafe.work_friendly ? "yes" : "no",
    ],
  },
  {
    key: "match_exclude",
    label: "Match exclusion",
    appliesTo: "cafes",
    valuesOf: (cafe) => [orNone(cafe.match_exclude)],
  },
];

export const MENTION_DIMENSIONS: readonly DimensionFor<"mentions">[] = [
  {
    key: "borough",
    label: "Borough",
    appliesTo: "mentions",
    valuesOf: (row) => [ofCafe(row, (cafe) => cafe.borough)],
  },
  {
    key: "category",
    label: "Category",
    appliesTo: "mentions",
    valuesOf: (row) => [ofCafe(row, (cafe) => cafe.category)],
  },
  {
    key: "source",
    label: "Source",
    appliesTo: "mentions",
    valuesOf: (row) => [orNone(row.document?.source_type)],
  },
  {
    key: "sentiment",
    label: "Sentiment",
    appliesTo: "mentions",
    valuesOf: (row) => [orNone(row.mention.sentiment)],
  },
  {
    key: "attribute",
    label: "Attribute",
    appliesTo: "mentions",
    valuesOf: (row) => {
      const keys = Object.keys(row.mention.attributes);
      return keys.length === 0 ? [NONE] : keys;
    },
  },
  {
    key: "match_status",
    label: "Match status",
    appliesTo: "mentions",
    valuesOf: (row) => [matchStatus(row.mention)],
  },
];

/**
 * Every dimension. `borough` and `category` appear twice, once per row set,
 * because they read different rows.
 */
export const DIMENSIONS: readonly Dimension[] = [
  ...CAFE_DIMENSIONS,
  ...MENTION_DIMENSIONS,
];

/** The dimensions of one row set, in display order. */
export function dimensionsFor<S extends RowSet>(
  rowSet: S,
): readonly DimensionFor<S>[];
export function dimensionsFor(rowSet: RowSet): readonly Dimension[] {
  return rowSet === "cafes" ? CAFE_DIMENSIONS : MENTION_DIMENSIONS;
}
