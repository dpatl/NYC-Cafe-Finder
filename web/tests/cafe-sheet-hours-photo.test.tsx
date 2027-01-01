// @vitest-environment jsdom
//
// Task 312: opening hours and a photo of a public cafe. Moved by task 461 from
// the old page to the sheet at `/cafes/<id>` (was `cafe-page-hours-photo`).
// Amended by task 463: the photo is the first thing in the sheet, above the
// name (was: under it), 150px high on a phone and 212px in the panel (was: 3:2).
// The hours stay just before "Address". Which texts and addresses count is tested
// on the page model (src/lib/public/cafe-page-hours-photo.test.ts); the drawn
// size and corners, a real failing image and sideways scroll need a browser.
//
// jsdom loads no images, so what the browser says of one (`complete`,
// `naturalWidth`) is set by each test. By default an image is still loading.
import { cleanup, fireEvent, render } from "@testing-library/react";
// Loads the fake link once, before the page is loaded.
import "next/link";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import { displayName } from "@/lib/public/display-name";
import { compileCss } from "./helpers/design-css";
import { ODD_LIVE_CAFES } from "./helpers/cafe-page";
import {
  cafeSheetOn,
  h2,
  isBefore,
  linkNamed,
  NOTHING_KNOWN,
  oneSpace,
  seen,
} from "./helpers/cafe-sheet";
import { resetNavigation } from "./helpers/home-navigation";
import {
  BAD_ADDRESSES,
  HOURS,
  NO_HOURS,
  photoRow,
  type PhotoRow,
} from "./helpers/hours-photo";
import { openApp, pageElement, servedHtml } from "./helpers/map-app";
import { readWeb } from "./helpers/repo";
import { cafeRow, deepFreeze, loadFixture } from "./helpers/rows";
import { installMatchMedia } from "./helpers/search-map";
import {
  DESKTOP,
  installDevice,
  PHONE,
  removeDevice,
  styleOf,
} from "./helpers/sheet";
import { lengthPx } from "./helpers/sheet-layout";

const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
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
vi.mock("@/components/map/map-view", () => ({ LazyPublicMap: () => null }));

const IMAGE = "https://images.example.test/front.jpg";
const SOURCE = "https://example.test/photos/front";
const CREDIT = "A. Tester, CC BY 4.0";
const TWO_LINES = "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00";

/** What the browser says of every image. */
const image = { complete: false, naturalWidth: 0 };

const FULL: Partial<Cafe> = {
  website: "example.test",
  latitude: 40.7,
  longitude: -73.9,
};

/** The name of cafe 1 as the sheet shows it. */
const NAME = "Test Cafe";

/** Serves cafe 1 with these columns and photo rows. */
function serveCafe(cafe: Partial<Cafe> = {}, photos?: PhotoRow[]): void {
  const cafes = [cafeRow({ ...FULL, ...cafe })];
  state.data = deepFreeze({ ...makeDataset({ cafes, mentions: [] }), photos });
}

/** Opens the sheet of cafe 1. */
async function show(
  cafe: Partial<Cafe> = {},
  photos?: PhotoRow[],
): Promise<HTMLElement> {
  serveCafe(cafe, photos);
  return cafeSheetOn((await openApp("/cafes/1")).root);
}

async function showOf(data: Dataset, id: number): Promise<HTMLElement> {
  state.data = deepFreeze(data);
  return cafeSheetOn((await openApp(`/cafes/${id}`)).root);
}

/**
 * Without what React's server adds: comments between texts, and the preload
 * link of an image, which a whole document has in its head.
 */
function markup(root: HTMLElement): string {
  const copy = root.cloneNode(true) as HTMLElement;
  for (const link of copy.querySelectorAll('link[rel="preload"]')) {
    link.remove();
  }
  return copy.innerHTML.replace(/<!--[\s\S]*?-->/g, "");
}

const headings = (root: HTMLElement): string[] =>
  [...root.querySelectorAll("h1, h2, h3")].map(
    (item) => `${item.tagName} ${seen(item)}`,
  );

const hoursHeading = (root: HTMLElement) => h2(root, "Hours");

/** The lines of the first list after the "Hours" heading. */
function hoursLines(root: HTMLElement): Array<string | null> {
  const title = hoursHeading(root);
  if (title === null) throw new Error('The page has no h2 "Hours"');
  const list = [...root.querySelectorAll("ul, ol")].find(
    (item) =>
      title.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  if (list === undefined) throw new Error('No list under "Hours"');
  return [...list.querySelectorAll("li")].map((item) => item.textContent);
}

/** The page's one image and its figure. */
function photoIn(root: HTMLElement) {
  const images = root.querySelectorAll("img");
  expect(images).toHaveLength(1);
  const figure = images[0]!.closest("figure");
  if (figure === null) throw new Error("The image is not in a figure");
  return { img: images[0]!, figure };
}

function expectPhoto(root: HTMLElement, name: string, photo: PhotoRow): void {
  const { img, figure } = photoIn(root);
  expect(img.getAttribute("src")).toBe(photo.image_url);
  // Straight from its address: no resized copies.
  expect(img.hasAttribute("srcset")).toBe(false);
  expect(img.getAttribute("alt")).toBe(`Photo of ${name}`);
  expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(seen(figure)).toBe(`Photo: ${oneSpace(photo.credit)}`);
  const links = figure.querySelectorAll("a");
  expect(links).toHaveLength(1);
  const link = links[0]!;
  expect(link.getAttribute("href")).toBe(photo.source_url);
  expect(link.target).toBe("_blank");
  expect(link.rel).toBe("noopener noreferrer");
  expect(seen(link)).toContain(oneSpace(photo.credit));
  expect(link.querySelector("svg"), "external link icon").not.toBeNull();
  expect(isBefore(img, link), "the credit is under the photo").toBe(true);
  // At the top, also for who reads the sheet by its markup.
  for (const part of [
    root.querySelector("h1"),
    ...linkNamed(root, /^Directions/),
    h2(root, "Good to know"),
    hoursHeading(root),
    h2(root, "Address"),
  ]) {
    if (part !== null) expect(isBefore(figure, part), seen(part)).toBe(true);
  }
}

beforeEach(() => {
  resetNavigation();
  installMatchMedia(390);
  Object.assign(image, { complete: false, naturalWidth: 0 });
  const proto = HTMLImageElement.prototype;
  vi.spyOn(proto, "complete", "get").mockImplementation(() => image.complete);
  for (const side of ["naturalWidth", "naturalHeight"] as const) {
    vi.spyOn(proto, side, "get").mockImplementation(() => image.naturalWidth);
  }
  // React's warnings too: a repeated key, or HTML that does not match.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("criterion 1: hours", () => {
  it.each(HOURS)("%j is a plain list under Hours", async (text, lines) => {
    const root = await show({ opening_hours: text });
    expect(hoursLines(root)).toEqual(lines);
    expect(root.querySelector("img")).toBeNull();
  });

  it.each(NO_HOURS)("%j: the page is the one without hours", async (text) => {
    const root = await show({ opening_hours: text });
    expect(hoursHeading(root)).toBeNull();
    const html = markup(root);
    expect(html).toBe(markup(await show()));
  });

  it("are shown when no address, website or map is known", async () => {
    const root = await show({
      opening_hours: TWO_LINES,
      address: null,
      website: null,
      latitude: null,
      longitude: null,
    });
    expect(hoursLines(root)).toEqual([
      "Mo-Fr 07:00-19:00",
      "Sa,Su 08:00-18:00",
    ]);
  });
});

describe("criterion 2: a photo", () => {
  it("is one image with its credit, at the top", async () => {
    const root = await show({}, [photoRow()]);
    expectPhoto(root, NAME, {
      cafe_id: 1,
      image_url: IMAGE,
      source_url: SOURCE,
      credit: CREDIT,
    });
  });

  // Amended by task 463 (was: "fills a 3:2 frame").
  it.each([
    [PHONE, 150],
    [DESKTOP, 212],
  ])("at %j it is %ipx high and fills its frame", async (device, height) => {
    const { img, figure } = photoIn(await show({}, [photoRow()]));
    const boxes = [img as Element];
    while (boxes.at(-1) !== figure) boxes.push(boxes.at(-1)!.parentElement!);
    const classes = boxes.flatMap((each) => [...each.classList]);
    const css = await compileCss(readWeb("src/app/globals.css"), classes);
    installDevice(device);
    try {
      expect(styleOf(css, img, "object-fit")).toBe("cover");
      const heights = boxes
        .map((each) => styleOf(css, each, "height"))
        .filter((value) => value !== "" && !/%|auto/.test(value))
        .map(lengthPx);
      expect(heights, "a height on the photo or its frame").toContain(height);
    } finally {
      removeDevice();
    }
  });

  it("only the first valid row is shown", async () => {
    const first = photoRow({ image_url: `${IMAGE}?n=1`, credit: "First" });
    const root = await show({}, [
      photoRow({ cafe_id: 2, credit: "Other cafe" }),
      photoRow({ credit: " " }),
      first,
      photoRow({ credit: "Second" }),
    ]);
    expectPhoto(root, NAME, first);
    expect(root.innerHTML).not.toMatch(/Other cafe|Second/);
  });

  it.each(["<b>A</b> & B", "Zoe\u0308 紐約 ☕", "A".repeat(300)])(
    "the credit %j is shown as text",
    async (credit) => {
      const row = photoRow({ credit });
      expectPhoto(await show({}, [row]), NAME, row);
    },
  );
});

describe("criterion 3: no photo from a row that is not valid", () => {
  it("sweep: bad addresses, blank credits and other cafes change nothing", async () => {
    const plain = markup(await show());
    const rows = [
      ...BAD_ADDRESSES.map((image_url) => photoRow({ image_url })),
      ...BAD_ADDRESSES.map((source_url) => photoRow({ source_url })),
      ...["", "  "].map((credit) => photoRow({ credit })),
      photoRow({ cafe_id: 2 }),
    ];
    for (const row of rows) {
      const html = markup(await show({}, [row]));
      expect(html, JSON.stringify(row)).toBe(plain);
    }
    expect(markup(await show({}, rows))).toBe(plain);
    expect(markup(await show({}, []))).toBe(plain);
  });
});

describe("criterion 4: an image that does not load", () => {
  // With and without hours, which must stay.
  const CASES = [null, TWO_LINES];

  it.each(CASES)(
    "hours %j: an error leaves the page without a photo",
    async (opening_hours) => {
      const plain = markup(await show({ opening_hours }));
      const root = await show({ opening_hours }, [photoRow()]);
      fireEvent.error(photoIn(root).img);
      expect(root.querySelector("img, figure, figcaption")).toBeNull();
      expect(markup(root)).toBe(plain);
    },
  );

  it.each(CASES)(
    "hours %j: so does an image that had failed when the page mounts",
    async (opening_hours) => {
      const plain = markup(await show({ opening_hours }));
      image.complete = true;
      const root = await show({ opening_hours }, [photoRow()]);
      expect(markup(root)).toBe(plain);
    },
  );

  it.each(CASES)(
    "hours %j: so does one that failed before scripts started",
    async (opening_hours) => {
      const plain = markup(await show({ opening_hours }));
      cleanup();
      serveCafe({ opening_hours }, [photoRow()]);
      const page = await pageElement("/cafes/1");
      const container = document.createElement("div");
      container.innerHTML = await servedHtml("/cafes/1");
      document.body.append(container);
      // Served in the HTML, so it can fail this early.
      expectPhoto(cafeSheetOn(container), NAME, photoRow());
      image.complete = true;
      render(page, { container, hydrate: true });
      expect(markup(cafeSheetOn(container))).toBe(plain);
      container.remove();
    },
  );

  it.each([
    ["still loading", false, 0],
    ["loaded before the page mounts", true, 1200],
    ["loaded, one pixel wide", true, 1],
  ])("an image %s stays", async (_label, complete, naturalWidth) => {
    Object.assign(image, { complete, naturalWidth });
    const root = await show({}, [photoRow()]);
    fireEvent.load(photoIn(root).img);
    expectPhoto(root, NAME, photoRow());
  });
});

describe("criterion 5: a cafe with neither", () => {
  it.each([
    ["the fixture", loadFixture],
    [
      "the oddest live cafes",
      () => makeDataset({ cafes: [...ODD_LIVE_CAFES], mentions: [] }),
    ],
  ])("sweep over %s: no img, and no word on it", async (_name, load) => {
    const data = load();
    const eligible = data.cafes.filter((cafe) => cafe.match_exclude === null);
    expect(eligible.length).toBeGreaterThan(10);
    for (const { id } of eligible) {
      const root = await showOf(data, id);
      expect(root.querySelector("img, figure"), `cafe ${id}`).toBeNull();
      expect(root.textContent, `cafe ${id}`).not.toMatch(/photo|hours/i);
    }
  });
});

describe("criterion 6: the four combinations", () => {
  it("have one h1 and the same section order", async () => {
    const [both, hours, photo, neither] = [
      headings(await show({ opening_hours: TWO_LINES }, [photoRow()])),
      headings(await show({ opening_hours: TWO_LINES })),
      headings(await show({}, [photoRow()])),
      headings(await show()),
    ];
    expect(neither).toEqual([`H1 ${NAME}`, "H2 Address"]);
    // Nothing known has a line, without a heading.
    expect(seen(await show())).toContain(NOTHING_KNOWN);
    expect(photo).toEqual(neither);
    expect(both).toEqual(hours);
    expect(hours).toEqual([`H1 ${NAME}`, "H2 Hours", "H2 Address"]);
  });

  it("sweep: every fixture cafe and odd live cafe shows both, the rest as before", async () => {
    const fixture = loadFixture();
    const ids = new Set(fixture.cafes.map(({ id }) => id));
    const odd = ODD_LIVE_CAFES.filter(({ id }) => !ids.has(id));
    const plain = { ...fixture, cafes: [...fixture.cafes, ...odd] };
    const data: Dataset = {
      ...plain,
      cafes: plain.cafes.map((cafe) => ({
        ...cafe,
        opening_hours: `Mo ${cafe.id}; Tu off`,
      })),
      photos: plain.cafes.map(({ id }) =>
        photoRow({ cafe_id: id, image_url: `${IMAGE}?cafe=${id}` }),
      ),
    };
    for (const { id, name, match_exclude } of data.cafes) {
      if (match_exclude !== null) continue;
      const before = headings(await showOf(plain, id));
      const root = await showOf(data, id);
      expectPhoto(
        root,
        displayName(name),
        photoRow({ cafe_id: id, image_url: `${IMAGE}?cafe=${id}` }),
      );
      expect(hoursLines(root), name).toEqual([`Mo ${id}`, "Tu off"]);
      expect(root.querySelectorAll("h1"), name).toHaveLength(1);
      expect(
        headings(root).filter((title) => title !== "H2 Hours"),
        name,
      ).toEqual(before);
    }
  });
});
