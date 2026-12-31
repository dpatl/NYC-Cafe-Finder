// @vitest-environment jsdom
//
// Task 464: a cafe we know nothing about suggests up to three work-friendly
// cafes near it, in its sheet (criteria 6 to 8). Which ones is tested in
// `src/lib/public/nearby.test.ts`; here `expectedNearby` works them out from the
// spec, and `expectSheet` checks that the sheet shows them and nothing else.
//
// The map is a fake and nothing is drawn: that no page is loaded, real Back,
// what the focus ring and the cards look like, the heights and sideways scroll
// need a real browser (criterion 9). Writes: none (the page only reads).
import { cleanup, fireEvent } from "@testing-library/react";
// Loads the fake link and the fake map once, before `vi.resetModules()` gives
// the page new modules.
import "maplibre-gl";
import "next/link";
import type { Metadata } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset, Mention } from "@/lib/data/types";
import { cafeSheet } from "@/lib/public/cafe-sheet";
import { toPublicDataset } from "@/lib/public/data";
import { displayName } from "@/lib/public/display-name";
import { leakedIn, loadRoute, propsFor, secretsOf } from "./helpers/cafe-page";
import {
  cafeSheetOn,
  expectSheet,
  h2,
  listOn,
  nearbyRows,
  NO_SUMMARY,
  NOTHING_KNOWN,
  oneSpace,
  seen,
} from "./helpers/cafe-sheet";
import { endGlide, fake, type FakeMap } from "./helpers/fake-maplibre";
import { arrivedAt, resetNavigation, visits } from "./helpers/home-navigation";
import { homeMap, rowIds, searchInput } from "./helpers/home-page";
import {
  grab,
  installScreen,
  isUncovered,
  PHONE,
  SCREENS,
  setScreen,
} from "./helpers/home-screen";
import {
  openApp,
  pageElement,
  propsIn,
  servedHtml,
  type OpenApp,
} from "./helpers/map-app";
import { selectedPins } from "./helpers/map-pins";
import { expectedNearby, FIXTURE_NEARBY, NEARBY } from "./helpers/nearby";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "./helpers/rows";
import { idsOn, settle, tapPin } from "./helpers/search-map";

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
vi.mock(
  "next/link",
  async () => (await import("./helpers/home-navigation")).fakeLink,
);

const fixture = deepFreeze(loadFixture());
const cafeOf = (id: number) => fixture.cafes.find((each) => each.id === id)!;
const nameOf = (id: number) => oneSpace(displayName(cafeOf(id).name));

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  state.data = fixture;
  fake.reset();
  resetNavigation("/outside-the-site");
  // Drops what the test before left to go Forward to.
  arrivedAt("/", "push");
  // A new tab: the page remembers its last place in memory (task 453).
  vi.resetModules();
  installScreen(PHONE);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Opens a cafe and checks all of its sheet. */
async function whole(data: Dataset, id: number): Promise<HTMLElement> {
  state.data = deepFreeze(data);
  const { root } = await openApp(`/cafes/${id}`);
  const shown = toPublicDataset(data);
  return expectSheet(root, cafeSheet(shown, id)!, expectedNearby(shown, id));
}

const hrefs = (sheet: HTMLElement) =>
  nearbyRows(sheet).map((row) => row.querySelector("a")!.getAttribute("href"));

// Made-up cafes ----------------------------------------------------------------

const PLACE = { latitude: 40.7081, longitude: -73.9571, borough: "Brooklyn" };
/** About 111 m for each 0.001 degrees to the north. */
const friendly = (id: number, north: number, values: Partial<Cafe> = {}) =>
  cafeRow({
    ...PLACE,
    id,
    name: `Friendly ${id}`,
    latitude: PLACE.latitude + north,
    work_friendly: true,
    ...values,
  });
const made = (
  cafes: Cafe[],
  mentions: Mention[] = [],
  viewed: Partial<Cafe> = {},
): Dataset =>
  makeDataset({
    cafes: [
      cafeRow({ ...PLACE, id: 1, name: "Nothing Known", ...viewed }),
      ...cafes,
    ],
    documents: [documentRow()],
    mentions,
    matchReviews: [],
  });

/** The longest stored name (76 characters), of cafe 2541. */
const LONG_NAME =
  "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering";

describe("criterion 6: the section", () => {
  it("2210, in the server's HTML: Devocion, then Café Miguel", async () => {
    const box = document.createElement("div");
    box.innerHTML = await servedHtml("/cafes/2210");
    document.body.append(box);
    const shown = toPublicDataset(fixture);
    const sheet = expectSheet(
      box,
      cafeSheet(shown, 2210)!,
      expectedNearby(shown, 2210),
    );
    expect(h2(sheet, NEARBY)).not.toBeNull();
    expect(hrefs(sheet)).toEqual(["/cafes/611", "/cafes/2562"]);
    const [first, second] = nearbyRows(sheet).map(seen);
    expect(first).toMatch(/^Devocion\b.*Williamsburg.*about 0\.1 miles away$/);
    expect(second).toMatch(/^Café Miguel\b.*about 0\.8 miles away$/);
  });

  it.each([611, 739, 163])("%i: no heading, no empty section", async (id) => {
    const sheet = await whole(fixture, id);
    expect(h2(sheet, NEARBY)).toBeNull();
    expect(sheet.textContent).not.toMatch(/nearby|miles? away/i);
    expect(sheet.querySelector('a[href^="/cafes/"]')).toBeNull();
  });

  it("sweep: exactly the ten fixture cafes of criterion 1 have it", async () => {
    const found: [number, (string | null)[]][] = [];
    for (const { id, match_exclude } of fixture.cafes) {
      if (match_exclude !== null) continue;
      const sheet = cafeSheetOn((await openApp(`/cafes/${id}`)).root);
      if (h2(sheet, NEARBY) !== null) found.push([id, hrefs(sheet)]);
    }
    expect(found.sort(([a], [b]) => a - b)).toEqual(
      FIXTURE_NEARBY.map(([id, ids]) => [id, ids.map((n) => `/cafes/${n}`)]),
    );
  });

  it("five in range: three rows, one with a 76-character name", async () => {
    expect(LONG_NAME).toHaveLength(76);
    const sheet = await whole(
      made([
        friendly(2, 0.009),
        friendly(3, 0.004, { name: LONG_NAME }),
        friendly(4, 0.0001),
        friendly(5, 0.012),
        friendly(6, 0.006),
      ]),
      1,
    );
    expect(hrefs(sheet)).toEqual(["/cafes/4", "/cafes/3", "/cafes/6"]);
    expect(seen(nearbyRows(sheet)[0]!)).toContain("less than 0.1 miles away");
  });

  it("the icons of what is confirmed, and a name with markup as text", async () => {
    const data = made(
      [
        friendly(2, 0.001, { name: "<img src=x onerror=alert(464)> & Co" }),
        friendly(3, 0.002, { name: "% ARABICA ☕ 茶水站" }),
      ],
      [
        mentionRow({
          cafe_id: 2,
          attributes: {
            wifi: entry("good", null),
            outlets: entry("none", null),
            noise: entry("quiet", null),
          },
        }),
      ],
    );
    const sheet = await whole(data, 1);
    expect(sheet.querySelector("img")).toBeNull();
    expect(nearbyRows(sheet)).toHaveLength(2);
  });

  it("a cafe without an area: the distance alone, with no mark before it", async () => {
    // In the Atlantic: no neighborhood is there.
    const sea = { latitude: 40.3, longitude: -73.5 };
    await whole(made([friendly(2, 0, { ...sea, borough: null })], [], sea), 1);
  });

  it("with hours, or without an address, it has its place", async () => {
    const near = [friendly(2, 0.001)];
    await whole(made(near, [], { opening_hours: "Mo-Fr 07:00-19:00" }), 1);
    const sheet = await whole(made(near, [], { address: null }), 1);
    expect(h2(sheet, NEARBY)).not.toBeNull();
    expect(h2(sheet, "Address")).toBeNull();
  });

  it("something is known, but not of working there: it is suggested still", async () => {
    const data = made(
      [friendly(2, 0.001)],
      [mentionRow({ attributes: { food: entry("full_menu", null) } })],
    );
    const sheet = await whole(data, 1);
    expect(seen(sheet)).toContain(NO_SUMMARY);
    expect(seen(sheet)).not.toContain(NOTHING_KNOWN);
    expect(hrefs(sheet)).toEqual(["/cafes/2"]);
  });

  it("title and description do not name the suggestions", async () => {
    const { generateMetadata } = await loadRoute("cafes");
    const { title, description } = (await generateMetadata!(
      propsFor("2210"),
      Promise.resolve({}),
    )) as Metadata;
    expect(title).toBe("Puerh Brooklyn teashop | NYC Cafe Finder");
    expect(description).toBe(
      "Puerh Brooklyn teashop, 174 Grand St, Brooklyn, NY 11211.",
    );
  });
});

// Criterion 7 ------------------------------------------------------------------

async function rest(map: FakeMap): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    await settle(0);
    await endGlide(map);
  }
}

async function open(address: string): Promise<{ app: OpenApp; map: FakeMap }> {
  const app = await openApp(address);
  const map = await homeMap();
  await rest(map);
  return { app, map };
}

const suggestion = (app: OpenApp, id: number): HTMLAnchorElement => {
  const link = nearbyRows(cafeSheetOn(app.root))
    .map((row) => row.querySelector("a")!)
    .find((each) => each.getAttribute("href") === `/cafes/${id}`);
  if (link === undefined) throw new Error(`Cafe ${id} is not suggested`);
  return link;
};

/** Follows a suggestion as a press does: a click focuses a link first. */
async function take(app: OpenApp, map: FakeMap, id: number): Promise<void> {
  const link = suggestion(app, id);
  link.focus();
  fireEvent.click(link);
  expect(visits.at(-1)).toMatchObject({
    href: `/cafes/${id}`,
    history: "replace",
    scroll: false,
  });
  await app.follow();
  await rest(map);
}

const address = () => window.location.pathname + window.location.search;

/** Address, sheet, pin and map are of the same cafe. */
function expectCafe({ root }: OpenApp, map: FakeMap, id: number): void {
  expect(address()).toBe(`/cafes/${id}`);
  expect(oneSpace(cafeSheetOn(root).querySelector("h1")!.textContent)).toBe(
    nameOf(id),
  );
  expect(selectedPins(map).map((pin) => pin.id)).toEqual([id]);
  expect(idsOn(map)).toContain(id);
  const { longitude, latitude } = cafeOf(id);
  expect(isUncovered(map, [longitude!, latitude!])).toBe(true);
}

/** What has to come back. */
const placeOf = ({ root }: OpenApp, map: FakeMap) => ({
  address: address(),
  text: searchInput(root).value,
  position: listOn(root).dataset.position,
  ids: rowIds(root),
  pins: idsOn(map),
  chosen: selectedPins(map).map(({ id }) => id),
  zoom: Number(map.getZoom().toFixed(2)),
  lng: Number(map.getCenter().lng.toFixed(4)),
  lat: Number(map.getCenter().lat.toFixed(4)),
});

describe("criterion 7: following a suggestion", () => {
  it.each(SCREENS)(
    "%s: list, 2210, Devocion, one Back: the list as it was",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/");
      const before = placeOf(app, map);
      const entries = window.history.length;
      await tapPin(map, 2210);
      await app.follow();
      await rest(map);
      expectCafe(app, map, 2210);

      await take(app, map, 611);
      expectCafe(app, map, 611);
      expect(window.history.length).toBe(entries + 1);
      // As from any cafe to another (task 462).
      expect(document.activeElement).toBe(
        cafeSheetOn(app.root).querySelector("h1"),
      );
      expect(h2(cafeSheetOn(app.root), NEARBY)).toBeNull();

      await app.back();
      await rest(map);
      expect(placeOf(app, map)).toEqual(before);
      expect(fake.maps).toHaveLength(1);
    },
  );

  it.each(SCREENS)(
    "%s: a list whose search leaves the suggestion out: it has its pin, only while open",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/?q=puerh");
      const before = placeOf(app, map);
      expect(before.pins).toEqual([2210]);
      await tapPin(map, 2210);
      await app.follow();
      await rest(map);
      await take(app, map, 2562);
      expectCafe(app, map, 2562);
      expect(idsOn(map)).toEqual([2210, 2562]);
      await app.back();
      await rest(map);
      expect(placeOf(app, map)).toEqual(before);
    },
  );

  it("sweep: every suggestion of the fixture, and back", async () => {
    const { app, map } = await open("/");
    const before = placeOf(app, map);
    for (const [id, nearby] of FIXTURE_NEARBY) {
      for (const next of nearby) {
        await tapPin(map, id);
        await app.follow();
        await rest(map);
        await take(app, map, next);
        expectCafe(app, map, next);
        await app.back();
        await rest(map);
        expect(placeOf(app, map), `${id} to ${next}`).toEqual(before);
      }
    }
  }, 60_000);

  it("a direct link, a suggestion, Close: `/`, around the suggestion", async () => {
    const { app, map } = await open("/cafes/2210");
    const entries = window.history.length;
    await take(app, map, 611);
    expectCafe(app, map, 611);
    fireEvent.keyDown(cafeSheetOn(app.root).querySelector("h1")!, {
      key: "Escape",
    });
    expect(visits.at(-1)).toMatchObject({ href: "/", history: "replace" });
    await app.follow();
    await rest(map);
    listOn(app.root);
    expect(rowIds(app.root)).toContain(611);
    expect(window.history.length).toBe(entries);
  });

  it("two suggestions before the first has arrived: the second, one step from the list", async () => {
    const { app, map } = await open("/");
    const before = placeOf(app, map);
    await tapPin(map, 2210);
    await app.follow();
    await rest(map);
    fireEvent.click(suggestion(app, 611));
    await take(app, map, 2562);
    expectCafe(app, map, 2562);
    await app.back();
    await rest(map);
    expect(placeOf(app, map)).toEqual(before);
  });

  it("a full sheet stays full, and starts at the top", async () => {
    const { app, map } = await open("/");
    await tapPin(map, 2210);
    await app.follow();
    await rest(map);
    fireEvent.keyDown(grab(app.root), { key: "ArrowUp" });
    const scroller = () =>
      cafeSheetOn(app.root).querySelector<HTMLElement>(
        '[class*="overflow-y-auto"]',
      )!;
    scroller().scrollTop = 240;
    fireEvent.click(suggestion(app, 611));
    await app.follow();
    await rest(map);
    expect(cafeSheetOn(app.root).dataset.position).toBe("full");
    expect(scroller().scrollTop).toBe(0);
  });

  it("with Ctrl or Cmd it is the browser's: the cafe stays", async () => {
    const { app } = await open("/cafes/2210");
    const link = suggestion(app, 611);
    // jsdom would try to load the page.
    const stop = (event: Event) => event.preventDefault();
    document.addEventListener("click", stop);
    try {
      const asked = visits.length;
      fireEvent.click(link, { ctrlKey: true });
      fireEvent.click(link, { metaKey: true });
      expect(visits).toHaveLength(asked);
      expect(address()).toBe("/cafes/2210");
    } finally {
      document.removeEventListener("click", stop);
    }
  });

  it("a row of the list still adds an entry", async () => {
    arrivedAt("/?q=devocion");
    const { app } = await open("/?q=devocion");
    fireEvent.click(listOn(app.root).querySelector('a[href="/cafes/611"]')!);
    expect(visits.at(-1)).toMatchObject({
      href: "/cafes/611",
      history: "push",
    });
  });
});

describe("criterion 8: nothing private", () => {
  it("sweep: no quote, source or creator in the ten sheets or what they are given", async () => {
    const secrets = secretsOf(fixture);
    expect(secrets.length).toBeGreaterThan(100);
    for (const [id] of FIXTURE_NEARBY) {
      const sent = propsIn(await pageElement(`/cafes/${id}`));
      const sheet = cafeSheetOn((await openApp(`/cafes/${id}`)).root);
      expect(nearbyRows(sheet).length).toBeGreaterThan(0);
      const all = oneSpace(`${sent} ${sheet.textContent} ${sheet.innerHTML}`);
      expect(leakedIn(all, secrets), `cafe ${id}`).toEqual([]);
      expect(all, `cafe ${id}`).not.toMatch(/mention|evidence|creator|quote/i);
    }
  });

  it("nor of a suggested cafe with many mentions, and no count of them", async () => {
    const mentions = Array.from({ length: 37 }, (_, i) =>
      mentionRow({
        id: 1000 + i,
        cafe_id: 2,
        evidence: "zebra quote",
        attributes: { wifi: entry("good", "zebra quote") },
      }),
    );
    state.data = deepFreeze(made([friendly(2, 0.001)], mentions));
    const sent = propsIn(await pageElement("/cafes/1"));
    const html = await servedHtml("/cafes/1");
    expect(html).toContain(NEARBY);
    expect(`${sent} ${html}`).not.toMatch(/zebra|example\.test|a test video/);
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(nearbyRows(cafeSheetOn(box)).map(seen).join()).not.toMatch(/37/);
  });
});
