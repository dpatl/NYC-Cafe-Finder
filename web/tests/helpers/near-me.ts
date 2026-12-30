// The browser's location, and reading the "Near me" chip, its line and its dot
// (task 458). Test-only.
//
// jsdom has no `navigator.geolocation` and no `isSecureContext`. The fake writes
// down every request and answers none: the test does, with `allow` or `refuse`.
// How the dot is drawn is open: `dotsOn` finds a MapLibre `Marker`, and a
// feature of a GeoJSON source that is not clustered and has a layer.
import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { fake, type FakeMap, type LayerSpec } from "./fake-maplibre";
import { chips } from "./home-chips";
import { textOf } from "./home-page";
import type { Point } from "./home-screen";

interface Asked {
  method: "getCurrentPosition" | "watchPosition";
  options: PositionOptions | undefined;
  success: PositionCallback;
  error: PositionErrorCallback | null | undefined;
}

/** Every request since `installLocation`, in order. */
export const asked: Asked[] = [];

/** When set, asking throws it. */
let fault: Error | null = null;

/** Never to be shown to a visitor. */
export const BROWSER_MESSAGE = "User denied Geolocation (raw browser text)";

const ask =
  (method: Asked["method"]) =>
  (
    success: PositionCallback,
    error?: PositionErrorCallback | null,
    options?: PositionOptions,
  ): number => {
    asked.push({ method, options, success, error });
    if (fault !== null) throw fault;
    return asked.length;
  };

const geolocation = {
  getCurrentPosition: ask("getCurrentPosition"),
  watchPosition: ask("watchPosition"),
  clearWatch: () => undefined,
};

/** A browser that can give a location, on a page that may ask for it. */
export function installLocation(
  value: unknown = geolocation,
  secure = true,
): void {
  asked.length = 0;
  fault = null;
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value,
  });
  vi.stubGlobal("isSecureContext", secure);
}

/** As jsdom is: `"geolocation" in navigator` is false. */
export function removeLocation(): void {
  Reflect.deleteProperty(navigator, "geolocation");
}

export function breakLocation(error: Error): void {
  fault = error;
}

const position = ([longitude, latitude]: Point): GeolocationPosition => {
  const coords = {
    latitude,
    longitude,
    accuracy: 20,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
  };
  return {
    coords: { ...coords, toJSON: () => coords },
    timestamp: Date.now(),
    toJSON: () => ({ coords }),
  };
};

/** The browser answers a request, the last one unless told, with this place. */
export async function allow(place: Point, request = asked.at(-1)) {
  if (request === undefined) throw new Error("No location was asked for");
  await act(async () => request.success(position(place)));
}

export const REFUSED = 1;
export const UNAVAILABLE = 2;
export const TIMED_OUT = 3;

/** The browser answers with an error code. */
export async function refuse(code: number, request = asked.at(-1)) {
  if (request === undefined) throw new Error("No location was asked for");
  await act(async () =>
    request.error?.({
      code,
      message: BROWSER_MESSAGE,
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    }),
  );
}

// The chip and its line ------------------------------------------------------

/** The last chip of the row; its text changes while it waits. */
export function nearChip(root: ParentNode): HTMLButtonElement {
  const last = chips(root).at(-1);
  if (last === undefined) throw new Error("There are no chips");
  return last as HTMLButtonElement;
}

export const isOn = (root: ParentNode): boolean =>
  nearChip(root).getAttribute("aria-pressed") === "true";

/**
 * Presses "Near me". A real browser takes the focus from a button that becomes
 * `disabled`; jsdom does not, so it is done here.
 */
export async function pressNear(root: ParentNode): Promise<void> {
  const chip = nearChip(root);
  if (!/near me/i.test(textOf(chip))) {
    throw new Error(`The last chip is "${textOf(chip)}", not "Near me"`);
  }
  chip.focus();
  fireEvent.click(chip);
  await act(async () => Promise.resolve());
  if (chip.disabled) chip.blur();
}

/** What is wrong with a chip that should be off and ready; [] when nothing. */
export function notReady(root: ParentNode): string[] {
  const chip = nearChip(root);
  return [
    textOf(chip) === "Near me" ? "" : `says "${textOf(chip)}"`,
    isOn(root) ? "is on" : "",
    chip.disabled || chip.getAttribute("aria-disabled") === "true"
      ? "is disabled"
      : "",
    chip.getAttribute("aria-busy") === "true" ? "is busy" : "",
  ].filter((problem) => problem !== "");
}

/** The parts of the page whose changes a screen reader says politely. */
export const politeRegions = (): Element[] =>
  [...document.querySelectorAll('[aria-live], [role="status"], output')].filter(
    (each) => (each.getAttribute("aria-live") ?? "polite") === "polite",
  );

const about = /location|neighbou?rhood/i;

/** The regions that say something about the location. */
export const locationRegions = (): Element[] =>
  politeRegions().filter(
    (each) =>
      about.test(textOf(each)) &&
      !politeRegions().some((other) => other !== each && each.contains(other)),
  );

/** What the page says about the location. */
export const locationLines = (): string[] => locationRegions().map(textOf);

export const CENTRED = /cent(?:er|r)ed (?:on|at|around) your location/i;
export const INSTEAD = /search\b.*\bneighbou?rhood\b.*\binstead/i;

// The dot --------------------------------------------------------------------

interface Geo {
  type?: string;
  features?: Geo[];
  geometry?: Geo;
  coordinates?: unknown;
}

function pointsIn(data: unknown): Point[] {
  const geo = (data ?? {}) as Geo;
  if (geo.type === "Point") return [geo.coordinates as Point];
  if (geo.type === "Feature") return pointsIn(geo.geometry);
  return (geo.features ?? []).flatMap(pointsIn);
}

/** The ids of the sources a dot can be in, with no cafe selected. */
const dotSources = (map: FakeMap): string[] =>
  [...map.sources]
    .filter(
      ([id, { spec, data }]) =>
        spec.type === "geojson" &&
        spec.cluster !== true &&
        pointsIn(data).length > 0 &&
        map.layers.some(({ source }) => source === id),
    )
    .map(([id]) => id);

const markersOn = (map: FakeMap) =>
  fake.markers.filter((marker) => marker.map === map && marker.place !== null);

/** The places of the "you are here" dots; no cafe may be selected. */
export const dotsOn = (map: FakeMap): Point[] => [
  ...markersOn(map).map(({ place }) => place!),
  ...dotSources(map).flatMap((id) => pointsIn(map.sources.get(id)!.data)),
];

/** How a layer looks to an eye that sees no colour. */
function lookOf({ type, layout, paint }: LayerSpec): string {
  const shape = Object.entries({ ...layout, ...paint })
    .filter(([name]) => !name.includes("color"))
    .sort(([one], [other]) => one.localeCompare(other));
  return JSON.stringify([type, shape]);
}

/** Without colours: the layers of the dot, and those of everything else. */
export function looks(map: FakeMap): { dot: string[]; others: string[] } {
  const own = dotSources(map);
  const isDot = ({ source }: LayerSpec) => own.includes(source ?? "");
  return {
    dot: [
      ...markersOn(map).map(() => "an HTML marker"),
      ...map.layers.filter(isDot).map(lookOf),
    ],
    others: map.layers.filter((layer) => !isDot(layer)).map(lookOf),
  };
}
