// @vitest-environment jsdom
//
// Task 332: "Show more" on the home search, criteria 2 to 8 as far as jsdom can
// show them. `searchCafes` itself is in src/lib/search/search.test.ts, the
// served page in smoke.test.ts, the documents in home-docs.test.ts. Scroll
// positions and the browser's Back button (criteria 5 and 6) need a real
// browser.
//
// A navigation is played as Next does it: a press is written down
// (helpers/home-navigation.tsx), then the page for the new address is rendered
// into the same document, so what did not change stays.
//
// Assumed: "Show more" is a `Link` of next/link.
// Left open: the wording of the live region (only that it holds the number),
// how the pending state looks, and what stands beside a list that is complete.
//
// Amended by task 334: "/" lists the good places to start, with no Show more.
//
// Real data: the committed fixture, rows copied from the live tables; no cafe
// is named here. Writes: none (the page only reads).
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import {
  asOwnerDataset,
  chipLinks,
  EXAMPLE,
  homeElement,
  homeParams,
  openHome,
  resultIds,
  resultItems,
  resultsHeading,
  showMoreLink,
  STARTER_IDS,
  textOf,
} from "./helpers/home-page";
import { arrivedAt, resetNavigation, visits } from "./helpers/home-navigation";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { dataset, searchCafe } from "./helpers/search-cafes";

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

const fixture: Dataset = deepFreeze(loadFixture());

/** Serves `count` cafes that all match any wish. */
function serveMany(count: number): void {
  const cafes = Array.from({ length: count }, (_, i) =>
    searchCafe({ id: i + 1, name: "SAME NAME" }),
  );
  state.data = deepFreeze(asOwnerDataset(dataset(cafes)));
}

/** Each call of `focus()`, with its options. */
let focused: Array<{ element: Element; options?: FocusOptions }> = [];
const scrolled = vi.fn();

beforeEach(() => {
  state.data = fixture;
  resetNavigation();
  focused = [];
  scrolled.mockClear();
  const focus = HTMLElement.prototype.focus;
  vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    focused.push({ element: this, options });
    focus.call(this, options);
  });
  // jsdom has no scrolling.
  vi.stubGlobal("scrollTo", scrolled);
  vi.stubGlobal("scrollBy", scrolled);
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: scrolled,
  });
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

// ----------------------------------------------------------------- helpers

/** An open home page that can go on to another address. */
async function visitHome(href: string) {
  const at = (to: string) =>
    homeElement(
      Object.fromEntries(new URL(to, "http://home.test").searchParams),
    );
  resetNavigation(href);
  const view = render(await at(href));
  const root = view.container;

  /** The page at `to` comes in. */
  async function arrive(to: string): Promise<void> {
    const element = await at(to);
    await act(async () => {
      arrivedAt(to);
      view.rerender(element);
    });
  }

  /** Presses a link that has the focus, as Enter does. */
  function press(link: HTMLElement | null): string {
    if (link === null) throw new Error("No such link on the page");
    const before = visits.length;
    act(() => link.focus());
    fireEvent.click(link);
    expect(visits.slice(before), "one navigation").toHaveLength(1);
    focused = [];
    return visits.at(-1)!.href;
  }

  return {
    root,
    arrive,
    press,
    showMore: async () => arrive(press(showMoreLink(root))),
  };
}

/** Time for a late effect, for tests that nothing happens. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

const cafeLinks = (root: HTMLElement): HTMLElement[] =>
  resultItems(root).map(({ element }) =>
    element.querySelector<HTMLElement>('a[href^="/cafes/"]')!,
  );

/** The one polite live region of the page. */
function liveRegion(root: HTMLElement): HTMLElement {
  const regions = [
    ...root.querySelectorAll<HTMLElement>(
      '[aria-live]:not([aria-live="off"]), [role="status"], [role="log"], output',
    ),
  ];
  expect(regions, "one live region").toHaveLength(1);
  const [region] = regions;
  expect(region!.getAttribute("aria-live") ?? "polite").toBe("polite");
  return region!;
}

const h2 = (root: HTMLElement): HTMLElement =>
  within(root).getByRole("heading", { level: 2 });

const says = (count: number) => new RegExp(`(?<![\\d,])${count}(?![\\d,])`);

const NARROW = /Showing the first/;

// ------------------------------------------------------------------- tests

describe("criterion 2: the link and the count under the list", () => {
  it.each([
    ["page 1", "/?q=wifi", 20, "2"],
    ["page 2", "/?q=wifi&page=2", 40, "3"],
    ["page=0", "/?q=wifi&page=0", 20, "2"],
    ["page=abc", "/?q=wifi&page=abc", 20, "2"],
    ["page=-1", "/?q=wifi&page=-1", 20, "2"],
  ])("%s", async (_label, href, count, next) => {
    const { root } = await visitHome(href);
    expect(resultIds(root)).toHaveLength(count);
    expect(textOf(root)).toMatch(new RegExp(`Showing ${count} of 43(?!\\d)`));
    const more = showMoreLink(root);
    expect(more).not.toBeNull();
    expect(homeParams(more!)).toEqual({ q: "wifi", page: next });
    const under =
      root.querySelector("ol")!.compareDocumentPosition(more!) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    expect(under, "under the list").toBeTruthy();
    expect(textOf(root)).not.toMatch(NARROW);
  });

  it.each(["3", "4", "10", "999"])("page=%s lists all 43", async (page) => {
    const root = await openHome({ q: "wifi", page });
    expect(resultIds(root)).toHaveLength(43);
    expect(showMoreLink(root)).toBeNull();
    expect(textOf(root)).not.toMatch(NARROW);
  });

  it("with no search there is neither", async () => {
    for (const href of ["/", "/?page=2"]) {
      const { root } = await visitHome(href);
      expect(resultIds(root)).toEqual(STARTER_IDS);
      expect(showMoreLink(root)).toBeNull();
      expect(textOf(root)).not.toMatch(/\bShowing\b/);
      cleanup();
    }
  });

  it("a press replaces the address and does not scroll", async () => {
    const { root, press } = await visitHome("/?q=wifi");
    press(showMoreLink(root));
    expect(visits).toMatchObject([
      { href: "/?q=wifi&page=2", history: "replace", scroll: false },
    ]);
  });
});

describe("criterion 3: at most 200", () => {
  it.each(["10", "11", "999", "9007199254740991"])(
    "of 250, page=%s lists 200 and says how to narrow the list",
    async (page) => {
      serveMany(250);
      const root = await openHome({ q: "wifi", page });
      expect(new Set(resultIds(root)).size).toBe(200);
      expect(resultItems(root)).toHaveLength(200);
      expect(textOf(root)).toContain(
        "Showing the first 200 of 250. Add a place or a need to narrow the list.",
      );
      expect(showMoreLink(root)).toBeNull();
      expect(resultsHeading(root)).toBe("250 cafes");
    },
  );

  it.each([
    [200, 9, 180, true, false],
    [200, 10, 200, false, false],
    [201, 9, 180, true, false],
    [201, 10, 200, false, true],
  ])(
    "of %i, page=%i lists %i (link: %s, narrowing line: %s)",
    async (total, page, count, link, narrow) => {
      serveMany(total);
      const root = await openHome({ q: "wifi", page: String(page) });
      expect(resultItems(root)).toHaveLength(count);
      expect(showMoreLink(root) !== null).toBe(link);
      expect(NARROW.test(textOf(root))).toBe(narrow);
    },
  );
});

describe("criterion 4: no pages any more", () => {
  it.each(["", "wifi", EXAMPLE, "Astoria"])("for %j", async (q) => {
    for (const page of ["1", "2", "3"]) {
      const text = textOf(await openHome({ q, page }));
      expect(text).not.toMatch(/\bPrevious\b|\bNext\b|\bPage \d+ of\b/i);
    }
  });
});

describe("criterion 5: after Show more", () => {
  // Cards and rows, with and without a wish, one place and two.
  it.each(["wifi", "near me", "quiet", "Brooklyn or Manhattan"])(
    "for %j each press focuses the first new cafe and says the count",
    async (q) => {
      const href = `/?q=${encodeURIComponent(q)}`;
      const { root, showMore } = await visitHome(href);
      const region = liveRegion(root);
      let presses = 0;
      while (showMoreLink(root) !== null) {
        if (presses > 10) throw new Error("Show more never ends");
        const before = resultItems(root).map(({ element }) => element);
        await showMore();
        presses += 1;

        const links = cafeLinks(root);
        expect(links.length).toBeGreaterThan(before.length);
        const first = links[before.length]!;
        await waitFor(() => expect(document.activeElement).toBe(first));
        // Without moving the page.
        const calls = focused.filter(({ element }) => element === first);
        expect(calls.at(-1)?.options?.preventScroll).toBe(true);
        expect(scrolled).not.toHaveBeenCalled();
        // The cafes that were there are not drawn anew.
        const after = resultItems(root).map(({ element }) => element);
        expect(
          before.every((element, i) => element === after[i]),
          "the same elements",
        ).toBe(true);

        await waitFor(() => expect(textOf(region)).toMatch(says(links.length)));
        expect(liveRegion(root), "it was there before").toBe(region);
        expect(textOf(region).length, "a count, not the list").toBeLessThan(
          120,
        );
      }
      expect(presses).toBeGreaterThan(0);
    },
  );

  it("at the limit of 200 too, where the link goes away", async () => {
    serveMany(250);
    const { root, showMore } = await visitHome("/?q=wifi&page=9");
    await showMore();
    expect(showMoreLink(root)).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(cafeLinks(root)[180]),
    );
    await waitFor(() => expect(textOf(liveRegion(root))).toMatch(says(200)));
  });

  it("nothing moves until the new cafes are there", async () => {
    const { root, press } = await visitHome("/?q=wifi");
    const link = showMoreLink(root)!;
    press(link);
    await settle();
    expect(resultItems(root)).toHaveLength(20);
    expect(focused).toEqual([]);
    expect(document.activeElement).toBe(link);
  });

  it("the control shows that it is loading, and stops", async (context) => {
    const { root, press, arrive } = await visitHome("/?q=wifi");
    const link = showMoreLink(root)!;
    const control = link.parentElement!;
    // The live region may stand here; its text is not the pending state.
    const look = () => control.outerHTML;
    const before = look();
    const href = press(link);
    context.skip(
      visits[0]?.via === "router",
      "the pending state of a router press is for the browser check",
    );
    await waitFor(() => expect(look()).not.toBe(before));
    await arrive(href);
    const { root: fresh } = await visitHome(href);
    await waitFor(() =>
      expect(showMoreLink(root)!.outerHTML).toBe(
        showMoreLink(fresh)!.outerHTML,
      ),
    );
  });
});

describe("criterion 7: after a filter changes", () => {
  it.each([
    // The list grows from 6 to 20: no cafe of it was "added".
    [EXAMPLE, "Remove Williamsburg", 43],
    [EXAMPLE, "Remove Quiet", 6],
    // To no search: the good places to start.
    ["wifi", "Remove Wi-Fi", STARTER_IDS.length],
    // From a place with no cafe at all.
    ["wifi Astoria", "Remove Astoria", 43],
  ])("%s: %s", async (q, name, total) => {
    const { root, press, arrive } = await visitHome(
      `/?q=${encodeURIComponent(q)}`,
    );
    const region = liveRegion(root);
    await arrive(press(within(root).getByRole("link", { name })));
    await waitFor(() => expect(document.activeElement).toBe(h2(root)));
    expect(h2(root).tabIndex).toBe(-1);
    await waitFor(() => expect(textOf(region)).toMatch(says(total)));
    expect(liveRegion(root), "it was there before").toBe(region);
  });

  it("from a longer list, back to 20", async () => {
    const { root, press, arrive } = await visitHome("/?q=quiet+wifi&page=2");
    await arrive(press(chipLinks(root)[0]!));
    expect(resultItems(root)).toHaveLength(20);
    await waitFor(() => expect(document.activeElement).toBe(h2(root)));
  });

  it("a filter that was added, down to 12 and to no cafe", async () => {
    const { root, arrive } = await visitHome("/?q=wifi");
    const region = liveRegion(root);
    await arrive("/?q=wifi+Brooklyn");
    await waitFor(() => expect(document.activeElement).toBe(h2(root)));
    await waitFor(() => expect(textOf(region)).toMatch(says(12)));

    act(() => (document.activeElement as HTMLElement).blur());
    await arrive("/?q=wifi+Astoria");
    await waitFor(() => expect(document.activeElement).toBe(h2(root)));
    await waitFor(() =>
      expect(textOf(region)).toMatch(/(?<!\d)0(?!\d)|\bno cafes?\b/i),
    );
  });

  it("focus that is still on something stays there", async () => {
    const { root, arrive } = await visitHome("/?q=wifi");
    const button = within(root).getByRole("button", { name: "Search" });
    act(() => button.focus());
    focused = [];
    await arrive("/?q=wifi+Brooklyn");
    await settle();
    expect(document.activeElement).toBe(button);
    expect(focused).toEqual([]);
  });

  it("a filter removed while Show more loads goes to the heading", async () => {
    const { root, press, arrive } = await visitHome(
      "/?q=wifi+Brooklyn+or+Manhattan",
    );
    press(showMoreLink(root));
    const chip = within(root).getByRole("link", { name: "Remove Brooklyn" });
    await arrive(press(chip));
    await waitFor(() => expect(document.activeElement).toBe(h2(root)));
  });

  it("Show more still works after a filter was removed", async () => {
    const { root, press, arrive, showMore } = await visitHome(
      `/?q=${encodeURIComponent(EXAMPLE)}`,
    );
    await arrive(
      press(within(root).getByRole("link", { name: "Remove Williamsburg" })),
    );
    await waitFor(() => expect(document.activeElement).toBe(h2(root)));
    await showMore();
    await waitFor(() =>
      expect(document.activeElement).toBe(cafeLinks(root)[20]),
    );
  });
});

describe("criterion 7: first load", () => {
  it.each(["/", "/?q=wifi", "/?q=wifi&page=2", "/?q=wifi&page=999"])(
    "%s does not move the focus",
    async (href) => {
      const { root } = await visitHome(href);
      await settle();
      expect(document.activeElement).toBe(document.body);
      expect(focused).toEqual([]);
      expect(scrolled).not.toHaveBeenCalled();
      expect(h2(root).getAttribute("tabindex")).toBe("-1");
      liveRegion(root);
    },
  );
});
