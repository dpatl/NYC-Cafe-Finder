// @vitest-environment node
//
// Task 104, acceptance criterion 6: an empty read is reported, not shown as an
// empty app. With row-level security and no policies a wrong key returns zero
// rows and no error, so the message has to name that cause.
//
// Expected from the implementation:
//   web/src/lib/data/source.ts  exports class DataSourceError extends Error
//                               (constructor(message: string), name
//                               "DataSourceError") and the DataSource interface
//   web/src/lib/data/empty.ts   exports assertNotEmpty(dataset: Dataset)
import { describe, expect, it } from "vitest";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import { assertNotEmpty } from "./empty";
import { DataSourceError } from "./source";
import { makeDataset } from "./testing";

const ROW_LEVEL_SECURITY = /row[- ]level security/i;

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("criterion 6: assertNotEmpty", () => {
  it("throws DataSourceError mentioning row-level security for a dataset with zero cafes", () => {
    const empty = makeDataset({
      cafes: [],
      mentions: [],
      documents: [],
      creators: [],
      matchReviews: [],
    });
    const error = thrownBy(() => assertNotEmpty(empty));
    expect(error).toBeInstanceOf(DataSourceError);
    expect((error as Error).message).toMatch(ROW_LEVEL_SECURITY);
  });

  it("does not throw for the fixture", () => {
    expect(() => assertNotEmpty(loadFixture())).not.toThrow();
  });

  it("throws when cafes is empty even though other sections have rows", () => {
    const noCafes = makeDataset({
      cafes: [],
      documents: [documentRow({ id: 10 })],
      mentions: [
        mentionRow({
          id: 1,
          cafe_id: null,
          document_id: 10,
          attributes: { wifi: entry("available", "wifi") },
        }),
      ],
      creators: [],
      matchReviews: [],
    });
    const error = thrownBy(() => assertNotEmpty(noCafes));
    expect(error).toBeInstanceOf(DataSourceError);
    expect((error as Error).message).toMatch(ROW_LEVEL_SECURITY);
  });

  it("does not throw for exactly one cafe, even with no mentions at all", () => {
    const oneCafe = makeDataset({
      cafes: [cafeRow({ id: 1 })],
      mentions: [],
      documents: [],
      creators: [],
      matchReviews: [],
    });
    expect(() => assertNotEmpty(oneCafe)).not.toThrow();
  });

  it("goes by the rows, not by meta.counts", () => {
    const base = makeDataset({ cafeCount: 2 });
    const lyingZero = {
      ...base,
      meta: { ...base.meta, counts: { ...base.meta.counts, cafes: 0 } },
    };
    expect(() => assertNotEmpty(lyingZero)).not.toThrow();

    const lyingFull = {
      ...base,
      cafes: [],
      meta: { ...base.meta, counts: { ...base.meta.counts, cafes: 4648 } },
    };
    expect(thrownBy(() => assertNotEmpty(lyingFull))).toBeInstanceOf(
      DataSourceError,
    );
  });

  it("does not throw for a 5,000 cafe dataset and does not change what it checks", () => {
    const large = deepFreeze(makeDataset({ cafeCount: 5000 }));
    expect(() => assertNotEmpty(large)).not.toThrow();
  });

  it("explains the cause in plain words, with no stack trace or code names in the message", () => {
    const error = thrownBy(() =>
      assertNotEmpty(makeDataset({ cafeCount: 0 })),
    ) as Error;
    expect(error).toBeInstanceOf(DataSourceError);
    expect(error.message.length).toBeGreaterThan(30);
    expect(error.message).toMatch(/key/i);
    expect(error.message).not.toMatch(/undefined|\[object|\n\s+at /);
  });
});

describe("spec: DataSourceError", () => {
  it("is an Error named DataSourceError that keeps its message", () => {
    const error = new DataSourceError("something plain");
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DataSourceError);
    expect(error.name).toBe("DataSourceError");
    expect(error.message).toBe("something plain");
  });
});
