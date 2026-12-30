// @vitest-environment node
//
// Task 453, criterion 1: which cafes are in a box of the map.
//
// Surface pinned here: `web/src/lib/home/in-view.ts` exports
// `cafesInView(cafes, box)`, with `box` the `{ west, south, east, north }` that
// the map's `onView` gives. It returns the cafes in the box, in the order given;
// a cafe exactly on the edge is in, as in `inOpeningArea`.
//
// Imported by path so the type-check passes before the file exists.
//
// Real data (read-only selects on `cafes`, 2026-12-30): of 4,500 eligible cafes
// 42 have no coordinates, none has only one, and 60 places are shared by up to
// four cafes. One of those places is below. Writes: none, the module is pure.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  EDGE_CAFES,
  ORDINARY_CAFES,
} from "../../../tests/helpers/cafe-map-sample";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze } from "../../../tests/helpers/rows";

const MODULE = "src/lib/home/in-view.ts";

interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}
interface Place {
  id: number;
  latitude: number | null;
  longitude: number | null;
}

let cafesInView: <T extends Place>(cafes: readonly T[], box: Box) => T[];

beforeAll(async () => {
  const file = webPath(MODULE);
  if (!existsSync(file)) throw new Error(`Expected web/${MODULE} to exist`);
  const found = (await import(/* @vite-ignore */ file)) as Record<
    string,
    unknown
  >;
  if (typeof found.cafesInView !== "function") {
    throw new Error(`${MODULE} exports no cafesInView`);
  }
  cafesInView = found.cafesInView as typeof cafesInView;
});

const BOX: Box = { west: -74, south: 40.7, east: -73.9, north: 40.8 };
const at = (
  id: number,
  longitude: number | null,
  latitude: number | null,
): Place => ({ id, latitude, longitude });
const ids = (cafes: readonly Place[], box = BOX) =>
  cafesInView(deepFreeze([...cafes]), box).map(({ id }) => id);

describe("criterion 1: cafesInView", () => {
  it("keeps what is inside, and drops what is out on each side", () => {
    expect(
      ids([
        at(1, -73.95, 40.75),
        at(2, -74.01, 40.75),
        at(3, -73.89, 40.75),
        at(4, -73.95, 40.69),
        at(5, -73.95, 40.81),
        at(6, 40.75, -73.95), // swapped
      ]),
    ).toEqual([1]);
  });

  it("a cafe on an edge or a corner is in, one a hair outside is not", () => {
    const hair = 1e-9;
    const { west, south, east, north } = BOX;
    expect(
      ids([
        at(1, west, 40.75),
        at(2, east, 40.75),
        at(3, -73.95, south),
        at(4, -73.95, north),
        at(5, west, south),
        at(6, east, north),
        at(7, west - hair, 40.75),
        at(8, east + hair, 40.75),
        at(9, -73.95, south - hair),
        at(10, -73.95, north + hair),
      ]),
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("a cafe without coordinates is never in view", () => {
    const world = { west: -180, south: -90, east: 180, north: 90 };
    expect(
      ids(
        [
          at(1, null, null),
          at(2, -73.95, null),
          at(3, null, 40.75),
          at(4, NaN, 40.75),
          at(5, -73.95, 40.75),
          // Zero is a place, not a missing one.
          at(6, 0, 0),
        ],
        world,
      ),
    ).toEqual([5, 6]);
  });

  it("keeps the order given, and every one of four cafes at one place", () => {
    const shared = [2201, 788, 1531, 809].map((id) =>
      at(id, -74.169052592685, 40.582297419955),
    );
    const box = { west: -74.2, south: 40.5, east: -74.1, north: 40.6 };
    expect(
      ids([at(9, -73.95, 40.75), ...shared, at(3, -74.15, 40.55)], box),
    ).toEqual([2201, 788, 1531, 809, 3]);
  });

  it("no cafes, and a box with none in it", () => {
    expect(ids([])).toEqual([]);
    const sea = { west: -70, south: 39, east: -69, north: 40 };
    expect(ids([at(1, -73.95, 40.75)], sea)).toEqual([]);
  });

  it("gives back whole cafes and the same answer twice, input unchanged", () => {
    const cafes = deepFreeze([{ ...at(1, -73.95, 40.75), name: "N25" }]);
    const once = cafesInView(cafes, deepFreeze({ ...BOX }));
    expect(once).toEqual(cafes);
    expect(once).not.toBe(cafes);
    expect(cafesInView(cafes, BOX)).toEqual(once);
  });

  it("sweep: tiles over the real sample hold each cafe exactly once", () => {
    const cafes = [...EDGE_CAFES, ...ORDINARY_CAFES].map(([, lat, lng], i) =>
      at(i + 1, lng, lat),
    );
    const found: number[] = [];
    // Odd edges, so that no cafe lies on one.
    for (let west = -74.3000001; west < -73.6; west += 0.05) {
      for (let south = 40.4500001; south < 40.95; south += 0.05) {
        const tile = { west, south, east: west + 0.05, north: south + 0.05 };
        found.push(...ids(cafes, tile));
      }
    }
    expect(found.sort((a, b) => a - b)).toEqual(cafes.map(({ id }) => id));
  });

  it("4,500 cafes in under 20 ms", () => {
    const cafes = deepFreeze(
      Array.from({ length: 4500 }, (_, i) =>
        i % 107 === 0
          ? at(i, null, null)
          : at(i, -74.25 + (i % 90) * 0.006, 40.5 + Math.floor(i / 90) * 0.008),
      ),
    );
    // The best of five: another process may hold up one of them.
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now();
      cafesInView(cafes, BOX);
      return performance.now() - start;
    });
    expect(cafesInView(cafes, BOX).length).toBeGreaterThan(50);
    expect(Math.min(...times)).toBeLessThan(20);
  });
});
