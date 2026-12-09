// @vitest-environment jsdom
//
// Task 165, acceptance criterion 7 (last sentence): the rule filter's option
// text comes only from `ruleLabel` in `src/components/conflicts/wording.ts`,
// the hook opportunity 43 will change. Here `ruleLabel` is replaced for the
// whole file to return "LABEL:" + rule; the options must show that text, and
// no option may show the bare rule. The rows' "Rule" field is left as it is
// (opportunity 43 changes it), so it still shows the raw rule.
//
// The contract of the page is described in `conflicts-unmatched-filters.test.tsx`.
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { norm } from "./helpers/conflicts";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

vi.mock("@/components/conflicts/wording", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    ruleLabel: (rule: string) => `LABEL:${rule}`,
  };
});

const state = vi.hoisted(() => ({ dataset: undefined as unknown }));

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
    useSearchParams: () => new URLSearchParams(),
  };
});

type ConflictsPage = (props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) => Promise<ReactElement>;

async function openPage(dataset: Dataset, params: Record<string, string> = {}) {
  state.dataset = dataset;
  const page = (await import("@/app/conflicts/page")).default as unknown;
  return render(
    await (page as ConflictsPage)({ searchParams: Promise.resolve(params) }),
  );
}

afterEach(() => {
  cleanup();
});

function ruleOptions(): { value: string; text: string }[] {
  const select = document.querySelector<HTMLSelectElement>(
    'select[name="rule"]',
  );
  if (!select) throw new Error('No select[name="rule"]');
  return Array.from(select.options).map((option) => ({
    value: option.value,
    text: norm(option.textContent),
  }));
}

describe("criterion 7: rule option text comes only from ruleLabel", () => {
  it("shows ruleLabel's text and the count in each rule option", async () => {
    await openPage(loadFixture(), { tab: "identity_doubt" });
    expect(ruleOptions()).toEqual([
      { value: "", text: "All rules" },
      {
        value: "review_no_candidates",
        text: "LABEL:review_no_candidates (13)",
      },
      { value: "review_no_hint", text: "LABEL:review_no_hint (13)" },
      {
        value: "review_address_conflict",
        text: "LABEL:review_address_conflict (1)",
      },
      { value: "review_chain", text: "LABEL:review_chain (1)" },
    ]);
  });

  it("keeps the raw rule as the option value, so the URL is unchanged", async () => {
    await openPage(loadFixture(), {
      tab: "identity_doubt",
      rule: "review_no_hint",
    });
    const select = document.querySelector<HTMLSelectElement>(
      'select[name="rule"]',
    );
    expect(select?.value).toBe("review_no_hint");
    expect(
      document.querySelectorAll('[data-testid="unmatched-mention"]'),
    ).toHaveLength(13);
  });

  it("leaves the rows' Rule field as the raw rule", async () => {
    await openPage(loadFixture(), {
      tab: "identity_doubt",
      rule: "review_chain",
    });
    const rows = Array.from(
      document.querySelectorAll('[data-testid="unmatched-mention"]'),
    );
    expect(rows).toHaveLength(1);
    const text = norm(rows[0]?.textContent);
    expect(text).toContain("review_chain");
    expect(text).not.toContain("LABEL:");
  });
});
