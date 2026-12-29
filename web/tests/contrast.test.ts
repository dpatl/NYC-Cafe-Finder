// @vitest-environment node
//
// Task 237, criterion 3: the contrast helper is itself tested.
import { describe, expect, it } from "vitest";
import { contrastRatio, isHex6 } from "./helpers/contrast";

describe("criterion 3: the contrast helper", () => {
  it("black on white is 21", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
  });

  it.each(["#000000", "#ffffff", "#7b3f00"])("%s on itself is 1", (hex) => {
    expect(contrastRatio(hex, hex)).toBe(1);
  });

  it("does not depend on the order or on letter case", () => {
    const ratio = contrastRatio("#7b3f00", "#faf3e6");
    expect(contrastRatio("#FAF3E6", "#7B3F00")).toBe(ratio);
  });

  // The well-known greys either side of each threshold on white.
  it.each([
    ["#767676", 4.5, true],
    ["#777777", 4.5, false],
    ["#949494", 3, true],
    ["#959595", 3, false],
  ])("%s on white meets %d: %s", (grey, threshold, meets) => {
    expect(contrastRatio(grey, "#ffffff") >= threshold).toBe(meets);
  });

  it("weighs the channels: green is lighter than red, red than blue", () => {
    expect(contrastRatio("#ff0000", "#ffffff")).toBeCloseTo(3.998, 2);
    expect(contrastRatio("#00ff00", "#ffffff")).toBeCloseTo(1.372, 2);
    expect(contrastRatio("#0000ff", "#ffffff")).toBeCloseTo(8.592, 2);
  });

  it.each([
    "",
    " ",
    "#fff",
    "#ffffff00",
    "ffffff",
    "#gggggg",
    " #ffffff",
    "#ffffff\n",
    "white",
    "oklch(1 0 0)",
    "var(--card)",
    "#ffffff\u200b",
    "#\uff46fffff",
  ])("rejects %j rather than returning a wrong number", (value) => {
    expect(isHex6(value)).toBe(false);
    expect(() => contrastRatio(value, "#000000")).toThrow(/#rrggbb/);
    expect(() => contrastRatio("#000000", value)).toThrow(/#rrggbb/);
  });
});
