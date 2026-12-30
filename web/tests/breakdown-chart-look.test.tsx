// @vitest-environment jsdom
//
// Task 241, criterion 6: on /explore the chosen bar and a "no value" bar can
// be told apart from the others without colour. The chart is drawn at a fixed
// width, because jsdom has no layout; how it looks is checked in a browser.
import { cleanup, render, screen, within } from "@testing-library/react";
import { cloneElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BreakdownChart,
  type ChartBar,
} from "@/components/explore/breakdown-chart";
import { Card } from "@/components/ui/card";
import { contrastRatio } from "./helpers/contrast";
import { resolveVars, rootVariables, THEMES } from "./helpers/design-css";
import { lookOf } from "./helpers/item-look";
import { readWeb } from "./helpers/repo";
import { faintTexts, textPairs } from "./helpers/text-contrast";

vi.mock("recharts", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ResponsiveContainer: ({
    children,
    height,
  }: {
    children: ReactElement<{ width: number; height: number }>;
    height: number;
  }) => cloneElement(children, { width: 800, height }),
}));

afterEach(cleanup);

const bar = (value: string, more: Partial<ChartBar> = {}): ChartBar => ({
  value,
  count: 5,
  href: `/explore?bar=${encodeURIComponent(value)}#rows`,
  placeholder: false,
  selected: false,
  ...more,
});

const WEIGHTS: Record<string, number> = {
  "font-normal": 400,
  "font-medium": 500,
  "font-semibold": 600,
  "font-bold": 700,
  "font-extrabold": 800,
};

/** The weight of the element holding the bar's label, inherited if unset. */
function labelWeight(link: HTMLElement, text: string): number {
  let element: Element | null = within(link).getByText(text);
  while (element !== null) {
    for (const name of element.classList) {
      const weight = WEIGHTS[name];
      if (weight !== undefined) return weight;
    }
    element = element.parentElement;
  }
  return 400;
}

function draw(bars: ChartBar[]) {
  const { container } = render(<BreakdownChart bars={bars} />);
  const shapes = [
    ...container.querySelectorAll(".recharts-bar-rectangle path"),
  ];
  expect(shapes).toHaveLength(bars.length);
  return bars.map((each, index) => ({
    shape: shapes[index]!,
    link: screen.getByRole("link", { name: `${each.value}: ${each.count}` }),
  }));
}

const BARS = [
  bar("wifi"),
  bar("Café ☕ 東京", { selected: true }),
  bar("a very long value ".repeat(12).trim(), { count: 1 }),
  bar("(none)", { placeholder: true }),
];

describe("criterion 6: bars are told apart without colour", () => {
  it('only a "no value" bar has a dashed outline', () => {
    const dashes = draw(BARS).map(({ shape }) =>
      shape.hasAttribute("stroke-dasharray"),
    );
    expect(dashes).toEqual([false, false, false, true]);
  });

  it('a chosen "no value" bar keeps its dash and is marked as chosen', () => {
    const [plain, chosen] = draw([
      bar("wifi"),
      bar("(unmatched)", { placeholder: true, selected: true }),
    ]);
    expect(chosen!.shape.hasAttribute("stroke-dasharray")).toBe(true);
    expect(chosen!.link.getAttribute("aria-current")).toBe("true");
    expect(plain!.link.hasAttribute("aria-current")).toBe(false);
  });

  it("the chosen bar's label is drawn heavier than the others", () => {
    // Task 409: Inter 400 to 700 are all loaded, so each weight is drawn.
    const weights = draw(BARS).map(({ link }, index) =>
      labelWeight(link, BARS[index]!.value),
    );
    expect(weights).toEqual([400, 600, 400, 400]);
  });

  it.each(THEMES)(
    "every bar has an outline of at least 3:1 on the card in %s",
    (theme) => {
      const css = readWeb("src/app/globals.css");
      const variables = rootVariables(css, theme);
      const card = variables.get("--card") ?? "";
      const faint = draw(BARS)
        .map(({ shape }) =>
          resolveVars(shape.getAttribute("stroke") ?? "", variables),
        )
        .filter((stroke) => contrastRatio(stroke, card) < 3);
      expect(faint).toEqual([]);
    },
  );
});

describe("task 412, criterion 6: chart labels are at least 4.5:1", () => {
  // On /explore the chart lies on a Card. A label stands beside its bar.
  it.each(THEMES)(
    "names, the note and the counts, on the card in %s",
    async (theme) => {
      const variables = rootVariables(readWeb("src/app/globals.css"), theme);
      const card = variables.get("--card") ?? "";
      const { container } = render(
        <Card>
          <BreakdownChart bars={BARS} />
        </Card>,
      );
      // The counts are SVG text, coloured by `fill`; the rest is HTML.
      const counts = [...container.querySelectorAll("svg text")];
      expect(counts.map((count) => count.textContent)).toEqual([
        "5",
        "5",
        "1",
        "5",
      ]);
      for (const count of counts) {
        const fill =
          (count as SVGElement).style.fill || count.getAttribute("fill") || "";
        expect(
          contrastRatio(resolveVars(fill, variables), card),
        ).toBeGreaterThanOrEqual(4.5);
      }
      const svg = container.querySelector("svg")!;
      svg.remove();
      const look = await lookOf(container.firstElementChild as HTMLElement);
      for (const hovered of [false, true]) {
        const pairs = textPairs(look, theme, hovered);
        expect(pairs).toHaveLength(BARS.length + 1);
        expect(new Set(pairs.map(({ ground }) => ground))).toEqual(
          new Set([card]),
        );
        expect(faintTexts(pairs)).toEqual([]);
      }
    },
  );
});
