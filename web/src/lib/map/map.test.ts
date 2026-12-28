// @vitest-environment node
//
// Task 171: the map model (eligible cafes, work-friendly default, map URL),
// acceptance criteria 1 to 7.
//
// Surface assumed (spec): a client-safe module under `web/src/lib/map/`
// exporting `mapPoints(data, { showAll })`, `toGeoJson(points)`,
// `parseMapQuery(searchParams)` and `mapHref({ showAll, cafeId })`. The spec
// names the folder, not the file, so every non-test `.ts` file in that folder
// is imported and their exports merged; the type-check passes before the
// folder has any code in it.
//
// Where the spec leaves a choice open these tests do not decide it: the
// exact query-string format of `mapHref` (only `/map` for the defaults and the
// round trip are fixed), and whether `workFriendly` is `false` or `null` for a
// cafe that is not work-friendly (only "not true" is asserted).
//
// Real data (read-only selects on live `cafes`, 2026-12-09): 4,648 rows;
// `match_exclude` is null (4,500), `generic_name` (77) or `not_a_cafe` (71),
// every excluded row has coordinates and none is work-friendly; 42 eligible
// rows have no coordinates (3 of them work-friendly, 19 airports); 20
// airports are eligible; no row has only one coordinate; latitudes 40.51 to
// 40.91, longitudes -74.25 to -73.70; 119 non-ASCII names, 1,476 repeated
// names, 5 null boroughs, 2,439 null categories. `liveShapedDataset()` below
// rebuilds that distribution with made-up names; no row was copied.
//
// Writes: none (pure functions). "Same load twice" becomes: the same input
// gives the same output; "half-written" does not apply.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { webPath } from "../../../tests/helpers/repo";
import type { PublicCafe, PublicDataset } from "../public/data";

// `toPublicDataset` is server only; the map module itself must not need this
// (checked by reading its source in the client-safety test).
vi.mock("server-only", () => ({}));

const MAP_DIR = webPath("src", "lib", "map");

interface Point {
  id: number;
  name: string;
  lat: number;
  lng: number;
  workFriendly: unknown;
  category: string | null;
  borough: string | null;
}

interface Counts {
  eligible: number;
  mapped: number;
  missingCoordinates: number;
  workFriendlyMapped: number;
  shown: number;
}

interface MapQuery {
  showAll: boolean;
  cafeId: number | null;
}

type SearchParams = Record<string, string | string[] | undefined>;

interface FeatureCollection {
  type: string;
  features: Array<{
    type: string;
    geometry: { type: string; coordinates: number[] };
    properties: Record<string, unknown>;
  }>;
}

interface MapModule {
  mapPoints(
    data: PublicDataset,
    options: { showAll: boolean },
  ): { points: Point[]; counts: Counts };
  toGeoJson(points: readonly Point[]): FeatureCollection;
  parseMapQuery(searchParams: SearchParams): MapQuery;
  mapHref(query: MapQuery): string;
}

function mapSourceFiles(): string[] {
  let names: string[];
  try {
    names = readdirSync(MAP_DIR);
  } catch {
    return [];
  }
  return names
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => path.join(MAP_DIR, name));
}

let mod: MapModule;

beforeAll(async () => {
  const merged: Record<string, unknown> = {};
  for (const file of mapSourceFiles()) {
    Object.assign(
      merged,
      (await import(/* @vite-ignore */ file)) as Record<string, unknown>,
    );
  }
  // A missing export fails each test that uses it, with a clear message,
  // instead of failing the whole file.
  mod = new Proxy(merged, {
    get(target, name) {
      const value = target[String(name)];
      if (typeof value !== "function") {
        throw new Error(
          `Expected a module in web/src/lib/map/ to export a function ${String(name)}`,
        );
      }
      return value;
    },
  }) as unknown as MapModule;
});

// ---------------------------------------------------------------- builders

let nextId = 1;

function cafe(overrides: Partial<PublicCafe> = {}): PublicCafe {
  const id = overrides.id ?? nextId++;
  return {
    id,
    name: `Cafe ${id}`,
    category: "coffee",
    work_friendly: null,
    match_exclude: null,
    address: "1 TEST STREET",
    borough: "Manhattan",
    zipcode: "10001",
    website: null,
    latitude: 40.72,
    longitude: -73.99,
    ...overrides,
  };
}

function dataset(cafes: PublicCafe[]): PublicDataset {
  return { cafes, mentions: [], documents: [], creators: [] };
}

const ids = (points: readonly Point[]): number[] => points.map((p) => p.id);

const both = (data: PublicDataset) => ({
  byDefault: mod.mapPoints(data, { showAll: false }),
  all: mod.mapPoints(data, { showAll: true }),
});

// The five cafes of criterion 1.
function fiveCafes(): PublicDataset {
  return dataset([
    cafe({ id: 1, work_friendly: true, latitude: 40.7, longitude: -73.9 }),
    cafe({ id: 2, work_friendly: true, latitude: 40.71, longitude: -73.95 }),
    cafe({ id: 3, work_friendly: true, latitude: null, longitude: null }),
    cafe({ id: 4, work_friendly: null, latitude: 40.75, longitude: -73.98 }),
    cafe({
      id: 5,
      work_friendly: true,
      match_exclude: "not_a_cafe",
      latitude: 40.76,
      longitude: -73.97,
    }),
  ]);
}

// ------------------------------------------------------------- criterion 1

describe("criterion 1: eligible cafes, work-friendly default and counts", () => {
  it("default returns the 2 work-friendly cafes with coordinates", () => {
    const { points } = mod.mapPoints(fiveCafes(), { showAll: false });
    expect(ids(points)).toEqual([1, 2]);
  });

  it("showAll returns the 3 eligible cafes with coordinates", () => {
    const { points } = mod.mapPoints(fiveCafes(), { showAll: true });
    expect(ids(points)).toEqual([1, 2, 4]);
  });

  it("counts are eligible 4, mapped 3, missingCoordinates 1, workFriendlyMapped 2 in both modes", () => {
    const { byDefault, all } = both(fiveCafes());
    for (const result of [byDefault, all]) {
      expect(result.counts).toMatchObject({
        eligible: 4,
        mapped: 3,
        missingCoordinates: 1,
        workFriendlyMapped: 2,
      });
    }
    expect(byDefault.counts.shown).toBe(2);
    expect(all.counts.shown).toBe(3);
  });

  it("a match-excluded work-friendly cafe with coordinates never shows", () => {
    const { byDefault, all } = both(fiveCafes());
    expect(ids(byDefault.points)).not.toContain(5);
    expect(ids(all.points)).not.toContain(5);
  });

  it("both match_exclude values in the data (generic_name, not_a_cafe) exclude a cafe", () => {
    const data = dataset([
      cafe({ id: 1, work_friendly: true, match_exclude: "generic_name" }),
      cafe({ id: 2, work_friendly: true, match_exclude: "not_a_cafe" }),
      cafe({ id: 3, work_friendly: true }),
    ]);
    const { all } = both(data);
    expect(ids(all.points)).toEqual([3]);
    expect(all.counts.eligible).toBe(1);
  });

  it("an empty or whitespace match_exclude is not null, so the cafe is not eligible", () => {
    const data = dataset([
      cafe({ id: 1, work_friendly: true, match_exclude: "" }),
      cafe({ id: 2, work_friendly: true, match_exclude: " " }),
      cafe({ id: 3, work_friendly: true }),
    ]);
    const { all } = both(data);
    expect(ids(all.points)).toEqual([3]);
    expect(all.counts.eligible).toBe(1);
  });

  it("an airport cafe stays eligible (is_airport is not an exclusion)", () => {
    const airport = {
      ...cafe({ id: 7, work_friendly: true }),
      is_airport: true,
    } as PublicCafe;
    const { byDefault } = both(dataset([airport]));
    expect(ids(byDefault.points)).toEqual([7]);
    expect(byDefault.counts.eligible).toBe(1);
  });

  it("only work_friendly === true is work-friendly: false, null and truthy non-booleans are not", () => {
    const data = dataset([
      cafe({ id: 1, work_friendly: true }),
      cafe({ id: 2, work_friendly: false }),
      cafe({ id: 3, work_friendly: null }),
      cafe({ id: 4, work_friendly: "true" as unknown as boolean }),
      cafe({ id: 5, work_friendly: 1 as unknown as boolean }),
    ]);
    const { byDefault, all } = both(data);
    expect(ids(byDefault.points)).toEqual([1]);
    expect(byDefault.counts.workFriendlyMapped).toBe(1);
    expect(ids(all.points)).toEqual([1, 2, 3, 4, 5]);
    expect(all.points.find((p) => p.id === 1)?.workFriendly).toBe(true);
    for (const point of all.points.filter((p) => p.id !== 1)) {
      expect(point.workFriendly === true).toBe(false);
    }
  });

  it("a point carries id, name, lat, lng, workFriendly, category and borough, and nothing private", () => {
    const data = dataset([
      cafe({
        id: 9,
        name: "Café Ñandú 咖啡 ☕",
        category: null,
        borough: null,
        work_friendly: true,
        latitude: 40.7,
        longitude: -73.9,
        address: "9 PRIVATE-ISH STREET",
        zipcode: "10009",
        website: "https://example.test",
      }),
    ]);
    const point = mod.mapPoints(data, { showAll: false }).points[0]!;
    expect(Object.keys(point).sort()).toEqual(
      [
        "borough",
        "category",
        "id",
        "lat",
        "lng",
        "name",
        "workFriendly",
      ].sort(),
    );
    expect(point).toEqual({
      id: 9,
      name: "Café Ñandú 咖啡 ☕",
      lat: 40.7,
      lng: -73.9,
      workFriendly: true,
      category: null,
      borough: null,
    });
  });

  it("names are kept exactly: no trimming, case change or Unicode normalisation", () => {
    const names = [
      "  Spaced  ",
      "Café combining",
      "Café precomposed",
      "zero​width",
      "MiXeD cAsE",
      "x",
    ];
    const data = dataset(
      names.map((name, i) => cafe({ id: i + 1, name, work_friendly: true })),
    );
    expect(
      mod.mapPoints(data, { showAll: false }).points.map((p) => p.name),
    ).toEqual(names);
  });

  it("cafes with the same name are separate points", () => {
    const data = dataset([
      cafe({ id: 1, name: "Same Name", work_friendly: true }),
      cafe({ id: 2, name: "Same Name", work_friendly: true }),
    ]);
    expect(ids(mod.mapPoints(data, { showAll: false }).points)).toEqual([1, 2]);
  });

  it("points are sorted by id whatever the input order", () => {
    const data = dataset([
      cafe({ id: 30, work_friendly: true }),
      cafe({ id: 4, work_friendly: true }),
      cafe({ id: 100, work_friendly: true }),
      cafe({ id: 12, work_friendly: true }),
    ]);
    expect(ids(mod.mapPoints(data, { showAll: false }).points)).toEqual([
      4, 12, 30, 100,
    ]);
  });

  it("an empty dataset gives no points and zero counts", () => {
    for (const showAll of [false, true]) {
      expect(mod.mapPoints(dataset([]), { showAll })).toEqual({
        points: [],
        counts: {
          eligible: 0,
          mapped: 0,
          missingCoordinates: 0,
          workFriendlyMapped: 0,
          shown: 0,
        },
      });
    }
  });

  it("the same input gives the same output twice", () => {
    const data = fiveCafes();
    for (const showAll of [false, true]) {
      expect(mod.mapPoints(data, { showAll })).toEqual(
        mod.mapPoints(data, { showAll }),
      );
    }
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: a point needs both coordinates as finite numbers", () => {
  const bad: Array<[string, Partial<PublicCafe>]> = [
    ["only latitude set", { latitude: 40.7, longitude: null }],
    ["only longitude set", { latitude: null, longitude: -73.9 }],
    ["both null", { latitude: null, longitude: null }],
    ["NaN latitude", { latitude: Number.NaN, longitude: -73.9 }],
    ["NaN longitude", { latitude: 40.7, longitude: Number.NaN }],
    ["Infinity latitude", { latitude: Infinity, longitude: -73.9 }],
    ["-Infinity longitude", { latitude: 40.7, longitude: -Infinity }],
    [
      "string coordinates",
      {
        latitude: "40.7" as unknown as number,
        longitude: "-73.9" as unknown as number,
      },
    ],
    [
      "undefined coordinates",
      {
        latitude: undefined as unknown as number,
        longitude: undefined as unknown as number,
      },
    ],
  ];

  for (const [label, coords] of bad) {
    it(`${label}: not a point, counted in missingCoordinates`, () => {
      const data = dataset([
        cafe({ id: 1, work_friendly: true, ...coords }),
        cafe({ id: 2, work_friendly: true }),
      ]);
      const { byDefault, all } = both(data);
      expect(ids(byDefault.points)).toEqual([2]);
      expect(ids(all.points)).toEqual([2]);
      expect(all.counts).toMatchObject({
        eligible: 2,
        mapped: 1,
        missingCoordinates: 1,
        workFriendlyMapped: 1,
      });
    });
  }

  it("zero is a finite number, so a 0/0 cafe is a point", () => {
    const data = dataset([
      cafe({ id: 1, work_friendly: true, latitude: 0, longitude: 0 }),
    ]);
    const { points, counts } = mod.mapPoints(data, { showAll: false });
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ lat: 0, lng: 0 });
    expect(counts.missingCoordinates).toBe(0);
  });

  it("coordinates are passed through unchanged (no rounding)", () => {
    const data = dataset([
      cafe({
        id: 1,
        work_friendly: true,
        latitude: 40.913745880127,
        longitude: -74.248502145593,
      }),
    ]);
    const point = mod.mapPoints(data, { showAll: false }).points[0]!;
    expect(point.lat).toBe(40.913745880127);
    expect(point.lng).toBe(-74.248502145593);
  });

  it("a match-excluded cafe without coordinates is not counted as missing (only eligible cafes are)", () => {
    const data = dataset([
      cafe({
        id: 1,
        match_exclude: "generic_name",
        latitude: null,
        longitude: null,
      }),
      cafe({ id: 2, latitude: null, longitude: null }),
    ]);
    expect(mod.mapPoints(data, { showAll: true }).counts).toMatchObject({
      eligible: 1,
      mapped: 0,
      missingCoordinates: 1,
    });
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: the projected fixture", () => {
  let data: PublicDataset;

  beforeAll(async () => {
    const { toPublicDataset } = await import("../public/data");
    data = toPublicDataset(loadFixture());
  });

  const hasCoords = (c: PublicCafe) =>
    Number.isFinite(c.latitude) && Number.isFinite(c.longitude);

  it("default points are exactly the fixture's eligible work-friendly cafes with coordinates", () => {
    const expected = data.cafes
      .filter(
        (c) =>
          c.match_exclude === null && c.work_friendly === true && hasCoords(c),
      )
      .map((c) => c.id)
      .sort((a, b) => a - b);
    const { points, counts } = mod.mapPoints(data, { showAll: false });
    expect(ids(points)).toEqual(expected);
    // Facts about the snapshot (2026-12-08, four cafes added by task 283).
    expect(ids(points)).toEqual([20, 22, 24, 611, 2562]);
    expect(counts).toEqual({
      eligible: 43,
      mapped: 42,
      missingCoordinates: 1,
      workFriendlyMapped: 5,
      shown: 5,
    });
  });

  it("showAll points are a superset: every eligible cafe with coordinates", () => {
    const byDefault = ids(mod.mapPoints(data, { showAll: false }).points);
    const { points, counts } = mod.mapPoints(data, { showAll: true });
    const all = ids(points);
    for (const id of byDefault) expect(all).toContain(id);
    expect(all).toEqual(
      data.cafes
        .filter((c) => c.match_exclude === null && hasCoords(c))
        .map((c) => c.id)
        .sort((a, b) => a - b),
    );
    expect(all).toHaveLength(42);
    expect(counts.shown).toBe(42);
    // The four match-excluded fixture cafes and the one without coordinates.
    for (const id of [37, 45, 49, 268, 163]) expect(all).not.toContain(id);
  });

  it("each fixture point repeats its cafe's name, category, borough and coordinates", () => {
    const byId = new Map(data.cafes.map((c) => [c.id, c]));
    for (const point of mod.mapPoints(data, { showAll: true }).points) {
      const source = byId.get(point.id)!;
      expect(point).toMatchObject({
        name: source.name,
        category: source.category,
        borough: source.borough,
        lat: source.latitude,
        lng: source.longitude,
      });
    }
  });
});

// ------------------------------------------------------- sweep (live shape)

/**
 * 4,648 cafes in the live distribution of 2026-12-09 (see the header): the
 * same counts per (match_exclude, is_airport, work_friendly, has coordinates)
 * group, coordinates inside the live range, and awkward names. Made up.
 */
function liveShapedDataset(): PublicDataset {
  const groups: Array<{
    match_exclude: string | null;
    airport: boolean;
    work_friendly: boolean | null;
    coords: boolean;
    count: number;
  }> = [
    {
      match_exclude: "generic_name",
      airport: false,
      work_friendly: null,
      coords: true,
      count: 77,
    },
    {
      match_exclude: "not_a_cafe",
      airport: false,
      work_friendly: null,
      coords: true,
      count: 71,
    },
    {
      match_exclude: null,
      airport: false,
      work_friendly: true,
      coords: false,
      count: 3,
    },
    {
      match_exclude: null,
      airport: false,
      work_friendly: true,
      coords: true,
      count: 269,
    },
    {
      match_exclude: null,
      airport: false,
      work_friendly: null,
      coords: false,
      count: 20,
    },
    {
      match_exclude: null,
      airport: false,
      work_friendly: null,
      coords: true,
      count: 4188,
    },
    {
      match_exclude: null,
      airport: true,
      work_friendly: null,
      coords: false,
      count: 19,
    },
    {
      match_exclude: null,
      airport: true,
      work_friendly: null,
      coords: true,
      count: 1,
    },
  ];
  const names = [
    "STARBUCKS",
    "Café Ñ",
    "咖啡店",
    "Caffè Roma",
    "DUNKIN'",
    "ab",
    "A VERY LONG CAFE NAME THAT GOES ON AND ON PAST SEVENTY CHARACTERS FOR TESTS",
  ];
  const boroughs = [
    "Manhattan",
    "Brooklyn",
    "Queens",
    "Bronx",
    "Staten Island",
    null,
  ];
  const cafes: PublicCafe[] = [];
  let n = 0;
  for (const group of groups) {
    for (let i = 0; i < group.count; i++) {
      n++;
      // Scatter ids so input order is not id order.
      const id = ((n * 7919) % 10007) + 1;
      const row = {
        ...cafe({
          id,
          name: names[n % names.length],
          category: n % 2 === 0 ? null : "coffee",
          borough: boroughs[n % boroughs.length],
          work_friendly: group.work_friendly,
          match_exclude: group.match_exclude,
          latitude: group.coords ? 40.509896890658 + (n % 400) / 1000 : null,
          longitude: group.coords ? -74.248502145593 + (n % 545) / 1000 : null,
        }),
        is_airport: group.airport,
      };
      cafes.push(row as PublicCafe);
    }
  }
  return dataset(cafes);
}

describe("sweep: live-shaped data (4,648 cafes)", () => {
  it("gives 4,458 of 4,500 eligible cafes mapped and 269 work-friendly", () => {
    const { byDefault, all } = both(liveShapedDataset());
    expect(all.counts).toEqual({
      eligible: 4500,
      mapped: 4458,
      missingCoordinates: 42,
      workFriendlyMapped: 269,
      shown: 4458,
    });
    expect(byDefault.counts).toEqual({ ...all.counts, shown: 269 });
    expect(byDefault.points).toHaveLength(269);
  });

  it("no point is excluded, lacks coordinates, or (by default) is not work-friendly; ids ascend; default is inside showAll", () => {
    const data = liveShapedDataset();
    const byId = new Map(data.cafes.map((c) => [c.id, c]));
    expect(byId.size).toBe(data.cafes.length);
    const { byDefault, all } = both(data);
    for (const [result, defaultMode] of [
      [byDefault, true],
      [all, false],
    ] as const) {
      const seen = ids(result.points);
      for (let i = 1; i < seen.length; i++) {
        expect(seen[i]).toBeGreaterThan(seen[i - 1]!);
      }
      for (const point of result.points) {
        const source = byId.get(point.id)!;
        expect(source.match_exclude).toBeNull();
        expect(Number.isFinite(point.lat) && Number.isFinite(point.lng)).toBe(
          true,
        );
        if (defaultMode) expect(source.work_friendly).toBe(true);
      }
      expect(result.counts.mapped + result.counts.missingCoordinates).toBe(
        result.counts.eligible,
      );
      expect(result.counts.shown).toBe(result.points.length);
    }
    const allIds = new Set(ids(all.points));
    for (const id of ids(byDefault.points)) expect(allIds.has(id)).toBe(true);
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: toGeoJson puts longitude first", () => {
  const point = (overrides: Partial<Point> = {}): Point => ({
    id: 1,
    name: "Cafe",
    lat: 40.7,
    lng: -73.9,
    workFriendly: true,
    category: "coffee",
    borough: "Manhattan",
    ...overrides,
  });

  it("a point at lat 40.7, lng -73.9 gives coordinates [-73.9, 40.7]", () => {
    const geo = mod.toGeoJson([point()]);
    expect(geo.type).toBe("FeatureCollection");
    expect(geo.features).toHaveLength(1);
    expect(geo.features[0]!.type).toBe("Feature");
    expect(geo.features[0]!.geometry).toEqual({
      type: "Point",
      coordinates: [-73.9, 40.7],
    });
  });

  it("properties are id, name and workFriendly", () => {
    const geo = mod.toGeoJson([
      point({ id: 417, name: "Café ☕", workFriendly: true }),
    ]);
    expect(geo.features[0]!.properties).toEqual({
      id: 417,
      name: "Café ☕",
      workFriendly: true,
    });
  });

  it("one feature per point, in the same order", () => {
    const points = [
      point({ id: 1, lat: 40.6, lng: -74.0 }),
      point({ id: 2, lat: 40.8, lng: -73.8, workFriendly: false }),
      point({ id: 3, lat: 0, lng: 0 }),
    ];
    const geo = mod.toGeoJson(points);
    expect(geo.features.map((f) => f.properties.id)).toEqual([1, 2, 3]);
    expect(geo.features.map((f) => f.geometry.coordinates)).toEqual([
      [-74.0, 40.6],
      [-73.8, 40.8],
      [0, 0],
    ]);
  });

  it("no points gives an empty FeatureCollection", () => {
    expect(mod.toGeoJson([])).toEqual({
      type: "FeatureCollection",
      features: [],
    });
  });

  it("the fixture's showAll points become valid GeoJSON in NYC ([lng, lat] ranges)", async () => {
    const { toPublicDataset } = await import("../public/data");
    const { points } = mod.mapPoints(toPublicDataset(loadFixture()), {
      showAll: true,
    });
    const geo = mod.toGeoJson(points);
    expect(geo.features).toHaveLength(points.length);
    for (const feature of geo.features) {
      const [lng, lat] = feature.geometry.coordinates;
      expect(lng).toBeLessThan(-73);
      expect(lng).toBeGreaterThan(-75);
      expect(lat).toBeGreaterThan(40);
      expect(lat).toBeLessThan(41.5);
    }
    // Serialisable as is.
    expect(JSON.parse(JSON.stringify(geo))).toEqual(geo);
  });
});

// ------------------------------------------------------------- criterion 5

describe("criterion 5: parseMapQuery", () => {
  const DEFAULT: MapQuery = { showAll: false, cafeId: null };

  it("{show:'all', cafe:'417'} -> {showAll:true, cafeId:417}", () => {
    expect(mod.parseMapQuery({ show: "all", cafe: "417" })).toEqual({
      showAll: true,
      cafeId: 417,
    });
  });

  it("no parameters give the defaults", () => {
    expect(mod.parseMapQuery({})).toEqual(DEFAULT);
    expect(mod.parseMapQuery({ show: undefined, cafe: undefined })).toEqual(
      DEFAULT,
    );
  });

  for (const show of [
    "ALL",
    "All",
    " all",
    "all ",
    "",
    " ",
    "true",
    "1",
    "al",
    "alll",
    "all​",
    "ａｌｌ",
  ]) {
    it(`show=${JSON.stringify(show)} reads as the default (showAll false)`, () => {
      expect(mod.parseMapQuery({ show, cafe: "417" })).toEqual({
        showAll: false,
        cafeId: 417,
      });
    });
  }

  for (const cafe of [
    "-3",
    "4x",
    "0",
    "",
    " ",
    " 417",
    "417 ",
    "+417",
    "4.17",
    "417.0",
    "4e2",
    "0x1A",
    "NaN",
    "Infinity",
    "９",
    "417​",
    "9007199254740993",
  ]) {
    it(`cafe=${JSON.stringify(cafe)} reads as the default (cafeId null)`, () => {
      expect(mod.parseMapQuery({ show: "all", cafe })).toEqual({
        showAll: true,
        cafeId: null,
      });
    });
  }

  it("cafe:['1','2'] reads as the default for cafe", () => {
    expect(mod.parseMapQuery({ show: "all", cafe: ["1", "2"] })).toEqual({
      showAll: true,
      cafeId: null,
    });
  });

  it("each field falls back on its own: a bad cafe keeps showAll, a bad show keeps cafeId", () => {
    expect(mod.parseMapQuery({ show: "all", cafe: "abc" })).toEqual({
      showAll: true,
      cafeId: null,
    });
    expect(mod.parseMapQuery({ show: "nope", cafe: "1" })).toEqual({
      showAll: false,
      cafeId: 1,
    });
  });

  it("unknown parameters are ignored and nothing throws", () => {
    expect(() =>
      mod.parseMapQuery({ zoom: "12", page: "2", view: "list" }),
    ).not.toThrow();
    expect(mod.parseMapQuery({ zoom: "12", page: "2" })).toEqual(DEFAULT);
  });

  it("large but safe ids are kept", () => {
    expect(mod.parseMapQuery({ cafe: "4648" }).cafeId).toBe(4648);
    expect(mod.parseMapQuery({ cafe: "9007199254740991" }).cafeId).toBe(
      9007199254740991,
    );
  });
});

// ------------------------------------------------------------- criterion 6

describe("criterion 6: mapHref", () => {
  /** Parses an href's query the way Next hands `searchParams` to a page. */
  function paramsOf(href: string): SearchParams {
    const url = new URL(href, "http://localhost");
    const out: SearchParams = {};
    for (const key of new Set(url.searchParams.keys())) {
      const values = url.searchParams.getAll(key);
      out[key] = values.length === 1 ? values[0] : values;
    }
    return out;
  }

  it("mapHref({showAll:false, cafeId:null}) is /map", () => {
    expect(mod.mapHref({ showAll: false, cafeId: null })).toBe("/map");
  });

  it("mapHref({showAll:true, cafeId:417}) round-trips through parseMapQuery", () => {
    const href = mod.mapHref({ showAll: true, cafeId: 417 });
    expect(new URL(href, "http://localhost").pathname).toBe("/map");
    expect(mod.parseMapQuery(paramsOf(href))).toEqual({
      showAll: true,
      cafeId: 417,
    });
  });

  for (const query of [
    { showAll: true, cafeId: null },
    { showAll: false, cafeId: 1 },
    { showAll: false, cafeId: 9007199254740991 },
    { showAll: true, cafeId: 4648 },
  ] as MapQuery[]) {
    it(`round-trips ${JSON.stringify(query)} and drops the default field`, () => {
      const href = mod.mapHref(query);
      const url = new URL(href, "http://localhost");
      expect(url.pathname).toBe("/map");
      expect(mod.parseMapQuery(paramsOf(href))).toEqual(query);
      if (!query.showAll) expect(url.searchParams.has("show")).toBe(false);
      if (query.cafeId === null)
        expect(url.searchParams.has("cafe")).toBe(false);
    });
  }

  it("parse then href then parse is stable for messy input", () => {
    const messy: SearchParams = { show: "ALL", cafe: ["1", "2"], zoom: "3" };
    const once = mod.parseMapQuery(messy);
    const href = mod.mapHref(once);
    expect(href).toBe("/map");
    expect(mod.parseMapQuery(paramsOf(href))).toEqual(once);
  });
});

// ------------------------------------------------------------- criterion 7

describe("criterion 7: input is not mutated", () => {
  it("mapPoints leaves the dataset deep-equal (and works on a frozen one)", () => {
    const data = fiveCafes();
    data.cafes.reverse(); // unsorted input, so an in-place sort would show
    data.cafes.push(cafe({ id: 99, latitude: Number.NaN, longitude: 1 }));
    const before = structuredClone(data);
    for (const showAll of [false, true]) mod.mapPoints(data, { showAll });
    expect(data).toEqual(before);
    const frozen = deepFreeze(structuredClone(before));
    for (const showAll of [false, true]) {
      expect(() => mod.mapPoints(frozen, { showAll })).not.toThrow();
    }
  });

  it("mapPoints returns new objects, not the input rows", () => {
    const data = fiveCafes();
    const { points } = mod.mapPoints(data, { showAll: true });
    for (const point of points) {
      expect(data.cafes).not.toContain(point as unknown);
    }
  });

  it("toGeoJson leaves its points deep-equal (and works on frozen ones)", () => {
    const { points } = mod.mapPoints(fiveCafes(), { showAll: true });
    const unsorted = [...points].reverse();
    const before = structuredClone(unsorted);
    mod.toGeoJson(unsorted);
    expect(unsorted).toEqual(before);
    expect(() =>
      mod.toGeoJson(deepFreeze(structuredClone(before))),
    ).not.toThrow();
  });

  it("parseMapQuery and mapHref leave their input deep-equal (and work on frozen input)", () => {
    const params: SearchParams = { show: "all", cafe: ["1", "2"], x: "y" };
    const before = structuredClone(params);
    mod.parseMapQuery(params);
    expect(params).toEqual(before);
    expect(() =>
      mod.parseMapQuery(deepFreeze(structuredClone(before))),
    ).not.toThrow();
    const query: MapQuery = deepFreeze({ showAll: true, cafeId: 3 });
    expect(() => mod.mapHref(query)).not.toThrow();
    expect(query).toEqual({ showAll: true, cafeId: 3 });
  });
});

// --------------------------------------------------------- client safe (spec)

describe("spec: the map module is pure and client safe", () => {
  it("no file in web/src/lib/map/ imports server-only code, Supabase, node built-ins or the data reader", () => {
    const files = mapSourceFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      expect(code).not.toMatch(/["']server-only["']/);
      expect(code).not.toMatch(/@supabase\//);
      expect(code).not.toMatch(/from\s+["']node:/);
      expect(code).not.toMatch(/process\.env/);
      // Types from the public dataset are fine; a value import would pull in
      // its server-only reader.
      const imports = code.matchAll(
        /import\s+([\s\S]*?)\s*from\s*["']([^"']+)["']/g,
      );
      for (const [statement, clause, source] of imports) {
        if (
          /(public\/data|data\/index|data\/fixture-source|readonly-client|supabase-source)$/.test(
            source ?? "",
          )
        ) {
          expect(clause, statement).toMatch(/^type\b/);
        }
      }
    }
  });
});
