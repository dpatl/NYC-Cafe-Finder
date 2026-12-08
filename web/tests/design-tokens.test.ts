// @vitest-environment node
//
// Task 102, criterion 6: web/DESIGN.md exists and says the tokens are
// placeholders pending the owner's reference sites, and every colour used in
// web/src components resolves to a token. The sweep below is the test that
// fails on a hex colour literal in web/src/components or web/src/app/**/*.tsx.
import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findHardCodedColours } from "./helpers/colour-scan";
import { readWeb, walkWeb, webPath } from "./helpers/repo";

const matches = (source: string): string[] =>
  findHardCodedColours(source).map((finding) => finding.match);

describe("criterion 6: DESIGN.md states the tokens are placeholders", () => {
  it("says so at the top, naming the missing reference sites", () => {
    const top = readWeb("DESIGN.md").split(/\r?\n/).slice(0, 15).join("\n");
    expect(top).toMatch(/placeholder/i);
    expect(top).toMatch(/reference sites/i);
    expect(top).toMatch(/not (yet )?(been )?supplied|pending|awaiting/i);
    expect(top).toMatch(/replace/i);
  });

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
