// @vitest-environment jsdom
//
// Task 112, acceptance criterion 7: the header shows a small "fixture" or
// "live" label with the load time, from `dataset.meta`.
//
// Surface assumed (chosen by the test writer; the spec leaves the markup
// open):
// - The label is inside the header (`role="banner"`) that the root layout
//   renders. The layout may be async (it may await `getDataset()`); it is
//   awaited and rendered to static markup as `app-shell.test.tsx` does, so
//   the label must not sit in a nested async component or behind Suspense.
// - The label reads "fixture" for `meta.origin === "fixture"` and "live" for
//   `meta.origin === "supabase"` (whole words, any case).
// - The load time is a `<time>` element in the header whose `dateTime`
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

const state = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    if (state.client === null) throw new Error("test set no fake client");
    return state.client;
  },
}));

const KEY = ["unit", "test", "header", "key"].join("-");
const NOW = "2026-12-09T08:30:00.000Z";

type Component<P> = (props: P) => ReactElement | Promise<ReactElement>;

async function renderShell(children: ReactNode = "page"): Promise<HTMLElement> {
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
  return within(document.body).getByRole("banner");
}

/**
 * True when some element in the header has the word in its text. Checked per
 * element because the header's whole textContent runs adjacent elements
 * together ("NYC Cafe Finderlive").
 */
function says(header: HTMLElement, word: RegExp): boolean {
  return [header, ...Array.from(header.querySelectorAll("*"))].some((el) =>
    word.test(el.textContent ?? ""),
  );
}

function headerTime(header: HTMLElement): number | null {
  const times = Array.from(header.querySelectorAll("time"));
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

describe("criterion 7: the header says fixture or live, with the load time", () => {
  it('CAFE_DATA_SOURCE unset: the header label reads "fixture" and not "live"', async () => {
    const header = await renderShell();
    expect(says(header, /\bfixture\b/i)).toBe(true);
    expect(says(header, /\blive\b/i)).toBe(false);
  });

  it("fixture: the header shows the snapshot time from dataset.meta.generated_at", async () => {
    const header = await renderShell();
    expect(headerTime(header)).toBe(
      Date.parse(loadFixture().meta.generated_at),
    );
  });

  it('with the fake live source: the header label reads "live" and not "fixture"', async () => {
    goLive();
    const header = await renderShell();
    expect(says(header, /\blive\b/i)).toBe(true);
    expect(says(header, /\bfixture\b/i)).toBe(false);
  });

  it("live: the header shows the load time", async () => {
    goLive();
    const header = await renderShell();
    expect(headerTime(header)).toBe(Date.parse(NOW));
  });

  it("the label keeps the product name and the three nav links", async () => {
    goLive();
    const header = await renderShell();
    expect(header.textContent).toMatch(/NYC\s+Cafe\s+Finder/i);
    const hrefs = within(header)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    for (const route of ["/cafes", "/conflicts", "/explore"])
      expect(hrefs).toContain(route);
  });

  it("the header never shows the key or the database address", async () => {
    goLive();
    const header = await renderShell();
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(header.textContent).not.toContain("127.0.0.1");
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
      const header = await renderShell();
      expect(within(header).getAllByRole("link").length).toBeGreaterThanOrEqual(
        3,
      );
      expect(says(header, /\blive\b/i)).toBe(false);
    },
  );
});
