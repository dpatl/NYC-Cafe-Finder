// The public map (task 173): MapLibre GL JS on the free OpenFreeMap "liberty"
// style (no key, no account), one clustered GeoJSON source, a cluster click
// zooms in, a cafe click navigates to `onSelectHref(id)`, and the selected
// cafe is drawn on top. Below the map, a text note gives the number of cafes
// shown, since screen readers cannot use the canvas.
//
// Client only: the page loads it with `next/dynamic` and `ssr: false`. The map
// is created once; `geojson`, `selectedId` and `onSelectHref` changes reach it
// through refs and effects. Colours are the design tokens of `globals.css`,
// resolved from the CSS custom properties (MapLibre cannot read `var()`).
"use client";

import { Map as MapLibreMap } from "maplibre-gl";
import type {
  GeoJSONSource,
  LngLatBoundsLike,
  MapLayerMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * The shape of `MapFeatureCollection` (`@/lib/map/map`), restated here: that
 * module reaches server-only code through a type import, and the client-file
 * guard (`src/lib/data/server-only.test.ts`) follows type imports too.
 */
export interface PublicMapGeoJson {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    geometry: { type: "Point"; coordinates: [number, number] };
    properties: { id: number; name: string; workFriendly: boolean };
  }[];
}

export interface PublicMapProps {
  geojson: PublicMapGeoJson;
  selectedId: number | null;
  onSelectHref: (id: number) => string;
}

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/** NYC: lng -74.26..-73.70, lat 40.49..40.92. */
const NYC_BOUNDS: LngLatBoundsLike = [
  [-74.26, 40.49],
  [-73.7, 40.92],
];

/**
 * Credit shown in our own attribution control. The liberty style's tilejson
 * also credits OpenStreetMap, so the credit may appear twice; that is
 * intended, so the required OSM credit never depends on the remote style.
 */
const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';

const SOURCE = "public-cafes";
const CLUSTERS = "public-cafes-clusters";
const CLUSTER_COUNT = "public-cafes-cluster-count";
const POINTS = "public-cafes-points";
const SELECTED = "public-cafes-selected";

type Filter = NonNullable<Parameters<MapLibreMap["setFilter"]>[1]>;

const CLUSTERED: Filter = ["has", "point_count"];
const UNCLUSTERED: Filter = ["!", ["has", "point_count"]];

/** The selected layer's filter: the one cafe, or nothing (ids are positive). */
function selectedFilter(id: number | null): Filter {
  return [
    "all",
    ["!", ["has", "point_count"]],
    ["==", ["get", "id"], id ?? -1],
  ];
}

/** A token's resolved value, e.g. the colour behind `--primary`. */
function token(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .replace(/\s+/g, " ")
    .trim();
}

/** `{ [prop]: colour }`, or nothing when the token is missing (MapLibre default). */
function colour(prop: string, name: string): Record<string, string> {
  const value = token(name);
  return value === "" ? {} : { [prop]: value };
}

function cafeCountNote(count: number): string {
  if (count === 0) return "No cafes to show";
  const n = count.toLocaleString("en-US");
  return `${n} ${count === 1 ? "cafe" : "cafes"} on the map`;
}

function addCafeLayers(map: MapLibreMap, data: PublicMapGeoJson): void {
  map.addSource(SOURCE, {
    type: "geojson",
    data,
    cluster: true,
    clusterRadius: 50,
    clusterMaxZoom: 14,
  });
  map.addLayer({
    id: CLUSTERS,
    type: "circle",
    source: SOURCE,
    filter: CLUSTERED,
    paint: {
      ...colour("circle-color", "--primary"),
      ...colour("circle-stroke-color", "--primary-foreground"),
      "circle-stroke-width": 2,
      "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
    },
  });
  map.addLayer({
    id: CLUSTER_COUNT,
    type: "symbol",
    source: SOURCE,
    filter: CLUSTERED,
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-size": 12,
    },
    paint: { ...colour("text-color", "--primary-foreground") },
  });
  map.addLayer({
    id: POINTS,
    type: "circle",
    source: SOURCE,
    filter: UNCLUSTERED,
    paint: {
      ...colour("circle-color", "--primary"),
      ...colour("circle-stroke-color", "--primary-foreground"),
      "circle-stroke-width": 1.5,
      "circle-radius": 7,
    },
  });
  map.addLayer({
    id: SELECTED,
    type: "circle",
    source: SOURCE,
    filter: selectedFilter(null),
    paint: {
      ...colour("circle-color", "--accent"),
      ...colour("circle-stroke-color", "--foreground"),
      "circle-stroke-width": 3,
      "circle-radius": 10,
    },
  });
}

export function PublicMap({
  geojson,
  selectedId,
  onSelectHref,
}: PublicMapProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const loadedRef = useRef(false);
  const geojsonRef = useRef(geojson);
  const selectedRef = useRef(selectedId);
  const hrefRef = useRef(onSelectHref);
  const routerRef = useRef(router);

  useEffect(() => {
    hrefRef.current = onSelectHref;
    routerRef.current = router;
  }, [onSelectHref, router]);

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const map = new MapLibreMap({
      container,
      style: STYLE_URL,
      bounds: NYC_BOUNDS,
      attributionControl: { compact: false, customAttribution: ATTRIBUTION },
    });
    mapRef.current = map;

    // `load` fires once, after the style: add our source and layers then.
    map.on("load", () => {
      if (map.getSource(SOURCE) !== undefined) return;
      addCafeLayers(map, geojsonRef.current);
      map.setFilter(SELECTED, selectedFilter(selectedRef.current));
      loadedRef.current = true;
    });

    map.on("click", CLUSTERS, (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      const clusterId = Number(feature?.properties?.cluster_id);
      if (feature === undefined || !Number.isFinite(clusterId)) return;
      const geometry = feature.geometry;
      const center =
        geometry.type === "Point"
          ? (geometry.coordinates as [number, number])
          : event.lngLat;
      const source = map.getSource<GeoJSONSource>(SOURCE);
      if (source === undefined) return;
      void source
        .getClusterExpansionZoom(clusterId)
        .then((zoom: number) => map.easeTo({ center, zoom }))
        .catch(() => undefined);
    });

    map.on("click", POINTS, (event: MapLayerMouseEvent) => {
      const id = Number(event.features?.[0]?.properties?.id);
      if (!Number.isInteger(id) || id <= 0) return;
      routerRef.current.push(hrefRef.current(id), { scroll: false });
    });

    for (const layer of [CLUSTERS, POINTS]) {
      map.on("mouseenter", layer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    return () => {
      loadedRef.current = false;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // New features (e.g. the show-all toggle) replace the source's data.
  useEffect(() => {
    geojsonRef.current = geojson;
    const map = mapRef.current;
    if (map === null || !loadedRef.current) return;
    map.getSource<GeoJSONSource>(SOURCE)?.setData(geojson);
  }, [geojson]);

  // Move the highlight to the selected cafe.
  useEffect(() => {
    selectedRef.current = selectedId;
    const map = mapRef.current;
    if (map === null || !loadedRef.current) return;
    map.setFilter(SELECTED, selectedFilter(selectedId));
  }, [selectedId]);

  return (
    <div className="flex h-full min-h-80 flex-col gap-2">
      <div
        ref={containerRef}
        className="min-h-80 w-full flex-1 overflow-hidden rounded-lg border border-border"
      />
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {cafeCountNote(geojson.features.length)}
      </p>
    </div>
  );
}
