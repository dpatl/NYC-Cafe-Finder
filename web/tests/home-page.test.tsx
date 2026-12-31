// @vitest-environment jsdom
//
// Task 452, criteria 1 to 7: the map-first home at "/", as the server and a
// visitor's document have it. The map (pins, camera, taps, no WebGL) is in
// home-map.test.tsx, real rows in home-page-sweep.test.tsx, the shell of the
// other pages in visitor-shell.test.tsx, the served page in smoke.test.ts, the
// documents in home-docs.test.ts. Criteria 8 to 11 need a real browser.
//
// This file replaces task 284's tests of the search page: its heading over the
// results, example searches, chips, cards, "Show more" and good places to start.
//
// Left open, because the spec does not decide it: the wording of the messages
// and of the count, the exact edges of the opening area, whether a long list is
// drawn in full at once (the count must then still be of all matches), whether
// the clear button is a link or a button, and which of a repeated `q` counts.
//
// Writes: none (the page only reads).
import { cleanup, fireEvent, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataSourceError } from "@/lib/data/source";
import type { Dataset } from "@/lib/data/types";
import { homeCafes } from "@/lib/home/home-cafes";
import type { PublicDataset } from "@/lib/public/data";
import { AREA, FAR, UNMAPPED } from "./helpers/home-area";
import { HOURS_LINE } from "./helpers/home-chips";
import { resetNavigation, visits } from "./helpers/home-navigation";
import {
  aroundRows,
  asOwnerDataset,
  EXAMPLE,
  expectedMatches,
  H1,
  headerNumbers,
  homeElement,
  listSheet,
  openHome,
  readRow,
  rowIds,
  rowLinks,
  searchInput,
  sheetHeader,
  textOf,
  type SearchParams,
} from "./helpers/home-page";
import { routeAt } from "./helpers/routes";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  dataset,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "./helpers/search-cafes";
import { installMatchMedia } from "./helpers/search-map";
import { logged, PLAIN_PROBLEM } from "./helpers/visitor-words";

const state = vi.hoisted(() => ({
  load: (): Promise<unknown> => Promise.reject(new Error("not set")),
}));

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => state.load(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));
vi.mock(
  "next/link",
  async () => (await import("./helpers/home-navigation")).fakeLink,
);
// It returns nothing until the anon policies exist (pipeline opportunity 52).
vi.mock("@/lib/public/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getPublicDataset: () => {
    throw new Error("the home page must not call getPublicDataset()");
  },
}));

// The page must not change the dataset, which a server loads only once.
const fixture: Dataset = deepFreeze(loadFixture());
const DEVOCION = [611, 608];
/** On the fixture, less than 200 m from the opening place. */
const NEAREST = 20;

function serve(data: PublicDataset): PublicDataset {
  const owner = deepFreeze(asOwnerDataset(data));
  state.load = () => Promise.resolve(owner);
  return data;
}

/** `count` cafes of one kind beside the opening place, with ids from 1. */
const someCafes = (count: number, change: Partial<SearchCafe> = {}) =>
  Array.from({ length: count }, (_, i) =>
    searchCafe({
      id: i + 1,
      name: `CAFE ${String(i + 1).padStart(4, "0")}`,
      latitude: 40.729,
      longitude: -73.989,
      ...change,
    }),
  );

/** The HTML the server sends, where there is no window. */
async function served(params: SearchParams): Promise<HTMLElement> {
  const element = await homeElement(params);
  vi.stubGlobal("window", undefined);
  let html: string;
  try {
    html = renderToStaticMarkup(element);
  } finally {
    vi.unstubAllGlobals();
  }
  return new DOMParser().parseFromString(html, "text/html").body;
}

beforeEach(() => {
  state.load = () => Promise.resolve(fixture);
  resetNavigation();
  installMatchMedia(390);
  // React reports duplicate keys and wrong nesting here.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("criterion 1: the search bar, the list region and one h1", () => {
  it.each(["", "devocion", "Astoria"])(
    "for %j: one h1, visually hidden",
    async (q) => {
      const root = await openHome(q);
      const headings = within(root).getAllByRole("heading", { level: 1 });
      expect(headings.map(textOf)).toEqual([H1]);
      expect(headings[0]!.closest(".sr-only")).not.toBeNull();
    },
  );

  it("the list is a named region that opens at half", async () => {
    const root = await openHome();
    const sheet = listSheet(root);
    expect(
      within(root).getAllByRole("region").includes(sheet),
      "a region with a name",
    ).toBe(true);
    expect(sheet.dataset.position).toBe("half");
    expect(sheetHeader(root)).toContain("Cafes nearby");
  });

  it("the panel of a wide window starts under the search bar", async () => {
    installMatchMedia(1440);
    const sheet = listSheet(await openHome());
    expect(sheet.style.getPropertyValue("--sheet-top")).toBe("84px");
  });

  it("a quiet Owner link to /cafes stands after the last row", async () => {
    for (const q of ["", "devocion", "Astoria"]) {
      const root = await openHome(q);
      const owner = within(listSheet(root)).getByRole("link", {
        name: "Owner",
      });
      expect(owner.getAttribute("href")).toBe("/cafes");
      expect(root.querySelectorAll('a[href="/cafes"]')).toHaveLength(1);
      for (const row of rowLinks(root)) {
        expect(
          row.compareDocumentPosition(owner) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    }
  });

  it("nothing of the old page is left", async () => {
    for (const q of ["", "quiet cafe with outlets in Williamsburg", "wifi"]) {
      const root = await openHome(q);
      expect(textOf(root)).not.toMatch(
        /Good places to start|Try a search|Show more|What do you need/i,
      );
      for (const name of ["Map", "List", /^Remove /]) {
        expect(within(root).queryByRole("link", { name })).toBeNull();
      }
    }
  });

  it("is rendered on each request, with a visitor's title", async () => {
    const page = (await import(/* @vite-ignore */ routeAt("/").page)) as {
      dynamic?: unknown;
      metadata?: { title?: unknown; description?: unknown };
    };
    expect(page.dynamic).toBe("force-dynamic");
    for (const text of [page.metadata?.title, page.metadata?.description]) {
      expect(JSON.stringify(text)).toMatch(/caf[eé]/i);
      expect(JSON.stringify(text)).not.toMatch(/read-only|viewer/i);
    }
  });
});

describe("the search bar", () => {
  it.each(["", "devocion", " \t\n "])(
    'for %j: a GET form to "/" that sends q alone',
    async (q) => {
      const root = await openHome({ q, page: "2", view: "map" });
      const input = searchInput(root);
      const form = input.form!;
      expect(form.getAttribute("action")).toBe("/");
      expect(form.method).toBe("get");
      expect([...new FormData(form).keys()]).toEqual(["q"]);
      expect(within(root).getByRole("search").contains(input)).toBe(true);
      expect(input.value).toBe(q.trim());
      expect(input.maxLength).toBe(200);
      expect(listSheet(root).contains(form), "on the map").toBe(false);
    },
  );

  it("the box has a name of its own, not only a placeholder", async () => {
    const input = searchInput(await openHome());
    const name =
      [...(input.labels ?? [])].map(textOf).join(" ") ||
      input.getAttribute("aria-label");
    expect(name).toMatch(/\w/);
  });

  it("clear empties the box or leads to the empty search", async () => {
    const root = await openHome("devocion");
    const bar = within(root).getByRole("search").parentElement!;
    const clear = [
      ...within(bar).queryAllByRole("button", { name: /clear/i }),
      ...within(bar).queryAllByRole("link", { name: /clear/i }),
    ];
    expect(clear).toHaveLength(1);
    fireEvent.click(clear[0]!);
    const left = visits.at(-1)?.href === "/";
    expect(left || searchInput(root).value === "").toBe(true);
  });
});

describe("criterion 2: the list of a search is its matches", () => {
  it("devocion: exactly the two, best first, and the header says 2", async () => {
    const root = await openHome("devocion");
    expect(rowIds(root)).toEqual(DEVOCION);
    expect(headerNumbers(root)).toContain(2);
  });

  // Amended by task 455: a wish filters now (see `expectedMatches`), and no cafe
  // of the fixture has what EXAMPLE and "quiet outlets" ask for.
  it.each([
    "wifi",
    "laptop",
    "wifi in Brooklyn",
    "quiet outlets",
    "Brooklyn",
    EXAMPLE,
    "zzyzx",
  ])(
    "%s: in the order of the search, and the header counts them all",
    async (q) => {
      const root = await openHome(q);
      const all = expectedMatches(fixture, q);
      const ids = rowIds(root);
      expect(ids.length).toBeGreaterThanOrEqual(Math.min(20, all.length));
      expect(ids).toEqual(all.slice(0, ids.length));
      expect(headerNumbers(root)).toContain(all.length);
    },
  );

  it("more than the old limit of 200 are counted", async () => {
    serve(dataset(someCafes(1234)));
    const root = await openHome("cafe");
    expect(headerNumbers(root)).toContain(1234);
    expect(new Set(rowIds(root)).size).toBe(rowIds(root).length);
  });

  // Once the map is there it is never "in view" (task 453, home-in-view).
  it("until there is a map, a match without a place is listed (163)", async () => {
    expect(rowIds(await openHome("birch coffee"))).toEqual([163]);
  });

  it.each([
    ["accents and case", "  DEVOCIÓN "],
    ["a zero-width space", "devo\u200bcion"],
    ["a prefix", "devoc"],
  ])("%s: the same as the search itself", async (_label, q) => {
    const all = expectedMatches(fixture, q);
    const ids = rowIds(await openHome(q));
    expect(ids).toEqual(all.slice(0, ids.length));
  });
});

describe("with no search: the cafes of the opening area", () => {
  /** Best first: the order of `homeCafes`. */
  const ranked = (data: PublicDataset, ids: readonly number[]) =>
    homeCafes(data)
      .map(({ id }) => id)
      .filter((id) => ids.includes(id));

  it("the fixture: at least three, the nearest among them, none far away", async () => {
    const root = await openHome();
    const ids = rowIds(root);
    // Three whole rows must show at half (criterion 8).
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(ids).toContain(NEAREST);
    expect(ids).toEqual(ranked(fixture, ids));
    for (const { id, latitude, longitude } of fixture.cafes) {
      if (!ids.includes(id)) continue;
      expect(Math.abs(latitude! - 40.729), `${id}`).toBeLessThan(0.012);
      expect(Math.abs(longitude! + 73.989), `${id}`).toBeLessThan(0.025);
    }
    expect(headerNumbers(root)).toContain(ids.length);
  });

  it("live cafes: all beside the opening place, no far or unmapped one", async () => {
    const data = serve(dataset([...FAR, ...UNMAPPED, ...AREA]));
    const ids = rowIds(await openHome());
    // What a phone shows between the search bar and the half sheet.
    const beside = AREA.filter(
      ({ latitude, longitude }) =>
        Math.abs(latitude! - 40.729) < 0.002 &&
        Math.abs(longitude! + 73.989) < 0.004,
    ).map(({ id }) => id);
    expect(beside.length).toBeGreaterThan(1);
    expect(ids).toEqual(expect.arrayContaining(beside));
    for (const { id, name } of [...FAR, ...UNMAPPED]) {
      expect(ids, name).not.toContain(id);
    }
    expect(ids).toEqual(ranked(data, ids));
  });

  it.each<[string, SearchParams]>([
    ["an empty q", { q: "" }],
    ["only spaces", { q: " \t\n " }],
    ["an undefined q", { q: undefined }],
    ["an old link", { view: "map", page: "2" }],
    ["a page that never was", { page: "999" }],
    ["odd values", { page: "-1", view: ["list", "map"] }],
    ["other parameters", { borough: "Queens", sort: "name" }],
  ])("%s is the same page", async (_label, params) => {
    const plain = await openHome();
    const [ids, text] = [rowIds(plain), textOf(listSheet(plain))];
    const root = await openHome(params);
    expect(rowIds(root)).toEqual(ids);
    expect(textOf(listSheet(root))).toBe(text);
    expect(searchInput(root).value).toBe("");
  });
});

describe("criteria 3 and 5: a row", () => {
  it("is one link in one row, with the display name and the area", async () => {
    const root = await openHome("devocion");
    const rows = listSheet(root).querySelectorAll('[data-slot="cafe-row"]');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelectorAll("a, button, input")).toHaveLength(1);
    }
    expect(rowLinks(root).map((link) => link.getAttribute("href"))).toEqual(
      DEVOCION.map((id) => `/cafes/${id}`),
    );
    for (const link of rowLinks(root)) {
      expect(textOf(link)).toMatch(/^Devocion /);
      expect(textOf(link)).not.toMatch(/DEVOCION|GRAND|STREET|\d/);
    }
  });

  it.each([
    ["a name and an area", { borough: "Queens" }, "Test Cafe Queens"],
    ["a name alone", { borough: null }, "Test Cafe"],
    ["a blank borough", { borough: "  " }, "Test Cafe"],
  ])("%s: that and nothing else", async (_label, change, text) => {
    // No coordinates, so that no neighborhood is read from them.
    const place = { latitude: null, longitude: null, address: "9 SECRET ST" };
    serve(dataset([searchCafe({ ...place, ...change })]));
    const [link, ...others] = rowLinks(await openHome("test"));
    expect(others).toEqual([]);
    expect(readRow(link!)).toEqual({ text, icons: [] });
    expect(link!.querySelectorAll("svg, img, hr")).toHaveLength(0);
    const empty = [...link!.querySelectorAll("*")].filter(
      (each) => textOf(each) === "",
    );
    expect(empty.map((each) => each.outerHTML)).toEqual([]);
  });

  it("an icon stands for a confirmed yes only", async () => {
    serve(
      dataset(someCafes(6), [
        searchMention(1, { wifi: "good", outlets: "many", noise: "quiet" }),
        searchMention(2, { wifi: "none", outlets: "few", noise: "loud" }),
        searchMention(3, { wifi: "good" }, true),
        searchMention(4, { noise: "quiet" }),
        searchMention(4, { noise: "loud" }),
        searchMention(5, { seating: "ample", laptop_friendly: "yes" }),
      ]),
    );
    const root = await openHome("cafe");
    const icons = new Map(
      rowLinks(root).map((link, i) => [rowIds(root)[i], readRow(link).icons]),
    );
    expect(icons.get(1)).toEqual(["Wi-Fi", "Outlets", "Quiet"]);
    for (const id of [2, 3, 4, 5, 6]) expect(icons.get(id)).toEqual([]);
  });
});

describe("criteria 4 and 6: the server's HTML", () => {
  it.each<[string, SearchParams]>([
    ["/", {}],
    // Amended by task 455: these two were searches that match nothing now.
    ["/?q=Williamsburg", { q: "Williamsburg" }],
    ["a wish", { q: "wifi" }],
    ["/?view=map&page=2", { view: "map", page: "2" }],
  ])(
    "%s has rows and the form without scripts, and no No info on",
    async (_label, params) => {
      const body = await served(params);
      expect(rowIds(body).length).toBeGreaterThanOrEqual(3);
      expect(searchInput(body).getAttribute("value") ?? "").toBe(
        params.q ?? "",
      );
      expect(searchInput(body).closest("form")!.getAttribute("action")).toBe(
        "/",
      );
      expect(body.innerHTML).not.toMatch(/no info/i);
    },
  );
});

// Amended by task 457: its lines replace the old notes on left-out words, so
// only the words are fixed, no longer the sentence around them; the rest is in
// home-few.test.tsx. Amended by task 458: "Near me" has a use (the chip), so its
// line "does not change the results yet" is gone.
describe("the lines on a search stand at the top of the list", () => {
  it.each([
    ["zzyzx", "zzyzx"],
    // Amended by task 455 (was: “Open now” does not change the results yet).
    ["open now", HOURS_LINE],
    ["no wifi in Williamsburg", "no wifi"],
  ])("%s", async (q, note) => {
    const root = await openHome(q);
    expect(aroundRows(root)).toContain(note);
    const line = [...listSheet(root).querySelectorAll("p")].find((each) =>
      textOf(each).includes(note),
    )!;
    expect(
      line.compareDocumentPosition(rowLinks(root)[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // At peek and half the header must stay small.
    expect(sheetHeader(root)).not.toContain(note);
  });

  it.each(["", "devocion", EXAMPLE, "near me"])("%j has none", async (q) => {
    expect(aroundRows(await openHome(q))).not.toMatch(
      /left it out|does not change|ignored/,
    );
  });
});

describe("criterion 7: no matches, and no data", () => {
  it.each([
    ["a place with no cafe", "Astoria", someCafes(3)],
    ["no data at all", "Williamsburg", []],
    ["only an excluded cafe", "cafe", someCafes(1, { match_exclude: "x" })],
  ])("%s: one message with a way to all cafes", async (_label, q, cafes) => {
    serve(dataset(cafes));
    const root = await openHome(q);
    expect(rowIds(root)).toEqual([]);
    expect(aroundRows(root)).toMatch(/\b(?:no|not|none|nothing)\b/i);
    expect(listSheet(root).querySelector('a[href="/"]')).not.toBeNull();
    expect(searchInput(root).value).toBe(q);
    expect(within(root).queryByRole("alert")).toBeNull();
  });

  it.each([
    ["no data at all", []],
    ["cafes in other places only", FAR],
    ["cafes without coordinates only", UNMAPPED],
  ])("no search, %s: a message, no crash", async (_label, cafes) => {
    serve(dataset([...cafes]));
    const root = await openHome();
    expect(rowIds(root)).toEqual([]);
    expect(aroundRows(root)).toMatch(/\b(?:no|not|none|nothing)\b/i);
    expect(searchInput(root).value).toBe("");
  });

  it("a data source failure: the plain message once, the detail in the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.load = () =>
      Promise.reject(new DataSourceError("CAFE_DATA_SOURCE is <bogus>"));
    const root = await openHome("wifi");
    expect(textOf(within(root).getByRole("alert"))).toContain(PLAIN_PROBLEM);
    expect(textOf(root).split(PLAIN_PROBLEM)).toHaveLength(2);
    expect(root.innerHTML).not.toMatch(/CAFE_DATA_SOURCE|bogus/);
    expect(logged(log.mock.calls)).toContain("CAFE_DATA_SOURCE is <bogus>");
    expect(within(root).getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(root.querySelector('a[href^="/cafes/"]')).toBeNull();
  });

  it("any other failure is not hidden as one", async () => {
    state.load = () => Promise.reject(new TypeError("boom"));
    await expect(homeElement({})).rejects.toThrow("boom");
  });
});

describe("hostile searches", () => {
  it.each([
    "<script>alert(1)</script>",
    '"><img src=x onerror=alert(1)>',
    "</script><script>alert(1)</script> wifi",
    "javascript:alert(1)",
    "&lt;b&gt; &amp; %3Cscript%3E",
  ])("%s is shown as text only", async (q) => {
    const root = await openHome(q);
    expect(root.querySelectorAll("script, img, iframe, b")).toHaveLength(0);
    expect(searchInput(root).value).toBe(q);
    // The map's credit, once it is there, links to other sites.
    for (const link of listSheet(root).querySelectorAll("a")) {
      expect(link.getAttribute("href")).toMatch(/^\/(?!\/)/);
    }
    expect(root.querySelector('a[href*="alert"]')).toBeNull();
  });

  it.each([
    ["5,000 characters", "wifi ".repeat(1000)],
    ["one long word", "x".repeat(1000)],
    ["an emoji cut in two at 200", `wifi ${"b".repeat(194)}😀 quiet`],
    ["half an emoji", "wifi \ud83d"],
    ["a null character", "wifi \u0000"],
    ["right-to-left marks", "\u202ewifi\u202c"],
    ["only signs", "?!&=#%+"],
    ["names of object members", "constructor __proto__ toString"],
    // Amended by task 455 (was: always all 43; a wish filters now).
  ])("%s: every match is counted, 200 characters kept", async (_label, q) => {
    const root = await openHome(q);
    const all = expectedMatches(fixture, q);
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(headerNumbers(root)).toContain(all.length);
    const typed = searchInput(root).value;
    expect(typed.length).toBeLessThanOrEqual(200);
    // An address cannot hold half an emoji: it arrives as U+FFFD.
    const [sent, box] = [q.trim(), typed.slice(0, 100)].map((text) =>
      text.replace(/[\ud800-\udfff]|\ufffd/g, "?"),
    );
    expect(sent!.startsWith(box!)).toBe(true);
  });

  it("a q given twice opens the page", async () => {
    const root = await openHome({ q: ["devocion", "quiet"] });
    expect(rowIds(root).length).toBeGreaterThan(0);
  });
});
