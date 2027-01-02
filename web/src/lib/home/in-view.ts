// Task 453: which cafes are in a box of the map, and the box's middle. Task
// 457: which are nearest to a place. Pure, client safe, the input is not
// changed.

export interface ViewBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

const isIn = (
  latitude: number,
  longitude: number,
  { west, south, east, north }: ViewBox,
): boolean =>
  latitude >= south &&
  latitude <= north &&
  longitude >= west &&
  longitude <= east;

/**
 * In the order given; a cafe on an edge is in, one without a place never is.
 * Nor is one in `hidden`, a part of the box that something lies over.
 */
export function cafesInView<
  T extends { latitude: number | null; longitude: number | null },
>(cafes: readonly T[], box: ViewBox, hidden?: ViewBox): T[] {
  return cafes.filter(
    ({ latitude, longitude }) =>
      latitude !== null &&
      longitude !== null &&
      isIn(latitude, longitude, box) &&
      !(hidden && isIn(latitude, longitude, hidden)),
  );
}

const RADIANS = Math.PI / 180;

/**
 * `[longitude, latitude]` drawn in the middle of the box: on a Web Mercator
 * map that is not quite the mean of the latitudes.
 */
export function middleOf({
  west,
  south,
  east,
  north,
}: ViewBox): [number, number] {
  const y = (latitude: number) => Math.atanh(Math.sin(latitude * RADIANS));
  const middle = (y(south) + y(north)) / 2;
  return [(west + east) / 2, Math.asin(Math.tanh(middle)) / RADIANS];
}

/**
 * The `count` cafes nearest to `[longitude, latitude]`, over the ground
 * (haversine), nearest first. A cafe without a place is never one of them.
 */
export function nearestTo<
  T extends { latitude: number | null; longitude: number | null },
>(cafes: readonly T[], [lng, lat]: [number, number], count: number): T[] {
  // Rises with the distance, which is all that sorting needs.
  const away = (latitude: number, longitude: number) =>
    Math.sin(((latitude - lat) * RADIANS) / 2) ** 2 +
    Math.cos(lat * RADIANS) *
      Math.cos(latitude * RADIANS) *
      Math.sin(((longitude - lng) * RADIANS) / 2) ** 2;
  return cafes
    .flatMap((cafe) =>
      cafe.latitude === null || cafe.longitude === null
        ? []
        : [{ cafe, far: away(cafe.latitude, cafe.longitude) }],
    )
    .sort((one, other) => one.far - other.far)
    .slice(0, count)
    .map(({ cafe }) => cafe);
}
