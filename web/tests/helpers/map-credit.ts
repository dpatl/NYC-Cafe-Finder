// Task 508: where the map credit lies on the home map. Test-only.
//
// jsdom lays nothing out, so the box is worked out from the CSS that a browser
// would use: MapLibre's own, and the classes in `components/map` and
// `components/home`. Read: `display`, `visibility`, the position and offsets of
// the credit and what is around it, margins, paddings, and least sizes. The
// credit has to stay MapLibre's `AttributionControl`; how it is made to leave
// the pins free is not asked here.
//
// The words are as wide as in Chrome's Inter at 12px, with OpenFreeMap's own
// credit after ours: two lines at 390, three at 320 (UX checks of 455 and 459).
import { readdirSync } from "node:fs";
import postcss from "postcss";
import { compileCss } from "./design-css";
import { readWeb, webPath } from "./repo";
import { creditBoxes, type Size } from "./home-screen";
import { mediaMatches, styleOf } from "./sheet";
import { lengthPx } from "./sheet-layout";

/** The width of the whole credit on one line, and the height of a line. */
const WORDS = 651;
const LINE = 16;

let css = "";

/** Compiles the classes the home map may use; call once, before the tests. */
export async function readCreditCss(): Promise<void> {
  const names = ["map", "home"].flatMap((folder) =>
    readdirSync(webPath("src", "components", folder))
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) =>
        readWeb("src", "components", folder, file).split(/[\s"'`]+/),
      ),
  );
  const app = await compileCss(readWeb("src", "app", "globals.css"), [
    ...new Set(names),
  ]);
  const own = readWeb("node_modules", "maplibre-gl", "dist", "maplibre-gl.css");
  // Tailwind's rules are in a layer, so they lose to MapLibre's, unless they
  // are important, which `styleOf` allows for.
  css = `${app}\n${own}`;
  atWidth.clear();
  known.clear();
}

/** The CSS that holds at the width of the window, without its media queries. */
const atWidth = new Map<number, string>();
function cssNow(): string {
  const width = window.innerWidth;
  const made = atWidth.get(width);
  if (made !== undefined) return made;
  const on = { width, height: window.innerHeight, reducedMotion: false };
  const root = postcss.parse(css);
  root.walkAtRules("media", (rule) => {
    if (mediaMatches(rule.params, on)) rule.replaceWith(rule.nodes ?? []);
    else rule.remove();
  });
  const text = root.toString();
  atWidth.set(width, text);
  return text;
}

/** The screen boxes of `home-screen.ts` ask here. Call after `installScreen`. */
export function installCredit(): void {
  creditBoxes.of = creditBox;
}

// The same element is asked many times, and `styleOf` reads all of the CSS.
const known = new Map<string, string>();
function own(element: Element, prop: string): string {
  const path: string[] = [];
  for (let at: Element | null = element; at; at = at.parentElement) {
    path.push(`${at.tagName}.${at.className}`);
  }
  const style = element.getAttribute("style");
  const key = [prop, style, window.innerWidth, ...path].join("|");
  const answer = known.get(key) ?? styleOf(cssNow(), element, prop);
  known.set(key, answer);
  return answer;
}

const px = (value: string): number | null =>
  value === "" || /auto|%|none|max-content|fit-content|initial/.test(value)
    ? null
    : lengthPx(value);

const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];

/** The values of a shorthand, apart: spaces inside brackets do not count. */
const parts = (value: string): string[] =>
  value === "" ? [] : value.split(/\s+(?![^(]*\))/);

/** A margin or padding: from the side's own property, its axis, or for all. */
function edge(element: Element, kind: "margin" | "padding", side: Side) {
  const alone = own(element, `${kind}-${side}`);
  if (alone !== "") return px(alone) ?? 0;
  const first = side === "top" || side === "left";
  const axis = parts(
    own(
      element,
      `${kind}-${side === "top" || side === "bottom" ? "block" : "inline"}`,
    ),
  );
  if (axis.length > 0) return px((first ? axis[0] : axis.at(-1))!) ?? 0;
  const [top, right = top, bottom = top, left = right] = parts(
    own(element, kind),
  );
  return px({ top, right, bottom, left }[side] ?? "") ?? 0;
}

/** How far the box is from a side of the box it is placed in, if it says. */
function offset(element: Element, side: Side): number | null {
  const axis = side === "top" || side === "bottom" ? "block" : "inline";
  for (const name of [side, `inset-${axis}`, "inset"]) {
    const value = own(element, name);
    if (value !== "") return px(value);
  }
  return null;
}

/** Nothing on the way up hides it. */
export function isDrawn(element: Element): boolean {
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (at.hasAttribute("hidden")) return false;
    if (own(at, "display") === "none") return false;
    if (own(at, "visibility") === "hidden") return false;
    if (own(at, "opacity") === "0" || own(at, "opacity") === "0%") return false;
  }
  return true;
}

const isPlaced = (element: Element): boolean =>
  /^(?:absolute|fixed)$/.test(own(element, "position"));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const windowBox = (): Box => ({
  left: 0,
  top: 0,
  right: window.innerWidth,
  bottom: window.innerHeight,
});

/** The credit alone: its words in as many lines as they need, or its button. */
function sizeIn(credit: Element, room: number): Size {
  const words = credit.querySelector(".maplibregl-ctrl-attrib-inner");
  const shown = words === null || isDrawn(words);
  const around = (one: Side, other: Side) =>
    edge(credit, "padding", one) + edge(credit, "padding", other);
  const x = around("left", "right");
  const y = around("top", "bottom");
  const most = Math.max(1, room - x);
  const inner = shown
    ? {
        width: Math.min(WORDS, most),
        height: Math.ceil(WORDS / most) * LINE,
      }
    : { width: 0, height: 0 };
  const least = (side: "width" | "height") =>
    Math.max(
      px(own(credit, `min-${side}`)) ?? 0,
      px(own(credit, side)) ?? 0,
      inner[side],
    );
  return { width: least("width") + x, height: least("height") + y };
}

/** Where the credit, or the button it is folded into, lies in the window. */
export function creditBox(credit: Element): DOMRect {
  if (!isDrawn(credit)) return new DOMRect(0, 0, 0, 0);
  const placed: Element[] = [];
  for (let at: Element | null = credit; at; at = at.parentElement) {
    if (isPlaced(at)) placed.unshift(at);
  }
  // Each box in the one around it; the outermost in the map, which fills the
  // window. An offset that is not given leaves that side open.
  let box = windowBox();
  const open: Record<"x" | "y", "start" | "end"> = { x: "start", y: "start" };
  let limit = window.innerWidth;
  for (const each of placed) {
    const [top, right, bottom, left] = SIDES.map((side) => offset(each, side));
    if (right !== null && left === null) open.x = "end";
    if (left !== null && right === null) open.x = "start";
    if (left !== null && right !== null) {
      open.x = /end|right/.test(
        own(each, "justify-content") + own(each, "text-align"),
      )
        ? "end"
        : "start";
    }
    if (bottom !== null && top === null) open.y = "end";
    if (top !== null) open.y = "start";
    box = {
      left: box.left + (left ?? 0),
      right: box.right - (right ?? 0),
      top: box.top + (top ?? 0),
      bottom: box.bottom - (bottom ?? 0),
    };
    limit = box.right - box.left;
  }
  const [top, right, bottom, left] = SIDES.map((side) =>
    edge(credit, "margin", side),
  );
  const { width, height } = sizeIn(credit, limit - left! - right!);
  return new DOMRect(
    open.x === "end" ? box.right - right! - width : box.left + left!,
    open.y === "end" ? box.bottom - bottom! - height : box.top + top!,
    width,
    height,
  );
}
