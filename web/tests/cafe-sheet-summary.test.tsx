// @vitest-environment jsdom
//
// Task 463: the cafe sheet opens with the summary, then what people like and
// complain about, and shows hours and a photo when known (criteria 1 to 7).
// `expectSheet` compares every text of the sheet, in its order, with the model
// `cafeSheet` gives, so a part that is missing, said twice, out of place or not
// asked for fails.
//
// Elsewhere: photo rows, failing images and stored hours in
// `cafe-sheet-hours-photo.test.tsx`; odd live names and addresses in
// `cafe-sheet.test.tsx`; the built app in `smoke.test.ts`; documents and
// screenshots in `cafe-sheet-docs.test.ts`.
//
// Read as markup, so the order here is that of the document. What is drawn
// (the photo's place and corners, sideways scroll, contrast, focus rings, the
// height at peek) needs a browser. Writes: none, the page only reads.
import { cleanup, fireEvent, render, within } from "@testing-library/react";
// Loads the fake link once, before the page is loaded.
import "next/link";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CafeHeading } from "@/components/cafe/sheet-content";
import type { Cafe, Dataset } from "@/lib/data/types";
import { cafeSheet, type CafeSheet } from "@/lib/public/cafe-sheet";
import { toPublicDataset } from "@/lib/public/data";
import {
  cafeSheetOn,
  COMPLAINTS,
  everythingCafe,
  expectSheet,
  factRows,
  h2,
  headOf,
  LIKES,
  NO_SUMMARY,
  NOTHING_KNOWN,
  oneCafe,
  rowsUnder,
  seen,
  SEVEN_DAYS,
  spoken,
} from "./helpers/cafe-sheet";
import { resetNavigation } from "./helpers/home-navigation";
import { photoRow, type PhotoRow } from "./helpers/hours-photo";
import { openApp, pageElement, propsIn } from "./helpers/map-app";
import { expectedNearby } from "./helpers/nearby";
import { liveAbove, liveBelow } from "./helpers/overview-live";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { installMatchMedia } from "./helpers/search-map";
import type { Values } from "./helpers/summary-sample";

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

const modelOf = (data: Dataset, id: number): CafeSheet =>
  cafeSheet(toPublicDataset(data), id)!;

/** Opens a cafe and checks all of its sheet against the model. */
async function whole(data: Dataset, id = 1) {
  state.data = deepFreeze(data);
  const { root } = await openApp(`/cafes/${id}`);
  const model = modelOf(data, id);
  // Task 464: which cafes a sheet without work facts suggests.
  const nearby = expectedNearby(toPublicDataset(data), id);
  return { root, sheet: expectSheet(root, model, nearby), model };
}

/** Opens a cafe of the fixture. */
async function open(id: number): Promise<HTMLElement> {
  state.data = deepFreeze(loadFixture());
  return cafeSheetOn((await openApp(`/cafes/${id}`)).root);
}

const labelsOf = (points: ReadonlyArray<{ label: string }>) =>
  points.map(({ label }) => label);

const TWO_LINES = "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00";

beforeEach(() => {
  resetNavigation();
  installMatchMedia(390);
  // An image is still loading; jsdom would call it failed.
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
    false,
  );
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("criterion 1: what the model holds, in order, each once", () => {
  it("sweep: every eligible fixture cafe", async () => {
    const data = loadFixture();
    const ids = data.cafes
      .filter(({ match_exclude }) => match_exclude === null)
      .map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(40);
    const summed = [];
    for (const id of ids) {
      const { model } = await whole(data, id);
      if (model.enoughForSummary) summed.push(id);
    }
    expect(summed).toEqual(expect.arrayContaining([417, 608, 611, 739, 1201]));
  });

  it("sweep: the value patterns of the 92 sampled live cafes", async () => {
    const patterns = [...liveAbove(), ...liveBelow()];
    expect(patterns.length).toBeGreaterThan(90);
    const found = { likes: 0, complaints: 0, goodToKnow: 0, none: 0 };
    for (const mentions of patterns) {
      const { model } = await whole(oneCafe(mentions));
      if (model.likes.length > 0) found.likes += 1;
      if (model.complaints.length > 0) found.complaints += 1;
      if (model.goodToKnow.length > 0) found.goodToKnow += 1;
      if (!model.enoughForSummary) found.none += 1;
    }
    // The sample has some of each, so the sweep says something.
    for (const [part, count] of Object.entries(found)) {
      expect(count, part).toBeGreaterThan(5);
    }
  });

  it("the summary has no heading, and is one paragraph", async () => {
    const sheet = await open(608);
    const [first] = [...sheet.querySelectorAll("p")].filter((each) =>
      seen(each).startsWith("A bright coffee shop"),
    );
    expect(first && seen(first)).toBe(
      "A bright coffee shop with plants and couches. Good for working, with Wi-Fi; try the guava croissant. It is often packed, and seating is limited.",
    );
    expect(
      [...sheet.querySelectorAll("h2, h3, h4")].map((each) => seen(each)),
    ).toEqual([LIKES, COMPLAINTS, "Address"]);
  });

  it.each([
    "</p><script>alert(463)</script>",
    "<img src=x onerror=alert(463)>",
    "Cafe\u0301 \u200bקפה ☕ 咖啡",
    "einspänner latte",
    "hot espresso poured over cold gelato",
    "z".repeat(200),
  ])("a stored item %j is shown as text", async (item) => {
    const { root, sheet } = await whole(
      oneCafe([
        { what_to_order: [item], wifi: "good" },
        { outlets: "none", vibe: ["cozy"] },
      ]),
    );
    expect(root.querySelector("script, img")).toBeNull();
    expect(rowsUnder(sheet, LIKES).length).toBeGreaterThanOrEqual(2);
  });
});

describe("criterion 2: the named cafes", () => {
  it("608 opens with its summary, right after name and area", async () => {
    expect(spoken(await open(608))).toMatch(
      /^Devocion Flatiron A bright coffee shop with plants and couches\. Good for working, with Wi-Fi; try the guava croissant\. It is often packed, and seating is limited\. Directions /,
    );
  });

  it("608: what people like, then what they complain about", async () => {
    const sheet = await open(608);
    expect(rowsUnder(sheet, LIKES).map(spoken)).toEqual([
      "Bright",
      "Plants",
      "Laptop friendly",
      "Wi-Fi",
      "Try the guava croissant",
      "Has a bathroom",
    ]);
    expect(rowsUnder(sheet, COMPLAINTS).map(spoken)).toEqual([
      "Limited seating",
      "Often packed",
    ]);
    expect(seen(sheet)).not.toContain("Not enough info");
  });

  it.each([
    [287, ["No Wi-Fi", "No outlets"]],
    [568, ["To order: chocolate chip cookie"]],
  ])("%i: its facts, then one quiet line", async (id, facts) => {
    const sheet = await open(id);
    expect(factRows(sheet).map(spoken)).toEqual(facts);
    expect(seen(sheet).split("Not enough info")).toHaveLength(2);
    expect(spoken(sheet)).toContain(
      `Good to know ${facts.join(" ")} ${NO_SUMMARY} `,
    );
    expect(h2(sheet, LIKES)).toBeNull();
    expect(h2(sheet, COMPLAINTS)).toBeNull();
  });

  it("2210: only the line for a cafe of which nothing is known", async () => {
    const sheet = await open(2210);
    expect(seen(sheet).split("Not enough info")).toHaveLength(2);
    expect(seen(sheet)).toContain(NOTHING_KNOWN);
    expect(seen(sheet)).not.toContain(NO_SUMMARY);
  });

  it.each<[string, Values[], boolean]>([
    ["one document, two facts", [{ wifi: "good", outlets: "none" }], false],
    ["two documents, one fact", [{ wifi: "good" }, { wifi: "good" }], false],
    ["two of each", [{ wifi: "good" }, { outlets: "none" }], true],
  ])("the floor: %s", async (_name, readings, enough) => {
    const { sheet, model } = await whole(oneCafe(readings));
    expect(model.enoughForSummary).toBe(enough);
    expect(h2(sheet, LIKES) !== null).toBe(enough);
    expect(h2(sheet, COMPLAINTS) !== null).toBe(enough);
    expect(h2(sheet, "Good to know") !== null).toBe(!enough);
    expect(seen(sheet).includes(NO_SUMMARY)).toBe(!enough);
  });

  it("a mention that needs review does not lift a cafe over the floor", async () => {
    const { sheet } = await whole(
      oneCafe([
        { values: { wifi: "good" } },
        { values: { outlets: "none" }, needsReview: true },
      ]),
    );
    expect(factRows(sheet).map(spoken)).toEqual(["Good Wi-Fi"]);
    expect(seen(sheet)).toContain(NO_SUMMARY);
  });
});

describe("criterion 3: only what there is", () => {
  it("likes and no complaints: no heading and no word on complaints", async () => {
    const { root, sheet, model } = await whole(
      oneCafe([{ wifi: "good" }, { outlets: "many", noise: "quiet" }]),
    );
    expect(model.likes.length).toBeGreaterThanOrEqual(3);
    expect(h2(sheet, LIKES)).not.toBeNull();
    expect(h2(sheet, COMPLAINTS)).toBeNull();
    expect(root.innerHTML).not.toMatch(/complain/i);
  });

  it("complaints and no likes: no heading and no word on likes", async () => {
    const { root, sheet, model } = await whole(
      oneCafe([{ wifi: "none" }, { outlets: "none", noise: "loud" }]),
    );
    expect(model.complaints.length).toBeGreaterThanOrEqual(3);
    expect(h2(sheet, COMPLAINTS)).not.toBeNull();
    expect(h2(sheet, LIKES)).toBeNull();
    expect(root.innerHTML).not.toMatch(/people like|\bliked?\b/i);
  });

  // The summary may have a sentence on it too, as that of 739 has.
  it.each<[string, Values, Values]>([
    ["outlets", { outlets: "many" }, { outlets: "none" }],
    ["Wi-Fi", { wifi: "good" }, { wifi: "none" }],
    ["noise", { noise: "quiet" }, { noise: "loud" }],
    ["laptops", { laptop_friendly: "yes" }, { laptop_friendly: "no" }],
  ])(
    "sources disagree on %s: under Good to know, in no other list",
    async (subject, one, other) => {
      const { sheet } = await whole(
        oneCafe([
          { ...one, vibe: ["cozy"] },
          { ...other, crowding: "packed" },
        ]),
      );
      const label = `Reports vary on ${subject}`;
      expect(factRows(sheet).map(spoken)).toEqual([label]);
      expect(rowsUnder(sheet, LIKES).map(spoken)).toEqual(["Cozy"]);
      expect(rowsUnder(sheet, COMPLAINTS).map(spoken)).toEqual([
        "Often packed",
      ]);
    },
  );

  it("likes have the Wi-Fi, outlets and quiet icons; complaints never the green ones", async () => {
    const liked = await whole(
      oneCafe([
        { wifi: "good", outlets: "many" },
        { noise: "quiet", vibe: ["cozy"] },
      ]),
    );
    const icons = (row: HTMLElement) =>
      [...row.querySelectorAll('[data-slot="fact-icon"]')].map((each) =>
        each.getAttribute("aria-label"),
      );
    const wanted = new Map([
      ["wifi", ["Wi-Fi"]],
      ["outlets", ["Outlets"]],
      ["noise", ["Quiet"]],
    ]);
    expect(rowsUnder(liked.sheet, LIKES).map(icons)).toEqual(
      liked.model.likes.map(({ subject }) => wanted.get(subject) ?? []),
    );
    cleanup();
    const not = await whole(
      oneCafe([{ wifi: "none", outlets: "none" }, { noise: "loud" }]),
    );
    expect(rowsUnder(not.sheet, COMPLAINTS).map(icons)).toEqual([[], [], []]);
  });

  it("the marks of a like and a complaint differ by more than colour", async () => {
    const colours = [
      ...readWeb("src/app/globals.css").matchAll(/--color-([\w-]+)\s*:/g),
    ].map(([, name]) => name!);
    const isColour = (name: string) =>
      colours.some((colour) => new RegExp(`-${colour}(?:/\\d+)?$`).test(name));
    /** The row without its label and without the classes of a colour. */
    const markOf = (row: HTMLElement, label: string): string => {
      const copy = row.cloneNode(true) as HTMLElement;
      const text = [...copy.querySelectorAll<HTMLElement>("*")].findLast(
        (each) => seen(each) === label,
      );
      if (text === undefined) throw new Error(`No element holds "${label}"`);
      text.remove();
      for (const each of copy.querySelectorAll("[class]")) {
        const kept = [...each.classList].filter((name) => !isColour(name));
        each.setAttribute("class", kept.join(" "));
      }
      return copy.innerHTML;
    };
    const sheet = await open(608);
    const [liked] = rowsUnder(sheet, LIKES);
    const [disliked] = rowsUnder(sheet, COMPLAINTS);
    expect(liked, `a row under "${LIKES}"`).toBeDefined();
    expect(disliked, `a row under "${COMPLAINTS}"`).toBeDefined();
    const marks = [
      markOf(liked!, "Bright"),
      markOf(disliked!, "Limited seating"),
    ];
    for (const mark of marks) expect(mark).not.toBe("");
    expect(marks[0]).not.toBe(marks[1]);
  });
});

// `expectSheet` holds the list of forbidden words for each sheet of this file;
// quotes, sources and creators are swept in `cafe-sheet.test.tsx`.
describe("criterion 4: what the browser is sent", () => {
  it("sweep: nothing given to the page of a fixture cafe says what is missing", async () => {
    const data = loadFixture();
    state.data = deepFreeze(data);
    for (const { id, match_exclude } of data.cafes) {
      if (match_exclude !== null) continue;
      expect(
        propsIn(await pageElement(`/cafes/${id}`)),
        `cafe ${id}`,
      ).not.toMatch(
        /no info on|\bclosed\b|\bno (?:score|photos?|hours)\b|\d+ of \d+ mentions?|\d+ mentions?/i,
      );
    }
  });

  it("how many said it, and how gladly, changes nothing", async () => {
    const readings: Values[] = [{ wifi: "good" }, { outlets: "none" }];
    const few = (await whole(oneCafe(readings))).sheet.innerHTML;
    const many = [...readings, ...readings, ...readings].map((values) => ({
      values,
      sentiment: "negative",
    }));
    expect((await whole(oneCafe(many))).sheet.innerHTML).toBe(few);
  });

  it("stored hours are said as stored, and nothing is worked out from them", async () => {
    const { sheet } = await whole(
      oneCafe([], { opening_hours: "Mo-Sa 07:00-19:00; Su closed; PH off" }),
    );
    expect(rowsUnder(sheet, "Hours").map(spoken)).toEqual([
      "Mo-Sa 07:00-19:00",
      "Su closed",
      "PH off",
    ]);
    expect(spoken(sheet).match(/closed/gi)).toHaveLength(1);
  });
});

describe("criterion 5: the score", () => {
  const Heading: ComponentType<{
    name: string;
    area: string | null;
    score?: number | null;
  }> = CafeHeading;
  const drawn = (score?: number | null) =>
    render(<Heading name="Test Cafe" area="Midtown" score={score} />).container;

  it.each([1, 8, 10])("%i shows beside the name", (score) => {
    const head = drawn(score);
    const mark = within(head).getByRole("img", {
      name: `Score ${score} out of 10`,
    });
    expect(seen(mark)).toBe(`${score}/10`);
    const name = within(head).getByRole("heading", { level: 1 });
    expect(name.textContent, "the name stays the name").toBe("Test Cafe");
    expect(seen(head)).toContain("Midtown");
  });

  it.each([0, 11, 7.5, -8, NaN, Infinity, null])(
    "%s shows nothing and leaves no gap",
    (score) => {
      expect(drawn(score).innerHTML).toBe(
        render(<Heading name="Test Cafe" area="Midtown" />).container.innerHTML,
      );
    },
  );

  it("the page passes none", async () => {
    const { sheet } = await whole(everythingCafe());
    expect(sheet.querySelector('[data-slot="score"]')).toBeNull();
    expect(sheet.innerHTML).not.toMatch(/\bscore\b/i);
  });
});

describe("criterion 6: hours and photo", () => {
  const CAFES: ReadonlyArray<readonly [string, Values[]]> = [
    ["nothing known", []],
    ["below the floor", [{ wifi: "good" }]],
    ["with a summary", [{ wifi: "good" }, { outlets: "none" }]],
  ];
  const ROWS: ReadonlyArray<readonly [string, Partial<Cafe>, PhotoRow[]]> = [
    ["neither", {}, []],
    ["hours only", { opening_hours: TWO_LINES }, []],
    ["photo only", {}, [photoRow()]],
    ["both", { opening_hours: TWO_LINES }, [photoRow()]],
  ];

  it.each(
    CAFES.flatMap(([cafe, readings]) =>
      ROWS.map(([rows, columns, photos]) => ({
        cafe,
        rows,
        readings,
        columns,
        photos,
      })),
    ),
  )("a cafe $cafe, $rows", async ({ readings, columns, photos }) => {
    const { sheet } = await whole(oneCafe(readings, columns, photos));
    expect(sheet.querySelectorAll("img")).toHaveLength(photos.length);
    expect(h2(sheet, "Hours") !== null).toBe("opening_hours" in columns);
  });

  it.each(CAFES)(
    "a photo that fails leaves the sheet of a cafe %s as without one",
    async (_name, readings) => {
      const hours = { opening_hours: TWO_LINES };
      const plain = (await whole(oneCafe(readings, hours))).sheet.outerHTML;
      const { sheet } = await whole(oneCafe(readings, hours, [photoRow()]));
      expect(sheet.outerHTML).not.toBe(plain);
      fireEvent.error(sheet.querySelector("img")!);
      expect(sheet.outerHTML).toBe(plain);
    },
  );

  it("a failed photo does not take away that of the next cafe", async () => {
    const one = oneCafe([], {}, [photoRow()]);
    state.data = deepFreeze({
      ...one,
      cafes: [...one.cafes, { ...one.cafes[0]!, id: 2, name: "SECOND CAFE" }],
      photos: [
        ...one.photos!,
        photoRow({
          cafe_id: 2,
          credit: "Second",
          image_url: "https://b.test/",
        }),
      ],
    });
    const app = await openApp("/cafes/1");
    fireEvent.error(cafeSheetOn(app.root).querySelector("img")!);
    expect(cafeSheetOn(app.root).querySelector("img")).toBeNull();
    await app.goTo("/cafes/2");
    const sheet = cafeSheetOn(app.root);
    expect(sheet.querySelector("img")?.getAttribute("src")).toBe(
      "https://b.test/",
    );
    expect(spoken(sheet)).toMatch(/^Photo: Second Second Cafe\b/);
  });

  // That it is not drawn there is for the browser; a class may hide it.
  it("at peek the photo and its link are gone or hidden, the name is not", async () => {
    const { sheet } = await whole(oneCafe([], {}, [photoRow()]));
    const grab = headOf(sheet).querySelector('[data-slot="sheet-grab"]')!;
    fireEvent.click(grab); // To full.
    expect(sheet.querySelector("img"), "at full").not.toBeNull();
    fireEvent.click(grab);
    expect(sheet.getAttribute("data-position")).toBe("peek");
    const hidden = (element: Element): boolean => {
      for (let at: Element | null = element; at; at = at.parentElement) {
        if (at.hasAttribute("hidden") || at.hasAttribute("inert")) return true;
        if ([...at.classList].some((name) => /(?:^|:)hidden!?$/.test(name))) {
          return true;
        }
        if (at === sheet) break;
      }
      return false;
    };
    for (const each of sheet.querySelectorAll("img, figure a")) {
      expect(hidden(each), each.outerHTML).toBe(true);
    }
    expect(hidden(sheet.querySelector("h1")!)).toBe(false);
  });
});

describe("criterion 7: everything at once", () => {
  it("is all there, in order", async () => {
    const { sheet, model } = await whole(everythingCafe());
    expect(model.name).toHaveLength(76);
    expect(model.address).toContain("Central Terminal Area");
    expect(model.summary).toHaveLength(3);
    expect(model.summary.join(" ").length).toBeGreaterThan(200);
    expect(new Set(labelsOf(model.likes)).size).toBe(12);
    expect(model.complaints).toHaveLength(4);
    expect(model.goodToKnow).not.toEqual([]);
    expect(rowsUnder(sheet, "Hours").map(spoken)).toEqual(SEVEN_DAYS);
    expect(sheet.querySelectorAll("img")).toHaveLength(1);
  });

  it("every long text may break, so nothing scrolls sideways", async () => {
    const { sheet, model } = await whole(everythingCafe());
    const texts = [
      model.name,
      model.address!,
      ...labelsOf(model.likes),
      ...labelsOf(model.complaints),
      ...SEVEN_DAYS,
    ];
    for (const text of texts) {
      const element = [...sheet.querySelectorAll("*")].findLast(
        (each) => seen(each) === text,
      );
      expect(element, text).toBeDefined();
      expect(
        element!.closest('[class*="wrap-anywhere"], [class*="break-words"]'),
        text,
      ).not.toBeNull();
      expect(element!.closest(".truncate, .whitespace-nowrap")).toBeNull();
    }
  });

  it("opened twice it is the same", async () => {
    const first = (await whole(everythingCafe())).sheet.innerHTML;
    expect((await whole(everythingCafe())).sheet.innerHTML).toBe(first);
  });
});
