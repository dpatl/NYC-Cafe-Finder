// @vitest-environment jsdom
//
// Task 283, criterion 10: on /admin/cafes/1172 over the committed fixture, the Rule
// entry of mention 446 (rule `review_outside_area`) reads as its plain label,
// with the raw rule name only as secondary (muted) text. What counts as main
// and secondary text is described in `rule-label-sites.test.tsx`.
//
// Real data: mention 446 as it is live on 2026-12-28. Writes: none.
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { norm } from "./helpers/conflicts";
import { loadFixture } from "./helpers/rows";

const RULE = "review_outside_area";
const LABEL = "One cafe of that name, outside the neighborhood given";
const MUTED = ".text-muted-foreground";
const PANEL = '[data-testid="conflicts-panel"]';

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async () => {
  const { loadFixture: load } = await import("./helpers/rows");
  return { getDataset: async () => load() };
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  notFound: vi.fn(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/admin/cafes/1172",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
});

it("criterion 10: /admin/cafes/1172 shows the label of mention 446's rule, the raw name only as secondary text", async () => {
  const mention = loadFixture().mentions.find((each) => each.id === 446);
  expect(mention).toMatchObject({
    cafe_id: 1172,
    match_reasons: { rule: RULE },
  });

  const page = (await import("@/app/admin/cafes/[id]/page"))
    .default as unknown as (props: object) => Promise<ReactElement>;
  render(
    await page({
      params: Promise.resolve({ id: "1172" }),
      searchParams: Promise.resolve({}),
    }),
  );

  // The <dd> of each "Rule" entry, outside the conflicts panel, that names it.
  const fields = Array.from(document.querySelectorAll("dt"))
    .filter((dt) => norm(dt.textContent) === "Rule" && !dt.closest(PANEL))
    .map((dt) => dt.nextElementSibling as HTMLElement)
    .filter((dd) => dd.outerHTML.includes(RULE));
  expect(fields, "one Rule entry for the rule").toHaveLength(1);
  const field = fields[0]!;

  const secondary = Array.from(field.querySelectorAll(MUTED)).map((each) =>
    norm(each.textContent),
  );
  expect(secondary.some((text) => text.includes(RULE))).toBe(true);
  const main = field.cloneNode(true) as HTMLElement;
  main.querySelectorAll(MUTED).forEach((each) => each.remove());
  expect(norm(main.textContent)).toBe(LABEL);
});
