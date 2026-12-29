// Tasks 282 and 308: what a verdict is called, for the search results and the
// public cafe page. Verdicts only: no quotes, sources or counts. Pure and
// client safe.

import type { Wish } from "./parse";

interface Wording {
  /** Completes "No info on" and "Reports vary on". */
  subject: string;
  yes: string;
  partly: string;
  no: string;
}

export const WORDING: Readonly<Record<Wish, Wording>> = {
  quiet: {
    subject: "noise",
    yes: "Quiet",
    partly: "Moderate noise",
    no: "Loud",
  },
  outlets: {
    subject: "outlets",
    yes: "Outlets",
    partly: "Few outlets",
    no: "No outlets",
  },
  wifi: {
    subject: "Wi-Fi",
    yes: "Wi-Fi",
    partly: "Limited Wi-Fi",
    no: "No Wi-Fi",
  },
  laptop: {
    subject: "laptops",
    yes: "Laptop friendly",
    partly: "Laptops limited",
    no: "No laptops",
  },
  seating: {
    subject: "seating",
    yes: "Plenty of seats",
    partly: "Limited seating",
    no: "Very few seats",
  },
};

/**
 * Finer labels for a verdict with one value behind it, used by the cafe page.
 * A value not listed takes the label of its class.
 */
export const VALUE_LABELS: ReadonlyMap<unknown, string> = new Map([
  ["good", "Good Wi-Fi"],
  ["weekdays_only", "Wi-Fi on weekdays only"],
  ["unreliable", "Unreliable Wi-Fi"],
  ["many", "Plenty of outlets"],
  ["some", "Some outlets"],
  ["weekends_no_laptops", "No laptops on weekends"],
  ["time_limit", "Laptop time limit"],
]);

/** "No info on noise, outlets or Wi-Fi". */
export function noInfoOn(wishes: Wish[]): string {
  const subjects = wishes.map((wish) => WORDING[wish].subject);
  const last = subjects.pop();
  const before = subjects.length > 0 ? `${subjects.join(", ")} or ` : "";
  return `No info on ${before}${last}`;
}
