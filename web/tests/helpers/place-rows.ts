// Task 337: real `cafes` rows (read-only select, 2026-12-29, not excluded) for
// the place line: all five without a borough, one of the 13 without an
// address, no coordinates, an address that names its borough, the longest
// addresses and unspaced words, and a borough with few neighborhoods. No live
// address or borough is blank, and no cafe lacks both. Test-only.
import { searchCafe, type SearchCafe } from "./search-cafes";

export const PLACE_ROWS: readonly SearchCafe[] = (
  [
    [163, "BIRCH COFFEE", "8 SPRUCE ST", null, null, null],
    [407, "CAFFEINE UNDERGROUND", "447 CENTRAL AVE", null, null, null],
    [421, "CARDINAL CAFE", "9420 GUY R BREWER BLVD", null, null, null],
    [1115, "LAUNDRY & LATTE", "6 COLUMBIA PL", null, null, null],
    [1477, "PLANTSHED", "555 COLUMBUS AVE", null, null, null],
    [3382, "Joe Coffee", null, "Queens", 40.64595, -73.77789],
    [2176, "WORLD BEAN", "LAGUARDIA AIRPORT", "Queens", null, null],
    [115, "AURA CAFE", "37-04 QUEENS BOULEVARD", "Queens", 40.7442, -73.92781],
    [
      506,
      "COFFEE CLOUD",
      "138-28 QUEENS BOULEVARD",
      "Queens",
      40.70824,
      -73.81807,
    ],
    [
      3545,
      "Dunkin'",
      "2275-2375 Richmond Avenue Heartland Shopping Center",
      "Staten Island",
      40.59095,
      -74.16452,
    ],
    [
      236,
      "Bloom Cafe",
      "1203 BAY STREET",
      "Staten Island",
      40.61394,
      -74.06601,
    ],
    [
      2045,
      "THE OMA",
      "1707 AMSTERDAM AVENUE",
      "Manhattan",
      40.82487,
      -73.94786,
    ],
    [
      4393,
      "Effy's Café",
      "1395 Lexington Ave",
      "Manhattan",
      40.78303,
      -73.9525,
    ],
    [
      2226,
      "Starbucks",
      "518 Hudson St Hudson & 10th",
      "Manhattan",
      40.73372,
      -74.00628,
    ],
    [2389, "Brooklyn Tea", "524 Nostrand Ave", "Brooklyn", 40.68087, -73.94981],
    [
      4612,
      "The Roasting Room by Buunni",
      "542 Barretto St",
      "Bronx",
      40.81129,
      -73.88826,
    ],
  ] as const
).map(([id, name, address, borough, latitude, longitude]) =>
  searchCafe({ id, name, address, borough, latitude, longitude }),
);
