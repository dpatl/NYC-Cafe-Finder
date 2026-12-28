// Task 282: a result's cafe name, linking to its page, and where it is.

import Link from "next/link";
import type { SearchResult } from "@/lib/search/search";

export function CafeNameLink({ cafe }: { cafe: SearchResult["cafe"] }) {
  return (
    <Link
      href={`/cafes/${cafe.id}`}
      className="inline-flex min-h-11 max-w-full items-center rounded-sm wrap-anywhere underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {cafe.name}
    </Link>
  );
}

/** Address and borough, whichever are known; nothing when neither is. */
export function CafePlace({ cafe }: { cafe: SearchResult["cafe"] }) {
  const place = [cafe.address, cafe.borough].filter(Boolean).join(", ");
  if (place === "") return null;
  return <p className="text-sm wrap-anywhere text-muted-foreground">{place}</p>;
}
