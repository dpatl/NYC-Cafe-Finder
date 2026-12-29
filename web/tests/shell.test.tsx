// @vitest-environment jsdom
//
// Task 240, criteria 1 to 6: the responsive shell (header, nav, footer, page
// frame) and the not-found page. Criterion 7 needs a real browser.
// Amended by task 336: this is the shell of the owner's pages; the visitors'
// is in `visitor-shell.test.tsx`.
//
// Surface assumed, all of it named in the spec:
// - `src/components/shell/{site-header,nav-links,site-footer}.tsx` and
//   `src/app/not-found.tsx` exist. They are tested through the rendered layout,
//   so their export names and props are free.
// - The layout is an async function with no async component nested in it. The
//   data label comes from `getDataset()` in `@/lib/data`.
// - The current path comes from `usePathname` in `next/navigation`.
// - A nav link gets its phone height from a height or min-height class: that
//   holds whatever the text size, and can be read without a browser.
import { within } from "@testing-library/react";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findHardCodedColours } from "./helpers/colour-scan";
import {
  compileCss,
  declarationsFor,
  radiusPx,
  resolveVars,
  rootVariables,
} from "./helpers/design-css";
import { readWeb, walkWeb } from "./helpers/repo";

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

const ROUTES = ["/cafes", "/conflicts", "/explore", "/map"];
const LOADED_AT = "2026-12-09T08:30:00.000Z";

const NEW_FILES = [
  "src/components/shell/site-header.tsx",
  "src/components/shell/nav-links.tsx",
  "src/components/shell/site-footer.tsx",
  "src/app/not-found.tsx",
];

function loads(origin: "fixture" | "supabase", generatedAt = LOADED_AT): void {
  state.load = () =>
    Promise.resolve({ meta: { origin, generated_at: generatedAt } });
}

/** Renders the root layout at a path and puts its body in the document. */
async function renderShell(
  path: string | null = "/cafes",
  children: ReactNode = "page",
): Promise<HTMLElement> {
  state.path = path;
  const layout = (await import("../src/app/layout"))
    .default as unknown as (props: {
    children: ReactNode;
  }) => Promise<ReactElement>;
  const markup = renderToStaticMarkup(await layout({ children }));
  document.body.innerHTML = new DOMParser().parseFromString(
    markup,
    "text/html",
  ).body.innerHTML;
  return document.body;
}

async function notFoundElement(): Promise<ReactElement> {
  // The path is in a variable so that a missing file fails these tests only.
  const file = "../src/app/not-found.tsx";
  const page = ((await import(/* @vite-ignore */ file)) as { default: unknown })
    .default as () => ReactElement | Promise<ReactElement>;
  return page.constructor.name === "AsyncFunction"
    ? await page()
    : createElement(page as () => ReactElement);
}

const banner = (body: HTMLElement) => within(body).getByRole("banner");
const footer = (body: HTMLElement) => within(body).getByRole("contentinfo");
const linksIn = (element: HTMLElement) =>
  within(element).queryAllByRole("link");
const hrefsOf = (links: HTMLElement[]) =>
  links.map((link) => link.getAttribute("href"));
const classesOf = (element: Element | null): string[] =>
  (element?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const textOf = (element: Element): string =>
  (element.textContent ?? "").replace(/\s+/g, " ").trim();

/** hrefs of everything marked as the current page, in the whole shell. */
const current = (body: HTMLElement) =>
  [...body.querySelectorAll('[aria-current]:not([aria-current="false"])')].map(
    (element) =>
      `${element.getAttribute("href")} ${element.getAttribute("aria-current")}`,
  );

beforeEach(() => loads("fixture"));

afterEach(() => {
  document.body.innerHTML = "";
});

describe("criterion 1: one banner, one main and one contentinfo", () => {
  it("each landmark is there once, in reading order, none inside another", async () => {
    const body = await renderShell();
    const marks = ["banner", "main", "contentinfo"].map((role) => {
      const found = within(body).getAllByRole(role);
      expect(found, role).toHaveLength(1);
      return found[0]!;
    });
    for (const [index, mark] of marks.slice(1).entries()) {
      expect(
        marks[index]!.compareDocumentPosition(mark) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(marks[index]!.contains(mark)).toBe(false);
    }
  });

  it("the page content is inside main only, once", async () => {
    const text = "Zażółć café ☕ 咖啡 content";
    const body = await renderShell("/cafes", <p data-testid="child">{text}</p>);
    const child = within(body).getByTestId("child");
    expect(within(body).getByRole("main").contains(child)).toBe(true);
    expect(body.textContent?.split(text)).toHaveLength(2);
  });

  it.each([null, "", false])(
    "page content %j: landmarks stay",
    async (child) => {
      const body = await renderShell("/cafes", child);
      for (const role of ["banner", "main", "contentinfo"]) {
        expect(within(body).getAllByRole(role), role).toHaveLength(1);
      }
      expect(textOf(within(body).getByRole("main"))).toBe("");
    },
  );

  it("the layout is still rendered on each request", async () => {
    const layout = await import("../src/app/layout");
    expect(layout.dynamic).toBe("force-dynamic");
  });

  it("header, main and footer share one content width", async () => {
    const body = await renderShell();
    const widths = ["banner", "main", "contentinfo"].map((role) => {
      const mark = within(body).getByRole(role);
      const frame =
        mark.closest('[class*="max-w-"]') ??
        mark.querySelector('[class*="max-w-"]');
      return classesOf(frame).filter((name) => /(?:^|:)max-w-/.test(name));
    });
    expect(widths[0]).not.toEqual([]);
    expect(widths[1]).toEqual(widths[0]);
    expect(widths[2]).toEqual(widths[0]);
  });
});

describe("criterion 2: the header's links on the owner's pages; no links in the footer", () => {
  it("the header has the product name and the four sections, nothing else", async () => {
    const header = banner(await renderShell());
    expect(hrefsOf(linksIn(header)).sort()).toEqual(["/", ...ROUTES].sort());
    const home = linksIn(header).find((a) => a.getAttribute("href") === "/")!;
    expect(textOf(home)).toBe("NYC Cafe Finder");
  });

  it("the nav holds the four links once, in today's order and wording", async () => {
    const nav = within(banner(await renderShell())).getByRole("navigation");
    expect(hrefsOf(linksIn(nav))).toEqual(ROUTES);
    expect(linksIn(nav).map(textOf)).toEqual([
      "Cafes",
      "Conflicts",
      "Explore",
      "Map",
    ]);
  });

  it("there is no menu button", async () => {
    const header = banner(await renderShell());
    expect(
      header.querySelector("button, details, summary, [role=button]"),
    ).toBeNull();
  });

  it.each(["fixture", "supabase", "failed"] as const)(
    "the footer has no links (%s)",
    async (mode) => {
      if (mode === "failed") state.load = () => Promise.reject(new Error("x"));
      else loads(mode);
      expect(
        footer(await renderShell()).querySelectorAll("a, [href], [role=link]"),
      ).toHaveLength(0);
    },
  );

  it("the footer has the product name and a line saying what the site is", async () => {
    const foot = footer(await renderShell());
    expect(textOf(foot)).toContain("NYC Cafe Finder");
    const lines = [...foot.querySelectorAll("*")]
      .filter(
        (el) => el.querySelector("time") === null && el.tagName !== "TIME",
      )
      .map(textOf)
      .filter((text) => text !== "NYC Cafe Finder")
      .filter((text) => text.split(" ").length >= 4);
    expect(lines).not.toEqual([]);
  });

  it("the product name is in the heading font, at the weight that is loaded", async () => {
    const header = banner(await renderShell());
    const home = linksIn(header).find((a) => a.getAttribute("href") === "/")!;
    const names = [home, ...home.querySelectorAll("*")].flatMap(classesOf);
    expect(names).toContain("font-heading");
    expect(names).toContain("font-medium");
    expect(names.filter((n) => /font-(semi|extra)?bold/.test(n))).toEqual([]);
  });

  it("every header link has the token focus ring", async () => {
    const without = linksIn(banner(await renderShell()))
      .filter((link) => {
        const names = classesOf(link);
        return !(
          names.includes("focus-visible:ring-2") &&
          names.includes("focus-visible:ring-ring")
        );
      })
      .map(textOf);
    expect(without).toEqual([]);
  });
});

describe('criterion 3: aria-current="page" marks the current section', () => {
  it.each([
    ["/cafes", "/cafes"],
    // Task 307: the owner's cafe page moved from /cafes/<id>.
    ["/admin/cafes/739", "/cafes"],
    ["/admin/cafes/999999", "/cafes"],
    ["/conflicts", "/conflicts"],
    ["/explore", "/explore"],
    ["/map", "/map"],
  ])("at %s only the %s link is marked", async (path, href) => {
    expect(current(await renderShell(path))).toEqual([`${href} page`]);
  });

  it.each([
    ["the home page", "/"],
    ["no path", null],
    ["an empty path", ""],
    ["an unknown path", "/nope"],
    ["a longer word starting with /cafes", "/cafes-old"],
    ["a longer word starting with /map", "/mapping"],
    ["a longer word starting with /explore", "/explorer/1"],
    ["the start of a section name", "/caf"],
    ["a section name deeper in the path", "/nope/cafes"],
    ["another case", "/Cafes"],
    ["an accented look-alike", "/caf%C3%A9s"],
    ["a zero-width character", "/cafes\u200b"],
    // Task 307: /cafes/<id> is for visitors now, not part of the owner's list.
    ["the public cafe address", "/cafes/739"],
    ["a public cafe address with an unknown id", "/cafes/999999"],
    ["a public cafe address with one digit", "/cafes/1"],
    ["the start of the owner's address", "/admin"],
    ["a longer word starting with /admin/cafes", "/admin/cafes-old/739"],
    ["the owner's address deeper in the path", "/nope/admin/cafes/739"],
    ["the owner's address in another case", "/Admin/Cafes/739"],
  ])("%s (%j): no link is marked", async (_label, path) => {
    const body = await renderShell(path);
    expect(current(body)).toEqual([]);
    // Task 336: the section links are on the owner's pages only.
    const owner = path === "/admin" || path?.startsWith("/admin/") === true;
    expect(hrefsOf(linksIn(banner(body)))).toEqual(
      owner ? ["/", ...ROUTES] : ["/"],
    );
  });

  it("the mark is not colour alone", async () => {
    const nav = within(banner(await renderShell("/conflicts"))).getByRole(
      "navigation",
    );
    const link = (href: string) =>
      linksIn(nav).find((a) => a.getAttribute("href") === href)!;
    const parts = (href: string) => [
      link(href),
      ...link(href).querySelectorAll("*"),
    ];
    const others = new Set(parts("/explore").flatMap(classesOf));
    const tokens = [
      ...rootVariables(readWeb("src/app/globals.css")).keys(),
    ].map((name) => name.slice(2));
    const isColour = (name: string): boolean => {
      const utility = name
        .split(":")
        .at(-1)!
        .replace(/\/\d+$/, "");
      return tokens.some((token) =>
        new RegExp(`^(bg|text|border(-[trblxy])?|decoration)-${token}$`).test(
          utility,
        ),
      );
    };
    const marks = parts("/conflicts")
      .flatMap(classesOf)
      .filter((name) => !others.has(name) || /(^|:)(group-)?aria-/.test(name))
      .filter((name) => !/hover:|focus|active:/.test(name))
      .filter((name) => !isColour(name));
    const extraElements = parts("/conflicts").length - parts("/explore").length;
    expect(marks.length + extraElements).toBeGreaterThan(0);
  });
});

describe("criterion 4: the data label is in the footer, not the header", () => {
  const label = (body: HTMLElement) => textOf(footer(body));

  function expectNoLabelIn(header: HTMLElement): void {
    expect(header.querySelector("time")).toBeNull();
    expect(textOf(header)).not.toMatch(/fixture|live|loaded/i);
  }

  it.each([
    ["fixture", "fixture"],
    ["supabase", "live"],
  ] as const)(
    "%s: the footer says %s with the load time",
    async (origin, word) => {
      loads(origin);
      const body = await renderShell();
      const times = footer(body).querySelectorAll("time");
      expect(times).toHaveLength(1);
      expect(times[0]!.getAttribute("datetime")).toBe(LOADED_AT);
      expect(textOf(times[0]!)).toBe("2026-12-09 08:30 UTC");
      expect(label(body)).toMatch(/loaded 2026-12-09 08:30 UTC/);
      const words = [...footer(body).querySelectorAll("*")].map(textOf);
      expect(words).toContain(word);
      expect(words).not.toContain(word === "live" ? "fixture" : "live");
      expect(label(body)).not.toContain("data not loaded");
      expectNoLabelIn(banner(body));
    },
  );

  it.each([
    ["an Error", () => Promise.reject(new Error("secret-detail"))],
    ["a value that is not an Error", () => Promise.reject("secret-detail")],
    [
      "an error thrown at once",
      () => {
        throw new Error("secret-detail");
      },
    ],
  ])("the source fails with %s: the shell stays", async (_label, load) => {
    state.load = load;
    const body = await renderShell("/conflicts");
    expect(label(body)).toContain("data not loaded");
    expect(footer(body).querySelector("time")).toBeNull();
    expect(body.innerHTML).not.toContain("secret-detail");
    expect(hrefsOf(linksIn(banner(body))).sort()).toEqual(
      ["/", ...ROUTES].sort(),
    );
    expect(within(banner(body)).getAllByRole("navigation")).toHaveLength(1);
    expect(current(body)).toEqual(["/conflicts page"]);
    expectNoLabelIn(banner(body));
  });

  it.each([
    [
      "with an offset, over midnight",
      "2026-12-09T23:30:00-05:00",
      "2026-12-10 04:30 UTC",
    ],
    ["that is not a date", "not a date", "not a date"],
  ])("a load time %s reads as it does today", async (_label, iso, shown) => {
    loads("supabase", iso);
    const time = footer(await renderShell()).querySelector("time");
    expect(time?.getAttribute("datetime")).toBe(iso);
    expect(textOf(time!)).toBe(shown);
  });
});

describe("criterion 5: the not-found page", () => {
  it.each(["/nope", "/cafes/999999", "/admin/cafes/999999"])(
    "at %s: the site header, one h1, a sentence and a link to /",
    async (path) => {
      const body = await renderShell(path, await notFoundElement());
      for (const role of ["banner", "main", "contentinfo"]) {
        expect(within(body).getAllByRole(role), role).toHaveLength(1);
      }
      const main = within(body).getByRole("main");
      const headings = within(body).getAllByRole("heading", { level: 1 });
      expect(headings).toHaveLength(1);
      expect(main.contains(headings[0]!)).toBe(true);
      expect(textOf(headings[0]!)).not.toBe("");

      expect(hrefsOf(linksIn(main))).toEqual(["/"]);
      // Amended by task 284 (was: any text): "/" is the search now.
      expect(textOf(linksIn(main)[0]!)).toBe("Back to the search");
      expect(classesOf(linksIn(main)[0]!)).toEqual(
        expect.arrayContaining([
          "focus-visible:ring-2",
          "focus-visible:ring-ring",
        ]),
      );

      const sentences = [...main.querySelectorAll("p")].map(textOf);
      expect(sentences.some((text) => text.split(" ").length >= 4)).toBe(true);
    },
  );
});

describe("criterion 6: the new files use the new look", () => {
  it.each(NEW_FILES)("%s: tokens only, no old-look class", (file) => {
    const source = readWeb(file);
    expect(findHardCodedColours(source)).toEqual([]);
    expect(source).not.toMatch(/border-2|shadow-pop|font-extrabold/);
    expect(source).not.toMatch(/style=\{/);
  });

  it("sweep: the same holds for every file in src/components/shell", () => {
    const files = walkWeb("src", "components", "shell").filter(
      (file) => !/\.test\.tsx?$/.test(file),
    );
    expect(files).toEqual(
      expect.arrayContaining(NEW_FILES.filter((f) => f.includes("/shell/"))),
    );
    const bad = files.filter((file) => {
      const source = readWeb(file);
      return (
        findHardCodedColours(source).length > 0 ||
        /border-2|shadow-pop|font-extrabold/.test(source)
      );
    });
    expect(bad).toEqual([]);
  });
});

describe("the phone rules that can be read without a browser", () => {
  const selector = (name: string): string =>
    `.${name.replace(/[^\w-]/g, (char) => `\\${char}`)}`;

  it("each nav link is at least 44px high at phone width", async () => {
    const nav = within(banner(await renderShell())).getByRole("navigation");
    const links = linksIn(nav);
    const css = await compileCss(readWeb("src/app/globals.css"), [
      ...new Set([nav, ...nav.querySelectorAll("*")].flatMap(classesOf)),
    ]);
    const variables = rootVariables(css);
    // Rules inside @media (sm: and up) are left out, so this is the phone.
    const phone = (element: Element, prop: string): string[] =>
      classesOf(element).flatMap(
        (name) => declarationsFor(css, selector(name)).get(prop) ?? [],
      );
    for (const link of links) {
      const heights = ["height", "min-height"]
        .flatMap((prop) => phone(link, prop))
        .map((value) => resolveVars(value, variables))
        .filter((value) => /^(?:calc\(|[\d.]+(?:px|rem)$)/.test(value))
        .map(radiusPx);
      expect(Math.max(0, ...heights), textOf(link)).toBeGreaterThanOrEqual(44);
      // A height does nothing on an inline link.
      const display = [
        ...phone(link, "display"),
        ...phone(link.parentElement!, "display").filter((v) =>
          /flex|grid/.test(v),
        ),
      ];
      expect(
        display.some((value) => value !== "inline"),
        `${textOf(link)} is not inline`,
      ).toBe(true);
    }
  });

  it("the nav never wraps onto a second row", async () => {
    const nav = within(banner(await renderShell())).getByRole("navigation");
    const wrapping = [nav, ...nav.querySelectorAll("*")]
      .flatMap(classesOf)
      .filter((name) => /(?:^|:)flex-wrap(?:-reverse)?$/.test(name));
    expect(wrapping).toEqual([]);
  });
});

describe("the documents describe the new shell", () => {
  const readme = (): string => readWeb("README.md").replace(/\s+/g, " ");

  it("README says the footer, not the header, shows live or fixture", () => {
    expect(readme()).not.toMatch(/header (?:then )?(?:says|shows) "live"/i);
    expect(readme()).toMatch(/footer[^.|]*"live"/i);
  });

  it("README's folder table lists the shell folder and the not-found page", () => {
    const rows = readWeb("README.md")
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .join("\n");
    expect(rows).toMatch(/shell\//);
    expect(rows).toContain("src/app/not-found.tsx");
  });

  it("DESIGN.md's shell sentence names the footer; secondary is not the header", () => {
    const design = readWeb("DESIGN.md");
    expect(design).not.toMatch(/today's header/i);
    const start = design.indexOf("- The app shell (");
    expect(start).toBeGreaterThan(-1);
    const bullet = design.slice(start).split(/\n(?:- |\n)/)[0];
    expect(bullet).toMatch(/footer/i);
  });
});
