// @vitest-environment jsdom
//
// Task 202, acceptance criteria 1 to 6: the "Show on map" link on the cafe
// detail page (`/admin/cafes/<id>`), for exactly the cafes the map shows.
//
// What these tests rely on (spec):
// - The page is the default export of `src/app/admin/cafes/[id]/page.tsx`, an async
//   server component taking `{ params, searchParams? }`, reading data through
//   `getDataset()` in `@/lib/data` and calling `notFound()` for an unknown id
//   (as the task 107 and 158 tests already do).
// - It renders task 201's `ShowOnMapLink` (link to exactly `/map?cafe=<id>`,
//   visible text "Show on map", accessible name containing the cafe name) in
//   the header block, under the h1 and above the marks; no second
//   eligibility rule. `cafeDetail`'s return shape does not change.
//
// Real data: the fixture (47 cafes, a snapshot of live `cafes`): 42 on the
// map; 37, 45, 49, 268 match-excluded with coordinates; 163 has none; 739
// (FELIX ROASTING CO.) eligible and not work-friendly; two "787 COFFEE" and
// two "GONG CHA" rows; "JOE & THE JUICE". A read-only aggregate over live
// `cafes` (2026-12-18, 4,648 rows) found 148 excluded cafes with coordinates,
// 42 eligible cafes without, no lone latitude or longitude, 119 non-ASCII
// names, names of 2 to 76 characters. The synthetic dataset below copies
// those shapes and adds what the schema allows but the data lacks (a lone
// coordinate, NaN, Infinity) plus emoji, combining and zero-width names and
// ids that are prefixes of one another (73, 739, 7390).
//
// Writes: none (a read-only page); "same load twice" is the render-twice
// test; "half-written" does not apply.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cafeDetail } from "@/lib/cafes/detail";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import { mapPoints } from "@/lib/map/map";
import { toPublicDataset } from "@/lib/public/data";
import { cafeRow, loadFixture } from "./helpers/rows";
import { readWeb } from "./helpers/repo";

vi.mock("server-only", () => ({}));

class NotFoundSignal extends Error {}

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  failure: undefined as Error | undefined,
  notFound: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => {
    if (state.failure) throw state.failure;
    return state.dataset;
  }),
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
    notFound: state.notFound,
    useRouter: () => router,
    usePathname: () => "/admin/cafes/1",
    useSearchParams: () => new URLSearchParams(),
  };
});

type SearchParams = Record<string, string | string[] | undefined>;

type DetailPage = (props: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<SearchParams>;
}) => Promise<ReactElement>;

/** Opens `/admin/cafes/<segment>`; `search` undefined omits `searchParams`. */
async function openCafe(
  dataset: Dataset,
  segment: number | string,
  search?: SearchParams,
): Promise<void> {
  cleanup();
  state.dataset = dataset;
  const page = (await import("@/app/admin/cafes/[id]/page")).default as unknown;
  const props: Parameters<DetailPage>[0] = {
    params: Promise.resolve({ id: String(segment) }),
  };
  if (search !== undefined) props.searchParams = Promise.resolve(search);
  render(await (page as DetailPage)(props));
}

/** Every link on the page whose href starts with "/map". */
function mapLinks(root: ParentNode = document): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(
    (link) => (link.getAttribute("href") ?? "").startsWith("/map"),
  );
}

function hrefs(links: readonly HTMLAnchorElement[]): (string | null)[] {
  return links.map((link) => link.getAttribute("href"));
}

/** Visible text: text content without anything hidden from assistive tech. */
function visibleText(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The rule of the spec: on the map = eligible + both coordinates finite. */
const onMap = (cafe: Cafe): boolean =>
  cafe.match_exclude === null &&
  typeof cafe.latitude === "number" &&
  Number.isFinite(cafe.latitude) &&
  typeof cafe.longitude === "number" &&
  Number.isFinite(cafe.longitude);

const NOT_ON_MAP = [37, 45, 49, 268, 163] as const;

beforeEach(() => {
  state.failure = undefined;
  state.notFound.mockReset();
  state.notFound.mockImplementation(() => {
    throw new NotFoundSignal("notFound() was called");
  });
});

afterEach(() => {
  cleanup();
});

describe("criterion 1: /admin/cafes/739 shows a 'Show on map' link to /map?cafe=739", () => {
  it('renders exactly one /map link, with href exactly "/map?cafe=739"', async () => {
    await openCafe(loadFixture(), 739);
    expect(hrefs(mapLinks())).toEqual(["/map?cafe=739"]);
  });

  it('the link has visible text "Show on map"', async () => {
    await openCafe(loadFixture(), 739);
    const [link] = mapLinks();
    expect(link).toBeDefined();
    expect(visibleText(link as Element)).toBe("Show on map");
  });

  it('the link\'s accessible name contains "FELIX ROASTING"', async () => {
    await openCafe(loadFixture(), 739);
    const named = screen.getAllByRole("link", {
      name: (accessibleName, element) =>
        element.getAttribute("href") === "/map?cafe=739" &&
        accessibleName.includes("FELIX ROASTING"),
    });
    expect(named).toHaveLength(1);
  });

  it("739 is not work-friendly, and the link still adds no show=all", async () => {
    const fixture = loadFixture();
    const felix = fixture.cafes.find((c) => c.id === 739);
    expect(felix?.work_friendly).not.toBe(true);
    await openCafe(fixture, 739);
    for (const href of hrefs(mapLinks())) {
      expect(href).not.toContain("show=");
    }
  });

  it("the link sits in the header block: after the h1, before the marks, not inside the name heading", async () => {
    await openCafe(loadFixture(), 739);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent?.trim()).toBe("FELIX ROASTING CO.");
    const [link] = mapLinks();
    expect(link).toBeDefined();
    const anchor = link as HTMLAnchorElement;
    expect(heading.contains(anchor)).toBe(false);
    expect(
      heading.compareDocumentPosition(anchor) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const categoryMark = Array.from(document.querySelectorAll("dt")).find(
      (dt) => dt.textContent?.trim() === "Category",
    );
    expect(categoryMark).toBeDefined();
    expect(
      anchor.compareDocumentPosition(categoryMark as Element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("the map link is its own anchor, not nested in another link", async () => {
    await openCafe(loadFixture(), 739);
    for (const link of mapLinks()) {
      expect(link.parentElement?.closest("a")).toBeNull();
    }
  });

  it("the 'All cafes' back link is still there", async () => {
    await openCafe(loadFixture(), 739);
    const back = screen.getAllByRole("link", { name: /All cafes/ });
    expect(hrefs(back as HTMLAnchorElement[])).toEqual(["/cafes"]);
  });
});

describe("criterion 2: cafes the map does not show have no /map link", () => {
  it.each(NOT_ON_MAP)("/admin/cafes/%i renders no link to /map", async (id) => {
    const fixture = loadFixture();
    const cafe = fixture.cafes.find((c) => c.id === id);
    expect(cafe).toBeDefined();
    expect(onMap(cafe as Cafe)).toBe(false);
    await openCafe(fixture, id);
    // The page itself rendered (not a not-found).
    expect(state.notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      (cafe as Cafe).name,
    );
    expect(mapLinks()).toEqual([]);
    expect(document.body.textContent ?? "").not.toContain("Show on map");
  });

  it("the excluded ones do have coordinates, so the exclusion alone hides the link", () => {
    const fixture = loadFixture();
    for (const id of [37, 45, 49, 268]) {
      const cafe = fixture.cafes.find((c) => c.id === id);
      expect(cafe?.match_exclude, `cafe ${id}`).not.toBeNull();
      expect(Number.isFinite(cafe?.latitude), `cafe ${id}`).toBe(true);
      expect(Number.isFinite(cafe?.longitude), `cafe ${id}`).toBe(true);
    }
  });
});

describe("criterion 3: sweep over all 47 fixture cafes", () => {
  it("has a /map link exactly for the 42 cafes in mapPoints(showAll), each to /map?cafe=<that id>", async () => {
    const fixture = loadFixture();
    expect(fixture.cafes).toHaveLength(47);
    const mapped = new Set(
      mapPoints(toPublicDataset(fixture), { showAll: true }).points.map(
        (p) => p.id,
      ),
    );
    expect(mapped.size).toBe(42);
    const linked: number[] = [];
    for (const cafe of fixture.cafes) {
      await openCafe(fixture, cafe.id);
      const found = hrefs(mapLinks());
      if (mapped.has(cafe.id)) {
        expect(found, `cafe ${cafe.id}`).toEqual([`/map?cafe=${cafe.id}`]);
        linked.push(cafe.id);
      } else {
        expect(found, `cafe ${cafe.id}`).toEqual([]);
      }
    }
    expect(linked).toHaveLength(42);
  });

  it("each link's accessible name holds its own cafe's name (duplicate names: 787 COFFEE, GONG CHA)", async () => {
    const fixture = loadFixture();
    for (const name of ["787 COFFEE", "GONG CHA", "JOE & THE JUICE"]) {
      const twins = fixture.cafes.filter((c) => c.name === name);
      expect(twins.length, name).toBeGreaterThan(0);
      for (const cafe of twins) {
        await openCafe(fixture, cafe.id);
        if (!onMap(cafe)) {
          expect(mapLinks(), `cafe ${cafe.id}`).toEqual([]);
          continue;
        }
        const named = screen.getAllByRole("link", {
          name: (accessibleName, element) =>
            element.getAttribute("href") === `/map?cafe=${cafe.id}` &&
            accessibleName.includes(cafe.name),
        });
        expect(named, `cafe ${cafe.id}`).toHaveLength(1);
      }
    }
  });

  it("rendering the same cafe twice gives the same link", async () => {
    const fixture = loadFixture();
    await openCafe(fixture, 739);
    const first = hrefs(mapLinks());
    await openCafe(fixture, 739);
    expect(hrefs(mapLinks())).toEqual(first);
  });
});

describe("criterion 4: the link is on both evidence views", () => {
  it.each<[string, SearchParams | undefined]>([
    ["no searchParams", undefined],
    ["empty searchParams", {}],
    ["view=source", { view: "source" }],
    ["view=attribute", { view: "attribute" }],
    ["view=bogus", { view: "bogus" }],
    ["view=source twice", { view: ["source", "attribute"] }],
    ["view=SOURCE", { view: "SOURCE" }],
  ])("/admin/cafes/739 with %s has the link", async (_case, search) => {
    await openCafe(loadFixture(), 739, search);
    expect(hrefs(mapLinks())).toEqual(["/map?cafe=739"]);
    expect(visibleText(mapLinks()[0] as Element)).toBe("Show on map");
  });

  it("/admin/cafes/739?view=source really is the source view and still has the link", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    const bySource = screen.getByRole("link", { name: "By source" });
    expect(bySource.getAttribute("aria-current")).toBe("page");
    expect(hrefs(mapLinks())).toEqual(["/map?cafe=739"]);
  });

  it.each(NOT_ON_MAP)(
    "/admin/cafes/%i?view=source has no /map link either",
    async (id) => {
      await openCafe(loadFixture(), id, { view: "source" });
      expect(mapLinks()).toEqual([]);
    },
  );
});

describe("criterion 5: an unknown id still calls notFound and renders no /map link", () => {
  it.each(["999999", "0739", "739.0", "+739", "-739", "abc", "", " 739"])(
    "/admin/cafes/%j calls notFound() and renders nothing with a /map link",
    async (segment) => {
      await expect(openCafe(loadFixture(), segment)).rejects.toBeInstanceOf(
        NotFoundSignal,
      );
      expect(state.notFound).toHaveBeenCalledTimes(1);
      expect(mapLinks()).toEqual([]);
    },
  );

  it("a data source problem shows the message and no /map link", async () => {
    const failure = new Error("CAFE_DATA_SOURCE is not a known source");
    failure.name = "DataSourceError";
    state.failure = failure;
    await openCafe(loadFixture(), 739);
    expect(document.body.textContent).toContain(
      "CAFE_DATA_SOURCE is not a known source",
    );
    expect(mapLinks()).toEqual([]);
  });
});

/** Synthetic cafes in shapes seen in (or allowed by) live `cafes`. */
const AWKWARD: Cafe[] = [
  cafeRow({ id: 73, name: "PREFIX 73", latitude: null, longitude: null }),
  cafeRow({ id: 739, name: "PREFIX 739", latitude: 40.74, longitude: -73.98 }),
  cafeRow({
    id: 7390,
    name: "PREFIX 7390",
    match_exclude: "generic_name",
    match_exclude_reason: "generic_name",
    latitude: 40.75,
    longitude: -73.97,
  }),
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
    id: 2541,
    name: "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
    latitude: 40.6,
    longitude: -73.99,
  }),
  cafeRow({ id: 1086, name: "KY", latitude: 40.72, longitude: -73.98 }),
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
  cafeRow({
    id: 9011,
    name: "EXCLUDED WITH EMPTY REASON",
    match_exclude: "not_a_cafe",
    match_exclude_reason: "",
    latitude: 40.73,
    longitude: -73.99,
  }),
  cafeRow({
    id: 9012,
    name: "ZERO ZERO",
    latitude: 0,
    longitude: 0,
  }),
];

describe("adversarial: awkward names, prefix ids and odd coordinates", () => {
  it("sweep: each awkward cafe has a link exactly when on the map, to its own id, named with its exact name", async () => {
    const dataset = makeDataset({ cafes: AWKWARD });
    for (const cafe of AWKWARD) {
      await openCafe(dataset, cafe.id);
      const found = mapLinks();
      if (!onMap(cafe)) {
        expect(found, `cafe ${cafe.id}`).toEqual([]);
        continue;
      }
      expect(hrefs(found), `cafe ${cafe.id}`).toEqual([`/map?cafe=${cafe.id}`]);
      expect(visibleText(found[0] as Element), `cafe ${cafe.id}`).toBe(
        "Show on map",
      );
      const named = screen.getAllByRole("link", {
        name: (accessibleName, element) =>
          element.getAttribute("href") === `/map?cafe=${cafe.id}` &&
          accessibleName.includes(cafe.name),
      });
      expect(named, `cafe ${cafe.id}`).toHaveLength(1);
    }
  });

  it("ids that prefix one another each get their own answer (73 none, 739 link, 7390 excluded)", async () => {
    const dataset = makeDataset({ cafes: AWKWARD });
    await openCafe(dataset, 73);
    expect(mapLinks()).toEqual([]);
    await openCafe(dataset, 739);
    expect(hrefs(mapLinks())).toEqual(["/map?cafe=739"]);
    await openCafe(dataset, 7390);
    expect(mapLinks()).toEqual([]);
  });

  it("a lone coordinate, NaN or Infinity never gets a link", async () => {
    const dataset = makeDataset({ cafes: AWKWARD });
    for (const id of [9005, 9006, 9007, 9008]) {
      await openCafe(dataset, id);
      expect(mapLinks(), `cafe ${id}`).toEqual([]);
    }
  });

  it("an excluded cafe with an empty reason still has no link; an airport cafe does", async () => {
    const dataset = makeDataset({ cafes: AWKWARD });
    await openCafe(dataset, 9011);
    expect(mapLinks()).toEqual([]);
    await openCafe(dataset, 9009);
    expect(hrefs(mapLinks())).toEqual(["/map?cafe=9009"]);
  });

  it("a markup-like name is text in the link's name, never markup", async () => {
    await openCafe(makeDataset({ cafes: AWKWARD }), 9004);
    expect(document.querySelector("b")).toBeNull();
    const link = mapLinks()[0];
    expect(link).toBeDefined();
    expect(within(link as HTMLElement).queryByText("NOT BOLD")).toBeNull();
  });

  it("the page agrees with mapPoints on the awkward data too", async () => {
    const dataset = makeDataset({ cafes: AWKWARD });
    const finite = AWKWARD.filter(
      (c) =>
        (c.latitude === null || Number.isFinite(c.latitude)) &&
        (c.longitude === null || Number.isFinite(c.longitude)),
    );
    const mapped = new Set(
      mapPoints(toPublicDataset(makeDataset({ cafes: finite })), {
        showAll: true,
      }).points.map((p) => p.id),
    );
    for (const cafe of finite) {
      await openCafe(dataset, cafe.id);
      expect(mapLinks().length > 0, `cafe ${cafe.id}`).toBe(
        mapped.has(cafe.id),
      );
    }
  });
});

describe("spec: one eligibility rule, cafeDetail unchanged", () => {
  it("the page uses task 201's ShowOnMapLink", () => {
    const source = readWeb("src", "app", "admin", "cafes", "[id]", "page.tsx");
    expect(source).toMatch(
      /import\s*\{[^}]*\bShowOnMapLink\b[^}]*\}\s*from\s*["']@\/components\/cafes\/show-on-map-link["']/,
    );
    expect(source).toMatch(/<ShowOnMapLink\b/);
  });

  it("the page holds no second eligibility rule or hand-built /map address", () => {
    const source = readWeb("src", "app", "admin", "cafes", "[id]", "page.tsx");
    expect(source).not.toMatch(/isFinite/);
    expect(source).not.toMatch(/["'`]\/map\?/);
    expect(source).not.toMatch(/mapHref\s*\(/);
  });

  it("cafeDetail's return shape is unchanged (cafe, mentions, sections)", () => {
    const detail = cafeDetail(loadFixture(), 739);
    expect(detail).not.toBeNull();
    expect(Object.keys(detail ?? {}).sort()).toEqual([
      "cafe",
      "mentions",
      "sections",
    ]);
    expect(Object.keys(detail?.sections ?? {}).sort()).toEqual([
      "category",
      "match_exclude",
      "other",
      "work_friendly",
    ]);
  });
});

describe("criterion 6: README documents the link on the detail page", () => {
  it('the "The cafe detail page (`/admin/cafes/<id>`)" section contains "Show on map"', () => {
    const readme = readWeb("README.md");
    const start = readme.indexOf(
      "## The cafe detail page (`/admin/cafes/<id>`)",
    );
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = readme.slice(start + 3);
    const next = rest.search(/^## /m);
    const section = next < 0 ? rest : rest.slice(0, next);
    expect(section).toContain("Show on map");
    expect(section).toMatch(/\/map\?cafe=/);
  });
});
