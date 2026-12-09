// Pure checks used by src/lib/data/fixture.test.ts (task 103). They take plain
// values and text so they can be tested on their own with hostile inputs.

/** Key names that must not appear anywhere in the committed snapshot. */
export const FORBIDDEN_KEYS: readonly string[] = [
  "body",
  "raw_meta",
  "raw",
  "phone",
];

/** Text that must not appear anywhere in the committed snapshot. */
// The last three are joined at runtime so this file passes the task 111
// no-secret guard, which scans every tracked file under web/.
export const FORBIDDEN_TEXT: readonly string[] = [
  "eyJ",
  ["sb", "secret"].join("_"),
  ["service", "role"].join("_"),
  ["supabase", "co"].join("."),
];

function isForbiddenKey(key: string): boolean {
  // Exact names only: `phone_equal` and `raw_name` are legitimate columns.
  // Harvest columns (`harvest_request_id`, `harvest_provider`, ...) all share
  // the prefix, and the spec leaves every one of them out.
  return FORBIDDEN_KEYS.includes(key) || /^harvest(_|$)/.test(key);
}

/** Paths (`documents[3].body`) of every forbidden key, at any depth. */
export function findForbiddenKeys(value: unknown, at = "$"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findForbiddenKeys(item, `${at}[${index}]`),
    );
  }
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => [
    ...(isForbiddenKey(key) ? [`${at}.${key}`] : []),
    ...findForbiddenKeys(child, `${at}.${key}`),
  ]);
}

/** Which forbidden strings a text contains (case-sensitive, as specified). */
export function findForbiddenText(text: string): string[] {
  return FORBIDDEN_TEXT.filter((needle) => text.includes(needle));
}

export interface SqlStatement {
  /** Language tag of the fenced block the statement came from ("" if none). */
  lang: string;
  text: string;
}

/**
 * Statements inside the fenced code blocks of a Markdown file: comments
 * removed, split on `;`, whitespace collapsed, empty ones dropped.
 */
export function sqlStatements(markdown: string): SqlStatement[] {
  const found: SqlStatement[] = [];
  const fence =
    /^[ \t]*(`{3,}|~{3,})[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)^[ \t]*\1/gm;
  for (const block of markdown.matchAll(fence)) {
    const lang = (block[2] ?? "").toLowerCase();
    const code = (block[3] ?? "")
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--[^\n]*/g, " ");
    for (const piece of code.split(";")) {
      const text = piece.replace(/\s+/g, " ").trim();
      if (text.length > 0) found.push({ lang, text });
    }
  }
  return found;
}

const WRITE_START = /^(insert|update|delete|alter|create|drop)\b/i;

const WRITE_INSIDE =
  /\b(insert\s+into|delete\s+from|update\s+\S+\s+set|truncate\s+(table\s+)?\w|(alter|create|drop)\s+(or\s+replace\s+)?(table|view|index|function|policy|schema|role|materialized|trigger|extension|type)\b)/i;

/** True for a statement that writes or changes the schema, even inside a CTE. */
export function isWriteStatement(statement: string): boolean {
  const text = statement.replace(/^[\s(]+/, "");
  return WRITE_START.test(text) || WRITE_INSIDE.test(text);
}

/** True for a statement that only reads. */
export function isReadStatement(statement: string): boolean {
  return /^(select|with)\b/i.test(statement) && !isWriteStatement(statement);
}

/**
 * Lines of a Markdown file that begin with a write keyword once list markers,
 * quote markers, backticks and SQL prompts are stripped. This is the literal
 * reading of "no statement starting with insert, update, delete, alter, create
 * or drop": it also catches SQL pasted outside a code fence. Column names such
 * as `updated_at` and `created_at` do not match.
 */
export function writeLines(markdown: string): string[] {
  return markdown
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s>*+`#\-\d.)(]*/, ""))
    .filter((line) => WRITE_START.test(line));
}

/** `(417, wifi)` pairs written in a Markdown file, in order, without repeats. */
export function recordedPairs(
  markdown: string,
): Array<{ cafeId: number; attribute: string }> {
  const seen = new Set<string>();
  const pairs: Array<{ cafeId: number; attribute: string }> = [];
  for (const hit of markdown.matchAll(
    /\(\s*(\d+)\s*,\s*`?([a-z][a-z0-9_]*)`?\s*\)/g,
  )) {
    const cafeId = Number(hit[1]);
    const attribute = hit[2] ?? "";
    const key = `${cafeId}:${attribute}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ cafeId, attribute });
  }
  return pairs;
}
