// The ways on that the home list offers when few or no cafes are in view (task
// 457), and what they should be, worked out from the rows and from where the
// map stands. Test-only.
//
// Only `matches`, `chipsOn` and `turnOff` of lib/home/home-state.ts are used,
// which have tests of their own; what is in view, how far a cafe is and how
// many a filter costs are worked out here.
import { chipsOn, matches, turnOff } from "@/lib/home/home-state";
import type { HomeState } from "@/lib/home/home-state";
import type { HomeCafe } from "@/lib/home/home-cafes";
import type { FakeMap } from "./fake-maplibre";
import { FIXED_LABELS } from "./home-chips";
import { listSheet, textOf } from "./home-page";
import { uncovered, type Point } from "./home-screen";

export const NONE_HERE = "No matches here.";
export const NO_CAFES_HERE = "No cafes here.";
/** Smoke looks for these words too. */
export const NONE_ANYWHERE = "No cafes match";
export const BACK = "Back to New York cafes";
export const CLEAR_ALL = "Clear all";
/** A filter costs a cafe its place only because nothing is confirmed. */
export const CLAIMS =
  /no info on|\bhas no wi-?fi|\bhas no (?:outlets|seats|laptops)|closed|\black(?:s|ing)?\b|(?:does not|doesn[’']t|do not|don[’']t) have\b/i;

// Reading --------------------------------------------------------------------

/** What a screen reader calls it. */
const nameOf = (each: Element): string =>
  (each.getAttribute("aria-label") ?? textOf(each)).replace(/\s+/g, " ").trim();

/** The button that shows or hides the matches without a place (task 453). */
export const TOGGLE = /^(?:Show|Hide) (?:it|them)$/;

/** The part of the list under the header. */
export function listContent(root: ParentNode): HTMLElement {
  const sheet = listSheet(root).cloneNode(true) as HTMLElement;
  sheet.querySelector('[data-slot="sheet-grab"]')!.parentElement!.remove();
  return sheet;
}

/** Every button and link of the list but rows, paging, the toggle and Owner. */
export function offers(root: ParentNode): HTMLElement[] {
  const sheet = listSheet(root);
  const header = sheet.querySelector('[data-slot="sheet-grab"]')!.parentElement;
  return [...sheet.querySelectorAll<HTMLElement>("button, a[href]")].filter(
    (each) =>
      !header!.contains(each) &&
      !/^\/cafes(?:\/|$)/.test(each.getAttribute("href") ?? "") &&
      !/^Show 30 more$/.test(nameOf(each)) &&
      !TOGGLE.test(nameOf(each)),
  );
}

export const offerNames = (root: ParentNode): string[] =>
  offers(root).map(nameOf);

export function toggle(root: ParentNode): HTMLElement | null {
  const all = [...listSheet(root).querySelectorAll<HTMLElement>("button")];
  return all.find((each) => TOGGLE.test(nameOf(each))) ?? null;
}

export interface Drop {
  /** The chip's text, without "Name: " or quotes. */
  label: string;
  count: number;
}

const bare = (label: string) => label.replace(/^(?:Name: )?[“"]?/, "");

/**
 * "Drop Wi-Fi (12)": the chip's text, then the number. The signs between them,
 * and what is said after the number, are left open.
 */
export function readDrop(name: string): Drop | null {
  const found = /^Drop (.*[^\d,])([\d,]+)\D*$/.exec(name);
  if (found === null) return null;
  const label = bare(found[1]!);
  // "Drop Wi-Fi12" would be read out as one word.
  if (/[\p{L}\p{N}]$/u.test(label)) return null;
  return {
    label: label.replace(/[^\p{L}\p{N}]+$/u, ""),
    count: Number(found[2]!.replaceAll(",", "")),
  };
}

export const drops = (root: ParentNode): Drop[] =>
  offerNames(root)
    .filter((name) => name.startsWith("Drop "))
    .map((name) => {
      const drop = readDrop(name);
      if (drop === null) throw new Error(`Cannot read "${name}"`);
      return drop;
    });

/** The one offer that starts so. */
export function offer(root: ParentNode, start: string): HTMLElement {
  const found = offers(root).filter((each) => nameOf(each).startsWith(start));
  if (found.length !== 1) {
    throw new Error(
      `Expected one "${start}", found: ${offerNames(root).join(" | ") || "no offers"}`,
    );
  }
  return found[0]!;
}

export const NEAREST = "Show the nearest";

/** How many "Show the nearest N" says; null without that button. */
export function nearestCount(root: ParentNode): number | null {
  const name = offerNames(root).find((each) => each.startsWith(NEAREST));
  if (name === undefined) return null;
  const found = /\d+/.exec(name);
  // One alone may be worded without a number.
  return found === null ? 1 : Number(found[0]);
}

// What is expected -----------------------------------------------------------

type Mapped = HomeCafe & { latitude: number; longitude: number };

export const mappedOf = (cafes: readonly HomeCafe[]): Mapped[] =>
  cafes.filter((cafe): cafe is Mapped => cafe.latitude !== null);

const corners = (map: FakeMap) => {
  const { left, top, right, bottom } = uncovered();
  return [map.unproject([left, top]), map.unproject([right, bottom])] as const;
};

/** The cafes in the part of the map that nothing covers. */
export function inView(
  map: FakeMap,
  cafes: readonly HomeCafe[],
): readonly Mapped[] {
  const [nw, se] = corners(map);
  return mappedOf(cafes).filter(
    ({ latitude, longitude }) =>
      latitude <= nw.lat &&
      latitude >= se.lat &&
      longitude >= nw.lng &&
      longitude <= se.lng,
  );
}

/** Metres over the ground (haversine). */
export function metres([lng1, lat1]: Point, [lng2, lat2]: Point): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) *
      Math.cos(lat2 * rad) *
      Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

/** The place in the middle of the part of the map that nothing covers. */
export function middleOfView(map: FakeMap): Point {
  const { left, top, right, bottom } = uncovered();
  const { lng, lat } = map.unproject([(left + right) / 2, (top + bottom) / 2]);
  return [lng, lat];
}

const byDistance = (middle: Point, cafes: readonly HomeCafe[]) =>
  mappedOf(cafes)
    .map((cafe) => ({
      cafe,
      away: metres(middle, [cafe.longitude, cafe.latitude]),
    }))
    .sort((one, other) => one.away - other.away);

/** The nearest cafes on the map to the middle of the view, at most five. */
export const nearestTo = (middle: Point, cafes: readonly HomeCafe[]) =>
  byDistance(middle, cafes)
    .slice(0, 5)
    .map(({ cafe }) => cafe);

/**
 * Those of them that every good measure finds: real cafes can be a metre from
 * a tie for the fifth place, where a flat and a round earth differ.
 */
export function surelyNearestTo(middle: Point, cafes: readonly HomeCafe[]) {
  const all = byDistance(middle, cafes);
  const next = all[5]?.away ?? Infinity;
  return all
    .slice(0, 5)
    .filter(({ away }) => away < next * 0.99)
    .map(({ cafe }) => cafe);
}

export function boxOf(cafes: readonly Mapped[]) {
  const lngs = cafes.map(({ longitude }) => longitude);
  const lats = cafes.map(({ latitude }) => latitude);
  return {
    west: Math.min(...lngs),
    south: Math.min(...lats),
    east: Math.max(...lngs),
    north: Math.max(...lats),
  };
}

export interface Expected {
  message: string | null;
  /** N of "Show the nearest N"; null without it. */
  nearest: number | null;
  /** Every filter that would add cafes, most first; at most 3 are offered. */
  drops: Drop[];
  other: string[];
}

export const MESSAGES = [NONE_HERE, NO_CAFES_HERE, NONE_ANYWHERE];

export function expectedOffers(
  cafes: readonly HomeCafe[],
  state: HomeState,
  map: FakeMap,
): Expected {
  const found = matches(cafes, state);
  const pins = mappedOf(found);
  const here = inView(map, found).length;
  const { on, extra } = chipsOn(state);
  const filters = [
    ...FIXED_LABELS.filter(([key]) => key !== "open" && on[key]),
    ...extra.map(({ key, label }) => [key, label] as const),
  ];
  if (filters.length === 0) {
    const none = here === 0;
    return {
      message: none ? NO_CAFES_HERE : null,
      nearest: null,
      drops: [],
      other: none ? [BACK] : [],
    };
  }
  if (here > 2) return { message: null, nearest: null, drops: [], other: [] };
  const wouldAdd = filters
    .map(([key, label]) => ({
      label: bare(label),
      count: inView(map, matches(cafes, turnOff(state, key))).length,
    }))
    .filter(({ count }) => count > here)
    .sort((one, other) => other.count - one.count);
  const nowhere = found.length === 0;
  return {
    message: nowhere ? NONE_ANYWHERE : here === 0 ? NONE_HERE : null,
    nearest: pins.length > here ? Math.min(5, pins.length) : null,
    drops: wouldAdd,
    other: nowhere ? [CLEAR_ALL] : [],
  };
}

/** What is wrong with the offers of the list; [] when nothing. */
export function offerProblems(root: ParentNode, wanted: Expected): string[] {
  const found: string[] = [];
  const text = textOf(listContent(root));
  for (const message of MESSAGES) {
    const times = text.split(message).length - 1;
    const should = message === wanted.message ? 1 : 0;
    if (times !== should) found.push(`"${message}" ${times} times`);
  }
  if (CLAIMS.test(text)) found.push(`claims: ${CLAIMS.exec(text)![0]}`);
  const names = offerNames(root);
  if (nearestCount(root) !== wanted.nearest) {
    found.push(`nearest ${nearestCount(root)}, not ${wanted.nearest}`);
  }
  if (wanted.nearest !== null && !names[0]?.startsWith(NEAREST)) {
    found.push("Show the nearest is not first");
  }
  const shown = drops(root);
  // Equal counts may stand in any order, so the numbers and each label.
  const counts = wanted.drops.slice(0, 3).map(({ count }) => count);
  if (shown.map(({ count }) => count).join() !== counts.join()) {
    found.push(`drops ${JSON.stringify(shown)}, not ${counts.join()}`);
  }
  if (new Set(shown.map(({ label }) => label)).size !== shown.length) {
    found.push("a filter twice");
  }
  for (const { label, count } of shown) {
    const right = wanted.drops.some(
      (each) => each.label === label && each.count === count,
    );
    if (!right) found.push(`Drop ${label} ${count}`);
  }
  const other = names.filter(
    (name) => !name.startsWith("Drop ") && !name.startsWith(NEAREST),
  );
  if (other.join("|") !== wanted.other.join("|")) {
    found.push(`other: ${other.join("|") || "none"}, not ${wanted.other}`);
  }
  return found;
}
