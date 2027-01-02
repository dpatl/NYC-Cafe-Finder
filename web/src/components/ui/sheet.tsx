"use client";

// Task 414: the floating sheet of design system v2 (DESIGN.md, "Floating
// sheet"). Below 900px a sheet over the bottom of the window with three
// heights, which the grab bar and header drag; from 900px a side panel.

import { X } from "lucide-react";
import Link from "next/link";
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
// the sheet's own height and the gap under it, which is 8px or the phone's
// safe area where that is more.
/** Height of `peek` in pixels, unless the grab bar and header need more. */
const PEEK_HEIGHT = 96;
const MIN_GAP = 8;
const FULL_GAP = 10;

/** Pixels a press may move and still be a tap. */
const SLOP = 6;
/** Pixels per millisecond at let-go from which a drag is a flick. */
const FLICK_SPEED = 0.4;
/** How far back the speed is read, so that a finger at rest has none. */
const FLICK_WINDOW = 100;

/** The Close control: 32px drawn, 44px to tap. */
const CLOSE =
  "group absolute top-3 right-3 flex size-11 items-center justify-center rounded-full outline-none";
const CLOSE_FACE =
  "flex size-8 items-center justify-center rounded-full bg-card text-card-foreground shadow-float group-focus-visible:ring-2 group-focus-visible:ring-ring";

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

function reaches(
  sheet: Element,
  peekHeight: number,
  halfHeight: number,
): Record<SheetPosition, number> {
  // The gap is CSS (`env()`), so it is read from the drawn sheet.
  const gap = parseFloat(window.getComputedStyle(sheet).bottom) || MIN_GAP;
  const full = window.innerHeight - FULL_GAP;
  const peek = Math.min(peekHeight + gap, full);
  return { peek, half: Math.min(Math.max(halfHeight, peek), full), full };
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
  /**
   * What shows at every height; dragging it moves the sheet. A part of it with
   * `data-slot="sheet-cover"` (a picture, task 463) shows above the rest, under
   * the grab bar and Close, but not at peek.
   */
  header: ReactNode;
  children: ReactNode;
  surface?: "background" | "card";
  /** Gives the sheet a Close button. */
  onClose?: () => void;
  /** Gives it a Close link instead, which also works without scripts. */
  closeHref?: string;
  /** Height of `half` in pixels, on a phone. */
  halfHeight?: number;
  /** `half` is only as high as the header and content, at most `halfHeight`. */
  fitContent?: boolean;
  /** How far the resting sheet reaches up a phone; not said at `full`. */
  onRestReach?: (px: number) => void;
  /** Says it at `full` too, as the reach of `half`, which `full` covers. */
  reachAtFull?: boolean;
  /** A press on the Close link, which this may prevent. */
  onCloseLink?: (event: MouseEvent) => void;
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
  closeHref,
  halfHeight = 478,
  fitContent = false,
  onRestReach,
  reachAtFull = false,
  onCloseLink,
  top = 20,
  contentRef,
  onContentScroll,
}: SheetProps) {
  const wide = useSyncExternalStore(subscribeWide, isWide, serverWide);
  /** The reach under the finger; null when nothing is being dragged. */
  const [dragReach, setDragReach] = useState<number | null>(null);
  const endDrag = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  const headRef = useRef<HTMLDivElement>(null);
  /**
   * Height of the grab bar and header, null until measured, and how much of it
   * is the cover, which peek does not show.
   */
  const [headHeight, setHeadHeight] = useState<number | null>(null);
  const [coverHeight, setCoverHeight] = useState(0);
  const peekHeight = Math.max(PEEK_HEIGHT, (headHeight ?? 0) - coverHeight);
  /** With `fitContent`: the content's height and the gap under the sheet. */
  const bodyRef = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState<{ height: number; gap: number } | null>(
    null,
  );
  const half =
    fitContent && body !== null
      ? Math.min(
          halfHeight,
          Math.ceil((headHeight ?? 0) + body.height) + body.gap,
        )
      : halfHeight;
  const latest = useRef({
    position,
    onPositionChange,
    peekHeight,
    halfHeight: half,
  });
  useLayoutEffect(() => {
    latest.current = {
      position,
      onPositionChange,
      peekHeight,
      halfHeight: half,
    };
  });
  useEffect(() => () => endDrag.current?.(), []);
  // Measured before the first paint. The header can grow later without this
  // component rendering (its own state, a font that loads), so its size is also
  // observed.
  useLayoutEffect(() => {
    const head = headRef.current;
    if (head === null) return;
    const content = bodyRef.current;
    const measure = () => {
      setHeadHeight(head.getBoundingClientRect().height);
      const cover = head.querySelector('[data-slot="sheet-cover"]');
      setCoverHeight(cover?.getBoundingClientRect().height ?? 0);
      if (content === null) return;
      const height = content.getBoundingClientRect().height;
      // The gap is CSS (`env()`). A panel has none: its `bottom` is not one.
      const bottom = window.getComputedStyle(head.parentElement!).bottom;
      const gap = isWide() ? MIN_GAP : parseFloat(bottom) || MIN_GAP;
      setBody((old) => {
        // Nothing laid out yet says nothing about the height.
        if (height <= 0) return null;
        return old?.height === height && old.gap === gap
          ? old
          : { height, gap };
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    if (content !== null) observer.observe(content);
    return () => observer.disconnect();
  }, [wide]);

  useLayoutEffect(() => {
    if (onRestReach === undefined) return;
    if (position === "full" && !reachAtFull) return;
    if (headHeight === null) return;
    if (position !== "peek" && fitContent && body === null) return;
    const full = window.innerHeight - FULL_GAP;
    const peek = Math.min(peekHeight + (body?.gap ?? MIN_GAP), full);
    onRestReach(
      position === "peek" ? peek : Math.min(Math.max(half, peek), full),
    );
  }, [
    onRestReach,
    reachAtFull,
    position,
    headHeight,
    peekHeight,
    fitContent,
    body,
    half,
  ]);

  const hidden = position === "peek" && dragReach === null;
  // In the server's HTML nothing is measured yet: the header's own layout then
  // gives peek its height. The change from `auto` to the measured height has no
  // transition, so it does not show.
  // The same for a `half` that fits its content: until it is measured, CSS
  // makes the sheet as high as the content, up to `halfHeight`.
  const unfitted = fitContent && position === "half" && body === null;
  const unmeasured = position === "peek" && headHeight === null;

  function press(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || isWide()) return;
    const field = "input, textarea, select, [contenteditable]";
    if ((event.target as Element).closest(field)) return;
    endDrag.current?.();
    dragged.current = false;

    const handle = event.currentTarget;
    const sheet = handle.parentElement!;
    const stopsNow = () => {
      const { peekHeight, halfHeight } = latest.current;
      return reaches(sheet, peekHeight, halfHeight);
    };
    const id = event.pointerId;
    const from = event.clientY;
    const start = latest.current.position;
    let samples: Sample[] = [{ y: from, time: event.timeStamp }];
    let reach: number | null = null;

    const follow = (y: number): number => {
      const stops = stopsNow();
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
      const { position: current, onPositionChange } = latest.current;
      const next = settle(stopsNow(), start, follow(last.clientY), speed);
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

  const peekReach = `${peekHeight}px + var(--sheet-gap)`;
  const reach =
    dragReach !== null
      ? `${dragReach}px`
      : {
          peek: `calc(${peekReach})`,
          half: `max(${half}px, ${peekReach})`,
          full: "100dvh",
        }[position];

  return (
    <section
      aria-label={label}
      data-slot="sheet"
      data-position={position}
      style={
        {
          "--sheet-reach": reach,
          "--sheet-top": `${top}px`,
          "--sheet-most": `${halfHeight}px`,
        } as CSSProperties
      }
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden text-card-foreground shadow-float",
        // In dark the page and the map are as dark as the background surface,
        // so it takes a line (task 439). A ring, unlike a border, takes no room.
        surface === "card"
          ? "bg-card"
          : "bg-background dark:ring-1 dark:ring-input",
        // Phone: 8px clear of the edges, or the safe area where that is more.
        "right-[max(0.5rem,env(safe-area-inset-right))] bottom-(--sheet-gap) left-[max(0.5rem,env(safe-area-inset-left))] rounded-3xl [--sheet-gap:max(0.5rem,env(safe-area-inset-bottom))]",
        unmeasured
          ? // 96px is `PEEK_HEIGHT`; the most is the height of `full`.
            "h-auto max-wide:max-h-[calc(100dvh-var(--sheet-gap)-max(10px,env(safe-area-inset-top)))] max-wide:min-h-[96px]"
          : unfitted
            ? "h-auto max-wide:max-h-[calc(min(var(--sheet-most),100dvh-10px)-var(--sheet-gap))]"
            : "h-[min(var(--sheet-reach)-var(--sheet-gap),100dvh-var(--sheet-gap)-max(10px,env(safe-area-inset-top)))]",
        // From 900px: a panel as tall as its content, 20px above the bottom.
        "wide:top-(--sheet-top) wide:right-auto wide:bottom-auto wide:left-5 wide:h-auto wide:max-h-[calc(100dvh-var(--sheet-top)-1.25rem)] wide:w-102 wide:rounded-2xl",
        dragReach === null
          ? "transition-[height] duration-(--duration-sheet) ease-standard"
          : "transition-none",
      )}
    >
      <div
        ref={headRef}
        onPointerDown={press}
        onClickCapture={swallowClick}
        onDragStart={(event) => event.preventDefault()}
        className="group/head flex-none max-wide:touch-none max-wide:select-none"
      >
        <button
          type="button"
          data-slot="sheet-grab"
          aria-label={`Change sheet height, now ${position}`}
          onClick={cycle}
          onKeyDown={step}
          // Over a cover, so that the cover starts at the top of the sheet.
          // The card fill there keeps the focus ring visible on any picture.
          className="mx-auto flex h-6 w-24 cursor-grab justify-center rounded-full pt-1.75 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset not-in-data-[position=peek]:group-has-data-[slot=sheet-cover]/head:absolute not-in-data-[position=peek]:group-has-data-[slot=sheet-cover]/head:inset-x-0 not-in-data-[position=peek]:group-has-data-[slot=sheet-cover]/head:top-2 not-in-data-[position=peek]:group-has-data-[slot=sheet-cover]/head:focus-visible:bg-card wide:hidden"
        >
          {/* The ring keeps the bar visible on any picture. */}
          <span className="h-1.25 w-9 rounded-full bg-input not-in-data-[position=peek]:group-has-data-[slot=sheet-cover]/head:ring-3 not-in-data-[position=peek]:group-has-data-[slot=sheet-cover]/head:ring-card" />
        </button>
        {/* Close is beside the header, or on the cover above it. */}
        <div
          className={cn(
            (onClose || closeHref) &&
              "not-has-data-[slot=sheet-cover]:pr-14 max-wide:in-data-[position=peek]:pr-14",
          )}
        >
          {header}
        </div>
      </div>
      <div
        ref={contentRef}
        onScroll={onContentScroll}
        inert={hidden && !wide}
        className={cn(
          // The scroll padding keeps the focus ring of a link whole when the Tab
          // key scrolls that link into view.
          "min-h-0 flex-auto scroll-py-1.5 overflow-y-auto overscroll-contain",
          // It cuts off what is outside it, so it starts 4px up, under the
          // header's bottom padding: room for the ring of a first button, with
          // nothing moved (task 533).
          "-mt-1 pt-1",
          // Gone once the sheet has come down to peek, back at once.
          hidden &&
            "max-wide:invisible max-wide:transition-[visibility] max-wide:duration-(--duration-sheet)",
          // Adds nothing to the height that the header gives.
          unmeasured && "max-wide:h-0",
        )}
      >
        {fitContent ? <div ref={bodyRef}>{children}</div> : children}
      </div>
      {closeHref !== undefined && (
        <Link
          href={closeHref}
          scroll={false}
          aria-label="Close"
          onClick={onCloseLink}
          className={CLOSE}
        >
          <span className={CLOSE_FACE}>
            {/* A character, so that the link holds text. */}
            <span aria-hidden="true" className="text-2xl leading-none">
              ×
            </span>
          </span>
        </Link>
      )}
      {onClose && (
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className={CLOSE}
        >
          <span className={CLOSE_FACE}>
            <X aria-hidden className="size-4" />
          </span>
        </button>
      )}
    </section>
  );
}
