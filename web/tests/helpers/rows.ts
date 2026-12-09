// Small row builders for the data-layer tests (task 104). Each returns a row
// that passes the zod schema; pass only the fields a test cares about.
//
// The shapes mirror rows in `fixtures/dataset.json` (a snapshot of real rows):
// loose attribute entries with a `locator`, optional extra keys, nullable
// hints and titles. The text is made up; nothing here is copied from a person.
import { datasetSchema } from "../../src/lib/data/schema";
import type {
  AttributeEntry,
  AttributeValue,
  Cafe,
  Creator,
  Dataset,
  Mention,
  SourceDocument,
} from "../../src/lib/data/types";
import { readWeb } from "./repo";

export function cafeRow(overrides: Partial<Cafe> = {}): Cafe {
  return {
    id: 1,
    name: "TEST CAFE",
    chain: null,
    category: "coffee",
    work_friendly: null,
    match_exclude: null,
    match_exclude_reason: null,
    address: "1 TEST STREET",
    borough: "Manhattan",
    zipcode: "10001",
    source: "nyc_dohmh_inspections",
    website: null,
    is_airport: false,
    latitude: null,
    longitude: null,
    ...overrides,
  };
}

export function documentRow(
  overrides: Partial<SourceDocument> = {},
): SourceDocument {
  return {
    id: 10,
    source_type: "video",
    source_name: "tiktok",
    url: "https://example.test/video/10",
    creator_id: null,
    title: "a test video",
    published_at: "2026-11-26T21:14:16+00:00",
    collected_at: "2026-11-27T00:55:51.674976+00:00",
    media_kind: "video",
    account_handle: null,
    account_url: null,
    ...overrides,
  };
}

export function creatorRow(overrides: Partial<Creator> = {}): Creator {
  return {
    id: 100,
    name: "Test Creator",
    niche: "cafes",
    tiktok_handle: "testcreator",
    instagram_handle: null,
    youtube_handle: null,
    ...overrides,
  };
}

/** An attribute entry as the pipeline writes it: value, evidence, locator. */
export function entry(
  value: AttributeValue,
  evidence: string | null,
  extra: Record<string, unknown> = {},
): AttributeEntry {
  return {
    value,
    evidence,
    locator: { found: true, section: "post" },
    ...extra,
  };
}

export function mentionRow(overrides: Partial<Mention> = {}): Mention {
  return {
    id: 1000,
    document_id: 10,
    cafe_id: 1,
    raw_name: "Test Cafe",
    location_hint: null,
    attributes: {},
    sentiment: "positive",
    evidence: "the mention's own quote",
    match_score: 100,
    needs_review: false,
    match_reasons: { rule: "address_match" },
    match_candidates: null,
    ...overrides,
  };
}

/** The committed fixture, parsed with the schema. Read from disk each call. */
export function loadFixture(): Dataset {
  const raw: unknown = JSON.parse(readWeb("fixtures", "dataset.json"));
  return datasetSchema.parse(raw);
}

/** Total number of attribute keys over a list of mentions. */
export function attributeKeyCount(mentions: readonly Mention[]): number {
  return mentions.reduce(
    (sum, mention) => sum + Object.keys(mention.attributes).length,
    0,
  );
}

/** Freezes an object and everything it holds, so a mutation throws. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}
