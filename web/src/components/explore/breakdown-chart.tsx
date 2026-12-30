"use client";

import Link from "next/link";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { BAR_TEST_ID, displayValue } from "./explore-url";

export interface ChartBar {
  value: string;
  count: number;
  /** The address that lists the rows behind this bar, on the rows anchor. */
  href: string;
  /** A "no value" bucket such as `(none)`: drawn dashed and muted. */
  placeholder: boolean;
  /** The bar whose rows are on screen. */
  selected: boolean;
}

// The chart is laid out in fixed rows so that it grows with the number of
// bars (the attribute chart has about 19) and so that the HTML row links sit
// exactly on the SVG bars: with both axes hidden and no vertical margin,
// Recharts gives each bar a band of `height / bars.length` = ROW_HEIGHT.
// This holds only while the container is wider than LABEL_WIDTH + COUNT_WIDTH
// (296px), which leaves the plot some width. On a phone there is very little:
// at a page width of 390px, in a real browser, the bars are still drawn but
// are only about 5 to 13px wide, so there the counts and the row links with
// the bucket names carry the comparison.
const ROW_HEIGHT = 32;
const BAR_SIZE = 18;
/** Left of the plot: the bucket names, as HTML so long ones can be cut. */
const LABEL_WIDTH = 224;
/** Right of the plot: room for the count after the longest bar. */
const COUNT_WIDTH = 72;

/**
 * Horizontal bar chart of the buckets, one bar each with its count.
 *
 * Recharts draws the bars and the counts. Over each bar's row lies a link
 * (`data-explore-bar`, `data-testid="bucket-bar"`, named "<value>: <count>")
 * that also shows the bucket name. So a click anywhere on a row, the bar
 * included, and Enter on the focused row go to the same address, and the SVG
 * itself is hidden from assistive technology. That address ends in the rows
 * anchor, so the rows scroll into view, and if the focus is on a bar link (a
 * newly chosen bar) it follows to their heading (`RowsHeading`). Each bar is
 * labelled directly, so there is no axis and no tooltip.
 *
 * Colours are design tokens: `--accent` bars with an `--input` outline, the
 * chosen bar in `--primary`, placeholder buckets in `--muted` with a dashed
 * outline.
 */
export function BreakdownChart({ bars }: { bars: readonly ChartBar[] }) {
  const height = bars.length * ROW_HEIGHT;
  const data = bars.map((bar, index) => ({
    row: String(index),
    count: bar.count,
  }));
  return (
    <div className="flex flex-col gap-3">
      <div className="relative" style={{ height }}>
        <div aria-hidden="true" className="absolute inset-0">
          <ResponsiveContainer width="100%" height={height}>
            <BarChart
              data={data}
              layout="vertical"
              accessibilityLayer={false}
              margin={{
                top: 0,
                right: COUNT_WIDTH,
                bottom: 0,
                left: LABEL_WIDTH,
              }}
            >
              <XAxis type="number" hide domain={[0, "dataMax"]} />
              <YAxis type="category" dataKey="row" hide />
              <Bar
                dataKey="count"
                barSize={BAR_SIZE}
                minPointSize={3}
                radius={[0, 4, 4, 0]}
                strokeWidth={2}
                isAnimationActive={false}
              >
                {bars.map((bar, index) => (
                  <Cell
                    key={index}
                    fill={
                      bar.selected
                        ? "var(--primary)"
                        : bar.placeholder
                          ? "var(--muted)"
                          : "var(--accent)"
                    }
                    stroke={
                      bar.placeholder
                        ? "var(--muted-foreground)"
                        : "var(--input)"
                    }
                    strokeDasharray={bar.placeholder ? "4 3" : undefined}
                  />
                ))}
                <LabelList
                  dataKey="count"
                  position="right"
                  offset={8}
                  formatter={(count: unknown) =>
                    typeof count === "number"
                      ? count.toLocaleString("en-US")
                      : String(count)
                  }
                  style={{
                    fill: "var(--foreground)",
                    fontFamily: "var(--font-code)",
                    fontSize: 13,
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ol className="absolute inset-0">
          {bars.map((bar) => (
            <li key={bar.value} style={{ height: ROW_HEIGHT }}>
              <Link
                data-explore-bar=""
                data-testid={BAR_TEST_ID}
                href={bar.href}
                aria-label={`${bar.value}: ${bar.count}`}
                aria-current={bar.selected ? "true" : undefined}
                title={`${displayValue(bar.value)}: ${bar.count.toLocaleString("en-US")}`}
                className={cn(
                  "flex h-full items-center rounded-md text-sm outline-none hover:ring-2 hover:ring-border/40 hover:ring-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  bar.selected &&
                    "ring-2 ring-input ring-inset hover:ring-input",
                )}
              >
                <span
                  style={{ width: LABEL_WIDTH }}
                  className={cn(
                    "truncate px-3 text-right",
                    bar.selected ? "font-semibold" : "font-normal",
                    bar.placeholder && "text-muted-foreground italic",
                  )}
                >
                  {displayValue(bar.value)}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
      {bars.some((bar) => bar.placeholder) ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            aria-hidden="true"
            className="inline-block h-3 w-6 shrink-0 rounded-sm border border-dashed border-muted-foreground bg-muted"
          />
          Dashed bars count rows with no value. They are listed last, whatever
          their size.
        </p>
      ) : null}
    </div>
  );
}
