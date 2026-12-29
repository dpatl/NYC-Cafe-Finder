import "server-only";
// The public dataset (task 170): only the columns a public page may show, and
// the reader that loads them with the anon key. Server side only.
//
// - `publicDatasetSchema` lists the public columns; zod objects strip any
//   other key, so nothing private passes through (an allowlist).
// - `toPublicDataset(dataset)` projects the owner's `Dataset` (the fixture).
// - `getPublicDataset()` picks the source like `getDataset()`, but the live
//   path reads with SUPABASE_URL and SUPABASE_ANON_KEY only. It never reads
//   the owner's server key, and never reads match reviews.
import { z } from "zod";
import { fixtureSource } from "../data/fixture-source";
import {
  selectAll,
  type Connection,
  type Filter,
} from "../data/readonly-client";
import {
  cafeSchema,
  creatorSchema,
  documentSchema,
  mentionSchema,
  photoSchema,
} from "../data/schema";
import { DataSourceError } from "../data/source";
import type { Dataset } from "../data/types";

const ENV_FILE = "web/.env.local";

export const publicCafeSchema = cafeSchema.pick({
  id: true,
  name: true,
  category: true,
  work_friendly: true,
  match_exclude: true,
  address: true,
  borough: true,
  zipcode: true,
  website: true,
  latitude: true,
  longitude: true,
  opening_hours: true,
});

/** Live mentions with a cafe only; scores, reasons and candidates stay private. */
export const publicMentionSchema = mentionSchema.pick({
  id: true,
  document_id: true,
  cafe_id: true,
  attributes: true,
  sentiment: true,
  evidence: true,
  needs_review: true,
});

export const publicDocumentSchema = documentSchema.pick({
  id: true,
  source_type: true,
  source_name: true,
  url: true,
  creator_id: true,
  title: true,
  published_at: true,
  account_handle: true,
  account_url: true,
});

export const publicCreatorSchema = creatorSchema.pick({
  id: true,
  name: true,
  tiktok_handle: true,
  instagram_handle: true,
  youtube_handle: true,
});

export const publicDatasetSchema = z.object({
  cafes: z.array(publicCafeSchema),
  mentions: z.array(publicMentionSchema),
  documents: z.array(publicDocumentSchema),
  creators: z.array(publicCreatorSchema),
  photos: z.array(photoSchema).optional(),
});

export type PublicDataset = z.infer<typeof publicDatasetSchema>;
export type PublicCafe = z.infer<typeof publicCafeSchema>;
export type PublicMention = z.infer<typeof publicMentionSchema>;
export type PublicDocument = z.infer<typeof publicDocumentSchema>;
export type PublicCreator = z.infer<typeof publicCreatorSchema>;

/** Copies only `keys` from `row`: new objects, values unchanged. */
function pick<K extends string>(
  row: Readonly<Record<K, unknown>>,
  keys: readonly K[],
): Record<K, unknown> {
  const out = {} as Record<K, unknown>;
  for (const key of keys) out[key] = row[key];
  return out;
}

const keysOf = <S extends z.ZodObject>(schema: S) =>
  Object.keys(schema.shape) as Array<keyof z.infer<S> & string>;

const CAFE_COLUMNS = keysOf(publicCafeSchema);
const MENTION_COLUMNS = keysOf(publicMentionSchema);
const DOCUMENT_COLUMNS = keysOf(publicDocumentSchema);
const CREATOR_COLUMNS = keysOf(publicCreatorSchema);
const PHOTO_COLUMNS = keysOf(photoSchema);

/**
 * The public part of `dataset`: every cafe, the mentions that have a cafe,
 * and every document and creator, each with only its public columns. A cafe
 * without `opening_hours` gets null; `photos` is left out when the input has
 * none. Pure: the input is not changed and strings are not trimmed.
 */
export function toPublicDataset(dataset: Dataset): PublicDataset {
  const output: PublicDataset = {
    cafes: dataset.cafes.map(
      (cafe) =>
        pick(
          { ...cafe, opening_hours: cafe.opening_hours ?? null },
          CAFE_COLUMNS,
        ) as PublicCafe,
    ),
    mentions: dataset.mentions
      .filter((mention) => mention.cafe_id !== null)
      .map((mention) => pick(mention, MENTION_COLUMNS) as PublicMention),
    documents: dataset.documents.map(
      (doc) => pick(doc, DOCUMENT_COLUMNS) as PublicDocument,
    ),
    creators: dataset.creators.map(
      (creator) => pick(creator, CREATOR_COLUMNS) as PublicCreator,
    ),
  };
  if (dataset.photos !== undefined) {
    output.photos = dataset.photos.map(
      (photo) => pick(photo, PHOTO_COLUMNS) as z.infer<typeof photoSchema>,
    );
  }
  return output;
}

/** SUPABASE_URL and SUPABASE_ANON_KEY, or a `DataSourceError` naming the missing ones. */
function readAnonConnection(): Connection {
  const url = (process.env.SUPABASE_URL ?? "").trim();
  const key = (process.env.SUPABASE_ANON_KEY ?? "").trim();
  const missing = [
    url === "" ? "SUPABASE_URL" : null,
    key === "" ? "SUPABASE_ANON_KEY" : null,
  ].filter((name): name is string => name !== null);
  if (missing.length > 0) {
    throw new DataSourceError(
      `CAFE_DATA_SOURCE is "supabase", but ${missing.join(" and ")} ` +
        `${missing.length === 1 ? "is" : "are"} not set for the public ` +
        `dataset. Copy web/.env.example to ${ENV_FILE} and fill in ` +
        `${missing.join(" and ")}, or set CAFE_DATA_SOURCE to "fixture".`,
    );
  }
  return { url, key };
}

/** Reads one table's public columns and validates every row. */
async function readPublic<S extends z.ZodObject>(
  connection: Connection,
  table: string,
  schema: S,
  filters: readonly Filter[] = [],
): Promise<z.infer<S>[]> {
  const rows = await selectAll(
    table,
    Object.keys(schema.shape),
    filters,
    connection,
  );
  return rows.map((row, index) => {
    const parsed = schema.safeParse(row);
    if (parsed.success) return parsed.data;
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(row)"}: ${issue.message}`)
      .join("; ");
    throw new DataSourceError(
      `The ${table} table does not match the public schema (row id ` +
        `${String(row.id)}, position ${index}): ${problems}`,
    );
  });
}

/** Same rule as the owner reader: `+00` becomes `+00:00`. */
function normaliseTimestamp(value: string | null): string | null {
  if (value === null) return null;
  return /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?[+-]\d{2}$/.test(value)
    ? `${value}:00`
    : value;
}

async function loadLive(): Promise<PublicDataset> {
  const connection = readAnonConnection();
  const [cafes, mentions, documents, creators] = await Promise.all([
    readPublic(connection, "cafes", publicCafeSchema),
    readPublic(connection, "cafe_mentions", publicMentionSchema, [
      { column: "superseded_at", op: "is", value: null },
      { column: "cafe_id", op: "not.is", value: null },
    ]),
    readPublic(connection, "documents", publicDocumentSchema),
    readPublic(connection, "content_creators", publicCreatorSchema),
  ]);
  if (cafes.length === 0) {
    throw new DataSourceError(
      "The public read of the cafes table returned no rows. The likely cause " +
        "is row-level security: the anon key has no SELECT policy on the " +
        "cafes table yet (nyc-cafe-finder opportunity 52). Until that lands, " +
        'leave CAFE_DATA_SOURCE empty or set it to "fixture".',
    );
  }
  // No `photos`: the database has no photo column yet. Opportunity 90's photo
  // columns will be mapped to that section here.
  return {
    cafes,
    mentions: mentions.filter((mention) => mention.cafe_id !== null),
    documents: documents.map((doc) => ({
      ...doc,
      published_at: normaliseTimestamp(doc.published_at),
    })),
    creators,
  };
}

async function load(): Promise<PublicDataset> {
  const setting = (process.env.CAFE_DATA_SOURCE ?? "").trim();
  if (setting === "" || setting === "fixture")
    return toPublicDataset(await fixtureSource.load());
  if (setting === "supabase") return loadLive();
  throw new DataSourceError(
    `CAFE_DATA_SOURCE is ${JSON.stringify(setting)}, which is not a known ` +
      'source. Use "fixture" or "supabase", or leave it empty for the fixture.',
  );
}

let memo: Promise<PublicDataset> | undefined;

/**
 * The public dataset, loaded once per server process and separate from the
 * owner's `getDataset()`. A failed load is not kept, so the next call tries
 * again.
 */
export function getPublicDataset(): Promise<PublicDataset> {
  if (memo === undefined) {
    const attempt = load();
    memo = attempt;
    attempt.catch(() => {
      if (memo === attempt) memo = undefined;
    });
  }
  return memo;
}
