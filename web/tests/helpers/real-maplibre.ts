// The real `maplibre-gl` in jsdom, for what a hand does to the map (task 505).
// Test-only. The fake map has no gestures; here MapLibre's own handlers read
// real DOM events and move its real camera.
//
// Nothing is drawn: WebGL is a stub that answers every call, the worker never
// answers, and every style is an empty one, so nothing goes to the network.
// jsdom has no layout: a test gives the container a size (`installScreen`).
import { act } from "@testing-library/react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { vi } from "vitest";

// jsdom has none. Not undone: MapLibre looks for it some time after it starts.
globalThis.ImageData ??= class {} as unknown as typeof ImageData;

/** Every real map made through `realMaplibre`, in order. */
export const realMaps: MapLibreMap[] = [];

/** What `vi.mock("maplibre-gl", ...)` returns: the real one, keeping its maps. */
export function realMaplibre(
  real: typeof import("maplibre-gl"),
): typeof import("maplibre-gl") {
  class KeptMap extends real.Map {
    constructor(options: ConstructorParameters<typeof real.Map>[0]) {
      super(options);
      realMaps.push(this);
    }
  }
  return { ...real, Map: KeptMap };
}

/** A WebGL context where everything works and nothing is drawn. */
function stubContext(): unknown {
  const answer = (name: string): unknown => {
    if (name === "getExtension") return null;
    if (name === "getSupportedExtensions") return [];
    if (name === "getParameter") return 16;
    if (/^get\w+Parameter$/.test(name)) return 1;
    if (name === "getShaderInfoLog" || name === "getProgramInfoLog") return "";
    if (/^create|^getContextAttributes$/.test(name)) return {};
    return 0;
  };
  return new Proxy(
    {},
    {
      get: (_target, name) => {
        if (typeof name !== "string") return undefined;
        return /^[A-Z\d_]+$/.test(name) ? name.length : () => answer(name);
      },
    },
  );
}

/** Call before each test; undone by `restoreAllMocks` and `unstubAllGlobals`. */
export function installRealMap(): void {
  realMaps.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((
    kind: string,
  ) =>
    kind.startsWith("webgl")
      ? stubContext()
      : null) as HTMLCanvasElement["getContext"]);
  vi.stubGlobal(
    "Worker",
    class {
      postMessage() {}
      addEventListener() {}
      removeEventListener() {}
      terminate() {}
    },
  );
  const style = JSON.stringify({ version: 8, sources: {}, layers: [] });
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(style, { headers: { "content-type": "application/json" } }),
    ),
  );
}

// A hand on the map ----------------------------------------------------------

type Spot = readonly [x: number, y: number];

const wait = (ms: number) =>
  act(async () => void (await new Promise((done) => setTimeout(done, ms))));

/** MapLibre reads events at once and moves its camera in the next frame. */
const frame = () => wait(40);

/** Until the map has come to rest, also after the swing of a gesture. */
async function rest(map: MapLibreMap): Promise<void> {
  await frame();
  for (let i = 0; i < 100 && map.isMoving(); i += 1) await frame();
  if (map.isMoving()) throw new Error("The map does not come to rest");
}

function touch(map: MapLibreMap, type: string, spots: readonly Spot[]): void {
  const target = map.getCanvas();
  const all = spots.map(([clientX, clientY], identifier) => ({
    identifier,
    target,
    clientX,
    clientY,
  }));
  const left = type === "touchend" ? [] : all;
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    touches: left,
    targetTouches: left,
    changedTouches: all,
  });
  target.dispatchEvent(event);
}

/** Fingers go down at the first spots, along the others, and up. */
export async function fingers(
  map: MapLibreMap,
  ...steps: readonly (readonly Spot[])[]
): Promise<void> {
  touch(map, "touchstart", steps[0]!);
  await frame();
  for (const spots of steps.slice(1)) {
    touch(map, "touchmove", spots);
    await frame();
  }
  touch(map, "touchend", steps.at(-1)!);
  await rest(map);
}

/** The mouse goes down at the first spot, along the others, and up. */
export async function mouse(
  map: MapLibreMap,
  { right = false, ctrlKey = false },
  ...steps: readonly Spot[]
): Promise<void> {
  const button = right ? 2 : 0;
  const send = (type: string, [x, y]: Spot, buttons: number) =>
    map.getCanvas().dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button,
        buttons,
        ctrlKey,
        clientX: x,
        clientY: y,
      }),
    );
  send("mousedown", steps[0]!, right ? 2 : 1);
  await frame();
  for (const spot of steps.slice(1)) {
    send("mousemove", spot, right ? 2 : 1);
    await frame();
  }
  send("mouseup", steps.at(-1)!, 0);
  await rest(map);
}

const KEYS = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

export type Arrow = keyof typeof KEYS;
export const ARROWS = Object.keys(KEYS) as Arrow[];

/** An arrow key on the focused map. */
export async function arrow(
  map: MapLibreMap,
  key: Arrow,
  shiftKey = false,
): Promise<void> {
  const event = new KeyboardEvent("keydown", {
    key,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  // MapLibre reads the old `keyCode`, which the constructor does not take.
  Object.defineProperty(event, "keyCode", { value: KEYS[key] });
  map.getCanvas().dispatchEvent(event);
  await rest(map);
}
