// @vitest-environment jsdom
//
// Task 415: what the real-browser check of design system v2 found wrong, in the
// parts that jsdom and the CSS compiler can see.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DesignSamplesPage from "@/app/admin/design/page";
import { contrastRatio } from "./helpers/contrast";
import {
  compileCss,
  declarationsFor,
  resolveVars,
  rootVariables,
  THEMES,
} from "./helpers/design-css";
import { lookOf, plainStyles } from "./helpers/item-look";
import { readWeb } from "./helpers/repo";

vi.mock("server-only", () => ({}));

afterEach(cleanup);

const globals = (): string => readWeb("src/app/globals.css");

describe("body text", () => {
  it("is the body size of the type scale, as in the mockup (15px)", async () => {
    const css = await compileCss(globals(), []);
    const body = declarationsFor(css, "body");
    const variables = rootVariables(css);
    const size = body.get("font-size") ?? "";
    expect(resolveVars(size, variables)).toBe("0.9375rem");
  });
});

describe("/admin/design", () => {
  const colourSwatches = (page: Element): Element[] => [
    ...page.querySelector("ul")!.children,
  ];

  it("writes each colour's name in text that can be read on it", async () => {
    const page = render(<DesignSamplesPage />).container;
    const low: string[] = [];
    for (const swatch of colourSwatches(page)) {
      const look = await lookOf(swatch as HTMLElement);
      const styles = plainStyles(look, swatch);
      for (const theme of THEMES) {
        const variables = rootVariables(await compileCss(globals(), []), theme);
        const colour = (property: string): string =>
          resolveVars(styles.get(property) ?? "", variables);
        const ratio = contrastRatio(
          colour("color"),
          colour("background-color"),
        );
        if (ratio < 4.5) {
          low.push(`${swatch.textContent} ${theme} ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(colourSwatches(page).length).toBeGreaterThan(10);
    expect(low).toEqual([]);
  });

  it("keeps the samples clear of the side-panel sheet on a wide window", () => {
    const page = render(<DesignSamplesPage />).container;
    // The panel is 408px wide, 20px from the window's edge (sheet.tsx).
    expect(page.firstElementChild!.classList).toContain("wide:pl-104");
  });
});
