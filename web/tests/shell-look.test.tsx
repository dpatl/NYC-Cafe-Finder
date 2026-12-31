// @vitest-environment jsdom
//
// Task 412, criteria 3, 4 and 6: the shell in the look of redesign v2. Links,
// landmarks and owner or public rules are in `shell.test.tsx` and
// `visitor-shell.test.tsx`; the sweep for old classes in
// `morning-paper-sweep.test.ts`. Criterion 8 needs a real browser.
//
// The classes are compiled with the app's tokens, and what they do is read, so
// their names are free. Rows of the database do not reach the shell: only the
// source's name and load time do.
// Amended by task 452: "/" has no header or footer, so it is not among the paths.
import { within } from "@testing-library/react";
import postcss from "postcss";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  compileCss,
  fontFamilies,
  isFullyRound,
  radiusPx,
  resolveVars,
  rootVariables,
  THEMES,
} from "./helpers/design-css";
import { lookOf, type Look } from "./helpers/item-look";
import { readWeb } from "./helpers/repo";
import { minHeightOf } from "./helpers/search-items";
import { faintTexts, stylesIn, textPairs } from "./helpers/text-contrast";

const state = vi.hoisted(() => ({
  path: null as string | null,
  load: (): Promise<unknown> => Promise.reject(new Error("not set")),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePathname: () => state.path,
}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => state.load(),
}));

type Source = "fixture" | "supabase" | "failed";

async function shell(
  path: string | null,
  source: Source = "fixture",
): Promise<HTMLElement> {
  state.path = path;
  state.load = () =>
    source === "failed"
      ? Promise.reject(new Error("x"))
      : Promise.resolve({
          meta: { origin: source, generated_at: "2026-12-09T08:30:00.000Z" },
        });
  const layout = (await import("@/app/layout")).default as unknown as (props: {
    children: ReactNode;
  }) => Promise<ReactElement>;
  const markup = renderToStaticMarkup(await layout({ children: "page" }));
  document.body.innerHTML = new DOMParser().parseFromString(
    markup,
    "text/html",
  ).body.innerHTML;
  return document.body;
}

const banner = (body: HTMLElement) => within(body).getByRole("banner");
const footer = (body: HTMLElement) => within(body).getByRole("contentinfo");
const navLinks = (body: HTMLElement) =>
  within(within(banner(body)).getByRole("navigation")).getAllByRole("link");
const nameLink = (body: HTMLElement) =>
  within(banner(body)).getByRole("link", { name: "NYC Cafe Finder" });
const textOf = (element: Element): string =>
  (element.textContent ?? "").replace(/\s+/g, " ").trim();

const PATHS = [
  "/cafes/739/extra",
  "/nothing-here",
  "/cafes",
  "/admin",
  "/admin/cafes/739",
  "/conflicts",
  "/explore",
  "/map",
];
/** An owner path and the link that is marked on it. */
const MARKED = [
  ["/cafes", "/cafes"],
  ["/admin/cafes/739", "/cafes"],
  ["/conflicts", "/conflicts"],
  ["/conflicts/a/b", "/conflicts"],
  ["/explore", "/explore"],
  ["/explore/caf%C3%A9", "/explore"],
  ["/map", "/map"],
  ["/map/1", "/map"],
] as const;

/** The link, or the part in it, that has a background without any state. */
function fillOf(look: Look, link: Element): Map<string, string> | null {
  for (const each of [link, ...link.querySelectorAll("*")]) {
    const styles = stylesIn(look, each);
    const ground = styles.get("background-color");
    if (ground !== undefined && ground !== "transparent") return styles;
  }
  return null;
}

/** The value of an inherited property for this element, resolved. */
function inherited(look: Look, element: Element, prop: string): string | null {
  for (let each: Element | null = element; each; each = each.parentElement) {
    const value = stylesIn(look, each).get(prop);
    if (value !== undefined) return resolveVars(value, look.variables);
  }
  return null;
}

/**
 * What these classes draw of the old look, at any width and in any state:
 * thick or double rules, rules or fills in the text colour, capitals.
 */
async function oldLookOf(classes: Iterable<string>): Promise<string[]> {
  const css = await compileCss(readWeb("src/app/globals.css"), [...classes]);
  const variables = rootVariables(css);
  const found: string[] = [];
  postcss.parse(css).walkRules((rule) => {
    if (!rule.selector.startsWith(".")) return;
    rule.each((node) => {
      if (node.type !== "decl") return;
      const { prop, value } = node;
      const isBorder = /^(?:border|outline)(?:-|$)/.test(prop);
      const thick =
        isBorder &&
        prop.endsWith("-width") &&
        radiusPx(resolveVars(value, variables)) > 1;
      const double = /border|outline/.test(prop) && /\bdouble\b/.test(value);
      const ink =
        (isBorder || /^background(?:-color)?$/.test(prop)) &&
        /var\(--foreground\)/.test(value);
      const capitals = prop === "text-transform" && value !== "none";
      if (thick || double || ink || capitals) {
        found.push(`${rule.selector} ${prop}: ${value}`);
      }
    });
  });
  return found;
}

beforeEach(() => {
  state.path = null;
});
afterEach(() => {
  document.body.innerHTML = "";
});

describe("criterion 3: the header", () => {
  it.each(["/nothing-here", "/cafes"])(
    "at %s the product name is in the app's font at weight 700",
    async (path) => {
      const link = nameLink(await shell(path));
      const look = await lookOf(document.body);
      const inner = [link, ...link.querySelectorAll("*")].findLast((each) =>
        textOf(each).includes("NYC"),
      )!;
      expect(inherited(look, inner, "font-weight")).toBe("700");
      const family = inherited(look, inner, "font-family");
      if (family !== null) {
        expect(fontFamilies(family)[0]).toBe("-apple-system");
      }
    },
  );

  it.each(MARKED)(
    "at %s only the %s link is current, and only it is a filled pill",
    async (path, href) => {
      const links = navLinks(await shell(path));
      const look = await lookOf(document.body);
      const filled = links.filter((link) => fillOf(look, link) !== null);
      expect(filled.map((link) => link.getAttribute("href"))).toEqual([href]);
      expect(filled[0]!.getAttribute("aria-current")).toBe("page");
      const styles = fillOf(look, filled[0]!)!;
      expect(styles.get("background-color")).toBe("var(--secondary)");
      expect(
        isFullyRound(
          resolveVars(styles.get("border-radius") ?? "0px", look.variables),
        ),
      ).toBe(true);
    },
  );

  it.each(["/admin", "/admin/cafes-old/739"])(
    "at %s no link is current, so none is filled",
    async (path) => {
      const links = navLinks(await shell(path));
      const look = await lookOf(document.body);
      expect(links.filter((link) => fillOf(look, link) !== null)).toEqual([]);
      expect(links.filter((link) => link.ariaCurrent !== null)).toEqual([]);
    },
  );

  it("the nav is in sentence case at normal letter spacing", async () => {
    const links = navLinks(await shell("/explore"));
    const look = await lookOf(document.body);
    expect(links.map(textOf)).toEqual(["Cafes", "Conflicts", "Explore", "Map"]);
    for (const link of links) {
      for (const each of [link, ...link.querySelectorAll("*")]) {
        expect(inherited(look, each, "text-transform") ?? "none").toBe("none");
        expect(inherited(look, each, "letter-spacing") ?? "normal").toMatch(
          /^(?:normal|0(?:em|px|rem)?)$/,
        );
      }
    }
  });

  it.each(PATHS)(
    "at %s every shell link is at least 44px high",
    async (path) => {
      const body = await shell(path);
      const links = [banner(body), footer(body)].flatMap((part) =>
        within(part).queryAllByRole("link"),
      );
      expect(links.length).toBeGreaterThan(1);
      for (const link of links) {
        expect(await minHeightOf(link), textOf(link)).toBeGreaterThanOrEqual(
          44,
        );
      }
    },
  );
});

describe("spec, point 1: no ink, thick or double rules, no capitals", () => {
  it.each(
    PATHS.flatMap((path) =>
      (["fixture", "supabase", "failed"] as const).map(
        (source) => [path, source] as const,
      ),
    ),
  )("at %s with the source %s", async (path, source) => {
    const body = await shell(path, source);
    const classes = new Set(
      [banner(body), footer(body)].flatMap((part) =>
        [part, ...part.querySelectorAll("*")].flatMap((each) => [
          ...each.classList,
        ]),
      ),
    );
    expect(classes.size).toBeGreaterThan(5);
    expect(await oldLookOf(classes)).toEqual([]);
  });

  it.each([
    "border-t-4",
    "sm:border-b-3",
    "border-double",
    "border-foreground",
    "hover:border-foreground",
    "bg-foreground",
    "uppercase",
    "md:uppercase",
  ])("the check finds %s", async (name) => {
    expect(await oldLookOf([name])).not.toEqual([]);
  });

  it("the check allows a quiet 1px rule and the pill", async () => {
    const quiet = "border-t border-b border-border border-input bg-secondary";
    expect(
      await oldLookOf([...quiet.split(" "), "rounded-full", "font-bold"]),
    ).toEqual([]);
  });
});

describe("criterion 4: the footer's texts", () => {
  it("a public page: the name, its line and the Owner link", async () => {
    const foot = footer(await shell("/nothing-here"));
    expect([...foot.querySelectorAll("p, a")].map(textOf)).toEqual([
      "NYC Cafe Finder",
      "Cafes to work from in New York, picked from what people say about them.",
      "Owner",
    ]);
    expect(within(foot).getByRole("link").getAttribute("href")).toBe("/cafes");
  });

  it.each([
    ["fixture", "fixture loaded 2026-12-09 08:30 UTC"],
    ["supabase", "live loaded 2026-12-09 08:30 UTC"],
    ["failed", "data not loaded"],
  ] as const)("an owner page, source %s: %s", async (source, label) => {
    const foot = footer(await shell("/cafes", source));
    expect([...foot.querySelectorAll("p")].map(textOf)).toEqual([
      "NYC Cafe Finder",
      "A read-only viewer of the NYC cafe data.",
      label,
    ]);
  });
});

describe("criterion 6: text in the shell is at least 4.5:1", () => {
  const parts = async (path: string, source: Source): Promise<Look[]> => {
    const body = await shell(path, source);
    return Promise.all([banner(body), footer(body)].map(lookOf));
  };

  it.each(
    THEMES.flatMap((theme) =>
      (["fixture", "supabase", "failed"] as const).map(
        (source) => [theme, source] as const,
      ),
    ),
  )(
    "in %s, source %s: at rest and under the pointer",
    async (theme, source) => {
      for (const path of PATHS) {
        for (const look of await parts(path, source)) {
          for (const hovered of [false, true]) {
            const pairs = textPairs(look, theme, hovered);
            expect(pairs.length).toBeGreaterThan(0);
            expect(faintTexts(pairs), `${path} hovered: ${hovered}`).toEqual(
              [],
            );
          }
        }
      }
    },
  );

  it.each(THEMES)(
    "in %s the current nav item is measured on its own fill",
    async (theme) => {
      const variables = rootVariables(readWeb("src/app/globals.css"), theme);
      const [header] = await parts("/admin/cafes/739", "fixture");
      const pair = textPairs(header!, theme).find(
        ({ text }) => text === "Cafes",
      )!;
      expect(pair.ground).toBe(variables.get("--secondary"));
      expect(pair.ratio).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("the check finds a faint text, and measures on the nearest fill", async () => {
    document.body.innerHTML =
      '<div class="bg-card text-foreground"><p>fine</p><b class="bg-primary">dark on green</b><i class="hover:bg-foreground">hover</i></div>';
    const look = await lookOf(document.body.firstElementChild as HTMLElement);
    expect(faintTexts(textPairs(look, "light"))).toEqual([
      expect.stringMatching(/^dark on green: #16201a on #16703f is /),
    ]);
    expect(faintTexts(textPairs(look, "light", true))).toHaveLength(2);
  });
});
