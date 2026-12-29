// Helpers for the one-cafe map tests (task 309). Test only.
import { act, waitFor } from "@testing-library/react";
import { createElement, type ComponentType, type ReactElement } from "react";
import { expect } from "vitest";
import { fake, loadMap, type FakeMap } from "./fake-maplibre";
import { webPath } from "./repo";

export interface MiniMapProps {
  name: string;
  latitude: number;
  longitude: number;
}

export const MINI_MAP_FILE = webPath(
  "src",
  "components",
  "cafe",
  "cafe-mini-map.tsx",
);

/**
 * `CafeMiniMap`, imported by file path so the type-check passes before the
 * component exists.
 */
export async function loadMiniMap(): Promise<ComponentType<MiniMapProps>> {
  const mod = (await import(/* @vite-ignore */ MINI_MAP_FILE)) as {
    CafeMiniMap?: unknown;
  };
  if (typeof mod.CafeMiniMap !== "function") {
    throw new Error(
      "Expected web/src/components/cafe/cafe-mini-map.tsx to export CafeMiniMap",
    );
  }
  return mod.CafeMiniMap as ComponentType<MiniMapProps>;
}

/**
 * What `vi.mock("next/dynamic", ...)` returns: the version the App Router
 * build uses (React.lazy in Suspense). Outside a Next build, `next/dynamic`
 * resolves to the old Pages Router one, which hides loading errors.
 */
export async function appRouterDynamic(): Promise<{ default: unknown }> {
  // Not a public entry point, so it is typed by hand.
  const file = webPath("node_modules/next/dist/shared/lib/app-dynamic.js");
  const mod = (await import(/* @vite-ignore */ file)) as {
    default: { default?: unknown };
  };
  return { default: mod.default.default ?? mod.default };
}

/** The component between two pieces of page that must survive any failure. */
export function onPage(
  MiniMap: ComponentType<MiniMapProps>,
  props: MiniMapProps,
): ReactElement {
  return createElement(
    "main",
    null,
    createElement("h1", null, "Before the map"),
    createElement(MiniMap, props),
    createElement("p", null, "After the map"),
  );
}

export function expectPageIntact(): void {
  const text = document.body.textContent ?? "";
  expect(text).toContain("Before the map");
  expect(text).toContain("After the map");
}

/** Maps created and not removed. */
export function liveMaps(): FakeMap[] {
  return fake.maps.filter((map) => !map.removed);
}

/** The one live map, once the lazy component has made it and it has loaded. */
export async function readyMap(): Promise<FakeMap> {
  await waitFor(() => expect(liveMaps()).toHaveLength(1));
  const map = liveMaps()[0]!;
  await loadMap(map);
  return map;
}

/** Lets pending lazy imports and effects finish, whatever their outcome. */
export async function settle(ms = 50): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

// Heights --------------------------------------------------------------------

/** Heights that only follow a parent, so they do not hold space themselves. */
const RELATIVE =
  /^(?:h|min-h|max-h)-(?:full|0|auto|fit|min|max|none|\[\d+%\])$/;

/** Every class in `html` that sets a height of its own, sorted, no repeats. */
export function heightClasses(html: string): string[] {
  const root = document.createElement("div");
  root.innerHTML = html;
  return heightClassesIn(
    [...root.querySelectorAll("[class]")].map(
      (el) => el.getAttribute("class") ?? "",
    ),
  );
}

export function heightClassesIn(classLists: readonly string[]): string[] {
  const found = classLists
    .flatMap((list) => list.split(/\s+/))
    .filter((name) => {
      const own = name.slice(name.lastIndexOf(":") + 1);
      return /^(?:h|min-h|max-h|size|aspect)-/.test(own) && !RELATIVE.test(own);
    });
  return [...new Set(found)].sort();
}

/** The phone height in px of `h-60`, `h-[240px]`, `min-h-[15rem]`..., or null. */
export function phoneHeight(classes: readonly string[]): number | null {
  for (const name of classes) {
    const match =
      /^(?:min-)?h-(?:(\d+(?:\.\d+)?)|\[(\d+(?:\.\d+)?)(px|rem)\])$/.exec(name);
    if (match === null) continue;
    // `--spacing` is 0.25rem in globals.css.
    if (match[1] !== undefined) return Number(match[1]) * 4;
    return Number(match[2]) * (match[3] === "rem" ? 16 : 1);
  }
  return null;
}
