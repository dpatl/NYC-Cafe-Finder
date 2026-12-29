// @vitest-environment node
//
// Task 334: `neighborhoodOf(cafe, preferred = [])` of places.ts, acceptance
// criteria 5 and 6. That places.ts has only type imports is pinned in
// places.test.ts.
//
// Left open on purpose, because the spec does not decide it:
// - which one is given when several preferred neighborhoods hold the cafe;
// - a borough among the preferred places (the spec names neighborhoods only).
// Not tested: a tie by distance. No two centres of the list are the same, and
// an exact tie elsewhere depends on how the distance is rounded.
//
// Real data: the committed fixture, and the 251 awkward live rows in
// tests/helpers/places.ts with the neighborhoods the pipeline puts them in.
import { beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_CAFES } from "../../../tests/helpers/places";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { NEIGHBORHOODS, type CafeLocation, type Neighborhood } from "./places";

type NeighborhoodOf = (
  cafe: CafeLocation,
  preferred?: readonly Neighborhood[],
) => Neighborhood | null;

let neighborhoodOf: NeighborhoodOf;

beforeAll(async () => {
  const places = (await import("./places")) as unknown as {
    neighborhoodOf?: NeighborhoodOf;
  };
  neighborhoodOf =
    places.neighborhoodOf ??
    (() => {
      throw new Error(
        "Expected web/src/lib/search/places.ts to export neighborhoodOf",
      );
    });
});

const cafes = deepFreeze(loadFixture()).cafes;

function cafe(id: number): CafeLocation {
  const found = cafes.find((row) => row.id === id);
  if (!found) throw new Error(`No cafe ${id} in the fixture`);
  return found;
}

function hood(name: string): Neighborhood {
  const found = NEIGHBORHOODS.find((place) => place.name === name);
  if (!found) throw new Error(`No neighborhood ${name}`);
  return found;
}

/** Metres on a flat map, close enough at the size of a neighborhood. */
function metres(from: CafeLocation, to: Neighborhood): number {
  const metresPerDegree = (6_371_000 * Math.PI) / 180;
  const y = (to.latitude - from.latitude!) * metresPerDegree;
  const x =
    (to.longitude - from.longitude!) *
    metresPerDegree *
    Math.cos((from.latitude! * Math.PI) / 180);
  return Math.hypot(x, y);
}

const byDistance = (from: CafeLocation, names: string[]): Neighborhood[] =>
  names.map(hood).sort((a, b) => metres(from, a) - metres(from, b));

describe("criterion 5: the neighborhood of a cafe", () => {
  it.each([
    [611, "Williamsburg"],
    [20, "East Village"],
    [1049, "NoHo"],
    [1201, "Yorkville"],
  ])("cafe %i is in %s", (id, name) => {
    const found = neighborhoodOf(cafe(id));
    expect(found).toEqual(hood(name));
    expect(neighborhoodOf(cafe(id), [])).toEqual(found);
  });

  it("1201 is in the Upper East Side when that is preferred", () => {
    const preferred = [hood("Upper East Side")];
    expect(neighborhoodOf(cafe(1201), preferred)?.name).toBe("Upper East Side");
  });

  it.each([
    ["1599, which no circle holds", 1599],
    ["163, with no borough or coordinates", 163],
  ])("null for %s", (_label, id) => {
    expect(neighborhoodOf(cafe(id))).toBeNull();
    expect(neighborhoodOf(cafe(id), NEIGHBORHOODS)).toBeNull();
  });

  const { borough, latitude, longitude } = hood("Williamsburg");

  it.each<[string, CafeLocation]>([
    ["no borough", { borough: null, latitude, longitude }],
    ["another borough", { borough: "Queens", latitude, longitude }],
    ["an empty borough", { borough: "", latitude, longitude }],
    ["no latitude", { borough, latitude: null, longitude }],
    ["no longitude", { borough, latitude, longitude: null }],
    ["a NaN latitude", { borough, latitude: NaN, longitude }],
    ["a NaN longitude", { borough, latitude, longitude: NaN }],
    ["an infinite latitude", { borough, latitude: Infinity, longitude }],
    ["an infinite longitude", { borough, latitude, longitude: -Infinity }],
    ["0, 0", { borough, latitude: 0, longitude: 0 }],
    [
      "latitude and longitude swapped",
      { borough, latitude: longitude, longitude: latitude },
    ],
  ])("null for %s, preferred or not", (_label, location) => {
    expect(neighborhoodOf(location)).toBeNull();
    expect(neighborhoodOf(location, [hood("Williamsburg")])).toBeNull();
  });

  it("sweep: the centre of each neighborhood is in that one", () => {
    const wrong = NEIGHBORHOODS.filter(
      (place) => neighborhoodOf(place)?.name !== place.name,
    );
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });

  it("sweep: 251 real cafes are in the nearest centre of those that hold them", () => {
    const wrong: string[] = [];
    let several = 0;
    for (const row of SAMPLE_CAFES) {
      if (row.inside.length > 1) several += 1;
      const expected = byDistance(row, row.inside)[0]?.name ?? null;
      const given = neighborhoodOf(row)?.name ?? null;
      if (given !== expected) {
        wrong.push(`${row.id}: got ${given}, expected ${expected}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(several, "cafes in more than one").toBeGreaterThan(20);
  });

  it("metres decide, not degrees and not the share of the radius", () => {
    // The spots of the sample where each other way of measuring is wrong.
    const other = (
      row: CafeLocation,
      inside: string[],
      size: (place: Neighborhood) => number,
    ) => inside.map(hood).sort((a, b) => size(a) - size(b))[0]!.name;
    const spots = NEIGHBORHOODS.flatMap((place) =>
      [-0.004, -0.002, 0, 0.002, 0.004].flatMap((north) =>
        [-0.005, -0.0025, 0, 0.0025, 0.005].map((east) => ({
          borough: place.borough,
          latitude: place.latitude + north,
          longitude: place.longitude + east,
        })),
      ),
    );
    const seen = { degrees: 0, share: 0 };
    const wrong: string[] = [];
    for (const spot of spots) {
      const inside = NEIGHBORHOODS.filter(
        (place) =>
          place.borough === spot.borough &&
          metres(spot, place) < place.radiusMeters - 1,
      ).map(({ name }) => name);
      const [first, second] = byDistance(spot, inside);
      // Too close to call, or alone.
      if (!first || !second) continue;
      if (metres(spot, second) - metres(spot, first) < 1) continue;
      const degrees = other(spot, inside, (place) =>
        Math.hypot(
          place.latitude - spot.latitude,
          place.longitude - spot.longitude,
        ),
      );
      const share = other(
        spot,
        inside,
        (place) => metres(spot, place) / place.radiusMeters,
      );
      if (degrees !== first.name) seen.degrees += 1;
      if (share !== first.name) seen.share += 1;
      if (neighborhoodOf(spot)?.name !== first.name) {
        wrong.push(`${JSON.stringify(spot)}: expected ${first.name}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(seen.degrees).toBeGreaterThan(0);
    expect(seen.share).toBeGreaterThan(0);
  });
});

describe("criterion 6: preferred neighborhoods", () => {
  it.each([
    [["Williamsburg"]],
    [["Astoria", "SoHo"]],
    // The same borough, and near it.
    [["East Harlem"]],
  ])("1201 stays in Yorkville when %j is preferred", (names) => {
    expect(neighborhoodOf(cafe(1201), names.map(hood))?.name).toBe("Yorkville");
  });

  it("one that holds the cafe wins, also after one that does not", () => {
    const preferred = [hood("Astoria"), hood("Upper East Side")];
    expect(neighborhoodOf(cafe(1201), preferred)?.name).toBe("Upper East Side");
  });

  it("sweep: each neighborhood of a real cafe is given when preferred, any other ignored", () => {
    const wrong: string[] = [];
    for (const row of SAMPLE_CAFES) {
      const usual = neighborhoodOf(row)?.name ?? null;
      for (const place of NEIGHBORHOODS) {
        const given = neighborhoodOf(row, [place])?.name ?? null;
        const expected = row.inside.includes(place.name) ? place.name : usual;
        if (given !== expected)
          wrong.push(`${row.id}, ${place.name}: ${given}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("does not change what it is given", () => {
    const preferred = deepFreeze([hood("SoHo"), hood("Upper East Side")]);
    const before = JSON.stringify(NEIGHBORHOODS);
    neighborhoodOf(cafe(1201), preferred);
    neighborhoodOf(cafe(1201));
    expect(JSON.stringify(NEIGHBORHOODS)).toBe(before);
  });
});
