// @vitest-environment jsdom
//
// Task 282, criterion 9: the notes on what a search could not do. Task 452
// keeps them, at the top of the list on the home page (home-page.test.tsx), and
// removed the chips this file also tested. Props: see helpers/search-items.ts.
//
// Left open, because the spec does not decide it: how a note names several
// left-out words or negations (one note, naming them all, in order), and
// whether near me and open now share a sentence when both are asked for.
import { cleanup, render } from "@testing-library/react";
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
import { parseSearch } from "@/lib/search/parse";
import { deepFreeze } from "./helpers/rows";
import {
  loadComponent,
  stylesOf,
  type NotesProps,
} from "./helpers/search-items";

const EXAMPLE = "quiet cafe with outlets in Williamsburg";

let SearchNotes: ComponentType<NotesProps>;

beforeAll(async () => {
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

function renderNotes(q: string, textUsed: boolean): HTMLElement {
  const parsed = deepFreeze(parseSearch(q));
  return render(<SearchNotes parsed={parsed} textUsed={textUsed} />).container;
}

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
