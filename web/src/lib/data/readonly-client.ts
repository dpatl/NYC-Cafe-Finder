import "server-only";
// The only module that imports `@supabase/supabase-js`, and the only way the
// viewer talks to the database. It can only read: it exposes one function,
// `selectAll`, which issues SELECTs. Server side only; the key never leaves
// this process and never appears in an error message.
import { createClient } from "@supabase/supabase-js";
import { DataSourceError } from "./source";

/** Where to read from. Both values come from `web/.env.local`. */
export interface Connection {
  url: string;
  key: string;
}

/** A row filter, written the way PostgREST names it. */
export type Filter =
  | { column: string; op: "is"; value: null }
  | { column: string; op: "not.is"; value: null }
  | { column: string; op: "eq"; value: string };

/** PostgREST returns at most this many rows per request. */
const PAGE_SIZE = 1000;

/** "Range not satisfiable": the page starts past the last row. */
const RANGE_NOT_SATISFIABLE = 416;

/**
 * Every row of `table` that passes `filters`, with only `columns`, read in
 * pages of 1,000 ordered by `id` until a short page. Any failure rejects with
 * a `DataSourceError` naming the table; nothing partial is returned.
 */
export async function selectAll(
  table: string,
  columns: readonly string[],
  filters: readonly Filter[],
  connection: Connection,
): Promise<Record<string, unknown>[]> {
  const scrub = (text: string): string =>
    connection.key === "" ? text : text.split(connection.key).join("[key]");
  const fail = (detail: string): DataSourceError =>
    new DataSourceError(`Reading the ${table} table failed: ${scrub(detail)}`);

  const client = createClient(connection.url, connection.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = client.from(table).select(columns.join(","));
    for (const filter of filters) {
      if (filter.op === "is") query = query.is(filter.column, null);
      else if (filter.op === "not.is")
        query = query.not(filter.column, "is", null);
      else query = query.eq(filter.column, filter.value);
    }
    let response: Awaited<typeof query>;
    try {
      response = await query
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
    } catch (error) {
      throw fail(error instanceof Error ? error.message : String(error));
    }
    if (response.status === RANGE_NOT_SATISFIABLE) break;
    if (response.error !== null) {
      const { message, details, hint } = response.error;
      const parts = [`HTTP ${response.status}`, message, details, hint].filter(
        (part): part is string => typeof part === "string" && part !== "",
      );
      throw fail(parts.join(". "));
    }
    const page = (response.data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}
