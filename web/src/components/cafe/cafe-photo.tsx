// Task 312: the public cafe's photo with its credit, and since task 463 the
// cover of the cafe's sheet: 150px high on a phone, 212px in the panel. The
// browser loads it straight from its address, without a referrer; the app never
// downloads or stores it. When it does not load, the whole figure goes away.
"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";

export function CafePhoto({
  name,
  imageUrl,
  sourceUrl,
  credit,
}: {
  name: string;
  // Restated: a client file may not import the model, even for its type.
  imageUrl: string;
  sourceUrl: string;
  credit: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;

  // The image is in the served HTML, so it can fail before `onError` is there.
  const checkFailed = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailed(true);
  };

  return (
    <figure
      data-slot="sheet-cover"
      className="flex flex-col px-2 pt-2 max-wide:in-data-[position=peek]:hidden"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- shown by link: never proxied or resized. */}
      <img
        ref={checkFailed}
        src={imageUrl}
        alt={`Photo of ${name}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        // The corners sit inside the sheet's own.
        className="h-37.5 w-full rounded-[1.4375rem] object-cover wide:h-53"
      />
      <figcaption className="px-2">
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-sm px-1 text-xs text-muted-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 wrap-anywhere">Photo: {credit}</span>
          <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
        </a>
      </figcaption>
    </figure>
  );
}
