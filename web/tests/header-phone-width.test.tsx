// @vitest-environment jsdom
//
// Task 112, UX round 1: at 375px the source label pushed the header past the
// viewport. Amended by task 240: the label is in the footer now, and the header
// is the product name above a nav that is one row and does not wrap (it was:
// title row and nav both `flex-wrap`). jsdom does no layout, so this checks the
// rules only; the real width is checked in Chromium at 390px (task 240,
// criterion 7). The 44px link height is in `shell.test.tsx`.
// Amended by task 336: the nav and the load time are on the owner's pages only,
// so the shell is opened at /cafes.
import { within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePathname: () => "/cafes",
}));

async function renderShell(): Promise<HTMLElement> {
  vi.resetModules();
  const layout = (await import("../src/app/layout"))
    .default as unknown as (props: {
    children: ReactNode;
  }) => Promise<ReactElement>;
  const markup = renderToStaticMarkup(await layout({ children: "page" }));
  document.body.innerHTML = new DOMParser().parseFromString(
    markup,
    "text/html",
  ).body.innerHTML;
  return document.body;
}

function classesOf(element: Element | null): string[] {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

beforeEach(() => {
  vi.stubEnv("CAFE_DATA_SOURCE", undefined);
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllEnvs();
});

describe("the shell fits a phone screen", () => {
  it("the nav is one row that does not wrap, apart from the product name", async () => {
    const header = within(await renderShell()).getByRole("banner");
    const nav = within(header).getByRole("navigation");
    const title = within(header).getByRole("link", { name: /NYC Cafe Finder/ });
    expect(nav.contains(title)).toBe(false);
    expect(within(nav).getAllByRole("link")).toHaveLength(4);
    for (const element of [nav, ...nav.querySelectorAll("*")]) {
      expect(classesOf(element)).not.toContain("flex-wrap");
    }
  });

  it("the header holds no load time that could widen it", async () => {
    const header = within(await renderShell()).getByRole("banner");
    expect(header.querySelector("time")).toBeNull();
  });

  it("the load time stays on one line", async () => {
    const footer = within(await renderShell()).getByRole("contentinfo");
    const time = footer.querySelector("time");
    expect(time).not.toBeNull();
    const line = time!.closest(".whitespace-nowrap");
    expect(line).not.toBeNull();
    expect(footer.contains(line)).toBe(true);
  });
});
