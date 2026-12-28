// @vitest-environment jsdom
//
// Task 107: `/admin/cafes/<id>` on the real data layer. Only `server-only`, the
// router hooks and `notFound()` are replaced, so these tests read
// `fixtures/dataset.json` and nothing else.
//
// The page follows the rules `web/README.md` gives for data pages ("How pages
// read data"), as `/cafes` does:
// - it sets `export const dynamic = "force-dynamic"`, and importing it reads
//   no data;
// - it catches a `DataSourceError` and shows the message itself
//   (`DataSourceProblem`); any other failure is not caught.
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cafeEvidence } from "./helpers/cafe-detail";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

class NotFoundSignal extends Error {}

const state = vi.hoisted(() => ({ notFound: vi.fn() }));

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
    notFound: state.notFound,
    useRouter: () => router,
    usePathname: () => "/admin/cafes/739",
    useSearchParams: () => new URLSearchParams(),
  };
});

type DetailPage = (props: {
  params: Promise<{ id: string }>;
}) => Promise<ReactElement>;

interface PageModule {
  default: DetailPage;
  dynamic?: unknown;
}

/** The page module as a newly started server would load it. */
async function freshModule(): Promise<PageModule> {
  vi.resetModules();
  const loaded = (await import("@/app/admin/cafes/[id]/page")) as unknown;
  expect(typeof (loaded as PageModule).default).toBe("function");
  return loaded as PageModule;
}

/** Opens `/admin/cafes/<id>` and returns the text the owner would see. */
async function open(id: string): Promise<string> {
  const page = (await freshModule()).default;
  render(await page({ params: Promise.resolve({ id }) }));
  return (document.body.textContent ?? "").replace(/\s+/g, " ");
}

beforeEach(() => {
  vi.stubEnv("CAFE_DATA_SOURCE", undefined);
  state.notFound.mockReset();
  state.notFound.mockImplementation(() => {
    throw new NotFoundSignal("notFound() was called");
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("spec: the page reads getDataset()", () => {
  it.each([undefined, "", "fixture"])(
    "with CAFE_DATA_SOURCE=%j, /admin/cafes/739 shows the committed fixture's cafe and quotes",
    async (setting) => {
      vi.stubEnv("CAFE_DATA_SOURCE", setting);
      const text = await open("739");
      expect(text).toContain("FELIX ROASTING CO.");
      for (const row of cafeEvidence(loadFixture(), 739)) {
        expect(text).toContain((row.quote ?? "").replace(/\s+/g, " "));
        expect(
          document.querySelector(`a[href="${row.document_url}"]`),
        ).not.toBeNull();
      }
      expect(state.notFound).not.toHaveBeenCalled();
    },
  );

  it("is rendered on each request and reads no data when only imported", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    const loaded = await freshModule();
    expect(loaded.dynamic).toBe("force-dynamic");
  });

  it.each(["999999", "abc", "738"])(
    "criterion 8: /admin/cafes/%s on the fixture calls notFound()",
    async (id) => {
      await expect(open(id)).rejects.toBeInstanceOf(NotFoundSignal);
      expect(state.notFound).toHaveBeenCalledTimes(1);
    },
  );
});

describe("spec: a data source problem is shown by the page itself", () => {
  it("an unknown source name is named in the message, and no cafe is shown", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    const text = await open("739");
    expect(text).toContain("CAFE_DATA_SOURCE");
    expect(text).toContain("bogus");
    expect(text).not.toContain("FELIX ROASTING CO.");
    expect(document.querySelector('a[target="_blank"]')).toBeNull();
    expect(text).not.toMatch(/\s+at .+\(.+:\d+:\d+\)/);
    expect(state.notFound).not.toHaveBeenCalled();
  });

  // Amended by task 112: the live source is built, so with no key the page
  // names the missing variable instead of saying "not built yet".
  it("the supabase source with no key names the missing variable and web/.env.local", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "supabase");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SERVER_KEY", undefined);
    const text = await open("739");
    expect(text).toContain("SUPABASE_SERVER_KEY");
    expect(text).toContain("web/.env.local");
    expect(text).not.toContain("FELIX ROASTING CO.");
  });

  it("recovers once the setting is fixed", async () => {
    vi.stubEnv("CAFE_DATA_SOURCE", "bogus");
    await open("739");
    cleanup();
    vi.stubEnv("CAFE_DATA_SOURCE", "fixture");
    expect(await open("739")).toContain("FELIX ROASTING CO.");
  });

  it("does not hide other failures as a data source message", async () => {
    vi.resetModules();
    vi.doMock("@/lib/data", () => ({
      getDataset: () => Promise.reject(new TypeError("boom")),
    }));
    try {
      const page = (await import("@/app/admin/cafes/[id]/page"))
        .default as unknown;
      await expect(
        (page as DetailPage)({ params: Promise.resolve({ id: "739" }) }),
      ).rejects.toThrow("boom");
    } finally {
      vi.doUnmock("@/lib/data");
    }
  });
});
