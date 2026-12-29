// Task 369: filter and search the mentions timeline of one cafe, with the state
// in the page address. No page shows it yet. Pure, client safe, the input is not
// changed.

import { foldName } from "../search/search";
import type { CafeTimeline, TimelineEntry } from "./timeline";

/** One source key, one account key and one search text; "" is "not set". */
export interface TimelineFilter {
  source: string;
  who: string;
  find: string;
}

/** A page's awaited `searchParams`, or the browser's. */
export type TimelineParams =
  URLSearchParams | Record<string, string | string[] | undefined>;

export interface TimelineChoice {
  key: string;
  label: string;
  count: number;
}

export interface FilteredTimeline {
  dated: TimelineEntry[];
  undated: TimelineEntry[];
  /** `dated` and `undated` together. */
  shown: number;
  /** All mentions of the cafe, whatever the filter. */
  total: number;
  /** A filter is applied, also when it matches nothing. */
  active: boolean;
  /** Whether the controls are shown at all. */
  controls: boolean;
  /** The state really applied: ignored values are "". */
  filter: TimelineFilter;
}

const NAMES = ["source", "who", "find"] as const;
const MAX_FIND = 200;
const MIN_FOR_CONTROLS = 3;

/** At most 200 characters, never ending in half an emoji. */
const cut = (text: string) =>
  text.length <= MAX_FIND
    ? text
    : text.slice(0, MAX_FIND).replace(/[\uD800-\uDBFF]$/, "");

export function readTimelineFilter(params: TimelineParams): TimelineFilter {
  const first = (name: (typeof NAMES)[number]) => {
    if (params instanceof URLSearchParams) return params.get(name) ?? "";
    const value = params[name];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  return {
    source: first("source"),
    who: first("who"),
    find: cut(first("find")),
  };
}

/** Every other parameter as it was, then the state without its empty fields. */
export function writeTimelineFilter(
  params: TimelineParams,
  filter: TimelineFilter,
): URLSearchParams {
  const given =
    params instanceof URLSearchParams
      ? [...params]
      : Object.entries(params).flatMap(([name, value]) =>
          [value ?? []].flat().map((one): [string, string] => [name, one]),
        );
  const own: readonly string[] = NAMES;
  return new URLSearchParams([
    ...given.filter(([name]) => !own.includes(name)),
    ...NAMES.filter((name) => filter[name] !== "").map(
      (name): [string, string] => [name, filter[name]],
    ),
  ]);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One choice per key, by label; the label is that of the lowest mention id. */
function choices(
  entries: readonly TimelineEntry[],
  side: "source" | "who",
): TimelineChoice[] {
  const found = new Map<string, TimelineChoice>();
  for (const entry of [...entries].sort((a, b) => a.mentionId - b.mentionId)) {
    const { key, label } = entry[side];
    const choice = found.get(key);
    if (choice === undefined) found.set(key, { key, label, count: 1 });
    else choice.count += 1;
  }
  return [...found.values()].sort(
    (a, b) => compare(a.label, b.label) || compare(a.key, b.key),
  );
}

export function timelineChoices(timeline: CafeTimeline): {
  sources: TimelineChoice[];
  accounts: TimelineChoice[];
} {
  const entries = [...timeline.dated, ...timeline.undated];
  return {
    sources: choices(entries, "source"),
    accounts: choices(entries, "who"),
  };
}

/**
 * Source and account and every search word, each word within one quote. With
 * fewer than 3 mentions, or for a key this cafe does not have, the value is
 * ignored.
 */
export function filterTimeline(
  timeline: CafeTimeline,
  filter: TimelineFilter,
): FilteredTimeline {
  const controls = timeline.total >= MIN_FOR_CONTROLS;
  const entries = [...timeline.dated, ...timeline.undated];
  const known = (side: "source" | "who") =>
    controls && entries.some((entry) => entry[side].key === filter[side])
      ? filter[side]
      : "";
  const source = known("source");
  const who = known("who");
  const words = controls
    ? foldName(filter.find).split(/\s+/).filter(Boolean)
    : [];

  const keep = (entry: TimelineEntry) => {
    if (source !== "" && entry.source.key !== source) return false;
    if (who !== "" && entry.who.key !== who) return false;
    const quotes = entry.quotes.map(foldName);
    return words.every((word) => quotes.some((quote) => quote.includes(word)));
  };
  const dated = timeline.dated.filter(keep);
  const undated = timeline.undated.filter(keep);
  const applied = { source, who, find: words.length > 0 ? filter.find : "" };

  return {
    dated,
    undated,
    shown: dated.length + undated.length,
    total: timeline.total,
    active: NAMES.some((name) => applied[name] !== ""),
    controls,
    filter: applied,
  };
}
