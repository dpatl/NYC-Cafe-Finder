// Task 333: a map of a list of cafes. Tapping a pin shows a preview under the
// map instead of leaving the page. It fills the height its parent gives it.
//
// The map is mounted only where it is seen (from `lg`, or with `openOnPhone`),
// decided with `matchMedia`, since a map hidden by CSS still downloads
// MapLibre and its tiles. The server cannot know the width and renders as a
// narrow screen.
"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { LazyPublicMap } from "@/components/map/map-view";
import type { PublicMapGeoJson } from "@/components/map/public-map";
import { Button } from "@/components/ui/button";

export interface SearchMapCafe {
  id: number;
  name: string;
  /** A ready line of text; may be empty. */
  place: string;
  href: string;
  latitude: number | null;
  longitude: number | null;
  workFriendly: boolean;
}

/** Tailwind's `lg` breakpoint. */
const WIDE = "(min-width: 64rem)";

/** `PublicMap` never calls it with `onSelect`. */
const noHref = () => "";

function watchWidth(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isWide = () => window.matchMedia(WIDE).matches;
const isWideOnServer = () => false;

type MappedCafe = SearchMapCafe & { latitude: number; longitude: number };

/** False for null, NaN, infinite and out of range values. */
function isMapped(cafe: SearchMapCafe): cafe is MappedCafe {
  const { latitude, longitude } = cafe;
  return (
    latitude !== null &&
    longitude !== null &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

export function SearchMap({
  cafes,
  openOnPhone,
}: {
  cafes: readonly SearchMapCafe[];
  openOnPhone: boolean;
}) {
  const wide = useSyncExternalStore(watchWidth, isWide, isWideOnServer);
  const [chosenId, setChosenId] = useState<number | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const mapped = useMemo(() => cafes.filter(isMapped), [cafes]);
  const geojson = useMemo<PublicMapGeoJson>(
    () => ({
      type: "FeatureCollection",
      features: mapped.map((c) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [c.longitude, c.latitude] },
        properties: { id: c.id, name: c.name, workFriendly: c.workFriendly },
      })),
    }),
    [mapped],
  );

  // On a phone the preview can open below the screen.
  useEffect(() => {
    previewRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [chosenId]);

  const chosen = mapped.find((c) => c.id === chosenId);
  // Forget a cafe that left the list, so it does not reopen if it comes back.
  if (chosenId !== null && chosen === undefined) setChosenId(null);

  const missing = cafes.length - mapped.length;
  if (missing > 0 && mapped.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {missing === 1
          ? "This cafe is not on the map"
          : "None of these cafes are on the map"}
      </p>
    );
  }

  const shown = wide || openOnPhone;
  return (
    <div className="flex h-full flex-col gap-2">
      {shown ? (
        <div
          ref={areaRef}
          tabIndex={-1}
          role="group"
          aria-label="Map of the cafes"
          className="min-h-80 flex-1 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LazyPublicMap
            fit
            geojson={geojson}
            selectedId={chosen?.id ?? null}
            onSelect={setChosenId}
            onSelectHref={noHref}
          />
        </div>
      ) : null}
      {shown && chosen !== undefined ? (
        <div
          ref={previewRef}
          className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3 text-card-foreground"
        >
          <div className="min-w-0">
            <Link
              href={chosen.href}
              className="inline-flex min-h-11 max-w-full items-center rounded-sm font-semibold wrap-anywhere underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {chosen.name}
            </Link>
            {chosen.place === "" ? null : (
              <p className="text-sm wrap-anywhere text-muted-foreground">
                {chosen.place}
              </p>
            )}
          </div>
          <Button
            variant="outline"
            className="h-11"
            onClick={() => {
              setChosenId(null);
              areaRef.current?.focus();
            }}
          >
            Close
          </Button>
        </div>
      ) : null}
      {missing > 0 ? (
        <p className="text-sm text-muted-foreground">
          {`${missing.toLocaleString("en-US")} of these cafes ${missing === 1 ? "is" : "are"} not on the map`}
        </p>
      ) : null}
    </div>
  );
}
