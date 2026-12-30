// @vitest-environment jsdom
//
// Task 409, criterion 10 (review round 1): the map credit can be read in light
// and in dark, on every map. MapLibre's own CSS gives the credit a half-white
// background and dark links but no text colour, so in dark its plain words
// came out near-white on near-white. Classes are not pinned: the credit is
// built as MapLibre builds it, then MapLibre's stylesheet and the app's
// compiled CSS are applied to it as a browser does.
//
// Task 411, criterion 8: the same for the hint MapLibre lays over the one-cafe
// map ("Use Ctrl + scroll to zoom the map"), and the credit's links after a
// change of theme.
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
  type Theme,
} from "./helpers/design-css";
import { arriveStyle, fake, loadMap, theMap } from "./helpers/fake-maplibre";
import { readWeb } from "./helpers/repo";
import { changeTheme, installMatchMedia } from "./helpers/search-map";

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

/** At-rules that hold in a browser of today on a desktop in this theme. */
function holds({ name, params }: AtRule, theme: Theme): boolean {
  if (name === "supports") return params.includes("color-mix(");
  if (/^(?:screen|\(hover:\s*hover\))$/.test(params)) return true;
  const scheme = /^\(\s*prefers-color-scheme\s*:\s*(\w+)\s*\)$/.exec(params);
  return scheme?.[1] === theme;
}

/** Every colour declaration, with nested selectors written out in full. */
function colourRules(css: string, theme: Theme): Applied[] {
  const found: Applied[] = [];
  postcss.parse(css).walkDecls(/^(?:color|background(?:-color)?)$/, (decl) => {
    let selectors = [""];
    let layered = false;
    let parent = decl.parent as Node | undefined;
    while (parent !== undefined && parent.type !== "root") {
      if (parent.type === "atrule") {
        const rule = parent as AtRule;
        if (rule.name === "layer") layered = true;
        else if (!holds(rule, theme)) return;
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

/** Tailwind's and our CSS for what is on the page, after MapLibre's own. */
async function pageCss(): Promise<{ app: string; all: string }> {
  const classes = [...document.querySelectorAll("[class]")].flatMap((one) => [
    ...one.classList,
  ]);
  const app = await compileCss(readWeb("src", "app", "globals.css"), classes);
  const own = readWeb("node_modules", "maplibre-gl", "dist", "maplibre-gl.css");
  return { app, all: `${own}\n${app}` };
}

describe("criterion 10: the map credit can be read in both themes", () => {
  it.each<[string, Partial<ComponentProps<typeof PublicMap>>]>([
    ["/map", {}],
    ["the cafe page's small map (focus)", { focus: [-73.9857, 40.7484] }],
    ["the search map (fit)", { fit: true }],
  ])("%s", async (_name, props) => {
    const credit = await creditOf(props);
    const { app, all } = await pageCss();
    const words = credit.querySelector(".maplibregl-ctrl-attrib-inner")!;
    const links = [...credit.querySelectorAll("a")];
    expect(links).toHaveLength(3);

    for (const theme of THEMES) {
      const rules = colourRules(all, theme);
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

/** A surface as painted over a tile: `#rrggbb`, with alpha, or a `/90` class. */
function overTile(surface: string, tile: string): string {
  const mix =
    /^color-mix\(in \w+, (#[0-9a-f]{6}) ([\d.]+)%, transparent\)$/i.exec(
      surface,
    );
  const short = /^#[0-9a-f]{3,4}$/i.test(surface);
  const hex =
    mix?.[1] ?? (short ? surface.replace(/[0-9a-f]/gi, "$&$&") : surface);
  if (!/^#(?:[0-9a-f]{2}){3,4}$/i.test(hex)) {
    throw new Error(`Cannot read the surface "${surface}"`);
  }
  const byte = (from: string, at: number): number =>
    Number.parseInt(from.slice(1 + at * 2, 3 + at * 2), 16);
  const alpha =
    mix !== null
      ? Number(mix[2]) / 100
      : hex.length === 9
        ? byte(hex, 3) / 255
        : 1;
  const mixed = [0, 1, 2].map((at) =>
    Math.round(byte(hex, at) * alpha + byte(tile, at) * (1 - alpha))
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${mixed.join("")}`;
}

describe("task 411, criterion 8: what MapLibre writes on the map", () => {
  it.each([
    ["#ffffff", "#000000", "#ffffff"],
    ["#0006", "#ffffff", "#999999"],
    ["#00000099", "#ffffff", "#666666"],
    ["color-mix(in oklab, #000000 60%, transparent)", "#ffffff", "#666666"],
  ])("the test's own sum: %s over %s is %s", (surface, tile, result) => {
    expect(overTile(surface, tile)).toBe(result);
  });

  // The tiles are read at their palest in light and their darkest in dark.
  it.each([
    ["light", "#ffffff"],
    ["dark", "#000000"],
  ] as const)(
    "the scroll hint is at least 4.5:1 in %s",
    async (theme, tile) => {
      await creditOf({ focus: [-73.9857, 40.7484] });
      const area = theMap().options.container as HTMLElement;
      area.classList.add("maplibregl-map");
      area.insertAdjacentHTML(
        "beforeend",
        '<div class="maplibregl-canvas-container maplibregl-interactive maplibregl-cooperative-gestures"><div class="maplibregl-cooperative-gesture-screen maplibregl-show"><div class="maplibregl-desktop-message">Use Ctrl + scroll to zoom the map</div><div class="maplibregl-mobile-message">Use two fingers to move the map</div></div></div>',
      );
      const { app, all } = await pageCss();
      const rules = colourRules(all, theme);
      const variables = rootVariables(app, theme);
      const messages = area.querySelectorAll(
        ".maplibregl-cooperative-gesture-screen > div",
      );
      expect(messages).toHaveLength(2);
      for (const message of messages) {
        const [text, surface] = (["color", "background"] as const).map((prop) =>
          resolveVars(drawn(rules, message, prop, false), variables),
        ) as [string, string];
        const ground = overTile(surface, tile);
        expect(
          contrastRatio(overTile(text, ground), ground),
          `${text} on ${surface} over ${tile}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each<[string, Partial<ComponentProps<typeof PublicMap>>]>([
    ["/map", {}],
    ["the cafe page's small map (focus)", { focus: [-73.9857, 40.7484] }],
    ["the search map (fit)", { fit: true }],
  ])(
    "%s keeps both credit links when the theme changes",
    async (_name, props) => {
      const original = window.matchMedia;
      installMatchMedia(1440, "light");
      try {
        const { container } = render(
          <PublicMap
            geojson={GEOJSON}
            selectedId={null}
            onSelectHref={(id) => `/map?cafe=${id}`}
            {...props}
          />,
        );
        const map = theMap();
        await loadMap(map);
        await changeTheme("dark");
        await arriveStyle(map);
        expect(map.shownStyle).toMatch(/\/dark$/);
        expect(map.calls.map(({ method }) => method)).not.toContain(
          "removeControl",
        );
        // Under the map with `fit`, else in MapLibre's own control.
        const under = container.querySelectorAll(".maplibregl-ctrl-attrib");
        expect(under).toHaveLength(props.fit ? 1 : 0);
        const { customAttribution } = (map.options.attributionControl ||
          {}) as {
          customAttribution?: string;
        };
        const credit = under[0]?.innerHTML ?? customAttribution ?? "";
        expect(credit).toContain('href="https://openfreemap.org"');
        expect(credit).toContain(
          'href="https://www.openstreetmap.org/copyright"',
        );
      } finally {
        window.matchMedia = original;
      }
    },
  );
});
