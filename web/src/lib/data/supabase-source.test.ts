// @vitest-environment node
//
// Task 112: the live, read-only Supabase source (acceptance criteria 1 to 5,
// and the `meta` half of 7). No network and no key: `@supabase/supabase-js`
// is replaced by a fake client (`tests/helpers/fake-supabase.ts`) that records
// every request and answers like PostgREST.
//
// The surface these tests assume (chosen by the test writer where the spec
// leaves it open):
//
// - `getDataset()` from `src/lib/data/index.ts`, with
//   `CAFE_DATA_SOURCE=supabase`, `SUPABASE_URL` and `SUPABASE_SERVER_KEY` set,
//   loads through the live source. The tests go through `getDataset()` so they
//   do not depend on how `supabase-source.ts` names its export.
// - The live code builds its client with `createClient(url, key, options)`
//   from `@supabase/supabase-js` (only in `readonly-client.ts`), passing
//   `options.auth.persistSession === false`, and reads with the query
//   builder: `from(table).select("<explicit columns>")`, filters written with
//   any of `is`, `not`, `eq`, `filter` or `match`, `.order("id")` (ascending)
//   and `.range(from, to)`, awaiting `{ data, error }`.
// - The Dataset that comes back has `meta.origin === "supabase"`,
//   `meta.generated_at` = the time of the load (ISO 8601), and `meta.counts`
//   with the length of each section.
// - `published_at` strings with an hours-only offset (`...+00`, `...-04`) are
//   normalised by the live source so `Date.parse` reads them (task 105 review
//   note); well-formed strings and null are passed through unchanged.
// - `cafe.source` may be null (task 103 review note).
//
// Real-data cases: the fake tables are built from the committed fixture
// (`fixtures/dataset.json`, real rows already cleaned for the repo) plus the
// shapes found by read-only SELECTs on cafes, cafe_mentions, documents,
// content_creators and cafe_match_reviews on 2026-12-09 (see the helper).
//
// Writes: this task writes nothing, so "same load twice" and "half-written"
// become: a second call is served from the memo, and a load that fails part
// way leaves nothing behind (the retry returns each row exactly once).
//
// This file is under web/src, which the no-write guard scans, so it holds no
// write-shaped call text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DB_COLUMNS,
  dbCafe,
  dbCreator,
  dbDocument,
  dbMention,
  dbReview,
  fakeSupabase,
  filtersOf,
  columnsOf,
  orderedById,
  rangeOf,
  selectOf,
  syntheticCafe,
  syntheticCafes,
  syntheticReview,
  TABLES,
  type FakeSupabase,
  type Failure,
  type Request,
  type Row,
  type Tables,
} from "../../../tests/helpers/fake-supabase";
import { loadFixture } from "../../../tests/helpers/rows";
import {
  cafeSchema,
  creatorSchema,
  documentSchema,
  matchReviewSchema,
  mentionSchema,
} from "./schema";
import type { Dataset } from "./types";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  fake: null as { client: unknown } | null,
  createCalls: [] as unknown[][],
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    state.createCalls.push(args);
    if (state.fake === null) throw new Error("test set no fake client");
    return state.fake.client;
  },
}));

// A key-like value that is not secret-shaped, unique per run, so a leak into
// a message is found by plain substring search.
const KEY = [
  "unit",
  "test",
  "server",
  "key",
  Math.random().toString(36).slice(2, 10),
].join("-");
const URL_VALUE = "http://127.0.0.1:54321";
const NOW = "2026-12-09T08:30:00.000Z";

const EXPECTED_COLUMNS: Record<string, string[]> = {
  cafes: Object.keys(cafeSchema.shape),
  cafe_mentions: Object.keys(mentionSchema.shape),
  documents: Object.keys(documentSchema.shape),
  content_creators: Object.keys(creatorSchema.shape),
  cafe_match_reviews: Object.keys(matchReviewSchema.shape),
};

let fake: FakeSupabase;

function install(tables: Tables, failures: Failure[] = []): FakeSupabase {
  fake = fakeSupabase(tables, failures);
  state.fake = fake;
  return fake;
}

/** Fresh modules, as in a newly started server process. */
async function fresh() {
  vi.resetModules();
  const index = await import("./index");
  const source = await import("./source");
  return {
    getDataset: index.getDataset,
    DataSourceError: source.DataSourceError,
  };
}

async function load(): Promise<Dataset> {
  const { getDataset } = await fresh();
  return Promise.resolve().then(() => getDataset());
}

async function failure(): Promise<{
  error: unknown;
  DataSourceError: new (m: string) => Error;
}> {
  const { getDataset, DataSourceError } = await fresh();
  try {
    await Promise.resolve().then(() => getDataset());
  } catch (error) {
    return { error, DataSourceError };
  }
  throw new Error("expected getDataset() to reject, but it resolved");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function expectNoKey(error: unknown): void {
  expect(messageOf(error)).not.toContain(KEY);
  if (error instanceof Error && error.stack)
    expect(error.stack).not.toContain(KEY);
}

/** Small, valid tables: a few rows in each. */
function smallTables(cafeCount = 3): Tables {
  return {
    cafes: syntheticCafes(cafeCount),
    cafe_mentions: [],
    documents: [],
    content_creators: [],
    cafe_match_reviews: [],
  };
}

/** The fixture's rows as the database holds them, plus rows the filters drop. */
function realisticTables(): Tables {
  const fixture = loadFixture();
  const superseded = fixture.mentions.slice(0, 10).map((mention) =>
    dbMention(
      {
        ...mention,
        id: mention.id + 100000,
        attributes: {
          wifi: { value: "SUPERSEDED", evidence: "old", locator: null },
        },
      },
      true,
    ),
  );
  const resolved = fixture.matchReviews
    .slice(0, 3)
    .map((review) =>
      dbReview({ ...review, id: review.id + 100000, status: "accepted" }),
    );
  const noCandidate = fixture.matchReviews
    .slice(0, 3)
    .map((review) =>
      dbReview({ ...review, id: review.id + 200000, candidate_cafe_id: null }),
    );
  return {
    cafes: fixture.cafes.map((cafe) => dbCafe(cafe)),
    cafe_mentions: [
      ...fixture.mentions.map((mention) => dbMention(mention)),
      ...superseded,
    ],
    documents: fixture.documents.map((doc) => dbDocument(doc)),
    content_creators: fixture.creators.map((creator) => dbCreator(creator)),
    cafe_match_reviews: [
      ...fixture.matchReviews.map((review) => dbReview(review)),
      ...resolved,
      ...noCandidate,
    ],
  };
}

function pages(count: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let page = 0; page <= Math.floor(count / 1000); page += 1) {
    out.push([page * 1000, page * 1000 + 999]);
  }
  return out;
}

const byId = <T extends { id: number }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => a.id - b.id);

const has = (
  request: Request,
  column: string,
  op: string,
  value: unknown,
): boolean =>
  filtersOf(request).some(
    (filter) =>
      filter.column === column && filter.op === op && filter.value === value,
  );

beforeEach(() => {
  state.fake = null;
  state.createCalls = [];
  vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
  vi.stubEnv("SUPABASE_URL", URL_VALUE);
  vi.stubEnv("SUPABASE_SERVER_KEY", KEY);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("criterion 1: pages of 1,000 ordered by id until a short page", () => {
  it("with 2,500 cafes requests ranges 0-999, 1000-1999, 2000-2999 ordered by id and returns all 2,500", async () => {
    install({ ...smallTables(), cafes: syntheticCafes(2500) });
    const dataset = await load();
    const cafeRequests = fake.requestsTo("cafes");
    expect(cafeRequests.map(rangeOf)).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    for (const request of cafeRequests) expect(orderedById(request)).toBe(true);
    expect(dataset.cafes).toHaveLength(2500);
    expect(dataset.cafes.map((cafe) => cafe.id)).toEqual(
      Array.from({ length: 2500 }, (_, index) => index + 1),
    );
  });

  it("stops after the first short page: no fourth cafes request", async () => {
    install({ ...smallTables(), cafes: syntheticCafes(2500) });
    await load();
    expect(fake.requestsTo("cafes")).toHaveLength(3);
  });

  // Each side of every page boundary, and today's live count (4,648).
  it.each([1, 999, 1000, 1001, 1999, 2000, 4648])(
    "boundary: %i cafes are read in floor(n/1000)+1 requests, each row once",
    async (count) => {
      install({ ...smallTables(), cafes: syntheticCafes(count) });
      const dataset = await load();
      expect(fake.requestsTo("cafes").map(rangeOf)).toEqual(pages(count));
      expect(dataset.cafes).toHaveLength(count);
      expect(new Set(dataset.cafes.map((cafe) => cafe.id)).size).toBe(count);
    },
  );

  it("pages every table, not only cafes (1,339 pending reviews, 2,001 live mentions)", async () => {
    const fixture = loadFixture();
    const doc = fixture.documents[0]!;
    const template = fixture.mentions[0]!;
    install({
      cafes: syntheticCafes(5),
      documents: [dbDocument(doc)],
      content_creators: [],
      cafe_mentions: Array.from({ length: 2001 }, (_, index) =>
        dbMention({ ...template, id: index + 1, document_id: doc.id }),
      ),
      cafe_match_reviews: Array.from({ length: 1339 }, (_, index) =>
        syntheticReview(index + 1),
      ),
    });
    const dataset = await load();
    expect(fake.requestsTo("cafe_match_reviews").map(rangeOf)).toEqual(
      pages(1339),
    );
    expect(fake.requestsTo("cafe_mentions").map(rangeOf)).toEqual(pages(2001));
    expect(dataset.matchReviews).toHaveLength(1339);
    expect(dataset.mentions).toHaveLength(2001);
    for (const table of TABLES) {
      for (const request of fake.requestsTo(table)) {
        expect(orderedById(request), table).toBe(true);
        expect(rangeOf(request), table).not.toBeNull();
      }
    }
  });

  it("an empty table other than cafes is read in one request and gives an empty section", async () => {
    install(smallTables());
    const dataset = await load();
    expect(dataset.mentions).toEqual([]);
    expect(dataset.documents).toEqual([]);
    expect(dataset.creators).toEqual([]);
    expect(dataset.matchReviews).toEqual([]);
    for (const table of TABLES) {
      expect(fake.requestsTo(table).map(rangeOf), table).toEqual([[0, 999]]);
    }
  });
});

describe("criterion 2: filters and explicit column lists, on the recorded calls", () => {
  it("the mentions request carries the filter superseded_at is null, on every page", async () => {
    install(realisticTables());
    await load();
    const requests = fake.requestsTo("cafe_mentions");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(has(request, "superseded_at", "is", null)).toBe(true);
    }
  });

  it("the reviews request carries status = pending and a non-null candidate_cafe_id, on every page", async () => {
    install(realisticTables());
    await load();
    const requests = fake.requestsTo("cafe_match_reviews");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(has(request, "status", "eq", "pending")).toBe(true);
      expect(has(request, "candidate_cafe_id", "not.is", null)).toBe(true);
    }
  });

  it("cafes, documents and creators are read without filters", async () => {
    install(realisticTables());
    await load();
    for (const table of ["cafes", "documents", "content_creators"]) {
      for (const request of fake.requestsTo(table)) {
        expect(filtersOf(request), table).toEqual([]);
      }
    }
  });

  it("no request uses * or omits select; each column list equals the Dataset type's fields", async () => {
    install(realisticTables());
    await load();
    expect(fake.requests.length).toBeGreaterThan(0);
    for (const request of fake.requests) {
      const select = selectOf(request);
      expect(select, request.table).toBeDefined();
      expect(select, request.table).not.toContain("*");
      expect(select, request.table).not.toContain("(");
      expect([...columnsOf(request)].sort(), request.table).toEqual(
        [...EXPECTED_COLUMNS[request.table]!].sort(),
      );
    }
  });

  it("the documents column list does not include body or raw_meta; the cafes list does not include phone", async () => {
    install(realisticTables());
    await load();
    for (const request of fake.requestsTo("documents")) {
      expect(columnsOf(request)).not.toContain("body");
      expect(columnsOf(request)).not.toContain("raw_meta");
    }
    for (const request of fake.requestsTo("cafes")) {
      expect(columnsOf(request)).not.toContain("phone");
    }
  });

  it("reads exactly the five tables and touches nothing on the client but from()", async () => {
    install(realisticTables());
    await load();
    expect(new Set(fake.requests.map((request) => request.table))).toEqual(
      new Set(TABLES),
    );
    expect(fake.forbidden).toEqual([]);
  });

  it("creates the client from SUPABASE_URL and SUPABASE_SERVER_KEY with persistSession false", async () => {
    install(smallTables());
    await load();
    expect(state.createCalls.length).toBeGreaterThanOrEqual(1);
    for (const [url, key, options] of state.createCalls) {
      expect(url).toBe(URL_VALUE);
      expect(key).toBe(KEY);
      expect(
        (options as { auth?: { persistSession?: unknown } })?.auth
          ?.persistSession,
      ).toBe(false);
    }
  });

  it("sweep: loading the fixture's rows from the fake database gives back exactly the fixture's sections", async () => {
    const fixture = loadFixture();
    install(realisticTables());
    const dataset = await load();
    // Task 310: the live reader also selects opening_hours, null in the
    // database and left out of the fixture.
    expect(byId(dataset.cafes)).toEqual(
      byId(fixture.cafes).map((cafe) => ({ opening_hours: null, ...cafe })),
    );
    expect(byId(dataset.mentions)).toEqual(byId(fixture.mentions));
    expect(byId(dataset.documents)).toEqual(byId(fixture.documents));
    expect(byId(dataset.creators)).toEqual(byId(fixture.creators));
    expect(byId(dataset.matchReviews)).toEqual(byId(fixture.matchReviews));
  });

  it("sweep: nothing superseded, resolved, candidate-less or never-to-be-read reaches the Dataset", async () => {
    install(realisticTables());
    const dataset = await load();
    expect(dataset.mentions.filter((mention) => mention.id >= 100000)).toEqual(
      [],
    );
    expect(
      dataset.matchReviews.filter((review) => review.id >= 100000),
    ).toEqual([]);
    expect(
      dataset.matchReviews.filter((review) => review.status !== "pending"),
    ).toEqual([]);
    const text = JSON.stringify(dataset);
    for (const marker of [
      "MUST-NOT-BE-READ",
      "SUPERSEDED",
      "DESCRIPTION-NOT-IN-DATASET",
    ]) {
      expect(text).not.toContain(marker);
    }
    for (const doc of dataset.documents) {
      expect(Object.keys(doc)).not.toContain("body");
      expect(Object.keys(doc)).not.toContain("raw_meta");
    }
  });
});

describe("criterion 7 (data half): the live Dataset says where and when it came from", () => {
  it("meta.origin is supabase, generated_at is the load time, counts match the sections", async () => {
    install(realisticTables());
    const dataset = await load();
    expect(dataset.meta.origin).toBe("supabase");
    expect(Date.parse(dataset.meta.generated_at)).toBe(Date.parse(NOW));
    expect(dataset.meta.counts).toMatchObject({
      cafes: dataset.cafes.length,
      mentions: dataset.mentions.length,
      documents: dataset.documents.length,
      creators: dataset.creators.length,
      matchReviews: dataset.matchReviews.length,
    });
  });
});

describe("criterion 3: empty reads and schema drift fail loudly", () => {
  it("zero cafes rejects with DataSourceError that mentions row-level security and the key", async () => {
    install(smallTables(0));
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toMatch(/row[- ]level security/i);
    expect(messageOf(error)).toMatch(/\bkey\b/i);
    expectNoKey(error);
  });

  it("zero cafes rejects even when every other table has rows (an anon key reads zero rows everywhere, but a partial grant might not)", async () => {
    const tables = realisticTables();
    install({ ...tables, cafes: [] });
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toMatch(/row[- ]level security/i);
  });

  it("a mention with a string match_score rejects with a schema error naming the field", async () => {
    const tables = realisticTables();
    const mentions = tables.cafe_mentions!.map((row, index) =>
      index === 0 ? { ...row, match_score: "87.5" } : row,
    );
    install({ ...tables, cafe_mentions: mentions });
    const { error } = await failure();
    expect(error).toBeInstanceOf(Error);
    expect(messageOf(error)).toContain("match_score");
    expectNoKey(error);
  });

  it.each([
    ["a score above 100 (0 to 1 vs 0 to 100 drift the other way)", 150],
    ["a null needs_review", null],
  ])(
    "a mention with %s rejects with a schema error naming the field",
    async (_label, bad) => {
      const tables = realisticTables();
      const field = bad === null ? "needs_review" : "match_score";
      const mentions = tables.cafe_mentions!.map((row, index) =>
        index === 0 ? { ...row, [field]: bad } : row,
      );
      install({ ...tables, cafe_mentions: mentions });
      const { error } = await failure();
      expect(messageOf(error)).toContain(field);
    },
  );

  it("a cafe whose source is null loads, with source null (nullable in the database)", async () => {
    install({
      ...smallTables(),
      cafes: [syntheticCafe(1, { source: null }), syntheticCafe(2)],
    });
    const dataset = await load();
    expect(dataset.cafes.find((cafe) => cafe.id === 1)?.source).toBeNull();
    expect(dataset.cafes.find((cafe) => cafe.id === 2)?.source).toBe(
      "overture",
    );
  });

  it("keeps real-looking odd values exactly: curly quotes, accents, shared names, real-number scores", async () => {
    const odd = [
      syntheticCafe(1, { name: "SAMPLE’S COFFEE HOUSE" }),
      syntheticCafe(2, { name: "L'EXEMPLE CAFÉ" }),
      syntheticCafe(3, { name: "Chain Donuts'" }),
      syntheticCafe(4, { name: "Chain Donuts'" }),
      syntheticCafe(5, { name: "  padded name  " }),
      syntheticCafe(6, { name: "Café ☕ zero​width é" }),
    ];
    install({
      ...smallTables(),
      cafes: odd,
      cafe_match_reviews: [
        syntheticReview(1, { score: 8.33333 }),
        syntheticReview(2, { score: 24.2424 }),
      ],
    });
    const dataset = await load();
    expect(dataset.cafes.map((cafe) => cafe.name)).toEqual(
      odd.map((row) => row.name),
    );
    expect(dataset.matchReviews.map((review) => review.score)).toEqual([
      8.33333, 24.2424,
    ]);
  });
});

describe("criterion 4: missing settings name the variable and fetch nothing", () => {
  it("SUPABASE_SERVER_KEY unset rejects with DataSourceError naming SUPABASE_SERVER_KEY and web/.env.local; nothing is fetched", async () => {
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    install(smallTables());
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain("SUPABASE_SERVER_KEY");
    expect(messageOf(error)).toContain("web/.env.local");
    expect(state.createCalls).toEqual([]);
    expect(fake.requests).toEqual([]);
  });

  // A copied .env.example line has no value; spaces or a newline are no key.
  it.each([[""], ["   "], ["\n"], ["\t "]])(
    "SUPABASE_SERVER_KEY=%j counts as unset",
    async (value) => {
      vi.stubEnv("SUPABASE_SERVER_KEY", value);
      install(smallTables());
      const { error, DataSourceError } = await failure();
      expect(error).toBeInstanceOf(DataSourceError);
      expect(messageOf(error)).toContain("SUPABASE_SERVER_KEY");
      expect(messageOf(error)).toContain("web/.env.local");
      expect(state.createCalls).toEqual([]);
      expect(fake.requests).toEqual([]);
    },
  );

  it.each([[undefined], [""], ["  "]])(
    "SUPABASE_URL=%j rejects naming SUPABASE_URL and web/.env.local, without the key value; nothing is fetched",
    async (value) => {
      vi.stubEnv("SUPABASE_URL", value);
      install(smallTables());
      const { error, DataSourceError } = await failure();
      expect(error).toBeInstanceOf(DataSourceError);
      expect(messageOf(error)).toContain("SUPABASE_URL");
      expect(messageOf(error)).toContain("web/.env.local");
      expectNoKey(error);
      expect(state.createCalls).toEqual([]);
      expect(fake.requests).toEqual([]);
    },
  );

  it("both unset: the message names both variables", async () => {
    vi.stubEnv("SUPABASE_URL", undefined);
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    install(smallTables());
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain("SUPABASE_URL");
    expect(messageOf(error)).toContain("SUPABASE_SERVER_KEY");
    expect(state.createCalls).toEqual([]);
  });

  it("the key is not needed for the fixture: CAFE_DATA_SOURCE unset loads with both variables unset", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", undefined);
    vi.stubEnv("SUPABASE_URL", undefined);
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    install(smallTables());
    const dataset = await load();
    expect(dataset.meta.origin).toBe("fixture");
    expect(state.createCalls).toEqual([]);
    expect(fake.requests).toEqual([]);
  });
});

describe("criterion 5: client errors become DataSourceError with the table and without the key", () => {
  const invalidKey = {
    message: "Invalid API key",
    hint: "Double check your Supabase API key.",
    code: "",
  };

  it("an HTTP 401 on cafes surfaces as DataSourceError naming cafes, without the key value", async () => {
    install(smallTables(), [
      { table: "cafes", status: 401, error: invalidKey },
    ]);
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain("cafes");
    expectNoKey(error);
  });

  it.each(TABLES)("an HTTP 401 on %s names that table", async (table) => {
    install(realisticTables(), [{ table, status: 401, error: invalidKey }]);
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain(table);
    expectNoKey(error);
  });

  it("an upstream error that echoes the key is scrubbed: the key value is not in the message", async () => {
    install(smallTables(), [
      {
        table: "cafes",
        status: 401,
        error: {
          message: `Invalid API key ${KEY}`,
          details: `apikey=${KEY}`,
          hint: `Check ${KEY}`,
          code: "",
        },
      },
    ]);
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain("cafes");
    expectNoKey(error);
  });

  it("a network failure (the request rejects) surfaces as DataSourceError naming the table", async () => {
    install(smallTables(), [
      {
        table: "documents",
        kind: "reject",
        error: { message: "fetch failed" },
      },
    ]);
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain("documents");
    expectNoKey(error);
  });

  it("a failure on the second page rejects the whole load: no partial Dataset", async () => {
    install({ ...smallTables(), cafes: syntheticCafes(2500) }, [
      {
        table: "cafes",
        onRequest: 1,
        status: 503,
        error: { message: "Service Unavailable" },
      },
    ]);
    const { error, DataSourceError } = await failure();
    expect(error).toBeInstanceOf(DataSourceError);
    expect(messageOf(error)).toContain("cafes");
  });

  it("after a part-way failure, the next call retries and returns each row exactly once", async () => {
    install({ ...smallTables(), cafes: syntheticCafes(2500) }, [
      {
        table: "cafes",
        onRequest: 1,
        times: 1,
        status: 503,
        error: { message: "Service Unavailable" },
      },
    ]);
    const { getDataset } = await fresh();
    await expect(
      Promise.resolve().then(() => getDataset()),
    ).rejects.toBeInstanceOf(Error);
    fake.setFailures([]);
    const dataset = await getDataset();
    expect(dataset.cafes).toHaveLength(2500);
    expect(new Set(dataset.cafes.map((cafe) => cafe.id)).size).toBe(2500);
  });

  it("sweep: no failure path puts the key value in the message", async () => {
    const scenarios: Array<() => void> = [
      () => install(smallTables(0)),
      () =>
        install(smallTables(), [
          { table: "cafes", status: 401, error: { message: KEY } },
        ]),
      () =>
        install(smallTables(), [
          {
            table: "cafe_mentions",
            kind: "reject",
            error: { message: `bad ${KEY}` },
          },
        ]),
      () => {
        const tables = realisticTables();
        install({
          ...tables,
          cafe_mentions: tables.cafe_mentions!.map((row: Row, index) =>
            index === 0 ? { ...row, match_score: KEY } : row,
          ),
        });
      },
      () => {
        vi.stubEnv("SUPABASE_URL", undefined);
        install(smallTables());
      },
    ];
    for (const setUp of scenarios) {
      setUp();
      const { error } = await failure();
      expectNoKey(error);
    }
  });
});

describe("memo: one load per process", () => {
  it("two calls make one round of requests and return the same object", async () => {
    install(smallTables());
    const { getDataset } = await fresh();
    const first = await getDataset();
    const count = fake.requests.length;
    const second = await getDataset();
    expect(second).toBe(first);
    expect(fake.requests.length).toBe(count);
    expect(fake.requestsTo("cafes")).toHaveLength(1);
  });
});

describe("task 105 note: published_at with an hours-only offset is normalised", () => {
  function withPublished(values: Array<string | null>): Tables {
    const template = loadFixture().documents[0]!;
    return {
      ...smallTables(),
      documents: values.map((value, index) =>
        dbDocument({ ...template, id: index + 1, published_at: value }),
      ),
    };
  }

  it.each([
    ["2025-06-27T10:00:00+00", Date.UTC(2025, 5, 27, 10)],
    ["2025-06-27T10:00:00-04", Date.UTC(2025, 5, 27, 14)],
    ["2025-06-27T10:00:00+05", Date.UTC(2025, 5, 27, 5)],
    ["2025-06-27T10:00:00.27+00", Date.UTC(2025, 5, 27, 10, 0, 0, 270)],
  ])("%s is read as the right instant", async (raw, instant) => {
    install(withPublished([raw]));
    const dataset = await load();
    expect(Date.parse(dataset.documents[0]!.published_at!)).toBe(instant);
  });

  it("well-formed values and null are passed through unchanged", async () => {
    const values = [
      "2026-11-26T21:14:16+00:00",
      "2026-11-21T20:50:44.27+00:00",
      "2026-11-21T17:31:12.665+00:00",
      "2026-11-29T05:23:16.067179+00:00",
      "2025-06-27T10:00:00+05:30",
      null,
    ];
    install(withPublished(values));
    const dataset = await load();
    expect(byId(dataset.documents).map((doc) => doc.published_at)).toEqual(
      values,
    );
  });
});

// Keep the table list honest: the fake knows the same five tables the spec names.
it("the fake database models exactly the five tables the spec reads", () => {
  expect(Object.keys(DB_COLUMNS).sort()).toEqual(
    [
      "cafe_match_reviews",
      "cafe_mentions",
      "cafes",
      "content_creators",
      "documents",
    ].sort(),
  );
});
