// Task 201: the "Show on map" link for one cafe, to `/map?cafe=<id>`. Renders
// nothing for a cafe the map does not show (`mapLinkFor` is null), so no link
// lands on "Cafe not found". A server component; the detail page reuses it.
import { MapPin } from "lucide-react";
import Link from "next/link";
import { mapLinkFor, type MapLinkCafe } from "@/lib/map/map";
import { cn } from "@/lib/utils";

/** `className` sets layout for the caller (e.g. `flex` under a name). */
export function ShowOnMapLink({
  cafe,
  className = "inline-flex",
}: {
  cafe: MapLinkCafe & { name: string };
  className?: string;
}) {
  const href = mapLinkFor(cafe);
  if (href === null) return null;
  return (
    <Link
      href={href}
      aria-label={`Show ${cafe.name} on map`}
      className={cn(
        "items-center gap-1 rounded-sm text-sm font-normal whitespace-nowrap text-muted-foreground underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
    >
      <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
      Show on map
    </Link>
  );
}
