/**
 * Task 439: the line drawn around an element, and what the dark map puts behind
 * it. Test-only. jsdom paints nothing, so this reads the styles that the
 * classes give: a border, an outline or a sharp ring of `box-shadow`. A blurred
 * shadow is not a line, and only a real browser can judge it.
 */
import postcss from "postcss";
import { contrastRatio } from "./contrast";
import { inTheme, radiusPx, splitList, type Theme } from "./design-css";
import { styleOf } from "./sheet";

/**
 * The areas of the dark map: the fills of OpenFreeMap's `dark` style at the
 * zooms the home uses, read on 2026-12-31 from
 * https://tiles.openfreemap.org/styles/dark. Its lines and names are lighter in
 * places, but they are a pixel or two wide and only cross the edge.
 */
export const DARK_MAP: Readonly<Record<string, string>> = {
  "map: airport": "#000000",
  "map: building": "#0a0a0a",
  "map: land": "#0c0c0c",
  "map: small street": "#181818",
  "map: water": "#1b1b1d",
  "map: park": "#202020",
};

type Rgba = readonly [number, number, number, number];

/** Reads the colours that Tailwind writes; throws on any other. */
export function readColour(value: string): Rgba {
  const text = value.trim().toLowerCase();
  if (text === "transparent") return [0, 0, 0, 0];
  const mix =
    /^color-mix\(in \w+, (.+?) ([\d.]+)%, transparent(?: [\d.]+%)?\)$/.exec(
      text,
    );
  if (mix !== null) {
    const [red, green, blue, alpha] = readColour(mix[1]!);
    return [red, green, blue, (alpha * Number(mix[2])) / 100];
  }
  const rgb =
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+)(%?))?\s*\)$/.exec(
      text,
    );
  if (rgb !== null) {
    const alpha = Number(rgb[4] ?? 1) / (rgb[5] === "%" ? 100 : 1);
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha];
  }
  let hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1];
  if (hex === undefined) throw new Error(`Cannot read the colour "${value}"`);
  if (hex.length < 5) hex = [...hex].map((digit) => digit + digit).join("");
  const at = (index: number): number =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2) || "ff", 16);
  return [at(0), at(1), at(2), at(3) / 255];
}

/** The colour seen when `top` lies on an opaque colour, as `#rrggbb`. */
export function over(top: string, under: string): string {
  const [red, green, blue, alpha] = readColour(top);
  const below = readColour(under);
  return `#${[red, green, blue]
    .map((channel, index) =>
      Math.round(channel * alpha + below[index]! * (1 - alpha))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export interface Edge {
  kind: "border" | "outline" | "ring" | "inset ring";
  px: number;
  colour: string;
}

/** Splits at spaces that are not inside brackets. */
function words(value: string): string[] {
  return value.match(/(?:[^\s()]|\((?:[^()]|\([^()]*\))*\))+/g) ?? [];
}

const isLength = (word: string): boolean => /^(?:-?[\d.]|calc\()/.test(word);

/** The sharp, even rings in a resolved `box-shadow`. */
export function ringsOf(shadow: string): Edge[] {
  return splitList(shadow).flatMap((layer) => {
    const parts = words(layer);
    const sizes = parts.filter(isLength).map((size) => {
      const minus = /^-/.test(size);
      return radiusPx(minus ? size.slice(1) : size) * (minus ? -1 : 1);
    });
    const colour = parts.find((part) => !isLength(part) && part !== "inset");
    const [x, y, blur = 0, spread = 0] = sizes;
    if (x !== 0 || y !== 0 || blur !== 0 || spread <= 0) return [];
    if (colour === undefined) return [];
    const kind = parts.includes("inset") ? "inset ring" : "ring";
    return [{ kind, px: spread, colour } as const];
  });
}

/**
 * The stylesheet for one theme, with the starting values of `@property`. The
 * utilities go last: their layer beats `base`, which comes after them in the
 * file, and `styleOf` goes by the order in the file.
 */
function themedCss(css: string, theme: Theme): string {
  const root = postcss.parse(inTheme(css, theme));
  const starts: string[] = [];
  root.walkAtRules((rule) => {
    if (rule.name === "property") {
      rule.walkDecls("initial-value", ({ value }) => {
        starts.push(`${rule.params}: ${value};`);
      });
    } else if (rule.name === "layer" && rule.params === "properties") {
      // The same values again, for browsers without `@property`.
      rule.remove();
    }
  });
  for (const node of [...(root.nodes ?? [])]) {
    if (node.type !== "atrule" || node.name !== "layer") continue;
    if (node.params === "utilities") root.append(node.remove());
  }
  return `:root { ${starts.join(" ")} }\n${root.toString()}`;
}

const SIDES = [
  ["top", "block"],
  ["bottom", "block"],
  ["left", "inline"],
  ["right", "inline"],
] as const;

export interface Drawn {
  surface: string;
  /** The whole `box-shadow` list, resolved. */
  shadow: string;
  /** Pixels that the borders take on each side: top, bottom, left, right. */
  borders: number[];
  /** Every line that goes all the way round and is not see-through. */
  edges: Edge[];
}

/** What is drawn at the edge of an element, on the device now installed. */
export function drawnAt(css: string, element: Element, theme: Theme): Drawn {
  const themed = themedCss(css, theme);
  const get = (prop: string): string => styleOf(themed, element, prop);
  const px = (value: string): number => (value === "" ? 0 : radiusPx(value));
  const solid = (value: string): boolean => !/^(?:none|hidden)$/.test(value);

  const border = (side: string, axis: string, what: string): string =>
    get(`border-${side}-${what}`) ||
    get(`border-${axis}-${what}`) ||
    get(`border-${what}`);
  const borders = SIDES.map(([side, axis]) =>
    solid(border(side, axis, "style")) ? px(border(side, axis, "width")) : 0,
  );
  const edges: Edge[] = [];
  const colours = SIDES.map(([side, axis]) => border(side, axis, "color"));
  if (borders.every((size) => size > 0) && new Set(colours).size === 1) {
    edges.push({
      kind: "border",
      px: Math.min(...borders),
      colour: colours[0]!,
    });
  }
  const outline = px(get("outline-width"));
  if (outline > 0 && solid(get("outline-style"))) {
    edges.push({ kind: "outline", px: outline, colour: get("outline-color") });
  }
  const shadow = get("box-shadow");
  edges.push(...ringsOf(shadow === "none" ? "" : shadow));
  return {
    surface: get("background-color"),
    shadow,
    borders,
    edges: edges.filter(({ colour }) => readColour(colour)[3] > 0),
  };
}

/**
 * The lowest contrast of a line with what may be behind the element. A
 * see-through line lies on the element's own surface when it is inside it, and
 * on what is behind when it is outside.
 */
export function lowestContrast(
  edge: Edge,
  surface: string,
  behind: Readonly<Record<string, string>>,
): { ratio: number; place: string } {
  const inside = edge.kind === "border" || edge.kind === "inset ring";
  return Object.entries(behind)
    .map(([place, colour]) => ({
      place,
      ratio: contrastRatio(
        over(edge.colour, inside ? surface : colour),
        colour,
      ),
    }))
    .reduce((low, next) => (next.ratio < low.ratio ? next : low));
}
