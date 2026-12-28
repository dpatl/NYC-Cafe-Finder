// Task 312: the public cafe page's photo: a 3:2 crop with its credit. The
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
    <figure className="flex w-full max-w-2xl flex-col">
      {/* eslint-disable-next-line @next/next/no-img-element -- shown by link: never proxied or resized. */}
      <img
        ref={checkFailed}
        src={imageUrl}
        alt={`Photo of ${name}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="aspect-3/2 w-full rounded-sm object-cover"
      />
      <figcaption>
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-sm text-sm text-muted-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 wrap-anywhere">Photo: {credit}</span>
          <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
        </a>
      </figcaption>
    </figure>
  );
}
