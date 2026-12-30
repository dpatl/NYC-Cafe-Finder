// Task 453: where the home page was left, so that Back from a cafe shows the
// same place. Kept in this module only: it lasts as long as the tab's page,
// and never goes into the address, a storage or a cookie. Written only by the
// browser (effects and events), so the server's copy stays empty. Client safe.

import type { ViewBox } from "./in-view";

export interface HomePlace {
  /** The search it belongs to. */
  q: string;
  /** What the map last showed; null when it never said. */
  view: { bounds: ViewBox; zoom: number } | null;
  position: "peek" | "half" | "full";
  /** The last position that was not full. */
  resting: "peek" | "half";
  /** Rows asked for. */
  limit: number;
  showUnmapped: boolean;
  /** How far the list is scrolled, in px. */
  scroll: number;
}

let kept: HomePlace | null = null;

/** What the map showed when a search was left, for Back and Forward. */
const views = new Map<string, NonNullable<HomePlace["view"]>>();

export function rememberView(q: string, view: HomePlace["view"]): void {
  if (view !== null) views.set(q, view);
}

export function recallView(q: string): HomePlace["view"] {
  return views.get(q) ?? null;
}

export function remember(place: HomePlace): void {
  kept = place;
}

export function rememberScroll(scroll: number): void {
  if (kept !== null) kept = { ...kept, scroll };
}

export function recall(q: string): HomePlace | null {
  return kept?.q === q ? kept : null;
}
