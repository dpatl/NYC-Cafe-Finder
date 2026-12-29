// @vitest-environment node
//
// Task 310: the data layer can carry opening hours and cafe photos
// (acceptance criteria 1 to 4). No network and no key: the live readers run on
// the fake client in `tests/helpers/fake-supabase.ts`.
//
// Real data: none exists. On 2026-12-28 a read-only count found opening_hours
// null on all 4,648 live cafes, no hours, photo or image key in the raw place
// records, and no photo column. So the hours texts and photo rows below are
// made up; everything else is the committed fixture.
//
// Left open on purpose, because the spec does not say: whether an empty
// `photos: []` is kept or left out, and whether an empty image_url is allowed.
//
// Criterion 1's "byte-identical to main" is a check on this branch, not a rule
// for ever (task 283 changed the fixture), so it is not frozen here. Run
// `git diff --exit-code main -- web/fixtures/dataset.json`.
//
// The new fields are written through loose types so that the type-check
// passes before and after the schema has them. This file is under web/src,
// which the no-write guard scans, so it holds no write-shaped call text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  columnsOf,
  fakeSupabase,
  syntheticCafe,
  syntheticCafes,
  type FakeSupabase,
  type Row,
} from "../../../tests/helpers/fake-supabase";
import { readWeb } from "../../../tests/helpers/repo";
import { deepFreeze } from "../../../tests/helpers/rows";
import { publicDatasetSchema, toPublicDataset } from "../public/data";
import { datasetSchema } from "./schema";
import type { Dataset } from "./types";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  fake: null as { client: unknown } | null,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    if (state.fake === null) throw new Error("test set no fake client");
    return state.fake.client;
  },
}));

type Raw = Record<string, unknown> & { cafes: Row[] };

const HOURS = "Mo-Fr 07:00-19:00";
const PHOTO_KEYS = ["cafe_id", "credit", "image_url", "source_url"];

/** The committed fixture as plain JSON, not parsed by the schema. */
const rawFixture = (): Raw =>
  JSON.parse(readWeb("fixtures", "dataset.json")) as Raw;

/** The fixture with `opening_hours` set on its first cafe. */
function withHours(value: unknown): Raw {
  const raw = rawFixture();
  raw.cafes[0] = { ...raw.cafes[0], opening_hours: value };
  return raw;
}

function photo(overrides: Row = {}): Row {
  return {
    cafe_id: 739,
    image_url: "https://images.example.test/739.jpg",
    source_url: "https://example.test/739",
    credit: "Photo: Example Cafe",
    ...overrides,
  };
}

const withPhotos = (photos: unknown): Raw => ({ ...rawFixture(), photos });

const project = (value: unknown): Raw =>
  toPublicDataset(value as Dataset) as unknown as Raw;

const parse = (value: unknown): Raw =>
  datasetSchema.parse(value) as unknown as Raw;

describe("criterion 1: the committed fixture stays valid, without hours or photos", () => {
  it("passes datasetSchema and is not changed by it", () => {
    const raw = rawFixture();
    expect(parse(raw)).toEqual(raw);
  });

  it("holds no invented data: no photos section and no opening hours text", () => {
    const raw = rawFixture();
    expect(raw).not.toHaveProperty("photos");
    const filled = raw.cafes.filter((cafe) => cafe.opening_hours != null);
    expect(filled).toEqual([]);
  });

  it("sweep: opening_hours is null (not missing) on every public cafe", () => {
    const { cafes } = project(parse(rawFixture()));
    expect(cafes).toHaveLength(47);
    for (const cafe of cafes)
      expect(cafe, `cafe ${String(cafe.id)}`).toHaveProperty(
        "opening_hours",
        null,
      );
  });

  it("toPublicDataset leaves the photos key out, also when it is set to undefined", () => {
    expect(Object.keys(project(parse(rawFixture())))).not.toContain("photos");
    expect(Object.keys(project(withPhotos(undefined)))).not.toContain("photos");
  });

  it("fixtures/README.md names opening_hours for the next regeneration", () => {
    expect(readWeb("fixtures", "README.md")).toContain("opening_hours");
  });
});

describe("criterion 2: opening hours text is carried unchanged; other types are rejected", () => {
  it.each([
    ["the spec's example", HOURS],
    ["several rules", "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00; PH off"],
    ["JSON kept as text", '{"mon":["07:00","19:00"]}'],
    ["Unicode dashes, accents, emoji", "Mon–Fri 7 am–7 pm, fermé ☕"],
    ["combining and zero-width characters", "ferme\u0301 7\u200b-19"],
    ["padding and line breaks", "  Mo 07:00-19:00\n\tTu off  "],
    ["empty", ""],
    ["whitespace only", "   "],
    ["digits only", "24"],
    ["very long", `${HOURS}; `.repeat(500)],
  ])("%s", (_label, hours) => {
    const parsed = parse(withHours(hours));
    expect(parsed.cafes[0]!.opening_hours).toBe(hours);
    const output = project(parsed);
    expect(output.cafes[0]!.opening_hours).toBe(hours);
    expect(output.cafes[1]!.opening_hours).toBeNull();
    const reparsed = publicDatasetSchema.parse(output) as unknown as Raw;
    expect(reparsed.cafes[0]!.opening_hours).toBe(hours);
  });

  it("an explicit null is accepted and stays null", () => {
    const parsed = parse(withHours(null));
    expect(parsed.cafes[0]!.opening_hours).toBeNull();
    expect(project(parsed).cafes[0]!.opening_hours).toBeNull();
  });

  it.each([
    ["a number", 7],
    ["zero", 0],
    ["a boolean", false],
    ["an array", [HOURS]],
    ["an object", { mon: HOURS }],
  ])("%s is rejected by both schemas, naming the field", (_label, value) => {
    const owner = datasetSchema.safeParse(withHours(value));
    expect(owner.success).toBe(false);
    expect(owner.error?.issues.map((issue) => issue.path)).toEqual([
      ["cafes", 0, "opening_hours"],
    ]);

    const output = project(parse(rawFixture()));
    output.cafes[0]!.opening_hours = value;
    const open = publicDatasetSchema.safeParse(output);
    expect(open.success).toBe(false);
    expect(open.error?.issues.map((issue) => issue.path)).toEqual([
      ["cafes", 0, "opening_hours"],
    ]);
  });
});

describe("criterion 3: photos keep four keys and nothing else", () => {
  it("a photos row goes through datasetSchema, toPublicDataset and publicDatasetSchema", () => {
    const output = project(parse(withPhotos([photo()])));
    expect(output.photos).toEqual([photo()]);
    expect(
      (publicDatasetSchema.parse(output) as unknown as Raw).photos,
    ).toEqual([photo()]);
  });

  it("every row is kept in order: several for one cafe, equal rows, odd text", () => {
    const rows = [
      photo(),
      photo({ image_url: "https://images.example.test/739-b.jpg" }),
      photo(),
      photo({ cafe_id: 417, credit: "  © Zoë\u0301 \u200b☕ 紐約  " }),
      photo({
        cafe_id: 417,
        image_url: "https://images.example.test/a%20b.jpg?w=1&h=2#x",
      }),
    ];
    expect(project(parse(withPhotos(rows))).photos).toEqual(rows);
  });

  it("extra keys smuggled onto a row are not passed on by toPublicDataset", () => {
    const smuggled = photo({
      phone: "PRIVATE-MARKER",
      raw_meta: { body: "PRIVATE-MARKER" },
      image_url_original: "PRIVATE-MARKER",
    });
    // Not parsed first, so the projection itself must drop them.
    const output = project(withPhotos([smuggled, smuggled]));
    const rows = output.photos as Row[];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(PHOTO_KEYS);
    expect(JSON.stringify(output)).not.toContain("PRIVATE-MARKER");
  });

  it("publicDatasetSchema does not let an extra key through either", () => {
    const output = {
      ...project(parse(rawFixture())),
      photos: [photo({ phone: "PRIVATE-MARKER" })],
    };
    const parsed = publicDatasetSchema.safeParse(output);
    // Stripping it or rejecting the row are both fine.
    if (parsed.success) {
      const { photos } = parsed.data as unknown as { photos: Row[] };
      expect(photos).toEqual([photo()]);
    }
  });

  it.each([
    ["cafe_id as text", { cafe_id: "739" }],
    ["cafe_id null", { cafe_id: null }],
    ["cafe_id a fraction", { cafe_id: 1.5 }],
    ["image_url null", { image_url: null }],
    ["image_url a number", { image_url: 1 }],
    ["source_url missing", { source_url: undefined }],
    ["credit null", { credit: null }],
    ["credit missing", { credit: undefined }],
  ])("both schemas reject %s", (_label, overrides) => {
    const photos = [photo(), photo(overrides)];
    const key = Object.keys(overrides)[0]!;
    const results = [
      datasetSchema.safeParse(withPhotos(photos)),
      publicDatasetSchema.safeParse({
        ...project(parse(rawFixture())),
        photos,
      }),
    ];
    for (const result of results) {
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([
        ["photos", 1, key],
      ]);
    }
  });

  it.each([
    ["null", null],
    ["an object", { 739: photo() }],
    ["text", "https://images.example.test/739.jpg"],
  ])("a photos section that is %s is rejected", (_label, photos) => {
    expect(datasetSchema.safeParse(withPhotos(photos)).success).toBe(false);
  });

  it("an empty photos section is accepted and adds no rows", () => {
    const output = project(parse(withPhotos([])));
    expect(output.photos ?? []).toEqual([]);
  });

  it("pure: a frozen input projects the same twice, into new row objects", () => {
    const input = deepFreeze({ ...withHours(HOURS), photos: [photo()] });
    const first = project(input);
    expect(project(input)).toEqual(first);
    expect((first.photos as Row[])[0]).toEqual(photo());
    expect((first.photos as Row[])[0]).not.toBe(input.photos[0]);
  });
});

describe("criterion 4: the live readers select opening_hours and never a photo", () => {
  let fake: FakeSupabase;

  function install(cafes: Row[]): void {
    fake = fakeSupabase({
      cafes,
      cafe_mentions: [],
      documents: [],
      content_creators: [],
      cafe_match_reviews: [],
    });
    state.fake = fake;
  }

  const PUBLIC_TABLES = [
    "cafe_mentions",
    "cafes",
    "content_creators",
    "documents",
  ];
  const readers = [
    {
      name: "owner",
      tables: ["cafe_match_reviews", ...PUBLIC_TABLES],
      load: async () => (await import("./index")).getDataset(),
    },
    {
      name: "public",
      tables: PUBLIC_TABLES,
      load: async () => (await import("../public/data")).getPublicDataset(),
    },
  ];

  beforeEach(() => {
    vi.resetModules();
    state.fake = null;
    vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SERVER_KEY", "unit-test-server");
    vi.stubEnv("SUPABASE_ANON_KEY", "unit-test-anon");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe.each(readers)("$name reader", ({ load, tables }) => {
    it("selects opening_hours on every page of cafes", async () => {
      install(syntheticCafes(1500));
      await load();
      const requests = fake.requestsTo("cafes");
      expect(requests.length).toBeGreaterThanOrEqual(2);
      for (const request of requests)
        expect(columnsOf(request)).toContain("opening_hours");
    });

    it("requests no photo or image column and no other table", async () => {
      install(syntheticCafes(3));
      await load();
      const columns = fake.requests.flatMap(columnsOf);
      expect(columns).not.toContain("*");
      expect(columns.filter((name) => /photo|image/i.test(name))).toEqual([]);
      expect([...new Set(fake.requests.map((r) => r.table))].sort()).toEqual(
        tables,
      );
    });

    it("carries hours text and null unchanged, and fills no photos section", async () => {
      install([
        syntheticCafe(1, { opening_hours: HOURS }),
        syntheticCafe(2),
        syntheticCafe(3, { opening_hours: "  7–19 ☕ " }),
      ]);
      const data = (await load()) as unknown as Raw;
      expect(data.cafes.map((cafe) => cafe.opening_hours)).toEqual([
        HOURS,
        null,
        "  7–19 ☕ ",
      ]);
      expect(data).not.toHaveProperty("photos");
    });

    it("hours that are not text fail the load, naming the table and the column", async () => {
      install([syntheticCafe(1), syntheticCafe(2, { opening_hours: 7 })]);
      await expect(load()).rejects.toMatchObject({
        name: "DataSourceError",
        message: expect.stringMatching(/cafes[\s\S]*opening_hours/) as string,
      });
    });
  });
});
