// @vitest-environment jsdom
//
// Task 106, spec notes from the task 104 review: `/cafes` is the first page
// to call `getDataset()`, so a bad CAFE_DATA_SOURCE must reach the owner as a
// readable message, and the page must read the committed fixture by default.
//
// Here the real data layer runs (only `server-only` and the router hooks are
// replaced), so these tests read `fixtures/dataset.json` and nothing else.
//
// The spec allows two ways to show a data source problem, and both pass:
// - the page lets the `DataSourceError` through, and `src/app/error.tsx`
//   shows its message; or
// - the page catches it and renders the message itself.
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCountLine } from "./helpers/cafe-sample";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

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
    usePathname: () => "/cafes",
    useSearchParams: () => new URLSearchParams(),
  };
});

type SearchParams = Record<string, string | string[] | undefined>;
type CafesPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement>;

/** The page as a newly started server would load it. */
async function freshPage(): Promise<CafesPage> {
  vi.resetModules();
  const page = (await import("@/app/cafes/page")).default as unknown;
  expect(typeof page).toBe("function");
  return page as CafesPage;
}

/**
 * Opens `/cafes` and returns the text the owner would see: the page itself,
 * or the error page if the page failed with a data source problem.
 */
async function open(params: SearchParams = {}): Promise<string> {
  const page = await freshPage();
  let element: ReactElement;
  try {
    element = await page({ searchParams: Promise.resolve(params) });
  } catch (error) {
    expect((error as Error).name).toBe("DataSourceError");
    const ErrorPage = (await import("@/app/error")).default;
    element = <ErrorPage error={error as Error} reset={() => {}} />;
  }
  render(element);
  return document.body.textContent ?? "";
}

beforeEach(() => {
  vi.stubEnv("CAFE_DATA_SOURCE", undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("spec: the page reads getDataset()", () => {
  it.each([undefined, "", "fixture", "  fixture  "])(
    "with CAFE_DATA_SOURCE=%j it lists the committed fixture",
    async (setting) => {
      vi.stubEnv("CAFE_DATA_SOURCE", setting);
      const fixture = loadFixture();
      await open();
      const size = fixture.cafes.length;
      expect(readCountLine()).toEqual({ shown: size, all: size });
      const linked = new Set(
        Array.from(document.querySelectorAll('a[href^="/admin/cafes/"]')).map(
          (link) => link.getAttribute("href"),
        ),
      );
      expect(linked.size).toBe(size);
      for (const cafe of fixture.cafes) {
        expect(linked.has(`/admin/cafes/${cafe.id}`), cafe.name).toBe(true);
      }
    },
  );

  it("does not read the data when the module is only imported", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    await expect(freshPage()).resolves.toBeTypeOf("function");
  });
});

describe("spec: a bad CAFE_DATA_SOURCE reaches the owner as a message", () => {
  it("an unknown source name is named in the message, and no table is shown", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    const text = await open();
    expect(text).toContain("CAFE_DATA_SOURCE");
    expect(text).toContain("bogus");
    expect(document.querySelector('a[href*="/cafes/"]')).toBeNull();
    expect(text).not.toMatch(/\s+at .+\(.+:\d+:\d+\)/);
  });

  // Amended by task 112: the live source is built, so with no key the page
  // names the missing variable instead of saying "not built yet".
  it("the supabase source with no key names the missing variable and web/.env.local", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    const text = await open({ borough: "Brooklyn" });
    expect(text).toContain("SUPABASE_SERVER_KEY");
    expect(text).toContain("web/.env.local");
    expect(document.querySelector('a[href*="/cafes/"]')).toBeNull();
  });

  it("recovers once the setting is fixed", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    await open();
    cleanup();
    vi.stubEnv("CAFE_DATA_SOURCE", "fixture");
    await open();
    expect(readCountLine()).not.toBeNull();
  });

  it("does not hide other failures as a data source message", async () => {
    vi.resetModules();
    vi.doMock("@/lib/data", () => ({
      getDataset: () => Promise.reject(new TypeError("boom")),
    }));
    try {
      const page = (await import("@/app/cafes/page")).default as unknown;
      await expect(
        (page as CafesPage)({ searchParams: Promise.resolve({}) }),
      ).rejects.toThrow("boom");
    } finally {
      vi.doUnmock("@/lib/data");
    }
  });
});
