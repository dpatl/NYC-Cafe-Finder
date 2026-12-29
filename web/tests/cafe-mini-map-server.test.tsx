// @vitest-environment node
//
// Task 309: the one-cafe map as the server renders it, which is all a visitor
// without scripts gets, and the source rules of criterion 7. Here there is no
// `window`, and importing MapLibre fails the test: it needs a browser.
//
// The rest of criterion 7 is checked elsewhere: client files that reach
// server-only code in `src/lib/data/server-only.test.ts`, the pinned map
// package in `public-map-package.test.ts`, colours in `design-tokens.test.ts`.
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  heightClassesIn,
  loadMiniMap,
  onPage,
  phoneHeight,
} from "./helpers/cafe-mini-map";
import { readWeb } from "./helpers/repo";

const loaded = vi.hoisted(() => ({ maplibre: 0 }));
vi.mock("maplibre-gl", () => {
  loaded.maplibre += 1;
  throw new Error("maplibre-gl was loaded on the server");
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next/dynamic", async () =>
  (await import("./helpers/cafe-mini-map")).appRouterDynamic(),
);

const SOURCE = ["src", "components", "cafe", "cafe-mini-map.tsx"] as const;

describe("criterion 6, without scripts: the page is whole", () => {
  it("sends the placeholder at its height, and never loads MapLibre", async () => {
    const MiniMap = await loadMiniMap();
    const html = renderToString(
      onPage(MiniMap, { name: "N25", latitude: 40.7588, longitude: -73.8301 }),
    );
    expect(html).toContain("Before the map");
    expect(html).toContain("After the map");
    const classes = heightClassesIn(
      [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1]!),
    );
    const height = phoneHeight(classes);
    expect(height, `a height in ${html}`).not.toBeNull();
    expect(height!).toBeGreaterThanOrEqual(200);
    expect(height!).toBeLessThanOrEqual(280);
    expect(html).not.toMatch(/on the map/i);
    expect(loaded.maplibre).toBe(0);
  });
});

describe("criterion 7: the component's source", () => {
  it('starts with "use client"', () => {
    const first = readWeb(...SOURCE)
      .split(/\r?\n/)
      .find((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(first?.trim()).toMatch(/^["']use client["'];?$/);
  });

  it("asks for no location and names no key or paid map host", () => {
    for (const file of [SOURCE, ["src", "components", "map", "public-map.tsx"]])
      expect(readWeb(...file), file.join("/")).not.toMatch(
        /geolocat|access_?token|api_?key|[?&]key=|mapbox\.com|maptiler\.com|googleapis\.com|process\.env/i,
      );
  });
});
