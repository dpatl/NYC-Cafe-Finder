/**
 * Reading the mood board (task 237): its palettes, the files it loads and the
 * links in its README. Pure functions over text, tested in
 * `tests/mood-board.test.ts`. They need a DOM (`DOMParser`).
 */
import postcss, { type Declaration } from "postcss";

export function parsePage(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

const COLOUR_VALUE = /^(?:#[0-9a-f]{3,8}|(?:oklch|oklab|rgba?|hsla?)\(.*\))$/i;

function isTopLevel(declaration: Declaration): boolean {
  return declaration.parent?.parent?.type === "root";
}

/** Names of the colour tokens the top-level `:root` rule defines. */
export function colourTokens(css: string): string[] {
  const names = new Set<string>();
  postcss.parse(css).walkDecls(/^--/, (declaration) => {
    const rule = declaration.parent;
    if (
      rule?.type === "rule" &&
      (rule as postcss.Rule).selectors.includes(":root") &&
      isTopLevel(declaration) &&
      COLOUR_VALUE.test(declaration.value.trim())
    ) {
      names.add(declaration.prop);
    }
  });
  return [...names];
}

/**
 * Custom properties of `[data-direction="x"]` rules, as the browser would see
 * them: the last one wins. Rules inside `@media` and the like do not count,
 * nor do selectors that only start with the attribute.
 */
export function palette(css: string, direction: string): Map<string, string> {
  const wanted = new RegExp(
    `^(?:section)?\\[\\s*data-direction\\s*=\\s*(["']?)${direction}\\1\\s*\\]$`,
  );
  const found = new Map<string, string>();
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type !== "root") return;
    if (!rule.selectors.some((selector) => wanted.test(selector))) return;
    rule.each((node) => {
      if (node.type === "decl" && node.prop.startsWith("--")) {
        found.set(node.prop, node.value.trim());
      }
    });
  });
  return found;
}

/** Every address CSS loads: `url()`, `@import` and `image-set()` strings. */
export function cssRefs(css: string): string[] {
  const refs: string[] = [];
  const fromValue = (value: string): void => {
    const url = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*?))\s*\)/gi;
    for (const hit of value.matchAll(url)) {
      refs.push(hit[1] ?? hit[2] ?? hit[3] ?? "");
    }
    if (/image-set\(/i.test(value)) {
      const rest = value.replace(url, "").replace(/type\([^)]*\)/gi, "");
      for (const hit of rest.matchAll(/"([^"]*)"|'([^']*)'/g)) {
        refs.push(hit[1] ?? hit[2] ?? "");
      }
    }
  };
  postcss.parse(css).walk((node) => {
    if (node.type === "decl") fromValue(node.value);
    if (node.type === "atrule" && node.name.toLowerCase() === "import") {
      const text = /^\s*(?:"([^"]*)"|'([^']*)')/.exec(node.params);
      if (text) refs.push(text[1] ?? text[2] ?? "");
      else fromValue(node.params);
    }
  });
  return refs;
}

/** Every address the page itself loads. Plain links (`a href`) are left out. */
export function pageRefs(page: Document): string[] {
  const refs: string[] = [];
  for (const element of page.querySelectorAll("*")) {
    const tag = element.localName;
    for (const { name, value } of element.attributes) {
      if (["src", "poster", "background"].includes(name)) refs.push(value);
      if (name === "data" && tag === "object") refs.push(value);
      if (name === "srcset" || name === "imagesrcset") {
        for (const part of value.split(/,\s+|,$/)) {
          const url = part.trim().split(/\s+/)[0];
          if (url) refs.push(url);
        }
      }
      if (
        (name === "href" || name === "xlink:href") &&
        !["a", "area"].includes(tag)
      ) {
        refs.push(value);
      }
      if (name === "style") refs.push(...cssRefs(`x{${value}}`));
    }
    if (tag === "style") refs.push(...cssRefs(element.textContent ?? ""));
  }
  return refs;
}

/**
 * The path a reference names, relative to the mood board folder, or null when
 * it is not a relative path that stays inside the folder. `from` is the folder
 * of the file holding the reference.
 */
export function localPath(ref: string, from = ""): string | null {
  const bare = ref.trim().replace(/[?#].*$/, "");
  if (bare === "" || /^[a-z][a-z0-9+.-]*:|^[/\\]|\\/i.test(bare)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    return null;
  }
  const parts = from === "" ? [] : from.split("/");
  for (const part of decoded.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return null;
    } else parts.push(part);
  }
  return parts.length === 0 ? null : parts.join("/");
}

/** Markdown as shown: without HTML comments and fenced code. */
export function shownMarkdown(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "");
}

/** Addresses of the images in Markdown: `![alt](src)` and `<img src>`. */
export function markdownImages(markdown: string): string[] {
  const text = shownMarkdown(markdown);
  return [
    ...[...text.matchAll(/!\[[^\]]*\]\(\s*<?([^\s)>]+)>?[^)]*\)/g)].map(
      (hit) => hit[1] ?? "",
    ),
    ...[...parsePage(text).querySelectorAll("img")].map(
      (image) => image.getAttribute("src") ?? "",
    ),
  ];
}

export interface MarkdownLink {
  url: string;
  /** Position of the link in the text it was found in. */
  index: number;
  end: number;
}

/** Links in Markdown, images left out. */
export function markdownLinks(markdown: string): MarkdownLink[] {
  const link =
    /(?<!!)\[(?:!\[[^\]]*\]\([^)]*\)|[^\]])*\]\(\s*<?([^\s)>]+)>?[^)]*\)|<(https?:[^>\s]+)>/g;
  return [...markdown.matchAll(link)].map((hit) => ({
    url: hit[1] ?? hit[2] ?? "",
    index: hit.index,
    end: hit.index + hit[0].length,
  }));
}

/** The text under the first heading matching `title`, up to its next peer. */
export function markdownSection(
  markdown: string,
  title: RegExp,
): string | null {
  const rows = shownMarkdown(markdown).split("\n");
  const level = (row: string): number =>
    /^(#{1,6})\s/.exec(row)?.[1]?.length ?? 0;
  const start = rows.findIndex((row) => level(row) > 0 && title.test(row));
  if (start === -1) return null;
  const rest = rows.slice(start + 1);
  const end = rest.findIndex(
    (row) => level(row) > 0 && level(row) <= level(rows[start] ?? ""),
  );
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

/** One address, so that the page and the README can be compared. */
export function sameUrl(url: string): string {
  return new URL(url).href.replace(/\/$/, "");
}

/** Lower case, letters and digits only: "Source Sans 3" -> "sourcesans3". */
export function squash(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Text without extra white space. */
export function plain(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** True for text of at least five words once links are taken out. */
export function isSentence(text: string): boolean {
  const words = text
    .replace(/https?:\S+/g, " ")
    .match(/\p{L}[\p{L}\p{M}'\u2019-]*/gu);
  return (words ?? []).length >= 5;
}
