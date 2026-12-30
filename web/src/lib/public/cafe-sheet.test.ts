// @vitest-environment node
//
// Task 460, acceptance criteria 3 to 10: everything the cafe sheet says about
// one cafe. No network.
//
// Surface pinned here, because the next tasks of opportunity 127 read it.
// `web/src/lib/public/cafe-sheet.ts` exports
//   cafeSheet(data: PublicDataset, id: number): CafeSheet | null
// with exactly the keys of `CafeSheet` below. `directions` as a whole is null
// without an address and without coordinates.
//
// How the spec is read where two of its lines meet:
// - A mixed point is always in `goodToKnow`, also when its subject has a like:
//   "Reports vary on lighting" beside the like "Cozy" (criterion 5).
// - "Work friendly" and a complaint about laptops may stand side by side.
//
// Left open by the spec, so not decided here: the order of `goodToKnow`; the
// words in its `subject` ("laptop" or "working here"); the tone of facts that
// are not on the public cafe page ("When to go: ...", "Cozy"), as long as a
// disagreement is not a "yes"; what separates name and address in the
// directions.
//
// Imported by path so the type-check passes before the file exists.
// `server-only` is not mocked: the real package throws here, so these tests
// also fail if the module pulls in server code.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  BAD_ADDRESSES,
  GOOD_ADDRESSES,
  HOURS,
  NO_HOURS,
  photoRow,
} from "../../../tests/helpers/hours-photo";
import { liveAbove, liveBelow } from "../../../tests/helpers/overview-live";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  liveSample,
  searchCafe,
  type SearchCafe,
} from "../../../tests/helpers/search-cafes";
import { SINGLES, type Values } from "../../../tests/helpers/summary-sample";
import {
  overviewMentions,
  type OverviewMention,
} from "../../../tests/helpers/timeline-sample";
import { neighborhoodOf } from "../search/places";
import { cafeOverview } from "./cafe-overview";
import { publicCafePage } from "./cafe-page";
import type { PublicDataset } from "./data";
import { displayName } from "./display-name";

const MODULE = "src/lib/public/cafe-sheet.ts";

interface Said {
  subject: string;
  label: string;
}
interface ToKnow extends Said {
  icon: "wifi" | "outlets" | "quiet" | null;
  tone: string;
}
interface CafeSheet {
  id: number;
  name: string;
  area: string | null;
  address: string | null;
  location: { latitude: number; longitude: number } | null;
  website: { href: string; label: string } | null;
  hours: string[] | null;
  photo: { imageUrl: string; sourceUrl: string; credit: string } | null;
  directions: { google: string; apple: string } | null;
  summary: string[];
  likes: Said[];
  complaints: Said[];
  goodToKnow: ToKnow[];
  enoughForSummary: boolean;
}
const KEYS = [
  "address",
  "area",
  "complaints",
  "directions",
  "enoughForSummary",
  "goodToKnow",
  "hours",
  "id",
  "likes",
  "location",
  "name",
  "photo",
  "summary",
  "website",
];

let cafeSheet: (data: PublicDataset, id: number) => CafeSheet | null;

beforeAll(async () => {
  const file = webPath(MODULE);
  const loaded = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as {
        cafeSheet?: typeof cafeSheet;
      })
    : {};
  cafeSheet =
    loaded.cafeSheet ??
    (() => {
      throw new Error(`Expected web/${MODULE} to export cafeSheet`);
    });
});

const fixture = (): PublicDataset => loadFixture();
const eligibleIds = (data: PublicDataset) =>
  data.cafes.filter((cafe) => cafe.match_exclude === null).map(({ id }) => id);

/** The sheet of a cafe that has one. */
function sheetOf(data: PublicDataset, id: number): CafeSheet {
  const sheet = cafeSheet(data, id);
  expect(sheet, `cafe ${id}`).not.toBeNull();
  return sheet!;
}

/** Cafe 1 alone; each mention is in a document of its own unless told. */
function one(
  cafe: Partial<SearchCafe> = {},
  mentions: readonly OverviewMention[] = [],
): PublicDataset {
  return {
    cafes: [searchCafe(cafe)],
    mentions: overviewMentions(1, 1, mentions),
    documents: [],
    creators: [],
  };
}
const said = (...values: Values[]): OverviewMention[] =>
  values.map((one) => ({ values: one }));
const only = (
  cafe: Partial<SearchCafe> = {},
  mentions: readonly OverviewMention[] = [],
) => sheetOf(one(cafe, mentions), 1);
const labels = (points: readonly Said[]) => points.map(({ label }) => label);

// --- What the lists must hold, from the page and the overview ---

/** The subject of a fact of the public cafe page, as the overview calls it. */
const SUBJECT_OF: Readonly<Record<string, string>> = {
  "working here": "laptop",
  "Wi-Fi": "wifi",
  outlets: "outlets",
  noise: "noise",
  seating: "seating",
};
const ICON_OF: Readonly<Record<string, ToKnow["icon"]>> = {
  wifi: "wifi",
  outlets: "outlets",
  noise: "quiet",
};
const TONES = ["yes", "partly", "no", "varies", "neutral"];
const unique = (texts: readonly string[]) => [...new Set(texts)];

function expectedLists(data: PublicDataset, id: number) {
  const { facts } = publicCafePage(data, id)!;
  const overview = cafeOverview(data, id)!;
  if (overview.kind === "not-enough") {
    const covered = facts.map(({ subject }) => SUBJECT_OF[subject]);
    const others = overview.known.filter(
      ({ subject }) => !covered.includes(subject),
    );
    return {
      likes: [],
      complaints: [],
      mixed: [],
      toKnow: [...labels(facts), ...labels(others)],
    };
  }
  const plain = (points: typeof overview.good) =>
    points
      .filter(({ kind }) => kind !== "mixed")
      .map(({ subject, label }) => ({ subject: String(subject), label }));
  const likes = plain(overview.good);
  const complaints = plain(overview.bad);
  const mixed = labels(
    [...overview.good, ...overview.bad].filter(({ kind }) => kind === "mixed"),
  );
  const told = [...likes, ...complaints].map(({ subject }) => subject);
  const left = facts.filter(({ subject, label }) =>
    label === "Work friendly"
      ? !likes.some((like) => like.subject === "laptop")
      : !told.includes(SUBJECT_OF[subject]!),
  );
  return {
    likes,
    complaints,
    mixed,
    toKnow: unique([...labels(left), ...mixed]),
  };
}

/** Everything wrong with the lists of one cafe, in words. */
function problems(data: PublicDataset, id: number): string[] {
  const sheet = cafeSheet(data, id);
  if (sheet === null) return [`${id}: no sheet`];
  const overview = cafeOverview(data, id)!;
  const want = expectedLists(data, id);
  const out: string[] = [];
  const same = (what: string, got: unknown, wanted: unknown) => {
    if (JSON.stringify(got) !== JSON.stringify(wanted)) {
      out.push(
        `${id} ${what}: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`,
      );
    }
  };
  const sentences =
    overview.kind === "summary" ? overview.sentences.map((s) => s.text) : [];
  same("summary", sheet.summary, sentences);
  same("enoughForSummary", sheet.enoughForSummary, sentences.length > 0);
  const pairs = (points: readonly Said[]) =>
    points.map(({ subject, label }) => ({ subject, label }));
  same("likes", pairs(sheet.likes), want.likes);
  same("complaints", pairs(sheet.complaints), want.complaints);
  same("goodToKnow", labels(sheet.goodToKnow).sort(), [...want.toKnow].sort());
  const all = labels([
    ...sheet.likes,
    ...sheet.complaints,
    ...sheet.goodToKnow,
  ]);
  same("a label twice", all.length, unique(all).length);

  const facts = publicCafePage(data, id)!.facts;
  for (const { subject, label, icon, tone } of sheet.goodToKnow) {
    const fact = facts.find((other) => other.label === label);
    if (!subject.trim()) out.push(`${id} ${label}: no subject`);
    if (!TONES.includes(tone)) out.push(`${id} ${label}: tone ${tone}`);
    if (fact) same(`tone of ${label}`, tone, fact.tone);
    else if (want.mixed.includes(label)) {
      same(`tone of ${label}`, tone, "varies");
    } else if (/^Reports vary/.test(label) && tone === "yes") {
      out.push(`${id} ${label}: a disagreement is a yes`);
    }
    const drawn =
      fact?.tone === "yes"
        ? (ICON_OF[SUBJECT_OF[fact.subject]!] ?? null)
        : null;
    same(`icon of ${label}`, icon, drawn);
  }
  return out;
}

// --- Criterion 3 ---

describe("criterion 3: address, area and which cafes", () => {
  it.each([
    [611, "148 Grand Street, Brooklyn, NY 11249"],
    [163, "8 Spruce St, 07074"],
    [2210, "174 Grand St, Brooklyn, NY 11211"],
    [739, "450 Park Avenue South, Manhattan, NY 10016"],
    [2368, "7316 Amboy Rd, Staten Island, NY 10307-1401"],
  ])("fixture cafe %i is at %s", (id, address) => {
    expect(sheetOf(fixture(), id).address).toBe(address);
  });

  // Live rows without a zip code, a borough or both (all 5 cafes without a
  // borough have a zip code; "neither" is made up).
  it.each([
    [
      "2217 FREDERICK DOUGLASS BOULEVARD",
      "Manhattan",
      null,
      "2217 Frederick Douglass Boulevard, Manhattan, NY",
    ],
    ["9420 GUY R BREWER BLVD", null, "11451", "9420 Guy R Brewer Blvd, 11451"],
    ["6 COLUMBIA PL", null, "08550", "6 Columbia Pl, 08550"],
    ["8 SPRUCE ST", null, null, "8 Spruce St"],
    ["8 SPRUCE ST", "  ", "", "8 Spruce St"],
    ["8 SPRUCE ST", "Bronx", " ", "8 Spruce St, Bronx, NY"],
    ["Eleven", "Manhattan", "10016", "Eleven, Manhattan, NY 10016"],
  ])("%s, %s, %s is %s", (address, borough, zipcode, line) => {
    expect(only({ address, borough, zipcode }).address).toBe(line);
  });

  it("163 has no location, and directions with that address", () => {
    const { address, location, directions } = sheetOf(fixture(), 163);
    expect(location).toBeNull();
    for (const text of destinations(directions)) {
      expect(text).toContain(address);
      expect(text).not.toMatch(/\bNY\b/);
    }
  });

  it.each([null, "", "   "])(
    "without a street address (%j) it is null, and directions use the coordinates",
    (address) => {
      const sheet = only({ address, zipcode: "11211" });
      expect(sheet.address).toBeNull();
      expectCoordinates(sheet, 40.7081, -73.9571);
    },
  );

  it("coordinates of 0 are coordinates", () => {
    const sheet = only({ address: null, latitude: 0, longitude: 0 });
    expect(sheet.location).toEqual({ latitude: 0, longitude: 0 });
    expectCoordinates(sheet, 0, 0);
  });

  it.each([
    [null, null],
    [40.7081, null],
    [null, -73.9571],
  ])(
    "no address and coordinates %s, %s: no directions",
    (latitude, longitude) => {
      const sheet = only({ address: null, latitude, longitude });
      expect(sheet.address).toBeNull();
      expect(sheet.location).toBeNull();
      expect(sheet.directions).toBeNull();
    },
  );

  it("an unknown id and a match-excluded cafe give null", () => {
    const data = fixture();
    const excluded = data.cafes.filter((cafe) => cafe.match_exclude !== null);
    expect(excluded.length).toBeGreaterThan(0);
    for (const { id } of excluded) expect(cafeSheet(data, id)).toBeNull();
    for (const id of [999999, 0, -1, 611.5, NaN]) {
      expect(cafeSheet(data, id)).toBeNull();
    }
    expect(cafeSheet(one({ match_exclude: "" }), 1)).toBeNull();
    expect(
      cafeSheet({ cafes: [], mentions: [], documents: [], creators: [] }, 1),
    ).toBeNull();
  });

  it("area: the neighborhood, else the borough, else null", () => {
    expect(sheetOf(fixture(), 611).area).toBe("Williamsburg");
    expect(sheetOf(fixture(), 72).area).toBe("Queens");
    expect(sheetOf(fixture(), 163).area).toBeNull();
    const nowhere = { latitude: null, longitude: null };
    expect(only({ ...nowhere, borough: "Bronx" }).area).toBe("Bronx");
    expect(only({ ...nowhere, borough: " " }).area).toBeNull();
  });
});

// --- Criterion 4 ---

function destinations(directions: CafeSheet["directions"]): [string, string] {
  expect(directions).not.toBeNull();
  expect(Object.keys(directions!).sort()).toEqual(["apple", "google"]);
  const google = new URL(directions!.google);
  const apple = new URL(directions!.apple);
  expect(google.origin).toBe("https://www.google.com");
  expect(google.pathname).toBe("/maps/dir/");
  expect([...google.searchParams.keys()].sort()).toEqual([
    "api",
    "destination",
  ]);
  expect(google.searchParams.get("api")).toBe("1");
  expect(apple.origin).toBe("https://maps.apple.com");
  expect(apple.pathname).toBe("/");
  expect([...apple.searchParams.keys()]).toEqual(["daddr"]);
  // An unescaped "#" would cut the destination.
  expect(google.hash + apple.hash).toBe("");
  return [
    google.searchParams.get("destination")!,
    apple.searchParams.get("daddr")!,
  ];
}

function expectCoordinates(
  { directions }: CafeSheet,
  latitude: number,
  longitude: number,
) {
  for (const text of destinations(directions)) {
    expect(text).toMatch(/^-?\d+(?:\.\d+)?, ?-?\d+(?:\.\d+)?$/);
    const [lat, lng] = text.split(",").map(Number);
    expect(lat).toBeCloseTo(latitude, 4);
    expect(lng).toBeCloseTo(longitude, 4);
  }
}

describe("criterion 4: directions", () => {
  it.each([
    'Café "A&B" #1 100% Sure',
    "Cafe\u0301 & Tea",
    "50% off? = yes; a+b, c/d\\e",
    "%26 %23 %zz",
    "G’S coffee shop",
    "秦記桂林米粉 & In Cha印茶",
    "Tea ☕️ 👩‍🍳 bar",
    "https://evil.example/?destination=x&api=2",
    "Bar</a><script>",
  ])("a name comes back unchanged: %s", (name) => {
    const sheet = only({ name, address: "1 Main St #2 & 3" });
    expect(sheet.name).toBe(displayName(name));
    const [google, apple] = destinations(sheet.directions);
    expect(apple).toBe(google);
    expect(google.startsWith(sheet.name)).toBe(true);
    expect(google.endsWith(sheet.address!)).toBe(true);
    expect(google).toContain(name);
    expect(google).toContain("1 Main St #2 & 3");
  });

  it("the address wins over the coordinates", () => {
    const [text] = destinations(only({ name: "Cafe" }).directions);
    expect(text).not.toContain("40.70");
    expect(text).toContain("1 Test Street, Brooklyn, NY");
  });

  it.each([
    ["the fixture", fixture],
    ["the live sample", liveSample],
  ])("sweep: every cafe of %s", (_label, read) => {
    const data = read();
    for (const id of eligibleIds(data)) {
      const sheet = sheetOf(data, id);
      if (sheet.address === null) {
        const { latitude, longitude } = sheet.location!;
        expectCoordinates(sheet, latitude, longitude);
        continue;
      }
      for (const text of destinations(sheet.directions)) {
        expect(text.startsWith(sheet.name)).toBe(true);
        expect(text.endsWith(sheet.address)).toBe(true);
        expect(text).not.toMatch(/undefined|\bnull\b/);
      }
    }
  });
});

// --- Criteria 5 and 6 ---

const above = (...values: Values[]) => {
  const data = one({}, said(...values));
  expect(cafeOverview(data, 1)!.kind).toBe("summary");
  return data;
};

describe("criterion 5: likes, complaints and good to know", () => {
  it("every eligible fixture cafe", () => {
    const data = fixture();
    const ids = eligibleIds(data);
    expect(ids.length).toBeGreaterThan(40);
    expect(ids.flatMap((id) => problems(data, id))).toEqual([]);
  });

  it("739: outlets that sources disagree on are good to know", () => {
    const sheet = sheetOf(fixture(), 739);
    expect(labels(sheet.likes)).toEqual(["Aesthetic", "Wi-Fi"]);
    expect(sheet.complaints).toEqual([]);
    expect(labels(sheet.goodToKnow)).toEqual(["Reports vary on outlets"]);
  });

  it("608: complaints are said once, and not again as facts", () => {
    const sheet = sheetOf(fixture(), 608);
    expect(labels(sheet.complaints)).toEqual([
      "Limited seating",
      "Often packed",
    ]);
    expect(sheet.goodToKnow).toEqual([]);
  });

  it("a fact that is neither good nor bad is good to know", () => {
    const sheet = sheetOf(above({ noise: "moderate" }, { wifi: "good" }), 1);
    expect(labels(sheet.goodToKnow)).toEqual(["Moderate noise"]);
    expect(labels(sheet.likes)).toEqual(["Good Wi-Fi"]);
  });

  it("a disagreement without a bad side is not a like", () => {
    const data = above({ noise: "quiet" }, { noise: "moderate", wifi: "good" });
    const sheet = sheetOf(data, 1);
    expect(labels(sheet.likes)).toEqual(["Good Wi-Fi"]);
    expect(labels(sheet.goodToKnow)).toEqual(["Reports vary on noise"]);
  });

  it("disputed lighting is good to know beside another vibe that is liked", () => {
    const data = above(
      { vibe: ["cozy", "bright"] },
      { vibe: ["dim"], price: "$" },
    );
    const sheet = sheetOf(data, 1);
    expect(labels(sheet.likes)).toEqual(["Cozy"]);
    expect(labels(sheet.goodToKnow)).toEqual(["Reports vary on lighting"]);
  });

  it.each([
    ["liked", { laptop_friendly: "yes" }, { wifi: "good" }, []],
    [
      "a complaint",
      { laptop_friendly: "limited" },
      { wifi: "good" },
      ["Work friendly"],
    ],
    [
      "disputed",
      { laptop_friendly: "no" },
      { laptop_friendly: "yes", wifi: "good" },
      ["Reports vary on laptops", "Work friendly"],
    ],
    ["not known", { noise: "quiet" }, { wifi: "good" }, ["Work friendly"]],
  ] as ReadonlyArray<readonly [string, Values, Values, string[]]>)(
    "Work friendly when laptops are %s",
    (_label, first, second, toKnow) => {
      const data = one({ work_friendly: true }, said(first, second));
      expect(cafeOverview(data, 1)!.kind).toBe("summary");
      expect(labels(sheetOf(data, 1).goodToKnow).sort()).toEqual(toKnow);
      expect(problems(data, 1)).toEqual([]);
    },
  );

  it("two items to order with one label are said once", () => {
    const data = above(
      { what_to_order: ["the croissant"] },
      { what_to_order: ["croissant"], wifi: "good" },
    );
    const overview = cafeOverview(data, 1)!;
    expect(
      labels(overview.kind === "summary" ? overview.good : []).filter(
        (label) => label === "Try the croissant",
      ),
    ).toHaveLength(2);
    const { likes, goodToKnow } = sheetOf(data, 1);
    expect(labels(likes).sort()).toEqual(["Good Wi-Fi", "Try the croissant"]);
    expect(goodToKnow).toEqual([]);
  });

  const WORK = [true, false, null];
  it("sweep: the value patterns of the 92 sampled live cafes", () => {
    const patterns = [...liveAbove(), ...liveBelow()];
    expect(patterns.length).toBeGreaterThan(85);
    const found = patterns.flatMap((mentions, n) =>
      WORK.flatMap((work_friendly) =>
        problems(one({ work_friendly }, mentions), 1).map(
          (text) => `pattern ${n}, ${work_friendly}: ${text}`,
        ),
      ),
    );
    expect(found).toEqual([]);
  });

  it("sweep: every cafe of the live search sample", () => {
    const data = liveSample();
    expect(eligibleIds(data).flatMap((id) => problems(data, id))).toEqual([]);
  });

  it("sweep: every two stored values together, above and below the floor", () => {
    const found: string[] = [];
    SINGLES.forEach((first, i) => {
      for (const second of SINGLES.slice(i)) {
        for (const doc of [undefined, 0]) {
          const mentions = [
            { values: first, doc: 0 },
            { values: second, doc },
          ];
          for (const work_friendly of [true, null]) {
            const wrong = problems(one({ work_friendly }, mentions), 1);
            if (wrong.length > 0) {
              found.push(`${JSON.stringify([first, second])} ${wrong.join()}`);
            }
          }
        }
      }
    });
    expect(found.slice(0, 5)).toEqual([]);
  }, 60_000);
});

describe("criterion 6: below the floor", () => {
  it.each([
    [287, ["No Wi-Fi", "No outlets"]],
    [568, ["To order: chocolate chip cookie"]],
    [
      1049,
      [
        "Laptop friendly",
        "Minimal, bright",
        "Plenty of outlets",
        "Plenty of seats",
        "When to go: weekdays",
        "Wi-Fi on weekdays only",
      ],
    ],
    // "Laptop friendly" would say "Work friendly" a second time.
    [2562, ["Good Wi-Fi", "Work friendly"]],
    [20, ["Work friendly"]],
  ])("%i has only good to know", (id, known) => {
    const sheet = sheetOf(fixture(), id);
    expect(sheet.summary).toEqual([]);
    expect(sheet.likes).toEqual([]);
    expect(sheet.complaints).toEqual([]);
    expect(sheet.enoughForSummary).toBe(false);
    expect(labels(sheet.goodToKnow).sort()).toEqual(known);
  });

  it("2210 has nothing to say", () => {
    expect(sheetOf(fixture(), 2210)).toMatchObject({
      summary: [],
      likes: [],
      complaints: [],
      goodToKnow: [],
      enoughForSummary: false,
    });
  });

  it("608 has sentences", () => {
    const { summary, enoughForSummary } = sheetOf(fixture(), 608);
    expect(summary.length).toBeGreaterThanOrEqual(1);
    expect(enoughForSummary).toBe(true);
  });

  it("above the floor without a sentence there is not enough", () => {
    const data = one({}, said({ wifi: "slow" }, { noise: 5 }));
    expect(cafeOverview(data, 1)).toMatchObject({
      kind: "summary",
      sentences: [],
    });
    const sheet = sheetOf(data, 1);
    expect(sheet.enoughForSummary).toBe(false);
    expect(sheet.summary).toEqual([]);
    expect(sheet.goodToKnow).toEqual([]);
  });

  it("each side of the floor: one document, then two", () => {
    const values = said({ wifi: "good" }, { outlets: "none" });
    const same = only(
      {},
      values.map((mention) => ({ ...mention, doc: 0 })),
    );
    expect(same.likes).toEqual([]);
    expect(labels(same.goodToKnow).sort()).toEqual([
      "Good Wi-Fi",
      "No outlets",
    ]);
    const two = only({}, values);
    expect(labels(two.likes)).toEqual(["Good Wi-Fi"]);
    expect(labels(two.complaints)).toEqual(["No outlets"]);
    expect(two.goodToKnow).toEqual([]);
  });
});

// --- Criterion 7 ---

describe("criterion 7: an icon only for a yes", () => {
  const iconOf = (...values: Values[]) => {
    const sheet = only({}, said(...values));
    expect(sheet.goodToKnow).toHaveLength(1);
    return sheet.goodToKnow[0]!;
  };

  it.each([
    [{ wifi: "good" }, "wifi"],
    [{ wifi: "available" }, "wifi"],
    [{ outlets: "many" }, "outlets"],
    [{ outlets: "some" }, "outlets"],
    [{ noise: "quiet" }, "quiet"],
  ] as ReadonlyArray<readonly [Values, string]>)("yes: %j", (values, icon) => {
    expect(iconOf(values)).toMatchObject({ icon, tone: "yes" });
  });

  it.each([
    [{ wifi: "weekdays_only" }, "partly"],
    [{ wifi: "unreliable" }, "partly"],
    [{ wifi: "none" }, "no"],
    [{ outlets: "few" }, "partly"],
    [{ outlets: "none" }, "no"],
    [{ noise: "moderate" }, "partly"],
    [{ noise: "loud" }, "no"],
    // A yes about something without an icon.
    [{ seating: "ample" }, "yes"],
    [{ laptop_friendly: "yes" }, "yes"],
  ] as ReadonlyArray<readonly [Values, string]>)("none: %j", (values, tone) => {
    expect(iconOf(values)).toMatchObject({ icon: null, tone });
  });

  it.each([
    ["wifi", "good", "none"],
    ["outlets", "many", "few"],
    ["noise", "quiet", "loud"],
  ])("none when sources disagree on %s", (key, yes, no) => {
    expect(iconOf({ [key]: yes }, { [key]: no })).toMatchObject({
      icon: null,
      tone: "varies",
    });
  });

  it("no Wi-Fi password is not a Wi-Fi icon", () => {
    expect(iconOf({ wifi_password_required: false }).icon).toBeNull();
    expect(iconOf({ wifi_password_required: true }).icon).toBeNull();
  });

  it("a mention that needs review gives nothing", () => {
    const values = { wifi: "good", outlets: "many", vibe: ["cozy"] };
    const unsure = { values, needsReview: true };
    const nothing = {
      summary: [],
      likes: [],
      complaints: [],
      goodToKnow: [],
      enoughForSummary: false,
    };
    expect(only({}, [unsure, unsure])).toMatchObject(nothing);
    // Nor does it take a confirmed yes away, or lift a cafe over the floor.
    const sheet = only({}, [
      { values: { wifi: "good" } },
      { values: { wifi: "none", noise: "loud" }, needsReview: true },
    ]);
    expect(sheet).toMatchObject({ ...nothing, goodToKnow: [{ icon: "wifi" }] });
    expect(labels(sheet.goodToKnow)).toEqual(["Good Wi-Fi"]);
  });
});

// --- Criterion 8 ---

/** Every number in the value, except where the model has numbers. */
function numbersIn(value: unknown): number[] {
  if (typeof value === "number") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(numbersIn);
}

describe("criterion 8: nothing else is in the result", () => {
  it.each([
    ["the fixture", fixture],
    ["the live sample", liveSample],
  ])("the exact keys and no other number, on %s", (_label, read) => {
    const data = read();
    for (const id of eligibleIds(data)) {
      const sheet = sheetOf(data, id);
      expect(Object.keys(sheet).sort()).toEqual(KEYS);
      for (const point of [...sheet.likes, ...sheet.complaints]) {
        expect(Object.keys(point).sort()).toEqual(["label", "subject"]);
      }
      for (const fact of sheet.goodToKnow) {
        expect(Object.keys(fact).sort()).toEqual([
          "icon",
          "label",
          "subject",
          "tone",
        ]);
      }
      expect(numbersIn({ ...sheet, id: null, location: null })).toEqual([]);
      expect(JSON.parse(JSON.stringify(sheet))).toEqual(sheet);
    }
  });

  it("no quote, source, creator or liking line of the fixture", () => {
    const data = fixture();
    const quotes = data.mentions.flatMap((mention) => [
      mention.evidence,
      ...Object.values(mention.attributes).map(({ evidence }) => evidence),
    ]);
    const sources = data.documents.flatMap((doc) => [
      doc.url,
      doc.title,
      doc.account_handle,
      doc.account_url,
    ]);
    const people = data.creators.flatMap((creator) => [
      creator.name,
      creator.tiktok_handle,
      creator.instagram_handle,
    ]);
    // A quote of a word or two ("chocolate chip cookie") can be a fact too.
    const secret = [
      ...quotes.filter((text) => (text?.length ?? 0) > 30),
      ...sources,
      ...people,
    ].flatMap((text) => ((text?.length ?? 0) > 5 ? text!.toLowerCase() : []));
    expect(secret.length).toBeGreaterThan(20);
    for (const id of eligibleIds(data)) {
      const text = JSON.stringify(sheetOf(data, id)).toLowerCase();
      expect(secret.filter((one) => text.includes(one))).toEqual([]);
      expect(text).not.toMatch(/mention|positive|sentiment|evidence/);
    }
  });

  it("no made-up private text gets through", () => {
    const secret = (what: string) => `LEAK-${what}`;
    const data = one({}, said({ wifi: "good" }, { outlets: "few" }));
    for (const mention of data.mentions) {
      mention.evidence = secret("evidence");
      mention.sentiment = secret("mood");
      for (const entry of Object.values(mention.attributes)) {
        entry.evidence = secret("quote");
      }
    }
    data.documents = [1, 2].map((id) => ({
      id,
      source_type: secret("type"),
      source_name: secret("source"),
      url: `https://example.com/${secret("url")}`,
      creator_id: 5,
      title: secret("title"),
      published_at: "2026-01-01T00:00:00+00:00",
      account_handle: secret("handle"),
      account_url: secret("account"),
    }));
    data.creators = [
      {
        id: 5,
        name: secret("creator"),
        tiktok_handle: secret("tiktok"),
        instagram_handle: null,
        youtube_handle: null,
      },
    ];
    const sheet = sheetOf(data, 1);
    expect(sheet.enoughForSummary).toBe(true);
    expect(JSON.stringify(sheet)).not.toMatch(/leak-/i);
  });

  it("how often and how gladly a thing is said changes nothing", () => {
    const values = said({ wifi: "good" }, { outlets: "few" });
    const more = [...values, ...values].map((mention) => ({
      ...mention,
      sentiment: "negative",
    }));
    expect(only({}, more)).toEqual(only({}, values));
  });
});

// --- Criterion 9 ---

describe("criterion 9: as the public cafe page gives them", () => {
  const sameAsPage = (data: PublicDataset, id: number) => {
    const page = publicCafePage(data, id)!;
    const sheet = sheetOf(data, id);
    expect(sheet.hours).toEqual(page.hours);
    expect(sheet.photo).toEqual(page.photo);
    expect(sheet.website).toEqual(page.website);
    expect(sheet.location).toEqual(page.location);
    return sheet;
  };

  it.each([...HOURS])("hours %j", (stored, lines) => {
    const sheet = sameAsPage(one({ opening_hours: stored }), 1);
    expect(sheet.hours).toEqual(lines);
  });

  it.each(NO_HOURS)("no hours: %j", (stored) => {
    expect(sameAsPage(one({ opening_hours: stored }), 1).hours).toBeNull();
  });

  it("a linked photo, with its credit and source", () => {
    const row = photoRow();
    const data = { ...one(), photos: [photoRow({ cafe_id: 2 }), row] };
    expect(sameAsPage(data, 1).photo).toEqual({
      imageUrl: row.image_url,
      sourceUrl: row.source_url,
      credit: row.credit,
    });
  });

  it("no photo without rows, without a credit, or with an unsafe address", () => {
    const rows = [
      photoRow({ credit: " " }),
      ...BAD_ADDRESSES.flatMap((bad) => [
        photoRow({ image_url: bad }),
        photoRow({ source_url: bad }),
      ]),
    ];
    expect(sameAsPage(one(), 1).photo).toBeNull();
    expect(sameAsPage({ ...one(), photos: [] }, 1).photo).toBeNull();
    expect(sameAsPage({ ...one(), photos: rows }, 1).photo).toBeNull();
  });

  it("the website, safe or not", () => {
    for (const website of [...GOOD_ADDRESSES, ...BAD_ADDRESSES]) {
      sameAsPage(one({ website }), 1);
    }
    expect(sameAsPage(one({ website: "example.com" }), 1).website).not.toBe(
      null,
    );
  });

  it("sweep: every cafe of the fixture and the live sample", () => {
    for (const data of [fixture(), liveSample()]) {
      for (const id of eligibleIds(data)) {
        const cafe = data.cafes.find((other) => other.id === id)!;
        const sheet = sameAsPage(data, id);
        expect(sheet.id).toBe(id);
        expect(sheet.name).toBe(displayName(cafe.name));
        expect(sheet.area).toBe(
          neighborhoodOf(cafe)?.name ?? cafe.borough ?? null,
        );
      }
    }
  });
});

// --- Criterion 10 ---

describe("criterion 10: pure, client safe and written down", () => {
  it.each([
    ["the fixture", fixture],
    ["the live sample", liveSample],
  ])("frozen input, same result twice, on %s", (_label, read) => {
    const data = deepFreeze(read());
    const before = JSON.stringify(data);
    for (const id of eligibleIds(data)) {
      const first = sheetOf(data, id);
      const copy = structuredClone(first);
      // Changing what was handed out must not change the next answer.
      for (const list of [
        first.summary,
        first.likes,
        first.complaints,
        first.goodToKnow,
      ]) {
        list.length = 0;
      }
      expect(cafeSheet(data, id)).toEqual(copy);
    }
    expect(JSON.stringify(data)).toBe(before);
  });

  it("takes only types from the public data file, and does no reads", () => {
    const file = webPath(MODULE);
    expect(existsSync(file), `web/${MODULE} exists`).toBe(true);
    const code = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const [, names, from] of code.matchAll(
      /^\s*(?:import|export)\b([^;]*?)from\s*["']([^"']+)["']/gm,
    )) {
      expect(from).not.toMatch(/^node:|server-only|data\/(?:index|supabase)/);
      if (/(?:public|\.)\/data$/.test(from!)) expect(names).toMatch(/\btype\b/);
    }
    expect(code).not.toMatch(/^\s*import\s*["']/m);
    expect(code).not.toMatch(/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/);
    expect(code).not.toMatch(/\bprocess\.|\bDate\b|Math\.random/);
  });

  it("README describes the model", () => {
    const readme = readWeb("README.md");
    for (const word of ["cafe-sheet.ts", "cafeSheet", "goodToKnow"]) {
      expect(readme).toContain(word);
    }
  });
});
