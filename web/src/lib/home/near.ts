// Task 458: "Near me". The New York box, and whether the map stands centered on
// a place. Pure, client safe.

import type { ViewBox } from "./in-view";

/** A visitor inside this box is in New York; the map's own box. */
export const NEW_YORK: ViewBox = {
  west: -74.26,
  south: 40.49,
  east: -73.7,
  north: 40.92,
};

/** Street level, where "Near me" puts the map. */
export const NEAR_ZOOM = 15;

/** False for a place that is not two numbers. */
export function inNewYork([lng, lat]: [number, number]): boolean {
  const { west, south, east, north } = NEW_YORK;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

const RADIANS = Math.PI / 180;

/** Web Mercator, as fractions of the world's width. */
const across = (lng: number) => lng / 360;
const down = (lat: number) =>
  Math.atanh(Math.sin(lat * RADIANS)) / (2 * Math.PI);

/** How far the middle may be off and still count, in px. */
const SLACK = 2;

/** The place is in the middle of the view, at street level. */
export function isCentredOn(
  { bounds, zoom }: { bounds: ViewBox; zoom: number },
  [lng, lat]: [number, number],
): boolean {
  if (Math.abs(zoom - NEAR_ZOOM) > 0.01) return false;
  const { west, south, east, north } = bounds;
  const world = 512 * 2 ** zoom;
  const x = (across(west) + across(east)) / 2 - across(lng);
  const y = (down(south) + down(north)) / 2 - down(lat);
  return Math.hypot(x, y) * world <= SLACK;
}
