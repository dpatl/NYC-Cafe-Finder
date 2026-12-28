// @vitest-environment jsdom
//
// Task 307: the owner's evidence page is at `/admin/cafes/<id>`, and until the
// public page is built `/cafes/<id>` sends a canonical id there.
//
// What the owner page shows is tested by the `cafe-detail-*` files; the
// statuses and headers of the built app by `smoke.test.ts`. Here Next's own
// `redirect()` and `notFound()` run: both throw an error whose `digest` holds
// what the server answers.
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEvidenceView } from "@/lib/cafes/by-source";
import { readWeb, webPath } from "./helpers/repo";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => loadFixture()),
}));

type SearchParams = Record<string, string | string[] | undefined>;
type Page = (props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) => ReactElement | Promise<ReactElement>;

type Answer =
  | { kind: "page"; element: ReactElement }
  | { kind: "redirect"; status: number; to: URL }
  | { kind: "not found" };

const ORIGIN = "http://viewer.test";

/** What a route answers. `folder` is its folder under `src/app`. */
async function ask(
  folder: string,
  id: string,
  search: SearchParams = {},
): Promise<Answer> {
  // The path is in a variable so that a missing file fails these tests only.
  const file = webPath("src", "app", ...folder.split("/"), "[id]", "page.tsx");
  const page = ((await import(/* @vite-ignore */ file)) as { default: Page })
    .default;
  try {
    const element = await page({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve(search),
    });
    return { kind: "page", element };
  } catch (error) {
    const digest = String((error as { digest?: unknown }).digest);
    if (digest === "NEXT_HTTP_ERROR_FALLBACK;404") return { kind: "not found" };
    // NEXT_REDIRECT;<replace|push>;<address>;<status>;
    const found = /^NEXT_REDIRECT;[a-z]+;(.*);(\d{3});$/.exec(digest);
    if (found === null) throw error;
    return {
      kind: "redirect",
      status: Number(found[2]),
      to: new URL(found[1]!, ORIGIN),
    };
  }
}

const askPublic = (id: string, search?: SearchParams) =>
  ask("cafes", id, search);
const askOwner = (id: string, search?: SearchParams) =>
  ask("admin/cafes", id, search);

afterEach(cleanup);

const NOT_CANONICAL = [
  "abc",
  "0739",
  "0",
  "",
  " ",
  " 739",
  "739 ",
  "-739",
  "+739",
  "739.0",
  "7e2",
  "0x2e3",
  "739abc",
  "７３９",
  "739\u200b",
  "7\u03013",
  "☕",
  "//example.test",
  "739/../../map",
  "739?view=source",
  "739%3Fview=source",
  "__proto__",
  "9007199254740992", // One past the largest safe id.
];

describe("criterion 3: /cafes/<id> sends a canonical id to the owner page, for now", () => {
  it.each([
    ["739", {}, "/admin/cafes/739"],
    ["739", { view: "source" }, "/admin/cafes/739?view=source"],
    ["1", {}, "/admin/cafes/1"],
    // Whether the cafe exists is the owner page's question.
    ["999999", {}, "/admin/cafes/999999"],
    ["9007199254740991", {}, "/admin/cafes/9007199254740991"],
  ])("%s with %j goes to %s", async (id, search, to) => {
    const answer = await askPublic(id, search);
    if (answer.kind !== "redirect") throw new Error(answer.kind);
    // Temporary: a browser would keep a permanent one (301, 308).
    expect(answer.status).toBe(307);
    expect(answer.to.href).toBe(`${ORIGIN}${to}`);
  });

  it.each(NOT_CANONICAL)("%j is not found, and not sent on", async (id) => {
    expect(await askPublic(id)).toEqual({ kind: "not found" });
    expect(await askPublic(id, { view: "source" })).toEqual({
      kind: "not found",
    });
  });

  it.each<[SearchParams]>([
    [{ view: ["source", "attribute"] }],
    [{ view: ["attribute", "source"] }],
    [{ view: [] }],
    [{ view: "" }],
    [{ view: "Source" }],
    [{ view: " source" }],
    [{ view: "source\u200b" }],
    [{ view: "sources" }],
    [{ view: "bogus&view=source" }],
    [{ view: "//example.test/#x" }],
    [{ view: "é☕\r\nSet-Cookie: a=b" }],
    [{ page: "2" }],
  ])(
    "%j opens the same cafe in the layout it opened before",
    async (search) => {
      const answer = await askPublic("739", search);
      if (answer.kind !== "redirect") throw new Error(answer.kind);
      expect(answer.status).toBe(307);
      expect(answer.to.origin + answer.to.pathname).toBe(
        `${ORIGIN}/admin/cafes/739`,
      );
      expect(answer.to.hash).toBe("");
      const kept = answer.to.searchParams.getAll("view");
      expect(parseEvidenceView(kept.length > 1 ? kept : kept[0])).toBe(
        parseEvidenceView(search.view),
      );
    },
  );
});

describe("criteria 1 and 2: the owner page at /admin/cafes/<id>", () => {
  it("sweep: every fixture cafe is sent to its own page, which names it", async () => {
    const { cafes } = loadFixture();
    expect(cafes.length).toBeGreaterThan(40);
    for (const cafe of cafes) {
      const sent = await askPublic(String(cafe.id));
      if (sent.kind !== "redirect") throw new Error(`${cafe.id} ${sent.kind}`);
      expect(sent.to.pathname).toBe(`/admin/cafes/${cafe.id}`);

      const answer = await askOwner(sent.to.pathname.split("/").at(-1)!);
      if (answer.kind !== "page") throw new Error(`${cafe.id} ${answer.kind}`);
      render(answer.element);
      expect(
        screen.getByRole("heading", { level: 1 }).textContent,
        `cafe ${cafe.id}`,
      ).toBe(cafe.name);
      // Nothing on it goes back through the redirect.
      expect(document.querySelector('a[href^="/cafes/"]')).toBeNull();
      expect(
        screen.getByRole("link", { name: "All cafes" }).getAttribute("href"),
      ).toBe("/cafes");
      cleanup();
    }
  });

  it.each(["999999", ...NOT_CANONICAL])("%j is not found", async (id) => {
    expect(await askOwner(id)).toEqual({ kind: "not found" });
  });
});

describe("the documents name /admin/cafes/<id> for the owner page", () => {
  /** The first cells of the README's table rows, without backticks. */
  const cells = (): string[] =>
    readWeb("README.md")
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .map((line) => line.split("|")[1]!.replaceAll("`", "").trim());

  it.each([
    ["the page table", "/admin/cafes/<id>"],
    ["the smoke table", "/admin/cafes/739"],
    ["the smoke table", "/admin/cafes/999999"],
    ["the smoke table, still", "/cafes/739"],
    ["the smoke table, still", "/cafes/999999"],
    ["the file table", "src/app/admin/cafes/[id]/"],
  ])("README.md: %s has a row for %s", (_table, first) => {
    expect(cells()).toContain(first);
  });

  it("README.md: the layout links have the new address", () => {
    const readme = readWeb("README.md");
    expect(readme).toContain("`/admin/cafes/<id>?view=source`");
    expect(readme).not.toContain("`/cafes/<id>?view=source`");
  });

  it("DESIGN.md: the cafe detail layout and the conflicts panel are at the new address", () => {
    const design = readWeb("DESIGN.md");
    expect(design).toContain("**Cafe detail (`/admin/cafes/<id>`).**");
    expect(design).toContain("**Conflicts panel (on `/admin/cafes/<id>`).**");
  });
});
