// @vitest-environment node
//
// Task 414, criterion 9: the sheet renders on the server. This file has no
// `window`, so reading it while rendering throws here. The contract is in
// `sheet.test.tsx`.
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readWeb } from "./helpers/repo";
import { loadSheet, POSITIONS } from "./helpers/sheet";

describe("criterion 9: server rendering", () => {
  it.each(POSITIONS)("renders at %s without a window", async (position) => {
    expect(typeof window).toBe("undefined");
    const Sheet = await loadSheet();
    const problems = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const html = renderToString(
        <Sheet
          label="Cafes nearby"
          position={position}
          onPositionChange={() => {}}
          onClose={() => {}}
          header={<h2>Eight places</h2>}
          surface="card"
          halfHeight={300}
          top={20}
        >
          <p>First place</p>
        </Sheet>,
      );
      expect(html).toContain("Cafes nearby");
      expect(html).toContain("Eight places");
      expect(html).toContain("First place");
      expect(html).toContain(`data-position="${position}"`);
      expect(problems).not.toHaveBeenCalled();
    } finally {
      problems.mockRestore();
    }
  });

  it("is a client component", () => {
    expect(readWeb("src/components/ui/sheet.tsx")).toMatch(
      /^(?:\s|\/\/.*\n|\/\*[\s\S]*?\*\/)*["']use client["']/,
    );
  });
});
