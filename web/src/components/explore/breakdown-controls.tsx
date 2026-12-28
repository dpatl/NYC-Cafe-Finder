"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import {
  ROW_SETS,
  type DimensionKey,
  type RowSet,
} from "@/lib/breakdown/dimensions";
import { cn } from "@/lib/utils";
import {
  displayValue,
  exploreHref,
  isPlaceholder,
  withFilterToggled,
  withRowSet,
  type ExploreQuery,
} from "./explore-url";

export interface DimensionChoice {
  key: DimensionKey;
  label: string;
  /** Every value to offer as a filter, in display order. */
  values: readonly string[];
}

interface BreakdownControlsProps {
  /** The query on screen, as parsed from the URL. */
  query: ExploreQuery;
  /** The chosen bar, kept when a filter changes. */
  bar: string | null;
  /** The dimensions of the query's row set, in display order. */
  dimensions: readonly DimensionChoice[];
  /** Rows in each row set, unfiltered. */
  counts: Record<RowSet, number>;
}

const ROW_SET_LABELS: Record<RowSet, string> = {
  cafes: "Cafes",
  mentions: "Mentions",
};

// A fixed id, not `useId`: there is one group-by menu on the page.
const GROUP_BY_ID = "explore-group-by";

/**
 * Row set, grouping and filters of the explore page. Nothing is kept here: a
 * change goes to the URL, and the server renders the chart that URL describes.
 *
 * A tick or a new grouping shows at once (`useOptimistic`) and falls back to
 * the URL's query as soon as the navigation it started has finished. The
 * controls are never remounted and the router is told not to scroll, so the
 * page stays where it is and the focus stays on the control just used.
 */
export function BreakdownControls({
  query,
  bar,
  dimensions,
  counts,
}: BreakdownControlsProps) {
  const router = useRouter();
  // `shown` is `query` except while a change made here is on its way.
  const [shown, setShown] = useOptimistic(query);
  const [, startTransition] = useTransition();
  const filtered = dimensions.some(
    (dimension) => (query.filters[dimension.key] ?? []).length > 0,
  );

  /** Shows `next` now and asks the server for its page, without scrolling. */
  function go(next: ExploreQuery, keptBar: string | null) {
    startTransition(() => {
      setShown(next);
      router.push(exploreHref(next, keptBar), { scroll: false });
    });
  }

  return (
    <section aria-label="Chart controls" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-6">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-bold">Rows</span>
          <nav
            aria-label="Row set"
            className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted p-1 text-muted-foreground"
          >
            {ROW_SETS.map((rowSet) => {
              const current = rowSet === query.rowSet;
              return (
                <Link
                  key={rowSet}
                  href={exploreHref(
                    current ? query : withRowSet(query, rowSet),
                  )}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-bold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-muted",
                    current && "bg-primary text-primary-foreground",
                  )}
                >
                  {ROW_SET_LABELS[rowSet]}{" "}
                  <span className="font-mono">
                    {counts[rowSet].toLocaleString("en-US")}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={GROUP_BY_ID} className="text-xs font-bold">
            Group by
          </label>
          <NativeSelect
            id={GROUP_BY_ID}
            className="w-48"
            value={shown.groupBy}
            onChange={(event) => {
              const chosen = dimensions.find(
                (dimension) => dimension.key === event.target.value,
              );
              if (chosen === undefined) return;
              go({ ...shown, groupBy: chosen.key }, null);
            }}
          >
            {dimensions.map((dimension) => (
              <option key={dimension.key} value={dimension.key}>
                {dimension.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {filtered ? (
          <Button variant="outline" asChild>
            <Link href={exploreHref({ ...query, filters: {} }, bar)}>
              Clear filters
            </Link>
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col gap-3">
        {dimensions.map((dimension) => {
          const wanted = shown.filters[dimension.key] ?? [];
          return (
            <fieldset key={dimension.key} className="text-sm">
              {/* The legend floats so the values wrap in a column beside it. */}
              <legend className="float-left w-32 pt-0.5 text-xs font-bold">
                {dimension.label}
              </legend>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {dimension.values.map((value) => (
                  <label
                    key={value}
                    className={cn(
                      "inline-flex items-center gap-1.5",
                      isPlaceholder(query, dimension.key, value) &&
                        "text-muted-foreground italic",
                    )}
                  >
                    <input
                      type="checkbox"
                      value={value}
                      checked={wanted.includes(value)}
                      onChange={() =>
                        go(withFilterToggled(shown, dimension.key, value), bar)
                      }
                      className="size-4 rounded-sm accent-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {displayValue(value)}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
    </section>
  );
}
