// Task 413: the 64px picture of a cafe row. The browser loads it straight from
// its address, without a referrer; when it does not load, it goes away and the
// row looks like one with no picture.
"use client";

import { useState } from "react";

export function RowThumbnail({ src }: { src: string }) {
  // The address that failed, so that another picture gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;

  // The image is in the served HTML, so it can fail before `onError` is there.
  const checkFailed = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailed(src);
  };

  return (
    // eslint-disable-next-line @next/next/no-img-element -- shown by link: never proxied or resized.
    <img
      ref={checkFailed}
      src={src}
      // Decoration: the row's link already names the cafe.
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
      className="size-16 shrink-0 rounded-lg object-cover"
    />
  );
}
