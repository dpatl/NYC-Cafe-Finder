// Tasks 364 and 382: how many cafes get a summary line and a longer summary,
// and the text that `npm run summaries` prints about both. Pure: it reads no
// data itself and does not change its input.

import { cafeOverview, isAboveFloor, POINT_KINDS } from "./cafe-overview";
import { cafeFacts, summaryLine } from "./cafe-summary";
import type { PublicDataset } from "./data";

/** Hours describe no cafe, so they are not a descriptive fact. */
const HOURS = new Set(["opens", "closes"]);
/** The share of cafes with a fact that must have a line, in percent. */
const NEEDED = 90;

export interface Coverage {
  eligible: number;
  withFact: number;
  withLine: number;
  /** 100 * withLine / withFact, not rounded; null when withFact is 0. */
  percent: number | null;
  missing: { id: number; name: string; attributes: string[] }[];
  lines: { id: number; name: string; line: string }[];
}

type Mention = PublicDataset["mentions"][number];

/** The mentions that need no review, by the cafe they are matched to. */
function confirmedByCafe(data: PublicDataset): Map<number, Mention[]> {
  const confirmed = new Map<number, Mention[]>();
  for (const mention of data.mentions) {
    if (mention.cafe_id === null || mention.needs_review) continue;
    const mentions = confirmed.get(mention.cafe_id) ?? [];
    mentions.push(mention);
    confirmed.set(mention.cafe_id, mentions);
  }
  return confirmed;
}

const attributeKeys = (mentions: readonly Mention[]) => [
  ...new Set(mentions.flatMap((one) => Object.keys(one.attributes))),
];

/**
 * The counts over eligible cafes. Which cafes have a fact is read from the
 * confirmed mentions, not from `cafeFacts`, so a value the summary has no
 * words for shows up in `missing`.
 */
export function summaryCoverage(data: PublicDataset): Coverage {
  const confirmed = confirmedByCafe(data);
  let eligible = 0;
  const missing: Coverage["missing"] = [];
  const lines: Coverage["lines"] = [];
  for (const cafe of data.cafes) {
    if (cafe.match_exclude !== null) continue;
    eligible += 1;
    const mentions = confirmed.get(cafe.id) ?? [];
    const attributes = attributeKeys(mentions).filter((key) => !HOURS.has(key));
    if (attributes.length === 0) continue;
    const { id, name } = cafe;
    const line = summaryLine(cafe, cafeFacts(cafe, mentions));
    if (line === null) missing.push({ id, name, attributes });
    else lines.push({ id, name, line });
  }

  const withFact = missing.length + lines.length;
  return {
    eligible,
    withFact,
    withLine: lines.length,
    percent: withFact === 0 ? null : (100 * lines.length) / withFact,
    missing,
    lines,
  };
}

/** A stored text kept on one line, otherwise as stored. */
const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, " ");

/** The report, and the exit code: 1 when under 90% have a line. */
export function summaryReport(
  coverage: Coverage,
  run: { source: "fixture" | "live"; time: Date },
): { text: string; exitCode: 0 | 1 } {
  const { eligible, withFact, withLine, percent, missing, lines } = coverage;
  // Whole numbers, so that no rounding lets a lower share pass.
  const short = withLine * 100 < withFact * NEEDED;
  const text = [
    `Source: ${run.source}`,
    `Time: ${run.time.toISOString()}`,
    `Eligible cafes: ${eligible}`,
    `With a descriptive fact: ${withFact}`,
    `With a line: ${withLine}`,
    // Rounded down, so 89.99% is not shown as 90%.
    percent === null
      ? "Share: no cafe has a fact to measure"
      : `Share with a line: ${(Math.floor(percent * 10 + 1e-6) / 10).toFixed(1)}% ` +
        `(${short ? "under" : "meets"} the ${NEEDED}% needed)`,
    "",
    "Cafes with a fact but no line:",
    ...missing.map(
      ({ id, name, attributes }) =>
        `  ${id}  ${oneLine(name)}  [${oneLine(attributes.join(", "))}]`,
    ),
    "",
    "Lines:",
    ...lines.map(
      ({ id, name, line }) => `  ${id}  ${oneLine(name)}  |  ${line}`,
    ),
  ].join("\n");
  return { text, exitCode: short ? 1 : 0 };
}

/** A value that the exported table calls bad, read straight from the mentions. */
const hasStoredBadValue = (mentions: readonly Mention[]) =>
  mentions.some((mention) =>
    Object.entries(mention.attributes).some(
      ([key, { value }]) =>
        Object.hasOwn(POINT_KINDS, key) &&
        POINT_KINDS[key]!.get(value) === "bad",
    ),
  );

const orNone = (lines: string[]) => (lines.length > 0 ? lines : ["  none"]);

const pointLine = (title: string, points: readonly { label: string }[]) =>
  `    ${title} points: ` +
  (oneLine(points.map(({ label }) => label).join("; ")) || "none");

/**
 * The "Longer summaries" section, and its exit code: 1 when a cafe above the
 * evidence floor has no sentence, when a stored bad value has no bad point, or
 * when either pair of counts differs. The floor and the stored values are read
 * from the mentions, apart from `cafeOverview`, so that they can disagree.
 */
export function longerSummaries(data: PublicDataset): {
  text: string;
  exitCode: 0 | 1;
} {
  const confirmed = confirmedByCafe(data);
  let aboveFloor = 0;
  let summarised = 0;
  let withBadPoint = 0;
  let withBadValue = 0;
  const noSummary: string[] = [];
  const noBadPoint: string[] = [];
  const entries: string[] = [];
  for (const cafe of data.cafes) {
    if (cafe.match_exclude !== null) continue;
    const mentions = confirmed.get(cafe.id) ?? [];
    const above = isAboveFloor(mentions);
    if (above) aboveFloor += 1;

    const named = `  ${cafe.id}  ${oneLine(cafe.name)}`;
    const overview = cafeOverview(data, cafe.id);
    if (
      overview?.kind !== "summary" ||
      !overview.sentences.some(({ text }) => text.trim() !== "")
    ) {
      if (above) {
        const keys = oneLine(attributeKeys(mentions).join(", "));
        noSummary.push(`${named}  [${keys}]`);
      }
      continue;
    }
    summarised += 1;
    const { sentences, good, bad, liking } = overview;
    if (bad.length > 0) withBadPoint += 1;
    if (hasStoredBadValue(mentions)) {
      withBadValue += 1;
      if (bad.length === 0) noBadPoint.push(named);
    }
    entries.push(
      "",
      named,
      ...sentences.map(({ text }) => `    ${oneLine(text)}`),
      pointLine("Good", good),
      pointLine("Bad", bad),
      `    Liking: ${liking.wording}`,
    );
  }

  const failed =
    noSummary.length > 0 ||
    noBadPoint.length > 0 ||
    aboveFloor !== summarised ||
    withBadPoint !== withBadValue;
  const text = [
    "Longer summaries",
    `Above the floor: ${aboveFloor}`,
    `With a summary: ${summarised}`,
    `With a bad point: ${withBadPoint}`,
    `With a stored bad value: ${withBadValue}`,
    "",
    "Above the floor without a summary:",
    ...orNone(noSummary),
    "",
    "With a stored bad value but no bad point:",
    ...orNone(noBadPoint),
    "",
    "Summaries:",
    ...entries,
  ].join("\n");
  return { text, exitCode: failed ? 1 : 0 };
}
