// @vitest-environment node
//
// Task 464, acceptance criterion 5: one shared distance helper (written for the
// set-aside task 329).
//
// Surface assumed (spec): `web/src/lib/geo.ts` exports
// `distanceMeters(from, to)`, both `{ latitude, longitude }`. It is loaded by
// path so the type-check passes before the file exists.
//
// That the search still behaves the same is covered by the existing tests in
// `web/src/lib/search/`, which must pass unchanged.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { readWeb, webPath } from "../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../tests/helpers/rows";

const GEO_MODULE = "src/lib/geo.ts";
const EARTH_RADIUS_M = 6_371_000;

interface Point {
  latitude: number;
  longitude: number;
}
type DistanceMeters = (from: Point, to: Point) => number;

let distanceMeters: DistanceMeters;

beforeAll(async () => {
  const file = webPath(GEO_MODULE);
  const loaded: Record<string, unknown> = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Record<string, unknown>)
    : {};
  distanceMeters = (...args) => {
    if (typeof loaded.distanceMeters !== "function") {
      throw new Error(`Expected web/${GEO_MODULE} to export distanceMeters`);
    }
    return (loaded.distanceMeters as DistanceMeters)(...args);
  };
});

const at = (latitude: number, longitude: number): Point => ({
  latitude,
  longitude,
});

/** The same great circle by another formula: the angle between two vectors. */
function byVectors(from: Point, to: Point): number {
  const vector = ({ latitude, longitude }: Point) => {
    const lat = (latitude * Math.PI) / 180;
    const lon = (longitude * Math.PI) / 180;
    return [
      Math.cos(lat) * Math.cos(lon),
      Math.cos(lat) * Math.sin(lon),
      Math.sin(lat),
    ] as const;
  };
  const [a, b, c] = vector(from);
  const [x, y, z] = vector(to);
  const cross = Math.hypot(b * z - c * y, c * x - a * z, a * y - b * x);
  return EARTH_RADIUS_M * Math.atan2(cross, a * x + b * y + c * z);
}

const realPoints = (): Point[] =>
  loadFixture().cafes.flatMap(({ latitude, longitude }) =>
    latitude === null || longitude === null ? [] : [at(latitude, longitude)],
  );

/** Code without comments, so a comment about the formula is allowed. */
const codeOf = (file: string): string =>
  readWeb(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("criterion 5: distanceMeters", () => {
  it("is exactly 0 for equal points", () => {
    for (const point of [at(0, 0), at(-33.9, 151.2), ...realPoints()])
      expect(distanceMeters(point, { ...point })).toBe(0);
  });

  it("uses the 6,371,000 m radius: one degree north is 111,194.93 m", () => {
    const oneDegree = (EARTH_RADIUS_M * Math.PI) / 180;
    expect(oneDegree).toBeCloseTo(111_194.93, 2);
    expect(distanceMeters(at(40, -74), at(41, -74))).toBeCloseTo(oneDegree, 4);
  });

  it("a degree of longitude is shorter in New York than at the equator", () => {
    const equator = distanceMeters(at(0, -74), at(0, -73));
    const newYork = distanceMeters(at(40.7, -74), at(40.7, -73));
    expect(equator).toBeCloseTo(111_194.93, 2);
    expect(newYork / equator).toBeCloseTo(Math.cos((40.7 * Math.PI) / 180), 4);
  });

  it("takes the short way over the 180 degree line", () => {
    expect(distanceMeters(at(0, 179.5), at(0, -179.5))).toBeCloseTo(
      111_194.93,
      2,
    );
  });

  it("sweep: every pair of fixture cafes, both directions, against a second formula", () => {
    const points = realPoints();
    expect(points).toHaveLength(46);
    for (const from of points) {
      for (const to of points) {
        const distance = distanceMeters(from, to);
        expect(Math.abs(distance - byVectors(from, to))).toBeLessThan(0.001);
        expect(distanceMeters(to, from)).toBeCloseTo(distance, 6);
      }
    }
  });

  it("a deep-frozen input works", () => {
    const [from, to] = deepFreeze([at(40.7, -74), at(40.71, -74)]);
    expect(distanceMeters(from!, to!)).toBeCloseTo(1111.95, 1);
  });

  it.each([
    [at(NaN, -74)],
    [at(40.7, NaN)],
    [at(Infinity, -74)],
    [at(40.7, -Infinity)],
  ])("a point that is not finite is never near: %j", (bad) => {
    // The search relies on this: such a cafe must not be inside any radius.
    expect(distanceMeters(bad, at(40.7, -74)) <= 1_000).toBe(false);
    expect(distanceMeters(at(40.7, -74), bad) <= 1_000).toBe(false);
  });
});

describe("criterion 5: one formula only", () => {
  it("places.ts takes distanceMeters from geo and has no formula of its own", () => {
    const code = codeOf("src/lib/search/places.ts");
    expect(code).toMatch(
      /import\s*\{[^}]*\bdistanceMeters\b[^}]*\}\s*from\s*["'](?:\.\.\/geo|@\/lib\/geo)["']/,
    );
    expect(code).not.toMatch(/Math\.(?:a?sin|a?cos|a?tan2?|sqrt|hypot|PI)\b/);
    expect(code).not.toMatch(/6_?371/);
  });

  it("geo.ts is client safe: no server-only, React or component import", () => {
    expect(codeOf(GEO_MODULE)).not.toMatch(
      /server-only|["']react["']|components\/|node:/,
    );
  });
});
