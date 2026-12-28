// @vitest-environment jsdom
//
// Task 107, acceptance criteria 2 to 8: the rendered `/admin/cafes/<id>` page.
//
// Everything is tested through the page (`src/app/admin/cafes/[id]/page.tsx`), so
// the props of `EvidenceList` and `MentionMatchInfo` stay the implementer's
// choice. What these tests rely on:
// - The page is the default export, an async server component taking Next's
//   `{ params: Promise<{ id: string }> }`; it gets its data from
//   `getDataset()` in `@/lib/data` and calls `notFound()` from
//   `next/navigation` for an id that is not a cafe.
// - Only a string of plain digits is an id. "739abc", "7.5", "1e3", "0x1f4",
//   "-7" and "" are not found, whatever `parseInt` or `Number` make of them.
// - The components it renders are synchronous, so the element the page
//   returns can be rendered by React Testing Library.
// - One `h1`, holding the cafe's name.
// - Each evidence item is its own `<li>`, `<tr>` or `<article>` (with no
//   other such element inside it). It holds the attribute key ("_" may be
//   shown as a space), the value as `formatValue` gives it, the quote, source
//   type, creator name (else the account handle), the year of the published
//   date, the sentiment, and one `<a target="_blank">` to the document URL
//   with `rel` holding "noopener" and "noreferrer".
// - Only an http(s) URL becomes a link. A document with no URL, an unsafe URL
//   or no row at all still shows its quote, with no source link.
// - A null mark shows "not set". The exclude reason is visible text after the
//   mark, not only a `title`.
// - A heading named "Mentions"; each mention shows `raw_name`, its status
//   ("needs review" or "needs_review" for one needing review), the score as "NN / 100", the
//   rule's `ruleLabel` (task 195; the raw rule name only secondary), and a `<table>` with a row per candidate: name, name score, distance.
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { ruleLabel } from "@/components/conflicts/wording";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatValue, type EvidenceRow } from "@/lib/data/derive";
import type { Dataset } from "@/lib/data/types";
import {
  IDS,
  QUOTES,
  UNSAFE_URLS,
  cafeEvidence,
  detailDataset,
} from "./helpers/cafe-detail";
import { cafeRow, loadFixture } from "./helpers/rows";
import { readWeb, walkWeb } from "./helpers/repo";

vi.mock("server-only", () => ({}));

class NotFoundSignal extends Error {}

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  notFound: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => state.dataset),
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    ...actual,
    notFound: state.notFound,
    useRouter: () => router,
    usePathname: () => "/admin/cafes/1",
    useSearchParams: () => new URLSearchParams(),
  };
});

type DetailPage = (props: {
  params: Promise<{ id: string }>;
}) => Promise<ReactElement>;

async function pageFor(dataset: Dataset, id: string | number) {
  state.dataset = dataset;
  const page = (await import("@/app/admin/cafes/[id]/page")).default as unknown;
  return (page as DetailPage)({ params: Promise.resolve({ id: String(id) }) });
}

/** Opens `/admin/cafes/<id>` over `dataset`, as a direct page load would. */
async function openCafe(dataset: Dataset, id: string | number) {
  return render(await pageFor(dataset, id));
}

function norm(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function bodyText(): string {
  return norm(document.body.textContent);
}

/**
 * The text of an element with a space between its text nodes, for whole-word
 * checks: "outlets" and "none" in neighbouring elements stay two words.
 */
function words(element: Element | null | undefined): string {
  if (!element) return "";
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? "");
  return norm(parts.join(" "));
}

/** `laptop_friendly` is shown as "laptop_friendly" or "Laptop friendly". */
function shows(element: Element, value: string): boolean {
  const pattern = value
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/_/g, "[_ ]");
  return new RegExp(pattern, "i").test(norm(element.textContent));
}

const ITEM = "li, tr, article";

// Amended by task 109, which adds a "Conflicts" panel above the evidence
// (`data-testid="conflicts-panel"`). The panel repeats quotes and candidates
// in a shorter form, so these tests look outside it: every evidence row and
// every mention must still be shown in full below the panel. The panel
// itself is tested in `cafe-detail-conflicts.test.tsx`.
const CONFLICTS_PANEL = '[data-testid="conflicts-panel"]';

function outsidePanel(element: Element): boolean {
  return element.closest(CONFLICTS_PANEL) === null;
}

/**
 * Innermost list items, table rows and articles outside the conflicts panel:
 * one per shown record.
 */
function items(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(ITEM)).filter(
    (element) => element.querySelector(ITEM) === null && outsidePanel(element),
  );
}

/** Candidate rows of the Mentions section (not those of the panel). */
function candidateTableRows(): Element[] {
  return Array.from(document.querySelectorAll("table tr")).filter(outsidePanel);
}

function itemsQuoting(quote: string): HTMLElement[] {
  return items().filter((item) => norm(item.textContent).includes(norm(quote)));
}

/** The item of one evidence row: it holds the quote and the attribute key. */
function evidenceItems(quote: string, attribute: string): HTMLElement[] {
  return itemsQuoting(quote).filter((item) => shows(item, attribute));
}

function evidenceItem(quote: string, attribute: string): HTMLElement {
  const [item] = evidenceItems(quote, attribute);
  if (!item) throw new Error(`No evidence item shows ${attribute}: ${quote}`);
  return item;
}

function sourceLinks(root: ParentNode = document): HTMLAnchorElement[] {
  return Array.from(
    root.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]'),
  );
}

/** Why the page does not show `row` as criterion 2 asks, or null if it does. */
function missingFor(row: EvidenceRow): string | null {
  const candidates = evidenceItems(row.quote ?? "", row.attribute);
  if (candidates.length === 0) return "no item with the quote and attribute";
  const complete = candidates.some((item) => {
    const link = sourceLinks(item).find(
      (anchor) => anchor.getAttribute("href") === row.document_url,
    );
    const rel = (link?.getAttribute("rel") ?? "").split(/\s+/);
    return (
      link !== undefined &&
      rel.includes("noopener") &&
      rel.includes("noreferrer") &&
      norm(item.textContent).includes(norm(formatValue(row.value)))
    );
  });
  return complete ? null : "no item with the value and the source link";
}

const RAW_VALUE = /undefined|\[object|\bNaN\b|\bnull\b|Invalid Date/;

beforeEach(() => {
  state.notFound.mockReset();
  state.notFound.mockImplementation(() => {
    throw new NotFoundSignal("notFound() was called");
  });
});

afterEach(() => {
  cleanup();
});

describe("spec: the files the task creates", () => {
  it.each(["EvidenceList", "MentionMatchInfo"])(
    "src/components/cafes/ exports %s",
    (name) => {
      const files = walkWeb("src", "components", "cafes").filter(
        (file) => /\.tsx?$/.test(file) && !/\.test\./.test(file),
      );
      const exporting = files.filter((file) =>
        new RegExp(`\\bexport\\b[^;\\n]*\\b${name}\\b`).test(readWeb(file)),
      );
      expect(exporting.length, `a file exporting ${name}`).toBeGreaterThan(0);
    },
  );
});

describe("criterion 2: quotes and source links behind every evidence row", () => {
  it("fixture cafe 739 shows each quote with a link to its document, opening in a new tab", async () => {
    const fixture = loadFixture();
    await openCafe(fixture, 739);
    const rows = cafeEvidence(fixture, 739);
    expect(rows).toHaveLength(11);
    for (const row of rows) {
      expect(missingFor(row), `${row.mention_id} ${row.attribute}`).toBeNull();
    }
    const outlets = evidenceItem(
      "However, this coffee shop does not have power outlets",
      "outlets",
    );
    const [link] = sourceLinks(outlets);
    expect(link?.getAttribute("href")).toBe(
      "https://theworkingline.com/best-cafes-to-work-in-nyc-midtown-laptop-wifi",
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toContain("noopener");
    expect(norm(link?.textContent)).not.toBe("");
    expect(words(outlets)).toMatch(/\bnone\b/);
    expect(shows(outlets, "blog")).toBe(true);
    expect(shows(outlets, "positive")).toBe(true);
    expect(shows(outlets, "theworkingline.com")).toBe(true);
    expect(norm(outlets.textContent)).toContain("2025");
  });

  it("sweep: every fixture cafe with mentions shows every one of its evidence rows, and no raw value", async () => {
    const fixture = loadFixture();
    const cafeIds = [
      ...new Set(
        fixture.mentions.flatMap((mention) =>
          mention.cafe_id === null ? [] : [mention.cafe_id],
        ),
      ),
    ];
    expect(cafeIds.length).toBeGreaterThan(10);
    const wrong: string[] = [];
    let checked = 0;
    for (const id of cafeIds) {
      await openCafe(fixture, id);
      for (const row of cafeEvidence(fixture, id)) {
        checked += 1;
        const missing = missingFor(row);
        if (missing !== null) {
          wrong.push(
            `cafe ${id}, ${row.mention_id} ${row.attribute}: ${missing}`,
          );
        }
      }
      for (const link of sourceLinks()) {
        if (!/^https?:\/\//.test(link.getAttribute("href") ?? "")) {
          wrong.push(`cafe ${id}: link to ${link.getAttribute("href")}`);
        }
      }
      if (RAW_VALUE.test(bodyText())) wrong.push(`cafe ${id}: raw value shown`);
      cleanup();
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(60);
  });

  it("shows the creator, source type, year and sentiment of a row, and the account when there is no creator", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    const laptop = evidenceItem(QUOTES.laptop, "laptop_friendly");
    expect(shows(laptop, "Test Creator")).toBe(true);
    expect(shows(laptop, "video")).toBe(true);
    expect(shows(laptop, "positive")).toBe(true);
    expect(norm(laptop.textContent)).toContain("2026");
    expect(sourceLinks(laptop).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.test/video/10",
    ]);
    const blog = evidenceItem(QUOTES.dataUrl, "bathroom");
    expect(shows(blog, "someblog.test")).toBe(true);
  });

  it("a quote with no evidence of its own shows the mention's quote; a missing date, sentiment or creator shows no raw value", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    const wifi = evidenceItem(QUOTES.mentionOnly, "wifi");
    expect(words(wifi)).toMatch(/\bslow\b/);
    expect(shows(wifi, "reddit")).toBe(true);
    expect(sourceLinks(wifi).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.test/reddit/11?a=1&b=two#c",
    ]);
    expect(norm(wifi.textContent)).not.toMatch(/1970/);
    expect(bodyText()).not.toMatch(RAW_VALUE);
  });

  it("renders markup in a quote, a raw name and an order name as text", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    expect(document.querySelector("img, script, b")).toBeNull();
    expect(evidenceItems(QUOTES.markup, "outlets")).not.toEqual([]);
    expect(evidenceItems(QUOTES.order, "what_to_order")).not.toEqual([]);
    expect(bodyText()).toContain("Cold Brew & Yuzu");
    expect(bodyText()).toContain("Café Évidence <b>bold</b>");
    expect(bodyText()).not.toContain("&amp;");
  });

  it.each([
    ["a javascript: url", QUOTES.javascript, "noise"],
    ["a data: url", QUOTES.dataUrl, "bathroom"],
    [
      "a mixed-case javascript: url after a space",
      QUOTES.mixedCase,
      "crowding",
    ],
    ["no url", QUOTES.nullUrl, "seating"],
    ["no document row", QUOTES.orphan, "outlets"],
  ])(
    "a document with %s still shows its quote, with no source link",
    async (_case, quote, attribute) => {
      await openCafe(detailDataset(), IDS.evidence);
      expect(evidenceItems(quote, attribute)).not.toEqual([]);
      for (const item of itemsQuoting(quote)) {
        expect(sourceLinks(item)).toEqual([]);
        for (const anchor of Array.from(item.querySelectorAll("a"))) {
          expect(anchor.getAttribute("href") ?? "").not.toMatch(
            /^\s*$|^#?$|null|undefined/,
          );
        }
      }
    },
  );

  it("no anchor anywhere on the page carries an unsafe URL", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    const hrefs = Array.from(document.querySelectorAll("a")).map(
      (anchor) => anchor.getAttribute("href") ?? "",
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).not.toMatch(/^\s*(javascript|data|vbscript):/i);
      expect(UNSAFE_URLS).not.toContain(href);
    }
    const external = sourceLinks().map((a) => a.getAttribute("href"));
    expect(external).toContain("https://example.test/video/10");
    for (const href of external) expect(href).toMatch(/^https?:\/\//);
  });

  it("shows nothing of an unmatched mention or of another cafe", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    const text = bodyText();
    expect(text).not.toContain(QUOTES.unmatched);
    expect(text).not.toContain(QUOTES.otherCafe);
    expect(text).not.toContain("Nobody Knows");
    expect(text).not.toContain("Near Five Thousand");
  });
});

describe("criterion 3: the marks header", () => {
  it("shows category, work friendly and match exclude, with the reason as text after the exclude mark", async () => {
    await openCafe(detailDataset(), IDS.excluded);
    const text = bodyText();
    expect(text).toMatch(/category/i);
    expect(text).toMatch(/work.?friendly/i);
    expect(text).toMatch(/exclu/i);
    expect(words(document.body)).toMatch(/\btea\b/);
    expect(text).toMatch(/generic[_ ]name/i);
    expect(text).toContain("name is a common word");
    expect(text.search(/generic[_ ]name/i)).toBeLessThan(
      text.indexOf("name is a common word"),
    );
  });

  it("has one h1 with the cafe's name, shown as text", async () => {
    const dataset = detailDataset();
    const hostile = cafeRow({
      id: 41,
      name: '<img src=x onerror="alert(1)"> & <b>Cafe</b>',
      address: "<script>alert(2)</script>",
      match_exclude: "not_a_cafe",
      match_exclude_reason: "members' <i>soccer</i> club",
      source: "<b>overture</b>",
    });
    await openCafe({ ...dataset, cafes: [...dataset.cafes, hostile] }, 41);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(norm(headings[0]?.textContent)).toContain(hostile.name);
    expect(document.querySelector("img, script, b, i")).toBeNull();
    expect(bodyText()).toContain("members' <i>soccer</i> club");
    expect(bodyText()).toContain("<b>overture</b>");
  });

  it('a cafe with no mark set shows "not set" for each of the three and never a raw null', async () => {
    await openCafe(detailDataset(), IDS.bare);
    expect(
      (bodyText().match(/not\s+set/gi) ?? []).length,
    ).toBeGreaterThanOrEqual(3);
    expect(bodyText()).not.toMatch(RAW_VALUE);
  });

  it.each([null, "", "   "])(
    "an exclusion whose reason is %j still renders",
    async (reason) => {
      const dataset = detailDataset();
      const cafe = cafeRow({
        id: 42,
        name: "NO REASON",
        match_exclude: "not_a_cafe",
        match_exclude_reason: reason,
      });
      await openCafe({ ...dataset, cafes: [...dataset.cafes, cafe] }, 42);
      expect(bodyText()).toMatch(/not[_ ]a[_ ]cafe/i);
      expect(bodyText()).not.toMatch(RAW_VALUE);
    },
  );
});

describe("criterion 4: the category note", () => {
  it.each([
    [IDS.excluded, "overture"],
    [IDS.evidence, "nyc_dohmh_inspections"],
  ])(
    'cafe %i says "no recorded evidence; from place data (%s)"',
    async (id, source) => {
      await openCafe(detailDataset(), id);
      expect(bodyText().toLowerCase()).toContain(
        `no recorded evidence; from place data (${source})`,
      );
    },
  );

  it("fixture cafe 739 names its own source", async () => {
    await openCafe(loadFixture(), 739);
    expect(bodyText().toLowerCase()).toContain(
      "no recorded evidence; from place data (nyc_dohmh_inspections)",
    );
  });
});

describe("criterion 5: attribute values of each type", () => {
  beforeEach(async () => {
    await openCafe(detailDataset(), IDS.evidence);
  });

  it('true renders as "yes", never "true"', () => {
    const item = evidenceItem(QUOTES.laptop, "laptop_friendly");
    expect(words(item)).toMatch(/\byes\b/);
    expect(words(item)).not.toMatch(/\btrue\b/);
  });

  it('false renders as "no", never "false"', () => {
    const item = evidenceItem(QUOTES.early, "open_late");
    expect(words(item)).toMatch(/\bno\b/);
    expect(words(item)).not.toMatch(/\bfalse\b/);
  });

  it('["cozy","dim"] renders as "cozy, dim"', () => {
    const item = evidenceItem(QUOTES.vibe, "vibe");
    expect(norm(item.textContent)).toContain("cozy, dim");
  });

  it('"24:00" renders unchanged', () => {
    const item = evidenceItem(QUOTES.closes, "closes");
    expect(norm(item.textContent)).toContain("24:00");
    expect(norm(item.textContent)).not.toContain("00:00");
  });

  it("a number and a one-item list render as plain text", () => {
    expect(
      norm(evidenceItem(QUOTES.limit, "time_limit_minutes").textContent),
    ).toMatch(/\b120\b/);
    expect(
      norm(evidenceItem(QUOTES.order, "what_to_order").textContent),
    ).toContain("Cold Brew & Yuzu");
    expect(bodyText()).not.toMatch(/\["|"\]/);
  });
});

describe("criterion 6: the Mentions section", () => {
  it('a match_score of 94.12 renders "94.12 / 100", never a 0 to 1 value or a percent', async () => {
    await openCafe(detailDataset(), IDS.evidence);
    expect(
      screen.getAllByRole("heading", { name: /mentions/i }).length,
    ).toBeGreaterThan(0);
    const text = bodyText();
    expect(text).toContain("94.12 / 100");
    expect(text).not.toMatch(/0\.94/);
    expect(text).not.toMatch(/9412|94(\.\d+)?\s*%/);
    expect(text).toContain("100 / 100");
    expect(text).not.toMatch(/\b1 \/ 100|null \/ 100|NaN \/ 100/);
  });

  it("lists each candidate's name, name score and distance in a table row", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    const rows = candidateTableRows();
    const rowOf = (name: string) => {
      const row = rows.find((each) => norm(each.textContent).includes(name));
      if (!row) throw new Error(`No table row lists the candidate ${name}`);
      return norm(row.textContent);
    };
    expect(rowOf("CULTURE 36")).toContain("82.35");
    expect(rowOf("CULTURE 36")).toContain("635.6");
    expect(rowOf("CULTURE 36")).not.toMatch(/0\.82|%/);
    expect(rowOf("EVIDENCE CAFE")).toContain("94.12");
    expect(rowOf("EVIDENCE CAFE")).toContain("347.5");
    // A legacy candidate has no name score or distance: listed, nothing raw.
    expect(rowOf("THE CONCRETE JUNGLE")).not.toMatch(RAW_VALUE);
  });

  it("shows each mention's raw name, status and rule", async () => {
    await openCafe(detailDataset(), IDS.evidence);
    const text = bodyText();
    expect(text).toContain("Evidnce Cafe");
    // Task 195: rules are shown by their plain-words labels.
    expect(text).toContain(ruleLabel("review_no_hint"));
    expect(text).toContain(ruleLabel("address_match"));
    expect(text).toMatch(/needs[_ ]review/i);
  });

  it("fixture cafe 568: real scores, rules and candidates", async () => {
    const fixture = loadFixture();
    await openCafe(fixture, 568);
    const text = bodyText();
    for (const mention of fixture.mentions.filter((m) => m.cafe_id === 568)) {
      expect(text).toContain(mention.raw_name);
      expect(text).toContain(`${mention.match_score} / 100`);
      expect(text).toContain(ruleLabel(mention.match_reasons.rule));
    }
    const candidateRows = candidateTableRows()
      .map((each) => norm(each.textContent))
      .filter((each) => each.includes("CULTURE 36"));
    expect(
      candidateRows.some(
        (each) => each.includes("82.35") && each.includes("635.6"),
      ),
    ).toBe(true);
  });

  it("fixture cafe 3194: a real fractional score of 81.82 is not rounded or rescaled", async () => {
    await openCafe(loadFixture(), 3194);
    expect(bodyText()).toContain("81.82 / 100");
    expect(bodyText()).not.toMatch(/(?<![\d.])8[12] \/ 100|0\.8\d* \/ 1/);
  });

  it("a mention with no attributes is still listed (fixture cafe 142)", async () => {
    await openCafe(loadFixture(), 142);
    expect(bodyText()).toContain("88.89 / 100");
    expect(bodyText()).not.toMatch(RAW_VALUE);
  });
});

describe("criterion 7: a cafe with no mentions", () => {
  it.each([IDS.excluded, IDS.bare])(
    'cafe %i shows its marks and "No evidence collected for this cafe yet", with no evidence list',
    async (id) => {
      await openCafe(detailDataset(), id);
      const text = bodyText();
      expect(text).toContain("No evidence collected for this cafe yet");
      expect(text).toMatch(/category/i);
      expect(text).toMatch(/work.?friendly/i);
      expect(text).toMatch(/exclu/i);
      for (const quote of Object.values(QUOTES)) {
        expect(text).not.toContain(norm(quote));
      }
      expect(text).not.toMatch(/\/ 100/);
      expect(sourceLinks().map((a) => a.getAttribute("href"))).not.toContain(
        "https://example.test/video/10",
      );
      expect(items().filter((item) => sourceLinks(item).length > 0)).toEqual(
        [],
      );
      expect(text).not.toMatch(RAW_VALUE);
    },
  );

  it("a fixture cafe with no mentions (20) shows the empty state", async () => {
    await openCafe(loadFixture(), 20);
    expect(bodyText()).toContain("No evidence collected for this cafe yet");
  });

  it("a cafe with evidence does not show the empty state", async () => {
    await openCafe(loadFixture(), 739);
    expect(bodyText()).not.toMatch(/no evidence collected/i);
  });
});

describe("criterion 8: an id that is no cafe", () => {
  it.each([
    "999999",
    "abc",
    "",
    " ",
    "500abc",
    "abc500",
    "7.5",
    "500.0",
    "-7",
    "+7",
    "1e3",
    "0x1f4",
    "NaN",
    "Infinity",
    "__proto__",
    "５００",
    "500/../7",
    "9".repeat(400),
  ])("/admin/cafes/%s calls notFound()", async (id) => {
    await expect(pageFor(detailDataset(), id)).rejects.toBeInstanceOf(
      NotFoundSignal,
    );
    expect(state.notFound).toHaveBeenCalledTimes(1);
  });

  it("a real id does not call notFound(), and ids that share digits open their own cafe", async () => {
    const dataset = detailDataset();
    for (const [id, name] of [
      [7, "EXCLUDED CAFE"],
      [73, "BARE CAFE"],
      [500, "EVIDENCE CAFE"],
      [5, "NEAR 5 CAFE"],
      [50, "NEAR 50 CAFE"],
      [5000, "NEAR 5000 CAFE"],
    ] as const) {
      await openCafe(dataset, id);
      expect(
        norm(screen.getByRole("heading", { level: 1 }).textContent),
      ).toContain(name);
      cleanup();
    }
    expect(state.notFound).not.toHaveBeenCalled();
  });
});
