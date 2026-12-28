// @vitest-environment jsdom
//
// Task 109, acceptance criteria 7 and 8: the rendered `/conflicts` page.
// (Criterion 8's "changing the constant changes the text" is in
// `conflicts-page-config.test.tsx`, which replaces the config module.)
//
// Everything is tested through the page (`src/app/conflicts/page.tsx`). What
// these tests rely on:
// - The page is the default export, an async server component taking Next's
//   `{ searchParams: Promise<Record<string, string | string[] | undefined>> }`
//   and reading `getDataset()` from `@/lib/data`. It has one `h1`.
// - One `role="tablist"` with three `role="tab"` elements, named after the
//   kinds ("attribute disagreement", "identity doubt", "newer contradicts
//   older"; any case, "_" accepted). The only number in a tab's text is its
//   count: the cafes `computeConflicts(dataset)` gives that kind.
// - Choosing a tab works as the `Tabs` primitive in `src/components/ui`
//   does (pointer down on the tab), or the tab is a link to
//   `/conflicts?...` that renders with that tab open. The open tab has
//   `aria-selected="true"` and exactly one `role="tabpanel"` is shown.
// - A tab panel lists each affected cafe once, in its own `<li>`, `<tr>` or
//   `<article>`, with one link to `/admin/cafes/<id>` showing the cafe's name and
//   a summary beside it. The two attribute tabs name the attribute in it.
// - The identity-doubt tab also has a heading "Unmatched mentions" and one
//   `data-testid="unmatched-mention"` element per mention of
//   `computeConflicts(dataset).unmatchedMentions`, in that order, 50 to a
//   page. Each shows the raw name, the score as "NN / 100", the rule's
//   `ruleLabel` (task 195; the raw rule name is only secondary), the
//   candidates' names and one `<a target="_blank">` to the document. The
//   total is written on the page. Further pages are reached by links to
//   `/conflicts?...`, and such a link opens with the identity-doubt tab
//   still selected. Links to candidate cafes, if any, sit inside the
//   mention's element.
// - A `<section>` or `<aside>` holding a heading "How conflicts are decided"
//   shows `LOW_MATCH_SCORE`, `CLOSE_CANDIDATE_GAP`, the 0 to 100 scale and
//   every name in `COMPARABLE_ATTRIBUTES` ("_" may be shown as a space). It
//   is on the page whichever tab is open.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { ruleLabel } from "@/components/conflicts/wording";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLOSE_CANDIDATE_GAP,
  COMPARABLE_ATTRIBUTES,
  LOW_MATCH_SCORE,
  computeConflicts,
  type ConflictKind,
} from "@/lib/conflicts";
import { makeDataset } from "@/lib/data/testing";
import type { Dataset, Mention } from "@/lib/data/types";
import type { SearchParams } from "./helpers/cafe-sample";
import {
  KINDS,
  KIND_LABELS,
  RAW_REASON,
  RAW_VALUE,
  cafesWithKind,
  doubtDataset,
  linksTo,
  norm,
  shows,
  sourceLinks,
  splitDataset,
  unmatchedDataset,
  unmatchedName,
  words,
} from "./helpers/conflicts";
import { cafeRow, documentRow, loadFixture, mentionRow } from "./helpers/rows";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  failure: undefined as Error | undefined,
  search: "",
}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => {
    if (state.failure) throw state.failure;
    return state.dataset;
  }),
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
    useRouter: () => router,
    usePathname: () => "/conflicts",
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

type ConflictsPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement>;

async function pageFor(dataset: Dataset, params: SearchParams = {}) {
  state.dataset = dataset;
  state.search = new URLSearchParams(
    Object.entries(params).flatMap(([key, value]) =>
      value === undefined
        ? []
        : (Array.isArray(value) ? value : [value]).map(
            (item): [string, string] => [key, item],
          ),
    ),
  ).toString();
  const page = (await import("@/app/conflicts/page")).default as unknown;
  return (page as ConflictsPage)({ searchParams: Promise.resolve(params) });
}

/** Opens `/conflicts?<params>` over `dataset`, as a direct page load would. */
async function openPage(dataset: Dataset, params: SearchParams = {}) {
  return render(await pageFor(dataset, params));
}

function tabs(): HTMLElement[] {
  return within(screen.getByRole("tablist")).getAllByRole("tab");
}

function tabFor(kind: ConflictKind): HTMLElement {
  const found = tabs().filter((tab) =>
    KIND_LABELS[kind].test(norm(tab.textContent)),
  );
  expect(found, `one tab for ${kind}`).toHaveLength(1);
  return found[0] as HTMLElement;
}

/** The count a tab shows: the only number in its text. */
function countOn(kind: ConflictKind): number {
  const numbers = norm(tabFor(kind).textContent).match(/\d[\d,]*/g) ?? [];
  expect(numbers, `one number on the ${kind} tab`).toHaveLength(1);
  return Number((numbers[0] ?? "").replace(/,/g, ""));
}

function paramsOf(href: string): SearchParams {
  const url = new URL(href, "http://viewer.test");
  expect(url.origin).toBe("http://viewer.test");
  expect(url.pathname).toBe("/conflicts");
  return Object.fromEntries(url.searchParams);
}

function activePanel(): HTMLElement {
  const shown = screen.getAllByRole("tabpanel");
  expect(shown, "one tab panel shown").toHaveLength(1);
  return shown[0] as HTMLElement;
}

/**
 * Opens the tab of `kind`, by pointer as the Tabs primitive wants it or by
 * following the tab's link, and returns the panel that is then shown.
 */
async function showTab(kind: ConflictKind): Promise<HTMLElement> {
  const tab = tabFor(kind);
  if (tab.getAttribute("aria-selected") !== "true") {
    const anchor = tab.closest("a") ?? tab.querySelector("a");
    const href = anchor?.getAttribute("href");
    if (typeof href === "string") {
      const dataset = state.dataset as Dataset;
      cleanup();
      await openPage(dataset, paramsOf(href));
    } else {
      fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
      fireEvent.click(tab);
    }
  }
  expect(tabFor(kind).getAttribute("aria-selected")).toBe("true");
  for (const other of KINDS) {
    if (other === kind) continue;
    expect(tabFor(other).getAttribute("aria-selected")).not.toBe("true");
  }
  return activePanel();
}

const UNMATCHED = '[data-testid="unmatched-mention"]';

function unmatchedItems(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(UNMATCHED));
}

/** Links to a cafe's detail page that are not inside an unmatched mention. */
function cafeLinks(root: ParentNode): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(
    (anchor) =>
      /^\/admin\/cafes\/\d+$/.test(anchor.getAttribute("href") ?? "") &&
      anchor.closest(UNMATCHED) === null,
  );
}

function listedIds(root: ParentNode): number[] {
  return cafeLinks(root).map((anchor) =>
    Number((anchor.getAttribute("href") ?? "").slice("/admin/cafes/".length)),
  );
}

/** The list item of one cafe in a tab panel. */
function cafeItem(root: ParentNode, id: number): HTMLElement {
  const link = cafeLinks(root).find(
    (anchor) => anchor.getAttribute("href") === `/admin/cafes/${id}`,
  );
  const item = link?.closest<HTMLElement>("li, tr, article");
  if (!item) throw new Error(`No list item links to /admin/cafes/${id}`);
  return item;
}

function unmatchedOf(dataset: Dataset): Mention[] {
  const byId = new Map(
    dataset.mentions.map((mention) => [mention.id, mention]),
  );
  return computeConflicts(dataset).unmatchedMentions.map((doubt) => {
    const mention = byId.get(doubt.mention_id);
    if (!mention) throw new Error(`No mention ${doubt.mention_id}`);
    return mention;
  });
}

function urlOf(dataset: Dataset, mention: Mention): string | null {
  return (
    dataset.documents.find((doc) => doc.id === mention.document_id)?.url ?? null
  );
}

/** Links under `root` that lead to another `/conflicts` address. */
function conflictLinks(root: ParentNode = document): string[] {
  return Array.from(root.querySelectorAll("a[href]"))
    .map((anchor) => anchor.getAttribute("href") ?? "")
    .filter((href) => /^\/conflicts\?/.test(href));
}

function openTabKind(): ConflictKind | undefined {
  const open = tabs().find(
    (tab) => tab.getAttribute("aria-selected") === "true",
  );
  return KINDS.find((kind) => KIND_LABELS[kind].test(norm(open?.textContent)));
}

/**
 * Walks the unmatched-mention pages: opens the identity-doubt tab, reads the
 * items, then follows every `/conflicts?...` link not yet seen. Returns the
 * distinct pages found, each as the text of its items, in the order found.
 */
async function walkUnmatchedPages(dataset: Dataset): Promise<string[][]> {
  const pages = new Map<string, string[]>();
  const seen = new Set<string>();
  const queue: { href: string | null; paging: boolean }[] = [
    { href: null, paging: false },
  ];
  for (let next = queue.shift(); next; next = queue.shift()) {
    cleanup();
    await openPage(dataset, next.href === null ? {} : paramsOf(next.href));
    if (next.paging) {
      // A paging link must not throw the reader back to another tab.
      expect(openTabKind(), `tab open after ${next.href}`).toBe(
        "identity_doubt",
      );
    }
    const panel = await showTab("identity_doubt");
    const items = unmatchedItems(panel).map((item) => norm(item.textContent));
    expect(items.length).toBeLessThanOrEqual(50);
    const key = items.join("\n");
    if (!pages.has(key)) pages.set(key, items);
    const inPanel = new Set(conflictLinks(panel));
    for (const href of conflictLinks()) {
      if (seen.has(href)) continue;
      seen.add(href);
      if (seen.size > 60) throw new Error("Too many /conflicts links to walk");
      queue.push({ href, paging: inPanel.has(href) });
    }
  }
  return [...pages.values()];
}

function note(): HTMLElement {
  const heading = screen
    .getAllByRole("heading")
    .find((each) => /how conflicts are decided/i.test(norm(each.textContent)));
  if (!heading) throw new Error('No heading "How conflicts are decided"');
  const block = heading.closest<HTMLElement>("section, aside");
  if (!block) {
    throw new Error("The note's heading is not inside a <section> or <aside>");
  }
  return block;
}

afterEach(() => {
  cleanup();
  state.failure = undefined;
});

describe("criterion 7: three tabs with counts", () => {
  it("renders one h1 and three tabs, one per kind", async () => {
    await openPage(loadFixture());
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(norm(headings[0]?.textContent)).toMatch(/conflicts/i);
    expect(tabs()).toHaveLength(3);
    for (const kind of KINDS) expect(tabFor(kind)).toBeDefined();
    expect(
      tabs().filter((tab) => tab.getAttribute("aria-selected") === "true"),
    ).toHaveLength(1);
    expect(activePanel()).toBeDefined();
  });

  it("each tab's count is the number of cafes having that kind in computeConflicts(fixture)", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    for (const kind of KINDS) {
      expect(countOn(kind), kind).toBe(cafesWithKind(fixture, kind).length);
    }
    expect(countOn("attribute_disagreement")).toBe(7);
    expect(countOn("identity_doubt")).toBe(12);
    expect(countOn("newer_contradicts_older")).toBe(7);
  });

  it("counts cafes, not disagreements, mentions or reviews", async () => {
    // One cafe: two attributes in dispute, three low mentions, four reviews.
    const base = splitDataset("outlets", [
      { value: "few", quote: "q1", published_at: "2025-01-01T00:00:00Z" },
      { value: "none", quote: "q2", published_at: "2026-01-01T00:00:00Z" },
      { value: "many", quote: "q3", published_at: "2024-01-01T00:00:00Z" },
    ]);
    const mentions = base.mentions.map((mention, index) => ({
      ...mention,
      match_score: mention.cafe_id === 900 ? 31.58 : mention.match_score,
      attributes: {
        ...mention.attributes,
        wifi: {
          value: index % 2 === 0 ? "slow" : "fast",
          evidence: null,
          locator: null,
        },
      },
    }));
    const dataset: Dataset = {
      ...base,
      mentions,
      matchReviews: [1, 2, 3, 4].map((id) => ({
        id,
        source: "overture",
        source_id: `ovt-${id}`,
        candidate_cafe_id: 900,
        score: 60,
        reasons: { rule: "review_ambiguous" },
        status: "pending",
      })),
    };
    expect(
      computeConflicts(dataset).byCafe.get(900)?.disagreements,
    ).toHaveLength(2);
    await openPage(dataset);
    for (const kind of KINDS) {
      expect(countOn(kind), kind).toBe(1);
      expect(listedIds(await showTab(kind)), kind).toEqual([900]);
    }
  });

  it("a dataset with no conflict at all shows three zeros and no cafe", async () => {
    const dataset = makeDataset({
      cafeCount: 6,
      mentions: [],
      matchReviews: [],
    });
    await openPage(dataset);
    for (const kind of KINDS) {
      expect(countOn(kind), kind).toBe(0);
      const panel = await showTab(kind);
      expect(listedIds(panel)).toEqual([]);
      expect(unmatchedItems(panel)).toEqual([]);
      expect(words(panel)).not.toMatch(RAW_VALUE);
    }
  });

  it("a kind held by one cafe only: the other tabs stay at zero", async () => {
    await openPage(doubtDataset({ mentions: [{ match_score: 54.55 }] }));
    expect(countOn("identity_doubt")).toBe(1);
    expect(countOn("attribute_disagreement")).toBe(0);
    expect(countOn("newer_contradicts_older")).toBe(0);
  });

  it("a same-date disagreement counts under attribute disagreement only", async () => {
    const same = "2026-03-01T10:00:00+00:00";
    const dataset = splitDataset("outlets", [
      { value: "few", quote: "q1", published_at: same },
      { value: "none", quote: "q2", published_at: same },
    ]);
    await openPage(dataset);
    expect(countOn("attribute_disagreement")).toBe(1);
    expect(countOn("newer_contradicts_older")).toBe(0);
    expect(listedIds(await showTab("newer_contradicts_older"))).toEqual([]);
  });
});

describe("criterion 7: each tab lists the affected cafes, linking to the detail page", () => {
  it.each(KINDS)(
    "the %s tab links to /admin/cafes/<id> for exactly the cafes of that kind, once each",
    async (kind) => {
      const fixture = loadFixture();
      await openPage(fixture);
      const panel = await showTab(kind);
      const ids = listedIds(panel);
      expect([...ids].sort((a, b) => a - b)).toEqual(
        cafesWithKind(fixture, kind),
      );
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) {
        const name = fixture.cafes.find((cafe) => cafe.id === id)?.name ?? "";
        const item = cafeItem(panel, id);
        const link = cafeLinks(item)[0];
        expect(norm(link?.textContent)).toContain(norm(name));
        // The one-line summary: something beside the name.
        expect(norm(item.textContent).length).toBeGreaterThan(
          norm(link?.textContent).length,
        );
        expect(cafeLinks(item)).toHaveLength(1);
      }
      expect(words(panel)).not.toMatch(RAW_VALUE);
      expect(words(panel)).not.toMatch(RAW_REASON);
    },
  );

  it("the attribute-disagreement summary of each cafe names the attribute in dispute", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    const panel = await showTab("attribute_disagreement");
    for (const cafe of computeConflicts(fixture).byCafe.values()) {
      for (const found of cafe.disagreements) {
        expect(
          shows(cafeItem(panel, cafe.cafe_id), found.attribute),
          `cafe ${cafe.cafe_id} ${found.attribute}`,
        ).toBe(true);
      }
    }
    expect(shows(cafeItem(panel, 739), "outlets")).toBe(true);
  });

  it("the newer-contradicts-older summary of each cafe names the attribute", async () => {
    const fixture = loadFixture();
    await openPage(fixture);
    const panel = await showTab("newer_contradicts_older");
    for (const cafe of computeConflicts(fixture).byCafe.values()) {
      for (const dated of cafe.newerOlder) {
        expect(
          shows(cafeItem(panel, cafe.cafe_id), dated.attribute),
          `cafe ${cafe.cafe_id} ${dated.attribute}`,
        ).toBe(true);
      }
    }
  });

  it("cafe 568 is listed under identity doubt only; cafe 1201 under the two attribute kinds only", async () => {
    await openPage(loadFixture());
    expect(listedIds(await showTab("identity_doubt"))).toContain(568);
    expect(listedIds(await showTab("identity_doubt"))).not.toContain(1201);
    expect(listedIds(await showTab("attribute_disagreement"))).not.toContain(
      568,
    );
    expect(listedIds(await showTab("attribute_disagreement"))).toContain(1201);
    expect(listedIds(await showTab("newer_contradicts_older"))).toContain(1201);
  });

  it("a cafe name with markup, accents or an ampersand is shown as text", async () => {
    const name = '<img src=x onerror="alert(1)"> Café & <b>Bar</b>';
    const base = doubtDataset({ mentions: [{ match_score: 18.18 }] });
    const dataset: Dataset = {
      ...base,
      cafes: base.cafes.map((cafe) =>
        cafe.id === 900 ? { ...cafe, name } : cafe,
      ),
    };
    await openPage(dataset);
    const panel = await showTab("identity_doubt");
    expect(document.querySelector("img, script, b")).toBeNull();
    expect(norm(cafeItem(panel, 900).textContent)).toContain(name);
    expect(norm(panel.textContent)).not.toContain("&amp;");
  });

  it("ids that share digits are listed as themselves (7, 73, 739)", async () => {
    const dataset = makeDataset({
      cafes: [7, 73, 739, 7390].map((id) =>
        cafeRow({ id, name: `CAFE ${id}` }),
      ),
      mentions: [
        mentionRow({ id: 1, cafe_id: 73, match_score: 45.16 }),
        mentionRow({ id: 2, cafe_id: 7390, match_score: 50 }),
      ],
      matchReviews: [],
    });
    await openPage(dataset);
    const ids = listedIds(await showTab("identity_doubt"));
    expect([...ids].sort((a, b) => a - b)).toEqual([73, 7390]);
  });

  it("a conflict on a cafe that is not in the dataset does not break the page", async () => {
    const dataset = makeDataset({
      cafes: [cafeRow({ id: 1, name: "ONLY CAFE" })],
      mentions: [
        mentionRow({ id: 1, cafe_id: 999, match_score: 18.18 }),
        mentionRow({ id: 2, cafe_id: 1, match_score: 31.58 }),
      ],
      matchReviews: [],
    });
    await openPage(dataset);
    const panel = await showTab("identity_doubt");
    expect(listedIds(panel)).toContain(1);
    expect(words(panel)).not.toMatch(RAW_VALUE);
  });
});

describe("criterion 7: the unmatched-mentions list", () => {
  it('the identity-doubt tab has an "Unmatched mentions" heading; the other tabs have no such list', async () => {
    await openPage(loadFixture());
    for (const kind of [
      "attribute_disagreement",
      "newer_contradicts_older",
    ] as const) {
      const panel = await showTab(kind);
      expect(unmatchedItems(panel)).toEqual([]);
      expect(norm(panel.textContent)).not.toMatch(/unmatched mentions/i);
    }
    const panel = await showTab("identity_doubt");
    expect(
      within(panel)
        .getAllByRole("heading")
        .filter((each) => /unmatched mentions/i.test(norm(each.textContent))),
    ).toHaveLength(1);
  });

  it("its length equals unmatchedMentions.length on the fixture (28, all on the first page), in that order", async () => {
    const fixture = loadFixture();
    const expected = unmatchedOf(fixture);
    expect(expected).toHaveLength(28);
    await openPage(fixture);
    const panel = await showTab("identity_doubt");
    const items = unmatchedItems(panel);
    expect(items).toHaveLength(expected.length);
    expected.forEach((mention, index) => {
      expect(norm(items[index]?.textContent), `item ${index}`).toContain(
        norm(mention.raw_name),
      );
    });
    // The total is written out, not left to be counted.
    expect(words(panel)).toMatch(/(?<![\d.])28(?!\d|\.\d)/);
  });

  it("sweep: every fixture item shows the raw name, score, rule, candidates and a source link", async () => {
    const fixture = loadFixture();
    const expected = unmatchedOf(fixture);
    await openPage(fixture);
    const items = unmatchedItems(await showTab("identity_doubt"));
    const wrong: string[] = [];
    expected.forEach((mention, index) => {
      const item = items[index];
      const at = `mention ${mention.id}`;
      if (!item) {
        wrong.push(`${at}: no item`);
        return;
      }
      const text = norm(item.textContent);
      if (!text.includes(norm(mention.raw_name))) wrong.push(`${at}: no name`);
      if (!text.includes(`${mention.match_score} / 100`)) {
        wrong.push(`${at}: no score "${mention.match_score} / 100"`);
      }
      // Task 195: the rule is shown by its plain-words label.
      if (!text.includes(ruleLabel(mention.match_reasons.rule)))
        wrong.push(`${at}: no rule label`);
      for (const candidate of mention.match_candidates ?? []) {
        if (!text.includes(norm(candidate.name))) {
          wrong.push(`${at}: no candidate ${candidate.name}`);
        }
      }
      const url = urlOf(fixture, mention);
      if (url === null || !linksTo(item, url)) wrong.push(`${at}: no link`);
      if (sourceLinks(item).length !== 1) wrong.push(`${at}: not one link`);
      if (RAW_VALUE.test(words(item))) wrong.push(`${at}: raw value`);
      if (RAW_REASON.test(words(item))) wrong.push(`${at}: raw reason name`);
      if (/0\.\d+ \/ 1(?!\d)|%/.test(text)) wrong.push(`${at}: rescaled score`);
    });
    expect(wrong).toEqual([]);
    for (const link of sourceLinks(document)) {
      expect(link.getAttribute("href")).toMatch(/^https?:\/\//);
    }
  });

  it("leaves out unmatched mentions that have no doubt reason (92, 206, 224, 551)", async () => {
    const fixture = loadFixture();
    const listed = new Set(
      computeConflicts(fixture).unmatchedMentions.map(
        (each) => each.mention_id,
      ),
    );
    for (const id of [92, 206, 224, 551]) expect(listed.has(id)).toBe(false);
    await openPage(fixture);
    const text = unmatchedItems(await showTab("identity_doubt"))
      .map((item) => norm(item.textContent))
      .join("\n");
    for (const name of ["Slate Cafe", "Frame Cafe", "Smør Bakery"]) {
      expect(text).not.toContain(name);
    }
    expect(text).toContain("Mushtari Cafe");
  });

  it.each([
    [0, 1],
    [1, 1],
    [49, 1],
    [50, 1],
    [51, 2],
    [120, 3],
    [275, 6],
  ])(
    "%i unmatched mentions are paged 50 at a time over %i page(s), each mention on one of them",
    async (count, pageCount) => {
      const dataset = unmatchedDataset(count);
      expect(computeConflicts(dataset).unmatchedMentions).toHaveLength(count);
      await openPage(dataset);
      const first = unmatchedItems(await showTab("identity_doubt"));
      expect(first).toHaveLength(Math.min(count, 50));
      first.forEach((item, index) => {
        expect(norm(item.textContent)).toContain(unmatchedName(index));
      });
      if (count > 0) {
        expect(words(activePanel())).toMatch(
          new RegExp(`(?<![\\d.])${count}(?!\\d|\\.\\d)`),
        );
      }
      expect(words(activePanel())).not.toMatch(RAW_VALUE);

      const pages = (await walkUnmatchedPages(dataset)).filter(
        (page) => page.length > 0,
      );
      expect(pages).toHaveLength(count === 0 ? 0 : pageCount);
      const all = pages.flat();
      expect(all).toHaveLength(count);
      for (let index = 0; index < count; index += 1) {
        const name = unmatchedName(index);
        expect(
          all.filter((text) => text.includes(name)),
          name,
        ).toHaveLength(1);
      }
      const sizes = pages.map((page) => page.length).sort((a, b) => b - a);
      expect(sizes).toEqual(
        Array.from({ length: pages.length }, (_, index) =>
          Math.min(50, count - 50 * index),
        ),
      );
    },
  );

  it("each item on a later page has its own source link", async () => {
    const dataset = unmatchedDataset(120);
    await openPage(dataset);
    await showTab("identity_doubt");
    const onward = conflictLinks();
    expect(onward.length).toBeGreaterThan(0);
    let later = 0;
    for (const href of onward) {
      cleanup();
      await openPage(dataset, paramsOf(href));
      const items = unmatchedItems(await showTab("identity_doubt"));
      for (const item of items) {
        const number = /no\.(\d{3})/.exec(norm(item.textContent))?.[1] ?? "";
        expect(linksTo(item, `https://example.test/unmatched/${number}`)).toBe(
          true,
        );
        if (Number(number) > 50) later += 1;
      }
    }
    expect(later).toBeGreaterThan(0);
  });

  it("a page number that is missing, past the end or not a number renders a valid page", async () => {
    const dataset = unmatchedDataset(120);
    await openPage(dataset);
    await showTab("identity_doubt");
    const hrefs = conflictLinks();
    expect(hrefs.length).toBeGreaterThan(0);
    // Whatever the paging parameter is called, it is the one holding a number.
    const numeric = new Set<string>();
    for (const href of hrefs) {
      for (const [key, value] of Object.entries(paramsOf(href))) {
        if (typeof value === "string" && /^\d+$/.test(value)) numeric.add(key);
      }
    }
    expect(numeric.size).toBeGreaterThan(0);
    const base = paramsOf(hrefs[0] ?? "/conflicts?");
    for (const key of numeric) {
      for (const bad of ["999", "0", "-3", "abc", "1.5", "", "2abc", "９"]) {
        cleanup();
        await openPage(dataset, { ...base, [key]: bad });
        const items = unmatchedItems(await showTab("identity_doubt"));
        expect(items.length, `${key}=${bad}`).toBeGreaterThan(0);
        expect(items.length).toBeLessThanOrEqual(50);
        expect(words(activePanel())).not.toMatch(RAW_VALUE);
      }
      cleanup();
      await openPage(dataset, { ...base, [key]: ["2", "3"] });
      expect(
        unmatchedItems(await showTab("identity_doubt")).length,
      ).toBeGreaterThan(0);
    }
  });

  it("unknown parameters are ignored", async () => {
    const fixture = loadFixture();
    await openPage(fixture, {
      foo: "bar",
      tab: "<script>alert(1)</script>",
      kind: "__proto__",
      page: "abc",
    });
    expect(document.querySelector("script")).toBeNull();
    expect(countOn("identity_doubt")).toBe(12);
    expect(unmatchedItems(await showTab("identity_doubt"))).toHaveLength(28);
  });

  it("awkward mentions: no score, no candidates, a legacy candidate, markup, no usable link", async () => {
    const dataset = makeDataset({
      cafes: [cafeRow({ id: 1, name: "QUIET CAFE" })],
      documents: [
        documentRow({ id: 1, url: "javascript:alert(1)" }),
        documentRow({ id: 2, url: null }),
        documentRow({ id: 3, url: "https://example.test/ok?a=1&b=2#c" }),
      ],
      mentions: [
        mentionRow({
          id: 1,
          document_id: 1,
          cafe_id: null,
          raw_name: '<img src=x onerror="alert(1)"> & <b>Bold</b>',
          match_score: null,
          match_candidates: null,
          match_reasons: { rule: "review_no_candidates" },
        }),
        mentionRow({
          id: 2,
          document_id: 2,
          cafe_id: null,
          raw_name:
            "The Concrete Jungle - Coffee & Plant Shop (longest raw name)",
          match_score: 0,
          match_candidates: [],
        }),
        mentionRow({
          id: 3,
          document_id: 3,
          cafe_id: null,
          raw_name: "Smør Bakery",
          match_score: 87.5,
          match_reasons: { rule: "review_no_hint" },
          match_candidates: [
            { cafe_id: 2010, name: "THE CONCRETE JUNGLE", reason: "legacy" },
            {
              cafe_id: 11,
              name: "Mae Mae Café & Plant Shop",
              name_score: 87.5,
            },
            { cafe_id: 12, name: "T Shop", name_score: 80, distance_m: null },
          ],
        }),
        mentionRow({
          id: 4,
          document_id: 999,
          cafe_id: null,
          raw_name: "   ",
          match_score: 0,
        }),
      ],
      matchReviews: [],
    });
    expect(computeConflicts(dataset).unmatchedMentions).toHaveLength(4);
    await openPage(dataset);
    const items = unmatchedItems(await showTab("identity_doubt"));
    expect(items).toHaveLength(4);
    expect(document.querySelector("img, script, b")).toBeNull();
    expect(norm(items[0]?.textContent)).toContain(
      '<img src=x onerror="alert(1)"> & <b>Bold</b>',
    );
    expect(norm(items[0]?.textContent)).not.toMatch(/(null|NaN) \/ 100/);
    expect(norm(items[1]?.textContent)).toContain("0 / 100");
    expect(norm(items[2]?.textContent)).toContain("87.5 / 100");
    expect(norm(items[2]?.textContent)).toContain("Mae Mae Café & Plant Shop");
    expect(norm(items[2]?.textContent)).toContain("THE CONCRETE JUNGLE");
    expect(
      linksTo(items[2] as HTMLElement, "https://example.test/ok?a=1&b=2#c"),
    ).toBe(true);
    for (const index of [0, 1, 3]) {
      expect(sourceLinks(items[index] as HTMLElement)).toEqual([]);
    }
    for (const item of items) expect(words(item)).not.toMatch(RAW_VALUE);
    for (const anchor of Array.from(document.querySelectorAll("a"))) {
      expect(anchor.getAttribute("href") ?? "").not.toMatch(
        /^\s*(javascript|data|vbscript):|^\s*$|null|undefined/i,
      );
    }
  });
});

describe('criterion 8: the "How conflicts are decided" note', () => {
  it("shows the 80 threshold, the 0 to 100 scale and the 10 point gap", async () => {
    await openPage(loadFixture());
    const text = words(note());
    expect(LOW_MATCH_SCORE).toBe(80);
    expect(CLOSE_CANDIDATE_GAP).toBe(10);
    expect(text).toMatch(/(?<![\d.])80(?![\d.]\d|\d)/);
    expect(text).toMatch(/(?<![\d.])10(?![\d.]\d|\d)/);
    expect(text).toMatch(/(?<![\d.])100(?![\d.]\d|\d)/);
    expect(text).not.toMatch(/0\.8(?!\d)|80\s*%/);
  });

  it("names every comparable attribute read from config.ts", async () => {
    await openPage(loadFixture());
    const block = note();
    expect(COMPARABLE_ATTRIBUTES.length).toBeGreaterThan(10);
    for (const attribute of COMPARABLE_ATTRIBUTES) {
      expect(shows(block, attribute), attribute).toBe(true);
    }
    expect(words(block)).not.toMatch(RAW_VALUE);
  });

  it("is on the page whichever tab is open, and whatever the data", async () => {
    await openPage(loadFixture());
    for (const kind of KINDS) {
      await showTab(kind);
      expect(shows(note(), "wifi_password_required")).toBe(true);
    }
    cleanup();
    await openPage(
      makeDataset({ cafeCount: 3, mentions: [], matchReviews: [] }),
    );
    expect(words(note())).toMatch(/(?<![\d.])80(?![\d.]\d|\d)/);
  });
});

describe("spec: a data source problem on /conflicts", () => {
  it("reaches the owner as the error's message, from the page or from the error page", async () => {
    const problem = new Error(
      'CAFE_DATA_SOURCE is "nowhere", which is not a known source.',
    );
    problem.name = "DataSourceError";
    state.failure = problem;
    let text: string;
    try {
      const view = render(await pageFor(loadFixture()));
      text = norm(view.container.textContent);
    } catch (error) {
      // Left to `src/app/error.tsx`, which shows a DataSourceError's message.
      expect(error).toBe(problem);
      return;
    }
    expect(text).toContain('CAFE_DATA_SOURCE is "nowhere"');
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("any other failure is not swallowed", async () => {
    state.failure = new TypeError("something else broke");
    await expect(pageFor(loadFixture())).rejects.toThrow(
      "something else broke",
    );
  });
});
