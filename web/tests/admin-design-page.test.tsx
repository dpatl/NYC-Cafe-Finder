// @vitest-environment jsdom
//
// Task 410, criterion 8: the owner-only page `/admin/design` ("Design
// samples"), which shows the colour tokens and every primitive with its
// variants, in made-up text and without the dataset. The page is a plain
// (not async) component. How the primitives look is in
// `ui-primitives.test.tsx`; the served page, its status and its styles are in
// `smoke.test.ts`; criterion 10 needs a real browser.
// Task 413, criterion 9: it also shows the chip, the fact icons, the score and
// the cafe row, with their edge cases, and DESIGN.md describes the four.
import { cleanup, render, screen } from "@testing-library/react";
import { existsSync } from "node:fs";
import { createElement, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { badgeVariants } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { isOwnerPath } from "@/lib/site";
import { compileCss } from "./helpers/design-css";
import { lookOf } from "./helpers/item-look";
import { colourTokens, markdownSection } from "./helpers/mood-board";
import { readWeb, walkWeb, webPath } from "./helpers/repo";
import { pageFile } from "./helpers/routes";
import { loadFixture } from "./helpers/rows";
import { textRuns } from "./helpers/search-items";
import { stylePx } from "./helpers/ui-parts";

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

describe("task 413 criterion 9: the chip, icons, score and row samples", () => {
  const rows = async (): Promise<Element[]> =>
    slots(await openPage(), "cafe-row");
  const texts = (row: Element): string[] =>
    textRuns(row).map(({ text }) => text);
  const has = (row: Element, slot: string): boolean =>
    slots(row, slot).length > 0;

  it("shows chips off, on and disabled", async () => {
    const chips = slots(await openPage(), "chip");
    const pressed = chips.map((each) => each.getAttribute("aria-pressed"));
    expect(pressed).toContain("false");
    expect(pressed).toContain("true");
    expect(chips.some((each) => each.matches(":disabled"))).toBe(true);
  });

  it("shows every fact icon in both sizes", async () => {
    const seen = new Set<string>();
    for (const icon of slots(await openPage(), "fact-icon")) {
      const width = stylePx(await lookOf(icon as HTMLElement), icon, "width");
      seen.add(`${icon.getAttribute("aria-label")} ${width}`);
    }
    expect([...seen].sort()).toEqual([
      "Outlets 22",
      "Outlets 28",
      "Quiet 22",
      "Quiet 28",
      "Wi-Fi 22",
      "Wi-Fi 28",
    ]);
  });

  it("shows scores, the lowest and the highest among them", async () => {
    const page = await openPage();
    const shown = slots(page, "score").map((each) => each.textContent);
    expect(shown).toEqual(expect.arrayContaining(["1/10", "10/10"]));
  });

  it("shows a row with everything", async () => {
    expect(
      (await rows()).filter(
        (row) =>
          has(row, "score") &&
          slots(row, "fact-icon").length === 3 &&
          row.querySelector("img") !== null &&
          // The name, the area and the summary, beside the score.
          textRuns(row).filter(
            ({ element }) => element.closest('[data-slot="score"]') === null,
          ).length >= 3,
      ),
    ).not.toEqual([]);
  });

  it("shows a row with no photo, and one with a name only", async () => {
    const all = await rows();
    const plain = all.filter((row) => row.querySelector("img") === null);
    expect(
      plain.some((row) => has(row, "fact-icon") && texts(row).length >= 2),
    ).toBe(true);
    expect(
      plain.some(
        (row) => row.querySelector("svg") === null && texts(row).length === 1,
      ),
    ).toBe(true);
  });

  it("shows the edge cases: a long unbroken name, and a selected row", async () => {
    const all = await rows();
    expect(
      all.some((row) => texts(row).some((text) => /\S{60}/.test(text))),
    ).toBe(true);
    expect(
      all.some(
        (row) =>
          row.matches('[aria-current="true"]') ||
          row.querySelector('[aria-current="true"]') !== null,
      ),
    ).toBe(true);
  });

  it("loads its pictures from no other site", async () => {
    const page = await openPage();
    const images = [...page.querySelectorAll("img")];
    expect(images.length).toBeGreaterThan(0);
    expect(
      images
        .map((each) => each.getAttribute("src") ?? "")
        .filter((src) => src === "" || /^(?:https?:)?\/\//i.test(src)),
    ).toEqual([]);
  });

  it("DESIGN.md describes the four parts under Component rules", () => {
    const rules = (
      markdownSection(readWeb("DESIGN.md"), /component rules/i) ?? ""
    ).replace(/\s+/g, " ");
    const missing = (
      [
        ["chip", ["`Chip`", "36px", "44px", "check mark", "aria-pressed"]],
        ["fact icons", ["`FactIcon`", "22px", "28px", "Outlets"]],
        ["score", ["`Score`", "out of 10", "nothing"]],
        ["row", ["`CafeRow`", "84px", "64px", "aria-current"]],
      ] as const
    ).flatMap(([part, words]) =>
      words
        .filter((word) => !rules.includes(word))
        .map((word) => `${part}: ${word}`),
    );
    expect(missing).toEqual([]);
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
    expect(files).toContain(pageFile("/"));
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
