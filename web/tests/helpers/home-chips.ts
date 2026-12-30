// Reading and pressing the filter chips of the home page (task 455). Test-only.
//
// A chip is found by `[data-slot="chip"]`, which `components/ui/chip.tsx` gives
// every chip, and by its name. The address is read with `readHomeState`.
import { act, fireEvent, waitFor } from "@testing-library/react";
import { expect } from "vitest";
import { chipsOn, readHomeState, type HomeState } from "@/lib/home/home-state";
import type { FakeMap } from "./fake-maplibre";
import { searchInput, sheetHeader, textOf } from "./home-page";
import { idsOn } from "./search-map";

/** The fixed chips that filter (task 455), in the order of the row. */
export const FIXED_LABELS = [
  ["wifi", "Wi-Fi"],
  ["outlets", "Outlets"],
  ["quiet", "Quiet"],
  ["open", "Open now"],
] as const;

/** The fifth and last chip (task 458). It filters nothing: helpers/near-me.ts. */
export const NEAR_LABEL = "Near me";

/** All fixed chips, in the order of the row. */
export const ROW_LABELS: readonly string[] = [
  ...FIXED_LABELS.map(([, label]) => label),
  NEAR_LABEL,
];

export const CONFIRMED_LINE =
  "Showing only cafes where this is confirmed. Others may have it too.";
export const HOURS_LINE =
  "We have no opening hours yet, so this list is not filtered by them.";

export const chips = (root: ParentNode): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('[data-slot="chip"]'),
];

/** The one chip with this text, such as "Wi-Fi" or "Name: devocion". */
export function chip(root: ParentNode, label: string): HTMLElement {
  const found = chips(root).filter((each) => textOf(each) === label);
  if (found.length !== 1) {
    throw new Error(
      `Expected one chip "${label}", found ${found.length} in: ${chips(root).map(textOf).join(" | ")}`,
    );
  }
  return found[0]!;
}

/** The texts of the chips that are on, in the order of the row. */
export const pressed = (root: ParentNode): string[] =>
  chips(root)
    .filter((each) => each.getAttribute("aria-pressed") === "true")
    .map(textOf);

export async function press(root: ParentNode, label: string): Promise<void> {
  fireEvent.click(chip(root, label));
  await act(async () => Promise.resolve());
}

/** Types into the box and sends the form; the page must not be loaded. */
export async function submitSearch(
  root: HTMLElement,
  text: string,
): Promise<void> {
  const box = searchInput(root);
  box.focus();
  fireEvent.input(box, { target: { value: text } });
  const loadsThePage = fireEvent.submit(searchInput(root).form!);
  expect(loadsThePage, "the form loads a new page").toBe(false);
  await act(async () => Promise.resolve());
}

/** Back (-1) or Forward (1), once the browser has got there. */
export async function travel(by: -1 | 1): Promise<void> {
  await act(async () => {
    const arrived = new Promise<void>((resolve, reject) => {
      const late = setTimeout(
        () => reject(new Error("There is no such history entry")),
        1000,
      );
      window.addEventListener(
        "popstate",
        () => {
          clearTimeout(late);
          resolve();
        },
        { once: true },
      );
    });
    window.history.go(by);
    await arrived;
  });
}

export const address = (): string =>
  window.location.pathname + window.location.search;

/** The state in the address bar. */
export function addressState(): HomeState {
  const query = new URLSearchParams(window.location.search);
  return readHomeState(
    Object.fromEntries(
      [...new Set(query.keys())].map((name) => {
        const all = query.getAll(name);
        return [name, all.length === 1 ? all[0] : all];
      }),
    ),
  );
}

/**
 * The texts of the chips that a state asks for: the extra ones come first. Not
 * "Near me", also when it is typed: that is on while the map is there.
 */
export function labelsOn(state: HomeState): string[] {
  const { on, extra } = chipsOn(state);
  return [
    ...extra.map(({ label }) => label),
    ...FIXED_LABELS.filter(([key]) => on[key]).map(([, label]) => label),
  ];
}

/** "3 matches" in the header gives 3 (its texts are read without a space
 * between them); null when it says no such thing. */
export function matchCount(root: ParentNode): number | null {
  const found = /(\d[\d,]*) match/.exec(sheetHeader(root));
  return found === null ? null : Number(found[1]!.replaceAll(",", ""));
}

/** The box and the chips show this state, and so does the address. */
export function expectState(root: HTMLElement, state: HomeState): void {
  expect(addressState()).toEqual(state);
  expect(searchInput(root).value).toBe(state.q);
  expect(pressed(root)).toEqual(labelsOn(state));
}

export const expectPins = (map: FakeMap, ids: readonly number[]) =>
  waitFor(() => expect(idsOn(map)).toEqual([...ids].sort((a, b) => a - b)));
