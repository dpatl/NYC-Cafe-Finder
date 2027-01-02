// @vitest-environment jsdom
//
// Task 533: the keyboard's focus ring of "Directions" and "Website" in the cafe
// sheet is whole. The part of the sheet that scrolls cuts off what is drawn
// outside it, and without a summary (most cafes) the buttons are the first thing
// in it. Cafe 739, which the criterion names, has had a summary above its
// buttons since task 463; 2210 has none.
//
// jsdom lays nothing out, so the room is added up from the paddings the app's
// own stylesheet gives. That the ring is drawn whole needs a real browser.
// Criterion 2 is the tests of task 461, unchanged; here only that the room is
// not new space. Writes: none (the page only reads).
import { cleanup } from "@testing-library/react";
// Loads the fake link once, before the page is loaded.
import "next/link";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDataset } from "@/lib/data/testing";
import type { Dataset } from "@/lib/data/types";
import { ODD_LIVE_CAFES } from "./helpers/cafe-page";
import {
  cafeSheetOn,
  headOf,
  linkNamed,
  listOn,
  oneCafe,
  SHEET_LIVE_CAFES,
} from "./helpers/cafe-sheet";
import {
  boxShadowLayers,
  compileCss,
  inTheme,
  THEMES,
  type Theme,
} from "./helpers/design-css";
import { resetNavigation } from "./helpers/home-navigation";
import { rowLinks } from "./helpers/home-page";
import { installScreen, reachOf } from "./helpers/home-screen";
import { photoRow } from "./helpers/hours-photo";
import { openApp } from "./helpers/map-app";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  DESKTOP,
  documentCss,
  installDevice,
  PHONE,
  removeDevice,
  styleOf,
  type Device,
} from "./helpers/sheet";
import { lengthPx } from "./helpers/sheet-layout";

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

const fixture: Dataset = deepFreeze(loadFixture());
const WIDTHS: readonly Device[] = [PHONE, DESKTOP];
const LOOKS = WIDTHS.flatMap((device) =>
  THEMES.map((theme) => [device.width, theme, device] as const),
);
/** From the name and area to the buttons, as task 461 drew it. */
const UNDER_HEADER = 12;

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  state.data = fixture;
  resetNavigation();
});

afterEach(() => {
  cleanup();
  removeDevice();
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openCafe(id: number): Promise<HTMLElement> {
  return cafeSheetOn((await openApp(`/cafes/${id}`)).root);
}

const buttonOf = (sheet: HTMLElement, name: "Directions" | "Website") =>
  linkNamed(sheet, new RegExp(`^${name}$`))[0] ?? null;

// Reading the styles ---------------------------------------------------------

const READ = /^(?:--|padding|margin|overflow)/;

/** The page's stylesheet, cut down to what is read here, which is quicker. */
async function spacingCss(theme: Theme): Promise<string> {
  const root = postcss.parse(inTheme(await documentCss(), theme));
  root.walkDecls((declaration) => {
    if (!READ.test(declaration.prop)) declaration.remove();
  });
  return root.toString();
}

/** A padding or margin on the top or bottom, in px; a margin can be negative. */
function space(
  css: string,
  element: Element,
  kind: "padding" | "margin",
  side: "top" | "bottom",
): number {
  const own = styleOf(css, element, `${kind}-${side}`);
  if (own !== "") return lengthPx(own);
  for (const prop of [`${kind}-block`, kind]) {
    const both = styleOf(css, element, prop);
    if (both === "") continue;
    if (!/^(?:\S+|calc\(.*\))$/.test(both)) {
      throw new Error(`Cannot read ${prop}: ${both}`);
    }
    return lengthPx(both);
  }
  return 0;
}

/** The part of the sheet that scrolls, and so cuts off what is outside it. */
function scrollerOf(css: string, sheet: Element, inner: Element): Element {
  for (let each = inner.parentElement; each; each = each.parentElement) {
    if (each === sheet) break;
    const flow = ["overflow-y", "overflow"].map((prop) =>
      styleOf(css, each, prop),
    );
    if (flow.some((value) => /auto|scroll|hidden|clip/.test(value))) {
      return each;
    }
  }
  throw new Error("Nothing in the sheet scrolls around the button");
}

/**
 * Pixels from the edge that cuts to the top of the button; Infinity when
 * something else (a summary) is above the button.
 */
function roomAbove(css: string, scroller: Element, button: Element): number {
  let room = space(css, button, "margin", "top");
  for (let each = button; each !== scroller; each = each.parentElement!) {
    // Directions is beside Website, not above it.
    const before = each.previousElementSibling;
    if (before !== null && before.tagName !== "A") return Infinity;
    const around = each.parentElement!;
    room += space(css, around, "padding", "top");
    if (around !== scroller) room += space(css, around, "margin", "top");
  }
  return room;
}

/** Pixels under the last thing in the header. */
function roomUnderHeader(css: string, sheet: HTMLElement): number {
  let room = 0;
  for (
    let each: Element | null = headOf(sheet);
    each !== null;
    each = each.lastElementChild
  ) {
    room += space(css, each, "padding", "bottom");
    room += space(css, each, "margin", "bottom");
  }
  return room;
}

/** How far the ring of keyboard focus is drawn outside a button, in px. */
async function ringReach(button: Element, theme: Theme): Promise<number> {
  const names = [...button.classList]
    .filter((name) => /^focus(?:-visible)?:/.test(name))
    .map((name) => name.replace(/^focus(?:-visible)?:/, ""));
  const css = await compileCss(readWeb("src/app/globals.css"), names);
  const rings = boxShadowLayers(css, names, theme).flatMap((layer) => {
    const sizes = layer.match(
      /(?<![\w.#-])(?:calc\([^)]*\)|-?[\d.]+(?:px|rem)?)(?![\w.%)])/g,
    );
    const spread = sizes?.[3];
    if (spread === undefined) return [];
    const px = lengthPx(spread);
    if (px <= 0) return [];
    return [/\binset\b/.test(layer) ? 0 : px];
  });
  if (rings.length === 0) throw new Error("The button has no focus ring");
  return Math.max(...rings);
}

/** What is wrong with the rings of this sheet's buttons at the top. */
async function cutRings(sheet: HTMLElement, theme: Theme): Promise<string[]> {
  const css = await spacingCss(theme);
  const problems: string[] = [];
  for (const name of ["Directions", "Website"] as const) {
    const button = buttonOf(sheet, name);
    if (button === null) continue;
    const room = roomAbove(css, scrollerOf(css, sheet, button), button);
    const reach = await ringReach(button, theme);
    if (room < reach) {
      problems.push(`${button.textContent}: ${room}px for a ${reach}px ring`);
    }
  }
  return problems;
}

/** From the last line of the header to the first thing under it, in px. */
function gapUnderHeader(css: string, sheet: HTMLElement, first: Element) {
  const scroller = scrollerOf(css, sheet, first);
  return (
    roomUnderHeader(css, sheet) +
    space(css, scroller, "margin", "top") +
    roomAbove(css, scroller, first)
  );
}

// The tests ------------------------------------------------------------------

describe("criterion 1: the whole focus ring is visible", () => {
  describe.each(LOOKS)("at %i in %s", (_width, theme, device) => {
    beforeEach(() => installDevice(device));

    it.each([
      [739, "a summary above the buttons"],
      [2210, "the buttons first"],
    ])("cafe %i, %s: Directions and Website", async (id) => {
      const sheet = await openCafe(id);
      expect(buttonOf(sheet, "Directions")).not.toBeNull();
      expect(buttonOf(sheet, "Website")).not.toBeNull();
      expect(await cutRings(sheet, theme)).toEqual([]);
    });
  });

  describe.each(WIDTHS.map((device) => [device.width, device] as const))(
    "at %i",
    (_width, device) => {
      beforeEach(() => installDevice(device));

      it("Directions alone, without a website", async () => {
        state.data = deepFreeze(oneCafe([], { website: null }));
        const sheet = await openCafe(1);
        expect(buttonOf(sheet, "Directions")).not.toBeNull();
        expect(buttonOf(sheet, "Website")).toBeNull();
        expect(await cutRings(sheet, "light")).toEqual([]);
      });

      it("under a photo, without a summary", async () => {
        state.data = deepFreeze(
          oneCafe([], { website: "example.test" }, [photoRow()]),
        );
        const sheet = await openCafe(1);
        expect(sheet.querySelector('[data-slot="sheet-cover"]')).not.toBeNull();
        expect(buttonOf(sheet, "Website")).not.toBeNull();
        expect(await cutRings(sheet, "light")).toEqual([]);
      });

      it.each([
        ["every eligible cafe of the fixture", fixture],
        [
          "the odd live cafes",
          makeDataset({
            cafes: [...ODD_LIVE_CAFES, ...SHEET_LIVE_CAFES],
            mentions: [],
            matchReviews: [],
          }),
        ],
      ])("sweep: %s", { timeout: 120_000 }, async (_name, data) => {
        state.data = deepFreeze(data);
        const ids = data.cafes
          .filter(({ match_exclude }) => match_exclude === null)
          .map(({ id }) => id);
        expect(ids.length).toBeGreaterThan(10);
        const cut: string[] = [];
        for (const id of ids) {
          const sheet = await openCafe(id);
          for (const problem of await cutRings(sheet, "light")) {
            cut.push(`${id} ${problem}`);
          }
          cleanup();
          resetNavigation();
        }
        expect(cut).toEqual([]);
      });
    },
  );
});

describe("criterion 2: the room for the ring is not new space", () => {
  it.each(WIDTHS.map((device) => [device.width, device] as const))(
    "at %i the buttons stay 12px under the name and area",
    async (_width, device) => {
      installDevice(device);
      const sheet = await openCafe(2210);
      const css = await spacingCss("light");
      const button = buttonOf(sheet, "Directions")!;
      expect(gapUnderHeader(css, sheet, button)).toBe(UNDER_HEADER);
    },
  );

  it("on a phone the sheet at half is as high as what it holds", async () => {
    // In this window the header is 100px high and the content 400px.
    installScreen();
    const sheet = await openCafe(2210);
    const css = await spacingCss("light");
    const scroller = scrollerOf(css, sheet, buttonOf(sheet, "Directions")!);
    // Space on the scrolling part itself is not in the height of its content:
    // left out of the sum, the last line would have to be scrolled to.
    const around = (["padding", "margin"] as const).flatMap((kind) =>
      (["top", "bottom"] as const).map((side) =>
        space(css, scroller, kind, side),
      ),
    );
    const extra = around.reduce((sum, px) => sum + px, 0);
    expect(reachOf(sheet)).toBe(100 + 400 + extra + 8);
  });

  it.each(WIDTHS.map((device) => [device.width, device] as const))(
    "at %i the list, in the same kind of sheet, has not moved",
    async (_width, device) => {
      installDevice(device);
      const { root } = await openApp("/");
      const sheet = listOn(root);
      const css = await spacingCss("light");
      const scroller = scrollerOf(css, sheet, rowLinks(root)[0]!);
      const first = scroller.firstElementChild!;
      expect(
        roomUnderHeader(css, sheet) +
          space(css, scroller, "margin", "top") +
          space(css, scroller, "padding", "top") +
          space(css, first, "padding", "top"),
      ).toBe(12);
    },
  );
});
