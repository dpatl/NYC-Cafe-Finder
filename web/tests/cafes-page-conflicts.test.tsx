// @vitest-environment jsdom
//
// Task 109, acceptance criterion 2 (and the page half of criterion 1): the
// "Conflicts" column and the conflict filter of the rendered `/cafes` page.
//
// Everything is tested through the page (`src/app/cafes/page.tsx`), as the
// task 106 tests do, so the props of `CafeTable` and of any new badge
// component stay the implementer's choice. What these tests rely on:
// - The table has one more column, whose header reads "Conflicts". Its cell
//   holds one badge per kind the cafe has, from `computeConflicts(dataset)`
//   run over the whole dataset (not only the rows on the page). A badge reads
//   "attribute disagreement", "identity doubt" or "newer contradicts older"
//   (any case; "_" in place of the space is accepted).
// - A cafe with no conflict has no badge there: none of the three labels,
//   no `[data-slot="badge"]` element, and not the words "not set" (the task
//   106 tests count "not set" per row).
// - No other cell of a row carries a kind label.
// - The filter is a native `<select>` whose accessible name contains
//   "conflict" (and none of "borough", "category", "work friendly", "exclu",
//   "evidence" or "sort", which name the other menus). Its options carry the
//   URL values `any`, `attribute_disagreement`, `identity_doubt`,
//   `newer_contradicts_older` and `none`; the option that clears the filter
//   has the value "" or comes first. Changing it calls `router.push` or
//   `router.replace` with a `/cafes?...` address, like the other menus.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterCafes, parseCafeQuery } from "@/lib/cafes/query";
import { computeConflicts, type ConflictKind } from "@/lib/conflicts";
import { makeDataset } from "@/lib/data/testing";
import type { Dataset } from "@/lib/data/types";
import { idsOf, readCountLine, type SearchParams } from "./helpers/cafe-sample";
import {
  CONFLICT_FILTER_VALUES,
  KINDS,
  KIND_LABELS,
  doubtDataset,
  expectedForFilter,
  splitDataset,
  SPLIT_ID,
  CALM_ID,
  EMPTY_ID,
  DOUBT_ID,
} from "./helpers/conflicts";
import { cafeRow, loadFixture, mentionRow } from "./helpers/rows";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  search: "",
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => state.dataset),
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const router = {
    push: state.push,
    replace: state.replace,
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    ...actual,
    useRouter: () => router,
    usePathname: () => "/cafes",
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

type CafesPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement>;

/** Opens `/cafes?<params>` over `dataset`, as a direct page load would. */
async function openPage(dataset: Dataset, params: SearchParams = {}) {
  state.dataset = dataset;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value ?? ""]) {
      if (value !== undefined) search.append(key, item);
    }
  }
  state.search = search.toString();
  const page = (await import("@/app/cafes/page")).default as unknown;
  const element = await (page as CafesPage)({
    searchParams: Promise.resolve(params),
  });
  return render(element);
}

function cafeTable(): HTMLTableElement {
  return screen.getByRole("table") as HTMLTableElement;
}

function cafeRows(): HTMLTableRowElement[] {
  const table = screen.queryByRole("table");
  if (!table) return [];
  return Array.from(table.querySelectorAll("tr")).filter(
    (row) => row.querySelector('a[href^="/admin/cafes/"]') !== null,
  );
}

function shownIds(): number[] {
  return cafeRows().map((row) => {
    const href = row
      .querySelector('a[href^="/admin/cafes/"]')
      ?.getAttribute("href");
    return Number((href ?? "").slice("/admin/cafes/".length));
  });
}

function rowFor(id: number): HTMLTableRowElement {
  const row = cafeRows().find(
    (candidate) =>
      candidate.querySelector(`a[href="/admin/cafes/${id}"]`) !== null,
  );
  if (!row) throw new Error(`No table row links to /admin/cafes/${id}`);
  return row;
}

function headerCells(): HTMLElement[] {
  const header = cafeTable().querySelector("tr");
  return Array.from(header?.children ?? []) as HTMLElement[];
}

function conflictColumn(): number {
  const matching = headerCells()
    .map((cell, index) => ({ text: cell.textContent ?? "", index }))
    .filter(({ text }) => /conflict/i.test(text));
  expect(matching, 'one column header reading "Conflicts"').toHaveLength(1);
  return matching[0]?.index ?? -1;
}

/** The cell of `row` under the "Conflicts" header. */
function conflictCell(row: HTMLTableRowElement): HTMLElement {
  const cell = row.children[conflictColumn()];
  if (!cell) throw new Error("Row has no cell under the Conflicts header");
  return cell as HTMLElement;
}

/** The kinds whose label the element shows, with how often each appears. */
function labelCounts(element: Element): Partial<Record<ConflictKind, number>> {
  const text = element.textContent ?? "";
  const counts: Partial<Record<ConflictKind, number>> = {};
  for (const kind of KINDS) {
    const found = text.match(new RegExp(KIND_LABELS[kind].source, "gi")) ?? [];
    if (found.length > 0) counts[kind] = found.length;
  }
  return counts;
}

function shownKinds(element: Element): ConflictKind[] {
  return KINDS.filter((kind) => labelCounts(element)[kind] !== undefined);
}

/** The text of every cell of a row except its Conflicts cell. */
function restOfRow(row: HTMLTableRowElement): string {
  const skip = conflictColumn();
  return Array.from(row.children)
    .filter((_, index) => index !== skip)
    .map((cell) => cell.textContent ?? "")
    .join(" | ");
}

function conflictSelect(): HTMLSelectElement {
  const control = screen.getByRole("combobox", { name: /conflict/i });
  expect(control.tagName).toBe("SELECT");
  return control as HTMLSelectElement;
}

function optionValues(): string[] {
  return Array.from(conflictSelect().options).map((option) => option.value);
}

/** Where the router was last sent. */
function navigated(): URL {
  const calls = [
    ...state.push.mock.calls.map((call, index) => ({
      target: call[0] as unknown,
      at: state.push.mock.invocationCallOrder[index] ?? -1,
    })),
    ...state.replace.mock.calls.map((call, index) => ({
      target: call[0] as unknown,
      at: state.replace.mock.invocationCallOrder[index] ?? -1,
    })),
  ].sort((a, b) => b.at - a.at);
  const target = calls[0]?.target;
  if (typeof target !== "string") {
    throw new Error("Expected router.push or router.replace to be called");
  }
  const url = new URL(target, "http://viewer.test");
  expect(url.origin).toBe("http://viewer.test");
  expect(url.pathname).toBe("/cafes");
  return url;
}

function paramsOf(url: URL): SearchParams {
  return Object.fromEntries(url.searchParams);
}

function choose(value: string): URL {
  expect(optionValues()).toContain(value);
  fireEvent.change(conflictSelect(), { target: { value } });
  return navigated();
}

/** Every `<a>` that points back at `/cafes`. */
function listLinks(): { url: URL; text: string }[] {
  return Array.from(document.querySelectorAll("a[href]"))
    .map((link) => ({
      url: new URL(link.getAttribute("href") ?? "", "http://viewer.test"),
      text: link.textContent ?? "",
    }))
    .filter(({ url }) => url.pathname === "/cafes");
}

function expectedIds(dataset: Dataset, params: SearchParams): number[] {
  return idsOf(filterCafes(dataset, parseCafeQuery(params)).rows);
}

beforeEach(() => {
  state.push.mockClear();
  state.replace.mockClear();
  state.search = "";
});

afterEach(() => {
  cleanup();
});

describe("criterion 2: conflict badges in a list row", () => {
  it('the table has a "Conflicts" column', async () => {
    await openPage(loadFixture());
    expect(conflictColumn()).toBeGreaterThan(0);
    expect(headerCells()).toHaveLength(8);
  });

  it('the row for cafe 739 renders an "attribute disagreement" badge', async () => {
    await openPage(loadFixture());
    const cell = conflictCell(rowFor(739));
    expect(cell.textContent ?? "").toMatch(/attribute[ _]disagreement/i);
    expect(labelCounts(cell).attribute_disagreement).toBe(1);
  });

  it("the row for cafe 739 renders one badge for each of its three kinds", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    const kinds = computeConflicts(fixture).byCafe.get(739)?.kinds ?? [];
    expect([...kinds].sort()).toEqual([...KINDS].sort());
    expect(labelCounts(conflictCell(rowFor(739)))).toEqual({
      attribute_disagreement: 1,
      identity_doubt: 1,
      newer_contradicts_older: 1,
    });
  });

  it("a cafe absent from byCafe renders no conflict badge (fixture cafes 20, 980 and 2435)", async () => {
    const fixture = loadFixture();
    const { byCafe } = computeConflicts(fixture);
    await openPage(fixture);
    // 20 has no mention; 980 has one clean mention that needs review.
    for (const id of [20, 980, 2435]) {
      expect(byCafe.has(id)).toBe(false);
      const row = rowFor(id);
      const cell = conflictCell(row);
      expect(shownKinds(row), `cafe ${id}`).toEqual([]);
      expect(cell.querySelector('[data-slot="badge"]')).toBeNull();
      expect(cell.textContent ?? "").not.toMatch(/not\s+set/i);
      expect(cell.textContent ?? "").not.toMatch(/undefined|null|\[object|NaN/);
    }
  });

  it("cafe 568 (free-text differences only, one pending review) shows identity doubt alone", async () => {
    await openPage(loadFixture());
    expect(labelCounts(conflictCell(rowFor(568)))).toEqual({
      identity_doubt: 1,
    });
  });

  it("cafe 1201 (clean matches that disagree) shows the two attribute kinds and no identity doubt", async () => {
    await openPage(loadFixture());
    expect(labelCounts(conflictCell(rowFor(1201)))).toEqual({
      attribute_disagreement: 1,
      newer_contradicts_older: 1,
    });
  });

  it("sweep: every fixture row shows exactly the kinds computeConflicts gives its cafe, once each, and only in the Conflicts cell", async () => {
    const fixture = loadFixture();
    const { byCafe } = computeConflicts(fixture);
    await openPage(fixture);
    expect(cafeRows()).toHaveLength(fixture.cafes.length);
    const wrong: string[] = [];
    let flagged = 0;
    for (const cafe of fixture.cafes) {
      const row = rowFor(cafe.id);
      const expected: Partial<Record<ConflictKind, number>> = {};
      for (const kind of byCafe.get(cafe.id)?.kinds ?? []) expected[kind] = 1;
      if (Object.keys(expected).length > 0) flagged += 1;
      const shown = labelCounts(conflictCell(row));
      if (JSON.stringify(shown) !== JSON.stringify(sortKeys(expected))) {
        wrong.push(
          `cafe ${cafe.id}: shows ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`,
        );
      }
      for (const kind of KINDS) {
        if (KIND_LABELS[kind].test(restOfRow(row))) {
          wrong.push(`cafe ${cafe.id}: ${kind} label outside the column`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(flagged).toBe(14);
  });

  it("a same-date disagreement shows attribute disagreement without newer contradicts older", async () => {
    const dataset = splitDataset("outlets", [
      {
        value: "few",
        quote: "a few plugs",
        published_at: "2026-03-01T10:00:00+00:00",
      },
      {
        value: "none",
        quote: "no plugs",
        published_at: "2026-03-01T10:00:00+00:00",
      },
    ]);
    await openPage(dataset);
    expect(labelCounts(conflictCell(rowFor(SPLIT_ID)))).toEqual({
      attribute_disagreement: 1,
    });
    expect(shownKinds(rowFor(CALM_ID))).toEqual([]);
    expect(shownKinds(rowFor(EMPTY_ID))).toEqual([]);
  });

  it.each([18.18, 54.55, 79.99, 0])(
    "a cafe whose only mention scores %s shows identity doubt alone",
    async (score) => {
      await openPage(doubtDataset({ mentions: [{ match_score: score }] }));
      expect(labelCounts(conflictCell(rowFor(DOUBT_ID)))).toEqual({
        identity_doubt: 1,
      });
      expect(shownKinds(rowFor(CALM_ID))).toEqual([]);
    },
  );

  it("a mention scoring exactly 80 raises no badge", async () => {
    await openPage(doubtDataset({ mentions: [{ match_score: 80 }] }));
    expect(shownKinds(rowFor(DOUBT_ID))).toEqual([]);
  });

  it("a review that is not pending raises no badge; a pending one does", async () => {
    await openPage(doubtDataset({ reviews: [{ status: "accepted" }] }));
    expect(shownKinds(rowFor(DOUBT_ID))).toEqual([]);
    cleanup();
    await openPage(doubtDataset({ reviews: [{ status: "pending" }] }));
    expect(labelCounts(conflictCell(rowFor(DOUBT_ID)))).toEqual({
      identity_doubt: 1,
    });
  });

  it("ids that share digits get their own badges (7, 73, 739, 7390)", async () => {
    const dataset = makeDataset({
      cafes: [7, 73, 739, 7390].map((id) =>
        cafeRow({ id, name: `CAFE ${id}` }),
      ),
      mentions: [mentionRow({ id: 1, cafe_id: 73, match_score: 45.16 })],
      matchReviews: [],
    });
    await openPage(dataset);
    expect(shownKinds(rowFor(73))).toEqual(["identity_doubt"]);
    for (const id of [7, 739, 7390]) expect(shownKinds(rowFor(id))).toEqual([]);
  });

  it("badges come from the whole dataset, also for a cafe on page 2", async () => {
    const dataset = makeDataset({ cafeCount: 120 });
    const { byCafe } = computeConflicts(dataset);
    await openPage(dataset, { sort: "name", page: "2" });
    const ids = shownIds();
    expect(ids).toHaveLength(50);
    expect(ids.some((id) => byCafe.has(id))).toBe(true);
    expect(ids.some((id) => !byCafe.has(id))).toBe(true);
    for (const id of ids) {
      expect(shownKinds(conflictCell(rowFor(id))).sort(), `cafe ${id}`).toEqual(
        [...(byCafe.get(id)?.kinds ?? [])].sort(),
      );
    }
  });
});

function sortKeys(
  counts: Partial<Record<ConflictKind, number>>,
): Partial<Record<ConflictKind, number>> {
  const sorted: Partial<Record<ConflictKind, number>> = {};
  for (const kind of KINDS) {
    const count = counts[kind];
    if (count !== undefined) sorted[kind] = count;
  }
  return sorted;
}

describe("criterion 1 on the page: the conflict filter control and the URL", () => {
  it("offers the five values, each once", async () => {
    await openPage(loadFixture());
    const values = optionValues();
    expect(values).toEqual(expect.arrayContaining([...CONFLICT_FILTER_VALUES]));
    expect(new Set(values).size).toBe(values.length);
    // The five values and the one option that clears the filter.
    expect(values).toHaveLength(6);
  });

  it("with no query string the conflict filter is cleared", async () => {
    await openPage(loadFixture());
    const select = conflictSelect();
    expect(select.value === "" || select.selectedIndex === 0).toBe(true);
    expect(CONFLICT_FILTER_VALUES as readonly string[]).not.toContain(
      select.value,
    );
  });

  it.each(CONFLICT_FILTER_VALUES)(
    "choosing %s puts conflict=%s in the URL",
    async (value) => {
      await openPage(loadFixture());
      const url = choose(value);
      expect(url.searchParams.get("conflict")).toBe(value);
      expect(parseCafeQuery(paramsOf(url))).toEqual(
        parseCafeQuery({ conflict: value }),
      );
    },
  );

  it.each(CONFLICT_FILTER_VALUES)(
    "loading /cafes?conflict=%s renders the filtered rows, the count and the choice",
    async (value) => {
      const fixture = loadFixture();
      await openPage(fixture, { conflict: value });
      const expected = expectedForFilter(fixture, value);
      expect([...shownIds()].sort((a, b) => a - b)).toEqual(expected);
      expect(shownIds()).toEqual(expectedIds(fixture, { conflict: value }));
      expect(readCountLine()).toEqual({
        shown: expected.length,
        all: fixture.cafes.length,
      });
      expect(conflictSelect().value).toBe(value);
    },
  );

  it("/cafes?conflict=attribute_disagreement lists exactly the seven cafes, each with the badge", async () => {
    await openPage(loadFixture(), { conflict: "attribute_disagreement" });
    expect([...shownIds()].sort((a, b) => a - b)).toEqual([
      417, 608, 739, 1049, 1201, 1599, 3194,
    ]);
    for (const id of shownIds()) {
      expect(shownKinds(conflictCell(rowFor(id)))).toContain(
        "attribute_disagreement",
      );
    }
  });

  it("/cafes?conflict=none lists no row with a badge", async () => {
    await openPage(loadFixture(), { conflict: "none" });
    expect(cafeRows()).toHaveLength(33);
    for (const row of cafeRows()) expect(shownKinds(row)).toEqual([]);
  });

  it("changing the conflict filter keeps the other filters and goes back to page 1", async () => {
    const dataset = makeDataset({ cafeCount: 230 });
    const start = { borough: "Brooklyn", sort: "name", q: "cafe" };
    await openPage(dataset, start);
    const url = choose("identity_doubt");
    expect(parseCafeQuery(paramsOf(url))).toEqual(
      parseCafeQuery({ ...start, conflict: "identity_doubt" }),
    );
    cleanup();
    state.push.mockClear();
    state.replace.mockClear();
    await openPage(dataset, { conflict: "any", page: "2" });
    const next = choose("none");
    expect(next.searchParams.get("page")).toBeNull();
    expect(next.searchParams.get("conflict")).toBe("none");
  });

  it("changing another filter keeps the conflict filter", async () => {
    const fixture = loadFixture();
    await openPage(fixture, { conflict: "identity_doubt" });
    const borough = screen.getByRole("combobox", { name: /borough/i });
    fireEvent.change(borough, { target: { value: "Manhattan" } });
    const url = navigated();
    expect(url.searchParams.get("conflict")).toBe("identity_doubt");
    expect(url.searchParams.get("borough")).toBe("Manhattan");
    cleanup();
    await openPage(fixture, paramsOf(url));
    expect(shownIds()).toEqual(
      expectedIds(fixture, {
        conflict: "identity_doubt",
        borough: "Manhattan",
      }),
    );
  });

  it("clearing the filter takes conflict out of the URL", async () => {
    await openPage(loadFixture(), { conflict: "none", borough: "Queens" });
    const values = optionValues();
    const value = values.includes("") ? "" : (values[0] ?? "");
    fireEvent.change(conflictSelect(), { target: { value } });
    const url = navigated();
    expect(url.searchParams.has("conflict")).toBe(false);
    expect(url.searchParams.get("borough")).toBe("Queens");
  });

  it("a conflict filter alone counts as a filter: a link clears it", async () => {
    await openPage(loadFixture(), { conflict: "none" });
    const clearing = listLinks().filter(
      ({ url, text }) =>
        /clear/i.test(text) && !url.searchParams.has("conflict"),
    );
    expect(clearing.length).toBeGreaterThan(0);
  });

  it("paging links keep the conflict filter", async () => {
    const dataset = makeDataset({ cafeCount: 230 });
    const total = expectedForFilter(dataset, "any").length;
    expect(total).toBeGreaterThan(50);
    await openPage(dataset, { conflict: "any" });
    expect(cafeRows()).toHaveLength(50);
    expect(readCountLine()).toEqual({ shown: total, all: 230 });
    const onward = listLinks().filter(
      ({ url }) => url.searchParams.get("page") === "2",
    );
    expect(onward.length).toBeGreaterThan(0);
    for (const { url } of onward) {
      expect(url.searchParams.get("conflict")).toBe("any");
    }
    cleanup();
    await openPage(dataset, paramsOf(onward[0]?.url ?? new URL("http://x")));
    expect(shownIds()).toEqual(
      expectedIds(dataset, { conflict: "any", page: "2" }),
    );
    expect(shownIds().length).toBeGreaterThan(0);
  });

  it.each([
    "yes",
    "ANY",
    "attribute",
    "attribute_disagreement ",
    "",
    "__proto__",
    "<script>alert(1)</script>",
  ])(
    "/cafes?conflict=%j shows every cafe and a cleared menu",
    async (value) => {
      const fixture = loadFixture();
      await openPage(fixture, { conflict: value });
      expect(readCountLine()).toEqual({
        shown: fixture.cafes.length,
        all: fixture.cafes.length,
      });
      const select = conflictSelect();
      expect(select.value === "" || select.selectedIndex === 0).toBe(true);
      expect(document.querySelector("script")).toBeNull();
    },
  );

  it("a repeated conflict parameter renders without failing", async () => {
    const fixture = loadFixture();
    await openPage(fixture, { conflict: ["none", "any"] });
    expect(shownIds()).toEqual(expectedIds(fixture, { conflict: "none" }));
  });
});
