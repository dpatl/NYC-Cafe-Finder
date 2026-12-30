// @vitest-environment node
//
// Task 102, criterion 6: web/DESIGN.md exists, and every colour used in
// web/src components resolves to a token. The sweep below is the test that
// fails on a hex colour literal in web/src/components or web/src/app/**/*.tsx.
//
// Task 409: the look is redesign v2, option B "Floating cards", in light and in
// dark. It replaces task 238's "Morning paper". Expected colours are read from
// design/v2-mockups/b.css, except the five pairs that file does not define;
// those are the spec's. "Under 400 KB" is decimal, which also meets the binary
// reading. Criterion 10 needs a real browser and is not covered here.
//
// Task 410: rounded corners, two real shadows and motion. It replaces task 238's
// "corners are square" and "shadow-soft draws nothing", and task 241's exception
// for the ink rule above a Card. Expected shadows are read from the mockups'
// shared.css; the corners and the motion values are the spec's. The primitives
// are in ui-primitives.test.tsx, the sample page in admin-design-page.test.tsx.
//
// Task 241, criterion 1: the old bold look is gone from pages and components.
// It also removed --shadow-pop, so of the task 238 tests that used it, one
// ("shadow-soft and shadow-pop are the same") was removed and the other
// ("draws nothing") was narrowed to --shadow-soft.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import postcss from "postcss";
import { beforeAll, describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";
import { findHardCodedColours } from "./helpers/colour-scan";
import { APP_PAIRS, contrastRatio, isHex6, PAIRS } from "./helpers/contrast";
import {
  compileCss,
  boxShadowLayers,
  declarationsFor,
  fontFaces,
  fontFamilies,
  isFlatShadowList,
  isFullyRound,
  movesWhenReduced,
  radiusPx,
  resolveVars,
  rootVariables,
  splitList,
  type Theme,
  THEMES,
  timeMs,
} from "./helpers/design-css";
import {
  colourTokens,
  cssRefs,
  isSentence,
  localPath,
  markdownLinks,
  markdownSection,
  shownMarkdown,
} from "./helpers/mood-board";
import { findOldLook, headingTags } from "./helpers/old-look";
import { baseRef, git, lines, readWeb, walkWeb, webPath } from "./helpers/repo";
import { tokenSets } from "./helpers/v2-mockups";

/** 2026-12-28, 28 December 2026 or December 28, 2026. */
const APPROVED_ON =
  /\b2026-12-28\b|\b28(?:th)? Dec(?:ember)? 2026\b|\bDec(?:ember)? 28(?:th)?,? 2026\b/i;
/** The day the owner picked option B. */
const PICKED_ON =
  /\b2026-12-29\b|\b29(?:th)? Dec(?:ember)? 2026\b|\bDec(?:ember)? 29(?:th)?,? 2026\b/i;

const matches = (source: string): string[] =>
  findHardCodedColours(source).map((finding) => finding.match);

describe("DESIGN.md states the picked look", () => {
  // Task 409, criterion 8. These replace task 238's checks for "Morning paper".
  const top = (): string =>
    readWeb("DESIGN.md").split(/\r?\n/).slice(0, 15).join("\n");

  it("task 409 criterion 8: the top names option B, Floating cards, and its pick date", () => {
    const text = top().replace(/[\s>*_]+/g, " ");
    expect(text).toMatch(/\boption B\b/i);
    expect(text).toMatch(/\bfloating cards\b/i);
    expect(text).toMatch(PICKED_ON);
    expect(text).toMatch(/\blight\b/i);
    expect(text).toMatch(/\bdark\b/i);
  });

  it("task 409 criterion 8: the top links design/v2-mockups/", () => {
    const targets = markdownLinks(top()).map(({ url }) => localPath(url));
    expect(
      targets.filter((file) => file?.match(/^design\/v2-mockups(?:\/|$)/)),
    ).not.toEqual([]);
    for (const file of targets.filter((target) => target !== null)) {
      expect(existsSync(webPath(file)), file).toBe(true);
    }
  });

  it.each(["DESIGN.md", "src/app/globals.css"])(
    "task 238 criterion 1: %s has no placeholder or old-look wording",
    (file) => {
      const text = readWeb(file).replace(/[\s>*]+/g, " ");
      expect(text).not.toMatch(/placeholder/i);
      expect(text).not.toMatch(/playful and bold/i);
    },
  );

  it.each([
    ["colours", /colou?rs?/i],
    ["type scale", /type scale|typography/i],
    ["spacing", /spacing/i],
    ["radius", /radius|radii/i],
    ["component rules", /components?/i],
  ])("covers %s", (_label, pattern) => {
    expect(readWeb("DESIGN.md")).toMatch(pattern);
  });
});

describe("criterion 6: tokens are CSS variables wired into Tailwind", () => {
  it("globals.css defines colour and radius variables", () => {
    const css = readWeb("src", "app", "globals.css");
    expect(css).toMatch(/--[\w-]*(background|foreground|primary)[\w-]*\s*:/);
    expect(css).toMatch(/--[\w-]*radius[\w-]*\s*:/);
  });

  it("Tailwind reads its theme from those variables", () => {
    const css = readWeb("src", "app", "globals.css");
    const configs = readdirSync(webPath())
      .filter((name) => /^tailwind\.config\.\w+$/.test(name))
      .map((name) => readWeb(name));
    const viaCss = /@theme\b[^{]*\{[^}]*var\(--/s.test(css);
    const viaConfig = configs.some((config) => /var\(--/.test(config));
    expect(viaCss || viaConfig).toBe(true);
  });
});

describe("criterion 6: shadcn/ui primitives exist", () => {
  it.each(["button", "badge", "table", "input", "select", "card", "tabs"])(
    "src/components/ui/%s.tsx",
    (name) => {
      expect(
        existsSync(webPath("src", "components", "ui", `${name}.tsx`)),
      ).toBe(true);
    },
  );
});

describe("criterion 6: the colour scanner catches hard-coded colours", () => {
  it.each([
    ['<div style={{ color: "#fff" }} />', "#fff"],
    ['<div style={{ color: "#FFF" }} />', "#FFF"],
    ['className="bg-[#1a2B3c]"', "#1a2B3c"],
    ['className="text-[#1a2b3c80]"', "#1a2b3c80"],
    ["fill='#abcd'", "#abcd"],
    ["border: 1px solid #000;", "#000"],
    ["const c = `#0f0`;", "#0f0"],
    ["color:#123456", "#123456"],
  ])("flags the hex literal in %s", (source, expected) => {
    expect(matches(source)).toEqual([expected]);
  });

  it.each([
    ['<a href="#cafe">Skip</a>', "in-page anchor that spells a hex colour"],
    ["<a href={'#bed'}>Skip</a>", "in-page anchor in braces"],
    ['<Link href="/cafes#fab">', "URL fragment"],
    ["<p>&#169; &#xA9;</p>", "HTML entities"],
    ['className="bg-primary text-primary-foreground"', "token classes"],
    ['className="border-border ring-ring/50"', "token class with opacity"],
    ["color: hsl(var(--primary));", "colour function over a token"],
    ["background: var(--background);", "plain variable"],
    ["#cafes #conflicts #explore", "words that are not valid hex lengths"],
    ["#12 #12345 #1234567 #123456789", "hex digits of the wrong length"],
    ["#ggg #xyz", "non-hex letters"],
    [
      'className="text-whiteboard to-blackout"',
      "names that extend white/black",
    ],
    ['className="my-text-white-ish"', "palette name inside another class"],
    ["", "empty source"],
    ["   \n\t\n", "whitespace only"],
  ])("does not flag %s (%s)", (source) => {
    expect(matches(source)).toEqual([]);
  });

  it.each([
    ["color: rgb(255, 0, 0);", "rgb("],
    ["color: rgba(0 0 0 / 50%);", "rgba("],
    ["color: hsl(200 50% 50%);", "hsl("],
    ["color: OKLCH(0.7 0.1 200);", "OKLCH("],
    ["color: oklch( .7 0.1 200);", "oklch("],
  ])("flags the literal colour function in %s", (source, prefix) => {
    const found = findHardCodedColours(source);
    expect(found.map((finding) => finding.kind)).toEqual(["function"]);
    expect(found[0]?.match.startsWith(prefix)).toBe(true);
  });

  it.each([
    ['className="bg-red-500"', "bg-red-500"],
    ['className="text-white"', "text-white"],
    ['className="hover:bg-black/50"', "bg-black"],
    ['className="dark:border-zinc-950"', "border-zinc-950"],
    ['className="border-b-slate-50"', "border-b-slate-50"],
    ['className="from-pink-400"', "from-pink-400"],
  ])("flags the Tailwind palette class in %s", (source, expected) => {
    expect(matches(source)).toEqual([expected]);
  });

  it("reports the line of each finding and every finding on a line", () => {
    const source = [
      "const a = 1;",
      "",
      'x="#fff" y="#000"',
      "ok",
      "#ABCDEF",
    ].join("\r\n");
    expect(findHardCodedColours(source)).toEqual([
      { line: 3, match: "#fff", kind: "hex" },
      { line: 3, match: "#000", kind: "hex" },
      { line: 5, match: "#ABCDEF", kind: "hex" },
    ]);
  });

  it("gives the same answer when run twice", () => {
    const source = 'a="#fff" b="rgb(1,2,3)" c="bg-white"';
    expect(findHardCodedColours(source)).toEqual(findHardCodedColours(source));
    expect(findHardCodedColours(source)).toHaveLength(3);
  });
});

describe("criterion 6: every colour in web/src components is a token", () => {
  const isTest = (file: string): boolean =>
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);
  const files = [
    ...walkWeb("src", "components"),
    ...walkWeb("src", "app").filter((file) => file.endsWith(".tsx")),
  ].filter((file) => !isTest(file));

  it("finds the components and app files to scan", () => {
    expect(
      files.filter((file) => file.startsWith("src/components/ui/")).length,
    ).toBeGreaterThanOrEqual(7);
    expect(files).toContain("src/app/layout.tsx");
    expect(files).toContain("src/app/page.tsx");
  });

  it("sweep: no hex literal in src/components or src/app/**/*.tsx", () => {
    const found = files.flatMap((file) =>
      findHardCodedColours(readWeb(file))
        .filter((finding) => finding.kind === "hex")
        .map((finding) => `${file}:${finding.line} ${finding.match}`),
    );
    expect(found).toEqual([]);
  });

  it("sweep: no literal colour function or Tailwind palette class either", () => {
    const found = files.flatMap((file) =>
      findHardCodedColours(readWeb(file))
        .filter((finding) => finding.kind !== "hex")
        .map((finding) => `${file}:${finding.line} ${finding.match}`),
    );
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------- task 241

describe("task 241 criterion 1: the old bold look is gone", () => {
  const files = [
    ...walkWeb("src", "app"),
    ...walkWeb("src", "components"),
  ].filter(
    (file) => file.endsWith(".tsx") && !/\.(?:test|spec)\.tsx$/.test(file),
  );

  it("the sweep reads every page and every component folder", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "src/app/error.tsx",
        "src/app/cafes/page.tsx",
        "src/app/cafes/[id]/page.tsx",
        "src/app/admin/cafes/[id]/page.tsx",
        "src/app/conflicts/page.tsx",
        "src/app/explore/page.tsx",
        "src/app/map/page.tsx",
        "src/components/data-source-problem.tsx",
        "src/components/cafes/EvidenceList.tsx",
        "src/components/ui/card.tsx",
      ]),
    );
    for (const folder of ["conflicts", "explore", "map", "shell"]) {
      expect(
        files.filter((file) => file.startsWith(`src/components/${folder}/`)),
        folder,
      ).not.toEqual([]);
    }
  });

  // Amended by task 410: the 2px ink rule above a Card is no exception now.
  it("sweep: no 2px border, shadow-pop, shadow-soft or font-extrabold", () => {
    const found = files.flatMap((file) =>
      findOldLook(readWeb(file)).map(
        ({ line, match }) => `${file}:${line} ${match}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it.each(["src/app/globals.css", "DESIGN.md"])(
    "%s no longer has shadow-pop",
    (file) => {
      const left = lines(readWeb(file)).filter((line) =>
        line.includes("shadow-pop"),
      );
      expect(left).toEqual([]);
    },
  );

  it("sweep: h1 and h2 have one style, and every h1 is text-2xl", () => {
    const tags = files.flatMap((file) =>
      headingTags(readWeb(file)).map((tag) => ({ file, tag })),
    );
    expect(tags.length).toBeGreaterThanOrEqual(10);
    const wrong = tags.flatMap(({ file, tag }) => {
      const names = tag.match(/[\w:[\]-]+/g) ?? [];
      return names
        .filter(
          (name) =>
            /^(?:tracking-\w+|font-(?:thin|light|normal|medium|semibold|bold|extrabold|black))$/.test(
              name,
            ) ||
            (tag.startsWith("<h1") &&
              /^text-(?:xs|sm|base|md|lg|xl|3xl)$/.test(name)),
        )
        .map((name) => `${file} ${tag.slice(0, 3)}> ${name}`);
    });
    expect(wrong).toEqual([]);
  });

  it("sweep: a dashed outline is not faded away", () => {
    // "not set" and "Undated": border-border/40 is 1.24:1 on the page.
    const faded = files.filter((file) =>
      (readWeb(file).match(/"[^"\n]*"/g) ?? []).some(
        (text) =>
          /\bborder-dashed\b/.test(text) && /\bborder-border\/\d/.test(text),
      ),
    );
    expect(faded).toEqual([]);
  });

  it("sweep: a link or button filled with bg-primary has a ring offset", () => {
    // Without it the focus ring is lost on a fill of the same colour.
    const lost = files.filter((file) => {
      const source = readWeb(file);
      return (
        /(?<![\w-])bg-primary(?![\w/-])/.test(source) &&
        source.includes("focus-visible:ring-2") &&
        !/focus-visible:ring-offset-2(?!\d)/.test(source)
      );
    });
    expect(lost).toEqual([]);
  });
});

describe("task 241: the readers used by the sweep", () => {
  it.each([
    ['className="border-2 p-4"', ["border-2"]],
    [
      '"border-x-2 border-y-2 border-t-2 border-r-2 border-b-2 border-l-2"',
      [
        "border-x-2",
        "border-y-2",
        "border-t-2",
        "border-r-2",
        "border-b-2",
        "border-l-2",
      ],
    ],
    ["'sm:hover:border-b-2'", ["border-b-2"]],
    ['"!border-2 shadow-pop!"', ["border-2", "shadow-pop"]],
    ["`font-extrabold`", ["font-extrabold"]],
    ['"hover:shadow-soft"', ["shadow-soft"]],
    ['"border-[2px] font-[800]"', ["border-[2px]", "font-[800]"]],
  ])("findOldLook flags %s", (source, expected) => {
    expect(findOldLook(source).map(({ match }) => match)).toEqual(expected);
  });

  it.each([
    "",
    " \n\t",
    '"border border-t border-4 border-l-4 border-20 border-2.5"',
    '"border-border border-input ring-2 ring-offset-2 underline-offset-2"',
    '"shadow-float shadow-softer shadow-popover font-bold font-semibold"',
    '"my-border-2 my-font-extrabold --shadow-pop-up"',
  ])("findOldLook leaves %j alone", (source) => {
    expect(findOldLook(source)).toEqual([]);
  });

  it("findOldLook gives the line, with either line ending", () => {
    expect(findOldLook('a\r\n"border-2"\n"shadow-pop"')).toEqual([
      { line: 2, match: "border-2" },
      { line: 3, match: "shadow-pop" },
    ]);
  });

  it("headingTags reads whole h1 and h2 tags, past a > in braces", () => {
    const tag = '<h2\n  onClick={() => go({ a: 1 })}\n  className="x"\n>';
    expect(headingTags(`<h1>a</h1>${tag}b</h2><h3 className="y">`)).toEqual([
      "<h1>",
      tag,
    ]);
    expect(headingTags("<header><hr />")).toEqual([]);
    expect(() => headingTags("<h1 className={")).toThrow(/never closes/);
  });
});

// ------------------------------------------- task 409 (replaces task 238's look)

const GLOBALS = "src/app/globals.css";
const MOCKUPS = "design/v2-mockups";
const globals = (): string => readWeb(GLOBALS);
const mockup = (file: string): string => readWeb(MOCKUPS, file);

/** The colour tokens there were before task 238; components use them all. */
const COLOUR_NAMES = [
  "--background",
  "--foreground",
  ...[
    "card",
    "popover",
    "primary",
    "secondary",
    "accent",
    "muted",
    "destructive",
    "warning",
    "success",
  ].flatMap((name) => [`--${name}`, `--${name}-foreground`]),
  "--border",
  "--input",
  "--ring",
];

/** Colours of option B, as its mockup draws them, without the drawn map's. */
function drawn(theme: Theme): Map<string, string> {
  const set = new Map(
    [...tokenSets(mockup("b.css"))[theme]].filter(([, value]) => isHex6(value)),
  );
  set.delete("--map-land");
  return set;
}

/** Same as another pair of the theme, from the spec. */
const SAME_AS = { popover: "card", accent: "secondary", success: "primary" };
/** The pairs b.css does not have and no other token gives, from the spec. */
const DERIVED: Record<Theme, Record<string, string>> = {
  light: {
    "--destructive": "#b3261e",
    "--destructive-foreground": "#ffffff",
    "--warning": "#f5c451",
    "--warning-foreground": "#2b2000",
  },
  dark: {
    "--destructive": "#ff8a80",
    "--destructive-foreground": "#3b0906",
    "--warning": "#e8b84a",
    "--warning-foreground": "#2b2000",
  },
};

/** Every colour the app must have in a theme, in lower case. */
function wanted(theme: Theme): Record<string, string> {
  const set = drawn(theme);
  for (const [name, source] of Object.entries(SAME_AS)) {
    set.set(`--${name}`, set.get(`--${source}`) ?? "");
    set.set(
      `--${name}-foreground`,
      set.get(`--${source}-foreground`) ?? "missing",
    );
  }
  for (const [name, value] of Object.entries(DERIVED[theme])) {
    set.set(name, value);
  }
  return Object.fromEntries(
    [...set].map(([name, value]) => [name, value.toLowerCase()]),
  );
}

const lowered = (
  names: Iterable<string>,
  read: (name: string) => string | undefined,
): Record<string, string> =>
  Object.fromEntries(
    [...names].map((name) => [name, (read(name) ?? "missing").toLowerCase()]),
  );

/** The `:root` rules that set a colour token, and the at-rules around them. */
function colourBlocks(css: string): { around: string; names: string[] }[] {
  const blocks: { around: string; names: string[] }[] = [];
  postcss.parse(css).walkRules((rule) => {
    const names = rule.nodes.flatMap((node) =>
      node.type === "decl" && COLOUR_NAMES.includes(node.prop)
        ? [node.prop]
        : [],
    );
    if (names.length === 0) return;
    const around = [rule.selector];
    let parent: postcss.Node | undefined = rule.parent;
    while (parent !== undefined && parent.type !== "root") {
      const { name, params } = parent as postcss.AtRule;
      around.unshift(`@${name} ${params}`.replace(/\s*:\s*/g, ": "));
      parent = parent.parent;
    }
    blocks.push({ around: around.join(" "), names });
  });
  return blocks;
}

describe("task 238 criterion 2: the mood board records the approval", () => {
  it('has one line "Approved by the owner on <date>: <answer>"', () => {
    const approved = shownMarkdown(readWeb("design/mood-board/README.md"))
      .split("\n")
      .filter((line) => line.startsWith("Approved by the owner on"));
    expect(approved).toHaveLength(1);
    const [when = "", ...answer] = approved[0]!.split(":");
    expect(when).toMatch(APPROVED_ON);
    expect(answer.join(":")).toMatch(/\bA\b.*Morning paper/);
  });
});

/** The type scale, from the spec: pixels at the default 16px root. */
const SCALE = [
  ["text-xs", "0.75rem", 12],
  ["text-sm", "0.8125rem", 13],
  ["text-base", "0.9375rem", 15],
  ["text-md", "1rem", 16],
  ["text-lg", "1.0625rem", 17],
  ["text-xl", "1.25rem", 20],
  ["text-2xl", "1.5rem", 24],
  ["text-3xl", "1.75rem", 28],
] as const;

describe("task 409 criterion 8: DESIGN.md describes redesign v2", () => {
  const section = (title: RegExp): string => {
    const text = markdownSection(readWeb("DESIGN.md"), title);
    if (text === null) throw new Error(`DESIGN.md has no heading ${title}`);
    return text;
  };

  it.each([
    ["how tokens work", /^#+\s+how tokens work\b/i],
    ["colours", /^#+\s+colou?rs?\b/i],
    ["type scale", /^#+\s+type scale\b/i],
    ["spacing", /^#+\s+spacing\b/i],
    ["radius", /^#+\s+radius\b/i],
    ["component rules", /^#+\s+component rules\b/i],
    ["photography", /^#+\s+photography\b/i],
    ["shell and widths", /^#+\s+shell and widths\b/i],
    ["page layouts (kept)", /^#+\s+page layouts\b/i],
    ["charts (kept)", /^#+\s+charts\b/i],
  ])("has a section for %s, with text in it", (_label, title) => {
    expect(isSentence(section(title))).toBe(true);
  });

  it('has no "Pending: redesign v2" heading', () => {
    // The raw file, so that it is not left in a comment either.
    expect(readWeb("DESIGN.md")).not.toMatch(/^\s*#+\s*Pending\b/im);
    expect(readWeb("DESIGN.md")).not.toMatch(/redesign v2 is pending/i);
  });

  it("the colour section names every colour token", () => {
    const text = section(/^#+\s+colou?rs?\b/i);
    const names = [...new Set([...COLOUR_NAMES, ...colourTokens(globals())])];
    expect(
      names.filter((name) => !new RegExp(`${name}(?![\\w-])`).test(text)),
    ).toEqual([]);
  });

  it.each([
    ["how tokens work", /^#+\s+how tokens work\b/i],
    ["colours", /^#+\s+colou?rs?\b/i],
  ])("%s covers both themes", (_label, title) => {
    expect(section(title)).toMatch(/\blight\b/i);
    expect(section(title)).toMatch(/\bdark\b/i);
  });

  it("a hex colour written in DESIGN.md is a value of either theme", () => {
    const known = THEMES.flatMap((theme) => Object.values(wanted(theme)));
    const shown = readWeb("DESIGN.md").match(/#[0-9a-f]{6}\b/gi) ?? [];
    expect(shown.filter((hex) => !known.includes(hex.toLowerCase()))).toEqual(
      [],
    );
  });

  it.each([
    ["the old fonts", /newsreader|source sans/i],
    ["a serif", /(?<!sans[-\s])\bserif\b/i],
    ["the old colour names", /terracotta|paper cream|\boat\b|\bblush\b/i],
    ["the lack of a dark theme", /\bno dark (?:theme|mode)\b/i],
    ["Morning paper as the look", /look is\s+(?:>\s*)?["'\u201c]?morning\s/i],
    ["the board as the source of the colours", /values are direction A/i],
  ])("no longer describes %s", (_label, pattern) => {
    expect(
      lines(readWeb("DESIGN.md")).filter((row) => pattern.test(row)),
    ).toEqual([]);
    expect(readWeb("DESIGN.md").replace(/\s+/g, " ")).not.toMatch(pattern);
  });

  it("the type scale names Inter and each class with its size", () => {
    const rows = section(/^#+\s+type scale\b/i).split("\n");
    expect(rows.join("\n")).toMatch(/\bInter\b/);
    const missing = SCALE.filter(
      ([name, rem, px]) =>
        !rows.some(
          (row) =>
            new RegExp(`${name}(?![\\w-])`).test(row) &&
            new RegExp(
              `(?<![\\d.])(?:${rem.replace(".", "\\.")}|${px}\\s?px)(?!\\w)`,
            ).test(row),
        ),
    );
    expect(missing.map(([name]) => name)).toEqual([]);
  });

  it("photography covers cropping, credit, licences and a cafe without a photo", () => {
    const text = section(/^#+\s+photography\b/i).replace(/\s+/g, " ");
    expect(text).toMatch(/\bcrop/i);
    expect(text).toMatch(/\bcredit/i);
    expect(text).toMatch(/\blicen[cs]/i);
    expect(text).toMatch(/\b(?:no|without an?) photo\b/i);
  });

  it("shell and widths names 390px, 1440px and horizontal scroll", () => {
    const text = section(/^#+\s+shell and widths\b/i).replace(/\s+/g, " ");
    expect(text).toMatch(/\b390(?:\s?px)?\b/);
    expect(text).toMatch(/\b1,?440(?:\s?px)?\b/);
    expect(text).toMatch(/\bhorizontal/i);
  });
});

describe("task 252 criterion 2: Photography has the rule for images shown by link", () => {
  // The owner's answer of 2026-12-28. Each check looks inside one sentence, so
  // words that were in the section before ("public domain", "committed") do
  // not count, and the wording stays free.
  const sentences = (): string[] =>
    (markdownSection(readWeb("DESIGN.md"), /^#+\s+photography\b/i) ?? "")
      .replace(/[\s*`]+/g, " ")
      .split(/(?<=[.;])\s/);
  const oneSentenceHas = (...patterns: RegExp[]): void => {
    const hits = sentences().filter((text) =>
      patterns.every((pattern) => pattern.test(text)),
    );
    expect(hits, patterns.join(" and ")).not.toEqual([]);
  };

  it("a cafe's own website share image may be shown by link", () => {
    oneSentenceHas(
      /\bshare image/i,
      /\bown (?:web)?site\b/i,
      /\bmay\b(?! not\b| never\b)/i,
      /\b(?:hot-?)?link(?:s|ed|ing)?\b/i,
    );
  });

  it.each([
    ["downloaded", /\bdownload/i],
    ["stored", /\bstor(?:e|ed|ing)\b/i],
    ["committed", /\bcommit/i],
  ])("a linked image is never %s", (_label, verb) => {
    oneSentenceHas(/\b(?:never|not)\b/i, verb);
  });

  it("the rule holds only while the app runs locally", () => {
    oneSentenceHas(/\b(?:only|while|as long as)\b/i, /\blocal(?:ly)?\b/i);
  });

  it("the rule is looked at again before the site goes public", () => {
    oneSentenceHas(
      /\b(?:revisit|review|reconsider|decide|again)/i,
      /\bbefore\b.*\bpublic\b(?! domain)/i,
    );
  });

  it("committed images stay free-licensed or the owner's own", () => {
    // Passes before the task too: the new rule must not loosen this one.
    oneSentenceHas(
      /\bonly\b/i,
      /\bfree-licensed\b/i,
      /\bcommitted\b/i,
      /\bpublic domain\b/i,
      /\bCC0\b/,
      /\bCC BY\b(?!-)/,
      /\bCC BY-SA\b/,
      /\bowner's own\b/i,
    );
  });
});

describe("task 409 criteria 1 and 2: the colour tokens in light and dark", () => {
  it("b.css gives the colours this file expects of it", () => {
    for (const theme of THEMES) {
      expect(drawn(theme).size, theme).toBe(13);
      expect(Object.keys(wanted(theme)).sort()).toEqual(
        [...COLOUR_NAMES].sort(),
      );
      expect(
        Object.values(wanted(theme)).filter((value) => !isHex6(value)),
      ).toEqual([]);
    }
    expect(COLOUR_NAMES).toHaveLength(23);
  });

  it.each(THEMES)("criterion 1: the %s colours are those of b.css", (theme) => {
    const names = drawn(theme).keys();
    const values = tokenSets(globals())[theme];
    expect(lowered(names, (name) => values.get(name))).toEqual(
      lowered(drawn(theme).keys(), (name) => drawn(theme).get(name)),
    );
  });

  it.each(THEMES)(
    "criterion 2: the %s colours b.css lacks are those of the spec",
    (theme) => {
      const names = COLOUR_NAMES.filter((name) => !drawn(theme).has(name));
      expect(names).toHaveLength(10);
      const values = tokenSets(globals())[theme];
      expect(lowered(names, (name) => values.get(name))).toEqual(
        lowered(names, (name) => wanted(theme)[name]),
      );
    },
  );

  it.each(THEMES)(
    "criterion 2: %s defines the 23 names, all 6-digit hex, and no other colour",
    (theme) => {
      const colours = [...tokenSets(globals())[theme]].filter(
        ([name, value]) =>
          COLOUR_NAMES.includes(name) ||
          /^(?:#|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\()/i.test(value),
      );
      expect(colours.map(([name]) => name).sort()).toEqual(
        [...COLOUR_NAMES].sort(),
      );
      expect(colours.filter(([, value]) => !isHex6(value))).toEqual([]);
    },
  );

  it("there is one light block, then one dark media block, and no other", () => {
    const blocks = colourBlocks(globals());
    // No `.dark` class or data attribute: the device decides, with no switch.
    expect(blocks.map(({ around }) => around)).toEqual([
      ":root",
      "@media (prefers-color-scheme: dark) :root",
    ]);
    for (const { names } of blocks) {
      expect([...names].sort()).toEqual([...COLOUR_NAMES].sort());
    }
  });

  it("the first :root { ... } in the text holds the light colours", () => {
    // public-map.test.tsx reads it with this pattern.
    const first = /:root\s*\{([^}]*)\}/.exec(globals())?.[1] ?? "";
    const values = tokenSets(`:root {${first}}`).light;
    expect(lowered(COLOUR_NAMES, (name) => values.get(name))).toEqual(
      wanted("light"),
    );
  });
});

describe("task 409 criterion 3: contrast in both themes", () => {
  it.each(
    THEMES.flatMap((theme) =>
      APP_PAIRS.map(
        ([front, back, least]) => [theme, front, back, least] as const,
      ),
    ),
  )("%s: %s on %s is at least %d", (theme, front, back, least) => {
    // Without a dark block this would only measure the light theme twice.
    const values = tokenSets(globals())[theme];
    expect(
      contrastRatio(values.get(front) ?? "", values.get(back) ?? ""),
    ).toBeGreaterThanOrEqual(least);
  });

  it("the list has every pair of the criterion, and PAIRS is a part of it", () => {
    const has = new Map(
      APP_PAIRS.map(([front, back, least]) => [`${front} ${back}`, least]),
    );
    for (const name of COLOUR_NAMES) {
      const surface = name.replace(/(?<=\w)-foreground$/, "");
      if (surface !== name) expect(has.get(`${name} ${surface}`)).toBe(4.5);
    }
    for (const [front, backs, least] of [
      ["--foreground", ["background", "card", "muted"], 4.5],
      ["--muted-foreground", ["background", "card", "muted"], 4.5],
      ["--primary", ["background", "card"], 4.5],
      ["--destructive", ["background", "card"], 4.5],
      ["--input", ["background", "card"], 3],
      ["--ring", ["background", "card"], 3],
    ] as const) {
      for (const back of backs) {
        expect(has.get(`${front} --${back}`), `${front} ${back}`).toBe(least);
      }
    }
    for (const [front, back, least] of PAIRS) {
      expect(has.get(`${front} ${back}`)).toBe(least);
    }
  });
});

describe("task 409 criteria 4, 5 and 7: what Tailwind's classes show", () => {
  let built = "";
  const shown = (
    selector: string,
    prop: string,
    theme: Theme = "light",
  ): string => {
    const value = declarationsFor(built, selector).get(prop);
    if (value === undefined) throw new Error(`${selector} sets no ${prop}`);
    return resolveVars(value, rootVariables(built, theme));
  };

  beforeAll(async () => {
    built = await compileCss(globals(), [
      ...COLOUR_NAMES.map((name) => `bg-${name.slice(2)}`),
      ...SCALE.map(([name]) => name),
      "font-heading",
      "font-sans",
    ]);
  });

  it("criterion 4: color-scheme is light dark, whatever the theme", () => {
    const found: string[] = [];
    postcss.parse(built).walkDecls("color-scheme", ({ parent, value }) => {
      found.push(`${(parent as postcss.Rule).selector} ${value.trim()}`);
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^(?::root|html) light dark$/);
  });

  it.each([
    ["light", "#eef3ef"],
    ["dark", "#121714"],
  ] as const)("criterion 4: bg-background in %s is %s", (theme, hex) => {
    expect(shown(".bg-background", "background-color", theme)).toBe(hex);
  });

  it.each(THEMES)(
    "criterion 4: every colour token has a class with its %s value",
    (theme) => {
      expect(
        lowered(COLOUR_NAMES, (name) =>
          shown(`.bg-${name.slice(2)}`, "background-color", theme),
        ),
      ).toEqual(wanted(theme));
    },
  );

  it.each(THEMES)("the page has the ground and text colour of %s", (theme) => {
    expect(shown("body", "background-color", theme)).toBe(
      wanted(theme)["--background"],
    );
    expect(shown("body", "color", theme)).toBe(wanted(theme)["--foreground"]);
  });

  it.each(["body", "h1", "h2", ".font-sans", ".font-heading"])(
    "criterion 5: %s has the stack of the mockups",
    (selector) => {
      const stack = fontFamilies(shown(selector, "font-family"));
      expect(stack[0]).toBe("-apple-system");
      expect(stack).toContain("Inter");
      expect(stack).toEqual(
        fontFamilies(
          declarationsFor(mockup("shared.css"), "body").get("font-family") ??
            "",
        ),
      );
    },
  );

  it.each(["h1", "h2"])("criterion 5: %s is 700 and slightly tight", (tag) => {
    expect(shown(tag, "font-weight")).toMatch(/^(?:700|bold)$/);
    const spacing = /^(-0?\.\d+)em$/.exec(shown(tag, "letter-spacing"))?.[1];
    expect(Number(spacing)).toBe(-0.02);
  });

  it.each(SCALE)("criterion 7: %s is %s", (name, rem, px) => {
    const size = shown(`.${name}`, "font-size");
    expect(size).toMatch(/^\d*\.?\d+rem$/);
    expect(Number.parseFloat(size)).toBe(Number.parseFloat(rem));
    expect(Number.parseFloat(size) * 16).toBe(px);
  });

  it.each(SCALE)(
    "%s has a line height that suits its use",
    (name, _rem, px) => {
      // The spec: about 1.4 for text, 1.2 to 1.3 for headings. text-lg, a card
      // title, may be either.
      const value = shown(`.${name}`, "line-height");
      const ratio = /(?:rem|px)\b/.test(value)
        ? radiusPx(value) / px
        : radiusPx(value);
      const [least, most] =
        name === "text-lg" ? [1.18, 1.5] : px < 17 ? [1.3, 1.5] : [1.18, 1.32];
      expect(ratio, value).toBeGreaterThanOrEqual(least!);
      expect(ratio, value).toBeLessThanOrEqual(most!);
    },
  );

  it("cn() knows text-md is a size, not a colour", () => {
    expect(cn("text-md text-muted-foreground")).toBe(
      "text-md text-muted-foreground",
    );
    expect(cn("text-sm", "text-md")).toBe("text-md");
    expect(cn("text-md", "text-base")).toBe("text-base");
  });
});

// ---------------------------------------------------------------- task 410

/** The corners, from the spec, in pixels. */
const CORNERS = [
  ["rounded-sm", 8],
  ["rounded-md", 12],
  ["rounded-lg", 16],
  ["rounded-xl", 20],
  ["rounded-2xl", 28],
  ["rounded-3xl", 30],
] as const;
const SHADOWS = ["shadow-float", "shadow-sheet"] as const;
/** The motion values of the spec. */
const CURVE = "cubic-bezier(0.32, 0.72, 0, 1)";

const oneSpace = (value: string): string => value.replace(/\s+/g, " ").trim();
/** A shadow as the mockups define it. */
const drawnShadow = (name: string): string =>
  oneSpace(tokenSets(mockup("shared.css")).light.get(`--${name}`) ?? "");

describe("task 410 criteria 1, 2 and 7: corners, shadows and motion", () => {
  let built = "";

  beforeAll(async () => {
    built = await compileCss(globals(), [
      ...CORNERS.map(([name]) => name),
      "rounded-full",
      ...SHADOWS,
      "shadow-soft",
      "ring-2",
      "ring-ring",
      "ring-offset-2",
      "ring-offset-background",
      // Things that move, for the reduced-motion rule to stop.
      "transition-colors",
      "animate-spin",
      "scroll-smooth",
    ]);
  });

  it.each(CORNERS)("criterion 1: %s is %dpx", (name, px) => {
    const value = declarationsFor(built, `.${name}`).get("border-radius");
    expect(value, name).toBeDefined();
    expect(radiusPx(resolveVars(value!, rootVariables(built)))).toBe(px);
  });

  it("the one --radius of 2px is gone, and rounded-full is a pill", () => {
    expect(globals()).not.toMatch(/--radius\s*:/);
    expect(globals()).not.toMatch(/var\(\s*--radius\s*[,)]/);
    expect(
      isFullyRound(
        declarationsFor(built, ".rounded-full").get("border-radius") ?? "",
      ),
    ).toBe(true);
  });

  it("shared.css gives two shadows that draw something", () => {
    // Else the checks below would compare nothing with nothing.
    expect(new Set(SHADOWS.map(drawnShadow)).size).toBe(2);
    for (const name of SHADOWS) {
      expect(drawnShadow(name)).toMatch(/\d+px/);
      expect(isFlatShadowList(drawnShadow(name)), name).toBe(false);
    }
  });

  it.each(
    THEMES.flatMap((theme) => SHADOWS.map((name) => [theme, name] as const)),
  )("criterion 2: in %s, %s is that of shared.css", (theme, name) => {
    expect(
      boxShadowLayers(built, [name], theme).filter(
        (layer) => !isFlatShadowList(layer),
      ),
    ).toEqual(splitList(drawnShadow(name)));
  });

  it.each(
    THEMES.flatMap((theme) => SHADOWS.map((name) => [theme, name] as const)),
  )("criterion 2: in %s, a %s element still draws its ring", (theme, name) => {
    const ring = wanted(theme)["--ring"];
    const page = wanted(theme)["--background"];
    const plain = boxShadowLayers(built, [name, "ring-2", "ring-ring"], theme);
    // One layer that is not a length list ("none") would drop them all.
    expect(
      plain.filter((layer) => !/^(?:-?[\d.]+\S* ){2}/.test(layer)),
    ).toEqual([]);
    expect(plain).toContain(`0 0 0 calc(2px + 0px) ${ring}`);
    expect(plain).toEqual(expect.arrayContaining(splitList(drawnShadow(name))));
    // The ring of a filled button stands off from it.
    const offset = boxShadowLayers(
      built,
      [name, "ring-2", "ring-ring", "ring-offset-2", "ring-offset-background"],
      theme,
    );
    expect(offset).toContain(`0 0 0 calc(2px + 2px) ${ring}`);
    expect(offset).toContain(`0 0 0 2px ${page}`);
    expect(offset).toEqual(
      expect.arrayContaining(splitList(drawnShadow(name))),
    );
  });

  it("criterion 2: shadow-soft is in no file of src, nor in DESIGN.md", () => {
    const files = walkWeb("src").filter((file) => !FONT_FILE.test(file));
    expect(files).toContain(GLOBALS);
    expect(
      [...files, "DESIGN.md"].filter((file) =>
        readWeb(file).includes("shadow-soft"),
      ),
    ).toEqual([]);
    expect(declarationsFor(built, ".shadow-soft").size).toBe(0);
  });

  it.each(SHADOWS)(
    "cn() knows %s is a shadow, not a shadow's colour",
    (name) => {
      // Unknown names count as a colour, and then both classes stay.
      expect(cn(name, "shadow-none")).toBe("shadow-none");
      expect(cn("shadow-none", name)).toBe(name);
      expect(cn(SHADOWS.join(" "))).toBe("shadow-sheet");
      expect(cn(`${name} ring-2 ring-ring`)).toBe(`${name} ring-2 ring-ring`);
    },
  );

  it("the motion values are tokens: 150ms, 250ms and one curve", () => {
    const values: string[] = [];
    postcss.parse(globals()).walkDecls(/^--/, ({ value }) => {
      values.push(value);
    });
    const times = values.map(timeMs);
    expect(times).toContain(150);
    expect(times).toContain(250);
    const bare = (value: string): string =>
      value.replace(/\s+/g, "").replace(/(?<!\d)0(?=\.)/g, "");
    expect(values.map(bare)).toContain(bare(CURVE));
  });

  it("criterion 7: with reduced motion nothing moves", () => {
    expect(movesWhenReduced(built)).toEqual([]);
  });

  it("criterion 7: without that wish, transitions still run", () => {
    const { prop, value } = {
      prop: "transition-duration",
      value: declarationsFor(built, ".transition-colors").get(
        "transition-duration",
      ),
    };
    expect(value, prop).toBeDefined();
    expect(
      timeMs(resolveVars(value!, rootVariables(built))),
    ).toBeGreaterThanOrEqual(100);
    // No rule outside the media query may switch motion off for every element.
    expect(declarationsFor(built, "*").has(prop)).toBe(false);
    expect(declarationsFor(built, "*").has("transition")).toBe(false);
  });
});

describe("task 410 criterion 9: DESIGN.md describes corners, shadows and motion", () => {
  const section = (title: RegExp): string => {
    const text = markdownSection(readWeb("DESIGN.md"), title);
    if (text === null) throw new Error(`DESIGN.md has no heading ${title}`);
    return text;
  };
  const RADIUS = /^#+\s+radius\b/i;
  const MOTION = /^#+\s+motion\b/i;

  it("Radius names each step with its size, on one line, and the pill", () => {
    const rows = section(RADIUS).split("\n");
    const missing = CORNERS.filter(
      ([name, px]) =>
        !rows.some(
          (row) =>
            new RegExp(`${name}(?![\\w-])`).test(row) &&
            new RegExp(`(?<![\\d.])${px}\\s?px\\b`).test(row),
        ),
    );
    expect(missing.map(([name]) => name)).toEqual([]);
    expect(rows.join("\n")).toContain("rounded-full");
  });

  it("Radius names the two shadows", () => {
    for (const name of SHADOWS) expect(section(RADIUS)).toContain(name);
  });

  it("Motion gives the two durations and the reduced-motion rule", () => {
    const text = oneSpace(section(MOTION));
    expect(isSentence(text)).toBe(true);
    expect(text).toMatch(/\b150\s?ms\b/);
    expect(text).toMatch(/\b250\s?ms\b/);
    expect(text).toMatch(/prefers-reduced-motion|reduced?[\s-]motion/i);
  });

  it.each([
    ["square corners", /\bcorners are square\b/i],
    ["anything else as square", /\b(?:is|are) (?:also )?square\b/i],
    ["flat cards", /\bcards? (?:is|are) flat\b/i],
    ["cards without a shadow by rule", /\bflat: no shadow\b/i],
    ["a radius of 2px", /--radius`? ?= ?2px|2px is the only rounding/i],
    ["the ink rule above a card", /2px above each card|2px top included/i],
    ["shapes as still to come", /shapes \([^)]*\)[^.]*\bnot v2 yet\b/i],
  ])("DESIGN.md and globals.css no longer describe %s", (_label, pattern) => {
    for (const file of ["DESIGN.md", GLOBALS]) {
      const text = readWeb(file).replace(/[\s*]+/g, " ");
      expect(pattern.exec(text)?.[0], file).toBeUndefined();
    }
  });
});

/**
 * Files of the old look that task 409 leaves on disk, unused. A later task
 * deletes them, so nothing here needs them to exist.
 */
const LEFTOVER = [
  "newsreader-OFL.txt",
  "newsreader-latin-500-normal.woff2",
  "source-sans-3-OFL.txt",
  "source-sans-3-latin-400-normal.woff2",
  "source-sans-3-latin-600-normal.woff2",
].map((name) => `src/app/fonts/${name}`);

const FONT_FILE = /\.(?:woff2?|ttf|otf|eot)$/i;
/** Font files that no @font-face loads, but for the five leftover ones. */
const unusedFonts = (files: string[], used: (string | null)[]): string[] =>
  files.filter(
    (file) =>
      FONT_FILE.test(file) && !used.includes(file) && !LEFTOVER.includes(file),
  );

/** What is left of the old fonts in a text, as written. */
const oldFonts = (text: string): string[] =>
  text.match(/news[\s_-]*reader|source[\s_+-]*sans/gi) ?? [];

describe("task 409 criterion 5: Inter is committed with the app", () => {
  /** The file under web/ a url() in globals.css names, or null. */
  const target = (url: string): string | null => localPath(url, "src/app");
  const bytes = (file: string): string =>
    readFileSync(webPath(file)).toString("base64");

  it("globals.css has four @font-face rules: Inter 400 to 700, swap", () => {
    expect(
      fontFaces(globals())
        .map(
          ({ family, weight, style, display }) =>
            `${family} ${weight} ${style} ${display}`,
        )
        .sort(),
    ).toEqual(
      ["400", "500", "600", "700"].map(
        (weight) => `Inter ${weight} normal swap`,
      ),
    );
  });

  it("each loads one committed woff2, the mockups' file for that weight", () => {
    const committed = lines(
      git("ls-files", "--cached", "--others", "--exclude-standard", "web/src"),
    );
    const boards = new Map(
      fontFaces(mockup("shared.css")).map(({ weight, urls }) => [
        weight,
        bytes(localPath(urls[0] ?? "", MOCKUPS) ?? ""),
      ]),
    );
    expect([...boards.keys()].sort()).toEqual(["400", "500", "600", "700"]);
    const inter = fontFaces(globals()).filter(
      ({ family }) => family === "Inter",
    );
    expect(inter).toHaveLength(4);
    for (const { weight, urls } of inter) {
      expect(urls, weight).toHaveLength(1);
      const file = target(urls[0] ?? "") ?? "";
      expect(file).toMatch(/^src\/app\/fonts\/[\w.-]+\.woff2$/);
      expect(committed).toContain(`web/${file}`);
      expect(existsSync(webPath(file)), file).toBe(true);
      expect(readFileSync(webPath(file)).toString("latin1", 0, 4)).toBe("wOF2");
      // toBe on the strings would print the whole font.
      expect(bytes(file) === boards.get(weight), `${file} is the same`).toBe(
        true,
      );
    }
  });

  it("the Inter licence is in src/app/fonts/, as in the mockups", () => {
    const licence = readWeb("src/app/fonts/inter-OFL.txt");
    expect(licence).toMatch(/SIL OPEN FONT LICENSE/i);
    expect(licence).toBe(mockup("fonts/inter-OFL.txt"));
  });

  it("every other font file is used, and all total under 400 KB", () => {
    const files = [...walkWeb("src"), ...walkWeb("public")].filter((file) =>
      FONT_FILE.test(file),
    );
    const total = files.reduce(
      (sum, file) => sum + statSync(webPath(file)).size,
      0,
    );
    expect(total).toBeLessThan(400_000);
    const used = fontFaces(globals())
      .flatMap(({ urls }) => urls)
      .map(target);
    expect(unusedFonts(files, used)).toEqual([]);
  });

  it("the check of unused files exempts the five by name only", () => {
    const inter = "src/app/fonts/inter-latin-400-normal.woff2";
    // With the five on disk, and once they are deleted.
    expect(unusedFonts([inter, ...LEFTOVER], [inter])).toEqual([]);
    expect(unusedFonts([inter], [inter])).toEqual([]);
    const others = [
      inter,
      "src/app/fonts/newsreader-latin-400-normal.woff2",
      "src/app/fonts/source-sans-3-latin-600-normal.woff",
      "src/app/fonts/old/newsreader-latin-500-normal.woff2",
      "public/newsreader-latin-500-normal.woff2",
    ];
    expect(unusedFonts([...others, ...LEFTOVER], [null])).toEqual(others);
  });
});

describe("task 409 criterion 6: nothing uses the old fonts", () => {
  it("sweep: no file under src names or loads them, but for the five", () => {
    const files = walkWeb("src").filter((file) => !LEFTOVER.includes(file));
    expect(files).toContain(GLOBALS);
    const found = files.flatMap((file) => [
      ...oldFonts(file).map((match) => `${file} (its name) ${match}`),
      ...(FONT_FILE.test(file) ? [] : oldFonts(readWeb(file))).map(
        (match) => `${file} ${match}`,
      ),
    ]);
    expect(found).toEqual([]);
  });

  it.each([
    ['font-family: "Newsreader"', 1],
    ["url(./fonts/newsreader-latin-500-normal.woff2)", 1],
    ["'SOURCE SANS 3', \"Source  Sans\nPro\"", 2],
    ["source-sans-3-latin-400-normal.woff2 Source_Sans SourceSans3", 3],
    ["", 0],
    [" \n\t", 0],
    ["news, a reader, a source, sans-serif, resource sands", 0],
    ["Read the news\nThe data source: sanitised", 0],
  ])("the reader finds in %j %d", (text, count) => {
    expect(oldFonts(text)).toHaveLength(count);
  });

  // Only in the change that brings v2: a later task deletes the five.
  const base = baseRef();
  const fork = lines(git("merge-base", base ?? "", "HEAD"))[0] ?? "";
  const isNew =
    base !== null &&
    fork !== "" &&
    oldFonts(git("show", `${base}:web/${GLOBALS}`) ?? "").length > 0;

  it.skipIf(!isNew)("the commits of this change delete or move no file", () => {
    // Commits, not the disk, so a trial without the five files still passes.
    const gone = git(
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=D",
      fork,
      "HEAD",
    );
    expect(gone).not.toBeNull();
    expect(lines(gone)).toEqual([]);
  });
});

describe("task 238 criterion 6: no font or style from another host", () => {
  it("globals.css has no http(s) address and loads only local files", () => {
    expect(globals()).not.toMatch(/https?:/i);
    const remote = cssRefs(globals()).filter(
      (ref) => ref !== "tailwindcss" && localPath(ref, "src/app") === null,
    );
    expect(remote).toEqual([]);
  });

  it("sweep: nothing under src imports next/font or links a remote style", () => {
    const files = walkWeb("src").filter((file) =>
      /\.(?:[cm]?[jt]sx?|css)$/.test(file),
    );
    expect(files).toContain("src/app/layout.tsx");
    const banned =
      /["'`]@?next\/font(?:\/[\w-]+)?["'`]|fonts\.(?:googleapis|gstatic)\.com|rel=\{?["'`]stylesheet|@import\s+(?:url\(\s*)?["']?(?:https?:)?\/\//i;
    expect(files.filter((file) => banned.test(readWeb(file)))).toEqual([]);
  });
});

// The readers above decide what passes, so they are tested on awkward input.
describe("task 238: the CSS readers used by these tests", () => {
  it("rootVariables: a plain :root beats @layer theme, and @media is left out", () => {
    const css = `:root { --a: 1; --a: 2; /* --a: 3 */ }
      @layer theme { :root, :host { --a: 4; --b: 5 } }
      @media print { :root { --a: 6 } } .x { --a: 7 }`;
    expect([...rootVariables(css)]).toEqual([
      ["--a", "2"],
      ["--b", "5"],
    ]);
    expect(rootVariables("").size).toBe(0);
  });

  it("rootVariables reads the dark set in the order of the cascade (task 409)", () => {
    const dark = "@media (prefers-color-scheme:dark) { :root { --a: d } }";
    const read = (css: string, theme: Theme): string | undefined =>
      rootVariables(css, theme).get("--a");
    expect(read(`:root { --a: l } ${dark}`, "dark")).toBe("d");
    expect(read(`:root { --a: l } ${dark}`, "light")).toBe("l");
    // A media query adds no weight, so the later light value wins.
    expect(read(`${dark} :root { --a: l }`, "dark")).toBe("l");
    expect(read(`:root { --a: l } @layer base { ${dark} }`, "dark")).toBe("l");
    expect(read(dark, "light")).toBeUndefined();
    for (const query of [
      "print",
      "not (prefers-color-scheme: dark)",
      "(prefers-color-scheme: dark) and (min-width: 900px)",
    ]) {
      expect(read(`@media ${query} { :root { --a: x } }`, "dark")).toBe(
        undefined,
      );
    }
  });

  it("resolveVars follows names and fallbacks, and stops at a loop", () => {
    const names = new Map([
      ["--a", "var(--b)"],
      ["--b", "1px"],
      ["--loop", "var(--loop)"],
    ]);
    expect(resolveVars("calc(var(--a) + var( --b ))", names)).toBe(
      "calc(1px + 1px)",
    );
    expect(resolveVars("0 0 var(--no, var(--b))", names)).toBe("0 0 1px");
    expect(() => resolveVars("var(--loop)", names)).toThrow(/itself/);
    expect(() => resolveVars("var(--no)", names)).toThrow(/not set/);
    expect(() => resolveVars("var(--a", names)).toThrow(/Unclosed/);
  });

  it("fontFamilies and splitList keep commas inside quotes and brackets", () => {
    expect(fontFamilies(`"A, B", 'C 3',\n  serif`)).toEqual([
      "A, B",
      "C 3",
      "serif",
    ]);
    expect(fontFamilies("  ")).toEqual([]);
    expect(splitList("0 0 rgb(1, 2, 3), 1px 1px red")).toHaveLength(2);
  });

  it("fontFaces reads family, weight, style and every url", () => {
    const css = `@font-face { font-family: 'A 1'; font-weight: 600;
      src: local("A"), url(./a.woff2) format("woff2"), url("b.woff2") }
      /* @font-face { font-family: B } */`;
    expect(fontFaces(css)).toEqual([
      {
        family: "A 1",
        weight: "600",
        style: "normal",
        display: "",
        urls: ["./a.woff2", "b.woff2"],
      },
    ]);
  });

  it.each([
    ["0", 0],
    ["2px", 2],
    ["0.75rem", 12],
    ["calc(0px - 0.375rem)", 0],
    ["calc(2px + 0.5rem)", 10],
    ["max(0px, calc(2px - 1px))", 1],
  ])("radiusPx(%j) is %d", (value, expected) => {
    expect(radiusPx(value)).toBe(expected);
  });

  it.each(["", "none", "50%", "1em", "process.exit()"])(
    "radiusPx rejects %j",
    (value) => {
      expect(() => radiusPx(value)).toThrow();
    },
  );

  it.each([
    ["0 0 #0000", true],
    ["0 0 0 0 #cdbb9c", true],
    ["0px 0px 0px transparent", true],
    ["0 1px 2px rgb(0 0 0 / 0)", true],
    ["0 0 #0000, 0 0 #0000", true],
    ["none", false],
    ["", false],
    ["3px 3px 0 0 #cdbb9c", false],
    ["0 0 0 1px #cdbb9c", false],
    ["0 0 #0000, 0 1px 2px #000000", false],
    ["0 8px 22px -14px rgb(90 50 20 / 50%)", false],
    ["0 1px 2px rgb(0 0 0 / 0.05)", false],
  ])("isFlatShadowList(%j) is %s", (value, expected) => {
    expect(isFlatShadowList(value)).toBe(expected);
  });

  it.each([
    ["calc(infinity * 1px)", true],
    ["9999px", true],
    ["624.9375rem", true],
    ["30px", false],
    ["0", false],
    ["50%", false],
    ["", false],
  ])("isFullyRound(%j) is %s (task 410)", (value, expected) => {
    expect(isFullyRound(value)).toBe(expected);
  });

  it.each([
    ["150ms", 150],
    ["0.15s", 150],
    [".25s", 250],
    [" 0.01ms ", 0.01],
    ["0s", 0],
    ["0", null],
    ["150", null],
    ["150ms ease", null],
    ["", null],
  ])("timeMs(%j) is %j (task 410)", (value, expected) => {
    expect(timeMs(value)).toBe(expected);
  });

  it("boxShadowLayers: a shadow of none is seen, and a later class wins", () => {
    const css = `@property --s { syntax: "*"; inherits: false; initial-value: 0 0 #0000 }
      .a { --s: none; box-shadow: var(--r, 0 0 red), var(--s) }
      .b { --s: 0 1px 2px rgb(0 0 0 / 0.1), 0 2px blue }
      .c { box-shadow: var(--s) }`;
    expect(boxShadowLayers(css, ["a"])).toEqual(["0 0 red", "none"]);
    expect(boxShadowLayers(css, ["b", "a"])).toEqual([
      "0 0 red",
      "0 1px 2px rgb(0 0 0 / 0.1)",
      "0 2px blue",
    ]);
    expect(boxShadowLayers(css, ["c"])).toEqual(["0 0 #0000"]);
    expect(boxShadowLayers(css, ["nothing"])).toEqual([]);
  });
});

describe("task 410: the reader of the reduced-motion rule", () => {
  const OFF =
    "animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important;";
  const all = "*, *::before, *::after";
  const reduce = "@media (prefers-reduced-motion: reduce)";

  it.each([
    [`${reduce} { ${all} { ${OFF} } }`],
    [`@layer base { ${reduce} { *, ::before, ::after { ${OFF} } } }`],
    [
      `@media (prefers-reduced-motion:reduce) { *, :before, :after { animation: none !important; transition: none !important } html { scroll-behavior: auto !important } }`,
    ],
  ])("nothing moves with %s", (css) => {
    expect(movesWhenReduced(css)).toEqual([]);
  });

  it.each([
    ["", 7],
    [`${all} { ${OFF} }`, 7],
    [`@media (prefers-reduced-motion: no-preference) { ${all} { ${OFF} } }`, 7],
    [`${reduce} and (min-width: 900px) { ${all} { ${OFF} } }`, 7],
    [`@media print { ${reduce} { ${all} { ${OFF} } } }`, 7],
    [`${reduce} { ${all} { ${OFF.replaceAll(" !important", "")} } }`, 7],
    [`${reduce} { .motion-reduce\\:hidden { display: none !important } }`, 7],
    [`${reduce} { * { ${OFF} } }`, 4],
    [`${reduce} { ${all} { ${OFF.replaceAll("0.01ms", "0.01s")} } }`, 6],
    [
      `${reduce} { ${all} { ${OFF.replace("animation-iteration-count: 1 !important;", "")} } }`,
      3,
    ],
    [
      `${reduce} { ${all} { ${OFF.replace("scroll-behavior: auto !important;", "")} } }`,
      1,
    ],
  ])("%j leaves %d things moving", (css, count) => {
    expect(movesWhenReduced(css)).toHaveLength(count);
  });
});
