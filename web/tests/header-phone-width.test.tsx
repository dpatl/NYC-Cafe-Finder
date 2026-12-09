// @vitest-environment jsdom
//
// Task 112, UX round 1: at 375px the source label pushed the header past the
// viewport (horizontal scroll, nav links off-screen, the load time wrapped
// onto four lines). jsdom does no layout, so this checks the rules that keep
// the header inside a phone screen: its rows wrap and the load time does not.
// The real width is checked in Chromium at 375px (see the task 112 notes).
import { within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

async function renderHeader(): Promise<HTMLElement> {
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
  return within(document.body).getByRole("banner");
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

describe("the header fits a 375px screen", () => {
  it("the title row and the nav wrap instead of overflowing", async () => {
    const header = await renderHeader();
    const nav = within(header).getByRole("navigation");
    const title = within(header).getByRole("link", { name: /NYC Cafe Finder/ });
    expect(classesOf(nav.parentElement)).toContain("flex-wrap");
    expect(classesOf(title.parentElement)).toContain("flex-wrap");
    expect(classesOf(nav)).toContain("flex-wrap");
  });

  it("the load time stays on one line", async () => {
    const header = await renderHeader();
    const time = header.querySelector("time");
    expect(time).not.toBeNull();
    const line = time!.closest(".whitespace-nowrap");
    expect(line).not.toBeNull();
    expect(header.contains(line)).toBe(true);
  });
});
