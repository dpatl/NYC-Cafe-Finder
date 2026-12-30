"use client";

// Task 414: the floating sheet of design system v2 (DESIGN.md, "Floating
// sheet"). Below 900px a sheet over the bottom of the window with three
// heights, which the grab bar and header drag; from 900px a side panel.

import { X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type UIEventHandler,
} from "react";
import { cn } from "@/lib/utils";

export type SheetPosition = "peek" | "half" | "full";

const ORDER: readonly SheetPosition[] = ["peek", "half", "full"];

// The same width as `--breakpoint-wide` in globals.css.
const WIDE = "(min-width: 56.25rem)";

// A position's "reach" is how far its top edge is from the window's bottom:
// the sheet's own height and the 8px gap under it.
const PEEK_REACH = 104;
const FULL_GAP = 10;

/** Pixels a press may move and still be a tap. */
const SLOP = 6;
/** Pixels per millisecond at let-go from which a drag is a flick. */
const FLICK_SPEED = 0.4;
/** How far back the speed is read, so that a finger at rest has none. */
const FLICK_WINDOW = 100;

interface Sample {
  y: number;
  time: number;
}

function subscribeWide(changed: () => void): () => void {
  const list = window.matchMedia?.(WIDE);
  list?.addEventListener("change", changed);
  return () => list?.removeEventListener("change", changed);
}
const isWide = (): boolean => window.matchMedia?.(WIDE).matches ?? false;
// The server cannot know; the classes lay out both widths without it.
const serverWide = (): boolean => false;

function reaches(halfHeight: number): Record<SheetPosition, number> {
  const full = window.innerHeight - FULL_GAP;
  return { peek: PEEK_REACH, half: Math.min(halfHeight, full), full };
}

/** Where a drag from `start`, let go at `reach` and `speed` (up), comes to rest. */
function settle(
  stops: Record<SheetPosition, number>,
  start: SheetPosition,
  reach: number,
  speed: number,
): SheetPosition {
  if (speed >= FLICK_SPEED) {
    return ORDER.find((each) => stops[each] > reach) ?? "full";
  }
  if (speed <= -FLICK_SPEED) {
    return ORDER.findLast((each) => stops[each] < reach) ?? "peek";
  }
  const far = (each: SheetPosition) => Math.abs(stops[each] - reach);
  return ORDER.reduce(
    (best, each) => (far(each) < far(best) ? each : best),
    start,
  );
}

export interface SheetProps {
  /** Names the region. */
  label: string;
  position: SheetPosition;
  onPositionChange: (position: SheetPosition) => void;
  /** What shows at every height; dragging it moves the sheet. */
  header: ReactNode;
  children: ReactNode;
  surface?: "background" | "card";
  /** Gives the sheet a Close button. */
  onClose?: () => void;
  /** Height of `half` in pixels, on a phone. */
  halfHeight?: number;
  /** Pixels from the top of the window, from 900px up. */
  top?: number;
  /** The part that scrolls, under the header. */
  contentRef?: Ref<HTMLDivElement>;
  onContentScroll?: UIEventHandler<HTMLDivElement>;
}

export function Sheet({
  label,
  position,
  onPositionChange,
  header,
  children,
  surface = "background",
  onClose,
  halfHeight = 478,
  top = 20,
  contentRef,
  onContentScroll,
}: SheetProps) {
  const wide = useSyncExternalStore(subscribeWide, isWide, serverWide);
  /** The reach under the finger; null when nothing is being dragged. */
  const [dragReach, setDragReach] = useState<number | null>(null);
  const endDrag = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  const latest = useRef({ position, onPositionChange, halfHeight });
  useLayoutEffect(() => {
    latest.current = { position, onPositionChange, halfHeight };
  });
  useEffect(() => () => endDrag.current?.(), []);

  const hidden = position === "peek" && dragReach === null;

  function press(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || isWide()) return;
    const field = "input, textarea, select, [contenteditable]";
    if ((event.target as Element).closest(field)) return;
    endDrag.current?.();
    dragged.current = false;

    const handle = event.currentTarget;
    const id = event.pointerId;
    const from = event.clientY;
    const start = latest.current.position;
    let samples: Sample[] = [{ y: from, time: event.timeStamp }];
    let reach: number | null = null;

    const follow = (y: number): number => {
      const stops = reaches(latest.current.halfHeight);
      return Math.min(
        stops.full,
        Math.max(stops.peek, stops[start] + from - y),
      );
    };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== id) return;
      // A mouse let go where no `pointerup` reached the page.
      if (next.buttons === 0) return stop();
      if (reach === null) {
        if (Math.abs(next.clientY - from) <= SLOP) return;
        // Only now: capturing at the press would take a tap from its button.
        handle.setPointerCapture?.(id);
        dragged.current = true;
      }
      samples = [
        ...samples.filter(
          ({ time }) => next.timeStamp - time <= FLICK_WINDOW * 2,
        ),
        { y: next.clientY, time: next.timeStamp },
      ];
      reach = follow(next.clientY);
      setDragReach(reach);
    };
    const release = (last: PointerEvent) => {
      if (last.pointerId !== id) return;
      stop();
      if (reach === null) return;
      const since = samples.find(
        ({ time }) => last.timeStamp - time <= FLICK_WINDOW,
      );
      const speed =
        since && last.timeStamp > since.time
          ? (since.y - last.clientY) / (last.timeStamp - since.time)
          : 0;
      const {
        halfHeight,
        position: current,
        onPositionChange,
      } = latest.current;
      const next = settle(
        reaches(halfHeight),
        start,
        follow(last.clientY),
        speed,
      );
      if (next !== current) onPositionChange(next);
    };
    const cancel = (last: PointerEvent) => {
      if (last.pointerId === id) stop();
    };
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", cancel);
      endDrag.current = null;
      setDragReach(null);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", cancel);
    endDrag.current = stop;
  }

  // The click that ends a drag is not a tap. A key's click has no `detail`.
  function swallowClick(event: MouseEvent) {
    if (!dragged.current || event.detail === 0) return;
    dragged.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function cycle() {
    onPositionChange(ORDER[(ORDER.indexOf(position) + 1) % ORDER.length]!);
  }

  function step(event: KeyboardEvent) {
    const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (by === undefined) return;
    // Also at the ends, where the page would scroll instead.
    event.preventDefault();
    const next = ORDER[ORDER.indexOf(position) + by];
    if (next !== undefined) onPositionChange(next);
  }

  const reach =
    dragReach !== null
      ? `${dragReach}px`
      : {
          peek: `${PEEK_REACH}px`,
          half: `${halfHeight}px`,
          full: "100dvh",
        }[position];

  return (
    <section
      aria-label={label}
      data-slot="sheet"
      data-position={position}
      style={
        { "--sheet-reach": reach, "--sheet-top": `${top}px` } as CSSProperties
      }
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden text-card-foreground shadow-float",
        surface === "card" ? "bg-card" : "bg-background",
        // Phone: 8px clear of the edges, or the safe area where that is more.
        "right-[max(0.5rem,env(safe-area-inset-right))] bottom-(--sheet-gap) left-[max(0.5rem,env(safe-area-inset-left))] rounded-3xl [--sheet-gap:max(0.5rem,env(safe-area-inset-bottom))]",
        "h-[min(var(--sheet-reach)-var(--sheet-gap),100dvh-var(--sheet-gap)-max(10px,env(safe-area-inset-top)))]",
        // From 900px: a panel as tall as its content, 20px above the bottom.
        "wide:top-(--sheet-top) wide:right-auto wide:bottom-auto wide:left-5 wide:h-auto wide:max-h-[calc(100dvh-var(--sheet-top)-1.25rem)] wide:w-102 wide:rounded-2xl",
        dragReach === null
          ? "transition-[height] duration-(--duration-sheet) ease-standard"
          : "transition-none",
      )}
    >
      <div
        onPointerDown={press}
        onClickCapture={swallowClick}
        onDragStart={(event) => event.preventDefault()}
        className="flex-none max-wide:touch-none max-wide:select-none"
      >
        <button
          type="button"
          data-slot="sheet-grab"
          aria-label={`Change sheet height, now ${position}`}
          onClick={cycle}
          onKeyDown={step}
          className="mx-auto flex h-6 w-24 cursor-grab justify-center rounded-full pt-1.75 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset wide:hidden"
        >
          <span className="h-1.25 w-9 rounded-full bg-border" />
        </button>
        <div className={cn(onClose && "pr-14")}>{header}</div>
      </div>
      <div
        ref={contentRef}
        onScroll={onContentScroll}
        inert={hidden && !wide}
        className={cn(
          // The scroll padding keeps the focus ring of a link whole when the Tab
          // key scrolls that link into view.
          "min-h-0 flex-auto scroll-py-1.5 overflow-y-auto overscroll-contain",
          // Gone once the sheet has come down to peek, back at once.
          hidden &&
            "max-wide:invisible max-wide:transition-[visibility] max-wide:duration-(--duration-sheet)",
        )}
      >
        {children}
      </div>
      {onClose && (
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="group absolute top-3 right-3 flex size-11 items-center justify-center rounded-full outline-none"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-card text-card-foreground shadow-float group-focus-visible:ring-2 group-focus-visible:ring-ring">
            <X aria-hidden className="size-4" />
          </span>
        </button>
      )}
    </section>
  );
}
