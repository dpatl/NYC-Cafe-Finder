// @vitest-environment jsdom
//
// Task 437: the grab bar of the floating sheet is easy to see. Its colour has a
// contrast of at least 3 with the sheet, in light and dark, on both surfaces.
//
// The bar is the painted part inside `data-slot="sheet-grab"`. These tests do
// not name its token: they read it from the class that paints the bar. The
// colours are fixed at 23 by `design-tokens.test.ts` (task 409).
//
// Real data and writes: none, the sheet reads and stores nothing.
import { cleanup, render } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contrastRatio, isHex6 } from "./helpers/contrast";
import {
  declarationsFor,
  radiusPx,
  rootVariables,
  type Theme,
  THEMES,
} from "./helpers/design-css";
import { readWeb } from "./helpers/repo";
import {
  documentCss,
  installDevice,
  loadSheet,
  POSITIONS,
  removeDevice,
  type SheetProps,
  styleOf,
} from "./helpers/sheet";

const SURFACES = ["background", "card"] as const;

beforeEach(() => installDevice());
afterEach(() => {
  cleanup();
  removeDevice();
});

/** The stylesheet as a device in this theme applies it, `dark:` included. */
function inTheme(css: string, theme: Theme): string {
  const root = postcss.parse(css);
  root.walkAtRules("media", (rule) => {
    const scheme = /^\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)$/.exec(
      rule.params,
    )?.[1];
    if (scheme === undefined) return;
    if (scheme === theme) rule.replaceWith(rule.nodes ?? []);
    else rule.remove();
  });
  return root.toString();
}

/** What an element is painted with, or "" when it lets the one behind show. */
function paint(css: string, element: Element): string {
  const value =
    styleOf(css, element, "background-color") ||
    styleOf(css, element, "background");
  return /^(?:transparent|none|#0000|#00000000)$/.test(value) ? "" : value;
}

async function show(props: Partial<SheetProps> = {}) {
  const Sheet = await loadSheet();
  render(
    <Sheet
      label="Cafes nearby"
      position="half"
      onPositionChange={() => {}}
      header={<h2>Eight places</h2>}
      {...props}
    >
      <p>First place</p>
    </Sheet>,
  );
  const css = await documentCss();
  const parts = [
    ...document.querySelectorAll('[data-slot="sheet-grab"] *'),
  ].filter((each) => paint(css, each) !== "");
  expect(parts, "painted parts inside the grab button").toHaveLength(1);
  return { bar: parts[0]!, css };
}

/** The token behind the bar's colour, such as `--border`. */
function tokenOf(bar: Element, css: string): string {
  const values = [...bar.classList].flatMap((name) => {
    const rule = declarationsFor(css, `.${CSS.escape(name)}`);
    return rule.get("background-color") ?? rule.get("background") ?? [];
  });
  const token = /^var\((--[\w-]+)\)$/.exec(values.join(" "))?.[1];
  if (token === undefined) {
    throw new Error(`Expected one token colour, got "${values.join(" ")}"`);
  }
  return token;
}

describe("task 437 criterion 1: the grab bar is easy to see", () => {
  it.each(
    THEMES.flatMap((theme) =>
      SURFACES.map((surface) => [theme, surface] as const),
    ),
  )(
    "%s: its contrast with the %s surface is at least 3",
    async (theme, surface) => {
      for (const position of POSITIONS) {
        const { bar, css: both } = await show({ surface, position });
        const css = inTheme(both, theme);
        const colour = paint(css, bar);
        expect(isHex6(colour), `a solid colour, not ${colour}`).toBe(true);

        // What is behind it, and nothing on the way may fade it.
        let behind = "";
        for (
          let each: Element | null = bar;
          each !== null && behind === "";
          each = each.parentElement
        ) {
          expect(styleOf(css, each, "opacity") || "1").toMatch(/^(?:1|100%)$/);
          if (each !== bar) behind = paint(css, each);
        }
        const sheet = document.querySelector('[data-slot="sheet"]')!;
        expect(behind).toBe(paint(css, sheet));
        expect(
          contrastRatio(colour, behind),
          `${colour} on ${behind} at ${position}`,
        ).toBeGreaterThanOrEqual(3);
        cleanup();
      }
    },
  );

  it("the surfaces and themes measured above are four different colours", async () => {
    const seen = new Set<string>();
    for (const surface of SURFACES) {
      const { css } = await show({ surface });
      const sheet = document.querySelector('[data-slot="sheet"]')!;
      for (const theme of THEMES) seen.add(paint(inTheme(css, theme), sheet));
      cleanup();
    }
    expect([...seen].sort()).toEqual([
      "#121714",
      "#1e2621",
      "#eef3ef",
      "#ffffff",
    ]);
  });

  it("it is painted with a token, and not the quiet --border", async () => {
    const { bar, css } = await show();
    expect(tokenOf(bar, css)).not.toBe("--border");
  });

  it("DESIGN.md names that token where it describes the grab bar", async () => {
    const { bar, css } = await show();
    const token = tokenOf(bar, css);
    // A paragraph, a list item or a table row.
    const blocks = readWeb("DESIGN.md")
      .split(/\n\s*\n|\n(?=\s*(?:[-*]\s|\|))/)
      .map((block) => block.replace(/\s+/g, " "));
    expect(
      blocks.filter(
        (block) =>
          /\bgrab bar\b/i.test(block) &&
          new RegExp(`${token}(?![\\w-])`).test(block),
      ),
      `a block of DESIGN.md with "grab bar" and ${token}`,
    ).not.toEqual([]);
  });
});

describe("task 437 criterion 2: the grab bar keeps its size", () => {
  it.each(SURFACES)("it is 36 by 5px on the %s surface", async (surface) => {
    const { bar, css } = await show({ surface });
    expect(radiusPx(styleOf(css, bar, "width"))).toBe(36);
    expect(radiusPx(styleOf(css, bar, "height"))).toBe(5);
  });
});

describe("task 463: the focus ring of the grab button shows on any picture", () => {
  const cover = (
    <>
      <div data-slot="sheet-cover" />
      <h2>Eight places</h2>
    </>
  );
  const button = () =>
    document.querySelector<HTMLElement>('[data-slot="sheet-grab"]')!;

  it.each(
    THEMES.flatMap((theme) =>
      (["half", "full"] as const).map((position) => [theme, position] as const),
    ),
  )(
    "%s, %s: focused, it is filled with --card, on which the ring has a contrast of at least 3",
    async (theme, position) => {
      const { css: both } = await show({ position, header: cover });
      const css = inTheme(both, theme);
      expect(paint(css, button()), "at rest").toBe("");
      button().focus();
      const fill = paint(css, button());
      const { "--card": card, "--ring": ring } = Object.fromEntries(
        rootVariables(css),
      );
      expect(fill).toBe(card);
      expect(contrastRatio(ring!, fill)).toBeGreaterThanOrEqual(3);
    },
  );

  it.each([
    ["at peek, which hides the picture", { position: "peek", header: cover }],
    ["without a picture", {}],
  ] as const)("%s, focus does not fill it", async (_, props) => {
    const { css } = await show(props);
    button().focus();
    expect(paint(css, button())).toBe("");
  });
});
