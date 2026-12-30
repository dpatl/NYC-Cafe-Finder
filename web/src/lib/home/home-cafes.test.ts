// @vitest-environment node
//
// Task 450, acceptance criteria 3 to 8: every cafe for the home page in one
// compact list. No network.
//
// Surface pinned here, because the next tasks of opportunity 126 read it.
// `web/src/lib/home/home-cafes.ts` exports `homeCafes(data)`: an array of
//   { id, name,                      the display name
//     storedName, address?,          for matching typed words, never shown
//     area?,                         a neighborhood's or borough's name
//     latitude, longitude,           a number or null, always there
//     workFriendly?,                 true when the cafe is work friendly
//     wishes?,                       the wishes whose verdict is "yes"
//     summary? }                     the summary line of cafeGlances
// "Leave empty fields out": an optional key is missing, not null, "" or [].
//
// Left open by the spec, so not decided here: the order inside `wishes`,
// whether `work_friendly: false` is `false` or left out (it must not be true),
// and rounding coordinates, as long as a pin moves by no more than a metre or
// so.
//
// Imported by path so the type-check passes before the file exists.
// `server-only` is not mocked: the real package throws here, so these tests
// also fail if the module pulls in server code.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CAPITALS_SAMPLE,
  ODD_CAPITALS,
} from "../../../tests/helpers/display-names";
import { SAMPLE_CAFES } from "../../../tests/helpers/places";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchCafe,
  type SearchMention,
} from "../../../tests/helpers/search-cafes";
import type { PublicDataset } from "../public/data";
import { cafeGlances } from "../public/glance";
import { neighborhoodOf } from "../search/places";
import type { Wish } from "../search/parse";
import { rankCafes } from "../search/search";

const MODULE = "src/lib/home/home-cafes.ts";
const NAMES = "src/lib/public/display-name.ts";
const WISHES: readonly Wish[] = [
  "quiet",
  "outlets",
  "wifi",
  "laptop",
  "seating",
];
const REQUIRED = ["id", "latitude", "longitude", "name", "storedName"];
const OPTIONAL = ["address", "area", "summary", "wishes", "workFriendly"];

interface HomeCafe {
  id: number;
  name: string;
  storedName: string;
  address?: string;
  area?: string;
  latitude: number | null;
  longitude: number | null;
  workFriendly?: boolean;
  wishes?: Wish[];
  summary?: string;
}

let homeCafes: (data: PublicDataset) => HomeCafe[];
let displayName: (name: string) => string;

async function load<T>(module: string, name: string): Promise<T> {
  const file = webPath(module);
  const loaded = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Record<string, unknown>)
    : {};
  return (loaded[name] ??
    (() => {
      throw new Error(`Expected web/${module} to export ${name}`);
    })) as T;
}

beforeAll(async () => {
  homeCafes = await load(MODULE, "homeCafes");
  displayName = await load(NAMES, "displayName");
});

const fixture = (): PublicDataset => loadFixture();
const eligible = (data: PublicDataset) =>
  data.cafes.filter((cafe) => cafe.match_exclude === null);
const ranked = (data: PublicDataset) =>
  rankCafes(eligible(data), data.mentions, []);
const sorted = (wishes: readonly Wish[] | undefined) =>
  [...(wishes ?? [])].sort();

/** The one cafe of a one-cafe dataset. */
function only(
  cafe: Partial<SearchCafe> = {},
  mentions: SearchMention[] = [],
): HomeCafe {
  const out = homeCafes(dataset([searchCafe(cafe)], mentions));
  expect(out).toHaveLength(1);
  return out[0]!;
}

const SOURCES: ReadonlyArray<readonly [string, () => PublicDataset]> = [
  ["the fixture", fixture],
  ["the live sample", liveSample],
];

describe.each(SOURCES)("criterion 3: which cafes, on %s", (_label, read) => {
  it("each eligible cafe once, no excluded one, in the order of rankCafes", () => {
    const data = read();
    const excluded = data.cafes.filter((cafe) => cafe.match_exclude !== null);
    expect(excluded.length).toBeGreaterThan(0);
    const ids = homeCafes(data).map(({ id }) => id);
    expect(ids).toEqual(ranked(data).map(({ cafe }) => cafe.id));
    expect(new Set(ids).size).toBe(eligible(data).length);
    for (const { id } of excluded) expect(ids).not.toContain(id);
  });
});

describe("criterion 3: edges", () => {
  it("no cafes, or only excluded ones, give an empty list", () => {
    expect(homeCafes(dataset([]))).toEqual([]);
    const cafe = searchCafe({ match_exclude: "generic_name" });
    expect(homeCafes(dataset([cafe]))).toEqual([]);
  });

  it("an excluded cafe stays out whatever is known about it", () => {
    const cafe = searchCafe({
      match_exclude: "not_a_cafe",
      work_friendly: true,
    });
    const good = searchMention(1, { wifi: "good" });
    expect(homeCafes(dataset([cafe], [good]))).toEqual([]);
  });

  it("branches with one name are all listed, by id", () => {
    const cafes = [9, 3, 5].map((id) => searchCafe({ id, name: "STARBUCKS" }));
    expect(homeCafes(dataset(cafes)).map(({ id }) => id)).toEqual([3, 5, 9]);
  });

  it("a mention of a cafe that is not in the data adds nothing", () => {
    const stray = searchMention(77, { wifi: "good" });
    const out = homeCafes(dataset([searchCafe()], [stray]));
    expect(out.map(({ id }) => id)).toEqual([1]);
    expect(out[0]).not.toHaveProperty("wishes");
  });
});

describe("criterion 4: a wish is given only on a yes", () => {
  it.each([
    ["wifi", { wifi: "good" }],
    ["wifi", { wifi: "available" }],
    ["outlets", { outlets: "many" }],
    ["outlets", { outlets: "some" }],
    ["quiet", { noise: "quiet" }],
    ["laptop", { laptop_friendly: "yes" }],
    ["seating", { seating: "ample" }],
  ] as const)("%s from %j", (wish, values) => {
    expect(only({}, [searchMention(1, values)]).wishes).toEqual([wish]);
  });

  it.each([
    ["partly", { wifi: "unreliable", outlets: "few", noise: "moderate" }],
    ["partly", { wifi: "weekdays_only", seating: "limited" }],
    ["no", { wifi: "none", outlets: "none", noise: "loud" }],
    ["no", { laptop_friendly: "no", seating: "very_limited" }],
    ["an unlisted value", { wifi: "GOOD", outlets: "", noise: "silent" }],
    ["a value of the wrong type", { wifi: true, outlets: 3, noise: ["quiet"] }],
    ["nothing", {}],
  ])("%s gives none: %j", (_label, values) => {
    const cafe = only({}, [searchMention(1, values)]);
    expect(cafe).not.toHaveProperty("wishes");
  });

  it.each([
    ["wifi", "good", "none"],
    ["wifi", "good", "unreliable"],
    ["outlets", "many", "few"],
    ["outlets", "some", "none"],
    ["noise", "quiet", "loud"],
    ["noise", "quiet", "moderate"],
  ])("sources that disagree on %s (%s, %s) give none", (key, yes, other) => {
    const one = searchMention(1, { [key]: yes });
    const two = searchMention(1, { [key]: other });
    expect(only({}, [one, two])).not.toHaveProperty("wishes");
    expect(only({}, [two, one])).not.toHaveProperty("wishes");
  });

  it("a mention that needs review gives none", () => {
    const values = { wifi: "good", outlets: "many", noise: "quiet" };
    const cafe = only({}, [searchMention(1, values, true)]);
    expect(cafe).not.toHaveProperty("wishes");
    expect(cafe).not.toHaveProperty("summary");
  });

  it("a mention that needs review does not take a confirmed yes away", () => {
    const yes = searchMention(1, { wifi: "good" });
    const unsure = searchMention(1, { wifi: "none", outlets: "many" }, true);
    expect(only({}, [yes, unsure]).wishes).toEqual(["wifi"]);
  });

  it("one wish that varies does not hide another", () => {
    const one = searchMention(1, { wifi: "good", outlets: "many" });
    const two = searchMention(1, { wifi: "none", outlets: "some" });
    expect(only({}, [one, two]).wishes).toEqual(["outlets"]);
  });

  it("another cafe's mention gives nothing", () => {
    const cafes = [searchCafe({ id: 1 }), searchCafe({ id: 2 })];
    const out = homeCafes(dataset(cafes, [searchMention(2, { wifi: "good" })]));
    expect(out.find(({ id }) => id === 2)!.wishes).toEqual(["wifi"]);
    expect(out.find(({ id }) => id === 1)!).not.toHaveProperty("wishes");
  });

  it("work friendly: true is said, unknown is left out, no is never yes", () => {
    const yes = only({ work_friendly: true });
    expect(yes.workFriendly).toBe(true);
    // verdictsFor reads it as a laptop yes when no mention speaks of laptops.
    expect(yes.wishes).toEqual(["laptop"]);
    expect(only({ work_friendly: null })).not.toHaveProperty("workFriendly");
    const no = only({ work_friendly: false });
    expect(no.workFriendly ?? false).toBe(false);
    expect(no).not.toHaveProperty("wishes");
  });

  it.each(SOURCES)("sweep: exactly the yes verdicts, on %s", (_l, read) => {
    const data = read();
    const out = homeCafes(data);
    const results = ranked(data);
    let given = 0;
    results.forEach(({ cafe, verdicts }, i) => {
      const yes = WISHES.filter((wish) => verdicts[wish].verdict === "yes");
      expect(sorted(out[i]!.wishes), `cafe ${cafe.id}`).toEqual(sorted(yes));
      expect(out[i]!.workFriendly ?? false).toBe(cafe.work_friendly === true);
      given += yes.length;
    });
    expect(given).toBeGreaterThan(0);
  });
});

describe("criterion 5: area and coordinates", () => {
  it("the neighborhood, not the borough", () => {
    expect(only().area).toBe("Williamsburg");
  });

  it("the borough outside every neighborhood or without coordinates", () => {
    const none = { latitude: null, longitude: null };
    expect(only({ ...none, borough: "Queens" }).area).toBe("Queens");
    // North of the city, outside every circle.
    const far = { latitude: 41.2, longitude: -73.9 };
    expect(only({ ...far, borough: "Staten Island" }).area).toBe(
      "Staten Island",
    );
  });

  it.each([null, "", "  "])("no area at all with borough %j", (borough) => {
    const cafe = only({ latitude: null, longitude: null, borough });
    expect(cafe).not.toHaveProperty("area");
  });

  it("a cafe without coordinates is listed, with null for both", () => {
    const cafe = only({ latitude: null, longitude: null });
    expect(cafe).toHaveProperty("latitude", null);
    expect(cafe).toHaveProperty("longitude", null);
  });

  it("sweep: as neighborhoodOf says, over the sampled live places", () => {
    const cafes = SAMPLE_CAFES.map(({ id, borough, latitude, longitude }) =>
      searchCafe({ id, borough, latitude, longitude }),
    );
    const out = new Map(
      homeCafes(dataset(cafes)).map((cafe) => [cafe.id, cafe]),
    );
    expect(out.size).toBe(cafes.length);
    for (const cafe of cafes) {
      const area = neighborhoodOf(cafe)?.name ?? cafe.borough ?? undefined;
      expect(out.get(cafe.id)!.area, `cafe ${cafe.id}`).toBe(area);
    }
  });

  it.each(SOURCES)("sweep: every pin stays in place, on %s", (_l, read) => {
    const data = read();
    const out = new Map(homeCafes(data).map((cafe) => [cafe.id, cafe]));
    for (const { id, latitude, longitude } of eligible(data)) {
      for (const [key, value] of [
        ["latitude", latitude],
        ["longitude", longitude],
      ] as const) {
        if (value === null) expect(out.get(id)![key]).toBeNull();
        else expect(Math.abs(out.get(id)![key]! - value)).toBeLessThan(1.1e-5);
      }
    }
  });
});

describe("the texts of a cafe", () => {
  it("name is the display name; stored name and address are as stored", () => {
    const cafe = only({ name: "HENRY'S LOCAL", address: "2 WEST 116 STREET" });
    expect(cafe.name).toBe("Henry's Local");
    expect(cafe.storedName).toBe("HENRY'S LOCAL");
    expect(cafe.address).toBe("2 WEST 116 STREET");
  });

  it.each([null, "", "  "])("address %j is left out", (address) => {
    expect(only({ address })).not.toHaveProperty("address");
  });

  it("the order is that of the stored name, whatever is shown", () => {
    const cafes = ["zebra", "ÉCLAIR", "DEVOCION", "Eagle"].map((name, i) =>
      searchCafe({ id: i + 1, name }),
    );
    expect(homeCafes(dataset(cafes)).map(({ name }) => name)).toEqual([
      "Devocion",
      "Eagle",
      "Éclair",
      "zebra",
    ]);
  });

  it.each(SOURCES)("sweep: names and summaries, on %s", (_label, read) => {
    const data = read();
    const out = homeCafes(data);
    const glances = cafeGlances(
      data,
      ranked(data).map(({ cafe }) => cafe.id),
      [],
    );
    const stored = new Map(data.cafes.map((cafe) => [cafe.id, cafe]));
    expect(out).toHaveLength(glances.length);
    out.forEach((cafe, i) => {
      const { name } = stored.get(cafe.id)!;
      expect(cafe.storedName).toBe(name);
      expect(cafe.name).toBe(displayName(name));
      if (glances[i]!.summary === null)
        expect(cafe).not.toHaveProperty("summary");
      else expect(cafe.summary).toBe(glances[i]!.summary);
    });
    expect(out.some((cafe) => "summary" in cafe)).toBe(true);
  });
});

describe("criterion 6: nothing else is in the result", () => {
  it.each(SOURCES)("only the listed keys, none empty, on %s", (_l, read) => {
    for (const cafe of homeCafes(read())) {
      const keys = Object.keys(cafe);
      expect(keys).toEqual(expect.arrayContaining(REQUIRED));
      expect(
        keys.filter((key) => ![...REQUIRED, ...OPTIONAL].includes(key)),
      ).toEqual([]);
      for (const key of OPTIONAL.filter((one) => keys.includes(one))) {
        const value = cafe[key as keyof HomeCafe];
        expect([null, undefined, ""], `${key} of ${cafe.id}`).not.toContain(
          value,
        );
        if (Array.isArray(value)) expect(value).not.toEqual([]);
      }
    }
  });

  it("no quote, source, creator, website or photo text gets through", () => {
    const secret = (what: string) => `LEAK-${what}`;
    const mention = searchMention(1, { wifi: "good", vibe: ["cozy"] });
    for (const entry of Object.values(mention.attributes))
      entry.evidence = secret("quote");
    const data: PublicDataset = {
      ...dataset(
        [searchCafe({ website: `https://${secret("site")}.example` })],
        [
          {
            ...mention,
            evidence: secret("evidence"),
            sentiment: secret("mood"),
          },
        ],
      ),
      documents: [
        {
          id: 10,
          source_type: secret("type"),
          source_name: secret("source"),
          url: `https://example.com/${secret("url")}`,
          creator_id: 5,
          title: secret("title"),
          published_at: "2026-01-01T00:00:00+00:00",
          account_handle: secret("handle"),
          account_url: secret("account"),
        },
      ],
      creators: [
        {
          id: 5,
          name: secret("creator"),
          tiktok_handle: secret("tiktok"),
          instagram_handle: null,
          youtube_handle: null,
        },
      ],
    };
    const out = homeCafes(data);
    expect(out[0]!.wishes).toEqual(["wifi"]);
    expect(JSON.stringify(out)).not.toMatch(/leak-/i);
  });

  it("more mentions of the same thing change nothing", () => {
    const say = () => searchMention(1, { wifi: "good" });
    expect(only({}, [say(), say(), say()])).toEqual(only({}, [say()]));
  });

  it("is plain data: JSON gives the same back", () => {
    const out = homeCafes(fixture());
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });
});

describe("criterion 7: 4,500 cafes stay small and quick", () => {
  const COUNT = 4500;
  const STREETS = [
    "BROADWAY",
    "AMSTERDAM AVENUE",
    "Bedford Ave",
    "ROOSEVELT AVENUE",
    "Grand St",
    "WEST 38 STREET",
    "Bruckner Blvd",
    "3 AVENUE",
    "Amboy Rd",
    "MADISON STREET",
  ];
  const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx"];

  /**
   * Repeatable. Live on 2026-12-30: names 14 characters long on average,
   * addresses 16.5, about half the names in capitals, 42 cafes without
   * coordinates. No chains here, so it packs worse than the real list.
   */
  function generated(): PublicDataset {
    let seed = 450;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const pick = <T>(list: readonly T[]) =>
      list[Math.floor(random() * list.length)]!;
    const words = [
      ...new Set(
        [...CAPITALS_SAMPLE.map(({ stored }) => stored), ...ODD_CAPITALS]
          .flatMap((name) => name.split(" "))
          .filter((word) => /^[A-Z']{5,}$/.test(word)),
      ),
    ];
    const cafes = Array.from({ length: COUNT }, (_, i) => {
      const name = `${pick(words)} ${pick(words)}`;
      const placed = i % 107 !== 0;
      return searchCafe({
        id: i + 1,
        name: i % 2 ? name : name.replace(/\B\w+/g, (s) => s.toLowerCase()),
        address: `${1 + Math.floor(random() * 3999)} ${pick(STREETS)}`,
        borough: pick(BOROUGHS),
        latitude: placed ? 40.58 + random() * 0.28 : null,
        longitude: placed ? -74.02 + random() * 0.24 : null,
      });
    });
    const mentions = cafes
      .filter((_, i) => i % 33 === 0)
      .flatMap(({ id }) => [
        searchMention(id, {
          wifi: "good",
          outlets: pick(["many", "few"]),
          noise: pick(["quiet", "loud"]),
          laptop_friendly: "yes",
          seating: "ample",
          vibe: ["cozy", "bright"],
        }),
        searchMention(id, { wifi: "available", food: "pastries" }),
      ]);
    return dataset(cafes, mentions);
  }

  it("the generated cafes are as long as the real ones, 3% with facts", () => {
    const { cafes, mentions } = generated();
    const mean = (texts: string[]) => texts.join("").length / texts.length;
    expect(mean(cafes.map(({ name }) => name))).toBeGreaterThanOrEqual(13.9);
    expect(mean(cafes.map(({ address }) => address!))).toBeGreaterThan(15);
    const share = new Set(mentions.map((one) => one.cafe_id)).size / COUNT;
    expect(share).toBeGreaterThanOrEqual(0.03);
    expect(share).toBeLessThan(0.035);
  });

  it("at most 1.2 MB of JSON and 300 KB gzipped", () => {
    const out = homeCafes(generated());
    expect(out).toHaveLength(COUNT);
    const json = Buffer.from(JSON.stringify(out), "utf8");
    expect(json.length).toBeLessThanOrEqual(1_200_000);
    expect(gzipSync(json).length).toBeLessThanOrEqual(300_000);
  });

  it("built in under a second", () => {
    const data = generated();
    // The best of three: other test files share the processor.
    const times = [1, 2, 3].map(() => {
      const start = performance.now();
      expect(homeCafes(data)).toHaveLength(COUNT);
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(1000);
  });
});

describe("criterion 8: pure and client safe", () => {
  it.each(SOURCES)("frozen input, same result twice, on %s", (_l, read) => {
    const data = deepFreeze(read());
    const before = JSON.stringify(data);
    const first = homeCafes(data);
    const copy = structuredClone(first);
    // Changing what was handed out must not change the next answer.
    for (const cafe of first) cafe.wishes?.splice(0);
    first.length = 0;
    expect(homeCafes(data)).toEqual(copy);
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
      if (/public\/data$/.test(from!)) expect(names).toMatch(/\btype\b/);
    }
    expect(code).not.toMatch(/^\s*import\s*["']/m);
    expect(code).not.toMatch(/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/);
    expect(code).not.toMatch(/\bprocess\.|\bDate\b|Math\.random/);
  });
});
