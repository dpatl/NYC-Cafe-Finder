// @vitest-environment jsdom
//
// Task 413: the chip, the fact icons and the score of redesign v2, in
// src/components/ui/. Criteria 1, 2, 3, 7 and 8; the cafe row is in
// `cafe-row.test.tsx`, the sample page in `admin-design-page.test.tsx`.
// Classes are not pinned: they are compiled with the app's theme and read
// (helpers/ui-parts.ts). Criterion 10's look needs a real browser.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { ComponentType } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { contrastRatio } from "./helpers/contrast";
import {
  boxShadowLayers,
  compileCss,
  isFlatShadowList,
  isFullyRound,
  resolveVars,
  splitList,
  THEMES,
} from "./helpers/design-css";
import { lookOf, plainStyles } from "./helpers/item-look";
import { parsePage } from "./helpers/mood-board";
import { readWeb, walkWeb, webPath } from "./helpers/repo";
import { unknownClasses } from "./helpers/search-items";
import { faintTexts, textPairs } from "./helpers/text-contrast";
import {
  type ChipProps,
  type Fact,
  type FactIconProps,
  type FactIconsProps,
  inkOn,
  keepsSize,
  lengthPx,
  loadPart,
  PART_FILES,
  PARTS,
  pressKey,
  ringColour,
  type ScoreProps,
  shapesOf,
  stylePx,
  tapArea,
} from "./helpers/ui-parts";
import { tokenSets } from "./helpers/v2-mockups";

let Chip: ComponentType<ChipProps>;
let FactIcon: ComponentType<FactIconProps>;
let FactIcons: ComponentType<FactIconsProps>;
let Score: ComponentType<ScoreProps>;

beforeAll(async () => {
  Chip = await loadPart("chip.tsx", "Chip");
  FactIcon = await loadPart("fact-icon.tsx", "FactIcon");
  FactIcons = await loadPart("fact-icon.tsx", "FactIcons");
  Score = await loadPart("score.tsx", "Score");
});

afterEach(cleanup);

const FACTS = [
  ["wifi", "Wi-Fi"],
  ["outlets", "Outlets"],
  ["quiet", "Quiet"],
] as const;
const chip = (name = "Wi-Fi"): HTMLElement =>
  screen.getByRole("button", { name });
const names = (): (string | null)[] =>
  screen.queryAllByRole("img").map((each) => each.getAttribute("aria-label"));

describe("criterion 1: Chip is a toggle", () => {
  it("aria-pressed follows its prop, and a click does not change it", () => {
    const { rerender } = render(<Chip pressed={false}>Wi-Fi</Chip>);
    expect(chip().tagName).toBe("BUTTON");
    expect(chip().getAttribute("data-slot")).toBe("chip");
    expect(chip().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chip());
    expect(chip().getAttribute("aria-pressed")).toBe("false");
    rerender(<Chip pressed>Wi-Fi</Chip>);
    expect(chip().getAttribute("aria-pressed")).toBe("true");
    rerender(<Chip pressed={false}>Wi-Fi</Chip>);
    expect(chip().getAttribute("aria-pressed")).toBe("false");
  });

  it.each([false, true])("on: %s, a click calls the handler once", (on) => {
    const onClick = vi.fn();
    render(
      <Chip pressed={on} onClick={onClick}>
        Wi-Fi
      </Chip>,
    );
    fireEvent.click(chip());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Enter", "Enter"],
    ["Space", " "],
  ] as const)("%s calls the handler once", (_name, key) => {
    const onClick = vi.fn();
    render(
      <Chip pressed={false} onClick={onClick}>
        Wi-Fi
      </Chip>,
    );
    chip().focus();
    expect(document.activeElement).toBe(chip());
    pressKey(chip(), key);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("a disabled chip calls nothing and looks disabled", async () => {
    const onClick = vi.fn();
    render(
      <>
        <Chip pressed={false} disabled onClick={onClick}>
          Wi-Fi
        </Chip>
        <Chip pressed={false}>Outlets</Chip>
      </>,
    );
    expect((chip() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(chip());
    pressKey(chip(), "Enter");
    pressKey(chip(), " ");
    expect(onClick).not.toHaveBeenCalled();
    const [off, usual] = [
      plainStyles(await lookOf(chip()), chip()),
      plainStyles(await lookOf(chip("Outlets")), chip("Outlets")),
    ];
    expect(
      ["opacity", "color", "background-color"].filter(
        (prop) => off.get(prop) !== usual.get(prop),
      ),
    ).not.toEqual([]);
  });

  it("does not submit a form it stands in", () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form>
        <Chip pressed={false}>Wi-Fi</Chip>
      </form>,
    );
    document.querySelector("form")!.addEventListener("submit", onSubmit);
    fireEvent.click(chip());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("on has a check mark as well as the colour; the name stays the label", () => {
    render(
      <>
        <Chip pressed={false}>Wi-Fi</Chip>
        <Chip pressed>Café ☕ 東京</Chip>
      </>,
    );
    expect(chip().querySelector("svg")).toBeNull();
    const on = chip("Café ☕ 東京");
    const marks = on.querySelectorAll("svg");
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("asChild renders its link, with no button around or in it", () => {
    const onClick = vi.fn((event?: unknown) =>
      (event as Event | undefined)?.preventDefault(),
    );
    render(
      <>
        <Chip asChild pressed={false} onClick={onClick}>
          <a href="https://example.com/?q=wifi%20caf%C3%A9">Wi-Fi</a>
        </Chip>
        <Chip asChild pressed>
          <a href="https://example.com/">Outlets</a>
        </Chip>
      </>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    const off = screen.getByRole("link", { name: "Wi-Fi" });
    const on = screen.getByRole("link", { name: "Outlets" });
    expect(off.getAttribute("href")).toBe(
      "https://example.com/?q=wifi%20caf%C3%A9",
    );
    expect(off.getAttribute("data-slot")).toBe("chip");
    expect(off.querySelector("svg")).toBeNull();
    expect(on.querySelectorAll("svg")).toHaveLength(1);
    pressKey(off, "Enter");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("asChild and disabled: the link calls nothing and goes nowhere", () => {
    const onClick = vi.fn();
    render(
      <Chip asChild pressed={false} disabled onClick={onClick}>
        <a href="https://example.com/?q=wifi">Wi-Fi</a>
      </Chip>,
    );
    const link = document.querySelector("a")!;
    expect(link.getAttribute("aria-disabled")).toBe("true");
    // False when the click was prevented.
    const goes = fireEvent.click(link) && link.hasAttribute("href");
    expect(goes).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("criterion 1: Chip's size and look", () => {
  async function looks(on: boolean, asChild = false) {
    render(
      asChild ? (
        <Chip asChild pressed={on}>
          <a href="https://example.com/">Wi-Fi</a>
        </Chip>
      ) : (
        <Chip pressed={on}>Wi-Fi</Chip>
      ),
    );
    const element = screen.getByRole(asChild ? "link" : "button");
    return { element, look: await lookOf(element) };
  }
  const CASES = [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ] as const;

  it.each(CASES)(
    "on: %s, link: %s: 36px high, a tap area of 44px that stays off its neighbours",
    async (on, asChild) => {
      const { element, look } = await looks(on, asChild);
      const area = tapArea(look, element);
      expect(area.height).toBe(36);
      expect(area.tall).toBeGreaterThanOrEqual(44);
      // A few pixels are enough; more would cover the line above or below.
      expect(area.tall).toBeLessThanOrEqual(48);
      expect(area.sideways).toBeLessThanOrEqual(0);
    },
  );

  it.each(CASES)(
    "on: %s, link: %s: a pill in 13.5px text with shadow-float",
    async (on, asChild) => {
      const { element, look } = await looks(on, asChild);
      const styles = plainStyles(look, element);
      const get = (prop: string): string =>
        resolveVars(styles.get(prop) ?? "", look.variables);
      expect(isFullyRound(get("border-radius"))).toBe(true);
      expect(stylePx(look, element, "font-size")).toBe(13.5);
      expect(styles.get("white-space")).toBe("nowrap");
      expect(styles.get("background-color")).toBe(
        on ? "var(--primary)" : "var(--card)",
      );
      const weight = Number(get("font-weight"));
      if (on) expect(weight).toBe(600);
      else expect(weight).toBeLessThan(600);
      const own = [...element.classList];
      const css = await compileCss(readWeb("src/app/globals.css"), own);
      const layers = boxShadowLayers(css, own).filter(
        (layer) => !isFlatShadowList(layer),
      );
      const float = tokenSets(readWeb("design/v2-mockups/shared.css")).light;
      expect(layers).toEqual(splitList(float.get("--shadow-float") ?? "?"));
    },
  );

  it.each([false, true])("on: %s, keyboard focus draws a ring", async (on) => {
    const { element, look } = await looks(on);
    const styles = new Map(
      look.rules
        .filter(
          ({ pseudo, state, matches }) =>
            pseudo === null && state !== "hover" && element.matches(matches),
        )
        .flatMap((rule) => [...rule.styles]),
    );
    expect(ringColour(styles, look.variables)).toBe(
      look.variables.get("--ring"),
    );
    if (on) {
      // The ring and the fill are one green: DESIGN.md asks for a gap.
      const gap =
        lengthPx(styles.get("--tw-ring-offset-width"), look) ??
        lengthPx(styles.get("outline-offset"), look);
      expect(gap).toBeGreaterThan(0);
    }
  });
});

describe("criterion 2: FactIcon", () => {
  it.each(FACTS)("%s is one picture named %s", (fact, name) => {
    const { container } = render(<FactIcon fact={fact} />);
    const icon = screen.getByRole("img", { name });
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(container.firstElementChild).toBe(icon);
    expect(icon.getAttribute("data-slot")).toBe("fact-icon");
    expect(icon.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  });

  const mockup = parsePage(readWeb("design/v2-mockups/b-search.html"));
  it.each(FACTS)("%s has the mockup's drawing", (fact, name) => {
    render(<FactIcon fact={fact} />);
    const drawn = mockup.querySelector(`[data-fact="${fact}"] svg`)!;
    expect(shapesOf(drawn).length).toBeGreaterThan(0);
    const icon = screen.getByRole("img", { name }).querySelector("svg")!;
    expect(shapesOf(icon)).toEqual(shapesOf(drawn));
    expect(icon.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  it("keeps each drawing in one file of the app", () => {
    const files = walkWeb("src").filter((file) => /\.(?:tsx?|svg)$/.test(file));
    for (const start of ["M2.5 9a14", "M9 2.5V7", "M20.5 14.5A9"]) {
      expect(
        files.filter((file) => readWeb(file).includes(start)),
        start,
      ).toHaveLength(1);
    }
  });

  it.each(
    FACTS.flatMap(([fact]) =>
      (
        [
          [undefined, 22],
          ["row", 22],
          ["sheet", 28],
        ] as const
      ).map(([size, px]) => [fact, size, px] as const),
    ),
  )("%s, size %s, is a %spx filled disc", async (fact, size, px) => {
    render(<FactIcon fact={fact} size={size} />);
    const icon = screen.getByRole("img");
    const look = await lookOf(icon);
    const styles = plainStyles(look, icon);
    expect(stylePx(look, icon, "width")).toBe(px);
    expect(stylePx(look, icon, "height")).toBe(px);
    expect(
      isFullyRound(resolveVars(styles.get("border-radius")!, look.variables)),
    ).toBe(true);
    expect(styles.get("background-color")).toBe("var(--primary)");
    expect(styles.get("color")).toBe("var(--primary-foreground)");
    // Beside other things in a line it must stay a disc, not become an oval.
    expect(styles.get("flex-shrink") ?? styles.get("flex")).toMatch(
      /^(?:0|none)$/,
    );
  });
});

describe("criterion 2: FactIcons draws only what it is given, in one order", () => {
  it.each([
    [
      ["quiet", "wifi"],
      ["Wi-Fi", "Quiet"],
    ],
    [
      ["quiet", "outlets", "wifi"],
      ["Wi-Fi", "Outlets", "Quiet"],
    ],
    [
      ["wifi", "outlets", "quiet"],
      ["Wi-Fi", "Outlets", "Quiet"],
    ],
    [
      ["outlets", "wifi"],
      ["Wi-Fi", "Outlets"],
    ],
    [
      ["quiet", "outlets"],
      ["Outlets", "Quiet"],
    ],
    [["outlets"], ["Outlets"]],
    // The same fact from two sources is still one fact.
    [
      ["quiet", "wifi", "quiet", "wifi"],
      ["Wi-Fi", "Quiet"],
    ],
  ] as [Fact[], string[]][])("%j draws %j", (facts, drawn) => {
    // Frozen: sorting the caller's own list in place would throw.
    render(<FactIcons facts={Object.freeze(facts)} />);
    expect(names()).toEqual(drawn);
  });

  it("an empty list renders nothing at all", () => {
    const { container } = render(<FactIcons facts={[]} />);
    expect(container.innerHTML).toBe("");
  });

  const UNKNOWN = [
    "seating",
    "WIFI",
    " wifi",
    "wi-fi",
    "wіfi", // a Cyrillic i
    "",
    "constructor",
    "toString",
    "__proto__",
    null,
    undefined,
    0,
  ] as unknown as Fact[];
  it("never draws or words an unknown fact", () => {
    const { container, rerender } = render(<FactIcons facts={UNKNOWN} />);
    expect(container.innerHTML).toBe("");
    rerender(<FactIcons facts={[...UNKNOWN, "quiet", ...UNKNOWN]} />);
    expect(names()).toEqual(["Quiet"]);
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    expect(container.textContent!.trim()).toMatch(/^(?:Quiet)?$/);
  });

  it("passes its size on", async () => {
    render(<FactIcons facts={["wifi", "quiet"]} size="sheet" />);
    for (const icon of screen.getAllByRole("img")) {
      expect(stylePx(await lookOf(icon), icon, "width")).toBe(28);
    }
  });
});

describe("criterion 3: Score", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("%i is drawn", (value) => {
    const { container } = render(<Score value={value} />);
    const score = screen.getByRole("img", { name: `Score ${value} out of 10` });
    expect(container.firstElementChild).toBe(score);
    expect(score.getAttribute("data-slot")).toBe("score");
    expect(score.textContent).toBe(`${value}/10`);
  });

  it.each([
    null,
    undefined,
    0,
    -0,
    -1,
    -8,
    11,
    100,
    7.5,
    0.999,
    10.0001,
    Number.NaN,
    Infinity,
    -Infinity,
    1e21,
    "8",
    "10",
    "",
    " 8 ",
    "eight",
    true,
    [8],
    { value: 8 },
    8n,
  ])("%s draws nothing at all", (value) => {
    const { container } = render(<Score value={value as number} />);
    expect(container.innerHTML).toBe("");
  });

  it("is a bg-secondary tile", async () => {
    render(<Score value={8} />);
    const score = screen.getByRole("img");
    const styles = plainStyles(await lookOf(score), score);
    expect(styles.get("background-color")).toBe("var(--secondary)");
    expect(keepsSize(await lookOf(score), score)).toBe(true);
  });
});

describe("criterion 7: readable in both themes", () => {
  describe.each(THEMES)("%s", (theme) => {
    it.each([false, true])("chip text, on: %s", async (on) => {
      render(<Chip pressed={on}>Wi-Fi</Chip>);
      const pairs = textPairs(await lookOf(chip()), theme);
      expect(pairs.map(({ text }) => text)).toEqual(["Wi-Fi"]);
      expect(faintTexts(pairs)).toEqual([]);
    });

    it.each(FACTS)("the %s glyph on its disc", async (fact) => {
      render(<FactIcon fact={fact} />);
      const icon = screen.getByRole("img");
      const svg = icon.querySelector("svg")!;
      const look = await lookOf(icon);
      const { colour, ground } = inkOn(look, theme, svg);
      expect(contrastRatio(colour, ground)).toBeGreaterThanOrEqual(4.5);
      // Every shape takes that colour.
      const paints = [svg, ...svg.querySelectorAll("*")].flatMap((each) =>
        ["fill", "stroke"].map((name) => each.getAttribute(name)),
      );
      expect(
        paints.filter(
          (paint) => paint !== null && !/^(?:none|currentColor)$/i.test(paint),
        ),
      ).toEqual([]);
      expect(paints).toContain("currentColor");
    });

    it("score text", async () => {
      render(<Score value={10} />);
      const pairs = textPairs(await lookOf(screen.getByRole("img")), theme);
      expect(pairs.length).toBeGreaterThan(0);
      expect(faintTexts(pairs)).toEqual([]);
    });
  });
});

describe("the parts use the app's theme only", () => {
  it("sweep: every class exists in it", async () => {
    const { container } = render(
      <>
        {[false, true].flatMap((on) => [
          <Chip key={`${on} a`} pressed={on}>
            Wi-Fi
          </Chip>,
          <Chip key={`${on} b`} pressed={on} disabled>
            Wi-Fi
          </Chip>,
        ])}
        <FactIcons facts={["wifi", "outlets", "quiet"]} />
        <FactIcons facts={["wifi", "outlets", "quiet"]} size="sheet" />
        <Score value={8} />
      </>,
    );
    expect(await unknownClasses(container)).toEqual([]);
  });
});

/** Specifiers of every import in a file, type-only ones and re-exports too. */
function importsOf(file: string): string[] {
  return ts
    .preProcessFile(readWeb(file), true, true)
    .importedFiles.map(({ fileName }) => fileName);
}
function sourceFile(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? `src/${specifier.slice(2)}`
    : specifier.startsWith(".")
      ? path.posix.join(path.posix.dirname(from), specifier)
      : null;
  if (base === null) return null;
  return (
    [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
      (file) => existsSync(webPath(file)) && statSync(webPath(file)).isFile(),
    ) ?? base
  );
}

describe("presentational only: no data access, no server-only code", () => {
  it.each(PART_FILES)("%s reaches only other ui parts and cn", (file) => {
    const seen = new Set<string>();
    const packages = new Set<string>();
    const queue = [file];
    while (queue.length > 0) {
      const next = queue.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      for (const specifier of importsOf(next)) {
        const target = sourceFile(next, specifier);
        if (target === null) packages.add(specifier);
        else queue.push(target);
      }
    }
    expect(
      [...seen].filter(
        (each) => !/^src\/(?:components\/ui\/|lib\/utils\.ts$)/.test(each),
      ),
    ).toEqual([]);
    expect(
      [...packages].filter((name) =>
        /^(?:server-only|next\/(?:image|headers|cache)|node:|fs|path|@supabase\/)/.test(
          name,
        ),
      ),
    ).toEqual([]);
    expect(readWeb(file)).not.toMatch(/\bfetch\(|\bprocess\.env\b|\bdark:/);
  });
});

describe("criterion 8: no mention count, quote or source is a prop", () => {
  // The props as the type checker sees them, so that a type taken from
  // elsewhere counts too. Those of the HTML element (from @types/react) do not.
  let props: Map<string, string[]>;
  beforeAll(() => {
    const config = ts.readConfigFile(webPath("tsconfig.json"), (file) =>
      ts.sys.readFile(file),
    );
    const { options } = ts.parseJsonConfigFileContent(
      { ...(config.config as object), include: [], files: ["next-env.d.ts"] },
      ts.sys,
      webPath(),
    );
    const files = PART_FILES.map((file) => webPath(file)).filter(existsSync);
    const program = ts.createProgram(files, {
      ...options,
      noEmit: true,
      incremental: false,
    });
    const checker = program.getTypeChecker();
    props = new Map();
    for (const file of files) {
      const source = program.getSourceFile(file)!;
      const exported = checker.getSymbolAtLocation(source);
      if (exported === undefined) continue;
      for (const symbol of checker.getExportsOfModule(exported)) {
        const type = checker.getTypeOfSymbolAtLocation(symbol, source);
        const first = type.getCallSignatures()[0]?.getParameters()[0];
        if (first === undefined) continue;
        const own = checker
          .getTypeOfSymbolAtLocation(first, source)
          .getProperties()
          .filter((prop) =>
            (prop.declarations ?? []).some(
              (each) => !/node_modules/.test(each.getSourceFile().fileName),
            ),
          );
        props.set(
          symbol.getName(),
          own.map((prop) => prop.getName()),
        );
      }
    }
  }, 60_000);

  it.each(PARTS)("%s: %s", (_file, name) => {
    const own = props.get(name);
    expect(own, `${name} takes no props of its own`).toBeDefined();
    expect(own!.length).toBeGreaterThan(0);
    expect(
      own!.filter((prop) =>
        /mention|count|quote|source|creator|evidence|post|url|citation/i.test(
          prop,
        ),
      ),
    ).toEqual([]);
  });
});

// The readers above decide what passes, so they are tested on awkward input.
describe("the readers used by these tests", () => {
  const sample = async (classes: string, tag = "button") => {
    render(<div />);
    const element = document.createElement(tag);
    element.className = classes;
    document.body.append(element);
    const look = await lookOf(element);
    element.remove();
    return { element, look };
  };

  it.each([
    ["h-9", 36, 0],
    ["h-9 relative after:absolute after:-inset-y-1 after:inset-x-0", 44, 0],
    ["h-9 relative before:absolute before:-inset-1", 44, 4],
    [
      "h-9 relative before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2",
      44,
      0,
    ],
    // Nothing to hold the extension, or it is cut off, or it takes no click.
    ["h-9 after:absolute after:-inset-1", 36, 0],
    ["h-9 relative overflow-hidden after:absolute after:-inset-1", 36, 0],
    [
      "h-9 relative after:absolute after:-inset-1 after:pointer-events-none",
      36,
      0,
    ],
    ["h-9 relative after:absolute after:-inset-y-1", 36, 0],
  ])("tap area of %j", async (classes, tall, sideways) => {
    const { element, look } = await sample(classes);
    const area = tapArea(look, element);
    expect([area.tall, area.sideways + 0]).toEqual([tall, sideways]);
  });

  it.each([
    ["ring-2 ring-ring", true],
    ["inset-ring-2 inset-ring-ring", true],
    ["outline-2 outline-ring", true],
    ["ring-0 ring-ring", false],
    ["ring-ring", false],
    ["outline-none outline-2 outline-ring", false],
    ["bg-accent", false],
  ])("ring of %j: %s", async (classes, drawn) => {
    const { element, look } = await sample(classes);
    const colour = ringColour(plainStyles(look, element), look.variables);
    expect(colour).toBe(drawn ? look.variables.get("--ring") : null);
  });
});
