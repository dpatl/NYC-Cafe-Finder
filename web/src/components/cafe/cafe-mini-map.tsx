// The small one-cafe map of the public cafe page (task 309): the `/map` page's
// lazy `PublicMap` with `focus` on one cafe, in a box of fixed height, so the
// page does not jump while it loads. Only map tile requests leave the browser.
//
// If the map's script does not arrive, the box stays empty rather than the
// whole page becoming the error page. Without a usable location nothing is
// drawn, since MapLibre throws on coordinates out of range.
"use client";

import { Component, type ReactNode } from "react";
import { LazyPublicMap } from "@/components/map/map-view";

/** The id of the one feature; it only has to match the selected filter. */
const CAFE_ID = 1;

/** `PublicMap` never calls it with `focus`: a click here goes nowhere. */
const noHref = () => "";

class MapBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function CafeMiniMap({
  name,
  latitude,
  longitude,
}: {
  name: string;
  latitude: number;
  longitude: number;
}) {
  // False for NaN, infinite and missing values too.
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return null;
  const point: [number, number] = [longitude, latitude];
  return (
    <div
      role="group"
      aria-label={`Map showing ${name}`}
      className="h-60 w-full"
    >
      {/* Keyed by place: `focus` is only read when a map is made. */}
      <MapBoundary key={point.join()}>
        <LazyPublicMap
          focus={point}
          selectedId={CAFE_ID}
          onSelectHref={noHref}
          geojson={{
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates: point },
                properties: { id: CAFE_ID, name, workFriendly: false },
              },
            ],
          }}
        />
      </MapBoundary>
    </div>
  );
}
