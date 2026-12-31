// @vitest-environment jsdom
//
// Task 439: in dark, the floating sheet with the background surface has an edge
// that can be seen on the dark map and on a page of its own colour.
//
// Looked at in a real browser on 2026-12-31, over the live dark map: the edge
// was lost. Its median contrast was 1.04 at 390 x 844 and 1.09 at 1440 x 900.
// So criterion 2 applies. A darker shadow cannot mend it: pure black has a
// contrast of only 1.17 with the sheet. It takes a lighter line.
//
// The line may be a border, an outline or a sharp `box-shadow` ring, in any
// colour of the tokens; `helpers/sheet-edge.ts` reads all three. The card
// surface is free to have it or not, as the spec names the background surface.
//
// Not testable here: how it looks (criterion 1, by eye), and criterion 3, which
// is the checks themselves. Real data and writes: none, the sheet reads and
// stores nothing; the map's colours are those of the live style.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contrastRatio } from "./helpers/contrast";
import { compileCss, rootVariables } from "./helpers/design-css";
import { readWeb, webPath } from "./helpers/repo";
import {
  DESKTOP,
  type Device,
  documentCss,
  installDevice,
  loadSheet,
  PHONE,
  POSITIONS,
  removeDevice,
  type SheetProps,
} from "./helpers/sheet";
import {
  DARK_MAP,
  drawnAt,
  lowestContrast,
  over,
  readColour,
  ringsOf,
} from "./helpers/sheet-edge";

const LEAST = 1.5;

beforeEach(() => installDevice());
afterEach(() => {
  cleanup();
  removeDevice();
});

const globals = (): string => readWeb("src/app/globals.css");

async function darkBehind(): Promise<Record<string, string>> {
  const tokens = rootVariables(await compileCss(globals(), []), "dark");
  return { "page: --background": tokens.get("--background")!, ...DARK_MAP };
}

async function show(props: Partial<SheetProps> = {}) {
  const Sheet = await loadSheet();
  const { container } = render(
    <Sheet
      label="Cafes nearby"
      position="half"
      onPositionChange={() => {}}
      header={<h2>Eight places</h2>}
      {...props}
    >
      <a href="#one">One</a>
    </Sheet>,
  );
  const sheet = container.querySelector('[data-slot="sheet"]')!;
  return { sheet, css: await documentCss() };
}

// The sizes of criterion 1, the narrowest phone, and each side of 900px.
const DEVICES: Device[] = [
  PHONE,
  DESKTOP,
  { ...PHONE, width: 320, height: 568 },
  { ...DESKTOP, width: 899 },
  { ...DESKTOP, width: 900 },
];
const CASES = DEVICES.flatMap((device) =>
  POSITIONS.map((position) => ({ device, position, width: device.width })),
);

describe("criterion 2: the edge in dark, on the background surface", () => {
  it.each(CASES)(
    "at $width, $position: at least 1.5 with the page and every map area",
    async ({ device, position }) => {
      installDevice(device);
      const { sheet, css } = await show({ position });
      const { edges, surface } = drawnAt(css, sheet, "dark");
      expect(
        edges,
        "no border, outline or sharp ring goes round the sheet",
      ).not.toEqual([]);
      const behind = await darkBehind();
      const best = edges
        .map((edge) => ({ edge, ...lowestContrast(edge, surface, behind) }))
        .reduce((high, next) => (next.ratio > high.ratio ? next : high));
      expect(
        best.ratio,
        `${best.edge.kind} ${best.edge.colour} on ${best.place}`,
      ).toBeGreaterThanOrEqual(LEAST);
    },
  );

  it("is there when no surface is given, as on the home", async () => {
    const given = await show({ surface: "background" });
    const wanted = drawnAt(given.css, given.sheet, "dark");
    cleanup();
    const left = await show();
    expect(drawnAt(left.css, left.sheet, "dark")).toEqual(wanted);
    expect(wanted.edges).not.toEqual([]);
  });
});

describe("criterion 2: light is unchanged", () => {
  const SHADOW = "0 1px 2px rgb(0 0 0 / 0.08), 0 4px 16px rgb(0 0 0 / 0.12)";

  it.each(
    CASES.flatMap((each) =>
      (["background", "card"] as const).map((surface) => ({
        ...each,
        surface,
      })),
    ),
  )(
    "at $width, $position, $surface: no line, the same shadow and colour",
    async ({ device, position, surface }) => {
      installDevice(device);
      const { sheet, css } = await show({ position, surface });
      const drawn = drawnAt(css, sheet, "light");
      expect(drawn.edges).toEqual([]);
      // A see-through border would still move the content by its width.
      expect(drawn.borders).toEqual([0, 0, 0, 0]);
      expect(drawn.shadow.endsWith(SHADOW), drawn.shadow).toBe(true);
      expect(drawn.surface).toBe(
        { background: "#eef3ef", card: "#ffffff" }[surface],
      );
    },
  );
});

describe("criterion 1: the screenshots over the dark map", () => {
  // `home-docs.test.ts` checks that each is there once and has the right size.
  const OLD = {
    "home-390-dark":
      "f60377a2e55f4944f212e5319ffe61a43d4bb001c0cf3166b2937e8d45fdcd09",
    "home-1440-dark":
      "648140ad754c2a1e2f4bec300ee782e0546205de866c141d19e916b9ef4651f9",
  };
  it.each(Object.entries(OLD))(
    "%s.webp is taken again, with the edge",
    (name, old) => {
      const file = webPath("design/v2-home/screenshots", `${name}.webp`);
      const hash = createHash("sha256").update(readFileSync(file));
      expect(hash.digest("hex")).not.toBe(old);
    },
  );
});

describe("DESIGN.md", () => {
  it('"Floating sheet" says what the edge is in dark', () => {
    const section = readWeb("DESIGN.md")
      .split(/^## /m)
      .find((part) => part.startsWith("Floating sheet"));
    expect(section).toMatch(/\bdark\b/i);
  });
});

// The reader itself, or the checks above could pass on nothing.
describe("the edge reader", () => {
  async function read(classes: string, theme: "light" | "dark" = "dark") {
    const { container } = render(
      <div className={`bg-background shadow-float ${classes}`} />,
    );
    const drawn = drawnAt(
      await documentCss(),
      container.firstElementChild!,
      theme,
    );
    const behind = await darkBehind();
    return {
      ...drawn,
      ratios: drawn.edges.map(
        (edge) => lowestContrast(edge, drawn.surface, behind).ratio,
      ),
    };
  }

  it.each([
    ["dark:ring-1 dark:ring-input", "ring"],
    ["dark:ring-1 dark:ring-input dark:ring-inset", "inset ring"],
    ["dark:border dark:border-input", "border"],
    ["dark:outline dark:outline-input", "outline"],
    ["dark:shadow-[0_0_0_1px_var(--input)]", "ring"],
  ])("%s is a line that can be seen, in dark only", async (classes, kind) => {
    const dark = await read(classes);
    expect(dark.edges).toEqual([{ kind, px: 1, colour: "#748279" }]);
    expect(dark.ratios[0]).toBeGreaterThanOrEqual(LEAST);
    cleanup();
    expect((await read(classes, "light")).edges).toEqual([]);
  });

  it.each([
    ["", "nothing but the shadow"],
    ["dark:shadow-sheet", "another blurred shadow"],
    ["dark:border-t dark:border-input", "one side"],
    ["dark:ring-1 dark:ring-transparent", "a see-through ring"],
    ["dark:border dark:border-input dark:border-none", "a border of no style"],
  ])("%j is no line: %s", async (classes) => {
    expect((await read(classes)).edges).toEqual([]);
  });

  it.each([
    ["dark:ring-1 dark:ring-background", "the page's own colour"],
    ["dark:ring-1 dark:ring-input/10", "a line that is nearly see-through"],
    ["dark:border dark:border-input/10", "a border that is"],
    ["dark:ring-1 dark:ring-border", "too low over water and parks"],
  ])("%s is a line, but too faint: %s", async (classes) => {
    const { ratios } = await read(classes);
    expect(ratios).toHaveLength(1);
    expect(ratios[0]).toBeLessThan(LEAST);
  });

  it("a ring in both themes is seen in light too", async () => {
    expect((await read("ring-1 ring-input", "light")).edges).toHaveLength(1);
  });

  it("reads colours, and refuses those it cannot", () => {
    expect(over("#ffffff80", "#000000")).toBe("#808080");
    expect(over("rgb(255 255 255 / 50%)", "#000000")).toBe("#808080");
    expect(over("#fff", "#000000")).toBe("#ffffff");
    for (const bad of ["", " ", "white", "currentcolor", "#ff", "var(--x)"]) {
      expect(() => readColour(bad), bad).toThrow(/Cannot read/);
    }
  });

  it("a blurred, moved or shrunken layer is no ring", () => {
    for (const layer of [
      "0 0 1px 1px #fff",
      "0 1px 0 1px #fff",
      "0 0 0 -1px #fff",
      "0 0 #0000",
    ]) {
      expect(ringsOf(layer), layer).toEqual([]);
    }
  });

  it("no shadow, however dark, gives the sheet an edge of 1.5", async () => {
    const page = (await darkBehind())["page: --background"]!;
    expect(contrastRatio(page, "#000000")).toBeLessThan(LEAST);
  });
});
