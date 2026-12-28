// @vitest-environment jsdom
//
// Task 309, criterion 6: the one-cafe map's loading placeholder and loaded box
// take the same height, so the page does not jump. In a file of its own, and
// with the loading test first: the lazy import resolves once per file, after
// which there is no loading state to see.
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  heightClasses,
  loadMiniMap,
  onPage,
  phoneHeight,
  readyMap,
} from "./helpers/cafe-mini-map";
import { fake } from "./helpers/fake-maplibre";

vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next/dynamic", async () =>
  (await import("./helpers/cafe-mini-map")).appRouterDynamic(),
);

const CAFE = { name: "N25", latitude: 40.7588, longitude: -73.8301 };

beforeEach(() => fake.reset());
afterEach(() => cleanup());

describe("criterion 6: loading and loaded take the same height", () => {
  it("has the same height classes before and after the map arrives", async () => {
    const MiniMap = await loadMiniMap();
    const { container } = render(onPage(MiniMap, CAFE));
    expect(fake.maps, "still loading").toHaveLength(0);
    const loading = heightClasses(container.innerHTML);
    await readyMap();
    const loaded = heightClasses(container.innerHTML);
    expect(loading.length, "a height of its own").toBeGreaterThan(0);
    expect(loaded).toEqual(loading);
  });

  it("is about 240px on a phone, without the min-h-80 of /map", async () => {
    const MiniMap = await loadMiniMap();
    const { container } = render(onPage(MiniMap, CAFE));
    await readyMap();
    const classes = heightClasses(container.innerHTML);
    expect(classes).not.toContain("min-h-80");
    const height = phoneHeight(classes);
    expect(height, `a phone height in ${classes.join(" ")}`).not.toBeNull();
    expect(height!).toBeGreaterThanOrEqual(200);
    expect(height!).toBeLessThanOrEqual(280);
  });
});
