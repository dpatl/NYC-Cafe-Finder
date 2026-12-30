// @vitest-environment node
//
// Task 173, criterion 7 (the parts a test can see) and the spec's source
// rules for `web/src/components/map/public-map.tsx`: the map library is pinned
// to an exact version in package.json and the lockfile, the component is a
// client component, takes its colours from CSS variables (no literal colour,
// `tests/design-tokens.test.ts` sweeps it too), and nothing adds a paid or
// keyed map service. Lint, typecheck and the full `npm --prefix web test`
// run are checked by running them, not here.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findHardCodedColours } from "./helpers/colour-scan";
import { readWeb, webPath } from "./helpers/repo";

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface Lockfile {
  packages?: Record<string, { version?: string } | undefined>;
}

const pkg = (): PackageJson =>
  JSON.parse(readWeb("package.json")) as PackageJson;
const lock = (): Lockfile =>
  JSON.parse(readWeb("package-lock.json")) as Lockfile;

const COMPONENT = ["src", "components", "map", "public-map.tsx"] as const;

/** The owner's choice (2026-12-17); npm latest on that day. */
const PINNED = "6.22.0";

describe("criterion 7: the map library is pinned to an exact version", () => {
  it(`package.json depends on maplibre-gl at exactly ${PINNED}`, () => {
    const version = pkg().dependencies?.["maplibre-gl"];
    expect(version, "maplibre-gl missing from dependencies").toBeDefined();
    expect(version).toMatch(/^\d+\.\d+\.\d+$/); // no ^, ~, range or tag
    expect(version).toBe(PINNED);
  });

  it("is a runtime dependency, not a devDependency", () => {
    expect(pkg().devDependencies?.["maplibre-gl"]).toBeUndefined();
  });

  it("the lockfile records the same version for the root and the installed package", () => {
    const packages = lock().packages ?? {};
    const root = packages[""] as { dependencies?: Record<string, string> };
    expect(root?.dependencies?.["maplibre-gl"]).toBe(PINNED);
    expect(packages["node_modules/maplibre-gl"]?.version).toBe(PINNED);
  });

  it("adds no keyed or paid map library", () => {
    const deps = { ...pkg().dependencies, ...pkg().devDependencies };
    for (const name of [
      "mapbox-gl",
      "@mapbox/mapbox-gl-js",
      "@react-google-maps/api",
      "@googlemaps/js-api-loader",
      "@arcgis/core",
      "@here/maps-api-for-javascript",
    ]) {
      expect(deps[name], name).toBeUndefined();
    }
  });
});

describe("spec: public-map.tsx is a client component with token colours", () => {
  it("exists at web/src/components/map/public-map.tsx", () => {
    expect(existsSync(webPath(...COMPONENT))).toBe(true);
  });

  it('starts with "use client"', () => {
    const first = readWeb(...COMPONENT)
      .split(/\r?\n/)
      .find((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(first?.trim()).toMatch(/^["']use client["'];?$/);
  });

  it("has no hard-coded colour (hex, rgb()/oklch() literal or palette class)", () => {
    expect(findHardCodedColours(readWeb(...COMPONENT))).toEqual([]);
  });

  it("reads its colours from CSS custom properties", () => {
    const source = readWeb(...COMPONENT);
    expect(source).toMatch(/getPropertyValue\(|var\(--/);
    expect(source).toMatch(/["'`]--[a-z][\w-]*["'`]/);
  });

  // Which style is used when is in `public-map-theme.test.tsx` (task 411).
  it("names the OpenFreeMap styles and no key, token or paid host", () => {
    const source = readWeb(...COMPONENT);
    expect(source).toContain("https://tiles.openfreemap.org/styles/");
    expect(source).not.toMatch(/access_?token|api_?key|[?&]key=|token=/i);
    expect(source).not.toMatch(/mapbox\.com|maptiler\.com|googleapis\.com/i);
    expect(source).not.toMatch(/process\.env/);
  });

  it("task 411, criterion 6: does not read `--accent`", () => {
    expect(readWeb(...COMPONENT)).not.toMatch(/--accent\b/);
  });

  it("task 411: DESIGN.md names the light and the dark map style", () => {
    const design = readWeb("DESIGN.md");
    expect(design).toMatch(/OpenFreeMap/);
    expect(design).toMatch(/`liberty`/);
    expect(design).toMatch(/`dark`/);
  });

  it("does not import server-only code (it runs in the browser)", () => {
    const source = readWeb(...COMPONENT);
    expect(source).not.toMatch(/["']server-only["']/);
    expect(source).not.toMatch(/supabase/i);
  });
});
