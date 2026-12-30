// @vitest-environment jsdom
//
// Task 414, criteria 1 to 8 and 10: the floating sheet, `components/ui/sheet.tsx`.
// Criterion 9 is in `sheet-server.test.tsx`; criterion 11 needs a real browser.
//
// The contract:
//   <Sheet label position onPositionChange header surface? onClose? halfHeight?
//     top?>content</Sheet>   (types in `helpers/sheet.tsx`)
//   - `data-slot="sheet"` is the region named by `label`. It has `data-position`,
//     and it is the element that moves: its transition is on it, and what a drag
//     or `top` changes is in its `style`.
//   - `data-slot="sheet-grab"` is the grab button.
//   - Content that is hidden (peek, under 900px) is inside an `inert` element.
//   - Heights come from `window.innerHeight` and the props, never only from
//     measuring: jsdom measures 0. Peek is about 96px, half `halfHeight`, full
//     the window less 10px; the tests leave 14px around each halfway point, so
//     the 8px margin may be counted or not.
//
// Real data and writes: none, the sheet reads and stores nothing.
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState, type ComponentType, type ReactElement } from "react";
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
  flick,
  installDevice,
  loadSheet,
  mediaMatches,
  moveTo,
  PHONE,
  point,
  type Position,
  POSITIONS,
  press,
  pressKey,
  release,
  removeDevice,
  type SheetProps,
  slowDrag,
  styleOf,
  tap,
  transitionMs,
  wait,
} from "./helpers/sheet";
import { radiusPx } from "./helpers/design-css";
import { readWeb, webPath } from "./helpers/repo";

let Sheet: ComponentType<SheetProps>;
let loadProblem: unknown = null;
beforeAll(async () => {
  try {
    Sheet = await loadSheet();
  } catch (error) {
    loadProblem = error;
  }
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
  removeDevice();
});

const sample = (props: Partial<SheetProps> = {}): ReactElement => {
  if (loadProblem !== null) throw loadProblem;
  return (
    <Sheet
      label="Cafes nearby"
      position="half"
      onPositionChange={onPositionChange}
      header={<h2>Eight places</h2>}
      {...props}
    >
      {props.children ?? <a href="#first">First place</a>}
    </Sheet>
  );
};
const show = (props: Partial<SheetProps> = {}) => render(sample(props));

/** A parent that keeps the position, as a page does. */
function Page({ start, ...props }: Partial<SheetProps> & { start: Position }) {
  const [position, setPosition] = useState(start);
  return sample({
    ...props,
    position,
    onPositionChange: (next) => {
      onPositionChange(next);
      setPosition(next);
    },
  });
}

const region = (): HTMLElement =>
  screen.getByRole("region", { name: "Cafes nearby" });
const header = (): HTMLElement => screen.getByText("Eight places");
const content = (): HTMLElement => screen.getByText("First place");
function grab(): HTMLElement {
  const found = region().querySelector<HTMLElement>('[data-slot="sheet-grab"]');
  if (found === null) throw new Error('No data-slot="sheet-grab" in the sheet');
  return found;
}
const drawn = (): string => region().getAttribute("style") ?? "";
const inert = (element: Element): boolean =>
  element.closest("[inert]") !== null;

describe("criterion 1: a slow drag settles on the nearest position", () => {
  it.each([
    ["up, ending nearest full", 250, ["full"]],
    ["down, ending nearest peek", -250, ["peek"]],
    ["up a little", 30, []],
    ["down a little", -30, []],
    ["just short of halfway to full", 160, []],
    ["just past halfway to full", 196, ["full"]],
    ["just short of halfway to peek", -173, []],
    ["just past halfway to peek", -206, ["peek"]],
    ["far above the window", 2000, ["full"]],
    ["far below the window", -2000, ["peek"]],
  ])("the header from half, %s", (_name, up, expected) => {
    show();
    slowDrag(header(), up);
    expect(reported()).toEqual(expected);
  });

  it("sweep: from every position to every height, by header and grab bar", () => {
    const heights = { peek: 96, half: 478, full: 834 };
    const wrong: string[] = [];
    let count = 0;
    for (const start of POSITIONS) {
      for (const part of [header, grab]) {
        for (let height = 40; height <= 900; height += 20) {
          const nearest = [...POSITIONS].sort(
            (a, b) =>
              Math.abs(heights[a] - height) - Math.abs(heights[b] - height),
          )[0]!;
          // Too close to halfway to say, or a press without a move.
          if ([287, 656].some((middle) => Math.abs(middle - height) < 14)) {
            continue;
          }
          if (Math.abs(height - heights[start]) < 12) continue;
          count += 1;
          onPositionChange.mockReset();
          const { unmount } = show({ position: start });
          slowDrag(part(), height - heights[start]);
          const expected = nearest === start ? "" : nearest;
          if (reported().join() !== expected) {
            wrong.push(`${start} to ${height}px: "${reported().join()}"`);
          }
          unmount();
        }
      }
    }
    expect(count).toBeGreaterThan(200);
    expect(wrong).toEqual([]);
  });

  it("a mouse can drag it too", () => {
    show();
    slowDrag(header(), 250, { pointerType: "mouse" });
    expect(reported()).toEqual(["full"]);
  });

  it("there and back again is no change", () => {
    show();
    press(header());
    moveTo(header(), 0, 300);
    moveTo(header(), 300, 5);
    wait(300);
    release(header(), 5);
    expect(reported()).toEqual([]);
  });

  it("follows the finger, at once and not 250ms late", async () => {
    show();
    const rest = drawn();
    press(header());
    moveTo(header(), 0, 50);
    wait(20);
    const first = drawn();
    moveTo(header(), 50, 100);
    wait(20);
    expect(new Set([rest, first, drawn()]).size).toBe(3);
    expect(transitionMs(await documentCss(), region())).toBe(0);
  });

  it("a cancelled pointer returns to where it was", () => {
    show();
    const rest = drawn();
    press(header());
    moveTo(header(), 0, 300);
    point("cancel", header(), 100);
    wait(500);
    expect(reported()).toEqual([]);
    expect(drawn()).toBe(rest);
    expect(region().dataset.position).toBe("half");
    // The gesture is over: what comes later is not part of it.
    point("move", header(), 50);
    point("up", header(), 50);
    wait(500);
    expect(reported()).toEqual([]);
    expect(drawn()).toBe(rest);
  });

  it("goes back when the parent keeps the old position", () => {
    show();
    const rest = drawn();
    slowDrag(header(), 250);
    wait(500);
    expect(reported()).toEqual(["full"]);
    expect(region().dataset.position).toBe("half");
    expect(drawn()).toBe(rest);
  });

  it("can be dragged again after a drag", () => {
    render(<Page start="peek" />);
    slowDrag(header(), 380);
    slowDrag(header(), 350);
    slowDrag(header(), -730);
    expect(reported()).toEqual(["half", "full", "peek"]);
  });

  it("a moving mouse with no press does nothing", () => {
    show();
    const rest = drawn();
    moveTo(header(), 0, 300, {}, { pointerType: "mouse" });
    wait(20);
    expect(drawn()).toBe(rest);
    expect(reported()).toEqual([]);
  });

  it("the right mouse button does not drag", () => {
    show();
    slowDrag(header(), 250, { pointerType: "mouse", button: 2 });
    expect(reported()).toEqual([]);
  });

  it("a second finger neither moves nor ends the drag", () => {
    show();
    const second = { pointerId: 2, isPrimary: false };
    press(header());
    moveTo(header(), 0, 20);
    press(header(), second);
    moveTo(header(), 0, 350, {}, second);
    point("up", header(), 50, second);
    expect(reported()).toEqual([]);
    moveTo(header(), 20, 250);
    wait(300);
    release(header(), 250);
    expect(reported()).toEqual(["full"]);
  });

  it("taken off the page in the middle of a drag, it reports nothing", () => {
    const { unmount } = show();
    press(header());
    moveTo(header(), 0, 250);
    unmount();
    fireEvent.pointerUp(window, { pointerId: 1, clientY: 150 });
    wait(500);
    expect(reported()).toEqual([]);
  });

  it("the finger's drag is not the page's scroll, but the content's is", async () => {
    show();
    const css = await documentCss();
    const actions = (from: Element): string[] => {
      const found: string[] = [];
      for (
        let each: Element | null = from;
        each !== null;
        each = each === region() ? null : each.parentElement
      ) {
        found.push(styleOf(css, each, "touch-action"));
      }
      return found;
    };
    const stops = (value: string): boolean => /^(?:none|pan-x)$/.test(value);
    expect(actions(header()).some(stops), "header").toBe(true);
    expect(actions(grab()).some(stops), "grab bar").toBe(true);
    expect(actions(content()).some(stops), "content").toBe(false);
  });
});

describe("criterion 1: the height of half and of the window", () => {
  it("halfHeight moves the halfway points", () => {
    show({ halfHeight: 300 });
    slowDrag(header(), 240);
    expect(reported()).toEqual([]);
    slowDrag(header(), 290);
    slowDrag(header(), -125);
    expect(reported()).toEqual(["full", "peek"]);
  });

  it.each([478, 5000])(
    "half (%ipx) is never taller than full",
    (halfHeight) => {
      changeDevice({ height: 400 });
      show({ halfHeight });
      // From 390px, not from halfHeight: 170px down is nearest peek.
      slowDrag(header(), -170);
      expect(reported()).toEqual(["peek"]);
    },
  );

  it.each(["half", "full"] as const)(
    "with half as tall as full, a small movement from %s is no change",
    (position) => {
      changeDevice({ height: 400 });
      show({ position });
      slowDrag(header(), -5);
      slowDrag(header(), 5);
      expect(reported()).toEqual([]);
    },
  );

  it("follows the window when it changes height", () => {
    show();
    changeDevice({ height: 1200 });
    slowDrag(header(), 250);
    expect(reported()).toEqual([]);
    slowDrag(header(), 400);
    expect(reported()).toEqual(["full"]);
  });
});

describe("criterion 2: a quick flick goes one position on", () => {
  it.each([
    ["peek", 60, ["half"]],
    ["half", 60, ["full"]],
    ["full", -60, ["half"]],
    ["half", -60, ["peek"]],
    ["full", 60, []],
    ["peek", -60, []],
  ] as const)("from %s by %ipx", (position, up, expected) => {
    show({ position });
    flick(header(), up);
    expect(reported()).toEqual(expected);
  });

  it("also on the grab bar, whose click then adds nothing", () => {
    render(<Page start="peek" />);
    flick(grab(), 60);
    expect(reported()).toEqual(["half"]);
  });

  it("a quick move that then rests is not a flick", () => {
    show({ position: "peek" });
    press(header());
    moveTo(header(), 0, 60, { ms: 60, steps: 5 });
    // A finger that is held still sends no events.
    wait(800);
    release(header(), 60);
    expect(reported()).toEqual([]);
  });

  it("a slow drag let go while still moving is not a flick", () => {
    show();
    press(header());
    moveTo(header(), 0, 120);
    release(header(), 120);
    expect(reported()).toEqual([]);
  });

  it("a tap on the grab bar that trembles is still a tap", () => {
    render(<Page start="peek" />);
    press(grab());
    moveTo(grab(), 0, 2, { ms: 60, steps: 1 });
    release(grab(), 2);
    expect(reported()).toEqual(["half"]);
  });

  it("a tap on the header that trembles is not a flick", () => {
    show({ position: "peek" });
    press(header());
    moveTo(header(), 0, 3, { ms: 4, steps: 1 });
    release(header(), 3);
    expect(reported()).toEqual([]);
  });
});

describe("criterion 3: the grab button", () => {
  it("is a real button, in the tab order", () => {
    show();
    expect(grab().tagName).toBe("BUTTON");
    expect(grab().tabIndex).toBe(0);
    grab().focus();
    expect(document.activeElement).toBe(grab());
  });

  it.each([
    ["Enter", "Enter"],
    ["Space", " "],
  ])("%s goes peek, half, full, peek", (_name, key) => {
    render(<Page start="peek" />);
    for (let time = 0; time < 4; time += 1) pressKey(grab(), key);
    expect(reported()).toEqual(["half", "full", "peek", "half"]);
  });

  it("a tap does the same, once", () => {
    render(<Page start="peek" />);
    tap(grab());
    wait(500);
    tap(grab());
    wait(500);
    tap(grab());
    expect(reported()).toEqual(["half", "full", "peek"]);
  });

  it.each([
    ["ArrowUp", "peek", ["half"]],
    ["ArrowUp", "half", ["full"]],
    ["ArrowUp", "full", []],
    ["ArrowDown", "full", ["half"]],
    ["ArrowDown", "half", ["peek"]],
    ["ArrowDown", "peek", []],
  ] as const)("%s at %s", (key, position, expected) => {
    show({ position });
    const pageMayScroll = pressKey(grab(), key);
    expect(reported()).toEqual(expected);
    if (expected.length > 0) expect(pageMayScroll).toBe(false);
  });

  it.each([
    ["ArrowUp", "full"],
    ["ArrowDown", "peek"],
  ] as const)("%s at %s does not scroll the page", (key, position) => {
    show({ position });
    expect(pressKey(grab(), key)).toBe(false);
    expect(onPositionChange).not.toHaveBeenCalled();
  });

  it("other keys do nothing", () => {
    show();
    for (const key of ["Tab", "Escape", "a", "ArrowLeft", "ArrowRight"]) {
      expect(pressKey(grab(), key), key).toBe(true);
    }
    expect(reported()).toEqual([]);
  });

  it("the keys still work right after a drag of the bar", () => {
    render(<Page start="half" />);
    slowDrag(grab(), 250);
    wait(500);
    pressKey(grab(), "Enter");
    expect(reported()).toEqual(["full", "peek"]);
  });

  it("is named, and its name or state says the position", () => {
    const words = {
      peek: /peek|collapsed|closed|small/i,
      half: /half/i,
      full: /full/i,
    };
    const said = POSITIONS.map((position) => {
      const { unmount } = show({ position });
      expect(within(region()).queryAllByRole("button", { name: "" })).toEqual(
        [],
      );
      const button = grab();
      const text = [
        button.textContent,
        ...["aria-label", "aria-description", "aria-valuetext"].map((name) =>
          button.getAttribute(name),
        ),
        ...["aria-labelledby", "aria-describedby"].flatMap((name) =>
          (button.getAttribute(name) ?? "")
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent),
        ),
      ].join(" ");
      expect(text).toMatch(words[position]);
      expect(region().dataset.position).toBe(position);
      unmount();
      return text;
    });
    expect(new Set(said).size).toBe(3);
  });

  it("does not send a form around the sheet", () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const onClose = vi.fn();
    render(<form onSubmit={onSubmit}>{sample({ onClose })}</form>);
    tap(grab());
    tap(screen.getByRole("button", { name: "Close" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("criterion 4: the content never moves the sheet", () => {
  it.each(POSITIONS)("drags, flicks, scrolls and keys at %s", (position) => {
    show({ position });
    const rest = drawn();
    for (const up of [250, -250, 700, -700]) slowDrag(content(), up);
    for (const up of [60, -60]) flick(content(), up);
    fireEvent.wheel(content(), { deltaY: 400 });
    fireEvent.scroll(content().parentElement!);
    for (const key of ["ArrowUp", "ArrowDown", "Enter", " "]) {
      pressKey(content(), key);
    }
    wait(500);
    expect(reported()).toEqual([]);
    expect(drawn()).toBe(rest);
  });

  it("keys in a field of the header are the field's", () => {
    show({ header: <input aria-label="Filter" /> });
    const field = screen.getByLabelText("Filter");
    for (const key of ["ArrowUp", "ArrowDown", "Enter", " "]) {
      const event = createEvent.keyDown(field, { key });
      fireEvent(field, event);
      expect(event.defaultPrevented, key).toBe(false);
    }
    expect(reported()).toEqual([]);
  });

  it("a button in the header can be tapped", () => {
    const onClick = vi.fn();
    show({
      header: (
        <button type="button" onClick={onClick}>
          Sort
        </button>
      ),
    });
    tap(screen.getByText("Sort"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(reported()).toEqual([]);
  });
});

describe("criterion 5: hidden content takes no keyboard focus", () => {
  it("in peek only the header, grab bar and Close are reachable", () => {
    show({
      position: "peek",
      onClose: vi.fn(),
      header: <a href="#head">Eight places</a>,
    });
    expect(inert(content())).toBe(true);
    expect(inert(header())).toBe(false);
    expect(inert(grab())).toBe(false);
    expect(inert(screen.getByRole("button", { name: "Close" }))).toBe(false);
  });

  it("in half and full the content is reachable, and again after peek", () => {
    const { rerender } = show({ position: "half" });
    expect(inert(content())).toBe(false);
    rerender(sample({ position: "peek" }));
    expect(inert(content())).toBe(true);
    rerender(sample({ position: "full" }));
    expect(inert(content())).toBe(false);
  });
});

describe("from 900px the sheet is a panel and positions are ignored", () => {
  it("globals.css names the breakpoint", () => {
    expect(readWeb("src/app/globals.css")).toMatch(
      /--breakpoint-[a-z][\w-]*:\s*(?:900px|56\.25rem)\s*;/,
    );
  });

  it.each([
    [899, true],
    [900, false],
    [1440, false],
  ])("at %ipx, content hidden in peek: %s", (width, hidden) => {
    changeDevice({ width });
    show({ position: "peek" });
    expect(inert(content())).toBe(hidden);
  });

  it("changes when the window crosses 900px, both ways", () => {
    show({ position: "peek" });
    changeDevice({ width: 1440 });
    expect(inert(content())).toBe(false);
    changeDevice({ width: 390 });
    expect(inert(content())).toBe(true);
  });

  it("has a grab bar on a phone only", async () => {
    show();
    expect(styleOf(await documentCss(), grab(), "display")).not.toBe("none");
    changeDevice(DESKTOP);
    const bar = region().querySelector('[data-slot="sheet-grab"]');
    if (bar === null) return;
    const css = await documentCss();
    const hidden: string[] = [];
    for (
      let each: Element | null = bar;
      each !== null && each !== region();
      each = each.parentElement
    ) {
      hidden.push(styleOf(css, each, "display"));
    }
    expect(hidden).toContain("none");
  });

  it("dragging the header does nothing", () => {
    changeDevice(DESKTOP);
    show();
    const rest = drawn();
    slowDrag(header(), 300);
    slowDrag(header(), -300);
    flick(header(), 60);
    expect(reported()).toEqual([]);
    expect(drawn()).toBe(rest);
  });

  it("takes its distance from the top as a prop", () => {
    changeDevice(DESKTOP);
    const { rerender } = show({ top: 84 });
    expect(drawn()).toMatch(/(?<!\d)84px/);
    rerender(sample({ top: 137 }));
    expect(drawn()).toMatch(/(?<!\d)137px/);
  });
});

describe("criterion 6: a labelled region, not a modal", () => {
  it.each([PHONE, DESKTOP])("leaves the page usable at $width px", (device) => {
    changeDevice(device);
    render(
      <main>
        <button type="button">Zoom in</button>
        {sample({ position: "full", onClose: vi.fn() })}
        <button type="button">Zoom out</button>
      </main>,
    );
    expect(region().getAttribute("data-slot")).toBe("sheet");
    expect(document.querySelector("[aria-modal]")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    content().focus();
    expect(document.activeElement).toBe(content());
    for (const name of ["Zoom in", "Zoom out"]) {
      // By role, so not under `aria-hidden` either.
      const outside = screen.getByRole("button", { name });
      expect(inert(outside), name).toBe(false);
      outside.focus();
      wait(500);
      expect(document.activeElement, name).toBe(outside);
      expect(pressKey(outside, "Tab"), name).toBe(true);
    }
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("does not take the focus when it opens", () => {
    show({ onClose: vi.fn() });
    wait(500);
    expect(document.activeElement).toBe(document.body);
  });

  it("two sheets on a page keep their own names and ids", () => {
    render(
      <>
        {sample({ label: "The list" })}
        {sample({ label: "The café & its “rooms” ☕" })}
      </>,
    );
    screen.getByRole("region", { name: "The list" });
    screen.getByRole("region", { name: "The café & its “rooms” ☕" });
    const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
    expect(ids.filter((id, at) => ids.indexOf(id) !== at)).toEqual([]);
  });
});

describe("criterion 7: the Close button", () => {
  it("is not there without a handler", () => {
    show();
    expect(screen.queryByRole("button", { name: /close/i })).toBeNull();
  });

  it.each([
    ["peek", 390],
    ["half", 390],
    ["full", 390],
    ["half", 1440],
  ] as const)("closes once at %s, %ipx", (position, width) => {
    changeDevice({ width });
    const onClose = vi.fn();
    show({ position, onClose });
    tap(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    pressKey(screen.getByRole("button", { name: "Close" }), "Enter");
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(reported()).toEqual([]);
  });
});

describe("criterion 8: motion", () => {
  it("moves in 250ms, and at once with reduced motion", async () => {
    show();
    expect(transitionMs(await documentCss(), region())).toBe(250);
    changeDevice({ reducedMotion: true });
    expect(transitionMs(await documentCss(), region())).toBeLessThanOrEqual(
      0.01,
    );
  });

  it("with reduced motion no script animates it either", () => {
    const animate = vi.fn();
    Object.assign(Element.prototype, { animate });
    try {
      changeDevice({ reducedMotion: true });
      const { rerender } = show({ position: "peek" });
      rerender(sample({ position: "full" }));
      const settled = drawn();
      wait(1000);
      expect(drawn()).toBe(settled);
      expect(animate).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(Element.prototype, "animate");
    }
  });
});

describe("the surface", () => {
  it.each(["background", "card"] as const)("%s", async (surface) => {
    show({ surface });
    const css = await documentCss();
    const colour = { background: "#eef3ef", card: "#ffffff" }[surface];
    expect(styleOf(css, region(), "background-color")).toBe(colour);
  });
});

describe("a link the Tab key scrolls into view", () => {
  it.each([PHONE, DESKTOP])(
    "stops clear of the edge, with room for a 4px focus ring (%o)",
    async (device) => {
      changeDevice(device);
      show();
      const css = await documentCss();
      const scroller = content().parentElement!;
      expect(styleOf(css, scroller, "overflow-y")).toBe("auto");
      const room = styleOf(css, scroller, "scroll-padding-block");
      expect(radiusPx(room ?? "0px")).toBeGreaterThanOrEqual(4);
    },
  );
});

describe("criterion 9: the browser takes over the server's HTML", () => {
  it.each([PHONE, DESKTOP])("with no mismatch at $width px", (device) => {
    changeDevice(device);
    const problems = vi.spyOn(console, "error").mockImplementation(() => {});
    const element = sample({ position: "peek", onClose: vi.fn(), top: 84 });
    const box = document.createElement("div");
    document.body.append(box);
    try {
      // The server has none of these.
      for (const name of ["window", "document", "matchMedia", "innerHeight"]) {
        vi.stubGlobal(name, undefined);
      }
      let html = "";
      try {
        html = renderToString(element);
      } finally {
        vi.unstubAllGlobals();
      }
      box.innerHTML = html;
      const onRecoverableError = vi.fn();
      render(element, { container: box, hydrate: true, onRecoverableError });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(problems).not.toHaveBeenCalled();
      expect(inert(content())).toBe(device === PHONE);
    } finally {
      problems.mockRestore();
      cleanup();
      box.remove();
    }
  });
});

describe("criterion 10: the sheet is described and shown", () => {
  it("DESIGN.md has a section on it", () => {
    const parts = readWeb("DESIGN.md").split(/^(?=#{2,4} )/m);
    const section = parts.find((part) => /^#+ .*\bsheet\b/i.test(part)) ?? "";
    expect(section, "a heading with the word sheet").not.toBe("");
    for (const word of [
      /\bpeek\b/i,
      /\bhalf\b/i,
      /\bfull\b/i,
      /\bgrab\b/i,
      /900px/,
      /408px/,
      /\bClose\b/,
      /\bmodal\b/i,
      /reduced?[\s-]motion/i,
    ]) {
      expect(section).toMatch(word);
    }
  });

  it("/admin/design shows it, and it moves there", async () => {
    // By path, as `admin-design-page.test.tsx` does.
    const file = webPath("src/app/admin/design/page.tsx");
    const page = (await import(/* @vite-ignore */ file)) as {
      default: ComponentType;
    };
    render(<page.default />);
    const sheet = document.querySelector<HTMLElement>('[data-slot="sheet"]');
    expect(sheet, 'a data-slot="sheet" on the page').not.toBeNull();
    const before = sheet!.dataset.position;
    pressKey(sheet!.querySelector('[data-slot="sheet-grab"]')!, "Enter");
    expect(sheet!.dataset.position).not.toBe(before);
  });
});

// The window of these tests decides what passes, so it is tested too.
describe("the reader of media queries", () => {
  it.each([
    ["(min-width: 900px)", 900, true],
    ["(min-width: 56.25rem)", 899, false],
    ["(max-width: 899.98px)", 899, true],
    ["(width < 900px)", 900, false],
    ["(width >= 56.25rem)", 900, true],
    ["not (min-width: 900px)", 390, true],
    ["screen and (width > 900px)", 900, false],
    ["(prefers-reduced-motion: reduce)", 390, false],
    ["(prefers-reduced-motion: no-preference)", 390, true],
    ["print", 390, false],
  ])("%s at %ipx: %s", (query, width, expected) => {
    expect(mediaMatches(query, { ...PHONE, width })).toBe(expected);
  });
});
