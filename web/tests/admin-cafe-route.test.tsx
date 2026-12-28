// @vitest-environment jsdom
//
// Task 307: the owner's evidence page is at `/admin/cafes/<id>`. Amended by
// task 311: `/cafes/<id>` is the public page now, so the tests of the temporary
// redirect are gone (see `cafe-page.test.tsx`).
//
// What the owner page shows is tested by the `cafe-detail-*` files; the
// statuses and headers of the built app by `smoke.test.ts`.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ask, NOT_CANONICAL } from "./helpers/cafe-page";
import { readWeb } from "./helpers/repo";
import { loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/data", () => ({
  getDataset: vi.fn(async () => loadFixture()),
}));

afterEach(cleanup);

describe("criteria 1 and 2: the owner page at /admin/cafes/<id>", () => {
  it("sweep: every fixture cafe has its own page, which names it", async () => {
    const { cafes } = loadFixture();
    expect(cafes.length).toBeGreaterThan(40);
    for (const cafe of cafes) {
      const answer = await ask("admin/cafes", String(cafe.id));
      if (answer.kind !== "page") throw new Error(`${cafe.id} ${answer.kind}`);
      render(answer.element);
      expect(
        screen.getByRole("heading", { level: 1 }).textContent,
        `cafe ${cafe.id}`,
      ).toBe(cafe.name);
      // Nothing on it goes to the public page.
      expect(document.querySelector('a[href^="/cafes/"]')).toBeNull();
      expect(
        screen.getByRole("link", { name: "All cafes" }).getAttribute("href"),
      ).toBe("/cafes");
      cleanup();
    }
  });

  it.each(["999999", ...NOT_CANONICAL])("%j is not found", async (id) => {
    expect(await ask("admin/cafes", id)).toEqual({ kind: "not found" });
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
