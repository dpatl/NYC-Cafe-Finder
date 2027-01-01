// @vitest-environment jsdom
//
// Task 438: at peek the floating sheet shows its whole header, whatever the
// header's height and the phone's safe area.
//
// The contract: `<Sheet>` needs no new prop for this. A page that gives it a
// taller header gets a taller peek, also when the header grows later. How the
// sheet learns the height is its own affair: `helpers/sheet-layout.ts` answers
// all the usual ways to measure. Where nothing can be measured (the server, the
// jsdom of `sheet.test.tsx`), peek is 96px.
//
// The grab bar above the header is 24px, so a 72px header makes a 96px peek.
// Up to 8px more than needed is allowed, for a sheet that adds the inset to the
// 8px gap; less is a header cut off.
//
// Criterion 4 needs a real browser. Real data and writes: none, the sheet reads
// and stores nothing.
import { cleanup, render, screen } from "@testing-library/react";
import { useState, type ComponentType, type ReactElement } from "react";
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
  flick,
  installDevice,
  loadSheet,
  moveTo,
  PHONE,
  type Position,
  POSITIONS,
  press,
  release,
  removeDevice,
  type SheetProps,
  slowDrag,
  wait,
} from "./helpers/sheet";
import {
  boxOf,
  frame,
  installLayout,
  lengthPx,
  readSheetCss,
  removeLayout,
} from "./helpers/sheet-layout";

const GRAB = 24;
const SPARE = 8;

let Sheet: ComponentType<SheetProps>;
beforeAll(async () => {
  Sheet = await loadSheet();
  await readSheetCss();
});

const onPositionChange = vi.fn<(position: Position) => void>();
const reported = (): Position[] =>
  onPositionChange.mock.calls.map(([position]) => position);

beforeEach(() => {
  onPositionChange.mockReset();
  installDevice();
});
afterEach(() => {
  cleanup();
  removeLayout();
  removeDevice();
});

const headerOf = (height: number): ReactElement => (
  <div data-testid="header" data-height={height}>
    Eight places
  </div>
);
const sample = (
  height: number,
  props: Partial<SheetProps> = {},
): ReactElement => (
  <Sheet
    label="Cafes nearby"
    position="peek"
    onPositionChange={onPositionChange}
    header={headerOf(height)}
    {...props}
  >
    <a href="#first">First place</a>
  </Sheet>
);

function show(height: number, inset = 0, props: Partial<SheetProps> = {}) {
  removeLayout();
  installLayout(inset);
  const view = render(sample(height, props));
  frame();
  return {
    ...view,
    update: (next: number, changed: Partial<SheetProps> = {}) => {
      view.rerender(sample(next, { ...props, ...changed }));
      frame();
    },
  };
}

const sheet = () =>
  boxOf(document.querySelector<HTMLElement>('[data-slot="sheet"]')!);
const header = (): HTMLElement => screen.getByTestId("header");

/** What is wrong with the peek, or "". */
function peekProblem(height: number, inset: number): string {
  const box = sheet();
  const about = `header ${height}px, inset ${inset}px: sheet ${box.height}px`;
  const gap = Math.max(8, inset);
  if (Math.abs(PHONE.height - box.bottom - gap) > 0.01) {
    return `${about}, its bottom not ${gap}px above the window's`;
  }
  if (boxOf(header()).bottom > box.bottom + 0.01) return `${about}, cut off`;
  const most = Math.max(96, GRAB + height) + SPARE;
  return box.height > most + 0.01 ? `${about}, over ${most}px` : "";
}

describe("task 438 criterion 1: a tall header is fully visible in peek", () => {
  it("a header of 120px", () => {
    show(120);
    expect(peekProblem(120, 0)).toBe("");
    expect(sheet().height).toBeGreaterThanOrEqual(GRAB + 120);
  });

  it("with a Close button and on the card surface", () => {
    show(120, 0, { onClose: vi.fn(), surface: "card" });
    expect(peekProblem(120, 0)).toBe("");
  });

  it("a header that is replaced by a taller one, and back", () => {
    const { update } = show(72);
    update(120);
    expect(peekProblem(120, 0)).toBe("");
    update(72);
    expect(sheet().height).toBe(96);
  });

  it("a header that grows by itself, without the sheet's parent", () => {
    show(72);
    // Its own state, a font that loads or larger text: no render of the sheet.
    header().setAttribute("data-height", "120");
    frame();
    expect(peekProblem(120, 0)).toBe("");
  });

  it("a header that changes while the sheet is at half", () => {
    const { update } = show(72, 0, { position: "half" });
    update(120, { position: "half" });
    update(120, { position: "peek" });
    expect(peekProblem(120, 0)).toBe("");
  });

  it("after the window was wide", () => {
    changeDevice(DESKTOP);
    show(120);
    changeDevice(PHONE);
    frame();
    expect(peekProblem(120, 0)).toBe("");
  });
});

describe("task 438 criterion 2: the safe area does not cut the header", () => {
  it.each([72, 120])("a header of %ipx with an inset of 34px", (height) => {
    show(height, 34);
    expect(peekProblem(height, 34)).toBe("");
    expect(sheet().height).toBeGreaterThanOrEqual(GRAB + height);
  });

  it("sweep: every header with every inset", () => {
    const wrong: string[] = [];
    // Both sides of 72px (the default), of the 8px gap, and a real 34px.
    for (const inset of [0, 7, 8, 9, 21, 34, 48]) {
      for (const height of [0, 24, 71, 72, 73, 88.5, 120, 200, 320]) {
        const { unmount } = show(height, inset);
        wrong.push(peekProblem(height, inset));
        unmount();
      }
    }
    expect(wrong).toHaveLength(63);
    expect(wrong.filter((each) => each !== "")).toEqual([]);
  }, 30_000);
});

describe("task 438 criterion 3: the default stays", () => {
  it("96px for a 72px header, 8px above the bottom", () => {
    show(72);
    expect(sheet()).toEqual({ top: 740, bottom: 836, height: 96 });
  });

  it("96px where nothing can be measured", () => {
    // No `installLayout`: jsdom measures 0 and has no `ResizeObserver`.
    render(sample(120));
    expect(sheet().height).toBe(96);
  });

  it.each([
    ["half", 0, 366],
    ["half", 34, 366],
    ["full", 0, 10],
    ["full", 34, 10],
  ] as const)(
    "%s with an inset of %ipx keeps its top edge at %ipx",
    (position, inset, top) => {
      show(120, inset, { position });
      expect(sheet().top).toBe(top);
      expect(PHONE.height - sheet().bottom).toBe(Math.max(8, inset));
    },
  );

  it("from 900px it is still as tall as its content", () => {
    changeDevice(DESKTOP);
    show(120, 34);
    expect(sheet().top).toBe(20);
    expect(screen.getByText("First place").closest("[inert]")).toBeNull();
  });
});

describe("a header too tall for the window or for half", () => {
  it.each([0, 34])("stays 10px below the window's top, inset %i", (inset) => {
    show(2000, inset);
    expect(sheet().top).toBeGreaterThanOrEqual(10);
    expect(sheet().height).toBeGreaterThan(700);
  });

  it("no position is lower than the one before it", () => {
    for (const inset of [0, 34]) {
      const heights = POSITIONS.map((position) => {
        const { unmount } = show(200, inset, { position, halfHeight: 150 });
        const { height } = sheet();
        unmount();
        return height;
      });
      expect(heights, `inset ${inset}`).toEqual(
        [...heights].sort((a, b) => a - b),
      );
    }
  });
});

describe("dragging knows the peek that is drawn", () => {
  it.each([
    [72, 0],
    [120, 0],
    [72, 34],
    [120, 34],
  ])(
    "header %ipx, inset %ipx: follows the finger, no jump",
    (height, inset) => {
      show(height, inset);
      const rest = sheet().height;
      press(header());
      for (const up of [10, 60, 200]) {
        moveTo(header(), up - 5, up, { ms: 100, steps: 2 });
        expect(Math.abs(sheet().height - rest - up), `${up}px up`).toBeLessThan(
          1.01,
        );
      }
      // Back down, and further than peek: the header is never cut off.
      moveTo(header(), 200, -300);
      expect(peekProblem(height, inset)).toBe("");
      wait(300);
      release(header(), -300);
      expect(reported()).toEqual([]);
      expect(sheet().height).toBe(rest);
    },
  );

  it.each([
    // Peek reaches 152px, so halfway to half (478px) is 315px and not 291px.
    ["just past halfway", -177, ["peek"]],
    ["just short of halfway", -148, []],
  ])("a 120px header, from half to %s", (_name, up, expected) => {
    show(120, 0, { position: "half" });
    slowDrag(header(), up);
    expect(reported()).toEqual(expected);
  });

  it.each([0, 34])("flicks between peek and half, inset %i", (inset) => {
    function Page() {
      const [position, setPosition] = useState<Position>("peek");
      return sample(120, {
        position,
        onPositionChange: (next) => {
          onPositionChange(next);
          setPosition(next);
        },
      });
    }
    installLayout(inset);
    render(<Page />);
    frame();
    flick(header(), 60);
    wait(500);
    flick(header(), -60);
    expect(reported()).toEqual(["half", "peek"]);
    expect(peekProblem(120, inset)).toBe("");
  });
});

// The layout of these tests decides what passes, so it is tested too.
describe("the reader of lengths", () => {
  it.each([
    ["96px", 96],
    ["calc(100dvh - 2 * 1.25rem)", 804],
    ["max(0.5rem, env(safe-area-inset-bottom))", 34],
    ["max(0.5rem,env(safe-area-inset-top, 0px))", 8],
    ["min(104px - max(8px, 34px), 100dvh - (8px + 2px))", 70],
    ["clamp(10px, 5px, 20px)", 10],
    ["calc(-1 * -8px / 2)", 4],
  ])("%s is %ipx", (value, expected) => {
    installLayout(34);
    expect(lengthPx(value)).toBe(expected);
  });

  it.each(["auto", "", "3em", "min(1px"])("does not guess at %j", (value) => {
    expect(() => lengthPx(value)).toThrow(/Cannot work out/);
  });
});
