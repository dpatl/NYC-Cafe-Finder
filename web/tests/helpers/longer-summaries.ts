// Task 382: reads the "Longer summaries" section back, for
// src/lib/public/longer-summaries.test.ts and
// tests/longer-summaries-command.test.ts. Test-only.
import { expect } from "vitest";
import type { CafeOverview } from "../../src/lib/public/cafe-overview";
import type { PublicDataset } from "../../src/lib/public/data";
import { BAD_WORDS } from "./overview-sentences";

type Data = Pick<PublicDataset, "cafes" | "mentions">;
type Cafe = Pick<PublicDataset["cafes"][number], "id" | "name">;
export type Summary = Extract<CafeOverview, { kind: "summary" }>;

/** The four counts, by the label each is printed with. */
export const LABELS = {
  above: "Above the floor",
  summary: "With a summary",
  badPoint: "With a bad point",
  badValue: "With a stored bad value",
} as const;
export type Counts = Record<keyof typeof LABELS, number>;

/** The section with its heading, or "" when it is not there. */
export const longerPart = (text: string): string =>
  /^[^\n]*longer summaries[\s\S]*/im.exec(text)?.[0] ?? "";

/** Each count, printed once as "Label: number" on a line of its own. */
export function countsIn(section: string): Counts {
  const read = (label: string): number => {
    const found = [
      ...section.matchAll(
        new RegExp(`^[ \\t]*${label}: (\\d+)[ \\t]*$`, "gim"),
      ),
    ];
    expect(found, `lines "${label}: <number>"`).toHaveLength(1);
    return Number(found[0]![1]);
  };
  return {
    above: read(LABELS.above),
    summary: read(LABELS.summary),
    badPoint: read(LABELS.badPoint),
    badValue: read(LABELS.badValue),
  };
}

/** Which cafes pass the floor and hold a bad value, apart from the code. */
export function independentFloor(data: Data): {
  above: number[];
  bad: number[];
} {
  const above: number[] = [];
  const bad: number[] = [];
  for (const cafe of data.cafes) {
    if (cafe.match_exclude !== null) continue;
    const stored = data.mentions.filter(
      (one) => one.cafe_id === cafe.id && one.needs_review === false,
    );
    const keys = new Set(stored.flatMap((one) => Object.keys(one.attributes)));
    for (const hours of ["opens", "closes", "open_late"]) keys.delete(hours);
    if (keys.size < 2) continue;
    if (new Set(stored.map((one) => one.document_id)).size < 2) continue;
    above.push(cafe.id);
    const isBad = stored.some((one) =>
      BAD_WORDS.some(([key, value]) => one.attributes[key]?.value === value),
    );
    if (isBad) bad.push(cafe.id);
  }
  return { above, bad };
}

const startsWith = (line: string, { id, name }: Cafe): boolean => {
  const [, first, rest] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? [];
  return first === String(id) && rest!.startsWith(name);
};

/** The lines that begin with a cafe's id and name. */
export const namedIn = (section: string, cafe: Cafe): string[] =>
  section.split("\n").filter((line) => startsWith(line, cafe));

/** The part of the section about one summarised cafe, found by its liking. */
export function entryOf(
  section: string,
  cafe: Cafe,
  all: readonly Cafe[],
  liking: string,
): string[] {
  const lines = section.split("\n");
  const entries = lines.flatMap((line, from) => {
    if (!startsWith(line, cafe)) return [];
    const length = lines
      .slice(from + 1)
      .findIndex((next) => all.some((one) => startsWith(next, one)));
    const entry = lines.slice(from, length < 0 ? undefined : from + 1 + length);
    return entry.some((one) => one.includes(liking)) ? [entry] : [];
  });
  expect(entries, `entries of cafe ${cafe.id}`).toHaveLength(1);
  return entries[0]!;
}

/** The labels on the "Good points:" or "Bad points:" line, and no others. */
function expectPoints(
  entry: readonly string[],
  word: "good" | "bad",
  labels: readonly string[],
) {
  const start = new RegExp(`^\\s*${word}( points?)?:`, "i");
  const found = entry.filter((line) => start.test(line));
  if (labels.length === 0) {
    // Left out, empty, or said to be none.
    expect(found.length).toBeLessThanOrEqual(1);
    expect((found[0] ?? "").replace(start, "")).toMatch(/^\W*(none)?\W*$/i);
    return;
  }
  expect(found, `the ${word} points of ${entry[0]}`).toHaveLength(1);
  let rest = found[0]!.replace(start, "");
  for (const label of [...labels].sort((a, b) => b.length - a.length)) {
    expect(rest).toContain(label);
    rest = rest.replace(label, () => "");
  }
  expect(rest, "nothing but the points").toMatch(/^[\s;,|.·-]*$/);
}

/** The cafe is printed once, with everything `cafeOverview` gives for it. */
export function expectEntry(
  section: string,
  cafe: Cafe,
  all: readonly Cafe[],
  { sentences, good, bad, liking }: Summary,
) {
  const entry = entryOf(section, cafe, all, liking.wording);
  const text = entry.join("\n");
  expect(sentences.length).toBeGreaterThan(0);
  let from = 0;
  for (const sentence of sentences) {
    const at = text.indexOf(sentence.text, from);
    expect(at, `"${sentence.text}", in order`).toBeGreaterThanOrEqual(0);
    from = at + sentence.text.length;
  }
  expectPoints(
    entry,
    "good",
    good.map(({ label }) => label),
  );
  expectPoints(
    entry,
    "bad",
    bad.map(({ label }) => label),
  );
}
