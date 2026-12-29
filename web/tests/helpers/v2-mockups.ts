/**
 * Reading the v2 mockups (tasks 401 and 402): their token sets, colours, texts and
 * screenshots. Pure functions over text and bytes, tested at the end of
 * `tests/v2-mockups.test.ts`. They need a DOM (`DOMParser`).
 */
import postcss, { type Declaration, type Rule } from "postcss";
import { plain, shownMarkdown, parsePage } from "./mood-board";

/** The 14 tokens every option defines, in light and in dark. */
export const TOKENS = [
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--muted",
  "--muted-foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--border",
  "--input",
  "--ring",
  "--map-land",
] as const;

/** [foreground token, background token, least ratio]. */
export const MOCKUP_PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ...["--foreground", "--muted-foreground"].flatMap((front) =>
    ["--background", "--card", "--muted"].map(
      (back) => [front, back, 4.5] as const,
    ),
  ),
  ["--card-foreground", "--card", 4.5],
  ["--primary-foreground", "--primary", 4.5],
  ["--secondary-foreground", "--secondary", 4.5],
  ["--primary", "--card", 4.5],
  ["--primary", "--background", 4.5],
  ["--input", "--background", 3],
  ["--input", "--card", 3],
  ["--ring", "--background", 3],
  ["--ring", "--card", 3],
  ["--primary", "--map-land", 3],
];

type Theme = "light" | "dark";

/** Which token set a rule is: `:root` alone, or `:root` in the dark query. */
function themeOf(rule: Rule): Theme | null {
  if (rule.selectors.length !== 1 || rule.selector.trim() !== ":root") {
    return null;
  }
  const around = rule.parent;
  if (around?.type === "root") return "light";
  if (around?.type !== "atrule" || around.parent?.type !== "root") return null;
  const query = around as postcss.AtRule;
  return query.name.toLowerCase() === "media" &&
    /^\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/i.test(query.params.trim())
    ? "dark"
    : null;
}

/** Custom properties of the light and the dark set; the last value wins. */
export function tokenSets(css: string): Record<Theme, Map<string, string>> {
  const sets = {
    light: new Map<string, string>(),
    dark: new Map<string, string>(),
  };
  postcss.parse(css).walkRules((rule) => {
    const theme = themeOf(rule);
    if (theme === null) return;
    rule.each((node) => {
      if (node.type === "decl" && node.prop.startsWith("--")) {
        sets[theme].set(node.prop, node.value.trim());
      }
    });
  });
  return sets;
}

/** Declarations of the 14 tokens anywhere but in the two token sets. */
export function strayTokens(css: string): string[] {
  const found: string[] = [];
  postcss.parse(css).walkDecls(/^--/, (declaration) => {
    const rule = declaration.parent;
    if (!(TOKENS as readonly string[]).includes(declaration.prop)) return;
    if (rule?.type === "rule" && themeOf(rule as Rule) !== null) return;
    found.push(`${declaration.prop}: ${declaration.value.trim()}`);
  });
  return found;
}

const NAMED =
  "white|black|gr[ae]y|silver|red|green|blue|navy|teal|aqua|cyan|lime|olive|yellow|orange|gold|pink|crimson|magenta|fuchsia|purple|violet|indigo|maroon|brown|tan|beige|ivory|snow|tomato|coral|salmon|(?:dark|light|medium|deep|dim|pale|hot|royal|steel|sky|dodger|midnight|slate|ghost|white|corn|forest|sea|spring)[a-z]*(?:white|gr[ae]y|red|green|blue|cyan|orange|pink|violet|orchid|salmon|yellow|smoke)";
const LITERAL = new RegExp(
  `#[0-9a-f]{3,8}(?![\\w-])|(?<![\\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|(?<![\\w-])(?:${NAMED})(?![\\w-])`,
  "i",
);

/** True when a CSS value spells a colour out. Token names do not count. */
export function hasColourLiteral(value: string): boolean {
  return LITERAL.test(
    value
      .replace(/url\([^)]*\)/gi, " ")
      .replace(/"[^"]*"|'[^']*'/g, " ")
      .replace(/--[\w-]+/g, " "),
  );
}

const STRICT = /^(?:color|background-color|border-color)$/i;
const PAINT =
  /^(?:background|border(?:-.+)?|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?|stop-color)$/i;

/**
 * Colours that do not come from a token. `color`, `background-color` and
 * `border-color` may only be var(--x), transparent, inherit or currentColor.
 * Shorthands and other painted properties may not spell a colour out, nor may
 * a custom property outside the token sets (which would smuggle one in). Not
 * looked at: the token sets, rules whose every selector names the map, and
 * shadows.
 */
export function looseColours(css: string): string[] {
  const found: string[] = [];
  postcss.parse(css).walkDecls((declaration: Declaration) => {
    const { prop, value } = declaration;
    const rule = declaration.parent;
    if (rule?.type === "rule") {
      const { selectors } = rule as Rule;
      if (selectors.every((selector) => /map/i.test(selector))) return;
      if (prop.startsWith("--") && themeOf(rule as Rule) !== null) return;
    }
    const wrong = STRICT.test(prop)
      ? !value
          .trim()
          .split(/\s+(?![^(]*\))/)
          .every((part) =>
            /^(?:var\(\s*--[\w-]+\s*\)|transparent|inherit|currentcolor)$/i.test(
              part,
            ),
          )
      : (PAINT.test(prop) || /^--(?!.*(?:shadow|map))/i.test(prop)) &&
        hasColourLiteral(value);
    if (wrong) found.push(`${prop}: ${value}`);
  });
  return found;
}

/** Names used as var(--x) in some CSS that neither text defines. */
export function undefinedVars(css: string, tokens: string): string[] {
  const defined = new Set<string>();
  for (const text of [css, tokens]) {
    postcss.parse(text).walkDecls(/^--/, ({ prop }) => {
      defined.add(prop);
    });
  }
  const used = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((hit) => hit[1]!);
  return [...new Set(used)].filter((name) => !defined.has(name));
}

/** Hue of a #rrggbb colour in degrees, 0 to 360. */
export function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16),
  ) as [number, number, number];
  const top = Math.max(r, g, b);
  const span = top - Math.min(r, g, b);
  if (span === 0) return Number.NaN;
  const sixth =
    top === r
      ? (g - b) / span
      : top === g
        ? (b - r) / span + 2
        : (r - g) / span + 4;
  return (sixth * 60 + 360) % 360;
}

/** Each text node under an element, without extra white space. */
export function textNodes(root: Element): string[] {
  const found: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      const text = plain(node.textContent);
      if (text !== "") found.push(text);
    }
    if (["style", "script"].includes(node.nodeName.toLowerCase())) return;
    node.childNodes.forEach(visit);
  };
  visit(root);
  return found;
}

/** Everything a person or a screen reader gets from an element. */
export function allText(root: Element): string {
  const labels = [root, ...root.querySelectorAll("*")].flatMap((element) =>
    ["aria-label", "title", "alt", "placeholder", "value"].map((name) =>
      plain(element.getAttribute(name)),
    ),
  );
  return [...textNodes(root), ...labels.filter((text) => text !== "")].join(
    " ",
  );
}

/** The name a screen reader says: a label, or text that is not hidden. */
export function spokenName(element: Element): string {
  if (element.closest('[aria-hidden="true"]') !== null) return "";
  const label = plain(element.getAttribute("aria-label"));
  if (label !== "") return label;
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
  const inside = [...copy.querySelectorAll("[aria-label], [alt]")].map(
    (el) => el.getAttribute("aria-label") ?? el.getAttribute("alt") ?? "",
  );
  return (
    plain([...textNodes(copy), ...inside].join(" ")) ||
    plain(element.getAttribute("title"))
  );
}

/** One form for names, so that case, accents and spaces do not matter. */
export function sameName(name: string): string {
  return plain(name)
    .normalize("NFKD")
    .replace(/[\p{M}\u200b-\u200d\u2060\ufeff]/gu, "")
    .replace(/[\u2018\u2019]/g, "'")
    .toLowerCase();
}

/** True for a name with letters, all of them capitals. */
export function isAllCaps(name: string): boolean {
  return /\p{Lu}/u.test(name) && !/\p{Ll}/u.test(name);
}

const STREET =
  /(?<![\w-])\d+[A-Za-z]{0,2}(?:-\d+)?\s+(?:(?:[A-Z][\w.'\u2019]*|\d+(?:st|nd|rd|th|ST|ND|RD|TH)?)\s+){0,4}(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Pl|Place|Dr|Drive|Ln|Lane|Sq|Square|Hwy|Highway|Pkwy|Parkway|Expy|Tpke|Turnpike|Plaza|Ct|Court|Ter|Terrace|Broadway|Bowery|ST|STREET|AVE|AVENUE|BLVD|BOULEVARD|RD|ROAD|PL|PLACE|DR|DRIVE|LANE|SQUARE|PLAZA|BROADWAY|BOWERY)(?![\w-])/;

/** "w 35th street": a numbered street, in any case. */
const NUMBERED = /\b\d+(?:st|nd|rd|th)\s+(?:st|street|ave|avenue)\b/i;

/** True when a text holds a street address, such as "37-02 31st Ave". */
export function hasStreetAddress(text: string): boolean {
  return STREET.test(plain(text)) || NUMBERED.test(plain(text));
}

/** True when a text is about opening times, or says they are not known. */
export function mentionsHours(text: string): boolean {
  return [
    /\bhours\b/i,
    /\bopening\b|\bcloses\b|\bclosed\b|\bclosing\b/i,
    /\bopens\b|\bopen\s+(?:now|today|daily|late|until|till?|from|at|24)\b/i,
    /\b\d{1,2}(?::\d{2})?\s*[ap]\.?m\b/i,
    /\b\d{1,2}:\d{2}\b|\b24\/7\b/,
    /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:days?)?\b/i,
    /\bunknown\b|\bnot known\b/i,
  ].some((pattern) => pattern.test(plain(text)));
}

/** The score a text shows ("8", "8/10", "8 out of 10"), or null. */
export function shownScore(text: string): number | null {
  const hit = /^(?:score:?\s*)?(10|[1-9])(?:\s*(?:\/|out of)\s*10)?$/i.exec(
    plain(text),
  );
  return hit === null ? null : Number(hit[1]);
}

/** Milliseconds of a real calendar date, with or without a time, or null. */
export function realDate(value: string | null): number | null {
  const day = /^(\d{4}-\d{2}-\d{2})(?:T.+)?$/.exec(value ?? "")?.[1];
  if (day === undefined) return null;
  const start = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(start)) return null;
  if (new Date(start).toISOString().slice(0, 10) !== day) return null;
  const time = Date.parse(value ?? "");
  return Number.isNaN(time) ? null : time;
}

/** Width and height of a whole PNG file, or null when it is not one. */
export function pngSize(
  file: Buffer,
): { width: number; height: number } | null {
  if (
    file.length < 45 ||
    file.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
    file.toString("latin1", 12, 16) !== "IHDR" ||
    file.toString("latin1", file.length - 8, file.length - 4) !== "IEND"
  ) {
    return null;
  }
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

/** Images in Markdown with their alternative text. */
export function imagesWithAlt(
  markdown: string,
): Array<{ src: string; alt: string }> {
  const text = shownMarkdown(markdown);
  return [
    ...[...text.matchAll(/!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?[^)]*\)/g)].map(
      (hit) => ({ src: hit[2] ?? "", alt: plain(hit[1]) }),
    ),
    ...[...parsePage(text).querySelectorAll("img")].map((image) => ({
      src: image.getAttribute("src") ?? "",
      alt: plain(image.getAttribute("alt")),
    })),
  ];
}

/** The alternative text of a picture, or of the one inside an element. */
export function photoName(element: Element): string {
  if (element.closest('[aria-hidden="true"]') !== null) return "";
  return plain(element.getAttribute("alt")) || spokenName(element);
}

/**
 * What takes the place of a photo in a row that has none: a picture, an
 * element named after one, or an empty box.
 */
export function standIns(row: Element): string[] {
  return [...row.querySelectorAll("*")]
    .filter((element) => {
      const svg = element.closest("svg");
      if (svg !== null && svg !== element) return false;
      if (["img", "picture"].includes(element.localName)) return true;
      if (
        /photo|thumb|placeholder|picture|image/i.test(
          element.getAttribute("class") ?? "",
        )
      ) {
        return true;
      }
      return (
        !["svg", "br", "wbr"].includes(element.localName) &&
        element.querySelector("svg, img") === null &&
        sameName(element.textContent ?? "").trim() === ""
      );
    })
    .map((element) => element.outerHTML.slice(0, 120));
}

/** How many shapes an SVG draws; those only defined do not count. */
export function shapeCount(svg: Element): number {
  return [
    ...svg.querySelectorAll(
      "path, rect, circle, ellipse, line, polyline, polygon, use",
    ),
  ].filter(
    (shape) =>
      shape.closest("defs, clipPath, mask, pattern, symbol, marker") === null,
  ).length;
}

/**
 * Paragraphs and list items of Markdown as plain text: no list marks, quote
 * marks, emphasis or code marks. A line break that GitHub shows starts a new
 * one; one inside a paragraph does not.
 */
export function markdownBlocks(markdown: string): string[] {
  return shownMarkdown(markdown)
    .split(/\n[ \t]*\n|(?: {2,}|\\)\n|\n(?=[ \t]*(?:[-*+]|\d+[.)])[ \t])/)
    .map((block) =>
      block
        .trim()
        .replace(/^(?:>|[-*+]|\d+[.)])[ \t]+/, "")
        .replace(/[*`]|(?<!\w)_|_(?!\w)/g, "")
        .trim(),
    )
    .filter((block) => block !== "");
}
