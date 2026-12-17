// The `/map` page's map area (task 174): loads `PublicMap` (task 173) with
// `next/dynamic` and `ssr: false`, since MapLibre needs the browser, and turns
// the page's plain props into its `onSelectHref` (a server page cannot pass a
// function to a client component).
//
// Client only. It must not import `@/lib/map/map`: that module type-imports
// the server-only public dataset, and the client-file guard follows type
// imports. So the page passes `selectHrefBase`, the `/map` URL of the current
// view without a cafe (`mapHref({ showAll, cafeId: null })`), and a click adds
// `cafe=<id>` to it, which gives the same URL as `mapHref`.
"use client";

import dynamic from "next/dynamic";
import type { PublicMapGeoJson } from "@/components/map/public-map";

const PublicMap = dynamic(
  () => import("@/components/map/public-map").then((mod) => mod.PublicMap),
  {
    ssr: false,
    loading: () => (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading the map…
      </p>
    ),
  },
);

export function MapView({
  geojson,
  selectedId,
  selectHrefBase,
}: {
  geojson: PublicMapGeoJson;
  selectedId: number | null;
  selectHrefBase: string;
}) {
  const separator = selectHrefBase.includes("?") ? "&" : "?";
  return (
    <PublicMap
      geojson={geojson}
      selectedId={selectedId}
      onSelectHref={(id: number) =>
        `${selectHrefBase}${separator}cafe=${String(id)}`
      }
    />
  );
}
