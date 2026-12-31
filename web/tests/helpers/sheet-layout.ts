/**
 * Task 438: a layout for the tests of the sheet's peek height. jsdom measures 0
 * for everything, so this answers from the sheet's own classes and `style`: the
 * usual ways to measure (`getBoundingClientRect`, `offsetHeight`, computed
 * `bottom`, `ResizeObserver` ...) agree with each other, and
 * `env(safe-area-inset-bottom)` has a value. It does not say which one to use.
 *
 * An element with `data-height` is that tall; any other is as tall as its
 * padding and the children that are in the flow.
 */
import { act } from "@testing-library/react";
import { compileCss } from "./design-css";
import { readWeb } from "./repo";
import { styleOf } from "./sheet";

let css = "";
let insetBottom = 0;

/** Compiles the classes in `sheet.tsx`; call once, before the tests. */
export async function readSheetCss(): Promise<void> {
  const names = readWeb("src/components/ui/sheet.tsx").split(/[\s"'`]+/);
  css = await compileCss(readWeb("src/app/globals.css"), [...new Set(names)]);
}

// Lengths --------------------------------------------------------------------

const withInsets = (value: string): string =>
  value.replace(
    /env\(\s*safe-area-inset-(\w+)\s*(?:,[^()]*)?\)/g,
    (_, side: string) => (side === "bottom" ? `${insetBottom}px` : "0px"),
  );

/** The pixels of a CSS length: `calc`, `min`, `max`, `clamp`, px, rem, dvh. */
export function lengthPx(value: string): number {
  const text = withInsets(value);
  const tokens = text.match(/[\d.]+[a-z%]*|[a-z]+\(|[-+*/(),]|\S/gi) ?? [];
  let at = 0;
  const fail = (): never => {
    throw new Error(`Cannot work out the length "${value}"`);
  };
  const list = (): number[] => {
    const values = [sum()];
    while (tokens[at] === ",") {
      at += 1;
      values.push(sum());
    }
    if (tokens[at] !== ")") fail();
    at += 1;
    return values;
  };
  function one(): number {
    const token = tokens[at] ?? fail();
    at += 1;
    if (token === "-") return -one();
    if (token === "+") return one();
    if (token === "(" || token === "calc(") return list()[0]!;
    if (token === "min(") return Math.min(...list());
    if (token === "max(") return Math.max(...list());
    if (token === "clamp(") {
      const [low, middle, high] = list();
      return Math.max(low!, Math.min(middle!, high!));
    }
    const [, digits, unit] = /^([\d.]+)([a-z]*)$/i.exec(token) ?? fail();
    const unitPx: Record<string, number> = {
      "": 1,
      px: 1,
      rem: 16,
      vh: window.innerHeight / 100,
      dvh: window.innerHeight / 100,
      svh: window.innerHeight / 100,
      lvh: window.innerHeight / 100,
    };
    return Number(digits) * (unitPx[unit!] ?? fail());
  }
  function product(): number {
    let result = one();
    while (tokens[at] === "*" || tokens[at] === "/") {
      at += 1;
      result = tokens[at - 1] === "*" ? result * one() : result / one();
    }
    return result;
  }
  function sum(): number {
    let result = product();
    while (tokens[at] === "+" || tokens[at] === "-") {
      at += 1;
      result += tokens[at - 1] === "+" ? product() : -product();
    }
    return result;
  }
  const result = sum();
  if (at !== tokens.length) fail();
  return result;
}

// `styleOf` parses the stylesheet on each call, so its answers are kept for as
// long as nothing they depend on has changed.
let known = new WeakMap<Element, Map<string, string>>();
function own(element: Element, prop: string): string {
  const key = [
    prop,
    window.innerWidth,
    element.className,
    element.getAttribute("style"),
    element.hasAttribute("inert"),
  ].join("|");
  const answers = known.get(element) ?? new Map<string, string>();
  known.set(element, answers);
  const answer = answers.get(key) ?? styleOf(css, element, prop);
  answers.set(key, answer);
  return answer;
}

// Boxes ----------------------------------------------------------------------

const sheetOf = (element: Element): Element | null =>
  element.closest('[data-slot="sheet"]');

/** Top or bottom padding, from the longhand or a `py-`, `p-` class. */
function padding(element: Element, side: "top" | "bottom"): number {
  const value =
    own(element, `padding-${side}`) ||
    own(element, "padding-block") ||
    own(element, "padding");
  return value === "" ? 0 : lengthPx(value.split(/\s+(?![^(]*\))/)[0]!);
}

const inFlow = (element: Element): boolean =>
  !/^(?:absolute|fixed)$/.test(own(element, "position")) &&
  own(element, "display") !== "none";

function heightOf(element: Element): number {
  const told = element.getAttribute("data-height");
  if (told !== null) return Number(told);
  const height = own(element, "height");
  if (height !== "" && !/^(?:auto|100%|fit-content)$/.test(height)) {
    return Math.max(0, lengthPx(height));
  }
  return [...element.children]
    .filter(inFlow)
    .reduce(
      (total, child) => total + heightOf(child),
      padding(element, "top") + padding(element, "bottom"),
    );
}

function topOf(element: Element): number {
  const sheet = sheetOf(element);
  if (sheet === null) return 0;
  if (element === sheet) {
    const bottom = own(element, "bottom");
    if (bottom === "auto") return lengthPx(own(element, "top"));
    return window.innerHeight - lengthPx(bottom) - heightOf(element);
  }
  const parent = element.parentElement!;
  let top = topOf(parent) + padding(parent, "top");
  for (const each of parent.children) {
    if (each === element) break;
    if (inFlow(each)) top += heightOf(each);
  }
  return top;
}

/** Where an element is in the window, in pixels from its top. */
export function boxOf(element: Element): {
  top: number;
  bottom: number;
  height: number;
} {
  const top = topOf(element);
  const height = heightOf(element);
  return { top, bottom: top + height, height };
}

const rectOf = (element: Element): DOMRect => {
  if (sheetOf(element) === null) return new DOMRect(0, 0, 0, 0);
  const { top, height } = boxOf(element);
  return new DOMRect(8, top, window.innerWidth - 16, height);
};

// The measuring of a browser -------------------------------------------------

class FakeResizeObserver {
  static all = new Set<FakeResizeObserver>();
  /** The height last told, or null before the first time. */
  private seen = new Map<Element, number | null>();
  constructor(private callback: ResizeObserverCallback) {
    FakeResizeObserver.all.add(this);
  }
  observe(element: Element): void {
    this.seen.set(element, null);
  }
  unobserve(element: Element): void {
    this.seen.delete(element);
  }
  disconnect(): void {
    this.seen.clear();
  }
  deliver(): boolean {
    const entries: ResizeObserverEntry[] = [];
    for (const [element, last] of this.seen) {
      const rect = rectOf(element);
      if (rect.height === last) continue;
      this.seen.set(element, rect.height);
      const size = [{ blockSize: rect.height, inlineSize: rect.width }];
      const inner =
        rect.height - padding(element, "top") - padding(element, "bottom");
      entries.push({
        target: element,
        contentRect: new DOMRect(0, 0, rect.width, inner),
        borderBoxSize: size,
        contentBoxSize: [{ blockSize: inner, inlineSize: rect.width }],
        devicePixelContentBoxSize: size,
      });
    }
    if (entries.length > 0) this.callback(entries, this);
    return entries.length > 0;
  }
}

/** The browser's next frame: tells observers of the sizes that changed. */
export function frame(): void {
  for (let round = 0; round < 5; round += 1) {
    let told = false;
    act(() => {
      for (const each of FakeResizeObserver.all) told = each.deliver() || told;
    });
    if (!told) return;
  }
  throw new Error("The sheet keeps changing the size it observes");
}

let restore: (() => void)[] = [];

/** Call after `installDevice`; `removeLayout` after the test. */
export function installLayout(inset = 0): void {
  insetBottom = inset;
  const define = (on: object, name: string, change: PropertyDescriptor) => {
    const before = Object.getOwnPropertyDescriptor(on, name);
    Object.defineProperty(on, name, { configurable: true, ...change });
    restore.push(() => {
      if (before) Object.defineProperty(on, name, before);
      else Reflect.deleteProperty(on, name);
    });
  };
  define(Element.prototype, "getBoundingClientRect", {
    writable: true,
    value(this: Element) {
      return rectOf(this);
    },
  });
  for (const name of ["offsetHeight", "clientHeight", "scrollHeight"]) {
    define(HTMLElement.prototype, name, {
      get(this: HTMLElement) {
        // `installDevice` gives the root element its own `clientHeight`.
        return Math.round(rectOf(this).height);
      },
    });
  }
  define(HTMLElement.prototype, "offsetTop", {
    get(this: HTMLElement) {
      const sheet = sheetOf(this);
      if (sheet === null) return 0;
      return Math.round(topOf(this) - (this === sheet ? 0 : topOf(sheet)));
    },
  });
  define(window, "ResizeObserver", {
    writable: true,
    value: FakeResizeObserver,
  });

  const real = window.getComputedStyle;
  const computed = (element: Element, name: string): string | null => {
    if (sheetOf(element) === null) return null;
    if (name.startsWith("--")) return withInsets(own(element, name));
    if (name === "height") return `${heightOf(element)}px`;
    const side = /^padding-?(top|bottom)$/i.exec(name)?.[1]?.toLowerCase();
    if (side !== undefined) {
      return `${padding(element, side as "top" | "bottom")}px`;
    }
    if (name !== "bottom") return null;
    const bottom = own(element, "bottom");
    return bottom === "" || bottom === "auto"
      ? "auto"
      : `${lengthPx(bottom)}px`;
  };
  define(window, "getComputedStyle", {
    writable: true,
    value(element: Element, pseudo?: string | null) {
      return new Proxy(real.call(window, element, pseudo), {
        get(target, name) {
          if (name === "getPropertyValue") {
            return (prop: string) =>
              computed(element, prop) ?? target.getPropertyValue(prop);
          }
          const answer =
            typeof name === "string" ? computed(element, name) : null;
          if (answer !== null) return answer;
          const value: unknown = Reflect.get(target, name, target);
          return typeof value === "function"
            ? (value as () => unknown).bind(target)
            : value;
        },
      });
    },
  });
}

export function removeLayout(): void {
  for (const undo of restore.reverse()) undo();
  restore = [];
  FakeResizeObserver.all.clear();
  known = new WeakMap();
  insetBottom = 0;
}
