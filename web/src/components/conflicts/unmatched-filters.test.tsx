// @vitest-environment jsdom
//
// Task 194 UX fix: at phone width (375px) the Rule select must stay inside
// the 16px side gutter however long its longest option is. A native select
// is as wide as its longest option, so on small screens each field takes its
// row and each select fills its field (truncating long labels); from `sm` up
// they size to content, as the desktop layout always did. jsdom cannot
// measure layout, so this pins the class contract that gives that behaviour.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UnmatchedFilters } from "./unmatched-filters";

afterEach(() => {
  cleanup();
});

const LONG_RULE = "review_phone_no_coordinates";

function renderFilters() {
  return render(
    <UnmatchedFilters
      facets={{
        rules: [{ value: LONG_RULE, count: 1204 }],
        sources: [{ value: "reddit", count: 3 }],
      }}
      choice={{
        rule: null,
        source: null,
        hideNoCandidates: false,
        sort: "as_listed",
      }}
    />,
  );
}

function classes(el: Element | null | undefined): string[] {
  expect(el).toBeTruthy();
  return (el?.getAttribute("class") ?? "").split(/\s+/);
}

describe("unmatched filters fit a phone screen", () => {
  it.each(["unmatched-rule", "unmatched-source", "unmatched-sort"])(
    "#%s fills its field on small screens and sizes to content from sm up",
    (id) => {
      const { container } = renderFilters();
      const select = container.querySelector(`select#${id}`);
      const selectClasses = classes(select);
      expect(selectClasses).toEqual(
        expect.arrayContaining(["w-full", "max-w-full", "sm:w-auto"]),
      );
      // No unprefixed w-auto: that is what let the select grow past the screen.
      expect(selectClasses).not.toContain("w-auto");

      const field = select?.parentElement;
      expect(classes(field)).toEqual(
        expect.arrayContaining([
          "w-full",
          "min-w-0",
          "max-w-full",
          "sm:w-auto",
        ]),
      );
    },
  );

  it("the long rule option keeps its full text (the control truncates, not the label)", () => {
    const { container } = renderFilters();
    const option = container.querySelector(
      `select#unmatched-rule option[value="${LONG_RULE}"]`,
    );
    expect(option?.textContent).toMatch(/\(1,204\)$/);
  });
});
