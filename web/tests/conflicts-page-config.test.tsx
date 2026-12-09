// @vitest-environment jsdom
//
// Task 109, acceptance criterion 8: the "How conflicts are decided" note on
// `/conflicts` is rendered from the exported config, so changing a constant
// changes the text. Here `src/lib/conflicts/config.ts` is replaced for the
// whole file: the threshold is 65, the gap 7, and only `outlets` and a
// made-up `zebra_crossing` are compared. Nothing on the page may still say
// 80, 10 or name an attribute that is no longer in the list.
//
// The rules read the same module, so the tab counts must follow as well:
// with only `outlets` compared, one fixture cafe (739) disagrees.
//
// The contract of the page and of the note is described in
// `conflicts-page.test.tsx`.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLOSE_CANDIDATE_GAP,
  COMPARABLE_ATTRIBUTES,
  LOW_MATCH_SCORE,
} from "@/lib/conflicts";
import type { Dataset } from "@/lib/data/types";
import {
  KINDS,
  KIND_LABELS,
  cafesWithKind,
  norm,
  shows,
  words,
} from "./helpers/conflicts";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/conflicts/config", () => ({
  COMPARABLE_ATTRIBUTES: ["outlets", "zebra_crossing"],
  LOW_MATCH_SCORE: 65,
  CLOSE_CANDIDATE_GAP: 7,
  SOURCE_CONFLICT_RULES: ["review_address_conflict"],
}));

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

async function openPage(dataset: Dataset) {
  state.dataset = dataset;
  const page = (await import("@/app/conflicts/page")).default as unknown;
  return render(
    await (page as ConflictsPage)({ searchParams: Promise.resolve({}) }),
  );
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

const alone = (value: number) =>
  new RegExp(`(?<![\\d.])${value}(?![\\d.]\\d|\\d)`);

afterEach(() => {
  cleanup();
});

describe("criterion 8: changing the constants changes the rendered note", () => {
  it("the test really runs on the replaced config", () => {
    expect(LOW_MATCH_SCORE).toBe(65);
    expect(CLOSE_CANDIDATE_GAP).toBe(7);
    expect(COMPARABLE_ATTRIBUTES).toEqual(["outlets", "zebra_crossing"]);
  });

  it("shows the new threshold 65 and the new gap 7, and no longer 80 or 10", async () => {
    await openPage(loadFixture());
    const text = words(note());
    expect(text).toMatch(alone(65));
    expect(text).toMatch(alone(7));
    expect(text).toMatch(alone(100));
    expect(text).not.toMatch(alone(80));
    expect(text).not.toMatch(alone(10));
  });

  it("names the new attribute list, and none of the attributes that left it", async () => {
    await openPage(loadFixture());
    const block = note();
    expect(shows(block, "outlets")).toBe(true);
    expect(shows(block, "zebra_crossing")).toBe(true);
    for (const gone of [
      "wifi",
      "laptop_friendly",
      "laptop_policy",
      "crowding",
      "open_late",
      "bathroom",
      "wifi_password_required",
      "time_limit_minutes",
    ]) {
      expect(shows(block, gone), gone).toBe(false);
    }
  });

  it("the tab counts follow the same config: one cafe still disagrees, on outlets", async () => {
    const fixture = loadFixture();
    expect(cafesWithKind(fixture, "attribute_disagreement")).toEqual([739]);
    await openPage(fixture);
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    for (const kind of KINDS) {
      const tab = tabs.find((each) =>
        KIND_LABELS[kind].test(norm(each.textContent)),
      );
      const numbers = norm(tab?.textContent).match(/\d[\d,]*/g) ?? [];
      expect(numbers.map(Number), kind).toEqual([
        cafesWithKind(fixture, kind).length,
      ]);
    }
  });
});
