// Task 280: a typed search becomes places, wishes, flags, name words and
// removable chips, and the home page's address. Pure, client safe, no model.

import { findPlaces, type Place } from "./places";

export type Wish = "quiet" | "outlets" | "wifi" | "laptop" | "seating";

export interface Chip {
  kind: "place" | "wish" | "near" | "open" | "text";
  key: string;
  label: string;
}

export interface ParsedSearch {
  places: Place[];
  wishes: Wish[];
  nearMe: boolean;
  openNow: boolean;
  text: string[];
  /** Each negated pair as read, such as "no wifi". */
  negated: string[];
  chips: Chip[];
}

export interface HomeParams {
  q: string;
  page: number;
  /** Task 335: a phone shows the list or the map. */
  view: "list" | "map";
}

const MAX_LENGTH = 200;

/** A normalized word and where it was typed: [start, end) in the search. */
interface Word {
  value: string;
  start: number;
  end: number;
}

interface Phrase {
  words: string[];
  chip: Chip;
}

/** A part of the search, and the runs of words (first, last) behind it. */
interface Part {
  chip: Chip;
  runs: Array<[number, number]>;
}

function phrases(chip: Chip, list: string): Phrase[] {
  return list.split(",").map((p) => ({ words: p.split(" "), chip }));
}

function wish(key: Wish, label: string, list: string): Phrase[] {
  return phrases({ kind: "wish", key, label }, list);
}

const longestFirst = (a: Phrase, b: Phrase) => b.words.length - a.words.length;

const FLAGS: readonly Phrase[] = [
  ...phrases(
    { kind: "near", key: "near", label: "Near me" },
    "near me,nearby,close to me,around me",
  ),
  ...phrases({ kind: "open", key: "open", label: "Open now" }, "open now"),
].sort(longestFirst);

const WISHES: readonly Phrase[] = [
  ...wish("quiet", "Quiet", "quiet,quieter,silent,peaceful,calm"),
  ...wish(
    "outlets",
    "Outlets",
    "outlet,outlets,plug,plugs,power,socket,sockets,charging",
  ),
  ...wish("wifi", "Wi-Fi", "wifi,wi fi,internet,wireless"),
  ...wish(
    "laptop",
    "Laptop friendly",
    "laptop,laptops,laptop friendly,work,working,work friendly,study,studying,remote work",
  ),
  ...wish("seating", "Seating", "seating,seat,seats,spacious,roomy"),
].sort(longestFirst);

const NEGATIONS: ReadonlySet<string> = new Set(["no", "not", "without"]);

// "new york" is a filler only as a pair, so it is not in this list.
const FILLERS: ReadonlySet<string> = new Set(
  [
    "a an the and or with in near at on by for to of from that has have is",
    "some good great nice best lots plenty cafe cafes coffee shop shops",
    "place places spot spots nyc",
  ]
    .join(" ")
    .split(" "),
);

/**
 * The words `normalizeWords` gives, each with its position. Folds one code
 * point at a time so that positions in the typed text are kept.
 */
function readWords(q: string): Word[] {
  const words: Word[] = [];
  let open: Word | null = null;
  let at = 0;
  for (const typed of q) {
    const start = at;
    at += typed.length;
    const folded = typed
      .normalize("NFKD")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}|['’`]/gu, "");
    // An accent or apostrophe: part of the word it follows.
    if (folded === "" && open) open.end = at;
    for (const char of folded) {
      if (!/[0-9a-z]/.test(char)) {
        open = null;
        continue;
      }
      if (!open) {
        open = { value: "", start, end: at };
        words.push(open);
      }
      open.value += char;
      open.end = at;
    }
  }
  return words;
}

function analyse(q: string) {
  const words = readWords(q.slice(0, MAX_LENGTH));
  const used = words.map(() => false);
  const parts: Part[] = [];
  const negated: string[] = [];

  const fits = (phrase: Phrase, index: number) =>
    phrase.words.every(
      (word, i) => words[index + i]?.value === word && !used[index + i],
    );
  const take = (index: number, length: number) =>
    used.fill(true, index, index + length);
  const add = (chip: Chip, index: number, length: number) => {
    take(index, length);
    parts.push({ chip, runs: [[index, index + length - 1]] });
  };
  const match = (list: readonly Phrase[]) => {
    for (const phrase of list) {
      for (let index = 0; index < words.length; index += 1) {
        if (fits(phrase, index)) add(phrase.chip, index, phrase.words.length);
      }
    }
  };

  words.forEach(({ value }, index) => {
    if (!NEGATIONS.has(value)) return;
    const phrase = WISHES.find((candidate) => fits(candidate, index + 1));
    if (!phrase) return;
    negated.push([value, ...phrase.words].join(" "));
    take(index, phrase.words.length + 1);
  });
  match(FLAGS);
  match(WISHES);

  // A used word is blanked, so a place cannot reach across it.
  const free = words.map(({ value }, i) => (used[i] ? "" : value));
  const places = new Map<string, Place>();
  for (const { place, index, length } of findPlaces(free)) {
    places.set(place.name, place);
    add({ kind: "place", key: place.name, label: place.name }, index, length);
  }

  words.forEach(({ value }, index) => {
    if (used[index]) return;
    const next = used[index + 1] ? undefined : words[index + 1]?.value;
    if (value === "new" && next === "york") take(index, 2);
    if (FILLERS.has(value)) take(index, 1);
  });

  // One part for each chip, in the order the chips first appear.
  parts.sort((a, b) => a.runs[0]![0] - b.runs[0]![0]);
  const byChip = new Map<string, Part>();
  for (const { chip, runs } of parts) {
    const id = `${chip.kind} ${chip.key}`;
    const known = byChip.get(id);
    if (known) known.runs.push(...runs);
    else byChip.set(id, { chip: { ...chip }, runs: [...runs] });
  }

  const text: string[] = [];
  const textRuns: Array<[number, number]> = [];
  words.forEach(({ value }, index) => {
    if (used[index]) return;
    text.push(value);
    textRuns.push([index, index]);
  });
  const found = [...byChip.values()];
  if (text.length > 0) {
    const label = `Name: ${text.join(" ")}`;
    found.push({
      chip: { kind: "text", key: "text", label },
      runs: textRuns,
    });
  }

  return { words, found, places: [...places.values()], text, negated };
}

export function parseSearch(q: string): ParsedSearch {
  const { found, places, text, negated } = analyse(q);
  const chips = found.map((part) => part.chip);
  return {
    places,
    wishes: chips
      .filter((chip) => chip.kind === "wish")
      .map((chip) => chip.key as Wish),
    nearMe: chips.some((chip) => chip.kind === "near"),
    openNow: chips.some((chip) => chip.kind === "open"),
    text,
    negated,
    chips,
  };
}

/**
 * The search without the words behind `chip`. Only the part that is read is
 * kept, so that nothing from beyond the limit slides in. A removal collapses
 * spaces; when the chip is not in the search, spaces are left as typed.
 */
export function withoutChip(q: string, chip: Chip): string {
  let rest = q.slice(0, MAX_LENGTH);
  // Again while the chip is there: a removal can bring its words together,
  // as in "wi wifi fi". It ends: every pass removes at least one word.
  for (;;) {
    const { words, found } = analyse(rest);
    const part = found.find(
      (other) => other.chip.kind === chip.kind && other.chip.key === chip.key,
    );
    if (!part) return rest;
    let kept = "";
    let from = 0;
    for (const [first, last] of part.runs.sort((a, b) => a[0] - b[0])) {
      kept += `${rest.slice(from, words[first]!.start)} `;
      from = words[last]!.end;
    }
    rest = (kept + rest.slice(from)).replace(/\s+/g, " ").trim();
  }
}

export function homeHref({
  q,
  page,
  view,
}: Omit<HomeParams, "view"> & Partial<HomeParams>): string {
  const params = new URLSearchParams();
  if (q !== "") params.set("q", q);
  if (page > 1) params.set("page", String(page));
  if (view === "map") params.set("view", view);
  const query = params.toString();
  return query === "" ? "/" : `/?${query}`;
}

export function readHomeParams(
  searchParams: Record<string, string | string[] | undefined>,
): HomeParams {
  const raw = (name: string) => {
    const value = searchParams[name];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  const first = (name: string) => raw(name).trim();
  const typed = first("page");
  const page = /^\d+$/.test(typed) ? Number(typed) : 1;
  return {
    q: first("q"),
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
    view: raw("view") === "map" ? "map" : "list",
  };
}
