// @vitest-environment node
//
// Task 362: the settled wording, and the choices the acceptance tests leave
// open.
import { describe, expect, it } from "vitest";
import { searchCafe, searchMention } from "../../../tests/helpers/search-cafes";
import type { Values } from "../../../tests/helpers/summary-sample";
import { cafeFacts, summaryLine } from "./cafe-summary";

function lineOf(category: string | null, ...mentions: Values[]) {
  const cafe = searchCafe({ category });
  const confirmed = mentions.map((values, i) => ({
    ...searchMention(1, values),
    id: i + 1,
  }));
  return summaryLine(cafe, cafeFacts(cafe, confirmed));
}

describe("the wording", () => {
  it.each<[string | null, Values[], string]>([
    [
      "coffee",
      [{ vibe: ["bright", "cozy"], laptop_friendly: "yes" }],
      "Cozy, bright coffee shop, laptop friendly",
    ],
    [
      "coffee",
      [{ vibe: ["plants", "bright"] }, { seating: "limited" }],
      "Bright coffee shop with plants, limited seating",
    ],
    [
      null,
      [{ noise: "quiet", wifi: "good", outlets: "many" }],
      "Quiet cafe, good Wi-Fi, plenty of outlets",
    ],
    [
      "bakery",
      [{ what_to_order: ["guava croissant"] }],
      "Bakery, try the guava croissant",
    ],
    [
      "coffee",
      [{ wifi: "good" }, { wifi: "none" }],
      "Coffee shop, reports vary on Wi-Fi",
    ],
    [
      "tea",
      [{ laptop_policy: "no_laptops", open_late: true }],
      "Tea shop, no laptops, open late",
    ],
  ])("%s %j", (category, mentions, line) => {
    expect(lineOf(category, ...mentions)).toBe(line);
  });
});

describe("the choices left open by the spec", () => {
  it("busy and packed agree", () => {
    expect(lineOf("coffee", { crowding: "packed" }, { crowding: "busy" })).toBe(
      "Coffee shop, often busy",
    );
  });

  it("different times to go do not disagree: the shortest is said", () => {
    expect(
      lineOf(
        "coffee",
        { best_times: "weekday mornings" },
        { best_times: "early" },
      ),
    ).toBe("Coffee shop, when to go: early");
  });

  it("only bright and dim: the lighting is disputed", () => {
    expect(lineOf("coffee", { vibe: ["bright"] }, { vibe: ["dim"] })).toBe(
      "Coffee shop, reports vary on lighting",
    );
  });

  it("an item too long to fit is not cut", () => {
    expect(lineOf("bagel_donut", { what_to_order: ["z".repeat(60)] })).toBe(
      "Bagel and donut shop, has tips on what to order",
    );
  });
});
