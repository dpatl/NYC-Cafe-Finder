// @vitest-environment jsdom
//
// Task 158: acceptance tests for the "By attribute" / "By source" evidence
// toggle of the cafe detail page (`src/app/cafes/[id]/page.tsx`) and the
// by-source cards (`src/components/cafes/evidence-by-source.tsx`).
//
// Everything is tested through the page. What these tests rely on:
// - The page is the default export, an async server component taking
//   `{ params: Promise<{ id: string }>, searchParams?: Promise<Record<string,
//   string | string[] | undefined>> }`. The task 107 and 109 tests still call
//   it with `params` only, so a missing `searchParams` must mean "attribute".
// - The toggle is two links whose accessible names are "By attribute" and
//   "By source"; the current one has `aria-current="page"`, the other has no
//   `aria-current="page"`.
// - In the source view each card is one element with
//   `data-testid="source-card"`. Its first heading element (h1 to h6) is the
//   card heading. Inside it each quote group is one element with
//   `data-testid="quote-group"`, and each attribute-value entry of a group is
//   one element with `data-testid="source-support"` holding the attribute
//   label (`attributeLabel`) and the value (`formatValue`).
// - Source links are `<a target="_blank">`, as in the task 107 tests. The
//   conflicts panel (`data-testid="conflicts-panel"`) has links of its own,
//   so link counts look outside it.
//
// Real data: fixture cafe 739 (two blog posts, 11 evidence rows, a conflicts
// panel) and a sweep over every fixture cafe with mentions. A read-only
// sample of live `documents` and `cafe_mentions` (2026-12-09, 168 documents)
// found one null title, no blank titles, titles of up to 200 characters with
// emoji, hashtags, "&" and line breaks (nine fixture titles are multi-line),
// every URL http(s), every document dated, and no cafe with two live mentions
// of one document. The synthetic cases below copy those shapes and add the
// ones the schema allows but the data does not hold yet (blank title, unsafe
// or missing URL, a missing document row, two mentions of one document). The
// text is made up.
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBySource } from "@/lib/cafes/by-source";
import { attributeLabel, safeSourceUrl } from "@/lib/cafes/detail";
import { formatValue } from "@/lib/data/derive";
import { makeDataset } from "@/lib/data/testing";
import type { Dataset } from "@/lib/data/types";
import { IDS, cafeEvidence, detailDataset } from "./helpers/cafe-detail";
import {
  cafeRow,
  creatorRow,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "./helpers/rows";
import { baseRef, git, gitStatus, readWeb, webPath } from "./helpers/repo";
import { existsSync } from "node:fs";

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
    usePathname: () => "/cafes/1",
    useSearchParams: () => new URLSearchParams(),
  };
});

type SearchParams = Record<string, string | string[] | undefined>;

type DetailPage = (props: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<SearchParams>;
}) => Promise<ReactElement>;

/**
 * Opens `/cafes/<id>?<search>` over `dataset`. `search` undefined calls the
 * page without `searchParams`, as the older tests do.
 */
async function openCafe(
  dataset: Dataset,
  id: number,
  search?: SearchParams,
): Promise<void> {
  cleanup();
  state.dataset = dataset;
  const page = (await import("@/app/cafes/[id]/page")).default as unknown;
  const props: Parameters<DetailPage>[0] = {
    params: Promise.resolve({ id: String(id) }),
  };
  if (search !== undefined) props.searchParams = Promise.resolve(search);
  render(await (page as DetailPage)(props));
}

async function htmlOf(
  dataset: Dataset,
  id: number,
  search?: SearchParams,
): Promise<string> {
  await openCafe(dataset, id, search);
  return document.body.innerHTML;
}

function norm(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** Text with a space between text nodes, so neighbouring words stay apart. */
function words(element: Element | null | undefined): string {
  if (!element) return "";
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? "");
  return norm(parts.join(" "));
}

const RAW_VALUE = /undefined|\[object|\bNaN\b|\bnull\b|Invalid Date/;
const CONFLICTS_PANEL = '[data-testid="conflicts-panel"]';

function outsidePanel(element: Element): boolean {
  return element.closest(CONFLICTS_PANEL) === null;
}

function cards(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[data-testid="source-card"]'),
  );
}

function groups(root: ParentNode): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('[data-testid="quote-group"]'),
  );
}

function supports(root: ParentNode = document): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('[data-testid="source-support"]'),
  );
}

function heading(card: Element): string {
  return norm(card.querySelector("h1, h2, h3, h4, h5, h6")?.textContent);
}

/** Source links outside the conflicts panel. */
function sourceLinks(root: ParentNode = document): HTMLAnchorElement[] {
  return Array.from(
    root.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]'),
  ).filter(outsidePanel);
}

function cardQuoting(text: string): HTMLElement {
  const found = cards().filter((card) => norm(card.textContent).includes(text));
  if (found.length !== 1) {
    throw new Error(`Expected one card quoting "${text}", got ${found.length}`);
  }
  return found[0] as HTMLElement;
}

/** Text of the page outside the conflicts panel. */
function textOutsidePanel(): string {
  const copy = document.body.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(CONFLICTS_PANEL).forEach((panel) => panel.remove());
  return norm(copy.textContent);
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function toggle(name: string): HTMLElement {
  return screen.getByRole("link", { name });
}

function headingNamed(name: string): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"),
    ).find((element) => norm(element.textContent) === name) ?? null
  );
}

const FELIX =
  "since Felix Roasting closes at 5 pm, I’d also recommend coming from the opening at 8 am";
const TITLE_202 = "14 Best Cafes to Work in NYC Midtown (Laptop Friendly)";
const TITLE_203 = "Manhattan's 26 Best Cafes to Work & Study (Laptop Friendly)";
const URL_202 =
  "https://theworkingline.com/best-cafes-to-work-in-nyc-midtown-laptop-wifi";
const URL_203 =
  "https://theworkingline.com/best-cafes-to-work-in-manhattan-laptop-wifi";

// ---------------------------------------------------------------------------
// Synthetic cafe for criterion 6 and the adversarial cases.

const ODD = 600;
const NO_QUOTES = 601;
const ODD_TITLE = "<b>Café ☕</b> & “bold” guide — Ünïcode​";
const HTTPS_62 = "https://example.test/62?a=1&b=two#c";
const HTTPS_UPPER = "HTTPS://EXAMPLE.TEST/UPPER";

const ODD_QUOTES = {
  midnight: "open till midnight \u{1F319}",
  limit: "two hour limit on weekends",
  multiline: "first line of the post",
  ftp: "quote behind an ftp link",
  mixedCase: "quote behind a disguised javascript link",
  upper: "quote behind an upper-case scheme",
  orphan: "quote whose document row is missing",
} as const;

/**
 * Cafe 600: eight source documents covering every awkward shape.
 * - 61: null title, javascript: URL, undated, reddit.
 * - 62: blank title, safe URL with query and fragment, a creator; two
 *   mentions of it (merge into one card); quotes "Good  wifi " and
 *   "Good wifi" (one group), "good wifi" (its own group), null and "   "
 *   (one "no quote recorded" group); sentiments positive and negative.
 * - 63: markup, emoji, curly quotes, accents and a zero-width space in the
 *   title; data: URL; an account handle only.
 * - 64: a multi-line title; no URL.
 * - 65: ftp: URL. 66: " JaVaScRiPt:" URL. 67: upper-case HTTPS URL (safe).
 * - 999: a mention whose document row is missing.
 * Cafe 601: mentioned, but its mention carries no attributes.
 */
function oddDataset(): Dataset {
  const documents = [
    documentRow({
      id: 61,
      title: null,
      url: "javascript:alert(document.cookie)",
      source_type: "reddit",
      source_name: "reddit",
      published_at: null,
    }),
    documentRow({
      id: 62,
      title: "   \n\t ",
      url: HTTPS_62,
      creator_id: 100,
      published_at: "2026-03-01T09:00:00+00:00",
    }),
    documentRow({
      id: 63,
      title: ODD_TITLE,
      url: "data:text/html,<script>alert(1)</script>",
      source_type: "blog",
      account_handle: "someblog.test",
      published_at: "2026-02-01T09:00:00+00:00",
    }),
    documentRow({
      id: 64,
      title: "Line one of a caption\nLine two #nyccafe",
      url: null,
      published_at: "2026-01-01T00:00:00+00:00",
    }),
    documentRow({ id: 65, title: "ftp source", url: "ftp://example.test/x" }),
    documentRow({
      id: 66,
      title: "disguised source",
      url: " JaVaScRiPt:alert(1)",
    }),
    documentRow({ id: 67, title: "upper-case source", url: HTTPS_UPPER }),
  ];
  const mentions = [
    mentionRow({
      id: 6001,
      document_id: 62,
      cafe_id: ODD,
      sentiment: "positive",
      // No mention-level quote, so blank entry quotes stay blank (evidenceRows
      // falls back to the mention's evidence otherwise).
      evidence: null,
      attributes: {
        wifi: entry("available", "Good  wifi "),
        outlets: entry("few", "Good wifi"),
        noise: entry("quiet", "good wifi"),
        seating: entry("ample", null),
        laptop_friendly: entry(true, "   "),
      },
    }),
    mentionRow({
      id: 6002,
      document_id: 62,
      cafe_id: ODD,
      sentiment: "negative",
      attributes: { vibe: entry(["cozy", "dim"], "Good wifi") },
    }),
    mentionRow({
      id: 6003,
      document_id: 61,
      cafe_id: ODD,
      sentiment: null,
      attributes: { closes: entry("24:00", ODD_QUOTES.midnight) },
    }),
    mentionRow({
      id: 6004,
      document_id: 63,
      cafe_id: ODD,
      attributes: { time_limit_minutes: entry(120, ODD_QUOTES.limit) },
    }),
    mentionRow({
      id: 6005,
      document_id: 64,
      cafe_id: ODD,
      attributes: { open_late: entry(false, ODD_QUOTES.multiline) },
    }),
    mentionRow({
      id: 6006,
      document_id: 65,
      cafe_id: ODD,
      attributes: { crowding: entry("busy", ODD_QUOTES.ftp) },
    }),
    mentionRow({
      id: 6007,
      document_id: 66,
      cafe_id: ODD,
      attributes: { bathroom: entry("yes", ODD_QUOTES.mixedCase) },
    }),
    mentionRow({
      id: 6008,
      document_id: 67,
      cafe_id: ODD,
      attributes: { noise: entry("loud", ODD_QUOTES.upper) },
    }),
    mentionRow({
      id: 6009,
      document_id: 999,
      cafe_id: ODD,
      attributes: { outlets: entry("many", ODD_QUOTES.orphan) },
    }),
    mentionRow({ id: 6010, document_id: 65, cafe_id: NO_QUOTES }),
  ];
  return makeDataset({
    cafes: [
      cafeRow({ id: ODD, name: "ODD SOURCES CAFE" }),
      cafeRow({ id: NO_QUOTES, name: "QUIET MENTION CAFE" }),
    ],
    mentions,
    documents,
    creators: [creatorRow({ id: 100, name: "Test Creator" })],
    matchReviews: [],
  });
}

beforeEach(() => {
  state.notFound.mockReset();
  state.notFound.mockImplementation(() => {
    throw new NotFoundSignal("notFound() was called");
  });
});

afterEach(() => {
  cleanup();
});

// ---------------------------------------------------------------------------

describe("spec: files", () => {
  it("creates src/components/cafes/evidence-by-source.tsx, reusing PublishedDate and Missing from EvidenceList", () => {
    expect(
      existsSync(
        webPath("src", "components", "cafes", "evidence-by-source.tsx"),
      ),
    ).toBe(true);
    const source = readWeb(
      "src",
      "components",
      "cafes",
      "evidence-by-source.tsx",
    );
    expect(source).toMatch(/\bPublishedDate\b/);
    expect(source).toMatch(/\bMissing\b/);
    expect(source).toMatch(/from\s+["'][^"']*EvidenceList["']/);
  });

  it("leaves EvidenceList.tsx untouched on this branch", () => {
    const base = baseRef();
    if (base === null) return;
    const mergeBase = git("merge-base", "HEAD", base)?.trim();
    if (!mergeBase) return;
    expect(
      gitStatus(
        "diff",
        "--quiet",
        mergeBase,
        "--",
        "web/src/components/cafes/EvidenceList.tsx",
      ),
    ).toBe(0);
  });
});

describe("criterion 1: the toggle on /cafes/739", () => {
  it('renders "By attribute" (current, href /cafes/739) and "By source" (href /cafes/739?view=source)', async () => {
    await openCafe(loadFixture(), 739, {});
    const byAttribute = toggle("By attribute");
    const bySource = toggle("By source");
    expect(byAttribute.getAttribute("href")).toBe("/cafes/739");
    expect(bySource.getAttribute("href")).toBe("/cafes/739?view=source");
    expect(byAttribute.getAttribute("aria-current")).toBe("page");
    expect(bySource.getAttribute("aria-current")).not.toBe("page");
  });

  it("each toggle link appears exactly once and is not a new-tab link", async () => {
    await openCafe(loadFixture(), 739, {});
    expect(screen.getAllByRole("link", { name: "By attribute" })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole("link", { name: "By source" })).toHaveLength(1);
    expect(toggle("By attribute").getAttribute("target")).toBeNull();
    expect(toggle("By source").getAttribute("target")).toBeNull();
  });

  it("a page called without searchParams (as the older tests do) is the attribute view", async () => {
    await openCafe(loadFixture(), 739);
    expect(toggle("By attribute").getAttribute("aria-current")).toBe("page");
    expect(cards()).toHaveLength(0);
  });

  it("the toggle hrefs carry the cafe's own id, not a prefix or neighbour", async () => {
    const dataset = detailDataset();
    await openCafe(dataset, IDS.evidence, { view: "source" });
    expect(toggle("By attribute").getAttribute("href")).toBe(
      `/cafes/${IDS.evidence}`,
    );
    expect(toggle("By source").getAttribute("href")).toBe(
      `/cafes/${IDS.evidence}?view=source`,
    );
  });
});

describe("criterion 2: view=source is current and replaces the by-attribute list", () => {
  it('/cafes/739?view=source marks "By source" as current', async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    expect(toggle("By source").getAttribute("aria-current")).toBe("page");
    expect(toggle("By attribute").getAttribute("aria-current")).not.toBe(
      "page",
    );
  });

  it("the source view has no by-attribute evidence sections", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    expect(headingNamed("Why work friendly")).toBeNull();
    expect(headingNamed("Other attributes")).toBeNull();
    expect(cards().length).toBeGreaterThan(0);
    // Every source link outside the panel sits in a source card.
    for (const link of sourceLinks()) {
      expect(link.closest('[data-testid="source-card"]')).not.toBeNull();
    }
  });

  it("the attribute view still has its sections and no source cards", async () => {
    await openCafe(loadFixture(), 739, {});
    expect(headingNamed("Why work friendly")).not.toBeNull();
    expect(headingNamed("Other attributes")).not.toBeNull();
    expect(cards()).toHaveLength(0);
  });

  it.each<[string, SearchParams]>([
    ["view=bogus", { view: "bogus" }],
    ["view= (empty)", { view: "" }],
    ["view=Source", { view: "Source" }],
    ["view=SOURCE", { view: "SOURCE" }],
    ["view=' source'", { view: " source" }],
    ["view='source '", { view: "source " }],
    ["view=source + zero-width space", { view: "source​" }],
    ["view=sources (a superset)", { view: "sources" }],
    ["view=sourc (a prefix)", { view: "sourc" }],
    ["view=attribute", { view: "attribute" }],
    ["view=[attribute, source]", { view: ["attribute", "source"] }],
    ["view=[] (no values)", { view: [] }],
    ["an unrelated parameter", { page: "2" }],
  ])("%s renders the same as no view", async (_label, search) => {
    const fixture = loadFixture();
    const plain = await htmlOf(fixture, 739, {});
    expect(await htmlOf(fixture, 739, search)).toBe(plain);
  });

  it("view=[source, attribute] (first value wins) renders the same as view=source", async () => {
    const fixture = loadFixture();
    const source = await htmlOf(fixture, 739, { view: "source" });
    expect(await htmlOf(fixture, 739, { view: ["source", "attribute"] })).toBe(
      source,
    );
    expect(await htmlOf(fixture, 739, { view: "source", page: "9" })).toBe(
      source,
    );
  });
});

describe("criterion 3: the two source cards of cafe 739", () => {
  it("has exactly 2 cards headed by the exact fixture titles, newest first", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    expect(cards().map(heading)).toEqual([TITLE_202, TITLE_203]);
  });

  it('each card shows "blog", its author, and its published date', async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    const [first, second] = cards();
    for (const [card, iso, shown] of [
      [first, "2025-08-22T17:27:24+00:00", "22 Aug 2025"],
      [second, "2025-06-27T10:38:17+00:00", "27 Jun 2025"],
    ] as const) {
      expect(card).toBeDefined();
      const text = words(card);
      expect(text).toMatch(/\bblog\b/);
      // No creator row: the author is the account handle.
      expect(text).toContain("theworkingline.com");
      expect(text).toContain(shown);
      expect(card?.querySelector(`time[datetime="${iso}"]`)).not.toBeNull();
      expect(text).not.toMatch(RAW_VALUE);
    }
  });
});

describe("criterion 4: one source link per card", () => {
  it("the source view of cafe 739 has exactly 2 source links, one per card, to the two documents", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    const links = sourceLinks();
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      URL_202,
      URL_203,
    ]);
    for (const card of cards()) {
      expect(sourceLinks(card)).toHaveLength(1);
      expect(card.querySelectorAll("a")).toHaveLength(1);
    }
    for (const link of links) {
      const rel = (link.getAttribute("rel") ?? "").split(/\s+/);
      expect(rel).toContain("noopener");
      expect(rel).toContain("noreferrer");
      expect(norm(link.textContent)).toContain("(opens in a new tab)");
    }
  });

  it("against 11 source links in the attribute view", async () => {
    await openCafe(loadFixture(), 739, {});
    expect(sourceLinks()).toHaveLength(11);
  });
});

describe("criterion 5: each quote once, with every attribute it supports", () => {
  it("the Felix Roasting sentence appears exactly once, in a group listing Opens, Closes and Open late with their values", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    expect(occurrences(textOutsidePanel(), FELIX)).toBe(1);
    const felix = groups(document).filter((group) =>
      norm(group.textContent).includes(FELIX),
    );
    expect(felix).toHaveLength(1);
    const entries = supports(felix[0] as HTMLElement).map(words);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatch(/^Opens\b/);
    expect(entries[0]).toContain("08:00");
    expect(entries[1]).toMatch(/^Closes\b/);
    expect(entries[1]).toContain("17:00");
    expect(entries[2]).toMatch(/^Open late\b/);
    expect(entries[2]).toMatch(/\bno\b/);
    expect(felix[0]?.querySelectorAll("blockquote")).toHaveLength(1);
  });

  it("shows 11 attribute-value entries in total for cafe 739", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    expect(supports()).toHaveLength(11);
  });

  it('card 202 has 4 quote groups and card 203 has 2; "There’s free WiFi" lists Wifi and Outlets', async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    const [first, second] = cards();
    expect(groups(first as HTMLElement)).toHaveLength(4);
    expect(groups(second as HTMLElement)).toHaveLength(2);
    const wifi = groups(second as HTMLElement).find((group) =>
      norm(group.textContent).includes("There’s free WiFi"),
    );
    expect(supports(wifi as HTMLElement).map((s) => words(s))).toEqual([
      expect.stringMatching(/^Wifi\b.*\bavailable\b/),
      expect.stringMatching(/^Outlets\b.*\bfew\b/),
    ]);
  });

  it("each group shows its sentiment", async () => {
    await openCafe(loadFixture(), 739, { view: "source" });
    for (const group of groups(document)) {
      expect(words(group)).toMatch(/\bpositive\b/);
    }
  });
});

describe("criterion 6: missing titles and unusable links", () => {
  it('a null, blank or missing-document title reads "Open source" as the card heading', async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    expect(heading(cardQuoting(ODD_QUOTES.midnight))).toBe("Open source");
    expect(heading(cardQuoting("Good wifi"))).toBe("Open source");
    expect(heading(cardQuoting(ODD_QUOTES.orphan))).toBe("Open source");
  });

  it("a title with markup, emoji, curly quotes and accents is shown as text, exactly", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    const card = cardQuoting(ODD_QUOTES.limit);
    expect(heading(card)).toBe(norm(ODD_TITLE));
    expect(card.querySelector("b")).toBeNull();
    expect(words(card)).toContain("someblog.test");
  });

  it("a multi-line title is the heading, whole", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    expect(heading(cardQuoting(ODD_QUOTES.multiline))).toBe(
      "Line one of a caption Line two #nyccafe",
    );
  });

  it.each([
    ["javascript:", ODD_QUOTES.midnight],
    ["data:", ODD_QUOTES.limit],
    ["no URL", ODD_QUOTES.multiline],
    ["ftp:", ODD_QUOTES.ftp],
    [" JaVaScRiPt:", ODD_QUOTES.mixedCase],
    ["missing document row", ODD_QUOTES.orphan],
  ])(
    'a card with %s shows "no usable source link" and no link',
    async (_label, quote) => {
      await openCafe(oddDataset(), ODD, { view: "source" });
      const card = cardQuoting(quote);
      expect(words(card)).toContain("no usable source link");
      expect(card.querySelectorAll("a")).toHaveLength(0);
    },
  );

  it("an http(s) URL in any case becomes exactly one new-tab link with the stored address", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    for (const [quote, url] of [
      ["Good wifi", HTTPS_62],
      [ODD_QUOTES.upper, HTTPS_UPPER],
    ] as const) {
      const card = cardQuoting(quote);
      const links = sourceLinks(card);
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute("href")).toBe(url);
      const rel = (links[0]?.getAttribute("rel") ?? "").split(/\s+/);
      expect(rel).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
      expect(norm(links[0]?.textContent)).toContain("(opens in a new tab)");
      expect(words(card)).not.toContain("no usable source link");
    }
  });

  it("no link anywhere on the page points at a javascript:, data: or ftp: address", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    for (const anchor of Array.from(document.querySelectorAll("a"))) {
      expect(anchor.getAttribute("href") ?? "").not.toMatch(
        /^\s*(javascript|data|ftp):/i,
      );
    }
    expect(sourceLinks()).toHaveLength(2);
  });
});

describe("adversarial: grouping, merging and order on the page", () => {
  it("two mentions of one document make one card", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    // 61, 62, 63, 64, 65, 66, 67 and the missing 999.
    expect(cards()).toHaveLength(8);
  });

  it('"Good  wifi " and "Good wifi" are one blockquote; "good wifi" is another; null and "   " are one "no quote recorded"', async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    const card = cardQuoting("Good wifi");
    const quotes = Array.from(card.querySelectorAll("blockquote")).map((b) =>
      norm(b.textContent),
    );
    expect(quotes.filter((q) => q === "Good wifi")).toHaveLength(1);
    expect(quotes.filter((q) => q === "good wifi")).toHaveLength(1);
    expect(quotes).toHaveLength(2);
    expect(groups(card)).toHaveLength(3);
    expect(occurrences(words(card), "no quote recorded")).toBe(1);
    const good = groups(card).find((g) =>
      Array.from(g.querySelectorAll("blockquote")).some(
        (b) => norm(b.textContent) === "Good wifi",
      ),
    ) as HTMLElement;
    expect(supports(good).map(words)).toEqual([
      expect.stringMatching(/^Wifi\b.*\bavailable\b/),
      expect.stringMatching(/^Outlets\b.*\bfew\b/),
      expect.stringMatching(/^Vibe\b.*\bcozy, dim\b/),
    ]);
    // Both mentions' sentiments, each once.
    expect(occurrences(words(good), "positive")).toBe(1);
    expect(occurrences(words(good), "negative")).toBe(1);
  });

  it("the card of document 62 shows the creator's name", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    expect(words(cardQuoting("Good wifi"))).toContain("Test Creator");
  });

  it("an undated card says no date and comes last among dated cards", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    const all = cards();
    const undated = cardQuoting(ODD_QUOTES.midnight);
    expect(words(undated)).toContain("no date");
    const dated = [
      cardQuoting("Good wifi"),
      cardQuoting(ODD_QUOTES.limit),
      cardQuoting(ODD_QUOTES.multiline),
    ];
    const positions = dated.map((card) => all.indexOf(card));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    for (const position of positions) {
      expect(position).toBeLessThan(all.indexOf(undated));
    }
  });

  it("formatted values reach the page, never raw ones", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    const text = words(document.body);
    expect(text).toContain("cozy, dim");
    expect(text).toContain("120");
    expect(text).toContain("24:00");
    expect(textOutsidePanel()).not.toMatch(RAW_VALUE);
    expect(supports()).toHaveLength(13);
  });

  it("a supported attribute with a sentiment-less mention shows no raw null", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    expect(words(cardQuoting(ODD_QUOTES.midnight))).not.toMatch(RAW_VALUE);
  });
});

describe("the empty states are the same in both views", () => {
  it("a cafe with no mentions shows the no-evidence state in both views", async () => {
    for (const search of [{}, { view: "source" }]) {
      await openCafe(detailDataset(), IDS.bare, search);
      expect(norm(document.body.textContent)).toContain(
        "No evidence collected for this cafe yet",
      );
      expect(cards()).toHaveLength(0);
    }
  });

  it("a cafe whose mentions carry no attributes shows the no-quotes state in both views", async () => {
    for (const search of [{}, { view: "source" }]) {
      await openCafe(oddDataset(), NO_QUOTES, search);
      expect(norm(document.body.textContent)).toContain("No quotes to show");
      expect(cards()).toHaveLength(0);
    }
  });
});

describe("criterion 7: marks, match info and conflicts panel in both views", () => {
  function parts(): Record<string, string | undefined> {
    const mentions = headingNamed("Mentions")?.closest("section");
    return {
      marks: document.querySelector("dl")?.outerHTML,
      panel: document.querySelector(CONFLICTS_PANEL)?.outerHTML,
      mentions: mentions?.outerHTML,
      title: document.querySelector("h1")?.outerHTML,
    };
  }

  it("cafe 739 renders the same marks header, conflicts panel and Mentions section in both views", async () => {
    const fixture = loadFixture();
    await openCafe(fixture, 739, {});
    const attribute = parts();
    await openCafe(fixture, 739, { view: "source" });
    const source = parts();
    for (const key of ["marks", "panel", "mentions", "title"]) {
      expect(attribute[key], key).toBeDefined();
      expect(source[key], key).toBe(attribute[key]);
    }
  });

  it("the cafe with odd sources keeps its Mentions section in the source view", async () => {
    await openCafe(oddDataset(), ODD, { view: "source" });
    expect(headingNamed("Mentions")).not.toBeNull();
  });
});

describe("sweep: every fixture cafe with mentions", () => {
  it("the source view shows one card per document, every evidence row once, and only safe links", async () => {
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
    let checkedRows = 0;
    for (const id of cafeIds) {
      const rows = cafeEvidence(fixture, id);
      const expected = evidenceBySource(rows);
      await openCafe(fixture, id, { view: "source" });
      const shown = cards();
      if (shown.length !== expected.length) {
        wrong.push(`${id}: ${shown.length} cards, want ${expected.length}`);
        continue;
      }
      if (supports().length !== rows.length) {
        wrong.push(`${id}: ${supports().length} entries, want ${rows.length}`);
      }
      if (textOutsidePanel().match(RAW_VALUE)) wrong.push(`${id}: raw value`);
      expected.forEach((card, index) => {
        const element = shown[index] as HTMLElement;
        const title = norm(card.document_title);
        const want = title === "" ? "Open source" : title;
        if (heading(element) !== want) {
          wrong.push(`${id}/${card.document_id}: heading ${heading(element)}`);
        }
        const url = safeSourceUrl(card.document_url);
        const links = sourceLinks(element).map((a) => a.getAttribute("href"));
        if (JSON.stringify(links) !== JSON.stringify(url ? [url] : [])) {
          wrong.push(`${id}/${card.document_id}: links ${links.join(" ")}`);
        }
        const quoted = card.quotes.filter((group) => group.quote !== null);
        const blockquotes = Array.from(element.querySelectorAll("blockquote"));
        if (blockquotes.length !== quoted.length) {
          wrong.push(
            `${id}/${card.document_id}: ${blockquotes.length} blockquotes, want ${quoted.length}`,
          );
        }
        const entries = supports(element).map(words);
        const wanted = card.quotes.flatMap((group) => group.supports);
        checkedRows += wanted.length;
        wanted.forEach((support, at) => {
          const text = entries[at] ?? "";
          if (
            !text.includes(attributeLabel(support.attribute)) ||
            !text.includes(formatValue(support.value))
          ) {
            wrong.push(
              `${id}/${support.mention_id}/${support.attribute}: "${text}"`,
            );
          }
        });
      });
    }
    expect(wrong).toEqual([]);
    expect(checkedRows).toBeGreaterThan(30);
  });

  it("the attribute view is the same with no searchParams, an empty one and a bogus view", async () => {
    const fixture = loadFixture();
    const cafeIds = [
      ...new Set(
        fixture.mentions.flatMap((mention) =>
          mention.cafe_id === null ? [] : [mention.cafe_id],
        ),
      ),
    ];
    for (const id of cafeIds) {
      const plain = await htmlOf(fixture, id, {});
      expect(await htmlOf(fixture, id), `${id} no searchParams`).toBe(plain);
      expect(await htmlOf(fixture, id, { view: "bogus" }), `${id}`).toBe(plain);
    }
  });
});

describe("criterion 8 (spec): README documents the view parameter", () => {
  it("the detail page section of web/README.md names `view` and its `source` value", () => {
    const readme = readWeb("README.md");
    const start = readme.search(/^##\s+The cafe detail page/m);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = readme.slice(start + 3);
    const end = rest.search(/^##\s/m);
    const section = end === -1 ? rest : rest.slice(0, end);
    expect(section).toMatch(/view=source|`view`/);
    expect(section).toMatch(/By source/);
    expect(section).toMatch(/By attribute/);
  });
});
