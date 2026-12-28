import "server-only";
// The live database as a data source (task 112). Read-only: every read goes
// through `selectAll` in `readonly-client.ts`. Server side only.
//
// Column lists are the Dataset schema's own fields, so they cannot drift from
// the types, and they never hold `documents.body`, `raw_meta` or `cafes.phone`.
import type { z } from "zod";
import { selectAll, type Connection, type Filter } from "./readonly-client";
import {
  cafeSchema,
  creatorSchema,
  documentSchema,
  matchReviewSchema,
  mentionSchema,
} from "./schema";
import { DataSourceError, type DataSource } from "./source";
import type { Dataset, SourceDocument } from "./types";

const ENV_FILE = "web/.env.local";

/** The two settings, or a `DataSourceError` naming every missing one. */
function readConnection(): Connection {
  const url = (process.env.SUPABASE_URL ?? "").trim();
  const key = (process.env.SUPABASE_SERVER_KEY ?? "").trim();
  const missing = [
    url === "" ? "SUPABASE_URL" : null,
    key === "" ? "SUPABASE_SERVER_KEY" : null,
  ].filter((name): name is string => name !== null);
  if (missing.length > 0) {
    throw new DataSourceError(
      `CAFE_DATA_SOURCE is "supabase", but ${missing.join(" and ")} ` +
        `${missing.length === 1 ? "is" : "are"} not set. Copy ` +
        `web/.env.example to ${ENV_FILE} and fill in ${missing.join(" and ")}, ` +
        'or set CAFE_DATA_SOURCE to "fixture" to read the committed snapshot.',
    );
  }
  return { url, key };
}

/** Reads one table and validates every row against `schema`. */
async function readTable<S extends z.ZodObject>(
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
      `The ${table} table does not match the viewer's schema (row id ` +
        `${String(row.id)}, position ${index}): ${problems}`,
    );
  });
}

/**
 * `2025-06-27T10:00:00+00` (an hours-only offset, which `Date.parse` does not
 * read) becomes `2025-06-27T10:00:00+00:00`. Anything else is unchanged.
 */
function normaliseTimestamp(value: string | null): string | null {
  if (value === null) return null;
  return /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?[+-]\d{2}$/.test(value)
    ? `${value}:00`
    : value;
}

export const supabaseSource: DataSource = {
  name: "supabase",
  async load(): Promise<Dataset> {
    const connection = readConnection();
    const [cafes, mentions, documents, creators, matchReviews] =
      await Promise.all([
        readTable(connection, "cafes", cafeSchema),
        readTable(connection, "cafe_mentions", mentionSchema, [
          { column: "superseded_at", op: "is", value: null },
        ]),
        readTable(connection, "documents", documentSchema),
        readTable(connection, "content_creators", creatorSchema),
        readTable(connection, "cafe_match_reviews", matchReviewSchema, [
          { column: "status", op: "eq", value: "pending" },
          { column: "candidate_cafe_id", op: "not.is", value: null },
        ]),
      ]);
    const normalised: SourceDocument[] = documents.map((doc) => ({
      ...doc,
      published_at: normaliseTimestamp(doc.published_at),
    }));
    // No `photos`: the database has no photo column yet. Opportunity 90's
    // photo columns will be mapped to that section here.
    return {
      meta: {
        generated_at: new Date().toISOString(),
        origin: "supabase",
        counts: {
          cafes: cafes.length,
          mentions: mentions.length,
          documents: normalised.length,
          creators: creators.length,
          matchReviews: matchReviews.length,
        },
      },
      cafes,
      mentions,
      documents: normalised,
      creators,
      matchReviews,
    };
  },
};
