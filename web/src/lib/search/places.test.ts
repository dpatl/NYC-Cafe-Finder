// @vitest-environment node
//
// Task 279: place names in a search and which cafes are in a place,
// acceptance criteria 1 to 9.
//
// Surface assumed (spec): `web/src/lib/search/places.ts` exports
// `NEIGHBORHOODS`, `normalizeWords`, `findPlaces`, `cafeInPlace` and
// `cafeInPlaces`. A list entry has `name`, `borough`, `latitude`, `longitude`,
// `aliases` and one number whose key starts with "radius" (metres). The module
// is loaded in `beforeAll`, so each test fails by itself when it is missing.
//
// Left open on purpose, because the spec does not decide it:
// - whether a match is `{ place, index, length }` or the place with `index`
//   and `length` on it (`placeOf` reads both; what it returns is what these
//   tests pass on to `cafeInPlace`);
// - how a place says whether it is a borough or a neighborhood;
// - whether a name typed twice gives one match or two;
// - whether letters outside a-z that do not fold (CJK, "ø") are kept;
// - an exactly equal distance: floating point makes it depend on how the
//   formula is written, so the boundary is tested 1 cm each side.
//
// Real data (read-only selects, 2026-12-28): `cafes` (all 4,648 coordinates
// and boroughs read, 251 awkward rows kept, see tests/helpers/places.ts; 150
// names holding a place word) and `cafe_mentions.location_hint` (every
// distinct hint).
//
// Writes: none (pure functions), so "same load twice" becomes "same input,
// same output" and "half-written" does not apply.
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  PIPELINE_BOROUGH_ALIASES,
  PIPELINE_NEIGHBORHOODS,
  SAMPLE_CAFES,
} from "../../../tests/helpers/places";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";

const PLACES_FILE = webPath("src", "lib", "search", "places.ts");

/** NEIGHBORHOODS in the pipeline file on 2026-12-28 (main 209868e). */
const PIPELINE_COUNT = 111;

const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];

/** The words that turn a place name into a street or landmark (spec). */
const STREET_WORDS = [
  ..."ave avenue av st street blvd boulevard rd road pkwy parkway".split(" "),
  ..."dr drive ln lane bridge river bay terminal ferry university".split(" "),
];

interface Place {
  name: string;
  borough?: string;
}

interface Match {
  index: number;
  length: number;
  place?: Place;
}

interface CafeLocation {
  borough: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface PlacesModule {
  NEIGHBORHOODS: ReadonlyArray<Record<string, unknown>>;
  normalizeWords(text: string): string[];
  findPlaces(words: readonly string[]): Match[];
  cafeInPlace(cafe: CafeLocation, place: Place): boolean;
  cafeInPlaces(cafe: CafeLocation, places: readonly Place[]): boolean;
}

let mod: PlacesModule;

beforeAll(async () => {
  const loaded: Record<string, unknown> = existsSync(PLACES_FILE)
    ? ((await import(/* @vite-ignore */ PLACES_FILE)) as Record<
        string,
        unknown
      >)
    : {};
  mod = new Proxy(
    {},
    {
      get(_target, name) {
        const value = loaded[String(name)];
        if (value === undefined) {
          throw new Error(
            `Expected web/src/lib/search/places.ts to export ${String(name)}`,
          );
        }
        return value;
      },
    },
  ) as PlacesModule;
});

// ----------------------------------------------------------------- helpers

const placeOf = (match: Match): Place =>
  match.place ?? (match as unknown as Place);

const search = (text: string): Match[] =>
  mod.findPlaces(mod.normalizeWords(text));

/** Names of the places in a text, in the order given. */
const names = (text: string): string[] =>
  search(text).map((match) => placeOf(match).name);

/** The places in a text, as the other functions take them. */
const placesIn = (text: string): Place[] => search(text).map(placeOf);

function placeNamed(name: string): Place {
  const found = placesIn(name);
  expect(
    found.map((place) => place.name),
    `findPlaces("${name}")`,
  ).toEqual([name]);
  return found[0] as Place;
}

function radiusOf(row: Record<string, unknown>): unknown {
  const keys = Object.keys(row).filter((key) => /^radius/i.test(key));
  expect(keys, `one radius key on ${String(row.name)}`).toHaveLength(1);
  return row[keys[0] as string];
}

const at = (
  borough: string | null,
  latitude: number | null,
  longitude: number | null,
): CafeLocation => ({ borough, latitude, longitude });

const EARTH_RADIUS_M = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

type Direction = "north" | "south" | "east" | "west";
const DIRECTIONS: readonly Direction[] = ["north", "south", "east", "west"];

/** The point exactly `metres` away from a centre on the spec's sphere. */
function moved(
  centre: { latitude: number; longitude: number },
  direction: Direction,
  metres: number,
): { latitude: number; longitude: number } {
  const angle = metres / EARTH_RADIUS_M;
  const { latitude, longitude } = centre;
  if (direction === "north" || direction === "south") {
    const sign = direction === "north" ? 1 : -1;
    return { latitude: latitude + sign * toDegrees(angle), longitude };
  }
  // Same latitude: the haversine formula solved for the longitude.
  const delta =
    2 * Math.asin(Math.sin(angle / 2) / Math.cos(toRadians(latitude)));
  const sign = direction === "east" ? 1 : -1;
  return { latitude, longitude: longitude + sign * toDegrees(delta) };
}

function pipelineRow(name: string) {
  const row = PIPELINE_NEIGHBORHOODS.find((entry) => entry.name === name);
  if (!row) throw new Error(`No pipeline row ${name}`);
  return row;
}

/** A cafe at the centre of a neighborhood, in its borough. */
function cafeAt(name: string): CafeLocation {
  const { borough, latitude, longitude } = pipelineRow(name);
  return at(borough, latitude, longitude);
}

// ------------------------------------------------------------- criterion 1

describe("criterion 1: the example search", () => {
  it("names exactly Williamsburg in Brooklyn, one word at index 5", () => {
    const found = search("quiet cafe with outlets in Williamsburg");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ index: 5, length: 1 });
    expect(placeOf(found[0] as Match)).toMatchObject({
      name: "Williamsburg",
      borough: "Brooklyn",
    });
  });

  it("index and length count words, not characters, for a longer name", () => {
    const found = search("wifi, Upper-West  Side (late)");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ index: 1, length: 3 });
  });
});

describe("normalizeWords", () => {
  it.each<[string, string[]]>([
    ["", []],
    ["   \t\n ", []],
    ["!?.,-()", []],
    ["\u{1F600} \u2615\uFE0F", []],
    ["Quiet  Cafe", ["quiet", "cafe"]],
    ["Wi-Fi", ["wi", "fi"]],
    ["Hell's", ["hells"]],
    ["Hell\u2019s", ["hells"]],
    ["Hell`s", ["hells"]],
    ["St. George", ["st", "george"]],
    ["caf\u00e9", ["cafe"]],
    ["cafe\u0301", ["cafe"]],
    ["DEVOCI\u00d3N", ["devocion"]],
    // Compatibility forms (NFKD): full-width letters, an "fi" ligature, a
    // no-break space; a dotted capital I leaves a combining dot to drop.
    ["\uFF33\uFF4F\uFF28\uFF4F", ["soho"]],
    ["\uFB01di", ["fidi"]],
    ["park\u00a0slope", ["park", "slope"]],
    ["W\u0130LL\u0130AMSBURG", ["williamsburg"]],
    // Any other character separates, one that cannot be seen included.
    ["park\u200bslope", ["park", "slope"]],
    ["80-13 Myrtle_Ave", ["80", "13", "myrtle", "ave"]],
    ["JOE & THE JUICE", ["joe", "the", "juice"]],
    ["Citizen of Soho/Noho", ["citizen", "of", "soho", "noho"]],
  ])("%j gives %j", (text, words) => {
    expect(mod.normalizeWords(text)).toEqual(words);
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: aliases, whatever the case, accents or punctuation", () => {
  it.each([
    ["wburg", "Williamsburg"],
    ["LES", "Lower East Side"],
    ["Bed-Stuy", "Bedford-Stuyvesant"],
    ["HELL'S KITCHEN", "Hell's Kitchen"],
    ["Hell\u2019s Kitchen", "Hell's Kitchen"],
    ["St. George", "St. George"],
    ["uws", "Upper West Side"],
    ["bk", "Brooklyn"],
    ["the bronx", "Bronx"],
    ["staten island", "Staten Island"],
    // Variants of the same.
    ["hells kitchen", "Hell's Kitchen"],
    ["Hell`s   Kitchen!", "Hell's Kitchen"],
    ["BED STUY", "Bedford-Stuyvesant"],
    ["bedstuy", "Bedford-Stuyvesant"],
    ["saint george", "St. George"],
    ["(L\u00c9S)", "Lower East Side"],
    ["Wi\u0301lliamsburg", "Williamsburg"],
    ["\uFF33\uFF4F\uFF28\uFF4F", "SoHo"],
    ["Bronx", "Bronx"],
    ["k-town", "Koreatown"],
  ])("%j is %s", (text, name) => {
    expect(names(text)).toEqual([name]);
  });

  it("sweep: every pipeline name and alias is its place, using all its words", () => {
    const wrong: string[] = [];
    const check = (alias: string, name: string, borough: string | null) => {
      for (const text of [alias, alias.toUpperCase(), alias.toLowerCase()]) {
        const words = mod.normalizeWords(`near ${text} please`);
        const found = mod.findPlaces(words);
        const place = found[0] && placeOf(found[0]);
        const right =
          found.length === 1 &&
          place?.name === name &&
          (borough === null || place.borough === borough) &&
          found[0]?.index === 1 &&
          found[0].length === words.length - 2;
        if (!right) wrong.push(`${text}: ${JSON.stringify(found)}`);
      }
    };
    for (const row of PIPELINE_NEIGHBORHOODS) {
      for (const alias of [row.name, ...row.aliases]) {
        check(alias, row.name, row.borough);
      }
    }
    for (const [name, aliases] of Object.entries(PIPELINE_BOROUGH_ALIASES)) {
      for (const alias of aliases) check(alias, name, null);
    }
    expect(wrong).toEqual([]);
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: longest alias wins, no overlap, text order", () => {
  it.each<[string, string[]]>([
    ["East Williamsburg", ["East Williamsburg"]],
    ["Downtown Brooklyn", ["Downtown Brooklyn"]],
    ["Greenpoint or Williamsburg", ["Greenpoint", "Williamsburg"]],
    ["Williamsburg or Greenpoint", ["Williamsburg", "Greenpoint"]],
    // A longer name after a shorter one does not move to the front.
    [
      "SoHo, Upper East Side, LES",
      ["SoHo", "Upper East Side", "Lower East Side"],
    ],
    ["Williamsburg, East Williamsburg", ["Williamsburg", "East Williamsburg"]],
    ["Williamsburg, Brooklyn", ["Williamsburg", "Brooklyn"]],
    ["Brooklyn: Williamsburg", ["Brooklyn", "Williamsburg"]],
    // Names that hold another name.
    ["Brooklyn Heights", ["Brooklyn Heights"]],
    ["Brooklyn Bridge Park", ["Brooklyn Bridge Park"]],
    ["Brooklyn Navy Yard", ["Navy Yard"]],
    ["Manhattan Beach", ["Manhattan Beach"]],
    ["Midtown Manhattan", ["Midtown"]],
    ["Midtown East", ["Midtown East"]],
    ["Spanish Harlem", ["East Harlem"]],
    ["East Flatbush", ["East Flatbush"]],
    ["the East Village", ["East Village"]],
    ["the village", ["Greenwich Village"]],
    ["Bedford Ave stop", ["Williamsburg"]],
  ])("%j gives %j", (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it("gives the index of each of several places", () => {
    const found = search("Lower East Side or the Bronx or bk");
    expect(found.map(({ index, length }) => [index, length])).toEqual([
      [0, 3],
      [4, 2],
      [7, 1],
    ]);
  });

  it("a name typed twice only ever gives that place", () => {
    const found = names("Astoria astoria");
    expect(new Set(found)).toEqual(new Set(["Astoria"]));
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: streets, landmarks and parts of words", () => {
  it.each([
    "Flatbush Ave",
    "Williamsburg Bridge",
    "tables",
    "FLATBUSH AVE.",
    "Queens Blvd",
    "Harlem River",
    "Jamaica Bay",
    "Fordham University",
    "St. George Ferry Terminal",
    "Coney Island Avenue",
    // The longest name is what the street word belongs to.
    "Rockaway Beach Blvd",
    // Names inside words, unfinished names, and words in the wrong order.
    "Bayridge",
    "queensborough",
    "villager",
    "unless",
    "upper east",
    "side east lower",
    "the",
    "village",
    "clinton",
    "bedford",
    "11211",
    "",
    "   ",
    "\u{1F600}",
    "\u5a01\u5ec9\u65af\u5821",
    "\ud800",
    "constructor",
    "__proto__",
    "toString hasOwnProperty",
  ])("%j names no place", (text) => {
    expect(names(text)).toEqual([]);
  });

  it("no words gives no places", () => {
    expect(mod.findPlaces([])).toEqual([]);
    expect(mod.findPlaces([""])).toEqual([]);
  });

  it.each(["place", "pl", "terrace", "lincoln", "cafe", "stop", "aves"])(
    'a word not in the list keeps the place: "a Williamsburg %s"',
    (word) => {
      expect(names(`a Williamsburg ${word}`)).toEqual(["Williamsburg"]);
    },
  );

  it.each<[string, string[]]>([
    ["Flatbush Ave, Williamsburg", ["Williamsburg"]],
    ["Bedford Ave, Bed-Stuy", ["Bedford-Stuyvesant"]],
    ["Flatbush Ave in Flatbush", ["Flatbush"]],
    ["ave Flatbush", ["Flatbush"]],
  ])("a street does not hide a place beside it: %j gives %j", (text, all) => {
    expect(names(text)).toEqual(all);
  });

  it("sweep: every name and alias before every street word names no place", () => {
    const aliases = [
      ...PIPELINE_NEIGHBORHOODS.flatMap((row) => [row.name, ...row.aliases]),
      ...Object.values(PIPELINE_BOROUGH_ALIASES).flat(),
    ];
    const wrong: string[] = [];
    for (const alias of aliases) {
      for (const word of STREET_WORDS) {
        const text = `${alias} ${word}`;
        const found = names(text);
        if (found.length > 0) wrong.push(`${text}: ${found.join(", ")}`);
      }
    }
    expect(aliases).toHaveLength(PIPELINE_COUNT + 57 + 8);
    expect(wrong).toEqual([]);
  });
});

describe("real text: location hints and cafe names", () => {
  // Every distinct `location_hint` that is not simply a listed name.
  it.each<[string, string[]]>([
    ["North Williamsburg", ["Williamsburg"]],
    ["West Harlem", ["Harlem"]],
    ["Lower Manhattan", ["Manhattan"]],
    ["Manhattan Valley", ["Manhattan"]],
    ["Manhattan West", ["Manhattan"]],
    ["Coney Island Ave", []],
    ["Middle Village", []],
    ["Hunters Point", []],
    ["Lincoln Terrace Park", []],
    ["Washington Square Park", []],
    ["Grand Central", []],
    ["Theater District", []],
    ["Kensington", []],
    ["Seaport", []],
  ])("hint %j gives %j", (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it.each<[string, string[]]>([
    ['Ninja Bubble Tea "Williamsburg Brooklyn"', ["Williamsburg", "Brooklyn"]],
    [
      "THE LE LABO CAFE OF WILLIAMSBURG BROOKLYN N.Y.C",
      ["Williamsburg", "Brooklyn"],
    ],
    ["Citizen of Soho - A Breakfast Restaurant & Cafe", ["SoHo"]],
    ["Between the Bread Eatery - Midtown West", ["Hell's Kitchen"]],
    ["Bora Bora Smoothie Cafe - Bay Ridge", ["Bay Ridge"]],
    ["LIBRARY BAR AT SHERATON NEW YORK TIMES SQUARE", ["Midtown"]],
    ["West Greenwich Village", ["Greenwich Village"]],
    ["Black Cat LES", ["Lower East Side"]],
    ["CAPITAL ONE THE BRONX", ["Bronx"]],
    ["The Village Luncheonette", ["Greenwich Village"]],
    ["Tsaocaa Tea Bayside & I'm Mochi Donut", ["Bayside"]],
    ["Tous Les Jours", ["Lower East Side"]],
    ["Qahwah House Coffee - Bayridge", []],
    ["Queensborough Community College Cafeteria", []],
    ["QA Cafe Harlem13", []],
    ["Time Square Cafe", []],
    ["Ellis Island Cafe", []],
    ["VILLAGE CREPERIE", []],
    ["PELHAM BAY LOUNGE", []],
  ])("cafe name %j gives %j", (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it("sweep: 3,000 mixed searches keep order, never overlap and never take a street", () => {
    const byWords = new Map<string, string>();
    for (const row of PIPELINE_NEIGHBORHOODS) {
      for (const alias of [row.name, ...row.aliases]) {
        byWords.set(mod.normalizeWords(alias).join(" "), row.name);
      }
    }
    for (const [name, aliases] of Object.entries(PIPELINE_BOROUGH_ALIASES)) {
      for (const alias of aliases) byWords.set(alias.toLowerCase(), name);
    }
    const vocabulary = [
      ...new Set([...byWords.keys()].flatMap((alias) => alias.split(" "))),
      ...byWords.keys(),
      ...STREET_WORDS,
      ..."quiet cafe with outlets in or near place".split(" "),
    ];
    // A fixed linear congruential generator: the same searches every run.
    let seed = 279;
    const next = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * below);
    };
    const problems: string[] = [];
    let total = 0;
    for (let run = 0; run < 3000; run += 1) {
      const words = Array.from(
        { length: 1 + next(7) },
        () => vocabulary[next(vocabulary.length)] as string,
      )
        .join(" ")
        .split(" ");
      const found = mod.findPlaces(words);
      let free = 0;
      for (const match of found) {
        const end = match.index + match.length;
        const used = words.slice(match.index, end).join(" ");
        const ok =
          match.index >= free &&
          match.length > 0 &&
          end <= words.length &&
          byWords.get(used) === placeOf(match).name &&
          !STREET_WORDS.includes(words[end] ?? "");
        if (!ok) problems.push(`${words.join(" ")}: ${JSON.stringify(match)}`);
        free = end;
        total += 1;
      }
    }
    expect(problems).toEqual([]);
    expect(total).toBeGreaterThan(1000);
  });
});

// ------------------------------------------------------------- criterion 5

describe("criterion 5: the list", () => {
  it(`holds ${PIPELINE_COUNT} neighborhoods with unique names`, () => {
    expect(PIPELINE_NEIGHBORHOODS).toHaveLength(PIPELINE_COUNT);
    expect(mod.NEIGHBORHOODS).toHaveLength(PIPELINE_COUNT);
    expect(new Set(mod.NEIGHBORHOODS.map((row) => row.name)).size).toBe(
      PIPELINE_COUNT,
    );
  });

  it("each has one of the five boroughs, a radius above 0 and NYC coordinates", () => {
    for (const row of mod.NEIGHBORHOODS) {
      const label = String(row.name);
      expect(BOROUGHS, label).toContain(row.borough);
      expect(radiusOf(row), label).toBeGreaterThan(0);
      expect(row.latitude, label).toBeGreaterThanOrEqual(40.4);
      expect(row.latitude, label).toBeLessThanOrEqual(41.0);
      expect(row.longitude, label).toBeGreaterThanOrEqual(-74.3);
      expect(row.longitude, label).toBeLessThanOrEqual(-73.6);
    }
  });

  it("no name or alias, once normalized, belongs to two places", () => {
    const owners = new Map<string, Set<string>>();
    const own = (alias: string, name: string) => {
      const key = mod.normalizeWords(alias).join(" ");
      expect(key, `${name}: ${alias}`).not.toBe("");
      owners.set(key, (owners.get(key) ?? new Set()).add(name));
    };
    for (const row of mod.NEIGHBORHOODS) {
      for (const alias of [row.name, ...(row.aliases as string[])]) {
        own(String(alias), String(row.name));
      }
    }
    for (const [name, aliases] of Object.entries(PIPELINE_BOROUGH_ALIASES)) {
      for (const alias of aliases) own(alias, name);
    }
    const shared = [...owners].filter(([, places]) => places.size > 1);
    expect(shared.map(([alias]) => alias)).toEqual([]);
  });

  it("every entry is copied without a slip: borough, centre, radius, aliases", () => {
    const byName = (a: { name: string }, b: { name: string }) =>
      a.name < b.name ? -1 : 1;
    const copied = mod.NEIGHBORHOODS.map((row) => ({
      name: String(row.name),
      borough: row.borough,
      latitude: row.latitude,
      longitude: row.longitude,
      radius: radiusOf(row),
      aliases: [...(row.aliases as string[])].sort(),
    })).sort(byName);
    const expected = PIPELINE_NEIGHBORHOODS.map((row) => ({
      ...row,
      aliases: [...row.aliases].sort(),
    })).sort(byName);
    expect(copied).toEqual(expected);
  });
});

// ------------------------------------------------------------- criterion 6

describe("criterion 6: a cafe in a place", () => {
  const { latitude, longitude, radius } = pipelineRow("Williamsburg");
  const centre = { latitude, longitude };

  it("a Brooklyn cafe at the Williamsburg centre is in, one 2 km away is not", () => {
    const place = placeNamed("Williamsburg");
    expect(mod.cafeInPlace(at("Brooklyn", latitude, longitude), place)).toBe(
      true,
    );
    for (const direction of DIRECTIONS) {
      const far = moved(centre, direction, 2000);
      expect(
        mod.cafeInPlace({ borough: "Brooklyn", ...far }, place),
        direction,
      ).toBe(false);
    }
  });

  it.each(["Manhattan", "Queens", null])(
    "the same point with borough %j is not in Williamsburg",
    (borough) => {
      expect(
        mod.cafeInPlace(
          at(borough, latitude, longitude),
          placeNamed("Williamsburg"),
        ),
      ).toBe(false);
    },
  );

  it.each<[string, number | null, number | null]>([
    ["null", null, null],
    ["NaN", NaN, NaN],
    ["only a latitude", latitude, null],
    ["only a longitude", null, longitude],
    ["a NaN latitude", NaN, longitude],
    ["a NaN longitude", latitude, NaN],
    ["infinite", Infinity, -Infinity],
    ["zero", 0, 0],
  ])(
    "%s coordinates: in no neighborhood, but in the borough",
    (_, lat, lng) => {
      for (const row of PIPELINE_NEIGHBORHOODS) {
        const cafe = at(row.borough, lat, lng);
        expect(mod.cafeInPlace(cafe, placeNamed(row.name)), row.name).toBe(
          false,
        );
      }
      expect(
        mod.cafeInPlace(at("Brooklyn", lat, lng), placeNamed("Brooklyn")),
      ).toBe(true);
    },
  );

  it("a borough compares the borough only, never the coordinates", () => {
    for (const name of BOROUGHS) {
      const place = placeNamed(name);
      for (const borough of [...BOROUGHS, null]) {
        expect(
          mod.cafeInPlace(at(borough, latitude, longitude), place),
          `${borough} cafe in ${name}`,
        ).toBe(borough === name);
      }
    }
  });

  it("the edge of Williamsburg: 1 cm inside is in, 1 cm outside is not", () => {
    const place = placeNamed("Williamsburg");
    for (const direction of DIRECTIONS) {
      const inside = moved(centre, direction, radius - 0.01);
      const outside = moved(centre, direction, radius + 0.01);
      expect(
        mod.cafeInPlace({ borough: "Brooklyn", ...inside }, place),
        `inside ${direction}`,
      ).toBe(true);
      expect(
        mod.cafeInPlace({ borough: "Brooklyn", ...outside }, place),
        `outside ${direction}`,
      ).toBe(false);
    }
  });

  it("sweep: the edge of every neighborhood, 10 cm each side, four directions", () => {
    const wrong: string[] = [];
    for (const row of PIPELINE_NEIGHBORHOODS) {
      const place = placeNamed(row.name);
      for (const direction of DIRECTIONS) {
        for (const [offset, expected] of [
          [-0.1, true],
          [0.1, false],
        ] as const) {
          const point = moved(row, direction, row.radius + offset);
          const cafe = { borough: row.borough, ...point };
          if (mod.cafeInPlace(cafe, place) !== expected) {
            wrong.push(`${row.name} ${direction} ${offset}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("sweep: 251 real cafes are in exactly the neighborhoods the pipeline says", () => {
    expect(SAMPLE_CAFES).toHaveLength(251);
    const places = PIPELINE_NEIGHBORHOODS.map((row) => placeNamed(row.name));
    const wrong: string[] = [];
    for (const cafe of SAMPLE_CAFES) {
      const inside = places
        .filter((place) => mod.cafeInPlace(cafe, place))
        .map((place) => place.name)
        .sort();
      const expected = [...cafe.inside].sort();
      if (inside.join() !== expected.join()) {
        wrong.push(`${cafe.id}: got [${inside}], expected [${expected}]`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

// ------------------------------------------------------------- criterion 7

describe("criterion 7: a cafe in any of the named places", () => {
  const brooklynOutside = cafeAt("Bay Ridge");

  it("no places accepts every cafe, one without borough or coordinates too", () => {
    for (const cafe of [...SAMPLE_CAFES, at(null, null, null)]) {
      expect(mod.cafeInPlaces(cafe, [])).toBe(true);
    }
  });

  it.each(["Williamsburg, Brooklyn", "Brooklyn, Williamsburg", "bk wburg"])(
    "%j means Williamsburg only",
    (text) => {
      const places = placesIn(text);
      expect(places).toHaveLength(2);
      expect(mod.cafeInPlaces(cafeAt("Williamsburg"), places)).toBe(true);
      expect(mod.cafeInPlaces(brooklynOutside, places)).toBe(false);
      expect(mod.cafeInPlaces(at("Brooklyn", null, null), places)).toBe(false);
    },
  );

  it("[Williamsburg, Astoria] accepts cafes of both and no others", () => {
    const places = placesIn("Williamsburg or Astoria");
    expect(places).toHaveLength(2);
    expect(mod.cafeInPlaces(cafeAt("Williamsburg"), places)).toBe(true);
    expect(mod.cafeInPlaces(cafeAt("Astoria"), places)).toBe(true);
    expect(mod.cafeInPlaces(brooklynOutside, places)).toBe(false);
    expect(mod.cafeInPlaces(cafeAt("Flushing"), places)).toBe(false);
  });

  it("[Brooklyn] accepts every Brooklyn cafe and no other", () => {
    const places = placesIn("Brooklyn");
    expect(places).toHaveLength(1);
    for (const cafe of SAMPLE_CAFES) {
      expect(mod.cafeInPlaces(cafe, places), String(cafe.id)).toBe(
        cafe.borough === "Brooklyn",
      );
    }
  });

  it("a borough stays when the named neighborhood is in another borough", () => {
    const places = placesIn("Brooklyn or Astoria");
    expect(places).toHaveLength(2);
    expect(mod.cafeInPlaces(brooklynOutside, places)).toBe(true);
    expect(mod.cafeInPlaces(cafeAt("Astoria"), places)).toBe(true);
    expect(mod.cafeInPlaces(cafeAt("Flushing"), places)).toBe(false);
  });

  it("only the borough that holds a named neighborhood is ignored", () => {
    const places = placesIn("Williamsburg, Brooklyn or Queens");
    expect(places).toHaveLength(3);
    expect(mod.cafeInPlaces(cafeAt("Williamsburg"), places)).toBe(true);
    expect(mod.cafeInPlaces(brooklynOutside, places)).toBe(false);
    expect(mod.cafeInPlaces(cafeAt("Flushing"), places)).toBe(true);
    expect(mod.cafeInPlaces(cafeAt("SoHo"), places)).toBe(false);
  });

  it("sweep: every neighborhood with its borough named filters like it alone", () => {
    const wrong: string[] = [];
    for (const row of PIPELINE_NEIGHBORHOODS) {
      const alone = placeNamed(row.name);
      const both = [placeNamed(row.borough), alone];
      for (const cafe of SAMPLE_CAFES) {
        const expected = cafe.inside.includes(row.name);
        if (
          mod.cafeInPlaces(cafe, [alone]) !== expected ||
          mod.cafeInPlaces(cafe, both) !== expected
        ) {
          wrong.push(`${row.name}: cafe ${cafe.id}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

// ------------------------------------------------------------- criterion 8

describe("criterion 8: the committed fixture", () => {
  it.each([
    [1234, true],
    [2210, true],
    [73, false],
    [1109, false],
  ])("cafe %i in Williamsburg: %s", (id, expected) => {
    const cafe = loadFixture().cafes.find((row) => row.id === id);
    if (!cafe) throw new Error(`No cafe ${id} in the fixture`);
    const place = placeNamed("Williamsburg");
    expect(mod.cafeInPlace(cafe, place)).toBe(expected);
    expect(mod.cafeInPlaces(cafe, [place])).toBe(expected);
  });
});

// ------------------------------------------------------------- criterion 9

describe("criterion 9: pure and client safe", () => {
  it("deep-frozen input works and the same input gives the same output", () => {
    const words = deepFreeze(
      mod.normalizeWords("Greenpoint or Williamsburg, Brooklyn"),
    );
    const first = mod.findPlaces(words);
    const before = JSON.stringify(first);
    const places = deepFreeze(first.map(placeOf));
    const cafe = deepFreeze(cafeAt("Williamsburg"));
    for (let run = 0; run < 2; run += 1) {
      expect(mod.cafeInPlaces(cafe, places)).toBe(true);
      expect(places.map((place) => mod.cafeInPlace(cafe, place))).toEqual([
        false,
        true,
        true,
      ]);
    }
    expect(JSON.stringify(mod.findPlaces(words))).toBe(before);
    expect(words).toEqual(["greenpoint", "or", "williamsburg", "brooklyn"]);
  });

  it("changing a returned list does not change the next answer", () => {
    search("Williamsburg").length = 0;
    mod.normalizeWords("Williamsburg").length = 0;
    expect(names("Williamsburg")).toEqual(["Williamsburg"]);
  });

  // Amended by task 464: the shared distance helper is the one import allowed
  // (was: only type imports). `src/lib/geo.test.ts` checks that it is client safe.
  it("the module imports only types and the distance helper, no network and no file reads", () => {
    const source = existsSync(PLACES_FILE)
      ? readFileSync(PLACES_FILE, "utf8")
      : "";
    expect(source, "web/src/lib/search/places.ts exists").not.toBe("");
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(
        /^import \{ distanceMeters \} from "(?:\.\.\/geo|@\/lib\/geo)";$/m,
        "",
      );
    expect(code).not.toMatch(/^\s*import\s+(?!type\b)/m);
    expect(code).not.toMatch(/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/);
    expect(code).not.toMatch(/^\s*export\s+(?!type\b)[^;=(]*\bfrom\s*["']/m);
  });

  it("the header names the pipeline file, the copy date and that circles are approximate", () => {
    const source = existsSync(PLACES_FILE)
      ? readFileSync(PLACES_FILE, "utf8")
      : "";
    const header = source.slice(0, source.search(/^(import|export|const)\b/m));
    expect(header).toContain("pipeline/matching/neighborhoods.py");
    expect(header).toMatch(/\b20\d\d-\d\d-\d\d\b/);
    expect(header).toMatch(/approximate/i);
  });
});
