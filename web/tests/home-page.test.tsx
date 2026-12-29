// @vitest-environment jsdom
//
// Task 284, criteria 1 to 8: the search-first home page at "/". The served
// page (status, no redirect, script data) is in smoke.test.ts, the sweeps in
// home-page-sweep.test.tsx, the documents and screenshots in home-docs.test.ts.
// Criterion 10 needs a real browser.
//
// Assumed: the page reads `getDataset()` from `@/lib/data`, as /map does, and
// has no async component nested in it. A line on a wish that no cafe is
// confirmed for starts with "No cafe here is confirmed", as the spec's example.
//
// Left open: the wording of that line for the other wishes, the heading of
// "near me" and "open now", and the wording of the empty message.
//
// Amended by task 332: `page=N` lists the first N x 20 results and "Show more"
// replaces Previous and Next. What is new there is in home-show-more.test.tsx.
//
// Amended by task 334: with no search the page lists the good places to start
// (src/lib/search/starters.test.ts), not every cafe, and has no Show more.
//
// Amended by task 337: the link of a result rings the whole card, not itself.
//
// Writes: none (the page only reads).
import { cleanup, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataSourceError } from "@/lib/data/source";
import type { Dataset } from "@/lib/data/types";
import { toPublicDataset, type PublicDataset } from "@/lib/public/data";
import { NEIGHBORHOODS } from "@/lib/search/places";
import { searchCafes } from "@/lib/search/search";
import {
  asOwnerDataset,
  chipLabels,
  chipLinks,
  EXAMPLE,
  follow,
  H1,
  homeElement,
  homeParams,
  listsByShowingMore,
  NO_SEARCH_HEADING,
  notConfirmedLines,
  openHome,
  resultIds,
  resultItems,
  resultsHeading,
  searchInput,
  showMoreLink,
  STARTER_IDS,
  textOf,
} from "./helpers/home-page";
import { cafeRow, deepFreeze, loadFixture } from "./helpers/rows";
import {
  dataset,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "./helpers/search-cafes";
import { readItem, unknownClasses } from "./helpers/search-items";
import { logged, PLAIN_PROBLEM } from "./helpers/visitor-words";

const state = vi.hoisted(() => ({
  load: (): Promise<unknown> => Promise.reject(new Error("not set")),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => state.load(),
}));
// The page may hold a client component that asks for the router (task 332).
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));
// It returns nothing until the anon policies exist (pipeline opportunity 52).
vi.mock("@/lib/public/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getPublicDataset: () => {
    throw new Error("the home page must not call getPublicDataset()");
  },
}));

const EXAMPLE_IDS = [611, 2562, 1172, 287, 1234, 2210];
const NONE_QUIET = "No cafe here is confirmed as quiet yet.";

// The page must not change the dataset, which a server loads only once.
const fixture: Dataset = deepFreeze(loadFixture());

function serve(data: PublicDataset): void {
  const owner = deepFreeze(asOwnerDataset(data));
  state.load = () => Promise.resolve(owner);
}

/** `count` cafes of one kind: "CAFE 01", "CAFE 02", ... with ids from 1. */
const someCafes = (count: number, change: Partial<SearchCafe> = {}) =>
  Array.from({ length: count }, (_, i) =>
    searchCafe({
      id: i + 1,
      name: `CAFE ${String(i + 1).padStart(2, "0")}`,
      ...change,
    }),
  );

const fixtureIds = (q: string, page = 1): number[] =>
  searchCafes(toPublicDataset(fixture), q, page).results.map(
    ({ cafe }) => cafe.id,
  );

function follows(before: Element, after: Element): boolean {
  return Boolean(
    before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

beforeEach(() => {
  state.load = () => Promise.resolve(fixture);
  // React reports duplicate keys and wrong nesting here.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("criterion 1: / is the search page", () => {
  it("has one h1 and a labelled search input named q", async () => {
    const root = await openHome();
    expect(within(root).getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(textOf(root.querySelector("h1")!)).toBe(H1);

    const input = searchInput(root);
    expect(["search", "text"]).toContain(input.type);
    const label =
      [...(input.labels ?? [])].map(textOf).join(" ") ||
      input.getAttribute("aria-label");
    expect(label, "a label, not only a placeholder").toMatch(/\w/);
    expect(input.maxLength).toBe(200);
    expect(input.value).toBe("");
  });

  it('the input is in a plain GET form to "/" that sends q only', async () => {
    const root = await openHome({ q: "wifi", page: "2" });
    const form = searchInput(root).form!;
    expect(form).not.toBeNull();
    expect(form.getAttribute("action")).toBe("/");
    expect(form.method).toBe("get");
    // A new search starts on page 1, so no hidden page field.
    expect([...new FormData(form).keys()]).toEqual(["q"]);
    const button = within(form).getByRole("button", { name: "Search" });
    expect((button as HTMLButtonElement).type).toBe("submit");
  });

  it('"Search" is the one primary button, also with chips and pages', async () => {
    for (const q of ["", "wifi"]) {
      const root = await openHome(q);
      const primary = [...root.querySelectorAll(".bg-primary")].map(textOf);
      expect(primary, q).toEqual(["Search"]);
    }
  });

  it("shows three different example searches as links, and what each is", async () => {
    const root = await openHome();
    const links = within(root)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/?q="));
    expect(links).toHaveLength(3);
    const searches = links.map((link) => homeParams(link).q);
    expect(searches[0]).toBe(EXAMPLE);
    expect(new Set(searches).size).toBe(3);
    expect(links.map(textOf)).toEqual(searches);
    for (const link of links) {
      const found = await follow(link);
      expect(searchInput(found).value).toBe(textOf(link));
      expect(chipLabels(found), textOf(link)).not.toEqual([]);
    }
  });

  it("the examples are there only when there is no search", async () => {
    const root = await openHome("wifi");
    expect(within(root).queryByRole("link", { name: EXAMPLE })).toBeNull();
  });

  it.each([
    ["no q", {}],
    ["an empty q", { q: "" }],
    ["only spaces", { q: " \t\n " }],
    ["an undefined q", { q: undefined }],
  ])("%s is no search: good places to start, no chips", async (_l, params) => {
    const root = await openHome(params);
    expect(resultsHeading(root)).toBe(NO_SEARCH_HEADING);
    expect(chipLinks(root)).toEqual([]);
    expect(notConfirmedLines(root)).toEqual([]);
    expect(resultIds(root)).toEqual(STARTER_IDS);
    expect(showMoreLink(root)).toBeNull();
    expect(within(root).getByRole("link", { name: EXAMPLE })).toBeTruthy();
  });

  it("is rendered on each request", async () => {
    const page = (await import("@/app/page")) as { dynamic?: unknown };
    expect(page.dynamic).toBe("force-dynamic");
  });

  it("has a title and description for a cafe finder", async () => {
    type Meta = { title?: unknown; description?: unknown };
    const page = (await import("@/app/page")) as {
      metadata?: Meta;
      generateMetadata?: (props: object) => Meta | Promise<Meta>;
    };
    const meta =
      page.metadata ??
      (await page.generateMetadata?.({ searchParams: Promise.resolve({}) }));
    const words = [JSON.stringify(meta?.title), meta?.description];
    for (const text of words) {
      expect(text).toMatch(/caf[eé]/i);
      expect(text).not.toMatch(/read-only|viewer/i);
    }
  });
});

describe("task 334: good places to start", () => {
  it("criterion 1: / lists the eight cafes in order, under the heading", async () => {
    const root = await openHome();
    expect(resultItems(root).map(({ id, kind }) => [id, kind])).toEqual(
      STARTER_IDS.map((id) => [id, "card"]),
    );
    expect(resultsHeading(root)).toBe(NO_SEARCH_HEADING);
    expect(follows(root.querySelector("h2")!, root.querySelector("ol")!)).toBe(
      true,
    );
  });

  it.each(["1", "2", "3", "999", "0", "abc"])(
    "criterion 1: page=%s changes nothing and there is no paging",
    async (page) => {
      const root = await openHome({ page });
      expect(resultIds(root)).toEqual(STARTER_IDS);
      expect(showMoreLink(root)).toBeNull();
      expect(textOf(root)).not.toMatch(
        /\bshowing\b|\bshow more\b|\bpage \d|\b43\b|\bnext\b/i,
      );
    },
  );

  it("criterion 2: a chain under several names is listed once", async () => {
    // The page has the chain in the owner's rows only (task 170 keeps it out
    // of the public ones).
    const branch = (id: number, name: string, place: string) => {
      const { borough, latitude, longitude } = NEIGHBORHOODS.find(
        (each) => each.name === place,
      )!;
      const spot = { borough, latitude, longitude };
      return cafeRow({ id, name, work_friendly: true, ...spot });
    };
    const owner: Dataset = deepFreeze({
      ...asOwnerDataset(dataset([])),
      cafes: [
        { ...branch(1, "STARBUCKS #1954", "SoHo"), chain: "Starbucks" },
        { ...branch(2, "Starbucks Reserve", "Astoria"), chain: "Starbucks" },
        { ...branch(3, "THE BEAN", "Williamsburg"), chain: null },
        { ...branch(4, "The Bean", "Harlem"), chain: null },
      ],
    });
    state.load = () => Promise.resolve(owner);
    expect(resultIds(await openHome())).toEqual([1, 3]);
    // A search still gives every branch.
    expect(resultIds(await openHome("wifi")).sort()).toEqual([1, 2, 3, 4]);
  });

  it.each([
    ["no cafes", []],
    ["cafes we know nothing about", someCafes(3)],
    [
      "good cafes that are excluded",
      someCafes(3, { work_friendly: true, match_exclude: "not_a_cafe" }),
    ],
  ])("criterion 7: %s: the search box and the message", async (_l, cafes) => {
    serve(dataset(cafes));
    const root = await openHome();
    expect(resultItems(root)).toEqual([]);
    expect(searchInput(root).value).toBe("");
    expect(textOf(root)).toContain("We have no cafes to show for this yet.");
    expect(showMoreLink(root)).toBeNull();
    expect(within(root).queryByRole("alert")).toBeNull();
  });
});

describe("criterion 2: the example search on the fixture", () => {
  it("shows the chips and exactly the six cafes in order", async () => {
    const root = await openHome(EXAMPLE);
    expect(chipLabels(root)).toEqual(["Quiet", "Outlets", "Williamsburg"]);
    expect(resultItems(root).map(({ id, kind }) => [id, kind])).toEqual([
      [611, "card"],
      [2562, "card"],
      [1172, "card"],
      [287, "card"],
      [1234, "row"],
      [2210, "row"],
    ]);
    expect(resultsHeading(root)).toBe("6 cafes in Williamsburg");
    expect(searchInput(root).value).toBe(EXAMPLE);
    expect(showMoreLink(root)).toBeNull();
  });

  it("reads from top to bottom: search, chips, heading, results", async () => {
    const root = await openHome(EXAMPLE);
    const parts = [
      root.querySelector("h1")!,
      searchInput(root),
      chipLinks(root)[0]!,
      root.querySelector("h2")!,
      root.querySelector("ol")!,
    ];
    parts.slice(1).forEach((part, i) => {
      expect(follows(parts[i]!, part), `part ${i + 1}`).toBe(true);
    });
  });

  it.each([
    "  QUIET cafe,   with OUTLETS in williamsburg!! ",
    "Quiét café with öutlets in Williamsburg",
    "quiet\u200b cafe with outlets in Williamsburg ☕",
  ])("typed as %j it finds the same and keeps the text", async (q) => {
    const root = await openHome(q);
    expect(chipLabels(root)).toEqual(["Quiet", "Outlets", "Williamsburg"]);
    expect(resultIds(root)).toEqual(EXAMPLE_IDS);
    expect(searchInput(root).value.trim()).toBe(q.trim());
  });
});

describe("the heading with the number of cafes", () => {
  it.each([
    ["wifi", "43 cafes"],
    ["devocion", "2 cafes"],
    ["devocion Williamsburg", "1 cafe in Williamsburg"],
  ])("%s: %s", async (q, heading) => {
    expect(resultsHeading(await openHome(q))).toBe(heading);
  });

  it("counts every match, not the ones listed", async () => {
    const root = await openHome({ q: "wifi", page: "2" });
    expect(resultIds(root)).toHaveLength(40);
    expect(resultsHeading(root)).toBe("43 cafes");
  });

  it("names both places of a search with two", async () => {
    const q = "Williamsburg or Manhattan";
    const { total } = searchCafes(toPublicDataset(fixture), q, 1);
    const heading = resultsHeading(await openHome(q));
    expect(heading).toMatch(new RegExp(`^${total} cafes in `));
    expect(heading).toContain("Williamsburg");
    expect(heading).toContain("Manhattan");
  });
});

describe("criterion 3: what the example search says about each cafe", () => {
  it("the verdicts asked for, unknown ones as no info", async () => {
    const root = await openHome(EXAMPLE);
    const said = new Map(
      resultItems(root).map(({ id, element }) => [
        id,
        readItem(element).said.map(({ text }) => text),
      ]),
    );
    expect(said.get(611)).toContain("Outlets");
    expect(said.get(611)!.at(-1)).toBe("No info on noise");
    expect(said.get(1172)).toContain("No info on noise or outlets");
    expect(said.get(287)).toContain("No outlets");
    // The rows were given the wishes too.
    for (const id of [1234, 2210]) {
      expect(said.get(id)).toEqual(["No info on noise or outlets"]);
    }
  });

  it("one line says that no cafe is confirmed as quiet, and only that", async () => {
    const root = await openHome(EXAMPLE);
    expect(notConfirmedLines(root)).toEqual([NONE_QUIET]);
  });
});

describe("the line on a wish that no cafe is confirmed for", () => {
  it("is not shown when a cafe is confirmed (1201 is quiet)", async () => {
    const root = await openHome("quiet cafe with outlets");
    expect(resultIds(root)).toContain(1201);
    expect(notConfirmedLines(root)).toEqual([]);
  });

  it("looks at all matches: the one quiet cafe is on page 2", async () => {
    const cafes = someCafes(21);
    serve(
      dataset(cafes, [
        ...cafes
          .slice(0, 20)
          .map(({ id }) => searchMention(id, { outlets: "many" })),
        searchMention(21, { noise: "quiet", outlets: "none" }),
      ]),
    );
    for (const page of ["1", "2"]) {
      const root = await openHome({ q: "quiet outlets", page });
      expect(resultIds(root).includes(21), `page ${page}`).toBe(page === "2");
      expect(notConfirmedLines(root), `page ${page}`).toEqual([]);
    }
  });

  it("is on every page when no cafe is confirmed", async () => {
    serve(dataset(someCafes(21)));
    for (const page of ["1", "2"]) {
      expect(notConfirmedLines(await openHome({ q: "quiet", page }))).toEqual([
        NONE_QUIET,
      ]);
    }
  });

  it.each([
    ["moderate", [searchMention(1, { noise: "moderate" })]],
    ["loud", [searchMention(1, { noise: "loud" })]],
    ["an unconfirmed mention", [searchMention(1, { noise: "quiet" }, true)]],
    [
      "contradicting reports",
      [
        searchMention(1, { noise: "quiet" }),
        searchMention(1, { noise: "loud" }),
      ],
    ],
  ])("%s is not a confirmed quiet cafe", async (_label, mentions) => {
    serve(dataset(someCafes(1), mentions));
    expect(notConfirmedLines(await openHome("quiet"))).toEqual([NONE_QUIET]);
  });

  it.each(["outlets", "wifi", "laptop", "seating"])(
    "is there for %s too, and gone once a cafe is confirmed",
    async (q) => {
      serve(dataset(someCafes(2)));
      expect(notConfirmedLines(await openHome(q))).toHaveLength(1);
      serve(
        dataset(someCafes(2), [
          searchMention(2, {
            outlets: "some",
            wifi: "good",
            laptop_friendly: "yes",
            seating: "ample",
          }),
        ]),
      );
      expect(notConfirmedLines(await openHome(q))).toEqual([]);
    },
  );
});

describe("criterion 4: following a chip's link", () => {
  it.each([
    ["Quiet", ["Outlets", "Williamsburg"]],
    ["Outlets", ["Quiet", "Williamsburg"]],
    ["Williamsburg", ["Quiet", "Outlets"]],
  ])("Remove %s leaves %j", async (label, left) => {
    const root = await openHome(EXAMPLE);
    const link = within(root).getByRole("link", { name: `Remove ${label}` });
    const { q = "" } = homeParams(link);
    const after = await follow(link);
    expect(chipLabels(after)).toEqual(left);
    expect(searchInput(after).value).toBe(q);
    expect(resultIds(after)).toEqual(fixtureIds(q));
  });

  it("Remove Williamsburg shows cafes outside Williamsburg", async () => {
    const root = await openHome(EXAMPLE);
    const after = await follow(
      within(root).getByRole("link", { name: "Remove Williamsburg" }),
    );
    expect(resultsHeading(after)).toBe("43 cafes");
    expect(
      resultIds(after).filter((id) => !EXAMPLE_IDS.includes(id)).length,
    ).toBeGreaterThan(0);
  });

  it("from page 2 a chip's link goes to page 1", async () => {
    const root = await openHome({ q: "quiet wifi", page: "2" });
    expect(homeParams(chipLinks(root)[0]!)).toEqual({ q: "wifi" });
  });

  it("a name that narrowed the results is a chip; one that did not is a note", async () => {
    const found = await openHome("devocion");
    expect(resultIds(found).sort()).toEqual([608, 611]);
    expect(chipLabels(found)).toEqual(["Name: devocion"]);
    expect(resultIds(await follow(chipLinks(found)[0]!))).toEqual(STARTER_IDS);

    const missing = await openHome("zzyzx");
    expect(chipLabels(missing)).toEqual([]);
    expect(textOf(missing)).toContain("No cafe here has “zzyzx”");
    expect(resultsHeading(missing)).toBe("43 cafes");
  });

  it("a negated wish is a note, not a chip", async () => {
    const root = await openHome("no wifi in Williamsburg");
    expect(chipLabels(root)).toEqual(["Williamsburg"]);
    expect(textOf(root)).toContain("so we ignored “no wifi”");
  });
});

describe("criterion 5: near me and open now", () => {
  it.each([
    ["near me", "Near me"],
    ["open now", "Open now"],
  ])("%s: its chip, its note, and every cafe", async (q, label) => {
    const root = await openHome(q);
    expect(chipLabels(root)).toEqual([label]);
    expect(textOf(root)).toContain(
      `“${label}” does not change the results yet.`,
    );
    expect(notConfirmedLines(root)).toEqual([]);
    expect(await listsByShowingMore(q)).toEqual(
      [1, 2, 3].map((n) => fixtureIds("", n)),
    );
  });
});

describe("criterion 6: pages", () => {
  it.each(["wifi", "near me", "wifi & outlets + 100% zzyzx #1 café/thé?"])(
    "for %j Show more goes on to all 43 cafes and keeps q",
    async (q) => {
      const first = await openHome(q);
      expect(homeParams(showMoreLink(first)!)).toEqual({ q, page: "2" });

      const second = await follow(showMoreLink(first)!);
      expect(searchInput(second).value).toBe(q);
      expect(homeParams(showMoreLink(second)!)).toEqual({ q, page: "3" });

      const lists = await listsByShowingMore(q);
      expect(lists.map((ids) => ids.length)).toEqual([20, 40, 43]);
      expect(new Set(lists[2]).size).toBe(43);
      expect(lists).toEqual([1, 2, 3].map((n) => fixtureIds(q, n)));
    },
  );

  it.each([
    [20, false],
    [21, true],
  ])("%i cafes: a Show more link %s", async (count, linked) => {
    serve(dataset(someCafes(count)));
    const root = await openHome("wifi");
    expect(resultIds(root)).toHaveLength(20);
    expect(showMoreLink(root) !== null).toBe(linked);
  });

  it("page=999 lists all 43, with no Show more", async () => {
    const root = await openHome({ q: "wifi", page: "999" });
    expect(resultIds(root)).toHaveLength(43);
    expect(resultIds(root)).toEqual(fixtureIds("wifi", 3));
    expect(showMoreLink(root)).toBeNull();
  });

  it.each(["0", "-1", "1.5", "abc", "", "1e3", "99999999999999999999"])(
    "page=%j shows a valid page",
    async (page) => {
      const root = await openHome({ q: "wifi", page });
      expect(resultIds(root)).toEqual(fixtureIds("wifi", 1));
    },
  );

  it("a repeated page or q: the first one counts", async () => {
    const root = await openHome({ q: ["wifi", "quiet"], page: ["2", "3"] });
    expect(chipLabels(root)).toEqual(["Wi-Fi"]);
    expect(searchInput(root).value).toBe("wifi");
    expect(resultIds(root)).toEqual(fixtureIds("wifi", 2));
    expect(homeParams(showMoreLink(root)!)).toEqual({
      q: "wifi",
      page: "3",
    });
  });
});

describe("criterion 6: a place with no cafe", () => {
  async function expectEmpty(q: string, label: string) {
    const root = await openHome(q);
    expect(resultItems(root)).toEqual([]);
    expect(textOf(root)).toMatch(/\b(?:no|not|none|nothing)\b/i);
    const links = within(root).getAllByRole("link");
    expect(
      links.filter(
        (link) =>
          link.getAttribute("href") === "/" &&
          !/^Remove /.test(link.getAttribute("aria-label") ?? ""),
      ).length,
      'a link to "/" besides the chip',
    ).toBeGreaterThan(0);
    expect(chipLabels(root)).toContain(label);
    expect(searchInput(root).value).toBe(q);
    expect(showMoreLink(root)).toBeNull();
  }

  it("says so and links to /", async () => {
    serve(dataset(someCafes(3)));
    await expectEmpty("quiet cafe in Astoria", "Astoria");
  });

  it("the same with no data at all", async () => {
    serve(dataset([]));
    await expectEmpty("Williamsburg", "Williamsburg");
  });

  it("the same when its only cafe is excluded", async () => {
    serve(dataset(someCafes(1, { match_exclude: "not_a_cafe" })));
    await expectEmpty("Williamsburg", "Williamsburg");
  });
});

describe("criterion 6: hostile searches", () => {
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
    for (const link of root.querySelectorAll("a")) {
      expect(link.getAttribute("href")).toMatch(/^\/(?!\/)/);
    }
    const markup = renderToStaticMarkup(await homeElement({ q }));
    expect(markup).not.toMatch(/<script|<img/i);
  });

  it("only the first 200 characters are read", async () => {
    // "wifi" ends exactly at 200, then starts exactly there.
    const inside = `${"a ".repeat(98)}wifi quiet`;
    expect(inside.slice(0, 200).endsWith("wifi")).toBe(true);
    expect(chipLabels(await openHome(inside))).toEqual(["Wi-Fi"]);
    const outside = `${"a ".repeat(100)}wifi`;
    expect(chipLabels(await openHome(outside))).toEqual([]);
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
  ])("%s: all cafes can be reached", async (_label, q) => {
    const typed = searchInput(await openHome(q)).value;
    expect(q.trim().startsWith(typed.slice(0, 100))).toBe(true);
    const lists = await listsByShowingMore(q);
    expect(new Set(lists.at(-1)).size).toBe(43);
  });

  it("other parameters change nothing", async () => {
    const root = await openHome({ q: "wifi", borough: "Queens", sort: "name" });
    expect(resultIds(root)).toEqual(fixtureIds("wifi"));
    expect(homeParams(showMoreLink(root)!)).toEqual({
      q: "wifi",
      page: "2",
    });
  });
});

describe("criterion 7: a data source problem", () => {
  // Amended by task 336 (was: the page shows the setting): a visitor gets a
  // plain message, and the detail is logged.
  it("is shown inside the shell, not as a crash", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.load = () =>
      Promise.reject(new DataSourceError("CAFE_DATA_SOURCE is <bogus>"));
    const layout = (await import("@/app/layout")).default;
    const markup = renderToStaticMarkup(
      await layout({ children: await homeElement({ q: "wifi" }) }),
    );
    document.body.innerHTML = new DOMParser().parseFromString(
      markup,
      "text/html",
    ).body.innerHTML;
    const body = within(document.body);
    expect(body.getByRole("banner")).toBeTruthy();
    expect(body.getByRole("contentinfo")).toBeTruthy();
    const alert = within(body.getByRole("main")).getByRole("alert");
    expect(textOf(alert)).toContain(PLAIN_PROBLEM);
    expect(document.body.innerHTML).not.toMatch(/CAFE_DATA_SOURCE|bogus/);
    expect(logged(log.mock.calls)).toContain("CAFE_DATA_SOURCE is <bogus>");
    expect(body.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(document.querySelector('a[href^="/cafes/"]')).toBeNull();
  });

  it("any other failure is not hidden as one", async () => {
    state.load = () => Promise.reject(new TypeError("boom"));
    await expect(homeElement({})).rejects.toThrow("boom");
  });
});

describe("DESIGN.md's rules on this page", () => {
  it.each(["", EXAMPLE, "wifi"])("for %j", async (q) => {
    const root = await openHome(q);
    // The ring of a result's link is checked in result-cards.test.tsx.
    const controls = [...root.querySelectorAll("a, button, input")].filter(
      (each) => each.closest("#results") === null,
    );
    const withoutRing = controls.filter(
      (each) =>
        !each.classList.contains("focus-visible:ring-2") ||
        !each.classList.contains("focus-visible:ring-ring"),
    );
    expect(withoutRing.map((each) => each.outerHTML)).toEqual([]);
    expect(root.querySelectorAll("table, [style]")).toHaveLength(0);
    expect(await unknownClasses(root)).toEqual([]);
  });
});
