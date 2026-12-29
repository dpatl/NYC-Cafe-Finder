// @vitest-environment node
//
// Task 381: the final wording for the fixture cafes above the floor. Change a
// line here only together with the words in cafe-overview.ts.
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../tests/helpers/rows";
import { cafeOverview } from "./cafe-overview";

const PINNED: ReadonlyArray<readonly [number, readonly string[]]> = [
  [
    417,
    [
      "A bright coffee shop.",
      "Good for working, with good Wi-Fi, plenty of outlets and plenty of seats.",
      "It is often busy.",
    ],
  ],
  [
    608,
    [
      "A bright coffee shop with plants and couches.",
      "Good for working, with Wi-Fi; try the guava croissant.",
      "It is often packed, and seating is limited.",
    ],
  ],
  [
    611,
    [
      "A bright coffee shop with plants, a communal table and couches.",
      "Good for working, with plenty of outlets.",
      "When to go: before 9am.",
    ],
  ],
  [739, ["An aesthetic coffee shop.", "Reports vary on outlets."]],
  [
    1201,
    [
      "A quiet coffee shop.",
      "Try the Honey Oat Latte.",
      "Reports vary on laptops.",
    ],
  ],
];

describe("summary sentences of the fixture cafes", () => {
  it.each(PINNED)("cafe %i", (id, sentences) => {
    const overview = cafeOverview(loadFixture(), id);
    expect(overview?.kind).toBe("summary");
    if (overview?.kind !== "summary") return;
    expect(overview.sentences.map(({ text }) => text)).toEqual(sentences);
  });
});
