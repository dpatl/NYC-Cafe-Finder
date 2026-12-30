// Task 452: where the home map opens, and which cafes the list calls nearby
// before anything is searched. Pure, client safe.

/** Union Square and the East Village, `[longitude, latitude]`. */
export const OPENING: { center: [number, number]; zoom: number } = {
  center: [-73.989, 40.729],
  zoom: 15,
};

// Degrees from the opening place to each edge of the opening area: about what a
// 1440 x 900 window shows beside the panel.
const LATITUDE_REACH = 0.007;
const LONGITUDE_REACH = 0.011;

export function inOpeningArea(cafe: {
  latitude: number | null;
  longitude: number | null;
}): boolean {
  const { latitude, longitude } = cafe;
  if (latitude === null || longitude === null) return false;
  const [lng, lat] = OPENING.center;
  return (
    Math.abs(latitude - lat) <= LATITUDE_REACH &&
    Math.abs(longitude - lng) <= LONGITUDE_REACH
  );
}
