// @vitest-environment jsdom
//
// Task 413: the cafe row of redesign v2 (src/components/ui/cafe-row.tsx).
// Criteria 4, 5, 6 and 7, and the sweep over real cafe names. Classes are not
// pinned: they are compiled with the app's theme and read. jsdom lays nothing
// out, so the row's real width at 390px is a real-browser check; here are the
// rules without which it cannot hold.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { contrastRatio } from "./helpers/contrast";
import { resolveVars, rootVariables, THEMES } from "./helpers/design-css";
import {
  breaksLongWords,
  type Look,
  lookOf,
  oneLineBox,
  plainStyles,
} from "./helpers/item-look";
import { readWeb } from "./helpers/repo";
import { everythingIn, textRuns, unknownClasses } from "./helpers/search-items";
import { faintTexts, textPairs } from "./helpers/text-contrast";
import {
  type CafeRowProps,
  coverProblems,
  emptyElements,
  type Fact,
  isBox,
  keepsSize,
  loadPart,
  REAL_NAMES,
  rowRings,
  stiffBoxes,
  stylePx,
} from "./helpers/ui-parts";

let CafeRow: ComponentType<CafeRowProps>;
beforeAll(async () => {
  CafeRow = await loadPart("cafe-row.tsx", "CafeRow");
});
afterEach(cleanup);

const PHOTO = "/sample%20photo.svg?a=1&b=2";
const FULL: CafeRowProps = {
  name: "Marigold Room",
  href: "/cafes/12?q=laptop%20work",
  area: "Fort Greene",
  summary: "Sunny back room that is easy to settle into.",
  facts: ["quiet", "wifi", "outlets"],
  score: 9,
  thumbnail: PHOTO,
};
const BARE: CafeRowProps = { name: "Tandem Press", href: "/cafes/7" };
const LONG_NAME = "Koffie".repeat(14).slice(0, 80);
const LONG_SUMMARY =
  "Handy for a short session, busy at the counter, with a long table. ".repeat(
    6,
  );

function show(props: CafeRowProps) {
  const { container } = render(<CafeRow {...props} />);
  expect(container.children).toHaveLength(1);
  const row = container.firstElementChild as HTMLElement;
  expect(row.getAttribute("data-slot")).toBe("cafe-row");
  return { row, link: within(row).getByRole("link") };
}
const squeeze = (text: string | null): string =>
  (text ?? "").replace(/\s+/g, " ").trim();
const times = (text: string, part: string): number =>
  text.split(part).length - 1;
/** The element a text is directly in. */
function holder(row: Element, text: string): Element {
  const found = textRuns(row).filter((run) => run.text === squeeze(text));
  expect(found, `"${text}" once`).toHaveLength(1);
  return found[0]!.element;
}
const pictures = (row: HTMLElement): (string | null)[] =>
  within(row)
    .queryAllByRole("img")
    .map((each) => each.getAttribute("aria-label"))
    .filter((name) => name !== null);

describe("criterion 4: only the parts there are", () => {
  const NOTHING = /unknown|no info|not set|null|undefined|NaN|\/10|score/i;

  it("a name and an address: the name in a link, and nothing else", () => {
    const { row, link } = show(BARE);
    expect(link.getAttribute("href")).toBe("/cafes/7");
    expect(squeeze(link.textContent)).toBe("Tandem Press");
    expect(squeeze(row.textContent)).toBe("Tandem Press");
    expect(row.querySelector("img, svg, ul, ol")).toBeNull();
    expect(emptyElements(row)).toEqual([]);
    expect(everythingIn(row)).not.toMatch(NOTHING);
  });

  it.each([
    [
      "null",
      { area: null, summary: null, facts: [], score: null, thumbnail: null },
    ],
    ["undefined", { area: undefined, facts: undefined, score: undefined }],
    ["empty text", { area: "", summary: "", facts: [], thumbnail: "" }],
    ["white space", { area: "  ", summary: "\n\t\u00a0", facts: [] }],
    ["facts it does not know", { facts: ["seating", "WIFI"] as string[] }],
    ["a score of 0", { score: 0 }],
    ["a score of 7.5", { score: 7.5 }],
    ["a score of NaN", { score: Number.NaN }],
  ])("missing parts given as %s look the same as left out", (_name, parts) => {
    const bare = show(BARE).row.outerHTML;
    cleanup();
    const { row } = show({ ...BARE, ...(parts as Partial<CafeRowProps>) });
    expect(row.outerHTML).toBe(bare);
  });

  it("with everything: each part once, and exactly one link", () => {
    const { row, link } = show(FULL);
    expect(row.matches("a") ? 1 : row.querySelectorAll("a").length).toBe(1);
    expect(row.querySelector("button, [tabindex]")).toBeNull();
    expect(link.getAttribute("href")).toBe(FULL.href);
    const text = row.textContent ?? "";
    for (const part of [FULL.name, FULL.area!, FULL.summary!, "9/10"]) {
      expect(times(text, part), part).toBe(1);
    }
    expect(pictures(row)).toEqual([
      "Wi-Fi",
      "Outlets",
      "Quiet",
      "Score 9 out of 10",
    ]);
    const images = [...row.querySelectorAll("img")];
    expect(images.map((each) => each.getAttribute("src"))).toEqual([PHOTO]);
    expect(images[0]!.hasAttribute("alt")).toBe(true);
    expect(emptyElements(row)).toEqual([]);
  });

  it.each(["area", "summary", "facts", "score", "thumbnail"] as const)(
    "without %s the other parts stay, with no empty box",
    (part) => {
      const { row } = show({ ...FULL, [part]: undefined });
      expect(emptyElements(row)).toEqual([]);
      expect(everythingIn(row)).not.toMatch(
        /unknown|no info|null|undefined|NaN/,
      );
      const text = row.textContent ?? "";
      expect({
        area: text.includes(FULL.area!),
        summary: text.includes(FULL.summary!),
        facts: pictures(row).includes("Wi-Fi"),
        score: text.includes("9/10"),
        thumbnail: row.querySelector("img") !== null,
      }).toEqual({
        area: true,
        summary: true,
        facts: true,
        score: true,
        thumbnail: true,
        [part]: false,
      });
    },
  );

  it("parts side by side are apart as text too", () => {
    const { row } = show(FULL);
    expect(squeeze(row.textContent)).toMatch(
      /Marigold Room\W* \W*Fort Greene\W* \W*Sunny back .* into\. .*9\/10/,
    );
  });

  it("criterion 8: a count, quote or source passed anyway is not shown", () => {
    const extra = {
      mentionCount: 4711,
      mentions: 4711,
      quote: "zebra words",
      source: "https://example.com/zebra",
    };
    const { row } = show({ ...FULL, ...extra });
    expect(everythingIn(row)).not.toMatch(/4711|zebra/i);
  });
});

describe("the row's look", () => {
  it("is a 20px card without a shadow, at least 84px high", async () => {
    for (const props of [BARE, FULL]) {
      const { row, link } = show(props);
      const look = await lookOf(row);
      const styles = plainStyles(look, row);
      expect(stylePx(look, row, "border-radius")).toBe(20);
      expect(styles.get("background-color")).toBe("var(--card)");
      expect(styles.has("--tw-shadow")).toBe(false);
      // On the link when it holds the row, so that all 84px take the click.
      const tall = [link, row].filter(
        (each) =>
          isBox(look, each) && (stylePx(look, each, "min-height") ?? 0) >= 84,
      );
      expect(tall).not.toEqual([]);
      if (!tall.includes(link) && link.contains(holder(row, props.name))) {
        const inLink = squeeze(link.textContent) === squeeze(row.textContent);
        if (inLink) expect(styles.get("display")).toMatch(/flex|grid/);
      }
      cleanup();
    }
  });

  it("the name is 16px at weight 600, in the case it came in", async () => {
    const { row } = show({ ...BARE, name: "BLANK street Café" });
    const look = await lookOf(row);
    const name = holder(row, "BLANK street Café");
    const inherited = (prop: string): string | undefined => {
      for (let each: Element | null = name; each; each = each.parentElement) {
        const value = plainStyles(look, each).get(prop);
        if (value !== undefined) return resolveVars(value, look.variables);
        if (each === row) break;
      }
      return undefined;
    };
    expect(inherited("font-weight")).toBe("600");
    expect(inherited("font-size")).toBe("1rem");
    expect(inherited("text-transform") ?? "none").toBe("none");
  });

  it("the thumbnail is 64px with 16px corners, cropped and never squashed", async () => {
    const { row } = show({ ...FULL, name: LONG_NAME });
    const look = await lookOf(row);
    const image = row.querySelector("img")!;
    expect(stylePx(look, image, "width")).toBe(64);
    expect(stylePx(look, image, "height")).toBe(64);
    expect(stylePx(look, image, "border-radius")).toBe(16);
    expect(plainStyles(look, image).get("object-fit")).toBe("cover");
    expect(keepsSize(look, image)).toBe(true);
    expect(keepsSize(look, row.querySelector('[data-slot="score"]')!)).toBe(
      true,
    );
  });

  it("sweep: every class exists in the app's theme", async () => {
    const { row } = show({ ...FULL, selected: true });
    expect(await unknownClasses(row.parentElement!)).toEqual([]);
  });
});

describe("criterion 5: long texts do not widen the row", () => {
  async function long() {
    const { row } = show({
      ...FULL,
      name: LONG_NAME,
      summary: LONG_SUMMARY,
    });
    return { row, look: await lookOf(row) };
  }

  it("an 80-character name without spaces is broken, and never cut", async () => {
    expect(LONG_NAME).toHaveLength(80);
    const { row, look } = await long();
    const name = holder(row, LONG_NAME);
    expect(breaksLongWords(look, name)).toBe(true);
    expect(stiffBoxes(look, name)).toEqual([]);
    for (let each = name; each !== row; each = each.parentElement!) {
      const styles = plainStyles(look, each);
      expect(styles.get("white-space") ?? "normal").not.toMatch(/nowrap|^pre$/);
      expect(styles.has("text-overflow")).toBe(false);
      expect(styles.has("-webkit-line-clamp")).toBe(false);
    }
  });

  it("the summary is cut to one line with an ellipsis", async () => {
    const { row, look } = await long();
    const box = oneLineBox(look, holder(row, LONG_SUMMARY));
    expect(box).not.toBeNull();
    // An inline box is never cut.
    expect(isBox(look, box!)).toBe(true);
    expect(stiffBoxes(look, box!)).toEqual([]);
    // The cut is the summary's own, not the name's.
    expect(box!.textContent).not.toContain(LONG_NAME);
  });

  it("a long area without spaces cannot widen it either", async () => {
    const area = "Bedford-Stuyvesant".repeat(5);
    const { row } = show({ ...FULL, area });
    const look = await lookOf(row);
    const line = holder(row, area);
    expect(breaksLongWords(look, line) || oneLineBox(look, line) !== null).toBe(
      true,
    );
    expect(stiffBoxes(look, line)).toEqual([]);
  });
});

describe("criterion 6: one link covers the row", () => {
  const CASES = [
    ["a name only", BARE],
    ["everything", FULL],
  ] as const;

  it.each(CASES)("%s: the whole row takes the click", async (_name, props) => {
    const { row, link } = show(props);
    expect(coverProblems(await lookOf(row), link)).toEqual([]);
  });

  it.each(CASES)(
    "%s: the link's name includes the cafe's, as words of its own",
    (_name, props) => {
      const { row } = show(props);
      expect(
        within(row).getByRole("link", {
          name: new RegExp(`(?:^|\\s)${props.name}(?:$|\\W)`),
        }),
      ).toBeTruthy();
    },
  );

  it.each(CASES)(
    "%s: keyboard focus draws a ring around the whole row, and only then",
    async (_name, props) => {
      const { row, link } = show(props);
      link.focus();
      expect(document.activeElement).toBe(link);
      const look = await lookOf(row);
      expect(rowRings(look, link, false)).toEqual([]);
      const rings = rowRings(look, link, true);
      expect(rings.map(({ colour }) => colour)).toEqual([
        look.variables.get("--ring"),
      ]);
      expect(rings[0]!.radius).toBe(20);
    },
  );

  it("selected is aria-current on the link; otherwise it is not there", () => {
    const current = (props: CafeRowProps): string | null => {
      const { row, link } = show(props);
      const value = link.getAttribute("aria-current");
      expect(
        row.querySelectorAll("[aria-selected], [aria-pressed]"),
      ).toHaveLength(0);
      cleanup();
      return value;
    };
    expect(current({ ...FULL, selected: true })).toBe("true");
    expect(current({ ...BARE, selected: true })).toBe("true");
    expect(current({ ...FULL, selected: false })).toBeNull();
    expect(current(FULL)).toBeNull();
  });

  it("selected is drawn with a ring that shows in both themes", async () => {
    const { row, link } = show({ ...FULL, selected: true });
    const look = await lookOf(row);
    expect(rowRings(look, link, false)).toHaveLength(1);
    expect(rowRings(look, link, false)[0]!.radius).toBe(20);
    for (const theme of THEMES) {
      const variables = rootVariables(readWeb("src/app/globals.css"), theme);
      const themed: Look = { ...look, variables };
      const { colour } = rowRings(themed, link, false)[0]!;
      for (const ground of ["--card", "--background"]) {
        expect(
          contrastRatio(colour, variables.get(ground)!),
          `${theme} ${ground}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("keyboard focus still shows on a selected row", async () => {
    // The same ring twice would leave no sign of the focus.
    const { row, link } = show({ ...FULL, selected: true });
    const look = await lookOf(row);
    const drawn = (focused: boolean): string[] =>
      rowRings(look, link, focused).map((ring) => ring.drawn);
    expect(drawn(true)).not.toEqual([]);
    expect(drawn(true)).not.toEqual(drawn(false));
  });
});

describe("criterion 7: the row's texts are readable", () => {
  it.each(
    THEMES.flatMap((theme) =>
      [false, true].flatMap((selected) =>
        [false, true].map((hovered) => [theme, selected, hovered] as const),
      ),
    ),
  )("%s, selected: %s, pointer over it: %s", async (theme, selected, hover) => {
    const { row } = show({ ...FULL, selected });
    const pairs = textPairs(await lookOf(row), theme, hover);
    expect(pairs.map(({ text }) => text)).toEqual(
      expect.arrayContaining([FULL.name, FULL.area, FULL.summary]),
    );
    expect(faintTexts(pairs)).toEqual([]);
  });
});

describe("sweep: real cafe names", () => {
  it("each is shown as given, once, in the row's one link", () => {
    expect(REAL_NAMES.length).toBeGreaterThan(50);
    const wrong: string[] = [];
    for (const [at, name] of REAL_NAMES.entries()) {
      const facts = (["wifi", "outlets", "quiet"] as Fact[]).slice(at % 4);
      const { row, link } = show({ ...BARE, name, facts });
      // Not squeezed, no capitals changed, "&" not escaped twice.
      if (times(row.textContent ?? "", name) !== 1) wrong.push(name);
      const named = screen.queryAllByRole("link", {
        name: (label) => squeeze(label).includes(squeeze(name)),
      });
      if (named.length !== 1 || named[0] !== link) wrong.push(`link: ${name}`);
      if (emptyElements(row).length > 0) wrong.push(`empty: ${name}`);
      cleanup();
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    "<b>Bold</b> & <script>x</script>",
    "Cafe\u0301 Noe\u0308l",
    "Zero\u200bWidth\u200dCafe",
    "☕️🥐 Café 👩‍🍳",
    "مقهى القاهرة",
    "unknown",
    "0",
  ])("%j is shown as given", (name) => {
    const { row, link } = show({ ...BARE, name });
    expect(link.textContent).toContain(name);
    expect(row.querySelector("b > b, script")).toBeNull();
  });
});
