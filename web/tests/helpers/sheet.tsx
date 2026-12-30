/**
 * Task 414: a phone or desktop window, a finger and a keyboard for the tests of
 * `components/ui/sheet.tsx`, and a reader of the styles its classes give it.
 * jsdom has no layout, `matchMedia` or pointer capture. The clock is fake, and
 * `event.timeStamp`, `performance.now()` and `Date.now()` run together.
 */
import { act, fireEvent } from "@testing-library/react";
import { existsSync } from "node:fs";
import postcss, { type AtRule, type Node, type Rule } from "postcss";
import type { ComponentType, ReactNode } from "react";
import { vi } from "vitest";
import { compileCss, resolveVars, rootVariables, timeMs } from "./design-css";
import { readWeb, webPath } from "./repo";

export type Position = "peek" | "half" | "full";
export const POSITIONS: readonly Position[] = ["peek", "half", "full"];

/** The contract: the props of `Sheet`. */
export interface SheetProps {
  label: string;
  position: Position;
  onPositionChange: (position: Position) => void;
  header: ReactNode;
  children: ReactNode;
  surface?: "background" | "card";
  onClose?: () => void;
  /** Pixels; 478 when left out. */
  halfHeight?: number;
  /** Pixels from the top of the window, from 900px up. */
  top?: number;
}

/** Loaded by path, so a missing file fails the tests and not the type check. */
export async function loadSheet(): Promise<ComponentType<SheetProps>> {
  const file = webPath("src/components/ui/sheet.tsx");
  if (!existsSync(file)) {
    throw new Error("Expected web/src/components/ui/sheet.tsx to exist");
  }
  const found = (await import(/* @vite-ignore */ file)) as {
    Sheet?: ComponentType<SheetProps>;
  };
  if (found.Sheet === undefined) throw new Error("sheet.tsx exports no Sheet");
  return found.Sheet;
}

// The window -----------------------------------------------------------------

export interface Device {
  width: number;
  height: number;
  reducedMotion: boolean;
}
export const PHONE: Device = { width: 390, height: 844, reducedMotion: false };
export const DESKTOP: Device = {
  width: 1440,
  height: 900,
  reducedMotion: false,
};

let device = PHONE;
let queries = new Set<() => void>();

/** Whether a media query holds; one this cannot read does not. */
export function mediaMatches(query: string, on: Device = device): boolean {
  return query.split(",").some((one) =>
    one
      .trim()
      .split(/\s+and\s+/i)
      .every((part) => {
        const not = /^not\s+/i.test(part);
        return partMatches(part.replace(/^not\s+/i, "").trim(), on) !== not;
      }),
  );
}

function partMatches(part: string, on: Device): boolean {
  if (/^(?:screen|all)$/i.test(part)) return true;
  const text = part.replace(/^\(\s*|\s*\)$/g, "").toLowerCase();
  if (text === "hover: hover" || text === "hover:hover") return true;
  const motion = /^prefers-reduced-motion(?:\s*:\s*(\S+))?$/.exec(text);
  if (motion) return (motion[1] === "no-preference") !== on.reducedMotion;
  const size =
    /^(?:(min|max)-width\s*:|width\s*(>=|<=|<|>))\s*([\d.]+)(px|r?em)$/.exec(
      text,
    );
  if (size === null) return false;
  const px = Number(size[3]) * (size[4] === "px" ? 1 : 16);
  const sign = size[2] ?? (size[1] === "min" ? ">=" : "<=");
  if (sign === ">=") return on.width >= px;
  if (sign === "<=") return on.width <= px;
  return sign === ">" ? on.width > px : on.width < px;
}

function applyDevice(next: Device): void {
  device = next;
  Object.assign(window, { innerWidth: next.width, innerHeight: next.height });
  for (const [name, value] of [
    ["clientWidth", next.width],
    ["clientHeight", next.height],
  ] as const) {
    Object.defineProperty(document.documentElement, name, {
      configurable: true,
      value,
    });
  }
}

let captured = new Map<number, Element>();

/** Call before each test; `removeDevice` after it. */
export function installDevice(next: Device = PHONE): void {
  vi.useFakeTimers();
  // React reads a `timeStamp` of 0 as none, so the page has been open a while.
  vi.advanceTimersByTime(5000);
  applyDevice(next);
  queries = new Set();
  captured = new Map();
  window.matchMedia = ((query: string) => {
    const listeners = new Set<(event: unknown) => void>();
    let last = mediaMatches(query);
    const list = {
      media: query,
      onchange: null as ((event: unknown) => void) | null,
      get matches() {
        return mediaMatches(query);
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      addListener: (fn: () => void) => listeners.add(fn),
      removeListener: (fn: () => void) => listeners.delete(fn),
      dispatchEvent: () => true,
    };
    queries.add(() => {
      const now = mediaMatches(query);
      if (now === last) return;
      last = now;
      const event = { type: "change", matches: now, media: query };
      list.onchange?.(event);
      for (const fn of [...listeners]) fn(event);
    });
    return list;
  }) as unknown as typeof window.matchMedia;
  Object.assign(Element.prototype, {
    setPointerCapture(this: Element, id: number) {
      captured.set(id, this);
    },
    releasePointerCapture(this: Element, id: number) {
      if (captured.get(id) === this) captured.delete(id);
    },
    hasPointerCapture(this: Element, id: number) {
      return captured.get(id) === this;
    },
  });
}

export function removeDevice(): void {
  vi.useRealTimers();
  for (const [from, names] of [
    [window, ["matchMedia"]],
    [document.documentElement, ["clientWidth", "clientHeight"]],
    [
      Element.prototype,
      ["setPointerCapture", "releasePointerCapture", "hasPointerCapture"],
    ],
  ] as const) {
    for (const name of names) Reflect.deleteProperty(from, name);
  }
}

/** Turns the phone, drags the window's edge or changes the setting. */
export function changeDevice(change: Partial<Device>): void {
  act(() => {
    applyDevice({ ...device, ...change });
    for (const update of [...queries]) update();
    window.dispatchEvent(new Event("resize"));
  });
}

export function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

// The finger -----------------------------------------------------------------

export interface Pointer {
  pointerId?: number;
  isPrimary?: boolean;
  pointerType?: string;
  button?: number;
}

/** One pointer event, sent where a browser sends it: to who captured it. */
export function point(
  type: "down" | "move" | "up" | "cancel",
  target: Element,
  clientY: number,
  pointer: Pointer = {},
): void {
  const { pointerId = 1, button = 0 } = pointer;
  const send = (name: string, to: Element): void => {
    const event = new PointerEvent(name, {
      bubbles: true,
      cancelable: name !== "pointercancel",
      pointerId,
      isPrimary: pointer.isPrimary ?? true,
      pointerType: pointer.pointerType ?? "touch",
      button: type === "move" ? -1 : button,
      buttons: type === "down" || type === "move" ? (button === 2 ? 2 : 1) : 0,
      clientX: 195,
      clientY,
      screenX: 195,
      screenY: clientY,
    });
    Object.defineProperty(event, "timeStamp", { value: performance.now() });
    fireEvent(to, event);
  };
  const to = captured.get(pointerId) ?? target;
  send(`pointer${type}`, to);
  if (type === "up" || type === "cancel") {
    const holder = captured.get(pointerId);
    captured.delete(pointerId);
    if (holder !== undefined) send("lostpointercapture", holder);
  }
}

const START = 400;

/** Moves an already pressed finger; `up` is in pixels up from the press. */
export function moveTo(
  target: Element,
  from: number,
  up: number,
  { ms = 2000, steps = 20 } = {},
  pointer: Pointer = {},
): void {
  for (let step = 1; step <= steps; step += 1) {
    wait(ms / steps);
    point(
      "move",
      target,
      START - (from + ((up - from) * step) / steps),
      pointer,
    );
  }
}

export const press = (target: Element, pointer: Pointer = {}): void =>
  point("down", target, START, pointer);

/**
 * Lets go, and sends the click that follows. After a tap it goes to whoever
 * captured the pointer, as in Chromium; after a drag to the part first pressed,
 * which is still under the finger, as browsers that ignore the capture do.
 */
export function release(
  target: Element,
  up: number,
  pointer: Pointer = {},
): void {
  const holder = captured.get(pointer.pointerId ?? 1);
  const clicked = up === 0 ? (holder ?? target) : target;
  point("up", target, START - up, pointer);
  if ((pointer.button ?? 0) === 0) fireEvent.click(clicked, { detail: 1 });
}

/** Two seconds of moving, then a rest: the finger has no speed at the end. */
export function slowDrag(target: Element, up: number, pointer?: Pointer): void {
  press(target, pointer);
  moveTo(target, 0, up, {}, pointer);
  wait(300);
  point("move", target, START - up, pointer);
  wait(100);
  release(target, up, pointer);
}

/** About 1px each millisecond, let go while moving. */
export function flick(target: Element, up: number): void {
  press(target);
  moveTo(target, 0, up, { ms: Math.abs(up), steps: 5 });
  release(target, up);
}

export function tap(target: Element): void {
  press(target);
  wait(60);
  release(target, 0);
}

/** A key on a focused button, with the click that a browser makes of it. */
export function pressKey(target: Element, key: string): boolean {
  const code = key === " " ? "Space" : key;
  const down = fireEvent.keyDown(target, { key, code });
  if (key === "Enter" && down) fireEvent.click(target, { detail: 0 });
  const up = fireEvent.keyUp(target, { key, code });
  if (key === " " && down && up) fireEvent.click(target, { detail: 0 });
  return down;
}

// The styles -----------------------------------------------------------------

/** The app's stylesheet with every class now in the document. */
export async function documentCss(): Promise<string> {
  const names = [...document.body.querySelectorAll("*")].flatMap((each) => [
    ...each.classList,
  ]);
  return compileCss(readWeb("src/app/globals.css"), [...new Set(names)]);
}

/** Whether the rules around a declaration reach this element, on this device. */
function reaches(node: Node, element: Element): boolean {
  const chain: (Rule | AtRule)[] = [];
  let parent = node.parent as Node | undefined;
  while (parent !== undefined && parent.type !== "root") {
    chain.unshift(parent as Rule | AtRule);
    parent = parent.parent as Node | undefined;
  }
  let selector = "";
  for (const each of chain) {
    if (each.type === "rule") {
      const own = (each as Rule).selector;
      if (selector === "") selector = own;
      else if (own.includes("&")) {
        selector = own.replaceAll("&", `:is(${selector})`);
      } else selector = `:is(${selector}) :is(${own})`;
    } else {
      const { name, params } = each as AtRule;
      if (name === "media" && !mediaMatches(params)) return false;
      if (!["media", "layer", "supports"].includes(name)) return false;
    }
  }
  try {
    return selector !== "" && element.matches(selector);
  } catch {
    return false;
  }
}

/** The value a property gets from the classes or `style`, or "". */
export function styleOf(css: string, element: Element, prop: string): string {
  let plain = "";
  let important = "";
  const own = new Map(rootVariables(css));
  postcss.parse(css).walkDecls((declaration) => {
    const { prop: name, value } = declaration;
    if (name !== prop && !name.startsWith("--")) return;
    if (!reaches(declaration, element)) return;
    if (name !== prop) own.set(name, value);
    else if (declaration.important) important = value;
    else plain = value;
  });
  postcss
    .parse(`a{${element.getAttribute("style") ?? ""}}`)
    .walkDecls(({ prop: name, value }) => {
      if (name === prop) plain = value;
      else if (name.startsWith("--")) own.set(name, value);
    });
  const value = important || plain;
  return value === "" ? "" : resolveVars(value, own);
}

/** How long a change of the element takes, in milliseconds; 0 for at once. */
export function transitionMs(css: string, element: Element): number {
  const short = styleOf(css, element, "transition");
  const property = styleOf(css, element, "transition-property");
  if (short === "none" || property === "none") return 0;
  const long = styleOf(css, element, "transition-duration");
  const times = (long || short)
    .split(/[\s,]+/)
    .map(timeMs)
    .filter((time) => time !== null);
  if (short === "" && property === "") return 0;
  return Math.max(0, ...(long ? times : times.slice(0, 1)));
}
