// Task 455: the row of filter chips, under the search bar on a phone and right
// of it from 900px. What the typed search says beyond the fixed chips stands
// first; a press removes it. Without scripts the row is not shown, since a chip
// cannot work then. The last chip, "Near me" (task 458), filters nothing.
"use client";

import { useLayoutEffect, useRef, type FocusEvent } from "react";
import { Chip } from "@/components/ui/chip";
import type { ChipsOn, StoredChip } from "@/lib/home/home-state";

const FIXED: ReadonlyArray<readonly [StoredChip, string]> = [
  ["wifi", "Wi-Fi"],
  ["outlets", "Outlets"],
  ["quiet", "Quiet"],
  ["open", "Open now"],
];

interface ChipRowProps {
  on: ChipsOn["on"];
  extra: ChipsOn["extra"];
  onToggle: (chip: StoredChip) => void;
  onRemove: (key: string) => void;
  /** The map is centered on the visitor. */
  near: boolean;
  /** The browser has been asked, and has not answered. */
  locating: boolean;
  onNear: () => void;
}

export function ChipRow({
  on,
  extra,
  onToggle,
  onRemove,
  near,
  locating,
  onNear,
}: ChipRowProps) {
  const row = useRef<HTMLDivElement>(null);
  /** A focused chip that was pressed away, and where it stood. */
  const removed = useRef<{ chip: Element; index: number } | null>(null);

  // Its focus goes to the chip now in its place, not to the page body.
  useLayoutEffect(() => {
    const gone = removed.current;
    if (gone === null || gone.chip.isConnected) return;
    removed.current = null;
    const chips = row.current?.querySelectorAll("button");
    chips?.[Math.min(gone.index, chips.length - 1)]?.focus();
  });

  return (
    // The padding keeps shadows and focus rings whole inside the scrolling row.
    <div
      ref={row}
      role="group"
      aria-label="Filters"
      // Keyboard focus only: a tap focuses before its click, and a chip that
      // moved in between would not get the click.
      onFocus={({ target }: FocusEvent) => {
        if (!target.matches(":focus-visible")) return;
        target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }}
      className="fixed top-[calc(max(0.75rem,env(safe-area-inset-top))+3.25rem)] left-0 z-30 flex w-max max-w-full touch-pan-x scroll-px-2.5 [scrollbar-width:none] gap-2 overflow-x-auto overscroll-x-contain px-2.5 py-2 wide:top-5 wide:left-109 wide:max-w-[calc(100%-27.25rem)] [@media(scripting:none)]:hidden [&::-webkit-scrollbar]:hidden"
    >
      {extra.map(({ kind, key, label }, index) => (
        <Chip
          key={`${kind} ${key}`}
          pressed
          aria-label={`${label}, remove`}
          onClick={(event) => {
            const chip = event.currentTarget;
            if (document.activeElement === chip) {
              removed.current = { chip, index };
            }
            onRemove(key);
          }}
        >
          {label}
        </Chip>
      ))}
      {FIXED.map(([key, label]) => (
        <Chip key={key} pressed={on[key]} onClick={() => onToggle(key)}>
          {label}
        </Chip>
      ))}
      {/* Not `disabled`: it keeps the focus while it waits. */}
      <Chip
        pressed={near}
        aria-disabled={locating || undefined}
        aria-busy={locating || undefined}
        onClick={onNear}
      >
        {locating ? "Locating…" : "Near me"}
      </Chip>
    </div>
  );
}
