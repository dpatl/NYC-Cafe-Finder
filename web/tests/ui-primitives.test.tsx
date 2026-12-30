// @vitest-environment jsdom
//
// Task 239: the shared primitives in src/components/ui/ follow the component
// rules of DESIGN.md. Classes are not pinned:
// each rendered class is compiled with the app's own globals.css, and the
// tests check the result (a 1px border, a 600 weight, readable text).
// Criterion 6 is the rest of the suite; criterion 7 needs a real browser.
// Task 409: the heading font and weights are those of redesign v2, and the
// readable-text checks run in light and in dark. Shapes are task 410's.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as badgeModule from "@/components/ui/badge";
import * as buttonModule from "@/components/ui/button";
import * as cardModule from "@/components/ui/card";
import * as inputModule from "@/components/ui/input";
import * as nativeSelectModule from "@/components/ui/native-select";
import * as selectModule from "@/components/ui/select";
import * as tableModule from "@/components/ui/table";
import * as tabsModule from "@/components/ui/tabs";
import { contrastRatio } from "./helpers/contrast";
import {
  compileCss,
  declarationsFor,
  fontFamilies,
  isFlatShadowList,
  radiusPx,
  resolveVars,
  rootVariables,
  type Theme,
  THEMES,
} from "./helpers/design-css";
import { readWeb, walkWeb } from "./helpers/repo";

const { Badge } = badgeModule;
const { Button } = buttonModule;
const { Card, CardContent, CardDescription, CardFooter, CardHeader } =
  cardModule;
const { CardTitle } = cardModule;
const { Input } = inputModule;
const { NativeSelect } = nativeSelectModule;
const { Select, SelectContent, SelectGroup, SelectItem } = selectModule;
const { SelectLabel, SelectSeparator, SelectTrigger, SelectValue } =
  selectModule;
const { Table, TableBody, TableCaption, TableCell } = tableModule;
const { TableFooter, TableHead, TableHeader, TableRow } = tableModule;
const { Tabs, TabsContent, TabsList, TabsTrigger } = tabsModule;

const BUTTON_VARIANTS = [
  "default",
  "secondary",
  "destructive",
  "outline",
  "ghost",
  "link",
] as const;
const FILLED_BUTTONS = ["default", "secondary", "destructive"] as const;
const BUTTON_SIZES = ["default", "sm", "lg", "icon"] as const;
const BADGE_VARIANTS = [
  "default",
  "secondary",
  "accent",
  "destructive",
  "warning",
  "success",
  "outline",
] as const;

/** Every primitive once, in every variant, with the select menu open. */
function Everything(): ReactElement {
  return (
    <div>
      {BUTTON_VARIANTS.flatMap((variant) =>
        BUTTON_SIZES.map((size) => (
          <Button key={`${variant} ${size}`} variant={variant} size={size}>
            {variant}
          </Button>
        )),
      )}
      {BADGE_VARIANTS.map((variant) => (
        <Badge key={variant} variant={variant}>
          {variant}
        </Badge>
      ))}
      <Card>
        <CardHeader>
          <CardTitle>Title</CardTitle>
          <CardDescription>Description</CardDescription>
        </CardHeader>
        <CardContent>Content</CardContent>
        <CardFooter>Footer</CardFooter>
      </Card>
      <Input aria-label="Search" />
      <NativeSelect aria-label="Borough">
        <option>All</option>
      </NativeSelect>
      <Table>
        <TableCaption>Caption</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Cell</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">First</TabsContent>
      </Tabs>
      <Select open defaultValue="a">
        <SelectTrigger aria-label="Kind">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Kinds</SelectLabel>
            <SelectItem value="a">A</SelectItem>
            <SelectSeparator />
            <SelectItem value="b">B</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

/** All elements a primitive drew; the open select menu is in a portal. */
const slots = (): Element[] => [
  ...document.body.querySelectorAll("[data-slot]"),
];
const slotName = (element: Element): string =>
  element.getAttribute("data-slot") ?? "";
function slot(name: string): Element {
  const found = document.body.querySelector(`[data-slot="${name}"]`);
  if (found === null) throw new Error(`No data-slot="${name}" was rendered`);
  return found;
}
const tokensOf = (element: Element): string[] => [...element.classList];

/** "hover:bg-accent" is ["hover", "bg-accent"]; colons in [] do not split. */
function splitClass(token: string): [state: string, utility: string] {
  const parts = token.split(/:(?![^[(]*[\])])/);
  const utility = parts.pop() ?? "";
  return [parts.join(":"), utility];
}
const selectorOf = (name: string): string =>
  `.${name.replace(/[^\w-]/g, "\\$&")}`;

/** The tokens in the theme under test: light unless `useTheme` says so. */
let variables = new Map<string, string>();
let themes: Record<Theme, Map<string, string>>;
const useTheme = (theme: Theme): void => {
  variables = themes[theme];
};
const token = (name: string): string => {
  const value = variables.get(name);
  if (value === undefined) throw new Error(`${name} is not a token`);
  return value;
};

/**
 * What an element's classes declare: those without a state, then those of
 * each state asked for ("hover", "data-[state=active]"). `utilities` are the
 * classes that counted, without their state.
 */
async function look(element: Element, ...states: string[]) {
  const split = tokensOf(element).map(splitClass);
  const utilities = ["", ...states].flatMap((state) =>
    split.filter(([own]) => own === state).map(([, utility]) => utility),
  );
  const css = await compileCss(readWeb("src/app/globals.css"), utilities);
  const all = new Map([...rootVariables(css), ...variables]);
  const set = new Map<string, string>();
  const from = new Map<string, string>();
  for (const utility of utilities) {
    for (const [prop, value] of declarationsFor(css, selectorOf(utility))) {
      set.set(prop, value);
      from.set(prop, utility);
    }
  }
  return {
    utilities,
    get: (prop: string): string | undefined => {
      const value = set.get(prop);
      return value === undefined ? undefined : resolveVars(value, all);
    },
    /** The "/90" of the class that set this property, as 0 to 1. */
    alpha: (prop: string): number => {
      const hit = /\/(\d+(?:\.\d+)?)$/.exec(from.get(prop) ?? "");
      return hit === null ? 1 : Number(hit[1]) / 100;
    },
  };
}
type Look = Awaited<ReturnType<typeof look>>;

const SIDES = ["top", "right", "bottom", "left"] as const;

/**
 * Each side's border as "2px #rrggbb". Classes apply in stylesheet order, as
 * in the browser, so `border-t-2` beats `border` wherever it is written.
 */
async function borderSides(element: Element): Promise<Record<string, string>> {
  const names = tokensOf(element).filter((name) => splitClass(name)[0] === "");
  const css = await compileCss(readWeb("src/app/globals.css"), names);
  const all = rootVariables(css);
  const at = (name: string): number => css.indexOf(`${selectorOf(name)} {`);
  const width = new Map<string, string>();
  const colour = new Map<string, string>();
  for (const name of names.sort((a, b) => at(a) - at(b))) {
    for (const [prop, value] of declarationsFor(css, selectorOf(name))) {
      const hit = /^border(?:-(.+))?-(width|color)$/.exec(prop);
      if (hit === null) continue;
      const sides = SIDES.filter((side) => (hit[1] ?? side) === side);
      if (sides.length === 0) throw new Error(`Cannot place ${prop}`);
      // A see-through "/20" stays in the result, so it equals no plain token.
      const faded = /\/[^/]+$/.exec(name)?.[0] ?? "";
      for (const side of sides) {
        if (hit[2] === "width") width.set(side, resolveVars(value, all));
        else colour.set(side, resolveVars(value, all) + faded);
      }
    }
  }
  return Object.fromEntries(
    SIDES.map((side) => [side, `${width.get(side)} ${colour.get(side)}`]),
  );
}

function blend(front: string, back: string, alpha: number): string {
  const channel = (hex: string, at: number): number =>
    Number.parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(channel(front, at) * alpha + channel(back, at) * (1 - alpha))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Contrast of an element's text on its own fill, or on the page if none. */
function textContrast(shown: Look): number {
  const page = token("--background");
  const over = (prop: string, back: string, fallback: string): string => {
    const value = shown.get(prop) ?? fallback;
    return value === "transparent"
      ? back
      : blend(value, back, shown.alpha(prop));
  };
  const fill = over("background-color", page, page);
  return contrastRatio(over("color", fill, token("--foreground")), fill);
}

beforeAll(async () => {
  const css = await compileCss(readWeb("src/app/globals.css"), []);
  themes = {
    light: rootVariables(css, "light"),
    dark: rootVariables(css, "dark"),
  };
});

beforeEach(() => {
  useTheme("light");
  // jsdom has no layout; the open Radix menu calls these.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("criterion 1: the old look's classes are gone", () => {
  const files = walkWeb("src", "components", "ui");

  it("finds the eight primitives", () => {
    expect(files).toEqual(
      expect.arrayContaining(
        [
          "badge",
          "button",
          "card",
          "input",
          "native-select",
          "select",
          "table",
          "tabs",
        ].map((name) => `src/components/ui/${name}.tsx`),
      ),
    );
  });

  it.each(files)("%s has no border-2, shadow-pop or bold", (file) => {
    const source = readWeb(file);
    expect(
      ["border-2", "shadow-pop", "font-bold", "font-extrabold"].filter((name) =>
        source.includes(name),
      ),
    ).toEqual([]);
  });
});

describe("criterion 2: every variant still renders", () => {
  it.each(
    BUTTON_VARIANTS.flatMap((variant) =>
      BUTTON_SIZES.map((size) => [variant, size] as const),
    ),
  )("Button %s, size %s", (variant, size) => {
    render(
      <Button variant={variant} size={size}>
        Café ☕ 東京
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Café ☕ 東京" });
    expect(button.tagName).toBe("BUTTON");
    expect(slotName(button)).toBe("button");
  });

  it.each(BADGE_VARIANTS)("Badge %s", (variant) => {
    render(<Badge variant={variant}>Café ☕ 東京</Badge>);
    const badge = screen.getByText("Café ☕ 東京");
    expect(badge.tagName).toBe("SPAN");
    expect(slotName(badge)).toBe("badge");
  });

  it("no variant given is the default variant and size", () => {
    render(
      <>
        <Button>a</Button>
        <Button variant="default" size="default">
          b
        </Button>
        <Badge>c</Badge>
        <Badge variant="default">d</Badge>
      </>,
    );
    const classes = (text: string): string => screen.getByText(text).className;
    expect(classes("a")).toBe(classes("b"));
    expect(classes("c")).toBe(classes("d"));
  });

  it("no two variants or sizes look the same", () => {
    render(<Everything />);
    for (const [name, count] of [
      ["button", BUTTON_VARIANTS.length * BUTTON_SIZES.length],
      ["badge", BADGE_VARIANTS.length],
    ] as const) {
      const classes = slots()
        .filter((element) => slotName(element) === name)
        .map((element) => element.className);
      expect(classes).toHaveLength(count);
      expect(new Set(classes).size, name).toBe(count);
    }
  });

  it.each(BUTTON_VARIANTS)("Button %s asChild renders its child", (variant) => {
    render(
      <Button asChild variant={variant} className="mt-4">
        <a href="https://example.com/?q=a%26b" className="underline">
          Cafes
        </a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Cafes" });
    expect(link.getAttribute("href")).toBe("https://example.com/?q=a%26b");
    expect(slotName(link)).toBe("button");
    expect(tokensOf(link)).toEqual(
      expect.arrayContaining(["mt-4", "underline"]),
    );
    expect(document.querySelector("button")).toBeNull();
  });

  it("Badge asChild renders its child", () => {
    render(
      <Badge asChild>
        <a href="/conflicts">2</a>
      </Badge>,
    );
    expect(slotName(screen.getByRole("link", { name: "2" }))).toBe("badge");
  });

  it("exports, data-slots and elements are unchanged", () => {
    expect(
      [
        badgeModule,
        buttonModule,
        cardModule,
        inputModule,
        nativeSelectModule,
        selectModule,
        tableModule,
        tabsModule,
      ].map((module) => Object.keys(module).sort().join(" ")),
    ).toEqual([
      "Badge badgeVariants",
      "Button buttonVariants",
      "Card CardContent CardDescription CardFooter CardHeader CardTitle",
      "Input",
      "NativeSelect",
      "Select SelectContent SelectGroup SelectItem SelectLabel SelectSeparator SelectTrigger SelectValue",
      "Table TableBody TableCaption TableCell TableFooter TableHead TableHeader TableRow",
      "Tabs TabsContent TabsList TabsTrigger",
    ]);
    render(<Everything />);
    const drawn = slots().map(
      (element) => `${slotName(element)} ${element.tagName.toLowerCase()}`,
    );
    expect([...new Set(drawn)].sort()).toEqual([
      "badge span",
      "button button",
      "card div",
      "card-content div",
      "card-description div",
      "card-footer div",
      "card-header div",
      "card-title div",
      "input input",
      "native-select select",
      "select-content div",
      "select-item div",
      "select-label div",
      "select-separator div",
      "select-trigger button",
      "table table",
      "table-body tbody",
      "table-caption caption",
      "table-cell td",
      "table-container div",
      "table-footer tfoot",
      "table-head th",
      "table-header thead",
      "table-row tr",
      "tabs div",
      "tabs-content div",
      "tabs-list div",
      "tabs-trigger button",
    ]);
  });

  it("a page's own classes still win over the primitive's", async () => {
    // As the "not set" badge and the outlined cards do today.
    render(
      <>
        <Badge
          variant="outline"
          className="border-dashed border-warning bg-transparent font-normal text-muted-foreground"
        >
          not set
        </Badge>
        <Card className="border-success" />
      </>,
    );
    const badge = await look(slot("badge"));
    expect(badge.get("border-color")).toBe(token("--warning"));
    expect(badge.get("background-color")).toBe("transparent");
    expect(badge.get("color")).toBe(token("--muted-foreground"));
    expect(Number(badge.get("font-weight"))).toBe(400);
    expect((await look(slot("card"))).get("border-color")).toBe(
      token("--success"),
    );
  });
});

describe("criterion 3: the focus ring", () => {
  const CONTROLS = [
    "button",
    "input",
    "native-select",
    "select-trigger",
    "tabs-trigger",
  ];

  async function expectRing(element: Element): Promise<void> {
    const ringed = await look(element, "focus-visible");
    const own = tokensOf(element).filter((name) =>
      /^focus-visible:ring/.test(name),
    );
    expect(own, slotName(element)).not.toEqual([]);
    expect(ringed.get("--tw-ring-color"), element.className).toBe(
      token("--ring"),
    );
    expect(ringed.alpha("--tw-ring-color")).toBe(1);
    // "ring-0" would keep the class and draw nothing.
    const width = ringed.utilities.findLast((name) =>
      /^ring(-\d+)?$/.test(name),
    );
    expect(width, element.className).toBeDefined();
    expect(width).not.toBe("ring-0");
  }

  it("sweep: every control in every variant has one, in the ring token", async () => {
    render(<Everything />);
    const controls = slots().filter((each) =>
      CONTROLS.includes(slotName(each)),
    );
    expect(new Set(controls.map(slotName)).size).toBe(CONTROLS.length);
    const seen = new Map(controls.map((each) => [each.className, each]));
    for (const element of seen.values()) await expectRing(element);
  });

  it("is kept when a page adds its own classes, and on asChild", async () => {
    render(
      <>
        <Button asChild className="w-full shadow-soft">
          <a href="/map">Map</a>
        </Button>
        <Input className="w-full shadow-soft" />
      </>,
    );
    await expectRing(slot("button"));
    await expectRing(slot("input"));
  });

  it.each(FILLED_BUTTONS)(
    "filled Button %s has a gap in a token colour between fill and ring",
    async (variant) => {
      // The ring and the primary fill are the same colour. Tailwind's own
      // offset colour is a literal white, so the class must name a token.
      render(<Button variant={variant}>Go</Button>);
      const ringed = await look(slot("button"), "focus-visible");
      expect(
        Number.parseFloat(ringed.get("--tw-ring-offset-width") ?? "0"),
      ).toBeGreaterThan(0);
      expect([token("--background"), token("--card")]).toContain(
        ringed.get("--tw-ring-offset-color"),
      );
    },
  );
});

describe("criterion 4: disabled controls look disabled", () => {
  async function expectDisabledStyle(element: Element): Promise<void> {
    const [enabled, disabled] = [
      await look(element),
      await look(element, "disabled"),
    ];
    const visible = ["opacity", "background-color", "color", "border-color"];
    const changed = visible.filter(
      (prop) => disabled.get(prop) !== enabled.get(prop),
    );
    expect(changed, element.className).not.toEqual([]);
    const opacity = disabled.get("opacity") ?? "1";
    const shown =
      Number.parseFloat(opacity) / (opacity.endsWith("%") ? 100 : 1);
    expect(shown).toBeGreaterThan(0);
  }

  it.each(BUTTON_VARIANTS)("Button %s", async (variant) => {
    const onClick = vi.fn();
    render(
      <Button variant={variant} disabled onClick={onClick}>
        Next
      </Button>,
    );
    const button = screen.getByRole<HTMLButtonElement>("button");
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    await expectDisabledStyle(button);
  });

  it("Input, NativeSelect, the Select trigger and the Tabs trigger", async () => {
    render(
      <>
        <Input disabled />
        <NativeSelect disabled />
        <Select disabled>
          <SelectTrigger />
        </Select>
        <Tabs>
          <TabsList>
            <TabsTrigger value="one" disabled />
          </TabsList>
        </Tabs>
      </>,
    );
    for (const name of [
      "input",
      "native-select",
      "select-trigger",
      "tabs-trigger",
    ]) {
      expect(slot(name).hasAttribute("disabled"), name).toBe(true);
      await expectDisabledStyle(slot(name));
    }
  });
});

// Task 409 replaced the serif and its one weight.
describe("criterion 5: CardTitle is a heading in the app's font", () => {
  it.each([undefined, "text-xl", "leading-snug break-words"])(
    "uses font-heading in a loaded weight over 400 (page class: %s)",
    async (className) => {
      render(<CardTitle className={className}>Café</CardTitle>);
      const title = slot("card-title");
      expect(tokensOf(title)).toContain("font-heading");
      const shown = await look(title);
      const families = fontFamilies(shown.get("font-family") ?? "");
      expect(families[0]).toBe("-apple-system");
      expect(families).toContain("Inter");
      expect(["500", "600", "700"]).toContain(shown.get("font-weight"));
    },
  );
});

describe("DESIGN.md's component rules", () => {
  /** Runs a check on each class of each primitive, whatever its state. */
  async function sweep(
    check: (value: string) => boolean,
    props: RegExp,
  ): Promise<string[]> {
    render(<Everything />);
    const pairs = slots().flatMap((element) =>
      tokensOf(element).map((name) => [slotName(element), name] as const),
    );
    expect(pairs.length).toBeGreaterThan(100);
    const utilities = pairs.map(([, name]) => splitClass(name)[1]);
    const css = await compileCss(readWeb("src/app/globals.css"), utilities);
    const all = rootVariables(css);
    const wrong = pairs.filter(([name, own]) => {
      const set = declarationsFor(css, selectorOf(splitClass(own)[1]));
      return [...set.keys()].some(
        (prop) =>
          props.test(prop) &&
          // The board draws a 2px ink rule above a card.
          !(name === "card" && prop === "border-top-width") &&
          !check(resolveVars(set.get(prop) ?? "", all)),
      );
    });
    return [...new Set(wrong.map((pair) => pair.join(": ")))];
  }

  it("sweep: every class exists in the app's Tailwind theme", async () => {
    render(<Everything />);
    const names = [...new Set(slots().flatMap(tokensOf))];
    const css = await compileCss(readWeb("src/app/globals.css"), names);
    const unknown = names.filter((name) => !css.includes(selectorOf(name)));
    expect(unknown).toEqual([]);
  });

  it("sweep: no border is thicker than 1px", async () => {
    const thick = await sweep(
      (value) => radiusPx(value) <= 1,
      /^border(-\w+)*-width$/,
    );
    expect(thick).toEqual([]);
  });

  it("sweep: no corner is rounder than 2px", async () => {
    const round = await sweep(
      (value) => radiusPx(value) <= 2,
      /^border(-\w+)*-radius$/,
    );
    expect(round).toEqual([]);
  });

  it("sweep: no shadow is drawn", async () => {
    const raised = await sweep(
      (value) => isFlatShadowList(value),
      /^--tw-shadow$/,
    );
    expect(raised).toEqual([]);
  });

  it("sweep: only loaded weights: Inter 400, 500, 600 or 700", async () => {
    render(<Everything />);
    const wrong: string[] = [];
    for (const element of slots()) {
      const shown = await look(element);
      const weight = shown.get("font-weight");
      const allowed = [undefined, "400", "500", "600", "700"];
      if (!allowed.includes(weight)) {
        wrong.push(`${slotName(element)}: ${weight}`);
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
  });

  it.each(["button", "badge", "tabs-trigger", "table-head"])(
    "%s text is 600",
    async (name) => {
      render(<Everything />);
      expect((await look(slot(name))).get("font-weight")).toBe("600");
    },
  );

  it("Card is square with a border-border edge", async () => {
    render(<Card />);
    const shown = await look(slot("card"));
    expect(shown.get("border-width")).toBe("1px");
    expect(shown.get("border-color")).toBe(token("--border"));
    expect(radiusPx(shown.get("border-radius") ?? "0")).toBe(0);
  });

  it("a plain Card has a 2px ink top and 1px border-border elsewhere", async () => {
    render(<Card />);
    const edge = `1px ${token("--border")}`;
    expect(await borderSides(slot("card"))).toEqual({
      top: `2px ${token("--foreground")}`,
      right: edge,
      bottom: edge,
      left: edge,
    });
  });

  it.each(["success", "warning"])(
    "a Card with border-%s is that colour on all four sides, top still 2px",
    async (status) => {
      render(<Card className={`border-${status}`} />);
      const colour = token(`--${status}`);
      expect(await borderSides(slot("card"))).toEqual({
        top: `2px ${colour}`,
        right: `1px ${colour}`,
        bottom: `1px ${colour}`,
        left: `1px ${colour}`,
      });
    },
  );

  it("table rows are parted by a full-strength border-border rule", async () => {
    // At 20% the new, lighter --border would all but vanish.
    render(<Everything />);
    const shown = await look(slot("table-row"));
    expect(shown.get("border-bottom-width")).toBe("1px");
    const colour = shown.get("border-color") ?? token("--border");
    expect(colour).toBe(token("--border"));
    expect(shown.alpha("border-color")).toBe(1);
  });

  it.each([
    ["outline Button", <Button key="a" variant="outline" />],
    ["outline Badge", <Badge key="b" variant="outline" />],
    ["Input", <Input key="c" />],
    ["NativeSelect", <NativeSelect key="d" />],
    [
      "Select trigger",
      <Select key="e">
        <SelectTrigger />
      </Select>,
    ],
  ])("%s is outlined in 1px of --input", async (_name, element) => {
    render(element);
    const shown = await look(slots()[0]!);
    expect(shown.get("border-width")).toBe("1px");
    expect(shown.get("border-color")).toBe(token("--input"));
    expect(shown.alpha("border-color")).toBe(1);
  });

  it("an invalid Input is still marked with the destructive token", async () => {
    render(<Input aria-invalid />);
    const shown = await look(slot("input"), "aria-invalid");
    expect(shown.get("border-color")).toBe(token("--destructive"));
  });

  it.each(
    THEMES.flatMap((theme) =>
      BUTTON_VARIANTS.map((variant) => [theme, variant] as const),
    ),
  )(
    "%s: Button %s text is readable, also under the pointer",
    async (theme, variant) => {
      useTheme(theme);
      render(<Button variant={variant}>Go</Button>);
      const button = slot("button");
      expect(textContrast(await look(button))).toBeGreaterThanOrEqual(4.5);
      expect(textContrast(await look(button, "hover"))).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(tokensOf(button).some((name) => name.startsWith("hover:"))).toBe(
        true,
      );
    },
  );

  it.each(
    THEMES.flatMap((theme) =>
      BADGE_VARIANTS.map((variant) => [theme, variant] as const),
    ),
  )("%s: Badge %s text is readable", async (theme, variant) => {
    useTheme(theme);
    render(<Badge variant={variant}>yes</Badge>);
    expect(textContrast(await look(slot("badge")))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEMES)(
    "%s: the active tab is primary and readable, and unlike the others",
    async (theme) => {
      useTheme(theme);
      render(<Everything />);
      const tab = screen.getByText("One");
      expect(tab.getAttribute("data-state")).toBe("active");
      const active = await look(tab, "data-[state=active]");
      expect(active.get("background-color")).toBe(token("--primary"));
      expect(textContrast(active)).toBeGreaterThanOrEqual(4.5);
      expect((await look(tab)).get("background-color")).not.toBe(
        token("--primary"),
      );
    },
  );
});

// The reader above decides what passes, so it is tested on awkward input.
describe("the class reader used by these tests", () => {
  it.each([
    ["border", "", "border"],
    ["hover:bg-primary/90", "hover", "bg-primary/90"],
    ["[&_tr:last-child]:border-0", "[&_tr:last-child]", "border-0"],
    ["data-[state=active]:bg-primary", "data-[state=active]", "bg-primary"],
    ["dark:hover:ring-2", "dark:hover", "ring-2"],
    ["max-h-(--radix-a)", "", "max-h-(--radix-a)"],
    ["border-[length:3px]", "", "border-[length:3px]"],
    ["", "", ""],
  ])("splits %j", (name, state, utility) => {
    expect(splitClass(name)).toEqual([state, utility]);
  });

  it("blends a see-through fill with what is behind it", () => {
    expect(blend("#000000", "#ffffff", 1)).toBe("#000000");
    expect(blend("#000000", "#ffffff", 0)).toBe("#ffffff");
    expect(blend("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});
