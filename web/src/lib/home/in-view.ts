// Task 453: which cafes are in a box of the map, and the box's middle. Pure,
// client safe, the input is not changed.

export interface ViewBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** In the order given; a cafe on an edge is in, one without a place never is. */
export function cafesInView<
  T extends { latitude: number | null; longitude: number | null },
>(cafes: readonly T[], { west, south, east, north }: ViewBox): T[] {
  return cafes.filter(
    ({ latitude, longitude }) =>
      latitude !== null &&
      longitude !== null &&
      latitude >= south &&
      latitude <= north &&
      longitude >= west &&
      longitude <= east,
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
