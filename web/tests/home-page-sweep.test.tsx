// @vitest-environment jsdom
//
// Task 452: the home page over real rows, criteria 3 to 5 as properties: every
// row of every search says the cafe's name, area, summary and confirmed facts,
// and nothing else; nothing private reaches the browser.
//
// Real data (read-only selects): the live sample in helpers/search-cafes.ts
// (2026-12-28), the odd `cafes` rows in helpers/search-items.ts, the cafes
// around the opening in helpers/home-area.ts (2026-12-30), and the committed
// fixture with its real quotes, sources and creators.
//
// Replaces task 284's sweeps of the old cards, chips and pages. Writes: none.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import type { HomeCafe } from "@/lib/home/home-cafes";
import { toPublicDataset } from "@/lib/public/data";
import { NEIGHBORHOODS } from "@/lib/search/places";
import { AREA, FAR, UNMAPPED } from "./helpers/home-area";
import {
  aroundRows,
  asOwnerDataset,
  EXAMPLE,
  expectedMatches,
  expectedRow,
  headerNumbers,
  homeCafesById,
  homeElement,
  homeViewOf,
  listSheet,
  openHome,
  readRow,
  rowIds,
  rowLinks,
  textOf,
} from "./helpers/home-page";
import {
  creatorRow,
  deepFreeze,
  documentRow,
  loadFixture,
} from "./helpers/rows";
import { dataset, liveSample } from "./helpers/search-cafes";
import { everythingIn, ODD_CAFES } from "./helpers/search-items";

const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => Promise.resolve(state.data),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));

const SEARCHES = [
  "",
  EXAMPLE,
  "quiet cafe with outlets in Williamsburg",
  "quiet",
  "outlets and wifi in Brooklyn",
  "laptop friendly with seating in the East Village",
  "quiet work spot in Queens near me open now",
  "wifi Staten Island",
  "devocion",
  "Café Angelique",
  "Joe & The Juice",
  "101 Cafe",
  "starbucks no wifi in Williamsburg",
  "Williamsburg or SoHo",
];

const around = (): Dataset =>
  asOwnerDataset(dataset([...AREA, ...FAR, ...UNMAPPED]));
const live = (): Dataset => asOwnerDataset(liveSample());

function serve(data: Dataset): Dataset {
  state.data = deepFreeze(data);
  return data;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** What is wrong with the rows; [] when each is as its cafe asks. */
function wrongRows(
  root: HTMLElement,
  cafes: ReadonlyMap<number, HomeCafe>,
): string[] {
  return rowLinks(root).flatMap((link, i) => {
    const id = rowIds(root)[i]!;
    const cafe = cafes.get(id);
    const said = JSON.stringify(readRow(link));
    if (cafe === undefined) return [`${id}: not an eligible cafe`];
    const wanted = JSON.stringify(expectedRow(cafe));
    return said === wanted ? [] : [`${id}: ${said}, not ${wanted}`];
  });
}

describe.each([
  ["the fixture", loadFixture],
  ["the live sample", live],
  ["the opening area", around],
])("sweep over %s", (_name, load) => {
  it.each(SEARCHES)("%j: each row says its cafe and no more", async (q) => {
    const data = toPublicDataset(serve(load()));
    const root = await openHome(q);
    expect(wrongRows(root, homeCafesById(data))).toEqual([]);
    const ids = rowIds(root);
    expect(new Set(ids).size).toBe(ids.length);
    if (q !== "") {
      const all = expectedMatches(data, q);
      expect(ids).toEqual(all.slice(0, ids.length));
      expect(ids.length).toBeGreaterThanOrEqual(Math.min(20, all.length));
      if (all.length > 0) expect(headerNumbers(root)).toContain(all.length);
    }
    expect(textOf(root)).not.toMatch(/no info|\bnull\b|undefined|NaN/i);
    // Around the rows either: how often a cafe is mentioned, or by whom.
    expect(aroundRows(root)).not.toMatch(/mention|source|review/i);
  });
});

describe("a place on its own", () => {
  it("sweep: each neighborhood lists its cafes, or says there are none", async () => {
    const data = toPublicDataset(serve(loadFixture()));
    const wrong: string[] = [];
    let empty = 0;
    for (const { name } of NEIGHBORHOODS) {
      const all = expectedMatches(data, name);
      const root = await openHome(name);
      if (rowIds(root).join() !== all.join()) wrong.push(name);
      if (all.length > 0) continue;
      empty += 1;
      if (listSheet(root).querySelector('a[href="/"]') === null) {
        wrong.push(`${name}: no way on`);
      }
    }
    expect(empty).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  }, 30_000);
});

describe("odd real names", () => {
  it("each is a whole row, once, and text", async () => {
    const data = toPublicDataset(
      serve(asOwnerDataset(dataset([...ODD_CAFES]))),
    );
    // Task 455: "wifi" would leave out what is not confirmed.
    const root = await openHome("cafe");
    expect([...rowIds(root)].sort()).toEqual(
      ODD_CAFES.map(({ id }) => id).sort(),
    );
    expect(wrongRows(root, homeCafesById(data))).toEqual([]);
  });
});

describe("nothing private is sent", () => {
  /** What each search draws, and what its client part is given. */
  async function everythingSent(): Promise<string> {
    const sent: string[] = [];
    for (const q of SEARCHES) {
      const { props } = await homeViewOf(await homeElement({ q }));
      sent.push(JSON.stringify(props), everythingIn(await openHome(q)));
    }
    return sent.join("\n");
  }

  it("sweep: no quote, source or creator of the fixture", async () => {
    const data = serve(loadFixture());
    const quotes = data.mentions.flatMap(({ attributes, evidence }) => [
      ...Object.values(attributes).map((entry) => entry.evidence),
      evidence,
    ]);
    const people = data.creators.flatMap((creator) => [
      creator.name,
      creator.tiktok_handle,
      creator.instagram_handle,
      creator.youtube_handle,
    ]);
    const sources = data.documents.flatMap((document) => [
      document.source_name,
      document.account_handle,
      document.url,
    ]);
    const secrets = [
      ...new Set(
        [...quotes, ...people, ...sources].filter(
          (text): text is string =>
            text !== null &&
            text.trim() !== "" &&
            // Some quotes are only the name of the cafe.
            !data.cafes.some(({ name }) => name.includes(text)),
        ),
      ),
    ];
    expect(secrets.length).toBeGreaterThan(100);
    const sent = await everythingSent();
    const leaked = secrets.filter((secret) => {
      const written = JSON.stringify(secret).slice(1, -1);
      return [secret, written].some((each) => {
        const literal = each.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // As whole words: a creator is called "Ana".
        return new RegExp(`(?<!\\w)${literal}(?!\\w)`).test(sent);
      });
    });
    expect(leaked).toEqual([]);
  });

  it("no private column", async () => {
    const base = live();
    serve({
      ...base,
      cafes: base.cafes.map((cafe) => ({
        ...cafe,
        chain: `SECRET chain ${cafe.id}`,
        source: "SECRET cafe source",
        match_exclude_reason: "SECRET reason",
      })),
      mentions: base.mentions.map((mention) => ({
        ...mention,
        raw_name: "SECRET raw name",
        evidence: "SECRET mention quote",
        sentiment: "SECRET sentiment",
        attributes: Object.fromEntries(
          Object.entries({
            ...mention.attributes,
            vibe: { value: "SECRET value", evidence: null, locator: null },
          }).map(([key, entry]) => [
            key,
            { ...entry, evidence: "SECRET quote" },
          ]),
        ),
      })),
      documents: [
        documentRow({
          title: "SECRET title",
          source_name: "SECRET source",
          url: "https://SECRET.test/",
        }),
      ],
      creators: [
        creatorRow({ name: "SECRET person", tiktok_handle: "SECRET handle" }),
      ],
    });
    expect((await everythingSent()).match(/SECRET.{0,40}/gi) ?? []).toEqual([]);
  });

  it("an excluded cafe is not sent either", async () => {
    serve(loadFixture());
    const { props } = await homeViewOf(await homeElement({}));
    const sent = JSON.stringify(props);
    expect(sent).toContain("787 Coffee");
    expect(sent).not.toMatch(/AIME LEON DORE|Aime Leon Dore/);
  });
});
