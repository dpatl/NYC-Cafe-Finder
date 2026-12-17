// @vitest-environment jsdom
//
// Task 174, UX check must-fix: on a phone the `/map` panel sits under the map,
// and the map selects a cafe with `router.push(..., { scroll: false })`. After
// a selection, `PanelIntoView` must scroll the panel heading into view (when
// it is off screen) and focus it; at the wide layout nothing may move; on the
// first render (a link with `?cafe=`) nothing moves either.
//
// jsdom has no layout: `matchMedia`, `getBoundingClientRect` and
// `scrollIntoView` are stubbed. Real scroll positions are checked in Chromium.
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PanelIntoView,
  WIDE_LAYOUT_QUERY,
} from "@/components/map/panel-into-view";

const HEADING = "cafe-panel-name";

let wide = false;
let headingTop = 778;
const scrollIntoView = vi.fn();

function Page({ selectedId }: { selectedId: number | null }) {
  return (
    <div>
      {selectedId !== null && (
        <h2 id={HEADING} tabIndex={-1}>
          Cafe {selectedId}
        </h2>
      )}
      <PanelIntoView selectedId={selectedId} headingId={HEADING} />
    </div>
  );
}

beforeEach(() => {
  wide = false;
  headingTop = 778;
  scrollIntoView.mockClear();
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: 740,
  });
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === WIDE_LAYOUT_QUERY && wide,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () =>
      ({
        top: headingTop,
        bottom: headingTop + 28,
        left: 16,
        right: 359,
        width: 343,
        height: 28,
        x: 16,
        y: headingTop,
        toJSON: () => ({}),
      }) as DOMRect,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function heading(): HTMLElement {
  const element = document.getElementById(HEADING);
  if (element === null) throw new Error("no panel heading");
  return element;
}

describe("PanelIntoView at phone width (panel stacked under the map)", () => {
  it("scrolls the off-screen panel heading into view and focuses it after a marker tap", () => {
    const view = render(<Page selectedId={null} />);
    view.rerender(<Page selectedId={22} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(heading());
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(document.activeElement).toBe(heading());
  });

  it("scrolls again when another cafe is chosen while the panel is open", () => {
    const view = render(<Page selectedId={22} />);
    view.rerender(<Page selectedId={23} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(heading());
  });

  it("focuses without scrolling when the heading is already fully visible", () => {
    headingTop = 300;
    const view = render(<Page selectedId={null} />);
    view.rerender(<Page selectedId={22} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(heading());
  });

  it("does nothing on the first render, when the page was opened with ?cafe=", () => {
    render(<Page selectedId={22} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(heading());
  });

  it("does nothing on a re-render with the same cafe", () => {
    const view = render(<Page selectedId={22} />);
    view.rerender(<Page selectedId={22} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing when the selection is cleared", () => {
    const view = render(<Page selectedId={22} />);
    view.rerender(<Page selectedId={null} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("PanelIntoView at the wide layout (panel beside the map)", () => {
  it("neither scrolls nor moves focus after a marker tap", () => {
    wide = true;
    const view = render(<Page selectedId={null} />);
    view.rerender(<Page selectedId={22} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(heading());
  });
});
