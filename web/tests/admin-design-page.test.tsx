// @vitest-environment jsdom
//
// Task 410, criterion 8: the owner-only page `/admin/design` ("Design
// samples"), which shows the colour tokens and every primitive with its
// variants, in made-up text and without the dataset. The page is a plain
// (not async) component. How the primitives look is in
// `ui-primitives.test.tsx`; the served page, its status and its styles are in
// `smoke.test.ts`; criterion 10 needs a real browser.
import { cleanup, render, screen } from "@testing-library/react";
import { existsSync } from "node:fs";
import { createElement, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { badgeVariants } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { isOwnerPath } from "@/lib/site";
import { compileCss } from "./helpers/design-css";
import { colourTokens } from "./helpers/mood-board";
import { readWeb, walkWeb, webPath } from "./helpers/repo";
import { loadFixture } from "./helpers/rows";

const getDataset = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset,
}));

const FOLDER = "src/app/admin/design";
const ADDRESS = "/admin/design";

async function openPage(): Promise<HTMLElement> {
  const file = webPath(FOLDER, "page.tsx");
  if (!existsSync(file)) throw new Error(`Expected web/${FOLDER}/page.tsx`);
  const page = (await import(/* @vite-ignore */ file)) as {
    default: ComponentType;
  };
  return render(createElement(page.default)).container;
}

const slots = (page: Element, name: string): Element[] => [
  ...page.querySelectorAll(`[data-slot="${name}"]`),
];
/** The text of each part, apart, so that two parts never make one word. */
function words(page: Element): string {
  const texts: string[] = [];
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.nodeValue ?? "");
  return texts.join(" ").replace(/\s+/g, " ");
}

beforeEach(() => {
  getDataset.mockReset();
  getDataset.mockRejectedValue(new Error("the samples must not read data"));
});

afterEach(cleanup);

/**
 * The options (variants or sizes) that no element shows. An element shows an
 * option when, of all the classes the options do not share, it has exactly
 * that option's.
 */
function notShown(
  elements: Element[],
  options: Record<string, string>,
): string[] {
  const sets = Object.entries(options).map(
    ([name, classes]) => [name, new Set(classes.split(/\s+/))] as const,
  );
  const everyClass = new Set(sets.flatMap(([, set]) => [...set]));
  const own = [...everyClass].filter(
    (name) => !sets.every(([, set]) => set.has(name)),
  );
  return sets
    .filter(
      ([, set]) =>
        !elements.some((element) =>
          own.every(
            (name) => element.classList.contains(name) === set.has(name),
          ),
        ),
    )
    .map(([name]) => name);
}

describe("criterion 8: /admin/design shows the design system", () => {
  it("has one h1, Design samples", async () => {
    await openPage();
    const titles = screen.getAllByRole("heading", { level: 1 });
    expect(titles).toHaveLength(1);
    expect(titles[0]!.textContent).toMatch(/design samples/i);
  });

  it("shows all eight primitives", async () => {
    const page = await openPage();
    expect(
      [
        "button",
        "badge",
        "card",
        "input",
        "native-select",
        "select-trigger",
        "table",
        "tabs-trigger",
      ].filter((name) => slots(page, name).length === 0),
    ).toEqual([]);
  });

  it("shows every Button variant and size, and every Badge variant", async () => {
    const page = await openPage();
    const variants = [
      "default",
      "secondary",
      "destructive",
      "outline",
      "ghost",
      "link",
    ] as const;
    const sizes = ["default", "sm", "lg", "icon", "touch"];
    const tones = [
      "default",
      "secondary",
      "accent",
      "destructive",
      "warning",
      "success",
      "outline",
    ] as const;
    const buttons = slots(page, "button");
    expect(
      notShown(
        buttons,
        Object.fromEntries(
          variants.map((variant) => [variant, buttonVariants({ variant })]),
        ),
      ),
      "Button variants",
    ).toEqual([]);
    expect(
      notShown(
        buttons,
        Object.fromEntries(
          sizes.map((size) => [
            size,
            buttonVariants({ size: size as "default" }),
          ]),
        ),
      ),
      "Button sizes",
    ).toEqual([]);
    expect(
      notShown(
        slots(page, "badge"),
        Object.fromEntries(
          tones.map((variant) => [variant, badgeVariants({ variant })]),
        ),
      ),
      "Badge variants",
    ).toEqual([]);
  });

  it("names every colour token", async () => {
    const page = await openPage();
    const names = colourTokens(readWeb("src/app/globals.css"))
      .map((name) => name.slice(2))
      .filter((name) => !name.endsWith("-foreground"));
    expect(names.length).toBeGreaterThan(10);
    expect(
      names.filter(
        (name) => !new RegExp(`(?<!\\w)${name}(?![\\w-])`).test(words(page)),
      ),
    ).toEqual([]);
  });

  it("sweep: every class on it exists in the app's Tailwind theme", async () => {
    const page = await openPage();
    const names = [
      ...new Set(
        [...page.querySelectorAll("*")].flatMap((each) => [...each.classList]),
      ),
      // The icons' own names, which carry no style.
    ].filter((name) => !/^lucide(?:-|$)/.test(name));
    expect(names.length).toBeGreaterThan(20);
    const css = await compileCss(readWeb("src/app/globals.css"), names);
    expect(
      names.filter(
        (name) => !css.includes(`.${name.replace(/[^\w-]/g, "\\$&")}`),
      ),
    ).toEqual([]);
  });

  it("sweep: every control has a name, and no id is used twice", async () => {
    const page = await openPage();
    for (const role of ["button", "link", "textbox", "searchbox", "combobox"]) {
      expect(
        screen
          .queryAllByRole(role, { name: "" })
          .map((element) => element.outerHTML),
        role,
      ).toEqual([]);
    }
    const ids = [...page.querySelectorAll("[id]")].map(({ id }) => id);
    expect(ids.filter((id, at) => ids.indexOf(id) !== at)).toEqual([]);
  });
});

describe("criterion 8: /admin/design works without the dataset", () => {
  it("never asks for it, and shows no real cafe or creator", async () => {
    const page = await openPage();
    expect(getDataset).not.toHaveBeenCalled();
    const { cafes } = loadFixture();
    expect(cafes.length).toBeGreaterThan(40);
    const text = words(page).toLowerCase();
    expect(
      cafes
        .map(({ name }) => name.trim().toLowerCase())
        .filter((name) => name.length > 5 && text.includes(name)),
    ).toEqual([]);
  });

  it("sweep: its files import no data module and fetch nothing", () => {
    const files = walkWeb(FOLDER).filter((file) => /\.tsx?$/.test(file));
    expect(files).toContain(`${FOLDER}/page.tsx`);
    expect(
      files.filter((file) =>
        /["'](?:@\/lib\/data|(?:\.\.\/)+lib\/data)\b|\bfetch\(/.test(
          readWeb(file),
        ),
      ),
    ).toEqual([]);
  });
});

describe("criterion 8: /admin/design is the owner's, and not linked", () => {
  it("is an owner path, so visitors' wording and shell are not used", () => {
    // Passes before the task too: /admin is the owner's section.
    expect(isOwnerPath(ADDRESS)).toBe(true);
  });

  it("sweep: no file of the app outside its folder names the address", () => {
    const files = walkWeb("src").filter(
      (file) => /\.(?:tsx?|css)$/.test(file) && !file.startsWith(`${FOLDER}/`),
    );
    expect(files).toContain("src/components/shell/nav-links.tsx");
    expect(files).toContain("src/app/page.tsx");
    expect(files.filter((file) => readWeb(file).includes(ADDRESS))).toEqual([]);
  });

  it("web/README.md gives its address", () => {
    expect(readWeb("README.md")).toMatch(/\/admin\/design(?![\w/-])/);
  });
});

// The reader above decides what passes, so it is tested on awkward input.
describe("the reader of the variants", () => {
  const options = { a: "x y one", b: "x y one two", c: "x y" };
  const drawn = (...classes: string[]): Element[] =>
    classes.map((name) => {
      const element = document.createElement("i");
      element.className = name;
      return element;
    });

  it("tells an option from one that has all its classes and more", () => {
    expect(notShown(drawn("x y one two mt-4"), options)).toEqual(["a", "c"]);
    expect(notShown(drawn("x one y", "x y one two", "y"), options)).toEqual([]);
    expect(notShown([], options)).toEqual(["a", "b", "c"]);
    expect(notShown(drawn("two"), options)).toEqual(["a", "b", "c"]);
  });
});
