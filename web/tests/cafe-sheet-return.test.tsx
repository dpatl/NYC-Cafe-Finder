// @vitest-environment jsdom
//
// Task 462: Close and Back return to the same list, map position and focus
// (criteria 1, 4, 5, 7 and 9, and what a fake map can say of 2, 3, 6 and 8).
//
// The pages come and go as in Next (`helpers/map-app.tsx`), and Back and Forward
// give their address as late as Next does (`travelLate`). Nothing is drawn: the
// real camera, native scrolling, a browser's own focus rules (`inert`, Tab, the
// ring) and page loads need a real browser (criteria 2 to 6, 8 and 10).
//
// Fixed here, where the spec leaves it open:
// - A row that is in view but not drawn (after the first 30) is not "in the
//   list": the focus goes to the heading, and no rows are added for it.
// - From cafe A to cafe B by a pin, the focus ends on the row of B, the cafe that
//   was closed.
// - The spec's `/` after a direct link and Close may be any working list at the
//   path `/` when the cafe was reloaded, as the entry before is then unknown.
// Left open: the focus after Forward, and after Close on a direct link whether it
// is on that cafe's row or the heading.
//
// Real data (read-only select on `cafes`): helpers/opening-area-cafes.ts, with
// the fixture's own rows. Writes: none (the page only reads).
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
// Loads the fake link and the fake map once, before `vi.resetModules()` gives
// the page new modules.
import "maplibre-gl";
import "next/link";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { displayName } from "@/lib/public/display-name";
import { cafeSheetOn, isShown, listOn, oneSpace } from "./helpers/cafe-sheet";
import {
  endGlide,
  fake,
  stepGlide,
  type FakeMap,
} from "./helpers/fake-maplibre";
import {
  arrivedAt,
  resetNavigation,
  travelArrived,
  travelLate,
  visits,
} from "./helpers/home-navigation";
import {
  homeMap,
  OPENING,
  rowIds,
  searchInput,
  sheetHeader,
} from "./helpers/home-page";
import {
  beside,
  cafeHeights,
  changeScreen,
  DESKTOP,
  grab,
  installScreen,
  isUncovered,
  PHONE,
  reachOf,
  restAt,
  SCREENS,
  setScreen,
  type Point,
} from "./helpers/home-screen";
import { openApp, servedHtml, type OpenApp } from "./helpers/map-app";
import { selectedPins } from "./helpers/map-pins";
import { OPENING_AREA_CAFES } from "./helpers/opening-area-cafes";
import {
  cafeRow,
  deepFreeze,
  entry,
  loadFixture,
  mentionRow,
} from "./helpers/rows";
import {
  idsOn,
  liveMaps,
  reduceMotion,
  settle,
  tapPin,
} from "./helpers/search-map";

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

const fixture = loadFixture();
const known = new Set(fixture.cafes.map(({ id }) => id));
/**
 * Made up: the search of criterion 3 matches no cafe of the fixture, so without
 * them there would be nothing to open there.
 */
const QUIET_WITH_OUTLETS = [
  [9481, "QUIET ONE", -73.9571, 40.7131],
  [9482, "QUIET TWO", -73.9602, 40.7152],
  [9483, "QUIET THREE", -73.9549, 40.7113],
] as const;
/** The fixture, with every live cafe around the opening place. */
const data: Dataset = deepFreeze({
  ...fixture,
  cafes: [
    ...fixture.cafes,
    ...OPENING_AREA_CAFES.filter(({ id }) => !known.has(id)),
    ...QUIET_WITH_OUTLETS.map(([id, name, longitude, latitude]) =>
      cafeRow({ id, name, borough: "Brooklyn", longitude, latitude }),
    ),
  ],
  mentions: [
    ...fixture.mentions,
    ...QUIET_WITH_OUTLETS.map(([id]) =>
      mentionRow({
        id: 900_000 + id,
        document_id: fixture.documents[0]!.id,
        cafe_id: id,
        attributes: {
          noise: entry("quiet", null),
          outlets: entry("many", null),
        },
      }),
    ),
  ],
});
const cafeOf = (id: number) => data.cafes.find((each) => each.id === id)!;
const pointOf = (id: number): Point => [
  cafeOf(id).longitude!,
  cafeOf(id).latitude!,
];
const nameOf = (id: number) => oneSpace(displayName(cafeOf(id).name));

/** The history entry before the site: whoever comes here has left it. */
const OUTSIDE = "/outside-the-site";
const WILLIAMSBURG = "/?q=quiet+cafe+with+outlets+in+Williamsburg";

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  state.data = data;
  fake.reset();
  resetNavigation(OUTSIDE);
  arrivedAt("/", "push");
  // A new tab: the page remembers its last place in memory (task 453).
  vi.resetModules();
  installScreen(PHONE);
  travelLate();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Opening, reading and leaving -------------------------------------------------

/** Lets effects, the sheet's measuring and the map's move run to their end. */
async function rest(map: FakeMap): Promise<void> {
  await settle(0);
  await endGlide(map);
  await settle(0);
  await endGlide(map);
}

async function open(address: string): Promise<{ app: OpenApp; map: FakeMap }> {
  const app = await openApp(address);
  const map = await homeMap();
  await rest(map);
  return { app, map };
}

const address = () => window.location.pathname + window.location.search;
const chosen = (map: FakeMap) => selectedPins(map).map(({ id }) => id);
const nameShown = (root: HTMLElement): string =>
  oneSpace(cafeSheetOn(root).querySelector("h1")!.textContent);

/** Address, sheet and pin are of the same cafe. */
function expectCafe(app: OpenApp, map: FakeMap, id: number): void {
  expect(address()).toBe(`/cafes/${id}`);
  expect(nameShown(app.root)).toBe(nameOf(id));
  expect(chosen(map)).toEqual([id]);
}

function expectList(app: OpenApp, map: FakeMap, at: string): void {
  expect(address()).toBe(at);
  listOn(app.root);
  expect(chosen(map)).toEqual([]);
}

function rowOf(root: HTMLElement, id: number): HTMLAnchorElement {
  const row = listOn(root).querySelector<HTMLAnchorElement>(
    `a[href="/cafes/${id}"]`,
  );
  if (row === null) throw new Error(`No row for cafe ${id}`);
  return row;
}

/** Opens a cafe as a press on its row does: a click focuses a link first. */
async function openRow(app: OpenApp, map: FakeMap, id: number): Promise<void> {
  const row = rowOf(app.root, id);
  row.focus();
  fireEvent.click(row);
  await app.follow();
  await rest(map);
}

async function openPin(app: OpenApp, map: FakeMap, id: number): Promise<void> {
  await tapPin(map, id);
  await app.follow();
  await rest(map);
}

function closeOf(root: HTMLElement): HTMLElement {
  const sheet = within(cafeSheetOn(root));
  return (
    sheet.queryByRole("button", { name: /^Close/ }) ??
    sheet.getByRole("link", { name: /^Close/ })
  );
}

const headingOfCafe = (root: HTMLElement) =>
  cafeSheetOn(root).querySelector("h1")!;
const headingOfList = (root: HTMLElement) =>
  listOn(root).querySelector<HTMLElement>("h2")!;

const pressEscape = (on: Element) =>
  fireEvent.keyDown(on, { key: "Escape", code: "Escape" });

/** The ways from a cafe to the list. */
const WAYS = [
  ["Back", (app: OpenApp) => app.back()],
  [
    "Close",
    async (app: OpenApp) => {
      fireEvent.click(closeOf(app.root));
      await app.follow();
    },
  ],
  [
    "Escape",
    async (app: OpenApp) => {
      pressEscape(headingOfCafe(app.root));
      await app.follow();
    },
  ],
] as const;
const SCREENS_AND_WAYS = SCREENS.flatMap(([screen, size]) =>
  WAYS.map(([way, leave]) => [screen, way, size, leave] as const),
);

/** The part of a sheet that scrolls, under the header. */
function scrollerOf(sheet: HTMLElement): HTMLElement {
  const found = [...sheet.children].find((each) =>
    /\boverflow-y-auto\b/.test(each.className),
  );
  if (found === undefined) throw new Error("The sheet has no scrolling part");
  return found as HTMLElement;
}

function scrollTo(sheet: HTMLElement, top: number): void {
  const part = scrollerOf(sheet);
  part.scrollTop = top;
  fireEvent.scroll(part);
}

/** Everything that has to come back, as a visitor and the map have it. */
function placeOf({ root }: OpenApp, map: FakeMap) {
  const list = listOn(root);
  return {
    address: address(),
    text: searchInput(root).value,
    chips: [
      ...root.querySelectorAll('[role="group"][aria-label="Filters"] button'),
    ].map((chip) => [
      oneSpace(chip.textContent),
      chip.getAttribute("aria-pressed"),
    ]),
    position: list.dataset.position,
    header: sheetHeader(root),
    ids: rowIds(root),
    scroll: scrollerOf(list).scrollTop,
    pins: idsOn(map),
    center: map.getCenter(),
    zoom: map.getZoom(),
  };
}

/** Criterion 2: the center within 5px, the zoom within 0.01, the rest equal. */
function expectPlace(
  app: OpenApp,
  map: FakeMap,
  { center, zoom, ...before }: ReturnType<typeof placeOf>,
): void {
  const { center: now, zoom: zoomNow, ...after } = placeOf(app, map);
  const [from, to] = [map.project(center), map.project(now)];
  expect(
    Math.hypot(from.x - to.x, from.y - to.y),
    "px between the center before and now",
  ).toBeLessThan(5);
  expect(Math.abs(zoomNow - zoom), "zoom").toBeLessThan(0.01);
  expect(after).toEqual(before);
  expect(chosen(map)).toEqual([]);
}

/** The list is the cafes in the uncovered part of the map, up to 30 of them. */
function expectListOfMap(app: OpenApp, map: FakeMap, position = "half"): void {
  const inView = idsOn(map).filter((id) =>
    isUncovered(map, pointOf(id), position),
  );
  const ids = rowIds(app.root);
  expect(ids).toHaveLength(Math.min(30, inView.length));
  expect(inView).toEqual(expect.arrayContaining(ids));
}

/** The visitor's hand leaves the map elsewhere. */
const panAway = (map: FakeMap) =>
  act(async () => void map.jumpTo({ center: [-73.95, 40.68], zoom: 13.2 }));

const button = (root: HTMLElement, name: string | RegExp) =>
  within(listOn(root)).getByRole("button", { name });

/** Panned and zoomed out, 60 rows asked for, scrolled by about 9 rows. */
async function useList(app: OpenApp, map: FakeMap): Promise<void> {
  await restAt(map, beside(35, -25), 14.6);
  await settle(0);
  fireEvent.click(button(app.root, "Show 30 more"));
  await waitFor(() => expect(rowIds(app.root).length).toBeGreaterThan(30));
  scrollTo(listOn(app.root), 830);
}

// Tests ------------------------------------------------------------------------

describe("criterion 1: one rule for history", () => {
  it.each(SCREENS)(
    "%s: list, cafe A, cafe B, Back: the list",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/");
      const entries = window.history.length;
      await tapPin(map, 611);
      expect(visits.at(-1)).toMatchObject({
        href: "/cafes/611",
        history: "push",
      });
      await app.follow();
      await rest(map);
      expect(window.history.length).toBe(entries + 1);

      await tapPin(map, 287);
      expect(visits.at(-1)).toMatchObject({
        href: "/cafes/287",
        history: "replace",
        scroll: false,
      });
      await app.follow();
      await rest(map);
      expectCafe(app, map, 287);
      expect(window.history.length).toBe(entries + 1);

      await app.back();
      await rest(map);
      expectList(app, map, "/");
    },
  );

  it("sweep: through every mapped cafe of the fixture, one step back", async () => {
    const { app, map } = await open("/");
    const ids = idsOn(map).filter((id) => known.has(id));
    const before = placeOf(app, map);
    expect(ids).toHaveLength(42);
    for (const id of ids) {
      await openPin(app, map, id);
      expectCafe(app, map, id);
    }
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  }, 60_000);

  it.each(WAYS.filter(([way]) => way !== "Back"))(
    "list, cafe, %s, Forward: the cafe, and once more",
    async (_way, leave) => {
      const { app, map } = await open("/?q=devocion");
      await openRow(app, map, 611);
      const [asked, entries] = [visits.length, window.history.length];
      for (let i = 0; i < 2; i += 1) {
        await leave(app);
        await rest(map);
        expectList(app, map, "/?q=devocion");
        // It went back: no page was asked for, no entry was made.
        expect(visits).toHaveLength(asked);
        await app.forward();
        await rest(map);
        expectCafe(app, map, 611);
        expect(isUncovered(map, pointOf(611))).toBe(true);
      }
      expect(window.history.length).toBe(entries);
      expect(fake.maps).toHaveLength(1);
    },
  );

  it("Close from the second cafe goes back too", async () => {
    const { app, map } = await open("/?with=outlets");
    const [first, second] = idsOn(map);
    await openPin(app, map, first!);
    await openPin(app, map, second!);
    const asked = visits.length;
    fireEvent.click(closeOf(app.root));
    await app.follow();
    await rest(map);
    expectList(app, map, "/?with=outlets");
    expect(visits).toHaveLength(asked);
    await app.forward();
    await rest(map);
    expectCafe(app, map, second!);
  });

  it.each(SCREENS_AND_WAYS.filter(([, way]) => way !== "Back"))(
    "%s, a direct cafe, %s: `/` in its place, and the map stays",
    async (_screen, _way, size, leave) => {
      setScreen(size);
      const { app, map } = await open("/cafes/611");
      const entries = window.history.length;
      const [center, zoom] = [map.getCenter(), map.getZoom()];
      const moves = map.cameraCalls().length;
      await leave(app);
      // Asked of the router: the address alone would leave the cafe's page.
      expect(visits.at(-1)).toMatchObject({ href: "/", history: "replace" });
      await rest(map);
      expectList(app, map, "/");
      expect(window.history.length).toBe(entries);
      expect(map.getCenter()).toEqual(center);
      expect(map.getZoom()).toBe(zoom);
      expect(map.cameraCalls()).toHaveLength(moves);
      expect(fake.maps).toHaveLength(1);
      // Criterion 5.
      expect(rowIds(app.root)).toContain(611);
      expectListOfMap(app, map);
    },
  );

  it("a direct cafe, then another by its pin, Close: `/`, at the second", async () => {
    const { app, map } = await open("/cafes/611");
    await openPin(app, map, 287);
    fireEvent.click(closeOf(app.root));
    expect(visits.at(-1)).toMatchObject({ href: "/", history: "replace" });
    await app.follow();
    await rest(map);
    expectList(app, map, "/");
    expect(rowIds(app.root)).toContain(287);
    expect(document.activeElement).toBe(rowOf(app.root, 287));
    // The next cafe has a list before it again.
    await openRow(app, map, 287);
    const asked = visits.length;
    fireEvent.click(closeOf(app.root));
    await app.follow();
    expectList(app, map, "/");
    expect(visits).toHaveLength(asked);
  });

  it.each(SCREENS)(
    "%s, from an owner page: `/` at the cafe, not where the home was once left",
    async (_label, size) => {
      setScreen(size);
      const home = await open("/");
      await useList(home.app, home.map);
      cleanup();
      arrivedAt("/cafes", "push");
      arrivedAt("/cafes/2368", "push");
      const { app, map } = await open("/cafes/2368");
      const center = map.getCenter();
      fireEvent.click(closeOf(app.root));
      expect(visits.at(-1)).toMatchObject({ href: "/", history: "replace" });
      await app.follow();
      await rest(map);
      expectList(app, map, "/");
      expect(map.getCenter()).toEqual(center);
      expect(rowIds(app.root)).toContain(2368);
      expectListOfMap(app, map);
    },
  );

  it.each([
    ["Close pressed twice", (root: HTMLElement) => closeOf(root), "click"],
    ["Escape held down", (root: HTMLElement) => headingOfCafe(root), "key"],
  ] as const)("%s: one step back only", async (_label, target, kind) => {
    const { app, map } = await open("/?q=wifi");
    const input = searchInput(app.root);
    fireEvent.input(input, { target: { value: "devocion" } });
    fireEvent.submit(input.form!);
    await rest(map);
    expect(address()).toBe("/?q=devocion");
    await openRow(app, map, 611);
    const on = target(app.root);
    for (let i = 0; i < 3; i += 1) {
      if (kind === "click") fireEvent.click(on);
      else fireEvent.keyDown(on, { key: "Escape", repeat: i > 0 });
    }
    await app.follow();
    await settle(50);
    await rest(map);
    expectList(app, map, "/?q=devocion");
  });

  it("Close with Ctrl or Cmd is the browser's: the cafe stays", async () => {
    const { app, map } = await open("/");
    await openPin(app, map, 611);
    const close = closeOf(app.root);
    // jsdom would try to load the page.
    const stop = (event: Event) => event.preventDefault();
    document.addEventListener("click", stop);
    try {
      const asked = visits.length;
      fireEvent.click(close, { ctrlKey: true });
      fireEvent.click(close, { metaKey: true });
      await settle(50);
      expect(visits).toHaveLength(asked);
      expectCafe(app, map, 611);
    } finally {
      document.removeEventListener("click", stop);
    }
  });

  it("without scripts Close is a link to the list", async () => {
    const box = document.createElement("div");
    box.innerHTML = await servedHtml("/cafes/739");
    const close = within(cafeSheetOn(box)).getByRole("link", {
      name: /^Close/,
    });
    expect(close.getAttribute("href")).toBe("/");
  });
});

describe("criteria 2 to 4: the list as it was left", () => {
  it.each(SCREENS_AND_WAYS)(
    "%s, %s: map, sheet, rows and scroll, also after a pan at the cafe",
    async (_screen, _way, size, leave) => {
      setScreen(size);
      const { app, map } = await open("/");
      await useList(app, map);
      const before = placeOf(app, map);
      expect(before.scroll).toBe(830);
      await openRow(app, map, before.ids[9]!);
      expectCafe(app, map, before.ids[9]!);
      await panAway(map);
      await rest(map);

      await leave(app);
      await rest(map);
      expectPlace(app, map, before);
    },
  );

  it.each(
    ["/?with=wifi", WILLIAMSBURG, "/?q=devocion&with=outlets"].flatMap((at) =>
      SCREENS_AND_WAYS.filter(([, way]) => way !== "Escape").map(
        ([screen, way, size, leave]) => [at, screen, way, size, leave] as const,
      ),
    ),
  )("%s on %s, %s", async (at, _screen, _way, size, leave) => {
    setScreen(size);
    const { app, map } = await open(at);
    // Away from where the address put it, and further out: near its first match.
    const [lng, lat] = pointOf(idsOn(map)[0]!);
    await restAt(map, [lng + 0.0005, lat], map.getZoom() - 0.7);
    await settle(0);
    const before = placeOf(app, map);
    expect(before.address).toBe(at);
    expect(before.ids.length).toBeGreaterThan(0);
    await openRow(app, map, before.ids[0]!);
    await panAway(map);
    await leave(app);
    await rest(map);
    expectPlace(app, map, before);
  });

  it.each(["peek", "half", "full"] as const)(
    "a phone's list at %s, whatever height the cafe had",
    async (position) => {
      const { app, map } = await open("/");
      if (position !== "half") {
        const key = position === "peek" ? "ArrowDown" : "ArrowUp";
        fireEvent.keyDown(grab(app.root), { key });
        await rest(map);
      }
      const before = placeOf(app, map);
      expect(before.position).toBe(position);
      await openPin(app, map, 2368);
      const other = position === "full" ? "ArrowDown" : "ArrowUp";
      fireEvent.keyDown(grab(app.root), { key: other });
      await rest(map);
      await app.back();
      await rest(map);
      expectPlace(app, map, before);
    },
  );

  it.each(SCREENS)(
    "%s: a cafe that is not on the map, with a pan while it is open",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/");
      await restAt(map, beside(60, 30));
      await settle(0);
      const before = placeOf(app, map);
      await app.goTo("/cafes/163");
      await rest(map);
      await panAway(map);
      await app.back();
      await rest(map);
      expectPlace(app, map, before);
    },
  );

  it.each(SCREENS)(
    "%s, with less motion, where the map jumps",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/");
      await reduceMotion(true);
      await useList(app, map);
      const before = placeOf(app, map);
      await openRow(app, map, before.ids[9]!);
      await app.back();
      await rest(map);
      expectPlace(app, map, before);
    },
  );

  it("the last place counts, not the first", async () => {
    const { app, map } = await open("/");
    await openPin(app, map, 611);
    await app.back();
    await rest(map);
    await restAt(map, beside(-90, 40), 15.6);
    await settle(0);
    const before = placeOf(app, map);
    await openPin(app, map, 2368);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  it("text that was typed and not sent is gone: the box has the search", async () => {
    const { app, map } = await open("/?q=devocion");
    const before = placeOf(app, map);
    fireEvent.input(searchInput(app.root), { target: { value: "brook" } });
    await openRow(app, map, 611);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  it("a chip after Back leaves the map where Back put it", async () => {
    const { app, map } = await open("/");
    await restAt(map, beside(40, 10), 14.8);
    await settle(0);
    const { center } = placeOf(app, map);
    await openPin(app, map, 2368);
    await app.back();
    await rest(map);
    const moves = map.cameraCalls().length;
    fireEvent.click(within(app.root).getByRole("button", { name: /^Wi-Fi/ }));
    await rest(map);
    expect(map.cameraCalls()).toHaveLength(moves);
    expect(map.getCenter().lng).toBeCloseTo(center.lng, 5);
    expect(address()).toBe("/?with=wifi");
  });

  it("a phone turned while the cafe is open: a list of what the map shows", async () => {
    const { app, map } = await open("/");
    await openPin(app, map, 2368);
    await changeScreen(map, DESKTOP);
    await rest(map);
    await app.back();
    await rest(map);
    expectList(app, map, "/");
    expect(isUncovered(map, OPENING.center)).toBe(true);
    expectListOfMap(app, map);
  });
});

describe("criterion 5: after a reload or a direct link", () => {
  it.each(SCREENS)(
    "%s, 163, which is not on the map, Close: the opening area",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/cafes/163");
      fireEvent.click(closeOf(app.root));
      await app.follow();
      await rest(map);
      expectList(app, map, "/");
      expect(map.getZoom()).toBe(OPENING.zoom);
      expect(isUncovered(map, OPENING.center)).toBe(true);
      expect(rowIds(app.root).length).toBeGreaterThan(0);
      expectListOfMap(app, map);
    },
  );

  /** `/cafes/611`, opened from a list, right after a reload. */
  async function reloaded(list: string) {
    arrivedAt(list);
    arrivedAt("/cafes/611", "push");
    return await open("/cafes/611");
  }

  it.each(
    ["/", "/?q=devocion", "/?with=outlets"].flatMap((list) =>
      WAYS.map(([way, leave]) => [list, way, leave] as const),
    ),
  )("%s, a cafe, a reload, %s: a working list", async (list, way, leave) => {
    const { app, map } = await reloaded(list);
    await leave(app);
    await rest(map);
    listOn(app.root);
    if (way === "Back") expect(address()).toBe(list);
    else expect(window.location.pathname).toBe("/");
    expect(chosen(map)).toEqual([]);
    expect(rowIds(app.root).length).toBeGreaterThan(0);
    expectListOfMap(app, map);
    // And it still opens a cafe and takes it back.
    const before = placeOf(app, map);
    await openRow(app, map, before.ids[0]!);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  // From the check of task 461: the second Back listed 1 match, not 2.
  it.each(SCREENS)(
    "%s: a reload, Back, Forward, Back: both matches",
    async (_label, size) => {
      setScreen(size);
      Object.assign(cafeHeights, { head: 90, content: 150 });
      const { app, map } = await reloaded("/?q=devocion");
      await app.back();
      await rest(map);
      const before = placeOf(app, map);
      expect([...before.ids].sort((a, b) => a - b)).toEqual([608, 611]);
      await app.forward();
      await rest(map);
      expectCafe(app, map, 611);
      await app.back();
      await rest(map);
      expectPlace(app, map, before);
      expect(before.header).toContain("2 matches");
    },
  );
});

describe("criterion 6: Escape", () => {
  it.each([
    ["the name", (root: HTMLElement) => headingOfCafe(root)],
    ["Close", (root: HTMLElement) => closeOf(root)],
    ["the grab bar", (root: HTMLElement) => grab(root)],
    [
      "Directions",
      (root: HTMLElement) =>
        within(cafeSheetOn(root)).getByRole("link", { name: /^Directions/ }),
    ],
  ])("on %s closes the cafe", async (_label, find) => {
    const { app, map } = await open("/");
    await openPin(app, map, 611);
    const asked = visits.length;
    const on = find(app.root);
    on.focus();
    pressEscape(on);
    await app.follow();
    expectList(app, map, "/");
    expect(visits).toHaveLength(asked);
  });

  it("on the map closes the cafe", async () => {
    const { app, map } = await open("/");
    // As MapLibre has it: a canvas that takes the focus, in the container.
    const canvas = map.getCanvas();
    canvas.tabIndex = 0;
    map.getContainer().append(canvas);
    await openPin(app, map, 611);
    canvas.focus();
    pressEscape(canvas);
    await app.follow();
    expectList(app, map, "/");
  });

  it.each(["input", "textarea", "select", "a menu"])(
    "not from %s in the sheet, which uses it itself",
    async (kind) => {
      const { app, map } = await open("/");
      await openPin(app, map, 611);
      const own = document.createElement(kind === "a menu" ? "div" : kind);
      if (kind === "a menu") {
        own.setAttribute("role", "menu");
        own.tabIndex = -1;
        own.addEventListener("keydown", (event) => event.preventDefault());
      }
      scrollerOf(cafeSheetOn(app.root)).append(own);
      own.focus();
      const asked = visits.length;
      pressEscape(own);
      await settle(50);
      expectCafe(app, map, 611);
      expect(visits).toHaveLength(asked);
      own.remove();
      // The next one is the sheet's.
      pressEscape(headingOfCafe(app.root));
      await app.follow();
      expectList(app, map, "/");
    },
  );

  it("no other key closes it", async () => {
    const { app, map } = await open("/");
    await openPin(app, map, 611);
    for (const key of ["Enter", "Tab", " ", "Backspace", "Delete", "e"]) {
      fireEvent.keyDown(headingOfCafe(app.root), { key });
    }
    await settle(50);
    expectCafe(app, map, 611);
  });

  it("does nothing in the list", async () => {
    const { app, map } = await open("/?q=devocion");
    const asked = visits.length;
    pressEscape(rowOf(app.root, 611));
    pressEscape(headingOfList(app.root));
    await settle(50);
    expectList(app, map, "/?q=devocion");
    expect(visits).toHaveLength(asked);
  });
});

describe("criterion 6: the focus", () => {
  it.each(SCREENS)(
    "%s: a row and a pin give it to the h1, also from cafe to cafe",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/");
      await openRow(app, map, rowIds(app.root)[3]!);
      expect(document.activeElement).toBe(headingOfCafe(app.root));
      await app.back();
      await rest(map);
      await openPin(app, map, 611);
      expect(document.activeElement).toBe(headingOfCafe(app.root));
      closeOf(app.root).focus();
      await openPin(app, map, 287);
      expect(nameShown(app.root)).toBe(nameOf(287));
      expect(document.activeElement).toBe(headingOfCafe(app.root));
    },
  );

  it("a direct link does not move it", async () => {
    const { app } = await open("/cafes/611");
    cafeSheetOn(app.root);
    expect(document.activeElement).toBe(document.body);
  });

  it.each(SCREENS_AND_WAYS)(
    "%s, %s: to the row that opened it, and it stays there",
    async (_screen, _way, size, leave) => {
      setScreen(size);
      const { app, map } = await open("/");
      await useList(app, map);
      const id = rowIds(app.root)[9]!;
      await openRow(app, map, id);
      await leave(app);
      await settle(0);
      expect(document.activeElement).toBe(rowOf(app.root, id));
      await rest(map);
      expect(document.activeElement).toBe(rowOf(app.root, id));
      expect(scrollerOf(listOn(app.root)).scrollTop).toBe(830);
    },
  );

  it.each(WAYS)("%s, opened by a pin: to its row", async (_way, leave) => {
    const { app, map } = await open("/");
    const id = rowIds(app.root)[4]!;
    await openPin(app, map, id);
    await leave(app);
    await rest(map);
    expect(document.activeElement).toBe(rowOf(app.root, id));
  });

  it.each(WAYS)(
    "%s, opened by a pin that is not in the list: to the heading",
    async (_way, leave) => {
      const { app, map } = await open("/");
      expect(rowIds(app.root)).not.toContain(2368);
      await openPin(app, map, 2368);
      await leave(app);
      await rest(map);
      expect(document.activeElement).toBe(headingOfList(app.root));
    },
  );

  it("from cafe to cafe: to the row of the one that was closed", async () => {
    const { app, map } = await open("/");
    const [first, , , , fifth] = rowIds(app.root);
    await openRow(app, map, first!);
    await openPin(app, map, fifth!);
    await app.back();
    await rest(map);
    expect(document.activeElement).toBe(rowOf(app.root, fifth!));
  });

  it("in view but after the 30 rows: the heading, and still 30 rows", async () => {
    setScreen(DESKTOP);
    const { app, map } = await open("/");
    const drawn = rowIds(app.root);
    expect(drawn).toHaveLength(30);
    const later = idsOn(map).find(
      (id) => !drawn.includes(id) && isUncovered(map, pointOf(id)),
    )!;
    await openPin(app, map, later);
    await app.back();
    await rest(map);
    expect(rowIds(app.root)).toEqual(drawn);
    expect(document.activeElement).toBe(headingOfList(app.root));
  });

  // At peek the rows are inert, so a browser gives none of them the focus.
  it("a phone's list at peek: the heading, not a row out of sight", async () => {
    const { app, map } = await open("/");
    fireEvent.keyDown(grab(app.root), { key: "ArrowDown" });
    await rest(map);
    const id = rowIds(app.root)[0]!;
    await openPin(app, map, id);
    await app.back();
    await rest(map);
    expect(listOn(app.root).dataset.position).toBe("peek");
    expect(rowOf(app.root, id).closest("[inert]")).not.toBeNull();
    expect(document.activeElement).toBe(headingOfList(app.root));
  });

  it("a match that is not on the map, from its own rows", async () => {
    const { app, map } = await open("/?q=birch+coffee");
    fireEvent.click(button(app.root, /^Show (?:it|them)$/));
    await waitFor(() => expect(rowIds(app.root)).toContain(163));
    const before = placeOf(app, map);
    await openRow(app, map, 163);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
    expect(document.activeElement).toBe(rowOf(app.root, 163));
  });

  it.each(WAYS.filter(([way]) => way !== "Back"))(
    "a direct cafe, %s: on its row or the heading, not the page",
    async (_way, leave) => {
      const { app, map } = await open("/cafes/611");
      await leave(app);
      await rest(map);
      expect([headingOfList(app.root), rowOf(app.root, 611)]).toContain(
        document.activeElement,
      );
    },
  );

  // Review of task 462: the list did not have the map's view yet, so the row was
  // looked for in the opening area, where 809 and 2368 are not.
  it.each(SCREENS_AND_WAYS.filter(([, way]) => way !== "Back"))(
    "%s, a direct cafe, then another by its pin, %s: to that one's row",
    async (_screen, _way, size, leave) => {
      setScreen(size);
      const { app, map } = await open("/cafes/2368");
      await openPin(app, map, 809);
      await leave(app);
      await rest(map);
      expectList(app, map, "/");
      expect(document.activeElement).toBe(rowOf(app.root, 809));
    },
  );

  it.each(SCREENS)(
    "%s, a direct cafe outside the opening area, Close: to its row",
    async (_screen, size) => {
      setScreen(size);
      const { app, map } = await open("/cafes/2368");
      fireEvent.click(closeOf(app.root));
      await app.follow();
      await rest(map);
      expect(document.activeElement).toBe(rowOf(app.root, 2368));
    },
  );

  it.each(SCREENS)(
    "%s, Close while the map still goes to the cafe: to its row",
    async (_screen, size) => {
      setScreen(size);
      const { app, map } = await open("/cafes/611");
      await tapPin(map, 2368);
      await app.follow();
      await settle(0);
      await stepGlide(0.4, map);
      fireEvent.click(closeOf(app.root));
      await app.follow();
      await rest(map);
      expectList(app, map, "/");
      expect(document.activeElement).toBe(rowOf(app.root, 2368));
    },
  );

  it.each(SCREENS)(
    "%s, a direct cafe out of view, Close: the heading, also when it comes into view",
    async (_screen, size) => {
      setScreen(size);
      const { app, map } = await open("/cafes/2368");
      const [center, zoom] = [map.getCenter(), map.getZoom()];
      await panAway(map);
      fireEvent.click(closeOf(app.root));
      await app.follow();
      await rest(map);
      expect(rowIds(app.root)).not.toContain(2368);
      expect(document.activeElement).toBe(headingOfList(app.root));
      await act(async () => void map.jumpTo({ center, zoom }));
      await rest(map);
      expect(rowIds(app.root)).toContain(2368);
      expect(document.activeElement).toBe(headingOfList(app.root));
    },
  );

  it.each(SCREENS)(
    "%s, a direct cafe, Close, then the search box: it keeps the focus",
    async (_screen, size) => {
      setScreen(size);
      const { app, map } = await open("/cafes/611");
      await tapPin(map, 2368);
      await app.follow();
      await settle(0);
      await stepGlide(0.4, map);
      fireEvent.click(closeOf(app.root));
      await app.follow();
      const input = searchInput(app.root);
      input.focus();
      await rest(map);
      expect(rowIds(app.root)).toContain(2368);
      expect(document.activeElement).toBe(input);
    },
  );

  it("a reloaded cafe, Back: in the list, not on the page", async () => {
    arrivedAt("/?q=devocion");
    arrivedAt("/cafes/611", "push");
    const { app, map } = await open("/cafes/611");
    await app.back();
    await rest(map);
    expect(listOn(app.root).contains(document.activeElement)).toBe(true);
  });
});

describe("criterion 7: the list behind an open cafe", () => {
  /** What Tab or a screen reader can come to. */
  const reachable = (root: ParentNode, selector: string) =>
    [...root.querySelectorAll<HTMLElement>(selector)].filter(
      (each) =>
        isShown(each) && each.closest('[inert], [aria-hidden="true"]') === null,
    );
  const TAKES_FOCUS =
    "a[href], button, input:not([type=hidden]), select, textarea, [tabindex]";

  it.each(SCREENS)(
    "%s: nothing of it is read or takes the focus",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await open("/");
      await useList(app, map);
      expect(reachable(app.root, TAKES_FOCUS).length).toBeGreaterThan(30);
      await openRow(app, map, rowIds(app.root)[9]!);
      for (const id of [null, 611]) {
        if (id !== null) await openPin(app, map, id);
        const sheet = cafeSheetOn(app.root);
        const outside = reachable(app.root, TAKES_FOCUS).filter(
          (each) =>
            !sheet.contains(each) &&
            !map.getContainer().parentElement!.contains(each),
        );
        expect(outside.map((each) => each.outerHTML.slice(0, 90))).toEqual([]);
        const read = reachable(app.root, "h1, h2, section, ul, [aria-live]");
        expect(
          read
            .filter((each) => !sheet.contains(each))
            .map((each) => each.outerHTML.slice(0, 90)),
        ).toEqual([]);
        expect(sheet.contains(closeOf(app.root))).toBe(true);
      }
    },
  );
});

describe("another cafe while one is open", () => {
  it.each([
    ["half", [], "half"],
    ["full", ["ArrowUp"], "full"],
    ["peek", ["ArrowDown"], "half"],
  ] as const)(
    "a phone's sheet at %s: content, title, pin and map change together",
    async (from, keys, to) => {
      const { app, map } = await open("/");
      await openPin(app, map, 611);
      for (const key of keys) fireEvent.keyDown(grab(app.root), { key });
      await rest(map);
      expect(cafeSheetOn(app.root).dataset.position).toBe(from);
      scrollTo(cafeSheetOn(app.root), 240);

      await openPin(app, map, 287);
      expectCafe(app, map, 287);
      const sheet = cafeSheetOn(app.root);
      expect(sheet.dataset.position).toBe(to);
      expect(scrollerOf(sheet).scrollTop).toBe(0);
      // Also under a full sheet, for when it comes down.
      if (to === "full") {
        fireEvent.keyDown(grab(app.root), { key: "ArrowDown" });
        await settle(0);
        expect(map.isMoving(), "the map was there already").toBe(false);
      }
      const { x, y } = map.project([...pointOf(287)]);
      expect(Math.abs(x - PHONE.width / 2)).toBeLessThan(10);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(PHONE.height - reachOf(cafeSheetOn(app.root)));
    },
  );

  it("the height is kept between cafes only: from the list it opens at half", async () => {
    const { app, map } = await open("/");
    await openPin(app, map, 611);
    fireEvent.keyDown(grab(app.root), { key: "ArrowUp" });
    expect(cafeSheetOn(app.root).dataset.position).toBe("full");
    await app.back();
    await rest(map);
    await openPin(app, map, 287);
    expect(cafeSheetOn(app.root).dataset.position).toBe("half");
  });
});

describe("criterion 8: quick actions leave no mix", () => {
  it("opened and left 10 times: one map, the same list, no error", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, map } = await open("/");
    await useList(app, map);
    const before = placeOf(app, map);
    for (let i = 0; i < 10; i += 1) {
      const id = before.ids[i * 3]!;
      if (i % 2 === 0) await openRow(app, map, id);
      else await openPin(app, map, id);
      expectCafe(app, map, id);
      await WAYS[i % 3]![1](app);
      await rest(map);
      expectPlace(app, map, before);
    }
    expect(fake.maps).toHaveLength(1);
    expect(liveMaps()).toEqual([map]);
    expect(errors.mock.calls).toEqual([]);
  }, 60_000);

  it.each(SCREENS)("%s: Back while the map moves", async (_label, size) => {
    setScreen(size);
    const { app, map } = await open("/");
    await restAt(map, beside(50, 20), 14.7);
    await settle(0);
    const before = placeOf(app, map);
    await tapPin(map, 2368);
    await app.follow();
    await settle(0);
    await stepGlide(0.4, map);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  it("Forward while the map moves back: the cafe, in the middle", async () => {
    const { app, map } = await open("/");
    const before = placeOf(app, map);
    await openPin(app, map, 2368);
    await app.back();
    await settle(0);
    if (map.glide !== null) await stepGlide(0.4, map);
    await app.forward();
    await rest(map);
    expectCafe(app, map, 2368);
    expect(Math.abs(map.project([...pointOf(2368)]).x - 195)).toBeLessThan(10);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  // The held move of task 461, which no test covered.
  it("Back, then Forward before the list is drawn: the cafe, and no move", async () => {
    const { app, map } = await open("/?q=devocion");
    const before = placeOf(app, map);
    await openRow(app, map, 611);
    const center = map.getCenter();
    act(() => window.history.back());
    await waitFor(() => expect(address()).toBe("/?q=devocion"));
    act(() => window.history.forward());
    await waitFor(() => expect(address()).toBe("/cafes/611"));
    await act(async () => travelArrived());
    await rest(map);
    expectCafe(app, map, 611);
    expect(map.getCenter()).toEqual(center);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  it("two steps back before the list is drawn: the second list", async () => {
    const { app, map } = await open("/?q=devocion");
    const before = placeOf(app, map);
    const input = searchInput(app.root);
    fireEvent.input(input, { target: { value: "staten island" } });
    fireEvent.submit(input.form!);
    await rest(map);
    await openPin(app, map, 2368);
    act(() => window.history.back());
    await waitFor(() => expect(address()).toBe("/?q=staten+island"));
    act(() => window.history.back());
    await waitFor(() => expect(address()).toBe("/?q=devocion"));
    await app.follow();
    await rest(map);
    expectPlace(app, map, before);
  });

  it("two pins before the first has arrived: the second, one step from the list", async () => {
    const { app, map } = await open("/");
    const before = placeOf(app, map);
    await tapPin(map, 611);
    await tapPin(map, 287);
    // The list is still the entry on screen: it must not be written over.
    expect(visits.at(-1)).toMatchObject({
      href: "/cafes/287",
      history: "push",
    });
    await app.follow();
    await rest(map);
    expectCafe(app, map, 287);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  // Review of task 462: Next drops the step to the list for the pin's, which
  // changes no address, and Close then did nothing any more.
  it.each(WAYS.filter(([way]) => way !== "Back"))(
    "a direct cafe, %s, its own pin before the list arrives: it still closes",
    async (way, leave) => {
      const { app, map } = await open("/cafes/611");
      if (way === "Close") fireEvent.click(closeOf(app.root));
      else pressEscape(headingOfCafe(app.root));
      expect(visits.at(-1)).toMatchObject({ href: "/", history: "replace" });
      await openPin(app, map, 611);
      expectCafe(app, map, 611);
      await leave(app);
      await rest(map);
      expectList(app, map, "/");
    },
  );

  it("two pins, the second while the map goes to the first", async () => {
    const { app, map } = await open("/");
    const before = placeOf(app, map);
    await tapPin(map, 2368);
    await app.follow();
    await settle(0);
    await stepGlide(0.3, map);
    await openPin(app, map, 287);
    expectCafe(app, map, 287);
    expect(Math.abs(map.project([...pointOf(287)]).x - 195)).toBeLessThan(10);
    await app.back();
    await rest(map);
    expectPlace(app, map, before);
  });

  it("a cafe opened while a search still moves the map: list and map agree", async () => {
    const { app, map } = await open("/");
    const input = searchInput(app.root);
    fireEvent.input(input, { target: { value: "devocion" } });
    fireEvent.submit(input.form!);
    await settle(0);
    await tapPin(map, 611);
    await app.follow();
    await rest(map);
    await app.back();
    await rest(map);
    expectList(app, map, "/?q=devocion");
    expectListOfMap(app, map);
  });
});

it("criterion 9: the map position is in no address, state, storage or cookie", async () => {
  const written: unknown[] = [];
  const note = (...args: unknown[]) => void written.push(args);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(note);
  vi.spyOn(Document.prototype, "cookie", "set").mockImplementation(note);
  const proto = History.prototype;
  for (const how of ["pushState", "replaceState"] as const) {
    const real = proto[how];
    vi.spyOn(proto, how).mockImplementation(function (this: History, ...args) {
      written.push(args);
      real.apply(this, args);
    });
  }
  const { app, map } = await open("/?with=wifi");
  for (const [i, [, leave]] of WAYS.entries()) {
    // Such as -73.9512, 40.7134 and zoom 14.37.
    const { lng, lat } = { lng: -73.9512, lat: 40.7134 + i / 100 };
    await act(async () => void map.jumpTo({ center: [lng, lat], zoom: 14.37 }));
    await settle(0);
    await openPin(app, map, idsOn(map)[i]!);
    await panAway(map);
    written.push(address(), window.history.state, window.name);
    await leave(app);
    await rest(map);
    written.push(address(), window.history.state, window.name);
  }
  written.push(visits);
  const text = JSON.stringify(written);
  // A longitude, a latitude or a zoom with decimals.
  expect(text).not.toMatch(/-7[34]\.\d|\b40\.\d|\b1\d\.\d/);
  expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  expect(document.cookie).toBe("");
});
