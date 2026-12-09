// Task 109: shared pieces of the conflict-flag tests (list badges, the
// conflict filter, the detail panel and the `/conflicts` page).
//
// The reference for every expectation is `computeConflicts` (task 105); the
// tests never restate its rules. The synthetic rows copy shapes read from the
// live tables on 2026-12-09 with read-only selects on `cafe_mentions`,
// `documents`, `cafe_match_reviews` and `attribute_evidence` (the Supabase MCP
// tool; nothing was written):
// - matched live mentions score 18.18, 31.58, 45.16, 50, 54.55 and 66.67 when
//   they are under 80; the committed fixture holds none of them (its lowest
//   matched score is 81.82), so the low-score reason needs synthetic rows;
// - no live score is null, but the schema allows it and the rule calls it low;
// - most cafes with a pending review have 1 to 11 of them, and one has 3,529;
// - 275 live mentions are unmatched; 29 raw names are shared by several of
//   them, names run from 3 to 41 characters and some carry accents or a curly
//   apostrophe; every one has an https document URL and 0 to 5 candidates;
// - the top two candidate name scores differ by 0, 0.54, 2.35 ... 6.25, then
//   12.12 and more: nothing sits on the 10 point line, so both sides of it
//   are made up here;
// - every live disagreement has two values with two different dates, so the
//   same-date, undated and three-value cases are made up too.
// No text is copied from a person; the names below are invented.
import { computeConflicts, type ConflictKind } from "../../src/lib/conflicts";
import { makeDataset } from "../../src/lib/data/testing";
import type {
  AttributeValue,
  Cafe,
  Dataset,
  MatchReview,
  Mention,
  SourceDocument,
} from "../../src/lib/data/types";
import { cafeRow, documentRow, entry, mentionRow } from "./rows";

export const KINDS: readonly ConflictKind[] = [
  "attribute_disagreement",
  "identity_doubt",
  "newer_contradicts_older",
];

/** The five values of the `conflict` URL parameter. */
export const CONFLICT_FILTER_VALUES = [
  "any",
  "attribute_disagreement",
  "identity_doubt",
  "newer_contradicts_older",
  "none",
] as const;

export type ConflictFilterValue = (typeof CONFLICT_FILTER_VALUES)[number];

/** A kind as shown: "attribute disagreement" or "attribute_disagreement". */
export const KIND_LABELS: Record<ConflictKind, RegExp> = {
  attribute_disagreement: /attribute[ _]disagreement/i,
  identity_doubt: /identity[ _]doubt/i,
  newer_contradicts_older: /newer[ _]contradicts[ _]older/i,
};

/** The reason names of the rules, which must never reach the screen. */
export const RAW_REASON = /low_score|close_candidates|sources_disagree/;

/** A value that was printed without being formatted. */
export const RAW_VALUE = /undefined|\[object|\bNaN\b|\bnull\b|Invalid Date/;

/** The fixture pairs recorded in `fixtures/README.md` (and criterion 1). */
export const ATTRIBUTE_DISAGREEMENT_CAFES = [
  417, 608, 739, 1049, 1201, 1599, 3194,
];

export function norm(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The text of an element with a space between its text nodes, for whole-word
 * checks: "outlets" and "none" in neighbouring elements stay two words.
 */
export function words(element: Element | null | undefined): string {
  if (!element) return "";
  const walker = element.ownerDocument.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT,
  );
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? "");
  return norm(parts.join(" "));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `laptop_friendly` is shown as "laptop_friendly" or "Laptop friendly". */
export function shows(element: Element, value: string): boolean {
  const pattern = escapeRegExp(value).replace(/_/g, "[_ ]");
  return new RegExp(pattern, "i").test(norm(element.textContent));
}

/** True when `value` stands in the element as a whole word, in any case. */
export function showsWord(element: Element, value: string): boolean {
  const pattern = escapeRegExp(value).replace(/_/g, "[_ ]");
  return new RegExp(`(?<![\\w.])${pattern}(?![\\w])`, "i").test(words(element));
}

/** Ids of the cafes `computeConflicts` gives `kind`, ascending. */
export function cafesWithKind(dataset: Dataset, kind: ConflictKind): number[] {
  return [...computeConflicts(dataset).byCafe.values()]
    .filter((cafe) => cafe.kinds.includes(kind))
    .map((cafe) => cafe.cafe_id);
}

/** Ids of the cafes of the dataset the `conflict` filter value selects. */
export function expectedForFilter(
  dataset: Dataset,
  value: ConflictFilterValue,
): number[] {
  const { byCafe } = computeConflicts(dataset);
  return dataset.cafes
    .map((cafe) => cafe.id)
    .filter((id) => {
      const found = byCafe.get(id);
      if (value === "none") return found === undefined;
      if (value === "any") return found !== undefined;
      return found?.kinds.includes(value) ?? false;
    })
    .sort((a, b) => a - b);
}

const MONTHS = [
  ["Jan", "January"],
  ["Feb", "February"],
  ["Mar", "March"],
  ["Apr", "April"],
  ["May", "May"],
  ["Jun", "June"],
  ["Jul", "July"],
  ["Aug", "August"],
  ["Sep", "September"],
  ["Oct", "October"],
  ["Nov", "November"],
  ["Dec", "December"],
] as const;

/**
 * True when the element shows the day of `iso` (read as UTC): a `<time>`
 * whose `datetime` is that instant or that day, or the day written out as
 * "22 Aug 2025", "Aug 22, 2025", "22 August 2025", "August 22, 2025" or
 * "2025-08-22". The spec does not fix the date format.
 */
export function showsDate(element: Element, iso: string): boolean {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return false;
  const date = new Date(instant);
  const day = date.toISOString().slice(0, 10);
  for (const time of Array.from(element.querySelectorAll("time[datetime]"))) {
    const stamp = time.getAttribute("datetime") ?? "";
    if (stamp.slice(0, 10) === day || Date.parse(stamp) === instant) {
      return true;
    }
  }
  const [short, long] = MONTHS[date.getUTCMonth()] ?? ["", ""];
  const d = date.getUTCDate();
  const y = date.getUTCFullYear();
  const text = words(element);
  return [
    `${d} ${short} ${y}`,
    `${d} ${long} ${y}`,
    `${short} ${d}, ${y}`,
    `${long} ${d}, ${y}`,
    day,
  ].some((written) => text.includes(written));
}

/** Links that open a source: `<a target="_blank">`. */
export function sourceLinks(root: ParentNode): HTMLAnchorElement[] {
  return Array.from(
    root.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]'),
  );
}

/** True when `root` links to `url` in a new tab with a safe `rel`. */
export function linksTo(root: ParentNode, url: string): boolean {
  return sourceLinks(root).some((anchor) => {
    const rel = (anchor.getAttribute("rel") ?? "").split(/\s+/);
    return (
      anchor.getAttribute("href") === url &&
      rel.includes("noopener") &&
      rel.includes("noreferrer")
    );
  });
}

/** `a` comes before `b` in the document. */
export function precedes(a: Node, b: Node): boolean {
  return (
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  );
}

// ---------------------------------------------------------------------------
// Synthetic rows
// ---------------------------------------------------------------------------

export const SPLIT_ID = 900;
export const CALM_ID = 901;
export const EMPTY_ID = 902;

/** One mention's say on the attribute under test. */
export interface Saying {
  value: AttributeValue;
  quote: string | null;
  /** The document's `published_at`; null for an undated source. */
  published_at: string | null;
  /** The document's URL. Default: a distinct https address. */
  url?: string | null;
  /** True to leave the document row out of the dataset. */
  noDocument?: boolean;
}

export function sourceUrl(index: number): string {
  return `https://example.test/source/${index + 1}?a=1&b=two`;
}

/**
 * Cafe 900 "SPLIT CAFE" with one mention per saying, all on `attribute`.
 * Every mention is a clean match (score 100, no candidates), so the only
 * conflicts are the ones the sayings make. Cafe 901 "CALM CAFE" has one
 * mention and no conflict; cafe 902 "EMPTY CAFE" has no mention at all.
 */
export function splitDataset(
  attribute: string,
  sayings: readonly Saying[],
): Dataset {
  const cafes: Cafe[] = [
    cafeRow({ id: SPLIT_ID, name: "SPLIT CAFE" }),
    cafeRow({ id: CALM_ID, name: "CALM CAFE" }),
    cafeRow({ id: EMPTY_ID, name: "EMPTY CAFE" }),
  ];
  const documents: SourceDocument[] = [
    documentRow({ id: 400, url: "https://example.test/calm" }),
  ];
  const mentions: Mention[] = [
    mentionRow({
      id: 9400,
      document_id: 400,
      cafe_id: CALM_ID,
      raw_name: "Calm Cafe",
      attributes: { [attribute]: entry("calm value", "nothing to see here") },
    }),
  ];
  sayings.forEach((saying, index) => {
    if (saying.noDocument !== true) {
      documents.push(
        documentRow({
          id: 500 + index,
          source_type: "blog",
          url: saying.url === undefined ? sourceUrl(index) : saying.url,
          published_at: saying.published_at,
        }),
      );
    }
    mentions.push(
      mentionRow({
        id: 9100 + index,
        document_id: 500 + index,
        cafe_id: SPLIT_ID,
        raw_name: `Split Cafe ${index + 1}`,
        evidence: null,
        attributes: { [attribute]: entry(saying.value, saying.quote) },
      }),
    );
  });
  return makeDataset({ cafes, mentions, documents, matchReviews: [] });
}

export const DOUBT_ID = 900;

export function reviewRow(overrides: Partial<MatchReview> = {}): MatchReview {
  return {
    id: 70001,
    source: "overture",
    source_id: "ovt-70001",
    candidate_cafe_id: DOUBT_ID,
    score: 81.25,
    reasons: { rule: "review_ambiguous", name_score: 81.25 },
    status: "pending",
    ...overrides,
  };
}

/**
 * Cafe 900 "DOUBT CAFE" with the given mentions (matched to it unless they
 * say otherwise) and review rows, beside cafe 901 with one clean mention.
 */
export function doubtDataset(options: {
  mentions?: Partial<Mention>[];
  reviews?: Partial<MatchReview>[];
}): Dataset {
  const mentions = (options.mentions ?? []).map((overrides, index) =>
    mentionRow({
      id: 9200 + index,
      cafe_id: DOUBT_ID,
      raw_name: `Dowt Cafe ${index + 1}`,
      ...overrides,
    }),
  );
  const reviews = (options.reviews ?? []).map((overrides, index) =>
    reviewRow({
      id: 70001 + index,
      source_id: `ovt-${70001 + index}`,
      ...overrides,
    }),
  );
  return makeDataset({
    cafes: [
      cafeRow({ id: DOUBT_ID, name: "DOUBT CAFE" }),
      cafeRow({ id: CALM_ID, name: "CALM CAFE" }),
    ],
    documents: [documentRow({ id: 10 })],
    mentions: [
      ...mentions,
      mentionRow({ id: 9400, cafe_id: CALM_ID, raw_name: "Calm Cafe" }),
    ],
    matchReviews: reviews,
  });
}

/** Two scored candidates whose name scores are `gap` points apart. */
export function candidatesApart(gap: number): Mention["match_candidates"] {
  return [
    { cafe_id: DOUBT_ID, name: "DOUBT CAFE", name_score: 95, distance_m: 12 },
    {
      cafe_id: 7001,
      name: "DOUBT CAFE ANNEX",
      name_score: Math.round((95 - gap) * 100) / 100,
      distance_m: null,
    },
  ];
}

/** Raw names seen among live unmatched mentions: accents, apostrophes, twins. */
const UNMATCHED_NAMES = [
  "Smør Bakery",
  "K’Far",
  "Devoción",
  "Georgie's Cafe & Bar",
  "Georgie's Cafe & Bar",
  "La Farine Pâtisserie et Café",
  "SEM",
];

/**
 * `count` unmatched mentions that all have a doubt reason (score 0 or a low
 * score), each with its own document and URL, on top of three cafes with no
 * conflict. The raw name ends in the mention's number, so each one can be
 * told apart, and starts with a name shape seen in the live table.
 */
export function unmatchedDataset(count: number): Dataset {
  const documents: SourceDocument[] = [];
  const mentions: Mention[] = [];
  for (let index = 0; index < count; index += 1) {
    const number = String(index + 1).padStart(3, "0");
    documents.push(
      documentRow({
        id: 3000 + index,
        source_type: index % 2 === 0 ? "reddit" : "video",
        url: `https://example.test/unmatched/${number}`,
      }),
    );
    const scored = index % 3 === 1;
    mentions.push(
      mentionRow({
        id: 5000 + index,
        document_id: 3000 + index,
        cafe_id: null,
        raw_name: `${UNMATCHED_NAMES[index % UNMATCHED_NAMES.length]} no.${number}`,
        match_score: scored ? 31.58 : 0,
        needs_review: true,
        match_reasons: {
          rule: scored ? "review_no_hint" : "review_no_candidates",
        },
        match_candidates: scored
          ? [
              {
                cafe_id: 8000 + index,
                name: `COFFEE BAR ${number}`,
                name_score: 31.58,
                distance_m: null,
              },
              {
                cafe_id: 9000 + index,
                name: `COFFEE BAR TWIN ${number}`,
                name_score: 31.58,
                distance_m: 120.5,
              },
            ]
          : [],
      }),
    );
  }
  return makeDataset({
    cafes: [1, 2, 3].map((id) => cafeRow({ id, name: `QUIET CAFE ${id}` })),
    documents,
    mentions,
    matchReviews: [],
  });
}

/** The raw name `unmatchedDataset` gives its mention number `index` (0-based). */
export function unmatchedName(index: number): string {
  const number = String(index + 1).padStart(3, "0");
  return `${UNMATCHED_NAMES[index % UNMATCHED_NAMES.length]} no.${number}`;
}
