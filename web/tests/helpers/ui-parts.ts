// Task 413: loading the chip, fact icons, score and cafe row, and reading what
// their classes do. Test-only. It builds on item-look.ts: classes are compiled
// with the app's own theme, so no class name is pinned. jsdom lays nothing out;
// real sizes are for the real-browser check.
import { existsSync } from "node:fs";
import type { ComponentType, ReactNode } from "react";
import { radiusPx, resolveVars, rootVariables, type Theme } from "./design-css";
import { clickProblems, type Look, plainStyles } from "./item-look";
import { readWeb, webPath } from "./repo";
import { textRuns } from "./search-items";
import { stylesIn } from "./text-contrast";

// The public contract. Later tasks (opportunities 126 and 127) build on it.
export type Fact = "wifi" | "outlets" | "quiet";
export interface ChipProps {
  pressed: boolean;
  children?: ReactNode;
  disabled?: boolean;
  asChild?: boolean;
  onClick?: () => void;
  className?: string;
}
export interface FactIconProps {
  fact: Fact;
  /** 22px in a row (the default), 28px in the cafe sheet. */
  size?: "row" | "sheet";
}
export interface FactIconsProps {
  facts: readonly Fact[];
  size?: "row" | "sheet";
}
export interface ScoreProps {
  value: number | null;
}
export interface CafeRowProps {
  name: string;
  href: string;
  area?: string | null;
  summary?: string | null;
  facts?: readonly Fact[];
  score?: number | null;
  /** The address of the picture. */
  thumbnail?: string | null;
  selected?: boolean;
}

export const PARTS = [
  ["chip.tsx", "Chip"],
  ["fact-icon.tsx", "FactIcon"],
  ["fact-icon.tsx", "FactIcons"],
  ["score.tsx", "Score"],
  ["cafe-row.tsx", "CafeRow"],
] as const;
export const PART_FILES = [...new Set(PARTS.map(([file]) => file))].map(
  (file) => `src/components/ui/${file}`,
);

/**
 * A component of src/components/ui/. While the file or the export is missing,
 * rendering it throws, so that each test fails by itself and the type check
 * passes.
 */
export async function loadPart<Props>(
  file: string,
  name: string,
): Promise<ComponentType<Props>> {
  const full = webPath("src", "components", "ui", file);
  const loaded = existsSync(full)
    ? ((await import(/* @vite-ignore */ full)) as Record<string, unknown>)
    : {};
  const found = loaded[name];
  if (typeof found === "function") return found as ComponentType<Props>;
  return function Missing(): never {
    throw new Error(`Expected web/src/components/ui/${file} to export ${name}`);
  };
}

/** Pixels of a length that may be negative, or null when it is no length. */
export function lengthPx(value: string | undefined, look: Look): number | null {
  if (value === undefined) return null;
  try {
    return (
      radiusPx(`calc(10000px + (${resolveVars(value, look.variables)}))`) -
      10000
    );
  } catch {
    return null;
  }
}

export const stylePx = (
  look: Look,
  element: Element,
  prop: string,
): number | null => lengthPx(plainStyles(look, element).get(prop), look);

const displayOf = (look: Look, element: Element | null): string =>
  element === null ? "" : (plainStyles(look, element).get("display") ?? "");
const laysOut = (display: string): boolean => /flex|grid/.test(display);

/** False for an inline box, which takes no height, width or ellipsis. */
export function isBox(look: Look, element: Element): boolean {
  const display = displayOf(look, element);
  if (display !== "") return display !== "inline";
  const parent = look.item.contains(element.parentElement)
    ? element.parentElement
    : null;
  if (laysOut(displayOf(look, parent))) return true;
  return !/^(?:a|span|b|strong|em|small|i)$/i.test(element.tagName);
}

/**
 * How far the area that takes a click reaches: its height, and how much it
 * sticks out at the left and right. An invisible extension is a positioned
 * `::before` or `::after`.
 */
export function tapArea(look: Look, element: Element) {
  const height = stylePx(look, element, "height") ?? 0;
  const own = plainStyles(look, element);
  let tall = height;
  let sideways = 0;
  const anchored = /^(?:relative|absolute|fixed|sticky)$/.test(
    own.get("position") ?? "",
  );
  const clipped = /hidden|clip/.test(
    [own.get("overflow"), own.get("overflow-x"), own.get("overflow-y")].join(),
  );
  for (const pseudo of ["before", "after"] as const) {
    const styles = plainStyles(look, element, pseudo);
    if (styles.get("position") !== "absolute") continue;
    if (!anchored || clipped) continue;
    if (styles.get("pointer-events") === "none") continue;
    if (styles.get("display") === "none") continue;
    const side = (name: string, axis: string): number | null =>
      lengthPx(
        styles.get(name) ?? styles.get(axis) ?? styles.get("inset"),
        look,
      );
    const [top, bottom] = [
      side("top", "inset-block"),
      side("bottom", "inset-block"),
    ];
    const [left, right] = [
      side("left", "inset-inline"),
      side("right", "inset-inline"),
    ];
    const set = lengthPx(styles.get("height"), look);
    // With no left and right it is as wide as its content: nothing.
    if (left === null || right === null) continue;
    if (set !== null) tall = Math.max(tall, set);
    else if (top !== null && bottom !== null) {
      tall = Math.max(tall, height - top - bottom);
    }
    sideways = Math.max(sideways, -left, -right);
  }
  return { height, tall, sideways };
}

type Styles = Map<string, string>;
const RING_PROPS =
  /^(?:--tw-(?:ring|inset-ring)-|outline|--tw-outline|box-shadow$)/;

/** The styles of an element (or its layer), with keyboard focus on `link`. */
function stylesWith(
  look: Look,
  element: Element,
  pseudo: "before" | "after" | null,
  link: Element,
  focused: boolean,
): Styles {
  return new Map(
    look.rules
      .filter(
        (rule) =>
          rule.pseudo === pseudo &&
          element.matches(rule.matches) &&
          (rule.state === null ||
            (focused &&
              rule.state === "focus" &&
              // Only the link has the focus itself; others hold it.
              (element === link ||
                /:has\(|:focus-within/.test(rule.original)))),
      )
      .flatMap(({ styles }) => [...styles]),
  );
}

/** The colour of the ring these styles draw, or null when they draw none. */
export function ringColour(
  styles: Styles,
  variables: ReadonlyMap<string, string>,
): string | null {
  const wide = (value: string | undefined): boolean =>
    /(?:calc\(|\s)(?!0(?:px)?\b)\d*\.?\d+px/.test(
      // "0 0 0 calc(2px + ...)" and "inset 0 0 0 2px ...".
      (value ?? "").replace(/var\([^()]*\)/g, ""),
    );
  let colour: string | undefined;
  if (styles.has("box-shadow")) {
    if (wide(styles.get("--tw-ring-shadow"))) {
      colour = styles.get("--tw-ring-color");
    } else if (wide(styles.get("--tw-inset-ring-shadow"))) {
      colour = styles.get("--tw-inset-ring-color");
    }
  }
  if (
    colour === undefined &&
    Number.parseFloat(styles.get("outline-width") ?? "0") > 0 &&
    styles.get("outline-style") !== "none" &&
    styles.get("--tw-outline-style") !== "none"
  ) {
    colour = styles.get("outline-color");
  }
  return colour === undefined ? null : resolveVars(colour, variables);
}

/** True when everything the row shows is inside the link itself. */
const holdsAll = (look: Look, link: Element): boolean =>
  [
    ...textRuns(look.item).map(({ element }) => element),
    ...look.item.querySelectorAll("img, svg"),
  ].every((each) => link.contains(each));

/** Why part of the row is not the link; none when the link covers it. */
export function coverProblems(look: Look, link: Element): string[] {
  // A link stretched over the row, as the search results have it.
  const stretched = clickProblems(look, link);
  if (stretched.length === 0 || !holdsAll(look, link)) return stretched;
  const problems: string[] = [];
  if (!isBox(look, link)) problems.push("the link is an inline box");
  for (
    let each = link.parentElement;
    each !== null && look.item.contains(each);
    each = each.parentElement
  ) {
    for (const [prop, value] of plainStyles(look, each)) {
      if (/^padding/.test(prop) && lengthPx(value, look) !== 0) {
        problems.push(`${prop} ${value} outside the link takes no click`);
      }
    }
  }
  return problems;
}

/**
 * The rings drawn around the whole row, with or without focus on the link: on
 * the row, on a link that is the row, or on the link's stretched layer. A ring
 * cut off by an `overflow-hidden` parent does not count.
 */
export function rowRings(look: Look, link: Element, focused: boolean) {
  const boxes: [Element, "before" | "after" | null][] = [[look.item, null]];
  if (clickProblems(look, link).length === 0) {
    boxes.push([link, "before"], [link, "after"]);
  } else if (holdsAll(look, link) && link !== look.item) {
    boxes.push([link, null]);
  }
  return boxes.flatMap(([element, pseudo]) => {
    const styles = stylesWith(look, element, pseudo, link, focused);
    const colour = ringColour(styles, look.variables);
    if (colour === null) return [];
    for (
      let each = pseudo === null ? element.parentElement : element;
      each !== null && look.item.contains(each);
      each = each.parentElement
    ) {
      if (/hidden|clip/.test(plainStyles(look, each).get("overflow") ?? "")) {
        return [];
      }
    }
    const radius = styles.get("border-radius");
    return [
      {
        colour,
        radius:
          radius === undefined || radius === "inherit"
            ? pseudo === null && radius === undefined
              ? 0
              : stylePx(
                  look,
                  pseudo === null ? element.parentElement! : look.item,
                  "border-radius",
                )
            : lengthPx(radius, look),
        drawn: [...styles]
          .filter(([prop]) => RING_PROPS.test(prop))
          .map((pair) => pair.join(": "))
          .sort()
          .join("; "),
      },
    ];
  });
}

/**
 * The boxes from `inner` up to the row that would not shrink below their
 * content: a flex or grid item needs `min-width: 0` (or to clip), or a long
 * line inside it makes the row wider than the phone.
 */
export function stiffBoxes(look: Look, inner: Element): string[] {
  const stiff: string[] = [];
  for (
    let each: Element | null = inner;
    each !== null && each !== look.item;
    each = each.parentElement
  ) {
    const parent: Element | null = each.parentElement;
    if (parent === null) break;
    const outer = plainStyles(look, parent);
    if (!laysOut(outer.get("display") ?? "")) continue;
    const isColumn = /^column/.test(outer.get("flex-direction") ?? "");
    if (/flex/.test(outer.get("display") ?? "") && isColumn) continue;
    if (/minmax\(0/.test(outer.get("grid-template-columns") ?? "")) continue;
    const styles = plainStyles(look, each);
    if (lengthPx(styles.get("min-width"), look) === 0) continue;
    if (/hidden|clip/.test(styles.get("overflow") ?? "")) continue;
    stiff.push(`<${each.tagName.toLowerCase()} class="${each.className}">`);
  }
  return stiff;
}

/** True when a long name beside it cannot squash this element. */
export function keepsSize(look: Look, element: Element): boolean {
  for (
    let each: Element | null = element;
    each !== null && each !== look.item;
    each = each.parentElement
  ) {
    if (/flex/.test(displayOf(look, each.parentElement))) {
      const styles = plainStyles(look, each);
      return (
        styles.get("flex-shrink") === "0" ||
        /^(?:none|\S+ 0(?: .*)?)$/.test(styles.get("flex") ?? "")
      );
    }
  }
  return true;
}

/** The colour an element draws with, and the fill behind it, in a theme. */
export function inkOn(look: Look, theme: Theme, element: Element) {
  const variables = rootVariables(readWeb("src/app/globals.css"), theme);
  let colour: string | undefined;
  let ground: string | undefined;
  for (
    let each: Element | null = element;
    each !== null && look.item.contains(each);
    each = each.parentElement
  ) {
    const styles = stylesIn(look, each);
    if (styles.has("opacity")) throw new Error("the glyph is see-through");
    colour ??= styles.get("color");
    ground ??= styles.get("background-color");
  }
  return {
    colour: resolveVars(colour ?? "var(--foreground)", variables),
    ground: resolveVars(ground ?? "var(--background)", variables),
  };
}

/** Elements with no text and no picture in them: an empty box or a gap. */
export function emptyElements(root: Element): string[] {
  return [root, ...root.querySelectorAll("*")]
    .filter(
      (each) =>
        each.closest("svg") === null &&
        !/^(?:img|br)$/i.test(each.tagName) &&
        (each.textContent ?? "").trim() === "" &&
        each.querySelector("svg, img") === null,
    )
    .map((each) => each.outerHTML);
}

/** "path d=..." for each shape of a drawing, with its numbers tidied. */
export function shapesOf(svg: Element): string[] {
  const tidy = (value: string): string =>
    value
      .replace(/-?\d*\.?\d+/g, (number) => ` ${Number(number)} `)
      .replace(/[\s,]+/g, " ")
      .trim();
  return [...svg.querySelectorAll("path, circle, rect, line, ellipse")].map(
    (shape) =>
      [
        shape.tagName.toLowerCase(),
        ...["d", "cx", "cy", "r", "x", "y", "width", "height"].flatMap(
          (name) => {
            const value = shape.getAttribute(name);
            return value === null ? [] : [`${name}=${tidy(value)}`];
          },
        ),
      ].join(" "),
  );
}

/**
 * Presses a key as a browser does: Enter clicks a button or link on keydown,
 * Space clicks a button on keyup, unless the page prevents it. jsdom does not
 * do this, and a component with its own key handler would then click twice.
 */
export function pressKey(element: HTMLElement, key: "Enter" | " "): void {
  if (element.matches(":disabled")) return;
  const fire = (type: string): boolean =>
    element.dispatchEvent(
      new KeyboardEvent(type, { key, bubbles: true, cancelable: true }),
    );
  const isButton = element.tagName === "BUTTON";
  const isLink = element.tagName === "A" && element.hasAttribute("href");
  const down = fire("keydown");
  if (key === "Enter" && down && (isButton || isLink)) element.click();
  const up = fire("keyup");
  if (key === " " && down && up && isButton) element.click();
}

/**
 * Real `cafes.name` values (read-only select on `cafes`, 2026-12-30, not
 * excluded; business names, no personal data): the longest and shortest, the
 * longest words, accents, CJK, small capitals, curly quotes, a double space,
 * "&" and "/", names held by many cafes, and some picked at random.
 */
export const REAL_NAMES: readonly string[] = [
  "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
  "Cafe Istanbul Mediterranean Restaurant and Hookah Lounge",
  "KINGSBREW COFFEE COMPANY (KINGSBOURGH COMMUNITY COLLEGE)",
  "SUNY MARITIME NEXT TO THE LIBRARY (NEAR PARKING LOT 11)",
  "COLUMBIA UNIVERSITY BAKER ATHLETICS COMPLEX, STAND #3",
  "CHE",
  "KYO",
  "N25",
  "REX",
  "Rex",
  "茶水站",
  "STARBUCKS-BAYPLAZA MALL",
  "Sobol Bedford-stuyvesant",
  "Kahlua's Cafe-Restaurant",
  "INTELLIGENTSIA COFFEE (TWA HOTEL)",
  "INTELLIGENTSIA / FAIRWEATHER",
  "MADEMOISELLE'S COFFEE",
  "MANHATTANVILLE COFFEE",
  "260‘S NEW YORK",
  "DAWN’S TIL DUSK",
  "E&A’S BAKE N BREW",
  "L'AVION CAFÉ",
  "MOLLY’S COFFEE HOUSE",
  "ONETWOONE CAFÉ",
  "BAMcafé",
  "The Trie Café",
  "33 Captains’ Cafe",
  "Eataly Caffè - Rockefeller Center",
  "秦記桂林米粉 & In Cha印茶",
  "Central Perk ᴿᴾ",
  "Yu Lin Tea 御麟茶",
  "Möge Tee",
  "El Rincón  Naranjaleño",
  "BARNES & NOBLE CAFE",
  "CHA &",
  "Billy's Cafe, Deli, & Pub",
  "Cafe miomio / Bar Mutsumi",
  "BLANK STREET COFFEE",
  "Dunkin Donuts",
  "Dunkin'",
  "SHEPHERD'S CUP",
  "AliceCafe",
  "STARBUCKS",
  "LE PAIN QUOTIDIEN",
  "Cafe 27",
  "CAPITAL ONE THE BRONX",
  "Jack's Stir Brew Coffee",
  "BUUNNI COFFEE",
  "SLOTH BREW COFFEE CO.",
  "Masseria Caffé & Bakery",
  "Momochai & Big Bear Bubble Tea",
  "PANERA BREAD #9331",
  "Apartment Ra’el",
  "M. Rohr's House Of Fine Teas And Coffees",
  "TSAOCAA / BBQ CHICKEN",
  "York Grill and Juice Bar",
];
