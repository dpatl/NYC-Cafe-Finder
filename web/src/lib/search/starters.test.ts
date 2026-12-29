// @vitest-environment node
//
// Task 334: the "Good places to start" list, acceptance criteria 1 to 4. The
// page that shows it is in tests/home-page.test.tsx, `neighborhoodOf` in
// neighborhood-of.test.ts.
//
// Surface assumed (spec): `web/src/lib/search/starters.ts` exports
// `goodPlacesToStart(data)`, which gives SearchResults as `searchCafes` does.
// The module is loaded in `beforeAll`, so each test fails by itself when it is
// missing.
//
// `chain` is read from the cafe rows here. The public columns leave it out
// (task 170, pinned in ../public/data.test.ts), so how it reaches the function
// on the page is open; that it does is tested in tests/home-page.test.tsx.
//
// Left open on purpose, because the spec does not decide it:
// - whether a cafe with a null chain and the name of a chain is of that chain
//   (no live row is like that), and what a blank chain means (none either);
// - how cafes with neither neighborhood nor borough share a place.
//
// Real data: the committed fixture and the live sample in
// tests/helpers/search-cafes.ts. Read again on 2026-12-29 (`cafes`, read-only):
// 366 cafes are work friendly, 255 of them are Starbucks, written in about 70
// ways ("STARBUCKS #1954", "Starbucks Reserve"); names shared by cafes with no
// chain, such as KONA COFFEE ROASTERS (3) and QAHWAH HOUSE (3).
//
// Writes: none (a pure function).
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "../../../tests/helpers/search-cafes";
import type { PublicDataset } from "../public/data";
import { cafeInPlace, NEIGHBORHOODS, type Neighborhood } from "./places";
import { searchCafes, type SearchResult } from "./search";

const FILE = webPath("src", "lib", "search", "starters.ts");
const MOST = 12;

type StartCafe = SearchCafe & { chain?: string | null };

let goodPlacesToStart: (data: PublicDataset) => SearchResult[] = () => {
  throw new Error(
    "Expected web/src/lib/search/starters.ts to export goodPlacesToStart",
  );
};

beforeAll(async () => {
  if (!existsSync(FILE)) return;
  const loaded = (await import(/* @vite-ignore */ FILE)) as {
    goodPlacesToStart?: typeof goodPlacesToStart;
  };
  goodPlacesToStart = loaded.goodPlacesToStart ?? goodPlacesToStart;
});

// ----------------------------------------------------------------- helpers

/** The fixture's public rows, each cafe with its chain. */
function fixture(): PublicDataset {
  const { cafes, mentions } = loadFixture();
  return {
    cafes: cafes as StartCafe[],
    mentions: mentions.filter((mention) => mention.cafe_id !== null),
    documents: [],
    creators: [],
  };
}

const ids = (data: PublicDataset): number[] =>
  goodPlacesToStart(data).map(({ cafe }) => cafe.id);

function hood(name: string): Neighborhood {
  const found = NEIGHBORHOODS.find((place) => place.name === name);
  if (!found) throw new Error(`No neighborhood ${name}`);
  return found;
}

/**
 * A cafe with one good fact (work friendly) in the middle of a neighborhood.
 * Such cafes rank by name, and the name starts with the id: by id.
 */
function good(
  id: number,
  place: Neighborhood | string,
  change: Partial<StartCafe> = {},
): StartCafe {
  const { borough, latitude, longitude } =
    typeof place === "string" ? hood(place) : place;
  return {
    ...searchCafe({
      id,
      name: `${String(id).padStart(4, "0")} CAFE`,
      work_friendly: true,
      borough,
      latitude,
      longitude,
    }),
    chain: null,
    ...change,
  };
}

/** Every cafe of an empty search, in order, past the 200 a search lists. */
function ranking(data: PublicDataset): SearchResult[] {
  const all: SearchResult[] = [];
  let left = data.cafes;
  while (left.length > 0) {
    const { results } = searchCafes({ ...data, cafes: left }, "", 10);
    if (results.length === 0) break;
    all.push(...results);
    const seen = new Set(results.map(({ cafe }) => cafe.id));
    left = left.filter(({ id }) => !seen.has(id));
  }
  return all;
}

/** The name of the nearest neighborhood that holds a cafe, else its borough. */
function areaOf(cafe: SearchCafe): string {
  const metres = (place: Neighborhood) => {
    const radians = Math.PI / 180;
    const y = (place.latitude - cafe.latitude!) * radians;
    const x =
      (place.longitude - cafe.longitude!) *
      radians *
      Math.cos(cafe.latitude! * radians);
    return Math.hypot(x, y);
  };
  const [nearest] = NEIGHBORHOODS.filter((place) =>
    cafeInPlace(cafe, place),
  ).sort((a, b) => metres(a) - metres(b));
  return nearest?.name ?? `borough ${cafe.borough}`;
}

const chainOf = (cafe: StartCafe): string =>
  (cafe.chain ?? cafe.name)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

const isGood = ({ tier, verdicts }: SearchResult): boolean =>
  tier === 1 &&
  Object.values(verdicts).some(({ verdict }) => verdict === "yes");

/** How often each value is there. */
function tally(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

// ------------------------------------------------------------- criterion 1

describe("criterion 1: the fixture", () => {
  it("gives exactly these eight cafes, in this order", () => {
    expect(ids(fixture())).toEqual([611, 20, 417, 1049, 3194, 1201, 739, 2562]);
  });

  it("each is the result that an empty search gives for the cafe", () => {
    const data = fixture();
    const given = new Map(
      ranking(data).map((result) => [result.cafe.id, result]),
    );
    const list = goodPlacesToStart(data);
    expect(list).toHaveLength(8);
    for (const result of list) {
      expect(result).toEqual(given.get(result.cafe.id));
    }
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: a chain appears once", () => {
  const [A, B, C] = ["Williamsburg", "SoHo", "Astoria"] as const;

  it.each([
    ["Devoción", "DEVOCION"],
    ["Devoción", "devocio\u0301n"],
    ["KONA COFFEE ROASTERS", "Kona Coffee Roasters"],
    ["茶水站", "茶水站"],
  ])("no chain, named %j and %j: one", (first, second) => {
    const data = dataset([
      good(1, A, { name: first }),
      good(2, B, { name: second }),
    ]);
    expect(goodPlacesToStart(data)).toHaveLength(1);
  });

  it.each([
    ["Joe", "Joe Coffee"],
    ["Butler", "Butler 2"],
    // Nothing is left of these two when only a to z is kept.
    ["茶水站", "灵魂密室"],
    ["Café 茶水站", "Cafe 灵魂密室"],
  ])("no chain, named %j and %j: two", (first, second) => {
    const data = dataset([
      good(1, A, { name: first }),
      good(2, B, { name: second }),
    ]);
    expect(goodPlacesToStart(data)).toHaveLength(2);
  });

  it("one chain under different names is one, the first of the ranking", () => {
    const chain = "Starbucks";
    const data = dataset([
      good(1, A, { name: "STARBUCKS COFFEE #14090", chain }),
      good(2, B, { name: "STARBUCK #1954", chain }),
      good(3, C, { name: "Starbucks Reserve", chain }),
    ]);
    expect(ids(data)).toEqual([2]);
  });

  it("the chain is compared without case and accents too", () => {
    const data = dataset([
      good(1, A, { chain: "Devoción" }),
      good(2, B, { chain: "DEVOCION" }),
      good(3, C, { chain: "Devocio\u0301n" }),
    ]);
    expect(ids(data)).toEqual([1]);
  });

  it("two chains are two, also when their cafes have the same name", () => {
    const data = dataset([
      good(1, A, { name: "COFFEE BAR", chain: "Joe Coffee" }),
      good(2, B, { name: "COFFEE BAR", chain: "Think Coffee" }),
    ]);
    expect(ids(data)).toEqual([1, 2]);
  });

  it("not in the second walk either, and with one neighborhood too", () => {
    const data = dataset([
      good(1, A, { chain: "787 Coffee" }),
      good(2, A, { chain: "787 Coffee" }),
      good(3, B, { chain: "787 Coffee" }),
    ]);
    expect(ids(data)).toEqual([1]);
  });

  it("a branch that is left out does not use up its neighborhood", () => {
    const data = dataset([
      good(1, A, { chain: "787 Coffee" }),
      good(2, B, { chain: "787 Coffee" }),
      good(3, A),
      good(4, B),
    ]);
    // 4 is the first of SoHo, so it comes before the second of Williamsburg.
    expect(ids(data)).toEqual([1, 4, 3]);
  });

  it("255 branches of one chain first: the cafes after them are found", () => {
    const branches = Array.from({ length: 255 }, (_, i) =>
      good(i + 1, NEIGHBORHOODS[i % NEIGHBORHOODS.length]!, {
        chain: "Starbucks",
      }),
    );
    const others = NEIGHBORHOODS.slice(1, 31).map((place, i) =>
      good(1001 + i, place),
    );
    const list = ids(dataset([...branches, ...others]));
    expect(list).toHaveLength(MOST);
    expect(list.filter((id) => id <= 255)).toEqual([1]);
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: a spread of neighborhoods", () => {
  /** `count` cafes that take turns over the first `places` neighborhoods. */
  const spread = (count: number, places: number) =>
    dataset(
      Array.from({ length: count }, (_, i) =>
        good(i + 1, NEIGHBORHOODS[i % places]!),
      ),
    );
  const areas = (data: PublicDataset) =>
    tally(goodPlacesToStart(data).map(({ cafe }) => areaOf(cafe)));

  it("30 cafes over 5 neighborhoods: two of each, first each once", () => {
    const data = spread(30, 5);
    expect([...areas(data).values()]).toEqual([2, 2, 2, 2, 2]);
    expect(ids(data)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("20 neighborhoods: 12 cafes, all in different ones", () => {
    for (const count of [20, 60]) {
      const found = areas(spread(count, 20));
      expect(found.size).toBe(MOST);
      expect([...found.values()].every((times) => times === 1)).toBe(true);
    }
  });

  it.each([
    [11, 12],
    [12, 12],
    [13, 12],
    [6, 12],
    [1, 2],
  ])("60 cafes over %i neighborhoods: %i cafes", (places, length) => {
    const data = spread(60, places);
    expect(goodPlacesToStart(data)).toHaveLength(length);
    expect(areas(data).size).toBe(Math.min(places, MOST));
  });

  it("a second cafe of a neighborhood comes after the first of the others", () => {
    const data = dataset([
      good(1, "Williamsburg"),
      good(2, "Williamsburg"),
      good(3, "Williamsburg"),
      good(4, "Astoria"),
      good(5, "SoHo"),
      good(6, "Astoria"),
    ]);
    expect(ids(data)).toEqual([1, 4, 5, 2, 6]);
  });

  it("with no neighborhood the borough counts as one, beside those in it", () => {
    const nowhere = { latitude: null, longitude: null };
    const data = dataset([
      good(1, "Williamsburg", nowhere),
      good(2, "Greenpoint", nowhere),
      good(3, "Park Slope", nowhere),
      good(4, "Williamsburg"),
      good(5, "Astoria", nowhere),
    ]);
    expect(ids(data)).toEqual([1, 4, 5, 2]);
  });

  it("a cafe with no borough and no coordinates does no harm", () => {
    const lost = { borough: null, latitude: null, longitude: null };
    const list = ids(dataset([good(1, "SoHo", lost), good(2, "SoHo")]));
    expect(list).toContain(2);
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: only cafes we know something good about", () => {
  it("cafes 568, 1172, 287 and the excluded ones are not in the list", () => {
    const list = ids(fixture());
    expect(list).not.toEqual([]);
    for (const id of [568, 1172, 287, 37, 45, 49, 268]) {
      expect(list).not.toContain(id);
    }
  });

  const plain = (change: Partial<StartCafe> = {}) =>
    good(1, "SoHo", { work_friendly: null, ...change });

  it.each([
    ["nothing at all", plain(), []],
    ["a confirmed mention with no facts", plain(), [searchMention(1)]],
    [
      "only no",
      plain(),
      [searchMention(1, { outlets: "none", wifi: "none", noise: "loud" })],
    ],
    [
      "only partly",
      plain(),
      [searchMention(1, { outlets: "few", seating: "limited" })],
    ],
    [
      "reports that contradict each other",
      plain(),
      [
        searchMention(1, { noise: "quiet" }),
        searchMention(1, { noise: "loud" }),
      ],
    ],
    [
      "good facts, all unconfirmed",
      plain(),
      [searchMention(1, { wifi: "good", outlets: "many" }, true)],
    ],
    [
      "a confirmed mention with no facts beside a good unconfirmed one",
      plain(),
      [searchMention(1), searchMention(1, { wifi: "good" }, true)],
    ],
    [
      "work friendly, but no laptops",
      plain({ work_friendly: true }),
      [searchMention(1, { laptop_policy: "no_laptops" })],
    ],
    ["not work friendly", plain({ work_friendly: false }), []],
    [
      "a good cafe that is excluded",
      plain({ work_friendly: true, match_exclude: "not_a_cafe" }),
      [searchMention(1, { wifi: "good" })],
    ],
  ])("%s: not in the list", (_label, cafe, mentions) => {
    expect(ids(dataset([cafe, good(2, "Astoria")], mentions))).toEqual([2]);
    // Nor to fill an empty list.
    expect(ids(dataset([cafe], mentions))).toEqual([]);
  });

  it.each([
    [{ noise: "quiet" }],
    [{ outlets: "some" }],
    [{ wifi: "available" }],
    [{ laptop_friendly: "yes" }],
    [{ seating: "ample" }],
    [{ seating: "ample", wifi: "none", outlets: "none", noise: "loud" }],
  ])("one confirmed good fact is enough: %j", (values) => {
    expect(ids(dataset([plain()], [searchMention(1, values)]))).toEqual([1]);
  });

  it("an excluded branch does not stand for its chain or neighborhood", () => {
    const chain = "Birch Coffee";
    const data = dataset([
      good(1, "SoHo", { chain, match_exclude: "generic_name" }),
      good(2, "SoHo", { chain }),
    ]);
    expect(ids(data)).toEqual([2]);
  });

  it("no cafes give an empty list", () => {
    expect(ids(dataset([]))).toEqual([]);
  });
});

// ------------------------------------------------------------------- sweep

describe("sweep: every rule at once", () => {
  /** The live sample, each cafe work friendly: many more to choose from. */
  function allGood(): PublicDataset {
    const data = liveSample();
    return {
      ...data,
      cafes: data.cafes.map((cafe) => ({ ...cafe, work_friendly: true })),
    };
  }

  it.each([
    ["the fixture", fixture, 8],
    ["the live sample", liveSample, MOST],
    ["the live sample, all work friendly", allGood, MOST],
  ])("%s", (_name, load, length) => {
    const data = load();
    const candidates = ranking(data).filter(isGood);
    const rank = new Map(candidates.map(({ cafe }, i) => [cafe.id, i]));
    const list = goodPlacesToStart(data);

    expect(list).toHaveLength(length);
    expect(list.filter(({ cafe }) => !rank.has(cafe.id))).toEqual([]);
    expect(list.filter(({ cafe }) => cafe.match_exclude !== null)).toEqual([]);
    const chains = list.map(({ cafe }) => chainOf(cafe));
    expect(new Set(chains).size, chains.join()).toBe(list.length);

    // First the cafes that are alone in their area so far, then second ones;
    // each part in the order of the ranking.
    const areas = list.map(({ cafe }) => areaOf(cafe));
    expect(Math.max(...tally(areas).values())).toBeLessThanOrEqual(2);
    const isSecond = areas.map((area, i) => areas.indexOf(area) < i);
    expect(isSecond).toEqual([...isSecond].sort());
    for (const part of [false, true]) {
      const ranks = list
        .filter((_, i) => isSecond[i] === part)
        .map(({ cafe }) => rank.get(cafe.id)!);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }

    // A better ranked cafe is left out only for its chain or its area.
    const firsts = list.filter((_, i) => !isSecond[i]);
    const last = rank.get(firsts.at(-1)!.cafe.id)!;
    const passedOver = candidates
      .slice(0, last)
      .filter(
        ({ cafe }) =>
          !firsts.some((other) => other.cafe.id === cafe.id) &&
          !firsts.some(
            ({ cafe: other }) =>
              rank.get(other.id)! < rank.get(cafe.id)! &&
              (chainOf(other) === chainOf(cafe) ||
                areaOf(other) === areaOf(cafe)),
          ),
      );
    expect(passedOver.map(({ cafe }) => cafe.id)).toEqual([]);
  });
});

// ------------------------------------------------------- pure, client safe

describe("a pure function", () => {
  it("frozen input works, and the answer is new each time", () => {
    const data = deepFreeze(fixture());
    const first = goodPlacesToStart(data);
    const copy = structuredClone(first);
    first.length = 0;
    expect(goodPlacesToStart(data)).toEqual(copy);
  });

  it("the order of the rows does not matter", () => {
    const data = fixture();
    const turned = { ...data, cafes: [...data.cafes].reverse() };
    expect(ids(turned)).toEqual(ids(data));
  });

  it("takes 4,648 cafes in under a second", () => {
    const sample = liveSample().cafes;
    const cafes = Array.from({ length: 4648 }, (_, i) => ({
      ...sample[i % sample.length]!,
      id: i + 1,
      name: `${sample[i % sample.length]!.name} ${i}`,
    }));
    const start = performance.now();
    expect(goodPlacesToStart(dataset(cafes))).toHaveLength(MOST);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("takes only types from the data layer, no network and no file reads", () => {
    expect(existsSync(FILE), "web/src/lib/search/starters.ts exists").toBe(
      true,
    );
    const code = readFileSync(FILE, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const imports = [
      ...code.matchAll(
        /^\s*(?:import|export)\b([^;]*?)from\s*["']([^"']+)["']/gm,
      ),
    ];
    for (const [, names, from] of imports) {
      if (/public\/data$|\/data\/|^node:|server-only/.test(from!)) {
        expect(names, `import from ${from}`).toMatch(
          /^\s*(?:type\b|\{(?:\s*type\s+\w+\s*,?)+\s*\}\s*$)/,
        );
      }
    }
    expect(code).not.toMatch(/^\s*import\s*["']/m);
    expect(code).not.toMatch(/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/);
  });
});
