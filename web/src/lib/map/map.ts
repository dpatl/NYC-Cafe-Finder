// The public map model (task 171): which cafes are on the map, the
// work-friendly default, the GeoJSON the map draws, and the `/map` URL.
// Pure and client safe: it only imports types from the public dataset, and
// nothing here changes its input.
//
// - Eligible = `match_exclude` is null (airport cafes stay eligible).
// - A point needs both coordinates as finite numbers (`isOnMap`, which the
//   "Show on map" links of task 201 use too, so links and map agree).
// - By default only `work_friendly === true` cafes show; `?show=all` shows
//   every eligible cafe with coordinates.
import { parseCafeId } from "../cafes/detail";
import type { PublicCafe, PublicDataset } from "../public/data";

export interface MapPoint {
  id: number;
  name: string;
  lat: number;
  lng: number;
  workFriendly: boolean;
  category: string | null;
  borough: string | null;
}

export interface MapCounts {
  /** Cafes with a null `match_exclude`. */
  eligible: number;
  /** Eligible cafes with both coordinates. */
  mapped: number;
  /** Eligible cafes without both coordinates. */
  missingCoordinates: number;
  /** Mapped cafes whose `work_friendly` is true. */
  workFriendlyMapped: number;
  /** Points returned for the chosen mode. */
  shown: number;
}

export interface MapQuery {
  showAll: boolean;
  cafeId: number | null;
}

export type MapSearchParams = Record<string, string | string[] | undefined>;

export interface MapFeature {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: { id: number; name: string; workFriendly: boolean };
}

export interface MapFeatureCollection {
  type: "FeatureCollection";
  features: MapFeature[];
}

const isCoordinate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** The columns that decide whether a cafe is on the map (owner or public row). */
export type MapLinkCafe = Pick<
  PublicCafe,
  "id" | "match_exclude" | "latitude" | "longitude"
>;

const isEligible = (cafe: Pick<MapLinkCafe, "match_exclude">): boolean =>
  cafe.match_exclude === null;

/**
 * Task 201: true when the map shows this cafe with `show=all` (eligible and
 * both coordinates finite numbers). `mapPoints` uses the same rule.
 */
export function isOnMap<T extends MapLinkCafe>(
  cafe: T,
): cafe is T & { latitude: number; longitude: number } {
  return (
    isEligible(cafe) &&
    isCoordinate(cafe.latitude) &&
    isCoordinate(cafe.longitude)
  );
}

/** Task 201: `/map?cafe=<id>` for a cafe on the map, else null. */
export function mapLinkFor(cafe: MapLinkCafe): string | null {
  return isOnMap(cafe) ? mapHref({ showAll: false, cafeId: cafe.id }) : null;
}

function toPoint(cafe: PublicCafe): MapPoint | null {
  if (!isOnMap(cafe)) return null;
  return {
    id: cafe.id,
    name: cafe.name,
    lat: cafe.latitude,
    lng: cafe.longitude,
    workFriendly: cafe.work_friendly === true,
    category: cafe.category,
    borough: cafe.borough,
  };
}

/** The map's points (sorted by id) and the counts behind its summary line. */
export function mapPoints(
  data: PublicDataset,
  { showAll }: { showAll: boolean },
): { points: MapPoint[]; counts: MapCounts } {
  let eligible = 0;
  const mapped: MapPoint[] = [];
  for (const cafe of data.cafes) {
    if (!isEligible(cafe)) continue;
    eligible++;
    const point = toPoint(cafe);
    if (point !== null) mapped.push(point);
  }
  mapped.sort((a, b) => a.id - b.id);
  const workFriendly = mapped.filter((p) => p.workFriendly);
  const points = showAll ? mapped : workFriendly;
  return {
    points,
    counts: {
      eligible,
      mapped: mapped.length,
      missingCoordinates: eligible - mapped.length,
      workFriendlyMapped: workFriendly.length,
      shown: points.length,
    },
  };
}

/** A GeoJSON FeatureCollection of the points, `[lng, lat]` order. */
export function toGeoJson(points: readonly MapPoint[]): MapFeatureCollection {
  return {
    type: "FeatureCollection",
    features: points.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: { id: p.id, name: p.name, workFriendly: p.workFriendly },
    })),
  };
}

/** `show=all` and a positive integer `cafe`; any other value is the default. */
export function parseMapQuery(searchParams: MapSearchParams): MapQuery {
  const { show, cafe } = searchParams;
  return {
    showAll: show === "all",
    cafeId: typeof cafe === "string" ? parseCafeId(cafe) : null,
  };
}

/** The `/map` URL for a query, without default values. */
export function mapHref({ showAll, cafeId }: MapQuery): string {
  const params = new URLSearchParams();
  if (showAll) params.set("show", "all");
  if (cafeId !== null) params.set("cafe", String(cafeId));
  const query = params.toString();
  return query === "" ? "/map" : `/map?${query}`;
}
