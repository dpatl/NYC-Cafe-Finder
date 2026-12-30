// @vitest-environment node
//
// Task 454, acceptance criteria 1 to 9: which chips are on, how that is kept in
// the address, and which cafes match. No network.
//
// Surface pinned here. The spec names only `matches`; the other names were
// chosen for these tests, and tasks 452 to 457 build on them.
// `web/src/lib/home/home-state.ts` exports
//   type StoredChip = "wifi" | "outlets" | "quiet" | "open"
//   type FixedChip = StoredChip | "near"
//   interface HomeState { q: string; with: readonly StoredChip[] }
//   readHomeState(searchParams)   Next's awaited `searchParams` -> HomeState
//   homeStateHref(state)          the address: "/", "/?q=...&with=wifi,open"
//   turnOn(state, storedChip)     a new state; the typed text is left alone
//   turnOff(state, key)           a new state; `key` is a FixedChip or the key
//                                 of an extra chip. Not on: an equal state
//   chipsOn(state)                { on: Record<FixedChip, boolean>,
//                                   extra: Chip[],    chips of `parseSearch`
//                                   negated: string[],  as `parseSearch` gives
//                                   hoursUnknown: boolean } "Open now" is asked
//                                 for, but no hours are known
//   matches(cafes, state)         the cafes of `homeCafes` that match, in order
//   nameWordsIgnored(cafes, state)  true when name words were typed and left
//                                 out, because no cafe there has them all
//   countsWithout(cafes, state)   Record<key, number>: for each chip that is
//                                 on (fixed and extra), the matches without it
//
// How the spec is read where it leaves room:
// - "arrays are ignored": a parameter given twice counts as not given.
// - Name words are ignored "as today", so before the wishes are looked at:
//   "devocion quiet" with no quiet Devocion gives nothing, not all quiet cafes.
// - "near" is on when typed. It is no stored chip and filters nothing.
//
// Left open: whether the commas of `with` are escaped, the case and spaces of
// a `with` value, and what `turnOn` does to a chip that the typed text already
// turns on (it stays on). A removal that brings two other parts together may
// give them a new meaning, as for `withoutChip`.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
//
// Imported by path so the type-check passes before the file exists.
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_CAFES } from "../../../tests/helpers/places";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
} from "../../../tests/helpers/search-cafes";
import {
  CAFE_NAMES,
  COLLIDING_NAMES,
  LOCATION_HINTS,
} from "../../../tests/helpers/searches";
import type { PublicDataset } from "../public/data";
import { parseSearch, type Chip, type Wish } from "../search/parse";
import { NEIGHBORHOODS } from "../search/places";
import { searchCafes } from "../search/search";
import { homeCafes, type HomeCafe } from "./home-cafes";

const MODULE = "src/lib/home/home-state.ts";

type StoredChip = "wifi" | "outlets" | "quiet" | "open";
type FixedChip = StoredChip | "near";
type SearchParams = Record<string, string | string[] | undefined>;

interface HomeState {
  q: string;
  with: readonly StoredChip[];
}

interface ChipsOn {
  on: Record<FixedChip, boolean>;
  extra: Chip[];
  negated: string[];
  hoursUnknown: boolean;
}

interface HomeStateModule {
  readHomeState(searchParams: SearchParams): HomeState;
  homeStateHref(state: HomeState): string;
  turnOn(state: HomeState, chip: StoredChip): HomeState;
  turnOff(state: HomeState, key: string): HomeState;
  chipsOn(state: HomeState): ChipsOn;
  matches(cafes: readonly HomeCafe[], state: HomeState): HomeCafe[];
  nameWordsIgnored(cafes: readonly HomeCafe[], state: HomeState): boolean;
  countsWithout(
    cafes: readonly HomeCafe[],
    state: HomeState,
  ): Record<string, number>;
}

let mod: HomeStateModule;

beforeAll(async () => {
  const file = webPath(MODULE);
  const loaded = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Record<string, unknown>)
    : {};
  mod = new Proxy(
    {},
    {
      get(_target, name) {
        const value = loaded[String(name)];
        if (value === undefined) {
          throw new Error(`Expected web/${MODULE} to export ${String(name)}`);
        }
        return value;
      },
    },
  ) as HomeStateModule;
});

// ----------------------------------------------------------------- helpers

/** In the fixed order of the address. */
const STORED: readonly StoredChip[] = ["wifi", "outlets", "quiet", "open"];
const FIXED: readonly FixedChip[] = [...STORED, "near"];

/** Every combination of the stored chips, each in the fixed order. */
const COMBINATIONS: ReadonlyArray<readonly StoredChip[]> = Array.from(
  { length: 2 ** STORED.length },
  (_, bits) => STORED.filter((_chip, i) => bits & (1 << i)),
);

const state = (q: string, ...chips: StoredChip[]): HomeState => ({
  q,
  with: chips,
});

/** The parameters of an address, as Next gives them to a page. */
function paramsOf(href: string): SearchParams {
  const { pathname, searchParams, hash } = new URL(href, "http://home.test");
  expect([pathname, hash]).toEqual(["/", ""]);
  const params: SearchParams = {};
  for (const name of new Set(searchParams.keys())) {
    const all = searchParams.getAll(name);
    params[name] = all.length > 1 ? all : all[0];
  }
  return params;
}

/** The keys of every chip that is on, fixed ones first. */
function keysOn(given: HomeState): string[] {
  const { on, extra } = mod.chipsOn(given);
  return [
    ...FIXED.filter((chip) => on[chip]),
    ...extra.map((chip) => chip.key),
  ];
}

const ids = (cafes: readonly HomeCafe[]) => cafes.map(({ id }) => id);
const ascending = (list: readonly number[]) => [...list].sort((a, b) => a - b);

const fixture = (): PublicDataset => loadFixture();
const SOURCES: ReadonlyArray<readonly [string, () => PublicDataset]> = [
  ["the fixture", fixture],
  ["the live sample", liveSample],
];

/** Typed searches for the sweeps: real names and places, and hard cases. */
const TYPED: readonly string[] = [
  "",
  "cafe",
  "laptop work wifi",
  "quiet cafe with outlets in Williamsburg",
  "wifi outlets",
  "wi wifi fi",
  "Wi-Fi, WIFI & wi fi",
  "no wifi",
  "no wifi wifi",
  "without outlets but quiet",
  "not quiet no wifi open now near me",
  "open now",
  "near me",
  "seating laptop quiet outlets wifi open now near me",
  "devocion",
  "devocion quiet",
  "DEVOCIO\u0301N wi\u200bfi",
  "matcha wifi in Brooklyn",
  "Williamsburg, Brooklyn or Manhattan",
  "\ud83d\udd0c plugs \ud83e\udd2b",
  "wifis outletss quietly opening",
  "\u8336\u6c34\u7ad9",
  ...COLLIDING_NAMES.map(({ search }) => search),
  ...CAFE_NAMES,
  ...LOCATION_HINTS,
];

// ------------------------------------------------------------- criterion 1

describe("criterion 1: the address", () => {
  const SEARCHES = [
    "",
    "laptop work",
    "wifi  outlets",
    "Devoción & 茶水站 🥐",
    "a=b&with=open#top?q=2",
    "100% + tax, joe's",
    "x".repeat(200),
  ];

  it.each(SEARCHES)("round-trips all 16 combinations with q %j", (q) => {
    for (const chips of COMBINATIONS) {
      const given = state(q, ...chips);
      const params = paramsOf(mod.homeStateHref(given));
      expect(params).toEqual({
        ...(q !== "" ? { q } : {}),
        ...(chips.length > 0 ? { with: chips.join(",") } : {}),
      });
      expect(mod.readHomeState(params)).toEqual(given);
    }
  });

  it("an empty state gives exactly /", () => {
    expect(mod.homeStateHref(state(""))).toBe("/");
    for (const params of [
      {},
      { q: undefined, with: undefined },
      { q: "", with: "" },
      { q: " \t ", with: "," },
      { with: "near,laptop" },
    ]) {
      expect(mod.readHomeState(params)).toEqual(state(""));
      expect(mod.homeStateHref(mod.readHomeState(params))).toBe("/");
    }
  });

  it.each<[string, StoredChip[]]>([
    ["open,quiet,outlets,wifi", ["wifi", "outlets", "quiet", "open"]],
    ["quiet,wifi", ["wifi", "quiet"]],
    ["wifi,wifi,wifi", ["wifi"]],
    ["open,wifi,open", ["wifi", "open"]],
    [",,quiet,,", ["quiet"]],
    ["wifi,sauna,quiet", ["wifi", "quiet"]],
    // Known to the search, but not stored.
    ["near,laptop,seating,wifi", ["wifi"]],
    // Longer and shorter than a real value.
    ["wif,wifi2,out,outlet,quieter,opened", []],
    ["wifi;outlets", []],
    ["wifi outlets", []],
    ["constructor,__proto__,toString,length,0", []],
    ["null,undefined,true", []],
  ])("with=%j gives %j", (raw, chips) => {
    expect(mod.readHomeState({ q: "joe", with: raw })).toEqual(
      state("joe", ...chips),
    );
  });

  it("a hand-made state is written in the fixed order, each chip once", () => {
    const messy = state("", "open", "wifi", "open", "quiet", "wifi");
    expect(paramsOf(mod.homeStateHref(messy))).toEqual({
      with: "wifi,quiet,open",
    });
  });

  it("a parameter given twice is ignored; the other one still counts", () => {
    expect(mod.readHomeState({ q: "joe", with: ["wifi", "quiet"] })).toEqual(
      state("joe"),
    );
    expect(mod.readHomeState({ q: ["joe", "wifi"], with: "quiet" })).toEqual(
      state("", "quiet"),
    );
    expect(mod.readHomeState({ q: [], with: [] })).toEqual(state(""));
  });

  it("page, view, location and unknown parameters are neither read nor kept", () => {
    const read = mod.readHomeState({
      q: "joe",
      with: "wifi",
      page: "3",
      view: "map",
      near: "1",
      lat: "40.7",
      lng: "-73.9",
      wifi: "1",
    });
    expect(read).toEqual(state("joe", "wifi"));
    expect(paramsOf(mod.homeStateHref(read))).toEqual({
      q: "joe",
      with: "wifi",
    });
  });

  it.each([
    [199, 199],
    [200, 200],
    [201, 200],
    [5000, 200],
  ])("q of %i characters is read as %i", (typed, kept) => {
    const { q } = mod.readHomeState({ q: "x".repeat(typed) });
    expect(q).toBe("x".repeat(kept));
  });

  it.each([
    ["a space at the cut", `${"x".repeat(199)} wifi`],
    ["an emoji across the cut", `${"x".repeat(199)}\u{1f50c} wifi`],
    ["an accent after the cut", `${"x".repeat(199)}e\u0301 wifi`],
    ["spaces before a long search", `   ${"x".repeat(250)}`],
  ])("what is left after the cut round-trips: %s", (_label, typed) => {
    const read = mod.readHomeState({ q: typed, with: "open" });
    expect(read.q.length).toBeLessThanOrEqual(200);
    expect(read.q.length).toBeGreaterThanOrEqual(197);
    expect(typed).toContain(read.q);
    expect(mod.chipsOn(read).on.wifi).toBe(false);
    expect(mod.readHomeState(paramsOf(mod.homeStateHref(read)))).toEqual(read);
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: which chips are on", () => {
  it("quiet cafe with outlets in Williamsburg", () => {
    const { on, extra } = mod.chipsOn(
      state("quiet cafe with outlets in Williamsburg"),
    );
    expect(on).toEqual({
      wifi: false,
      outlets: true,
      quiet: true,
      open: false,
      near: false,
    });
    expect(extra.map(({ label }) => label)).toEqual(["Williamsburg"]);
  });

  it("nothing typed and nothing tapped: nothing is on", () => {
    expect(mod.chipsOn(state(""))).toEqual({
      on: {
        wifi: false,
        outlets: false,
        quiet: false,
        open: false,
        near: false,
      },
      extra: [],
      negated: [],
      hoursUnknown: false,
    });
  });

  it.each<[string, StoredChip[], string[], string[]]>([
    ["laptop work wifi", [], ["wifi"], ["Laptop friendly"]],
    ["laptop work", ["wifi"], ["wifi"], ["Laptop friendly"]],
    ["wifi", ["wifi"], ["wifi"], []],
    ["open now", [], ["open"], []],
    ["quiet near me", ["open"], ["quiet", "open", "near"], []],
    ["seating", [], [], ["Seating"]],
    ["Astoria or Soho matcha", [], [], ["Astoria", "SoHo", "Name: matcha"]],
    ["matcha devocion soho", [], [], ["SoHo", "Name: matcha devocion"]],
    // Longer or shorter than a chip's word: a name, not the chip.
    ["wifis quietly", [], [], ["Name: wifis quietly"]],
    ["wi open", ["quiet"], ["quiet"], ["Name: wi open"]],
    // Zero width: two words, "wi" and "fi", which are Wi-Fi.
    [
      "wi\u200bfi QU\u0131ET qui\u0301et",
      [],
      ["wifi", "quiet"],
      ["Name: qu et"],
    ],
  ])("%j with %j", (q, tapped, fixed, extra) => {
    const chips = mod.chipsOn(state(q, ...tapped));
    expect(FIXED.filter((chip) => chips.on[chip])).toEqual(fixed);
    expect(chips.extra.map(({ label }) => label)).toEqual(extra);
  });

  it("a negated word turns nothing on and keeps its note", () => {
    const { on, extra, negated } = mod.chipsOn(state("no wifi, quiet"));
    expect([on.wifi, on.quiet]).toEqual([false, true]);
    expect(extra).toEqual([]);
    expect(negated).toEqual(["no wifi"]);
  });

  it("a chip tapped on against a negated word is on, and off again", () => {
    const tapped = mod.turnOn(state("no wifi"), "wifi");
    expect(tapped).toEqual(state("no wifi", "wifi"));
    expect(mod.chipsOn(tapped).on.wifi).toBe(true);
    expect(mod.chipsOn(tapped).negated).toEqual(["no wifi"]);
    expect(mod.turnOff(tapped, "wifi")).toEqual(state("no wifi"));
  });

  it("sweep: on is tapped or typed; the rest of the search is extra", () => {
    for (const q of TYPED) {
      const parsed = parseSearch(q);
      const typed = new Set(parsed.chips.map(({ key }) => key));
      for (const chips of COMBINATIONS) {
        const { on, extra, negated, hoursUnknown } = mod.chipsOn(
          state(q, ...chips),
        );
        for (const chip of FIXED) {
          const tapped = (chips as readonly string[]).includes(chip);
          expect(on[chip], `${chip} for ${q}`).toBe(tapped || typed.has(chip));
        }
        expect(extra).toEqual(
          parsed.chips.filter(({ key }) => !FIXED.some((one) => one === key)),
        );
        expect(negated).toEqual(parsed.negated);
        expect(hoursUnknown).toBe(on.open);
      }
    }
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: tapping", () => {
  it("Wi-Fi on with q laptop work keeps q and gives with=wifi", () => {
    const next = mod.turnOn(state("laptop work"), "wifi");
    expect(next).toEqual(state("laptop work", "wifi"));
    expect(paramsOf(mod.homeStateHref(next))).toEqual({
      q: "laptop work",
      with: "wifi",
    });
  });

  it("Outlets off, typed and tapped, gives q wifi and no with", () => {
    const next = mod.turnOff(state("wifi outlets", "outlets"), "outlets");
    expect(next).toEqual(state("wifi"));
    expect(paramsOf(mod.homeStateHref(next))).toEqual({ q: "wifi" });
  });

  it("on: any order of tapping gives the fixed order; twice is once", () => {
    let next = state("  joe  ");
    for (const chip of ["open", "quiet", "wifi", "quiet", "outlets"] as const) {
      next = mod.turnOn(next, chip);
    }
    expect(next).toEqual(state("  joe  ", ...STORED));
  });

  it.each<[string, StoredChip[], string, string, StoredChip[]]>([
    // Every word for it goes, not only the first.
    ["plugs power outlets wifi", [], "outlets", "wifi", []],
    ["laptop work wifi", ["quiet"], "laptop", "wifi", ["quiet"]],
    ["wi wifi fi", ["wifi"], "wifi", "", []],
    ["open now quiet", ["wifi", "open"], "open", "quiet", ["wifi"]],
    ["quiet near me", ["quiet"], "near", "quiet", ["quiet"]],
    ["devocion in SoHo", ["open"], "SoHo", "devocion in", ["open"]],
    ["matcha SoHo joe", [], "text", "SoHo", []],
    // Only tapped: the typed text is left as it is.
    ["joe   wifi", ["quiet"], "quiet", "joe   wifi", []],
    // Not on: nothing changes.
    ["joe  wifi", ["quiet"], "outlets", "joe  wifi", ["quiet"]],
    ["joe  wifi", ["quiet"], "Astoria", "joe  wifi", ["quiet"]],
    ["no outlets", ["quiet"], "outlets", "no outlets", ["quiet"]],
  ])("off: %j with %j, without %s", (q, tapped, key, left, stays) => {
    expect(mod.turnOff(state(q, ...tapped), key)).toEqual(
      state(left, ...stays),
    );
  });

  it("sweep: off is really off, and the other tapped chips stay", () => {
    for (const q of TYPED) {
      for (const chips of COMBINATIONS) {
        const before = state(q, ...chips);
        for (const key of keysOn(before)) {
          const after = mod.turnOff(before, key);
          expect(keysOn(after), `${key} off in ${q}`).not.toContain(key);
          expect(after.with).toEqual(chips.filter((chip) => chip !== key));
        }
      }
    }
  });

  it("sweep: on is on, and the typed text is left alone", () => {
    for (const q of TYPED) {
      for (const chip of STORED) {
        const after = mod.turnOn(state(q), chip);
        expect(after.q).toBe(q);
        expect(mod.chipsOn(after).on[chip]).toBe(true);
      }
    }
  });
});

// ------------------------------------------------------------- criterion 4

const WISHES: readonly Wish[] = [
  "quiet",
  "outlets",
  "wifi",
  "laptop",
  "seating",
];

// Written out again on purpose: not taken from `RULES` or `verdictsFor`.
const SAYS: Record<Wish, Array<[string, unknown[], unknown[]]>> = {
  // attribute, the values that are "yes", the values that are partly or no
  quiet: [["noise", ["quiet"], ["moderate", "loud"]]],
  outlets: [["outlets", ["many", "some"], ["few", "none"]]],
  wifi: [
    ["wifi", ["available", "good"], ["weekdays_only", "unreliable", "none"]],
  ],
  laptop: [
    ["laptop_friendly", ["yes", true], ["limited", "no", false]],
    [
      "laptop_policy",
      ["allowed"],
      ["weekends_no_laptops", "time_limit", "no_laptops"],
    ],
  ],
  seating: [["seating", ["ample"], ["limited", "very_limited"]]],
};

/** Confirmed "yes" with nothing confirmed against it. */
function confirmedYes(
  data: PublicDataset,
  cafe: PublicDataset["cafes"][number],
  wish: Wish,
): boolean {
  let yes = 0;
  let other = 0;
  for (const mention of data.mentions) {
    if (mention.cafe_id !== cafe.id || mention.needs_review) continue;
    for (const [attribute, good, bad] of SAYS[wish]) {
      const value = mention.attributes[attribute]?.value;
      if (good.includes(value)) yes += 1;
      if (bad.includes(value)) other += 1;
    }
  }
  if (wish === "laptop" && yes + other === 0)
    return cafe.work_friendly === true;
  return yes > 0 && other === 0;
}

const WISH_SETS: ReadonlyArray<readonly Wish[]> = WISHES.flatMap((one, i) => [
  [one],
  ...WISHES.slice(i + 1).map((two) => [one, two]),
]);

/** The ways to ask: typed, and tapped as far as there is a chip for it. */
function waysToAsk(wishes: readonly Wish[]): HomeState[] {
  const chips = STORED.filter((chip) => wishes.some((wish) => wish === chip));
  const typed = wishes.filter((wish) => !chips.some((chip) => chip === wish));
  return [state(wishes.join(" ")), state(typed.join(" "), ...chips)];
}

describe.each(SOURCES)("criterion 4: only confirmed yes, on %s", (_l, read) => {
  it.each(WISH_SETS.map((wishes) => [wishes.join(" and "), wishes] as const))(
    "%s",
    (_label, wishes) => {
      const data = read();
      const expected = data.cafes
        .filter((cafe) => cafe.match_exclude === null)
        .filter((cafe) =>
          wishes.every((wish) => confirmedYes(data, cafe, wish)),
        )
        .map(({ id }) => id);
      for (const asked of waysToAsk(wishes)) {
        const found = ids(mod.matches(homeCafes(data), asked));
        expect(ascending(found)).toEqual(ascending(expected));
      }
    },
  );

  it("each wish keeps some cafes and leaves some out", () => {
    const cafes = homeCafes(read());
    for (const wish of WISHES) {
      const found = mod.matches(cafes, state(wish));
      expect(found.length, wish).toBeGreaterThan(0);
      expect(found.length, wish).toBeLessThan(cafes.length);
    }
  });
});

describe("criterion 4: edges", () => {
  const CAFES = () =>
    homeCafes(
      dataset(
        [1, 2, 3, 4, 5, 6].map((id) => searchCafe({ id })),
        [
          searchMention(1, { wifi: "good", outlets: "many" }),
          searchMention(2, { wifi: "good" }),
          searchMention(3, { wifi: "unreliable", outlets: "many" }),
          searchMention(4, { wifi: "none" }),
          searchMention(5, { wifi: "good" }, true),
        ],
      ),
    );

  it("yes stays; partly, no, unconfirmed and unknown go", () => {
    expect(ascending(ids(mod.matches(CAFES(), state("wifi"))))).toEqual([1, 2]);
  });

  it("every chip that is on has to be a yes, typed and tapped together", () => {
    expect(ids(mod.matches(CAFES(), state("outlets", "wifi")))).toEqual([1]);
    expect(ids(mod.matches(CAFES(), state("", "wifi", "outlets")))).toEqual([
      1,
    ]);
    expect(mod.matches(CAFES(), state("wifi", "quiet"))).toEqual([]);
  });

  it("a negated wish filters nothing", () => {
    expect(mod.matches(CAFES(), state("no wifi"))).toEqual(CAFES());
  });

  it("no cafes give no matches", () => {
    for (const q of ["", "wifi", "devocion", "Williamsburg"]) {
      expect(mod.matches([], state(q, "open"))).toEqual([]);
    }
  });

  it.each(SOURCES)(
    "sweep: a part of homeCafes, in its order, on %s",
    (_l, read) => {
      const cafes = homeCafes(read());
      expect(mod.matches(cafes, state(""))).toEqual(cafes);
      for (const q of TYPED) {
        for (const chips of COMBINATIONS) {
          const found = mod.matches(cafes, state(q, ...chips));
          const kept = new Set(ids(found));
          expect(found).toEqual(cafes.filter(({ id }) => kept.has(id)));
          const wishes = [
            ...chips.filter((chip) => chip !== "open"),
            ...parseSearch(q).wishes,
          ];
          for (const cafe of found) {
            expect(cafe.wishes ?? []).toEqual(expect.arrayContaining(wishes));
          }
        }
      }
    },
  );
});

// ------------------------------------------------------------- criterion 5

/** All that today's search finds. The samples stay below its limit of 200. */
function foundToday(data: PublicDataset, q: string) {
  const { results, total, textUsed, parsed } = searchCafes(data, q, 10);
  expect(results).toHaveLength(total);
  return {
    ids: ascending(results.map(({ cafe }) => cafe.id)),
    ignored: parsed.text.length > 0 && !textUsed,
  };
}

function sameAsToday(data: PublicDataset, q: string): number {
  const cafes = homeCafes(data);
  const today = foundToday(data, q);
  const found = ids(mod.matches(cafes, state(q)));
  expect(ascending(found), q).toEqual(today.ids);
  expect(mod.nameWordsIgnored(cafes, state(q)), q).toBe(today.ignored);
  return found.length;
}

describe("criterion 5: places and name words as searchCafes does", () => {
  describe.each(SOURCES)("on %s", (_label, read) => {
    it.each(["devocion", "cafe in Williamsburg", "cafe with matcha"])(
      "%s",
      (q) => {
        expect(sameAsToday(read(), q)).toBeGreaterThan(0);
      },
    );

    it("sweep: every typed search that asks for no wish", () => {
      const data = read();
      const plain = TYPED.filter((q) => parseSearch(q).wishes.length === 0);
      expect(plain.length).toBeGreaterThan(60);
      for (const q of plain) sameAsToday(data, q);
    });

    it("sweep: every name in the data finds what it finds today", () => {
      const data = read();
      for (const { name } of data.cafes) {
        if (parseSearch(name).wishes.length === 0) sameAsToday(data, name);
      }
    });
  });

  it("sweep: every neighborhood and borough over the sampled live places", () => {
    // `homeCafes` gives no borough: a cafe of the next borough inside a circle
    // must stay out all the same. It rounds coordinates to about a metre, so
    // both sides get rounded ones: live cafe 263 is that close to an edge.
    const rounded = (degrees: number | null) =>
      degrees === null ? null : Math.round(degrees * 1e5) / 1e5;
    const data = dataset(
      SAMPLE_CAFES.map(({ id, borough, latitude, longitude }) =>
        searchCafe({
          id,
          borough,
          latitude: rounded(latitude),
          longitude: rounded(longitude),
        }),
      ),
    );
    let found = 0;
    for (const { name } of NEIGHBORHOODS) found += sameAsToday(data, name);
    expect(found).toBeGreaterThan(50);
    for (const borough of [
      "Manhattan",
      "Brooklyn",
      "Queens",
      "Bronx",
      "Staten Island",
    ]) {
      expect(sameAsToday(data, borough), borough).toBeGreaterThan(0);
    }
  });

  it("an accent, an apostrophe and a word of the address are found", () => {
    const data = dataset([
      searchCafe({ id: 1, name: "Devoción", address: "69 Grand St" }),
      searchCafe({ id: 2, name: "JOE'S", address: null }),
      searchCafe({ id: 3, name: "BLUEJOE", address: "1 GRAND CONCOURSE" }),
    ]);
    const find = (q: string) =>
      ascending(ids(mod.matches(homeCafes(data), state(q))));
    expect(find("DEVOCIO\u0301N")).toEqual([1]);
    expect(find("devoc grand")).toEqual([1]);
    expect(find("joe")).toEqual([2]);
    expect(find("grand")).toEqual([1, 3]);
  });

  it("the name words are used when a cafe there has them, whatever the wishes", () => {
    const cafes = homeCafes(
      dataset(
        [
          searchCafe({ id: 1, name: "DEVOCION" }),
          searchCafe({ id: 2, name: "OTHER" }),
        ],
        [searchMention(2, { noise: "quiet" })],
      ),
    );
    for (const asked of [state("devocion quiet"), state("devocion", "quiet")]) {
      expect(mod.matches(cafes, asked)).toEqual([]);
      expect(mod.nameWordsIgnored(cafes, asked)).toBe(false);
    }
    const unknown = state("matcha", "quiet");
    expect(ids(mod.matches(cafes, unknown))).toEqual([2]);
    expect(mod.nameWordsIgnored(cafes, unknown)).toBe(true);
  });
});

// ------------------------------------------------------------- criterion 6

describe("criterion 6: open now", () => {
  it.each(SOURCES)("filters nothing, on %s", (_label, read) => {
    const cafes = homeCafes(read());
    for (const q of TYPED) {
      const without = mod.matches(cafes, state(q, "wifi"));
      expect(mod.matches(cafes, state(q, "wifi", "open"))).toEqual(without);
    }
    expect(mod.matches(cafes, state("open now"))).toEqual(cafes);
  });

  it("the state says hours are not known, tapped or typed", () => {
    expect(mod.chipsOn(state("", "open")).hoursUnknown).toBe(true);
    expect(mod.chipsOn(state("open now")).hoursUnknown).toBe(true);
    expect(mod.chipsOn(state("wifi open")).hoursUnknown).toBe(false);
    expect(mod.chipsOn(state("wifi", "quiet")).hoursUnknown).toBe(false);
  });
});

// ------------------------------------------------------------- criterion 7

describe("criterion 7: how many without this chip", () => {
  it("worked out by hand", () => {
    const cafes = homeCafes(
      dataset(
        [
          searchCafe({ id: 1 }),
          searchCafe({ id: 2 }),
          searchCafe({ id: 3 }),
          searchCafe({ id: 4, borough: "Queens" }),
        ],
        [
          searchMention(1, { wifi: "good", outlets: "many" }),
          searchMention(2, { wifi: "good" }),
          searchMention(3, { outlets: "some" }),
          searchMention(4, { wifi: "good", outlets: "many" }),
        ],
      ),
    );
    const asked = state("wifi in Brooklyn", "outlets", "open");
    expect(ids(mod.matches(cafes, asked))).toEqual([1]);
    expect(mod.countsWithout(cafes, asked)).toEqual({
      wifi: 2,
      outlets: 2,
      open: 1,
      Brooklyn: 2,
    });
  });

  it("nothing on gives no counts", () => {
    const cafes = homeCafes(fixture());
    expect(mod.countsWithout(cafes, state(""))).toEqual({});
    expect(mod.countsWithout(cafes, state("no wifi"))).toEqual({});
  });

  it.each(SOURCES)("sweep: the matches with it off, on %s", (_l, read) => {
    const cafes = homeCafes(read());
    let more = 0;
    for (const q of TYPED) {
      for (const chips of [[], ["quiet"], [...STORED]] as StoredChip[][]) {
        const asked = state(q, ...chips);
        const now = mod.matches(cafes, asked).length;
        const counts = mod.countsWithout(cafes, asked);
        expect(Object.keys(counts).sort()).toEqual(keysOn(asked).sort());
        for (const [key, count] of Object.entries(counts)) {
          const off = mod.matches(cafes, mod.turnOff(asked, key));
          expect(count, `${q} without ${key}`).toBe(off.length);
          if (count > now) more += 1;
        }
      }
    }
    expect(more).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------- criterion 8

/** The module without its comments. */
function code(): string {
  const file = webPath(MODULE);
  expect(existsSync(file), `web/${MODULE} exists`).toBe(true);
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("criterion 8: no user location", () => {
  it("near me is on when typed, changes no match and holds no place", () => {
    const cafes = homeCafes(liveSample());
    const near = state("wifi near me");
    expect(mod.chipsOn(near).on.near).toBe(true);
    expect(mod.matches(cafes, near)).toEqual(mod.matches(cafes, state("wifi")));
    expect(paramsOf(mod.homeStateHref(near))).toEqual({ q: "wifi near me" });
    expect(JSON.stringify(mod.chipsOn(near))).not.toMatch(/latitude|coords/i);
  });

  it("the module asks for no location", () => {
    expect(code()).not.toMatch(
      /geolocation|navigator|GeolocationPosition|\bcoords\b|(?:user|my|current)_?(?:location|position|lat|lng)/i,
    );
  });
});

// ------------------------------------------------------------- criterion 9

describe("criterion 9: quick, pure and client safe", () => {
  it("filters 4,500 cafes in under 50 ms", () => {
    const COUNT = 4500;
    const names = CAFE_NAMES.length;
    const cafes = homeCafes(
      dataset(
        Array.from({ length: COUNT }, (_, i) =>
          searchCafe({
            id: i + 1,
            name: `${CAFE_NAMES[i % names]} ${i}`,
            address: `${i} GRAND STREET`,
            borough: i % 2 ? "Brooklyn" : "Manhattan",
            latitude: 40.6 + (i % 97) / 500,
            longitude: -74.02 + (i % 89) / 500,
          }),
        ),
        Array.from({ length: COUNT / 30 }, (_, i) =>
          searchMention(i * 30 + 1, { wifi: "good", outlets: "many" }),
        ),
      ),
    );
    expect(cafes).toHaveLength(COUNT);
    for (const asked of [
      state(""),
      state("", "wifi", "outlets"),
      state("grand coffee"),
      state("nosuchname in Williamsburg or Manhattan", "wifi", "open"),
    ]) {
      // The best of five: other test files share the processor.
      const times = Array.from({ length: 5 }, () => {
        const start = performance.now();
        mod.matches(cafes, asked);
        return performance.now() - start;
      });
      expect(Math.min(...times), asked.q).toBeLessThan(50);
    }
  });

  it("frozen inputs, and the same result twice", () => {
    const cafes = deepFreeze(homeCafes(liveSample()));
    const before = JSON.stringify(cafes);
    const asked = deepFreeze(
      state("quiet laptop devocion Brooklyn", "wifi", "open"),
    );
    const params = deepFreeze({ q: "joe", with: "open,wifi" });
    const all = () => [
      mod.readHomeState(params),
      mod.homeStateHref(asked),
      mod.turnOn(asked, "outlets"),
      mod.turnOff(asked, "wifi"),
      mod.turnOff(asked, "Brooklyn"),
      mod.chipsOn(asked),
      mod.matches(cafes, asked),
      mod.matches(cafes, state("")),
      mod.nameWordsIgnored(cafes, asked),
      mod.countsWithout(cafes, asked),
    ];
    const first = structuredClone(all());
    // Changing what was handed out must not change the next answer.
    mod.matches(cafes, state("")).length = 0;
    mod.chipsOn(asked).extra.length = 0;
    expect(all()).toEqual(first);
    expect(JSON.stringify(cafes)).toBe(before);
    expect(asked).toEqual(
      state("quiet laptop devocion Brooklyn", "wifi", "open"),
    );
  });

  it("takes no server code and does no reads", () => {
    const source = code();
    for (const [, names, from] of source.matchAll(
      /^\s*(?:import|export)\b([^;]*?)from\s*["']([^"']+)["']/gm,
    )) {
      expect(from).not.toMatch(/^node:|server-only|data\/(?:index|supabase)/);
      if (/public\/data$/.test(from!)) expect(names).toMatch(/\btype\b/);
    }
    expect(source).not.toMatch(/\bfetch\s*\(|\bprocess\.|\bDate\b|storage/i);
  });
});
