// @vitest-environment jsdom
//
// Task 112, acceptance criterion 7: the shell shows a small "fixture" or
// "live" label with the load time, from `dataset.meta`.
//
// Amended by task 240: the label moved from the header to the footer, so it is
// looked for in the footer (`role="contentinfo"`). The other checks are kept.
//
// Amended by task 336: only the owner's pages have the label and the nav, so
// the shell is opened at /cafes; at a public path it has neither.
//
// Surface assumed (chosen by the test writer; the spec leaves the markup
// open):
// - The label is inside the footer (`role="contentinfo"`) that the root layout
//   renders. The layout may be async (it may await `getDataset()`); it is
//   awaited and rendered to static markup as `app-shell.test.tsx` does, so
//   the label must not sit in a nested async component or behind Suspense.
// - The label reads "fixture" for `meta.origin === "fixture"` and "live" for
//   `meta.origin === "supabase"` (whole words, any case).
// - The load time is a `<time>` element in the footer whose `dateTime`
//   attribute is `meta.generated_at` (any ISO 8601 form of the same instant).
// - A data source problem must not take the shell down: with a bad
//   CAFE_DATA_SOURCE the header and its nav still render (pages show the
//   problem themselves).
//
// No network and no key: `@supabase/supabase-js` is replaced by the fake
// client in `helpers/fake-supabase.ts`.
import { cleanup, within } from "@testing-library/react";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, syntheticCafes } from "./helpers/fake-supabase";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  client: null as unknown,
  path: "/cafes" as string | null,
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePathname: () => state.path,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    if (state.client === null) throw new Error("test set no fake client");
    return state.client;
  },
}));

const KEY = ["unit", "test", "header", "key"].join("-");
const NOW = "2026-12-09T08:30:00.000Z";

type Component<P> = (props: P) => ReactElement | Promise<ReactElement>;

interface Shell {
  header: HTMLElement;
  footer: HTMLElement;
}

async function renderShell(children: ReactNode = "page"): Promise<Shell> {
  vi.resetModules();
  const layout = (await import("../src/app/layout"))
    .default as unknown as Component<{ children: ReactNode }>;
  const props = { children };
  const element =
    layout.constructor.name === "AsyncFunction"
      ? await layout(props)
      : createElement(
          layout as (props: { children: ReactNode }) => ReactElement,
          props,
        );
  const parsed = new DOMParser().parseFromString(
    renderToStaticMarkup(element),
    "text/html",
  );
  document.body.innerHTML = parsed.body.innerHTML;
  const shell = within(document.body);
  return {
    header: shell.getByRole("banner"),
    footer: shell.getByRole("contentinfo"),
  };
}

/**
 * True when some element in the landmark has the word in its text. Checked per
 * element because its whole textContent runs adjacent elements together
 * ("NYC Cafe Finderlive").
 */
function says(landmark: HTMLElement, word: RegExp): boolean {
  return [landmark, ...Array.from(landmark.querySelectorAll("*"))].some((el) =>
    word.test(el.textContent ?? ""),
  );
}

function labelTime(footer: HTMLElement): number | null {
  const times = Array.from(footer.querySelectorAll("time"));
  const parsed = times
    .map((time) => Date.parse(time.getAttribute("datetime") ?? ""))
    .filter((value) => !Number.isNaN(value));
  return parsed.length === 1 ? parsed[0]! : null;
}

function goLive(): void {
  vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_SERVER_KEY", KEY);
  state.client = fakeSupabase({
    cafes: syntheticCafes(4),
    cafe_mentions: [],
    documents: [],
    content_creators: [],
    cafe_match_reviews: [],
  }).client;
}

beforeEach(() => {
  state.client = null;
  state.path = "/cafes";
  vi.stubEnv("CAFE_DATA_SOURCE", undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("criterion 7: the footer says fixture or live, with the load time", () => {
  it('CAFE_DATA_SOURCE unset: the footer label reads "fixture" and not "live"', async () => {
    const { footer } = await renderShell();
    expect(says(footer, /\bfixture\b/i)).toBe(true);
    expect(says(footer, /\blive\b/i)).toBe(false);
  });

  it("fixture: the footer shows the snapshot time from dataset.meta.generated_at", async () => {
    const { footer } = await renderShell();
    expect(labelTime(footer)).toBe(Date.parse(loadFixture().meta.generated_at));
  });

  it('with the fake live source: the footer label reads "live" and not "fixture"', async () => {
    goLive();
    const { footer } = await renderShell();
    expect(says(footer, /\blive\b/i)).toBe(true);
    expect(says(footer, /\bfixture\b/i)).toBe(false);
  });

  it("live: the footer shows the load time", async () => {
    goLive();
    const { footer } = await renderShell();
    expect(labelTime(footer)).toBe(Date.parse(NOW));
  });

  it("the label keeps the product name and the three nav links", async () => {
    goLive();
    const { header } = await renderShell();
    expect(header.textContent).toMatch(/NYC\s+Cafe\s+Finder/i);
    const hrefs = within(header)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    for (const route of ["/cafes", "/conflicts", "/explore"])
      expect(hrefs).toContain(route);
  });

  it("the shell never shows the key or the database address", async () => {
    goLive();
    const { header, footer } = await renderShell();
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(header.textContent).not.toContain("127.0.0.1");
    expect(footer.textContent).not.toContain("127.0.0.1");
  });

  it.each([
    [
      "an unknown source",
      { CAFE_DATA_SOURCE: "bogus" } as Record<string, string | undefined>,
    ],
    [
      "live with the key missing",
      {
        CAFE_DATA_SOURCE: "supabase",
        SUPABASE_URL: "http://127.0.0.1:54321",
        SUPABASE_SERVER_KEY: undefined,
      },
    ],
  ])(
    "%s: the shell still renders its header and nav, claiming neither mode as loaded",
    async (_label, env) => {
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
      const { header, footer } = await renderShell();
      expect(within(header).getAllByRole("link").length).toBeGreaterThanOrEqual(
        3,
      );
      expect(says(header, /\blive\b/i)).toBe(false);
      expect(says(footer, /\blive\b/i)).toBe(false);
    },
  );

  it.each(["fixture", "live", "bogus"])(
    "task 336: a public page names no source and no load time (%s)",
    async (mode) => {
      if (mode === "live") goLive();
      if (mode === "bogus") vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
      // Amended by tasks 452 and 461: "/" and /cafes/<id> have no header or
      // footer.
      for (const path of ["/cafes/739/extra", "/nope", null]) {
        state.path = path;
        const { header, footer } = await renderShell();
        for (const landmark of [header, footer]) {
          expect(says(landmark, /\b(?:fixture|live|loaded)\b/i)).toBe(false);
          expect(landmark.querySelector("time")).toBeNull();
        }
        expect(document.body.innerHTML).not.toContain(KEY);
      }
    },
  );
});
