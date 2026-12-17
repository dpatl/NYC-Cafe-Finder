// Brings the `/map` cafe panel into view after a marker tap (task 174, UX
// check). Client safe; renders nothing.
//
// The map changes the URL with `scroll: false` (task 173), so on a phone,
// where the panel sits under the map, a tap selected a cafe whose panel was
// off screen. When the selected cafe changes after mount and the layout is
// stacked (narrower than Tailwind's `lg`, where the panel moves beside the
// map), this scrolls the panel heading into view if it is not already fully
// visible, and moves focus to it so screen readers announce the cafe. At `lg`
// and wider nothing moves and focus stays on the map.
//
// On the first render (a page opened with `?cafe=` in the URL, a reload, or
// back/forward) nothing happens: the page opens at the top as linked, and the
// browser's own scroll restoration is not fought.
"use client";

import { useEffect, useRef } from "react";

/** Tailwind 4's default `lg` breakpoint, where the panel sits beside the map. */
export const WIDE_LAYOUT_QUERY = "(min-width: 64rem)";

function isWideLayout(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia(WIDE_LAYOUT_QUERY).matches
  );
}

function fullyVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return rect.top >= 0 && rect.bottom <= window.innerHeight;
}

export function PanelIntoView({
  selectedId,
  headingId,
}: {
  selectedId: number | null;
  headingId: string;
}) {
  const previous = useRef(selectedId);
  useEffect(() => {
    if (previous.current === selectedId) return;
    previous.current = selectedId;
    if (selectedId === null || isWideLayout()) return;
    const heading = document.getElementById(headingId);
    if (heading === null) return;
    if (!fullyVisible(heading)) {
      heading.scrollIntoView({ block: "start" });
    }
    heading.focus({ preventScroll: true });
  }, [selectedId, headingId]);
  return null;
}
