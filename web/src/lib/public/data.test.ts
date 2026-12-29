// @vitest-environment node
//
// Task 170: the public dataset (public-only columns) and its anon-key reader,
// acceptance criteria 1 to 8. No network and no real key:
// `@supabase/supabase-js` is replaced by the fake client in
// `tests/helpers/fake-supabase.ts`, and `createClient` records its arguments
// so the key it was given can be checked. The real anon key reads zero rows
// today (nyc-cafe-finder opportunity 52), so there is no live-anon test.
//
// Surface assumed (spec): `web/src/lib/public/data.ts` exports
// `publicDatasetSchema`, `toPublicDataset(dataset)` and `getPublicDataset()`.
// It is imported by path so the type-check passes before the file exists.
// Errors are recognised by `name === "DataSourceError"`, as the pages do.
// Where the spec leaves a choice open (which documents and creators are kept,
// row order, how the live filters are written, a `meta` section) these tests
// do not decide it.
//
// Real data: the committed fixture (47 cafes, 72 mentions of which 32 have no
// cafe, 4 match-excluded cafes) and shapes from read-only samples of the live
// `cafes`, `cafe_mentions`, `documents` and `content_creators` tables on
// 2026-12-09: 275 of 541 live mentions have a null cafe_id; 119 cafe names
// are non-ASCII (accents, "Caffè", CJK); attribute entries carry
// value/evidence/locator/scope and locators carry found/section/request_key/
// comment_permalink, none of them a forbidden key name. No row was copied.
//
// Writes: none (read only). "Same load twice" becomes memoisation and pure,
// repeatable projection; "half-written" becomes: a failed load is not kept.
//
// This file is under web/src, which the no-write and no-secret guards scan,
// so it holds no write-shaped call text and no key-shaped text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  columnsOf,
  dbCafe,
  dbCreator,
  dbDocument,
  dbMention,
  dbReview,
  fakeSupabase,
  syntheticCafe,
  syntheticCafes,
  type FakeSupabase,
  type Failure,
  type Row,
  type Tables,
} from "../../../tests/helpers/fake-supabase";
import { readWeb, walkWeb, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { timelineSample } from "../../../tests/helpers/timeline-sample";
import type { Dataset } from "../data/types";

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

const PUBLIC_MODULE = "src/lib/public/data.ts";

// Key-like values that are not secret-shaped, unique per run, so a leak into
// a message is found by plain substring search.
const rand = (): string => Math.random().toString(36).slice(2, 10);
const ANON = ["unit", "test", "anon", "value", rand()].join("-");
const SERVER = ["unit", "test", "server", "value", rand()].join("-");
const URL_VALUE = "http://127.0.0.1:54321";

const CAFE_KEYS = [
  "id",
  "name",
  "category",
  "work_friendly",
  "match_exclude",
  "address",
  "borough",
  "zipcode",
  "website",
  "latitude",
  "longitude",
  // Task 310.
  "opening_hours",
];
const MENTION_KEYS = [
  "id",
  "document_id",
  "cafe_id",
  "attributes",
  "sentiment",
  "evidence",
  "needs_review",
];
const DOCUMENT_KEYS = [
  "id",
  "source_type",
  "source_name",
  "url",
  "creator_id",
  "title",
  "published_at",
  // Task 368: who said it, for the mentions timeline.
  "account_handle",
  "account_url",
];
const CREATOR_KEYS = [
  "id",
  "name",
  "tiktok_handle",
  "instagram_handle",
  "youtube_handle",
];
const EXPECTED_COLUMNS: Record<string, string[]> = {
  cafes: CAFE_KEYS,
  cafe_mentions: MENTION_KEYS,
  documents: DOCUMENT_KEYS,
  content_creators: CREATOR_KEYS,
};
const SECTION_KEYS: Record<string, string[]> = {
  cafes: CAFE_KEYS,
  mentions: MENTION_KEYS,
  documents: DOCUMENT_KEYS,
  creators: CREATOR_KEYS,
};

const FORBIDDEN_KEYS = [
  "phone",
  "body",
  "raw_meta",
  "match_score",
  "match_reasons",
  "match_candidates",
  "matchReviews",
];

/** Strings the fake's database-shaped rows carry in columns never read. */
const MARKERS = [
  "PHONE-MUST-NOT-BE-READ",
  "BODY-MUST-NOT-BE-READ",
  "RAW-META-MUST-NOT-BE-READ",
  "DESCRIPTION-NOT-IN-DATASET",
];

interface PublicLike {
  cafes: Row[];
  mentions: Row[];
  documents: Row[];
  creators: Row[];
  [key: string]: unknown;
}

interface PublicModule {
  publicDatasetSchema: { parse(value: unknown): unknown };
  toPublicDataset(dataset: Dataset): PublicLike;
  getPublicDataset(): Promise<PublicLike>;
}

/** Fresh modules, as in a newly started server process. */
async function fresh(): Promise<PublicModule> {
  vi.resetModules();
  return (await import(
    /* @vite-ignore */ webPath(PUBLIC_MODULE)
  )) as PublicModule;
}

async function rejection(run: () => Promise<unknown>): Promise<Error> {
  try {
    await Promise.resolve().then(run);
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error(`rejected with a non-Error: ${String(error)}`);
  }
  throw new Error("expected a rejection, but it resolved");
}

function expectDataSourceError(error: Error): void {
  expect(error.name).toBe("DataSourceError");
}

function expectNoKey(error: Error): void {
  for (const value of [ANON, SERVER]) {
    expect(error.message).not.toContain(value);
    expect(error.stack ?? "").not.toContain(value);
  }
}

/** Every object key anywhere inside `value`, with its path. */
function deepKeys(value: unknown, path = "$"): Array<[string, string]> {
  if (Array.isArray(value))
    return value.flatMap((item, index) => deepKeys(item, `${path}[${index}]`));
  if (value !== null && typeof value === "object")
    return Object.entries(value as Row).flatMap(([key, child]) => [
      [key, `${path}.${key}`] as [string, string],
      ...deepKeys(child, `${path}.${key}`),
    ]);
  return [];
}

function forbiddenPaths(value: unknown): string[] {
  return deepKeys(value)
    .filter(([key]) => FORBIDDEN_KEYS.includes(key))
    .map(([, path]) => path);
}

const sorted = (keys: readonly string[]): string[] => [...keys].sort();

const pick = (row: Row, keys: readonly string[]): Row =>
  Object.fromEntries(keys.map((key) => [key, row[key]]));

const ids = (rows: readonly Row[]): number[] =>
  rows.map((row) => Number(row.id)).sort((a, b) => a - b);

/** The fixture's rows as the database holds them, plus rows to drop. */
function realisticTables(): Tables {
  const fixture = loadFixture();
  const firstDoc = fixture.documents[0]!;
  const template = fixture.mentions.find((m) => m.cafe_id !== null)!;
  const superseded = fixture.mentions.slice(0, 10).map((mention) =>
    dbMention(
      {
        ...mention,
        id: mention.id + 100000,
        cafe_id: mention.cafe_id ?? fixture.cafes[0]!.id,
      },
      true,
    ),
  );
  // Live-shaped names (made up, shaped like the 2026-12-09 sample).
  const unicode = [
    "Pueblo Querido Coffee Roasters Café de Colombia",
    "Eataly Caffè - Rockefeller Center",
    "NYC Chinatown -  紐約 華埠",
    "Café Combining",
    "Zero​Width Cafe",
    "Emoji ☕ Cafe",
    "   ",
  ].map((name, index) => syntheticCafe(900001 + index, { name }));
  return {
    cafes: [...fixture.cafes.map((cafe) => dbCafe(cafe)), ...unicode],
    cafe_mentions: [
      ...fixture.mentions.map((mention) => dbMention(mention)),
      ...superseded,
      // cafe_id 0 is not null: a falsy-check trap.
      dbMention({ ...template, id: 800001, cafe_id: 0 }),
    ],
    documents: [
      ...fixture.documents.map((doc) => dbDocument(doc)),
      dbDocument({ ...firstDoc, id: 700001, title: "Ça va ☕ — “quoted”" }),
    ],
    content_creators: fixture.creators.map((creator) => dbCreator(creator)),
    cafe_match_reviews: fixture.matchReviews.map((review) => dbReview(review)),
  };
}

let fake: FakeSupabase;

function install(tables: Tables, failures: Failure[] = []): FakeSupabase {
  fake = fakeSupabase(tables, failures);
  state.fake = fake;
  return fake;
}

function liveEnv(): void {
  vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
  vi.stubEnv("SUPABASE_URL", URL_VALUE);
  vi.stubEnv("SUPABASE_ANON_KEY", ANON);
  vi.stubEnv("SUPABASE_SERVER_KEY", SERVER);
}

beforeEach(() => {
  state.fake = null;
  state.createCalls = [];
  vi.stubEnv("CAFE_DATA_SOURCE", "");
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SERVER_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("criterion 1: toPublicDataset(fixture) holds no private key anywhere", () => {
  it("deep key scan: no phone, body, raw_meta, match_score, match_reasons, match_candidates or matchReviews", async () => {
    const { toPublicDataset } = await fresh();
    expect(forbiddenPaths(toPublicDataset(loadFixture()))).toEqual([]);
  });

  it("the scan itself finds a forbidden key when one is there (the fixture holds them)", () => {
    expect(forbiddenPaths(loadFixture()).length).toBeGreaterThan(0);
  });

  it("sweep: every row of every section has exactly the spec's public columns", async () => {
    const { toPublicDataset } = await fresh();
    const output = toPublicDataset(loadFixture());
    for (const [section, keys] of Object.entries(SECTION_KEYS)) {
      const rows = output[section] as Row[];
      expect(Array.isArray(rows), section).toBe(true);
      for (const row of rows)
        expect(
          sorted(Object.keys(row)),
          `${section} ${String(row.id)}`,
        ).toEqual(sorted(keys));
    }
  });

  it("top level holds only the four public sections (and optionally meta)", async () => {
    const { toPublicDataset } = await fresh();
    const top = Object.keys(toPublicDataset(loadFixture()));
    expect(top).toEqual(
      expect.arrayContaining(["cafes", "mentions", "documents", "creators"]),
    );
    for (const key of top)
      expect(["meta", "cafes", "mentions", "documents", "creators"]).toContain(
        key,
      );
  });

  it("adversarial: extra private fields smuggled onto input rows are not passed through (an allowlist, not a blocklist)", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const smuggled = {
      ...fixture,
      cafes: fixture.cafes.map((cafe) => ({
        ...cafe,
        phone: "PHONE-MUST-NOT-BE-READ",
        camis: "x",
      })),
      mentions: fixture.mentions.map((mention) => ({
        ...mention,
        raw_name: "RAW-NAME",
        superseded_at: null,
      })),
      documents: fixture.documents.map((doc) => ({
        ...doc,
        body: "BODY-MUST-NOT-BE-READ",
        raw_meta: { secret_marker: "RAW-META-MUST-NOT-BE-READ" },
      })),
      creators: fixture.creators.map((creator) => ({
        ...creator,
        description: "DESCRIPTION-NOT-IN-DATASET",
      })),
    } as unknown as Dataset;
    const output = toPublicDataset(smuggled);
    expect(forbiddenPaths(output)).toEqual([]);
    const text = JSON.stringify(output);
    for (const marker of MARKERS) expect(text).not.toContain(marker);
    expect(text).not.toContain("RAW-NAME");
  });

  it("the cafe columns chain, source, is_airport and match_exclude_reason, and the mention raw_name and location_hint, are not public", async () => {
    const { toPublicDataset } = await fresh();
    const output = toPublicDataset(loadFixture());
    for (const cafe of output.cafes)
      for (const key of [
        "chain",
        "source",
        "is_airport",
        "match_exclude_reason",
      ])
        expect(cafe).not.toHaveProperty(key);
    for (const mention of output.mentions)
      for (const key of ["raw_name", "location_hint"])
        expect(mention).not.toHaveProperty(key);
  });

  it("publicDatasetSchema accepts the projection of the fixture", async () => {
    const { publicDatasetSchema, toPublicDataset } = await fresh();
    expect(() =>
      publicDatasetSchema.parse(toPublicDataset(loadFixture())),
    ).not.toThrow();
  });

  it("publicDatasetSchema never lets a phone through (it strips or rejects it)", async () => {
    const { publicDatasetSchema, toPublicDataset } = await fresh();
    const output = toPublicDataset(loadFixture());
    const withPhone = {
      ...output,
      cafes: output.cafes.map((cafe) => ({ ...cafe, phone: "555" })),
    };
    let parsed: unknown = null;
    try {
      parsed = publicDatasetSchema.parse(withPhone);
    } catch {
      return; // rejected: fine
    }
    expect(forbiddenPaths(parsed)).toEqual([]);
  });
});

describe("criterion 2: mentions without a cafe are dropped; every cafe is kept", () => {
  it("keeps the fixture's 47 cafes, by id", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const output = toPublicDataset(fixture);
    expect(output.cafes).toHaveLength(fixture.cafes.length);
    expect(output.cafes).toHaveLength(47);
    expect(ids(output.cafes)).toEqual(ids(fixture.cafes));
  });

  it("keeps the 4 match-excluded cafes (count equality includes them)", async () => {
    const { toPublicDataset } = await fresh();
    const output = toPublicDataset(loadFixture());
    expect(
      output.cafes.filter((cafe) => cafe.match_exclude !== null),
    ).toHaveLength(4);
  });

  it("drops the 32 fixture mentions with cafe_id null and keeps the other 40", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const output = toPublicDataset(fixture);
    expect(output.mentions.every((mention) => mention.cafe_id !== null)).toBe(
      true,
    );
    expect(ids(output.mentions)).toEqual(
      ids(fixture.mentions.filter((mention) => mention.cafe_id !== null)),
    );
    expect(output.mentions).toHaveLength(40);
  });

  it("keeps mentions that need review (needs_review is shown, not a filter)", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const expected = fixture.mentions.filter(
      (m) => m.cafe_id !== null && m.needs_review,
    ).length;
    expect(expected).toBeGreaterThan(0);
    expect(
      toPublicDataset(fixture).mentions.filter((m) => m.needs_review === true),
    ).toHaveLength(expected);
  });

  it("sweep: every kept row carries its source values unchanged", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const output = toPublicDataset(fixture);
    const sources: Record<string, Row[]> = {
      // Task 310: the fixture leaves opening_hours out; it is public as null.
      cafes: fixture.cafes.map((cafe) => ({ opening_hours: null, ...cafe })),
      mentions: fixture.mentions,
      documents: fixture.documents,
      creators: fixture.creators,
    };
    for (const [section, keys] of Object.entries(SECTION_KEYS)) {
      const byId = new Map(sources[section]!.map((row) => [row.id, row]));
      for (const row of output[section] as Row[]) {
        const source = byId.get(row.id);
        expect(source, `${section} ${String(row.id)}`).toBeDefined();
        expect(row).toEqual(pick(source!, keys));
      }
    }
  });

  it("every document a kept mention points at is kept, with its creator", async () => {
    const { toPublicDataset } = await fresh();
    const output = toPublicDataset(loadFixture());
    const docIds = new Set(output.documents.map((doc) => doc.id));
    const creatorIds = new Set(output.creators.map((creator) => creator.id));
    for (const mention of output.mentions)
      expect(docIds.has(mention.document_id)).toBe(true);
    for (const doc of output.documents) {
      if (doc.creator_id !== null)
        expect(creatorIds.has(doc.creator_id)).toBe(true);
    }
  });

  it("adversarial: cafe_id 0 is not null and is kept", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const template = fixture.mentions.find((m) => m.cafe_id !== null)!;
    const output = toPublicDataset({
      ...fixture,
      mentions: [...fixture.mentions, { ...template, id: 999001, cafe_id: 0 }],
    });
    expect(output.mentions.map((m) => m.id)).toContain(999001);
  });

  it("adversarial: a dataset with no rows projects to empty sections without throwing", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const output = toPublicDataset({
      ...fixture,
      cafes: [],
      mentions: [],
      documents: [],
      creators: [],
      matchReviews: [],
    });
    expect(output.cafes).toEqual([]);
    expect(output.mentions).toEqual([]);
    expect(output.documents).toEqual([]);
    expect(output.creators).toEqual([]);
  });

  it("adversarial: only-null-cafe mentions project to no mentions, cafes still all kept", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const output = toPublicDataset({
      ...fixture,
      mentions: fixture.mentions.filter((m) => m.cafe_id === null),
    });
    expect(output.mentions).toEqual([]);
    expect(output.cafes).toHaveLength(47);
  });

  it("adversarial: Unicode and whitespace-only names pass through unchanged (not trimmed or normalised)", async () => {
    const { toPublicDataset } = await fresh();
    const fixture = loadFixture();
    const names = [
      "Café",
      "Café",
      "Zero​Width",
      "Emoji ☕",
      "紐約 華埠",
      "   ",
      "  padded  ",
    ];
    const cafes = names.map((name, index) => ({
      ...fixture.cafes[0]!,
      id: 990001 + index,
      name,
    }));
    const output = toPublicDataset({ ...fixture, cafes });
    expect(output.cafes.map((cafe) => cafe.name)).toEqual(names);
  });

  it("pure: a deep-frozen input is not changed, and two calls give equal output", async () => {
    const { toPublicDataset } = await fresh();
    const frozen = deepFreeze(loadFixture());
    const before = JSON.stringify(frozen);
    const first = toPublicDataset(frozen);
    const second = toPublicDataset(frozen);
    expect(JSON.stringify(frozen)).toBe(before);
    expect(second).toEqual(first);
  });
});

describe("criterion 3: the live reader uses SUPABASE_ANON_KEY, never SUPABASE_SERVER_KEY", () => {
  it("the client is created with the URL and the anon value, never the server value", async () => {
    liveEnv();
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await getPublicDataset();
    expect(state.createCalls.length).toBeGreaterThan(0);
    for (const call of state.createCalls) {
      expect(call[0]).toBe(URL_VALUE);
      expect(call[1]).toBe(ANON);
    }
    expect(JSON.stringify(state.createCalls)).not.toContain(SERVER);
  });

  it("the client keeps no session (persistSession false), as the owner reader does", async () => {
    liveEnv();
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await getPublicDataset();
    for (const call of state.createCalls) {
      const options = call[2] as { auth?: { persistSession?: boolean } };
      expect(options?.auth?.persistSession).toBe(false);
    }
  });

  it("the owner's getDataset() still reads with the server value (no regression)", async () => {
    liveEnv();
    install(realisticTables());
    vi.resetModules();
    const index = (await import("../data/index")) as {
      getDataset(): Promise<Dataset>;
    };
    await index.getDataset();
    expect(state.createCalls.length).toBeGreaterThan(0);
    for (const call of state.createCalls) expect(call[1]).toBe(SERVER);
  });

  it("the client only uses from(): no rpc, auth, storage or channel", async () => {
    liveEnv();
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await getPublicDataset();
    expect(fake.forbidden).toEqual([]);
  });

  it("an error from the server that echoes the anon value is reported without it", async () => {
    liveEnv();
    install(realisticTables(), [
      {
        table: "cafes",
        status: 401,
        error: { message: `Invalid API key ${ANON}`, details: ANON },
      },
    ]);
    const { getPublicDataset } = await fresh();
    const error = await rejection(() => getPublicDataset());
    expectDataSourceError(error);
    expectNoKey(error);
  });

  it("with CAFE_DATA_SOURCE unset no client is created even when every key is set", async () => {
    liveEnv();
    vi.stubEnv("CAFE_DATA_SOURCE", "");
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await getPublicDataset();
    expect(state.createCalls).toEqual([]);
  });

  it("grep: data.ts does not name SUPABASE_SERVER_KEY outside comments", () => {
    const code = readWeb(PUBLIC_MODULE)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(code).not.toContain("SUPABASE_SERVER_KEY");
  });
});

describe("criterion 4: SUPABASE_ANON_KEY missing is a DataSourceError that names it", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["whitespace only", "  \n\t"],
  ])(
    "anon key %s, server key set: rejects naming SUPABASE_ANON_KEY with no key value",
    async (_label, value) => {
      liveEnv();
      if (value === undefined) delete process.env.SUPABASE_ANON_KEY;
      else vi.stubEnv("SUPABASE_ANON_KEY", value);
      install(realisticTables());
      const { getPublicDataset } = await fresh();
      const error = await rejection(() => getPublicDataset());
      expectDataSourceError(error);
      expect(error.message).toContain("SUPABASE_ANON_KEY");
      expectNoKey(error);
    },
  );

  it("does not fall back to the server key: no client is created with it", async () => {
    liveEnv();
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await rejection(() => getPublicDataset());
    for (const call of state.createCalls) expect(call[1]).not.toBe(SERVER);
    expect(fake.requests).toEqual([]);
  });

  it("SUPABASE_URL missing (anon set) rejects naming SUPABASE_URL, with no key value", async () => {
    liveEnv();
    vi.stubEnv("SUPABASE_URL", "");
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    const error = await rejection(() => getPublicDataset());
    expectDataSourceError(error);
    expect(error.message).toContain("SUPABASE_URL");
    expectNoKey(error);
  });
});

describe("criterion 5: explicit public column lists on the four tables, no match reviews", () => {
  it("each of the 4 tables is selected with exactly the public columns, on every page", async () => {
    liveEnv();
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await getPublicDataset();
    for (const [table, keys] of Object.entries(EXPECTED_COLUMNS)) {
      const requests = fake.requestsTo(table);
      expect(requests.length, table).toBeGreaterThan(0);
      for (const request of requests)
        expect(sorted(columnsOf(request)), table).toEqual(sorted(keys));
    }
  });

  it("no request to cafe_match_reviews, and no table outside the four", async () => {
    liveEnv();
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    await getPublicDataset();
    expect(fake.requestsTo("cafe_match_reviews")).toEqual([]);
    for (const request of fake.requests)
      expect(Object.keys(EXPECTED_COLUMNS)).toContain(request.table);
  });

  it("superseded mentions and mentions with no cafe never reach the output; cafe_id 0 does", async () => {
    liveEnv();
    const tables = realisticTables();
    install(tables);
    const { getPublicDataset } = await fresh();
    const output = await getPublicDataset();
    const expected = (tables.cafe_mentions ?? []).filter(
      (row) => row.superseded_at === null && row.cafe_id !== null,
    );
    expect(ids(output.mentions)).toEqual(ids(expected));
    expect(output.mentions.map((m) => m.id)).toContain(800001);
  });

  it("sweep: the live output has only public columns, no forbidden key and no never-read marker", async () => {
    liveEnv();
    const tables = realisticTables();
    install(tables);
    const { getPublicDataset } = await fresh();
    const output = await getPublicDataset();
    expect(forbiddenPaths(output)).toEqual([]);
    const text = JSON.stringify(output);
    for (const marker of MARKERS) expect(text).not.toContain(marker);
    for (const [section, keys] of Object.entries(SECTION_KEYS))
      for (const row of output[section] as Row[])
        expect(sorted(Object.keys(row)), section).toEqual(sorted(keys));
    expect(ids(output.cafes)).toEqual(ids(tables.cafes ?? []));
  });

  it("live Unicode names (accents, CJK, combining, zero-width, emoji, blank) come through unchanged", async () => {
    liveEnv();
    const tables = realisticTables();
    install(tables);
    const { getPublicDataset } = await fresh();
    const output = await getPublicDataset();
    const byId = new Map(output.cafes.map((cafe) => [cafe.id, cafe.name]));
    for (const row of (tables.cafes ?? []).filter(
      (cafe) => Number(cafe.id) > 900000,
    ))
      expect(byId.get(row.id)).toBe(row.name);
  });

  it.each([999, 1000, 1001, 4648])(
    "boundary: %i cafes are all read through pages of 1,000",
    async (count) => {
      liveEnv();
      install({
        cafes: syntheticCafes(count),
        cafe_mentions: [],
        documents: [],
        content_creators: [],
        cafe_match_reviews: [],
      });
      const { getPublicDataset } = await fresh();
      const output = await getPublicDataset();
      expect(output.cafes).toHaveLength(count);
      expect(new Set(output.cafes.map((cafe) => cafe.id)).size).toBe(count);
    },
  );
});

describe("criterion 6: zero cafes from the anon read is a DataSourceError about row-level security", () => {
  const empty = (): Tables => ({
    cafes: [],
    cafe_mentions: [],
    documents: [],
    content_creators: [],
    cafe_match_reviews: [],
  });

  it("names row-level security and nyc-cafe-finder opportunity 52, with no key value", async () => {
    liveEnv();
    install(empty());
    const { getPublicDataset } = await fresh();
    const error = await rejection(() => getPublicDataset());
    expectDataSourceError(error);
    expect(error.message).toMatch(/row-level security/i);
    expect(error.message).toMatch(/nyc-cafe-finder/);
    expect(error.message).toMatch(/opportunity 52\b/);
    expectNoKey(error);
  });

  it("zero cafes rejects even when other tables have rows", async () => {
    liveEnv();
    const tables = realisticTables();
    install({ ...tables, cafes: [] });
    const { getPublicDataset } = await fresh();
    const error = await rejection(() => getPublicDataset());
    expectDataSourceError(error);
    expect(error.message).toMatch(/row-level security/i);
  });

  it("one cafe is enough (the boundary on the other side)", async () => {
    liveEnv();
    install({ ...empty(), cafes: [syntheticCafe(1)] });
    const { getPublicDataset } = await fresh();
    const output = await getPublicDataset();
    expect(output.cafes).toHaveLength(1);
  });

  it("a failed load is not kept: the next call reads again and succeeds", async () => {
    liveEnv();
    install(empty());
    const { getPublicDataset } = await fresh();
    await rejection(() => getPublicDataset());
    fake.setRows("cafes", syntheticCafes(2));
    const output = await getPublicDataset();
    expect(output.cafes).toHaveLength(2);
  });
});

describe("criterion 7: source choice and memoisation", () => {
  it.each([
    "nonsense",
    "SUPABASE",
    "Fixture",
    "supabase-anon",
    "fixture,supabase",
  ])("CAFE_DATA_SOURCE=%s rejects with a DataSourceError", async (setting) => {
    liveEnv();
    vi.stubEnv("CAFE_DATA_SOURCE", setting);
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    const error = await rejection(() => getPublicDataset());
    expectDataSourceError(error);
    expectNoKey(error);
    expect(fake.requests).toEqual([]);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["fixture", "fixture"],
  ])(
    "CAFE_DATA_SOURCE %s gives the projection of the fixture",
    async (_label, setting) => {
      if (setting === undefined) delete process.env.CAFE_DATA_SOURCE;
      else vi.stubEnv("CAFE_DATA_SOURCE", setting);
      const { getPublicDataset, toPublicDataset } = await fresh();
      const output = await getPublicDataset();
      expect(output).toEqual(toPublicDataset(loadFixture()));
      expect(state.createCalls).toEqual([]);
    },
  );

  it("unset: called twice returns the same object", async () => {
    delete process.env.CAFE_DATA_SOURCE;
    const { getPublicDataset } = await fresh();
    const first = await getPublicDataset();
    const second = await getPublicDataset();
    expect(second).toBe(first);
  });

  it("live: called twice returns the same object and reads each table once", async () => {
    liveEnv();
    install(realisticTables());
    const { getPublicDataset } = await fresh();
    const first = await getPublicDataset();
    const count = fake.requests.length;
    const second = await getPublicDataset();
    expect(second).toBe(first);
    expect(fake.requests).toHaveLength(count);
  });

  it("the public memo is not the owner's dataset", async () => {
    delete process.env.CAFE_DATA_SOURCE;
    vi.resetModules();
    const publicModule = (await import(
      /* @vite-ignore */ webPath(PUBLIC_MODULE)
    )) as PublicModule;
    const index = (await import("../data/index")) as {
      getDataset(): Promise<Dataset>;
    };
    const owner = await index.getDataset();
    const output = await publicModule.getPublicDataset();
    expect(output).not.toBe(owner);
    expect(output).not.toHaveProperty("matchReviews");
  });
});

describe("criterion 8: server only, .env.example, guards", () => {
  function stripComments(source: string): string {
    return source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .trimStart();
  }

  it('data.ts imports "server-only"', () => {
    expect(stripComments(readWeb(PUBLIC_MODULE))).toMatch(
      /^import\s+["']server-only["'];?/m,
    );
  });

  it('no "use client" file under web/src imports lib/public/data', () => {
    const offenders = walkWeb("src")
      .filter((file) => /\.(ts|tsx)$/.test(file))
      .filter((file) =>
        /^(["'])use client\1/.test(stripComments(readWeb(file))),
      )
      .filter((file) => /lib\/public\/data/.test(readWeb(file)));
    expect(offenders).toEqual([]);
  });

  it(".env.example names SUPABASE_ANON_KEY once, with no value and a comment above", () => {
    const rows = readWeb(".env.example").split(/\r?\n/);
    const hits = rows
      .map((text, row) => ({
        row,
        hit: /^\s*(?:export\s+)?SUPABASE_ANON_KEY\s*=(.*)$/.exec(text),
      }))
      .filter((item) => item.hit !== null);
    expect(hits).toHaveLength(1);
    expect(["", '""', "''"]).toContain((hits[0]!.hit![1] ?? "").trim());
    expect((rows[hits[0]!.row - 1] ?? "").trim()).toMatch(/^#\s*\S/);
  });

  it(".env.example keeps the owner's variables", () => {
    const text = readWeb(".env.example");
    for (const name of [
      "CAFE_DATA_SOURCE",
      "SUPABASE_URL",
      "SUPABASE_SERVER_KEY",
    ])
      expect(text).toMatch(new RegExp(`^${name}=`, "m"));
  });

  it("the anon key is never exposed as a NEXT_PUBLIC_ variable", () => {
    const files = walkWeb("src").filter((file) => /\.(ts|tsx)$/.test(file));
    const offenders = files.filter((file) =>
      /NEXT_PUBLIC_[A-Z_]*ANON/.test(readWeb(file)),
    );
    expect(offenders).toEqual([]);
    expect(readWeb(".env.example")).not.toMatch(/NEXT_PUBLIC_/);
  });
});

describe("task 368, criterion 11: who said it is public, and is enough for the timeline", () => {
  const accounts = (rows: readonly Row[]) =>
    rows
      .map((row) => [row.id, row.account_handle, row.account_url])
      .sort(([a], [b]) => Number(a) - Number(b));

  it("the live reader gives each document's stored account, nulls included", async () => {
    liveEnv();
    const sample = timelineSample();
    install({
      cafes: sample.cafes.map((row) => dbCafe(row)),
      cafe_mentions: sample.mentions.map((row) => dbMention(row)),
      documents: sample.documents.map((row) => dbDocument(row)),
      content_creators: sample.creators.map((row) => dbCreator(row)),
      cafe_match_reviews: [],
    });
    const { getPublicDataset } = await fresh();
    const { documents } = await getPublicDataset();
    expect(accounts(documents)).toEqual(accounts(sample.documents));
  });

  it.each([
    ["fixture", loadFixture],
    ["timeline sample", timelineSample],
  ])(
    "the %s gives the same timelines from its public columns as from all of them",
    async (_name, load) => {
      const { toPublicDataset } = await fresh();
      const { cafeTimeline } = (await import(
        /* @vite-ignore */ webPath("src/lib/public/timeline.ts")
      )) as { cafeTimeline(data: unknown, id: number): unknown };
      const data = load();
      const output = toPublicDataset(data);
      for (const { id } of data.cafes)
        expect(cafeTimeline(output, id), `cafe ${id}`).toEqual(
          cafeTimeline(data, id),
        );
    },
  );
});
