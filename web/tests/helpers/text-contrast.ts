// Task 412: the contrast of each text in a rendered part with the surface under
// it, from the app's tokens. The ratio is `contrastRatio` (helpers/contrast.ts).
// Test-only. Rules in a width query (`sm:`) are left out.
import { contrastRatio } from "./contrast";
import { resolveVars, rootVariables, type Theme } from "./design-css";
import type { Look } from "./item-look";
import { readWeb } from "./repo";
import { textRuns } from "./search-items";

export interface TextPair {
  text: string;
  colour: string;
  ground: string;
  ratio: number;
}

/** What an element's classes set, at rest or with the pointer over it. */
export function stylesIn(
  look: Look,
  element: Element,
  hovered = false,
): Map<string, string> {
  return new Map(
    look.rules
      .filter(
        (rule) =>
          rule.pseudo === null &&
          (rule.state === null || (hovered && rule.state === "hover")) &&
          element.matches(rule.matches),
      )
      .flatMap(({ styles }) => [...styles]),
  );
}

/**
 * Each text of `look.item`. Outside it lies the page: `--foreground` on
 * `--background`. Throws on a colour that is no plain token, such as
 * `bg-secondary/50`, and on see-through text: their ratio is not known here.
 */
export function textPairs(
  look: Look,
  theme: Theme,
  hovered = false,
): TextPair[] {
  const variables = rootVariables(readWeb("src/app/globals.css"), theme);
  return textRuns(look.item).map(({ text, element }) => {
    let colour: string | undefined;
    let ground: string | undefined;
    for (
      let each: Element | null = element;
      each !== null && look.item.contains(each);
      each = each.parentElement
    ) {
      const styles = stylesIn(look, each, hovered);
      if (styles.has("opacity")) throw new Error(`"${text}" is see-through`);
      const own = styles.get("color");
      if (own !== undefined && !/^(?:inherit|currentcolor)$/i.test(own)) {
        colour ??= own;
      }
      const back = styles.get("background-color");
      if (back !== undefined && back !== "transparent") ground ??= back;
    }
    const pair = {
      colour: resolveVars(colour ?? "var(--foreground)", variables),
      ground: resolveVars(ground ?? "var(--background)", variables),
    };
    return { text, ...pair, ratio: contrastRatio(pair.colour, pair.ground) };
  });
}

/** The texts under 4.5:1, readable in a failure. */
export const faintTexts = (pairs: readonly TextPair[]): string[] =>
  pairs
    .filter(({ ratio }) => ratio < 4.5)
    .map(
      ({ text, colour, ground, ratio }) =>
        `${text}: ${colour} on ${ground} is ${ratio.toFixed(2)}`,
    );
