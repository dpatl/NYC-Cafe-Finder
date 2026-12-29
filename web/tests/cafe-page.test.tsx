// @vitest-environment jsdom
//
// Task 311: the public cafe page at `/cafes/<id>`, opened as Next opens it.
// The statuses and the served HTML of the built app are in `smoke.test.ts`,
// the documents and screenshots in `cafe-page-docs.test.ts`; criterion 10 (tap
// areas, focus ring, no sideways scroll) needs a browser.
//
// What the page model says is tested in `src/lib/public/cafe-page.test.ts`;
// here the page must show all of it and nothing else. MapLibre needs a
// browser, so the lazy map is replaced by a stand-in that notes its place.
import { cleanup, render, within } from "@testing-library/react";
import type { Metadata } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataSourceError } from "@/lib/data/source";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import { publicCafePage, type PublicCafePage } from "@/lib/public/cafe-page";
import { toPublicDataset } from "@/lib/public/data";
import {
  ask,
  leakedIn,
  loadRoute,
  NOT_CANONICAL,
  ODD_LIVE_CAFES,
  propsFor,
  secretsOf,
  type SearchParams,
} from "./helpers/cafe-page";
import { REAL_BAD_WEBSITE, REAL_READINGS } from "./helpers/cafe-page-sample";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "./helpers/rows";
import { logged, PLAIN_PROBLEM } from "./helpers/visitor-words";

const state = vi.hoisted(() => ({
  data: null as unknown,
  error: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () =>
    state.error === null
      ? Promise.resolve(state.data)
      : Promise.reject(state.error as Error),
}));
vi.mock("@/components/map/map-view", () => ({
  LazyPublicMap: ({ focus }: { focus: [number, number] }) => (
    <div data-lng-lat={focus.join()} />
  ),
}));

const NO_DETAILS = "We have no details on working here yet.";
/** What a missing value must never be shown as. */
const PLACEHOLDER =
  /\bnull\b|undefined|\bNaN\b|not set|unknown|not recorded|\[object/i;

function serve(data: Dataset): Dataset {
  state.data = deepFreeze(data);
  return data;
}

/** Serves one cafe, id 1, with these columns and confirmed readings. */
const serveCafe = (
  cafe: Partial<Cafe>,
  readings: ReadonlyArray<Readonly<Record<string, string>>> = [],
): Dataset =>
  serve(
    makeDataset({
      cafes: [cafeRow(cafe)],
      documents: [documentRow()],
      mentions: readings.map((reading, index) =>
        mentionRow({
          id: 1000 + index,
          attributes: Object.fromEntries(
            Object.entries(reading).map(([key, value]) => [
              key,
              entry(value, "a private quote"),
            ]),
          ),
        }),
      ),
      matchReviews: [],
    }),
  );

const eligible = (data: Dataset): Cafe[] =>
  data.cafes.filter(({ match_exclude }) => match_exclude === null);

const modelOf = (data: Dataset, id: number): PublicCafePage =>
  publicCafePage(toPublicDataset(data), id)!;

/** Opens the page in an empty document. */
async function open(
  id: number | string,
  search?: SearchParams,
): Promise<HTMLElement> {
  cleanup();
  const answer = await ask("cafes", String(id), search);
  if (answer.kind !== "page") throw new Error(`/cafes/${id}: ${answer.kind}`);
  return render(answer.element).container;
}

const oneSpace = (text: string | null): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** The text a visitor sees, without what only a screen reader says. */
function seen(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll(".sr-only, svg")) hidden.remove();
  return oneSpace(copy.textContent);
}

const badges = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('[data-slot="badge"]'),
];

const noInfoLines = (root: HTMLElement): string[] =>
  [...root.querySelectorAll("p")]
    .map(seen)
    .filter((text) => /^No info/i.test(text));

const heading = (root: HTMLElement, name: string): HTMLElement | null =>
  within(root).queryByRole("heading", { level: 2, name });

const websiteLinks = (root: HTMLElement): HTMLAnchorElement[] => [
  ...root.querySelectorAll<HTMLAnchorElement>('a:not([href="/"])'),
];

const mapBox = (root: HTMLElement): HTMLElement | null =>
  within(root).queryByRole("group", { name: /^Map showing / });

const isBefore = (first: Node, second: Node): boolean =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

/** The text from the end of `from` to the start of `to`, or to the end. */
function textBetween(root: HTMLElement, from: Node, to?: Node | null): string {
  const range = document.createRange();
  range.setStartAfter(from);
  if (to) range.setEndBefore(to);
  else range.setEnd(root, root.childNodes.length);
  return oneSpace(range.toString());
}

/** Everything the page must show for a cafe, and that it shows no more. */
function expectShown(root: HTMLElement, page: PublicCafePage): void {
  const about = `cafe ${page.id}`;
  const h1s = root.querySelectorAll("h1");
  expect(h1s, about).toHaveLength(1);
  expect(h1s[0]!.textContent, about).toBe(page.name);

  const back = within(root).getByRole("link", { name: "Back to the search" });
  expect(back.getAttribute("href"), about).toBe("/");
  expect(isBefore(back, h1s[0]!), about).toBe(true);

  const work = heading(root, "Working here");
  expect(work, `${about}: Working here`).not.toBeNull();
  expect(isBefore(h1s[0]!, work!), about).toBe(true);
  expect(badges(root).map(seen), about).toEqual(
    page.facts.map(({ label }) => label),
  );
  const text = seen(root);
  if (page.facts.length === 0) {
    expect(text.split(NO_DETAILS), about).toHaveLength(2);
    expect(noInfoLines(root), about).toEqual([]);
  } else {
    expect(text, about).not.toContain(NO_DETAILS);
    const last = page.noInfoOn.at(-1);
    const before = page.noInfoOn.slice(0, -1).join(", ");
    expect(noInfoLines(root), about).toEqual(
      last === undefined
        ? []
        : [`No info yet on ${before === "" ? "" : `${before} or `}${last}.`],
    );
  }

  const { address, borough, zipcode } = page.place;
  const parts = [address, borough, zipcode].flatMap((part) =>
    part === undefined ? [] : [oneSpace(part)],
  );
  if (parts.length > 0) {
    const line = textBetween(root, h1s[0]!, work);
    expect(
      parts.some((part) => line.includes(part)),
      `${about}: place line "${line}"`,
    ).toBe(true);
  }
  if (borough !== undefined) expect(text, about).toContain(borough);
  // A missing part leaves no comma or dot behind.
  for (const item of root.querySelectorAll("p, address, li, dd")) {
    expect(seen(item), about).not.toMatch(/^[,·|]|[,·|]$|[,·|]\s*[,·|]/);
  }

  const find = heading(root, "Find it");
  const hasPlace =
    address !== undefined || page.website !== null || page.location !== null;
  expect(find !== null, `${about}: Find it`).toBe(hasPlace);
  if (find !== null) {
    expect(isBefore(work!, find), about).toBe(true);
    if (address !== undefined) {
      expect(textBetween(root, find), about).toContain(oneSpace(address));
    }
  }

  const links = websiteLinks(root);
  expect(
    links.map((link) => [link.getAttribute("href"), seen(link)]),
    about,
  ).toEqual(page.website ? [[page.website.href, page.website.label]] : []);
  for (const link of links) {
    expect(link.target, about).toBe("_blank");
    expect(link.rel, about).toBe("noopener noreferrer");
    expect(link.querySelector("svg"), `${about}: link icon`).not.toBeNull();
    expect(isBefore(find!, link), about).toBe(true);
  }

  const box = mapBox(root);
  expect(box !== null, `${about}: map`).toBe(page.location !== null);
  if (box !== null && page.location !== null) {
    expect(isBefore(find!, box), about).toBe(true);
    expect(
      box.querySelector("[data-lng-lat]")?.getAttribute("data-lng-lat"),
      about,
    ).toBe([page.location.longitude, page.location.latitude].join());
  }

  expect(text, about).not.toMatch(PLACEHOLDER);
}

async function metadataOf(id: string, search?: SearchParams) {
  const { generateMetadata } = await loadRoute("cafes");
  if (typeof generateMetadata !== "function") {
    throw new Error(
      "Expected app/cafes/[id]/page.tsx to have generateMetadata",
    );
  }
  const { title, description } = (await generateMetadata(
    propsFor(id, search),
    Promise.resolve({}),
  )) as Metadata;
  return {
    title:
      typeof title === "object" && title !== null && "absolute" in title
        ? title.absolute
        : title,
    description: description ?? "",
  };
}

beforeEach(() => {
  state.error = null;
  serve(loadFixture());
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("criterion 1: /cafes/611 on the fixture", () => {
  it("has the name, the address, two facts and one line for the rest", async () => {
    const root = await open(611);
    expect(within(root).getByRole("heading", { level: 1 }).textContent).toBe(
      "DEVOCION",
    );
    expect(seen(root)).toContain("148 GRAND STREET");
    expect(badges(root).map(seen)).toEqual([
      "Work friendly",
      "Plenty of outlets",
    ]);
    expect(noInfoLines(root)).toEqual([
      "No info yet on Wi-Fi, noise or seating.",
    ]);
  });

  it("is rendered on each request", async () => {
    expect((await loadRoute("cafes")).dynamic).toBe("force-dynamic");
  });
});

describe("criterion 2: facts and the website", () => {
  it("/cafes/739 has its facts and an external link that shows the host", async () => {
    const root = await open(739);
    expect(badges(root).map(seen)).toEqual([
      "Wi-Fi",
      "Reports vary on outlets",
    ]);
    const [link, ...others] = websiteLinks(root);
    expect(others).toEqual([]);
    expect(new URL(link!.href).href).toBe("https://felixroastingco.com/");
    expect(seen(link!)).toBe("felixroastingco.com");
    expect(link!.target).toBe("_blank");
    expect(link!.rel).toBe("noopener noreferrer");
  });

  it("/cafes/287 says no Wi-Fi and no outlets", async () => {
    expect(badges(await open(287)).map(seen)).toEqual([
      "No Wi-Fi",
      "No outlets",
    ]);
  });

  it("the badges have the tones of the search: yes, partly, varies, no", async () => {
    serveCafe({ work_friendly: true }, [
      { wifi: "none", outlets: "few", noise: "quiet", seating: "ample" },
      { noise: "loud" },
    ]);
    const root = await open(1);
    expect(
      badges(root).map((badge) => [
        seen(badge),
        ["bg-success", "bg-secondary", "border-input"].filter((name) =>
          badge.classList.contains(name),
        ),
      ]),
    ).toEqual([
      ["Work friendly", ["bg-success"]],
      ["No Wi-Fi", ["bg-secondary"]],
      ["Few outlets", ["border-input"]],
      ["Reports vary on noise", ["border-input"]],
      ["Plenty of seats", ["bg-success"]],
    ]);
    // Every subject is known.
    expect(noInfoLines(root)).toEqual([]);
  });

  it("sweep: the readings of real cafes that disagree get the labels of the spec", async () => {
    expect(REAL_READINGS.length).toBeGreaterThan(10);
    for (const { id, work_friendly, readings, labels } of REAL_READINGS) {
      const data = serveCafe({ work_friendly }, readings);
      const root = await open(1);
      expect(badges(root).map(seen), `live cafe ${id}`).toEqual(labels);
      expectShown(root, modelOf(data, 1));
    }
  });

  it.each([
    ["devo\u200bcion.com", "devocion.com"],
    ["devocion.com/\u202egpj.exe", "devocion.com"],
    ["HTTPS://WWW.Devocion.COM/Menu?a=1&b=2#top", "devocion.com"],
  ])("website %j is shown as its host only", async (website, label) => {
    serveCafe({ website });
    const root = await open(1);
    expect(websiteLinks(root).map(seen)).toEqual([label]);
    expect(root.textContent).not.toMatch(/[\u200b\u202e]/);
  });

  it.each([
    "javascript:alert(311)",
    "https://capitalone.com@example.test/",
    REAL_BAD_WEBSITE,
    "",
    "   ",
  ])("website %j is no link, and its text is not shown", async (website) => {
    serveCafe({ website });
    const root = await open(1);
    expect(websiteLinks(root)).toEqual([]);
    if (website.trim() !== "") expect(root.innerHTML).not.toContain(website);
    expect(seen(root)).not.toMatch(/website/i);
  });
});

describe("criterion 3: sparse pages look finished", () => {
  it("/cafes/2210 has its place, website, map and one sentence, no badge", async () => {
    const root = await open(2210);
    expect(within(root).getByRole("heading", { level: 1 }).textContent).toBe(
      "Puerh Brooklyn teashop",
    );
    expect(seen(root)).toContain("174 Grand St");
    expect(websiteLinks(root).map(seen)).toEqual(["puerhbrooklyn.com"]);
    expect(mapBox(root)).not.toBeNull();
    expect(seen(root)).toContain(NO_DETAILS);
    expect(badges(root)).toEqual([]);
    expect(noInfoLines(root)).toEqual([]);
  });

  it("/cafes/163 has no map, no website and no words for what is missing", async () => {
    const root = await open(163);
    expect(within(root).getByRole("heading", { level: 1 }).textContent).toBe(
      "BIRCH COFFEE",
    );
    expect(seen(root)).toContain("8 SPRUCE ST");
    expect(mapBox(root)).toBeNull();
    expect(websiteLinks(root)).toEqual([]);
    expect(seen(root)).not.toMatch(PLACEHOLDER);
    expect(seen(root)).not.toMatch(/website|\bmap\b/i);
  });

  it.each([null, "", "  "])(
    "with every column %j there is no Find it section",
    async (empty) => {
      serveCafe({
        name: "CHE",
        address: empty,
        borough: empty,
        zipcode: empty,
        website: empty,
      });
      const root = await open(1);
      expect(heading(root, "Find it")).toBeNull();
      expect(heading(root, "Working here")).not.toBeNull();
      expect(seen(root)).toContain(NO_DETAILS);
      expect(seen(root)).not.toMatch(PLACEHOLDER);
    },
  );

  it.each([
    [0, 0],
    [40.7, null],
  ])(
    "coordinates %j, %j follow the page model",
    async (latitude, longitude) => {
      const data = serveCafe({ latitude, longitude });
      expectShown(await open(1), modelOf(data, 1));
    },
  );

  it("a latitude no map can show leaves the map out, not the page", async () => {
    serveCafe({ latitude: 91, longitude: -73.9 });
    const root = await open(1);
    expect(mapBox(root)).toBeNull();
    expect(seen(root)).toContain("1 TEST STREET");
  });

  it("a mention that still needs review says nothing", async () => {
    const data = serveCafe({}, [{ wifi: "good", outlets: "many" }]);
    serve({
      ...data,
      mentions: data.mentions.map((row) => ({ ...row, needs_review: true })),
    });
    const root = await open(1);
    expect(badges(root)).toEqual([]);
    expect(seen(root)).toContain(NO_DETAILS);
  });
});

describe("criteria 1 to 3 as a sweep", () => {
  it("every eligible fixture cafe shows its page model, whole", async () => {
    const data = loadFixture();
    expect(eligible(data).length).toBeGreaterThan(40);
    for (const { id } of eligible(data)) {
      expectShown(await open(id), modelOf(data, id));
    }
  });

  it("so do the oddest live cafes", async () => {
    const data = serve(
      makeDataset({ cafes: [...ODD_LIVE_CAFES], matchReviews: [] }),
    );
    for (const { id } of ODD_LIVE_CAFES) {
      expectShown(await open(id), modelOf(data, id));
    }
  });

  it.each([
    "</h1><script>alert(311)</script>",
    "Cafe\u0301 ☕ 咖啡 \u200bקפה",
    "A".repeat(300),
  ])("the name %j is shown as text", async (name) => {
    const data = serveCafe({ name });
    const root = await open(1);
    expect(root.querySelector("script")).toBeNull();
    expectShown(root, modelOf(data, 1));
  });
});

describe("criterion 4: what is not found", () => {
  it.each(NOT_CANONICAL)("%j", async (id) => {
    expect(await ask("cafes", id)).toEqual({ kind: "not found" });
  });

  it.each(["999999", "738", "9007199254740991"])(
    "%s, which no cafe has",
    async (id) => {
      expect(await ask("cafes", id)).toEqual({ kind: "not found" });
    },
  );

  it("every match-excluded fixture cafe, 37 among them", async () => {
    const excluded = loadFixture().cafes.filter(
      ({ match_exclude }) => match_exclude !== null,
    );
    expect(excluded.map(({ id }) => id)).toContain(37);
    for (const { id } of excluded) {
      expect(await ask("cafes", String(id)), `cafe ${id}`).toEqual({
        kind: "not found",
      });
    }
  });
});

describe("criterion 5: nothing but the verdicts", () => {
  it("sweep: no quote, source, creator or owner link in any fixture page", async () => {
    const data = loadFixture();
    const secrets = secretsOf(data);
    expect(secrets.length).toBeGreaterThan(100);
    for (const { id } of eligible(data)) {
      const root = await open(id);
      const about = `cafe ${id}`;
      expect(
        leakedIn(oneSpace(`${root.textContent} ${root.innerHTML}`), secrets),
        about,
      ).toEqual([]);
      expect(root.innerHTML, about).not.toMatch(/conflict|mention|evidence/i);
      expect(root.querySelector('a[href*="/admin"]'), about).toBeNull();
    }
  });
});

describe("criterion 7: title, description and old addresses", () => {
  it("/cafes/611 is described by its place and facts", async () => {
    const { title, description } = await metadataOf("611");
    expect(title).toBe("DEVOCION | NYC Cafe Finder");
    expect(description).toContain("DEVOCION");
    expect(description).toMatch(/Brooklyn|148 GRAND STREET/i);
    expect(description).toMatch(/work friendly/i);
    expect(description).toMatch(/outlets/i);
  });

  it.each([
    ["the fixture", () => loadFixture()],
    [
      "the oddest live cafes",
      () => makeDataset({ cafes: [...ODD_LIVE_CAFES], matchReviews: [] }),
    ],
  ])("sweep over %s: each names its cafe, no quote", async (_name, load) => {
    const data = serve(load());
    const secrets = secretsOf(loadFixture());
    for (const { id, name } of eligible(data)) {
      const { title, description } = await metadataOf(String(id));
      expect(title).toBe(`${name} | NYC Cafe Finder`);
      expect(description).toContain(name);
      expect(description).not.toMatch(PLACEHOLDER);
      expect(description).not.toMatch(/conflict|mention|evidence|viewer/i);
      expect(description).not.toMatch(/,\s*[,.]|\s[,.]/);
      expect(leakedIn(oneSpace(description), secrets), `cafe ${id}`).toEqual(
        [],
      );
    }
  });

  it.each<[SearchParams]>([
    [{ view: "source" }],
    [{ view: ["source", "attribute"] }],
    [{ view: "" }],
    [{ q: "quiet", page: "2" }],
    [{ view: "é☕\r\nSet-Cookie: a=b" }],
  ])("%j shows the same page", async (search) => {
    const plain = (await open(739)).innerHTML;
    expect((await open(739, search)).innerHTML).toBe(plain);
    expect(await metadataOf("739", search)).toEqual(await metadataOf("739"));
  });
});

describe("criterion 8: a data source problem", () => {
  // Amended by task 336 (was: the page shows the setting).
  it("is shown by the page, and the title does not crash", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.error = new DataSourceError("CAFE_DATA_SOURCE is bogus.");
    const root = await open(739);
    expect(oneSpace(within(root).getByRole("alert").textContent)).toContain(
      PLAIN_PROBLEM,
    );
    expect(root.innerHTML).not.toMatch(/CAFE_DATA_SOURCE|bogus/);
    expect(logged(log.mock.calls)).toContain("CAFE_DATA_SOURCE is bogus.");
    expect(root.querySelectorAll("h1")).toHaveLength(1);
    expect(root.textContent).not.toContain("FELIX");
    await expect(metadataOf("739")).resolves.toBeDefined();
    log.mockRestore();
  });

  it("another failure is not hidden as one", async () => {
    state.error = new TypeError("boom");
    await expect(ask("cafes", "739")).rejects.toThrow("boom");
  });
});
