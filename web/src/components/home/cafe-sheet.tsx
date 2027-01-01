// Task 461: the sheet of one cafe, in place of the list. The view around it
// (`HomeView`) says where Close leads and where the panel starts, and is told
// how far the sheet reaches, so that the map can keep the cafe clear of it.
// Task 462: the view also closes the sheet, keeps its height from one cafe to
// the next, and says whether the name takes the focus.
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Sheet, type SheetPosition } from "@/components/ui/sheet";

export interface CafeSheetHostValue {
  /** The list as it was left. */
  closeHref: string;
  /** Pixels from the top of the window, from 900px up. */
  top: number;
  onReach: (id: number, px: number) => void;
  /** The height on a phone, kept from one cafe to the next. */
  position: SheetPosition;
  onPositionChange: (position: SheetPosition) => void;
  /** A press on the Close link. */
  onClose: (event: MouseEvent) => void;
  /** The cafe was opened on this page: its name takes the focus. */
  focusName: boolean;
}

export const CafeSheetHost = createContext<CafeSheetHostValue>({
  closeHref: "/",
  top: 20,
  onReach: () => undefined,
  position: "half",
  onPositionChange: () => undefined,
  onClose: () => undefined,
  focusName: false,
});

/** The most a cafe's sheet reaches up a phone at half, in px. */
const MOST_AT_HALF = 602;

export function CafeSheet({
  id,
  label,
  header,
  children,
}: {
  id: number;
  label: string;
  header: ReactNode;
  children: ReactNode;
}) {
  const { closeHref, top, onReach, position, onPositionChange, ...host } =
    useContext(CafeSheetHost);
  const head = useRef<HTMLDivElement>(null);
  // Read once, as this sheet appears.
  const [focusName] = useState(host.focusName);
  useEffect(() => {
    if (!focusName) return;
    head.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [focusName]);
  const report = useCallback((px: number) => onReach(id, px), [onReach, id]);
  return (
    <Sheet
      label={label}
      surface="card"
      position={position}
      onPositionChange={onPositionChange}
      halfHeight={MOST_AT_HALF}
      fitContent
      onRestReach={report}
      reachAtFull
      closeHref={closeHref}
      onCloseLink={host.onClose}
      top={top}
      header={<div ref={head}>{header}</div>}
    >
      {children}
    </Sheet>
  );
}
