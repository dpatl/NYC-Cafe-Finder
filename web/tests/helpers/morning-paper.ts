// Task 412: finds what is left of the look before redesign v2 ("Morning
// paper"): its classes in a .tsx file and its words in any text. Pure; tested in
// `tests/morning-paper-sweep.test.ts`.
import ts from "typescript";

/**
 * Files of the old look that task 409 leaves on disk, unused. A later task
 * deletes them, so nothing may need them to exist.
 */
export const LEFTOVER_FONT_FILES: readonly string[] = [
  "newsreader-OFL.txt",
  "newsreader-latin-500-normal.woff2",
  "source-sans-3-OFL.txt",
  "source-sans-3-latin-400-normal.woff2",
  "source-sans-3-latin-600-normal.woff2",
].map((name) => `src/app/fonts/${name}`);

export interface Leftover {
  line: number;
  match: string;
}

/** The classes of criterion 1, also with an opacity or a value in brackets. */
const OLD_CLASS = new RegExp(
  `^(?:${[
    "font-heading",
    "border(?:-[xytrblse])?-foreground(?:/.+)?",
    "border-double",
    "border-[tb]-(?:3|4|\\[[34]px\\])",
    "uppercase",
    "\\[text-transform:uppercase\\]",
    "tracking-(?:widest|\\[0?\\.1em\\])",
    ".*--font-heading.*",
  ].join("|")})$`,
);

/** `md:hover:!uppercase` -> `uppercase`; a colon in brackets is no variant. */
function utilityOf(token: string): string {
  let depth = 0;
  let start = 0;
  for (const [index, char] of [...token].entries()) {
    if (char === "[" || char === "(") depth += 1;
    else if (char === "]" || char === ")") depth -= 1;
    else if (char === ":" && depth === 0) start = index + 1;
  }
  return [...token].slice(start).join("").replace(/^!|!$/g, "");
}

/** The key of `cn({ uppercase: on })`, which is a class without quotes. */
function isClassKey(node: ts.Node): node is ts.Identifier {
  if (!ts.isIdentifier(node)) return false;
  const { parent } = node;
  const isKey =
    (ts.isPropertyAssignment(parent) ||
      ts.isShorthandPropertyAssignment(parent)) &&
    parent.name === node;
  if (!isKey) return false;
  for (let up: ts.Node | undefined = parent; up; up = up.parent) {
    if (
      ts.isCallExpression(up) &&
      /^(?:cn|clsx|cva|twMerge)$/.test(up.expression.getText())
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Old classes in TSX source. Every string counts, whatever holds it (an
 * attribute, `cn(...)`, a template, a constant); comments and the text between
 * tags do not. A class put together from pieces (`border-${side}-3`) is missed.
 */
export function findOldClasses(source: string): Leftover[] {
  const file = ts.createSourceFile(
    "sample.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: Leftover[] = [];
  const visit = (node: ts.Node): void => {
    const isText =
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node);
    if (isText || isClassKey(node)) {
      for (const token of node.text.split(/\s+/)) {
        if (OLD_CLASS.test(utilityOf(token))) {
          const { line } = file.getLineAndCharacterOfPosition(node.getStart());
          found.push({ line: line + 1, match: token });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const OLD_WORDS: readonly RegExp[] = [
  /morning[\s_-]*paper/gi,
  /newsreader/gi,
  // Only "sans-serif", with its hyphen, is allowed.
  /(?<!sans-)serif/gi,
  /terracotta/gi,
  // Also "ink (`--foreground`) rules"; not "link rule".
  /\bink\b[^.]{0,30}?\brules?\b/gi,
];

/**
 * Old words in any text, comments included. Lines are joined first, without
 * the comment or quote mark they start with, so a wrapped phrase counts.
 */
export function findOldWords(text: string): string[] {
  const joined = text.replace(/\s*\r?\n\s*(?:\/\/+|\*(?!\*)|>|#+)?\s*/g, " ");
  return OLD_WORDS.flatMap((pattern) => joined.match(pattern) ?? []);
}

const BINARY = /\.(?:woff2?|ttf|otf|eot|png|jpe?g|webp|gif|ico)$/i;

/** Old words in these files and in their names, but for the five leftovers. */
export function sweepWords(
  files: readonly string[],
  read: (file: string) => string,
): string[] {
  return files
    .filter((file) => !LEFTOVER_FONT_FILES.includes(file))
    .flatMap((file) => [
      ...findOldWords(file).map((match) => `${file} (its name): ${match}`),
      ...(BINARY.test(file) ? [] : findOldWords(read(file))).map(
        (match) => `${file}: ${match}`,
      ),
    ]);
}
