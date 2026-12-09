// @vitest-environment jsdom
//
// Task 165, UX must-fix: after browser Back, Chromium restored the previous
// form state over the server-rendered selection, so the controls disagreed
// with the URL and the list. The form and each control opt out of form
// state restoration with autocomplete="off".
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { UnmatchedFilters } from "@/components/conflicts/unmatched-filters";

afterEach(cleanup);

it("turns off form state restoration on the form and every control", () => {
  const { container } = render(
    <UnmatchedFilters
      facets={{
        rules: [{ value: "review_no_hint", count: 13 }],
        sources: [{ value: "reddit", count: 4 }],
      }}
      choice={{
        rule: "review_no_hint",
        source: null,
        hideNoCandidates: true,
        sort: "score",
      }}
    />,
  );
  const form = container.querySelector("form");
  expect(form?.getAttribute("autocomplete")).toBe("off");
  const controls = container.querySelectorAll(
    "select, input:not([type=hidden])",
  );
  expect(controls.length).toBe(4);
  for (const control of controls) {
    expect(control.getAttribute("autocomplete")).toBe("off");
  }
});
