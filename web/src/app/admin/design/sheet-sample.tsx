"use client";

// Task 414: the floating sheet on `/admin/design`, over a plain tinted block.
// The sheet is fixed to the window, so it starts at peek to leave the other
// samples in view. Made-up text only.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, type SheetPosition } from "@/components/ui/sheet";

export function SheetSample() {
  const [position, setPosition] = useState<SheetPosition>("peek");
  const [open, setOpen] = useState(true);
  const [long, setLong] = useState(false);
  const [card, setCard] = useState(false);

  return (
    <div className="flex min-h-64 flex-wrap content-start justify-end gap-2 rounded-xl bg-secondary p-4">
      <Button variant="outline" onClick={() => setOpen(!open)}>
        {open ? "Hide the sheet" : "Show the sheet"}
      </Button>
      <Button variant="outline" onClick={() => setLong(!long)}>
        {long ? "Short content" : "Long content"}
      </Button>
      <Button variant="outline" onClick={() => setCard(!card)}>
        {card ? "Background surface" : "Card surface"}
      </Button>
      {open && (
        <Sheet
          label="Sample sheet"
          position={position}
          onPositionChange={setPosition}
          surface={card ? "card" : "background"}
          onClose={() => setOpen(false)}
          top={84}
          header={
            <div className="px-5 pt-2 pb-3 wide:pt-4">
              <h3 className="text-xl font-semibold">Imaginary corners</h3>
              <p className="text-sm text-muted-foreground">
                Drag here on a phone
              </p>
            </div>
          }
        >
          <ul className="flex flex-col gap-2 px-2.5 pb-2.5">
            {Array.from({ length: long ? 20 : 2 }, (_, at) => (
              <li
                key={at}
                className="rounded-xl border bg-card p-4 text-sm text-card-foreground"
              >
                Made-up table {at + 1}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
