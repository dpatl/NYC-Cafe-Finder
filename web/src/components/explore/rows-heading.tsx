"use client";

import { useEffect, useRef } from "react";
import { BAR_TEST_ID, ROWS_ANCHOR } from "./explore-url";

/**
 * The heading of the rows behind the chosen bar. It carries the rows anchor
 * and can take the focus, so an in-page link to the anchor puts the focus on
 * it as well as scrolling to it.
 *
 * A bar is, in effect, a link to these rows: its address ends in the rows
 * anchor, so the page scrolls here. When the rows of a newly chosen bar
 * arrive and the focus is still on a bar, the focus follows to this heading,
 * as it would after an in-page link: a screen reader reads the heading and
 * Tab goes on into the rows. Nothing else (a page load, a filter, paging)
 * moves the focus.
 */
export function RowsHeading({
  value,
  children,
}: {
  /** The chosen bar's value: a new one is a newly chosen bar. */
  value: string;
  children: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.dataset.testid === BAR_TEST_ID
    ) {
      // The router does the scrolling, to the rows anchor.
      heading.current?.focus({ preventScroll: true });
    }
  }, [value]);
  return (
    <h2
      ref={heading}
      id={ROWS_ANCHOR}
      tabIndex={-1}
      className="scroll-mt-4 rounded-sm text-xl font-extrabold tracking-tight whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </h2>
  );
}
