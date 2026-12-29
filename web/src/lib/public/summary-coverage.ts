// Task 364: how many cafes get a summary line, and the text that
// `npm run summaries` prints about it. Pure: it reads no data itself and does
// not change its input.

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

/**
 * The counts over eligible cafes. Which cafes have a fact is read from the
 * confirmed mentions, not from `cafeFacts`, so a value the summary has no
 * words for shows up in `missing`.
 */
export function summaryCoverage(data: PublicDataset): Coverage {
  const confirmed = new Map<number, PublicDataset["mentions"]>();
  for (const mention of data.mentions) {
    if (mention.cafe_id === null || mention.needs_review) continue;
    const mentions = confirmed.get(mention.cafe_id) ?? [];
    mentions.push(mention);
    confirmed.set(mention.cafe_id, mentions);
  }

  let eligible = 0;
  const missing: Coverage["missing"] = [];
  const lines: Coverage["lines"] = [];
  for (const cafe of data.cafes) {
    if (cafe.match_exclude !== null) continue;
    eligible += 1;
    const mentions = confirmed.get(cafe.id) ?? [];
    const attributes = [
      ...new Set(mentions.flatMap((one) => Object.keys(one.attributes))),
    ].filter((key) => !HOURS.has(key));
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
