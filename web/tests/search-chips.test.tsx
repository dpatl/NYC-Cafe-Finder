// @vitest-environment jsdom
//
// Task 282: the removable chips and the notes above the search results,
// acceptance criteria 1, 2, 9 and 10. Props: see helpers/search-items.ts.
//
// Left open, because the spec does not decide it: how a note names several
// left-out words or negations (one note, naming them all, in order), and
// whether near me and open now share a sentence when both are asked for.
//
// Real data (read-only selects of tasks 280 and 282, 2026-12-28): cafe names
// and location hints typed as searches (helpers/searches.ts). Writes: none.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  homeHref,
  parseSearch,
  readHomeParams,
  withoutChip,
} from "@/lib/search/parse";
import { deepFreeze } from "./helpers/rows";
import {
  loadComponent,
  minHeightOf,
  stylesOf,
  unknownClasses,
  wraps,
  type ChipsProps,
  type NotesProps,
} from "./helpers/search-items";
import {
  CAFE_NAMES,
  COLLIDING_NAMES,
  LOCATION_HINTS,
} from "./helpers/searches";

const EXAMPLE = "quiet cafe with outlets in Williamsburg";

let SearchChips: ComponentType<ChipsProps>;
let SearchNotes: ComponentType<NotesProps>;

beforeAll(async () => {
  SearchChips = await loadComponent("search-chips.tsx", "SearchChips");
  SearchNotes = await loadComponent("search-notes.tsx", "SearchNotes");
});

beforeEach(() => {
  // React reports duplicate keys and wrong nesting here.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderChips(q: string, textUsed = true): HTMLElement {
  const { chips } = deepFreeze(parseSearch(q));
  return render(<SearchChips q={q} chips={chips} textUsed={textUsed} />)
    .container;
}

function renderNotes(q: string, textUsed: boolean): HTMLElement {
  const parsed = deepFreeze(parseSearch(q));
  return render(<SearchNotes parsed={parsed} textUsed={textUsed} />).container;
}

const hrefOf = (link: HTMLElement) => link.getAttribute("href") ?? "";

/** The chips of the page a chip's link goes to. */
function labelsBehind(href: string): string[] {
  const url = new URL(href, "http://localhost");
  expect(url.pathname).toBe("/");
  const params = readHomeParams(Object.fromEntries(url.searchParams));
  expect(params.page).toBe(1);
  return parseSearch(params.q).chips.map(({ label }) => label);
}

describe("criterion 1: each chip is a link to the search without it", () => {
  const labels = ["Quiet", "Outlets", "Williamsburg"];

  it("the example search has three chips in a list named Your filters", () => {
    renderChips(EXAMPLE);
    const list = screen.getByRole("list", { name: "Your filters" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    const links = within(list).getAllByRole("link");
    expect(links).toHaveLength(3);
    labels.forEach((label, at) => {
      expect(
        within(list).getByRole("link", { name: `Remove ${label}` }),
        "in the order typed",
      ).toBe(links[at]);
    });
  });

  it("following each link leaves exactly the other two chips", () => {
    renderChips(EXAMPLE);
    for (const label of labels) {
      const link = screen.getByRole("link", { name: `Remove ${label}` });
      expect(labelsBehind(hrefOf(link))).toEqual(
        labels.filter((other) => other !== label),
      );
    }
  });

  it("a chip shows its label and an X icon hidden from screen readers", () => {
    renderChips(EXAMPLE);
    for (const label of labels) {
      const link = screen.getByRole("link", { name: `Remove ${label}` });
      expect(link.textContent).toContain(label);
      const icon = link.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("the last chip links to the plain home page", () => {
    renderChips("quiet");
    const link = screen.getByRole("link", { name: "Remove Quiet" });
    expect(hrefOf(link)).toBe("/");
  });

  it.each([
    [
      "characters that mean something in a URL",
      "fish & chips? 100% #1 + quiet",
    ],
    ["a word typed twice", "quiet QUIET outlets quiet"],
    [
      "accents, emoji and a zero-width space",
      "Café ☕ qui\u0301et outlets\u200b LIC",
    ],
    ["over 200 characters", `quiet outlets ${"devocion ".repeat(40)}`],
    ["markup", '<script>alert("quiet")</script> outlets'],
  ])("%s", (_what, q) => {
    renderChips(q);
    for (const chip of parseSearch(q).chips) {
      const link = screen.getByRole("link", { name: `Remove ${chip.label}` });
      expect(hrefOf(link)).toBe(homeHref({ q: withoutChip(q, chip), page: 1 }));
      expect(labelsBehind(hrefOf(link))).not.toContain(chip.label);
    }
  });

  it("sweep: real cafe names and location hints typed as a search", () => {
    const searches = [
      ...COLLIDING_NAMES.map(({ search }) => search),
      ...CAFE_NAMES,
      ...LOCATION_HINTS,
    ].flatMap((search) => [search, `quiet ${search} near me`]);
    for (const q of searches) {
      const { chips } = parseSearch(q);
      renderChips(q);
      const links = screen.queryAllByRole("link");
      expect(links.map(hrefOf), q).toEqual(
        chips.map((chip) => homeHref({ q: withoutChip(q, chip), page: 1 })),
      );
      chips.forEach(({ label }, at) => {
        expect(
          screen.getAllByRole("link", { name: `Remove ${label}` }),
          q,
        ).toContain(links[at]);
      });
      cleanup();
    }
  });
});

describe("the text chip is shown only when the name words were used", () => {
  it("used: it is there, last, and can be removed", () => {
    renderChips("quiet devocion", true);
    const link = screen.getByRole("link", { name: "Remove Name: devocion" });
    expect(labelsBehind(hrefOf(link))).toEqual(["Quiet"]);
    expect(screen.getAllByRole("link").at(-1)).toBe(link);
  });

  it("not used: only the other chips are there", () => {
    renderChips("cozy quiet", false);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    screen.getByRole("link", { name: "Remove Quiet" });
    expect(document.body.textContent).not.toContain("cozy");
  });
});

describe("criterion 2: no chips, near me and open now", () => {
  it.each([
    ["an empty search", "", true],
    ["only spaces", "   ", true],
    ["only filler words", "best cafe in nyc", true],
    ["no Latin letter or digit", "茶水站 ☕", true],
    ["only a negated wish", "no laptops", true],
    ["only name words that were left out", "cozy vintage", false],
  ])("%s renders nothing", (_what, q, textUsed) => {
    expect(renderChips(q, textUsed).innerHTML).toBe("");
  });

  it("Near me and Open now can be removed, and look dashed and muted", () => {
    renderChips("quiet near me open now");
    for (const [label, others] of [
      ["Near me", ["Quiet", "Open now"]],
      ["Open now", ["Quiet", "Near me"]],
    ] as const) {
      const link = screen.getByRole("link", { name: `Remove ${label}` });
      expect(labelsBehind(hrefOf(link))).toEqual(others);
      const item = link.closest("li")!;
      const parts = [item, ...item.querySelectorAll("*")];
      const dashed = parts.filter((part) =>
        part.classList.contains("border-dashed"),
      );
      expect(dashed, label).toHaveLength(1);
      // A dashed style draws nothing without a width.
      expect([...dashed[0]!.classList]).toContain("border");
      expect(
        parts.some(
          (part) =>
            part.classList.contains("text-muted-foreground") ||
            part.classList.contains("bg-muted"),
        ),
        label,
      ).toBe(true);
    }
  });

  it("no other kind of chip is dashed", () => {
    renderChips("quiet outlets wifi laptop seating in Astoria devocion");
    expect(screen.getAllByRole("link")).toHaveLength(7);
    expect(document.querySelectorAll(".border-dashed")).toHaveLength(0);
  });
});

describe("criterion 9: each note exactly when its condition holds", () => {
  const COZY =
    "No cafe here has “cozy” in its name or address, so we left it out.";
  const NEAR = "“Near me” does not change the results yet.";
  const OPEN = "“Open now” does not change the results yet.";
  const BOTH = "“Near me” and “Open now” do not change the results yet.";
  const NEGATED = "We cannot leave things out yet, so we ignored “no laptops”.";

  /** The text that is left when each sentence is taken out once. */
  function leftOver(root: HTMLElement, sentences: string[]): string {
    let text = (root.textContent ?? "").replace(/\s+/g, " ");
    for (const sentence of sentences) {
      expect(text).toContain(sentence);
      text = text.replace(sentence, " ");
    }
    return text.trim();
  }

  it.each([
    ["cozy", false, COZY],
    ["near me", false, NEAR],
    ["open now", false, OPEN],
    ["no laptops", false, NEGATED],
  ])("%s, by itself", (q, textUsed, sentence) => {
    expect(leftOver(renderNotes(q, textUsed), [sentence])).toBe("");
  });

  it("sweep: all 32 combinations of the conditions and textUsed", () => {
    for (let bits = 0; bits < 32; bits += 1) {
      const has = (bit: number) => (bits & (1 << bit)) !== 0;
      const [cozy, near, open, negated, textUsed] = [0, 1, 2, 3, 4].map(has);
      const q = [
        "quiet Astoria",
        cozy && "cozy",
        near && "near me",
        open && "open now",
        negated && "no laptops",
      ]
        .filter(Boolean)
        .join(" ");
      const root = renderNotes(q, textUsed!);
      const shared = root.textContent?.includes(BOTH);
      const expected = [
        ...(cozy && !textUsed ? [COZY] : []),
        ...(near && open && shared
          ? [BOTH]
          : [...(near ? [NEAR] : []), ...(open ? [OPEN] : [])]),
        ...(negated ? [NEGATED] : []),
      ];
      expect(leftOver(root, expected), `${q}, textUsed ${textUsed}`).toBe("");
      if (expected.length === 0) expect(root.innerHTML).toBe("");
      cleanup();
    }
  });

  it.each(["", "   ", EXAMPLE, "best cafe in nyc", "茶水站"])(
    "nothing is rendered for %j, whatever textUsed says",
    (q) => {
      expect(renderNotes(q, false).innerHTML).toBe("");
      cleanup();
      expect(renderNotes(q, true).innerHTML).toBe("");
    },
  );

  it("several left-out words, one typed twice, make one note naming them", () => {
    const text = renderNotes("cozy vintage cozy", false).textContent ?? "";
    expect(text.match(/No cafe here has/g)).toHaveLength(1);
    expect(text).toMatch(/cozy.*vintage.*in its name or address/);
  });

  it("several negations, one typed twice, make one note naming them", () => {
    const text =
      renderNotes("no wifi without laptops no wifi", false).textContent ?? "";
    expect(text.match(/We cannot leave things out yet/g)).toHaveLength(1);
    expect(text).toMatch(/ignored.*no wifi.*without laptops/);
  });

  it("a 200-letter word breaks, so a phone does not scroll sideways", async () => {
    const word = "z".repeat(200);
    const root = renderNotes(word, false);
    expect(root.textContent).toContain(word);
    let element = [...root.querySelectorAll("*")].findLast((each) =>
      each.textContent?.includes(word),
    );
    let breaks = false;
    while (element && element !== root) {
      const styles = await stylesOf(element);
      breaks ||=
        /^(?:break-word|anywhere)$/.test(styles.get("overflow-wrap") ?? "") ||
        styles.get("word-break") === "break-all";
      element = element.parentElement ?? undefined;
    }
    expect(breaks).toBe(true);
  });
});

describe("criterion 10: chips can be tapped and focused", () => {
  const ALL = "quiet outlets near me open now in Astoria devocion";

  it("every chip link is at least 44px high and has the focus ring", async () => {
    renderChips(ALL);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(6);
    for (const link of links) {
      expect(await minHeightOf(link)).toBeGreaterThanOrEqual(44);
      expect([...link.classList]).toEqual(
        expect.arrayContaining([
          "focus-visible:ring-2",
          "focus-visible:ring-ring",
        ]),
      );
    }
  });

  it("the list and a long chip wrap", async () => {
    const root = renderChips(ALL);
    const list = screen.getByRole("list", { name: "Your filters" });
    expect((await stylesOf(list)).get("flex-wrap")).toBe("wrap");
    for (const link of screen.getAllByRole("link")) {
      expect(await wraps(link, root)).toBe(true);
    }
  });

  it("every class exists in the app's theme", async () => {
    expect(await unknownClasses(renderChips(ALL))).toEqual([]);
    cleanup();
    const notes = renderNotes("cozy near me open now no laptops", false);
    expect(await unknownClasses(notes)).toEqual([]);
  });
});
