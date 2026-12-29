// @vitest-environment jsdom
//
// Task 335, criteria 2 to 8: the results beside a map from `lg`, and one tap
// away below it. Criterion 1 is in src/lib/search/parse.test.ts, the documents
// in home-docs.test.ts, and that a phone's list asks for no MapLibre script in
// home-map-loading.test.tsx.
//
// The page is the real one with the real `SearchMap` (its props are noted on
// the way in) and a fake MapLibre. jsdom has no layout: what is hidden at a
// width is read from the compiled classes (helpers/shown.ts). Side by side,
// sticky, heights, scrolling, tiles, Back and no scripts need a real browser.
//
// Left open, because the spec does not decide it: whether cafes without
// coordinates are left out by the page or by the map, the order of address and
// area in the place line, whether the neighborhood searched for wins where two
// overlap, and whether "Show more" is seen in the phone's map view.
//
// Real data: the fixture, the live sample of helpers/search-cafes.ts and the
// rows of helpers/search-map-rows.ts. Writes: none (the page only reads).
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchMapCafe } from "@/components/search/search-map";
import type { Dataset } from "@/lib/data/types";
import { parseSearch } from "@/lib/search/parse";
import { neighborhoodOf } from "@/lib/search/places";
import { fake } from "./helpers/fake-maplibre";
import { arrivedAt, resetNavigation, visits } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  chipLinks,
  EXAMPLE,
  follow,
  homeElement,
  homeParams,
  listLink,
  mapLink,
  openHome,
  resultIds,
  resultItems,
  searchInput,
  showMoreLink,
  STARTER_IDS,
  textOf,
  type SearchParams,
} from "./helpers/home-page";
import {
  creatorRow,
  deepFreeze,
  documentRow,
  loadFixture,
} from "./helpers/rows";
import { dataset, liveSample, searchCafe } from "./helpers/search-cafes";
import { unknownClasses } from "./helpers/search-items";
import {
  idsOn,
  installMatchMedia,
  liveMaps,
  promisedHeight,
  readyMap,
  settle,
  tapPin,
} from "./helpers/search-map";
import { mapRows } from "./helpers/search-map-rows";
import { isShownAt } from "./helpers/shown";

const state = vi.hoisted(() => ({
  data: null as unknown,
  /** The props of the map at its last render. */
  map: null as Record<string, unknown> | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => Promise.resolve(state.data),
}));
vi.mock("@/components/search/search-map", async (importOriginal) => {
  const { SearchMap } =
    await importOriginal<typeof import("@/components/search/search-map")>();
  return {
    SearchMap: (props: Parameters<typeof SearchMap>[0]) => {
      state.map = props as unknown as Record<string, unknown>;
      return <SearchMap {...props} />;
    },
  };
});
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));
vi.mock(
  "next/link",
  async () => (await import("./helpers/home-navigation")).fakeLink,
);

const PHONE = 390;
const DESKTOP = 1440;
const EXAMPLE_IDS = [611, 2562, 1172, 287, 1234, 2210];

const SEARCHES = [
  "",
  EXAMPLE,
  "wifi",
  "outlets and wifi in Brooklyn",
  "quiet work spot in Queens near me open now",
  "wifi Staten Island",
  "devocion",
  "Café",
  "zzyzx",
  "no wifi in Williamsburg",
  "Williamsburg or SoHo",
];

function serve(data: Dataset): Dataset {
  state.data = deepFreeze(data);
  return data;
}

/** Opens the page and forgets the map of the page before. */
async function open(params: SearchParams | string): Promise<HTMLElement> {
  cleanup();
  state.map = null;
  return openHome(params);
}

/** The cafes given to the map. */
function given(): SearchMapCafe[] {
  if (state.map === null) throw new Error("The page has no SearchMap");
  return state.map.cafes as SearchMapCafe[];
}

const sorted = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);
const hasPoint = (cafe: {
  latitude: number | null;
  longitude: number | null;
}) => cafe.latitude !== null && cafe.longitude !== null;

/** The given ids that can have a pin. */
const pinIds = () =>
  sorted(
    given()
      .filter(hasPoint)
      .map(({ id }) => id),
  );

/** The ids of `listed` that have coordinates in `data`. */
function mappable(data: Dataset, listed: readonly number[]): number[] {
  const known = new Set(data.cafes.filter(hasPoint).map(({ id }) => id));
  return sorted(listed.filter((id) => known.has(id)));
}

const mapArea = (root: HTMLElement): HTMLElement | null =>
  within(root).queryByRole("group", { name: "Map of the cafes" });

/** The links to the home page, as [text, query]. */
const homeLinks = (root: HTMLElement) =>
  [...root.querySelectorAll("a")]
    .filter((link) => /^\/(?:\?|$)/.test(link.getAttribute("href") ?? ""))
    .map((link) => ({ name: textOf(link), query: homeParams(link) }));

beforeEach(() => {
  serve(loadFixture());
  state.map = null;
  fake.reset();
  resetNavigation();
  installMatchMedia(PHONE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("criterion 2: the address keeps the view", () => {
  it("the example in the map view: chips and form keep it, List leaves it", async () => {
    const root = await open({ q: EXAMPLE, view: "map" });
    expect(chipLinks(root)).toHaveLength(3);
    for (const chip of chipLinks(root)) {
      expect(homeParams(chip).view, textOf(chip)).toBe("map");
    }
    const form = searchInput(root).form!;
    expect([...new FormData(form)].sort()).toEqual([
      ["q", EXAMPLE],
      ["view", "map"],
    ]);
    const field = form.querySelector<HTMLInputElement>('input[name="view"]')!;
    expect(field.type).toBe("hidden");
    expect(homeParams(listLink(root)!)).toEqual({ q: EXAMPLE });
  });

  it("page 2: Show more, Map and List go to the right page", async () => {
    const list = await open({ q: "wifi", page: "2" });
    expect(homeParams(mapLink(list)!)).toEqual({
      q: "wifi",
      page: "2",
      view: "map",
    });
    const map = await open({ q: "wifi", page: "2", view: "map" });
    expect(homeParams(listLink(map)!)).toEqual({ q: "wifi", page: "2" });
    expect(homeParams(showMoreLink(map)!)).toEqual({
      q: "wifi",
      page: "3",
      view: "map",
    });
  });

  it.each(SEARCHES)(
    "%j: in the map view every link to a search but List keeps it",
    async (q) => {
      const root = await open({ q, view: "map" });
      const links = homeLinks(root);
      expect(links.length).toBeGreaterThan(0);
      expect(
        links.filter(
          ({ name, query }) => name !== "List" && query.view !== "map",
        ),
      ).toEqual([]);
      const form = new FormData(searchInput(root).form!);
      expect(form.getAll("view")).toEqual(["map"]);
    },
  );

  it.each(SEARCHES)(
    "%j: in the list only Map has a view, and the form has none",
    async (q) => {
      const root = await open(q);
      expect(
        homeLinks(root)
          .filter(({ query }) => "view" in query)
          .map(({ name }) => name),
      ).toEqual(resultIds(root).length > 0 ? ["Map"] : []);
      expect([...new FormData(searchInput(root).form!).keys()]).toEqual(["q"]);
    },
  );

  it.each(["MAP", "list", "grid", "", ["list", "map"]])(
    "view=%j is the list",
    async (view) => {
      const root = await open({ q: "wifi", view });
      expect(mapLink(root)).not.toBeNull();
      expect(state.map).toMatchObject({ openOnPhone: false });
      expect(homeParams(showMoreLink(root)!)).toEqual({ q: "wifi", page: "2" });
    },
  );

  it.each([
    ["past the last page", { q: "wifi", page: "999" }],
    ["a page that is none", { q: "wifi", page: "abc" }],
    ["signs", { q: "wifi & outlets + 100% #1 café?view=list" }],
    ["markup", { q: '"><img src=x onerror=alert(1)> wifi' }],
    ["more than is read", { q: "wifi ".repeat(100) }],
    ["no search, page 3", { q: "", page: "3" }],
  ])("%s: Map and List lead to the same cafes and back", async (_l, params) => {
    const before = await open(params);
    const ids = resultIds(before);
    // A search cut at the limit can end in a space, which is not read again.
    const typed = searchInput(before).value.trim();
    const map = await follow(mapLink(before)!);
    expect(pinIds()).toEqual(mappable(loadFixture(), ids));
    expect(resultIds(map)).toEqual(ids);
    expect(searchInput(map).value.trim()).toBe(typed);
    const back = await follow(listLink(map)!);
    expect(resultIds(back)).toEqual(ids);
    expect(searchInput(back).value.trim()).toBe(typed);
    expect(mapLink(back)).not.toBeNull();
  });
});

describe("criterion 3: the pins are the cafes listed", () => {
  it.each([
    ["the example", { q: EXAMPLE }, 6],
    ["wifi", { q: "wifi" }, 20],
    ["wifi, page 2", { q: "wifi", page: "2" }, 40],
    ["wifi, page 3", { q: "wifi", page: "3" }, 43],
    ["no search", {}, STARTER_IDS.length],
  ])("%s, drawn on a phone and on a desktop", async (_l, params, count) => {
    const data = loadFixture();
    for (const [px, view] of [
      [PHONE, "map"],
      [DESKTOP, "map"],
      [DESKTOP, undefined],
    ] as const) {
      installMatchMedia(px);
      const root = await open({ ...params, view });
      const listed = resultIds(root);
      expect(listed).toHaveLength(count);
      const map = await readyMap();
      expect(idsOn(map), `${px}px`).toEqual(mappable(data, listed));
    }
  });

  it("the example's six by id", async () => {
    await open({ q: EXAMPLE, view: "map" });
    expect(idsOn(await readyMap())).toEqual(sorted(EXAMPLE_IDS));
  });

  it("no listed cafe has coordinates: no map, no crash, and a way back", async () => {
    const nowhere = { latitude: null, longitude: null };
    serve(
      asOwnerDataset(
        dataset([1, 2].map((id) => searchCafe({ id, ...nowhere }))),
      ),
    );
    const root = await open({ q: "wifi", view: "map" });
    await settle();
    expect(liveMaps()).toHaveLength(0);
    expect(resultIds(await follow(listLink(root)!))).toHaveLength(2);
  });
});

const squeeze = (text: string | null) =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** True for the address and `area` with only punctuation between them. */
function isPlaceLine(place: string, address: string | null, area: string) {
  let rest = squeeze(place);
  for (const part of [squeeze(address), area]) {
    if (!rest.includes(part)) return false;
    rest = rest.replace(part, () => "");
  }
  return /^[\s,·|–—-]*$/.test(rest) && (rest === "" || squeeze(address) !== "");
}

describe.each([
  ["the fixture", loadFixture],
  ["the live sample", () => asOwnerDataset(liveSample())],
  ["the rows with odd places", () => asOwnerDataset(mapRows())],
])("criteria 3 and 4, sweep over %s", (_name, load) => {
  it.each(SEARCHES)("%j: each listed cafe, its own facts only", async (q) => {
    const data = serve(load());
    const rows = new Map(data.cafes.map((cafe) => [cafe.id, cafe]));
    const asked = parseSearch(q).places.filter(
      (place) => place.kind === "neighborhood",
    );
    for (const page of ["1", "2", "999"]) {
      const listed = resultIds(await open({ q, page }));
      if (listed.length === 0) {
        expect(state.map).toBeNull();
        continue;
      }
      const cafes = given();
      expect(pinIds(), `page ${page}`).toEqual(mappable(data, listed));
      expect(cafes.filter(({ id }) => !listed.includes(id))).toEqual([]);
      expect(new Set(cafes.map(({ id }) => id)).size).toBe(cafes.length);
      for (const cafe of cafes) {
        const row = rows.get(cafe.id)!;
        const { place, href, ...facts } = cafe;
        expect(facts).toStrictEqual({
          id: row.id,
          name: row.name,
          latitude: row.latitude,
          longitude: row.longitude,
          workFriendly: row.work_friendly === true,
        });
        expect(new URL(href, "http://home.test").pathname).toBe(
          `/cafes/${row.id}`,
        );
        const areas = [neighborhoodOf(row), neighborhoodOf(row, asked)].map(
          (area) => area?.name ?? row.borough ?? "",
        );
        expect(
          areas.some((area) => isPlaceLine(place, row.address, area)),
          `${row.id}: "${place}" for ${row.address} in ${areas.join(" or ")}`,
        ).toBe(true);
      }
    }
  });
});

describe("criterion 4: what is sent to the map", () => {
  /** Everything sent to the map for each search, as the browser gets it. */
  async function everythingSent(): Promise<string> {
    const sent: string[] = [];
    for (const q of SEARCHES) {
      for (const page of ["1", "999"]) {
        await open({ q, page });
        if (state.map === null) continue;
        const { cafes, ...others } = state.map;
        // Plain data: a function or a Date does not survive the way.
        expect(JSON.parse(JSON.stringify(cafes))).toStrictEqual(cafes);
        for (const [name, value] of Object.entries(others)) {
          expect(Object(value), `${name} is a plain value`).not.toBe(value);
        }
        sent.push(JSON.stringify(state.map));
      }
    }
    expect(sent.length).toBeGreaterThan(0);
    return sent.join("\n");
  }

  it("sweep: no quote, source, creator or document of the fixture", async () => {
    const data = serve(loadFixture());
    const own = data.cafes.flatMap(({ name, address }) => [name, address]);
    const secrets = [
      ...data.mentions.flatMap(({ attributes, evidence, raw_name }) => [
        ...Object.values(attributes).map((entry) => entry.evidence),
        evidence,
        raw_name,
      ]),
      ...data.creators.flatMap((creator) => [
        creator.name,
        creator.tiktok_handle,
        creator.instagram_handle,
        creator.youtube_handle,
      ]),
      ...data.documents.flatMap((document) => [
        document.title,
        document.source_name,
        document.account_handle,
        document.url,
      ]),
    ].filter(
      (text): text is string =>
        typeof text === "string" &&
        text.trim() !== "" &&
        // Some quotes are only the name of the cafe.
        !own.some((mine) => mine?.toLowerCase().includes(text.toLowerCase())),
    );
    expect(new Set(secrets).size).toBeGreaterThan(100);
    const sent = await everythingSent();
    const leaked = [...new Set(secrets)].filter((secret) => {
      const literal = JSON.stringify(secret)
        .slice(1, -1)
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?<!\\w)${literal}(?!\\w)`).test(sent);
    });
    expect(leaked).toEqual([]);
  });

  it("no private column", async () => {
    const base = asOwnerDataset(liveSample());
    serve({
      ...base,
      cafes: base.cafes.map((cafe) => ({
        ...cafe,
        chain: `SECRET chain ${cafe.id}`,
        source: "SECRET cafe source",
        website: "https://SECRET.test/",
        match_exclude_reason: "SECRET reason",
      })),
      mentions: base.mentions.map((mention) => ({
        ...mention,
        raw_name: "SECRET raw name",
        evidence: "SECRET quote",
        sentiment: "SECRET sentiment",
      })),
      documents: [documentRow({ title: "SECRET title" })],
      creators: [creatorRow({ name: "SECRET person" })],
    });
    expect((await everythingSent()).match(/SECRET[^"]*/g) ?? []).toEqual([]);
  });
});

describe("criteria 5 and 6: what is seen at which width", () => {
  it.each([PHONE, 768, 1023])("%ipx: the list and one Map link", async (px) => {
    const root = await open(EXAMPLE);
    const link = mapLink(root)!;
    expect(link).not.toBeNull();
    expect(await isShownAt(link, px)).toBe(true);
    expect(await isShownAt(root.querySelector("ol")!, px)).toBe(true);
    expect(promisedHeight(link)).toBeGreaterThanOrEqual(44);
    expect(
      link.compareDocumentPosition(root.querySelector("ol")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      "above the results",
    ).toBeTruthy();
  });

  it.each([PHONE, 768, 1023])(
    "%ipx in the map view: the map in the list's place, and List",
    async (px) => {
      installMatchMedia(px);
      const root = await open({ q: EXAMPLE, view: "map" });
      await readyMap();
      const link = listLink(root)!;
      expect(link).not.toBeNull();
      expect(await isShownAt(link, px)).toBe(true);
      expect(promisedHeight(link)).toBeGreaterThanOrEqual(44);
      expect(await isShownAt(mapArea(root)!, px)).toBe(true);
      expect(await isShownAt(root.querySelector("ol")!, px)).toBe(false);
    },
  );

  it.each([1024, DESKTOP])(
    "%ipx: list and map in both views, and no Map or List link",
    async (px) => {
      const listed: number[][] = [];
      for (const view of [undefined, "map"]) {
        installMatchMedia(px);
        const root = await open({ q: EXAMPLE, view });
        await readyMap();
        listed.push(resultIds(root));
        expect(await isShownAt(root.querySelector("ol")!, px)).toBe(true);
        expect(await isShownAt(mapArea(root)!, px)).toBe(true);
        for (const link of [mapLink(root), listLink(root)]) {
          if (link) expect(await isShownAt(link, px), textOf(link)).toBe(false);
        }
      }
      expect(listed).toEqual([EXAMPLE_IDS, EXAMPLE_IDS]);
    },
  );

  it("a phone's list says nothing about cafes missing from a map", async () => {
    const root = await open({ q: "wifi", page: "3" });
    const lines = [...root.querySelectorAll("p")].filter((line) =>
      /on the map/.test(textOf(line)),
    );
    for (const line of lines) {
      expect(await isShownAt(line, PHONE), textOf(line)).toBe(false);
    }
    // The cafe without coordinates is among them.
    expect(mappable(loadFixture(), resultIds(root)).length).toBeLessThan(43);
    expect(state.map).toMatchObject({ openOnPhone: false });
  });

  it("the map view follows DESIGN.md: one primary button, focus rings, tokens", async () => {
    const root = await open({ q: EXAMPLE, view: "map" });
    await readyMap();
    expect([...root.querySelectorAll(".bg-primary")].map(textOf)).toEqual([
      "Search",
    ]);
    for (const link of [listLink(root)!, mapLink(await open(EXAMPLE))!]) {
      expect([...link.classList]).toEqual(
        expect.arrayContaining([
          "focus-visible:ring-2",
          "focus-visible:ring-ring",
        ]),
      );
    }
    expect(await unknownClasses(root)).toEqual([]);
  });
});

describe("criteria 6 and 7: a visit on a phone", () => {
  it("Map, a pin, its cafe; and List, with a step in the history each", async () => {
    const at = (href: string) =>
      homeElement(
        Object.fromEntries(new URL(href, "http://home.test").searchParams),
      );
    const start = `/?q=${encodeURIComponent(EXAMPLE)}`;
    resetNavigation(start);
    const view = render(await at(start));
    const root = view.container;

    /** Presses a link and lets the new page come in. */
    async function go(link: HTMLElement): Promise<string> {
      fireEvent.click(link);
      const { href, history } = visits.at(-1)!;
      expect(history, "Back undoes it").toBe("push");
      const next = await at(href);
      await act(async () => {
        arrivedAt(href);
        view.rerender(next);
      });
      return href;
    }

    await settle();
    expect(liveMaps(), "no map in the list").toHaveLength(0);

    await go(mapLink(root)!);
    const map = await readyMap();
    expect(idsOn(map)).toEqual(sorted(EXAMPLE_IDS));

    await tapPin(map, 611);
    const { name, place } = given().find(({ id }) => id === 611)!;
    const preview = [
      ...root.querySelectorAll<HTMLElement>('a[href^="/cafes/611"]'),
    ].filter((link) => link.closest("ol") === null);
    expect(preview.map(textOf)).toEqual([name]);
    expect(await isShownAt(preview[0]!, PHONE)).toBe(true);
    expect(place).not.toBe("");
    expect(textOf(root)).toContain(squeeze(place));

    const href = await go(listLink(root)!);
    expect(homeParams(mapLink(root)!).q).toBe(EXAMPLE);
    expect(href).not.toContain("view");
    await settle();
    expect(liveMaps(), "the map is gone again").toHaveLength(0);
    expect(resultItems(root)).toHaveLength(6);
  });
});

describe("criterion 8: a search with no cafe", () => {
  it.each([PHONE, DESKTOP])("cafe in Astoria at %ipx", async (px) => {
    for (const view of [undefined, "map"]) {
      installMatchMedia(px);
      const root = await open({ q: "cafe in Astoria", view });
      await settle();
      expect(resultIds(root)).toEqual([]);
      expect(textOf(root)).toContain("We have no cafes to show for this yet.");
      expect(state.map, "no SearchMap").toBeNull();
      expect(mapArea(root)).toBeNull();
      expect(liveMaps()).toHaveLength(0);
      expect(mapLink(root)).toBeNull();
    }
  });

  it("the same with no data at all and no search", async () => {
    serve(asOwnerDataset(dataset([])));
    for (const view of [undefined, "map"]) {
      const root = await open({ view });
      expect(state.map).toBeNull();
      expect(mapLink(root)).toBeNull();
    }
  });
});
