// A recording 2D canvas for the cafe pins (task 456); jsdom has none. It keeps
// which colours were painted and how large the round shapes are, in px of the
// image. It draws nothing: what a pin looks like is for a real browser.
//
// The pixels `getImageData` answers carry a number that leads back to the
// painting, so `paintingOf` still finds it when the component copied the data.
// A 1 x 1 canvas answers its real pixel, as the component reads colours there.
import type { StyleImage } from "./fake-maplibre";

export interface Painting {
  /** Every colour filled or stroked, as `#rrggbb`. */
  colours: Set<string>;
  /** Across the largest round shape with its line, in px of the image. */
  across: number;
}

type Rgb = [number, number, number];

/** `#rrggbb` or `rgb(a)` as bytes; null for what a canvas would ignore. */
function bytes(colour: unknown): Rgb | null {
  const text = String(colour).trim();
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text);
  if (hex !== null) {
    return hex.slice(1).map((part) => Number.parseInt(part, 16)) as Rgb;
  }
  const rgb = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/i.exec(text);
  return rgb === null ? null : (rgb.slice(1).map(Number) as Rgb);
}

/** A colour as `#rrggbb`, to compare a token with what was painted. */
export function hexOf(colour: unknown): string {
  const rgb = bytes(colour);
  if (rgb === null) throw new Error(`Cannot read the colour "${colour}"`);
  return `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

const paintings: Painting[] = [];

/** The painting an image was made from; fails when no canvas made it. */
export function paintingOf(image: StyleImage): Painting {
  const [a = 0, b = 0] = [image.data[0], image.data[1]];
  const painting = paintings[a * 256 + b - 1];
  if (painting === undefined) {
    throw new Error("The image was not read from a 2D canvas");
  }
  return painting;
}

/** What goes wrong with every canvas larger than 1 x 1. */
export type CanvasFault =
  "no context" | "getContext throws" | "painting throws" | "reading throws";

let fault: CanvasFault | null = null;

export function breakCanvas(kind: CanvasFault | null): void {
  fault = kind;
}

/** Records the radii of a path; the text of an SVG path counts its arcs. */
class RecordingPath {
  radii: number[] = [];

  constructor(from?: string | RecordingPath) {
    if (from instanceof RecordingPath) this.radii = [...from.radii];
    else if (from !== undefined) {
      for (const [, radius] of from.matchAll(/a\s*(\d*\.?\d+)/gi)) {
        this.radii.push(Number(radius));
      }
    }
  }
  arc(_x: number, _y: number, radius: number): void {
    this.radii.push(radius);
  }
  ellipse(_x: number, _y: number, rx: number, ry: number): void {
    this.radii.push(Math.max(rx, ry));
  }
  addPath(path: RecordingPath): void {
    this.radii.push(...path.radii);
  }
  moveTo(): void {}
  lineTo(): void {}
  arcTo(): void {}
  rect(): void {}
  roundRect(): void {}
  quadraticCurveTo(): void {}
  bezierCurveTo(): void {}
  closePath(): void {}
}

interface Pen {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  scale: number;
}

function newContext(canvas: HTMLCanvasElement): unknown {
  const fresh = (): Painting => ({ colours: new Set(), across: 0 });
  let painting = fresh();
  let pen: Pen = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    scale: 1,
  };
  let saved: Pen[] = [];
  /** Radii of the current path, in px of the image. */
  let radii: number[] = [];
  let last: Rgb = [0, 0, 0];
  const isPin = () => canvas.width > 1 || canvas.height > 1;

  const paint = (colour: unknown, shapes: number[], line: number): void => {
    if (fault === "painting throws" && isPin()) {
      throw new Error("The canvas cannot paint");
    }
    last = bytes(colour)!;
    painting.colours.add(hexOf(colour));
    const widest = Math.max(0, ...shapes);
    if (widest > 0) {
      painting.across = Math.max(painting.across, 2 * widest + line);
    }
  };
  const shapesOf = (path: unknown): number[] =>
    path instanceof RecordingPath
      ? path.radii.map((radius) => radius * pen.scale)
      : radii;

  const methods: Record<string, unknown> = {
    canvas,
    save: () => void saved.push({ ...pen }),
    restore: () => void (pen = saved.pop() ?? pen),
    scale: (x: number) => void (pen.scale *= Math.abs(x)),
    transform: (a: number, b: number) => void (pen.scale *= Math.hypot(a, b)),
    setTransform: (a: number | { a: number; b: number } = 1, b = 0) =>
      void (pen.scale =
        typeof a === "number" ? Math.hypot(a, b) : Math.hypot(a.a, a.b)),
    resetTransform: () => void (pen.scale = 1),
    beginPath: () => void (radii = []),
    arc: (_x: number, _y: number, radius: number) =>
      void radii.push(radius * pen.scale),
    ellipse: (_x: number, _y: number, rx: number, ry: number) =>
      void radii.push(Math.max(rx, ry) * pen.scale),
    fill: (path?: unknown) => paint(pen.fillStyle, shapesOf(path), 0),
    stroke: (path?: unknown) =>
      paint(pen.strokeStyle, shapesOf(path), pen.lineWidth * pen.scale),
    fillRect: () => paint(pen.fillStyle, [], 0),
    strokeRect: () => paint(pen.strokeStyle, [], 0),
    fillText: () => paint(pen.fillStyle, [], 0),
    strokeText: () => paint(pen.strokeStyle, [], 0),
    clearRect: () => void (painting = fresh()),
    createImageData: (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let at = 0; at < data.length; at += 4) data.set([...last, 255], at);
      if (isPin()) {
        if (fault === "reading throws") {
          throw new DOMException("The canvas cannot be read", "SecurityError");
        }
        paintings.push({ ...painting, colours: new Set(painting.colours) });
        data.set([paintings.length >> 8, paintings.length & 255], 0);
      }
      return { width, height, data, colorSpace: "srgb" };
    },
  };

  // A new size empties a canvas and its pen, as in a browser.
  for (const side of ["width", "height"] as const) {
    let size = canvas[side];
    Object.defineProperty(canvas, side, {
      configurable: true,
      get: () => size,
      set: (value: number) => {
        size = Math.trunc(value);
        painting = fresh();
        saved = [];
        radii = [];
        pen = {
          fillStyle: "#000000",
          strokeStyle: "#000000",
          lineWidth: 1,
          scale: 1,
        };
      },
    });
  }

  return new Proxy(methods, {
    get(target, key: string) {
      if (key in pen && key !== "scale") return pen[key as keyof Pen];
      return key in target ? target[key] : () => undefined;
    },
    set(_target, key, value) {
      // A browser ignores a colour it cannot read.
      if (key === "fillStyle" || key === "strokeStyle") {
        if (bytes(value) !== null) pen[key] = value;
      } else if (key === "lineWidth") pen.lineWidth = Number(value);
      return true;
    },
  });
}

/** Gives jsdom the recording canvas and `Path2D`; answers how to undo it. */
export function installPinCanvas(): () => void {
  const { getContext } = HTMLCanvasElement.prototype;
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  HTMLCanvasElement.prototype.getContext = function recording(
    this: HTMLCanvasElement,
    kind: string,
  ) {
    if (kind !== "2d") return null;
    if (this.width > 1 || this.height > 1) {
      if (fault === "no context") return null;
      if (fault === "getContext throws") throw new Error("No canvas");
    }
    if (!contexts.has(this)) contexts.set(this, newContext(this));
    return contexts.get(this);
  } as unknown as typeof getContext;
  const globals = globalThis as { Path2D?: unknown };
  const before = globals.Path2D;
  globals.Path2D = RecordingPath;
  return () => {
    HTMLCanvasElement.prototype.getContext = getContext;
    globals.Path2D = before;
    breakCanvas(null);
  };
}
