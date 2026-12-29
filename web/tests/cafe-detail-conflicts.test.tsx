// @vitest-environment jsdom
//
// Task 109, acceptance criteria 3, 4, 5 and 6: the "Conflicts" panel of the
// rendered `/admin/cafes/<id>` page.
//
// Everything is tested through the page (`src/app/admin/cafes/[id]/page.tsx`), so
// the components under `src/components/conflicts/` keep whatever props the
// implementer gives them. What these tests rely on:
// - The panel is one element with `data-testid="conflicts-panel"`. It holds a
//   heading that reads "Conflicts", and it comes before the evidence: before
//   the "Why work friendly" and "Mentions" headings. A cafe that is not in
//   `computeConflicts(dataset).byCafe` has no such element and no such
//   heading.
// - Each attribute disagreement is one `data-testid="conflict-disagreement"`
//   element inside the panel, showing the attribute key ("_" may be shown as
//   a space).
// - Inside it, each distinct value is one `data-testid="conflict-side"`
//   element holding the value (as `computeConflicts` gives it: "yes"/"no" for
//   booleans), every quote behind it, and one `<a target="_blank">` per
//   document with `rel` holding "noopener" and "noreferrer". Only an http(s)
//   URL becomes a link, as in the evidence list.
// - When `computeConflicts` gives the attribute a newer/older result, the
//   newer side is the first side in document order and holds the word
//   "Newer"; every other dated side holds "Older"; each shows the date of its
//   latest evidence (see `showsDate` for the accepted formats). With no such
//   result the panel holds neither word.
// - Identity doubt is worded in the panel as the spec does:
//   "Low match score 54.55 / 100" (the score as stored, on the 0 to 100
//   scale), "2 candidates within 10 name-score points" and
//   "3 pending source match reviews" ("1 pending source match review" for
//   one; a thousands separator in a large count is accepted). Beside each
//   reason the panel names what is behind it: a mention by its `raw_name` or
//   id, a review by its `source_id` or id. The rule names `low_score`,
//   `close_candidates` and `sources_disagree` never reach the screen.
// - The task 107 tests still hold: they now look outside the panel, where
//   every evidence row and mention must still be shown in full.
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSE_CANDIDATE_GAP, computeConflicts } from "@/lib/conflicts";
import type { Dataset } from "@/lib/data/types";
import { IDS, detailDataset } from "./helpers/cafe-detail";
import {
  CALM_ID,
  DOUBT_ID,
  EMPTY_ID,
  RAW_REASON,
  RAW_VALUE,
  SPLIT_ID,
  candidatesApart,
  doubtDataset,
  linksTo,
  norm,
  precedes,
  shows,
  showsDate,
  showsWord,
  sourceLinks,
  sourceUrl,
  splitDataset,
  words,
  type Saying,
} from "./helpers/conflicts";
import { loadFixture } from "./helpers/rows";
import { readWeb, walkWeb } from "./helpers/repo";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  notFound: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => state.dataset),
}));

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
    notFound: state.notFound,
    useRouter: () => router,
    usePathname: () => "/admin/cafes/1",
    useSearchParams: () => new URLSearchParams(),
  };
});

type DetailPage = (props: {
  params: Promise<{ id: string }>;
}) => Promise<ReactElement>;

/** Opens `/admin/cafes/<id>` over `dataset`, as a direct page load would. */
async function openCafe(dataset: Dataset, id: number) {
  state.dataset = dataset;
  const page = (await import("@/app/admin/cafes/[id]/page")).default as unknown;
  const element = await (page as DetailPage)({
    params: Promise.resolve({ id: String(id) }),
  });
  return render(element);
}

const PANEL = '[data-testid="conflicts-panel"]';
const DISAGREEMENT = '[data-testid="conflict-disagreement"]';
const SIDE = '[data-testid="conflict-side"]';

function panels(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(PANEL));
}

function panel(): HTMLElement {
  const found = panels();
  expect(found, "one conflicts panel").toHaveLength(1);
  return found[0] as HTMLElement;
}

function conflictHeadings(): HTMLElement[] {
  return screen
    .queryAllByRole("heading")
    .filter((heading) => /^conflicts$/i.test(norm(heading.textContent)));
}

/** Nothing of the panel is on the page. */
function expectNoPanel(): void {
  expect(panels()).toEqual([]);
  expect(conflictHeadings()).toEqual([]);
  expect(document.querySelector(`${DISAGREEMENT}, ${SIDE}`)).toBeNull();
}

function disagreements(): HTMLElement[] {
  return Array.from(panel().querySelectorAll<HTMLElement>(DISAGREEMENT));
}

/** The disagreement block of one attribute. */
function disagreementOf(attribute: string): HTMLElement {
  const found = disagreements().filter((block) => shows(block, attribute));
  expect(found, `one disagreement block for ${attribute}`).toHaveLength(1);
  return found[0] as HTMLElement;
}

function sidesOf(block: Element): HTMLElement[] {
  return Array.from(block.querySelectorAll<HTMLElement>(SIDE));
}

function hasLabel(element: Element, label: "newer" | "older"): boolean {
  return new RegExp(`\\b${label}\\b`, "i").test(words(element));
}

function panelText(): string {
  return words(panel());
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True when the number stands alone in the text, not inside another one. */
function showsNumber(text: string, value: number): boolean {
  return new RegExp(
    `(?<![\\d.])${escapeRegExp(String(value))}(?!\\d|\\.\\d)`,
  ).test(text);
}

function lowScore(score: number): RegExp {
  return new RegExp(
    `Low match score ${escapeRegExp(String(score))} / 100(?!\\d)`,
    "i",
  );
}

/** "3 pending source match reviews", "1 pending source match review". */
function pendingReviews(count: number): RegExp {
  const digits = String(count);
  const grouped = count
    .toLocaleString("en-US")
    .replace(/,/g, "[,.\\u00a0\\u202f ]?");
  const number = digits === grouped ? digits : `(?:${digits}|${grouped})`;
  const noun = count === 1 ? "review(?!s)" : "reviews";
  return new RegExp(`(?<![\\d.,])${number} pending source match ${noun}`, "i");
}

const CLOSE_CANDIDATES = new RegExp(
  `(?<![\\d.])(\\d+) candidates within ${CLOSE_CANDIDATE_GAP} name-score points`,
  "i",
);

beforeEach(() => {
  state.notFound.mockReset();
  state.notFound.mockImplementation(() => {
    throw new Error("notFound() was called");
  });
});

afterEach(() => {
  cleanup();
});

describe("spec: the files the task creates", () => {
  it("src/components/conflicts/ holds at least one component", () => {
    const files = walkWeb("src", "components", "conflicts").filter(
      (file) => /\.tsx$/.test(file) && !/\.test\./.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((file) => /\bexport\b/.test(readWeb(file)))).toBe(true);
  });
});

describe("criterion 3: the conflicts panel of cafe 739", () => {
  const QUOTE_NONE = "However, this coffee shop does not have power outlets";
  const QUOTE_FEW = "There’s free WiFi, though power outlets are a bit scarce.";

  it('renders one panel with a "Conflicts" heading, above the evidence', async () => {
    await openCafe(loadFixture(), 739);
    const found = panel();
    const headings = conflictHeadings();
    expect(headings).toHaveLength(1);
    expect(found.contains(headings[0] as HTMLElement)).toBe(true);
    for (const name of [/why work friendly/i, /^mentions$/i]) {
      const heading = screen
        .getAllByRole("heading")
        .find((each) => name.test(norm(each.textContent)));
      expect(heading, `a heading ${name}`).toBeDefined();
      expect(found.contains(heading as HTMLElement)).toBe(false);
      expect(precedes(found, heading as HTMLElement)).toBe(true);
    }
    // The page still has one h1: the cafe's name.
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it('names outlets with both values "few" and "none", each with its quote and a source link', async () => {
    const fixture = loadFixture();
    await openCafe(fixture, 739);
    const found = computeConflicts(fixture).byCafe.get(739);
    expect(found?.disagreements.map((each) => each.attribute)).toEqual([
      "outlets",
    ]);
    expect(disagreements()).toHaveLength(1);
    const sides = sidesOf(disagreementOf("outlets"));
    expect(sides).toHaveLength(2);

    const none = sides.find((side) =>
      norm(side.textContent).includes(QUOTE_NONE),
    );
    const few = sides.find((side) =>
      norm(side.textContent).includes(QUOTE_FEW),
    );
    expect(none, "a side quoting the none mention").toBeDefined();
    expect(few, "a side quoting the few mention").toBeDefined();
    expect(none).not.toBe(few);
    expect(showsWord(none as HTMLElement, "none")).toBe(true);
    expect(showsWord(few as HTMLElement, "few")).toBe(true);
    expect(norm(none?.textContent)).not.toContain(QUOTE_FEW);
    expect(norm(few?.textContent)).not.toContain(QUOTE_NONE);
    expect(
      linksTo(
        none as HTMLElement,
        "https://theworkingline.com/best-cafes-to-work-in-nyc-midtown-laptop-wifi",
      ),
    ).toBe(true);
    for (const side of found?.disagreements[0]?.sides ?? []) {
      const element = side.value === "none" ? none : few;
      for (const row of side.evidence) {
        expect(linksTo(element as HTMLElement, row.document_url ?? "")).toBe(
          true,
        );
      }
    }
    expect(sourceLinks(none as HTMLElement)).toHaveLength(1);
    expect(sourceLinks(few as HTMLElement)).toHaveLength(1);
  });

  it('labels the side published later "Newer" and the other "Older", each with its date', async () => {
    await openCafe(loadFixture(), 739);
    const sides = sidesOf(disagreementOf("outlets"));
    const none = sides.find((side) =>
      norm(side.textContent).includes(QUOTE_NONE),
    );
    const few = sides.find((side) =>
      norm(side.textContent).includes(QUOTE_FEW),
    );
    // "none" was published on 2025-08-22, "few" on 2025-06-27.
    expect(hasLabel(none as HTMLElement, "newer")).toBe(true);
    expect(hasLabel(none as HTMLElement, "older")).toBe(false);
    expect(hasLabel(few as HTMLElement, "older")).toBe(true);
    expect(hasLabel(few as HTMLElement, "newer")).toBe(false);
    expect(showsDate(none as HTMLElement, "2025-08-22T17:27:24+00:00")).toBe(
      true,
    );
    expect(showsDate(few as HTMLElement, "2025-06-27T10:38:17+00:00")).toBe(
      true,
    );
    expect(showsDate(none as HTMLElement, "2025-06-27T10:38:17+00:00")).toBe(
      false,
    );
    expect(showsDate(few as HTMLElement, "2025-08-22T17:27:24+00:00")).toBe(
      false,
    );
  });

  it("puts the newer side first in document order", async () => {
    await openCafe(loadFixture(), 739);
    const [first, second] = sidesOf(disagreementOf("outlets"));
    expect(norm(first?.textContent)).toContain(QUOTE_NONE);
    expect(norm(second?.textContent)).toContain(QUOTE_FEW);
    expect(precedes(first as HTMLElement, second as HTMLElement)).toBe(true);
  });

  it("cafe 417: the newer value was said second, and still comes first", async () => {
    const fixture = loadFixture();
    const wifi = computeConflicts(fixture).byCafe.get(417)?.disagreements[0];
    // In the data "available" (2025-11-13) is said before "good" (2026-11-21).
    expect(wifi?.values).toEqual(["available", "good"]);
    await openCafe(fixture, 417);
    const [first, second] = sidesOf(disagreementOf("wifi"));
    expect(showsWord(first as HTMLElement, "good")).toBe(true);
    expect(hasLabel(first as HTMLElement, "newer")).toBe(true);
    expect(
      showsDate(first as HTMLElement, "2026-11-21T17:31:12.665+00:00"),
    ).toBe(true);
    expect(showsWord(second as HTMLElement, "available")).toBe(true);
    expect(hasLabel(second as HTMLElement, "older")).toBe(true);
    expect(showsDate(second as HTMLElement, "2025-11-13T18:17:37+00:00")).toBe(
      true,
    );
  });

  it("cafe 1049: a value said by two sources shows both quotes and both links on one side", async () => {
    const fixture = loadFixture();
    await openCafe(fixture, 1049);
    const sides = sidesOf(disagreementOf("wifi"));
    expect(sides).toHaveLength(2);
    const [newer, older] = sides;
    expect(showsWord(newer as HTMLElement, "available")).toBe(true);
    expect(shows(older as HTMLElement, "weekdays_only")).toBe(true);
    expect(sourceLinks(older as HTMLElement)).toHaveLength(2);
    // The side's date is that of its latest evidence, 2025-03-06.
    expect(showsDate(older as HTMLElement, "2025-03-06T13:00:03+00:00")).toBe(
      true,
    );
    // vibe differs too, but is free text: it is not a conflict.
    expect(disagreements()).toHaveLength(1);
  });

  it("sweep: every disagreement of every fixture cafe is shown with all its values, quotes, links, labels and dates, newer first", async () => {
    const fixture = loadFixture();
    const wrong: string[] = [];
    let checked = 0;
    for (const cafe of computeConflicts(fixture).byCafe.values()) {
      await openCafe(fixture, cafe.cafe_id);
      const blocks = Array.from(
        document.querySelectorAll<HTMLElement>(`${PANEL} ${DISAGREEMENT}`),
      );
      const at = `cafe ${cafe.cafe_id}`;
      if (blocks.length !== cafe.disagreements.length) {
        wrong.push(`${at}: ${blocks.length} disagreement blocks`);
      }
      for (const found of cafe.disagreements) {
        checked += 1;
        const block = blocks.find((each) => shows(each, found.attribute));
        if (!block) {
          wrong.push(`${at}: no block for ${found.attribute}`);
          continue;
        }
        const dated = cafe.newerOlder.find(
          (each) => each.attribute === found.attribute,
        );
        const sides = sidesOf(block);
        if (sides.length !== found.sides.length) {
          wrong.push(`${at} ${found.attribute}: ${sides.length} sides`);
          continue;
        }
        for (const side of found.sides) {
          const element = sides.find((each) =>
            side.evidence.every((row) =>
              norm(each.textContent).includes(norm(row.quote)),
            ),
          );
          const where = `${at} ${found.attribute}=${side.value}`;
          if (!element) {
            wrong.push(`${where}: no side with its quotes`);
            continue;
          }
          if (!shows(element, side.value)) wrong.push(`${where}: no value`);
          for (const row of side.evidence) {
            if (!linksTo(element, row.document_url ?? "")) {
              wrong.push(`${where}: no link to mention ${row.mention_id}`);
            }
          }
          if (!dated) {
            wrong.push(
              `${where}: expected a newer/older result in the fixture`,
            );
            continue;
          }
          const isNewer = dated.newer.value === side.value;
          const date = isNewer
            ? dated.newer.date
            : dated.older.find((each) => each.value === side.value)?.date;
          if (hasLabel(element, "newer") !== isNewer) {
            wrong.push(`${where}: wrong Newer label`);
          }
          if (hasLabel(element, "older") === isNewer) {
            wrong.push(`${where}: wrong Older label`);
          }
          if (!date || !showsDate(element, date)) {
            wrong.push(`${where}: no date ${date}`);
          }
          if (isNewer !== (element === sides[0])) {
            wrong.push(`${where}: newer side is not first`);
          }
        }
      }
      const shown = document.querySelector(PANEL);
      if (shown && RAW_VALUE.test(words(shown))) wrong.push(`${at}: raw value`);
      if (shown && RAW_REASON.test(words(shown))) {
        wrong.push(`${at}: raw reason name`);
      }
      for (const link of sourceLinks(shown ?? document)) {
        if (!/^https?:\/\//.test(link.getAttribute("href") ?? "")) {
          wrong.push(`${at}: link to ${link.getAttribute("href")}`);
        }
      }
      cleanup();
    }
    expect(wrong).toEqual([]);
    expect(checked).toBe(7);
  });
});

describe("criterion 4: a disagreement with no newer side", () => {
  const SAME = "2026-03-01T10:00:00+00:00";
  const few = (published_at: string | null): Saying => ({
    value: "few",
    quote: "a couple of plugs by the window",
    published_at,
  });
  const none = (published_at: string | null): Saying => ({
    value: "none",
    quote: "not one socket in the place",
    published_at,
  });
  const many = (published_at: string | null): Saying => ({
    value: "many",
    quote: "sockets under every bench",
    published_at,
  });

  it('two sides sharing the same date render both values with no "Newer" or "Older" label', async () => {
    await openCafe(splitDataset("outlets", [few(SAME), none(SAME)]), SPLIT_ID);
    const sides = sidesOf(disagreementOf("outlets"));
    expect(sides).toHaveLength(2);
    const text = sides.map((side) => norm(side.textContent));
    expect(text.some((each) => each.includes("a couple of plugs"))).toBe(true);
    expect(text.some((each) => each.includes("not one socket"))).toBe(true);
    for (const side of sides) {
      expect(sourceLinks(side)).toHaveLength(1);
    }
    expect(linksTo(panel(), sourceUrl(0))).toBe(true);
    expect(linksTo(panel(), sourceUrl(1))).toBe(true);
    expect(showsWord(panel(), "few")).toBe(true);
    expect(showsWord(panel(), "none")).toBe(true);
    expect(panelText()).not.toMatch(/\b(newer|older)\b/i);
    expect(panelText()).not.toMatch(RAW_VALUE);
  });

  it.each<[string, Saying[]]>([
    [
      "the same instant written with two UTC offsets",
      [few("2026-03-01T10:00:00+00:00"), none("2026-03-01T06:00:00-04:00")],
    ],
    ["no date on either side", [few(null), none(null)]],
    ["a date on one side only", [few(SAME), none(null)]],
    ["a date on the other side only", [few(null), none(SAME)]],
    [
      "a date that cannot be read",
      [few("not a date"), none("2026-13-45T99:00:00")],
    ],
    [
      "two values tied for the latest date beside an older third",
      [many("2025-01-01T00:00:00+00:00"), few(SAME), none(SAME)],
    ],
    ["three values on the same date", [few(SAME), none(SAME), many(SAME)]],
  ])(
    "%s: every value is shown and none is labelled",
    async (_case, sayings) => {
      const dataset = splitDataset("outlets", sayings);
      expect(
        computeConflicts(dataset).byCafe.get(SPLIT_ID)?.newerOlder,
      ).toEqual([]);
      await openCafe(dataset, SPLIT_ID);
      const sides = sidesOf(disagreementOf("outlets"));
      expect(sides).toHaveLength(sayings.length);
      for (const saying of sayings) {
        const side = sides.filter((each) =>
          norm(each.textContent).includes(saying.quote ?? ""),
        );
        expect(side, String(saying.value)).toHaveLength(1);
        expect(showsWord(side[0] as HTMLElement, String(saying.value))).toBe(
          true,
        );
      }
      expect(panelText()).not.toMatch(/\b(newer|older)\b/i);
      expect(panelText()).not.toMatch(RAW_VALUE);
      expect(panelText()).not.toMatch(/1970/);
    },
  );

  it("two times on the same day are not the same date: the later one is Newer and first", async () => {
    const dataset = splitDataset("outlets", [
      few("2026-03-01T09:00:00+00:00"),
      none("2026-03-01T21:30:00+00:00"),
    ]);
    await openCafe(dataset, SPLIT_ID);
    const [first, second] = sidesOf(disagreementOf("outlets"));
    expect(norm(first?.textContent)).toContain("not one socket");
    expect(hasLabel(first as HTMLElement, "newer")).toBe(true);
    expect(hasLabel(second as HTMLElement, "older")).toBe(true);
  });

  it("three values with one newest: Newer first, the dated rest Older, an undated value still shown", async () => {
    const dataset = splitDataset("outlets", [
      few("2024-05-05T00:00:00+00:00"),
      many(null),
      none("2026-02-02T00:00:00+00:00"),
    ]);
    expect(
      computeConflicts(dataset).byCafe.get(SPLIT_ID)?.newerOlder[0]?.newer
        .value,
    ).toBe("none");
    await openCafe(dataset, SPLIT_ID);
    const sides = sidesOf(disagreementOf("outlets"));
    expect(sides).toHaveLength(3);
    expect(norm(sides[0]?.textContent)).toContain("not one socket");
    expect(hasLabel(sides[0] as HTMLElement, "newer")).toBe(true);
    expect(showsDate(sides[0] as HTMLElement, "2026-02-02T00:00:00Z")).toBe(
      true,
    );
    const older = sides.find((side) =>
      norm(side.textContent).includes("a couple of plugs"),
    );
    expect(hasLabel(older as HTMLElement, "older")).toBe(true);
    expect(hasLabel(older as HTMLElement, "newer")).toBe(false);
    expect(showsDate(older as HTMLElement, "2024-05-05T00:00:00Z")).toBe(true);
    const undated = sides.find((side) =>
      norm(side.textContent).includes("sockets under every bench"),
    );
    expect(undated).toBeDefined();
    expect(hasLabel(undated as HTMLElement, "newer")).toBe(false);
    expect(sides.filter((side) => hasLabel(side, "newer"))).toHaveLength(1);
    expect(panelText()).not.toMatch(RAW_VALUE);
    expect(panelText()).not.toMatch(/1970/);
  });
});

describe("criteria 3 and 4: awkward values, quotes and sources in the panel", () => {
  const D1 = "2026-01-10T00:00:00+00:00";
  const D2 = "2026-02-10T00:00:00+00:00";

  it('true against "limited" shows "yes", never "true"', async () => {
    const dataset = splitDataset("laptop_friendly", [
      { value: true, quote: "laptops everywhere", published_at: D1 },
      { value: "limited", quote: "laptops upstairs only", published_at: D2 },
      { value: false, quote: "no laptops at all", published_at: D1 },
    ]);
    await openCafe(dataset, SPLIT_ID);
    const sides = sidesOf(disagreementOf("laptop_friendly"));
    expect(sides).toHaveLength(3);
    const yes = sides.find((side) =>
      norm(side.textContent).includes("laptops everywhere"),
    );
    const no = sides.find((side) =>
      norm(side.textContent).includes("no laptops at all"),
    );
    expect(showsWord(yes as HTMLElement, "yes")).toBe(true);
    expect(showsWord(no as HTMLElement, "no")).toBe(true);
    expect(panelText()).not.toMatch(/\b(true|false)\b/);
  });

  it("numbers are shown as written (90 against 120 minutes)", async () => {
    const dataset = splitDataset("time_limit_minutes", [
      { value: 90, quote: "ninety minutes max", published_at: D1 },
      { value: 120, quote: "two hours on weekends", published_at: D2 },
    ]);
    await openCafe(dataset, SPLIT_ID);
    const [first, second] = sidesOf(disagreementOf("time_limit_minutes"));
    expect(showsNumber(words(first as HTMLElement), 120)).toBe(true);
    expect(showsNumber(words(second as HTMLElement), 90)).toBe(true);
  });

  it('"Few ", "FEW" and "few" are one side with three quotes; "none" is the other', async () => {
    const dataset = splitDataset("outlets", [
      { value: "Few ", quote: "first few quote", published_at: D1 },
      { value: "none", quote: "the none quote", published_at: D2 },
      { value: "FEW", quote: "second few quote", published_at: D1 },
      { value: "few", quote: "third few quote", published_at: D1 },
    ]);
    await openCafe(dataset, SPLIT_ID);
    const sides = sidesOf(disagreementOf("outlets"));
    expect(sides).toHaveLength(2);
    const fewSide = sides[1] as HTMLElement;
    for (const quote of ["first few", "second few", "third few"]) {
      expect(norm(fewSide.textContent)).toContain(`${quote} quote`);
    }
    expect(sourceLinks(fewSide)).toHaveLength(3);
    expect(norm(sides[0]?.textContent)).toContain("the none quote");
  });

  it("a value that is the start of another stays its own side", async () => {
    const dataset = splitDataset("wifi", [
      { value: "available", quote: "wifi works", published_at: D1 },
      {
        value: "available_weekdays",
        quote: "wifi off at weekends",
        published_at: D2,
      },
    ]);
    await openCafe(dataset, SPLIT_ID);
    const sides = sidesOf(disagreementOf("wifi"));
    expect(sides).toHaveLength(2);
    expect(shows(sides[0] as HTMLElement, "available_weekdays")).toBe(true);
    expect(shows(sides[1] as HTMLElement, "available_weekdays")).toBe(false);
    expect(showsWord(sides[1] as HTMLElement, "available")).toBe(true);
  });

  it("accents, an emoji and markup in a value or quote are shown as text", async () => {
    const dataset = splitDataset("noise", [
      {
        value: "très calme",
        quote: "\u{1F4CD} calme & tranquille, zéro bruit",
        published_at: D1,
      },
      {
        value: "<b>loud</b>",
        quote: '<img src=x onerror="alert(1)"> so loud',
        published_at: D2,
      },
    ]);
    await openCafe(dataset, SPLIT_ID);
    expect(sidesOf(disagreementOf("noise"))).toHaveLength(2);
    expect(document.querySelector("img, script, b")).toBeNull();
    const text = norm(panel().textContent);
    expect(text).toContain("très calme");
    expect(text).toContain("\u{1F4CD} calme & tranquille, zéro bruit");
    expect(text).toContain("<b>loud</b>");
    expect(text).toContain('<img src=x onerror="alert(1)"> so loud');
    expect(text).not.toContain("&amp;");
  });

  it.each([
    ["a javascript: url", "javascript:alert(document.cookie)"],
    ["a data: url", "data:text/html,<script>alert(1)</script>"],
    ["a mixed-case javascript: url after a space", " JaVaScRiPt:alert(1)"],
    ["a relative url", "/cafes/1"],
    ["no url", null],
  ])(
    "a source with %s still shows its quote, with no source link",
    async (_case, url) => {
      const dataset = splitDataset("outlets", [
        {
          value: "few",
          quote: "quote behind the bad link",
          published_at: D1,
          url,
        },
        { value: "none", quote: "quote behind a good link", published_at: D2 },
      ]);
      await openCafe(dataset, SPLIT_ID);
      const sides = sidesOf(disagreementOf("outlets"));
      const bad = sides.find((side) =>
        norm(side.textContent).includes("quote behind the bad link"),
      );
      expect(bad).toBeDefined();
      expect(sourceLinks(bad as HTMLElement)).toEqual([]);
      for (const anchor of Array.from(document.querySelectorAll("a"))) {
        const href = anchor.getAttribute("href") ?? "";
        expect(href).not.toMatch(/^\s*(javascript|data|vbscript):/i);
        expect(href).not.toMatch(/^\s*$|^#?$|null|undefined/);
      }
      expect(linksTo(panel(), sourceUrl(1))).toBe(true);
    },
  );

  it("a mention whose document is not in the data, and one with no quote, still render", async () => {
    const dataset = splitDataset("outlets", [
      {
        value: "few",
        quote: "quote with no document",
        published_at: D1,
        noDocument: true,
      },
      { value: "none", quote: null, published_at: D2 },
      { value: "many", quote: "   ", published_at: D1 },
    ]);
    await openCafe(dataset, SPLIT_ID);
    const sides = sidesOf(disagreementOf("outlets"));
    expect(sides).toHaveLength(3);
    expect(norm(panel().textContent)).toContain("quote with no document");
    expect(showsWord(panel(), "none")).toBe(true);
    expect(showsWord(panel(), "many")).toBe(true);
    expect(panelText()).not.toMatch(RAW_VALUE);
    expect(panelText()).not.toMatch(/1970/);
  });

  it("a cafe that disagrees on two attributes gets a block for each", async () => {
    const base = splitDataset("outlets", [
      { value: "few", quote: "few plugs", published_at: D1 },
      { value: "none", quote: "no plugs", published_at: D2 },
    ]);
    const mentions = base.mentions.map((mention, index) =>
      mention.cafe_id !== SPLIT_ID
        ? mention
        : {
            ...mention,
            attributes: {
              ...mention.attributes,
              wifi: {
                value: index % 2 === 0 ? "slow" : "fast",
                evidence: `wifi quote ${index}`,
                locator: null,
              },
              vibe: {
                value: index % 2 === 0 ? "cozy" : "loud",
                evidence: `vibe quote ${index}`,
                locator: null,
              },
            },
          },
    );
    await openCafe({ ...base, mentions }, SPLIT_ID);
    expect(disagreements()).toHaveLength(2);
    expect(sidesOf(disagreementOf("outlets"))).toHaveLength(2);
    expect(sidesOf(disagreementOf("wifi"))).toHaveLength(2);
    // vibe is free text: its quotes stay out of the panel.
    expect(norm(panel().textContent)).not.toContain("vibe quote");
  });
});

describe("criterion 5: identity doubt in plain words", () => {
  it('a mention scoring 54.55 renders "Low match score 54.55 / 100" with the mention behind it', async () => {
    const dataset = doubtDataset({
      mentions: [{ match_score: 54.55, raw_name: "Dowt Coffee Co" }],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text).toContain("Low match score 54.55 / 100");
    expect(text).not.toMatch(/0\.54|54\.5 \/|54\.6|(?<![\d.])55 \/ 100|%/);
    expect(text.includes("Dowt Coffee Co") || showsNumber(text, 9200)).toBe(
      true,
    );
    expect(text).not.toMatch(RAW_REASON);
    expect(disagreements()).toEqual([]);
  });

  it.each([18.18, 31.58, 45.16, 50, 54.55, 66.67])(
    "the real low score %s is shown as stored, out of 100",
    async (score) => {
      await openCafe(
        doubtDataset({ mentions: [{ match_score: score }] }),
        DOUBT_ID,
      );
      expect(panelText()).toMatch(lowScore(score));
      expect(panelText()).not.toMatch(/Low match score 0\.\d+ \/ 1(?!\d)/i);
    },
  );

  it.each([79.99, 79, 0.01, 0])(
    "a score of %s, under the threshold, is a low match score",
    async (score) => {
      await openCafe(
        doubtDataset({ mentions: [{ match_score: score }] }),
        DOUBT_ID,
      );
      expect(panelText()).toMatch(lowScore(score));
    },
  );

  it.each([80, 80.01, 94.12, 100])(
    "a score of %s, at or over the threshold, renders no panel",
    async (score) => {
      await openCafe(
        doubtDataset({ mentions: [{ match_score: score }] }),
        DOUBT_ID,
      );
      expectNoPanel();
      expect(norm(document.body.textContent)).not.toMatch(/low match score/i);
    },
  );

  it("a mention with no score at all is named without printing null", async () => {
    const dataset = doubtDataset({
      mentions: [{ match_score: null, raw_name: "Scoreless Spot" }],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text.includes("Scoreless Spot") || showsNumber(text, 9200)).toBe(
      true,
    );
    expect(text).not.toMatch(RAW_VALUE);
    expect(text).not.toMatch(/(null|NaN|undefined) \/ 100/);
    expect(text).not.toMatch(RAW_REASON);
  });

  it("two low mentions each get their own line, with their own score", async () => {
    const dataset = doubtDataset({
      mentions: [
        { match_score: 31.58, raw_name: "First Guess" },
        { match_score: 100, raw_name: "Sure Thing" },
        { match_score: 66.67, raw_name: "Second Guess" },
      ],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text).toMatch(lowScore(31.58));
    expect(text).toMatch(lowScore(66.67));
    expect(text).not.toMatch(/Low match score 100 \/ 100/i);
    expect(text).not.toContain("Sure Thing");
  });

  it("one pending review row renders the pending-review reason with the count 1", async () => {
    const dataset = doubtDataset({
      reviews: [{ id: 70001, source_id: "ovt-single-row" }],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text).toMatch(pendingReviews(1));
    expect(text.includes("ovt-single-row") || showsNumber(text, 70001)).toBe(
      true,
    );
    expect(text).not.toMatch(RAW_REASON);
  });

  it('three pending review rows render "3 pending source match reviews" and name each review', async () => {
    const dataset = doubtDataset({ reviews: [{}, {}, {}] });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text).toMatch(/(?<![\d.,])3 pending source match reviews/i);
    for (const id of [70001, 70002, 70003]) {
      expect(text.includes(`ovt-${id}`) || showsNumber(text, id)).toBe(true);
    }
  });

  it.each([2, 11])("%i pending reviews are counted", async (count) => {
    const dataset = doubtDataset({
      reviews: Array.from({ length: count }, () => ({})),
    });
    await openCafe(dataset, DOUBT_ID);
    expect(panelText()).toMatch(pendingReviews(count));
  });

  it("only pending rows are counted, and only this cafe's", async () => {
    const dataset = doubtDataset({
      reviews: [
        { status: "pending" },
        { status: "accepted", source_id: "ovt-accepted" },
        { status: "pending" },
        { status: "rejected", source_id: "ovt-rejected" },
        { status: "PENDING", source_id: "ovt-shouting" },
        { status: "", source_id: "ovt-blank" },
        { status: "pending", candidate_cafe_id: 9001, source_id: "ovt-other" },
        { status: "pending", candidate_cafe_id: 90, source_id: "ovt-prefix" },
      ],
    });
    expect(
      computeConflicts(dataset).byCafe.get(DOUBT_ID)?.identity.reviews,
    ).toHaveLength(2);
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text).toMatch(pendingReviews(2));
    for (const absent of [
      "ovt-accepted",
      "ovt-rejected",
      "ovt-shouting",
      "ovt-blank",
      "ovt-other",
      "ovt-prefix",
    ]) {
      expect(text).not.toContain(absent);
    }
  });

  it("a cafe whose only review rows are not pending renders no panel", async () => {
    const dataset = doubtDataset({
      reviews: [{ status: "accepted" }, { status: "rejected" }],
    });
    await openCafe(dataset, DOUBT_ID);
    expectNoPanel();
    expect(norm(document.body.textContent)).not.toMatch(
      /pending source match/i,
    );
  });

  it("3,529 pending reviews, the most one real cafe has, render with the count", async () => {
    const dataset = doubtDataset({
      reviews: Array.from({ length: 3529 }, () => ({})),
    });
    await openCafe(dataset, DOUBT_ID);
    expect(panelText()).toMatch(pendingReviews(3529));
  });

  it.each([0, 0.54, 6.25, 9.99, 10])(
    'two candidates %s name-score points apart render "2 candidates within 10 name-score points"',
    async (gap) => {
      const dataset = doubtDataset({
        mentions: [
          {
            match_score: 95,
            raw_name: "Close Call",
            match_candidates: candidatesApart(gap),
          },
        ],
      });
      await openCafe(dataset, DOUBT_ID);
      const text = panelText();
      expect(text).toMatch(CLOSE_CANDIDATES);
      expect(CLOSE_CANDIDATES.exec(text)?.[1]).toBe("2");
      expect(text.includes("Close Call") || showsNumber(text, 9200)).toBe(true);
      expect(text).not.toMatch(/low match score/i);
      expect(text).not.toMatch(RAW_REASON);
    },
  );

  it.each([10.01, 12.12, 46.67])(
    "two candidates %s points apart are not close: no panel",
    async (gap) => {
      const dataset = doubtDataset({
        mentions: [{ match_score: 95, match_candidates: candidatesApart(gap) }],
      });
      await openCafe(dataset, DOUBT_ID);
      expectNoPanel();
    },
  );

  it("a legacy candidate with no name score is not counted as close", async () => {
    const dataset = doubtDataset({
      mentions: [
        {
          match_score: 95,
          match_candidates: [
            ...(candidatesApart(5) ?? []),
            {
              cafe_id: 2010,
              name: "THE CONCRETE JUNGLE",
              reason: "legacy_link",
            },
          ],
        },
        {
          match_score: 95,
          raw_name: "Legacy Only",
          match_candidates: [
            { cafe_id: DOUBT_ID, name: "DOUBT CAFE", name_score: 95 },
            {
              cafe_id: 2010,
              name: "THE CONCRETE JUNGLE",
              reason: "legacy_link",
            },
          ],
        },
      ],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(CLOSE_CANDIDATES.exec(text)?.[1]).toBe("2");
    expect(text.match(new RegExp(CLOSE_CANDIDATES.source, "gi"))).toHaveLength(
      1,
    );
    expect(text).not.toMatch(RAW_VALUE);
  });

  it("a mention whose rule says two sources disagree is named, in words", async () => {
    const dataset = doubtDataset({
      mentions: [
        {
          match_score: 100,
          raw_name: "Two Addresses",
          match_reasons: { rule: "review_address_conflict" },
        },
      ],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text.includes("Two Addresses") || showsNumber(text, 9200)).toBe(
      true,
    );
    expect(text).not.toMatch(RAW_REASON);
    expect(text).not.toMatch(/low match score|pending source match/i);
  });

  it("a cafe with every reason shows all of them", async () => {
    const dataset = doubtDataset({
      mentions: [
        {
          match_score: 45.16,
          raw_name: "Everything Wrong",
          match_reasons: { rule: "review_street_conflict" },
          match_candidates: candidatesApart(2.35),
        },
      ],
      reviews: [{}, {}],
    });
    await openCafe(dataset, DOUBT_ID);
    const text = panelText();
    expect(text).toMatch(lowScore(45.16));
    expect(text).toMatch(CLOSE_CANDIDATES);
    expect(text).toMatch(pendingReviews(2));
  });

  it("markup in a raw name or a review's source id is shown as text", async () => {
    const dataset = doubtDataset({
      mentions: [{ match_score: 18.18, raw_name: "<b>Bold</b> & <i>Café</i>" }],
      reviews: [{ source_id: "<script>alert(1)</script>" }],
    });
    await openCafe(dataset, DOUBT_ID);
    expect(panel().querySelector("script, b, i")).toBeNull();
    expect(panelText()).toMatch(lowScore(18.18));
    expect(panelText()).not.toContain("&amp;");
  });

  it("sweep: every fixture cafe with identity doubt words each of its reasons and names what is behind it", async () => {
    const fixture = loadFixture();
    const wrong: string[] = [];
    let cafes = 0;
    for (const cafe of computeConflicts(fixture).byCafe.values()) {
      if (!cafe.kinds.includes("identity_doubt")) continue;
      cafes += 1;
      await openCafe(fixture, cafe.cafe_id);
      const at = `cafe ${cafe.cafe_id}`;
      const shown = document.querySelector(PANEL);
      const text = words(shown);
      const { mentions, reviews } = cafe.identity;
      if (reviews.length > 0 && !pendingReviews(reviews.length).test(text)) {
        wrong.push(`${at}: no count of ${reviews.length} pending reviews`);
      }
      for (const review of reviews) {
        if (!text.includes(review.source_id) && !showsNumber(text, review.id)) {
          wrong.push(`${at}: review ${review.id} not named`);
        }
      }
      for (const doubt of mentions) {
        const mention = fixture.mentions.find(
          (each) => each.id === doubt.mention_id,
        );
        if (!mention) continue;
        if (
          !text.includes(mention.raw_name) &&
          !showsNumber(text, mention.id)
        ) {
          wrong.push(`${at}: mention ${mention.id} not named`);
        }
        if (
          doubt.reasons.includes("low_score") &&
          mention.match_score !== null &&
          !lowScore(mention.match_score).test(text)
        ) {
          wrong.push(`${at}: no low score for mention ${mention.id}`);
        }
        if (
          doubt.reasons.includes("close_candidates") &&
          !CLOSE_CANDIDATES.test(text)
        ) {
          wrong.push(`${at}: no close candidates for mention ${mention.id}`);
        }
      }
      if (RAW_REASON.test(text)) wrong.push(`${at}: raw reason name`);
      if (RAW_VALUE.test(text)) wrong.push(`${at}: raw value`);
      cleanup();
    }
    expect(wrong).toEqual([]);
    expect(cafes).toBe(12);
  });

  it("fixture cafe 798: no mention, one pending review; the panel sits beside the empty evidence state", async () => {
    await openCafe(loadFixture(), 798);
    expect(panelText()).toMatch(pendingReviews(1));
    expect(norm(document.body.textContent)).toContain(
      "No evidence collected for this cafe yet",
    );
  });

  it("fixture cafe 142: two pending reviews and no disagreement block", async () => {
    await openCafe(loadFixture(), 142);
    expect(panelText()).toMatch(pendingReviews(2));
    expect(disagreements()).toEqual([]);
    expect(panelText()).not.toMatch(/\b(newer|older)\b/i);
  });
});

describe("criterion 6: a cafe with no conflicts renders no conflicts panel", () => {
  it("fixture cafes 20 (no mention) and 980 (one clean mention needing review)", async () => {
    const fixture = loadFixture();
    for (const id of [20, 980]) {
      expect(computeConflicts(fixture).byCafe.has(id)).toBe(false);
      await openCafe(fixture, id);
      expectNoPanel();
      cleanup();
    }
  });

  it("sweep: every fixture cafe has the panel exactly when it is in byCafe", async () => {
    const fixture = loadFixture();
    const { byCafe } = computeConflicts(fixture);
    const wrong: string[] = [];
    let without = 0;
    for (const cafe of fixture.cafes) {
      await openCafe(fixture, cafe.id);
      const shown = panels().length;
      const headings = conflictHeadings().length;
      const expected = byCafe.has(cafe.id) ? 1 : 0;
      if (expected === 0) without += 1;
      if (shown !== expected || headings !== expected) {
        wrong.push(
          `cafe ${cafe.id}: ${shown} panels, ${headings} headings, expected ${expected}`,
        );
      }
      if (
        expected === 0 &&
        document.querySelector(`${DISAGREEMENT}, ${SIDE}`) !== null
      ) {
        wrong.push(`cafe ${cafe.id}: conflict blocks outside a panel`);
      }
      cleanup();
    }
    expect(wrong).toEqual([]);
    expect(without).toBe(33);
  });

  it("synthetic cafes with a clean mention, with no mention and with no marks", async () => {
    const split = splitDataset("outlets", [
      { value: "few", quote: "few plugs", published_at: null },
      { value: "none", quote: "no plugs", published_at: null },
    ]);
    for (const id of [CALM_ID, EMPTY_ID]) {
      await openCafe(split, id);
      expectNoPanel();
      expect(norm(document.body.textContent)).not.toMatch(
        /low match score|pending source match|name-score points|\b(newer|older)\b/i,
      );
      cleanup();
    }
    for (const id of [IDS.excluded, IDS.bare]) {
      await openCafe(detailDataset(), id);
      expectNoPanel();
      cleanup();
    }
  });

  it.each<[string, string, Saying[]]>([
    [
      "mentions that agree",
      "outlets",
      [
        { value: "few", quote: "a", published_at: null },
        { value: "Few", quote: "b", published_at: "2026-01-01T00:00:00Z" },
      ],
    ],
    [
      "mentions that differ only on free text (vibe)",
      "vibe",
      [
        { value: "cozy", quote: "a", published_at: "2025-01-01T00:00:00Z" },
        { value: "loud", quote: "b", published_at: "2026-01-01T00:00:00Z" },
      ],
    ],
    [
      "a value that is blank beside a real one",
      "outlets",
      [
        { value: "   ", quote: "a", published_at: "2025-01-01T00:00:00Z" },
        { value: "none", quote: "b", published_at: "2026-01-01T00:00:00Z" },
        { value: [], quote: "c", published_at: "2026-01-01T00:00:00Z" },
      ],
    ],
    [
      "an attribute whose name only starts like a compared one (wifi_speed)",
      "wifi_speed",
      [
        { value: "fast", quote: "a", published_at: "2025-01-01T00:00:00Z" },
        { value: "slow", quote: "b", published_at: "2026-01-01T00:00:00Z" },
      ],
    ],
  ])("%s render no panel", async (_case, attribute, sayings) => {
    const dataset = splitDataset(attribute, sayings);
    expect(computeConflicts(dataset).byCafe.has(SPLIT_ID)).toBe(false);
    await openCafe(dataset, SPLIT_ID);
    expectNoPanel();
  });

  it("a conflict of another cafe, or of an unmatched mention, does not leak onto this page", async () => {
    const dataset = doubtDataset({
      mentions: [
        { match_score: 18.18, raw_name: "Somebody Else", cafe_id: 9001 },
        { match_score: 0, raw_name: "Nobody Knows", cafe_id: null },
      ],
      reviews: [{ candidate_cafe_id: 9001 }],
    });
    for (const id of [DOUBT_ID, CALM_ID]) {
      await openCafe(dataset, id);
      expectNoPanel();
      expect(norm(document.body.textContent)).not.toMatch(
        /Somebody Else|Nobody Knows|low match score|pending source match/i,
      );
      cleanup();
    }
  });
});
