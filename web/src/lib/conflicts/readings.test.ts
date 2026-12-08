// @vitest-environment node
//
// Task 105: the readings the spec leaves open, as chosen in `rules.ts` (and
// described in `web/README.md`). The acceptance tests are in `rules.test.ts`
// and `fixture.test.ts`; these pin the choices they do not.
import { describe, expect, it } from "vitest";
import {
  cafeRow,
  documentRow,
  entry,
  mentionRow,
} from "../../../tests/helpers/rows";
import { makeDataset } from "../data/testing";
import type { AttributeValue } from "../data/types";
import { computeConflicts } from "./index";

const CAFE = 1;

/** One mention per `[value, published_at]`, each in its own document. */
function run(attribute: string, said: Array<[AttributeValue, string | null]>) {
  const result = computeConflicts(
    makeDataset({
      cafes: [cafeRow({ id: CAFE, name: "CAFE ONE" })],
      creators: [],
      documents: said.map(([, published_at], index) =>
        documentRow({ id: 100 + index, published_at }),
      ),
      mentions: said.map(([value], index) =>
        mentionRow({
          id: index + 1,
          cafe_id: CAFE,
          document_id: 100 + index,
          attributes: { [attribute]: entry(value, `quote ${index + 1}`) },
        }),
      ),
      matchReviews: [],
    }),
  );
  const cafe = result.byCafe.get(CAFE);
  return {
    disagreements: cafe?.disagreements ?? [],
    newerOlder: cafe?.newerOlder ?? [],
  };
}

describe("reading 1: a dated value beside an undated one", () => {
  it("is a disagreement but not a newer/older result", () => {
    const found = run("outlets", [
      ["few", "2025-06-27T10:38:17+00:00"],
      ["none", null],
    ]);
    expect(found.disagreements).toHaveLength(1);
    expect(found.newerOlder).toEqual([]);
  });

  it("an undated third value is listed as older with a null date", () => {
    const found = run("wifi", [
      ["slow", "2024-07-31T16:12:38+00:00"],
      ["good", "2025-08-22T17:27:24+00:00"],
      ["available", null],
    ]);
    expect(found.newerOlder).toHaveLength(1);
    expect(found.newerOlder[0]!.newer.value).toBe("good");
    expect(found.newerOlder[0]!.older).toEqual([
      { value: "slow", date: "2024-07-31T16:12:38+00:00" },
      { value: "available", date: null },
    ]);
  });

  it("a date that cannot be read counts as missing", () => {
    const found = run("outlets", [
      ["few", "2025-06-27T10:38:17+00:00"],
      ["none", "last summer"],
    ]);
    expect(found.disagreements).toHaveLength(1);
    expect(found.newerOlder).toEqual([]);
  });
});

describe("reading 2: two values tied for the latest date beside an older third", () => {
  it("is a disagreement on three values but not a newer/older result", () => {
    const found = run("wifi", [
      ["slow", "2024-07-31T16:12:38+00:00"],
      ["good", "2025-08-22T17:27:24+00:00"],
      ["none", "2025-08-22T17:27:24+00:00"],
    ]);
    expect(found.disagreements).toHaveLength(1);
    expect(found.disagreements[0]!.values).toHaveLength(3);
    expect(found.newerOlder).toEqual([]);
  });
});

describe("reading 3: dates are compared as instants", () => {
  it("the same instant written with two UTC offsets is an equal date", () => {
    const found = run("outlets", [
      ["few", "2025-06-27T10:00:00+00:00"],
      ["none", "2025-06-27T06:00:00-04:00"],
    ]);
    expect(found.disagreements).toHaveLength(1);
    expect(found.newerOlder).toEqual([]);
  });

  it("orders by the instant, not by the text of the date", () => {
    // 23:30-05:00 on the 26th is 04:30 UTC on the 27th: later than 01:00 UTC.
    const found = run("outlets", [
      ["few", "2025-06-27T01:00:00+00:00"],
      ["none", "2025-06-26T23:30:00-05:00"],
    ]);
    expect(found.newerOlder).toHaveLength(1);
    expect(found.newerOlder[0]).toMatchObject({
      newer: { value: "none", date: "2025-06-26T23:30:00-05:00" },
      older: [{ value: "few", date: "2025-06-27T01:00:00+00:00" }],
    });
  });

  it("two times on the same day differ: the later one is newer", () => {
    const found = run("outlets", [
      ["few", "2025-06-27T09:00:00+00:00"],
      ["none", "2025-06-27T18:00:00+00:00"],
    ]);
    expect(found.newerOlder).toHaveLength(1);
    expect(found.newerOlder[0]!.newer.value).toBe("none");
  });

  it("a timestamp with no offset is read as UTC", () => {
    const found = run("outlets", [
      ["few", "2025-06-27T10:00:00"],
      ["none", "2025-06-27T10:00:00+00:00"],
    ]);
    expect(found.newerOlder).toEqual([]);
  });
});

describe("blank values", () => {
  it("a blank value or an empty list is not a side of a disagreement", () => {
    const found = run("noise", [
      ["quiet", null],
      ["   ", null],
      ["", null],
      [[], null],
    ]);
    expect(found.disagreements).toEqual([]);
  });
});
