// @vitest-environment jsdom
//
// Task 110, the two findings of the UX check, as far as jsdom can show them:
//
// 1. Changing a filter or the grouping must not move the page or drop focus:
//    the router is told not to scroll, and a checkbox stays the same element
//    when the page comes back with it ticked.
// 2. Choosing a bar must bring its rows into view: bar links land on the
//    `#rows` anchor, and a line beside the chart title names the chosen bar
//    and links to the rows.
//
// The measured scroll positions are checked in a real browser, not here.
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { breakdown, parseBreakdownQuery } from "@/lib/breakdown/engine";
import type { Dataset } from "@/lib/data/types";
import type { SearchParams } from "./helpers/breakdown";
import {
  barName,
  bars,
  exploreHarness,
  filterBox,
  isChecked,
  norm,
  rowsHeadings,
} from "./helpers/explore";
import { loadFixture } from "./helpers/rows";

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
    usePathname: () => "/explore",
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

/** Recharts measures its container with this; jsdom does not have it. */
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  state.push.mockClear();
  state.replace.mockClear();
  state.search = "";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { open, toggleFilter, chooseGroupBy } = exploreHarness(state);

const MENTIONS_BY_ATTRIBUTE = { rowSet: "mentions", groupBy: "attribute" };

/** The page for `params`, as an element, without rendering it. */
async function pageElement(
  dataset: Dataset,
  params: SearchParams,
): Promise<ReactElement> {
  state.dataset = dataset;
  const page = (await import("@/app/explore/page")).default;
  return page({ searchParams: Promise.resolve(params) });
}

/** The options the router was last given, beside the address. */
function lastPushOptions(): unknown {
  return state.push.mock.calls.at(-1)?.[1];
}

/** Links to the rows anchor alone that are not bars. */
function rowsJumpLinks(): HTMLElement[] {
  return screen
    .queryAllByRole("link")
    .filter(
      (link) =>
        link.dataset.testid !== "bucket-bar" &&
        (link.getAttribute("href") ?? "").endsWith("#rows") &&
        / rows? below$/.test(norm(link.textContent)),
    );
}

describe("UX check 1: a filter or grouping change keeps the scroll position and the focus", () => {
  it("ticking a filter tells the router not to scroll", async () => {
    await open(loadFixture(), { ...MENTIONS_BY_ATTRIBUTE, bar: "wifi" });
    const url = toggleFilter("source", "blog");
    expect(url.searchParams.getAll("source")).toEqual(["blog"]);
    expect(url.hash).toBe("");
    expect(lastPushOptions()).toEqual({ scroll: false });
  });

  it("unticking a filter tells the router not to scroll", async () => {
    await open(loadFixture(), { ...MENTIONS_BY_ATTRIBUTE, source: "blog" });
    const url = toggleFilter("source", "blog");
    expect(url.searchParams.getAll("source")).toEqual([]);
    expect(lastPushOptions()).toEqual({ scroll: false });
  });

  it("changing the grouping tells the router not to scroll", async () => {
    await open(loadFixture(), MENTIONS_BY_ATTRIBUTE);
    const url = chooseGroupBy("sentiment");
    expect(url.searchParams.get("groupBy")).toBe("sentiment");
    expect(lastPushOptions()).toEqual({ scroll: false });
  });

  it("a focused checkbox is the same element, still focused, when the page returns with it ticked", async () => {
    const fixture = loadFixture();
    const view = render(await pageElement(fixture, MENTIONS_BY_ATTRIBUTE));
    const before = filterBox("source", "blog");
    before.focus();
    expect(isChecked(before)).toBe(false);

    view.rerender(
      await pageElement(fixture, { ...MENTIONS_BY_ATTRIBUTE, source: "blog" }),
    );
    const ticked = filterBox("source", "blog");
    expect(ticked).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(isChecked(ticked)).toBe(true);

    view.rerender(await pageElement(fixture, MENTIONS_BY_ATTRIBUTE));
    const unticked = filterBox("source", "blog");
    expect(unticked).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(isChecked(unticked)).toBe(false);
  });
});

describe("UX check 2: choosing a bar brings its rows into view", () => {
  it("every bar link lands on the rows anchor and keeps its name", async () => {
    const fixture = loadFixture();
    const cases: SearchParams[] = [
      {},
      MENTIONS_BY_ATTRIBUTE,
      { ...MENTIONS_BY_ATTRIBUTE, source: "blog", bar: "wifi" },
    ];
    for (const params of cases) {
      await open(fixture, params);
      const { buckets } = breakdown(fixture, parseBreakdownQuery(params));
      expect(bars()).toHaveLength(buckets.length);
      for (const bar of bars()) {
        const href = bar.getAttribute("href") ?? "";
        expect(href, barName(bar)).toMatch(/^\/explore\?[^#]*#rows$/);
        const value = new URL(href, "http://viewer.test").searchParams.get(
          "bar",
        );
        const bucket = buckets.find((item) => item.value === value);
        expect(bar.getAttribute("aria-label")).toBe(
          `${bucket?.value}: ${bucket?.count}`,
        );
      }
    }
  });

  it("a line by the chart title names the chosen bar and links to the rows, without being a heading", async () => {
    const fixture = loadFixture();
    const params = { ...MENTIONS_BY_ATTRIBUTE, bar: "wifi" };
    const wifi = breakdown(fixture, parseBreakdownQuery(params)).buckets.find(
      (bucket) => bucket.value === "wifi",
    );
    expect(wifi).toBeDefined();
    await open(fixture, params);

    const links = rowsJumpLinks();
    expect(links).toHaveLength(1);
    const link = links[0] as HTMLElement;
    expect(norm(link.textContent)).toBe(`wifi: ${wifi?.count} rows below`);
    // A plain in-page link: it scrolls even when the address already ends
    // in the anchor, which a router link to the same address does not.
    expect(link.getAttribute("href")).toBe("#rows");
    expect(link.closest("h1, h2, h3, h4, h5, h6, [role=heading]")).toBeNull();
    // The anchor is the rows heading itself, which can take the focus.
    expect(document.getElementById("rows")).toBe(rowsHeadings()[0]);
    expect(rowsHeadings()[0]?.tabIndex).toBe(-1);

    // The rows heading stays the only heading that reads "<value>: N rows".
    expect(rowsHeadings()).toHaveLength(1);
    const chartTitle = screen.getByRole("heading", {
      name: "Mentions by attribute",
    });
    const rowsTitle = rowsHeadings()[0] as HTMLElement;
    expect(
      chartTitle.compareDocumentPosition(link) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      link.compareDocumentPosition(rowsTitle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it("the focus follows a newly chosen bar to the rows heading, and only then", async () => {
    const fixture = loadFixture();
    const view = render(await pageElement(fixture, MENTIONS_BY_ATTRIBUTE));
    const bar = bars().find((item) => barName(item).startsWith("wifi: "));
    expect(bar).toBeDefined();
    bar?.focus();
    expect(document.activeElement).toBe(bar);

    // The rows of the chosen bar arrive: the focus goes to their heading.
    view.rerender(
      await pageElement(fixture, { ...MENTIONS_BY_ATTRIBUTE, bar: "wifi" }),
    );
    expect(rowsHeadings()).toHaveLength(1);
    expect(document.activeElement).toBe(rowsHeadings()[0]);

    // A filter change with the bar kept leaves the focus on the checkbox.
    const box = filterBox("source", "blog");
    box.focus();
    view.rerender(
      await pageElement(fixture, {
        ...MENTIONS_BY_ATTRIBUTE,
        bar: "wifi",
        source: "blog",
      }),
    );
    expect(document.activeElement).toBe(box);
  });

  it("opening an address with a bar does not move the focus", async () => {
    await open(loadFixture(), { ...MENTIONS_BY_ATTRIBUTE, bar: "wifi" });
    expect(rowsHeadings()).toHaveLength(1);
    expect(document.activeElement).toBe(document.body);
  });

  it("there is no such line when no bar is chosen, or the bar is not in the chart", async () => {
    const fixture = loadFixture();
    await open(fixture, MENTIONS_BY_ATTRIBUTE);
    expect(rowsJumpLinks()).toEqual([]);
    await open(fixture, { ...MENTIONS_BY_ATTRIBUTE, bar: "no such bar" });
    expect(rowsJumpLinks()).toEqual([]);
  });
});
