// Tasks 282 and 337: a result's cafe name, linking to its page, and where it is.

import Link from "next/link";
import { neighborhoodOf, type Place } from "@/lib/search/places";
import type { SearchResult } from "@/lib/search/search";

/**
 * The one link of a result. Its ::after covers the nearest positioned
 * ancestor, so the whole card or row opens the cafe: that ancestor draws the
 * focus ring, and nothing inside it may be positioned.
 */
export function CafeNameLink({ cafe }: { cafe: SearchResult["cafe"] }) {
  return (
    <Link
      href={`/cafes/${cafe.id}`}
      className="wrap-anywhere underline underline-offset-4 outline-none after:absolute after:inset-0"
    >
      {cafe.name}
    </Link>
  );
}

/**
 * One line: the neighborhood (one named in the search first), else the
 * borough, then the address. Nothing when none is known.
 */
export function CafePlace({
  cafe,
  places,
}: {
  cafe: SearchResult["cafe"];
  places: readonly Place[];
}) {
  const asked = places.filter((place) => place.kind === "neighborhood");
  const area = neighborhoodOf(cafe, asked)?.name ?? cafe.borough;
  const line = [area, cafe.address]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
  if (line === "") return null;
  return (
    <p className="max-w-full truncate text-sm text-muted-foreground">{line}</p>
  );
}
