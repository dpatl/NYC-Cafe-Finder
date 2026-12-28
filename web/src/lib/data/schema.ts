// The shape of the data the viewer reads, as one `Dataset` object. The same
// schema validates the committed fixture (`fixtures/dataset.json`) and, later,
// rows read from Supabase.
//
// Rules that are easy to get wrong:
// - `match_score` and a review `score` are 0 to 100, not 0 to 1.
// - `attributes`, `match_reasons`, review `reasons` and candidates carry keys
//   the pipeline adds over time, so those objects are loose: unknown keys are
//   kept, not stripped.
// - Vocabularies the pipeline owns (category, borough, sentiment, source type,
//   rule names) stay plain strings; only `meta.origin` is a closed list.
// - Strings are never trimmed or otherwise changed.
import { z } from "zod";

const id = z.number().int();
const text = z.string();
const optionalText = z.string().nullable();
/** A 0 to 100 score. Fractions are normal (81.25). */
const score = z.number().min(0).max(100);

export const cafeSchema = z.object({
  id,
  name: text,
  chain: optionalText,
  category: optionalText,
  work_friendly: z.boolean().nullable(),
  match_exclude: optionalText,
  match_exclude_reason: optionalText,
  address: optionalText,
  borough: optionalText,
  zipcode: optionalText,
  /** Nullable in the database (no null rows when this was written). */
  source: optionalText,
  website: optionalText,
  is_airport: z.boolean(),
  /**
   * Double precision in the database (task 169). Required keys: the live
   * reader always selects them. Null on a few rows; a row with exactly one
   * set is accepted, and the map treats it as having no coordinates.
   */
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  /**
   * Text as stored, not parsed (task 310). Optional: the committed fixture
   * leaves it out. Null on every live row until the pipeline fills it.
   */
  opening_hours: optionalText.optional(),
});

/**
 * A cafe photo with its credit (task 310). The database has no photo column
 * yet, so no live reader produces one.
 */
export const photoSchema = z.object({
  cafe_id: id,
  image_url: text,
  source_url: text,
  credit: text,
});

/** What an attribute says: `"yes"`, `true`, `120`, `["couches"]`. */
export const attributeValueSchema = z.union([
  z.string(),
  z.boolean(),
  z.number(),
  z.array(z.union([z.string(), z.number(), z.boolean()])),
]);

export const attributeEntrySchema = z.looseObject({
  value: attributeValueSchema,
  evidence: optionalText,
  locator: z.looseObject({}).nullable(),
});

/**
 * `{rule, ...}` with every other key kept as it is, in the order it arrived.
 * Built on a record rather than a loose object because a loose object moves
 * its declared keys to the front, and callers compare parsed rows with raw ones.
 */
export const matchReasonsSchema = z
  .record(z.string(), z.unknown())
  .transform((value, ctx) => {
    if (typeof value.rule !== "string") {
      ctx.addIssue({
        code: "custom",
        message: "rule must be a string",
        path: ["rule"],
      });
      return z.NEVER;
    }
    return value as { rule: string } & Record<string, unknown>;
  });

/**
 * Legacy candidates (`{cafe_id, name, reason, legacy_mention_id}`) have no
 * `name_score` or `distance_m`, and `distance_m` is often null.
 */
export const matchCandidateSchema = z.looseObject({
  cafe_id: id,
  name: text,
  name_score: z.number().nullable().optional(),
  distance_m: z.number().nullable().optional(),
});

export const mentionSchema = z.object({
  id,
  document_id: id,
  cafe_id: id.nullable(),
  raw_name: text,
  location_hint: optionalText,
  attributes: z.record(z.string(), attributeEntrySchema),
  sentiment: optionalText,
  evidence: optionalText,
  match_score: score.nullable(),
  needs_review: z.boolean(),
  match_reasons: matchReasonsSchema,
  match_candidates: z.array(matchCandidateSchema).nullable(),
});

export const documentSchema = z.object({
  id,
  source_type: text,
  source_name: optionalText,
  url: optionalText,
  creator_id: id.nullable(),
  title: optionalText,
  published_at: optionalText,
  collected_at: optionalText,
  media_kind: optionalText,
  account_handle: optionalText,
  account_url: optionalText,
});

export const creatorSchema = z.object({
  id,
  name: text,
  niche: optionalText,
  tiktok_handle: optionalText,
  instagram_handle: optionalText,
  youtube_handle: optionalText,
});

export const matchReviewSchema = z.object({
  id,
  source: text,
  source_id: text,
  candidate_cafe_id: id,
  score,
  reasons: matchReasonsSchema,
  status: text,
});

export const metaSchema = z.object({
  generated_at: text,
  origin: z.enum(["fixture", "supabase"]),
  counts: z.record(z.string(), z.number().int().min(0)),
});

export const datasetSchema = z.object({
  meta: metaSchema,
  cafes: z.array(cafeSchema),
  /** Live mentions only (`superseded_at is null`). */
  mentions: z.array(mentionSchema),
  documents: z.array(documentSchema),
  creators: z.array(creatorSchema),
  matchReviews: z.array(matchReviewSchema),
  photos: z.array(photoSchema).optional(),
});
