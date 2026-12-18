// @vitest-environment node
//
// Task 201: `isOnMap(cafe)` and `mapLinkFor(cafe)` in `web/src/lib/map/map.ts`,
// acceptance criteria 1, 2 and 3 (the "Show on map" link rule).
//
// Surface assumed (spec): `isOnMap(cafe)` is true when `match_exclude` is null
// and both `latitude` and `longitude` are finite numbers; `mapLinkFor(cafe)`
// returns `mapHref({ showAll: false, cafeId: cafe.id })` when `isOnMap`, else
// null. Both take any object with `id`, `match_exclude`, `latitude` and
// `longitude`, so the owner `Cafe` and the public cafe both fit. The module is
// read through a namespace import and a cast, so the type-check passes before
// the exports exist and the tests fail with "is not a function" until then.
//
// Real data (read-only selects on live `cafes`, 2026-12-18): 4,648 rows, 4,500
// eligible, 4,458 eligible with both coordinates; no row has only one
// coordinate, none has NaN, Infinity or a zero coordinate; 119 non-ASCII names
// (curly apostrophes, "CAFÉ"); 1,034 names with `&`, `'` or `"`; names 2 to 76
// characters; same-name pairs where one row has coordinates and the other not
// (two "BIRCH COFFEE" rows, one without). The NaN, Infinity and lone-coordinate
// cases below are therefore synthetic edges, not live rows.
//
// Writes: none (pure functions). "Same load twice" becomes: the same input
// gives the same output and the input is not changed; "half-written" does not
// apply.
import { describe, expect, it, vi } from "vitest";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { cafeRow } from "../../../tests/helpers/rows";
import type { Cafe } from "../data/types";
import * as mapModule from "./map";

// `toPublicDataset` is server only.
vi.mock("server-only", () => ({}));

type LinkCafe = Pick<Cafe, "id" | "match_exclude" | "latitude" | "longitude">;

const mod = mapModule as unknown as {
  isOnMap: (cafe: LinkCafe) => boolean;
  mapLinkFor: (cafe: LinkCafe) => string | null;
  mapPoints: typeof mapModule.mapPoints;
  mapHref: typeof mapModule.mapHref;
  parseMapQuery: typeof mapModule.parseMapQuery;
};

const mapLinkFor = (cafe: unknown): string | null =>
  mod.mapLinkFor(cafe as LinkCafe);
const isOnMap = (cafe: unknown): boolean => mod.isOnMap(cafe as LinkCafe);

const fixtureCafe = (id: number): Cafe => {
  const cafe = loadFixture().cafes.find((row) => row.id === id);
  if (!cafe) throw new Error(`fixture has no cafe ${id}`);
  return cafe;
};

const ON_MAP = { match_exclude: null, latitude: 40.7, longitude: -73.9 };

describe("exports", () => {
  it("map.ts exports isOnMap and mapLinkFor as functions", () => {
    expect(typeof mod.isOnMap).toBe("function");
    expect(typeof mod.mapLinkFor).toBe("function");
  });
});

describe("criterion 1: mapLinkFor on the fixture cafes the spec names", () => {
  it('returns exactly "/map?cafe=739" for Felix Roasting (eligible, not work-friendly)', () => {
    const felix = fixtureCafe(739);
    expect(felix.work_friendly).not.toBe(true);
    expect(mapLinkFor(felix)).toBe("/map?cafe=739");
  });

  it("the link has no show=all and round-trips through parseMapQuery", () => {
    const href = mapLinkFor(fixtureCafe(739));
    expect(href).not.toMatch(/show=/);
    const search = new URLSearchParams((href ?? "").split("?")[1] ?? "");
    expect(mod.parseMapQuery(Object.fromEntries(search))).toEqual({
      showAll: false,
      cafeId: 739,
    });
    expect(href).toBe(mod.mapHref({ showAll: false, cafeId: 739 }));
  });

  it.each([37, 45, 49, 268])(
    "returns null for match-excluded fixture cafe %i",
    (id) => {
      const cafe = fixtureCafe(id);
      expect(cafe.match_exclude).not.toBeNull();
      expect(mapLinkFor(cafe)).toBeNull();
      expect(isOnMap(cafe)).toBe(false);
    },
  );

  it("returns null for fixture cafe 163 (no coordinates)", () => {
    const cafe = fixtureCafe(163);
    expect(cafe.latitude).toBeNull();
    expect(mapLinkFor(cafe)).toBeNull();
    expect(isOnMap(cafe)).toBe(false);
  });

  it("a match-excluded cafe with good coordinates still gets no link, whatever the reason", () => {
    for (const reason of ["generic_name", "not_a_cafe", "something_new", ""]) {
      expect(
        mapLinkFor(cafeRow({ id: 5, ...ON_MAP, match_exclude: reason })),
      ).toBeNull();
    }
  });
});

describe("criterion 2: coordinates must both be finite numbers", () => {
  it("returns null when latitude is finite but longitude is null", () => {
    const cafe = cafeRow({ id: 9, ...ON_MAP, longitude: null });
    expect(mapLinkFor(cafe)).toBeNull();
    expect(isOnMap(cafe)).toBe(false);
  });

  it("returns null when longitude is finite but latitude is null", () => {
    expect(
      mapLinkFor(cafeRow({ id: 9, ...ON_MAP, latitude: null })),
    ).toBeNull();
  });

  it.each([
    ["latitude NaN", { latitude: Number.NaN }],
    ["latitude Infinity", { latitude: Number.POSITIVE_INFINITY }],
    ["latitude -Infinity", { latitude: Number.NEGATIVE_INFINITY }],
    ["longitude NaN", { longitude: Number.NaN }],
    ["longitude Infinity", { longitude: Number.POSITIVE_INFINITY }],
    ["both NaN", { latitude: Number.NaN, longitude: Number.NaN }],
  ])("returns null for %s", (_label, coords) => {
    const cafe = cafeRow({ id: 9, ...ON_MAP, ...coords });
    expect(mapLinkFor(cafe)).toBeNull();
    expect(isOnMap(cafe)).toBe(false);
  });

  it.each([
    ["numeric string", { latitude: "40.7" }],
    ["empty string", { longitude: "" }],
    ["undefined", { latitude: undefined }],
    ["boolean", { longitude: true }],
    ["array", { latitude: [40.7] }],
    ["object", { longitude: { value: -73.9 } }],
  ])("returns null for a wrong-typed coordinate (%s)", (_label, coords) => {
    expect(mapLinkFor({ id: 9, ...ON_MAP, ...coords })).toBeNull();
  });

  it("an undefined match_exclude is not the same as null (no link)", () => {
    expect(
      mapLinkFor({ id: 9, ...ON_MAP, match_exclude: undefined }),
    ).toBeNull();
  });

  it("zero, negative zero and the coordinate extremes are finite and get a link", () => {
    for (const coords of [
      { latitude: 0, longitude: 0 },
      { latitude: -0, longitude: -0 },
      { latitude: 90, longitude: -180 },
      { latitude: Number.MIN_VALUE, longitude: -Number.MAX_VALUE },
    ]) {
      expect(mapLinkFor(cafeRow({ id: 12, ...ON_MAP, ...coords }))).toBe(
        "/map?cafe=12",
      );
    }
  });

  it("work_friendly does not matter: true, false and null all get the same link", () => {
    for (const work_friendly of [true, false, null]) {
      expect(mapLinkFor(cafeRow({ id: 21, ...ON_MAP, work_friendly }))).toBe(
        "/map?cafe=21",
      );
    }
  });

  it("uses the row's own id, so same-name cafes get their own links (or none)", () => {
    const withCoords = cafeRow({ id: 161, name: "BIRCH COFFEE", ...ON_MAP });
    const without = cafeRow({
      id: 163,
      name: "BIRCH COFFEE",
      latitude: null,
      longitude: null,
    });
    expect(mapLinkFor(withCoords)).toBe("/map?cafe=161");
    expect(mapLinkFor(without)).toBeNull();
  });

  it("takes a minimal structural row (only id, match_exclude, latitude, longitude)", () => {
    expect(mapLinkFor({ id: 4500, ...ON_MAP })).toBe("/map?cafe=4500");
  });

  it("is pure: frozen input is not changed and the same input gives the same answer", () => {
    const cafe = deepFreeze(cafeRow({ id: 33, ...ON_MAP }));
    const before = JSON.stringify(cafe);
    expect(mapLinkFor(cafe)).toBe(mapLinkFor(cafe));
    expect(isOnMap(cafe)).toBe(isOnMap(cafe));
    expect(JSON.stringify(cafe)).toBe(before);
  });
});

describe("criterion 3: the link rule and the map agree", () => {
  it("on every fixture cafe, a link exists exactly when the show-all map has its point (38 true, 5 false)", async () => {
    const { toPublicDataset } = await import("../public/data");
    const fixture = loadFixture();
    const pointIds = new Set(
      mod
        .mapPoints(toPublicDataset(fixture), { showAll: true })
        .points.map((p) => p.id),
    );
    let linked = 0;
    for (const cafe of fixture.cafes) {
      const href = mapLinkFor(cafe);
      expect(href !== null, `cafe ${cafe.id}`).toBe(pointIds.has(cafe.id));
      expect(isOnMap(cafe), `cafe ${cafe.id}`).toBe(pointIds.has(cafe.id));
      if (href !== null) {
        linked++;
        expect(href).toBe(`/map?cafe=${cafe.id}`);
      }
    }
    expect(fixture.cafes).toHaveLength(43);
    expect(linked).toBe(38);
    expect(fixture.cafes.length - linked).toBe(5);
  });

  it("the same holds for the public cafe rows (the other type the helper takes)", async () => {
    const { toPublicDataset } = await import("../public/data");
    const data = toPublicDataset(loadFixture());
    const pointIds = new Set(
      mod.mapPoints(data, { showAll: true }).points.map((p) => p.id),
    );
    for (const cafe of data.cafes) {
      expect(mapLinkFor(cafe) !== null, `cafe ${cafe.id}`).toBe(
        pointIds.has(cafe.id),
      );
    }
  });

  it("sweep: over a grid of every awkward combination, no link points at a cafe the map does not show, and no mapped cafe lacks one", () => {
    const excludes = [null, "generic_name", "not_a_cafe"];
    const coords: Array<number | null> = [
      40.7,
      -73.9,
      0,
      -0,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    const workFriendly = [true, false, null];
    const cafes: Cafe[] = [];
    let id = 1;
    for (const match_exclude of excludes)
      for (const latitude of coords)
        for (const longitude of coords)
          for (const work_friendly of workFriendly)
            cafes.push(
              cafeRow({
                id: id++,
                name: `GRID ${id}`,
                match_exclude,
                match_exclude_reason: match_exclude,
                latitude,
                longitude,
                work_friendly,
              }),
            );
    // `mapPoints` reads only cafes; it is given the public shape directly
    // (the public cafe is a column subset of the owner cafe).
    const data = {
      cafes,
      mentions: [],
      documents: [],
      creators: [],
    } as unknown as Parameters<typeof mod.mapPoints>[0];
    const pointIds = new Set(
      mod.mapPoints(data, { showAll: true }).points.map((p) => p.id),
    );
    const wrongLinks: number[] = [];
    const missingLinks: number[] = [];
    for (const cafe of cafes) {
      const linked = mapLinkFor(cafe) !== null;
      if (linked && !pointIds.has(cafe.id)) wrongLinks.push(cafe.id);
      if (!linked && pointIds.has(cafe.id)) missingLinks.push(cafe.id);
    }
    expect(wrongLinks).toEqual([]);
    expect(missingLinks).toEqual([]);
    // 4 finite values each way, eligible only, 3 work-friendly states.
    expect(pointIds.size).toBe(4 * 4 * 3);
  });

  it("mapPoints counts still match the fixture facts (the shared predicate changes nothing)", async () => {
    const { toPublicDataset } = await import("../public/data");
    const { counts } = mod.mapPoints(toPublicDataset(loadFixture()), {
      showAll: true,
    });
    expect(counts.eligible).toBe(39);
    expect(counts.mapped).toBe(38);
    expect(counts.missingCoordinates).toBe(1);
  });
});
