// @vitest-environment jsdom
//
// Task 201, acceptance criteria 4, 5 and 6: the "Show on map" link on the
// rendered `/cafes` page, and the README sentence.
//
// What these tests rely on (spec):
// - The page is the default export of `src/app/cafes/page.tsx`, gets its data
//   from `getDataset()` in `@/lib/data`, and renders one `<table>` with a
//   header row and one `<tr>` per cafe (rows hold a link to `/admin/cafes/<id>`).
// - A cafe the map shows (match_exclude null, both coordinates finite) has one
//   link to exactly `/map?cafe=<id>` in its row, with visible text "Show on
//   map" and an accessible name containing the cafe's name; every other cafe
//   has no link to `/map` at all. No new column: the header stays 8 cells.
// - `web/src/components/cafes/show-on-map-link.tsx` exists and is a server
//   component (no "use client").
// Where the link sits inside the row (the spec says the Name cell) is checked
// loosely: the link must be in the row; the Name cell check is separate.
//
// Real data: the fixture (47 cafes, snapshot of live `cafes`) for criteria 4
// and 5. The awkward-names dataset below is built from shapes seen in live
// `cafes` (read-only selects, 2026-12-18): curly apostrophes and "CAFÉ", `&`
// in names, 2 to 76 character names, two "BIRCH COFFEE" rows of which one has
// no coordinates. Those are public business names, not personal data. Emoji,
// combining and zero-width characters are synthetic.
//
// Writes: none (a read-only page); "same load twice" is the render-twice
// test; "half-written" does not apply.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import { cafeRow, loadFixture } from "./helpers/rows";
import { readWeb, webPath } from "./helpers/repo";
import { existsSync } from "node:fs";

vi.mock("server-only", () => ({}));

type SearchParams = Record<string, string | string[] | undefined>;

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  search: "",
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => state.dataset),
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    ...actual,
    useRouter: () => router,
    usePathname: () => "/cafes",
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

type CafesPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement>;

async function openPage(dataset: Dataset, params: SearchParams = {}) {
  state.dataset = dataset;
  state.search = new URLSearchParams(
    Object.entries(params).flatMap(([k, v]) =>
      v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x]),
    ),
  ).toString();
  const page = (await import("@/app/cafes/page")).default as unknown;
  const element = await (page as CafesPage)({
    searchParams: Promise.resolve(params),
  });
  return render(element);
}

function cafeRows(): HTMLTableRowElement[] {
  const table = screen.queryByRole("table");
  if (!table) return [];
  return Array.from(table.querySelectorAll("tr")).filter(
    (row) => row.querySelector('a[href^="/admin/cafes/"]') !== null,
  );
}

function rowFor(id: number): HTMLTableRowElement {
  const row = cafeRows().find(
    (candidate) =>
      candidate.querySelector(`a[href="/admin/cafes/${id}"]`) !== null,
  );
  if (!row) throw new Error(`No table row links to /admin/cafes/${id}`);
  return row;
}

function idOfRow(row: HTMLTableRowElement): number {
  const href =
    row.querySelector('a[href^="/admin/cafes/"]')?.getAttribute("href") ?? "";
  return Number(href.slice("/admin/cafes/".length));
}

/** Every link on the page whose href starts with "/map". */
function mapLinks(root: ParentNode = document): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(
    (link) => (link.getAttribute("href") ?? "").startsWith("/map"),
  );
}

function headerCells(): Element[] {
  const header = screen.getByRole("table").querySelector("tr");
  return Array.from(header?.children ?? []);
}

/** Visible text: text content without anything hidden from assistive tech. */
function visibleText(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The fixture rule (spec "fixture facts"): on the map = eligible + coords. */
const onMap = (cafe: Cafe): boolean =>
  cafe.match_exclude === null &&
  typeof cafe.latitude === "number" &&
  Number.isFinite(cafe.latitude) &&
  typeof cafe.longitude === "number" &&
  Number.isFinite(cafe.longitude);

const NOT_ON_MAP = [37, 45, 49, 163, 268];

beforeEach(() => {
  state.search = "";
});

afterEach(() => {
  cleanup();
});

describe("criterion 4: /cafes on the fixture shows a map link exactly on the rows of mapped cafes", () => {
  it("the fixture has 47 cafes on one page and 42 of them on the map", () => {
    const fixture = loadFixture();
    expect(fixture.cafes).toHaveLength(47);
    expect(fixture.cafes.filter(onMap)).toHaveLength(42);
  });

  it('shows exactly 42 links whose href starts with "/map"', async () => {
    await openPage(loadFixture());
    expect(cafeRows()).toHaveLength(47);
    expect(mapLinks()).toHaveLength(42);
  });

  it('each map link is "/map?cafe=<id>" and sits in the row of that cafe', async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    const seen = new Set<number>();
    for (const row of cafeRows()) {
      const id = idOfRow(row);
      const links = mapLinks(row);
      const cafe = fixture.cafes.find((c) => c.id === id);
      expect(cafe, `row for ${id}`).toBeDefined();
      if (cafe && onMap(cafe)) {
        expect(links, `cafe ${id}`).toHaveLength(1);
        expect(links[0]?.getAttribute("href")).toBe(`/map?cafe=${id}`);
        seen.add(id);
      } else {
        expect(links, `cafe ${id}`).toHaveLength(0);
      }
    }
    expect(seen.size).toBe(42);
    // No map link outside the cafe rows (header, filters, paging).
    const inRows = cafeRows().flatMap((row) => mapLinks(row));
    expect(inRows).toHaveLength(mapLinks().length);
  });

  it.each(NOT_ON_MAP)(
    "the row of cafe %i contains no link to /map",
    async (id) => {
      await openPage(loadFixture());
      expect(mapLinks(rowFor(id))).toEqual([]);
    },
  );

  it("Felix Roasting (739, eligible, not work-friendly) links to /map?cafe=739 with no show=all", async () => {
    await openPage(loadFixture());
    const links = mapLinks(rowFor(739));
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/map?cafe=739"]);
  });

  it("the two 787 COFFEE rows each link to their own id", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    const twins = fixture.cafes.filter((c) => c.name === "787 COFFEE");
    expect(twins.length).toBeGreaterThan(1);
    for (const twin of twins) {
      const hrefs = mapLinks(rowFor(twin.id)).map((l) =>
        l.getAttribute("href"),
      );
      expect(hrefs).toEqual(onMap(twin) ? [`/map?cafe=${twin.id}`] : []);
    }
  });

  it("filtering the list keeps the rule: match_exclude=generic_name shows no map links", async () => {
    await openPage(loadFixture(), { match_exclude: "generic_name" });
    expect(cafeRows().length).toBeGreaterThan(0);
    expect(mapLinks()).toEqual([]);
  });

  it("on page 2 of a long list, only that page's mapped rows have links", async () => {
    const cafes = Array.from({ length: 60 }, (_, i) =>
      cafeRow({
        id: i + 1,
        name: `PAGED CAFE ${String(i + 1).padStart(2, "0")}`,
        latitude: i % 3 === 0 ? null : 40.7 + i / 1000,
        longitude: i % 3 === 0 ? null : -73.9,
        match_exclude: i % 5 === 0 ? "generic_name" : null,
      }),
    );
    await openPage(makeDataset({ cafes }), { sort: "name", page: "2" });
    const rows = cafeRows();
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      const cafe = cafes.find((c) => c.id === idOfRow(row));
      expect(cafe).toBeDefined();
      expect(mapLinks(row).map((l) => l.getAttribute("href"))).toEqual(
        cafe && onMap(cafe) ? [`/map?cafe=${cafe.id}`] : [],
      );
    }
    expect(mapLinks().length).toBe(
      rows.filter((r) => {
        const c = cafes.find((x) => x.id === idOfRow(r));
        return c !== undefined && onMap(c);
      }).length,
    );
  });

  it("rendering the same data twice gives the same links", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    const first = mapLinks().map((l) => l.getAttribute("href"));
    cleanup();
    await openPage(fixture);
    expect(mapLinks().map((l) => l.getAttribute("href"))).toEqual(first);
  });
});

const AWKWARD: Cafe[] = [
  cafeRow({
    id: 1116,
    name: "L'AVION CAFÉ",
    latitude: 40.77,
    longitude: -73.87,
  }),
  cafeRow({
    id: 593,
    name: "DAWN’S TIL DUSK",
    latitude: 40.7,
    longitude: -73.95,
  }),
  cafeRow({
    id: 695,
    name: "E&A’S BAKE N BREW",
    latitude: 40.68,
    longitude: -73.9,
  }),
  cafeRow({
    id: 2541,
    name: "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
    latitude: 40.6,
    longitude: -73.99,
  }),
  cafeRow({ id: 1086, name: "KYO", latitude: 40.72, longitude: -73.98 }),
  cafeRow({
    id: 161,
    name: "BIRCH COFFEE",
    latitude: 40.74,
    longitude: -73.99,
  }),
  cafeRow({ id: 163, name: "BIRCH COFFEE", latitude: null, longitude: null }),
  cafeRow({
    id: 9001,
    name: "CAFE\u0301 COMBINING",
    latitude: 40.71,
    longitude: -73.96,
  }),
  cafeRow({
    id: 9002,
    name: "BEAN \u2615 BAR",
    latitude: 40.71,
    longitude: -73.97,
  }),
  cafeRow({
    id: 9003,
    name: "ZERO\u200BWIDTH CAFE",
    latitude: 40.71,
    longitude: -73.98,
  }),
  cafeRow({
    id: 9004,
    name: "<b>NOT BOLD</b>",
    latitude: 40.71,
    longitude: -73.99,
  }),
  // Lone coordinates and non-finite values: never on the map.
  cafeRow({ id: 9005, name: "LONE LATITUDE", latitude: 40.7, longitude: null }),
  cafeRow({
    id: 9006,
    name: "LONE LONGITUDE",
    latitude: null,
    longitude: -73.9,
  }),
  cafeRow({
    id: 9007,
    name: "NAN CAFE",
    latitude: Number.NaN,
    longitude: -73.9,
  }),
  cafeRow({
    id: 9008,
    name: "INFINITE CAFE",
    latitude: 40.7,
    longitude: Number.POSITIVE_INFINITY,
  }),
  cafeRow({
    id: 3934,
    name: "NA",
    match_exclude: "not_a_cafe",
    match_exclude_reason: "not_a_cafe",
    latitude: 40.65,
    longitude: -73.95,
  }),
  cafeRow({
    id: 9009,
    name: "AIRPORT CAFE",
    is_airport: true,
    latitude: 40.64,
    longitude: -73.78,
  }),
  cafeRow({
    id: 9010,
    name: "WORK SPOT",
    work_friendly: true,
    latitude: 40.73,
    longitude: -73.99,
  }),
];

describe("criterion 5: each link reads 'Show on map' and is named for its cafe", () => {
  it('every map link on the fixture page has visible text "Show on map"', async () => {
    await openPage(loadFixture());
    const links = mapLinks();
    expect(links).toHaveLength(42);
    for (const link of links) {
      expect(visibleText(link)).toBe("Show on map");
    }
  });

  it("every map link's accessible name contains its cafe's name", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    for (const cafe of fixture.cafes.filter(onMap)) {
      const row = rowFor(cafe.id);
      const named = within(row).getAllByRole("link", {
        name: (accessibleName, element) =>
          element.getAttribute("href") === `/map?cafe=${cafe.id}` &&
          accessibleName.includes(cafe.name),
      });
      expect(named, `cafe ${cafe.id}`).toHaveLength(1);
    }
  });

  it("the table still has 8 column headers (no new column)", async () => {
    await openPage(loadFixture());
    expect(headerCells()).toHaveLength(8);
    expect(headerCells().map((c) => c.textContent?.trim())).toEqual([
      "Name",
      "Borough",
      "Address",
      "Category",
      "Work friendly",
      "Match exclude",
      "Conflicts",
      "Mentions",
    ]);
  });

  it("each row still has as many cells as headers", async () => {
    await openPage(loadFixture());
    for (const row of cafeRows()) {
      expect(row.children).toHaveLength(8);
    }
  });

  it("each name still links to /admin/cafes/<id>, and the map link sits in the Name cell", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    for (const cafe of fixture.cafes) {
      const nameCell = rowFor(cafe.id).children[0] as HTMLElement;
      const detail = within(nameCell)
        .getAllByRole("link")
        .filter((l) => l.getAttribute("href")?.startsWith("/admin/cafes/"));
      expect(detail).toHaveLength(1);
      expect(detail[0]?.getAttribute("href")).toBe(`/admin/cafes/${cafe.id}`);
      expect(detail[0]?.textContent).toContain(cafe.name);
      expect(mapLinks(nameCell)).toHaveLength(onMap(cafe) ? 1 : 0);
      // The map link is its own element, not nested in the name link.
      for (const link of mapLinks(nameCell)) {
        expect(link.closest('a[href*="/cafes/"]')).toBeNull();
      }
    }
  });

  it("awkward real-shaped and Unicode names: link only when on the map, named with the exact name", async () => {
    await openPage(makeDataset({ cafes: AWKWARD }));
    expect(cafeRows()).toHaveLength(AWKWARD.length);
    for (const cafe of AWKWARD) {
      const row = rowFor(cafe.id);
      const links = mapLinks(row);
      if (!onMap(cafe)) {
        expect(links, `cafe ${cafe.id}`).toEqual([]);
        continue;
      }
      expect(
        links.map((l) => l.getAttribute("href")),
        `cafe ${cafe.id}`,
      ).toEqual([`/map?cafe=${cafe.id}`]);
      expect(visibleText(links[0] as Element)).toBe("Show on map");
      const named = within(row).getAllByRole("link", {
        name: (accessibleName, element) =>
          element.getAttribute("href") === `/map?cafe=${cafe.id}` &&
          accessibleName.includes(cafe.name),
      });
      expect(named, `cafe ${cafe.id}`).toHaveLength(1);
    }
    // Names are text, never markup.
    expect(document.querySelector("b")).toBeNull();
  });

  it("the two BIRCH COFFEE rows: only the one with coordinates gets a link", async () => {
    await openPage(makeDataset({ cafes: AWKWARD }));
    expect(mapLinks(rowFor(161)).map((l) => l.getAttribute("href"))).toEqual([
      "/map?cafe=161",
    ]);
    expect(mapLinks(rowFor(163))).toEqual([]);
  });

  it("sweep: no map link on the awkward page points at a cafe the map would not show", async () => {
    await openPage(makeDataset({ cafes: AWKWARD }));
    const hrefs = mapLinks().map((l) => l.getAttribute("href"));
    const expected = AWKWARD.filter(onMap).map((c) => `/map?cafe=${c.id}`);
    expect([...hrefs].sort()).toEqual([...expected].sort());
  });
});

describe("criterion 5: the shared ShowOnMapLink component", () => {
  it("exists at web/src/components/cafes/show-on-map-link.tsx and is a server component", () => {
    const file = webPath("src", "components", "cafes", "show-on-map-link.tsx");
    expect(existsSync(file)).toBe(true);
    const source = readWeb(
      "src",
      "components",
      "cafes",
      "show-on-map-link.tsx",
    );
    expect(source).not.toMatch(/^\s*["']use client["']/m);
    expect(source).toMatch(/export\s+(function|const)\s+ShowOnMapLink\b/);
  });
});

describe("criterion 6: README documents the link", () => {
  it('the "The cafe list (`/cafes`)" section contains "Show on map"', () => {
    const readme = readWeb("README.md");
    const start = readme.indexOf("## The cafe list (`/cafes`)");
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = readme.slice(start + 3);
    const next = rest.search(/^## /m);
    const section = next < 0 ? rest : rest.slice(0, next);
    expect(section).toContain("Show on map");
    expect(section).toMatch(/\/map\?cafe=/);
  });
});
