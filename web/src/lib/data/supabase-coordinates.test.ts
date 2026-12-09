// @vitest-environment node
//
// Task 169, criterion 5: the live reader selects `latitude` and `longitude`
// from cafes, still never `phone`, and passes the values through. No network
// and no key: `@supabase/supabase-js` is replaced by the fake client in
// `tests/helpers/fake-supabase.ts` (set up as in `supabase-source.test.ts`).
//
// Real data: rows shaped like the live `cafes` table on 2026-12-09
// (read-only sample): doubles with 11 to 13 decimals, both null on 42 rows,
// never one set. A row with a string latitude stands in for schema drift
// (e.g. a numeric cast to text) and must fail loudly, naming the table.
//
// This file is under web/src, which the no-write guard scans, so it holds no
// write-shaped call text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  columnsOf,
  fakeSupabase,
  syntheticCafe,
  syntheticCafes,
  type FakeSupabase,
  type Tables,
} from "../../../tests/helpers/fake-supabase";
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

const KEY = [
  "unit",
  "test",
  "coords",
  Math.random().toString(36).slice(2, 8),
].join("-");

let fake: FakeSupabase;

function install(cafes: Tables["cafes"]): void {
  fake = fakeSupabase({
    cafes,
    cafe_mentions: [],
    documents: [],
    content_creators: [],
    cafe_match_reviews: [],
  });
  state.fake = fake;
}

async function getDataset(): Promise<Dataset> {
  vi.resetModules();
  const index = await import("./index");
  return Promise.resolve().then(() => index.getDataset());
}

beforeEach(() => {
  state.fake = null;
  vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_SERVER_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("criterion 5: the live cafes select lists latitude and longitude, not phone", () => {
  it("every cafes request selects latitude and longitude", async () => {
    install(syntheticCafes(3));
    await getDataset();
    const requests = fake.requestsTo("cafes");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(columnsOf(request)).toEqual(
        expect.arrayContaining(["latitude", "longitude"]),
      );
    }
  });

  it("no cafes request selects phone or *", async () => {
    install(syntheticCafes(3));
    await getDataset();
    for (const request of fake.requestsTo("cafes")) {
      expect(columnsOf(request)).not.toContain("phone");
      expect(columnsOf(request)).not.toContain("*");
    }
  });

  it("phone never reaches the Dataset", async () => {
    install(syntheticCafes(3));
    const dataset = await getDataset();
    expect(JSON.stringify(dataset)).not.toContain("PHONE-MUST-NOT-BE-READ");
  });

  it("over 1,000 cafes, every page asks for the coordinates", async () => {
    install(syntheticCafes(1500));
    const dataset = await getDataset();
    expect(fake.requestsTo("cafes").length).toBeGreaterThanOrEqual(2);
    for (const request of fake.requestsTo("cafes"))
      expect(columnsOf(request)).toContain("latitude");
    expect(dataset.cafes).toHaveLength(1500);
  });
});

describe("criterion 5: live coordinate values reach the Dataset unchanged", () => {
  it("doubles with many decimals come through exactly, and null stays null", async () => {
    install([
      syntheticCafe(1, {
        latitude: 40.7143840789795,
        longitude: -73.9611625671387,
      }),
      syntheticCafe(2, {
        latitude: 40.727304852292,
        longitude: -73.988616941783,
      }),
      syntheticCafe(3, { latitude: null, longitude: null }),
    ]);
    const dataset = await getDataset();
    const byId = new Map(dataset.cafes.map((cafe) => [cafe.id, cafe]));
    expect(byId.get(1)).toMatchObject({
      latitude: 40.7143840789795,
      longitude: -73.9611625671387,
    });
    expect(byId.get(2)).toMatchObject({
      latitude: 40.727304852292,
      longitude: -73.988616941783,
    });
    expect(byId.get(3)).toMatchObject({ latitude: null, longitude: null });
  });

  it("a live row with exactly one coordinate set is accepted as it is", async () => {
    install([syntheticCafe(1, { latitude: 40.7, longitude: null })]);
    const dataset = await getDataset();
    expect(dataset.cafes[0]).toMatchObject({ latitude: 40.7, longitude: null });
  });

  it("a live row with a string latitude fails with an error naming cafes and latitude", async () => {
    install([
      syntheticCafe(1),
      syntheticCafe(2, { latitude: "40.7", longitude: -73.9 }),
    ]);
    let caught: unknown = null;
    try {
      await getDataset();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const message = (caught as Error).message;
    expect((caught as Error).name).toBe("DataSourceError");
    expect(message).toContain("cafes");
    expect(message).toContain("latitude");
    expect(message).not.toContain(KEY);
  });
});
