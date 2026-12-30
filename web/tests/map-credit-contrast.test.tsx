// @vitest-environment jsdom
//
// Task 409, criterion 10 (review round 1): the map credit can be read in light
// and in dark, on every map. MapLibre's own CSS gives the credit a half-white
// background and dark links but no text colour, so in dark its plain words
// came out near-white on near-white. Classes are not pinned: the credit is
// built as MapLibre builds it, then MapLibre's stylesheet and the app's
// compiled CSS are applied to it as a browser does.
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import postcss, { type AtRule, type Node, type Rule } from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicMap, type PublicMapGeoJson } from "@/components/map/public-map";
import { contrastRatio } from "./helpers/contrast";
import {
  compileCss,
  resolveVars,
  rootVariables,
  THEMES,
} from "./helpers/design-css";
import { fake, loadMap, theMap } from "./helpers/fake-maplibre";
import { readWeb } from "./helpers/repo";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const GEOJSON: PublicMapGeoJson = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-73.9857, 40.7484] },
      properties: { id: 739, name: "Cafe", workFriendly: false },
    },
  ],
};

/** OpenFreeMap's own credit, after ours, as MapLibre joins them. */
const CREDIT =
  '<a href="https://openfreemap.org">OpenFreeMap</a> | <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

afterEach(() => {
  cleanup();
  fake.reset();
});

interface Applied {
  selectors: string[];
  prop: string;
  value: string;
  /** Higher wins; at the same rank the later one does. */
  rank: number;
}

/** Every colour declaration, with nested selectors written out in full. */
function colourRules(css: string): Applied[] {
  const found: Applied[] = [];
  postcss.parse(css).walkDecls(/^(?:color|background(?:-color)?)$/, (decl) => {
    let selectors = [""];
    let layered = false;
    let parent = decl.parent as Node | undefined;
    while (parent !== undefined && parent.type !== "root") {
      if (parent.type === "atrule") {
        const { name, params } = parent as AtRule;
        if (name === "layer") layered = true;
        else if (!/^(?:screen|\(hover:\s*hover\))$/.test(params)) return;
      } else {
        const own = (parent as Rule).selectors;
        selectors = selectors.flatMap((inner) =>
          own.map((outer) =>
            inner === "" ? outer : inner.replace(/(?<!\\)&/g, () => outer),
          ),
        );
      }
      parent = parent.parent as Node | undefined;
    }
    found.push({
      selectors,
      prop: decl.prop === "color" ? "color" : "background",
      value: decl.value,
      // Important beats normal; a layer loses to plain CSS, unless important.
      rank: decl.important ? (layered ? 3 : 2) : layered ? 0 : 1,
    });
  });
  return found;
}

function matches(element: Element, selector: string, hover: boolean): boolean {
  if (/::|:(?:before|after)\b/.test(selector)) return false;
  if (/(?<!\\):hover/.test(selector) && !hover) return false;
  try {
    return element.matches(selector.replace(/(?<!\\):hover/g, ""));
  } catch {
    return false; // a selector for another browser
  }
}

/** The declared value that wins on this element, or null. */
function own(
  rules: Applied[],
  element: Element,
  prop: string,
  hover: boolean,
): string | null {
  let best: Applied | null = null;
  for (const rule of rules) {
    if (rule.prop !== prop || (best !== null && rule.rank < best.rank))
      continue;
    if (rule.selectors.some((one) => matches(element, one, hover))) best = rule;
  }
  return best?.value ?? null;
}

/** Climbs to the first element that sets its own text colour or surface. */
function drawn(
  rules: Applied[],
  start: Element,
  prop: "color" | "background",
  hover: boolean,
): string {
  const unset = [null, "inherit", "transparent", "initial"];
  for (let at: Element | null = start; at !== null; at = at.parentElement) {
    // The pointer is on the link, not on what is around it.
    const value = own(rules, at, prop, hover && at === start);
    if (!unset.includes(value)) return value!;
  }
  throw new Error(`No ${prop} found`);
}

/** The map's credit, on the map as MapLibre adds it or under it with `fit`. */
async function creditOf(
  props: Partial<ComponentProps<typeof PublicMap>>,
): Promise<Element> {
  const { container } = render(
    <PublicMap
      geojson={GEOJSON}
      selectedId={null}
      onSelectHref={(id) => `/map?cafe=${id}`}
      {...props}
    />,
  );
  await loadMap(theMap());
  let credit = container.querySelector(".maplibregl-ctrl-attrib");
  if (credit === null) {
    const area = theMap().options.container as HTMLElement;
    area.classList.add("maplibregl-map");
    area.insertAdjacentHTML(
      "beforeend",
      '<div class="maplibregl-control-container"><div class="maplibregl-ctrl-bottom-right"><details class="maplibregl-ctrl maplibregl-ctrl-attrib" open></details></div></div>',
    );
    credit = area.querySelector(".maplibregl-ctrl-attrib")!;
  }
  credit.classList.add("maplibregl-ctrl");
  credit.innerHTML = `<div class="maplibregl-ctrl-attrib-inner">${CREDIT}</div>`;
  return credit;
}

describe("criterion 10: the map credit can be read in both themes", () => {
  it.each<[string, Partial<ComponentProps<typeof PublicMap>>]>([
    ["/map", {}],
    ["the cafe page's small map (focus)", { focus: [-73.9857, 40.7484] }],
    ["the search map (fit)", { fit: true }],
  ])("%s", async (_name, props) => {
    const credit = await creditOf(props);
    const classes = [...document.querySelectorAll("[class]")].flatMap((one) => [
      ...one.classList,
    ]);
    const app = await compileCss(readWeb("src", "app", "globals.css"), classes);
    const rules = colourRules(
      `${readWeb("node_modules", "maplibre-gl", "dist", "maplibre-gl.css")}\n${app}`,
    );
    const words = credit.querySelector(".maplibregl-ctrl-attrib-inner")!;
    const links = [...credit.querySelectorAll("a")];
    expect(links).toHaveLength(3);

    for (const theme of THEMES) {
      const variables = rootVariables(app, theme);
      const check = (what: string, element: Element, hover: boolean): void => {
        const [text, surface] = (["color", "background"] as const).map((prop) =>
          resolveVars(drawn(rules, element, prop, hover), variables),
        ) as [string, string];
        const label = `${what} in ${theme}: ${text} on ${surface}`;
        // A see-through surface would let the light map tiles show.
        expect(surface, label).toMatch(/^#[0-9a-f]{6}$/i);
        expect(text, label).toMatch(/^#[0-9a-f]{6}$/i);
        expect(contrastRatio(text, surface), label).toBeGreaterThanOrEqual(4.5);
      };
      check("plain words", words, false);
      for (const link of links) {
        check("a link", link, false);
        check("a link under the pointer", link, true);
      }
    }
  });
});
