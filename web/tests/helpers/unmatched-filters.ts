// Task 165: shared pieces of the tests of the filter and sort controls on the
// "Unmatched mentions" list of `/conflicts`.
//
// The reference for every expectation is the task 163 library
// (`joinUnmatched`, `unmatchedFacets`, `filterUnmatched`, `sortUnmatched`)
// over `computeConflicts(dataset).unmatchedMentions`; the tests never restate
// which mentions are in doubt or how a filter matches.
//
// `liveShapedDataset` is built from the shapes of the live unmatched mentions,
// read on 2026-12-09 with one read-only aggregate select on `cafe_mentions`
// joined to `documents` (`cafe_id is null and superseded_at is null`, grouped
// by rule, source type, match score and candidate count; nothing written).
// Only those four values are copied; names, URLs and ids are invented, so no
// text from a person is stored. What the live rows showed:
// - 275 unmatched mentions over 7 rules and 3 source types (blog, reddit,
//   video); `review_generic_name` has 2 mentions, both scored 100 with one
//   candidate, so they are not in doubt and must not be a filter option;
// - `review_no_candidates` is mostly score 0 with no candidate, but 2 rows
//   score 100 with one candidate: hiding "no candidates" goes by the rule;
// - 9 `review_no_hint` rows score 0 with no candidate: they are NOT hidden;
// - many ties at 100 and at 0, so the score order needs its id tie-break to
//   page without repeats.
// Name scores were not read; the second candidate is set 5 points under the
// first, so every row with two or more candidates is a close call.
import { computeConflicts } from "../../src/lib/conflicts";
import {
  filterUnmatched,
  joinUnmatched,
  sortUnmatched,
  unmatchedFacets,
  type UnmatchedRow,
  type UnmatchedSort,
} from "../../src/lib/conflicts/unmatched";
import { makeDataset } from "../../src/lib/data/testing";
import type {
  Dataset,
  Mention,
  SourceDocument,
} from "../../src/lib/data/types";
import { cafeRow, documentRow, mentionRow } from "./rows";

/** [rule, source type, match score, number of candidates, how many]. */
type Shape = [string, string, number, number, number];

export const LIVE_SHAPES: readonly Shape[] = [
  ["review_address_conflict", "blog", 100, 1, 2],
  ["review_ambiguous", "blog", 100, 2, 1],
  ["review_ambiguous", "blog", 91, 1, 1],
  ["review_ambiguous", "blog", 84.21, 1, 1],
  ["review_ambiguous", "blog", 82.76, 1, 1],
  ["review_ambiguous", "blog", 82.35, 1, 1],
  ["review_ambiguous", "blog", 62.5, 1, 1],
  ["review_ambiguous", "blog", 53.33, 1, 1],
  ["review_ambiguous", "blog", 50, 2, 1],
  ["review_ambiguous", "reddit", 100, 2, 1],
  ["review_ambiguous", "reddit", 83.87, 3, 1],
  ["review_ambiguous", "reddit", 83.33, 1, 1],
  ["review_ambiguous", "reddit", 81.82, 1, 3],
  ["review_ambiguous", "reddit", 81.25, 1, 1],
  ["review_ambiguous", "reddit", 70.59, 1, 1],
  ["review_ambiguous", "reddit", 66.67, 1, 2],
  ["review_ambiguous", "reddit", 60, 1, 1],
  ["review_ambiguous", "reddit", 52.17, 1, 1],
  ["review_ambiguous", "reddit", 44.44, 1, 2],
  ["review_ambiguous", "reddit", 40, 1, 1],
  ["review_ambiguous", "reddit", 23.08, 1, 1],
  ["review_ambiguous", "video", 100, 2, 1],
  ["review_ambiguous", "video", 62.86, 1, 1],
  ["review_ambiguous", "video", 60.87, 1, 1],
  ["review_ambiguous", "video", 47.06, 1, 1],
  ["review_borough_only", "blog", 100, 2, 1],
  ["review_borough_only", "blog", 100, 5, 3],
  ["review_borough_only", "blog", 80, 1, 1],
  ["review_borough_only", "reddit", 100, 2, 1],
  ["review_borough_only", "reddit", 100, 5, 2],
  ["review_borough_only", "reddit", 94.12, 1, 1],
  ["review_borough_only", "reddit", 80, 1, 3],
  ["review_borough_only", "reddit", 80, 2, 3],
  ["review_borough_only", "reddit", 72, 3, 1],
  ["review_borough_only", "reddit", 66.67, 3, 1],
  ["review_borough_only", "reddit", 61.54, 2, 1],
  ["review_borough_only", "reddit", 60, 2, 1],
  ["review_borough_only", "reddit", 40, 2, 1],
  ["review_borough_only", "reddit", 33.33, 2, 1],
  ["review_chain", "blog", 100, 1, 4],
  ["review_chain", "blog", 100, 2, 3],
  ["review_chain", "blog", 100, 3, 2],
  ["review_chain", "blog", 100, 4, 2],
  ["review_chain", "blog", 100, 5, 1],
  ["review_chain", "blog", 96.77, 2, 1],
  ["review_chain", "blog", 82.76, 3, 1],
  ["review_chain", "blog", 82.35, 2, 2],
  ["review_chain", "blog", 78.26, 1, 1],
  ["review_chain", "blog", 68.97, 1, 1],
  ["review_chain", "blog", 27.27, 1, 1],
  ["review_chain", "reddit", 100, 2, 5],
  ["review_chain", "reddit", 100, 3, 3],
  ["review_chain", "reddit", 100, 4, 1],
  ["review_chain", "reddit", 91, 1, 2],
  ["review_chain", "reddit", 91, 3, 1],
  ["review_chain", "reddit", 81.82, 2, 1],
  ["review_chain", "reddit", 80, 1, 1],
  ["review_chain", "video", 100, 2, 1],
  ["review_chain", "video", 83.33, 1, 3],
  ["review_generic_name", "reddit", 100, 1, 2],
  ["review_no_candidates", "blog", 0, 0, 28],
  ["review_no_candidates", "reddit", 100, 1, 2],
  ["review_no_candidates", "reddit", 0, 0, 88],
  ["review_no_candidates", "video", 0, 0, 9],
  ["review_no_hint", "reddit", 100, 2, 1],
  ["review_no_hint", "reddit", 100, 4, 3],
  ["review_no_hint", "reddit", 100, 5, 10],
  ["review_no_hint", "reddit", 84.21, 3, 1],
  ["review_no_hint", "reddit", 81.82, 1, 1],
  ["review_no_hint", "reddit", 53.33, 1, 1],
  ["review_no_hint", "reddit", 0, 0, 3],
  ["review_no_hint", "video", 100, 2, 2],
  ["review_no_hint", "video", 100, 3, 3],
  ["review_no_hint", "video", 100, 4, 1],
  ["review_no_hint", "video", 100, 5, 13],
  ["review_no_hint", "video", 94.12, 4, 1],
  ["review_no_hint", "video", 87.5, 3, 1],
  ["review_no_hint", "video", 84.21, 5, 1],
  ["review_no_hint", "video", 82.35, 1, 1],
  ["review_no_hint", "video", 80, 1, 1],
  ["review_no_hint", "video", 68.75, 1, 1],
  ["review_no_hint", "video", 40, 1, 1],
  ["review_no_hint", "video", 31.58, 2, 5],
  ["review_no_hint", "video", 28.57, 1, 1],
  ["review_no_hint", "video", 0, 0, 6],
];

/** Invented names in the shapes the live table holds (accents, twins). */
const NAMES = ["Smør Bakery", "K’Far", "Devoción", "Café Ünique", "SEM"];

function candidates(score: number, count: number, seed: number) {
  return Array.from({ length: count }, (_, index) => ({
    cafe_id: 70000 + seed * 10 + index,
    name: `CANDIDATE ${seed}-${index + 1}`,
    name_score: Math.max(0, Math.round((score - 5 * index) * 100) / 100),
    distance_m: null,
  }));
}

/**
 * Every live shape as one unmatched mention per row (275), in a scrambled id
 * order so "as listed" (id order) and "score" differ, plus three made-up
 * edge rows: a null score (in doubt, sorts last), a mention whose document is
 * not in the data (counts under no source) and a blank raw name.
 */
export function liveShapedDataset(): Dataset {
  const flat: {
    rule: string;
    source: string;
    score: number | null;
    cands: number;
  }[] = [];
  for (const [rule, source, score, cands, n] of LIVE_SHAPES) {
    for (let k = 0; k < n; k += 1) flat.push({ rule, source, score, cands });
  }
  flat.push({
    rule: "review_ambiguous",
    source: "video",
    score: null,
    cands: 1,
  });
  flat.push({
    rule: "review_chain",
    source: "(missing)",
    score: 12.5,
    cands: 1,
  });
  flat.push({ rule: "review_no_hint", source: "reddit", score: 0, cands: 0 });
  const size = flat.length;
  const documents: SourceDocument[] = [];
  const mentions: Mention[] = [];
  flat.forEach((shape, index) => {
    // 211 is prime and does not divide the size, so this is a permutation.
    const slot = (index * 211) % size;
    const id = 20000 + slot;
    const documentId = 40000 + slot;
    if (shape.source !== "(missing)") {
      documents.push(
        documentRow({
          id: documentId,
          source_type: shape.source,
          url: `https://example.test/live-shape/${slot}`,
        }),
      );
    }
    mentions.push(
      mentionRow({
        id,
        document_id: documentId,
        cafe_id: null,
        raw_name:
          index === size - 1
            ? "   "
            : `${NAMES[index % NAMES.length]} shape ${slot}`,
        match_score: shape.score,
        needs_review: true,
        match_reasons: { rule: shape.rule },
        match_candidates: candidates(shape.score ?? 0, shape.cands, slot),
      }),
    );
  });
  mentions.sort((a, b) => a.id - b.id);
  documents.sort((a, b) => a.id - b.id);
  return makeDataset({
    cafes: [1, 2].map((id) => cafeRow({ id, name: `QUIET CAFE ${id}` })),
    documents,
    mentions,
    matchReviews: [],
  });
}

export const FIRST_RULE = "review_ambiguous";
export const SECOND_RULE = "review_no_candidates";

/**
 * Criterion 6: 120 in-doubt unmatched mentions of `FIRST_RULE` (distinct low
 * scores, so the score order is fixed, with one tie) plus 10 of
 * `SECOND_RULE`, alternating video and reddit documents.
 */
export function twoRuleDataset(): Dataset {
  const documents: SourceDocument[] = [];
  const mentions: Mention[] = [];
  for (let index = 0; index < 130; index += 1) {
    const first = index < 120;
    documents.push(
      documentRow({
        id: 6000 + index,
        source_type: index % 2 === 0 ? "video" : "reddit",
        url: `https://example.test/two-rule/${index}`,
      }),
    );
    mentions.push(
      mentionRow({
        id: 7000 + index,
        document_id: 6000 + index,
        cafe_id: null,
        raw_name: `Two Rule Cafe ${index}`,
        // Scores 0.5 .. 60 in a scrambled order; ids 7000 and 7001 tie.
        match_score: first
          ? ((((index === 1 ? 0 : index) * 37) % 120) + 1) / 2
          : 0,
        needs_review: true,
        match_reasons: { rule: first ? FIRST_RULE : SECOND_RULE },
        match_candidates: first
          ? [
              {
                cafe_id: 8800 + index,
                name: `TWO RULE CANDIDATE ${index}`,
                name_score: 40,
                distance_m: null,
              },
            ]
          : [],
      }),
    );
  }
  return makeDataset({
    cafes: [cafeRow({ id: 1, name: "QUIET CAFE" })],
    documents,
    mentions,
    matchReviews: [],
  });
}

export interface ListChoice {
  rule?: string | null;
  source?: string | null;
  hideNoCandidates?: boolean;
  sort?: UnmatchedSort;
}

/**
 * What the page should list for a choice, by the task 163 library: rows
 * joined, facets over all rows, a rule or source outside the facets ignored,
 * then filtered and sorted. `total` is the unfiltered length.
 */
export function expectedList(dataset: Dataset, choice: ListChoice) {
  const all: UnmatchedRow[] = joinUnmatched(
    dataset,
    computeConflicts(dataset).unmatchedMentions,
  );
  const facets = unmatchedFacets(all);
  const rule =
    choice.rule != null && facets.rules.some((f) => f.value === choice.rule)
      ? choice.rule
      : null;
  const source =
    choice.source != null &&
    facets.sources.some((f) => f.value === choice.source)
      ? choice.source
      : null;
  const rows = sortUnmatched(
    filterUnmatched(all, {
      rule,
      source,
      hideNoCandidates: choice.hideNoCandidates === true,
    }),
    choice.sort ?? "as_listed",
  );
  return {
    ids: rows.map((row) => row.mention.id),
    rows,
    total: all.length,
    facets,
    rule,
    source,
    filtered:
      rule !== null || source !== null || choice.hideNoCandidates === true,
  };
}
