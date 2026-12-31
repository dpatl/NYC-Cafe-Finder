// @vitest-environment jsdom
//
// Task 461: what the sheet at `/cafes/<id>` says (criteria 2 to 7), opened as
// Next opens it, in the layout it shares with `/`. The same on the built app is
// in `smoke.test.ts`; the map, moving between pages and the sheet's height are
// in `cafe-sheet-map.test.tsx`; hours and photo in
// `cafe-sheet-hours-photo.test.tsx`; the documents in `cafe-sheet-docs.test.ts`.
//
// It replaces the tests of task 311's page (`cafe-page.test.tsx`), which showed
// badges, "No info yet on ...", "Find it" and a small map.
//
// Task 463: the summary, likes and complaints are in `cafe-sheet-summary.test.tsx`;
// the sweeps here check them too, through `expectSheet`.
//
// Task 464: a cafe without work facts suggests others near it, so the sweeps say
// which; the section itself is in `cafe-sheet-nearby.test.tsx`.
//
// What the model says is tested in `src/lib/public/cafe-sheet.test.ts`; here the
// sheet must show it and nothing else. Writes: none (the page only reads).
import { cleanup, within } from "@testing-library/react";
// Loads the fake link once, before the page is loaded.
import "next/link";
import type { Metadata } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataSourceError } from "@/lib/data/source";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import { cafeSheet, type CafeSheet } from "@/lib/public/cafe-sheet";
import { toPublicDataset } from "@/lib/public/data";
import { displayAddress } from "@/lib/public/display-address";
import { displayName } from "@/lib/public/display-name";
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
  cafeSheetOn,
  emptyParts,
  expectSheet,
  factRows,
  h2,
  headOf,
  linkNamed,
  NOTHING_KNOWN,
  oneSpace,
  PLACEHOLDER,
  seen,
  SHEET_LIVE_CAFES,
} from "./helpers/cafe-sheet";
import { resetNavigation } from "./helpers/home-navigation";
import { openApp, pageElement, propsIn, servedHtml } from "./helpers/map-app";
import { expectedNearby } from "./helpers/nearby";
import { pageFile, routeAt } from "./helpers/routes";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "./helpers/rows";
import { installMatchMedia } from "./helpers/search-map";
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
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));
vi.mock(
  "next/link",
  async () => (await import("./helpers/home-navigation")).fakeLink,
);
vi.mock("@/components/map/map-view", () => ({ LazyPublicMap: () => null }));

function serve(data: Dataset): Dataset {
  state.data = deepFreeze(data);
  return data;
}

type Readings = ReadonlyArray<Readonly<Record<string, string>>>;

/** Serves one cafe, id 1, with these columns and confirmed readings. */
const serveCafe = (cafe: Partial<Cafe>, readings: Readings = []): Dataset =>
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

const modelOf = (data: Dataset, id: number): CafeSheet =>
  cafeSheet(toPublicDataset(data), id)!;

const nearbyOf = (data: Dataset, id: number) =>
  expectedNearby(toPublicDataset(data), id);

const LIVE_CAFES = [...ODD_LIVE_CAFES, ...SHEET_LIVE_CAFES];
const liveData = () =>
  makeDataset({ cafes: LIVE_CAFES, mentions: [], matchReviews: [] });

const open = async (address: string): Promise<HTMLElement> =>
  (await openApp(address)).root;

async function metadataOf(id: string, search?: SearchParams) {
  const { generateMetadata } = await loadRoute("cafes");
  if (typeof generateMetadata !== "function") {
    throw new Error(
      "Expected the page of /cafes/<id> to have generateMetadata",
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
  resetNavigation();
  installMatchMedia(390);
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the routes", () => {
  it("/ and /cafes/<id> share one layout, the owner's /cafes has it not", () => {
    const shared = routeAt("/").layouts;
    expect(shared, "a layout both pages are in").toHaveLength(1);
    expect(routeAt("/cafes/739").layouts).toEqual(shared);
    expect(routeAt("/cafes").layouts).toEqual([]);
    expect(pageFile("/cafes")).toBe("src/app/cafes/page.tsx");
  });

  it("both are rendered on each request", async () => {
    for (const address of ["/", "/cafes/739"]) {
      const { page } = routeAt(address);
      const { dynamic } = (await import(/* @vite-ignore */ page)) as {
        dynamic?: unknown;
      };
      expect(dynamic, address).toBe("force-dynamic");
    }
  });
});

describe("criterion 2: /cafes/739 without scripts", () => {
  it("has the name, area, directions, website, address and fact, and no list words", async () => {
    const html = await servedHtml("/cafes/739");
    const box = document.createElement("div");
    box.innerHTML = html;
    document.body.append(box);
    try {
      const sheet = expectSheet(box, modelOf(loadFixture(), 739));
      expect(within(sheet).getByRole("heading", { level: 1 }).textContent).toBe(
        "Felix Roasting Co.",
      );
      for (const text of [
        "Midtown",
        "Directions",
        "Website",
        "450 Park Avenue South, Manhattan, NY 10016",
        "Reports vary on outlets",
      ]) {
        expect(seen(sheet), text).toContain(text);
      }
      expect(html).not.toMatch(/mention|evidence|no info on|\/admin/i);
      expect(html).not.toMatch(/<footer\b|NYC Cafe Finder/);
    } finally {
      box.remove();
    }
  });

  it("the links lead where they say", async () => {
    const sheet = cafeSheetOn(await open("/cafes/739"));
    const [directions] = linkNamed(sheet, /^Directions/);
    const google = new URL(directions!.href);
    expect(google.origin + google.pathname).toBe(
      "https://www.google.com/maps/dir/",
    );
    expect(google.searchParams.get("destination")).toBe(
      "Felix Roasting Co., 450 Park Avenue South, Manhattan, NY 10016",
    );
    expect(linkNamed(sheet, /^Website/)[0]!.href).toBe(
      "https://felixroastingco.com/",
    );
    expect(linkNamed(sheet, /^Open in Apple Maps/)[0]!.hostname).toBe(
      "maps.apple.com",
    );
  });

  it("the sheet is a card with a name of its own", async () => {
    const sheet = cafeSheetOn(await open("/cafes/739"));
    expect(sheet.classList).toContain("bg-card");
    expect(sheet.getAttribute("aria-label")?.trim()).toBeTruthy();
    expect(sheet.getAttribute("aria-label")).not.toBe("Cafes nearby");
  });

  it("one Close control", async () => {
    const sheet = cafeSheetOn(await open("/cafes/739"));
    const named = (role: "button" | "link") =>
      within(sheet).queryAllByRole(role, { name: /^Close/ });
    expect([...named("button"), ...named("link")]).toHaveLength(1);
  });
});

describe("criterion 3: the facts", () => {
  it("sweep: every eligible fixture cafe shows its model, whole", async () => {
    const data = loadFixture();
    expect(eligible(data).length).toBeGreaterThan(40);
    for (const { id } of eligible(data)) {
      expectSheet(
        await open(`/cafes/${id}`),
        modelOf(data, id),
        nearbyOf(data, id),
      );
    }
  });

  it("sweep: so do the oddest live cafes", async () => {
    const data = serve(liveData());
    expect(LIVE_CAFES.length).toBeGreaterThan(25);
    for (const { id } of LIVE_CAFES) {
      expectSheet(
        await open(`/cafes/${id}`),
        modelOf(data, id),
        nearbyOf(data, id),
      );
    }
  });

  it("sweep: the readings of real cafes that disagree", async () => {
    expect(REAL_READINGS.length).toBeGreaterThan(10);
    for (const { work_friendly, readings } of REAL_READINGS) {
      const data = serveCafe({ work_friendly }, readings);
      expectSheet(await open("/cafes/1"), modelOf(data, 1));
    }
  });

  it("2210: the quiet line, no heading, and its place", async () => {
    const root = await open("/cafes/2210");
    const sheet = cafeSheetOn(root);
    expect(seen(sheet)).toContain("Puerh Brooklyn teashop");
    expect(seen(sheet)).toContain("174 Grand St, Brooklyn, NY 11211");
    expect(seen(sheet).split(NOTHING_KNOWN)).toHaveLength(2);
    expect(h2(root, "Good to know")).toBeNull();
    expect(linkNamed(sheet, /^Website/)).toHaveLength(1);
  });

  // Amended by task 463 (was: nothing is said of the summary and the likes).
  it.each([417, 608, 611])(
    "%i, whose facts are all liked or complained of: no Good to know and no quiet line",
    async (id) => {
      const sheet = cafeSheetOn(await open(`/cafes/${id}`));
      expect(h2(sheet, "What people like")).not.toBeNull();
      expect(h2(sheet, "Good to know")).toBeNull();
      expect(seen(sheet)).not.toContain("Not enough info");
      expect(emptyParts(sheet)).toEqual([]);
    },
  );

  it("each row has a mark, and a fact's icon only where it is confirmed", async () => {
    const data = loadFixture();
    let icons = 0;
    for (const id of [1049, 2562, 3194, 287, 1599, 739]) {
      const rows = factRows(cafeSheetOn(await open(`/cafes/${id}`)));
      const { goodToKnow } = modelOf(data, id);
      expect(rows).toHaveLength(goodToKnow.length);
      rows.forEach((row, i) => {
        const { icon, label } = goodToKnow[i]!;
        const drawn = row.querySelectorAll('[data-slot="fact-icon"]');
        // "No Wi-Fi" never gets the green Wi-Fi icon.
        expect(drawn, `${id} ${label}`).toHaveLength(icon === null ? 0 : 1);
        icons += drawn.length;
        expect(
          row.querySelector("span, svg, i"),
          `${id} ${label}: a mark`,
        ).not.toBeNull();
      });
    }
    expect(icons).toBeGreaterThanOrEqual(3);
  });

  it("a mention that still needs review says nothing", async () => {
    const data = serveCafe({}, [{ wifi: "good", outlets: "many" }]);
    serve({
      ...data,
      mentions: data.mentions.map((row) => ({ ...row, needs_review: true })),
    });
    const sheet = cafeSheetOn(await open("/cafes/1"));
    expect(factRows(sheet)).toEqual([]);
    expect(seen(sheet)).toContain(NOTHING_KNOWN);
  });

  it.each([null, "", "  "])(
    "address, borough, zip and website %j: no Address part, and directions by the coordinates",
    async (empty) => {
      const data = serveCafe({
        name: "CHE",
        address: empty,
        borough: empty,
        zipcode: empty,
        website: empty,
        latitude: 40.7,
        longitude: -73.9,
      });
      const sheet = expectSheet(await open("/cafes/1"), modelOf(data, 1));
      expect(linkNamed(sheet, /^Directions/)[0]!.href).toContain("40.7");
    },
  );

  it("nothing at all but a name: no button either, and the sheet is whole", async () => {
    const data = serveCafe({
      address: null,
      borough: null,
      zipcode: null,
      website: null,
    });
    const sheet = expectSheet(await open("/cafes/1"), modelOf(data, 1));
    expect(sheet.querySelectorAll('a[href^="http"]')).toHaveLength(0);
    expect(seen(sheet)).toContain(NOTHING_KNOWN);
  });

  it.each([
    "</h1><script>alert(461)</script>",
    "Cafe\u0301 ☕ 咖啡 \u200bקפה",
    "A".repeat(300),
    `${"Made Up Name ".repeat(5)}Coffeehouse`,
  ])("the name %j is shown as text", async (name) => {
    const data = serveCafe({ name });
    const root = await open("/cafes/1");
    expect(root.querySelector("script")).toBeNull();
    expectSheet(root, modelOf(data, 1));
  });
});

describe("criterion 4: 163, which has no coordinates", () => {
  it("is a complete sheet, with no word on a map or website", async () => {
    const root = await open("/cafes/163");
    const sheet = expectSheet(root, modelOf(loadFixture(), 163));
    expect(seen(sheet)).toContain("Birch Coffee");
    expect(seen(sheet)).toContain("8 Spruce St, 07074");
    expect(linkNamed(sheet, /^Directions/)).toHaveLength(1);
    expect(seen(sheet)).not.toMatch(/not on the map|website/i);
    // It has no area: no empty line stands in for it.
    expect(seen(headOf(sheet))).toBe("Birch Coffee");
  });
});

describe("criterion 5: the buttons", () => {
  // That it fills the width is for the browser; here, that it stands alone.
  it("without a website Directions is the only button", async () => {
    const sheet = cafeSheetOn(await open("/cafes/611"));
    const [directions, ...more] = linkNamed(sheet, /^Directions/);
    expect(more).toEqual([]);
    expect(linkNamed(sheet, /website/i)).toEqual([]);
    expect([...directions!.parentElement!.children].map(seen)).toEqual([
      "Directions",
    ]);
  });

  it("Directions is the main one, Website the second", async () => {
    const sheet = cafeSheetOn(await open("/cafes/739"));
    const [directions] = linkNamed(sheet, /^Directions/);
    const [website] = linkNamed(sheet, /^Website/);
    expect(directions!.classList).toContain("bg-primary");
    expect(website!.classList).toContain("bg-secondary");
    expect(website!.classList).not.toContain("bg-primary");
  });

  it.each([
    "javascript:alert(461)",
    "https://capitalone.com@example.test/",
    REAL_BAD_WEBSITE,
    "",
    "   ",
  ])("website %j is no link, and is not shown", async (website) => {
    serveCafe({ website });
    const root = await open("/cafes/1");
    expect(linkNamed(cafeSheetOn(root), /website/i)).toEqual([]);
    if (website.trim() !== "") expect(root.innerHTML).not.toContain(website);
  });
});

describe("criterion 6: what is not found", () => {
  it.each([...NOT_CANONICAL, "999999", "738", "9007199254740991"])(
    "%j",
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

  it.each(["/cafes/999999", "/cafes/abc", "/cafes/37"])(
    "%s shows today's page alone: one h1, a link home, no list or map",
    async (address) => {
      const root = await open(address);
      expect(
        within(root)
          .getAllByRole("heading", { level: 1 })
          .map(({ textContent }) => textContent),
      ).toEqual(["Nothing at this address"]);
      expect(
        within(root)
          .getByRole("link", { name: "Back to the search" })
          .getAttribute("href"),
      ).toBe("/");
      expect(root.querySelector('[data-slot="sheet"]')).toBeNull();
    },
  );

  // Streaming would turn the 404 into a 200.
  it("no loading.tsx around the page", async () => {
    const { existsSync } = await import("node:fs");
    const path = await import("node:path");
    const top = path.dirname(routeAt("/map").page); // src/app/map
    let folder = path.dirname(routeAt("/cafes/739").page);
    while (folder.startsWith(path.dirname(top))) {
      expect(existsSync(path.join(folder, "loading.tsx")), folder).toBe(false);
      folder = path.dirname(folder);
    }
  });
});

describe("criterion 7: title and description", () => {
  it("/cafes/611", async () => {
    const { title, description } = await metadataOf("611");
    expect(title).toBe("Devocion | NYC Cafe Finder");
    expect(description).toMatch(/^Devocion, 148 Grand Street, Brooklyn\b/);
    // The form is kept: the place, then the facts.
    expect(description).toMatch(/plenty of outlets/i);
    expect(description.endsWith(".")).toBe(true);
  });

  it.each([
    ["the fixture", () => loadFixture()],
    ["the oddest live cafes", liveData],
  ])("sweep over %s: each names its cafe, no quote", async (_name, load) => {
    const data = serve(load());
    const secrets = secretsOf(loadFixture());
    for (const { id, name, address } of eligible(data)) {
      const { title, description } = await metadataOf(String(id));
      const about = `cafe ${id}`;
      expect(title, about).toBe(`${displayName(name)} | NYC Cafe Finder`);
      expect(description.startsWith(displayName(name)), about).toBe(true);
      if (address !== null) {
        expect(description, about).toContain(displayAddress(address.trim()));
      }
      expect(description, about).not.toMatch(PLACEHOLDER);
      expect(description, about).not.toMatch(
        /conflict|mention|evidence|viewer/i,
      );
      expect(description, about).not.toMatch(/,\s*[,.]|\s[,.]/);
      expect(leakedIn(oneSpace(description), secrets), about).toEqual([]);
    }
  });

  it.each([
    "/cafes/739?view=source",
    "/cafes/739?q=quiet&page=2",
    "/cafes/739?q=zzyzx&with=wifi,outlets",
    "/cafes/739?view=%C3%A9%0D%0ASet-Cookie:a=b",
  ])("%s shows the same sheet", async (address) => {
    const plain = cafeSheetOn(await open("/cafes/739")).innerHTML;
    expect(cafeSheetOn(await open(address)).innerHTML).toBe(plain);
  });
});

describe("nothing private", () => {
  it("sweep: no quote, source, creator or owner page in any fixture sheet, nor in what its client parts are given", async () => {
    const data = loadFixture();
    const secrets = secretsOf(data);
    expect(secrets.length).toBeGreaterThan(100);
    for (const { id } of eligible(data)) {
      const address = `/cafes/${id}`;
      const sent = propsIn(await pageElement(address));
      const root = await open(address);
      const about = `cafe ${id}`;
      expect(
        leakedIn(
          oneSpace(`${sent} ${root.textContent} ${root.innerHTML}`),
          secrets,
        ),
        about,
      ).toEqual([]);
      expect(root.innerHTML, about).not.toMatch(/conflict|mention|evidence/i);
      expect(root.querySelector('a[href*="/admin"]'), about).toBeNull();
      // Task 358: no score yet.
      expect(root.querySelector('[data-slot="score"]'), about).toBeNull();
      expect(seen(cafeSheetOn(root)), about).not.toMatch(/\d\/10\b/);
    }
  });
});

describe("a data source problem", () => {
  it.each(["/", "/cafes/739", "/cafes/999999", "/?q=wifi"])(
    "%s shows one plain message, and the detail is only logged",
    async (address) => {
      const log = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      state.error = new DataSourceError("CAFE_DATA_SOURCE is bogus.");
      const root = await open(address);
      const alerts = within(root).getAllByRole("alert");
      expect(alerts).toHaveLength(1);
      expect(oneSpace(alerts[0]!.textContent)).toContain(PLAIN_PROBLEM);
      expect(root.querySelectorAll("h1")).toHaveLength(1);
      expect(oneSpace(root.textContent).split(PLAIN_PROBLEM)).toHaveLength(2);
      expect(root.innerHTML).not.toMatch(/CAFE_DATA_SOURCE|bogus/);
      expect(root.querySelector('[data-slot="sheet"]')).toBeNull();
      expect(logged(log.mock.calls)).toContain("CAFE_DATA_SOURCE is bogus.");
      await expect(metadataOf("739")).resolves.toBeDefined();
    },
  );

  it("another failure is not hidden as one", async () => {
    state.error = new TypeError("boom");
    await expect(pageElement("/cafes/739")).rejects.toThrow("boom");
    await expect(pageElement("/")).rejects.toThrow("boom");
  });
});
