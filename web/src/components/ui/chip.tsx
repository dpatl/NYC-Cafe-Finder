// Task 413: the filter chip of redesign v2, a toggle. The caller owns the state:
// a click only calls `onClick`. With `asChild` the chip is the child link.
"use client";

import { Slot, Slottable } from "@radix-ui/react-slot";
import type { ComponentProps, MouseEvent } from "react";
import { cn } from "@/lib/utils";

// The ::after is the 44px tap area: 4px above and below, nothing at the sides.
const BASE =
  "relative inline-flex h-9 shrink-0 items-center justify-center gap-[3px] rounded-full px-2 text-[13.5px] whitespace-nowrap shadow-float transition-colors outline-none after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-disabled:opacity-50 min-[900px]:px-4";
const OFF = "bg-card font-medium text-card-foreground";
// The ring and the fill are one green, so the ring stands off the fill.
const ON =
  "bg-primary font-semibold text-primary-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Keeps a disabled link where it is, and its handlers quiet. */
function stop(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
}

export function Chip({
  pressed,
  asChild = false,
  disabled = false,
  onClick,
  className,
  children,
  ...props
}: ComponentProps<"button"> & {
  /** Whether the filter is on. */
  pressed: boolean;
  /** The one child, a link, is drawn as the chip. */
  asChild?: boolean;
}) {
  const Comp = asChild ? Slot : "button";
  // A link cannot take `aria-pressed` or `disabled`.
  const state = asChild
    ? {
        "aria-current": pressed ? (true as const) : undefined,
        "aria-disabled": disabled || undefined,
        onClickCapture: disabled ? stop : undefined,
      }
    : { type: "button" as const, "aria-pressed": pressed, disabled };
  return (
    <Comp
      {...props}
      {...state}
      data-slot="chip"
      className={cn(BASE, pressed ? ON : OFF, className)}
      onClick={disabled ? undefined : onClick}
    >
      {pressed && (
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0"
        >
          <path d="m4 12.5 5 5L20 6.5" />
        </svg>
      )}
      <Slottable>{children}</Slottable>
    </Comp>
  );
}
