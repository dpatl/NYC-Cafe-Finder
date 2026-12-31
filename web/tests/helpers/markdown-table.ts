/**
 * Tables in a Markdown record (tasks 415 and 466): the rows as shown, by column
 * name. Comments and code blocks do not count.
 */
import { plain, shownMarkdown } from "./mood-board";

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

/** The rows of every table that has all these columns, in order. */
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

/** Three words or more, and not a note to come back later. */
export const isReason = (text = ""): boolean =>
  (text.match(/[\p{L}\p{N}]{2,}/gu) ?? []).length >= 3 &&
  !/\b(tbd|todo|to do|fill in)\b/i.test(text);
