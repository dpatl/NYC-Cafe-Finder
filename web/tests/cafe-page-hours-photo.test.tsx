// @vitest-environment jsdom
//
// Task 312: the public cafe page with opening hours and a photo, criteria 1 to
// 6. Which texts and addresses count is tested on the page model
// (src/lib/public/cafe-page-hours-photo.test.ts); the built app's page of a
// cafe with neither is in smoke.test.ts; the real 3:2 crop, a real failing
// image and sideways scroll (criterion 7) need a browser.
//
// jsdom loads no images, so what the browser says of one (`complete`,
// `naturalWidth`) is set by each test. By default an image is still loading.
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import { ask, ODD_LIVE_CAFES } from "./helpers/cafe-page";
import {
  BAD_ADDRESSES,
  HOURS,
  NO_HOURS,
  photoRow,
  type PhotoRow,
} from "./helpers/hours-photo";
import { cafeRow, deepFreeze, loadFixture } from "./helpers/rows";

const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => Promise.resolve(state.data),
}));
vi.mock("@/components/map/map-view", () => ({
  LazyPublicMap: () => <div data-map="" />,
}));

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

/** The page of cafe 1. */
async function element(
  cafe: Partial<Cafe> = {},
  photos?: PhotoRow[],
): Promise<ReactElement> {
  const cafes = [cafeRow({ ...FULL, ...cafe })];
  return elementOf({ ...makeDataset({ cafes, mentions: [] }), photos }, 1);
}

async function elementOf(data: Dataset, id: number): Promise<ReactElement> {
  state.data = deepFreeze(data);
  const answer = await ask("cafes", String(id));
  if (answer.kind !== "page") throw new Error(`/cafes/${id}: ${answer.kind}`);
  return answer.element;
}

const show = (page: ReactElement): HTMLElement => {
  cleanup();
  return render(page).container;
};

const oneSpace = (text: string | null): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** The text a visitor sees, without what only a screen reader says. */
function seen(root: Element): string {
  const copy = root.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll(".sr-only, svg")) hidden.remove();
  return oneSpace(copy.textContent);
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

const hoursHeading = (root: HTMLElement): HTMLElement | null =>
  within(root).queryByRole("heading", { level: 2, name: "Hours" });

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
  const h1 = root.querySelector("h1")!;
  expect(
    figure.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the photo is above the name",
  ).not.toBe(0);
}

beforeEach(() => {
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
    const root = show(await element({ opening_hours: text }));
    expect(hoursLines(root)).toEqual(lines);
    expect(root.querySelector("img")).toBeNull();
  });

  it.each(NO_HOURS)("%j: the page is the one without hours", async (text) => {
    const root = show(await element({ opening_hours: text }));
    expect(hoursHeading(root)).toBeNull();
    const html = markup(root);
    expect(html).toBe(markup(show(await element())));
  });

  it("are shown when no address, website or map is known", async () => {
    const root = show(
      await element({
        opening_hours: TWO_LINES,
        address: null,
        website: null,
        latitude: null,
        longitude: null,
      }),
    );
    expect(hoursLines(root)).toEqual([
      "Mo-Fr 07:00-19:00",
      "Sa,Su 08:00-18:00",
    ]);
  });
});

describe("criterion 2: a photo", () => {
  it("is one image with its credit, above the name", async () => {
    const root = show(await element({}, [photoRow()]));
    expectPhoto(root, "TEST CAFE", {
      cafe_id: 1,
      image_url: IMAGE,
      source_url: SOURCE,
      credit: CREDIT,
    });
  });

  it("fills a 3:2 frame", async () => {
    const { img, figure } = photoIn(show(await element({}, [photoRow()])));
    expect(img.classList).toContain("object-cover");
    const classes = [figure, ...figure.querySelectorAll("*")].flatMap(
      (item) => [...item.classList],
    );
    expect(classes.join(" ")).toMatch(/(^| )aspect-(3\/2|\[3\s*\/\s*2\])( |$)/);
  });

  it("only the first valid row is shown", async () => {
    const first = photoRow({ image_url: `${IMAGE}?n=1`, credit: "First" });
    const root = show(
      await element({}, [
        photoRow({ cafe_id: 2, credit: "Other cafe" }),
        photoRow({ credit: " " }),
        first,
        photoRow({ credit: "Second" }),
      ]),
    );
    expectPhoto(root, "TEST CAFE", first);
    expect(root.innerHTML).not.toMatch(/Other cafe|Second/);
  });

  it.each(["<b>A</b> & B", "Zoe\u0308 紐約 ☕", "A".repeat(300)])(
    "the credit %j is shown as text",
    async (credit) => {
      const row = photoRow({ credit });
      expectPhoto(show(await element({}, [row])), "TEST CAFE", row);
    },
  );
});

describe("criterion 3: no photo from a row that is not valid", () => {
  it("sweep: bad addresses, blank credits and other cafes change nothing", async () => {
    const plain = markup(show(await element()));
    const rows = [
      ...BAD_ADDRESSES.map((image_url) => photoRow({ image_url })),
      ...BAD_ADDRESSES.map((source_url) => photoRow({ source_url })),
      ...["", "  "].map((credit) => photoRow({ credit })),
      photoRow({ cafe_id: 2 }),
    ];
    for (const row of rows) {
      const html = markup(show(await element({}, [row])));
      expect(html, JSON.stringify(row)).toBe(plain);
    }
    expect(markup(show(await element({}, rows)))).toBe(plain);
    expect(markup(show(await element({}, [])))).toBe(plain);
  });
});

describe("criterion 4: an image that does not load", () => {
  // With and without hours, which must stay.
  const CASES = [null, TWO_LINES];

  it.each(CASES)(
    "hours %j: an error leaves the page without a photo",
    async (opening_hours) => {
      const plain = markup(show(await element({ opening_hours })));
      const root = show(await element({ opening_hours }, [photoRow()]));
      fireEvent.error(photoIn(root).img);
      expect(root.querySelector("img, figure, figcaption")).toBeNull();
      expect(markup(root)).toBe(plain);
    },
  );

  it.each(CASES)(
    "hours %j: so does an image that had failed when the page mounts",
    async (opening_hours) => {
      const plain = markup(show(await element({ opening_hours })));
      image.complete = true;
      const root = show(await element({ opening_hours }, [photoRow()]));
      expect(markup(root)).toBe(plain);
    },
  );

  it.each(CASES)(
    "hours %j: so does one that failed before scripts started",
    async (opening_hours) => {
      const plain = markup(show(await element({ opening_hours })));
      const page = await element({ opening_hours }, [photoRow()]);
      cleanup();
      const container = document.createElement("div");
      container.innerHTML = renderToString(page);
      document.body.append(container);
      // Served in the HTML, so it can fail this early.
      expectPhoto(container, "TEST CAFE", photoRow());
      image.complete = true;
      render(page, { container, hydrate: true });
      expect(markup(container)).toBe(plain);
    },
  );

  it.each([
    ["still loading", false, 0],
    ["loaded before the page mounts", true, 1200],
    ["loaded, one pixel wide", true, 1],
  ])("an image %s stays", async (_label, complete, naturalWidth) => {
    Object.assign(image, { complete, naturalWidth });
    const root = show(await element({}, [photoRow()]));
    fireEvent.load(photoIn(root).img);
    expectPhoto(root, "TEST CAFE", photoRow());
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
      const root = document.createElement("div");
      root.innerHTML = renderToString(await elementOf(data, id));
      expect(root.querySelector("img, figure"), `cafe ${id}`).toBeNull();
      expect(root.textContent, `cafe ${id}`).not.toMatch(/photo|hours/i);
    }
  });
});

describe("criterion 6: the four combinations", () => {
  it("have one h1 and the same section order", async () => {
    const [both, hours, photo, neither] = [
      headings(show(await element({ opening_hours: TWO_LINES }, [photoRow()]))),
      headings(show(await element({ opening_hours: TWO_LINES }))),
      headings(show(await element({}, [photoRow()]))),
      headings(show(await element())),
    ];
    expect(neither).toEqual(["H1 TEST CAFE", "H2 Working here", "H2 Find it"]);
    expect(photo).toEqual(neither);
    expect(both).toEqual(hours);
    expect(hours).toHaveLength(4);
    expect(hours[0]).toBe("H1 TEST CAFE");
    expect(hours.filter((title) => title !== "H2 Hours")).toEqual(neither);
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
      const before = headings(show(await elementOf(plain, id)));
      const root = show(await elementOf(data, id));
      expectPhoto(
        root,
        name,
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
