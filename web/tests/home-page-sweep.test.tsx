// @vitest-environment jsdom
//
// Task 284: the home page over real rows, criteria 2, 4 and 8 as properties.
//
// Real data (read-only selects, 2026-12-28): the live sample in
// helpers/search-cafes.ts, the odd `cafes` rows in helpers/search-items.ts and
// the committed fixture with its real quotes, sources and creators.
//
// Amended by task 332: `page=N` lists the first N x 20 results.
// Amended by task 334: with no search the page lists the good places to start,
// on every page the same.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { toPublicDataset } from "@/lib/public/data";
import { NEIGHBORHOODS } from "@/lib/search/places";
import { searchCafes, type SearchResult } from "@/lib/search/search";
import {
  asOwnerDataset,
  chipLabels,
  chipLinks,
  EXAMPLE,
  follow,
  homeParams,
  notConfirmedLines,
  openHome,
  resultItems,
  resultsHeading,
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
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => Promise.resolve(state.data),
}));
// The page may hold a client component that asks for the router (task 332).
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));

const SEARCHES = [
  "",
  EXAMPLE,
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

const fixture = (): Dataset => loadFixture();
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

/** Every match of a search, and what each of its pages lists. */
function allMatches(data: Dataset, q: string) {
  const rows = toPublicDataset(data);
  const first = searchCafes(rows, q, 1);
  const pages: SearchResult[][] = [];
  for (let page = 1; page <= first.pageCount; page += 1) {
    pages.push(searchCafes(rows, q, page).results);
  }
  return { ...first, pages, all: pages.at(-1)! };
}

describe.each([
  ["the fixture", fixture],
  ["the live sample", live],
])("sweep over %s", (_name, load) => {
  it.each(SEARCHES.filter((q) => q !== ""))(
    "%j: every page shows what the search gives",
    async (q) => {
      const data = serve(load());
      const { parsed, total, pages, all } = allMatches(data, q);
      const missing = parsed.wishes.filter(
        (wish) => !all.some(({ verdicts }) => verdicts[wish].verdict === "yes"),
      );
      for (const [index, results] of pages.entries()) {
        const root = await openHome({ q, page: String(index + 1) });
        const about = `page ${index + 1}`;
        expect(
          resultItems(root).map(({ id, kind }) => [id, kind]),
          about,
        ).toEqual(
          results.map(({ cafe, tier }) => [
            cafe.id,
            tier === 1 ? "card" : "row",
          ]),
        );
        if (parsed.wishes.length > 0 && total > 0) {
          expect(resultsHeading(root), about).toMatch(
            new RegExp(`^${total} cafes?\\b`),
          );
          expect(notConfirmedLines(root).length > 0, about).toBe(
            missing.length > 0,
          );
        }
      }
    },
  );

  it("no search: at most 12 cards, each with something good to say", async () => {
    const data = serve(load());
    const given = new Map(
      allMatches(data, "").all.map((result) => [result.cafe.id, result]),
    );
    const items = resultItems(await openHome());
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(12);
    const wrong = items.filter(({ id, kind }) => {
      const result = given.get(id);
      return (
        kind !== "card" ||
        result?.tier !== 1 ||
        !Object.values(result.verdicts).some(({ verdict }) => verdict === "yes")
      );
    });
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it.each(SEARCHES)("%j: chips can be removed one by one", async (q) => {
    serve(load());
    let root = await openHome(q);
    for (let left = chipLinks(root).length; left > 0; left -= 1) {
      const [chip] = chipLinks(root);
      const label = textOf(chip!);
      const { page } = homeParams(chip!);
      expect(page).toBeUndefined();
      root = await follow(chip!);
      expect(chipLabels(root)).not.toContain(label);
      // Removing a place can let name words match again, never add a filter
      // that was not typed.
      expect(chipLinks(root).length).toBeLessThanOrEqual(left);
      if (chipLinks(root).length === 0) return;
    }
  });
});

describe("a place on its own", () => {
  it("sweep: each neighborhood shows its cafes, or that there are none", async () => {
    const data = serve(fixture());
    const wrong: string[] = [];
    let empty = 0;
    for (const { name } of NEIGHBORHOODS) {
      const { total } = allMatches(data, name);
      const root = await openHome(name);
      if (total === 0) {
        empty += 1;
        const home = root.querySelectorAll('a[href="/"]:not([aria-label])');
        if (home.length === 0 || resultItems(root).length > 0) wrong.push(name);
      } else {
        const heading = `${total} ${total === 1 ? "cafe" : "cafes"} in ${name}`;
        if (resultsHeading(root) !== heading) wrong.push(name);
      }
    }
    expect(empty).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});

describe("odd real names", () => {
  it("each is shown whole, once, and as text", async () => {
    serve(asOwnerDataset(dataset([...ODD_CAFES])));
    const root = await openHome("wifi");
    const links = resultItems(root).map(({ element }) =>
      element.querySelector("a")!,
    );
    expect(links.map((link) => link.textContent).sort()).toEqual(
      ODD_CAFES.map(({ name }) => name).sort(),
    );
    expect(textOf(root)).not.toMatch(/\bnull\b|undefined|NaN/);
  });
});

describe("criterion 8: nothing but the verdicts", () => {
  /** Every address of the sweep: each search, each page. */
  async function everyPage(data: Dataset): Promise<string> {
    const seen: string[] = [];
    for (const q of SEARCHES) {
      const { pageCount } = allMatches(data, q);
      for (let page = 1; page <= pageCount; page += 1) {
        const root = await openHome({ q, page: String(page) });
        expect(textOf(root)).not.toMatch(/not set/i);
        seen.push(everythingIn(root));
      }
    }
    return seen.join("\n");
  }

  it("sweep: no quote, source or creator of the fixture is in any page", async () => {
    const data = serve(fixture());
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
    const shown = await everyPage(data);
    const leaked = secrets.filter((secret) => {
      const literal = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // As whole words: a creator is called "Ana".
      return new RegExp(`(?<!\\w)${literal}(?!\\w)`).test(shown);
    });
    expect(leaked).toEqual([]);
  });

  it("no private column is in any page", async () => {
    const base = live();
    const data = serve({
      ...base,
      cafes: base.cafes.map((cafe) => ({
        ...cafe,
        // Not one chain: "/" lists a chain once.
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
    expect((await everyPage(data)).match(/SECRET.*/gi) ?? []).toEqual([]);
  });
});
