// @vitest-environment node
//
// Task 104: the fixture data source (acceptance criterion 1, source half).
//
// Expected from the implementation:
//   web/src/lib/data/source.ts          interface DataSource
//                                       { name: "fixture" | "supabase";
//                                         load(): Promise<Dataset> }
//   web/src/lib/data/fixture-source.ts  exports `fixtureSource: DataSource`,
//                                       which reads web/fixtures/dataset.json
//                                       and validates it with `datasetSchema`
import { describe, expect, expectTypeOf, it } from "vitest";
import { readWeb } from "../../../tests/helpers/repo";
import { loadFixture } from "../../../tests/helpers/rows";
import { fixtureSource } from "./fixture-source";
import type { DataSource } from "./source";
import type { Dataset } from "./types";

interface RawCounts {
  cafes: unknown[];
  mentions: unknown[];
  documents: unknown[];
  creators: unknown[];
  matchReviews: unknown[];
}

const raw = JSON.parse(readWeb("fixtures", "dataset.json")) as RawCounts;

describe("criterion 1: the fixture source", () => {
  it("is a DataSource named fixture", () => {
    expectTypeOf(fixtureSource).toExtend<DataSource>();
    expect(fixtureSource.name).toBe("fixture");
  });

  it("load() resolves to a Dataset with the same row counts as fixtures/dataset.json", async () => {
    const dataset: Dataset = await fixtureSource.load();
    expect(dataset.cafes).toHaveLength(raw.cafes.length);
    expect(dataset.mentions).toHaveLength(raw.mentions.length);
    expect(dataset.documents).toHaveLength(raw.documents.length);
    expect(dataset.creators).toHaveLength(raw.creators.length);
    expect(dataset.matchReviews).toHaveLength(raw.matchReviews.length);
    expect(dataset.meta.origin).toBe("fixture");
  });

  it("load() returns the rows exactly as the schema parses them: nothing dropped, trimmed or reordered", async () => {
    const dataset = await fixtureSource.load();
    expect(dataset).toEqual(loadFixture());
  });

  it("load() keeps the loose keys the pipeline adds (locator, match reason details, candidates)", async () => {
    const dataset = await fixtureSource.load();
    const withAttributes = dataset.mentions.find(
      (mention) => Object.keys(mention.attributes).length > 0,
    );
    const firstEntry = Object.values(withAttributes?.attributes ?? {})[0];
    expect(firstEntry?.locator).toBeTruthy();
    expect(
      dataset.mentions.some(
        (mention) => Object.keys(mention.match_reasons).length > 1,
      ),
    ).toBe(true);
    expect(
      dataset.mentions.some(
        (mention) => (mention.match_candidates ?? []).length > 1,
      ),
    ).toBe(true);
  });

  it("loading twice gives equal data", async () => {
    const [first, second] = await Promise.all([
      fixtureSource.load(),
      fixtureSource.load(),
    ]);
    expect(second).toEqual(first);
  });
});
