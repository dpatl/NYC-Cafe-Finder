// @vitest-environment jsdom
//
// Task 337, criteria 1 to 4 and 8, and the parts of 6 and 7 that the classes
// decide: the whole card or row opens the cafe, the place line, and unknown
// wishes in one line. Read on the home page, as a visitor meets them; each
// card and row by itself is in search-results.test.tsx.
//
// For a real browser (jsdom lays nothing out): five results on a phone screen
// (5), clicks, Tab, hover, the ring as drawn and 44px (6), no horizontal
// scroll (7).
//
// Assumed: the link's stretched area is a ::before or ::after of the link, as
// the spec says. Left open: which element carries the ring and the hover look.
//
// Real data: the fixture, helpers/search-cafes.ts, helpers/search-items.ts and
// helpers/place-rows.ts. Writes: none.
import { cleanup, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toPublicDataset, type PublicDataset } from "@/lib/public/data";
import { searchCafes } from "@/lib/search/search";
import {
  asOwnerDataset,
  EXAMPLE,
  openHome,
  resultItems,
  type Item,
} from "./helpers/home-page";
import {
  breaksLongWords,
  clickProblems,
  hoverShows,
  lookOf,
  looksLikeLink,
  oneLineBox,
  ringsWhole,
} from "./helpers/item-look";
import { PLACE_ROWS } from "./helpers/place-rows";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
} from "./helpers/search-cafes";
import {
  everythingIn,
  ODD_CAFES,
  placeLine,
  readItem,
  textRuns,
} from "./helpers/search-items";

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

const fixture = (): PublicDataset => toPublicDataset(loadFixture());

function serve(data: PublicDataset): PublicDataset {
  state.data = deepFreeze(asOwnerDataset(data));
  return data;
}

beforeEach(() => {
  serve(fixture());
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();

/** One result of a search, by its cafe. */
async function resultFor(q: string, id: number): Promise<Item> {
  const found = resultItems(await openHome(q)).find((item) => item.id === id);
  if (found === undefined) throw new Error(`"${q}" does not list cafe ${id}`);
  return found;
}

const placeOn = async (q: string, id: number): Promise<string> =>
  readItem((await resultFor(q, id)).element).place;

const saidBy = ({ element }: Item): string[] =>
  readItem(element).said.map(({ text }) => text);

const badgesIn = ({ element }: Item): string[] =>
  [...element.querySelectorAll('[data-slot="badge"]')].map((badge) =>
    squeeze(badge.textContent ?? ""),
  );

const linkIn = ({ element }: Item): HTMLElement =>
  within(element).getByRole("link");

/** A card (a confirmed mention) and a row (none) with the same facts. */
function cardAndRow(
  change: Parameters<typeof searchCafe>[0],
  values: Parameters<typeof searchMention>[1] = {},
): PublicDataset {
  return dataset(
    [searchCafe({ ...change, id: 1 }), searchCafe({ ...change, id: 2 })],
    [searchMention(1, values)],
  );
}

const SEARCHES = [
  "",
  EXAMPLE,
  "wifi",
  "quiet",
  "birch",
  "quiet in Upper East Side",
  "quiet in Manhattan",
  "Williamsburg or Upper East Side",
  "wifi seating laptop quiet outlets",
  "near me",
];

describe("criterion 2: unknown wishes in one line", () => {
  it("three unknown wishes: that single line, and no badge", async () => {
    serve(cardAndRow({}));
    const items = resultItems(await openHome("quiet outlets wifi"));
    expect(items.map(({ kind }) => kind)).toEqual(["card", "row"]);
    for (const item of items) {
      expect(saidBy(item), item.kind).toEqual([
        "No info on noise, outlets or Wi-Fi",
      ]);
      expect(badgesIn(item), item.kind).toEqual([]);
      const [line] = readItem(item.element).said;
      expect(line!.element.closest(".text-muted-foreground")).not.toBeNull();
    }
  });

  it.each([
    ["quiet outlets wifi", { outlets: "many" }, "Outlets", "noise or Wi-Fi"],
    ["wifi quiet outlets", { outlets: "none" }, "No outlets", "Wi-Fi or noise"],
    ["quiet outlets wifi", { noise: "loud" }, "Loud", "outlets or Wi-Fi"],
    [
      "quiet outlets wifi",
      { wifi: "unreliable" },
      "Limited Wi-Fi",
      "noise or outlets",
    ],
  ])("%j with %j: one badge, one line", async (q, values, badge, unknown) => {
    serve(cardAndRow({}, values));
    const item = await resultFor(q, 1);
    expect(badgesIn(item)).toEqual([badge]);
    expect(saidBy(item)).toEqual([badge, `No info on ${unknown}`]);
  });

  it("one unknown of three; none unknown: no line at all", async () => {
    serve(cardAndRow({}, { noise: "quiet", outlets: "few" }));
    expect(saidBy(await resultFor("wifi outlets quiet", 1))).toEqual([
      "Few outlets",
      "Quiet",
      "No info on Wi-Fi",
    ]);
    expect(saidBy(await resultFor("outlets quiet", 1))).toEqual([
      "Few outlets",
      "Quiet",
    ]);
  });

  it.each(["quiet outlets wifi laptop seating", "wifi", EXAMPLE])(
    "sweep for %j: at most one such line, and no unknown as a no",
    async (q) => {
      for (const data of [fixture(), liveSample()]) {
        serve(data);
        const { parsed, results } = searchCafes(data, q, 1);
        const items = resultItems(await openHome(q));
        expect(items).toHaveLength(results.length);
        for (const [index, item] of items.entries()) {
          const { verdicts, cafe } = results[index]!;
          const names = (verdict: string) =>
            parsed.wishes.filter((wish) => verdicts[wish].verdict === verdict);
          const said = saidBy(item);
          const lines = said.filter((text) => text.startsWith("No info"));
          const about = `cafe ${cafe.id}: ${said.join(" / ")}`;
          expect(lines.length, about).toBe(names("unknown").length > 0 ? 1 : 0);
          const nos = said.filter((text) =>
            /^(?:Loud|Very few seats|No (?!info))/.test(text),
          );
          const others = Object.values(verdicts).filter(
            ({ verdict }) => verdict === "no",
          );
          expect(nos.length, about).toBe(others.length);
        }
      }
    },
  );
});

describe("criteria 3 and 4: the place line", () => {
  it.each([
    [EXAMPLE, 611, "Williamsburg · 148 GRAND STREET"],
    ["wifi", 1599, "Brooklyn · 18 GRATTAN STREET"],
    ["birch", 163, "8 SPRUCE ST"],
    ["quiet in Upper East Side", 1201, "Upper East Side · 1834 2 AVENUE"],
    ["quiet", 1201, "Yorkville · 1834 2 AVENUE"],
    // A borough in the search is not a neighborhood to prefer.
    ["quiet in Manhattan", 1201, "Yorkville · 1834 2 AVENUE"],
    [
      "quiet in Williamsburg or Upper East Side",
      1201,
      "Upper East Side · 1834 2 AVENUE",
    ],
    ["", 1201, "Yorkville · 1834 2 AVENUE"],
  ])("%j, cafe %i: %s", async (q, id, line) => {
    expect(await placeOn(q, id)).toBe(line);
  });

  it.each([
    ["the fixture", fixture],
    ["the live sample", liveSample],
    ["odd places", () => dataset([...PLACE_ROWS])],
    ["odd names", () => dataset([...ODD_CAFES])],
  ])("sweep over %s: right, never null, never empty", async (_name, load) => {
    const data = serve(load());
    const cafes = new Map(data.cafes.map((cafe) => [cafe.id, cafe]));
    let seen = 0;
    for (const q of SEARCHES) {
      const { places } = searchCafes(data, q, 1).parsed;
      const root = await openHome({ q, page: "10" });
      expect(root.textContent).not.toMatch(/\bnull\b|undefined|NaN/i);
      for (const { id, element } of resultItems(root)) {
        seen += 1;
        const { place } = readItem(element);
        const about = `${q}: cafe ${id}`;
        expect(place, about).toBe(placeLine(cafes.get(id)!, places));
        expect(place, about).not.toBe("");
        expect(everythingIn(element), about).not.toMatch(
          /\bnull\b|undefined|NaN/i,
        );
      }
    }
    expect(seen).toBeGreaterThan(10);
  });

  it("neither place nor address: no line, not an empty one", async () => {
    serve(
      cardAndRow({
        address: null,
        borough: null,
        latitude: null,
        longitude: null,
      }),
    );
    for (const { element } of resultItems(await openHome("wifi"))) {
      expect(readItem(element).place).toBe("");
      const empty = [...element.querySelectorAll("p, li, ul, dd")].filter(
        (each) => squeeze(each.textContent ?? "") === "",
      );
      expect(empty.map((each) => each.outerHTML)).toEqual([]);
    }
  });
});

describe("criteria 1 and 6: one link that is the whole result", () => {
  it.each([
    ["the fixture", fixture],
    ["the live sample", liveSample],
    ["odd names", () => dataset([...ODD_CAFES])],
  ])("sweep over %s: one link, named after the cafe", async (_name, load) => {
    const data = serve(load());
    const names = new Map(data.cafes.map(({ id, name }) => [id, name]));
    for (const q of SEARCHES) {
      for (const { id, element } of resultItems(await openHome(q))) {
        const about = `${q}: cafe ${id}`;
        const links = within(element).getAllByRole("link");
        expect(links, about).toHaveLength(1);
        expect(links[0]!.getAttribute("href"), about).toBe(`/cafes/${id}`);
        expect(
          within(element).queryAllByRole("link", {
            name: (name) => squeeze(name) === squeeze(names.get(id)!),
          }),
          about,
        ).toHaveLength(1);
        // Nothing else to stop at with Tab.
        expect(
          element.querySelectorAll("button, input, [tabindex], [role=button]"),
          about,
        ).toHaveLength(0);
      }
    }
  });

  describe.each([
    ["card", 1],
    ["row", 2],
  ])("the %s", (kind, id) => {
    async function open() {
      serve(cardAndRow({}, { noise: "quiet", wifi: "good" }));
      const item = await resultFor("quiet outlets", id);
      expect(item.kind).toBe(kind);
      return { look: await lookOf(item.element), link: linkIn(item) };
    }

    it("the link's click area covers all of it, badges too", async () => {
      const { look, link } = await open();
      expect(clickProblems(look, link)).toEqual([]);
    });

    it("keyboard focus rings all of it", async () => {
      const { look, link } = await open();
      expect(ringsWhole(look, link)).toBe(true);
    });

    it("hover changes it, not only the name", async () => {
      const { look, link } = await open();
      expect(hoverShows(look, link)).toBe(true);
    });

    it("the name looks like a link without hover", async () => {
      const { look, link } = await open();
      expect(looksLikeLink(look, link)).toBe(true);
    });
  });
});

describe("criterion 7: long names and addresses", () => {
  const NAME = "N".repeat(120);
  const ADDRESS = "A".repeat(120);

  it.each([
    ["no spaces", NAME, ADDRESS],
    ["Unicode, no spaces", "咖".repeat(120), "é".repeat(120)],
    ["the longest live address", ODD_CAFES[0]!.name, ODD_CAFES[14]!.address!],
  ])(
    "%s: whole in the page, the place on one line",
    async (_n, name, address) => {
      serve(cardAndRow({ name, address }));
      const items = resultItems(await openHome("wifi"));
      expect(items.map(({ kind }) => kind)).toEqual(["card", "row"]);
      for (const item of items) {
        const look = await lookOf(item.element);
        const link = linkIn(item);
        expect(link.textContent, item.kind).toBe(name);
        expect(breaksLongWords(look, link), `${item.kind}: name`).toBe(true);
        expect(oneLineBox(look, link), `${item.kind}: name`).toBeNull();

        expect(readItem(item.element).place).toBe(`Williamsburg · ${address}`);
        const run = textRuns(item.element).find(({ text }) =>
          text.includes(address),
        );
        const box = oneLineBox(look, run!.element);
        expect(box, `${item.kind}: place`).not.toBeNull();
        // The line is cut at its end, not each part by itself.
        expect(box!.textContent).toContain("Williamsburg");
      }
    },
  );
});

describe("criterion 8: the list keeps its order", () => {
  it.each([
    ["", [611, 20, 417, 1049, 3194, 1201, 739, 2562]],
    [EXAMPLE, [611, 2562, 1172, 287, 1234, 2210]],
  ])("%j", async (q, ids) => {
    expect(resultItems(await openHome(q)).map(({ id }) => id)).toEqual(ids);
  });
});
