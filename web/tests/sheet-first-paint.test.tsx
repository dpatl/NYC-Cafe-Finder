// @vitest-environment jsdom
//
// Task 438, UX check: a sheet that first appears at peek is as tall as its
// header from the first paint, with no growth that shows.
//
// The server's HTML is drawn before any script runs, so there the classes alone
// give the height: `auto`, at least 96px, with content that takes no room. A
// change from `auto` to a length has no transition in a browser, so nothing
// moves when the measured height takes over. That both look the same, and the
// frames in between, need a real browser.
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentType, ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  changeDevice,
  DESKTOP,
  documentCss,
  installDevice,
  loadSheet,
  PHONE,
  type Position,
  removeDevice,
  type SheetProps,
  styleOf,
} from "./helpers/sheet";
import {
  boxOf,
  installLayout,
  lengthPx,
  readSheetCss,
  removeLayout,
} from "./helpers/sheet-layout";

const GRAB = 24;

let Sheet: ComponentType<SheetProps>;
beforeAll(async () => {
  Sheet = await loadSheet();
  await readSheetCss();
});

let root: Root | null = null;
beforeEach(() => installDevice());
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  cleanup();
  document.body.replaceChildren();
  removeLayout();
  removeDevice();
});

const sample = (height: number, position: Position): ReactElement => (
  <Sheet
    label="Cafes nearby"
    position={position}
    onPositionChange={() => {}}
    header={<div data-height={height}>Eight places</div>}
  >
    <div data-height={600}>First place</div>
  </Sheet>
);

/** The page as it is before the scripts run. */
function serve(ui: ReactElement): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = renderToString(ui);
  document.body.append(page);
  return page;
}
const sheet = (): HTMLElement =>
  document.querySelector<HTMLElement>('[data-slot="sheet"]')!;
const content = (): Element => sheet().children[1]!;

describe("before the scripts run", () => {
  it.each([0, 34])(
    "at peek the header gives the height, inset %ipx",
    async (inset) => {
      installLayout(inset);
      serve(sample(120, "peek"));
      const css = await documentCss();
      expect(styleOf(css, sheet(), "height")).toBe("auto");
      expect(lengthPx(styleOf(css, sheet(), "min-height"))).toBe(96);
      expect(lengthPx(styleOf(css, content(), "height"))).toBe(0);
      expect(boxOf(sheet()).height).toBe(GRAB + 120);
      // Not above "full", with a header taller than the window.
      expect(lengthPx(styleOf(css, sheet(), "max-height"))).toBe(
        PHONE.height - Math.max(8, inset) - 10,
      );
    },
  );

  it("larger text does not make the 96px more", async () => {
    serve(sample(72, "peek"));
    expect(styleOf(await documentCss(), sheet(), "min-height")).toBe("96px");
  });

  it("from 900px the content has its room", async () => {
    changeDevice(DESKTOP);
    serve(sample(120, "peek"));
    const css = await documentCss();
    expect(styleOf(css, sheet(), "height")).toBe("auto");
    expect(styleOf(css, sheet(), "min-height")).toBe("");
    expect(styleOf(css, content(), "height")).toBe("");
  });

  it.each([
    ["half", 470],
    ["full", 826],
  ] as const)("%s has its own height", (position, height) => {
    installLayout();
    serve(sample(120, position));
    expect(boxOf(sheet()).height).toBe(height);
  });
});

describe("once the scripts run", () => {
  it.each([
    [72, 96],
    [120, 144],
  ])(
    "a header of %ipx: straight from `auto` to %ipx",
    async (header, height) => {
      installLayout();
      const ui = sample(header, "peek");
      const page = serve(ui);
      expect(styleOf(await documentCss(), sheet(), "height")).toBe("auto");
      const problems = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        act(() => {
          root = hydrateRoot(page, ui);
        });
        expect(problems).not.toHaveBeenCalled();
      } finally {
        problems.mockRestore();
      }
      // No `frame()`: this is before the first one.
      expect(styleOf(await documentCss(), sheet(), "height")).not.toBe("auto");
      expect(boxOf(sheet()).height).toBe(height);
    },
  );

  it("a sheet added later has its height before the first frame", () => {
    installLayout();
    render(sample(120, "peek"));
    expect(boxOf(sheet()).height).toBe(GRAB + 120);
  });
});
