// @vitest-environment jsdom
//
// Task 174: the local `/map` page (work-friendly default, show-all toggle,
// detail panel). Acceptance criteria 1 to 6, read with the owner decision of
// 2026-12-17 that heads the spec: the map is LOCAL ONLY. So:
//
// - The page loads `getDataset()` (fixture by default) and reduces it with
//   `toPublicDataset` (task 170). It never calls `getPublicDataset()`: that
//   function is replaced by a spy that throws, and every test checks it was
//   not called.
// - `/map` is an ordinary owner route (`web/src/app/map/page.tsx`) and the
//   owner nav gets a "Map" link. The fixture/live label may show (it is in
//   the layout, which these page renders do not include).
// - Criterion 5 adapted: the PAGE (layout excluded) contains no "match
//   score", "/ 100" or "Conflicts" text and no link to `/cafes`,
//   `/conflicts` or `/explore`; "fixture"/"live" and the owner nav are allowed
//   by the owner decision, so they are not checked. Swept over every fixture
//   cafe id.
// - Criterion 6 adapted: a `DataSourceError` from `getDataset()` renders the
//   owner pages' message (role "alert", the error's text) instead of the map;
//   for an unknown CAFE_DATA_SOURCE that message has no `SUPABASE_` text, and
//   the live-mode message names the owner's variable, never the anon key.
//
// Decision (the spec asked: what does /map do with a cafe id not on the
// current map?): an ELIGIBLE cafe that is not work-friendly SWITCHES the page
// to the show-all view, so its marker is on the map and its panel shows. In
// that view the "Show work-friendly only" link drops `cafe` (the cafe would
// not be on that map, and keeping it would switch straight back); for a
// work-friendly cafe it keeps `cafe`. The close link keeps the view the page
// is showing. Unknown or match-excluded ids show "Cafe not found" in the
// default view. Reason: 207 of the 211 live cafes with confirmed evidence are
// not work-friendly, and so are 10 of the 12 fixture cafes with attributes; ignoring
// them would make almost every shared detail link open an empty panel.
//
// `PublicMap` is mocked (see `helpers/map-page.tsx`): it needs WebGL. The page
// must load it with `next/dynamic` and `ssr: false`; Next 16 refuses
// `ssr: false` in a server component, so that call belongs in a small client
// file, which the source check below allows.
//
// Real data: `fixtures/dataset.json` through the real data layer: 47 cafes,
// 43 eligible, 42 with coordinates, 5 work-friendly with coordinates (ids 20,
// 22, 24, all named "787 COFFEE", 611 and 2562), cafe 163 eligible without
// coordinates or borough, 4 match-excluded (37, 45, 49, 268), 12 cafes with confirmed
// attributes (608, 417, 739, 1049, 1201, 1599, 3194, 568, 287, 1172, and the
// work-friendly 611 and 2562), every fixture
// website a bare domain (no scheme, so no website link). Live shapes are in
// `map-page-live-shaped.test.tsx`.
//
// Writes: none (a read-only page). "Same load twice": rendering the same URL
// twice gives the same page.
import { cleanup, render } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { mapHref, mapPoints } from "@/lib/map/map";
import { toPublicDataset, type PublicDataset } from "@/lib/public/data";
import {
  publicCafeProfile,
  type PublicCafeProfile,
} from "@/lib/public/profile";
import {
  bodyText,
  closeLink,
  hrefs,
  lastMapProps,
  MAP_PAGE_FILE,
  mapElement,
  mapRecord,
  resetMapRecord,
  toggleLink,
  type SearchParams,
} from "./helpers/map-page";
import { readWeb, webPath } from "./helpers/repo";
import { pageFile, routeAt } from "./helpers/routes";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));
vi.mock(
  "next/dynamic",
  async () => (await import("./helpers/map-page")).dynamicModule,
);
vi.mock(
  "@/components/map/public-map",
  async () => (await import("./helpers/map-page")).publicMapModule,
);
vi.mock("maplibre-gl", () => ({}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const spies = vi.hoisted(() => ({
  getPublicDataset: vi.fn(() => {
    throw new Error("the local /map must not call getPublicDataset()");
  }),
}));

vi.mock("@/lib/public/data", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, getPublicDataset: spies.getPublicDataset };
});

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
    usePathname: () => "/map",
    useSearchParams: () => new URLSearchParams(),
  };
});

// ------------------------------------------------------------ fixture facts

let pub: PublicDataset;
const WORK_FRIENDLY_IDS = [20, 22, 24, 611, 2562];
const MAPPED = 42;
const WITH_ATTRIBUTES = [608, 417, 739, 1049, 1201, 1599, 3194, 568, 287, 1172];
const EXCLUDED = [37, 45, 49, 268];
const NO_COORDINATES = 163;

beforeAll(() => {
  pub = toPublicDataset(loadFixture());
});

function profile(id: number): PublicCafeProfile {
  const found = publicCafeProfile(pub, id);
  if (found === null) throw new Error(`fixture cafe ${id} has no profile`);
  return found;
}

function nameOf(id: number): string {
  return pub.cafes.find((c) => c.id === id)!.name;
}

async function open(params: SearchParams = {}): Promise<string> {
  cleanup();
  resetMapRecord();
  render(await mapElement(params));
  return bodyText();
}

function featureIds(): number[] {
  const props = lastMapProps();
  expect(props, "PublicMap was not rendered").toBeDefined();
  return props!.geojson.features.map((f) => f.properties.id);
}

beforeEach(() => {
  vi.stubEnv("CAFE_DATA_SOURCE", undefined);
  spies.getPublicDataset.mockClear();
  resetMapRecord();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  expect(spies.getPublicDataset).not.toHaveBeenCalled();
});

// ------------------------------------------------------------- the fixture

describe("fixture facts these tests rely on", () => {
  it("5 work-friendly cafes with coordinates and 42 eligible with coordinates", () => {
    expect(mapPoints(pub, { showAll: false }).points.map((p) => p.id)).toEqual(
      WORK_FRIENDLY_IDS,
    );
    expect(mapPoints(pub, { showAll: true }).counts.mapped).toBe(MAPPED);
  });

  it("every cafe with attributes is eligible and not work-friendly", () => {
    for (const id of WITH_ATTRIBUTES) {
      expect(profile(id).attributes.length, String(id)).toBeGreaterThan(0);
      expect(profile(id).workFriendly === true, String(id)).toBe(false);
    }
  });
});

// ------------------------------------------------------------- criterion 1

describe("criterion 1: /map shows the work-friendly count and passes that many features", () => {
  it("passes the 5 fixture work-friendly cafes with coordinates to PublicMap", async () => {
    await open();
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
    expect(mapRecord().props.length).toBeGreaterThan(0);
  });

  it('says "5 work-friendly cafes"', async () => {
    const text = await open();
    expect(text).toMatch(/(^|\D)5 work-friendly cafes\b/i);
  });

  it('the toggle reads "Show all 42 cafes" and links to /map?show=all', async () => {
    await open();
    const link = toggleLink();
    expect(link.textContent?.replace(/\s+/g, " ")).toMatch(
      /show all 42 cafes/i,
    );
    expect(link.getAttribute("href")).toBe("/map?show=all");
  });

  it("the features are GeoJSON points in [lng, lat] order", async () => {
    await open();
    for (const feature of lastMapProps()!.geojson.features) {
      const cafe = pub.cafes.find((c) => c.id === feature.properties.id)!;
      expect(feature.geometry).toEqual({
        type: "Point",
        coordinates: [cafe.longitude, cafe.latitude],
      });
    }
  });

  it("no cafe is selected and a click goes to /map?cafe=<id>", async () => {
    await open();
    const props = lastMapProps()!;
    expect(props.selectedId).toBeNull();
    expect(props.onSelectHref(22)).toBe("/map?cafe=22");
    expect(props.onSelectHref(22)).toBe(
      mapHref({ showAll: false, cafeId: 22 }),
    );
  });

  it("has a heading", async () => {
    await open();
    const heading = document.querySelector("h1");
    expect(heading?.textContent?.trim()).not.toBe("");
  });

  it("shows no detail panel and no close link without a cafe", async () => {
    const text = await open();
    expect(closeLink()).toBeUndefined();
    expect(text).not.toMatch(/cafe not found/i);
  });

  it("the same URL renders the same page twice", async () => {
    await open({ show: "all", cafe: "739" });
    const first = document.body.innerHTML;
    await open({ show: "all", cafe: "739" });
    expect(document.body.innerHTML).toBe(first);
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: /map?show=all", () => {
  it("passes the 42 eligible cafes with coordinates, sorted by id", async () => {
    await open({ show: "all" });
    const ids = featureIds();
    expect(ids).toHaveLength(MAPPED);
    expect(ids).toEqual(
      mapPoints(pub, { showAll: true }).points.map((p) => p.id),
    );
  });

  it("never passes a match-excluded cafe or the cafe without coordinates", async () => {
    await open({ show: "all" });
    const ids = featureIds();
    for (const id of [...EXCLUDED, NO_COORDINATES]) {
      expect(ids).not.toContain(id);
    }
  });

  it('the toggle reads "Show work-friendly only" and links to /map', async () => {
    await open({ show: "all" });
    const link = toggleLink();
    expect(link.textContent).toMatch(/show work-friendly only/i);
    expect(link.getAttribute("href")).toBe("/map");
  });

  it("the page says it is showing 42 cafes", async () => {
    const text = await open({ show: "all" });
    expect(text).toMatch(/(^|\D)42 cafes\b/i);
  });

  it("the toggle's text differs between the two views (state is said in words)", async () => {
    await open();
    const off = toggleLink().textContent;
    await open({ show: "all" });
    expect(toggleLink().textContent).not.toBe(off);
  });

  it("a click goes to /map?show=all&cafe=<id>", async () => {
    await open({ show: "all" });
    expect(lastMapProps()!.onSelectHref(739)).toBe(
      mapHref({ showAll: true, cafeId: 739 }),
    );
  });
});

// ------------------------------------------------------------- criterion 3

/** Every attribute and quote of the profile is on the page. */
function expectPanel(p: PublicCafeProfile): void {
  const text = bodyText();
  expect(text).toContain(p.name);
  if (p.address !== null) expect(text).toContain(p.address);
  if (p.borough !== null) expect(text).toContain(p.borough);
  for (const attribute of p.attributes) {
    expect(text, attribute.key).toContain(attribute.label);
    for (const quote of attribute.quotes) {
      expect(text, `${attribute.key} quote`).toContain(
        quote.text.replace(/\s+/g, " ").trim(),
      );
      const links = Array.from(document.querySelectorAll("a")).filter(
        (a) => a.getAttribute("href") === quote.sourceUrl,
      );
      expect(
        links.length,
        `${attribute.key} -> ${quote.sourceUrl}`,
      ).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.getAttribute("rel") ?? "").toContain("noopener");
      }
      if (
        quote.publishedAt !== null &&
        !Number.isNaN(Date.parse(quote.publishedAt))
      ) {
        expect(
          document.querySelector(`time[datetime="${quote.publishedAt}"]`),
          `date ${quote.publishedAt}`,
        ).not.toBeNull();
      }
    }
  }
}

describe("criterion 3: /map?cafe=<id> renders the detail panel", () => {
  it.each(WITH_ATTRIBUTES)(
    "show=all&cafe=%i: every attribute, quote, source link and date of publicCafeProfile",
    async (id) => {
      await open({ show: "all", cafe: String(id) });
      expectPanel(profile(id));
    },
  );

  it("show=all&cafe=739: the close link drops cafe and keeps show", async () => {
    await open({ show: "all", cafe: "739" });
    expect(closeLink()?.getAttribute("href")).toBe("/map?show=all");
  });

  it("cafe=20 (work-friendly): the close link is /map", async () => {
    await open({ cafe: "20" });
    expect(closeLink()?.getAttribute("href")).toBe("/map");
  });

  it("show=all&cafe=739: PublicMap gets selectedId 739", async () => {
    await open({ show: "all", cafe: "739" });
    expect(lastMapProps()!.selectedId).toBe(739);
  });

  it("cafe=20: the panel is cafe 20's, not the other two cafes named 787 COFFEE", async () => {
    const text = await open({ cafe: "20" });
    expect(nameOf(20)).toBe(nameOf(22));
    const at = (id: number) => pub.cafes.find((c) => c.id === id)!.address!;
    expect(text).toContain(at(20));
    expect(text).not.toContain(at(22));
    expect(text).not.toContain(at(24));
    expect(lastMapProps()!.selectedId).toBe(20);
  });

  it("cafe=20 stays in the work-friendly view; its toggle keeps cafe", async () => {
    await open({ cafe: "20" });
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
    expect(toggleLink().getAttribute("href")).toBe("/map?show=all&cafe=20");
  });

  it("show=all&cafe=20: 'Show work-friendly only' keeps cafe (it is on that map)", async () => {
    await open({ show: "all", cafe: "20" });
    expect(toggleLink().getAttribute("href")).toBe("/map?cafe=20");
  });

  it("the panel comes after the map in the page (it stacks under it on a phone)", async () => {
    await open({ show: "all", cafe: "739" });
    const map = document.querySelector('[data-testid="public-map"]')!;
    const heading = Array.from(document.querySelectorAll("h1, h2, h3")).find(
      (h) => h.textContent?.includes(nameOf(739)),
    );
    expect(heading, "a heading with the cafe's name").toBeDefined();
    expect(
      map.compareDocumentPosition(heading!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("a website is a link only when the profile has a safe one (fixture sites are bare domains)", async () => {
    await open({ show: "all", cafe: "739" });
    expect(profile(739).website).toBeNull();
    const site = pub.cafes.find((c) => c.id === 739)!.website!;
    expect(hrefs().some((h) => h.includes(site))).toBe(false);
  });

  it("cafe=163 (eligible, no coordinates, no borough): panel shows, no 'null' or 'undefined' text", async () => {
    const text = await open({ show: "all", cafe: String(NO_COORDINATES) });
    expect(text).toContain(nameOf(NO_COORDINATES));
    expect(text).not.toMatch(/cafe not found/i);
    expect(text).not.toMatch(/\bnull\b|\bundefined\b|NaN/);
  });

  it("a cafe with no attributes still gets a panel with its name and no 'null' text", async () => {
    const text = await open({ cafe: "24" });
    expect(text).toContain(pub.cafes.find((c) => c.id === 24)!.address!);
    expect(text).not.toMatch(/\bnull\b|\bundefined\b|NaN/);
  });
});

// ----------------------------------------- decision: a cafe not on the map

describe("decision: an eligible cafe not on the default map switches to show-all", () => {
  it.each(WITH_ATTRIBUTES)(
    "cafe=%i without show: all 42 features, the cafe selected, its panel shown",
    async (id) => {
      await open({ cafe: String(id) });
      expect(featureIds()).toHaveLength(MAPPED);
      expect(featureIds()).toContain(id);
      expect(lastMapProps()!.selectedId).toBe(id);
      expectPanel(profile(id));
    },
  );

  it("cafe=739 without show: the toggle says 'Show work-friendly only' and drops cafe", async () => {
    await open({ cafe: "739" });
    const link = toggleLink();
    expect(link.textContent).toMatch(/show work-friendly only/i);
    expect(link.getAttribute("href")).toBe("/map");
  });

  it("show=all&cafe=739: 'Show work-friendly only' drops cafe (739 is not on that map)", async () => {
    await open({ show: "all", cafe: "739" });
    expect(toggleLink().getAttribute("href")).toBe("/map");
  });

  it("cafe=739 without show: the close link keeps the show-all view", async () => {
    await open({ cafe: "739" });
    expect(closeLink()?.getAttribute("href")).toBe("/map?show=all");
  });

  it("cafe=739 without show: a click on another cafe stays in show-all", async () => {
    await open({ cafe: "739" });
    expect(lastMapProps()!.onSelectHref(608)).toBe("/map?show=all&cafe=608");
  });

  it("sweep: every fixture cafe on the show-all map, opened without show, has its marker on the map", async () => {
    const missing: number[] = [];
    for (const { id } of mapPoints(pub, { showAll: true }).points) {
      await open({ cafe: String(id) });
      const props = lastMapProps()!;
      if (
        props.selectedId !== id ||
        !props.geojson.features.some((f) => f.properties.id === id)
      ) {
        missing.push(id);
      }
    }
    expect(missing).toEqual([]);
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: unknown ids and bad values", () => {
  it('cafe=999999999 renders "Cafe not found" in the default view', async () => {
    const text = await open({ cafe: "999999999" });
    expect(text).toMatch(/cafe not found/i);
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
    expect(lastMapProps()!.selectedId).toBeNull();
  });

  it("cafe=999999999 shows no panel content: no fixture cafe name, no source link", async () => {
    const text = await open({ cafe: "999999999" });
    for (const cafe of pub.cafes) expect(text).not.toContain(cafe.name);
    expect(hrefs().filter((h) => /^https?:/.test(h))).toEqual([]);
  });

  it('show=all&cafe=999999999 renders "Cafe not found" with the 42 features', async () => {
    const text = await open({ show: "all", cafe: "999999999" });
    expect(text).toMatch(/cafe not found/i);
    expect(featureIds()).toHaveLength(MAPPED);
  });

  it.each(EXCLUDED)(
    'match-excluded cafe=%i renders "Cafe not found" and not its name',
    async (id) => {
      const text = await open({ show: "all", cafe: String(id) });
      expect(text).toMatch(/cafe not found/i);
      expect(text).not.toContain(nameOf(id));
      expect(lastMapProps()!.selectedId).toBeNull();
    },
  );

  it.each([
    ["bogus"],
    ["ALL"],
    ["All"],
    [" all"],
    ["all "],
    [""],
    ["all\u200b"],
    ["1"],
    ["true"],
  ])("show=%j renders the default view", async (show) => {
    await open({ show });
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
    expect(toggleLink().getAttribute("href")).toBe("/map?show=all");
  });

  it("show given twice (an array) renders the default view", async () => {
    await open({ show: ["all", "all"] });
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
  });

  it.each([
    ["0"],
    ["-739"],
    ["abc"],
    [""],
    ["   "],
    ["7.39"],
    ["739abc"],
    ["1e3"],
    ["0x2e3"],
    ["٧٣٩"],
    ["99999999999999999999999"],
  ])(
    "cafe=%j is not a cafe id: default view, nothing selected, no panel",
    async (cafe) => {
      const text = await open({ cafe });
      expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
      expect(lastMapProps()!.selectedId).toBeNull();
      expect(closeLink()).toBeUndefined();
      for (const id of WITH_ATTRIBUTES) expect(text).not.toContain(nameOf(id));
    },
  );

  it("cafe given twice (an array) selects nothing", async () => {
    await open({ cafe: ["739", "608"] });
    expect(lastMapProps()!.selectedId).toBeNull();
    expect(closeLink()).toBeUndefined();
  });

  it("unknown query keys are ignored", async () => {
    await open({ page: "2", sort: "score", tab: "identity_doubt" });
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
  });
});

// ------------------------------------------------- criterion 5 (adapted)

describe("criterion 5 (adapted to the owner decision): no owner-only content in the map page", () => {
  const FORBIDDEN_TEXT: RegExp[] = [
    /match score/i,
    /\/ 100/,
    /\bConflicts\b/,
    /needs review/i,
    /match_/i,
  ];
  const FORBIDDEN_LINK = /^\/(cafes|conflicts|explore)(\/|\?|$)/;

  function problems(label: string): string[] {
    const text = bodyText();
    const html = document.body.innerHTML;
    const out: string[] = [];
    for (const pattern of FORBIDDEN_TEXT) {
      if (pattern.test(text)) out.push(`${label}: text ${pattern}`);
    }
    if (html.includes("SUPABASE_")) out.push(`${label}: SUPABASE_`);
    for (const href of hrefs()) {
      if (FORBIDDEN_LINK.test(href)) out.push(`${label}: link ${href}`);
      // Every link is a /map URL or an http(s) source; a bare domain would
      // become a relative link on this site.
      if (!/^\/map(\?|$)/.test(href) && !/^https?:\/\//i.test(href)) {
        out.push(`${label}: odd link ${href}`);
      }
    }
    return out;
  }

  it("sweep: /map, /map?show=all and show=all&cafe=<id> for every fixture cafe", async () => {
    const found: string[] = [];
    await open();
    found.push(...problems("/map"));
    await open({ show: "all" });
    found.push(...problems("/map?show=all"));
    for (const cafe of pub.cafes) {
      await open({ show: "all", cafe: String(cafe.id) });
      found.push(...problems(`cafe ${cafe.id}`));
    }
    expect(found).toEqual([]);
  });

  it("the owner nav has exactly one 'Map' link to /map", async () => {
    const layout = (await import("@/app/layout")).default as unknown as (p: {
      children: null;
    }) => Promise<import("react").ReactElement>;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const markup = renderToStaticMarkup(await layout({ children: null }));
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const nav = doc.querySelector("nav");
    const links = Array.from(nav?.querySelectorAll("a") ?? []).filter(
      (a) => a.getAttribute("href") === "/map",
    );
    expect(links).toHaveLength(1);
    expect(links[0]!.textContent?.trim()).toBe("Map");
    for (const route of ["/cafes", "/conflicts", "/explore"]) {
      expect(
        Array.from(nav?.querySelectorAll("a") ?? []).some(
          (a) => a.getAttribute("href") === route,
        ),
        route,
      ).toBe(true);
    }
  });
});

// ------------------------------------------------- criterion 6 (adapted)

describe("criterion 6 (adapted): a DataSourceError from getDataset() renders the owner message", () => {
  async function openFresh(params: SearchParams = {}): Promise<string> {
    vi.resetModules();
    return await open(params);
  }

  it("an unknown CAFE_DATA_SOURCE: an alert with the message, no map, no SUPABASE_ text", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    const text = await openFresh({ show: "all", cafe: "739" });
    const alert = document.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("CAFE_DATA_SOURCE");
    expect(alert!.textContent).toContain("bogus");
    expect(lastMapProps()).toBeUndefined();
    expect(text).not.toContain(nameOf(739));
    expect(document.body.innerHTML).not.toContain("SUPABASE_");
    expect(text).not.toMatch(/\s+at .+\(.+:\d+:\d+\)/);
  });

  it("live mode without the key: the owner message (server key), never the anon key", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVER_KEY", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    const text = await openFresh();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(text).toContain("SUPABASE_SERVER_KEY");
    expect(text).not.toContain("SUPABASE_ANON_KEY");
    expect(lastMapProps()).toBeUndefined();
  });

  it("the fixture loads again once the source is fixed (no failure is kept)", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    await openFresh();
    vi.stubEnv("CAFE_DATA_SOURCE", "fixture");
    await open();
    expect(featureIds()).toEqual(WORK_FRIENDLY_IDS);
  });
});

// ---------------------------------------------- page source and wiring

function sourceFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("spec: how the page is built", () => {
  it("the page is web/src/app/map/page.tsx and is force-dynamic", () => {
    const source = readFileSync(MAP_PAGE_FILE, "utf8");
    expect(source).toMatch(
      /export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/,
    );
  });

  // Amended by task 461 (was: no route group at all): `/` and /cafes/<id> are
  // in one now, for the map they share.
  it("there is no (public) route group (owner decision), and /map is in none", () => {
    expect(readdirSync(webPath("src", "app"))).not.toContain("(public)");
    expect(pageFile("/map")).toBe("src/app/map/page.tsx");
    expect(routeAt("/map").layouts).toEqual([]);
  });

  it("the map's files use getDataset and toPublicDataset, never getPublicDataset or the anon key", () => {
    const files = [
      ...sourceFiles(webPath("src", "app", "map")),
      ...sourceFiles(webPath("src", "components", "map")),
    ];
    const all = files.map((f) => readFileSync(f, "utf8")).join("\n");
    expect(all).toContain("getDataset");
    expect(all).toContain("toPublicDataset");
    expect(all).not.toContain("getPublicDataset");
    expect(all).not.toContain("SUPABASE_ANON_KEY");
  });

  it("PublicMap is loaded with next/dynamic and ssr: false from a client file", () => {
    const files = [
      ...sourceFiles(webPath("src", "app", "map")),
      ...sourceFiles(webPath("src", "components")),
    ].filter((f) => !f.endsWith("public-map.tsx"));
    const loaders = files.filter((f) => {
      const s = readFileSync(f, "utf8");
      return (
        /from\s+["']next\/dynamic["']/.test(s) &&
        /ssr\s*:\s*false/.test(s) &&
        /components\/map\/public-map/.test(s)
      );
    });
    expect(loaders.length, "a file loading public-map with ssr: false").toBe(1);
    const loader = readFileSync(loaders[0]!, "utf8");
    // Next 16 rejects `ssr: false` in a server component.
    expect(loader).toMatch(/^\s*["']use client["'];?\s*$/m);
  });

  it("the page passed through next/dynamic with ssr: false when rendered", async () => {
    await open();
    expect(mapRecord().dynamicOptions).toContainEqual(
      expect.objectContaining({ ssr: false }),
    );
  });

  it("web/README.md documents /map and its show and cafe parameters", () => {
    const readme = readWeb("README.md");
    for (const text of ["/map", "show=all", "cafe="]) {
      expect(readme.includes(text), `README mentions ${text}`).toBe(true);
    }
  });
});
