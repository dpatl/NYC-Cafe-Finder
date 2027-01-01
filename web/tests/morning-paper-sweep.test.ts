// @vitest-environment node
//
// Task 412, criteria 1 and 2: a permanent sweep. No class of the look before
// redesign v2 is left in a .tsx file under src, and none of its words in src or
// DESIGN.md. The five unused font and licence files are skipped by name, and
// the sweep passes with or without them.
import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";
import { markdownSection } from "./helpers/mood-board";
import {
  findOldClasses,
  findOldWords,
  LEFTOVER_FONT_FILES,
  sweepWords,
} from "./helpers/morning-paper";
import { readWeb, walkWeb } from "./helpers/repo";
import { pageFile } from "./helpers/routes";

const classesIn = (source: string): string[] =>
  findOldClasses(source).map(({ match }) => match);

describe("criterion 1: no old class in a .tsx file", () => {
  it("sweep: every .tsx file under src", () => {
    const files = walkWeb("src").filter((file) => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(40);
    expect(files).toContain("src/components/shell/site-header.tsx");
    expect(files).toContain(pageFile("/cafes/739"));
    const found = files.flatMap((file) =>
      findOldClasses(readWeb(file)).map(
        ({ line, match }) => `${file}:${line} ${match}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it.each([
    "font-heading",
    "border-foreground",
    "border-double",
    "border-t-3",
    "border-t-4",
    "border-b-3",
    "uppercase",
    "tracking-widest",
  ])("the check fails on a sample with %s", (name) => {
    expect(classesIn(`<p className="flex ${name} gap-2">x</p>`)).toEqual([
      name,
    ]);
  });

  it.each([
    ["a variant", '<a className="md:uppercase" />', ["md:uppercase"]],
    [
      "a state",
      '<a className="hover:border-foreground" />',
      ["hover:border-foreground"],
    ],
    [
      "several variants, one in brackets",
      '<a className="dark:md:[&_a:hover]:uppercase" />',
      ["dark:md:[&_a:hover]:uppercase"],
    ],
    [
      "the important mark, before or after",
      '<a className="!uppercase sm:border-t-3!" />',
      ["!uppercase", "sm:border-t-3!"],
    ],
    [
      "an opacity, and one side",
      '<a className="border-foreground/20 border-t-foreground" />',
      ["border-foreground/20", "border-t-foreground"],
    ],
    [
      "the same value in brackets",
      '<a className="border-b-[3px] tracking-[0.1em] font-(family-name:--font-heading)" />',
      [
        "border-b-[3px]",
        "tracking-[0.1em]",
        "font-(family-name:--font-heading)",
      ],
    ],
    [
      "cn(), on one side of a condition",
      '<a className={cn("p-2", on && "uppercase", on ? "border-double" : "p-1")} />',
      ["uppercase", "border-double"],
    ],
    [
      "a key of cn({}), with and without quotes",
      '<a className={cn({ uppercase: on, "border-t-4": on })} />',
      ["uppercase", "border-t-4"],
    ],
    [
      "a template, at its start, middle and end",
      "<a className={`font-heading ${a} uppercase ${b} tracking-widest`} />",
      ["font-heading", "uppercase", "tracking-widest"],
    ],
    [
      "a template without a value, over two lines",
      "<a className={`p-1\n  uppercase`} />",
      ["uppercase"],
    ],
    [
      "a constant and cva()",
      "const a = 'border-t-3'; const b = cva('p-1', { variants: { x: { y: 'border-b-3' } } });",
      ["border-t-3", "border-b-3"],
    ],
    [
      "after an address, whose // starts no comment",
      '<a href="https://example.com" className="uppercase" />',
      ["uppercase"],
    ],
    [
      "twice",
      '<a className="uppercase uppercase" />',
      Array(2).fill("uppercase"),
    ],
  ])("finds it in %s", (_label, source, expected) => {
    expect(classesIn(source)).toEqual(expected);
  });

  it.each([
    ["nothing", ""],
    ["white space", " \n\t"],
    ["a line comment", '// uppercase font-heading\nconst a = "p-1";'],
    ["a block comment", '/* "border-foreground" */ const a = 1;'],
    ["a JSX comment", '<p>{/* className="uppercase" */}</p>'],
    ["the text of a page", "<p>Write it in uppercase letters</p>"],
    ["a name in the code", "const uppercase = 1; f({ uppercase });"],
    [
      "classes that only look alike",
      '<a className="normal-case lowercase uppercase-x my-uppercase border-t border-t-2 border-t-30 border-b border-border border-primary-foreground text-foreground bg-foreground tracking-wide font-headings" />',
    ],
  ])("finds nothing in %s", (_label, source) => {
    expect(classesIn(source)).toEqual([]);
  });

  it("gives the line of the string", () => {
    expect(findOldClasses('const a = 1;\n\nconst b = "uppercase";')).toEqual([
      { line: 3, match: "uppercase" },
    ]);
  });

  it("reads what cn() really makes a class of", () => {
    expect(cn("p-2", { uppercase: true })).toBe("p-2 uppercase");
  });
});

describe("spec, point 2: small headings have weight 600", () => {
  it("sweep: every h3 under src, in its own classes", () => {
    const tags = walkWeb("src")
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) =>
        [...readWeb(file).matchAll(/<h3\b[^>]*>/g)].map(
          ([tag]) => `${file} ${tag}`,
        ),
      );
    expect(tags.length).toBeGreaterThan(5);
    expect(
      tags.filter(
        (tag) =>
          !/\bfont-semibold\b/.test(tag) ||
          /\bfont-(?:normal|medium|bold)\b/.test(tag),
      ),
    ).toEqual([]);
  });
});

describe("criterion 2: no word of the old look", () => {
  it("sweep: no file under src, apart from the five", () => {
    const files = walkWeb("src");
    expect(files).toContain("src/app/globals.css");
    expect(files).toContain("src/app/fonts/inter-OFL.txt");
    expect(sweepWords(files, readWeb)).toEqual([]);
  });

  it("DESIGN.md has none, also not over a line break", () => {
    expect(findOldWords(readWeb("DESIGN.md"))).toEqual([]);
  });

  it("globals.css has no --font-heading, and nothing uses or describes it", () => {
    expect(readWeb("src/app/globals.css")).not.toContain("--font-heading");
    const files = walkWeb("src").filter((file) =>
      /\.(?:css|[cm]?[jt]sx?)$/.test(file),
    );
    expect(
      [...files, "DESIGN.md"].filter((file) =>
        readWeb(file).includes("font-heading"),
      ),
    ).toEqual([]);
  });

  it.each([
    ["Morning paper", 1],
    ["the MORNING  PAPER look", 1],
    ["// the Morning\n// paper look", 1],
    [" * from Morning\n * paper", 1],
    ["morning-paper morningPaper", 2],
    ['"Newsreader", serif', 2],
    ["a serif", 1],
    ["serifs and Serif", 2],
    ["font-serif", 1],
    ["sans serif", 1],
    ["sans-serif, serif", 1],
    ["Terracotta", 1],
    ["an ink rule, two ink rules", 2],
    ["a 1px ink\n  rule", 1],
    ["draw their ink (`--foreground`) rules", 1],
    ["", 0],
    [" \n\t", 0],
    ['"Inter", "Segoe UI", sans-serif;', 0],
    ["Sans-Serif", 0],
    ["best in the morning; paper cups", 0],
    ["a link rule, a pink rule, thin rules, ink. A rule", 0],
    ["a news reader; terra; observe", 0],
  ])("in %j the check finds %d", (text, count) => {
    expect(findOldWords(text)).toHaveLength(count);
  });

  it("skips exactly five files by name, there or not", () => {
    expect([...LEFTOVER_FONT_FILES].sort()).toEqual([
      "src/app/fonts/newsreader-OFL.txt",
      "src/app/fonts/newsreader-latin-500-normal.woff2",
      "src/app/fonts/source-sans-3-OFL.txt",
      "src/app/fonts/source-sans-3-latin-400-normal.woff2",
      "src/app/fonts/source-sans-3-latin-600-normal.woff2",
    ]);
    const old = () => "Newsreader";
    expect(sweepWords(LEFTOVER_FONT_FILES, old)).toEqual([]);
    expect(sweepWords([], old)).toEqual([]);
  });

  it.each([
    "src/app/fonts/newsreader-latin-400-normal.woff2",
    "src/app/fonts/old/newsreader-OFL.txt",
    "src/app/newsreader-OFL.txt",
    "src/app/fonts/Newsreader-OFL.txt",
  ])("does not skip %s", (file) => {
    expect(sweepWords([file], () => "")).toHaveLength(1);
  });

  it("reads the text of any other file, and no font's bytes", () => {
    const text = () => "a serif";
    expect(sweepWords(["src/app/fonts/other-OFL.txt"], text)).toHaveLength(1);
    expect(sweepWords(["src/lib/a.ts"], text)).toHaveLength(1);
    expect(sweepWords(["src/app/fonts/inter.woff2"], text)).toEqual([]);
  });
});

describe("spec, point 4: DESIGN.md describes the new shell", () => {
  const section = (title: RegExp): string =>
    (markdownSection(readWeb("DESIGN.md"), title) ?? "").replace(/\s+/g, " ");

  it.each([
    ["component rules", /^#+\s+component rules\b/i],
    ["photography", /^#+\s+photography\b/i],
    ["shell and widths", /^#+\s+shell and widths\b/i],
    ["page layouts", /^#+\s+page layouts\b/i],
    ["charts", /^#+\s+charts\b/i],
  ])("%s: no ink, cream or square corners", (_label, title) => {
    expect(section(title)).not.toBe("");
    expect(section(title)).not.toMatch(
      /\bink\b|\bcream\b|\bsquare corners?\b|\bdouble rules?\b/i,
    );
  });

  it("nothing waits for the shell to be rebuilt any more", () => {
    expect(readWeb("DESIGN.md").replace(/\s+/g, " ")).not.toMatch(
      /until the shell is rebuilt/i,
    );
  });

  it("the current section is a filled pill, not underlined", () => {
    const design = readWeb("DESIGN.md");
    const start = design.indexOf("- The app shell (");
    expect(start).toBeGreaterThan(-1);
    const bullet = design
      .slice(start)
      .split(/\n(?:- |\n)/)[0]!
      .replace(/\s+/g, " ");
    expect(bullet).toMatch(/current section[^.]*\bpill\b/i);
    expect(bullet).not.toMatch(/current section is underlined/i);
  });
});
