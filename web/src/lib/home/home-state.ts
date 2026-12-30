// Task 454: which chips are on, how that is kept in the home page's address,
// and which cafes match. Pure, client safe, the input is not changed.

import {
  parseSearch,
  withoutChip,
  type Chip,
  type Wish,
} from "../search/parse";
import { cafeInPlaces, NEIGHBORHOODS } from "../search/places";
import { hasWords } from "../search/words";
import type { HomeCafe } from "./home-cafe";

/** The chips the address keeps, in its order. */
const STORED = ["wifi", "outlets", "quiet", "open"] as const;
const FIXED = [...STORED, "near"] as const;
const MAX_LENGTH = 200;

export type StoredChip = (typeof STORED)[number];
export type FixedChip = (typeof FIXED)[number];

export interface HomeState {
  q: string;
  /** Chips turned on by tapping. */
  with: readonly StoredChip[];
}

export interface ChipsOn {
  on: Record<FixedChip, boolean>;
  /** What the typed search says beyond the fixed chips. */
  extra: Chip[];
  negated: string[];
  /** "Open now" is asked for, but no hours are known. */
  hoursUnknown: boolean;
}

const stored = (values: readonly string[]) =>
  STORED.filter((chip) => values.includes(chip));

export function readHomeState(
  searchParams: Record<string, string | string[] | undefined>,
): HomeState {
  // A parameter given twice counts as not given.
  const one = (name: string) => {
    const value = searchParams[name];
    return typeof value === "string" ? value : "";
  };
  const q = one("q")
    .trim()
    .slice(0, MAX_LENGTH)
    // The first half of an emoji the cut went through.
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();
  return { q, with: stored(one("with").split(",")) };
}

export function homeStateHref(state: HomeState): string {
  const query = [
    state.q === "" ? "" : new URLSearchParams({ q: state.q }).toString(),
    // Known names only, so the commas need no escaping.
    state.with.length === 0 ? "" : `with=${stored(state.with).join(",")}`,
  ]
    .filter((part) => part !== "")
    .join("&");
  return query === "" ? "/" : `/?${query}`;
}

export function turnOn(state: HomeState, chip: StoredChip): HomeState {
  return { q: state.q, with: stored([...state.with, chip]) };
}

export function turnOff(state: HomeState, key: string): HomeState {
  const typed = parseSearch(state.q).chips.find((chip) => chip.key === key);
  return {
    q: typed ? withoutChip(state.q, typed) : state.q,
    with: state.with.filter((chip) => chip !== key),
  };
}

export function chipsOn(state: HomeState): ChipsOn {
  const { chips, negated } = parseSearch(state.q);
  const asked = new Set<string>([
    ...state.with,
    ...chips.map(({ key }) => key),
  ]);
  const on = Object.fromEntries(
    FIXED.map((chip) => [chip, asked.has(chip)]),
  ) as Record<FixedChip, boolean>;
  return {
    on,
    extra: chips.filter(({ key }) => !FIXED.some((chip) => chip === key)),
    negated,
    hoursUnknown: on.open,
  };
}

const BOROUGH_OF: ReadonlyMap<string, string> = new Map(
  NEIGHBORHOODS.map(({ name, borough }) => [name, borough]),
);

/** The cafes in the typed places, narrowed by the name words if any has them. */
function inPlacesByName(cafes: readonly HomeCafe[], q: string) {
  const { places, text, wishes } = parseSearch(q);
  const inPlaces = cafes.filter(({ area, latitude, longitude }) => {
    const borough = area === undefined ? null : (BOROUGH_OF.get(area) ?? area);
    return cafeInPlaces({ borough, latitude, longitude }, places);
  });
  const named =
    text.length > 0
      ? inPlaces.filter(({ storedName, address }) =>
          hasWords({ name: storedName, address: address ?? null }, text),
        )
      : [];
  return {
    pool: named.length > 0 ? named : inPlaces,
    ignored: text.length > 0 && named.length === 0,
    wishes,
  };
}

/** Cafes for which every wish that is on is "yes", in the order given. */
export function matches(
  cafes: readonly HomeCafe[],
  state: HomeState,
): HomeCafe[] {
  const { pool, wishes } = inPlacesByName(cafes, state.q);
  // No cafe has hours, so "open" filters nothing.
  const asked = [...wishes, ...state.with.filter((chip) => chip !== "open")];
  return pool.filter((cafe) =>
    asked.every((wish) => cafe.wishes?.includes(wish)),
  );
}

/** The wishes asked for that no cafe in the typed places is confirmed for. */
export function unconfirmedWishes(
  cafes: readonly HomeCafe[],
  state: HomeState,
): Wish[] {
  const { pool, wishes } = inPlacesByName(cafes, state.q);
  const tapped = state.with.filter((chip) => chip !== "open");
  return [...new Set<Wish>([...wishes, ...tapped])].filter(
    (wish) => !pool.some((cafe) => cafe.wishes?.includes(wish)),
  );
}

/** Name words were typed and left out, because no cafe there has them all. */
export function nameWordsIgnored(
  cafes: readonly HomeCafe[],
  state: HomeState,
): boolean {
  return inPlacesByName(cafes, state.q).ignored;
}

/** For each chip that is on, how many cafes would match without it. */
export function countsWithout(
  cafes: readonly HomeCafe[],
  state: HomeState,
): Record<string, number> {
  const { on, extra } = chipsOn(state);
  const keys = [
    ...FIXED.filter((chip) => on[chip]),
    ...extra.map(({ key }) => key),
  ];
  return Object.fromEntries(
    keys.map((key) => [key, matches(cafes, turnOff(state, key)).length]),
  );
}
