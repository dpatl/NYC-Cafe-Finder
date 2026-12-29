// Task 279: place names in a search, and which cafes are in a place. Pure and
// client safe.
//
// NEIGHBORHOODS and BOROUGH_ALIASES are a copy, made on 2026-12-28, of the
// lists in pipeline/matching/neighborhoods.py, which the nyc-cafe-finder
// project owns. Centres and radii are approximate: each neighborhood is a rough
// circle, not a boundary, and circles may overlap.

export type BoroughName =
  "Manhattan" | "Brooklyn" | "Queens" | "Bronx" | "Staten Island";

export interface Neighborhood {
  kind: "neighborhood";
  name: string;
  borough: BoroughName;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  aliases: readonly string[];
}

export interface Borough {
  kind: "borough";
  name: BoroughName;
  borough: BoroughName;
}

export type Place = Neighborhood | Borough;

/** A place found in a list of words: it uses `length` words from `index`. */
export interface PlaceMatch {
  place: Place;
  index: number;
  length: number;
}

export interface CafeLocation {
  borough: string | null;
  latitude: number | null;
  longitude: number | null;
}

function n(
  name: string,
  borough: BoroughName,
  latitude: number,
  longitude: number,
  radiusMeters: number,
  ...aliases: string[]
): Neighborhood {
  return {
    kind: "neighborhood",
    name,
    borough,
    latitude,
    longitude,
    radiusMeters,
    aliases,
  };
}

export const NEIGHBORHOODS: readonly Neighborhood[] = [
  // Manhattan
  n(
    "Financial District",
    "Manhattan",
    40.7075,
    -74.009,
    800,
    "FiDi",
    "Wall Street",
    "Wall St",
  ),
  n("Battery Park City", "Manhattan", 40.7115, -74.016, 600),
  n("Tribeca", "Manhattan", 40.7163, -74.0086, 600),
  n("Chinatown", "Manhattan", 40.7158, -73.997, 500),
  n("Little Italy", "Manhattan", 40.7191, -73.9973, 300),
  n("Nolita", "Manhattan", 40.723, -73.9955, 400),
  n("SoHo", "Manhattan", 40.7233, -74.003, 600),
  n("Hudson Square", "Manhattan", 40.7265, -74.0075, 400),
  n("Lower East Side", "Manhattan", 40.715, -73.9843, 700, "LES"),
  n(
    "East Village",
    "Manhattan",
    40.7265,
    -73.9815,
    800,
    "St Marks Place",
    "St Marks Pl",
    "Saint Marks Place",
    "Saint Marks Pl",
  ),
  n("Alphabet City", "Manhattan", 40.725, -73.979, 500),
  n("NoHo", "Manhattan", 40.726, -73.993, 350),
  n("Greenwich Village", "Manhattan", 40.7336, -73.999, 600, "the Village"),
  n("West Village", "Manhattan", 40.7358, -74.0036, 600),
  n("Meatpacking District", "Manhattan", 40.741, -74.007, 400, "Meatpacking"),
  n("Chelsea", "Manhattan", 40.7465, -74.0014, 900),
  n("Flatiron", "Manhattan", 40.741, -73.9897, 500, "Flatiron District"),
  n("NoMad", "Manhattan", 40.745, -73.988, 400),
  n("Union Square", "Manhattan", 40.7359, -73.9911, 350, "Union Sq"),
  n("Gramercy", "Manhattan", 40.7368, -73.9845, 500, "Gramercy Park"),
  n("Kips Bay", "Manhattan", 40.742, -73.978, 500),
  n("Murray Hill", "Manhattan", 40.7479, -73.9757, 600),
  n(
    "Stuyvesant Town",
    "Manhattan",
    40.7316,
    -73.9778,
    500,
    "Stuy Town",
    "StuyTown",
  ),
  n("Koreatown", "Manhattan", 40.7477, -73.9869, 250, "K-Town"),
  n(
    "Midtown",
    "Manhattan",
    40.7549,
    -73.984,
    1200,
    "Midtown Manhattan",
    "Times Square",
    "Bryant Park",
    "Herald Square",
    "Garment District",
  ),
  n("Midtown East", "Manhattan", 40.754, -73.97, 900, "Turtle Bay"),
  n("Hell's Kitchen", "Manhattan", 40.7638, -73.9918, 800, "Midtown West"),
  n("Hudson Yards", "Manhattan", 40.754, -74.001, 500),
  n("Upper West Side", "Manhattan", 40.787, -73.9754, 1500, "UWS"),
  n("Upper East Side", "Manhattan", 40.7736, -73.9566, 1500, "UES"),
  n("Yorkville", "Manhattan", 40.7765, -73.949, 800),
  n("Lenox Hill", "Manhattan", 40.7665, -73.96, 600, "Lennox Hill"),
  n("Lincoln Square", "Manhattan", 40.774, -73.9843, 600, "Lincoln Sq"),
  n("Sutton Place", "Manhattan", 40.7582, -73.9622, 400, "Sutton Pl"),
  n("Morningside Heights", "Manhattan", 40.809, -73.962, 700, "Morningside"),
  n("Harlem", "Manhattan", 40.8116, -73.9465, 1300, "Central Harlem"),
  n(
    "East Harlem",
    "Manhattan",
    40.7957,
    -73.9389,
    1000,
    "El Barrio",
    "Spanish Harlem",
  ),
  n("Hamilton Heights", "Manhattan", 40.825, -73.949, 800),
  n("Washington Heights", "Manhattan", 40.8417, -73.9394, 1300),
  n("Inwood", "Manhattan", 40.8677, -73.9212, 900),
  n("Roosevelt Island", "Manhattan", 40.7616, -73.9505, 800),
  // Brooklyn
  n(
    "Williamsburg",
    "Brooklyn",
    40.7081,
    -73.9571,
    1300,
    "Billyburg",
    "Billburg",
    "Willyburg",
    "Wburg",
    "Bedford stop",
    "Bedford L stop",
    "Bedford Ave stop",
    "Bedford Av stop",
  ),
  n("East Williamsburg", "Brooklyn", 40.714, -73.937, 800),
  n("Greenpoint", "Brooklyn", 40.7304, -73.9515, 1000),
  n("Bushwick", "Brooklyn", 40.6944, -73.9213, 1300),
  n(
    "Bedford-Stuyvesant",
    "Brooklyn",
    40.6872,
    -73.9418,
    1500,
    "Bed-Stuy",
    "BedStuy",
    "Bed Stuy",
    "Bedford Stuyvesant",
  ),
  n("Clinton Hill", "Brooklyn", 40.6897, -73.9661, 600),
  n("Fort Greene", "Brooklyn", 40.6906, -73.9744, 600),
  n("DUMBO", "Brooklyn", 40.7033, -73.9881, 400),
  n("Brooklyn Heights", "Brooklyn", 40.696, -73.9933, 600),
  n("Downtown Brooklyn", "Brooklyn", 40.6928, -73.9857, 600),
  n("Boerum Hill", "Brooklyn", 40.6857, -73.9845, 500),
  n("Cobble Hill", "Brooklyn", 40.686, -73.9962, 400),
  n("Carroll Gardens", "Brooklyn", 40.6795, -73.9991, 600),
  n("Red Hook", "Brooklyn", 40.6734, -74.0083, 900),
  n("Gowanus", "Brooklyn", 40.6733, -73.99, 600),
  n("Park Slope", "Brooklyn", 40.672, -73.977, 1200),
  n("Prospect Heights", "Brooklyn", 40.6775, -73.9692, 600),
  n("Crown Heights", "Brooklyn", 40.6694, -73.9422, 1500),
  n(
    "Prospect Lefferts Gardens",
    "Brooklyn",
    40.659,
    -73.953,
    800,
    "PLG",
    "Lefferts",
    "Parkside",
  ),
  n("Flatbush", "Brooklyn", 40.6415, -73.9594, 1500),
  n("East Flatbush", "Brooklyn", 40.648, -73.93, 1300),
  n("Ditmas Park", "Brooklyn", 40.6362, -73.9622, 700),
  n("Windsor Terrace", "Brooklyn", 40.6539, -73.9754, 700),
  n("Sunset Park", "Brooklyn", 40.6455, -74.0124, 1300),
  n("Bay Ridge", "Brooklyn", 40.6264, -74.0299, 1400),
  n("Coney Island", "Brooklyn", 40.5755, -73.9707, 1200),
  n("Brighton Beach", "Brooklyn", 40.5776, -73.9614, 800),
  n("Manhattan Beach", "Brooklyn", 40.578, -73.942, 700),
  n("Midwood", "Brooklyn", 40.6204, -73.96, 1200),
  n("Sheepshead Bay", "Brooklyn", 40.5865, -73.944, 1200),
  n("Bensonhurst", "Brooklyn", 40.6045, -73.9965, 1300),
  n("Bath Beach", "Brooklyn", 40.602, -74.0035, 900),
  n("Cypress Hills", "Brooklyn", 40.683, -73.877, 1000),
  n(
    "Navy Yard",
    "Brooklyn",
    40.7008,
    -73.9722,
    600,
    "Brooklyn Navy Yard",
    "BK Navy Yard",
  ),
  n("Brooklyn Bridge Park", "Brooklyn", 40.6965, -73.9965, 700),
  n("South Slope", "Brooklyn", 40.662, -73.9852, 650),
  n("Montrose", "Brooklyn", 40.7072, -73.9395, 500),
  // Queens
  n("Astoria", "Queens", 40.7644, -73.9235, 1500),
  n("Long Island City", "Queens", 40.7447, -73.9485, 1200, "LIC"),
  n("Sunnyside", "Queens", 40.7433, -73.9196, 900),
  n("Woodside", "Queens", 40.7454, -73.903, 1000),
  n("Jackson Heights", "Queens", 40.7557, -73.8831, 1100),
  n("Elmhurst", "Queens", 40.7365, -73.878, 1100),
  n("Corona", "Queens", 40.745, -73.8642, 1100),
  n("Flushing", "Queens", 40.758, -73.8303, 1500),
  n("Forest Hills", "Queens", 40.7196, -73.8448, 1300),
  n("Rego Park", "Queens", 40.7263, -73.8616, 900),
  n("Ridgewood", "Queens", 40.7043, -73.9018, 1100),
  n("Jamaica", "Queens", 40.7027, -73.789, 1500),
  n("Bayside", "Queens", 40.7686, -73.7771, 1500),
  n("Fresh Meadows", "Queens", 40.7335, -73.79, 1200),
  n(
    "Rockaway",
    "Queens",
    40.586,
    -73.815,
    3000,
    "Rockaway Beach",
    "The Rockaways",
  ),
  // Bronx
  n("Mott Haven", "Bronx", 40.8091, -73.9229, 1000, "South Bronx"),
  n("Port Morris", "Bronx", 40.801, -73.91, 600),
  n("Grand Concourse", "Bronx", 40.83, -73.922, 1000),
  n("Fordham", "Bronx", 40.8615, -73.8904, 1000),
  n("Belmont", "Bronx", 40.855, -73.888, 600, "Arthur Avenue", "Arthur Ave"),
  n("Kingsbridge", "Bronx", 40.878, -73.905, 900),
  n("Riverdale", "Bronx", 40.89, -73.912, 1500),
  n("City Island", "Bronx", 40.8468, -73.7867, 900),
  n("Morris Park", "Bronx", 40.8525, -73.85, 900),
  n("Hunts Point", "Bronx", 40.812, -73.8835, 1000),
  n("Throggs Neck", "Bronx", 40.8218, -73.8205, 1500, "Throgs Neck"),
  // Staten Island
  n("St. George", "Staten Island", 40.6437, -74.0773, 700, "Saint George"),
  n("Stapleton", "Staten Island", 40.627, -74.077, 700),
  n("West Brighton", "Staten Island", 40.631, -74.11, 900),
  n("New Dorp", "Staten Island", 40.573, -74.117, 1000),
  n("Eltingville", "Staten Island", 40.5448, -74.1645, 1000),
  n("Great Kills", "Staten Island", 40.5535, -74.1515, 1000),
  n("Tottenville", "Staten Island", 40.5083, -74.2357, 1500),
];

const BOROUGH_ALIASES: Readonly<Record<BoroughName, readonly string[]>> = {
  Manhattan: ["Manhattan"],
  Brooklyn: ["Brooklyn", "Bklyn", "BK"],
  Queens: ["Queens"],
  Bronx: ["Bronx", "The Bronx"],
  "Staten Island": ["Staten Island"],
};

// An alias followed by one of these words is a street or landmark, not a place.
// Shorter than the pipeline's list on purpose: people write "a Williamsburg
// place".
const STREET_WORDS: ReadonlySet<string> = new Set(
  [
    "ave avenue av st street blvd boulevard rd road pkwy parkway",
    "dr drive ln lane bridge river bay terminal ferry university",
  ]
    .join(" ")
    .split(" "),
);

const EARTH_RADIUS_M = 6_371_000;

/** Lower case words with accents folded and apostrophes dropped. */
export function normalizeWords(text: string): string[] {
  const folded = text
    .normalize("NFKD")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}|['’`]/gu, "");
  return folded.split(/[^0-9a-z]+/).filter((word) => word !== "");
}

// Every name and alias as words, longest first: most words, then most letters.
const ALIASES: ReadonlyArray<{ words: string[]; place: Place }> = [
  ...NEIGHBORHOODS.flatMap((place) =>
    [place.name, ...place.aliases].map((alias) => ({
      words: normalizeWords(alias),
      place,
    })),
  ),
  ...(Object.keys(BOROUGH_ALIASES) as BoroughName[]).flatMap((name) => {
    const place: Borough = { kind: "borough", name, borough: name };
    return BOROUGH_ALIASES[name].map((alias) => ({
      words: normalizeWords(alias),
      place,
    }));
  }),
].sort(
  (a, b) =>
    b.words.length - a.words.length ||
    b.words.join(" ").length - a.words.join(" ").length,
);

/**
 * The places named in `words` (from `normalizeWords`), in text order. Longer
 * aliases claim their words first, also when a street word follows them, so
 * "Rockaway Beach Blvd" does not fall back to "Rockaway".
 */
export function findPlaces(words: readonly string[]): PlaceMatch[] {
  const used = words.map(() => false);
  const found: PlaceMatch[] = [];
  for (const { words: alias, place } of ALIASES) {
    const { length } = alias;
    for (let index = 0; index + length <= words.length; index += 1) {
      const fits = alias.every(
        (word, i) => words[index + i] === word && !used[index + i],
      );
      if (!fits) continue;
      used.fill(true, index, index + length);
      if (STREET_WORDS.has(words[index + length] ?? "")) continue;
      found.push({ place, index, length });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/** Great-circle (haversine) distance in metres. */
function distanceMeters(
  latitude: number,
  longitude: number,
  place: Neighborhood,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const a =
    Math.sin(radians(place.latitude - latitude) / 2) ** 2 +
    Math.cos(radians(latitude)) *
      Math.cos(radians(place.latitude)) *
      Math.sin(radians(place.longitude - longitude) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/**
 * A borough compares the cafe's borough. A neighborhood needs the same borough
 * and coordinates within its radius.
 */
export function cafeInPlace(cafe: CafeLocation, place: Place): boolean {
  if (cafe.borough !== place.borough) return false;
  if (place.kind === "borough") return true;
  const { latitude, longitude } = cafe;
  if (latitude === null || longitude === null) return false;
  // Coordinates that are not finite give NaN or a huge distance: never inside.
  return distanceMeters(latitude, longitude, place) <= place.radiusMeters;
}

/**
 * The neighborhood to call a cafe's own: of those that hold it, one named in
 * `preferred`, else the one with the nearest centre (ties by name). Null when
 * none holds it.
 */
export function neighborhoodOf(
  cafe: CafeLocation,
  preferred: readonly Neighborhood[] = [],
): Neighborhood | null {
  const inside = NEIGHBORHOODS.filter((place) => cafeInPlace(cafe, place));
  const named = inside.filter(({ name }) =>
    preferred.some((place) => place.name === name),
  );
  // Only a cafe with coordinates is inside a neighborhood.
  const metres = (place: Neighborhood) =>
    distanceMeters(cafe.latitude!, cafe.longitude!, place);
  const [nearest] = (named.length > 0 ? named : inside).sort(
    (a, b) => metres(a) - metres(b) || a.name.localeCompare(b.name, "en"),
  );
  return nearest ?? null;
}

/**
 * True with no places, or when the cafe is in any of them. A borough is ignored
 * when a neighborhood inside it is also named: "Williamsburg, Brooklyn" means
 * Williamsburg.
 */
export function cafeInPlaces(
  cafe: CafeLocation,
  places: readonly Place[],
): boolean {
  const narrowed = places.filter(
    (place) =>
      place.kind === "neighborhood" ||
      !places.some(
        (other) =>
          other.kind === "neighborhood" && other.borough === place.borough,
      ),
  );
  return (
    places.length === 0 || narrowed.some((place) => cafeInPlace(cafe, place))
  );
}
