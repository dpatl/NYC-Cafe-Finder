// @vitest-environment node
//
// Task 169: cafe coordinates in the schema and the fixture (acceptance
// criteria 1 to 4 and 6; criterion 5, the live reader, is in
// `supabase-coordinates.test.ts`). Files only: no network, no key.
//
// Expected from the implementation (all from the spec):
// - `cafeSchema` has `latitude` and `longitude`, each `z.number().nullable()`
//   and required (the live reader always selects them). Exactly one set is
//   still accepted; the map task treats it as "no coordinates".
// - Every cafe in `fixtures/dataset.json` carries both keys, placed right
//   after `is_airport`, copied from the live database.
// - `fixtures/README.md` selects both columns in its cafes SQL and its row
//   table still matches the file.
// - `cafeRow()` in `tests/helpers/rows.ts` defaults both to null.
//
// Real data: read-only SELECTs on `cafes` on 2026-12-09. Live: 4,648 rows,
// 4,606 with both set, 42 with both null (every one has `match_exclude`
// null), none with exactly one set, none outside the NYC box (lat
// 40.5099..40.9137, lon -74.2485..-73.7028), 269 `work_friendly` cafes with
// coordinates and 3 without. The coordinates of the 47 fixture cafes are
// recorded below (public business locations, no personal data); cafe 163 is
// already in the fixture with null coordinates, so the spec's "add one" case
// does not arise unless the snapshot changes.
import { describe, expect, it } from "vitest";
import { sqlStatements } from "../../../tests/helpers/fixture-checks";
import { readWeb } from "../../../tests/helpers/repo";
import { cafeRow, loadFixture } from "../../../tests/helpers/rows";
import { cafeSchema, datasetSchema } from "./schema";

type RawCafe = Record<string, unknown>;

interface RawDataset {
  meta: { counts: Record<string, number> };
  cafes: RawCafe[];
}

function rawFixture(): RawDataset {
  return JSON.parse(readWeb("fixtures", "dataset.json")) as RawDataset;
}

/** NYC box from criterion 2, inclusive on every side. */
const LAT_MIN = 40.4;
const LAT_MAX = 41.0;
const LON_MIN = -74.3;
const LON_MAX = -73.6;

/**
 * `[id, latitude, longitude]` of the fixture cafes, live on 2026-12-09 (287,
 * 611, 1172 and 2562, added by task 283: live on 2026-12-28).
 */
const LIVE_COORDINATES: ReadonlyArray<
  readonly [number, number | null, number | null]
> = [
  [20, 40.727304852292, -73.988616941783],
  [22, 40.808751350819, -73.930255880112],
  [24, 40.742205496564, -73.983089386167],
  [37, 40.597701578467, -73.985437910738],
  [45, 40.703590200178, -74.009781245549],
  [49, 40.722153426537, -73.996175877837],
  [54, 40.77827913835, -73.978765385286],
  [58, 40.59864082413, -73.82071872338],
  [72, 40.748802136727, -73.756547093789],
  [73, 40.715272343525, -73.943866979297],
  [142, 40.728398618804, -73.978795773103],
  [163, null, null],
  [179, 40.693726188934, -73.929500379251],
  [268, 40.815450126114, -73.91621694758],
  [287, 40.718483480375, -73.963698098788],
  [417, 40.769211038156, -73.982114963099],
  [434, 40.750608332464, -73.994622278067],
  [463, 40.731178116199, -73.993844491157],
  [478, 40.635169191412, -74.023303827893],
  [568, 40.751842601337, -73.984855475817],
  [608, 40.738983892759, -73.989307785631],
  [611, 40.714799471614, -73.962062415514],
  [648, 40.906889816312, -73.904365307527],
  [739, 40.744843196627, -73.982976838292],
  [798, 40.759777908235, -73.829235428489],
  [809, 40.582297419955, -74.169052592685],
  [980, 40.764481730058, -73.959987157074],
  [985, 40.716001936603, -74.011016780261],
  [1049, 40.725792590717, -73.989724814174],
  [1109, 40.716812589198, -73.944753090851],
  [1172, 40.715851632915, -73.964936848618],
  [1181, 40.700769526195, -73.929907649995],
  [1201, 40.783366200096, -73.947709223793],
  [1234, 40.719379153929, -73.958217798281],
  [1449, 40.886748521061, -73.907045384544],
  [1516, 40.775288297574, -73.911703932435],
  [1551, 40.641872974779, -74.077251269852],
  [1599, 40.7055030998, -73.932553621499],
  [1987, 40.724721091797, -73.981448682224],
  [2037, 40.712261232643, -73.994903132449],
  [2210, 40.71438407897949, -73.96116256713867],
  [2211, 40.833274841308594, -73.82740783691406],
  [2368, 40.5109748840332, -74.2409553527832],
  [2435, 40.74639320373535, -73.89377975463867],
  [2562, 40.71119689941406, -73.94672012329102],
  [3194, 40.71898651123047, -73.9846076965332],
  [3438, 40.75594139099121, -73.99431610107422],
];

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const hasCoordinates = (cafe: RawCafe): boolean =>
  isNumber(cafe.latitude) && isNumber(cafe.longitude);

describe("criterion 1: the fixture parses and every cafe has latitude and longitude", () => {
  it("datasetSchema parses the committed fixture with no error", () => {
    const parsed = datasetSchema.safeParse(rawFixture());
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it("every fixture cafe has a latitude key holding a number or null", () => {
    const bad = rawFixture()
      .cafes.filter(
        (cafe) =>
          !Object.hasOwn(cafe, "latitude") ||
          !(cafe.latitude === null || isNumber(cafe.latitude)),
      )
      .map((cafe) => cafe.id);
    expect(bad).toEqual([]);
  });

  it("every fixture cafe has a longitude key holding a number or null", () => {
    const bad = rawFixture()
      .cafes.filter(
        (cafe) =>
          !Object.hasOwn(cafe, "longitude") ||
          !(cafe.longitude === null || isNumber(cafe.longitude)),
      )
      .map((cafe) => cafe.id);
    expect(bad).toEqual([]);
  });

  it("the parsed fixture keeps both keys on every cafe (the schema does not strip them)", () => {
    for (const cafe of loadFixture().cafes) {
      expect(Object.keys(cafe)).toEqual(
        expect.arrayContaining(["latitude", "longitude"]),
      );
    }
  });

  it("the two keys sit right after is_airport in every raw fixture cafe", () => {
    for (const cafe of rawFixture().cafes) {
      const keys = Object.keys(cafe);
      const at = keys.indexOf("is_airport");
      expect(keys.slice(at, at + 3), `cafe ${String(cafe.id)}`).toEqual([
        "is_airport",
        "latitude",
        "longitude",
      ]);
    }
  });

  it("the fixture's coordinates are the live values, copied exactly (no rounding, no swap)", () => {
    const live = new Map(
      LIVE_COORDINATES.map(([id, lat, lon]) => [id, { lat, lon }]),
    );
    const differences = rawFixture()
      .cafes.filter((cafe) => live.has(Number(cafe.id)))
      .filter((cafe) => {
        const want = live.get(Number(cafe.id))!;
        return cafe.latitude !== want.lat || cafe.longitude !== want.lon;
      })
      .map((cafe) => ({
        id: cafe.id,
        latitude: cafe.latitude,
        longitude: cafe.longitude,
        live: live.get(Number(cafe.id)),
      }));
    expect(differences).toEqual([]);
  });

  it("meta.counts.cafes still equals the number of cafes", () => {
    const raw = rawFixture();
    expect(raw.meta.counts.cafes).toBe(raw.cafes.length);
  });
});

describe("criterion 2: fixture coordinates lie in the NYC box", () => {
  it("every cafe with numeric coordinates has latitude in [40.4, 41.0] and longitude in [-74.3, -73.6]", () => {
    const outside = rawFixture()
      .cafes.filter(hasCoordinates)
      .filter((cafe) => {
        const lat = cafe.latitude as number;
        const lon = cafe.longitude as number;
        return lat < LAT_MIN || lat > LAT_MAX || lon < LON_MIN || lon > LON_MAX;
      })
      .map((cafe) => cafe.id);
    expect(outside).toEqual([]);
  });

  it("sweep: no cafe has exactly one of the two set (none exist live)", () => {
    const half = rawFixture()
      .cafes.filter(
        (cafe) => (cafe.latitude === null) !== (cafe.longitude === null),
      )
      .map((cafe) => cafe.id);
    expect(half).toEqual([]);
  });

  it("sweep: no cafe has latitude and longitude swapped", () => {
    const swapped = rawFixture()
      .cafes.filter(hasCoordinates)
      .filter(
        (cafe) =>
          (cafe.latitude as number) < 0 || (cafe.longitude as number) > 0,
      )
      .map((cafe) => cafe.id);
    expect(swapped).toEqual([]);
  });

  it("most fixture cafes have coordinates (the live rate is 99%)", () => {
    const cafes = rawFixture().cafes;
    expect(cafes.filter(hasCoordinates).length).toBeGreaterThanOrEqual(
      cafes.length - 2,
    );
  });
});

describe("criterion 3: the fixture covers the cases the map needs", () => {
  it("has at least one eligible cafe (match_exclude null) with both coordinates null", () => {
    const cases = rawFixture().cafes.filter(
      (cafe) =>
        cafe.match_exclude === null &&
        Object.hasOwn(cafe, "latitude") &&
        cafe.latitude === null &&
        Object.hasOwn(cafe, "longitude") &&
        cafe.longitude === null,
    );
    expect(cases.length).toBeGreaterThanOrEqual(1);
  });

  it("has at least 3 work_friendly = true cafes with both coordinates set", () => {
    const cases = rawFixture().cafes.filter(
      (cafe) => cafe.work_friendly === true && hasCoordinates(cafe),
    );
    expect(cases.length).toBeGreaterThanOrEqual(3);
  });
});

describe("criterion 4: the schema types the coordinates", () => {
  const valid = (overrides: Record<string, unknown>) =>
    cafeSchema.safeParse({ ...cafeRow(), ...overrides }).success;

  it('a cafe row with latitude "40.7" (a string) fails validation', () => {
    expect(valid({ latitude: "40.7", longitude: -73.9 })).toBe(false);
  });

  it('a cafe row with longitude "-73.9" (a string) fails validation', () => {
    expect(valid({ latitude: 40.7, longitude: "-73.9" })).toBe(false);
  });

  it("a cafe row with both null passes and keeps both keys as null", () => {
    const parsed = cafeSchema.safeParse({
      ...cafeRow(),
      latitude: null,
      longitude: null,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ latitude: null, longitude: null });
    expect(Object.hasOwn(parsed.data ?? {}, "latitude")).toBe(true);
    expect(Object.hasOwn(parsed.data ?? {}, "longitude")).toBe(true);
  });

  it("a cafe row with both numbers passes and keeps the exact values", () => {
    const parsed = cafeSchema.safeParse({
      ...cafeRow(),
      latitude: 40.7143840789795,
      longitude: -73.9611625671387,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.latitude).toBe(40.7143840789795);
    expect(parsed.data?.longitude).toBe(-73.9611625671387);
  });

  it("whole-number coordinates pass (the API prints 41.0 as 41)", () => {
    expect(valid({ latitude: 41, longitude: -74 })).toBe(true);
  });

  it("a row with exactly one set is still accepted (the map treats it as none)", () => {
    expect(valid({ latitude: 40.7, longitude: null })).toBe(true);
    expect(valid({ latitude: null, longitude: -73.9 })).toBe(true);
  });

  it("a row without the coordinate keys fails (the live reader always selects them)", () => {
    const row: Record<string, unknown> = { ...cafeRow() };
    delete row.latitude;
    delete row.longitude;
    expect(cafeSchema.safeParse(row).success).toBe(false);
  });

  it.each([
    ["an empty string", ""],
    ["a whitespace-only string", "   "],
    ["a numeric string with spaces", " 40.7 "],
    ["a string with a zero-width space", "40.7​"],
    ["a comma decimal", "40,7"],
    ["a boolean", true],
    ["an array of numbers", [40.7, -73.9]],
    ["an object", { lat: 40.7 }],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["negative Infinity", Number.NEGATIVE_INFINITY],
  ])("latitude as %s fails validation", (_label, value) => {
    expect(valid({ latitude: value, longitude: -73.9 })).toBe(false);
  });

  it.each([
    ["an empty string", ""],
    ["a boolean", false],
    ["NaN", Number.NaN],
    ["a PostGIS-style point string", "POINT(-73.9 40.7)"],
  ])("longitude as %s fails validation", (_label, value) => {
    expect(valid({ latitude: 40.7, longitude: value })).toBe(false);
  });

  it("undefined is not null: a row with latitude undefined fails", () => {
    expect(valid({ latitude: undefined, longitude: null })).toBe(false);
  });

  it("a whole dataset holding a cafe with a string latitude fails datasetSchema", () => {
    const raw = rawFixture();
    raw.cafes[0] = { ...raw.cafes[0], latitude: "40.7" };
    expect(datasetSchema.safeParse(raw).success).toBe(false);
  });
});

describe("tests/helpers/rows.ts: cafeRow defaults both coordinates to null", () => {
  it("cafeRow() has latitude null and longitude null", () => {
    const row = cafeRow() as Record<string, unknown>;
    expect(Object.hasOwn(row, "latitude")).toBe(true);
    expect(Object.hasOwn(row, "longitude")).toBe(true);
    expect(row.latitude).toBeNull();
    expect(row.longitude).toBeNull();
  });

  it("cafeRow() passes cafeSchema as it is", () => {
    expect(cafeSchema.safeParse(cafeRow()).success).toBe(true);
  });
});

describe("criterion 6: fixtures/README.md documents the coordinates", () => {
  const readme = () => readWeb("fixtures", "README.md");

  function cafesStatement(): string {
    const found = sqlStatements(readme()).filter((statement) =>
      /\bfrom\s+cafes\b/i.test(statement.text),
    );
    expect(found.length, "a statement reading from cafes").toBeGreaterThan(0);
    return found.map((statement) => statement.text).join("\n");
  }

  it("the cafes SQL mentions latitude", () => {
    expect(cafesStatement()).toMatch(/\blatitude\b/);
  });

  it("the cafes SQL mentions longitude", () => {
    expect(cafesStatement()).toMatch(/\blongitude\b/);
  });

  it("the cafes row count in the table equals the fixture's", () => {
    const row = readme()
      .split(/\r?\n/)
      .find((line) => /^\|\s*`cafes`\s*\|/.test(line));
    expect(row, "a `cafes` row in the count table").toBeDefined();
    const count = Number(row!.split("|")[2]!.trim());
    expect(count).toBe(rawFixture().cafes.length);
  });

  it("the 'what is in it' list says the fixture holds coordinates", () => {
    const section = readme()
      .split(/^## /m)
      .find((part) => /^What is in it/i.test(part));
    expect(section, "a 'What is in it' section").toBeDefined();
    expect(section!).toMatch(/coordinates|latitude/i);
  });
});
