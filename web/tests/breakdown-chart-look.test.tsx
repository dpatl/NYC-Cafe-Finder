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
import { contrastRatio } from "./helpers/contrast";
import { resolveVars, rootVariables } from "./helpers/design-css";
import { readWeb } from "./helpers/repo";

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

const variables = rootVariables(readWeb("src/app/globals.css"));
const colour = (value: string | null): string =>
  resolveVars(value ?? "", variables);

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

/** Only 400 and 600 are loaded: from 501 up a browser draws the 600 file. */
const drawnWeight = (weight: number): number => (weight > 500 ? 600 : 400);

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
    // With only 400 and 600 loaded, semibold beside bold looks the same.
    const weights = draw(BARS).map(({ link }, index) =>
      drawnWeight(labelWeight(link, BARS[index]!.value)),
    );
    expect(weights).toEqual([400, 600, 400, 400]);
  });

  it("every bar has an outline of at least 3:1 on the card", () => {
    const card = variables.get("--card") ?? "";
    const faint = draw(BARS)
      .map(({ shape }) => colour(shape.getAttribute("stroke")))
      .filter((stroke) => contrastRatio(stroke, card) < 3);
    expect(faint).toEqual([]);
  });
});
