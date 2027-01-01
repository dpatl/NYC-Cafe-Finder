/**
 * Reading the record of the real-browser check of the home (task 459),
 * web/design/v2-home/README.md. Its format is described at the top of
 * `tests/v2-home-browser-check.test.ts`. Each `...Problems` function returns
 * what is wrong with the record, so an empty list is a good one.
 */
import { existsSync } from "node:fs";
import { THEMES } from "./design-css";
import {
  localPath,
  markdownImages,
  markdownLinks,
  markdownSection,
  plain,
  shownMarkdown,
} from "./mood-board";
import { webPath } from "./repo";
import { realDate } from "./v2-mockups";

export const FOLDER = "design/v2-home";
export const CHECKS = ["D1", "D2", "D3", "D4", "D5", "D6"];
export const WIDTHS = [390, 1440];

// ---------- Tables ----------

/** One table row: cell text by lower-case column name. */
export type Row = Record<string, string>;

/** A cell without code marks, bold, or the address of a link. */
const cellText = (cell: string): string =>
  plain(
    cell
      .replace(/\\\|/g, "|")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[`*]/g, ""),
  );

const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map(cellText);

/** The rows of every shown table that has all these columns, in order. */
export function tableRows(markdown: string, columns: readonly string[]): Row[] {
  const rows = shownMarkdown(markdown).split("\n");
  const found: Row[] = [];
  rows.forEach((line, at) => {
    if (!/^\s*\|?(\s*:?-+:?\s*\|)+\s*(:?-+:?\s*)?$/.test(line)) return;
    const names = cellsOf(rows[at - 1] ?? "").map((name) => name.toLowerCase());
    if (!columns.every((column) => names.includes(column))) return;
    for (const row of rows.slice(at + 1)) {
      if (!row.includes("|")) break;
      const cells = cellsOf(row);
      found.push(
        Object.fromEntries(names.map((name, i) => [name, cells[i] ?? ""])),
      );
    }
  });
  return found;
}

// ---------- Cells ----------

/** Three words or more, and not a note to come back later. */
const isReason = (text = ""): boolean =>
  (text.match(/[\p{L}\p{N}]{2,}/gu) ?? []).length >= 3 &&
  !/\b(tbd|todo|to do|fill in)\b/i.test(text);

/** "390", "390px" and "390 x 844" are 390. */
const widthOf = (cell = ""): number =>
  Number(/^(\d+)(?:\s*px)?(?:\s*[x\u00d7]\s*\d+(?:\s*px)?)?$/i.exec(cell)?.[1]);

/** A plain number with this unit, or NaN. */
const amount = (cell = "", unit = ""): number =>
  Number(
    new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(?:${unit})$`, "i").exec(cell)?.[1],
  );
const milliseconds = (cell = ""): number => {
  const seconds = amount(cell, "s|seconds?");
  return Number.isNaN(seconds) ? amount(cell, "ms") : seconds * 1000;
};

/** "Follow-up: ..." with a title of three words, or the number of a task. */
function hasFollowUp(note = ""): boolean {
  const named = /\bfollow-?up:\s*(.+)/i.exec(note)?.[1] ?? "";
  if (/^(no|none|not|nothing|n\/a)\b/i.test(named)) return false;
  return isReason(named) || /^(task|draft|idea)\s*#?\d+\b/i.test(named);
}

const missing = (keys: string[], wanted: string[]): string[] =>
  wanted.filter((key) => !keys.includes(key)).map((key) => `missing: ${key}`);
const twice = (keys: string[]): string[] =>
  keys
    .filter((key, i) => keys.indexOf(key) !== i)
    .map((key) => `twice: ${key}`);

// ---------- The checks ----------

export function headProblems(markdown: string, now = Date.now()): string[] {
  const text = shownMarkdown(markdown).replace(/[`*]/g, "");
  const day = realDate(/^\W*date:\s*(\S+)/im.exec(text)?.[1] ?? "");
  const problems: string[] = [];
  if (
    day === null ||
    day < Date.parse("2026-12-31") ||
    day > now + 86_400_000
  ) {
    problems.push("no date, or one before the task or in the future");
  }
  if (!/^\W*commit:\s*\[?[0-9a-f]{7,40}(?![0-9a-z])/im.test(text)) {
    problems.push("no commit");
  }
  return problems;
}

export function resultProblems(markdown: string): string[] {
  const rows = tableRows(markdown, [
    "check",
    "width",
    "theme",
    "result",
    "note",
  ]);
  // "D1" may be followed by what it stands for.
  const keys = rows.map(
    (row) =>
      `${/^D\d+\b/i.exec(row.check ?? "")?.[0].toUpperCase() ?? row.check} ` +
      `${widthOf(row.width)} ${(row.theme ?? "").toLowerCase()}`,
  );
  const wanted = CHECKS.flatMap((check) =>
    WIDTHS.flatMap((width) =>
      THEMES.map((theme) => `${check} ${width} ${theme}`),
    ),
  );
  const problems = [
    ...missing(keys, wanted),
    ...keys.filter((k) => !wanted.includes(k)).map((k) => `unknown: ${k}`),
    ...twice(keys),
  ];
  rows.forEach((row, i) => {
    const blank = Object.keys(row).filter((name) => !row[name]);
    if (blank.length > 0) problems.push(`blank: ${keys[i]} ${blank.join()}`);
    if (!/^(pass|fixed|open)$/i.test(row.result ?? "")) {
      problems.push(`result "${row.result ?? ""}": ${keys[i]}`);
    }
    if (row.note && !isReason(row.note)) {
      problems.push(`note says nothing: ${keys[i]}`);
    }
    if (/^open$/i.test(row.result ?? "") && !hasFollowUp(row.note)) {
      problems.push(`open without a follow-up: ${keys[i]}`);
    }
  });
  return problems;
}

/** The states axe must have seen. From 900px the list is a panel, not a sheet. */
export const AXE_STATES: Record<number, string[]> = {
  390: [
    "opening",
    "two chips on",
    "no matches",
    "sheet at peek",
    "sheet at full",
  ],
  1440: ["opening", "two chips on", "no matches"],
};

export function axeProblems(markdown: string): string[] {
  const section = markdownSection(markdown, /\baxe\b/i) ?? "";
  const problems = /\baxe(-core)?\s+v?\d+\.\d+\.\d+/i.test(
    section.replace(/[`*]/g, ""),
  )
    ? []
    : ["no axe version"];
  const rows = tableRows(section, [
    "state",
    "width",
    "theme",
    "serious",
    "critical",
  ]);
  const keys = rows.map(
    (row) =>
      `${(row.state ?? "").toLowerCase()} ${widthOf(row.width)} ${(row.theme ?? "").toLowerCase()}`,
  );
  const wanted = WIDTHS.flatMap((width) =>
    AXE_STATES[width]!.flatMap((state) =>
      THEMES.map((theme) => `${state} ${width} ${theme}`),
    ),
  );
  // More states than these are welcome, with the same counts.
  problems.push(...missing(keys, wanted), ...twice(keys));
  rows.forEach((row, i) => {
    if (row.serious !== "0" || row.critical !== "0") {
      problems.push(
        `${keys[i]}: serious "${row.serious ?? ""}", critical "${row.critical ?? ""}"`,
      );
    }
  });
  return problems;
}

const MEASURES = [
  {
    name: "compressed html",
    read: (cell?: string) => amount(cell, "KB"),
    most: 500,
  },
  { name: "pins shown", read: milliseconds, most: 3_000 },
  { name: "list updated", read: milliseconds, most: 300 },
];

export function largeSetProblems(markdown: string): string[] {
  const text = shownMarkdown(markdown).replace(/[`*]/g, "");
  const count = Number(
    /^\W*cafes in the large set:\s*([\d,]+)/im
      .exec(text)?.[1]
      ?.replace(/,/g, ""),
  );
  const problems =
    count >= 4_000 && count <= 5_000 ? [] : ["not about 4,500 cafes"];
  const rows = tableRows(markdown, ["measure", "measured", "note"]);
  for (const { name, read, most } of MEASURES) {
    // A measure may have more rows, such as one for each width.
    const own = rows.filter((row) =>
      (row.measure ?? "").toLowerCase().startsWith(name),
    );
    if (own.length === 0) problems.push(`missing: ${name}`);
    for (const row of own) {
      const value = read(row.measured);
      if (!(value > 0)) problems.push(`${name}: "${row.measured ?? ""}"`);
      else if (value > most && !hasFollowUp(row.note)) {
        problems.push(`${name}: a miss without a follow-up`);
      }
    }
  }
  return problems;
}

/** What was seen of crowding on the map, for opportunity 141. */
export function crowdingProblems(markdown: string): string[] {
  const text = markdownSection(markdown, /\bcrowding\b/i);
  if (text === null) return ['no "Crowding" section'];
  return [
    ...(/\b141\b/.test(text) ? [] : ["does not name 141"]),
    ...(isReason(text) ? [] : ["says nothing"]),
  ];
}

export function differenceProblems(markdown: string): string[] {
  const text = markdownSection(markdown, /\bdifferences\b/i);
  if (text === null) return ['no "Differences" section'];
  const rows = tableRows(text, ["difference", "outcome", "reason"]);
  if (rows.length === 0) {
    return /\bnone found\b/i.test(text) ? [] : ['no table and no "None found"'];
  }
  return rows
    .filter(
      (row) =>
        !row.difference ||
        !(
          /^fixed\b/i.test(row.outcome ?? "") ||
          (/^(left|open)\b/i.test(row.outcome ?? "") && isReason(row.reason))
        ),
    )
    .map((row) => `"${row.difference ?? ""}": "${row.outcome ?? ""}"`);
}

/** The work the task does not wait for. 438, also in the spec, is done. */
const KNOWN_OPEN = ["119", "122", "136", "433", "447"];
export function knownOpenProblems(markdown: string): string[] {
  const text = markdownSection(markdown, /^#+\s+open\b/i) ?? "";
  return KNOWN_OPEN.filter((id) => !new RegExp(`\\b${id}\\b`).test(text));
}

/** Every address the record links to or shows. */
export const addresses = (markdown: string): string[] => [
  ...markdownLinks(shownMarkdown(markdown)).map(({ url }) => url),
  ...markdownImages(markdown),
];

/** Addresses that are neither web links nor files in web/. */
export const deadLinks = (markdown: string): string[] =>
  addresses(markdown).filter((url) => {
    if (/^(https?:|#)/i.test(url)) return false;
    const file = localPath(url, FOLDER);
    return file === null || !existsSync(webPath(file));
  });
