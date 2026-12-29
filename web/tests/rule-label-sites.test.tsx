// @vitest-environment jsdom
//
// Task 195: the three places that show a match rule name it in plain words
// with `ruleLabel(rule)` (task 194, `src/components/conflicts/wording.ts`)
// and keep the raw name only as secondary text:
// - the "Rule" field of each unmatched mention on `/conflicts?tab=identity_doubt`
//   (`[data-testid="unmatched-mention"]`, the `<dd>` after `<dt>Rule</dt>`);
// - the "Rule" entry of each mention's match info on `/admin/cafes/<id>` (the same
//   `<dt>`/`<dd>` pair, outside the conflicts panel);
// - each pending review row in the Conflicts panel (the `<li>` holding
//   "review #<id>"; the row has no field label, so the whole row is the field).
//
// What the tests read as "main text" and "secondary":
// - main text: the field's text with every `.text-muted-foreground` element
//   taken out. A known rule's label must be in it, and must not sit inside a
//   `font-mono` element; the raw name must not be in it.
// - secondary: the raw name may appear only inside a `.text-muted-foreground`
//   element, or in a `title` attribute (which is not visible text).
// - the spec's default presentation (raw name in parentheses in a muted
//   `font-mono` span, and as the label element's `title`) has its own block.
// - a rule not in RULE_WORDS shows "Other match rule (<name>)" and the name
//   appears exactly once in the field's visible text (`textContent`).
//
// Real data: every live rule name (cafe_mentions.match_reasons.rule, live
// rows, and cafe_match_reviews.reasons.rule, pending with a candidate) was
// read on 2026-12-18; the 20 distinct names are all in KNOWN_RULES, so the
// sweeps run over KNOWN_RULES (23) and over the whole fixture.
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MentionMatchInfo } from "@/components/cafes/MentionMatchInfo";
import {
  KNOWN_RULES,
  RULE_WORDS,
  ruleLabel,
} from "@/components/conflicts/wording";
import { computeConflicts } from "@/lib/conflicts";
import type { Dataset, MatchReview, Mention } from "@/lib/data/types";
import type { SearchParams } from "./helpers/cafe-sample";
import {
  DOUBT_ID,
  doubtDataset,
  norm,
  unmatchedDataset,
} from "./helpers/conflicts";
import { loadFixture, mentionRow } from "./helpers/rows";
import { readWeb, walkWeb } from "./helpers/repo";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  dataset: undefined as unknown,
  search: "",
  path: "/conflicts",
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
    notFound: vi.fn(),
    useRouter: () => router,
    usePathname: () => state.path,
    useSearchParams: () => new URLSearchParams(state.search),
  };
});

afterEach(() => {
  cleanup();
});

// ---------------------------------------------------------------- pages

type ConflictsPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement>;

type DetailPage = (props: {
  params: Promise<{ id: string }>;
}) => Promise<ReactElement>;

/** Opens `/conflicts?tab=identity_doubt` over `dataset`. */
async function openUnmatched(dataset: Dataset): Promise<void> {
  cleanup();
  state.dataset = dataset;
  state.path = "/conflicts";
  state.search = "tab=identity_doubt";
  const page = (await import("@/app/conflicts/page")).default as unknown;
  render(
    await (page as ConflictsPage)({
      searchParams: Promise.resolve({ tab: "identity_doubt" }),
    }),
  );
}

/** Opens `/admin/cafes/<id>` over `dataset`. */
async function openCafe(dataset: Dataset, id: number): Promise<void> {
  cleanup();
  state.dataset = dataset;
  state.path = `/admin/cafes/${id}`;
  state.search = "";
  const page = (await import("@/app/admin/cafes/[id]/page")).default as unknown;
  render(
    await (page as DetailPage)({ params: Promise.resolve({ id: String(id) }) }),
  );
}

// ---------------------------------------------------------------- fields

const MUTED = ".text-muted-foreground";
const PANEL = '[data-testid="conflicts-panel"]';

/** The `<dd>` paired with the `<dt>` reading "Rule" inside `root`. */
function ruleDd(root: Element): HTMLElement {
  const dts = Array.from(root.querySelectorAll("dt")).filter(
    (dt) => norm(dt.textContent) === "Rule",
  );
  expect(dts, "one Rule label").toHaveLength(1);
  const dt = dts[0] as HTMLElement;
  let next = dt.nextElementSibling;
  while (next && next.tagName !== "DD") next = next.nextElementSibling;
  if (!next) throw new Error("No <dd> after <dt>Rule</dt>");
  return next as HTMLElement;
}

/** Every mention-info Rule field on a cafe page (outside the conflicts panel). */
function mentionRuleFields(): HTMLElement[] {
  return Array.from(document.querySelectorAll("dt"))
    .filter((dt) => norm(dt.textContent) === "Rule")
    .filter((dt) => dt.closest(PANEL) === null)
    .map((dt) => ruleDd(dt.parentElement as Element));
}

function unmatchedItems(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[data-testid="unmatched-mention"]'),
  );
}

/** The unmatched-mention Rule field of mention `id`. */
function unmatchedRuleField(id: number): HTMLElement {
  const item = unmatchedItems().find((each) =>
    norm(each.textContent).includes(`mention #${id}`),
  );
  if (!item) throw new Error(`No unmatched item for mention #${id}`);
  return ruleDd(item);
}

/** The review row of review `id` in the conflicts panel. */
function reviewRowField(id: number): HTMLElement {
  const panel = document.querySelector(PANEL);
  if (!panel) throw new Error("No conflicts panel");
  const rows = Array.from(panel.querySelectorAll<HTMLElement>("li")).filter(
    (li) =>
      new RegExp(`review #${id}(?!\\d)`).test(norm(li.textContent)) &&
      // the innermost li holding it
      !Array.from(li.querySelectorAll("li")).some((inner) =>
        new RegExp(`review #${id}(?!\\d)`).test(norm(inner.textContent)),
      ),
  );
  expect(rows, `one row for review #${id}`).toHaveLength(1);
  return rows[0] as HTMLElement;
}

/** The field's text with every muted element removed. */
function mainText(field: Element): string {
  const copy = field.cloneNode(true) as Element;
  if (copy.matches(MUTED)) return "";
  for (const muted of Array.from(copy.querySelectorAll(MUTED))) {
    muted.remove();
  }
  return norm(copy.textContent);
}

/** The field's visible text (title attributes are not part of it). */
function visibleText(field: Element): string {
  return norm(field.textContent);
}

function count(haystack: string, needle: string): number {
  if (needle === "") return 0;
  return haystack.split(needle).length - 1;
}

/** The innermost element in `field` whose text holds `text`. */
function innermostHolding(field: Element, text: string): Element | null {
  let found: Element | null = norm(field.textContent).includes(text)
    ? field
    : null;
  if (!found) return null;
  for (;;) {
    const child: Element | undefined = Array.from(found.children).find(
      (each: Element) => norm(each.textContent).includes(text),
    );
    if (!child) return found;
    found = child;
  }
}

/** Problems with a known rule's field, or [] when it reads as the spec says. */
function knownRuleProblems(field: Element, rule: string): string[] {
  const problems: string[] = [];
  const label = ruleLabel(rule);
  const main = mainText(field);
  if (!main.includes(label)) {
    problems.push(`main text "${main}" lacks the label "${label}"`);
  }
  if (main.includes(rule)) {
    problems.push(`raw "${rule}" is in the main text "${main}"`);
  }
  const holder = innermostHolding(field, label);
  if (holder?.closest(".font-mono")) {
    problems.push(`label "${label}" is set in font-mono`);
  }
  const titled = Array.from(field.querySelectorAll("[title]")).some(
    (each) => each.getAttribute("title")?.includes(rule) ?? false,
  );
  const inSecondary = Array.from(field.querySelectorAll(MUTED)).some((each) =>
    norm(each.textContent).includes(rule),
  );
  if (!titled && !inSecondary) {
    problems.push(`raw "${rule}" is neither secondary text nor a title`);
  }
  return problems;
}

/** Problems with a fallback rule's field. */
function fallbackProblems(field: Element, rule: string): string[] {
  const problems: string[] = [];
  const label = ruleLabel(rule);
  const text = visibleText(field);
  if (!text.includes(label)) {
    problems.push(`visible text "${text}" lacks "${label}"`);
  }
  const shown = rule.trim();
  if (shown !== "" && count(text, shown) !== 1) {
    problems.push(
      `"${shown}" appears ${count(text, shown)} times in "${text}", not once`,
    );
  }
  if (/\(\s*\)/.test(text)) problems.push(`empty parentheses in "${text}"`);
  return problems;
}

// ---------------------------------------------------------------- data

/** `unmatchedDataset(rules.length)` with mention i given rule i. */
function unmatchedWithRules(rules: readonly string[]): Dataset {
  const base = unmatchedDataset(rules.length);
  return {
    ...base,
    mentions: base.mentions.map((mention, index) => ({
      ...mention,
      match_reasons: { ...mention.match_reasons, rule: rules[index] as string },
    })),
  };
}

/** Cafe 900 with one pending review per rule (ids 70001...). */
function reviewsWithRules(rules: readonly string[]): Dataset {
  return doubtDataset({
    reviews: rules.map((rule) => ({ reasons: { rule } })),
  });
}

/** Cafe 900 with one mention per rule (ids 9200...). */
function mentionsWithRules(rules: readonly string[]): Dataset {
  return doubtDataset({
    mentions: rules.map((rule) => ({ match_reasons: { rule } })),
  });
}

const UNKNOWN = "some_new_rule";

/**
 * Rule names that are not in RULE_WORDS and must fall back: prefixes and
 * extensions of known names, other case, padding, Unicode, prototype keys,
 * markup, and a long name.
 */
const ODD_RULES: readonly string[] = [
  UNKNOWN,
  "review_no", // prefix of review_no_hint / review_no_candidates
  "review_no_hint_v2", // a known name as a prefix
  "REVIEW_NO_HINT", // other case
  "Review_No_Hint",
  "  review_no_hint  ", // padded: not an own key, shown trimmed
  "toString",
  "__proto__",
  "constructor",
  "règle_café", // accents
  "rule_☕_emoji",
  "cafe\u0301_combining", // combining acute
  "zero\u200bwidth", // zero-width space
  "<b>bold</b>",
  `long_${"x".repeat(200)}`,
];

// ---------------------------------------------------------------- 1

describe("criterion 1: unmatched mentions show ruleLabel as the Rule field's main text", () => {
  it("fixture: a review_no_hint mention shows ruleLabel('review_no_hint'), raw only muted or title", async () => {
    const fixture = loadFixture();
    const listed = new Set(
      computeConflicts(fixture).unmatchedMentions.map(
        (each) => each.mention_id,
      ),
    );
    const target = fixture.mentions.find(
      (mention) =>
        listed.has(mention.id) &&
        mention.match_reasons.rule === "review_no_hint",
    );
    expect(target, "a fixture unmatched review_no_hint mention").toBeDefined();
    await openUnmatched(fixture);
    const field = unmatchedRuleField((target as Mention).id);
    expect(knownRuleProblems(field, "review_no_hint")).toEqual([]);
    expect(mainText(field)).toContain(ruleLabel("review_no_hint"));
  });

  it("sweep: every fixture unmatched mention's Rule field reads as its label", async () => {
    const fixture = loadFixture();
    const listed = computeConflicts(fixture).unmatchedMentions.map(
      (each) => each.mention_id,
    );
    expect(listed.length).toBeGreaterThan(0);
    await openUnmatched(fixture);
    const byId = new Map(fixture.mentions.map((m) => [m.id, m]));
    const wrong: string[] = [];
    for (const id of listed) {
      const rule = (byId.get(id) as Mention).match_reasons.rule;
      const problems = knownRuleProblems(unmatchedRuleField(id), rule);
      if (problems.length > 0)
        wrong.push(`mention ${id}: ${problems.join("; ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("sweep: each of the 23 known rules reads as its label in an unmatched row", async () => {
    await openUnmatched(unmatchedWithRules(KNOWN_RULES));
    const wrong: string[] = [];
    KNOWN_RULES.forEach((rule, index) => {
      const problems = knownRuleProblems(
        unmatchedRuleField(5000 + index),
        rule,
      );
      if (problems.length > 0) wrong.push(`${rule}: ${problems.join("; ")}`);
    });
    expect(wrong).toEqual([]);
  });
});

// ---------------------------------------------------------------- 2

describe("criterion 2: mention match info on /admin/cafes/<id> shows ruleLabel as the Rule entry's main text", () => {
  it("fixture cafe 568: each mention's Rule entry is its label, raw only secondary", async () => {
    const fixture = loadFixture();
    const mentions = fixture.mentions.filter((m) => m.cafe_id === 568);
    expect(mentions.length).toBeGreaterThan(0);
    await openCafe(fixture, 568);
    const fields = mentionRuleFields();
    expect(fields).toHaveLength(mentions.length);
    const wrong: string[] = [];
    for (const mention of mentions) {
      const rule = mention.match_reasons.rule;
      const field = fields.find((each) =>
        mainText(each).includes(ruleLabel(rule)),
      );
      if (!field) {
        wrong.push(
          `mention ${mention.id}: no Rule entry reads "${ruleLabel(rule)}"`,
        );
        continue;
      }
      const problems = knownRuleProblems(field, rule);
      if (problems.length > 0)
        wrong.push(`mention ${mention.id}: ${problems.join("; ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("sweep: every fixture cafe with mentions shows each Rule entry as a label", async () => {
    const fixture = loadFixture();
    const cafeIds = [
      ...new Set(
        fixture.mentions
          .map((m) => m.cafe_id)
          .filter((id): id is number => id !== null),
      ),
    ].sort((a, b) => a - b);
    expect(cafeIds.length).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const id of cafeIds) {
      await openCafe(fixture, id);
      for (const field of mentionRuleFields()) {
        const rule = KNOWN_RULES.find((each) =>
          mainText(field).includes(ruleLabel(each)),
        );
        if (rule === undefined) {
          wrong.push(
            `cafe ${id}: Rule entry "${visibleText(field)}" shows no known label`,
          );
          continue;
        }
        const problems = knownRuleProblems(field, rule);
        if (problems.length > 0)
          wrong.push(`cafe ${id}: ${problems.join("; ")}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("sweep: MentionMatchInfo shows each of the 23 known rules as its label", () => {
    const wrong: string[] = [];
    for (const rule of KNOWN_RULES) {
      cleanup();
      const { container } = render(
        <MentionMatchInfo mention={mentionRow({ match_reasons: { rule } })} />,
      );
      const problems = knownRuleProblems(ruleDd(container), rule);
      if (problems.length > 0) wrong.push(`${rule}: ${problems.join("; ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("on a cafe page each known rule of a mention reads as its label", async () => {
    const rules = ["address_match", "review_no_hint", "review_chain"];
    await openCafe(mentionsWithRules(rules), DOUBT_ID);
    const fields = mentionRuleFields();
    expect(fields).toHaveLength(rules.length);
    for (const rule of rules) {
      const field = fields.find((each) =>
        mainText(each).includes(ruleLabel(rule)),
      );
      expect(field, rule).toBeDefined();
      expect(knownRuleProblems(field as HTMLElement, rule), rule).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------- 3

describe("criterion 3: review rows in the Conflicts panel show ruleLabel as main text", () => {
  it("a review_name_distance row shows ruleLabel('review_name_distance'), raw only secondary", async () => {
    await openCafe(reviewsWithRules(["review_name_distance"]), DOUBT_ID);
    const row = reviewRowField(70001);
    expect(knownRuleProblems(row, "review_name_distance")).toEqual([]);
  });

  it("fixture cafe 568: review 702 (review_name_distance) shows its label", async () => {
    const fixture = loadFixture();
    const review = fixture.matchReviews.find((each) => each.id === 702) as
      MatchReview | undefined;
    expect(review?.reasons.rule).toBe("review_name_distance");
    expect(review?.candidate_cafe_id).toBe(568);
    await openCafe(fixture, 568);
    expect(
      knownRuleProblems(reviewRowField(702), "review_name_distance"),
    ).toEqual([]);
  });

  it("sweep: every fixture review row shows its rule as a label", async () => {
    const fixture = loadFixture();
    const wrong: string[] = [];
    for (const review of fixture.matchReviews) {
      await openCafe(fixture, review.candidate_cafe_id as number);
      const problems = knownRuleProblems(
        reviewRowField(review.id),
        review.reasons.rule,
      );
      if (problems.length > 0)
        wrong.push(`review ${review.id}: ${problems.join("; ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("sweep: each of the 23 known rules reads as its label in a review row", async () => {
    // At most REVIEW_LIST_LIMIT (20) rows are listed, so two halves.
    const halves = [KNOWN_RULES.slice(0, 11), KNOWN_RULES.slice(11)];
    const wrong: string[] = [];
    for (const half of halves) {
      await openCafe(reviewsWithRules(half), DOUBT_ID);
      half.forEach((rule, index) => {
        const problems = knownRuleProblems(reviewRowField(70001 + index), rule);
        if (problems.length > 0) wrong.push(`${rule}: ${problems.join("; ")}`);
      });
    }
    expect(wrong).toEqual([]);
  });
});

// ---------------------------------------------------------------- default presentation

describe("spec default presentation: raw name in a muted font-mono span in parentheses, and as the label's title", () => {
  async function fields(rule: string): Promise<[string, HTMLElement][]> {
    const out: [string, HTMLElement][] = [];
    await openUnmatched(unmatchedWithRules([rule]));
    out.push(["unmatched", unmatchedRuleField(5000)]);
    await openCafe(reviewsWithRules([rule]), DOUBT_ID);
    out.push(["review row", reviewRowField(70001)]);
    cleanup();
    const { container } = render(
      <MentionMatchInfo mention={mentionRow({ match_reasons: { rule } })} />,
    );
    out.push(["mention info", ruleDd(container)]);
    return out;
  }

  it.each(["review_no_hint", "review_name_distance", "address_match"])(
    "%s: the label element has title = raw, followed by '(raw)' in a muted font-mono span",
    async (rule) => {
      for (const [site, field] of await fields(rule)) {
        const label = ruleLabel(rule);
        const titled = Array.from(field.querySelectorAll("[title]")).find(
          (each) => each.getAttribute("title") === rule,
        );
        expect(titled, `${site}: an element titled "${rule}"`).toBeDefined();
        expect(norm(titled?.textContent), site).toContain(label);
        const raw = Array.from(
          field.querySelectorAll(".font-mono.text-muted-foreground"),
        ).find((each) => norm(each.textContent).includes(rule));
        expect(
          raw,
          `${site}: a muted font-mono span with the raw name`,
        ).toBeDefined();
        const text = visibleText(field);
        expect(text, site).toContain(`(${rule})`);
        expect(text.indexOf(label), site).toBeLessThan(
          text.indexOf(`(${rule})`),
        );
        expect(count(text, rule), site).toBe(1);
      }
    },
  );
});

// ---------------------------------------------------------------- 4

describe("criterion 4: an unknown rule shows 'Other match rule (<name>)' with the name once", () => {
  it("ruleLabel's fallback is what the three sites show for some_new_rule", () => {
    expect(ruleLabel(UNKNOWN)).toBe("Other match rule (some_new_rule)");
    expect(Object.prototype.hasOwnProperty.call(RULE_WORDS, UNKNOWN)).toBe(
      false,
    );
  });

  it("unmatched mention: 'Other match rule (some_new_rule)', some_new_rule exactly once", async () => {
    await openUnmatched(unmatchedWithRules([UNKNOWN]));
    const text = visibleText(unmatchedRuleField(5000));
    expect(text).toContain("Other match rule (some_new_rule)");
    expect(count(text, UNKNOWN)).toBe(1);
  });

  it("mention match info: 'Other match rule (some_new_rule)', some_new_rule exactly once", () => {
    const { container } = render(
      <MentionMatchInfo
        mention={mentionRow({ match_reasons: { rule: UNKNOWN } })}
      />,
    );
    const text = visibleText(ruleDd(container));
    expect(text).toContain("Other match rule (some_new_rule)");
    expect(count(text, UNKNOWN)).toBe(1);
  });

  it("mention match info on a cafe page: same, once", async () => {
    await openCafe(mentionsWithRules([UNKNOWN]), DOUBT_ID);
    const fields = mentionRuleFields();
    expect(fields).toHaveLength(1);
    const text = visibleText(fields[0] as HTMLElement);
    expect(text).toContain("Other match rule (some_new_rule)");
    expect(count(text, UNKNOWN)).toBe(1);
  });

  it("review row: 'Other match rule (some_new_rule)', some_new_rule exactly once", async () => {
    await openCafe(reviewsWithRules([UNKNOWN]), DOUBT_ID);
    const text = visibleText(reviewRowField(70001));
    expect(text).toContain("Other match rule (some_new_rule)");
    expect(count(text, UNKNOWN)).toBe(1);
  });

  it("adversarial names fall back at all three sites, shown trimmed and once", async () => {
    const wrong: string[] = [];
    await openUnmatched(unmatchedWithRules(ODD_RULES));
    ODD_RULES.forEach((rule, index) => {
      const problems = fallbackProblems(unmatchedRuleField(5000 + index), rule);
      if (problems.length > 0)
        wrong.push(`unmatched ${JSON.stringify(rule)}: ${problems.join("; ")}`);
    });
    await openCafe(reviewsWithRules(ODD_RULES), DOUBT_ID);
    ODD_RULES.forEach((rule, index) => {
      const problems = fallbackProblems(reviewRowField(70001 + index), rule);
      if (problems.length > 0)
        wrong.push(`review ${JSON.stringify(rule)}: ${problems.join("; ")}`);
    });
    for (const rule of ODD_RULES) {
      cleanup();
      const { container } = render(
        <MentionMatchInfo mention={mentionRow({ match_reasons: { rule } })} />,
      );
      const problems = fallbackProblems(ruleDd(container), rule);
      if (problems.length > 0)
        wrong.push(
          `mention info ${JSON.stringify(rule)}: ${problems.join("; ")}`,
        );
    }
    expect(wrong).toEqual([]);
  });

  it("markup in a rule name is shown as text, never as an element", async () => {
    const rule = "<b>bold</b>";
    await openCafe(reviewsWithRules([rule]), DOUBT_ID);
    const row = reviewRowField(70001);
    expect(row.querySelector("b")).toBeNull();
    expect(visibleText(row)).toContain("Other match rule (<b>bold</b>)");
  });

  it.each(["", "   ", "\t\n"])(
    "a blank rule %j shows 'Other match rule (none recorded)' and no empty raw name",
    async (rule) => {
      const label = "Other match rule (none recorded)";
      expect(ruleLabel(rule)).toBe(label);
      await openUnmatched(unmatchedWithRules([rule]));
      const unmatched = unmatchedRuleField(5000);
      expect(visibleText(unmatched)).toContain(label);
      expect(fallbackProblems(unmatched, rule)).toEqual([]);
      expect(count(visibleText(unmatched), "none recorded")).toBe(1);

      await openCafe(reviewsWithRules([rule]), DOUBT_ID);
      const review = reviewRowField(70001);
      expect(visibleText(review)).toContain(label);
      expect(fallbackProblems(review, rule)).toEqual([]);

      cleanup();
      const { container } = render(
        <MentionMatchInfo mention={mentionRow({ match_reasons: { rule } })} />,
      );
      const info = ruleDd(container);
      expect(visibleText(info)).toContain(label);
      expect(fallbackProblems(info, rule)).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------- 5

/**
 * Lines that render `<x>.match_reasons.rule` / `<x>.reasons.rule` as a JSX
 * child (the raw rule as main text): the expression opens a line or follows
 * a `>`. Passing it as a prop (`rule={...}`, `title={...}`) or into
 * `ruleLabel(...)` is not rendering it.
 */
function rawRuleRenderLines(source: string): string[] {
  const child = /(^\s*|>\s*)\{\s*[\w.?!]*reasons\.rule\s*\}/;
  return source
    .split(/\r?\n/)
    .filter((line) => /(match_reasons|reasons)\.rule\}/.test(line))
    .filter((line) => child.test(line));
}

describe("criterion 5: no .tsx under web/src renders the raw rule as main text", () => {
  it("the scan flags the old render sites and allows props and ruleLabel", () => {
    expect(
      rawRuleRenderLines(
        [
          "            {mention.match_reasons.rule}",
          '<dd className="font-mono font-bold">{mention.match_reasons.rule}</dd>',
          "        {review.reasons.rule}",
        ].join("\n"),
      ),
    ).toHaveLength(3);
    expect(
      rawRuleRenderLines(
        [
          "<RuleName rule={mention.match_reasons.rule} />",
          "<span title={review.reasons.rule}>",
          "{ruleLabel(mention.match_reasons.rule)}",
          "const rule = mention.match_reasons.rule;",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("finds no such line in web/src/**/*.tsx", () => {
    const files = walkWeb("src").filter((file) => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(0);
    const found: string[] = [];
    for (const file of files) {
      for (const line of rawRuleRenderLines(readWeb(file))) {
        found.push(`${file}: ${line.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });
});
