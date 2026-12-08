// @vitest-environment node
//
// Task 107, acceptance criteria 1 and 8 (and the data half of 3, 4 and 7):
// the pure module behind the cafe detail page.
//
// Expected from the implementation, in `web/src/lib/cafes/detail.ts`:
//   export const WORK_ATTRIBUTES: readonly string[]
//   export function cafeDetail(dataset: Dataset, id: number): CafeDetail | null
// where `CafeDetail` has at least the fields of `DetailContract`
// (`tests/helpers/cafe-detail.ts`):
//   { cafe, mentions,
//     sections: { work_friendly: { evidence }, match_exclude: { reason },
//                 category: { source }, other: [{ attribute, evidence }] } }
// What these tests rely on, and nothing more:
// - `evidence` holds `EvidenceRow`s as `evidenceRows()` in `@/lib/data/derive`
//   builds them (the quote falls back to the mention's own; document fields
//   are null when the document is missing). Their order is not fixed.
// - Every attribute row of the cafe is in exactly one place: the work friendly
//   section if its key is in WORK_ATTRIBUTES, else the `other` group of its key.
// - The function does not change its input.
import { describe, expect, it } from "vitest";
import {
  IDS,
  QUOTES,
  SPEC_WORK_ATTRIBUTES,
  allEvidence,
  byKey,
  cafeEvidence,
  detailDataset,
  rowKey,
  type DetailContract,
} from "../../../tests/helpers/cafe-detail";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { makeDataset } from "../data/testing";
import type { Dataset } from "../data/types";
import { WORK_ATTRIBUTES, cafeDetail } from "./detail";

function detailOf(dataset: Dataset, id: number): DetailContract {
  const detail: DetailContract | null = cafeDetail(dataset, id);
  if (detail === null) throw new Error(`cafeDetail(dataset, ${id}) was null`);
  return detail;
}

describe("spec: WORK_ATTRIBUTES", () => {
  it("is the seven work attributes of the spec", () => {
    expect([...WORK_ATTRIBUTES].sort()).toEqual(
      [...SPEC_WORK_ATTRIBUTES].sort(),
    );
  });
});

describe("criterion 1: cafeDetail(fixture, 739)", () => {
  const fixture = loadFixture();

  it("returns the cafe and every fixture mention with cafe_id 739", () => {
    const detail = detailOf(fixture, 739);
    expect(detail.cafe).toEqual(fixture.cafes.find((cafe) => cafe.id === 739));
    expect(detail.cafe.name).toBe("FELIX ROASTING CO.");
    const expected = fixture.mentions.filter(
      (mention) => mention.cafe_id === 739,
    );
    expect(expected.map((mention) => mention.id)).toEqual([490, 508]);
    expect(detail.mentions).toEqual(expected);
  });

  it("its work_friendly section holds the outlets rows, each with a quote and a document URL", () => {
    const detail = detailOf(fixture, 739);
    const outlets = detail.sections.work_friendly.evidence.filter(
      (row) => row.attribute === "outlets",
    );
    expect(byKey(outlets).map((row) => [row.mention_id, row.value])).toEqual([
      [490, "none"],
      [508, "few"],
    ]);
    const urls = new Map(fixture.documents.map((doc) => [doc.id, doc.url]));
    for (const row of outlets) {
      expect((row.quote ?? "").trim()).not.toBe("");
      expect(row.document_url).toMatch(/^https:\/\//);
      expect(row.document_url).toBe(urls.get(row.document_id));
    }
    expect(outlets.map((row) => row.quote).sort()).toEqual([
      "However, this coffee shop does not have power outlets",
      "There’s free WiFi, though power outlets are a bit scarce.",
    ]);
  });

  it("splits the other attributes of 739 by key and keeps work attributes out of them", () => {
    const detail = detailOf(fixture, 739);
    const work = detail.sections.work_friendly.evidence;
    expect([...new Set(work.map((row) => row.attribute))].sort()).toEqual([
      "outlets",
      "wifi",
    ]);
    const groups = detail.sections.other;
    expect(groups.map((group) => group.attribute).sort()).toEqual([
      "closes",
      "open_late",
      "opens",
      "vibe",
    ]);
    for (const group of groups) {
      expect(group.evidence.length).toBeGreaterThan(0);
      for (const row of group.evidence) {
        expect(row.attribute).toBe(group.attribute);
      }
    }
  });

  it("sweep: for every fixture cafe, each of its evidence rows is in exactly one section and nothing foreign is", () => {
    const wrong: string[] = [];
    for (const cafe of fixture.cafes) {
      const detail: DetailContract | null = cafeDetail(fixture, cafe.id);
      if (detail === null) {
        wrong.push(`cafe ${cafe.id}: null`);
        continue;
      }
      const expected = byKey(cafeEvidence(fixture, cafe.id));
      const got = byKey(allEvidence(detail));
      if (
        JSON.stringify(got.map(rowKey)) !== JSON.stringify(expected.map(rowKey))
      ) {
        wrong.push(`cafe ${cafe.id}: rows differ`);
        continue;
      }
      got.forEach((row, index) => {
        const reference = expected[index];
        if (
          row.quote !== reference?.quote ||
          row.document_url !== reference?.document_url ||
          row.cafe_id !== cafe.id
        ) {
          wrong.push(`cafe ${cafe.id}: row ${rowKey(row)}`);
        }
      });
      for (const row of detail.sections.work_friendly.evidence) {
        if (!SPEC_WORK_ATTRIBUTES.includes(row.attribute)) {
          wrong.push(`cafe ${cafe.id}: ${row.attribute} in work_friendly`);
        }
      }
      const keys = detail.sections.other.map((group) => group.attribute);
      if (new Set(keys).size !== keys.length) {
        wrong.push(`cafe ${cafe.id}: an attribute has two groups`);
      }
      for (const key of keys) {
        if (SPEC_WORK_ATTRIBUTES.includes(key)) {
          wrong.push(`cafe ${cafe.id}: ${key} in other`);
        }
      }
      const mentionIds = fixture.mentions
        .filter((mention) => mention.cafe_id === cafe.id)
        .map((mention) => mention.id);
      if (
        JSON.stringify(detail.mentions.map((mention) => mention.id)) !==
        JSON.stringify(mentionIds)
      ) {
        wrong.push(`cafe ${cafe.id}: mentions differ`);
      }
      if (detail.sections.category.source !== cafe.source) {
        wrong.push(`cafe ${cafe.id}: source`);
      }
      if (
        detail.sections.match_exclude.reason !==
        (cafe.match_exclude_reason ?? null)
      ) {
        wrong.push(`cafe ${cafe.id}: reason`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("criteria 3, 4 and 7: the sections of synthetic cafes", () => {
  const dataset = detailDataset();

  it("match_exclude carries the reason text, and null when there is none", () => {
    expect(detailOf(dataset, IDS.excluded).sections.match_exclude.reason).toBe(
      "name is a common word",
    );
    expect(
      detailOf(dataset, IDS.bare).sections.match_exclude.reason,
    ).toBeNull();
  });

  it("category carries the cafe's place source, also when the category is null", () => {
    expect(detailOf(dataset, IDS.excluded).sections.category.source).toBe(
      "overture",
    );
    expect(detailOf(dataset, IDS.bare).sections.category.source).toBe(
      "nyc_dohmh_inspections",
    );
  });

  it("a cafe with no mentions has empty mentions and empty evidence, not null", () => {
    for (const id of [IDS.excluded, IDS.bare]) {
      const detail = detailOf(dataset, id);
      expect(detail.mentions).toEqual([]);
      expect(detail.sections.work_friendly.evidence).toEqual([]);
      expect(detail.sections.other).toEqual([]);
    }
  });

  it("never takes an unmatched mention or the mention of a cafe whose id only looks alike", () => {
    const detail = detailOf(dataset, IDS.evidence);
    expect(detail.mentions.map((mention) => mention.id)).toEqual([
      9001, 9002, 9003, 9004, 9005, 9006, 9007,
    ]);
    const quotes = allEvidence(detail).map((row) => row.quote);
    expect(quotes).not.toContain(QUOTES.unmatched);
    expect(quotes).not.toContain(QUOTES.otherCafe);
    for (const id of [5, 50, 1500]) {
      expect(detailOf(dataset, id).mentions).toEqual([]);
    }
    expect(
      detailOf(dataset, 5000).mentions.map((mention) => mention.id),
    ).toEqual([9011]);
  });

  it("keeps a row whose document or creator is missing, with those fields null", () => {
    const rows = allEvidence(detailOf(dataset, IDS.evidence));
    const orphan = rows.find((row) => row.mention_id === 9005);
    expect(orphan).toMatchObject({
      attribute: "outlets",
      value: "many",
      quote: QUOTES.orphan,
      document_url: null,
      published_at: null,
    });
    const noCreator = rows.find((row) => row.mention_id === 9006);
    expect(noCreator).toMatchObject({
      creator_name: null,
      account_handle: "someblog.test",
    });
    const fallback = rows.find(
      (row) => row.mention_id === 9002 && row.attribute === "wifi",
    );
    expect(fallback?.quote).toBe(QUOTES.mentionOnly);
  });

  it("puts each value type in the right section, unchanged", () => {
    const detail = detailOf(dataset, IDS.evidence);
    const work = detail.sections.work_friendly.evidence;
    expect(byKey(work).map((row) => [rowKey(row), row.value])).toEqual([
      ["9001:laptop_friendly", true],
      ["9001:time_limit_minutes", 120],
      ["9002:outlets", "few"],
      ["9002:wifi", "slow"],
      ["9003:noise", "quiet"],
      ["9004:seating", "ample"],
      ["9005:outlets", "many"],
    ]);
    const other = new Map(
      detail.sections.other.map((group) => [
        group.attribute,
        group.evidence.map((row) => row.value),
      ]),
    );
    expect(other.get("vibe")).toEqual([["cozy", "dim"]]);
    expect(other.get("closes")).toEqual(["24:00"]);
    expect(other.get("open_late")).toEqual([false]);
    expect([...other.keys()].sort()).toEqual([
      "bathroom",
      "closes",
      "crowding",
      "open_late",
      "vibe",
      "what_to_order",
    ]);
  });

  it("does not change its input and gives the same answer twice", () => {
    const frozen = deepFreeze(detailDataset());
    const first = cafeDetail(frozen, IDS.evidence);
    expect(cafeDetail(frozen, IDS.evidence)).toEqual(first);
    const fixture = deepFreeze(loadFixture());
    expect(() => cafeDetail(fixture, 739)).not.toThrow();
  });
});

describe("criterion 8: an id that is no cafe", () => {
  it("cafeDetail(dataset, 999999) is null, for the fixture and a synthetic dataset", () => {
    expect(cafeDetail(loadFixture(), 999999)).toBeNull();
    expect(cafeDetail(makeDataset(), 999999)).toBeNull();
    expect(cafeDetail(detailDataset(), 999999)).toBeNull();
  });

  it.each([Number.NaN, Infinity, -Infinity, 0, -7, 7.5, 499.999999, 2 ** 53])(
    "cafeDetail(dataset, %s) is null",
    (id) => {
      expect(cafeDetail(detailDataset(), id)).toBeNull();
    },
  );

  it("an id only mentions point at (no cafe row) is null", () => {
    const dataset = detailDataset();
    const withoutCafe: Dataset = {
      ...dataset,
      cafes: dataset.cafes.filter((cafe) => cafe.id !== IDS.evidence),
    };
    expect(cafeDetail(withoutCafe, IDS.evidence)).toBeNull();
  });

  it("an empty dataset gives null instead of failing", () => {
    const empty = makeDataset({
      cafes: [],
      mentions: [],
      documents: [],
      creators: [],
      matchReviews: [],
    });
    expect(cafeDetail(empty, 1)).toBeNull();
  });
});
