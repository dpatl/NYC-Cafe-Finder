// Task 364: shared by the tests of the summary coverage report
// (src/lib/public/summary-coverage.test.ts) and of the command that prints it
// (tests/summaries-command.test.ts). Test-only.
import type { PublicDataset } from "../../src/lib/public/data";
import { cafeFacts, summaryLine } from "../../src/lib/public/cafe-summary";

export interface CoverageLine {
  id: number;
  name: string;
  line: string;
}
export interface CoverageGap {
  id: number;
  name: string;
  attributes: string[];
}
export interface Coverage {
  eligible: number;
  withFact: number;
  withLine: number;
  /** 100 * withLine / withFact, not rounded; null when withFact is 0. */
  percent: number | null;
  missing: CoverageGap[];
  lines: CoverageLine[];
}

/** A second count, written apart from the code under test. */
export function independentCount(
  data: Pick<PublicDataset, "cafes" | "mentions">,
): Omit<Coverage, "percent"> {
  const out: Omit<Coverage, "percent"> = {
    eligible: 0,
    withFact: 0,
    withLine: 0,
    missing: [],
    lines: [],
  };
  for (const cafe of data.cafes) {
    if (cafe.match_exclude !== null) continue;
    out.eligible += 1;
    const confirmed = data.mentions.filter(
      (one) => one.cafe_id === cafe.id && one.needs_review === false,
    );
    const attributes = new Set(
      confirmed.flatMap((one) => Object.keys(one.attributes)),
    );
    for (const hours of ["opens", "closes"]) attributes.delete(hours);
    if (attributes.size === 0) continue;
    out.withFact += 1;
    const line = summaryLine(cafe, cafeFacts(cafe, confirmed));
    const { id, name } = cafe;
    if (line === null) {
      out.missing.push({ id, name, attributes: [...attributes].sort() });
    } else {
      out.withLine += 1;
      out.lines.push({ id, name, line });
    }
  }
  return out;
}

/** This task's part of the output: task 382 prints its own section after it. */
export const ownPart = (text: string): string[] =>
  text.split(/^.*longer summaries/im)[0]!.split("\n");

const hasNumber = (line: string, value: number) =>
  new RegExp(`(?<![\\d.,])${value}(?![\\d]|[.,]\\d)`).test(line);

/** Lines that hold a word and a number, such as "Eligible cafes: 43". */
export const counted = (text: string, label: RegExp, value: number): string[] =>
  ownPart(text).filter((line) => label.test(line) && hasNumber(line, value));

/** Lines that hold a cafe's id, its name as stored, and every other text. */
export const linesAbout = (
  text: string,
  cafe: { id: number; name: string },
  ...texts: string[]
): string[] =>
  ownPart(text).filter(
    (line) =>
      hasNumber(line, cafe.id) &&
      [cafe.name, ...texts].every((part) => line.includes(part)),
  );

/** Positions at which two outputs differ; a different length throws. */
export function differingLines(a: string, b: string): string[] {
  const [left, right] = [a.split("\n"), b.split("\n")];
  if (left.length !== right.length) {
    throw new Error(`${left.length} lines against ${right.length}`);
  }
  return left.filter((line, i) => line !== right[i]);
}
