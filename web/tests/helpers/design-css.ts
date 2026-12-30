/**
 * Reading `src/app/globals.css` (task 238): what its variables resolve to and
 * what Tailwind makes of them. Pure functions apart from `compileCss`, which
 * runs the installed Tailwind on the text (no network, no build). Tested in
 * `tests/design-tokens.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import postcss, { type Declaration, type Node } from "postcss";
import { compile } from "tailwindcss";
import { webPath } from "./repo";

/** The CSS the browser gets for these classes, plus every base rule. */
export async function compileCss(
  css: string,
  classes: string[],
): Promise<string> {
  const compiler = await compile(css, {
    base: webPath("src", "app"),
    loadStylesheet: async (id, base) => {
      const file = id.startsWith(".")
        ? path.resolve(base, id)
        : webPath("node_modules", id, id.endsWith(".css") ? "" : "index.css");
      return {
        path: file,
        base: path.dirname(file),
        content: readFileSync(file, "utf8"),
      };
    },
  });
  return compiler.build(classes);
}

/** Names of the at-rules around a node, outermost first: ["layer base"]. */
function wrappers(node: Node): string[] {
  const names: string[] = [];
  let parent = node.parent as Node | undefined;
  while (parent !== undefined && parent.type !== "root") {
    if (parent.type === "atrule") {
      const rule = parent as postcss.AtRule;
      names.unshift(`${rule.name} ${rule.params}`.trim());
    }
    parent = parent.parent as Node | undefined;
  }
  return names;
}

export type Theme = "light" | "dark";
export const THEMES: readonly Theme[] = ["light", "dark"];

const SCHEME = /^media \(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)$/i;

/**
 * Custom properties on `:root`, as a device in this theme sees them (task
 * 409). A rule outside any layer beats Tailwind's `@layer theme`, as in the
 * browser; within each, the last value wins. A `prefers-color-scheme` rule
 * adds no weight: a light value written after the dark one beats it.
 */
export function rootVariables(
  css: string,
  theme: Theme = "light",
): Map<string, string> {
  const layered = new Map<string, string>();
  const plain = new Map<string, string>();
  postcss.parse(css).walkDecls(/^--/, (declaration) => {
    const rule = declaration.parent;
    if (rule?.type !== "rule") return;
    if (!(rule as postcss.Rule).selectors.includes(":root")) return;
    const around = wrappers(rule)
      .filter((name) => SCHEME.exec(name)?.[1]?.toLowerCase() !== theme)
      .join();
    if (around === "") plain.set(declaration.prop, declaration.value.trim());
    if (around === "layer theme") {
      layered.set(declaration.prop, declaration.value.trim());
    }
  });
  return new Map([...layered, ...plain]);
}

/**
 * Declarations for a selector (`h1`, `.shadow-soft`) in source order: a later
 * rule replaces an earlier one, whichever layer it is in. Rules inside
 * `@media` and `@supports` are left out.
 */
export function declarationsFor(
  css: string,
  selector: string,
): Map<string, string> {
  const found = new Map<string, string>();
  postcss.parse(css).walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    if (wrappers(rule).some((name) => !name.startsWith("layer "))) return;
    rule.each((node) => {
      if (node.type === "decl") found.set(node.prop, node.value.trim());
    });
  });
  return found;
}

/** Splits at commas that are not inside quotes or brackets. */
export function splitList(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let part = "";
  for (const char of value) {
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(part.trim());
      part = "";
      continue;
    }
    part += char;
  }
  parts.push(part.trim());
  return parts.filter((item) => item !== "");
}

/** Replaces every `var()`. Throws on an unknown name or a loop. */
export function resolveVars(
  value: string,
  variables: ReadonlyMap<string, string>,
  seen: readonly string[] = [],
): string {
  const start = value.search(/(?<![\w-])var\(/);
  if (start === -1) return value.replace(/\s+/g, " ").trim();
  let end = start + 4;
  for (let depth = 1; depth > 0; end += 1) {
    if (end >= value.length) throw new Error(`Unclosed var() in "${value}"`);
    if (value[end] === "(") depth += 1;
    if (value[end] === ")") depth -= 1;
  }
  const inside = value.slice(start + 4, end - 1);
  const comma = inside.indexOf(",");
  const name = (comma === -1 ? inside : inside.slice(0, comma)).trim();
  const own = variables.get(name);
  if (seen.includes(name)) throw new Error(`${name} refers to itself`);
  if (own === undefined && comma === -1) throw new Error(`${name} is not set`);
  const replaced =
    own === undefined
      ? resolveVars(inside.slice(comma + 1), variables, seen)
      : resolveVars(own, variables, [...seen, name]);
  return resolveVars(
    `${value.slice(0, start)}${replaced}${value.slice(end)}`,
    variables,
    seen,
  );
}

/** Family names of a `font-family` value, without their quotes. */
export function fontFamilies(value: string): string[] {
  return splitList(value).map((name) => name.replace(/^(["'])(.*)\1$/, "$2"));
}

export interface FontFace {
  family: string;
  weight: string;
  style: string;
  display: string;
  /** Each `url()` in `src`, as written. */
  urls: string[];
}

export function fontFaces(css: string): FontFace[] {
  const faces: FontFace[] = [];
  postcss.parse(css).walkAtRules(/^font-face$/i, (rule) => {
    const get = (prop: string): string =>
      (
        rule.nodes?.findLast(
          (node): node is Declaration =>
            node.type === "decl" && node.prop.toLowerCase() === prop,
        )?.value ?? ""
      ).trim();
    faces.push({
      family: fontFamilies(get("font-family"))[0] ?? "",
      weight: get("font-weight") || "400",
      style: get("font-style") || "normal",
      display: get("font-display"),
      urls: [
        ...get("src").matchAll(
          /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*?))\s*\)/gi,
        ),
      ].map((hit) => hit[1] ?? hit[2] ?? hit[3] ?? ""),
    });
  });
  return faces;
}

/**
 * Pixels of a length with every `var()` already resolved: `0`, `2px`,
 * `calc(0px - 0.25rem)`, `max(...)`. Less than zero is drawn as zero.
 */
export function radiusPx(value: string): number {
  const sum = value
    .replace(/(\d*\.?\d+)(rem|px)/g, (_all, size: string, unit: string) =>
      String(Number(size) * (unit === "rem" ? 16 : 1)),
    )
    .replace(/\bcalc\(/g, "(");
  if (!/^(?:[\d\s.+\-*/(),]|\bmax\(|\bmin\()+$/.test(sum)) {
    throw new Error(`Cannot read the length "${value}"`);
  }
  const result: unknown = new Function(
    "max",
    "min",
    `"use strict"; return (${sum});`,
  )(Math.max, Math.min);
  if (typeof result !== "number" || !Number.isFinite(result)) {
    throw new Error(`Cannot read the length "${value}"`);
  }
  return Math.max(0, result);
}

/**
 * True when a `box-shadow` layer list draws nothing but is still a list, such
 * as `0 0 #0000`. The keyword `none` is not one: Tailwind joins the shadow
 * with the focus ring in one list, and `none` in a list makes the browser drop
 * all of it, so the ring would vanish.
 */
export function isFlatShadowList(value: string): boolean {
  const layers = splitList(value);
  return (
    layers.length > 0 &&
    layers.every((layer) => {
      const lengths = layer
        .replace(/[a-z-]+\([^)]*\)|#[0-9a-f]+/gi, " ")
        .match(/(?<![\w.-])-?\d*\.?\d+(?:px|r?em)?(?![\w.%])/g);
      if (lengths === null || lengths.length < 2) return false;
      return (
        lengths.every((length) => Number.parseFloat(length) === 0) ||
        /(?:^|\s)(?:transparent|#[0-9a-f]{3}0|#[0-9a-f]{6}00)(?:\s|$)|\/\s*0(?:\.0+)?%?\s*\)/i.test(
          layer,
        )
      );
    })
  );
}
