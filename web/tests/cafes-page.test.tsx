// @vitest-environment jsdom
//
// Task 106, acceptance criteria 5, 6, 7 and 8: the rendered `/cafes` page.
//
// Everything is tested through the page (`src/app/cafes/page.tsx`), so the
// props of `CafeTable`, `MarkBadges`, `CafeFilters` and `Pagination` stay the
// implementer's choice. What these tests rely on:
// - The page is the default export, an async server component taking Next's
//   `{ searchParams: Promise<Record<string, string | string[] | undefined>> }`,
//   and it gets its data from `getDataset()` in `@/lib/data`.
// - The components it renders are synchronous (server or client), so the
//   element the page returns can be rendered by React Testing Library.
// - One `<table>`: a header row, then one `<tr>` per cafe, with the columns
//   name, borough, address, category, work friendly, match exclude, mentions
//   (and, since task 109, a "Conflicts" column, which never says "not set").
// - A null mark shows the words "not set" in its cell. The exclude reason is
//   the `title` of an element in the match-exclude cell (or text in it).
// - Filters are native controls with accessible names: a text or search input
//   named "Search", and a `<select>` each for "Borough", "Category",
//   "Work friendly", "Match exclude", "Evidence" and "Sort". Each option's
//   `value` is the URL value (`Brooklyn`, `(none)`, `yes`, `with`, `name`);
//   the option that clears a filter has the value "" or comes first.
// - Changing a control calls `router.push` or `router.replace` (from
//   `next/navigation`) with a `/cafes?...` address. Search may wait for Enter,
//   a form submit or a short delay (up to one second).
// - Paging links are `<a href="/cafes?...">` that keep the current filters.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterCafes, parseCafeQuery } from "@/lib/cafes/query";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import {
  REAL_CAFES,
  idsOf,
  mentionCounts,
  mentionFor,
  readCountLine,
  type SearchParams,
} from "./helpers/cafe-sample";
import { cafeRow, loadFixture } from "./helpers/rows";
import { walkWeb, readWeb } from "./helpers/repo";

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

function toSearch(params: SearchParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      search.append(key, item);
    }
  }
  return search.toString();
}

/** Opens `/cafes?<params>` over `dataset`, as a direct page load would. */
async function openPage(dataset: Dataset, params: SearchParams = {}) {
  state.dataset = dataset;
  state.search = toSearch(params);
  const page = (await import("@/app/cafes/page")).default as unknown;
  const element = await (page as CafesPage)({
    searchParams: Promise.resolve(params),
  });
  return render(element);
}

function bodyText(): string {
  return document.body.textContent ?? "";
}

function cafeTable(): HTMLTableElement {
  return screen.getByRole("table") as HTMLTableElement;
}

/**
 * Table rows that are cafes: the ones holding a link to `/admin/cafes/<id>`. An
 * empty result may be shown without a table at all.
 */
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

const COLUMNS = {
  name: /name|cafe/i,
  borough: /borough/i,
  address: /address/i,
  category: /category/i,
  workFriendly: /work.?friendly/i,
  matchExclude: /exclu/i,
  mentions: /mention/i,
} as const;

function headerCells(): HTMLElement[] {
  const header = cafeTable().querySelector("tr");
  return Array.from(header?.children ?? []) as HTMLElement[];
}

/** The cell of `row` under the column whose header matches. */
function cellOf(row: HTMLTableRowElement, column: RegExp): HTMLElement {
  const index = headerCells().findIndex((cell) =>
    column.test(cell.textContent ?? ""),
  );
  if (index < 0) throw new Error(`No column header matches ${column}`);
  const cell = row.children[index];
  if (!cell) throw new Error(`Row has no cell under ${column}`);
  return cell as HTMLElement;
}

function notSetCount(element: Element): number {
  return (element.textContent?.match(/not\s+set/gi) ?? []).length;
}

/** `bubble_tea` is shown as "bubble_tea", "bubble tea" or "Bubble Tea". */
function shows(element: Element, value: string): boolean {
  const pattern = value
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/_/g, "[_ ]");
  return new RegExp(pattern, "i").test(element.textContent ?? "");
}

function showsReason(cell: Element, reason: string): boolean {
  const titled = Array.from(cell.querySelectorAll("[title]")).some(
    (element) => element.getAttribute("title") === reason,
  );
  return (
    titled ||
    cell.getAttribute("title") === reason ||
    (cell.textContent ?? "").includes(reason)
  );
}

/** The "N of M cafes" line, as numbers. */
function countLine(): { shown: number; all: number } {
  const line = readCountLine();
  if (!line) throw new Error('The page has no "N of M cafes" line');
  return line;
}

const CONTROLS = {
  borough: /borough/i,
  category: /category/i,
  work_friendly: /work.?friendly/i,
  match_exclude: /exclu/i,
  evidence: /evidence/i,
  sort: /sort/i,
} as const;

type ControlName = keyof typeof CONTROLS;

function selectFor(name: ControlName): HTMLSelectElement {
  const control = screen.getByRole("combobox", { name: CONTROLS[name] });
  expect(control.tagName).toBe("SELECT");
  return control as HTMLSelectElement;
}

function optionValues(name: ControlName): string[] {
  return Array.from(selectFor(name).options).map((option) => option.value);
}

function searchBox(): HTMLInputElement {
  const box =
    screen.queryByRole("searchbox") ??
    screen.getByRole("textbox", { name: /search/i });
  return box as HTMLInputElement;
}

/** Where the router was last sent, or null if it was not. */
function lastNavigation(): URL | null {
  const calls = [...state.push.mock.calls, ...state.replace.mock.calls];
  const pushOrder = state.push.mock.invocationCallOrder;
  const replaceOrder = state.replace.mock.invocationCallOrder;
  const order = [...pushOrder, ...replaceOrder];
  let latest = -1;
  let target: unknown;
  calls.forEach((call, index) => {
    const at = order[index] ?? -1;
    if (at > latest) {
      latest = at;
      target = call[0];
    }
  });
  if (typeof target !== "string") return null;
  return new URL(target, "http://viewer.test");
}

function navigated(): URL {
  const url = lastNavigation();
  if (!url) {
    throw new Error("Expected router.push or router.replace to be called");
  }
  expect(url.origin).toBe("http://viewer.test");
  expect(url.pathname).toBe("/cafes");
  return url;
}

function paramsOf(url: URL): SearchParams {
  return Object.fromEntries(url.searchParams);
}

function choose(name: ControlName, value: string): URL {
  const select = selectFor(name);
  expect(optionValues(name)).toContain(value);
  fireEvent.change(select, { target: { value } });
  return navigated();
}

/** True when the control shows "no filter": value "", or its first option. */
function isCleared(name: ControlName): boolean {
  const select = selectFor(name);
  return select.value === "" || select.selectedIndex === 0;
}

/** Sends a search the ways a search box may take it: Enter, submit, a pause. */
function search(text: string): URL {
  vi.useFakeTimers();
  try {
    const box = searchBox();
    fireEvent.change(box, { target: { value: text } });
    fireEvent.keyDown(box, { key: "Enter", code: "Enter" });
    if (box.form) fireEvent.submit(box.form);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
  } finally {
    vi.useRealTimers();
  }
  return navigated();
}

/** Picks the option that clears a filter: value "", else the first one. */
function clear(name: ControlName): URL {
  const values = optionValues(name);
  const value = values.includes("") ? "" : (values[0] ?? "");
  fireEvent.change(selectFor(name), { target: { value } });
  return navigated();
}

/** Paging and sorting links: every `<a>` that points back at `/cafes`. */
function listLinks(): URL[] {
  return Array.from(document.querySelectorAll("a[href]"))
    .map(
      (link) => new URL(link.getAttribute("href") ?? "", "http://viewer.test"),
    )
    .filter((url) => url.pathname === "/cafes");
}

function expectedIds(dataset: Dataset, params: SearchParams): number[] {
  return idsOf(filterCafes(dataset, parseCafeQuery(params)).rows);
}

/** The fixture snapshot plus the awkward real rows. */
function realDataset(): Dataset {
  const fixture = loadFixture();
  return { ...fixture, cafes: [...fixture.cafes, ...REAL_CAFES] };
}

const FULL = cafeRow({
  id: 11,
  name: "FULLY MARKED",
  address: "11 MARK STREET",
  borough: "Manhattan",
  category: "coffee",
  work_friendly: true,
  match_exclude: "not_a_cafe",
  match_exclude_reason: "clothing retailer",
});

const BARE = cafeRow({
  id: 12,
  name: "BARE",
  address: "12 BARE STREET",
  borough: "Queens",
  category: null,
  work_friendly: null,
  match_exclude: null,
  match_exclude_reason: null,
});

function markedDataset(extra: Cafe[] = []): Dataset {
  return makeDataset({
    cafes: [FULL, BARE, ...extra],
    mentions: [mentionFor(1, 11), mentionFor(2, 11), mentionFor(3, null)],
  });
}

beforeEach(() => {
  state.push.mockClear();
  state.replace.mockClear();
  state.search = "";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("spec: the files the task creates", () => {
  it.each(["CafeTable", "MarkBadges", "CafeFilters", "Pagination"])(
    "src/components/cafes/ exports %s",
    (name) => {
      const files = walkWeb("src", "components", "cafes").filter(
        (file) => /\.tsx?$/.test(file) && !/\.test\./.test(file),
      );
      const exporting = files.filter((file) =>
        new RegExp(`\\bexport\\b[^;\\n]*\\b${name}\\b`).test(readWeb(file)),
      );
      expect(exporting.length, `a file exporting ${name}`).toBeGreaterThan(0);
    },
  );
});

describe("criterion 5: mark badges in a table row", () => {
  it("a cafe with category coffee, work_friendly true and match_exclude not_a_cafe shows all three badges and the reason", async () => {
    await openPage(markedDataset());
    const row = rowFor(11);
    expect(shows(cellOf(row, COLUMNS.category), "coffee")).toBe(true);
    const workFriendly = cellOf(row, COLUMNS.workFriendly);
    expect(workFriendly.textContent?.trim()).not.toBe("");
    expect(notSetCount(workFriendly)).toBe(0);
    const exclude = cellOf(row, COLUMNS.matchExclude);
    expect(shows(exclude, "not_a_cafe")).toBe(true);
    expect(showsReason(exclude, "clothing retailer")).toBe(true);
    expect(notSetCount(row)).toBe(0);
  });

  it('a cafe with all three null shows three "not set" badges, one per mark column', async () => {
    await openPage(markedDataset());
    const row = rowFor(12);
    expect(notSetCount(row)).toBe(3);
    expect(notSetCount(cellOf(row, COLUMNS.category))).toBe(1);
    expect(notSetCount(cellOf(row, COLUMNS.workFriendly))).toBe(1);
    expect(notSetCount(cellOf(row, COLUMNS.matchExclude))).toBe(1);
  });

  it("the two rows do not look the same in any mark column", async () => {
    await openPage(markedDataset());
    for (const column of [
      COLUMNS.category,
      COLUMNS.workFriendly,
      COLUMNS.matchExclude,
    ]) {
      expect(cellOf(rowFor(11), column).textContent).not.toBe(
        cellOf(rowFor(12), column).textContent,
      );
    }
  });

  it("shows each mark on its own: one set, the other two not set", async () => {
    const cafes = [
      cafeRow({ id: 21, name: "ONLY CATEGORY", category: "bubble_tea" }),
      cafeRow({
        id: 22,
        name: "ONLY WORK FRIENDLY",
        category: null,
        work_friendly: true,
      }),
      cafeRow({
        id: 23,
        name: "ONLY EXCLUDED",
        category: null,
        match_exclude: "generic_name",
        match_exclude_reason: "whole name is a generic phrase",
      }),
    ];
    await openPage(markedDataset(cafes));
    expect(notSetCount(rowFor(21))).toBe(2);
    expect(shows(cellOf(rowFor(21), COLUMNS.category), "bubble_tea")).toBe(
      true,
    );
    expect(notSetCount(rowFor(22))).toBe(2);
    expect(notSetCount(cellOf(rowFor(22), COLUMNS.workFriendly))).toBe(0);
    expect(notSetCount(rowFor(23))).toBe(2);
    const exclude = cellOf(rowFor(23), COLUMNS.matchExclude);
    expect(shows(exclude, "generic_name")).toBe(true);
    expect(showsReason(exclude, "whole name is a generic phrase")).toBe(true);
  });

  it("shows real exclude reasons that hold an apostrophe, quotes or brackets, unchanged", async () => {
    await openPage(realDataset(), { match_exclude: "not_a_cafe" });
    const reasons: [number, string][] = [
      [1102, "members' soccer club"],
      [3934, "placeholder name 'NA'"],
      [45, "corporate office (consulting firm)"],
      [49, "clothing retailer"],
    ];
    for (const [id, reason] of reasons) {
      const exclude = cellOf(rowFor(id), COLUMNS.matchExclude);
      expect(showsReason(exclude, reason), `cafe ${id}`).toBe(true);
      expect(shows(exclude, "not_a_cafe"), `cafe ${id}`).toBe(true);
    }
  });

  it("an exclusion with no reason, an empty reason and a work_friendly of false do not break the row", async () => {
    const cafes = [
      cafeRow({ id: 31, name: "NO REASON", match_exclude: "not_a_cafe" }),
      cafeRow({
        id: 32,
        name: "EMPTY REASON",
        match_exclude: "generic_name",
        match_exclude_reason: "",
      }),
      cafeRow({ id: 33, name: "NOT WORK FRIENDLY", work_friendly: false }),
      cafeRow({ id: 34, name: "NEW CATEGORY", category: "roastery_lab" }),
      cafeRow({ id: 35, name: "NEW EXCLUDE", match_exclude: "closed_down" }),
    ];
    await openPage(markedDataset(cafes));
    expect(shows(cellOf(rowFor(31), COLUMNS.matchExclude), "not_a_cafe")).toBe(
      true,
    );
    expect(
      shows(cellOf(rowFor(32), COLUMNS.matchExclude), "generic_name"),
    ).toBe(true);
    expect(notSetCount(cellOf(rowFor(33), COLUMNS.workFriendly))).toBe(0);
    expect(cellOf(rowFor(33), COLUMNS.workFriendly).textContent).not.toBe(
      cellOf(rowFor(11), COLUMNS.workFriendly).textContent,
    );
    expect(shows(cellOf(rowFor(34), COLUMNS.category), "roastery_lab")).toBe(
      true,
    );
    expect(shows(cellOf(rowFor(35), COLUMNS.matchExclude), "closed_down")).toBe(
      true,
    );
    expect(bodyText()).not.toMatch(/undefined|\[object|\bNaN\b/);
  });

  it('sweep: every row of the fixture and the real rows shows its own marks, and "not set" exactly where a mark is null', async () => {
    const dataset = realDataset();
    const wrong: string[] = [];
    const seen = new Set<number>();
    const pages = Math.ceil(dataset.cafes.length / 50);
    for (let page = 1; page <= pages; page += 1) {
      await openPage(dataset, { sort: "name", page: String(page) });
      for (const id of shownIds()) {
        const cafe = dataset.cafes.find((candidate) => candidate.id === id);
        if (!cafe) {
          wrong.push(`row ${id} is not a cafe in the dataset`);
          continue;
        }
        seen.add(id);
        const row = rowFor(id);
        const category = cellOf(row, COLUMNS.category);
        const workFriendly = cellOf(row, COLUMNS.workFriendly);
        const exclude = cellOf(row, COLUMNS.matchExclude);
        const checks: [string, boolean][] = [
          [
            "category",
            cafe.category === null
              ? notSetCount(category) === 1
              : notSetCount(category) === 0 && shows(category, cafe.category),
          ],
          [
            "work friendly",
            notSetCount(workFriendly) === (cafe.work_friendly === null ? 1 : 0),
          ],
          [
            "match exclude",
            cafe.match_exclude === null
              ? notSetCount(exclude) === 1
              : notSetCount(exclude) === 0 &&
                shows(exclude, cafe.match_exclude) &&
                showsReason(exclude, cafe.match_exclude_reason ?? ""),
          ],
        ];
        for (const [mark, ok] of checks) {
          if (!ok) wrong.push(`cafe ${id} (${cafe.name}): ${mark}`);
        }
      }
      cleanup();
    }
    expect(wrong).toEqual([]);
    expect(seen.size).toBe(dataset.cafes.length);
  });
});

describe("criterion 6: name links, columns and the count line", () => {
  // Amended by task 109, which adds a "Conflicts" column: the seven columns
  // of task 106 keep their order, and the new one may sit anywhere after the
  // name. (Its content is tested in `cafes-page-conflicts.test.tsx`.)
  it("has the seven columns, in the order the spec lists them, and the Conflicts column of task 109", async () => {
    await openPage(loadFixture());
    const headers = headerCells().map((cell) => cell.textContent ?? "");
    const positions = [
      COLUMNS.name,
      COLUMNS.borough,
      COLUMNS.address,
      COLUMNS.category,
      COLUMNS.workFriendly,
      COLUMNS.matchExclude,
      COLUMNS.mentions,
    ].map((column) => headers.findIndex((header) => column.test(header)));
    expect(positions[0]).toBe(0);
    expect(positions).not.toContain(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(new Set(positions).size).toBe(7);
    const conflicts = headers.findIndex((header) => /conflict/i.test(header));
    expect(conflicts).toBeGreaterThan(0);
    expect(positions).not.toContain(conflicts);
    expect(headers).toHaveLength(8);
  });

  it("each name cell is a link to /admin/cafes/<id> showing the cafe's name", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    expect(cafeRows()).toHaveLength(fixture.cafes.length);
    for (const cafe of fixture.cafes) {
      const nameCell = cellOf(rowFor(cafe.id), COLUMNS.name);
      // Task 201 puts a "Show on map" link (to /map) in this cell too, so
      // only the links to the detail page are counted here.
      const links = within(nameCell)
        .getAllByRole("link")
        .filter((link) =>
          link.getAttribute("href")?.startsWith("/admin/cafes/"),
        );
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute("href")).toBe(`/admin/cafes/${cafe.id}`);
      expect(links[0]?.textContent).toContain(cafe.name);
    }
  });

  it("links cafes that share a name to their own ids", async () => {
    const fixture = loadFixture();
    await openPage(fixture, { q: "787 coffee" });
    const twins = fixture.cafes.filter((cafe) => cafe.name === "787 COFFEE");
    expect(twins.length).toBeGreaterThan(1);
    expect([...shownIds()].sort((a, b) => a - b)).toEqual(
      twins.map((cafe) => cafe.id).sort((a, b) => a - b),
    );
  });

  it("shows borough, address and the number of matched live mentions in each row", async () => {
    const dataset = realDataset();
    const counts = mentionCounts(dataset);
    const pages = Math.ceil(dataset.cafes.length / 50);
    const seen = new Set<number>();
    for (let page = 1; page <= pages; page += 1) {
      await openPage(dataset, { page: String(page) });
      for (const id of shownIds()) {
        const cafe = dataset.cafes.find((candidate) => candidate.id === id);
        const row = rowFor(id);
        seen.add(id);
        expect(
          cellOf(row, COLUMNS.mentions).textContent?.trim(),
          `mentions of cafe ${id}`,
        ).toBe(String(counts.get(id) ?? 0));
        if (cafe?.borough != null) {
          expect(cellOf(row, COLUMNS.borough).textContent).toContain(
            cafe.borough,
          );
        }
        if (cafe?.address != null) {
          expect(
            cellOf(row, COLUMNS.address).textContent?.replace(/\s+/g, " "),
          ).toContain(cafe.address.replace(/\s+/g, " "));
        }
        // A missing borough or address is never printed as a raw value.
        expect(row.textContent, `cafe ${id}`).not.toMatch(
          /\bnull\b|undefined|\[object|\bNaN\b/,
        );
      }
      cleanup();
    }
    expect(seen.size).toBe(dataset.cafes.length);
  });

  it('shows "N of M cafes" with no filter: both are the dataset size', async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    expect(countLine()).toEqual({
      shown: fixture.cafes.length,
      all: fixture.cafes.length,
    });
  });

  it("N is the total of the filtered result and M stays the dataset size", async () => {
    const dataset = realDataset();
    const cases: SearchParams[] = [
      { borough: "Brooklyn" },
      { borough: "(none)" },
      { q: "parad" },
      { evidence: "with", category: "coffee" },
      { match_exclude: "generic_name" },
      { q: "no such cafe anywhere" },
    ];
    for (const params of cases) {
      await openPage(dataset, params);
      const result = filterCafes(dataset, parseCafeQuery(params));
      expect(countLine(), JSON.stringify(params)).toEqual({
        shown: result.total,
        all: dataset.cafes.length,
      });
      expect(shownIds(), JSON.stringify(params)).toEqual(idsOf(result.rows));
      cleanup();
    }
  });

  it("N is the whole filtered total, not the 50 rows on the page", async () => {
    const dataset = makeDataset({ cafeCount: 5000 });
    await openPage(dataset);
    expect(countLine()).toEqual({ shown: 5000, all: 5000 });
    expect(cafeRows()).toHaveLength(50);
    cleanup();

    await openPage(dataset, { borough: "Brooklyn", page: "2" });
    expect(countLine()).toEqual({ shown: 1000, all: 5000 });
    expect(cafeRows()).toHaveLength(50);
  });

  it("renders the rows in the order filterCafes returns them", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    expect(shownIds()).toEqual(expectedIds(fixture, {}));
    cleanup();
    await openPage(fixture, { sort: "name" });
    expect(shownIds()).toEqual(expectedIds(fixture, { sort: "name" }));
  });

  it("renders a cafe name as text, never as markup", async () => {
    const hostile = cafeRow({
      id: 41,
      name: '<img src=x onerror="alert(1)"> & <b>Cafe</b>',
      address: "<script>alert(2)</script>",
    });
    await openPage(markedDataset([hostile]));
    const row = rowFor(41);
    expect(row.querySelector("img, script, b")).toBeNull();
    expect(row.textContent).toContain(hostile.name);
  });

  it("shows no rows and a count of 0 when nothing matches, without failing", async () => {
    const fixture = loadFixture();
    await openPage(fixture, { q: "no such cafe anywhere" });
    expect(cafeRows()).toEqual([]);
    expect(countLine()).toEqual({ shown: 0, all: fixture.cafes.length });
    expect(searchBox().value).toBe("no such cafe anywhere");
  });

  it("has a page heading", async () => {
    await openPage(loadFixture());
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(0);
  });
});

describe("criterion 6 and 4: paging links", () => {
  const dataset = makeDataset({ cafeCount: 400 });

  it("page 1 of a filtered list links to page 2 and keeps the filter", async () => {
    await openPage(dataset, { borough: "Brooklyn", sort: "name" });
    expect(countLine()).toEqual({ shown: 80, all: 400 });
    expect(cafeRows()).toHaveLength(50);
    const next = listLinks().filter(
      (url) => parseCafeQuery(Object.fromEntries(url.searchParams)).page === 2,
    );
    expect(next.length).toBeGreaterThan(0);
    for (const url of next) {
      const params = Object.fromEntries(url.searchParams);
      expect(expectedIds(dataset, params)).toEqual(
        expectedIds(dataset, { borough: "Brooklyn", sort: "name", page: "2" }),
      );
    }
  });

  it("the last page links back and offers no page past the end", async () => {
    await openPage(dataset, { borough: "Brooklyn", page: "2" });
    expect(cafeRows()).toHaveLength(30);
    const pages = listLinks().map(
      (url) => parseCafeQuery(Object.fromEntries(url.searchParams)).page,
    );
    expect(pages.filter((page) => page > 2)).toEqual([]);
    // At least one link goes back to page 1 of the same filtered list.
    const back = listLinks().filter(
      (url) =>
        url.searchParams.get("borough") === "Brooklyn" &&
        parseCafeQuery(Object.fromEntries(url.searchParams)).page === 1,
    );
    expect(back.length).toBeGreaterThan(0);
  });

  it("no link on any page points outside 1..pageCount", async () => {
    for (const page of ["1", "4", "8"]) {
      await openPage(dataset, { page });
      const numbers = listLinks().map((url) => url.searchParams.get("page"));
      for (const number of numbers) {
        if (number === null) continue;
        expect(Number(number)).toBeGreaterThanOrEqual(1);
        expect(Number(number)).toBeLessThanOrEqual(8);
      }
      cleanup();
    }
  });

  it("a single page of results offers no second page", async () => {
    await openPage(loadFixture());
    const pages = listLinks().map(
      (url) => parseCafeQuery(Object.fromEntries(url.searchParams)).page,
    );
    expect(pages.filter((page) => page > 1)).toEqual([]);
  });

  it.each(["999", "abc", "0", "-3", "1.5"])(
    "?page=%s renders a valid page instead of failing",
    async (page) => {
      await openPage(dataset, { page });
      expect(cafeRows().length).toBeGreaterThan(0);
      expect(shownIds()).toEqual(expectedIds(dataset, { page }));
      expect(countLine()).toEqual({ shown: 400, all: 400 });
    },
  );
});

describe("criterion 7: filter controls and the URL", () => {
  const CHOICES: [ControlName, string][] = [
    ["borough", "Brooklyn"],
    ["borough", "Staten Island"],
    ["borough", "(none)"],
    ["category", "coffee"],
    ["category", "bubble_tea"],
    ["category", "(none)"],
    ["work_friendly", "yes"],
    ["work_friendly", "unset"],
    ["match_exclude", "generic_name"],
    ["match_exclude", "not_a_cafe"],
    ["match_exclude", "none"],
    ["evidence", "with"],
    ["evidence", "without"],
    ["sort", "name"],
  ];

  it.each(CHOICES)(
    "choosing %s = %s puts it in the URL, and that URL parses back to the same query",
    async (name, value) => {
      const dataset = realDataset();
      await openPage(dataset);
      const url = choose(name, value);
      expect(url.searchParams.get(name)).toBe(value);
      expect(parseCafeQuery(paramsOf(url))).toEqual(
        parseCafeQuery({ [name]: value }),
      );
    },
  );

  it.each(CHOICES)(
    "loading the URL for %s = %s directly renders the same filtered result and shows the choice",
    async (name, value) => {
      const dataset = realDataset();
      await openPage(dataset);
      const url = choose(name, value);
      cleanup();

      await openPage(dataset, paramsOf(url));
      const result = filterCafes(dataset, parseCafeQuery({ [name]: value }));
      expect(shownIds()).toEqual(idsOf(result.rows));
      expect(countLine()).toEqual({
        shown: result.total,
        all: dataset.cafes.length,
      });
      expect(selectFor(name).value).toBe(value);
    },
  );

  it("offers every borough and category in the data, plus (none)", async () => {
    const dataset = realDataset();
    await openPage(dataset);
    const boroughs = new Set(
      dataset.cafes.map((cafe) => cafe.borough ?? "(none)"),
    );
    const categories = new Set(
      dataset.cafes.map((cafe) => cafe.category ?? "(none)"),
    );
    expect(optionValues("borough")).toEqual(
      expect.arrayContaining([...boroughs]),
    );
    expect(optionValues("category")).toEqual(
      expect.arrayContaining([...categories]),
    );
    expect(optionValues("work_friendly")).toEqual(
      expect.arrayContaining(["yes", "unset"]),
    );
    expect(optionValues("match_exclude")).toEqual(
      expect.arrayContaining(["generic_name", "not_a_cafe", "none"]),
    );
    expect(optionValues("evidence")).toEqual(
      expect.arrayContaining(["with", "without"]),
    );
    expect(optionValues("sort")).toEqual(
      expect.arrayContaining(["name", "mentions"]),
    );
    for (const name of Object.keys(CONTROLS) as ControlName[]) {
      const values = optionValues(name);
      expect(new Set(values).size, `${name} options repeat`).toBe(
        values.length,
      );
    }
  });

  it("with no query string nothing is filtered and the sort shows mentions", async () => {
    await openPage(realDataset());
    expect(selectFor("sort").value).toBe("mentions");
    expect(searchBox().value).toBe("");
    for (const name of [
      "borough",
      "category",
      "work_friendly",
      "match_exclude",
      "evidence",
    ] as const) {
      expect(isCleared(name), name).toBe(true);
    }
  });

  it("changing one filter keeps the others (they combine with AND)", async () => {
    const dataset = realDataset();
    const start = { category: "coffee", q: "coffee", sort: "name" };
    await openPage(dataset, start);
    const url = choose("borough", "Manhattan");
    const params = paramsOf(url);
    expect(parseCafeQuery(params)).toEqual(
      parseCafeQuery({ ...start, borough: "Manhattan" }),
    );
    cleanup();

    await openPage(dataset, params);
    const expected = expectedIds(dataset, { ...start, borough: "Manhattan" });
    expect(expected.length).toBeGreaterThan(1);
    expect(shownIds()).toEqual(expected);
    expect(selectFor("category").value).toBe("coffee");
    expect(selectFor("borough").value).toBe("Manhattan");
    expect(selectFor("sort").value).toBe("name");
    expect(searchBox().value).toBe("coffee");
  });

  it("clearing a filter takes it out of the URL", async () => {
    const dataset = realDataset();
    await openPage(dataset, { borough: "Brooklyn", evidence: "with" });
    const url = clear("borough");
    expect(parseCafeQuery(paramsOf(url))).toEqual(
      parseCafeQuery({ evidence: "with" }),
    );
    expect(url.searchParams.get("borough") ?? "").toBe("");
  });

  it("changing a filter goes back to page 1", async () => {
    const dataset = makeDataset({ cafeCount: 5000 });
    await openPage(dataset, { page: "7" });
    const url = choose("borough", "Brooklyn");
    expect(parseCafeQuery(paramsOf(url)).page).toBe(1);
  });

  it("typing in the search box puts q in the URL, and that URL renders the matches", async () => {
    const dataset = realDataset();
    await openPage(dataset, { category: "(none)" });
    const url = search("parad");
    expect(url.searchParams.get("q")).toBe("parad");
    expect(parseCafeQuery(paramsOf(url))).toEqual(
      parseCafeQuery({ q: "parad", category: "(none)" }),
    );
    cleanup();

    await openPage(dataset, paramsOf(url));
    expect([...shownIds()].sort((a, b) => a - b)).toEqual([2597, 3397, 3625]);
    expect(searchBox().value).toBe("parad");
  });

  it("a search with accents, an ampersand and spaces survives the trip through the URL", async () => {
    const dataset = realDataset();
    await openPage(dataset);
    const url = search("barnes & noble café");
    expect(url.searchParams.get("q")).toBe("barnes & noble café");
    expect(url.searchParams.has(" noble café")).toBe(false);
  });

  it("the same URL always renders the same rows", async () => {
    const dataset = realDataset();
    const params = { borough: "Manhattan", evidence: "with", sort: "name" };
    await openPage(dataset, params);
    const first = shownIds();
    cleanup();
    await openPage(dataset, params);
    expect(shownIds()).toEqual(first);
    expect(first).toEqual(expectedIds(dataset, params));
    expect(first.length).toBeGreaterThan(1);
  });
});

describe("criterion 8: unknown parameters and values on the page", () => {
  it("ignores an unknown parameter and unknown filter values", async () => {
    const fixture = loadFixture();
    await openPage(fixture, {
      foo: "bar",
      work_friendly: "maybe",
      match_exclude: "bogus",
      evidence: "sometimes",
      sort: "sideways",
    });
    expect(countLine()).toEqual({
      shown: fixture.cafes.length,
      all: fixture.cafes.length,
    });
    expect(shownIds()).toEqual(expectedIds(fixture, {}));
    expect(selectFor("sort").value).toBe("mentions");
    expect(isCleared("work_friendly")).toBe(true);
  });

  it.each<SearchParams>([
    { borough: "Atlantis" },
    { category: "__proto__" },
    { borough: ["Brooklyn", "Queens"], page: ["1", "2"] },
    { q: ["a", "b"], sort: ["name", "mentions"] },
    { q: "<script>alert(1)</script>" },
    { q: "x".repeat(5000) },
    { page: "abc", evidence: "", borough: "" },
  ])("renders %j without failing", async (params) => {
    const fixture = loadFixture();
    await openPage(fixture, params);
    expect(countLine().all).toBe(fixture.cafes.length);
    expect(document.querySelector("script")).toBeNull();
    expect(bodyText()).not.toMatch(/undefined|\[object/);
  });

  it("keeps the known filters beside an unknown one", async () => {
    const fixture = loadFixture();
    await openPage(fixture, { borough: "Brooklyn", work_friendly: "maybe" });
    expect(shownIds()).toEqual(expectedIds(fixture, { borough: "Brooklyn" }));
    expect(selectFor("borough").value).toBe("Brooklyn");
  });
});
