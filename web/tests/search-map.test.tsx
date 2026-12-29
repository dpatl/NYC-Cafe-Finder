// @vitest-environment jsdom
//
// Task 333: `SearchMap`, the map of a list of cafes with a preview on tap.
// Criteria 1 to 6; the camera and click props of `PublicMap` itself are in
// `public-map-fit.test.tsx`, what loads when in `search-map-loading.test.tsx`.
//
// Surface: `web/src/components/search/search-map.tsx` exports `SearchMap` with
// props `{ cafes, openOnPhone }` (`cafes` is the name chosen here for the
// spec's "plain list").
//
// Real data: every cafe of the fixture (47, one without coordinates) and the
// names and positions in `helpers/cafe-map-sample.ts`. Live `cafes`, read with
// SELECT only on 2026-12-29: 4,500 not excluded, 42 with neither coordinate,
// none with only one, up to 4 cafes on one point, names of 3 to 76 characters.
// Writes: none, the component only draws.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_WEBGL_MESSAGE } from "@/components/map/public-map";
import { EDGE_CAFES, ORDINARY_CAFES } from "./helpers/cafe-map-sample";
import {
  clickFeature,
  fake,
  isHighlighted,
  type FakeMap,
} from "./helpers/fake-maplibre";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  cafe,
  expectAllOfNyc,
  expectCentredOn,
  expectFittedTo,
  featuresOn,
  idsOn,
  installMatchMedia,
  LG,
  liveMaps,
  loadSearchMap,
  promisedHeight,
  readyMap,
  resizeTo,
  settle,
  tapPin,
  type SearchMapCafe,
  type SearchMapProps,
} from "./helpers/search-map";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

const PHONE = 390;
const DESKTOP = 1440;

const THREE = deepFreeze([
  cafe(417, -73.9857, 40.7484, { href: "/cafes/417?from=%2F%3Fq%3Dquiet" }),
  cafe(2903, -73.9442, 40.6782),
  cafe(1335, -73.7949, 40.7282),
]);
const TWO_OTHERS = deepFreeze([
  cafe(611, -73.9117, 40.7753),
  cafe(739, -73.9465, 40.8116),
]);

const points = (cafes: readonly SearchMapCafe[]) =>
  cafes.map((c) => [c.longitude!, c.latitude!] as const);

let SearchMap: ComponentType<SearchMapProps>;

// Per test, so each one fails by name while the component is missing.
beforeEach(async () => {
  SearchMap = await loadSearchMap();
  fake.reset();
  vi.clearAllMocks();
  installMatchMedia(DESKTOP);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(cafes: readonly SearchMapCafe[], openOnPhone = false) {
  const view = render(<SearchMap cafes={cafes} openOnPhone={openOnPhone} />);
  return {
    ...view,
    change: (next: readonly SearchMapCafe[], open = openOnPhone) =>
      view.rerender(<SearchMap cafes={next} openOnPhone={open} />),
  };
}

async function showMap(cafes: readonly SearchMapCafe[]) {
  const view = show(cafes);
  return { ...view, map: await readyMap() };
}

const closeButton = () => screen.queryByRole("button", { name: /close/i });

/** The preview shows this cafe and no other. */
function expectPreview(wanted: SearchMapCafe): void {
  const links = screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("href")?.startsWith("/cafes/"));
  expect(links.map((a) => a.getAttribute("href"))).toEqual([wanted.href]);
  expect(links[0]!.textContent).toBe(wanted.name);
  expect(screen.getByText(wanted.place)).toBeTruthy();
  expect(closeButton()).not.toBeNull();
}

function expectNoPreview(): void {
  expect(closeButton()).toBeNull();
  expect(document.querySelector('a[href^="/cafes/"]')).toBeNull();
}

describe("criterion 1: the map holds the list and is fitted to it", () => {
  it("three cafes: three features, in a box holding all three", async () => {
    const { map } = await showMap(THREE);
    expect(idsOn(map)).toEqual([417, 1335, 2903]);
    expectFittedTo(map, points(THREE));
    expectNoPreview();
  });

  it("each feature has its cafe's place, name and work-friendly mark", async () => {
    const { map } = await showMap([
      cafe(417, -73.9857, 40.7484, { workFriendly: true, name: "Café Ñandú" }),
      cafe(2903, -73.9442, 40.6782),
    ]);
    const [first, second] = featuresOn(map);
    expect(first!.geometry.coordinates).toEqual([-73.9857, 40.7484]);
    expect(first!.properties).toMatchObject({
      name: "Café Ñandú",
      workFriendly: true,
    });
    expect(second!.properties.workFriendly).toBe(false);
  });

  it("two others in their place: the same map refits to them", async () => {
    const { map, change } = await showMap(THREE);
    change(TWO_OTHERS);
    await waitFor(() => expect(idsOn(map)).toEqual([611, 739]));
    expectFittedTo(map, points(TWO_OTHERS));
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("one cafe: centres on it at zoom 15 or less", async () => {
    const { map } = await showMap([THREE[1]!]);
    expectCentredOn(map, points(THREE)[1]!);
  });

  it("an empty list, first or later, shows all of NYC", async () => {
    const { map, change } = await showMap([]);
    expectAllOfNyc(map);
    expect(document.body.textContent).not.toMatch(/of these cafes/);
    change(THREE);
    await waitFor(() => expectFittedTo(map, points(THREE)));
    change([]);
    await waitFor(() => expectAllOfNyc(map));
    expect(featuresOn(map)).toEqual([]);
  });

  it("the same cafes in a new array do not move the map back", async () => {
    // A parent that renders again must not undo the visitor's own panning.
    const { map, change } = await showMap(THREE);
    const moves = map.cameraCalls().length;
    change(THREE.map((c) => ({ ...c })));
    await settle();
    expect(map.cameraCalls()).toHaveLength(moves);
  });
});

describe("criterion 2: tapping a pin shows a preview", () => {
  it("shows the name as a link, the place and Close, and marks the pin", async () => {
    const { map, container } = await showMap(THREE);
    expect(isHighlighted(417, map)).toBe(false);
    const moves = map.cameraCalls().length;
    await tapPin(map, 417);
    expectPreview(THREE[0]!);
    expect(isHighlighted(417, map)).toBe(true);
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
    // Opening it does not move the map from under the visitor's finger.
    expect(map.cameraCalls()).toHaveLength(moves);
    // Under the map, inside the component.
    const link = screen.getByRole("link", { name: THREE[0]!.name });
    expect(container.contains(link)).toBe(true);
    expect(
      map.container.compareDocumentPosition(link) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(map.container.contains(link)).toBe(false);
  });

  it("the link and Close are at least 44px high", async () => {
    const { map } = await showMap(THREE);
    await tapPin(map, 417);
    const link = screen.getByRole("link", { name: THREE[0]!.name });
    expect(promisedHeight(link)).toBeGreaterThanOrEqual(44);
    expect(promisedHeight(closeButton()!)).toBeGreaterThanOrEqual(44);
  });

  it("another pin replaces it; the same pin again keeps it", async () => {
    const { map } = await showMap(THREE);
    await tapPin(map, 417);
    await tapPin(map, 2903);
    expectPreview(THREE[1]!);
    expect(isHighlighted(2903, map)).toBe(true);
    expect(isHighlighted(417, map)).toBe(false);
    await tapPin(map, 2903);
    expectPreview(THREE[1]!);
  });

  it("Close removes it, unmarks the pin and puts focus on the map area", async () => {
    const { map, container } = await showMap(THREE);
    await tapPin(map, 417);
    closeButton()!.focus();
    fireEvent.click(closeButton()!);
    expectNoPreview();
    expect(isHighlighted(417, map)).toBe(false);
    const focused = document.activeElement!;
    expect(focused, "focus was dropped").not.toBe(document.body);
    expect(container.contains(focused)).toBe(true);
    expect(
      focused.contains(map.container) || map.container.contains(focused),
    ).toBe(true);
    // And it opens again.
    await tapPin(map, 417);
    expectPreview(THREE[0]!);
  });

  it("a cafe with no place line leaves no empty line", async () => {
    const { map, container } = await showMap([
      cafe(417, -73.9857, 40.7484, { place: "" }),
    ]);
    await tapPin(map, 417);
    expect(closeButton()).not.toBeNull();
    for (const p of container.querySelectorAll("p"))
      expect(p.textContent?.trim()).not.toBe("");
  });

  it("without WebGL the existing message shows", async () => {
    fake.constructorError = new Error("Failed to initialize WebGL");
    show(THREE);
    expect(await screen.findByText(NO_WEBGL_MESSAGE)).toBeTruthy();
    expectNoPreview();
  });
});

describe("criterion 3: the preview goes when its cafe leaves the list", () => {
  it("is gone, with its mark, when the new list lacks the cafe", async () => {
    const { map, change } = await showMap(THREE);
    await tapPin(map, 417);
    change(TWO_OTHERS);
    await waitFor(expectNoPreview);
    expect(isHighlighted(417, map)).toBe(false);
  });

  it("is gone when the list becomes empty or loses all coordinates", async () => {
    const { map, change } = await showMap(THREE);
    await tapPin(map, 417);
    change([]);
    await waitFor(expectNoPreview);
    change(THREE);
    await waitFor(() => expect(idsOn(map)).toHaveLength(3));
    await tapPin(map, 2903);
    change([cafe(1, null, null)]);
    await waitFor(expectNoPreview);
  });

  it("stays when the list grows or is reordered, with the cafe's new details", async () => {
    const { map, change } = await showMap(THREE);
    await tapPin(map, 417);
    change([...TWO_OTHERS, ...[...THREE].reverse()]);
    await waitFor(() => expect(idsOn(map)).toHaveLength(5));
    expectPreview(THREE[0]!);
    const renamed = { ...THREE[0]!, name: "New name", place: "New place" };
    change([renamed, THREE[1]!]);
    await waitFor(() => expectPreview(renamed));
  });

  it("a late tap on a pin that has just left the list shows nothing", async () => {
    const { map, change } = await showMap(THREE);
    const old = featuresOn(map).find((f) => f.properties.id === 417)!;
    change(TWO_OTHERS);
    await clickFeature({ ...old }, map);
    expectNoPreview();
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("criterion 4: cafes without usable coordinates", () => {
  const LINE = "2 of these cafes are not on the map";

  it.each<[string, SearchMapCafe, SearchMapCafe]>([
    ["null", cafe(5001, null, null), cafe(5002, null, null)],
    ["half null", cafe(5001, -73.9, null), cafe(5002, null, 40.7)],
    ["NaN and infinite", cafe(5001, NaN, 40.7), cafe(5002, -73.9, Infinity)],
    ["out of range", cafe(5001, -73.9, 91), cafe(5002, -181, 40.7)],
  ])("%s: two of four give two pins and one line", async (_, a, b) => {
    const { map } = await showMap([a, THREE[0]!, b, THREE[1]!]);
    expect(idsOn(map)).toEqual([417, 2903]);
    expectFittedTo(map, points([THREE[0]!, THREE[1]!]));
    expect(screen.getAllByText(LINE)).toHaveLength(1);
    expect(screen.getByText(LINE).className).toContain("text-muted-foreground");
  });

  it("no line when every cafe is on the map, and it follows the list", async () => {
    const { change } = await showMap(THREE);
    expect(document.body.textContent).not.toMatch(/of these cafes/);
    change([...THREE, cafe(5001, null, null)]);
    await screen.findByText(/^1 of these cafes (is|are) not on the map$/);
    change(THREE);
    await waitFor(() =>
      expect(document.body.textContent).not.toMatch(/of these cafes/),
    );
  });

  it.each([
    ["one", [cafe(5001, null, null)]],
    ["several", [cafe(5001, null, null), cafe(5002, NaN, 40.7)]],
  ])(
    "%s, none usable: one line, and MapLibre is never created",
    async (_, list) => {
      const { container } = show(list, true);
      await settle();
      expect(fake.MapCtor).not.toHaveBeenCalled();
      expect(container.textContent).toMatch(/\bmap\b/i);
      expect(container.textContent).not.toMatch(/loading/i);
      expect(container.querySelectorAll("p")).toHaveLength(1);
    },
  );

  it("the map comes when a list with coordinates follows, and goes again", async () => {
    const none = [cafe(5001, null, null)];
    const { change } = show(none);
    await settle();
    expect(liveMaps()).toHaveLength(0);
    change(THREE);
    expectFittedTo(await readyMap(), points(THREE));
    change(none);
    await waitFor(() => expect(liveMaps()).toHaveLength(0));
  });
});

describe("criterion 5: no map where it is not seen", () => {
  it.each([
    [PHONE, false, 0],
    [PHONE, true, 1],
    [LG - 1, false, 0],
    [LG - 1, true, 1],
    [LG, false, 1],
    [LG, true, 1],
    [DESKTOP, false, 1],
    [DESKTOP, true, 1],
  ])("%ipx wide, openOnPhone %s: %i maps", async (px, open, count) => {
    installMatchMedia(px);
    show(THREE, open);
    if (count === 1) await readyMap();
    else await settle();
    expect(fake.MapCtor).toHaveBeenCalledTimes(count);
  });

  it("on a phone the map comes and goes with openOnPhone", async () => {
    installMatchMedia(PHONE);
    const { change } = show(THREE, false);
    change(THREE, true);
    expectFittedTo(await readyMap(), points(THREE));
    change(THREE, false);
    await waitFor(() => expect(liveMaps()).toHaveLength(0));
  });

  it("follows the screen across the breakpoint, both ways", async () => {
    installMatchMedia(PHONE);
    show(THREE, false);
    await settle();
    expect(liveMaps()).toHaveLength(0);
    await resizeTo(DESKTOP);
    await readyMap();
    await resizeTo(PHONE);
    await waitFor(() => expect(liveMaps()).toHaveLength(0));
  });
});

describe("criterion 6: names are text", () => {
  it.each([
    `<img src=x onerror="alert(1)"><b>Bold</b>`,
    "<script>alert(1)</script>",
    "&lt;i&gt; & Sons",
    "茶水站 ☕ Cafe\u0301 \u200bzero",
    "x".repeat(300),
  ])("%s", async (name) => {
    const odd = cafe(417, -73.9857, 40.7484, { name, place: `At ${name}` });
    const { map, container } = await showMap([odd, THREE[1]!]);
    await tapPin(map, 417);
    const link = container.querySelector('a[href="/cafes/417"]')!;
    expect(link.textContent).toBe(name);
    expect(link.children).toHaveLength(0);
    expect(container.textContent).toContain(`At ${name}`);
    expect(container.querySelector("img, b, i, script")).toBeNull();
  });
});

describe("sweep over real cafes", () => {
  async function sweep(cafes: readonly SearchMapCafe[]): Promise<FakeMap> {
    const { map } = await showMap(cafes);
    const mapped = cafes.filter((c) => c.latitude !== null);
    expect(idsOn(map)).toEqual(mapped.map((c) => c.id).sort((a, b) => a - b));
    expectFittedTo(map, points(mapped));
    for (const c of mapped) {
      await tapPin(map, c.id);
      expectPreview(c);
      expect(isHighlighted(c.id, map)).toBe(true);
    }
    expect(nav.push).not.toHaveBeenCalled();
    return map;
  }

  it("every fixture cafe with coordinates has a pin and its own preview", async () => {
    const cafes = loadFixture().cafes.map((c) =>
      cafe(c.id, c.longitude, c.latitude, {
        name: c.name,
        place: `${c.address ?? "No address"}, cafe ${c.id}`,
        workFriendly: c.work_friendly === true,
      }),
    );
    expect(cafes.filter((c) => c.latitude === null)).toHaveLength(1);
    await sweep(cafes);
    screen.getByText(/^1 of these cafes (is|are) not on the map$/);
  });

  it("so do the odd and ordinary live names, two of them at one point", async () => {
    await sweep(
      [...EDGE_CAFES, ...ORDINARY_CAFES].map(([name, lat, lng], i) =>
        cafe(3001 + i, lng, lat, { name }),
      ),
    );
    expect(document.body.textContent).not.toMatch(/of these cafes/);
  });
});
