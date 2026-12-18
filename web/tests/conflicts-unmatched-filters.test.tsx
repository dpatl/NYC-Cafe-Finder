// @vitest-environment jsdom
//
// Task 165: filter and sort controls on the "Unmatched mentions" list of
// `/conflicts` (acceptance criteria 1 to 8; criterion 7's mocked `ruleLabel`
// is in `conflicts-unmatched-rule-label.test.tsx`, which replaces the
// wording module for its whole file).
//
// Everything is tested through the page (`src/app/conflicts/page.tsx`), as
// `tests/conflicts-page.test.tsx` does. What these tests rely on, beyond that
// file's contract:
// - The list is `section#unmatched-mentions`; each row is one
//   `li[data-testid=unmatched-mention]` showing "mention #<id>" and its score
//   as "<n> / 100" (or "not recorded").
// - Its count line is the smallest element in the section whose text holds
//   "matched to no cafe" (or a "No mention ..." message).
// - The controls are one `<form method="get" action="/conflicts">` above the
//   rows, named and valued as the spec says.
// - Previous/Next are links whose text is "Previous"/"Next".
//
// The reference for which rows show and in what order is the task 163
// library (`tests/helpers/unmatched-filters.ts`), never a restated rule.
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ruleLabel } from "@/components/conflicts/wording";
import { makeDataset } from "@/lib/data/testing";
import type { Dataset } from "@/lib/data/types";
import type { SearchParams } from "./helpers/cafe-sample";
import { norm, precedes, words } from "./helpers/conflicts";
import { cafeRow, loadFixture } from "./helpers/rows";
import {
  FIRST_RULE,
  SECOND_RULE,
  expectedList,
  liveShapedDataset,
  twoRuleDataset,
  type ListChoice,
} from "./helpers/unmatched-filters";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  search: "",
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
    useRouter: () => router,
    usePathname: () => "/conflicts",
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

type ConflictsPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement>;

afterEach(() => {
  cleanup();
});

async function openPage(dataset: Dataset, params: SearchParams = {}) {
  cleanup();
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
  return render(
    await (page as ConflictsPage)({ searchParams: Promise.resolve(params) }),
  );
}

/** Opens `/conflicts?<query>` (a query string, as a browser would send it). */
async function openQuery(dataset: Dataset, query: string) {
  const params: SearchParams = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const before = params[key];
    params[key] =
      before === undefined
        ? value
        : Array.isArray(before)
          ? [...before, value]
          : [before, value];
  }
  return openPage(dataset, params);
}

const fixture = loadFixture();

function section(): HTMLElement {
  const found = document.getElementById("unmatched-mentions");
  if (!found) throw new Error("No section#unmatched-mentions");
  return found;
}

function items(): HTMLElement[] {
  return Array.from(
    section().querySelectorAll<HTMLElement>(
      '[data-testid="unmatched-mention"]',
    ),
  );
}

function shownIds(): number[] {
  return items().map((item) => {
    const found = /mention #(\d+)/.exec(norm(item.textContent));
    if (!found) throw new Error(`No "mention #id" in ${item.textContent}`);
    return Number(found[1]);
  });
}

/** The score a row shows, or null for "not recorded". */
function shownScore(item: HTMLElement): number | null {
  const found = /(\d+(?:\.\d+)?) \/ 100/.exec(norm(item.textContent));
  return found ? Number(found[1]) : null;
}

/** The count line: the smallest element of the section naming the total. */
function countLine(): string {
  const candidates = Array.from(
    section().querySelectorAll<HTMLElement>("p, div, span"),
  ).filter(
    (element) =>
      element.querySelector('[data-testid="unmatched-mention"]') === null &&
      element.querySelector("form, select") === null &&
      /matched to no cafe|^no mention/i.test(norm(element.textContent)),
  );
  candidates.sort(
    (a, b) => norm(a.textContent).length - norm(b.textContent).length,
  );
  const line = candidates[0];
  if (!line) throw new Error("No count line in the unmatched section");
  return norm(line.textContent);
}

function filterForm(): HTMLFormElement | null {
  const rule = document.querySelector('select[name="rule"]');
  return rule?.closest("form") ?? null;
}

function form(): HTMLFormElement {
  const found = filterForm();
  if (!found) throw new Error('No form holding select[name="rule"]');
  return found;
}

function select(name: string): HTMLSelectElement {
  const found = form().querySelector<HTMLSelectElement>(
    `select[name="${name}"]`,
  );
  if (!found) throw new Error(`No select[name="${name}"] in the form`);
  return found;
}

function hideBox(): HTMLInputElement {
  const found = form().querySelector<HTMLInputElement>(
    'input[type="checkbox"][name="hide"]',
  );
  if (!found) throw new Error('No checkbox named "hide" in the form');
  return found;
}

function options(name: string): { value: string; text: string }[] {
  return Array.from(select(name).options).map((option) => ({
    value: option.value,
    text: norm(option.textContent),
  }));
}

function link(text: RegExp): HTMLAnchorElement | undefined {
  return Array.from(
    section().querySelectorAll<HTMLAnchorElement>("a[href]"),
  ).find((anchor) => text.test(norm(anchor.textContent)));
}

function hrefOf(text: RegExp): string {
  const found = link(text);
  if (!found) throw new Error(`No link ${text} in the unmatched section`);
  return found.getAttribute("href") ?? "";
}

/** The query the form would send now, as a browser builds it. */
function submitted(): string {
  const data = new FormData(form());
  const params = new URLSearchParams();
  for (const [key, value] of data) params.append(key, String(value));
  return params.toString();
}

function choose(name: string, value: string) {
  const element = select(name);
  element.value = value;
  expect(element.value, `${name} accepts ${value}`).toBe(value);
}

// ---------------------------------------------------------------------------

describe("criterion 1: rule and source filters on the fixture", () => {
  it("rule=review_no_hint&source=video renders 10 rows and '10 of 28 mentions'", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&rule=review_no_hint&source=video",
    );
    expect(items()).toHaveLength(10);
    expect(countLine()).toContain("10 of 28 mentions");
    expect(countLine()).toMatch(
      /^10 of 28 mentions matched to no cafe match these filters\.?$/,
    );
  });

  it("shows exactly the library's rows, in the listed order", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&rule=review_no_hint&source=video",
    );
    expect(shownIds()).toEqual(
      expectedList(fixture, { rule: "review_no_hint", source: "video" }).ids,
    );
  });

  it("a rule alone and a source alone filter too", async () => {
    await openQuery(fixture, "tab=identity_doubt&rule=review_no_hint");
    expect(items()).toHaveLength(13);
    expect(countLine()).toContain("13 of 28 mentions");
    await openQuery(fixture, "tab=identity_doubt&source=blog");
    expect(items()).toHaveLength(7);
    expect(countLine()).toContain("7 of 28 mentions");
  });

  it("one matching row still says 'of 28 mentions'", async () => {
    await openQuery(fixture, "tab=identity_doubt&rule=review_chain");
    expect(shownIds()).toEqual([418]);
    expect(countLine()).toMatch(/^1 of 28 mentions matched to no cafe/);
  });

  it("the first of repeated values counts (rule=review_no_hint&rule=review_chain)", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&rule=review_no_hint&rule=review_chain",
    );
    expect(items()).toHaveLength(13);
  });
});

describe("criterion 2: sort=score", () => {
  it("renders 28 rows, first mention #86, scores never increasing", async () => {
    await openQuery(fixture, "tab=identity_doubt&sort=score");
    const rows = items();
    expect(rows).toHaveLength(28);
    expect(shownIds()[0]).toBe(86);
    const scores = rows.map(shownScore);
    for (let index = 1; index < scores.length; index += 1) {
      expect(
        scores[index] ?? -1,
        `row ${index + 1} after ${scores[index - 1]}`,
      ).toBeLessThanOrEqual(scores[index - 1] ?? -1);
    }
  });

  it("keeps the unfiltered count line: sorting is not a filter", async () => {
    await openQuery(fixture, "tab=identity_doubt&sort=score");
    expect(countLine()).toContain("28 mentions matched to no cafe");
    expect(countLine()).not.toMatch(/ of 28|these filters/);
  });

  it("orders ties by mention id, as the library does", async () => {
    await openQuery(fixture, "tab=identity_doubt&sort=score");
    expect(shownIds()).toEqual(expectedList(fixture, { sort: "score" }).ids);
  });

  it("an unknown sort (SCORE, score2, empty) keeps the listed order", async () => {
    const listed = expectedList(fixture, {}).ids;
    for (const sort of ["SCORE", "score2", "", " score"]) {
      await openPage(fixture, { tab: "identity_doubt", sort });
      expect(shownIds(), `sort=${JSON.stringify(sort)}`).toEqual(listed);
    }
  });

  it("sort=as_listed is the listed order and the plain count line", async () => {
    await openQuery(fixture, "tab=identity_doubt&sort=as_listed");
    expect(shownIds()).toEqual(expectedList(fixture, {}).ids);
    expect(countLine()).toMatch(/^28 mentions matched to no cafe\.?$/);
  });
});

describe("criterion 3: hide=no_candidates", () => {
  it("shows '15 of 28' and no row with rule review_no_candidates", async () => {
    await openQuery(fixture, "tab=identity_doubt&hide=no_candidates");
    expect(countLine()).toContain("15 of 28");
    expect(items()).toHaveLength(15);
    for (const item of items()) {
      expect(norm(item.textContent)).not.toContain("review_no_candidates");
    }
  });

  it("keeps review_no_hint rows that have no candidate (it goes by rule)", async () => {
    await openQuery(fixture, "tab=identity_doubt&hide=no_candidates");
    // Mentions 78 and 84 are review_no_hint with an empty candidate list.
    expect(shownIds()).toEqual(expect.arrayContaining([78, 84]));
  });

  it("any other hide value (yes, NO_CANDIDATES, empty, 1) hides nothing", async () => {
    for (const hide of ["yes", "NO_CANDIDATES", "", "1", "no_candidates "]) {
      await openPage(fixture, { tab: "identity_doubt", hide });
      expect(items(), `hide=${JSON.stringify(hide)}`).toHaveLength(28);
      expect(countLine()).toMatch(/^28 mentions matched to no cafe\.?$/);
    }
  });

  it("combines with rule and source (AND)", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&source=reddit&hide=no_candidates",
    );
    expect(shownIds()).toEqual(
      expectedList(fixture, { source: "reddit", hideNoCandidates: true }).ids,
    );
    expect(items()).toHaveLength(4);
    expect(countLine()).toContain("4 of 28");
  });
});

describe("criterion 4: filters that leave no row", () => {
  const query = "tab=identity_doubt&rule=review_address_conflict&source=video";

  it("renders no row and no card", async () => {
    await openQuery(fixture, query);
    expect(items()).toHaveLength(0);
    expect(section().querySelector('[data-slot="card"]')).toBeNull();
    expect(section().querySelector("ul, ol")).toBeNull();
  });

  it('says "No mention matches these filters."', async () => {
    await openQuery(fixture, query);
    expect(words(section())).toContain("No mention matches these filters.");
    expect(words(section())).not.toContain(
      "No mention is left without a cafe and in doubt.",
    );
  });

  it('has a "Clear filters" link to /conflicts?tab=identity_doubt#unmatched-mentions', async () => {
    await openQuery(fixture, query);
    expect(hrefOf(/^clear filters$/i)).toBe(
      "/conflicts?tab=identity_doubt#unmatched-mentions",
    );
  });

  it("following Clear filters shows all 28 again", async () => {
    await openQuery(fixture, query);
    const href = hrefOf(/^clear filters$/i);
    await openQuery(fixture, new URL(href, "http://x.test").search.slice(1));
    expect(items()).toHaveLength(28);
    expect(countLine()).toMatch(/^28 mentions matched to no cafe\.?$/);
  });

  it("keeps the controls on screen, with the chosen values, so they can be changed", async () => {
    await openQuery(fixture, query);
    expect(select("rule").value).toBe("review_address_conflict");
    expect(select("source").value).toBe("video");
  });

  it("has no paging links", async () => {
    await openQuery(fixture, query);
    expect(link(/^(previous|next)$/i)).toBeUndefined();
  });

  it("an empty unfiltered list keeps the old message, not the filter one", async () => {
    const empty = makeDataset({
      cafes: [cafeRow({ id: 1 })],
      documents: [],
      mentions: [],
      matchReviews: [],
    });
    await openQuery(
      empty,
      "tab=identity_doubt&rule=review_no_hint&source=video",
    );
    expect(words(section())).toContain(
      "No mention is left without a cafe and in doubt.",
    );
    expect(words(section())).not.toContain("No mention matches these filters.");
    expect(link(/^clear filters$/i)).toBeUndefined();
  });
});

describe("criterion 5: a rule or source not in the list is ignored", () => {
  it("rule=review_street_conflict renders all 28 rows with 'All rules' selected", async () => {
    await openQuery(fixture, "tab=identity_doubt&rule=review_street_conflict");
    expect(items()).toHaveLength(28);
    expect(select("rule").value).toBe("");
    expect(norm(select("rule").selectedOptions[0]?.textContent)).toBe(
      "All rules",
    );
    expect(countLine()).toMatch(/^28 mentions matched to no cafe\.?$/);
  });

  it.each([
    ["a prefix of a rule", "review_no"],
    ["a rule with a suffix", "review_no_hint_x"],
    ["upper case", "REVIEW_NO_HINT"],
    ["mixed case", "Review_No_Hint"],
    ["leading space", " review_no_hint"],
    ["trailing space", "review_no_hint "],
    ["whitespace only", "   "],
    ["empty", ""],
    ["accented", "révïew_no_hint"],
    ["zero-width joiner inside", "review_no‍hint"],
    ["emoji", "review_no_hint☕"],
    ["a source type as rule", "video"],
    ["a reason name", "low_score"],
    ["a 65-character value", "r".repeat(65)],
  ])("rule = %s gives all 28 rows and 'All rules'", async (_label, rule) => {
    await openPage(fixture, { tab: "identity_doubt", rule });
    expect(items()).toHaveLength(28);
    expect(select("rule").value).toBe("");
    expect(countLine()).toMatch(/^28 mentions matched to no cafe\.?$/);
  });

  it.each([
    ["a source not in the data", "tiktok"],
    ["upper case", "VIDEO"],
    ["prefix", "vid"],
    ["a rule as source", "review_no_hint"],
    ["empty", ""],
  ])(
    "source = %s gives all 28 rows and 'All sources'",
    async (_label, source) => {
      await openPage(fixture, { tab: "identity_doubt", source });
      expect(items()).toHaveLength(28);
      expect(select("source").value).toBe("");
      expect(norm(select("source").selectedOptions[0]?.textContent)).toBe(
        "All sources",
      );
    },
  );

  it("a stale rule beside a valid source applies the source only", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&rule=review_street_conflict&source=video",
    );
    expect(items()).toHaveLength(11);
    expect(countLine()).toContain("11 of 28");
    expect(select("rule").value).toBe("");
    expect(select("source").value).toBe("video");
  });

  it("a stale rule is not written into the paging links", async () => {
    await openQuery(
      twoRuleDataset(),
      "tab=identity_doubt&rule=review_street_conflict&source=tiktok",
    );
    expect(hrefOf(/^next$/i)).toBe(
      "/conflicts?tab=identity_doubt&page=2#unmatched-mentions",
    );
  });

  it("a rule that exists among unmatched mentions but none in doubt is ignored", async () => {
    // Live: review_generic_name is unmatched but never in doubt.
    const dataset = liveShapedDataset();
    await openQuery(dataset, "tab=identity_doubt&rule=review_generic_name");
    expect(items()).toHaveLength(Math.min(50, expectedList(dataset, {}).total));
    expect(select("rule").value).toBe("");
    expect(options("rule").map((o) => o.value)).not.toContain(
      "review_generic_name",
    );
  });
});

describe("criterion 6: paging keeps the filters (120 + 10 synthetic mentions)", () => {
  const dataset = twoRuleDataset();
  const query = `tab=identity_doubt&rule=${FIRST_RULE}&sort=score&hide=no_candidates`;
  const expected = expectedList(dataset, {
    rule: FIRST_RULE,
    sort: "score",
    hideNoCandidates: true,
  });

  it("the reference has 120 of 130 rows (the dataset is as meant)", () => {
    expect(expected.ids).toHaveLength(120);
    expect(expected.total).toBe(130);
  });

  it("page 1 shows 50 rows and 'showing 1 to 50'", async () => {
    await openQuery(dataset, query);
    expect(items()).toHaveLength(50);
    expect(countLine()).toContain("showing 1 to 50");
    expect(countLine()).toMatch(
      /^120 of 130 mentions matched to no cafe match these filters, showing 1 to 50\.?$/,
    );
    expect(shownIds()).toEqual(expected.ids.slice(0, 50));
  });

  it("its Next link keeps rule, hide and sort in the fixed order", async () => {
    await openQuery(dataset, query);
    expect(hrefOf(/^next$/i)).toBe(
      `/conflicts?tab=identity_doubt&rule=${FIRST_RULE}&hide=no_candidates&sort=score&page=2#unmatched-mentions`,
    );
  });

  it("page 2's Previous link goes back to page 1 with the filters", async () => {
    await openQuery(dataset, `${query}&page=2`);
    expect(shownIds()).toEqual(expected.ids.slice(50, 100));
    expect(hrefOf(/^previous$/i)).toBe(
      `/conflicts?tab=identity_doubt&rule=${FIRST_RULE}&hide=no_candidates&sort=score#unmatched-mentions`,
    );
    expect(hrefOf(/^next$/i)).toBe(
      `/conflicts?tab=identity_doubt&rule=${FIRST_RULE}&hide=no_candidates&sort=score&page=3#unmatched-mentions`,
    );
  });

  it("page 3 shows rows 101 to 120", async () => {
    await openQuery(dataset, `${query}&page=3`);
    expect(items()).toHaveLength(20);
    expect(shownIds()).toEqual(expected.ids.slice(100, 120));
    expect(countLine()).toContain("showing 101 to 120");
  });

  it("a page past the end of the filtered list shows its last page", async () => {
    await openQuery(dataset, `${query}&page=9`);
    expect(shownIds()).toEqual(expected.ids.slice(100, 120));
  });

  it("following Next from page 1 walks 50, 50, 20 rows with no repeat", async () => {
    await openQuery(dataset, query);
    const seen: number[] = [...shownIds()];
    for (let step = 0; step < 2; step += 1) {
      const href = hrefOf(/^next$/i);
      expect(href.endsWith("#unmatched-mentions")).toBe(true);
      await openQuery(dataset, new URL(href, "http://x.test").search.slice(1));
      seen.push(...shownIds());
    }
    expect(seen).toEqual(expected.ids);
  });

  it("contradictory filters (the no-candidates rule, hidden) leave no row", async () => {
    await openQuery(
      dataset,
      `tab=identity_doubt&rule=${SECOND_RULE}&hide=no_candidates`,
    );
    expect(items()).toHaveLength(0);
    expect(words(section())).toContain("No mention matches these filters.");
    expect(link(/^(previous|next)$/i)).toBeUndefined();
  });

  it("hide alone keeps paging over the 120 left", async () => {
    await openQuery(dataset, "tab=identity_doubt&hide=no_candidates&page=3");
    expect(items()).toHaveLength(20);
    expect(countLine()).toContain("120 of 130 mentions");
    expect(countLine()).toContain("showing 101 to 120");
    expect(hrefOf(/^previous$/i)).toBe(
      "/conflicts?tab=identity_doubt&hide=no_candidates&page=2#unmatched-mentions",
    );
  });

  it("the source filter is kept by paging links too", async () => {
    await openQuery(dataset, "tab=identity_doubt&source=video");
    expect(hrefOf(/^next$/i)).toBe(
      "/conflicts?tab=identity_doubt&source=video&page=2#unmatched-mentions",
    );
  });

  it("with no filter the paging links are as before (no list params)", async () => {
    await openQuery(dataset, "tab=identity_doubt");
    expect(hrefOf(/^next$/i)).toBe(
      "/conflicts?tab=identity_doubt&page=2#unmatched-mentions",
    );
    expect(countLine()).toMatch(
      /^130 mentions matched to no cafe, showing 1 to 50\.?$/,
    );
  });
});

describe("criterion 7: the filter form", () => {
  it("is a GET form to /conflicts above the list, with a hidden tab input", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    const element = form();
    expect((element.getAttribute("method") ?? "").toLowerCase()).toBe("get");
    expect(element.getAttribute("action")).toBe("/conflicts");
    const tab = element.querySelector<HTMLInputElement>('input[name="tab"]');
    expect(tab?.type).toBe("hidden");
    expect(tab?.value).toBe("identity_doubt");
    const first = items()[0];
    expect(first).toBeDefined();
    expect(precedes(element, first as Node)).toBe(true);
    expect(section().contains(element) || precedes(element, section())).toBe(
      true,
    );
  });

  it("offers 'All rules' then the four fixture rules in facet order, each with its count", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    expect(options("rule")).toEqual([
      { value: "", text: "All rules" },
      // Task 194: the option text is ruleLabel(rule), the value the raw rule.
      {
        value: "review_no_candidates",
        text: `${ruleLabel("review_no_candidates")} (13)`,
      },
      { value: "review_no_hint", text: `${ruleLabel("review_no_hint")} (13)` },
      {
        value: "review_address_conflict",
        text: `${ruleLabel("review_address_conflict")} (1)`,
      },
      { value: "review_chain", text: `${ruleLabel("review_chain")} (1)` },
    ]);
  });

  it("offers 'All sources' then video, reddit, blog with their counts", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    const found = options("source");
    expect(found.map((o) => o.value)).toEqual(["", "video", "reddit", "blog"]);
    expect(found[0]?.text).toBe("All sources");
    expect(found[1]?.text).toMatch(/^video\b.*\(11\)$/);
    expect(found[2]?.text).toMatch(/^reddit\b.*\(10\)$/);
    expect(found[3]?.text).toMatch(/^blog\b.*\(7\)$/);
  });

  it("counts options over the unfiltered list, whatever is filtered", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&rule=review_chain&source=reddit&hide=no_candidates",
    );
    expect(options("rule").map((o) => o.text)).toEqual([
      "All rules",
      `${ruleLabel("review_no_candidates")} (13)`,
      `${ruleLabel("review_no_hint")} (13)`,
      `${ruleLabel("review_address_conflict")} (1)`,
      `${ruleLabel("review_chain")} (1)`,
    ]);
    expect(options("source").map((o) => o.value)).toEqual([
      "",
      "video",
      "reddit",
      "blog",
    ]);
    expect(options("source")[1]?.text).toMatch(/\(11\)$/);
  });

  it("has the hide checkbox, labelled 'Hide mentions with no candidates'", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    const box = hideBox();
    expect(box.value).toBe("no_candidates");
    expect(box.checked).toBe(false);
    const labels = Array.from(box.labels ?? []).map((l) => norm(l.textContent));
    expect(labels).toContain("Hide mentions with no candidates");
  });

  it("has the sort select: 'As listed' (as_listed) and 'Match score, highest first' (score)", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    expect(options("sort")).toEqual([
      { value: "as_listed", text: "As listed" },
      { value: "score", text: "Match score, highest first" },
    ]);
    expect(select("sort").value).toBe("as_listed");
  });

  it("has an Apply submit button and no field named page", async () => {
    await openQuery(fixture, "tab=identity_doubt&page=2");
    const buttons = Array.from(
      form().querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        'button, input[type="submit"]',
      ),
    ).filter(
      (button) =>
        (button.getAttribute("type") ?? "submit") === "submit" &&
        /^apply$/i.test(norm(button.textContent) || button.value),
    );
    expect(buttons).toHaveLength(1);
    expect(form().querySelector('[name="page"]')).toBeNull();
  });

  it("every control has an associated, visible label", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    const controls = Array.from(
      form().querySelectorAll<HTMLSelectElement | HTMLInputElement>(
        'select, input:not([type="hidden"])',
      ),
    );
    expect(controls.length).toBeGreaterThanOrEqual(4);
    for (const control of controls) {
      const labels = Array.from(control.labels ?? []);
      expect(labels.length, `label for ${control.name}`).toBeGreaterThan(0);
      for (const label of labels) {
        expect(
          norm(label.textContent),
          `label text of ${control.name}`,
        ).not.toBe("");
        expect(label.className).not.toMatch(/\bsr-only\b|\bhidden\b/);
      }
    }
  });

  it("preselects the current values", async () => {
    await openQuery(
      fixture,
      "tab=identity_doubt&rule=review_no_hint&source=video&hide=no_candidates&sort=score",
    );
    expect(select("rule").value).toBe("review_no_hint");
    expect(select("source").value).toBe("video");
    expect(hideBox().checked).toBe(true);
    expect(select("sort").value).toBe("score");
  });

  it("defaults to All rules, All sources, unchecked and As listed", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    expect(select("rule").value).toBe("");
    expect(select("source").value).toBe("");
    expect(hideBox().checked).toBe(false);
    expect(select("sort").value).toBe("as_listed");
  });

  it("submitting it (as a browser would) gives the chosen list on page 1", async () => {
    const dataset = twoRuleDataset();
    await openQuery(dataset, "tab=identity_doubt&page=3");
    choose("rule", FIRST_RULE);
    choose("sort", "score");
    hideBox().checked = true;
    const query = submitted();
    const sent = new URLSearchParams(query);
    expect(sent.get("tab")).toBe("identity_doubt");
    expect(sent.has("page")).toBe(false);
    await openQuery(dataset, query);
    expect(shownIds()).toEqual(
      expectedList(dataset, {
        rule: FIRST_RULE,
        sort: "score",
        hideNoCandidates: true,
      }).ids.slice(0, 50),
    );
    expect(countLine()).toContain("showing 1 to 50");
  });

  it("submitting the defaults gives the unfiltered list and plain count line", async () => {
    await openQuery(fixture, "tab=identity_doubt&rule=review_chain");
    choose("rule", "");
    await openQuery(fixture, submitted());
    expect(items()).toHaveLength(28);
    expect(countLine()).toMatch(/^28 mentions matched to no cafe\.?$/);
  });

  // Amended by task 194 (task 165 asserted ruleLabel(rule) === rule; rule
  // names now have plain-words labels, so the option shows the label).
  it("uses ruleLabel for the option text (the plain-words label, not the raw rule)", async () => {
    await openQuery(fixture, "tab=identity_doubt");
    for (const option of options("rule").slice(1)) {
      expect(option.text).toMatch(/ \(\d+\)$/);
      const label = option.text.replace(/ \(\d+\)$/, "");
      expect(label).toBe(ruleLabel(option.value));
      expect(label).not.toBe(option.value);
      expect(label).not.toContain("_");
    }
  });

  it("task 194 criterion 6: the review_no_hint option shows ruleLabel plus its count and keeps its raw value", async () => {
    await openQuery(fixture, "tab=identity_doubt&rule=review_no_hint");
    const option = options("rule").find((o) => o.value === "review_no_hint");
    expect(option).toBeDefined();
    expect(option?.text).toBe(`${ruleLabel("review_no_hint")} (13)`);
    expect(option?.text).not.toContain("review_no_hint");
    expect(select("rule").value).toBe("review_no_hint");
    expect(shownIds()).toHaveLength(13);
  });
});

describe("criterion 8: other tabs, and the unchanged rows", () => {
  it.each(["attribute_disagreement", "newer_contradicts_older"])(
    "the %s tab renders no filter form, even with list params",
    async (tab) => {
      await openQuery(
        fixture,
        `tab=${tab}&rule=review_no_hint&source=video&hide=no_candidates&sort=score`,
      );
      expect(filterForm()).toBeNull();
      expect(document.querySelector('select[name="rule"]')).toBeNull();
      expect(document.getElementById("unmatched-mentions")).toBeNull();
    },
  );

  it("no tab param (the default tab) renders no filter form", async () => {
    await openQuery(fixture, "rule=review_no_hint");
    expect(filterForm()).toBeNull();
  });

  it("each row still shows its raw rule in the Rule field", async () => {
    await openQuery(fixture, "tab=identity_doubt&rule=review_chain");
    expect(norm(items()[0]?.textContent)).toContain("review_chain");
  });
});

// ---------------------------------------------------------------------------
// Sweep over a dataset shaped like the live unmatched mentions.

describe("sweep: every filter and sort over the live-shaped data matches the library", () => {
  const dataset = liveShapedDataset();
  const base = expectedList(dataset, {});

  it("the live-shaped list is in doubt across 6 rules and 3 sources", () => {
    expect(base.facets.rules.map((f) => f.value).sort()).toEqual([
      "review_address_conflict",
      "review_ambiguous",
      "review_borough_only",
      "review_chain",
      "review_no_candidates",
      "review_no_hint",
    ]);
    expect(base.facets.sources.map((f) => f.value).sort()).toEqual([
      "blog",
      "reddit",
      "video",
    ]);
    expect(base.total).toBeGreaterThan(150);
  });

  it("for each rule, source, hide and sort, page 1 and the count line are right", async () => {
    const rules = [null, ...base.facets.rules.map((f) => f.value)];
    const sources = [null, ...base.facets.sources.map((f) => f.value)];
    for (const rule of rules) {
      for (const source of sources) {
        for (const hideNoCandidates of [false, true]) {
          for (const sort of ["as_listed", "score"] as const) {
            const choice: ListChoice = { rule, source, hideNoCandidates, sort };
            const want = expectedList(dataset, choice);
            const params: SearchParams = { tab: "identity_doubt" };
            if (rule !== null) params.rule = rule;
            if (source !== null) params.source = source;
            if (hideNoCandidates) params.hide = "no_candidates";
            if (sort === "score") params.sort = "score";
            await openPage(dataset, params);
            const label = JSON.stringify(params);
            expect(shownIds(), label).toEqual(want.ids.slice(0, 50));
            if (want.ids.length === 0) {
              expect(words(section()), label).toContain(
                "No mention matches these filters.",
              );
              continue;
            }
            const line = countLine();
            if (want.filtered) {
              expect(line, label).toMatch(
                new RegExp(
                  `^${want.ids.length} of ${want.total} mentions? matched to no cafe match these filters`,
                ),
              );
            } else {
              expect(line, label).toMatch(
                new RegExp(`^${want.total} mentions matched to no cafe`),
              );
              expect(line, label).not.toContain("these filters");
            }
            if (want.ids.length > 50) {
              expect(line, label).toContain("showing 1 to 50");
            } else {
              expect(line, label).not.toContain("showing");
            }
            if (hideNoCandidates) {
              for (const item of items()) {
                expect(norm(item.textContent), label).not.toContain(
                  "review_no_candidates",
                );
              }
            }
          }
        }
      }
    }
  }, 120_000);

  it("walking Next under sort=score shows every in-doubt mention once, scores never rising", async () => {
    await openQuery(dataset, "tab=identity_doubt&sort=score");
    const seen: number[] = [];
    const scores: (number | null)[] = [];
    for (let guard = 0; guard < 20; guard += 1) {
      seen.push(...shownIds());
      scores.push(...items().map(shownScore));
      const next = link(/^next$/i);
      if (!next) break;
      const href = next.getAttribute("href") ?? "";
      expect(
        new URLSearchParams(href.split("?")[1]?.split("#")[0]).get("sort"),
      ).toBe("score");
      await openQuery(dataset, new URL(href, "http://x.test").search.slice(1));
    }
    expect(seen).toEqual(expectedList(dataset, { sort: "score" }).ids);
    expect(new Set(seen).size).toBe(seen.length);
    // A null score ("not recorded") sorts last.
    expect(scores.at(-1)).toBeNull();
    const numeric = scores.filter((s): s is number => s !== null);
    for (let index = 1; index < numeric.length; index += 1) {
      expect(numeric[index]).toBeLessThanOrEqual(numeric[index - 1] ?? 0);
    }
  });

  it("a mention whose document is not in the data shows with no source filter, never under one", async () => {
    const missing = base.rows.find((row) => row.document === undefined);
    expect(missing, "the dataset holds such a mention").toBeDefined();
    const id = missing?.mention.id ?? -1;
    await openQuery(
      dataset,
      `tab=identity_doubt&rule=${missing?.mention.match_reasons.rule}`,
    );
    expect(shownIds()).toContain(id);
    for (const source of base.facets.sources.map((f) => f.value)) {
      await openPage(dataset, {
        tab: "identity_doubt",
        rule: missing?.mention.match_reasons.rule,
        source,
      });
      expect(shownIds(), source).not.toContain(id);
    }
  });
});
