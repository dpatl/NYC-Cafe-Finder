// @vitest-environment node
//
// Task 363: the at-a-glance model, acceptance criteria 1 to 10. No network.
//
// Surface pinned here, because tasks 366 (the result row) and 367 (the score)
// build on it. `web/src/lib/public/glance.ts` exports
// `cafeGlances(data, cafeIds, askedPlaces)`: an array, one entry per listed
// cafe, in the order of `cafeIds`:
//   { id, name,
//     area: string | null,             a neighborhood's or borough's name
//     facts: { subject, label, tone, varies }[],
//     summary: string | null,
//     mentions: { count, label } | null,      { 3, "3 mentions" }
//     photo: { imageUrl, sourceUrl, credit } | null }
// `subject` is "wifi", "outlets", "noise" or "food", and `tone` "yes",
// "partly", "no" or "neutral", as `cafeFacts` names them. `askedPlaces` is
// `parseSearch(q).places`, so it can hold boroughs too.
//
// It is imported by path so the type-check passes before the file exists.
// `server-only` is deliberately NOT mocked: the real package throws here, so
// these tests also fail if the module pulls in the server-only data file.
//
// Left open by the spec, so not decided here: the order of the facts, an id
// asked for twice, whether a cafe with both a menu and items is told by the
// menu or by the items, and the words around the items.
//
// Superseded mentions never reach this model: both data sources leave them out
// and the public mention has no such field.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  BAD_ADDRESSES,
  GOOD_ADDRESSES,
  photoRow,
  type PhotoRow,
} from "../../../tests/helpers/hours-photo";
import { SAMPLE_CAFES } from "../../../tests/helpers/places";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchMention,
} from "../../../tests/helpers/search-cafes";
import {
  ENUMS,
  liveShapes,
  LONG_ITEM,
  type Values,
} from "../../../tests/helpers/summary-sample";
import type { Wish } from "../search/parse";
import { parseSearch } from "../search/parse";
import { NEIGHBORHOODS, type Place } from "../search/places";
import { verdictsFor } from "../search/search";
import { publicCafePage, verdictLabel } from "./cafe-page";
import { cafeFacts, summaryLine } from "./cafe-summary";
import type { PublicDataset } from "./data";

const MODULE = "src/lib/public/glance.ts";

interface GlanceFact {
  subject: string;
  label: string;
  tone: string;
  varies: boolean;
}

interface Glance {
  id: number;
  name: string;
  area: string | null;
  facts: GlanceFact[];
  summary: string | null;
  mentions: { count: number; label: string } | null;
  photo: { imageUrl: string; sourceUrl: string; credit: string } | null;
}

type CafeGlances = (
  data: PublicDataset,
  cafeIds: readonly number[],
  askedPlaces: readonly Place[],
) => Glance[];

let cafeGlances: CafeGlances;

beforeAll(async () => {
  const file = webPath(MODULE);
  const loaded: { cafeGlances?: CafeGlances } = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as { cafeGlances?: CafeGlances })
    : {};
  cafeGlances =
    loaded.cafeGlances ??
    (() => {
      throw new Error(`Expected web/${MODULE} to export cafeGlances`);
    });
});

/** The glance of one cafe, which must be listed. */
function glanceOf(
  data: PublicDataset,
  id = 1,
  places: readonly Place[] = [],
): Glance {
  const glances = cafeGlances(data, [id], places);
  expect(glances.map((glance) => glance.id)).toEqual([id]);
  return glances[0]!;
}

/** The glance of cafe 1 with these confirmed mentions. */
const glanceWith = (...mentions: Values[]) =>
  glanceOf(
    dataset(
      [searchCafe()],
      mentions.map((values) => searchMention(1, values)),
    ),
  );

function factOf(glance: Glance, subject: string): GlanceFact | undefined {
  const found = glance.facts.filter((fact) => fact.subject === subject);
  expect(found.length, subject).toBeLessThanOrEqual(1);
  return found[0];
}

const placesIn = (q: string) => parseSearch(q).places;

/** Real shapes of confirmed mentions, one made-up cafe for each. */
function shapesData(): PublicDataset {
  const shapes = liveShapes();
  return dataset(
    shapes.map(({ category }, i) => searchCafe({ id: i + 1, category })),
    shapes.flatMap(({ mentions }, i) =>
      mentions.map((values) => searchMention(i + 1, values)),
    ),
  );
}

const SWEEPS: ReadonlyArray<readonly [string, () => PublicDataset]> = [
  ["the fixture", loadFixture],
  ["the live sample", liveSample],
  ["the live shapes", shapesData],
];

const eligibleIn = (data: PublicDataset) =>
  data.cafes.filter((cafe) => cafe.match_exclude === null);

/** The cafe's confirmed mentions, read here without the module. */
const confirmedFor = (data: PublicDataset, id: number): SearchMention[] =>
  data.mentions.filter((mention) => {
    return mention.cafe_id === id && mention.needs_review === false;
  });

const RULED: ReadonlyArray<readonly [string, Wish]> = [
  ["wifi", "wifi"],
  ["outlets", "outlets"],
  ["noise", "quiet"],
];

describe("criterion 1: the area", () => {
  it.each([
    ["in a neighborhood", {}, "Williamsburg"],
    [
      "outside every neighborhood",
      { latitude: 40.7027986, longitude: -73.9811411 },
      "Brooklyn",
    ],
    [
      "without coordinates",
      { borough: "Manhattan", latitude: null, longitude: null },
      "Manhattan",
    ],
    ["with neither", { borough: null, latitude: null, longitude: null }, null],
    ["with an empty borough", { borough: "" }, null],
    ["with a blank borough", { borough: " \t\u00a0" }, null],
    // The map's circles overlap boroughs, so a borough is needed.
    ["with coordinates but no borough", { borough: null }, null],
    ["with coordinates of another borough", { borough: "Queens" }, "Queens"],
  ])("a cafe %s", (_, overrides, area) => {
    expect(glanceOf(dataset([searchCafe(overrides)])).area).toBe(area);
  });

  it("sweep: real places agree with the pipeline's own reading", () => {
    const data = dataset(
      SAMPLE_CAFES.map(({ id, borough, latitude, longitude }) =>
        searchCafe({ id, borough, latitude, longitude }),
      ),
    );
    const glances = cafeGlances(
      data,
      SAMPLE_CAFES.map(({ id }) => id),
      [],
    );
    expect(glances).toHaveLength(SAMPLE_CAFES.length);
    SAMPLE_CAFES.forEach(({ id, borough, inside }, i) => {
      const allowed = inside.length > 0 ? inside : [borough];
      expect(allowed, `cafe ${id}`).toContain(glances[i]!.area);
    });
  });

  it("nothing private or unasked is in the output", () => {
    const data: PublicDataset = {
      ...dataset(
        [
          searchCafe({
            address: "ADDRESS-MARKER",
            zipcode: "ZIP-MARKER",
            website: "website-marker.test",
          }),
        ],
        [
          {
            ...searchMention(1, { wifi: "good", vibe: ["cozy"] }),
            evidence: "QUOTE-MARKER",
          },
        ],
      ),
      photos: [photoRow()],
    };
    const text = JSON.stringify(glanceOf(data));
    expect(text).not.toMatch(/marker|made-up quote/i);
  });

  it.each(SWEEPS)("sweep over %s: no street address", (_, load) => {
    const data = load();
    for (const { id, address, name } of eligibleIn(data)) {
      const glance = glanceOf(data, id);
      expect(glance.name, `cafe ${id}`).toBe(name);
      if (!address?.trim()) continue;
      const rest = JSON.stringify({ ...glance, name: "" }).toLowerCase();
      expect(rest, `cafe ${id}`).not.toContain(address.toLowerCase());
    }
  });
});

describe("criterion 2: a neighborhood named in the search", () => {
  // A real cafe in two circles: Montrose has the nearer centre.
  const both = dataset([
    searchCafe({ latitude: 40.705232, longitude: -73.944593 }),
  ]);

  it.each([
    ["", "Montrose"],
    ["williamsburg", "Williamsburg"],
    ["quiet cafe in billyburg with wifi", "Williamsburg"],
    ["montrose", "Montrose"],
    // Both named: the nearer one.
    ["williamsburg or montrose", "Montrose"],
    // One that does not hold the cafe, alone and beside one that does.
    ["astoria", "Montrose"],
    ["astoria or williamsburg", "Williamsburg"],
    // A borough is not a neighborhood.
    ["brooklyn", "Montrose"],
    ["williamsburg, brooklyn", "Williamsburg"],
  ])("searching %j gives %s", (q, area) => {
    expect(glanceOf(both, 1, placesIn(q)).area).toBe(area);
  });

  it("a named place never moves a cafe that is not in it", () => {
    const outside = { latitude: 40.7027986, longitude: -73.9811411 };
    const data = dataset([
      searchCafe(outside),
      searchCafe({ id: 2, borough: null, latitude: null, longitude: null }),
    ]);
    const places = placesIn("williamsburg");
    expect(cafeGlances(data, [1, 2], places).map((one) => one.area)).toEqual([
      "Brooklyn",
      null,
    ]);
  });

  it("sweep: each neighborhood a real cafe is in can be asked for", () => {
    for (const { id, borough, latitude, longitude, inside } of SAMPLE_CAFES) {
      const data = dataset([searchCafe({ id, borough, latitude, longitude })]);
      for (const name of inside) {
        const asked = NEIGHBORHOODS.filter((place) => place.name === name);
        expect(asked, name).toHaveLength(1);
        expect(glanceOf(data, id, asked).area, `cafe ${id}`).toBe(name);
      }
    }
  });
});

describe("criterion 3: only what a confirmed mention holds", () => {
  const KEYS = ["wifi", "outlets", "noise", "food"];
  const listedValues = KEYS.flatMap((key) =>
    ENUMS[key]!.map((value) => [key, value] as const),
  );

  it.each(listedValues)("%s = %s gives that fact alone", (key, value) => {
    const { facts } = glanceWith({ [key]: value });
    expect(facts.map((fact) => fact.subject)).toEqual([key]);
    expect(facts[0]!.label.trim()).not.toBe("");
    expect(facts[0]!.label).not.toMatch(/_|undefined|null|no info/i);
  });

  it.each(listedValues)("%s = %s that needs review is absent", (key, value) => {
    const review = searchMention(1, { [key]: value }, true);
    const alone = glanceOf(dataset([searchCafe()], [review]));
    expect(alone.facts).toEqual([]);
    // Nor does it add to, or disagree with, a confirmed one.
    for (const other of ENUMS[key]!) {
      const confirmed = searchMention(1, { [key]: other });
      expect(
        glanceOf(dataset([searchCafe()], [review, confirmed])).facts,
      ).toEqual(glanceOf(dataset([searchCafe()], [confirmed])).facts);
    }
  });

  it("all four at once, and no other subject", () => {
    const { facts } = glanceWith(
      { wifi: "good", outlets: "many", laptop_friendly: "yes", price: "$" },
      { noise: "quiet", food: "pastries", seating: "ample", vibe: ["cozy"] },
    );
    expect(facts.map((fact) => fact.subject).sort()).toEqual([...KEYS].sort());
  });

  it.each<[string, Values]>([
    ["unknown values", { wifi: "blazing", outlets: "lots", food: "tapas" }],
    ["another case", { wifi: "Good", noise: "QUIET", food: "None" }],
    ["blank values", { wifi: "", outlets: " ", noise: "\n", food: "" }],
    ["wrong types", { wifi: true, outlets: 3, noise: ["quiet"], food: false }],
    ["blank items", { what_to_order: ["", "  ", "\n\t"] }],
    ["no items", { what_to_order: [] }],
    ["items that are not text", { what_to_order: [1, true] }],
    ["items stored as one text", { what_to_order: "guava croissant" }],
    ["names every object has", { wifi: "constructor", food: "toString" }],
  ])("%s give no fact, and the mention still counts", (_, values) => {
    const glance = glanceWith(values);
    expect(glance.facts).toEqual([]);
    expect(glance.mentions?.count).toBe(1);
  });

  it("work_friendly adds nothing", () => {
    const glances = [true, false, null].map((work_friendly) =>
      cafeGlances(
        dataset(
          [searchCafe({ work_friendly }), searchCafe({ id: 2, work_friendly })],
          [searchMention(2, { wifi: "good" })],
        ),
        [1, 2],
        [],
      ),
    );
    expect(glances[0]![0]!.facts).toEqual([]);
    expect(glances[0]![1]!.facts.map((f) => f.subject)).toEqual(["wifi"]);
    expect(glances[1]).toEqual(glances[0]);
    expect(glances[2]).toEqual(glances[0]);
  });

  it("another cafe's mention adds nothing", () => {
    const data = dataset(
      [searchCafe(), searchCafe({ id: 11 })],
      [
        searchMention(11, { wifi: "good", food: "pastries" }),
        { ...searchMention(1, { noise: "quiet" }), cafe_id: null },
        searchMention(999, { outlets: "many" }),
      ],
    );
    expect(glanceOf(data, 1)).toMatchObject({
      facts: [],
      summary: null,
      mentions: null,
    });
    expect(glanceOf(data, 11).mentions?.count).toBe(1);
  });

  it("nothing known gives a complete, quiet model", () => {
    const cafe = searchCafe({
      name: "  ",
      category: null,
      address: null,
      borough: null,
      latitude: null,
      longitude: null,
    });
    expect(glanceOf(dataset([cafe]))).toMatchObject({
      id: 1,
      name: "  ",
      area: null,
      facts: [],
      summary: null,
      mentions: null,
      photo: null,
    });
  });
});

describe("criterion 4: labels and tones agree with verdictsFor", () => {
  function expectRuled(glance: Glance, confirmed: readonly SearchMention[]) {
    const verdicts = verdictsFor({ work_friendly: null }, confirmed);
    for (const [subject, wish] of RULED) {
      const verdict = verdicts[wish];
      const fact = factOf(glance, subject);
      const about = `cafe ${glance.id}, ${subject}`;
      if (verdict.verdict === "unknown") {
        expect(fact, about).toBeUndefined();
      } else {
        expect(fact, about).toMatchObject({
          label: verdictLabel(wish, verdict),
          tone: verdict.verdict,
          varies: verdict.varies,
        });
      }
    }
  }

  it.each(SWEEPS)("sweep over %s", (_, load) => {
    const data = load();
    let facts = 0;
    for (const { id } of eligibleIn(data)) {
      const glance = glanceOf(data, id);
      expectRuled(glance, confirmedFor(data, id));
      facts += glance.facts.length;
    }
    expect(facts).toBeGreaterThan(5);
  });

  it("every pair of values, in two mentions", () => {
    for (const [subject] of RULED) {
      for (const one of ENUMS[subject]!) {
        for (const other of ENUMS[subject]!) {
          const mentions = [one, other].map((value) =>
            searchMention(1, { [subject]: value }),
          );
          const data = dataset([searchCafe()], mentions);
          expectRuled(glanceOf(data), data.mentions);
        }
      }
    }
  });

  it.each([
    ["wifi", "good", "none", "Reports vary on Wi-Fi"],
    ["outlets", "many", "few", "Reports vary on outlets"],
    ["noise", "quiet", "loud", "Reports vary on noise"],
  ])("%s %s and %s: %s", (subject, one, other, label) => {
    const glance = glanceWith({ [subject]: one }, { [subject]: other });
    expect(factOf(glance, subject)).toMatchObject({
      label,
      tone: "partly",
      varies: true,
    });
  });

  it.each([
    ["wifi", "none", "No Wi-Fi"],
    ["outlets", "none", "No outlets"],
    ["noise", "loud", "Loud"],
  ])("a confirmed negative is said as one: %s %s", (subject, value, label) => {
    expect(factOf(glanceWith({ [subject]: value }), subject)).toMatchObject({
      label,
      tone: "no",
      varies: false,
    });
  });
});

describe("criterion 5: one food fact", () => {
  const ITEMS = ["guava croissant", "miso cookie", "yuzu soda", "plum tart"];
  const foodOf = (...mentions: Values[]) => {
    const food = factOf(glanceWith(...mentions), "food");
    expect(food).toBeDefined();
    return food!;
  };
  const named = (label: string, items: readonly string[] = ITEMS) =>
    items.filter((item) => label.toLowerCase().includes(item.toLowerCase()));

  it.each(ENUMS.food!)("only food, %s: as cafeFacts says it", (food) => {
    const mentions = [searchMention(1, { food })];
    const [known] = cafeFacts(searchCafe(), mentions);
    expect(foodOf({ food })).toMatchObject({
      label: known!.label,
      tone: known!.tone,
      varies: false,
    });
  });

  it("a stored none is no food, also beside items to order", () => {
    for (const values of [
      [{ food: "none" }],
      [{ food: "none", what_to_order: ITEMS }],
      [{ what_to_order: ITEMS }, { food: "none" }],
    ] as Values[][]) {
      const food = foodOf(...values);
      expect(food.label).toMatch(/\bno food\b/i);
      expect(food.tone).toBe("no");
    }
  });

  it("only items: one or two of them, never a negative", () => {
    for (let count = 1; count <= ITEMS.length; count++) {
      const items = ITEMS.slice(0, count);
      for (const values of [
        [{ what_to_order: items }],
        items.map((item) => ({ what_to_order: [item] })),
      ] as Values[][]) {
        const food = foodOf(...values);
        const said = named(food.label).length;
        expect(said, food.label).toBeGreaterThanOrEqual(1);
        expect(said, food.label).toBeLessThanOrEqual(2);
        expect(food.label).not.toMatch(/no food/i);
        expect(food.tone).not.toBe("no");
        expect(food.varies).toBe(false);
      }
    }
  });

  it("both: one fact that tells the menu or at most two items", () => {
    for (const food of ENUMS.food!.filter((value) => value !== "none")) {
      const alone = foodOf({ food });
      for (const values of [
        [{ food, what_to_order: ITEMS }],
        [{ what_to_order: ITEMS }, { food }],
      ] as Values[][]) {
        const both = foodOf(...values);
        const said = named(both.label).length;
        expect(said, both.label).toBeLessThanOrEqual(2);
        expect(said > 0 || both.label === alone.label, both.label).toBe(true);
        expect(both).toMatchObject({ tone: alone.tone, varies: false });
      }
    }
  });

  it("mentions that disagree on food vary, with or without items", () => {
    for (const extra of [{}, { what_to_order: ITEMS }] as Values[]) {
      const food = foodOf({ food: "none" }, { food: "pastries", ...extra });
      expect(food).toMatchObject({ tone: "partly", varies: true });
      expect(food.label).toMatch(/reports vary/i);
    }
  });

  it("two sizes of menu do not disagree", () => {
    expect(foodOf({ food: "pastries" }, { food: "full_menu" })).toMatchObject({
      tone: "yes",
      varies: false,
    });
  });

  it("an item stored in two cases is named once", () => {
    const { label } = foodOf(
      { what_to_order: ["Matcha"] },
      { what_to_order: ["matcha"] },
    );
    expect(label.toLowerCase().split("matcha")).toHaveLength(2);
  });

  it.each([
    ["accents", "einspänner latte", "einspänner latte"],
    ["an ampersand", "Cold Brew & Yuzu", "Cold Brew & Yuzu"],
    ["emoji", "matcha \u{1F375} latte", "matcha \u{1F375} latte"],
    ["another script", "\u62b9\u8336\u30e9\u30c6", "\u62b9\u8336\u30e9\u30c6"],
    ["spaces to tidy", " iced \t matcha\n latte ", "iced matcha latte"],
    ["an underscore", "butter_croissant", "butter croissant"],
    ["pattern characters", "$& $1 latte", "$& $1 latte"],
    ["60 characters", LONG_ITEM, LONG_ITEM],
  ])("an item with %s is one clean text", (_, item, clean) => {
    const { label } = foodOf({ what_to_order: ["", item, " "] });
    expect(label).toContain(clean);
    expect(label).not.toMatch(/_|\s\s|[\t\r\n]|undefined|null|,\s*(,|$)/);
  });

  it.each(SWEEPS)(
    "sweep over %s: there when, and only when, held",
    (_, load) => {
      const data = load();
      for (const { id } of eligibleIn(data)) {
        const confirmed = confirmedFor(data, id);
        const items = confirmed.flatMap(({ attributes }) => {
          const value: unknown = attributes.what_to_order?.value;
          return Array.isArray(value)
            ? value.filter(
                (item): item is string =>
                  typeof item === "string" &&
                  item.trim() !== "" &&
                  item.length <= 60,
              )
            : [];
        });
        const menus = confirmed.filter(({ attributes }) =>
          ENUMS.food!.some((food) => food === attributes.food?.value),
        );
        const food = factOf(glanceOf(data, id), "food");
        expect(food !== undefined, `cafe ${id}`).toBe(
          items.length > 0 || menus.length > 0,
        );
      }
    },
  );
});

describe("criterion 6: the mention count", () => {
  it.each([
    [1, "1 mention"],
    [2, "2 mentions"],
    [3, "3 mentions"],
    [11, "11 mentions"],
    [21, "21 mentions"],
  ])("%i confirmed: %s", (count, label) => {
    const empty = Array.from({ length: count }, (): Values => ({}));
    expect(glanceWith(...empty).mentions).toEqual({ count, label });
  });

  it("none, or only mentions that need review, is null and not 0", () => {
    // 177 live cafes have only unconfirmed mentions, one of them eight.
    for (const unconfirmed of [0, 1, 8]) {
      const mentions = Array.from({ length: unconfirmed }, () =>
        searchMention(1, { wifi: "good", food: "pastries" }, true),
      );
      expect(glanceOf(dataset([searchCafe()], mentions))).toMatchObject({
        facts: [],
        summary: null,
        mentions: null,
      });
    }
  });

  it("unconfirmed mentions are not added to confirmed ones", () => {
    const mentions = [true, false, true, true, false].map((needsReview) =>
      searchMention(1, {}, needsReview),
    );
    expect(glanceOf(dataset([searchCafe()], mentions)).mentions).toEqual({
      count: 2,
      label: "2 mentions",
    });
  });

  it("two mentions from one document are two", () => {
    const mentions = [7, 7, 8].map((document_id) => ({
      ...searchMention(1, { wifi: "good" }),
      document_id,
    }));
    expect(glanceOf(dataset([searchCafe()], mentions)).mentions?.count).toBe(3);
  });

  it.each(SWEEPS)("sweep over %s, counted independently", (_, load) => {
    const data = load();
    const counts = new Map<number, number>();
    for (const { cafe_id, needs_review } of data.mentions) {
      if (cafe_id === null || needs_review) continue;
      counts.set(cafe_id, (counts.get(cafe_id) ?? 0) + 1);
    }
    const ids = eligibleIn(data).map(({ id }) => id);
    const glances = cafeGlances(data, ids, []);
    expect(glances.map(({ id }) => id)).toEqual(ids);
    for (const { id, mentions } of glances) {
      const count = counts.get(id);
      expect(mentions, `cafe ${id}`).toEqual(
        count === undefined
          ? null
          : { count, label: count === 1 ? "1 mention" : `${count} mentions` },
      );
    }
    expect(glances.some(({ mentions }) => mentions !== null)).toBe(true);
  });

  it("the mentions are grouped once, not once per cafe", () => {
    const size = 300;
    const ids = Array.from({ length: size }, (_, i) => i + 1);
    let reads = 0;
    const plain = dataset(ids.map((id) => searchCafe({ id })));
    const mentions = ids.map((id) => {
      const mention = { ...searchMention(id, { wifi: "good" }), id };
      return Object.defineProperty(mention, "cafe_id", {
        enumerable: true,
        get: () => {
          reads++;
          return id;
        },
      });
    });
    const glances = cafeGlances({ ...plain, mentions }, ids, []);
    expect(glances.every(({ mentions: m }) => m?.count === 1)).toBe(true);
    // Once per cafe would be at least 300 reads of each mention.
    expect(reads / size).toBeLessThan(20);
  });
});

describe("criterion 7: the summary", () => {
  it.each(SWEEPS)("sweep over %s: equals summaryLine", (_, load) => {
    const data = load();
    let lines = 0;
    for (const cafe of eligibleIn(data)) {
      const { summary } = glanceOf(data, cafe.id);
      const facts = cafeFacts(cafe, confirmedFor(data, cafe.id));
      expect(summary, `cafe ${cafe.id}`).toBe(summaryLine(cafe, facts));
      if (summary !== null) lines++;
    }
    expect(lines).toBeGreaterThan(5);
  });

  it("uses the cafe's own category", () => {
    const data = dataset(
      [searchCafe({ category: "tea" }), searchCafe({ id: 2, category: null })],
      [searchMention(1, { vibe: ["cozy"] }), searchMention(2, { price: "$" })],
    );
    expect(glanceOf(data, 1).summary).toMatch(/tea shop/i);
    expect(glanceOf(data, 2).summary).toMatch(/cafe/i);
  });
});

describe("criterion 8: the photo", () => {
  const withPhotos = (...photos: PhotoRow[]): PublicDataset => ({
    ...dataset([searchCafe(), searchCafe({ id: 2 })]),
    photos,
  });

  it("a safe, credited photo is given with its credit and nothing else", () => {
    const smuggled = { ...photoRow(), phone: "PRIVATE-MARKER" };
    expect(glanceOf(withPhotos(smuggled)).photo).toEqual({
      imageUrl: "https://images.example.test/front.jpg",
      sourceUrl: "https://example.test/photos/front",
      credit: "A. Tester, CC BY 4.0",
    });
  });

  it.each(BAD_ADDRESSES)("the address %j gives null, for either", (address) => {
    for (const row of [{ image_url: address }, { source_url: address }]) {
      expect(glanceOf(withPhotos(photoRow(row))).photo).toBeNull();
    }
  });

  it.each(["", "   ", "\n\t", "\u00a0"])(
    "the credit %j gives null",
    (credit) => {
      expect(glanceOf(withPhotos(photoRow({ credit }))).photo).toBeNull();
    },
  );

  it("no photos section and another cafe's photo give null", () => {
    expect(glanceOf(dataset([searchCafe()])).photo).toBeNull();
    const data = withPhotos(photoRow({ cafe_id: 2 }));
    expect(glanceOf(data, 1).photo).toBeNull();
    expect(glanceOf(data, 2).photo).not.toBeNull();
  });

  it("sweep: always the photo of the cafe page", () => {
    const rows = [
      ...[...GOOD_ADDRESSES, ...BAD_ADDRESSES].flatMap((address) => [
        photoRow({ image_url: address }),
        photoRow({ source_url: address }),
      ]),
      photoRow({ credit: " " }),
      photoRow({ credit: "Zoe\u0308 \u7d10\u7d04, CC0" }),
    ];
    const last = photoRow({ credit: "the last one" });
    for (const row of rows) {
      for (const data of [withPhotos(row), withPhotos(row, last)]) {
        expect(glanceOf(data).photo, JSON.stringify(row)).toEqual(
          publicCafePage(data, 1)!.photo,
        );
      }
    }
  });
});

describe("criterion 9: which cafes, in which order", () => {
  it("the order asked for is kept, not the stored one", () => {
    const data = dataset([5, 3, 9, 1].map((id) => searchCafe({ id })));
    for (const ids of [[9, 1, 5], [1, 3, 5, 9], [3], []]) {
      expect(cafeGlances(data, ids, []).map(({ id }) => id)).toEqual(ids);
    }
  });

  it("unknown and match-excluded ids are left out, whatever they have", () => {
    const data: PublicDataset = {
      ...dataset(
        [
          searchCafe(),
          searchCafe({ id: 2, match_exclude: "generic_name" }),
          searchCafe({ id: 3 }),
          // An empty reason is not null, so it is excluded as elsewhere.
          searchCafe({ id: 4, match_exclude: "" }),
        ],
        [searchMention(2, { wifi: "good" }), searchMention(77)],
      ),
      photos: [photoRow({ cafe_id: 2 }), photoRow({ cafe_id: 77 })],
    };
    const ids = [3, 2, 77, 0, -1, 1.5, Number.NaN, 4, 1];
    expect(cafeGlances(data, ids, []).map(({ id }) => id)).toEqual([3, 1]);
    expect(cafeGlances(data, [2, 77], [])).toEqual([]);
    expect(cafeGlances(dataset([]), [1], [])).toEqual([]);
  });

  it.each(SWEEPS)("sweep over %s: the input is not changed", (_, load) => {
    const plain = load();
    const data = deepFreeze<PublicDataset>({
      ...plain,
      photos: plain.cafes.map(({ id }) => photoRow({ cafe_id: id })),
    });
    const before = JSON.stringify(data);
    const ids = Object.freeze(data.cafes.map(({ id }) => id).reverse());
    const places = Object.freeze(placesIn("williamsburg"));
    const glances = cafeGlances(data, ids, places);
    expect(JSON.stringify(data)).toBe(before);
    // Excluded cafes are gone, the rest are in order.
    expect(glances.map(({ id }) => id)).toEqual(
      eligibleIn(data)
        .map(({ id }) => id)
        .reverse(),
    );
    // The same again, and the same for a cafe asked for alone.
    expect(cafeGlances(data, ids, places)).toEqual(glances);
    for (const glance of glances) {
      expect(glanceOf(data, glance.id, places)).toEqual(glance);
    }
  });

  it.each(SWEEPS)(
    "sweep over %s: the order of mentions is nothing",
    (_, load) => {
      const data = load();
      const ids = eligibleIn(data).map(({ id }) => id);
      const back = { ...data, mentions: [...data.mentions].reverse() };
      expect(cafeGlances(back, ids, [])).toEqual(cafeGlances(data, ids, []));
    },
  );
});

describe("criterion 10: client safe", () => {
  it("exists and imports without server-only", async () => {
    expect(existsSync(webPath(MODULE)), `web/${MODULE} exists`).toBe(true);
    const loaded = (await import(/* @vite-ignore */ webPath(MODULE))) as {
      cafeGlances?: unknown;
    };
    expect(typeof loaded.cafeGlances).toBe("function");
  });
});
