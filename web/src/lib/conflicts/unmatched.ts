// The unmatched mentions list on `/conflicts`: join each doubt to its mention
// and document, then filter, sort and count facets. Added by task 163. Pure,
// non-mutating and safe to import from client code. Rule values are the raw
// `match_reasons.rule` strings; display labels live elsewhere.
import { documentById } from "../data/derive";
import type { Dataset, Mention, SourceDocument } from "../data/types";
import { NO_CANDIDATES_RULE } from "./config";
import type { MentionDoubt } from "./rules";

export interface UnmatchedRow {
  doubt: MentionDoubt;
  mention: Mention;
  /** Undefined when the mention's document is not in the loaded data. */
  document: SourceDocument | undefined;
}

export interface UnmatchedFilter {
  /** Keep rows whose `match_reasons.rule` equals this; null keeps all. */
  rule: string | null;
  /** Keep rows whose document `source_type` equals this; null keeps all. */
  source: string | null;
  /** Drop rows whose rule is `NO_CANDIDATES_RULE`. */
  hideNoCandidates: boolean;
}

export type UnmatchedSort = "as_listed" | "score";

export interface Facet {
  value: string;
  count: number;
}

export interface UnmatchedFacets {
  rules: Facet[];
  sources: Facet[];
}

/**
 * Every doubt joined to its mention and document, in input order. A doubt
 * whose mention is not in the dataset is dropped.
 */
export function joinUnmatched(
  dataset: Dataset,
  doubts: readonly MentionDoubt[],
): UnmatchedRow[] {
  const mentions = new Map(dataset.mentions.map((each) => [each.id, each]));
  const documents = documentById(dataset);
  return doubts.flatMap((doubt): UnmatchedRow[] => {
    const mention = mentions.get(doubt.mention_id);
    if (mention === undefined) return [];
    return [{ doubt, mention, document: documents.get(mention.document_id) }];
  });
}

/** The rows passing every filter that is set (filters combine with AND). */
export function filterUnmatched(
  rows: readonly UnmatchedRow[],
  filter: UnmatchedFilter,
): UnmatchedRow[] {
  return rows.filter((row) => {
    const rule = row.mention.match_reasons.rule;
    if (filter.rule !== null && rule !== filter.rule) return false;
    if (filter.source !== null && row.document?.source_type !== filter.source) {
      return false;
    }
    if (filter.hideNoCandidates && rule === NO_CANDIDATES_RULE) return false;
    return true;
  });
}

/**
 * A new array. `as_listed` keeps input order; `score` puts the highest
 * `match_score` first, null scores last, ties by mention id ascending.
 */
export function sortUnmatched(
  rows: readonly UnmatchedRow[],
  sort: UnmatchedSort,
): UnmatchedRow[] {
  const copy = [...rows];
  if (sort === "as_listed") return copy;
  const score = (row: UnmatchedRow): number =>
    row.mention.match_score ?? Number.NEGATIVE_INFINITY;
  return copy.sort((a, b) => {
    const diff = score(b) - score(a);
    if (diff !== 0 && !Number.isNaN(diff)) return diff;
    return a.mention.id - b.mention.id;
  });
}

function countFacets(values: readonly string[]): Facet[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) =>
      b.count !== a.count
        ? b.count - a.count
        : a.value < b.value
          ? -1
          : a.value > b.value
            ? 1
            : 0,
    );
}

/**
 * Rule and source-type options with counts over the rows given, each ordered
 * by count descending then value ascending. Rows without a document add no
 * source.
 */
export function unmatchedFacets(
  rows: readonly UnmatchedRow[],
): UnmatchedFacets {
  return {
    rules: countFacets(rows.map((row) => row.mention.match_reasons.rule)),
    sources: countFacets(
      rows.flatMap((row) =>
        row.document === undefined ? [] : [row.document.source_type],
      ),
    ),
  };
}
