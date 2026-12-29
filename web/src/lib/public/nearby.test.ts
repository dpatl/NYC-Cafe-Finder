// @vitest-environment node
//
// Task 329: work-friendly cafes near a cafe nothing is known about, acceptance
// criteria 1 to 8 (criterion 9 is in `src/lib/geo.test.ts`). No network.
//
// Surface assumed (spec): `web/src/lib/public/nearby.ts` exports
// `nearbyWorkCafes(data, id)`. It is loaded by path so the type-check passes
// before the file exists. `server-only` is deliberately NOT mocked: the real
// package throws here, so these tests also fail if the module pulls it in.
//
// Left open: a cafe at exactly 1,600 m ("inclusive"). Floating point decides
// it, so the limit is tested 1 m and 1 cm each side.
//
// Real data: the fixture; `liveSample()` (real rows of task 281); and SHARED,
// cafes at one coordinate, read from `cafes` with a read-only select on
// 2026-12-29. The table then had no match-excluded work-friendly cafe, no
// half-filled and no non-finite coordinate, so those cases are made up.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "../../../tests/helpers/search-cafes";
import { publicCafePage, type CafeFact } from "./cafe-page";
import type { PublicDataset } from "./data";

const NEARBY_MODULE = "src/lib/public/nearby.ts";

interface NearbyCafe {
  id: number;
  name: string;
  facts: CafeFact[];
  distance: string;
}
type NearbyWorkCafes = (data: PublicDataset, id: number) => NearbyCafe[];

let nearbyWorkCafes: NearbyWorkCafes;

beforeAll(async () => {
  const file = webPath(NEARBY_MODULE);
  const loaded: Record<string, unknown> = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Record<string, unknown>)
    : {};
  nearbyWorkCafes = (...args) => {
    if (typeof loaded.nearbyWorkCafes !== "function") {
      throw new Error(
        `Expected web/${NEARBY_MODULE} to export nearbyWorkCafes`,
      );
    }
    return (loaded.nearbyWorkCafes as NearbyWorkCafes)(...args);
  };
});

// ----------------------------------------------------------------- helpers

const fixture = (): PublicDataset => loadFixture();

const idsOf = (data: PublicDataset, id: number): number[] =>
  nearbyWorkCafes(data, id).map((cafe) => cafe.id);

const EARTH_RADIUS_M = 6_371_000;
const LIMIT_M = 1_600;
const TENTH_MILE_M = 160.9344;
const CENTRE = { latitude: 40.7081, longitude: -73.9571 };

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (angle: number) => (angle * 180) / Math.PI;

type Direction = "north" | "south" | "east" | "west";

/** The point `metres` away from CENTRE on the spec's sphere. */
function away(metres: number, direction: Direction = "north") {
  const { latitude, longitude } = CENTRE;
  const angle = metres / EARTH_RADIUS_M;
  const sign = direction === "north" || direction === "east" ? 1 : -1;
  if (direction === "north" || direction === "south")
    return { latitude: latitude + sign * degrees(angle), longitude };
  // Same latitude: the haversine formula solved for the longitude.
  const delta =
    2 * Math.asin(Math.sin(angle / 2) / Math.cos(radians(latitude)));
  return { latitude, longitude: longitude + sign * degrees(delta) };
}

const VIEWED = 1000;

/** The viewed cafe: at CENTRE, with nothing known about it. */
const viewed = (values: Partial<SearchCafe> = {}): SearchCafe =>
  searchCafe({ id: VIEWED, name: "VIEWED", ...CENTRE, ...values });

/** A work-friendly cafe `metres` from the viewed one. */
const friendly = (
  id: number,
  metres: number,
  values: Partial<SearchCafe> = {},
  direction: Direction = "north",
): SearchCafe =>
  searchCafe({
    id,
    name: `FRIENDLY ${id}`,
    work_friendly: true,
    ...away(metres, direction),
    ...values,
  });

/** The label of a single work-friendly cafe `metres` away. */
function labelAt(metres: number, direction?: Direction): string | undefined {
  const data = dataset([viewed(), friendly(1, metres, {}, direction)]);
  return nearbyWorkCafes(data, VIEWED)[0]?.distance;
}

/** Great-circle distance by the angle between two vectors: a second formula. */
function metresBetween(from: SearchCafe, to: SearchCafe): number {
  const vector = (cafe: SearchCafe) => {
    const lat = radians(cafe.latitude!);
    const lon = radians(cafe.longitude!);
    return [
      Math.cos(lat) * Math.cos(lon),
      Math.cos(lat) * Math.sin(lon),
      Math.sin(lat),
    ] as const;
  };
  const [a, b, c] = vector(from);
  const [x, y, z] = vector(to);
  const cross = Math.hypot(b * z - c * y, c * x - a * z, a * y - b * x);
  return EARTH_RADIUS_M * Math.atan2(cross, a * x + b * y + c * z);
}

function expectedLabel(metres: number): string {
  const tenths = Math.round(metres / TENTH_MILE_M);
  if (tenths === 0) return "less than 0.1 miles away";
  if (tenths === 10) return "about 1 mile away";
  return `about 0.${tenths} miles away`;
}

/** The spec's rule written out again, for the sweeps. */
function expectedFor(data: PublicDataset, id: number): NearbyCafe[] {
  const page = publicCafePage(data, id);
  if (!page?.location || page.facts.length > 0) return [];
  const from = data.cafes.find((cafe) => cafe.id === id)!;
  return data.cafes
    .filter(
      (cafe) =>
        cafe.id !== id &&
        cafe.work_friendly === true &&
        cafe.match_exclude === null &&
        Number.isFinite(cafe.latitude) &&
        Number.isFinite(cafe.longitude),
    )
    .map((cafe) => ({ cafe, metres: metresBetween(from, cafe) }))
    .filter(({ metres }) => metres <= LIMIT_M)
    .sort((a, b) => a.metres - b.metres || a.cafe.id - b.cafe.id)
    .slice(0, 3)
    .map(({ cafe, metres }) => ({
      id: cafe.id,
      name: cafe.name,
      facts: publicCafePage(data, cafe.id)!.facts,
      distance: expectedLabel(metres),
    }));
}

// id, name, latitude, longitude, work_friendly, match_exclude
const SHARED_ROWS: ReadonlyArray<
  [number, string, number, number, true | null, string | null]
> = [
  [83, "% Arabica", 40.758747437799, -73.978692223615, null, null],
  [
    1766,
    "STARBUCKS COFFEE # 85552",
    40.758747437799,
    -73.978692223615,
    true,
    null,
  ],
  [
    2023,
    "THE HUB @ SHEPPARD MULLIN",
    40.758747437799,
    -73.978692223615,
    null,
    "not_a_cafe",
  ],
  [130, "BAR TORINO", 40.754242519519, -73.999390010214, null, null],
  [
    1663,
    "STARBUCKS COFFEE # 71892",
    40.754242519519,
    -73.999390010214,
    true,
    null,
  ],
  // Two work-friendly cafes at one coordinate: a real tie.
  [1809, "STARBUCKS", 40.756556290303, -74.003808057183, true, null],
  [1664, "STARBUCKS", 40.756556290303, -74.003808057183, true, null],
];

const shared = (): PublicDataset =>
  dataset(
    SHARED_ROWS.map(
      ([id, name, latitude, longitude, work_friendly, match_exclude]) =>
        searchCafe({
          id,
          name,
          latitude,
          longitude,
          work_friendly,
          match_exclude,
        }),
    ),
  );

const SOURCES: Array<[string, () => PublicDataset]> = [
  ["the fixture", fixture],
  ["the live sample", liveSample],
  ["real cafes at one coordinate", shared],
];

// ------------------------------------------------------------- criterion 1

const FIXTURE_IDS: ReadonlyArray<[number, number[]]> = [
  [73, [2562, 611]],
  [142, [20, 24]],
  [434, [24]],
  [463, [20, 24]],
  [568, [24]],
  [1109, [2562, 611]],
  [1172, [611]],
  [1234, [611, 2562]],
  [1987, [20]],
  [2210, [611, 2562]],
];

describe("criterion 1: which cafes, on the fixture", () => {
  it.each(FIXTURE_IDS)("cafe %i gives %j in this order", (id, expected) => {
    expect(idsOf(fixture(), id)).toEqual(expected);
  });

  it("every other cafe of the fixture gives []", () => {
    const data = fixture();
    const listed = new Set(FIXTURE_IDS.map(([id]) => id));
    const others = data.cafes.filter((cafe) => !listed.has(cafe.id));
    expect(others).toHaveLength(37);
    for (const { id } of others)
      expect(nearbyWorkCafes(data, id), `cafe ${id}`).toEqual([]);

    // The groups the criterion names are all among them.
    const pages = others.map(({ id }) => publicCafePage(data, id));
    const noFacts = pages.filter((page) => page?.facts.length === 0);
    expect(noFacts).toHaveLength(20);
    // One of the 20 has no coordinates.
    expect(
      noFacts.filter((page) => !page?.location).map((page) => page?.id),
    ).toEqual([163]);
    expect(pages).toContain(null);
    expect(pages.some((page) => page && page.facts.length > 0)).toBe(true);
  });

  it.each([999_999, 0, -1, 611.5, NaN, Infinity])(
    "unknown id %s gives []",
    (id) => {
      expect(nearbyWorkCafes(fixture(), id)).toEqual([]);
    },
  );

  it("no cafes at all, and no work-friendly cafe, give []", () => {
    expect(nearbyWorkCafes(dataset([]), 1)).toEqual([]);
    expect(nearbyWorkCafes(dataset([viewed()]), VIEWED)).toEqual([]);
  });

  it.each(SOURCES)(
    "sweep over %s: the whole rule for every cafe",
    (_n, get) => {
      const data = get();
      let suggested = 0;
      for (const { id } of data.cafes) {
        const result = nearbyWorkCafes(data, id);
        expect(result, `cafe ${id}`).toEqual(expectedFor(data, id));
        suggested += result.length;
      }
      expect(suggested).toBeGreaterThan(3);
    },
  );
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: distance labels", () => {
  it.each([
    [1172, 611, "about 0.2 miles away"],
    [73, 2562, "about 0.3 miles away"],
    [73, 611, "about 1 mile away"],
    [2210, 611, "about 0.1 miles away"],
  ])("fixture cafe %i to %i: %s", (from, to, label) => {
    const found = nearbyWorkCafes(fixture(), from).find(({ id }) => id === to);
    expect(found?.distance).toBe(label);
  });

  it("50 m away and the same coordinates are less than 0.1 miles", () => {
    expect(labelAt(50)).toBe("less than 0.1 miles away");
    expect(labelAt(0)).toBe("less than 0.1 miles away");
  });

  it("real cafes in one building are less than 0.1 miles apart", () => {
    expect(nearbyWorkCafes(shared(), 83)).toEqual([
      {
        id: 1766,
        name: "STARBUCKS COFFEE # 85552",
        facts: publicCafePage(shared(), 1766)!.facts,
        distance: "less than 0.1 miles away",
      },
    ]);
  });

  // Half of a tenth of a mile is 80.4672 m.
  it.each([
    [80.4, "less than 0.1 miles away"],
    [80.5, "about 0.1 miles away"],
    [241.3, "about 0.1 miles away"],
    [241.5, "about 0.2 miles away"],
    [1367.9, "about 0.8 miles away"],
    [1368, "about 0.9 miles away"],
    [1528.8, "about 0.9 miles away"],
    [1528.9, "about 1 mile away"],
    [1599, "about 1 mile away"],
  ])("each side of a rounding step: %d m is %s", (metres, label) => {
    expect(labelAt(metres)).toBe(label);
  });

  it("sweep: every 7 m up to the limit has a plain one-decimal label", () => {
    const seen = new Set<string>();
    for (let metres = 0; metres < LIMIT_M; metres += 7) {
      const label = labelAt(metres, "east");
      expect(label, `${metres} m`).toBe(expectedLabel(metres));
      seen.add(label!);
    }
    expect(seen.size).toBe(11);
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: the nearest three, nearest first", () => {
  const five = () => [
    friendly(1, 900),
    friendly(2, 300, {}, "east"),
    friendly(3, 1200, {}, "south"),
    friendly(4, 100, {}, "west"),
    friendly(5, 600),
  ];

  it("five in range give the nearest three, whatever the input order", () => {
    const cafes = [...five(), viewed()];
    for (let turn = 0; turn < cafes.length; turn += 1) {
      const turned = [...cafes.slice(turn), ...cafes.slice(0, turn)];
      expect(idsOf(dataset(turned), VIEWED)).toEqual([4, 2, 5]);
      expect(idsOf(dataset(turned.reverse()), VIEWED)).toEqual([4, 2, 5]);
    }
  });

  it("equal distances are ordered by id as numbers, whatever the order", () => {
    // As text, "10" sorts before "9".
    const tied = [friendly(10, 400), friendly(9, 400), friendly(200, 400)];
    for (const cafes of [tied, [...tied].reverse()])
      expect(idsOf(dataset([viewed(), ...cafes]), VIEWED)).toEqual([
        9, 10, 200,
      ]);
  });

  it("a tie at third place keeps the lower id", () => {
    const tied = [friendly(8, 500), friendly(7, 500), friendly(6, 500)];
    const near = friendly(99, 100);
    for (const cafes of [tied, [...tied].reverse()])
      expect(idsOf(dataset([...cafes, near, viewed()]), VIEWED)).toEqual([
        99, 6, 7,
      ]);
  });

  it("the unrounded distance decides, not the label or the id", () => {
    // Both read "about 0.3 miles away".
    const data = dataset([viewed(), friendly(1, 500), friendly(2, 499)]);
    const result = nearbyWorkCafes(data, VIEWED);
    expect(result.map(({ id }) => id)).toEqual([2, 1]);
    expect(result[0]!.distance).toBe(result[1]!.distance);
  });

  it("a real tie: two Starbucks at one coordinate", () => {
    expect(idsOf(shared(), 130)).toEqual([1663, 1664, 1809]);
  });

  it("cafes that do not count take no place among the three", () => {
    const data = dataset([
      viewed(),
      friendly(1, 10, { work_friendly: null }),
      friendly(2, 20, { match_exclude: "generic_name" }),
      friendly(3, 30, { latitude: null }),
      friendly(4, 700),
      friendly(5, 800),
      friendly(6, 900),
    ]);
    expect(idsOf(data, VIEWED)).toEqual([4, 5, 6]);
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: the 1,600 m limit", () => {
  it.each<Direction>(["north", "south", "east", "west"])(
    "going %s, 1,599 m is in and 1,601 m is out",
    (direction) => {
      for (const [metres, expected] of [
        [1599, [1]],
        [1599.99, [1]],
        [1600.01, []],
        // Would be in if the distance were rounded first.
        [1600.4, []],
        [1601, []],
      ] as const) {
        const cafe = friendly(1, metres, {}, direction);
        expect(idsOf(dataset([viewed(), cafe]), VIEWED), `${metres} m`).toEqual(
          expected,
        );
      }
    },
  );
});

// ------------------------------------------------------------- criterion 5

describe("criterion 5: never returned", () => {
  const near = friendly(2, 200);

  it.each<[string, Partial<SearchCafe>]>([
    ["match-excluded", { match_exclude: "not_a_cafe" }],
    ["match-excluded with a blank reason", { match_exclude: "" }],
    ["work_friendly false", { work_friendly: false }],
    ["work_friendly null", { work_friendly: null }],
    ["no latitude", { latitude: null }],
    ["no longitude", { longitude: null }],
    ["no coordinates", { latitude: null, longitude: null }],
    ["latitude NaN", { latitude: NaN }],
    ["longitude NaN", { longitude: NaN }],
    ["latitude Infinity", { latitude: Infinity }],
    ["longitude -Infinity", { longitude: -Infinity }],
    ["latitude as text", { latitude: "40.7081" as unknown as number }],
  ])("a cafe with %s, even with confirmed facts", (_name, values) => {
    const data = dataset(
      [friendly(1, 100, values), viewed(), near],
      [searchMention(1, { wifi: "good", laptop_friendly: "yes" })],
    );
    expect(idsOf(data, VIEWED)).toEqual([2]);
  });

  it("a missing coordinate is not read as 0", () => {
    const data = dataset([
      viewed({ latitude: 0, longitude: 0 }),
      friendly(1, 0, { latitude: null, longitude: null }),
      friendly(2, 0, { latitude: 0, longitude: 0 }),
    ]);
    expect(idsOf(data, VIEWED)).toEqual([2]);
  });

  it.each<[string, Partial<SearchCafe>]>([
    ["match-excluded", { match_exclude: "generic_name" }],
    ["without a latitude", { latitude: null }],
    ["without a longitude", { longitude: null }],
    ["with latitude NaN", { latitude: NaN }],
    ["with longitude Infinity", { longitude: Infinity }],
  ])("a viewed cafe %s gives []", (_name, values) => {
    expect(nearbyWorkCafes(dataset([viewed(values), near]), VIEWED)).toEqual(
      [],
    );
  });

  it.each(SOURCES)("sweep over %s: only cafes that may be shown", (_n, get) => {
    const data = get();
    for (const { id } of data.cafes) {
      for (const found of nearbyWorkCafes(data, id)) {
        expect(found.id).not.toBe(id);
        const cafe = data.cafes.find((other) => other.id === found.id)!;
        expect(cafe.work_friendly).toBe(true);
        expect(cafe.match_exclude).toBeNull();
        expect(Number.isFinite(cafe.latitude)).toBe(true);
        expect(Number.isFinite(cafe.longitude)).toBe(true);
      }
    }
  });
});

// ------------------------------------------------------------- criterion 6

describe("criterion 6: when the viewed cafe counts as unknown", () => {
  const near = friendly(2, 200);

  it("only unconfirmed mentions: still gets suggestions", () => {
    const data = dataset(
      [viewed(), near],
      [
        searchMention(VIEWED, { wifi: "good", laptop_friendly: "yes" }, true),
        searchMention(VIEWED, { outlets: "none" }, true),
      ],
    );
    expect(idsOf(data, VIEWED)).toEqual([2]);
  });

  it("work_friendly false and no confirmed facts: still gets suggestions", () => {
    const cafe = viewed({ work_friendly: false });
    expect(idsOf(dataset([cafe, near]), VIEWED)).toEqual([2]);
  });

  it("confirmed mentions that say nothing about working there", () => {
    const data = dataset(
      [viewed(), near],
      [
        searchMention(VIEWED),
        searchMention(VIEWED, { what_to_order: "flat white" }),
        searchMention(VIEWED, { wifi: "no idea" }),
      ],
    );
    expect(idsOf(data, VIEWED)).toEqual([2]);
  });

  it("another cafe's facts, and those of no cafe, do not count", () => {
    const data = dataset(
      [viewed(), near],
      [
        searchMention(2, { wifi: "good" }),
        { ...searchMention(VIEWED, { wifi: "good" }), cafe_id: null },
      ],
    );
    expect(idsOf(data, VIEWED)).toEqual([2]);
  });

  it.each<Record<string, string>>([
    { wifi: "good" },
    { wifi: "none" },
    { outlets: "few" },
    { noise: "loud" },
    { seating: "limited" },
    { laptop_friendly: "no" },
    { laptop_policy: "time_limit" },
  ])("a single confirmed work fact gives []: %j", (values) => {
    const data = dataset([viewed(), near], [searchMention(VIEWED, values)]);
    expect(nearbyWorkCafes(data, VIEWED)).toEqual([]);
  });

  it("a viewed cafe that is itself work friendly gives []", () => {
    const data = dataset([viewed({ work_friendly: true }), near]);
    expect(nearbyWorkCafes(data, VIEWED)).toEqual([]);
  });
});

// ------------------------------------------------------------- criterion 7

describe("criterion 7: what each entry holds", () => {
  it.each(SOURCES)(
    "sweep over %s: exactly four keys, facts as on the cafe's own page",
    (_name, get) => {
      const data = get();
      let checked = 0;
      for (const { id } of data.cafes) {
        for (const found of nearbyWorkCafes(data, id)) {
          expect(Object.keys(found).sort()).toEqual([
            "distance",
            "facts",
            "id",
            "name",
          ]);
          const page = publicCafePage(data, found.id)!;
          expect(found.facts).toEqual(page.facts);
          expect(found.name).toBe(page.name);
          checked += 1;
        }
      }
      expect(checked).toBeGreaterThan(3);
    },
  );

  it("611 has its outlets fact, 20 is only work friendly", () => {
    const labels = (from: number, to: number) =>
      nearbyWorkCafes(fixture(), from)
        .find(({ id }) => id === to)
        ?.facts.map((fact) => fact.label);
    expect(labels(1172, 611)).toEqual(["Work friendly", "Plenty of outlets"]);
    expect(labels(142, 20)).toEqual(["Work friendly"]);
  });

  it("a suggested cafe keeps its bad facts, without unconfirmed ones", () => {
    const data = dataset(
      [viewed(), friendly(1, 100)],
      [
        searchMention(1, { wifi: "none" }),
        searchMention(1, { noise: "loud" }, true),
      ],
    );
    const [found] = nearbyWorkCafes(data, VIEWED);
    expect(found!.facts.map(({ label, tone }) => [label, tone])).toEqual([
      ["Work friendly", "yes"],
      ["No Wi-Fi", "no"],
    ]);
  });

  it("names are passed on as stored: accents, emoji, markup, spaces", () => {
    const names = ["Cafe\u0301 Đen \u2615\uFE0F", "茶水站", " <b>A & B</b> "];
    const cafes = names.map((name, i) => friendly(i + 1, 100 * i, { name }));
    const result = nearbyWorkCafes(dataset([viewed(), ...cafes]), VIEWED);
    expect(result.map(({ name }) => name)).toEqual(names);
  });

  it("sweep: no quote, document or creator text of the fixture", () => {
    const data = fixture();
    const secrets = [
      ...data.mentions.flatMap((mention) => [
        mention.evidence,
        ...Object.values(mention.attributes).map((entry) => entry.evidence),
      ]),
      ...data.documents.flatMap((doc) => [doc.url, doc.title]),
      ...data.creators.flatMap((creator) => [
        creator.name,
        creator.tiktok_handle,
        creator.instagram_handle,
        creator.youtube_handle,
      ]),
    ].filter((text): text is string => !!text?.trim());
    expect(secrets.length).toBeGreaterThan(50);
    let results = 0;
    for (const { id } of data.cafes) {
      const found = nearbyWorkCafes(data, id);
      results += found.length;
      const json = JSON.stringify(found);
      for (const secret of secrets) {
        // As it would appear inside JSON, without the outer quotes.
        const text = JSON.stringify(secret).slice(1, -1);
        expect(json.includes(text), `${id}: ${secret}`).toBe(false);
      }
    }
    expect(results).toBe(16);
  });
});

// ------------------------------------------------------------- criterion 8

describe("criterion 8: pure and client safe", () => {
  it.each(SOURCES)("deep-frozen %s: works, equal twice", (_name, get) => {
    const data = deepFreeze(get());
    for (const { id } of data.cafes) {
      const first = nearbyWorkCafes(data, id);
      expect(nearbyWorkCafes(data, id)).toEqual(first);
      expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    }
  });

  it("the module takes only types from the data file, no React or component", () => {
    const code = readWeb(NEARBY_MODULE);
    const imports = code.match(/^import[\s\S]*?["'][^"']+["'];/gm) ?? [];
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) {
      expect(line).not.toMatch(/components\/|["']react["']|server-only/);
      if (/["'](\.\/data|.*public\/data)["']/.test(line))
        expect(line).toMatch(/^import type\b/);
    }
  });
});
