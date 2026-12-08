// Task 107: shared pieces of the cafe detail tests.
//
// `DetailContract` is the shape the tests read from `cafeDetail()`. The
// implementation may return more fields; it must return at least these.
//
// `detailDataset()` is synthetic, but its awkward values copy shapes seen in
// the live tables on 2026-12-08 (read-only selects on `cafe_mentions`,
// `documents` and `cafes`; nothing was written): a `closes` of "24:00", a
// fractional score (94.74 live, 94.12 here as the criterion says), quotes and
// order names holding "&" and an emoji, exclude reasons with an apostrophe,
// and a legacy candidate with no `name_score` or `distance_m`. The live
// documents all have an https URL and a published date; the schema allows
// both to be null, so the null, unsafe and missing cases are made up here.
// No text is copied from a person.
import { evidenceRows, type EvidenceRow } from "../../src/lib/data/derive";
import { makeDataset } from "../../src/lib/data/testing";
import type { Cafe, Dataset, Mention } from "../../src/lib/data/types";
import { cafeRow, creatorRow, documentRow, entry, mentionRow } from "./rows";

export interface DetailContract {
  cafe: Cafe;
  /** Matched live mentions of this cafe, in dataset order. */
  mentions: Mention[];
  sections: {
    work_friendly: { evidence: EvidenceRow[] };
    match_exclude: { reason: string | null };
    category: { source: string };
    /** Every attribute outside WORK_ATTRIBUTES, one group per key. */
    other: { attribute: string; evidence: EvidenceRow[] }[];
  };
}

export const SPEC_WORK_ATTRIBUTES: readonly string[] = [
  "laptop_friendly",
  "wifi",
  "outlets",
  "seating",
  "noise",
  "laptop_policy",
  "time_limit_minutes",
];

export function rowKey(row: EvidenceRow): string {
  return `${row.mention_id}:${row.attribute}`;
}

export function byKey(rows: readonly EvidenceRow[]): EvidenceRow[] {
  return [...rows].sort((a, b) => rowKey(a).localeCompare(rowKey(b)));
}

/** The reference: every evidence row of one cafe, from the data layer. */
export function cafeEvidence(dataset: Dataset, cafeId: number): EvidenceRow[] {
  return evidenceRows(dataset).filter((row) => row.cafe_id === cafeId);
}

/** Every evidence row a detail holds, over all its sections. */
export function allEvidence(detail: DetailContract): EvidenceRow[] {
  return [
    ...detail.sections.work_friendly.evidence,
    ...detail.sections.other.flatMap((group) => group.evidence),
  ];
}

export const IDS = {
  excluded: 7,
  bare: 73,
  evidence: 500,
  /** Ids that contain or extend 500, to catch a prefix or text match. */
  near: [5, 50, 5000, 1500] as const,
} as const;

export const QUOTES = {
  laptop: "bring your laptop, nobody minds",
  vibe: "low light and soft chairs",
  closes: "open until midnight every night",
  limit: "two hour limit on weekends",
  early: "they shut early on sundays",
  order: "\u{1F4CD} get the cold brew & yuzu, trust me",
  mentionOnly: "the second mention's own quote",
  markup: '<img src=x onerror="alert(1)"> plugs & <b>few</b> outlets',
  javascript: "quote behind a javascript link",
  nullUrl: "quote behind a document with no url",
  orphan: "quote whose document is missing",
  dataUrl: "quote behind a data link",
  mixedCase: "quote behind a disguised javascript link",
  unmatched: "unmatched quote that belongs to no cafe",
  otherCafe: "quote that belongs to cafe 5000",
} as const;

export const UNSAFE_URLS: readonly string[] = [
  "javascript:alert(document.cookie)",
  "data:text/html,<script>alert(1)</script>",
  " JaVaScRiPt:alert(1)",
];

/**
 * Cafe 7: every mark set, excluded with a reason, no mentions.
 * Cafe 73: no mark set, no mentions.
 * Cafe 500: seven mentions covering every value type and every awkward
 * source: no creator, no date, no url, an unsafe url, no document at all.
 * Cafes 5, 50, 1500, 5000 and one unmatched mention must never show up.
 */
export function detailDataset(): Dataset {
  const cafes = [
    cafeRow({
      id: IDS.excluded,
      name: "EXCLUDED CAFE",
      category: "tea",
      work_friendly: true,
      match_exclude: "generic_name",
      match_exclude_reason: "name is a common word",
      source: "overture",
    }),
    cafeRow({
      id: IDS.bare,
      name: "BARE CAFE",
      category: null,
      work_friendly: null,
      match_exclude: null,
      match_exclude_reason: null,
    }),
    cafeRow({ id: IDS.evidence, name: "EVIDENCE CAFE", category: "coffee" }),
    ...IDS.near.map((id) => cafeRow({ id, name: `NEAR ${id} CAFE` })),
  ];
  const documents = [
    documentRow({
      id: 10,
      creator_id: 100,
      account_handle: "testcreator",
      published_at: "2026-06-15T12:00:00+00:00",
    }),
    documentRow({
      id: 11,
      source_type: "reddit",
      source_name: "reddit",
      url: "https://example.test/reddit/11?a=1&b=two#c",
      published_at: null,
      title: null,
    }),
    documentRow({ id: 12, source_type: "blog", url: UNSAFE_URLS[0] ?? null }),
    documentRow({ id: 13, source_type: "review", url: null }),
    documentRow({
      id: 14,
      source_type: "blog",
      url: UNSAFE_URLS[1] ?? null,
      creator_id: 555,
      account_handle: "someblog.test",
    }),
    documentRow({ id: 15, url: UNSAFE_URLS[2] ?? null }),
    documentRow({ id: 16, url: "https://example.test/video/16" }),
  ];
  const mentions = [
    mentionRow({
      id: 9001,
      document_id: 10,
      cafe_id: IDS.evidence,
      raw_name: "Evidnce Cafe",
      attributes: {
        laptop_friendly: entry(true, QUOTES.laptop),
        vibe: entry(["cozy", "dim"], QUOTES.vibe),
        closes: entry("24:00", QUOTES.closes),
        time_limit_minutes: entry(120, QUOTES.limit),
        open_late: entry(false, QUOTES.early),
        what_to_order: entry(["Cold Brew & Yuzu"], QUOTES.order),
      },
      match_score: 94.12,
      needs_review: true,
      match_reasons: { rule: "review_no_hint", name_score: 94.12 },
      match_candidates: [
        {
          cafe_id: IDS.evidence,
          name: "EVIDENCE CAFE",
          name_score: 94.12,
          distance_m: 347.5,
        },
        {
          cafe_id: 567,
          name: "CULTURE 36",
          name_score: 82.35,
          distance_m: 635.6,
        },
        {
          cafe_id: 2010,
          name: "THE CONCRETE JUNGLE",
          reason: "legacy_link",
          legacy_mention_id: 5,
        },
      ],
    }),
    mentionRow({
      id: 9002,
      document_id: 11,
      cafe_id: IDS.evidence,
      raw_name: "Café Évidence <b>bold</b>",
      evidence: QUOTES.mentionOnly,
      attributes: {
        wifi: entry("slow", null),
        outlets: entry("few", QUOTES.markup),
      },
      match_candidates: null,
    }),
    mentionRow({
      id: 9003,
      document_id: 12,
      cafe_id: IDS.evidence,
      attributes: { noise: entry("quiet", QUOTES.javascript) },
    }),
    mentionRow({
      id: 9004,
      document_id: 13,
      cafe_id: IDS.evidence,
      sentiment: null,
      match_score: null,
      match_candidates: [],
      attributes: { seating: entry("ample", QUOTES.nullUrl) },
    }),
    mentionRow({
      id: 9005,
      document_id: 999,
      cafe_id: IDS.evidence,
      attributes: { outlets: entry("many", QUOTES.orphan) },
    }),
    mentionRow({
      id: 9006,
      document_id: 14,
      cafe_id: IDS.evidence,
      attributes: { bathroom: entry("yes", QUOTES.dataUrl) },
    }),
    mentionRow({
      id: 9007,
      document_id: 15,
      cafe_id: IDS.evidence,
      attributes: { crowding: entry("busy", QUOTES.mixedCase) },
    }),
    mentionRow({
      id: 9010,
      document_id: 16,
      cafe_id: null,
      raw_name: "Nobody Knows",
      evidence: QUOTES.unmatched,
      needs_review: true,
      match_score: 0,
      attributes: { outlets: entry("none", QUOTES.unmatched) },
    }),
    mentionRow({
      id: 9011,
      document_id: 16,
      cafe_id: 5000,
      raw_name: "Near Five Thousand",
      evidence: QUOTES.otherCafe,
      attributes: { outlets: entry("none", QUOTES.otherCafe) },
    }),
  ];
  return makeDataset({
    cafes,
    mentions,
    documents,
    creators: [creatorRow({ id: 100, name: "Test Creator" })],
    matchReviews: [],
  });
}
