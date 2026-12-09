// A fake of the part of `@supabase/supabase-js` the live source may use
// (task 112). No network, no key. Tests replace the package with
// `vi.mock("@supabase/supabase-js", ...)` so that `createClient` returns the
// fake client built here.
//
// The fake behaves like PostgREST where it matters for the tests:
// - `from(table).select(columns)` with explicit columns returns only those
//   columns; a column the table does not have is an error (code 42703), as the
//   real server answers. `*` (or no `select`) returns every column, including
//   the ones the viewer must never read (`documents.body`, `raw_meta`,
//   `cafes.phone`).
// - `range(from, to)` slices the rows (in `id` order), and the server returns
//   at most 1,000 rows per request whatever range is asked for. No `range`
//   means the first 1,000 rows.
// - Filters written as `is`, `not`, `eq`, `filter` or `match` are applied.
// - Every request is recorded (table, every chained call) so tests can assert
//   on what was asked for.
// - A request resolves to `{ data, error, count, status, statusText }`; a
//   configured failure resolves to `{ data: null, error: {...}, status }`, or
//   rejects when `kind: "reject"` (a network failure).
//
// The client itself only has `from`. Touching anything else (`rpc`, `auth`,
// `storage`, `channel`, ...) is recorded in `forbidden` and throws.

/** Every column of each table the viewer reads, as in the database. */
export const DB_COLUMNS = {
  cafes: [
    "id",
    "camis",
    "name",
    "chain",
    "location_count",
    "category",
    "is_airport",
    "work_friendly",
    "address",
    "borough",
    "zipcode",
    "phone",
    "latitude",
    "longitude",
    "neighborhood_code",
    "last_inspection_date",
    "not_yet_inspected",
    "source",
    "created_at",
    "updated_at",
    "website",
    "opening_hours",
    "match_exclude",
    "match_exclude_reason",
  ],
  cafe_mentions: [
    "id",
    "document_id",
    "cafe_id",
    "raw_name",
    "location_hint",
    "attributes",
    "sentiment",
    "evidence",
    "match_score",
    "needs_review",
    "created_at",
    "extractor_version",
    "mention_key",
    "match_reasons",
    "match_candidates",
    "superseded_at",
    "superseded_by",
    "updated_at",
  ],
  documents: [
    "id",
    "source_type",
    "source_name",
    "url",
    "creator_id",
    "title",
    "body",
    "published_at",
    "collected_at",
    "processed_at",
    "raw_meta",
    "media_kind",
    "content_hash",
    "harvest_request_id",
    "account_handle",
    "account_url",
  ],
  content_creators: [
    "id",
    "name",
    "niche",
    "tiktok_handle",
    "instagram_handle",
    "youtube_handle",
    "created_at",
    "updated_at",
    "description",
  ],
  cafe_match_reviews: [
    "id",
    "source",
    "source_id",
    "candidate_cafe_id",
    "score",
    "reasons",
    "status",
    "created_at",
    "resolved_at",
  ],
} as const;

export type TableName = keyof typeof DB_COLUMNS;
export const TABLES = Object.keys(DB_COLUMNS) as TableName[];

export type Row = Record<string, unknown>;
export type Tables = Partial<Record<string, Row[]>>;

/** PostgREST's cap on rows per request. */
export const SERVER_MAX_ROWS = 1000;

export interface Call {
  method: string;
  args: unknown[];
}

export interface Request {
  table: string;
  calls: Call[];
}

export interface Failure {
  table: string;
  /** Which request to that table fails, counting from 0. Default 0. */
  onRequest?: number;
  /** "error" resolves with `{ error }` (the supabase-js way); "reject" throws. */
  kind?: "error" | "reject";
  status?: number;
  error?: {
    message: string;
    details?: string | null;
    hint?: string | null;
    code?: string;
  };
  /** Fail only this many times, then answer normally. Default: always. */
  times?: number;
}

export interface Normalised {
  column: string;
  op: string;
  value: unknown;
}

/** Filters a request carries, in one shape whatever method wrote them. */
export function filtersOf(request: Request): Normalised[] {
  const out: Normalised[] = [];
  const nullish = (value: unknown): unknown =>
    value === "null" ? null : value;
  for (const { method, args } of request.calls) {
    const [a, b, c] = args;
    if (method === "is") {
      out.push({ column: String(a), op: "is", value: nullish(b) });
    } else if (method === "eq" || method === "neq") {
      out.push({ column: String(a), op: method, value: b });
    } else if (method === "not") {
      out.push({
        column: String(a),
        op: `not.${String(b)}`,
        value: nullish(c),
      });
    } else if (method === "filter") {
      out.push({ column: String(a), op: String(b), value: nullish(c) });
    } else if (method === "match" && a !== null && typeof a === "object") {
      for (const [column, value] of Object.entries(a as Row)) {
        out.push({ column, op: "eq", value });
      }
    } else if (method === "in") {
      out.push({ column: String(a), op: "in", value: b });
    }
  }
  return out;
}

/** The column list the request asked for, or undefined when it never selected. */
export function selectOf(request: Request): string | undefined {
  const select = request.calls.find((call) => call.method === "select");
  if (select === undefined) return undefined;
  const columns = select.args[0];
  return columns === undefined ? "*" : String(columns);
}

export function columnsOf(request: Request): string[] {
  return (selectOf(request) ?? "*")
    .split(",")
    .map((column) => column.trim())
    .filter((column) => column.length > 0);
}

/** `[from, to]` of the last `range` call, or null. */
export function rangeOf(request: Request): [number, number] | null {
  const calls = request.calls.filter((call) => call.method === "range");
  const last = calls[calls.length - 1];
  if (last === undefined) return null;
  return [Number(last.args[0]), Number(last.args[1])];
}

/** True when the request is ordered by `id` ascending (the default). */
export function orderedById(request: Request): boolean {
  const orders = request.calls.filter((call) => call.method === "order");
  if (orders.length === 0) return false;
  const first = orders[0]!;
  if (first.args[0] !== "id") return false;
  const options = first.args[1] as { ascending?: boolean } | undefined;
  return options?.ascending !== false;
}

function passes(row: Row, filter: Normalised): boolean {
  const cell = row[filter.column];
  switch (filter.op) {
    case "is":
      return filter.value === null
        ? cell === null || cell === undefined
        : cell === filter.value;
    case "not.is":
      return filter.value === null
        ? cell !== null && cell !== undefined
        : cell !== filter.value;
    case "eq":
      return cell === filter.value;
    case "neq":
      return cell !== filter.value;
    case "not.eq":
      return cell !== filter.value;
    default:
      return true;
  }
}

export interface FakeSupabase {
  /** What `createClient` returns. */
  client: unknown;
  /** Every request made, in order. */
  requests: Request[];
  /** Client members other than `from` that something tried to use. */
  forbidden: string[];
  requestsTo(table: string): Request[];
  /** Replaces a table's rows (e.g. to recover from a failure). */
  setRows(table: string, rows: Row[]): void;
  setFailures(failures: Failure[]): void;
}

export function fakeSupabase(
  tables: Tables,
  failures: Failure[] = [],
): FakeSupabase {
  const data = new Map<string, Row[]>();
  for (const [table, rows] of Object.entries(tables)) {
    data.set(
      table,
      [...(rows ?? [])].sort((x, y) => Number(x.id) - Number(y.id)),
    );
  }
  let activeFailures = failures.map((failure) => ({ ...failure, used: 0 }));
  const requests: Request[] = [];
  const forbidden: string[] = [];
  const counts = new Map<string, number>();

  async function execute(request: Request): Promise<unknown> {
    const index = counts.get(request.table) ?? 0;
    counts.set(request.table, index + 1);
    const throwOnError = request.calls.some(
      (call) => call.method === "throwOnError",
    );

    for (const failure of activeFailures) {
      if (failure.table !== request.table) continue;
      if ((failure.onRequest ?? 0) !== index) continue;
      if (failure.times !== undefined && failure.used >= failure.times)
        continue;
      failure.used += 1;
      const error = failure.error ?? { message: "failed" };
      if (failure.kind === "reject") throw new TypeError(error.message);
      const status = failure.status ?? 500;
      if (throwOnError)
        throw Object.assign(new Error(error.message), error, { status });
      return {
        data: null,
        error: { details: null, hint: null, code: "", ...error },
        count: null,
        status,
        statusText: status === 401 ? "Unauthorized" : "Error",
      };
    }

    if (!(request.table in DB_COLUMNS) || !data.has(request.table)) {
      const error = {
        message: `relation "public.${request.table}" does not exist`,
        details: null,
        hint: null,
        code: "42P01",
      };
      if (throwOnError) throw Object.assign(new Error(error.message), error);
      return {
        data: null,
        error,
        count: null,
        status: 404,
        statusText: "Not Found",
      };
    }

    const known = new Set<string>(DB_COLUMNS[request.table as TableName]);
    const columns = columnsOf(request);
    const all = columns.includes("*");
    const unknown = columns.filter(
      (column) => column !== "*" && !known.has(column),
    );
    if (unknown.length > 0) {
      const error = {
        message: `column ${request.table}.${unknown[0]} does not exist`,
        details: null,
        hint: null,
        code: "42703",
      };
      if (throwOnError) throw Object.assign(new Error(error.message), error);
      return {
        data: null,
        error,
        count: null,
        status: 400,
        statusText: "Bad Request",
      };
    }

    let rows = data.get(request.table)!;
    for (const filter of filtersOf(request))
      rows = rows.filter((row) => passes(row, filter));
    const range = rangeOf(request);
    const start = range === null ? 0 : range[0];
    const end =
      range === null
        ? SERVER_MAX_ROWS - 1
        : Math.min(range[1], start + SERVER_MAX_ROWS - 1);
    const page = rows.slice(start, end + 1).map((row) => {
      if (all) return structuredClone(row);
      return Object.fromEntries(
        columns.map((column) => [column, structuredClone(row[column] ?? null)]),
      );
    });
    return {
      data: page,
      error: null,
      count: null,
      status: 200,
      statusText: "OK",
    };
  }

  function builder(request: Request): unknown {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_target, property) {
          if (property === "then") {
            return (
              resolve: (value: unknown) => unknown,
              reject: (reason: unknown) => unknown,
            ) => execute(request).then(resolve, reject);
          }
          if (typeof property === "symbol") return undefined;
          return (...args: unknown[]) => {
            request.calls.push({ method: property, args });
            return proxy;
          };
        },
      },
    );
    return proxy;
  }

  const client = new Proxy(
    {},
    {
      get(_target, property) {
        if (property === "from") {
          return (table: string) => {
            const request: Request = { table, calls: [] };
            requests.push(request);
            return builder(request);
          };
        }
        if (property === "then" || typeof property === "symbol")
          return undefined;
        forbidden.push(String(property));
        throw new Error(
          `the fake Supabase client has no "${String(property)}"`,
        );
      },
    },
  );

  return {
    client,
    requests,
    forbidden,
    requestsTo: (table) =>
      requests.filter((request) => request.table === table),
    setRows(table, rows) {
      data.set(
        table,
        [...rows].sort((x, y) => Number(x.id) - Number(y.id)),
      );
    },
    setFailures(next) {
      activeFailures = next.map((failure) => ({ ...failure, used: 0 }));
    },
  };
}

// ---------------------------------------------------------------------------
// Database-shaped rows.
//
// Built from the committed fixture (real rows already cleaned for the repo)
// plus the columns the viewer must not read, so a wrong column list shows.
// Extra shapes come from read-only samples of the live tables taken on
// 2026-12-09 (no row copied): `published_at` with 2, 3 or no fractional
// digits; `real` scores such as 8.33333; names with curly apostrophes and
// accents; names shared by hundreds of rows; `cafe.source` either
// `nyc_dohmh_inspections` or `overture`.

const STAMP = "2026-11-29T05:23:16.067179+00:00";

export function dbCafe(row: Row): Row {
  return {
    camis: null,
    location_count: null,
    phone: "PHONE-MUST-NOT-BE-READ",
    latitude: 40.7,
    longitude: -73.9,
    neighborhood_code: null,
    last_inspection_date: null,
    not_yet_inspected: false,
    created_at: STAMP,
    updated_at: STAMP,
    opening_hours: null,
    ...row,
  };
}

export function dbMention(row: Row, superseded = false): Row {
  return {
    created_at: STAMP,
    extractor_version: "v1",
    mention_key: `key-${String(row.id)}`,
    superseded_at: superseded ? STAMP : null,
    superseded_by: superseded ? 999999 : null,
    updated_at: STAMP,
    ...row,
    // The column is NOT NULL in the database; the Dataset allows null.
    match_candidates: row.match_candidates ?? [],
  };
}

export function dbDocument(row: Row): Row {
  return {
    body: "BODY-MUST-NOT-BE-READ",
    processed_at: STAMP,
    raw_meta: { secret_marker: "RAW-META-MUST-NOT-BE-READ" },
    content_hash: "hash",
    harvest_request_id: null,
    ...row,
  };
}

export function dbCreator(row: Row): Row {
  return {
    created_at: STAMP,
    updated_at: STAMP,
    description: "DESCRIPTION-NOT-IN-DATASET",
    ...row,
  };
}

export function dbReview(row: Row): Row {
  return { created_at: STAMP, resolved_at: null, ...row };
}

/** A synthetic cafe row as the database holds it. */
export function syntheticCafe(id: number, overrides: Row = {}): Row {
  return dbCafe({
    id,
    name: `SYNTHETIC CAFE ${id}`,
    chain: null,
    category: id % 3 === 0 ? null : "coffee",
    work_friendly: id % 4 === 0 ? true : null,
    match_exclude: null,
    match_exclude_reason: null,
    address: `${id} SYNTHETIC STREET`,
    borough: "Manhattan",
    zipcode: "10001",
    source: id % 2 === 0 ? "overture" : "nyc_dohmh_inspections",
    website: null,
    is_airport: false,
    ...overrides,
  });
}

export function syntheticCafes(count: number, firstId = 1): Row[] {
  return Array.from({ length: count }, (_, index) =>
    syntheticCafe(firstId + index),
  );
}

export function syntheticReview(id: number, overrides: Row = {}): Row {
  return dbReview({
    id,
    source: "overture",
    source_id: `synthetic-${id}`,
    candidate_cafe_id: 1,
    score: 8.33333,
    reasons: { rule: "review_ambiguous", name_score: 8.33333, best_cafe_id: 1 },
    status: "pending",
    ...overrides,
  });
}
