// @vitest-environment node
//
// Task 104: the `makeDataset()` test helper that later tasks build on.
//
// Expected from the implementation, in `web/src/lib/data/testing.ts`:
//
//   interface MakeDatasetOptions {
//     cafeCount?: number;            // how many cafes to generate (small default)
//     cafes?: Cafe[];                // a section given here is used exactly as
//     mentions?: Mention[];          // given, in place of the generated rows
//     documents?: SourceDocument[];
//     creators?: Creator[];
//     matchReviews?: MatchReview[];
//   }
//   function makeDataset(options?: MakeDatasetOptions): Dataset
//
// The result always passes `datasetSchema`, `meta.counts` matches the sections,
// and the same options always give the same rows (no random, no clock).
import { describe, expect, it } from "vitest";
import {
  cafeRow,
  documentRow,
  entry,
  mentionRow,
} from "../../../tests/helpers/rows";
import { datasetSchema } from "./schema";
import { makeDataset } from "./testing";
import type { Dataset } from "./types";

function expectConsistent(dataset: Dataset): void {
  expect(datasetSchema.safeParse(dataset).success).toBe(true);

  const cafeIds = new Set(dataset.cafes.map((cafe) => cafe.id));
  const documentIds = new Set(dataset.documents.map((doc) => doc.id));
  const creatorIds = new Set(dataset.creators.map((creator) => creator.id));
  const mentionIds = new Set(dataset.mentions.map((mention) => mention.id));
  expect(cafeIds.size).toBe(dataset.cafes.length);
  expect(documentIds.size).toBe(dataset.documents.length);
  expect(creatorIds.size).toBe(dataset.creators.length);
  expect(mentionIds.size).toBe(dataset.mentions.length);

  const orphanMentions = dataset.mentions.filter(
    (mention) =>
      !documentIds.has(mention.document_id) ||
      (mention.cafe_id !== null && !cafeIds.has(mention.cafe_id)),
  );
  expect(orphanMentions).toEqual([]);
  const orphanDocuments = dataset.documents.filter(
    (doc) => doc.creator_id !== null && !creatorIds.has(doc.creator_id),
  );
  expect(orphanDocuments).toEqual([]);

  expect(dataset.meta.counts).toMatchObject({
    cafes: dataset.cafes.length,
    mentions: dataset.mentions.length,
    documents: dataset.documents.length,
    creators: dataset.creators.length,
    matchReviews: dataset.matchReviews.length,
  });
}

describe("makeDataset test helper (spec: small or large synthetic datasets)", () => {
  it("with no options builds a small, schema-valid dataset that has evidence", () => {
    const dataset = makeDataset();
    expectConsistent(dataset);
    expect(dataset.cafes.length).toBeGreaterThan(0);
    expect(dataset.cafes.length).toBeLessThanOrEqual(50);
    expect(dataset.mentions.length).toBeGreaterThan(0);
    expect(
      dataset.mentions.some(
        (mention) => Object.keys(mention.attributes).length > 0,
      ),
    ).toBe(true);
  });

  it("builds a large dataset of exactly 5,000 cafes that is still valid", () => {
    const dataset = makeDataset({ cafeCount: 5000 });
    expect(dataset.cafes).toHaveLength(5000);
    expectConsistent(dataset);
    expect(dataset.mentions.length).toBeGreaterThan(0);
  });

  it.each([0, 1, 2])("builds exactly %i cafes when asked", (cafeCount) => {
    const dataset = makeDataset({ cafeCount });
    expect(dataset.cafes).toHaveLength(cafeCount);
    expectConsistent(dataset);
  });

  it("gives the same rows for the same options (no random values, no clock)", () => {
    expect(makeDataset()).toEqual(makeDataset());
    expect(makeDataset({ cafeCount: 40 })).toEqual(
      makeDataset({ cafeCount: 40 }),
    );
  });

  it("returns a fresh object each call, so one test cannot change another's data", () => {
    const first = makeDataset();
    const second = makeDataset();
    expect(first).not.toBe(second);
    first.cafes.length = 0;
    expect(second.cafes.length).toBeGreaterThan(0);
  });

  it("uses sections given explicitly as they are, and counts them in meta", () => {
    const cafes = [cafeRow({ id: 7, name: "ONLY CAFE" })];
    const documents = [documentRow({ id: 70 })];
    const mentions = [
      mentionRow({
        id: 700,
        cafe_id: 7,
        document_id: 70,
        attributes: { wifi: entry("available", "free wifi") },
      }),
    ];
    const dataset = makeDataset({
      cafes,
      documents,
      mentions,
      creators: [],
      matchReviews: [],
    });
    expect(dataset.cafes).toEqual(cafes);
    expect(dataset.documents).toEqual(documents);
    expect(dataset.mentions).toEqual(mentions);
    expect(dataset.creators).toEqual([]);
    expect(dataset.matchReviews).toEqual([]);
    expectConsistent(dataset);
  });

  it("builds an empty dataset from explicit empty sections", () => {
    const dataset = makeDataset({
      cafes: [],
      mentions: [],
      documents: [],
      creators: [],
      matchReviews: [],
    });
    expect(dataset.cafes).toEqual([]);
    expect(dataset.mentions).toEqual([]);
    expectConsistent(dataset);
  });
});
