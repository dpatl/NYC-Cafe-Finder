// Synthetic datasets for tests. Not used by the app. The same options always
// give the same rows: nothing here is random or reads the clock.
import type {
  Cafe,
  Creator,
  Dataset,
  MatchReview,
  Mention,
  SourceDocument,
} from "./types";

export interface MakeDatasetOptions {
  /** How many cafes to generate when `cafes` is not given. Default 12. */
  cafeCount?: number;
  /** A section given here is used exactly as given, not generated. */
  cafes?: Cafe[];
  mentions?: Mention[];
  documents?: SourceDocument[];
  creators?: Creator[];
  matchReviews?: MatchReview[];
}

const DEFAULT_CAFE_COUNT = 12;
const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
const CATEGORIES = ["coffee", null, "bubble_tea", "tea", "bakery"];
const SOURCE_TYPES = ["video", "reddit", "blog", "review"];
const SENTIMENTS = ["positive", "neutral", "mixed", "negative"];
const WIFI = ["available", "none", "slow"];

function pick<T>(list: readonly T[], index: number): T {
  return list[index % list.length] as T;
}

function makeCafes(count: number): Cafe[] {
  return Array.from({ length: count }, (_, index): Cafe => {
    const id = index + 1;
    return {
      id,
      name: `SYNTHETIC CAFE ${id}`,
      chain: id % 10 === 0 ? "Synthetic Chain" : null,
      category: pick(CATEGORIES, index),
      work_friendly: id % 4 === 0 ? true : null,
      match_exclude: id % 25 === 0 ? "generic_name" : null,
      match_exclude_reason: id % 25 === 0 ? "name is too generic" : null,
      address: `${id} SYNTHETIC STREET`,
      borough: pick(BOROUGHS, index),
      zipcode: String(10001 + (index % 200)),
      source: "nyc_dohmh_inspections",
      website: null,
      is_airport: false,
      latitude: null,
      longitude: null,
    };
  });
}

function makeCreators(): Creator[] {
  return [1, 2, 3].map((id) => ({
    id,
    name: `Synthetic Creator ${id}`,
    niche: "cafes",
    tiktok_handle: `synthetic${id}`,
    instagram_handle: null,
    youtube_handle: null,
  }));
}

/** One document per four cafes, at least one when there is any cafe. */
function makeDocuments(
  cafeCount: number,
  creators: Creator[],
): SourceDocument[] {
  const count = Math.ceil(cafeCount / 4);
  return Array.from({ length: count }, (_, index): SourceDocument => {
    const id = index + 1;
    const sourceType = pick(SOURCE_TYPES, index);
    const creator =
      sourceType === "video" && creators.length > 0
        ? pick(creators, index)
        : null;
    const month = String((index % 12) + 1).padStart(2, "0");
    return {
      id,
      source_type: sourceType,
      source_name: sourceType === "video" ? "tiktok" : sourceType,
      url: `https://example.test/${sourceType}/${id}`,
      creator_id: creator?.id ?? null,
      title: `Synthetic ${sourceType} ${id}`,
      published_at: `2026-${month}-15T12:00:00+00:00`,
      collected_at: "2026-12-01T00:00:00+00:00",
      media_kind: sourceType === "video" ? "video" : "text",
      account_handle: creator ? `synthetic${creator.id}` : null,
      account_url: null,
    };
  });
}

/**
 * Two mentions for every third cafe (they disagree on wifi), one for the
 * next, none for the one after, and an unmatched mention every fifth cafe.
 */
function makeMentions(cafes: Cafe[], documents: SourceDocument[]): Mention[] {
  if (documents.length === 0) return [];
  const mentions: Mention[] = [];
  const add = (cafe: Cafe | null, index: number, variant: number): void => {
    const id = mentions.length + 1;
    const doc = pick(documents, index + variant);
    const wifi = pick(WIFI, index + variant);
    const needsReview = cafe === null || id % 4 === 0;
    mentions.push({
      id,
      document_id: doc.id,
      cafe_id: cafe?.id ?? null,
      raw_name: cafe ? `Synthetic Cafe ${cafe.id}` : `Unknown Cafe ${id}`,
      location_hint: cafe?.borough ?? null,
      attributes: {
        wifi: {
          value: wifi,
          evidence: `wifi is ${wifi} here`,
          locator: { found: true, section: "post" },
        },
        laptop_friendly: {
          value: variant === 0,
          evidence: null,
          locator: { found: false, section: null },
        },
        ...(id % 3 === 0
          ? {
              seating_types: {
                value: ["couches", "bar stools"],
                evidence: "couches and bar stools",
                locator: null,
              },
            }
          : {}),
      },
      sentiment: pick(SENTIMENTS, id),
      evidence: `synthetic quote ${id}`,
      match_score: cafe === null ? 0 : needsReview ? 62.5 : 100,
      needs_review: needsReview,
      match_reasons: {
        rule: cafe === null ? "review_no_candidates" : "address_match",
      },
      match_candidates: cafe
        ? [
            {
              cafe_id: cafe.id,
              name: cafe.name,
              name_score: 100,
              distance_m: null,
            },
          ]
        : null,
    });
  };
  cafes.forEach((cafe, index) => {
    if (index % 3 === 0) {
      add(cafe, index, 0);
      add(cafe, index, 1);
    } else if (index % 3 === 1) {
      add(cafe, index, 0);
    }
    if (index % 5 === 0) add(null, index, 2);
  });
  return mentions;
}

/** A pending identity review for every seventh cafe. */
function makeMatchReviews(cafes: Cafe[]): MatchReview[] {
  return cafes
    .filter((_, index) => index % 7 === 0)
    .map((cafe, index) => ({
      id: index + 1,
      source: "overture",
      source_id: `synthetic-${cafe.id}`,
      candidate_cafe_id: cafe.id,
      score: 81.25,
      reasons: { rule: "review_ambiguous", name_score: 81.25 },
      status: "pending",
    }));
}

/**
 * Builds a schema-valid `Dataset`. Sections not given are generated from the
 * sections they point at (documents from creators, mentions from cafes and
 * documents), so the result has no dangling ids unless a given section has.
 */
export function makeDataset(options: MakeDatasetOptions = {}): Dataset {
  const cafes =
    options.cafes ?? makeCafes(options.cafeCount ?? DEFAULT_CAFE_COUNT);
  const creators = options.creators ?? makeCreators();
  const documents = options.documents ?? makeDocuments(cafes.length, creators);
  const mentions = options.mentions ?? makeMentions(cafes, documents);
  const matchReviews = options.matchReviews ?? makeMatchReviews(cafes);
  return {
    meta: {
      generated_at: "2026-01-01T00:00:00Z",
      origin: "fixture",
      counts: {
        cafes: cafes.length,
        mentions: mentions.length,
        documents: documents.length,
        creators: creators.length,
        matchReviews: matchReviews.length,
      },
    },
    cafes,
    mentions,
    documents,
    creators,
    matchReviews,
  };
}
