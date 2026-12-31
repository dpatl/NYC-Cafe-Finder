// Task 461: the sheet of one cafe, in place of the list. The view around it
// (`HomeView`) says where Close leads and where the panel starts, and is told
// how far the sheet reaches, so that the map can keep the cafe clear of it.
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { Sheet, type SheetPosition } from "@/components/ui/sheet";

export interface CafeSheetHostValue {
  /** The list as it was left. */
  closeHref: string;
  /** Pixels from the top of the window, from 900px up. */
  top: number;
  onReach: (id: number, px: number) => void;
}

export const CafeSheetHost = createContext<CafeSheetHostValue>({
  closeHref: "/",
  top: 20,
  onReach: () => undefined,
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
  const { closeHref, top, onReach } = useContext(CafeSheetHost);
  const [position, setPosition] = useState<SheetPosition>("half");
  const report = useCallback((px: number) => onReach(id, px), [onReach, id]);
  return (
    <Sheet
      label={label}
      surface="card"
      position={position}
      onPositionChange={setPosition}
      halfHeight={MOST_AT_HALF}
      fitContent
      onRestReach={report}
      closeHref={closeHref}
      top={top}
      header={header}
    >
      {children}
    </Sheet>
  );
}
