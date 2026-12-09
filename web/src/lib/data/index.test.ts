// @vitest-environment node
//
// Task 104, acceptance criteria 1 and 2: `getDataset()` picks the source from
// CAFE_DATA_SOURCE and memoises the result for the life of the process.
//
// Expected from the implementation, in `web/src/lib/data/index.ts`:
//   import "server-only";
//   export function getDataset(): Promise<Dataset>
// Each test loads the modules afresh, so it does not matter whether
// CAFE_DATA_SOURCE is read on import or on call.
//
// `server-only` throws when it is imported outside a server bundle, which is
// what criterion 7 wants (see `server-only.test.ts`). This file replaces it
// with an empty module so the server code can run here. The implementer adds
// the `server-only` package and must NOT alias or mock it for every test.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readWeb } from "../../../tests/helpers/repo";
import { loadFixture } from "../../../tests/helpers/rows";
import type { Dataset } from "./types";

vi.mock("server-only", () => ({}));

const raw = JSON.parse(readWeb("fixtures", "dataset.json")) as {
  cafes: unknown[];
  mentions: unknown[];
};

/**
 * A fresh copy of the modules, as in a newly started server process, so the
 * memo and the error class come from the same load.
 */
async function freshModules() {
  vi.resetModules();
  const index = await import("./index");
  const source = await import("./source");
  return {
    getDataset: index.getDataset,
    DataSourceError: source.DataSourceError,
  };
}

/** Calls getDataset so that a synchronous throw also becomes a rejection. */
function call(getDataset: () => Promise<Dataset>): Promise<Dataset> {
  return Promise.resolve().then(() => getDataset());
}

async function failure(getDataset: () => Promise<Dataset>): Promise<unknown> {
  try {
    await call(getDataset);
  } catch (error) {
    return error;
  }
  throw new Error("expected getDataset() to reject, but it resolved");
}

beforeEach(() => {
  // Start every test from "unset", whatever the shell or a .env file holds.
  vi.stubEnv("CAFE_DATA_SOURCE", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("criterion 1: getDataset() reads the fixture with no key", () => {
  it("with CAFE_DATA_SOURCE unset resolves to a Dataset whose cafe and mention counts equal the fixture's", async () => {
    const { getDataset } = await freshModules();
    expect(process.env.CAFE_DATA_SOURCE).toBeUndefined();
    const dataset = await call(getDataset);
    expect(dataset.cafes).toHaveLength(raw.cafes.length);
    expect(dataset.mentions).toHaveLength(raw.mentions.length);
    expect(dataset.meta.origin).toBe("fixture");
  });

  it("with CAFE_DATA_SOURCE=fixture resolves to the same counts", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "fixture");
    const { getDataset } = await freshModules();
    const dataset = await call(getDataset);
    expect(dataset.cafes).toHaveLength(raw.cafes.length);
    expect(dataset.mentions).toHaveLength(raw.mentions.length);
  });

  it("with CAFE_DATA_SOURCE empty (a copied .env.example line with no value) behaves as unset", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "");
    const { getDataset } = await freshModules();
    const dataset = await call(getDataset);
    expect(dataset.cafes).toHaveLength(raw.cafes.length);
  });

  it("returns the fixture rows as the schema parses them", async () => {
    const { getDataset } = await freshModules();
    expect(await call(getDataset)).toEqual(loadFixture());
  });

  it("needs no key or address: resolves with every Supabase-looking variable removed", async () => {
    for (const name of Object.keys(process.env)) {
      if (/supabase/i.test(name)) vi.stubEnv(name, undefined);
    }
    const { getDataset } = await freshModules();
    const dataset = await call(getDataset);
    expect(dataset.cafes.length).toBeGreaterThan(0);
  });

  it("two calls return the same object (memoised)", async () => {
    const { getDataset } = await freshModules();
    const first = await call(getDataset);
    const second = await call(getDataset);
    expect(second).toBe(first);
  });

  it("two calls made at the same moment also resolve to the same object", async () => {
    const { getDataset } = await freshModules();
    const [first, second] = await Promise.all([
      call(getDataset),
      call(getDataset),
    ]);
    expect(second).toBe(first);
  });
});

describe("criterion 2: getDataset() rejects other settings with DataSourceError", () => {
  it("CAFE_DATA_SOURCE=bogus rejects with DataSourceError whose message lists fixture and supabase", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    const { getDataset, DataSourceError } = await freshModules();
    const error = await failure(getDataset);
    expect(error).toBeInstanceOf(DataSourceError);
    expect((error as Error).message).toContain("fixture");
    expect((error as Error).message).toContain("supabase");
  });

  // Amended by task 112: the live source is built. With no Supabase settings
  // it now rejects naming the missing variables (task 112 criterion 4).
  it("CAFE_DATA_SOURCE=supabase with no Supabase settings rejects with DataSourceError naming them and web/.env.local", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
    vi.stubEnv("SUPABASE_URL", undefined);
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    const { getDataset, DataSourceError } = await freshModules();
    const error = await failure(getDataset);
    expect(error).toBeInstanceOf(DataSourceError);
    expect((error as Error).message).toContain("SUPABASE_SERVER_KEY");
    expect((error as Error).message).toContain("web/.env.local");
  });

  it("rejects the same way on every call, not only the first", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
    vi.stubEnv("SUPABASE_URL", undefined);
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    const { getDataset, DataSourceError } = await freshModules();
    expect(await failure(getDataset)).toBeInstanceOf(DataSourceError);
    expect(await failure(getDataset)).toBeInstanceOf(DataSourceError);
  });

  // Values that contain, extend or sit next to an allowed value. None of them
  // is `fixture` or `supabase`, so each must be refused, never half-matched.
  it.each([
    ["fixtures"],
    ["fixture2"],
    ["fix"],
    ["fixture,supabase"],
    ["supabase-live"],
    ["supa"],
    ["postgres"],
    ["true"],
    ["0"],
    ["undefined"],
    ["null"],
    ["\u{1F4BE}"],
    ["fıxture"],
    ["fixture​"],
  ])(
    "CAFE_DATA_SOURCE=%j rejects with DataSourceError listing the allowed values",
    async (value) => {
      vi.stubEnv("CAFE_DATA_SOURCE", value);
      const { getDataset, DataSourceError } = await freshModules();
      const error = await failure(getDataset);
      expect(error).toBeInstanceOf(DataSourceError);
      expect((error as Error).message).toContain("fixture");
      expect((error as Error).message).toContain("supabase");
    },
  );

  // Case and surrounding spaces: the spec does not say whether these count as
  // the allowed value. Either reading is accepted; anything else (a crash, a
  // different error, or the wrong source) is not.
  it.each([
    ["Fixture", "fixture"],
    ["FIXTURE", "fixture"],
    [" fixture ", "fixture"],
    ["fixture\n", "fixture"],
    ["   ", "fixture"],
    ["Supabase", "supabase"],
    [" supabase", "supabase"],
  ])(
    "CAFE_DATA_SOURCE=%j is either read as %s or refused with DataSourceError naming the allowed values",
    async (value, reading) => {
      vi.stubEnv("CAFE_DATA_SOURCE", value);
      vi.stubEnv("SUPABASE_URL", undefined);
      vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
      const { getDataset, DataSourceError } = await freshModules();
      let dataset: Dataset | undefined;
      let error: unknown;
      try {
        dataset = await call(getDataset);
      } catch (caught) {
        error = caught;
      }
      if (dataset !== undefined) {
        expect(reading).toBe("fixture");
        expect(dataset.cafes).toHaveLength(raw.cafes.length);
        return;
      }
      expect(error).toBeInstanceOf(DataSourceError);
      const message = (error as Error).message;
      const namesAllowedValues =
        message.includes("fixture") && message.includes("supabase");
      // Amended by task 112: "supabase" read as the live source now fails
      // on the missing settings (stubbed away below) rather than "not built".
      const missingSettings = /SUPABASE_(URL|SERVER_KEY)/.test(message);
      expect(
        reading === "supabase"
          ? namesAllowedValues || missingSettings
          : namesAllowedValues,
      ).toBe(true);
    },
  );
});
