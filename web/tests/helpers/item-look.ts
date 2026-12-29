// Task 337: what the classes of a result do in the app's own theme, with its
// states (hover, keyboard focus) and pseudo-elements. Test-only. jsdom lays
// nothing out, so sizes and real clicks are for the real-browser check.
import postcss, { type AtRule, type Node } from "postcss";
import { compileCss, radiusPx, resolveVars, rootVariables } from "./design-css";
import { readWeb } from "./repo";
import { textRuns } from "./search-items";

interface LookRule {
  /** With each state replaced by "always", and no pseudo-element. */
  matches: string;
  original: string;
  pseudo: "before" | "after" | null;
  state: "hover" | "focus" | null;
  styles: Map<string, string>;
}

export interface Look {
  item: HTMLElement;
  rules: LookRule[];
  variables: Map<string, string>;
}

const STATE = /(?<!\\):(hover|focus-visible|focus-within|focus)(?![\w-])/g;
const PSEUDO = /(?<!\\)::?(before|after)$/;

/** False inside `@media` other than hover, and inside `@supports`. */
function always(node: Node): boolean {
  let parent = node.parent as Node | undefined;
  while (parent !== undefined && parent.type !== "root") {
    if (parent.type === "atrule") {
      const { name, params } = parent as AtRule;
      const hover = name === "media" && /^\(hover: ?hover\)$/.test(params);
      if (name !== "layer" && !hover) return false;
    }
    parent = parent.parent as Node | undefined;
  }
  return true;
}

export async function lookOf(item: HTMLElement): Promise<Look> {
  const names = new Set<string>();
  for (const each of [item, ...item.querySelectorAll("*")]) {
    for (const name of each.classList) names.add(name);
  }
  const css = await compileCss(readWeb("src/app/globals.css"), [...names]);
  const rules: LookRule[] = [];
  postcss.parse(css).walkRules((rule) => {
    if (!always(rule)) return;
    const styles = new Map<string, string>();
    rule.each((node) => {
      if (node.type === "decl") styles.set(node.prop, node.value.trim());
    });
    for (const original of rule.selectors) {
      if (!original.includes(".")) continue;
      const states = [...original.matchAll(STATE)].map(([, name]) => name);
      rules.push({
        matches: original.replace(PSEUDO, "").replace(STATE, ":not(#never)"),
        original,
        pseudo: (PSEUDO.exec(original)?.[1] ?? null) as LookRule["pseudo"],
        state:
          states.length === 0
            ? null
            : states.includes("hover")
              ? "hover"
              : "focus",
        styles,
      });
    }
  });
  return { item, rules, variables: rootVariables(css) };
}

const rulesFor = (
  { rules }: Look,
  element: Element,
  pseudo: LookRule["pseudo"],
  state: LookRule["state"],
) =>
  rules.filter(
    (rule) =>
      rule.pseudo === pseudo &&
      rule.state === state &&
      element.matches(rule.matches),
  );

/** What an element or its pseudo-element has without any state. */
export function plainStyles(
  look: Look,
  element: Element,
  pseudo: LookRule["pseudo"] = null,
): Map<string, string> {
  return new Map(
    rulesFor(look, element, pseudo, null).flatMap(({ styles }) => [...styles]),
  );
}

const isPositioned = (look: Look, element: Element): boolean =>
  /^(?:relative|absolute|fixed|sticky)$/.test(
    plainStyles(look, element).get("position") ?? "",
  );

/** The elements that hold everything the item says, the item included. */
function wholes({ item }: Look): Element[] {
  const runs = textRuns(item).map(({ element }) => element);
  return [item, ...item.querySelectorAll("*")].filter((each) =>
    runs.every((run) => each !== run && each.contains(run)),
  );
}

/** The pseudo-element of the link that lies over what is around it. */
function layerOf(look: Look, link: Element): "before" | "after" | null {
  const px = (value: string) => radiusPx(resolveVars(value, look.variables));
  for (const pseudo of ["after", "before"] as const) {
    const styles = plainStyles(look, link, pseudo);
    if (styles.get("position") !== "absolute") continue;
    const sides = [
      ["top", "inset-block"],
      ["bottom", "inset-block"],
      ["left", "inset-inline"],
      ["right", "inset-inline"],
    ].map(
      ([side, axis]) =>
        styles.get(side!) ?? styles.get(axis!) ?? styles.get("inset"),
    );
    if (sides.every((value) => value !== undefined && px(value) === 0)) {
      return pseudo;
    }
  }
  return null;
}

/** Why a click on some part of the item misses the link; none when it hits. */
export function clickProblems(look: Look, link: Element): string[] {
  if (layerOf(look, link) === null) {
    return ["the link has no ::before or ::after stretched over the card"];
  }
  const problems: string[] = [];
  let box: Element | null = link;
  while (box !== null && look.item.contains(box) && !isPositioned(look, box)) {
    box = box.parentElement;
  }
  if (box === null || !wholes(look).includes(box)) {
    problems.push("the stretched link does not cover the whole card");
  }
  for (const each of look.item.querySelectorAll("*")) {
    if (each.contains(link) || link.contains(each)) continue;
    const events = plainStyles(look, each).get("pointer-events");
    if (isPositioned(look, each) && events !== "none") {
      problems.push(`above the link: ${each.outerHTML}`);
    }
  }
  return problems;
}

const isRing = (styles: Map<string, string>): boolean =>
  styles.has("--tw-ring-shadow") || styles.has("outline-width");
const isRingColour = (styles: Map<string, string>): boolean =>
  ["--tw-ring-color", "outline-color"].some((prop) =>
    /var\(--(?:color-)?ring\)/.test(styles.get(prop) ?? ""),
  );

/** True when keyboard focus on the link rings the card, not only the name. */
export function ringsWhole(look: Look, link: Element): boolean {
  const layer = layerOf(look, link);
  const sets = wholes(look).map((each) =>
    rulesFor(look, each, null, "focus").filter(({ original }) =>
      // The card itself never has the focus, only something in it.
      /:has\(|:focus-within/.test(original),
    ),
  );
  if (layer !== null) sets.push(rulesFor(look, link, layer, "focus"));
  return sets.some(
    (rules) =>
      rules.some(({ styles }) => isRing(styles)) &&
      rules.some(({ styles }) => isRingColour(styles)),
  );
}

/** True when hovering changes more than the name's own text. */
export function hoverShows(look: Look, link: Element): boolean {
  const layer = layerOf(look, link);
  const rules = [
    ...wholes(look).flatMap((each) => rulesFor(look, each, null, "hover")),
    ...(layer === null ? [] : rulesFor(look, link, layer, "hover")),
  ];
  return rules.some(({ styles }) =>
    [...styles.keys()].some((prop) =>
      /^(?:background|border|outline|box-shadow)/.test(prop),
    ),
  );
}

/** True when the link is underlined or in the link colour with no state. */
export function looksLikeLink(look: Look, link: Element): boolean {
  return [link, ...link.querySelectorAll("*")].some((each) => {
    const styles = plainStyles(look, each);
    return (
      styles.get("text-decoration-line") === "underline" ||
      /var\(--(?:color-)?primary\)/.test(styles.get("color") ?? "")
    );
  });
}

/**
 * The element that keeps the text in `inner` on one line and shortens it at
 * the end. Null when it can wrap or is cut without a sign.
 */
export function oneLineBox(look: Look, inner: Element): Element | null {
  for (
    let each: Element | null = inner;
    each !== null && look.item.contains(each);
    each = each.parentElement
  ) {
    const styles = plainStyles(look, each);
    const hidden = /hidden|clip/.test(
      styles.get("overflow") ?? styles.get("overflow-x") ?? "",
    );
    if (!hidden) continue;
    if (styles.get("-webkit-line-clamp") === "1") return each;
    if (
      styles.get("text-overflow") === "ellipsis" &&
      styles.get("white-space") === "nowrap"
    ) {
      return each;
    }
  }
  return null;
}

/** True when a word longer than the line is broken (the setting inherits). */
export function breaksLongWords(look: Look, inner: Element): boolean {
  for (
    let each: Element | null = inner;
    each !== null && look.item.contains(each);
    each = each.parentElement
  ) {
    const styles = plainStyles(look, each);
    if (/^(?:anywhere|break-word)$/.test(styles.get("overflow-wrap") ?? "")) {
      return true;
    }
    if (/^break-(?:all|word)$/.test(styles.get("word-break") ?? "")) {
      return true;
    }
  }
  return false;
}
