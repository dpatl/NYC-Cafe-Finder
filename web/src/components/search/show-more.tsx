"use client";

// Task 332: what stands under the results. A "Show more" link to the longer
// list (a plain link without scripts), and after the list on the page changes,
// where the focus goes and what a screen reader is told. Nothing happens on
// first load.

import Link, { useLinkStatus } from "next/link";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

interface ShowMoreProps {
  q: string;
  /** The page shown, already clamped by `searchCafes`. */
  page: number;
  /** How many cafes are listed, of `total` matches. */
  count: number;
  total: number;
  /** The address of the longer list; null when there is none. */
  moreHref: string | null;
}

const number = (value: number) => value.toLocaleString("en-US");

function Label() {
  const { pending } = useLinkStatus();
  return pending ? "Show more: loading…" : "Show more";
}

export function ShowMore({ q, page, count, total, moreHref }: ShowMoreProps) {
  const control = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const before = useRef({ q, page, count });

  useEffect(() => {
    const last = before.current;
    before.current = { q, page, count };
    if (last.q === q && last.page === page) return;

    if (status.current) {
      status.current.textContent =
        total === 0
          ? "No cafes"
          : `Showing ${number(count)} of ${number(total)} cafes`;
    }

    // Leave the focus alone if it is on something else by now.
    const at = document.activeElement;
    const lost = at === null || at === document.body;
    const added = last.q === q && count > last.count;
    if (!lost && !(added && control.current?.contains(at))) return;
    const target = added
      ? document.querySelectorAll<HTMLElement>('#results a[href^="/cafes/"]')[
          last.count
        ]
      : document.getElementById("results-heading");
    target?.focus({ preventScroll: true });
  }, [q, page, count, total]);

  const capped = moreHref === null && count < total;

  return (
    <div ref={control} className="flex flex-wrap items-center gap-4">
      {moreHref !== null && (
        <Button variant="outline" className="h-11" asChild>
          <Link href={moreHref} replace scroll={false}>
            <Label />
          </Link>
        </Button>
      )}
      {capped ? (
        <p className="text-sm font-semibold">
          Showing the first {number(count)} of {number(total)}. Add a place or a
          need to narrow the list.
        </p>
      ) : (
        (moreHref !== null || page > 1) && (
          <p className="text-sm font-semibold">
            Showing {number(count)} of {number(total)}
          </p>
        )
      )}
      <p ref={status} role="status" className="sr-only" />
    </div>
  );
}
