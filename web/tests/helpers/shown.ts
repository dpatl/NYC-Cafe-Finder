// Task 335: whether the classes of an element leave it on the screen at a
// width. Test-only. jsdom applies no stylesheet, so the app's own Tailwind
// theme is compiled for the classes and `display` is read from it.
import postcss, { type Node } from "postcss";
import { compileCss } from "./design-css";
import { readWeb } from "./repo";
import { installMatchMedia } from "./search-map";

/** True when each at-rule around the declaration holds at this width. */
function applies(node: Node): boolean {
  let parent = node.parent as Node | undefined;
  while (parent !== undefined && parent.type !== "root") {
    if (parent.type === "atrule") {
      const { name, params } = parent as postcss.AtRule;
      if (name === "media" && !/width/.test(params)) return false;
      if (name === "media" && !window.matchMedia(params).matches) return false;
      if (!/^(?:media|layer)$/.test(name)) return false;
    }
    // A nested state, such as `&:hover`.
    if (parent.type === "rule") {
      const { selector } = parent as postcss.Rule;
      if (selector.includes("&")) return false;
    }
    parent = parent.parent as Node | undefined;
  }
  return true;
}

/**
 * False when the element or one around it has `display: none` at `px`. Leaves
 * `matchMedia` answering for that width.
 */
export async function isShownAt(
  element: Element,
  px: number,
): Promise<boolean> {
  installMatchMedia(px);
  const chain: Element[] = [];
  for (let each: Element | null = element; each; each = each.parentElement) {
    chain.push(each);
  }
  const names = [...new Set(chain.flatMap((each) => [...each.classList]))];
  const root = postcss.parse(
    await compileCss(readWeb("src/app/globals.css"), names),
  );
  const display = (each: Element): string => {
    const own = new Set(
      [...each.classList].map((n) => `.${n.replace(/[^\w-]/g, "\\$&")}`),
    );
    let value = "";
    root.walkRules((rule) => {
      if (!rule.selectors.some((selector) => own.has(selector))) return;
      rule.walkDecls("display", (declaration) => {
        if (applies(declaration)) value = declaration.value;
      });
    });
    return value;
  };
  return chain.every(
    (each) =>
      !each.hasAttribute("hidden") &&
      (each as HTMLElement).style.display !== "none" &&
      display(each) !== "none",
  );
}
