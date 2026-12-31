// Task 466: the map takes the keyboard's focus, and it fills the window, so a
// ring outside it cannot be seen. The ring is drawn inside the canvas. That it
// shows was looked at in a browser (design/v2-cafe/README.md).
import { describe, expect, it } from "vitest";
import { readWeb } from "./helpers/repo";

describe("the focus ring of the map", () => {
  it("is 2px of the ring token, inside the canvas", () => {
    const rule = /\.maplibregl-canvas:focus-visible\s*\{([^}]*)\}/.exec(
      readWeb("src", "app", "globals.css"),
    )?.[1];
    expect(rule).toContain("outline: 2px solid var(--ring);");
    expect(rule).toContain("outline-offset: -2px;");
  });
});
